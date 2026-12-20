import { query, withTransaction } from '../../db/pool';
import { enqueueOutboxEvent } from '../../realtime/outbox';
import { createNotification, NotificationEventType } from '../communication';

export class AnnouncementsService {
  async listAnnouncements() {
    const rows = await query(
      `SELECT oa.*, t.train_number, t.train_name
       FROM operational_announcements oa
       LEFT JOIN schedules s ON s.id = oa.schedule_id
       LEFT JOIN trains t ON t.id = s.train_id
       ORDER BY oa.created_at DESC
       LIMIT 50`
    );
    return rows.rows.map((r) => ({
      id: r.id,
      title: r.title,
      message: r.message,
      announcementType: r.announcement_type,
      scheduleId: r.schedule_id,
      trainNumber: r.train_number,
      trainName: r.train_name,
      stationCode: r.station_code,
      targetAudience: r.target_audience,
      priority: r.priority,
      deliveredCount: r.delivered_count,
      createdAt: r.created_at,
    }));
  }

  async createAnnouncement(
    body: {
      title: string;
      message: string;
      announcementType:
        | 'PLATFORM_CHANGED'
        | 'TRAIN_DELAYED'
        | 'BOARDING_STARTED'
        | 'BOARDING_GATE'
        | 'TRAIN_CANCELLED'
        | 'DESTINATION_APPROACHING'
        | 'GENERAL';
      scheduleId?: number | null;
      stationCode?: string | null;
      targetAudience:
        | 'TRAIN_PASSENGERS'
        | 'STATION_PASSENGERS'
        | 'PLATFORM_AFFECTED'
        | 'DELAY_AFFECTED';
      priority: 'NORMAL' | 'HIGH' | 'CRITICAL';
    },
    operatorUserId: string
  ) {
    const notifTypeMap: Record<string, NotificationEventType> = {
      PLATFORM_CHANGED: 'PLATFORM_CHANGED',
      TRAIN_DELAYED: 'TRAIN_DELAYED',
      BOARDING_STARTED: 'BOARDING_STARTED',
      BOARDING_GATE: 'BOARDING_STARTED',
      TRAIN_CANCELLED: 'TRAIN_DELAYED',
      DESTINATION_APPROACHING: 'DESTINATION_APPROACHING',
      GENERAL: 'DEPARTURE_REMINDER',
    };

    const result = await withTransaction(async (client) => {
      const conditions: string[] = [`b.journey_state NOT IN ('COMPLETED', 'CANCELLED')`];
      const params: unknown[] = [];

      if (body.scheduleId) {
        params.push(body.scheduleId);
        conditions.push(`b.schedule_id = $${params.length}`);
      }
      if (body.stationCode) {
        params.push(body.stationCode.toUpperCase());
        conditions.push(`(orig.code = $${params.length} OR dest.code = $${params.length})`);
      }
      if (body.targetAudience === 'DELAY_AFFECTED') {
        conditions.push(`COALESCE(tr.delay_minutes, 0) > 0`);
      }

      const targetsRes = await client.query<{
        id: string;
        user_id: string;
        schedule_id: number;
        train_id: number;
      }>(
        `SELECT DISTINCT ON (b.user_id, b.id) b.id, b.user_id, b.schedule_id, s.train_id
         FROM bookings b
         JOIN schedules s ON s.id = b.schedule_id
         JOIN stations orig ON orig.id = b.origin_station_id
         JOIN stations dest ON dest.id = b.destination_station_id
         LEFT JOIN train_runs tr ON tr.id = b.train_run_id
         WHERE ${conditions.join(' AND ')}`,
        params
      );

      const announcementRes = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO operational_announcements (
          title, message, announcement_type, schedule_id, station_code, target_audience, priority, created_by_user_id
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        RETURNING id, created_at`,
        [
          body.title.trim(),
          body.message.trim(),
          body.announcementType,
          body.scheduleId ?? null,
          body.stationCode ? body.stationCode.toUpperCase() : null,
          body.targetAudience,
          body.priority,
          operatorUserId,
        ]
      );
      const announcementId = announcementRes.rows[0].id;

      let deliveredCount = 0;
      for (const target of targetsRes.rows) {
        const created = await createNotification(
          {
            userId: target.user_id,
            bookingId: target.id,
            trainId: target.train_id,
            eventType: notifTypeMap[body.announcementType] ?? 'DEPARTURE_REMINDER',
            title: body.title.trim(),
            body: body.message.trim(),
            metadata: {
              announcementId,
              announcementType: body.announcementType,
              priority: body.priority,
              stationCode: body.stationCode ?? null,
            },
            dedupeKey: `ANNOUNCEMENT:${announcementId}:${target.id}`,
          },
          client
        );
        if (created.created) deliveredCount += 1;
      }

      await client.query(
        `UPDATE operational_announcements SET delivered_count = $2 WHERE id = $1`,
        [announcementId, deliveredCount]
      );

      if (body.scheduleId) {
        const schedTrain = await client.query<{ train_id: number }>(
          'SELECT train_id FROM schedules WHERE id = $1',
          [body.scheduleId]
        );
        if (schedTrain.rowCount && schedTrain.rowCount > 0) {
          await client.query(
            `INSERT INTO simulation_events (schedule_id, train_id, event_type, payload, triggered_by)
             VALUES ($1, $2, $3, $4, $5)`,
            [
              body.scheduleId,
              schedTrain.rows[0].train_id,
              `ANNOUNCEMENT_${body.announcementType}`,
              JSON.stringify({ title: body.title, deliveredCount, priority: body.priority }),
              `OPERATOR:${operatorUserId}`,
            ]
          );
        }
      }

      const payloadOut = {
        id: announcementId,
        ...body,
        deliveredCount,
        createdAt: announcementRes.rows[0].created_at,
      };

      await enqueueOutboxEvent(client, {
        aggregateType: 'OPS',
        aggregateId: announcementId,
        eventType: 'OPERATIONAL_ANNOUNCEMENT',
        targetRooms: ['operations'],
        payload: { announcement: payloadOut },
      });

      return payloadOut;
    });

    return result;
  }
}

export const announcementsService = new AnnouncementsService();
