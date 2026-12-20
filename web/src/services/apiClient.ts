import type {
  PublicSharedJourneyDto,
  RunMode,
  SimulationClockDto,
  StationNavEdgeDto,
} from '@pravaha/contracts';
import { ENV } from '../config/env';
import {
  GateScanResponse,
  OpsAnalyticsResponse,
  OpsAnnouncement,
  OpsBookingRecord,
  OpsEventRecord,
  OpsOverviewResponse,
  OpsTrainDetail,
  OpsTrainSummary,
  OperatorUser,
  PlatformCardData,
  PlatformTrainItem,
  SimulationSnapshot,
  Station,
} from '../types/operations';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly payload?: Record<string, unknown>;

  constructor(message: string, status: number, payload?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = payload?.code as string | undefined;
    this.payload = payload;
  }
}

export class OperationsApiClient {
  private token: string | null = null;
  private onUnauthorized: (() => void) | null = null;

  setToken(token: string | null) {
    this.token = token;
  }

  setUnauthorizedHandler(handler: (() => void) | null) {
    this.onUnauthorized = handler;
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    const res = await fetch(`${ENV.apiBaseUrl}${path}`, {
      ...options,
      headers,
    });

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: text || 'Unexpected server response' };
    }

    if (!res.ok) {
      if (res.status === 401 && this.onUnauthorized) {
        this.onUnauthorized();
      }
      throw new ApiError(
        (json.error as string) || (json.message as string) || `Request failed (${res.status})`,
        res.status,
        json
      );
    }

    return json as T;
  }

  // Auth
  login(email: string, password: string) {
    return this.request<{ token: string; user: OperatorUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  getMe() {
    return this.request<{ user: OperatorUser }>('/api/auth/me');
  }

  // Stations (single source of truth)
  getStations() {
    return this.request<{ corridor: string; totalDistanceKm: number; stations: Station[] }>(
      '/api/stations'
    );
  }

  // Operations Overview & Trains
  getOverview() {
    return this.request<OpsOverviewResponse>('/api/operations/overview');
  }

  getTrains() {
    return this.request<{ trains: OpsTrainSummary[]; clock?: SimulationClockDto }>('/api/operations/trains');
  }

  getTrainDetail(scheduleId: number) {
    return this.request<{ train: OpsTrainDetail }>(`/api/operations/trains/${scheduleId}`);
  }

  // Platform Management
  getPlatforms(stationCode: string) {
    return this.request<{
      runDate?: string;
      runMode?: 'LIVE' | 'SANDBOX';
      station: {
        id: number;
        code: string;
        name: string;
        shortName: string;
        platformCount: number;
        isUnderground: boolean;
        gatePrefix: string;
      };
      platforms: PlatformCardData[];
      stationTrains: PlatformTrainItem[];
    }>(`/api/operations/platforms?stationCode=${encodeURIComponent(stationCode)}`);
  }

  assignPlatform(payload: {
    scheduleId: number;
    stationCode: string;
    newPlatform: number;
    newGate?: string;
    runDate?: string;
    runMode?: 'LIVE' | 'SANDBOX';
    trainRunId?: number;
  }) {
    return this.request<{
      success: boolean;
      stationCode: string;
      scheduleId: number;
      newPlatform: number;
      newGate: string;
      simulation: SimulationSnapshot;
    }>('/api/operations/platforms/assign', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Bookings
  getBookings(params: {
    q?: string;
    scheduleId?: string;
    originCode?: string;
    destinationCode?: string;
    journeyState?: string;
    boardingStatus?: string;
    sortBy?: string;
    sortDir?: string;
    page?: number;
    limit?: number;
  }) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '' && v !== 'ALL') {
        qs.set(k, String(v));
      }
    });
    return this.request<{
      pagination: { page: number; limit: number; total: number; totalPages: number };
      bookings: OpsBookingRecord[];
    }>(`/api/operations/bookings?${qs.toString()}`);
  }

  getBookingDetail(id: string) {
    return this.request<{ booking: Record<string, unknown> }>(`/api/operations/bookings/${id}`);
  }

  // QR Gate Scanner
  scanGateTicket(payload: {
    qrPayload?: string;
    bookingRef?: string;
    expectedScheduleId?: number;
    gateId?: string;
    autoOpenBoarding?: boolean;
  }) {
    return this.request<GateScanResponse>('/api/operations/gate/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Announcements
  getAnnouncements() {
    return this.request<{ announcements: OpsAnnouncement[] }>('/api/operations/announcements');
  }

  createAnnouncement(payload: {
    title: string;
    message: string;
    announcementType: string;
    scheduleId?: number | null;
    stationCode?: string | null;
    targetAudience: string;
    priority: 'NORMAL' | 'HIGH' | 'CRITICAL';
  }) {
    return this.request<{ announcement: OpsAnnouncement }>('/api/operations/announcements', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Operational Analytics (Full Server-Side Aggregation)
  getAnalytics() {
    return this.request<OpsAnalyticsResponse>('/api/operations/analytics');
  }

  // Operational Event Audit Log
  getEvents(params?: { scheduleId?: number; eventType?: string }) {
    const qs = new URLSearchParams();
    if (params?.scheduleId) qs.set('scheduleId', String(params.scheduleId));
    if (params?.eventType && params.eventType !== 'ALL') qs.set('eventType', params.eventType);
    return this.request<{ events: OpsEventRecord[] }>(`/api/operations/events?${qs.toString()}`);
  }

  // Shared Backend Train Simulator & Centralized Clock Controls (Role-Protected)
  getSimulatorClock(environment: RunMode = 'LIVE') {
    return this.request<{ clock: SimulationClockDto }>(
      `/api/operations/simulator/clock?environment=${environment}`
    );
  }

  startSimulatorClock(params: {
    environment?: RunMode;
    activeRunDate?: string;
    speedMultiplier?: number;
    simMinutesSinceMidnight?: number;
  }) {
    return this.request<{ clock: SimulationClockDto }>('/api/operations/simulator/clock/start', {
      method: 'POST',
      body: JSON.stringify({ environment: 'LIVE', ...params }),
    });
  }

  pauseSimulatorClock(environment: RunMode = 'LIVE') {
    return this.request<{ clock: SimulationClockDto }>('/api/operations/simulator/clock/pause', {
      method: 'POST',
      body: JSON.stringify({ environment }),
    });
  }

  resetSimulatorClock(params: {
    environment?: RunMode;
    activeRunDate?: string;
    simMinutesSinceMidnight?: number;
  }) {
    return this.request<{ clock: SimulationClockDto }>('/api/operations/simulator/clock/reset', {
      method: 'POST',
      body: JSON.stringify({ environment: 'LIVE', ...params }),
    });
  }

  setSimulatorClockSpeed(environment: RunMode = 'LIVE', speedMultiplier: number) {
    return this.request<{ clock: SimulationClockDto }>('/api/operations/simulator/clock/speed', {
      method: 'POST',
      body: JSON.stringify({ environment, speedMultiplier }),
    });
  }

  advanceSimulatorClock(environment: RunMode = 'LIVE', deltaSimMinutes: number) {
    return this.request<{ clock: SimulationClockDto; updatedRuns: SimulationSnapshot[] }>(
      '/api/operations/simulator/clock/advance',
      {
        method: 'POST',
        body: JSON.stringify({ environment, deltaSimMinutes }),
      }
    );
  }

  startSimulator(
    scheduleId: number,
    speedMultiplier?: number,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/start`,
      {
        method: 'POST',
        body: JSON.stringify({ speedMultiplier, ...(scope ?? {}) }),
      }
    );
  }

  pauseSimulator(
    scheduleId: number,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/pause`,
      {
        method: 'POST',
        body: JSON.stringify(scope ?? {}),
      }
    );
  }

  resetSimulator(
    scheduleId: number,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/reset`,
      {
        method: 'POST',
        body: JSON.stringify(scope ?? {}),
      }
    );
  }

  setSimulatorSpeed(
    scheduleId: number,
    speedMultiplier: number,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/speed`,
      {
        method: 'POST',
        body: JSON.stringify({ speedMultiplier, ...(scope ?? {}) }),
      }
    );
  }

  advanceSimulator(
    scheduleId: number,
    deltaSimMinutes: number,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/advance`,
      {
        method: 'POST',
        body: JSON.stringify({ deltaSimMinutes, ...(scope ?? {}) }),
      }
    );
  }

  openBoarding(
    scheduleId: number,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/open-boarding`,
      {
        method: 'POST',
        body: JSON.stringify(scope ?? {}),
      }
    );
  }

  triggerDelay(
    scheduleId: number,
    delayMinutes: number,
    reason: string,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/delay`,
      {
        method: 'POST',
        body: JSON.stringify({ delayMinutes, reason, ...(scope ?? {}) }),
      }
    );
  }

  triggerApproach(
    scheduleId: number,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/trigger-approach`,
      {
        method: 'POST',
        body: JSON.stringify(scope ?? {}),
      }
    );
  }

  cancelSimulatorRun(
    scheduleId: number,
    reason?: string,
    scope?: { runDate?: string; runMode?: RunMode; trainRunId?: number }
  ) {
    return this.request<{ simulation: SimulationSnapshot }>(
      `/api/operations/simulator/${scheduleId}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ ...(reason ? { reason } : {}), ...(scope ?? {}) }),
      }
    );
  }

  getStationNavigationEdges(stationCode: string) {
    return this.request<{
      stationCode: string;
      stationName: string;
      isIllustrativeLayout: boolean;
      edges: StationNavEdgeDto[];
    }>(`/api/operations/stations/${stationCode}/navigation-edges`);
  }

  updateNavigationEdge(
    edgeId: number,
    patch: { isTemporarilyClosed?: boolean; isOperational?: boolean; closureReason?: string | null }
  ) {
    return this.request<{ edge: StationNavEdgeDto }>(
      `/api/operations/navigation/edges/${edgeId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
  }

  getPublicSharedJourney(token: string) {
    return this.request<{ sharedJourney: PublicSharedJourneyDto }>(`/api/share/${token}`);
  }

  getReplayEvents(afterSeq: number) {
    return this.request<{
      latestSeq: number;
      events: Array<{
        eventId?: string;
        eventSeq?: number;
        eventType: string;
        scheduleId?: number;
        trainRunId?: number;
        timestamp: string;
        payload: Record<string, unknown>;
      }>;
    }>(`/api/realtime/events?afterSeq=${Math.max(0, afterSeq)}`);
  }
}

export const opsApi = new OperationsApiClient();
