import bcrypt from 'bcryptjs';
import { MAHSR_STATIONS } from '../config/stations';
import { pool, withTransaction } from './pool';
import { runMigrations } from './migrate';

function addMinutesToHHMM(baseHHMM: string, offsetMinutes: number): string {
  const [hStr, mStr] = baseHHMM.split(':');
  const total = parseInt(hStr, 10) * 60 + parseInt(mStr, 10) + offsetMinutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60)
    .toString()
    .padStart(2, '0');
  const mm = (wrapped % 60).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

interface TrainSeedDef {
  trainNumber: string;
  trainName: string;
  serviceType: 'LIMITED_STOP' | 'ALL_STOP' | 'EXPRESS_SHUTTLE';
  direction: 'NORTHBOUND' | 'SOUTHBOUND';
  departureHHMM: string;
  stopCodes: string[];
  totalDurationMin: number;
  baseFareStandard: number;
  baseFareExecutive: number;
  baseFareBusiness: number;
}

const TRAIN_DEFS: TrainSeedDef[] = [
  {
    trainNumber: '89101',
    trainName: 'Vande Bullet Rapid',
    serviceType: 'LIMITED_STOP',
    direction: 'NORTHBOUND',
    departureHHMM: '06:15',
    stopCodes: ['MUM', 'THN', 'SRT', 'VDD', 'ADI', 'SBR'],
    totalDurationMin: 127,
    baseFareStandard: 2450,
    baseFareExecutive: 4150,
    baseFareBusiness: 6400,
  },
  {
    trainNumber: '89103',
    trainName: 'Sabarmati Corridor Express',
    serviceType: 'ALL_STOP',
    direction: 'NORTHBOUND',
    departureHHMM: '08:30',
    stopCodes: ['MUM', 'THN', 'VIR', 'BSR', 'VAP', 'BLM', 'SRT', 'BRC', 'VDD', 'AND', 'ADI', 'SBR'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
  {
    trainNumber: '89105',
    trainName: 'Gujarat Business Flyer',
    serviceType: 'EXPRESS_SHUTTLE',
    direction: 'NORTHBOUND',
    departureHHMM: '13:45',
    stopCodes: ['MUM', 'SRT', 'VDD', 'ADI', 'SBR'],
    totalDurationMin: 118,
    baseFareStandard: 2650,
    baseFareExecutive: 4450,
    baseFareBusiness: 6850,
  },
  {
    trainNumber: '89107',
    trainName: 'Evening Horizon Bullet',
    serviceType: 'ALL_STOP',
    direction: 'NORTHBOUND',
    departureHHMM: '17:30',
    stopCodes: ['MUM', 'THN', 'VIR', 'BSR', 'VAP', 'BLM', 'SRT', 'BRC', 'VDD', 'AND', 'ADI', 'SBR'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
  {
    trainNumber: '89102',
    trainName: 'Mumbai BKC Rapid',
    serviceType: 'LIMITED_STOP',
    direction: 'SOUTHBOUND',
    departureHHMM: '07:00',
    stopCodes: ['SBR', 'ADI', 'VDD', 'SRT', 'THN', 'MUM'],
    totalDurationMin: 127,
    baseFareStandard: 2450,
    baseFareExecutive: 4150,
    baseFareBusiness: 6400,
  },
  {
    trainNumber: '89104',
    trainName: 'Western Corridor Shuttle',
    serviceType: 'ALL_STOP',
    direction: 'SOUTHBOUND',
    departureHHMM: '10:15',
    stopCodes: ['SBR', 'ADI', 'AND', 'VDD', 'BRC', 'SRT', 'BLM', 'VAP', 'BSR', 'VIR', 'THN', 'MUM'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
  {
    trainNumber: '89106',
    trainName: 'BKC Executive Flyer',
    serviceType: 'EXPRESS_SHUTTLE',
    direction: 'SOUTHBOUND',
    departureHHMM: '16:00',
    stopCodes: ['SBR', 'ADI', 'VDD', 'SRT', 'MUM'],
    totalDurationMin: 118,
    baseFareStandard: 2650,
    baseFareExecutive: 4450,
    baseFareBusiness: 6850,
  },
  {
    trainNumber: '89108',
    trainName: 'Night Star Bullet',
    serviceType: 'ALL_STOP',
    direction: 'SOUTHBOUND',
    departureHHMM: '19:20',
    stopCodes: ['SBR', 'ADI', 'AND', 'VDD', 'BRC', 'SRT', 'BLM', 'VAP', 'BSR', 'VIR', 'THN', 'MUM'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
];

interface CoachBlueprint {
  code: string;
  coachClass: 'BUSINESS' | 'EXECUTIVE' | 'STANDARD';
  layoutType: '2+1' | '2+2' | '3+2';
  rows: number;
  cols: string[];
  positionIndex: number;
}

const COACH_BLUEPRINTS: CoachBlueprint[] = [
  { code: 'B1', coachClass: 'BUSINESS', layoutType: '2+1', rows: 6, cols: ['A', 'B', 'C'], positionIndex: 1 },
  { code: 'E1', coachClass: 'EXECUTIVE', layoutType: '2+2', rows: 8, cols: ['A', 'B', 'C', 'D'], positionIndex: 2 },
  { code: 'E2', coachClass: 'EXECUTIVE', layoutType: '2+2', rows: 8, cols: ['A', 'B', 'C', 'D'], positionIndex: 3 },
  { code: 'C1', coachClass: 'STANDARD', layoutType: '3+2', rows: 10, cols: ['A', 'B', 'C', 'D', 'E'], positionIndex: 4 },
  { code: 'C2', coachClass: 'STANDARD', layoutType: '3+2', rows: 10, cols: ['A', 'B', 'C', 'D', 'E'], positionIndex: 5 },
  { code: 'C3', coachClass: 'STANDARD', layoutType: '3+2', rows: 10, cols: ['A', 'B', 'C', 'D', 'E'], positionIndex: 6 },
];

function getSeatType(layoutType: '2+1' | '2+2' | '3+2', col: string): 'WINDOW' | 'AISLE' | 'MIDDLE' {
  if (layoutType === '2+1') {
    return col === 'A' || col === 'C' ? 'WINDOW' : 'AISLE';
  }
  if (layoutType === '2+2') {
    return col === 'A' || col === 'D' ? 'WINDOW' : 'AISLE';
  }
  if (col === 'A' || col === 'E') return 'WINDOW';
  if (col === 'B') return 'MIDDLE';
  return 'AISLE';
}

export async function seedDatabase(): Promise<void> {
  await runMigrations();

  await withTransaction(async (client) => {
    // 1. Upsert all 12 stations
    const stationIdByCode = new Map<string, number>();
    for (const s of MAHSR_STATIONS) {
      const res = await client.query<{ id: number }>(
        `INSERT INTO stations (
          code, name, short_name, city, state, sequence_order, km_from_mumbai,
          is_underground, latitude, longitude, platform_count,
          default_boarding_gate_prefix, tagline, parking_info, taxi_info,
          facilities, accessibility_notes
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
        ON CONFLICT (code) DO UPDATE SET
          name = EXCLUDED.name,
          short_name = EXCLUDED.short_name,
          sequence_order = EXCLUDED.sequence_order,
          km_from_mumbai = EXCLUDED.km_from_mumbai,
          is_underground = EXCLUDED.is_underground,
          platform_count = EXCLUDED.platform_count,
          parking_info = EXCLUDED.parking_info,
          taxi_info = EXCLUDED.taxi_info,
          facilities = EXCLUDED.facilities,
          accessibility_notes = EXCLUDED.accessibility_notes
        RETURNING id`,
        [
          s.code,
          s.name,
          s.shortName,
          s.city,
          s.state,
          s.sequenceOrder,
          s.kmFromMumbai,
          s.isUnderground,
          s.latitude,
          s.longitude,
          s.platformCount,
          s.defaultBoardingGatePrefix,
          s.tagline,
          JSON.stringify(s.parkingInfo),
          JSON.stringify(s.taxiInfo),
          JSON.stringify(s.facilities),
          s.accessibilityNotes,
        ]
      );
      const stationId = res.rows[0].id;
      stationIdByCode.set(s.code, stationId);

      // Platforms for each station
      for (let p = 1; p <= s.platformCount; p++) {
        await client.query(
          `INSERT INTO platforms (station_id, platform_number, boarding_gate, status)
           VALUES ($1, $2, $3, 'NORMAL')
           ON CONFLICT (station_id, platform_number) DO NOTHING`,
          [stationId, p, `${s.defaultBoardingGatePrefix}-${p}`]
        );
      }
    }

    // 2. Routes
    const nbRoute = await client.query<{ id: number }>(
      `INSERT INTO routes (code, name, direction, origin_station_code, destination_station_code, total_distance_km)
       VALUES ('MAHSR-NB', 'Mumbai (BKC) → Sabarmati High-Speed Corridor', 'NORTHBOUND', 'MUM', 'SBR', 508.2)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`
    );
    const sbRoute = await client.query<{ id: number }>(
      `INSERT INTO routes (code, name, direction, origin_station_code, destination_station_code, total_distance_km)
       VALUES ('MAHSR-SB', 'Sabarmati → Mumbai (BKC) High-Speed Corridor', 'SOUTHBOUND', 'SBR', 'MUM', 508.2)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`
    );
    const nbRouteId = nbRoute.rows[0].id;
    const sbRouteId = sbRoute.rows[0].id;

    // 3. Trains, Schedules, Stops, Coaches, Seats, Initial Simulation State
    const existingTrains = await client.query<{ count: string }>(
      'SELECT COUNT(*) as count FROM trains'
    );

    if (parseInt(existingTrains.rows[0].count, 10) === 0) {
      const stationByCode = new Map(MAHSR_STATIONS.map((s) => [s.code, s]));

      for (const def of TRAIN_DEFS) {
        const routeId = def.direction === 'NORTHBOUND' ? nbRouteId : sbRouteId;
        const trainRes = await client.query<{ id: number }>(
          `INSERT INTO trains (train_number, train_name, service_type, direction, route_id, total_coaches, max_speed_kmh)
           VALUES ($1, $2, $3, $4, $5, $6, 320)
           RETURNING id`,
          [def.trainNumber, def.trainName, def.serviceType, def.direction, routeId, COACH_BLUEPRINTS.length]
        );
        const trainId = trainRes.rows[0].id;

        const arrivalHHMM = addMinutesToHHMM(def.departureHHMM, def.totalDurationMin);
        const schedRes = await client.query<{ id: number }>(
          `INSERT INTO schedules (
            train_id, departure_time_ist, arrival_time_ist, duration_minutes,
            base_fare_standard, base_fare_executive, base_fare_business, is_illustrative
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
          RETURNING id`,
          [
            trainId,
            def.departureHHMM,
            arrivalHHMM,
            def.totalDurationMin,
            def.baseFareStandard,
            def.baseFareExecutive,
            def.baseFareBusiness,
          ]
        );
        const scheduleId = schedRes.rows[0].id;

        // Calculate proportional stop offsets along the 508.2 km corridor
        const firstStation = stationByCode.get(def.stopCodes[0])!;
        const lastStation = stationByCode.get(def.stopCodes[def.stopCodes.length - 1])!;
        const totalSpanKm = Math.abs(lastStation.kmFromMumbai - firstStation.kmFromMumbai);
        const totalHaltBudget = Math.max(0, (def.stopCodes.length - 2) * 2);
        const runningMinutes = def.totalDurationMin - totalHaltBudget;

        let accumulatedHalts = 0;
        for (let idx = 0; idx < def.stopCodes.length; idx++) {
          const code = def.stopCodes[idx];
          const st = stationByCode.get(code)!;
          const stId = stationIdByCode.get(code)!;
          const distFromOrigin = Math.abs(st.kmFromMumbai - firstStation.kmFromMumbai);
          const ratio = totalSpanKm > 0 ? distFromOrigin / totalSpanKm : 0;

          let arrOffset = Math.round(ratio * runningMinutes) + accumulatedHalts;
          let haltMin = 0;
          if (idx === 0) {
            arrOffset = 0;
          } else if (idx === def.stopCodes.length - 1) {
            arrOffset = def.totalDurationMin;
          } else {
            haltMin = 2;
            accumulatedHalts += haltMin;
          }
          const depOffset = idx === def.stopCodes.length - 1 ? arrOffset : arrOffset + haltMin;
          const platformNum = def.direction === 'NORTHBOUND' ? 1 : Math.min(2, st.platformCount);

          await client.query(
            `INSERT INTO train_stops (
              schedule_id, station_id, stop_sequence, arrival_offset_min, departure_offset_min,
              scheduled_arrival, scheduled_departure, default_platform, default_gate, halt_minutes, distance_km
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              scheduleId,
              stId,
              idx + 1,
              arrOffset,
              depOffset,
              addMinutesToHHMM(def.departureHHMM, arrOffset),
              addMinutesToHHMM(def.departureHHMM, depOffset),
              platformNum,
              `${st.defaultBoardingGatePrefix}-${platformNum}`,
              haltMin,
              distFromOrigin,
            ]
          );
        }

        // Coaches & Seats
        for (const cb of COACH_BLUEPRINTS) {
          const coachRes = await client.query<{ id: number }>(
            `INSERT INTO coaches (train_id, coach_code, coach_class, seat_count, layout_type, position_index)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id`,
            [trainId, cb.code, cb.coachClass, cb.rows * cb.cols.length, cb.layoutType, cb.positionIndex]
          );
          const coachId = coachRes.rows[0].id;

          for (let r = 1; r <= cb.rows; r++) {
            for (const col of cb.cols) {
              const seatNum = `${r}${col}`;
              const seatType = getSeatType(cb.layoutType, col);
              const isAccessible = r === 1 && seatType === 'AISLE';
              await client.query(
                `INSERT INTO seats (coach_id, seat_number, row_num, col_letter, seat_type, is_accessible)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [coachId, seatNum, r, col, seatType, isAccessible]
              );
            }
          }
        }

        // Initial Simulation State
        const firstCode = def.stopCodes[0];
        const secondCode = def.stopCodes[1] ?? def.stopCodes[0];
        await client.query(
          `INSERT INTO simulation_states (
            schedule_id, train_id, is_running, speed_multiplier, elapsed_sim_minutes,
            progress_ratio, current_km, current_speed_kmh, current_station_code,
            next_station_code, eta_next_station_min, eta_destination_min,
            delay_minutes, active_platform, boarding_status, phase
          ) VALUES ($1, $2, FALSE, 120, 0, 0, 0, 0, $3, $4, 15, $5, 0, 1, 'NOT_STARTED', 'SCHEDULED')`,
          [scheduleId, trainId, firstCode, secondCode, def.totalDurationMin]
        );

        for (const runMode of ['LIVE', 'SANDBOX'] as const) {
          const runRes = await client.query<{ id: number }>(
            `INSERT INTO train_runs (
              schedule_id, train_id, run_date, run_mode, is_running, speed_multiplier,
              elapsed_sim_minutes, progress_ratio, current_km, current_speed_kmh,
              current_station_code, next_station_code, eta_next_station_min, eta_destination_min,
              delay_minutes, active_platform, boarding_status, phase
            ) VALUES ($1, $2, CURRENT_DATE, $3, FALSE, 120, 0, 0, 0, 0, $4, $5, 15, $6, 0, 1, 'NOT_STARTED', 'SCHEDULED')
            ON CONFLICT (schedule_id, run_date, run_mode) DO UPDATE SET updated_at = train_runs.updated_at
            RETURNING id`,
            [scheduleId, trainId, runMode, firstCode, secondCode, def.totalDurationMin]
          );
          const runId = runRes.rows[0].id;
          const depParts = def.departureHHMM.split(':').map((n) => parseInt(n, 10));
          const baseDepMin = (depParts[0] || 0) * 60 + (depParts[1] || 0);
          await client.query(
            `INSERT INTO train_run_stops (
              train_run_id, station_id, stop_sequence,
              scheduled_arrival_min, scheduled_departure_min,
              estimated_arrival_min, estimated_departure_min,
              assigned_platform, assigned_gate, boarding_window_status, stop_status, distance_km
            )
            SELECT $1, ts.station_id, ts.stop_sequence,
                   $3 + ts.arrival_offset_min, $3 + ts.departure_offset_min,
                   $3 + ts.arrival_offset_min, $3 + ts.departure_offset_min,
                   ts.default_platform, ts.default_gate, 'NOT_OPEN', 'PENDING', ts.distance_km
            FROM train_stops ts
            WHERE ts.schedule_id = $2
            ON CONFLICT (train_run_id, stop_sequence) DO NOTHING`,
            [runId, scheduleId, baseDepMin]
          );
        }
      }
    }

    // 4. Demo Passenger + Operations User
    const demoPassHash = await bcrypt.hash('DemoPass@2026', 10);
    const opsPassHash = await bcrypt.hash('OpsAdmin@2026', 10);

    const demoUserRes = await client.query<{ id: string }>(
      `INSERT INTO users (email, phone, password_hash, full_name, is_guest, role, preferred_language)
       VALUES ('aarav.mehta@mahsr-demo.in', '+91 98201 44510', $1, 'Aarav Mehta', FALSE, 'PASSENGER', 'en')
       ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [demoPassHash]
    );
    const demoUserId = demoUserRes.rows[0].id;

    await client.query(
      `INSERT INTO users (email, phone, password_hash, full_name, is_guest, role, preferred_language)
       VALUES ('ops.control@mahsr-demo.in', '+91 98200 00001', $1, 'NHSRCL Operations Control', FALSE, 'OPERATIONS_ADMIN', 'en')
       ON CONFLICT (email) DO NOTHING`,
      [opsPassHash]
    );

    // 5. Seed sample occupied seats (from a synthetic co-passenger) on today's & tomorrow's trains so seat map looks realistic
    const coPassengerRes = await client.query<{ id: string }>(
      `INSERT INTO users (email, phone, password_hash, full_name, is_guest, role)
       VALUES ('sample.occupant@mahsr-demo.in', '+91 90000 00000', $1, 'Riya Patel', FALSE, 'PASSENGER')
       ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [demoPassHash]
    );
    const coPassengerId = coPassengerRes.rows[0].id;

    const existingSampleBookings = await client.query<{ count: string }>(
      'SELECT COUNT(*) as count FROM bookings WHERE user_id = $1',
      [coPassengerId]
    );

    if (parseInt(existingSampleBookings.rows[0].count, 10) === 0) {
      const today = new Date();
      const tomorrow = new Date(today.getTime() + 86400000);
      const dates = [
        today.toISOString().slice(0, 10),
        tomorrow.toISOString().slice(0, 10),
      ];

      const schedulesRes = await client.query<{ id: number; train_id: number }>(
        'SELECT id, train_id FROM schedules ORDER BY id LIMIT 4'
      );

      const mumId = stationIdByCode.get('MUM')!;
      const sbrId = stationIdByCode.get('SBR')!;

      for (const sched of schedulesRes.rows) {
        // Pick 6 deterministic seats across C1, E1, B1 to mark as already occupied
        const seatsRes = await client.query<{
          seat_id: number;
          coach_code: string;
          seat_number: string;
        }>(
          `SELECT s.id as seat_id, c.coach_code, s.seat_number
           FROM seats s
           JOIN coaches c ON c.id = s.coach_id
           WHERE c.train_id = $1 AND (
             (c.coach_code = 'C1' AND s.seat_number IN ('1A','2B','3E','4D')) OR
             (c.coach_code = 'E1' AND s.seat_number IN ('1A','2D')) OR
             (c.coach_code = 'B1' AND s.seat_number IN ('1A','3C'))
           )`,
          [sched.train_id]
        );

        for (const d of dates) {
          const runInsert = await client.query<{ id: number }>(
            `INSERT INTO train_runs (
              schedule_id, train_id, run_date, run_mode, is_running, speed_multiplier,
              elapsed_sim_minutes, progress_ratio, current_km, current_speed_kmh,
              eta_next_station_min, eta_destination_min, delay_minutes, active_platform, boarding_status, phase
            )
            SELECT s.id, s.train_id, $2::date, 'LIVE', FALSE, 120, 0, 0, 0, 0, 15, s.duration_minutes, 0, 1, 'NOT_STARTED', 'SCHEDULED'
            FROM schedules s WHERE s.id = $1
            ON CONFLICT (schedule_id, run_date, run_mode) DO UPDATE SET updated_at = train_runs.updated_at
            RETURNING id`,
            [sched.id, d]
          );
          const runId = runInsert.rows[0].id;
          await client.query(
            `INSERT INTO train_run_stops (
              train_run_id, station_id, stop_sequence,
              scheduled_arrival_min, scheduled_departure_min,
              estimated_arrival_min, estimated_departure_min,
              assigned_platform, assigned_gate, boarding_window_status, stop_status, distance_km
            )
            SELECT $1, ts.station_id, ts.stop_sequence,
                   (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.arrival_offset_min,
                   (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.departure_offset_min,
                   (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.arrival_offset_min,
                   (SPLIT_PART(s.departure_time_ist, ':', 1)::int * 60 + SPLIT_PART(s.departure_time_ist, ':', 2)::int) + ts.departure_offset_min,
                   ts.default_platform, ts.default_gate, 'NOT_OPEN', 'PENDING', ts.distance_km
            FROM train_stops ts
            JOIN schedules s ON s.id = ts.schedule_id
            WHERE ts.schedule_id = $2
            ON CONFLICT (train_run_id, stop_sequence) DO NOTHING`,
            [runId, sched.id]
          );

          const stopBoundsRes = await client.query<{ min_seq: number; max_seq: number }>(
            `SELECT MIN(stop_sequence) as min_seq, MAX(stop_sequence) as max_seq
             FROM train_stops WHERE schedule_id = $1`,
            [sched.id]
          );
          const originSeq = stopBoundsRes.rows[0]?.min_seq ?? 1;
          const destSeq = stopBoundsRes.rows[0]?.max_seq ?? 2;

          const ref = `MH${sched.id}${d.replace(/-/g, '').slice(4)}${Math.floor(10 + Math.random() * 89)}`;
          const bRes = await client.query<{ id: string }>(
            `INSERT INTO bookings (
              booking_ref, user_id, schedule_id, train_run_id, origin_station_id, destination_station_id,
              origin_stop_sequence, destination_stop_sequence,
              travel_date, coach_class, journey_state, total_fare_inr, fare_breakdown,
              assigned_platform, boarding_gate, boarding_status
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'STANDARD','BOOKED',18000,'{"illustrative":true}'::jsonb,1,'G-BKC-1','NOT_STARTED')
            RETURNING id`,
            [ref, coPassengerId, sched.id, runId, mumId, sbrId, originSeq, destSeq, d]
          );

          for (const st of seatsRes.rows) {
            await client.query(
              `INSERT INTO passengers (booking_id, full_name, age, gender, id_type, id_last4, seat_id, coach_code, seat_number, passenger_fare_inr)
               VALUES ($1, 'Corridor Passenger', 31, 'OTHER', 'AADHAAR', '4210', $2, $3, $4, 2250)`,
              [bRes.rows[0].id, st.seat_id, st.coach_code, st.seat_number]
            );
            for (let seg = originSeq; seg < destSeq; seg++) {
              await client.query(
                `INSERT INTO booking_seat_segments (train_run_id, seat_id, segment_index, booking_id)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (train_run_id, seat_id, segment_index) DO NOTHING`,
                [runId, st.seat_id, seg, bRes.rows[0].id]
              );
            }
          }
        }
      }
    }

    console.log(`[Seed] Seeded 12 MAHSR stations, ${TRAIN_DEFS.length} trains, coaches, seats, and demo user (${demoUserId}).`);
  });
}

if (require.main === module) {
  seedDatabase()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[Seed] Failed:', err);
      await pool.end();
      process.exit(1);
    });
}
