import { CORRIDOR_CONSTANTS, RunMode } from '@pravaha/contracts';
import { query, withTransactionRetry } from '../../db/pool';
import { getRailwayDataProvider } from '../../providers/railway';
import { formatDateOnly, getEnvironmentActiveDate, trainSimulator } from '../virtual-railway-engine';

function createHttpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

export class PlatformDispatchService {
  async getPlatforms(rawStationCode?: string, rawRunDate?: string, rawRunMode?: RunMode) {
    const stationCode =
      rawStationCode && rawStationCode.trim() ? rawStationCode.trim().toUpperCase() : 'MUM';
    const runMode: RunMode = rawRunMode === 'SANDBOX' ? 'SANDBOX' : 'LIVE';
    const runDate =
      rawRunDate && /^\d{4}-\d{2}-\d{2}$/.test(rawRunDate)
        ? rawRunDate
        : await getEnvironmentActiveDate(runMode);

    const stRes = await query(
      `SELECT id, code, name, short_name, city, state, platform_count, is_underground, default_boarding_gate_prefix
       FROM stations WHERE code = $1`,
      [stationCode]
    );
    if (stRes.rowCount === 0) {
      throw createHttpError(`Station ${stationCode} not found`, 404);
    }
    const station = stRes.rows[0];

    // Ensure date-specific runs exist so station dispatch always shows accurate run stops
    await getRailwayDataProvider().listRunsForDate(runDate, runMode);

    const [platformsRes, stopsRes] = await Promise.all([
      query(
        `SELECT id, platform_number, boarding_gate, status
         FROM platforms WHERE station_id = $1 ORDER BY platform_number ASC`,
        [station.id]
      ),
      query(
        `SELECT tr.id as train_run_id, tr.schedule_id,
                trs.assigned_platform, trs.assigned_gate,
                ts.scheduled_arrival, ts.scheduled_departure,
                t.train_number, t.train_name, t.direction, t.service_type,
                tr.boarding_status, tr.phase, tr.delay_minutes, tr.active_platform,
                (SELECT COUNT(*) FROM bookings b WHERE b.train_run_id = tr.id AND b.journey_state != 'CANCELLED') as booking_count
         FROM train_runs tr
         JOIN train_run_stops trs ON trs.train_run_id = tr.id AND trs.station_id = $1
         JOIN trains t ON t.id = tr.train_id
         JOIN train_stops ts ON ts.schedule_id = tr.schedule_id AND ts.station_id = trs.station_id
         WHERE tr.run_date = $2::date AND tr.run_mode = $3
         ORDER BY trs.scheduled_departure_min ASC`,
        [station.id, runDate, runMode]
      ),
    ]);

    const assignments = stopsRes.rows.map((r) => ({
      trainRunId: parseInt(String(r.train_run_id), 10),
      scheduleId: r.schedule_id,
      trainNumber: r.train_number,
      trainName: r.train_name,
      direction: r.direction,
      serviceType: r.service_type,
      platformNumber: r.assigned_platform,
      gate: r.assigned_gate,
      arrivalTime: r.scheduled_arrival,
      departureTime: r.scheduled_departure,
      boardingStatus: r.boarding_status ?? 'NOT_STARTED',
      phase: r.phase ?? 'SCHEDULED',
      delayMinutes: r.delay_minutes ?? 0,
      bookingCount: parseInt(r.booking_count, 10),
    }));

    const platforms = platformsRes.rows.map((p) => {
      const assignedTrains = assignments.filter((a) => a.platformNumber === p.platform_number);
      const activeTrain =
        assignedTrains.find((t) => ['BOARDING', 'EN_ROUTE', 'DWELLING', 'APPROACHING'].includes(t.phase)) ??
        assignedTrains[0] ??
        null;
      return {
        id: p.id,
        platformNumber: p.platform_number,
        boardingGate: p.boarding_gate,
        status: p.status,
        assignedTrains,
        activeTrain,
        occupancyPct: activeTrain ? Math.min(100, activeTrain.bookingCount * 15) : 0,
      };
    });

    return {
      runDate,
      runMode,
      station: {
        id: station.id,
        code: station.code,
        name: station.name,
        shortName: station.short_name,
        platformCount: station.platform_count,
        isUnderground: station.is_underground,
        gatePrefix: station.default_boarding_gate_prefix,
      },
      platforms,
      stationTrains: assignments,
    };
  }

  async assignPlatform(
    body: {
      scheduleId: number;
      stationCode: string;
      newPlatform: number;
      newGate?: string;
      runDate?: string;
      runMode?: RunMode;
      trainRunId?: number;
    },
    operatorUserId: string
  ) {
    const stationCode = body.stationCode.toUpperCase();
    const targetRunId =
      body.trainRunId ??
      (await trainSimulator.resolveTargetRunId(body.scheduleId, {
        runDate: body.runDate,
        runMode: body.runMode,
      }));

    return withTransactionRetry(async (client) => {
      const stRes = await client.query<{
        id: number;
        code: string;
        name: string;
        platform_count: number;
        default_boarding_gate_prefix: string;
      }>(
        `SELECT id, code, name, platform_count, default_boarding_gate_prefix
         FROM stations WHERE code = $1
         FOR UPDATE`,
        [stationCode]
      );
      if (stRes.rowCount === 0) {
        throw createHttpError(`Station ${stationCode} not found`, 404);
      }
      const station = stRes.rows[0];

      if (body.newPlatform > station.platform_count) {
        throw createHttpError(
          `${station.name} only has ${station.platform_count} platforms (requested Platform ${body.newPlatform})`,
          400
        );
      }

      const stopRes = await client.query<{
        id: number;
        train_run_id: number;
        run_date: string | Date;
        run_mode: RunMode;
        assigned_platform: number;
        estimated_departure_min: number;
        train_number: string;
      }>(
        `SELECT trs.id, trs.train_run_id, tr.run_date, tr.run_mode, trs.assigned_platform,
                trs.estimated_departure_min, t.train_number
         FROM train_run_stops trs
         JOIN train_runs tr ON tr.id = trs.train_run_id
         JOIN trains t ON t.id = tr.train_id
         WHERE trs.train_run_id = $1 AND trs.station_id = $2
         FOR UPDATE OF trs`,
        [targetRunId, station.id]
      );
      if (stopRes.rowCount === 0) {
        throw createHttpError(`Train schedule #${body.scheduleId} does not stop at ${station.name}`, 400);
      }
      const currentStop = stopRes.rows[0];
      const runDateStr = formatDateOnly(currentStop.run_date);

      if (currentStop.assigned_platform === body.newPlatform) {
        throw createHttpError(
          `Train ${currentStop.train_number} is already assigned to Platform ${body.newPlatform} at ${station.name}`,
          400
        );
      }

      const conflictRes = await client.query<{
        train_run_id: number;
        train_number: string;
        estimated_departure_min: number;
        scheduled_departure: string;
      }>(
        `SELECT trs.train_run_id, t.train_number, trs.estimated_departure_min, ts.scheduled_departure
         FROM train_run_stops trs
         JOIN train_runs tr ON tr.id = trs.train_run_id
         JOIN trains t ON t.id = tr.train_id
         JOIN train_stops ts ON ts.schedule_id = tr.schedule_id AND ts.station_id = trs.station_id
         WHERE trs.station_id = $1
           AND trs.assigned_platform = $2
           AND tr.run_date = $3::date
           AND tr.run_mode = $4
           AND tr.id != $5
           AND tr.phase != 'ARRIVED'
           AND trs.stop_status != 'DEPARTED'`,
        [station.id, body.newPlatform, runDateStr, currentStop.run_mode, targetRunId]
      );

      const conflict = conflictRes.rows.find(
        (c) =>
          Math.abs(c.estimated_departure_min - currentStop.estimated_departure_min) <=
          CORRIDOR_CONSTANTS.headwayConflictMinutes
      );
      if (conflict) {
        throw createHttpError(
          `Platform conflict at ${station.name} Platform ${body.newPlatform}: Train ${conflict.train_number} is scheduled at ${conflict.scheduled_departure} (within ${CORRIDOR_CONSTANTS.headwayConflictMinutes} min headway)`,
          409
        );
      }

      const resolvedGate =
        body.newGate?.trim() || `${station.default_boarding_gate_prefix}-${body.newPlatform}`;

      const { snapshot } = await getRailwayDataProvider().requestPlatformOverride(
        {
          trainRunId: targetRunId,
          stationCode,
          newPlatform: body.newPlatform,
          newGate: resolvedGate,
          triggeredBy: `OPERATOR:${operatorUserId}`,
        },
        client
      );

      return {
        success: true,
        trainRunId: targetRunId,
        runDate: runDateStr,
        runMode: currentStop.run_mode,
        stationCode,
        scheduleId: body.scheduleId,
        newPlatform: body.newPlatform,
        newGate: resolvedGate,
        simulation: snapshot,
      };
    });
  }
}

export const platformDispatchService = new PlatformDispatchService();
