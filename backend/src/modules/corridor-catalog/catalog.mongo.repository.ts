import { CoachClass, RunMode } from '@pravaha/contracts';
import {
  ISchedule,
  IStation,
  ITrain,
  ITrainRun,
  ScheduleModel,
  SeatAllocationModel,
  StationModel,
  TrainModel,
  TrainRunModel,
} from '../../db/models';

function mapStationRow(s: IStation) {
  return {
    id: s.stationId,
    code: s.code,
    name: s.name,
    short_name: s.shortName,
    city: s.city,
    state: s.state,
    sequence_order: s.sequenceOrder,
    km_from_mumbai: s.kmFromMumbai,
    is_underground: s.isUnderground,
    latitude: s.latitude,
    longitude: s.longitude,
    platform_count: s.platformCount,
    default_boarding_gate_prefix: s.defaultBoardingGatePrefix,
    tagline: s.tagline,
    parking_info: s.parkingInfo,
    taxi_info: s.taxiInfo,
    facilities: s.facilities,
    accessibility_notes: s.accessibilityNotes,
  };
}

/**
 * MongoDB persistence adapter for the MAHSR Railway Catalog.
 * Preserves exact numeric domain IDs, ordering, segment-level availability
 * (including active vs expired locks and LIVE/SANDBOX isolation), and DTO shapes
 * without any N+1 queries or seat allocation mutations.
 */
export class MongoCatalogRepository {
  async findAllStations() {
    const docs = await StationModel.find({})
      .sort({ sequenceOrder: 1 })
      .lean<IStation[]>();
    return docs.map(mapStationRow);
  }

  async findStationByCode(code: string) {
    const doc = await StationModel.findOne({ code: code.toUpperCase() }).lean<IStation>();
    if (!doc) return null;
    const platforms = [...(doc.platforms || [])]
      .sort((a, b) => a.platformNumber - b.platformNumber)
      .map((p) => ({
        platform_number: p.platformNumber,
        boarding_gate: p.boardingGate,
        status: p.status,
      }));
    return { station: mapStationRow(doc), platforms };
  }

  async findStationSequencesByCodes(fromCode: string, toCode: string) {
    const docs = await StationModel.find({
      code: { $in: [fromCode.toUpperCase(), toCode.toUpperCase()] },
    })
      .select({ stationId: 1, code: 1, name: 1, sequenceOrder: 1 })
      .lean<IStation[]>();
    return docs.map((s) => ({
      id: s.stationId,
      code: s.code,
      name: s.name,
      sequence_order: s.sequenceOrder,
    }));
  }

  async searchDirectionalSchedules(
    fromStationId: number,
    toStationId: number,
    direction: 'NORTHBOUND' | 'SOUTHBOUND',
    serviceType: string
  ) {
    const schedules = await ScheduleModel.find({
      direction,
      'stops.stationId': { $all: [fromStationId, toStationId] },
    }).lean<ISchedule[]>();

    if (schedules.length === 0) return [];

    const trainIds = [...new Set(schedules.map((s) => s.trainId))];
    const trains = await TrainModel.find({
      trainId: { $in: trainIds },
      ...(serviceType !== 'ALL' ? { serviceType } : {}),
    })
      .select({
        trainId: 1,
        trainNumber: 1,
        trainName: 1,
        serviceType: 1,
        direction: 1,
        maxSpeedKmh: 1,
      })
      .lean<ITrain[]>();

    const trainById = new Map(trains.map((t) => [t.trainId, t]));
    const rows: Array<{
      schedule_id: number;
      train_id: number;
      train_number: string;
      train_name: string;
      service_type: string;
      direction: string;
      max_speed_kmh: number;
      base_fare_standard: number;
      base_fare_executive: number;
      base_fare_business: number;
      is_illustrative: boolean;
      from_seq: number;
      origin_departure: string;
      from_dep_offset: number;
      origin_platform: number;
      origin_gate: string;
      from_km: number;
      to_seq: number;
      dest_arrival: string;
      to_arr_offset: number;
      to_km: number;
    }> = [];

    for (const s of schedules) {
      const t = trainById.get(s.trainId);
      if (!t) continue;
      const fromStop = s.stops.find((st) => st.stationId === fromStationId);
      const toStop = s.stops.find((st) => st.stationId === toStationId);
      if (!fromStop || !toStop || fromStop.stopSequence >= toStop.stopSequence) continue;

      rows.push({
        schedule_id: s.scheduleId,
        train_id: t.trainId,
        train_number: t.trainNumber,
        train_name: t.trainName,
        service_type: t.serviceType,
        direction: t.direction,
        max_speed_kmh: t.maxSpeedKmh,
        base_fare_standard: s.baseFareStandard,
        base_fare_executive: s.baseFareExecutive,
        base_fare_business: s.baseFareBusiness,
        is_illustrative: s.isIllustrative,
        from_seq: fromStop.stopSequence,
        origin_departure: fromStop.scheduledDeparture,
        from_dep_offset: fromStop.departureOffsetMin,
        origin_platform: fromStop.defaultPlatform,
        origin_gate: fromStop.defaultGate,
        from_km: fromStop.distanceKm,
        to_seq: toStop.stopSequence,
        dest_arrival: toStop.scheduledArrival,
        to_arr_offset: toStop.arrivalOffsetMin,
        to_km: toStop.distanceKm,
      });
    }

    rows.sort((a, b) =>
      String(a.origin_departure).localeCompare(String(b.origin_departure))
    );
    return rows;
  }

  async findSegmentStops(scheduleId: number, fromSeq: number, toSeq: number) {
    const sched = await ScheduleModel.findOne({ scheduleId })
      .select({ stops: 1 })
      .lean<ISchedule>();
    if (!sched) return [];

    const filteredStops = sched.stops
      .filter((st) => st.stopSequence >= fromSeq && st.stopSequence <= toSeq)
      .sort((a, b) => a.stopSequence - b.stopSequence);

    const stationIds = [...new Set(filteredStops.map((st) => st.stationId))];
    const stations = await StationModel.find({ stationId: { $in: stationIds } })
      .select({ stationId: 1, code: 1, name: 1, shortName: 1 })
      .lean<IStation[]>();
    const stationById = new Map(stations.map((st) => [st.stationId, st]));

    return filteredStops.map((ts) => {
      const st = stationById.get(ts.stationId);
      return {
        stop_sequence: ts.stopSequence,
        code: st?.code ?? ts.stationCode,
        name: st?.name ?? ts.stationCode,
        short_name: st?.shortName ?? ts.stationCode,
        scheduled_arrival: ts.scheduledArrival,
        scheduled_departure: ts.scheduledDeparture,
        halt_minutes: ts.haltMinutes,
        default_platform: ts.defaultPlatform,
      };
    });
  }

  async findClassAvailability(
    scheduleId: number,
    travelDate: string,
    trainId: number,
    fromSeq: number,
    toSeq: number,
    runMode: RunMode | string = 'LIVE'
  ) {
    const [train, trainRun] = await Promise.all([
      TrainModel.findOne({ trainId })
        .select({ coaches: 1 })
        .lean<ITrain>(),
      TrainRunModel.findOne({ scheduleId, runDate: travelDate, runMode })
        .select({ trainRunId: 1 })
        .lean<ITrainRun>(),
    ]);

    if (!train) return [];

    const bookedSeatIds = new Set<number>();
    if (trainRun) {
      const now = new Date();
      const allocations = await SeatAllocationModel.find({
        trainRunId: trainRun.trainRunId,
        segmentIndex: { $gte: fromSeq, $lt: toSeq },
        $or: [
          { kind: 'BOOKED' },
          { kind: 'LOCKED', expiresAt: { $gt: now } },
        ],
      })
        .select({ seatId: 1 })
        .lean<Array<{ seatId: number }>>();

      for (const a of allocations) {
        bookedSeatIds.add(a.seatId);
      }
    }

    const counts = new Map<CoachClass, { total: number; booked: number }>();
    for (const coach of train.coaches) {
      const entry = counts.get(coach.coachClass) ?? { total: 0, booked: 0 };
      entry.total += coach.seats.length;
      for (const seat of coach.seats) {
        if (bookedSeatIds.has(seat.seatId)) {
          entry.booked += 1;
        }
      }
      counts.set(coach.coachClass, entry);
    }

    return Array.from(counts.entries()).map(([coachClass, c]) => ({
      coach_class: coachClass,
      total_seats: String(c.total),
      booked_seats: String(c.booked),
    }));
  }

  async findScheduleDetail(scheduleId: number) {
    const sched = await ScheduleModel.findOne({ scheduleId }).lean<ISchedule>();
    if (!sched) return null;

    const stationIds = [...new Set(sched.stops.map((st) => st.stationId))];
    const [train, stations] = await Promise.all([
      TrainModel.findOne({ trainId: sched.trainId }).lean<ITrain>(),
      StationModel.find({ stationId: { $in: stationIds } })
        .select({
          stationId: 1,
          code: 1,
          name: 1,
          shortName: 1,
          city: 1,
          isUnderground: 1,
        })
        .lean<IStation[]>(),
    ]);

    if (!train) return null;
    const stationById = new Map(stations.map((st) => [st.stationId, st]));

    const scheduleRow = {
      id: sched.scheduleId,
      train_id: sched.trainId,
      departure_time_ist: sched.departureTimeIst,
      arrival_time_ist: sched.arrivalTimeIst,
      duration_minutes: sched.durationMinutes,
      base_fare_standard: sched.baseFareStandard,
      base_fare_executive: sched.baseFareExecutive,
      base_fare_business: sched.baseFareBusiness,
      runs_on_days: sched.runsOnDays,
      is_illustrative: sched.isIllustrative,
      train_number: train.trainNumber,
      train_name: train.trainName,
      service_type: train.serviceType,
      direction: train.direction,
      max_speed_kmh: train.maxSpeedKmh,
      total_coaches: train.totalCoaches,
      route_name: train.routeName,
      total_distance_km: train.totalDistanceKm,
    };

    const stops = [...sched.stops]
      .sort((a, b) => a.stopSequence - b.stopSequence)
      .map((ts) => {
        const st = stationById.get(ts.stationId);
        return {
          stop_sequence: ts.stopSequence,
          station_id: ts.stationId,
          code: st?.code ?? ts.stationCode,
          name: st?.name ?? ts.stationCode,
          short_name: st?.shortName ?? ts.stationCode,
          city: st?.city ?? '',
          is_underground: Boolean(st?.isUnderground),
          scheduled_arrival: ts.scheduledArrival,
          scheduled_departure: ts.scheduledDeparture,
          arrival_offset_min: ts.arrivalOffsetMin,
          departure_offset_min: ts.departureOffsetMin,
          default_platform: ts.defaultPlatform,
          default_gate: ts.defaultGate,
          halt_minutes: ts.haltMinutes,
          distance_km: ts.distanceKm,
        };
      });

    const coaches = [...train.coaches]
      .sort((a, b) => a.positionIndex - b.positionIndex)
      .map((c) => ({
        id: c.coachId,
        coach_code: c.coachCode,
        coach_class: c.coachClass,
        seat_count: c.seatCount,
        layout_type: c.layoutType,
        position_index: c.positionIndex,
      }));

    return { schedule: scheduleRow, stops, coaches };
  }

  async findSeatsForSchedule(
    scheduleId: number,
    travelDate: string,
    fromCode?: string,
    toCode?: string,
    runMode: RunMode | string = 'LIVE'
  ) {
    const sched = await ScheduleModel.findOne({ scheduleId })
      .select({ trainId: 1, stops: 1 })
      .lean<ISchedule>();
    if (!sched) return null;

    let fromSeq = sched.stops[0]?.stopSequence ?? 1;
    let toSeq = sched.stops[sched.stops.length - 1]?.stopSequence ?? 2;

    if (fromCode && toCode) {
      const fromStop = sched.stops.find((s) => s.stationCode === fromCode.toUpperCase());
      const toStop = sched.stops.find((s) => s.stationCode === toCode.toUpperCase());
      if (fromStop && toStop && fromStop.stopSequence < toStop.stopSequence) {
        fromSeq = fromStop.stopSequence;
        toSeq = toStop.stopSequence;
      }
    }

    const [train, trainRun] = await Promise.all([
      TrainModel.findOne({ trainId: sched.trainId })
        .select({ coaches: 1 })
        .lean<ITrain>(),
      TrainRunModel.findOne({ scheduleId, runDate: travelDate, runMode })
        .select({ trainRunId: 1 })
        .lean<ITrainRun>(),
    ]);

    if (!train) return null;

    const bookedSeats = new Set<number>();
    const lockedBySeat = new Map<number, string>();

    if (trainRun) {
      const now = new Date();
      const allocations = await SeatAllocationModel.find({
        trainRunId: trainRun.trainRunId,
        segmentIndex: { $gte: fromSeq, $lt: toSeq },
        $or: [
          { kind: 'BOOKED' },
          { kind: 'LOCKED', expiresAt: { $gt: now } },
        ],
      })
        .select({ seatId: 1, kind: 1, userId: 1 })
        .lean<Array<{ seatId: number; kind: 'LOCKED' | 'BOOKED'; userId: string }>>();

      for (const alloc of allocations) {
        if (alloc.kind === 'BOOKED') {
          bookedSeats.add(alloc.seatId);
        } else if (alloc.kind === 'LOCKED' && !lockedBySeat.has(alloc.seatId)) {
          lockedBySeat.set(alloc.seatId, alloc.userId);
        }
      }
    }

    const sortedCoaches = [...train.coaches].sort((a, b) => a.positionIndex - b.positionIndex);
    const coaches = sortedCoaches.map((c) => ({
      id: c.coachId,
      coach_code: c.coachCode,
      coach_class: c.coachClass,
      seat_count: c.seatCount,
      layout_type: c.layoutType,
      position_index: c.positionIndex,
    }));

    const seats: Array<{
      id: number;
      coach_id: number;
      seat_number: string;
      row_num: number;
      col_letter: string;
      seat_type: string;
      is_accessible: boolean;
      is_booked: boolean;
      locked_by_user_id: string | null;
    }> = [];
    for (const c of sortedCoaches) {
      const sortedSeats = [...c.seats].sort((a, b) =>
        a.rowNum !== b.rowNum ? a.rowNum - b.rowNum : a.colLetter.localeCompare(b.colLetter)
      );
      for (const se of sortedSeats) {
        seats.push({
          id: se.seatId,
          coach_id: c.coachId,
          seat_number: se.seatNumber,
          row_num: se.rowNum,
          col_letter: se.colLetter,
          seat_type: se.seatType,
          is_accessible: se.isAccessible,
          is_booked: bookedSeats.has(se.seatId),
          locked_by_user_id: lockedBySeat.get(se.seatId) ?? null,
        });
      }
    }

    return { coaches, seats, fromSeq, toSeq };
  }
}

export const mongoCatalogRepository = new MongoCatalogRepository();
