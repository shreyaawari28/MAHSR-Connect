import {
  NotificationEventType,
  NotificationPriority,
  NotificationPrefs,
  SmartNotificationActionType,
  SmartNotificationDto,
} from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../../db/pool';
import { enqueueOutboxEvent } from '../../realtime/outbox';

export type { NotificationEventType };

export interface CreateNotificationInput {
  userId: string;
  bookingId?: string | null;
  trainId?: number | null;
  trainRunId?: number | null;
  eventType: NotificationEventType | string;
  priority?: NotificationPriority;
  title: string;
  body: string;
  templateKey?: string | null;
  metadata?: Record<string, unknown>;
  action?: {
    type: SmartNotificationActionType;
    labelKey: string;
    params: Record<string, string | number | boolean | null>;
  } | null;
  expiresAt?: string | null;
  supersedeEventTypes?: string[];
  dedupeKey: string;
}

interface NotificationDbRow {
  id: string;
  user_id: string;
  booking_id: string | null;
  train_id: number | null;
  train_run_id: number | null;
  event_type: string;
  priority: NotificationPriority;
  title: string;
  body: string;
  template_key: string | null;
  metadata: Record<string, string | number | boolean | null> | null;
  action_type: SmartNotificationActionType | null;
  action_label_key: string | null;
  action_params: Record<string, string | number | boolean | null> | null;
  expires_at: string | null;
  is_read: boolean;
  is_stale: boolean;
  created_at: string;
}

function mapNotificationRow(r: NotificationDbRow): SmartNotificationDto {
  const expired = Boolean(r.expires_at && new Date(r.expires_at).getTime() <= Date.now());
  return {
    id: r.id,
    bookingId: r.booking_id,
    trainId: r.train_id,
    trainRunId: r.train_run_id,
    eventType: r.event_type,
    priority: r.priority ?? 'NORMAL',
    title: r.title,
    body: r.body,
    templateKey: r.template_key ?? null,
    metadata: r.metadata ?? {},
    action: r.action_type
      ? {
          type: r.action_type,
          labelKey: r.action_label_key ?? 'action.view_details',
          params: r.action_params ?? {},
        }
      : null,
    isRead: r.is_read,
    isStale: Boolean(r.is_stale || expired),
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  };
}

function isEnabledByUserPrefs(
  eventType: string,
  priority: NotificationPriority,
  prefs: Partial<NotificationPrefs> | null | undefined
): boolean {
  if (priority === 'CRITICAL') return true; // Safety & cancellation alerts are mandatory
  if (!prefs) return true;

  switch (eventType) {
    case 'DEPARTURE_REMINDER':
      return prefs.departureReminder !== false;
    case 'BOARDING_STARTED':
    case 'BOARDING_CLOSING_SOON':
      return prefs.boardingAlerts !== false;
    case 'PLATFORM_CHANGED':
    case 'NAVIGATION_REROUTED':
      return prefs.platformChanges !== false;
    case 'TRAIN_DELAYED':
    case 'TRAIN_CANCELLED':
    case 'RECOVERY_OFFERED':
      return prefs.delayAlerts !== false;
    case 'DESTINATION_APPROACHING':
    case 'JOURNEY_COMPLETED':
      return prefs.arrivalAlerts !== false;
    default:
      return true;
  }
}

/**
 * Inserts an idempotent actionable smart notification inside a transaction, respects
 * notification preferences for non-critical events, marks superseded prior alerts stale,
 * and enqueues `NOTIFICATION_CREATED` to the transactional outbox.
 */
export async function createNotification(
  input: CreateNotificationInput,
  client?: PoolClient
): Promise<{ created: boolean; skippedByPreference?: boolean; notification?: SmartNotificationDto }> {
  const execWithClient = async (txClient: PoolClient) => {
    const priority: NotificationPriority = input.priority ?? 'NORMAL';

    const prefRes = await txClient.query<{ notification_prefs: Partial<NotificationPrefs> | null }>(
      `SELECT notification_prefs FROM users WHERE id = $1`,
      [input.userId]
    );
    const prefs = prefRes.rows[0]?.notification_prefs;
    if (!isEnabledByUserPrefs(input.eventType, priority, prefs)) {
      return { created: false, skippedByPreference: true };
    }

    const resolvedTrainRunId =
      input.trainRunId ??
      (typeof input.metadata?.trainRunId === 'number' ? input.metadata.trainRunId : null);

    const sql = `INSERT INTO notifications (
        user_id, booking_id, train_id, train_run_id, event_type, priority,
        title, body, template_key, metadata,
        action_type, action_label_key, action_params, expires_at, dedupe_key
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::timestamptz, $15)
      ON CONFLICT (user_id, dedupe_key) DO NOTHING
      RETURNING id, user_id, booking_id, train_id, train_run_id, event_type, priority,
                title, body, template_key, metadata,
                action_type, action_label_key, action_params, expires_at,
                is_read, is_stale, created_at`;
    const params = [
      input.userId,
      input.bookingId ?? null,
      input.trainId ?? null,
      resolvedTrainRunId,
      input.eventType,
      priority,
      input.title,
      input.body,
      input.templateKey ?? null,
      JSON.stringify(input.metadata ?? {}),
      input.action?.type ?? null,
      input.action?.labelKey ?? null,
      input.action?.params ? JSON.stringify(input.action.params) : null,
      input.expiresAt ?? null,
      input.dedupeKey,
    ];

    const res = await txClient.query<NotificationDbRow>(sql, params);
    if (!res.rowCount || res.rowCount === 0) {
      return { created: false };
    }

    const row = res.rows[0];

    if (input.bookingId && input.supersedeEventTypes && input.supersedeEventTypes.length > 0) {
      await txClient.query(
        `UPDATE notifications
         SET is_stale = TRUE,
             superseded_by_id = $1
         WHERE user_id = $2
           AND booking_id = $3
           AND id != $1
           AND is_stale = FALSE
           AND event_type = ANY($4::text[])`,
        [row.id, input.userId, input.bookingId, input.supersedeEventTypes]
      );
    }

    const notification = mapNotificationRow(row);
    await enqueueOutboxEvent(txClient, {
      aggregateType: 'COMMUNICATION',
      aggregateId: notification.id,
      eventType: 'NOTIFICATION_CREATED',
      targetRooms: [`user:${input.userId}`],
      payload: {
        userId: input.userId,
        ...(notification.trainRunId ? { trainRunId: notification.trainRunId } : {}),
        notification,
      },
    });
    return { created: true, notification };
  };

  if (client) {
    return execWithClient(client);
  }
  return withTransaction(execWithClient);
}

const PRIORITY_RANK: Record<NotificationPriority, number> = {
  CRITICAL: 4,
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

export class NotificationService {
  /** Lists latest 100 user notifications prioritized cleanly alongside unread active count. */
  async listUserNotifications(userId: string) {
    const resDb = await query<NotificationDbRow>(
      `SELECT id, user_id, booking_id, train_id, train_run_id, event_type, priority,
              title, body, template_key, metadata,
              action_type, action_label_key, action_params, expires_at,
              is_read, is_stale, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [userId]
    );
    const mapped = resDb.rows.map(mapNotificationRow);
    // Keep reverse-chronological default while surfacing active HIGH/CRITICAL items first within unread set
    mapped.sort((a, b) => {
      if (a.isStale !== b.isStale) return a.isStale ? 1 : -1;
      if (!a.isRead && !b.isRead && PRIORITY_RANK[a.priority] !== PRIORITY_RANK[b.priority]) {
        return PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    const unreadCount = mapped.filter((n) => !n.isRead && !n.isStale).length;
    return {
      unreadCount,
      pushDeliveryMode: 'IN_APP_SOCKET_AND_REPLAY' as const,
      notifications: mapped,
    };
  }

  /** Marks a single notification owned by the user as read. */
  async markRead(notificationId: string, userId: string): Promise<boolean> {
    const updated = await query(
      `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING id`,
      [notificationId, userId]
    );
    return (updated.rowCount ?? 0) > 0;
  }

  /** Marks all unread notifications owned by the user as read. */
  async markAllRead(userId: string): Promise<void> {
    await query(
      `UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE`,
      [userId]
    );
  }
}

export const notificationService = new NotificationService();
