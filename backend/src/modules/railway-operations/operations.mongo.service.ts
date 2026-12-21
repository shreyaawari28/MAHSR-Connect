import crypto from 'node:crypto';
import { RunMode } from '@pravaha/contracts';
import {
  BoardingRecordModel,
  BookingModel,
  IBooking,
  IOperationalAnnouncement,
  ISchedule,
  ISimulationEvent,
  IStation,
  ITrain,
  ITrainRun,
  OperationalAnnouncementModel,
  ScheduleModel,
  SimulationClockModel,
  SimulationEventModel,
  StationModel,
  TrainModel,
  TrainRunModel,
} from '../../db/models';
import { enqueueMongoOutboxEvent } from '../../db/outbox.mongo';
import { withMongoTransaction } from '../../db/connection';
import { ensureTrainRunMongo } from '../virtual-railway-engine/trainRunStore.mongo';
import { hydrateMongoBooking } from '../reservation-ticketing/reservation.mongo.service';

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export class MongoFleetService {
  async getOverview(runDate?: string, runMode: RunMode = 'LIVE') {
    const date = runDate || todayIsoDate();
    const [
      totalStations,
      totalTrains,
      activeBookings,
      boardedCount,
      cancelledCount,
      runs,
      recentEvents,
      clock,
    ] = await Promise.all([
      StationModel.countDocuments({}),
      TrainModel.countDocuments({}),
      BookingModel.countDocuments({ journeyState: { $ne: 'CANCELLED' } }),
      BoardingRecordModel.countDocuments({}),
      BookingModel.countDocuments({ journeyState: 'CANCELLED' }),
      TrainRunModel.find({ runDate: date, runMode }).sort({ scheduleId: 1 }).lean<ITrainRun[]>(),
      SimulationEventModel.find({}).sort({ createdAt: -1 }).limit(10).lean<ISimulationEvent[]>(),
      SimulationClockModel.findById(runMode).lean(),
    ]);

    const runningCount = runs.filter((r) => r.isRunning).length;
    const delayedCount = runs.filter((r) => r.delayMinutes > 0).length;

    return {
      runDate: date,
      runMode,
      kpis: {
        totalStations,
        totalTrains,
        activeTrains: runningCount,
        delayedTrains: delayedCount,
        totalBookings: activeBookings + cancelledCount,
        activeBookings,
        boardedPassengers: boardedCount,
        cancelledBookings: cancelledCount,
      },
      clock: clock
        ? {
            environment: clock._id,
            activeRunDate: clock.activeRunDate,
            simMinutesSinceMidnight: clock.simMinutesSinceMidnight,
            speedMultiplier: clock.speedMultiplier,
            isRunning: clock.isRunning,
            version: clock.version,
          }
        : null,
      recentEvents: recentEvents.map((e) => ({
        id: e.eventId,
        scheduleId: e.scheduleId,
        trainId: e.trainId,
        trainRunId: e.trainRunId ?? null,
        eventType: e.eventType,
        payload: e.payload,
        triggeredBy: e.triggeredBy,
        createdAt: e.createdAt,
      })),
    };
  }

  async listTrains(runDate?: string, runMode: RunMode = 'LIVE') {
    const date = runDate || todayIsoDate();
    const [schedules, trains, runs] = await Promise.all([
      ScheduleModel.find({}).sort({ scheduleId: 1 }).lean<ISchedule[]>(),
      TrainModel.find({}).lean<ITrain[]>(),
      TrainRunModel.find({ runDate: date, runMode }).lean<ITrainRun[]>(),
    ]);

    const trainById = new Map(trains.map((t) => [t.trainId, t]));
    const runBySchedId = new Map(runs.map((r) => [r.scheduleId, r]));

    return schedules.map((s) => {
      const t = trainById.get(s.trainId);
      const r = runBySchedId.get(s.scheduleId);
      const origin = s.stops[0];
      const dest = s.stops[s.stops.length - 1];
      return {
        scheduleId: s.scheduleId,
        trainId: s.trainId,
        trainRunId: r?.trainRunId ?? null,
        trainNumber: t?.trainNumber ?? s.trainNumber,
        trainName: t?.trainName ?? '',
        serviceType: t?.serviceType ?? 'ALL_STOP',
        direction: s.direction,
        departureTimeIst: s.departureTimeIst,
        arrivalTimeIst: s.arrivalTimeIst,
        durationMinutes: s.durationMinutes,
        originCode: origin?.stationCode ?? '',
        destinationCode: dest?.stationCode ?? '',
        runDate: date,
        runMode,
        isRunning: r?.isRunning ?? false,
        phase: r?.phase ?? 'SCHEDULED',
        boardingStatus: r?.boardingStatus ?? 'NOT_STARTED',
        delayMinutes: r?.delayMinutes ?? 0,
        progressRatio: r?.progressRatio ?? 0,
        currentKm: r?.currentKm ?? 0,
        currentSpeedKmh: r?.currentSpeedKmh ?? 0,
        currentStationCode: r?.currentStationCode ?? origin?.stationCode ?? null,
        nextStationCode: r?.nextStationCode ?? s.stops[1]?.stationCode ?? null,
        activePlatform: r?.activePlatform ?? origin?.defaultPlatform ?? 1,
      };
    });
  }

  async listEvents(scheduleId?: number | null, eventType?: string | number, limit = 50) {
    const resolvedLimit = typeof eventType === 'number' ? eventType : limit;
    const filter: Record<string, unknown> = {};
    if (scheduleId) filter.scheduleId = scheduleId;
    if (typeof eventType === 'string' && eventType) filter.eventType = eventType;
    const docs = await SimulationEventModel.find(filter)
      .sort({ createdAt: -1 })
      .limit(resolvedLimit)
      .lean<ISimulationEvent[]>();
    return docs.map((e) => ({
      id: e.eventId,
      scheduleId: e.scheduleId,
      trainId: e.trainId,
      trainRunId: e.trainRunId ?? null,
      eventType: e.eventType,
      payload: e.payload,
      triggeredBy: e.triggeredBy,
      createdAt: e.createdAt,
    }));
  }

  async getTrainDetail(scheduleId: number, runDate?: string, runMode: RunMode = 'LIVE') {
    const date = runDate || todayIsoDate();
    const sched = await ScheduleModel.findOne({ scheduleId }).lean<ISchedule>();
    if (!sched) return null;
    const [train, run] = await Promise.all([
      TrainModel.findOne({ trainId: sched.trainId }).lean<ITrain>(),
      TrainRunModel.findOne({ scheduleId, runDate: date, runMode }).lean<ITrainRun>(),
    ]);
    if (!train) return null;

    return {
      scheduleId: sched.scheduleId,
      trainId: train.trainId,
      trainRunId: run?.trainRunId ?? null,
      trainNumber: train.trainNumber,
      trainName: train.trainName,
      serviceType: train.serviceType,
      direction: train.direction,
      departureTimeIst: sched.departureTimeIst,
      arrivalTimeIst: sched.arrivalTimeIst,
      durationMinutes: sched.durationMinutes,
      maxSpeedKmh: train.maxSpeedKmh,
      totalCoaches: train.totalCoaches,
      runDate: date,
      runMode,
      phase: run?.phase ?? 'SCHEDULED',
      boardingStatus: run?.boardingStatus ?? 'NOT_STARTED',
      delayMinutes: run?.delayMinutes ?? 0,
      progressRatio: run?.progressRatio ?? 0,
      currentKm: run?.currentKm ?? 0,
      currentSpeedKmh: run?.currentSpeedKmh ?? 0,
      currentStationCode: run?.currentStationCode ?? sched.stops[0]?.stationCode ?? null,
      nextStationCode: run?.nextStationCode ?? sched.stops[1]?.stationCode ?? null,
      activePlatform: run?.activePlatform ?? sched.stops[0]?.defaultPlatform ?? 1,
      stops: sched.stops,
      coaches: train.coaches.map((c) => ({
        id: c.coachId,
        coachCode: c.coachCode,
        coachClass: c.coachClass,
        seatCount: c.seatCount,
        layoutType: c.layoutType,
        positionIndex: c.positionIndex,
      })),
    };
  }
}

export class MongoOpsRegistryService {
  async searchBookings(opts: {
    q: string;
    scheduleId: number | null;
    originCode: string;
    destinationCode: string;
    journeyState: string;
    boardingStatus: string;
    sortByKey: string;
    sortDir: string;
    page: number;
    limit: number;
  }) {
    const filter: Record<string, unknown> = {};
    if (opts.q) {
      const regex = new RegExp(opts.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ bookingRef: regex }, { 'passengers.fullName': regex }];
    }
    if (opts.scheduleId !== null) filter.scheduleId = opts.scheduleId;
    if (opts.originCode) filter.originCode = opts.originCode;
    if (opts.destinationCode) filter.destinationCode = opts.destinationCode;
    if (opts.journeyState && opts.journeyState !== 'ALL') filter.journeyState = opts.journeyState;
    if (opts.boardingStatus && opts.boardingStatus !== 'ALL') filter.boardingStatus = opts.boardingStatus;

    const sortFieldMap: Record<string, string> = {
      created_at: 'createdAt',
      travel_date: 'travelDate',
      booking_ref: 'bookingRef',
      journey_state: 'journeyState',
    };
    const sortField = sortFieldMap[opts.sortByKey] ?? 'createdAt';
    const sortDir = opts.sortDir === 'asc' ? 1 : -1;

    const [total, docs] = await Promise.all([
      BookingModel.countDocuments(filter),
      BookingModel.find(filter)
        .sort({ [sortField]: sortDir, createdAt: -1 })
        .skip((opts.page - 1) * opts.limit)
        .limit(opts.limit)
        .lean<IBooking[]>(),
    ]);

    const trainIds = [...new Set(docs.map((d) => d.trainId).filter(Boolean))];
    const trains = await TrainModel.find({ trainId: { $in: trainIds } })
      .select({ trainId: 1, trainNumber: 1, trainName: 1 })
      .lean<ITrain[]>();
    const trainById = new Map(trains.map((t) => [t.trainId, t]));

    return {
      pagination: {
        page: opts.page,
        limit: opts.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / opts.limit)),
      },
      bookings: docs.map((b) => {
        const t = b.trainId ? trainById.get(b.trainId) : undefined;
        return {
          id: b._id,
          bookingRef: b.bookingRef,
          scheduleId: b.scheduleId,
          trainRunId: b.trainRunId,
          trainNumber: t?.trainNumber ?? '',
          trainName: t?.trainName ?? '',
          originCode: b.originCode,
          originName: b.originCode,
          destinationCode: b.destinationCode,
          destinationName: b.destinationCode,
          travelDate: b.travelDate,
          coachClass: b.coachClass,
          journeyState: b.journeyState,
          totalFareInr: b.totalFareInr,
          assignedPlatform: b.assignedPlatform,
          boardingGate: b.boardingGate,
          boardingStatus: b.boardingStatus,
          paymentStatus: b.paymentStatus,
          assistanceRequested: b.assistanceRequested,
          ticketCode: b.ticket?.ticketCode ?? null,
          ticketStatus: b.ticket?.status ?? null,
          createdAt: b.createdAt,
          passengers: b.passengers.map((p) => ({
            id: p.passengerId,
            fullName: p.fullName,
            age: p.age,
            gender: p.gender,
            idLast4: p.idLast4,
            coachCode: p.coachCode,
            seatNumber: p.seatNumber,
            accessibilityNeed: p.accessibilityNeed,
          })),
        };
      }),
    };
  }

  async getAnalytics() {
    const [totalBookings, cancelledBookings, boardedCount, byClass] = await Promise.all([
      BookingModel.countDocuments({}),
      BookingModel.countDocuments({ journeyState: 'CANCELLED' }),
      BoardingRecordModel.countDocuments({}),
      BookingModel.aggregate([
        { $match: { journeyState: { $ne: 'CANCELLED' } } },
        {
          $group: {
            _id: '$coachClass',
            count: { $sum: 1 },
            revenueInr: { $sum: '$totalFareInr' },
          },
        },
      ]),
    ]);
    return {
      totalBookings,
      activeBookings: totalBookings - cancelledBookings,
      cancelledBookings,
      boardedCount,
      revenueByClass: byClass.map((c) => ({
        coachClass: c._id,
        bookings: c.count,
        revenueInr: c.revenueInr,
      })),
    };
  }

  async getBookingDetail(bookingId: string) {
    const doc = await BookingModel.findById(bookingId).lean<IBooking>();
    if (!doc) return null;
    return hydrateMongoBooking(doc);
  }
}

export class MongoPlatformDispatchService {
  async getPlatforms(stationCode?: string, runDate?: string, runMode: RunMode = 'LIVE') {
    const date = runDate || todayIsoDate();
    const filter = stationCode ? { code: stationCode.toUpperCase() } : {};
    const [stations, runs] = await Promise.all([
      StationModel.find(filter).sort({ sequenceOrder: 1 }).lean<IStation[]>(),
      TrainRunModel.find({ runDate: date, runMode }).lean<ITrainRun[]>(),
    ]);

    return {
      runDate: date,
      runMode,
      stations: stations.map((st) => ({
        stationId: st.stationId,
        code: st.code,
        name: st.name,
        platforms: st.platforms.map((p) => ({
          platformNumber: p.platformNumber,
          boardingGate: p.boardingGate,
          status: p.status,
          assignedTrains: runs
            .filter((r) => r.stops.some((s) => s.stationId === st.stationId && s.assignedPlatform === p.platformNumber))
            .map((r) => ({
              trainRunId: r.trainRunId,
              scheduleId: r.scheduleId,
              phase: r.phase,
            })),
        })),
      })),
    };
  }

  async assignPlatform(
    params: {
      scheduleId: number;
      stationCode: string;
      platformNumber?: number;
      newPlatform?: number;
      newGate?: string;
      trainRunId?: number;
      runDate?: string;
      runMode?: RunMode;
    },
    operatorUserId: string
  ) {
    const targetPlatform = params.platformNumber ?? params.newPlatform ?? 1;
    const date = params.runDate || todayIsoDate();
    const runMode: RunMode = params.runMode === 'SANDBOX' ? 'SANDBOX' : 'LIVE';
    const station = await StationModel.findOne({ code: params.stationCode.toUpperCase() }).lean<IStation>();
    if (!station) {
      const err = new Error('Station not found') as Error & { statusCode: number };
      err.statusCode = 404;
      throw err;
    }

    const platform = station.platforms.find((p) => p.platformNumber === targetPlatform);
    if (!platform) {
      const err = new Error(`Platform ${targetPlatform} does not exist at ${station.code}`) as Error & { statusCode: number };
      err.statusCode = 400;
      throw err;
    }

    const gateCode = params.newGate?.trim() || platform.boardingGate;
    let updatedRunId = 0;
    await withMongoTransaction(async (session) => {
      const run = await ensureTrainRunMongo(params.scheduleId, date, runMode, session);
      updatedRunId = run.id;

      await TrainRunModel.updateOne(
        { trainRunId: run.id, 'stops.stationCode': station.code },
        {
          $set: {
            'stops.$.assignedPlatform': targetPlatform,
            'stops.$.assignedGate': gateCode,
          },
        },
        { session }
      );

      await BookingModel.updateMany(
        { trainRunId: run.id, originCode: station.code, journeyState: { $ne: 'CANCELLED' } },
        { $set: { assignedPlatform: targetPlatform, boardingGate: gateCode } },
        { session }
      );

      await enqueueMongoOutboxEvent(session, {
        aggregateType: 'TRAIN_RUN',
        aggregateId: String(run.id),
        eventType: 'PLATFORM_ASSIGNED',
        targetRooms: ['operations', `run:${run.id}`, `schedule:${params.scheduleId}`],
        payload: {
          trainRunId: run.id,
          scheduleId: params.scheduleId,
          stationCode: station.code,
          platformNumber: targetPlatform,
          boardingGate: gateCode,
          assignedBy: operatorUserId,
        },
      });
    });

    return {
      success: true,
      trainRunId: updatedRunId,
      stationCode: station.code,
      platformNumber: targetPlatform,
      boardingGate: gateCode,
    };
  }
}

export class MongoAnnouncementsService {
  async listAnnouncements(limit = 50) {
    const docs = await OperationalAnnouncementModel.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<IOperationalAnnouncement[]>();
    return docs.map((a) => ({
      id: a._id,
      title: a.title,
      message: a.message,
      announcementType: a.announcementType,
      scheduleId: a.scheduleId ?? null,
      trainRunId: a.trainRunId ?? null,
      stationCode: a.stationCode ?? null,
      targetAudience: a.targetAudience,
      priority: a.priority,
      deliveredCount: a.deliveredCount,
      createdAt: a.createdAt,
    }));
  }

  async createAnnouncement(
    body: {
      title: string;
      message: string;
      announcementType: string;
      scheduleId?: number | null;
      trainRunId?: number | null;
      stationCode?: string | null;
      targetAudience: string;
      priority?: 'NORMAL' | 'HIGH' | 'CRITICAL';
    },
    operatorUserId: string
  ) {
    const id = crypto.randomUUID();
    const doc = await OperationalAnnouncementModel.create({
      _id: id,
      title: body.title,
      message: body.message,
      announcementType: body.announcementType,
      scheduleId: body.scheduleId ?? null,
      trainRunId: body.trainRunId ?? null,
      stationCode: body.stationCode?.toUpperCase() ?? null,
      targetAudience: body.targetAudience,
      priority: body.priority ?? 'NORMAL',
      deliveredCount: 0,
      createdByUserId: operatorUserId,
      createdAt: new Date(),
    });
    return {
      id: doc._id,
      title: doc.title,
      message: doc.message,
      announcementType: doc.announcementType,
      scheduleId: doc.scheduleId ?? null,
      trainRunId: doc.trainRunId ?? null,
      stationCode: doc.stationCode ?? null,
      targetAudience: doc.targetAudience,
      priority: doc.priority,
      deliveredCount: doc.deliveredCount,
      createdAt: doc.createdAt,
    };
  }
}

export const mongoFleetService = new MongoFleetService();
export const mongoOpsRegistryService = new MongoOpsRegistryService();
export const mongoPlatformDispatchService = new MongoPlatformDispatchService();
export const mongoAnnouncementsService = new MongoAnnouncementsService();
