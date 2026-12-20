import { query } from '../../db/pool';
import { operationsRepository } from './operations.repository';

export class OpsRegistryService {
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
    const sortColumns: Record<string, string> = {
      created_at: 'b.created_at',
      travel_date: 'b.travel_date',
      booking_ref: 'b.booking_ref',
      journey_state: 'b.journey_state',
    };
    const orderCol = sortColumns[opts.sortByKey] ?? 'b.created_at';
    const orderDir = opts.sortDir === 'asc' ? 'ASC' : 'DESC';
    const offset = (opts.page - 1) * opts.limit;

    const whereClauses: string[] = [];
    const params: unknown[] = [];

    if (opts.q) {
      params.push(`%${opts.q}%`);
      const idx = params.length;
      whereClauses.push(
        `(b.booking_ref ILIKE $${idx} OR EXISTS (SELECT 1 FROM passengers p WHERE p.booking_id = b.id AND p.full_name ILIKE $${idx}))`
      );
    }
    if (opts.scheduleId !== null) {
      params.push(opts.scheduleId);
      whereClauses.push(`b.schedule_id = $${params.length}`);
    }
    if (opts.originCode) {
      params.push(opts.originCode);
      whereClauses.push(`orig.code = $${params.length}`);
    }
    if (opts.destinationCode) {
      params.push(opts.destinationCode);
      whereClauses.push(`dest.code = $${params.length}`);
    }
    if (opts.journeyState && opts.journeyState !== 'ALL') {
      params.push(opts.journeyState);
      whereClauses.push(`b.journey_state = $${params.length}`);
    }
    if (opts.boardingStatus && opts.boardingStatus !== 'ALL') {
      params.push(opts.boardingStatus);
      whereClauses.push(`COALESCE(tr.boarding_status, b.boarding_status) = $${params.length}`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*) as total
       FROM bookings b
       JOIN stations orig ON orig.id = b.origin_station_id
       JOIN stations dest ON dest.id = b.destination_station_id
       LEFT JOIN train_runs tr ON tr.id = b.train_run_id
       ${whereSql}`,
      params
    );

    const rowsRes = await query(
      `SELECT
         b.id, b.booking_ref, b.schedule_id, b.train_run_id, b.travel_date, b.coach_class, b.journey_state,
         b.total_fare_inr, b.assigned_platform, b.boarding_gate,
         COALESCE(tr.boarding_status, b.boarding_status) as effective_boarding_status,
         b.payment_status, b.assistance_requested, b.created_at,
         t.train_number, t.train_name,
         orig.code as origin_code, orig.name as origin_name,
         dest.code as destination_code, dest.name as destination_name,
         tk.ticket_code, tk.status as ticket_status,
         (
           SELECT json_agg(json_build_object(
             'id', p.id,
             'fullName', p.full_name,
             'age', p.age,
             'gender', p.gender,
             'idLast4', p.id_last4,
             'coachCode', p.coach_code,
             'seatNumber', p.seat_number,
             'accessibilityNeed', p.accessibility_need
           ) ORDER BY p.coach_code, p.seat_number)
           FROM passengers p WHERE p.booking_id = b.id
         ) as passengers
       FROM bookings b
       JOIN schedules s ON s.id = b.schedule_id
       JOIN trains t ON t.id = s.train_id
       JOIN stations orig ON orig.id = b.origin_station_id
       JOIN stations dest ON dest.id = b.destination_station_id
       LEFT JOIN tickets tk ON tk.booking_id = b.id
       LEFT JOIN train_runs tr ON tr.id = b.train_run_id
       ${whereSql}
       ORDER BY ${orderCol} ${orderDir}, b.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, opts.limit, offset]
    );

    const total = parseInt(countRes.rows[0]?.total || '0', 10);
    return {
      pagination: {
        page: opts.page,
        limit: opts.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / opts.limit)),
      },
      bookings: rowsRes.rows.map((r) => ({
        id: r.id,
        bookingRef: r.booking_ref,
        scheduleId: r.schedule_id,
        trainNumber: r.train_number,
        trainName: r.train_name,
        originCode: r.origin_code,
        originName: r.origin_name,
        destinationCode: r.destination_code,
        destinationName: r.destination_name,
        travelDate:
          typeof r.travel_date === 'string'
            ? r.travel_date.slice(0, 10)
            : r.travel_date.toISOString().slice(0, 10),
        coachClass: r.coach_class,
        journeyState: r.journey_state,
        boardingStatus: r.effective_boarding_status,
        assignedPlatform: r.assigned_platform,
        boardingGate: r.boarding_gate,
        totalFareInr: r.total_fare_inr,
        paymentStatus: r.payment_status,
        assistanceRequested: r.assistance_requested,
        ticketCode: r.ticket_code,
        ticketStatus: r.ticket_status,
        passengers: r.passengers ?? [],
        createdAt: r.created_at,
      })),
    };
  }

  async getBookingDetail(bookingId: string) {
    const bRes = await query(
      `SELECT b.*, t.train_number, t.train_name,
              orig.code as origin_code, orig.name as origin_name, ts_from.scheduled_departure as departure_time,
              dest.code as destination_code, dest.name as destination_name, ts_to.scheduled_arrival as arrival_time,
              tk.ticket_code, tk.status as ticket_status, tk.issued_at, tk.validated_at
       FROM bookings b
       JOIN schedules s ON s.id = b.schedule_id
       JOIN trains t ON t.id = s.train_id
       JOIN stations orig ON orig.id = b.origin_station_id
       JOIN stations dest ON dest.id = b.destination_station_id
       JOIN train_stops ts_from ON ts_from.schedule_id = b.schedule_id AND ts_from.station_id = b.origin_station_id
       JOIN train_stops ts_to ON ts_to.schedule_id = b.schedule_id AND ts_to.station_id = b.destination_station_id
       LEFT JOIN tickets tk ON tk.booking_id = b.id
       WHERE b.id = $1`,
      [bookingId]
    );
    if (bRes.rowCount === 0) return null;
    const r = bRes.rows[0];
    const [paxRes, histRes, boardRes] = await Promise.all([
      query(
        `SELECT id, full_name, age, gender, id_type, id_last4, coach_code, seat_number, passenger_fare_inr, accessibility_need
         FROM passengers WHERE booking_id = $1`,
        [bookingId]
      ),
      query(
        `SELECT from_state, to_state, reason, triggered_by, created_at
         FROM journey_state_history WHERE booking_id = $1 ORDER BY created_at ASC`,
        [bookingId]
      ),
      query(
        `SELECT boarded_at, gate_scanned, platform_used, verified_by
         FROM boarding_records WHERE booking_id = $1 ORDER BY boarded_at DESC`,
        [bookingId]
      ),
    ]);

    return {
      id: r.id,
      bookingRef: r.booking_ref,
      scheduleId: r.schedule_id,
      trainNumber: r.train_number,
      trainName: r.train_name,
      originCode: r.origin_code,
      originName: r.origin_name,
      departureTime: r.departure_time,
      destinationCode: r.destination_code,
      destinationName: r.destination_name,
      arrivalTime: r.arrival_time,
      travelDate:
        typeof r.travel_date === 'string'
          ? r.travel_date.slice(0, 10)
          : r.travel_date.toISOString().slice(0, 10),
      coachClass: r.coach_class,
      journeyState: r.journey_state,
      boardingStatus: r.boarding_status,
      assignedPlatform: r.assigned_platform,
      boardingGate: r.boarding_gate,
      totalFareInr: r.total_fare_inr,
      assistanceRequested: r.assistance_requested,
      assistanceNote: r.assistance_note,
      ticket: r.ticket_code
        ? {
            ticketCode: r.ticket_code,
            status: r.ticket_status,
            issuedAt: r.issued_at,
            validatedAt: r.validated_at,
          }
        : null,
      passengers: paxRes.rows.map((p) => ({
        id: p.id,
        fullName: p.full_name,
        age: p.age,
        gender: p.gender,
        idType: p.id_type,
        idLast4: p.id_last4,
        coachCode: p.coach_code,
        seatNumber: p.seat_number,
        fareInr: p.passenger_fare_inr,
        accessibilityNeed: p.accessibility_need,
      })),
      journeyHistory: histRes.rows,
      boardingRecords: boardRes.rows,
    };
  }

  async getAnalytics() {
    const [bookingAggRes, bookingRevenueRes, eventAggRes] =
      await operationsRepository.fetchAnalyticsAggregations();

    const bookingByState: Record<string, number> = {};
    for (const row of bookingAggRes.rows) {
      bookingByState[row.journey_state] = parseInt(row.count, 10);
    }

    const eventCounts: Record<string, number> = {};
    let totalEventsCount = 0;
    for (const row of eventAggRes.rows) {
      const cnt = parseInt(row.count, 10);
      eventCounts[row.event_type] = cnt;
      totalEventsCount += cnt;
    }

    const revRow = bookingRevenueRes.rows[0];
    return {
      bookingSummary: {
        totalRecords: parseInt(revRow?.total_records || '0', 10),
        nonCancelledCount: parseInt(revRow?.non_cancelled_count || '0', 10),
        totalRevenueInr: parseInt(revRow?.total_revenue_inr || '0', 10),
        byJourneyState: bookingByState,
      },
      eventSummary: {
        totalEvents: totalEventsCount,
        byEventType: eventCounts,
      },
      generatedAt: new Date().toISOString(),
    };
  }
}

export const opsRegistryService = new OpsRegistryService();
