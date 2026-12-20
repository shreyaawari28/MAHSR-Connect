import crypto from 'crypto';
import {
  JourneyShareLinkDto,
  JourneyState,
  PublicSharedJourneyDto,
  RunMode,
  TelemetrySource,
  TrainPhase,
} from '@pravaha/contracts';
import { query } from '../../db/pool';

function createHttpError(
  message: string,
  statusCode: number,
  code?: string
): Error & { statusCode: number; code?: string } {
  const err = new Error(message) as Error & { statusCode: number; code?: string };
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

interface ShareLinkDbRow {
  id: string;
  booking_id: string;
  created_by_user_id: string;
  token_hash: string;
  label: string | null;
  expires_at: string;
  revoked_at: string | null;
  last_accessed_at: string | null;
  access_count: number;
  created_at: string;
}

function mapShareLinkRow(r: ShareLinkDbRow): JourneyShareLinkDto {
  const active = !r.revoked_at && new Date(r.expires_at).getTime() > Date.now();
  return {
    id: r.id,
    bookingId: r.booking_id,
    label: r.label,
    expiresAt: r.expires_at,
    revokedAt: r.revoked_at,
    lastAccessedAt: r.last_accessed_at,
    accessCount: r.access_count,
    createdAt: r.created_at,
    isActive: active,
  };
}

export class JourneySharingService {
  async createShareLink(
    bookingId: string,
    userId: string,
    options: { expiresInHours: number; label?: string },
    publicWebOrigin: string
  ): Promise<{ shareLink: JourneyShareLinkDto; shareToken: string; shareUrl: string }> {
    const bRes = await query<{
      id: string;
      user_id: string;
      journey_state: JourneyState;
    }>(`SELECT id, user_id, journey_state FROM bookings WHERE id = $1`, [bookingId]);

    if (bRes.rowCount === 0) {
      throw createHttpError('Booking not found', 404);
    }
    const booking = bRes.rows[0];
    if (booking.user_id !== userId) {
      throw createHttpError('Not authorized to share this booking', 403);
    }
    if (booking.journey_state === 'CANCELLED' || booking.journey_state === 'COMPLETED') {
      throw createHttpError(`Cannot create share link for ${booking.journey_state} booking`, 409);
    }

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const digest = hashToken(rawToken);
    const clampedHours = Math.max(0.25, Math.min(48, options.expiresInHours));
    const expiresAt = new Date(Date.now() + clampedHours * 3600 * 1000).toISOString();

    const ins = await query<ShareLinkDbRow>(
      `INSERT INTO journey_share_links (booking_id, created_by_user_id, token_hash, label, expires_at)
       VALUES ($1, $2, $3, $4, $5::timestamptz)
       RETURNING *`,
      [bookingId, userId, digest, options.label ?? null, expiresAt]
    );

    const shareLink = mapShareLinkRow(ins.rows[0]);
    const cleanOrigin = publicWebOrigin.replace(/\/$/, '');
    return {
      shareLink,
      shareToken: rawToken,
      shareUrl: `${cleanOrigin}/track/${rawToken}`,
    };
  }

  async listBookingShareLinks(bookingId: string, userId: string): Promise<JourneyShareLinkDto[]> {
    const bRes = await query<{ user_id: string }>(`SELECT user_id FROM bookings WHERE id = $1`, [
      bookingId,
    ]);
    if (bRes.rowCount === 0) {
      throw createHttpError('Booking not found', 404);
    }
    if (bRes.rows[0].user_id !== userId) {
      throw createHttpError('Not authorized to view share links for this booking', 403);
    }

    const rows = await query<ShareLinkDbRow>(
      `SELECT * FROM journey_share_links WHERE booking_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [bookingId]
    );
    return rows.rows.map(mapShareLinkRow);
  }

  async revokeShareLink(shareLinkId: string, userId: string): Promise<JourneyShareLinkDto> {
    const res = await query<ShareLinkDbRow>(
      `UPDATE journey_share_links
       SET revoked_at = COALESCE(revoked_at, NOW())
       WHERE id = $1 AND created_by_user_id = $2
       RETURNING *`,
      [shareLinkId, userId]
    );
    if (res.rowCount === 0) {
      const exists = await query(`SELECT id FROM journey_share_links WHERE id = $1`, [shareLinkId]);
      if ((exists.rowCount ?? 0) > 0) {
        throw createHttpError('Not authorized to revoke this share link', 403);
      }
      throw createHttpError('Share link not found', 404);
    }
    return mapShareLinkRow(res.rows[0]);
  }

  async getPublicSharedJourney(rawToken: string): Promise<PublicSharedJourneyDto> {
    if (!rawToken || rawToken.length < 16 || rawToken.length > 128) {
      throw createHttpError('Invalid share token', 404, 'SHARE_LINK_INVALID');
    }

    const digest = hashToken(rawToken);
    const res = await query<{
      share_id: string;
      expires_at: string;
      revoked_at: string | null;
      journey_state: JourneyState;
      travel_date: string;
      train_number: string;
      train_name: string;
      origin_code: string;
      origin_name: string;
      dest_code: string;
      dest_name: string;
      departure_time_ist: string;
      arrival_time_ist: string;
      run_mode: RunMode;
      telemetry_source: TelemetrySource;
      run_phase: TrainPhase;
      progress_ratio: string;
      current_km: string;
      current_speed_kmh: number;
      current_station_code: string | null;
      next_station_code: string | null;
      eta_next_station_min: string;
      eta_destination_min: string;
      delay_minutes: number;
      run_updated_at: string;
      dest_platform: number | null;
    }>(
      `SELECT l.id AS share_id, l.expires_at, l.revoked_at,
              b.journey_state, TO_CHAR(b.travel_date, 'YYYY-MM-DD') AS travel_date,
              t.train_number, t.train_name,
              os.code AS origin_code, os.name AS origin_name,
              ds.code AS dest_code, ds.name AS dest_name,
              s.departure_time_ist, s.arrival_time_ist,
              tr.run_mode, tr.telemetry_source, tr.phase AS run_phase,
              tr.progress_ratio, tr.current_km, tr.current_speed_kmh,
              tr.current_station_code, tr.next_station_code,
              tr.eta_next_station_min, tr.eta_destination_min, tr.delay_minutes,
              tr.updated_at AS run_updated_at,
              dts.assigned_platform AS dest_platform
       FROM journey_share_links l
       JOIN bookings b ON b.id = l.booking_id
       JOIN stations os ON os.id = b.origin_station_id
       JOIN stations ds ON ds.id = b.destination_station_id
       JOIN schedules s ON s.id = b.schedule_id
       JOIN trains t ON t.id = s.train_id
       JOIN train_runs tr ON tr.id = b.train_run_id
       LEFT JOIN train_run_stops dts ON dts.train_run_id = tr.id AND dts.station_id = b.destination_station_id
       WHERE l.token_hash = $1`,
      [digest]
    );

    if (res.rowCount === 0) {
      throw createHttpError('Shared journey link not found', 404, 'SHARE_LINK_NOT_FOUND');
    }

    const row = res.rows[0];
    if (row.revoked_at) {
      throw createHttpError('Shared journey link has been revoked by passenger', 410, 'SHARE_LINK_REVOKED');
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw createHttpError('Shared journey link has expired', 410, 'SHARE_LINK_EXPIRED');
    }

    await query(
      `UPDATE journey_share_links
       SET last_accessed_at = NOW(), access_count = access_count + 1
       WHERE id = $1`,
      [row.share_id]
    );

    // Privacy-strict projection: zero PII, bookingRef, QR, phone, email, seats, or passenger checkpoints
    return {
      trainNumber: row.train_number,
      trainName: row.train_name,
      originCode: row.origin_code,
      originName: row.origin_name,
      destinationCode: row.dest_code,
      destinationName: row.dest_name,
      travelDate: row.travel_date,
      runMode: row.run_mode,
      telemetrySource: row.telemetry_source,
      isSimulated: row.telemetry_source === 'VIRTUAL_ENGINE',
      journeyState: row.journey_state,
      runPhase: row.run_phase,
      progressRatio: Number(row.progress_ratio),
      currentKm: Number(row.current_km),
      currentSpeedKmh: row.current_speed_kmh,
      currentStationCode: row.current_station_code,
      nextStationCode: row.next_station_code,
      etaNextStationMin: Number(row.eta_next_station_min),
      etaDestinationMin: Number(row.eta_destination_min),
      delayMinutes: row.delay_minutes,
      destinationPlatform: row.dest_platform,
      scheduledDepartureIst: row.departure_time_ist,
      scheduledArrivalIst: row.arrival_time_ist,
      lastUpdatedAt: row.run_updated_at,
      shareExpiresAt: row.expires_at,
    };
  }
}

export const journeySharingService = new JourneySharingService();
