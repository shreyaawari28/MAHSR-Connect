import crypto from 'node:crypto';
import { JourneyState, NotificationPriority, SmartNotificationActionType } from '@pravaha/contracts';
import { ClientSession } from 'mongoose';
import { getNextSequence } from './counters';
import {
  DomainOutboxEventModel,
  IDomainOutboxEvent,
  JourneyStateHistoryModel,
  NotificationModel,
  ScheduledNotificationModel,
} from './models';
import { registerMongoPostCommitHook } from './transaction';

export interface EnqueueMongoOutboxInput {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  targetRooms: string[];
  payload: Record<string, unknown>;
  onCommittedWake?: (eventId: string) => Promise<void> | void;
}

/**
 * Persists a durable DomainOutboxEvent inside the active MongoDB transaction.
 * Post-commit hooks may optionally wake a dispatcher, but durability never depends on them.
 */
export async function enqueueMongoOutboxEvent(
  session: ClientSession,
  input: EnqueueMongoOutboxInput
): Promise<string> {
  const eventId = crypto.randomUUID();
  await DomainOutboxEventModel.create(
    [
      {
        eventId,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        eventType: input.eventType,
        targetRooms: input.targetRooms,
        payload: input.payload,
        status: 'PENDING',
        attempts: 0,
        maxAttempts: 5,
        nextAttemptAt: new Date(),
        createdAt: new Date(),
      },
    ],
    { session }
  );

  if (input.onCommittedWake) {
    const wake = input.onCommittedWake;
    registerMongoPostCommitHook(session, () => wake(eventId));
  }

  return eventId;
}

/** Atomically claims due PENDING/FAILED outbox events with a short lease for worker dispatch. */
export async function claimDueMongoOutboxEvents(
  limit = 25,
  leaseMs = 30_000
): Promise<IDomainOutboxEvent[]> {
  const claimed: IDomainOutboxEvent[] = [];
  const now = new Date();
  const leaseUntil = new Date(now.getTime() + leaseMs);

  for (let i = 0; i < limit; i++) {
    const doc = await DomainOutboxEventModel.findOneAndUpdate(
      {
        status: { $in: ['PENDING', 'FAILED'] },
        nextAttemptAt: { $lte: now },
      },
      {
        $set: { nextAttemptAt: leaseUntil },
        $inc: { attempts: 1 },
      },
      {
        sort: { createdAt: 1 },
        returnDocument: 'after',
      }
    ).lean<IDomainOutboxEvent>();

    if (!doc) break;
    claimed.push(doc);
  }
  return claimed;
}

export async function markMongoOutboxDispatched(eventId: string): Promise<number> {
  const dispatchSeq = await getNextSequence('domainOutboxDispatchSeq');
  await DomainOutboxEventModel.updateOne(
    { eventId },
    {
      $set: {
        status: 'DISPATCHED',
        dispatchSeq,
        dispatchedAt: new Date(),
        lastError: null,
      },
    }
  );
  return dispatchSeq;
}

export async function markMongoOutboxFailed(
  eventId: string,
  attempts: number,
  maxAttempts: number,
  errorMessage: string
): Promise<void> {
  const dead = attempts >= maxAttempts;
  const backoffMs = Math.min(60_000, Math.pow(2, attempts) * 1000);
  await DomainOutboxEventModel.updateOne(
    { eventId },
    {
      $set: {
        status: dead ? 'DEAD_LETTER' : 'FAILED',
        lastError: errorMessage,
        nextAttemptAt: new Date(Date.now() + backoffMs),
      },
    }
  );
}

export async function recordMongoJourneyHistory(
  session: ClientSession,
  params: {
    bookingId: string;
    fromState: JourneyState | null;
    toState: JourneyState;
    reason?: string | null;
    triggeredBy?: string;
  }
): Promise<void> {
  const historyId = await getNextSequence('journeyHistoryId', session);
  await JourneyStateHistoryModel.create(
    [
      {
        historyId,
        bookingId: params.bookingId,
        fromState: params.fromState,
        toState: params.toState,
        reason: params.reason ?? null,
        triggeredBy: params.triggeredBy ?? 'SYSTEM',
        createdAt: new Date(),
      },
    ],
    { session }
  );
}

export async function createMongoNotificationInTx(
  session: ClientSession,
  params: {
    userId: string;
    bookingId?: string | null;
    trainId?: number | null;
    trainRunId?: number | null;
    eventType: string;
    title: string;
    body: string;
    metadata?: Record<string, unknown>;
    dedupeKey: string;
    priority?: NotificationPriority;
    templateKey?: string | null;
    actionType?: SmartNotificationActionType | null;
    actionLabelKey?: string | null;
    actionParams?: Record<string, unknown> | null;
  }
): Promise<void> {
  await NotificationModel.updateOne(
    { userId: params.userId, dedupeKey: params.dedupeKey },
    {
      $setOnInsert: {
        _id: crypto.randomUUID(),
        userId: params.userId,
        bookingId: params.bookingId ?? null,
        trainId: params.trainId ?? null,
        trainRunId: params.trainRunId ?? null,
        eventType: params.eventType,
        priority: params.priority ?? 'NORMAL',
        title: params.title,
        body: params.body,
        templateKey: params.templateKey ?? null,
        metadata: params.metadata ?? {},
        actionType: params.actionType ?? null,
        actionLabelKey: params.actionLabelKey ?? null,
        actionParams: params.actionParams ?? null,
        isRead: false,
        isStale: false,
        dedupeKey: params.dedupeKey,
        createdAt: new Date(),
      },
    },
    { upsert: true, session }
  );
}

export async function scheduleMongoBookingRemindersInTx(
  session: ClientSession,
  params: {
    userId: string;
    bookingId: string;
    trainId: number;
    trainRunId: number;
    bookingRef: string;
    trainNumber: string;
    originCode: string;
    travelDate: string;
    departureTimeIst: string;
  }
): Promise<void> {
  const [hStr, mStr] = params.departureTimeIst.split(':');
  const depDate = new Date(
    `${params.travelDate}T${(hStr || '06').padStart(2, '0')}:${(mStr || '00').padStart(2, '0')}:00.000+05:30`
  );
  if (Number.isNaN(depDate.getTime())) return;

  const reminders = [
    {
      offsetMin: 60,
      eventType: 'DEPARTURE_REMINDER_60M',
      title: `Train ${params.trainNumber} departs in 60 minutes`,
      body: `Head to ${params.originCode} for booking ${params.bookingRef}.`,
    },
    {
      offsetMin: 20,
      eventType: 'BOARDING_SOON_20M',
      title: `Boarding opens soon for Train ${params.trainNumber}`,
      body: `Proceed to your boarding gate at ${params.originCode} (${params.bookingRef}).`,
    },
  ];

  for (const r of reminders) {
    const scheduledFor = new Date(depDate.getTime() - r.offsetMin * 60_000);
    const dedupeKey = `reminder:${params.bookingId}:${r.eventType}`;
    await ScheduledNotificationModel.updateOne(
      { userId: params.userId, dedupeKey },
      {
        $setOnInsert: {
          _id: crypto.randomUUID(),
          userId: params.userId,
          bookingId: params.bookingId,
          trainId: params.trainId,
          trainRunId: params.trainRunId,
          eventType: r.eventType,
          scheduledFor,
          status: 'PENDING',
          dedupeKey,
          title: r.title,
          body: r.body,
          priority: 'HIGH',
          metadata: { bookingRef: params.bookingRef, trainNumber: params.trainNumber },
          attempts: 0,
        },
      },
      { upsert: true, session }
    );
  }
}

export async function cancelMongoBookingRemindersInTx(
  session: ClientSession,
  bookingId: string
): Promise<void> {
  await ScheduledNotificationModel.updateMany(
    { bookingId, status: 'PENDING' },
    { $set: { status: 'CANCELLED' } },
    { session }
  );
}
