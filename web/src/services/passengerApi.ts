import type { CoachClass, LanguageCode, RunMode } from '@pravaha/contracts';
import { ENV } from '../config/env';
import { ApiError } from './apiClient';

export interface PassengerUser {
  id: string;
  email: string | null;
  emailVerified?: boolean;
  phone: string | null;
  phoneVerified?: boolean;
  fullName: string;
  isGuest: boolean;
  role: 'PASSENGER' | 'OPERATIONS_ADMIN';
  preferredLanguage: LanguageCode;
  notificationPrefs?: Record<string, boolean>;
  accessibilityPrefs?: Record<string, boolean>;
}

export interface PassengerStation {
  id: number;
  code: string;
  name: string;
  shortName: string;
  city: string;
  state: string;
  sequenceOrder: number;
  kmFromMumbai: number;
  platformCount: number;
}

export interface TrainSearchItem {
  scheduleId: number;
  trainId: number;
  trainNumber: string;
  trainName: string;
  serviceType: string;
  direction: 'NORTHBOUND' | 'SOUTHBOUND';
  origin: { code: string; name?: string; departureTime: string; platform: number; gate: string };
  destination: { code: string; name?: string; arrivalTime: string };
  durationMinutes: number;
  fares: { STANDARD: number; EXECUTIVE: number; BUSINESS: number };
  availability: Array<{ coachClass: CoachClass; availableSeats: number; totalSeats: number }>;
}

export interface SeatItem {
  id: number;
  seatNumber: string;
  rowNum: number;
  colLetter: string;
  seatType: 'WINDOW' | 'AISLE' | 'MIDDLE';
  isAccessible: boolean;
  status: 'AVAILABLE' | 'OCCUPIED';
  lockedByMe: boolean;
}

export interface CoachSeatMap {
  id: number;
  coachCode: string;
  coachClass: CoachClass;
  seatCount: number;
  layoutType: string;
  positionIndex: number;
  seats: SeatItem[];
}

export interface PassengerBooking {
  id: string;
  bookingRef: string;
  userId: string;
  trainRunId: number;
  scheduleId: number;
  trainId: number;
  trainNumber: string;
  trainName: string;
  serviceType: string;
  direction: 'NORTHBOUND' | 'SOUTHBOUND';
  travelDate: string;
  origin: { code: string; name: string; city: string; departureTime: string };
  destination: { code: string; name: string; city: string; arrivalTime: string };
  durationMinutes: number;
  coachClass: CoachClass;
  journeyState: 'BOOKED' | 'AT_STATION' | 'BOARDING' | 'ONBOARD' | 'ARRIVING' | 'COMPLETED' | 'CANCELLED';
  totalFareInr: number;
  fareBreakdown: Record<string, unknown>;
  assignedPlatform: number;
  boardingGate: string;
  boardingStatus: string;
  paymentStatus: string;
  assistanceRequested: boolean;
  createdAt: string;
  passengers: Array<{
    id: string;
    fullName: string;
    age: number;
    gender: string;
    idType: string;
    idLast4: string;
    seatId: number;
    coachCode: string;
    seatNumber: string;
    passengerFareInr: number;
    accessibilityNeed: boolean;
  }>;
  ticket: {
    id: string;
    ticketCode: string;
    qrPayload: string;
    qrSignature: string;
    status: 'VALID' | 'USED' | 'CANCELLED';
    issuedAt: string;
  } | null;
  simulation?: {
    trainRunId: number;
    phase: string;
    boardingStatus: string;
    delayMinutes: number;
    activePlatform: number;
  } | null;
}

export class PassengerApiClient {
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

    const res = await fetch(`${ENV.apiBaseUrl}${path}`, { ...options, headers });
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

  login(email: string, password: string) {
    return this.request<{ token: string; user: PassengerUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  register(params: { email: string; password: string; fullName: string; phone?: string }) {
    return this.request<{ token: string; user: PassengerUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  guestLogin(fullName?: string) {
    return this.request<{ token: string; user: PassengerUser }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ fullName: fullName || 'PRAVAHA Guest' }),
    });
  }

  getMe() {
    return this.request<{ user: PassengerUser }>('/api/auth/me');
  }

  updatePreferences(body: Record<string, unknown>) {
    return this.request<{ user: PassengerUser }>('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  getStations() {
    return this.request<{ stations: PassengerStation[] }>('/api/stations');
  }

  searchTrains(params: { from: string; to: string; date: string; passengers: number }) {
    const qs = new URLSearchParams({
      from: params.from,
      to: params.to,
      date: params.date,
      passengers: String(params.passengers),
    });
    return this.request<{
      query: { from: string; to: string; date: string; passengers: number; direction: string };
      trains: TrainSearchItem[];
    }>(`/api/trains/search?${qs.toString()}`);
  }

  getSeats(scheduleId: number, date: string, from: string, to: string, runMode: RunMode = 'LIVE') {
    const qs = new URLSearchParams({ date, from, to, runMode });
    return this.request<{
      scheduleId: number;
      travelDate: string;
      segmentRange: { fromStopSequence: number; toStopSequence: number };
      coaches: CoachSeatMap[];
    }>(`/api/trains/${scheduleId}/seats?${qs.toString()}`);
  }

  lockSeats(body: {
    scheduleId: number;
    travelDate: string;
    seatIds: number[];
    originCode: string;
    destinationCode: string;
    runMode?: RunMode;
  }) {
    return this.request<{
      lockExpiresAt: string;
      expiresInSeconds: number;
      lockedSeatIds: number[];
      trainRunId: number;
    }>('/api/bookings/lock-seats', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  createBooking(
    body: {
      scheduleId: number;
      originCode: string;
      destinationCode: string;
      travelDate: string;
      coachClass: CoachClass;
      idempotencyKey: string;
      runMode?: RunMode;
      passengers: Array<{
        fullName: string;
        age: number;
        gender: 'MALE' | 'FEMALE' | 'OTHER';
        idType: 'AADHAAR' | 'PASSPORT' | 'PAN' | 'DRIVING_LICENSE';
        idLast4: string;
        seatId: number;
        accessibilityNeed: boolean;
      }>;
    }
  ) {
    return this.request<{ booking: PassengerBooking }>('/api/bookings', {
      method: 'POST',
      headers: { 'Idempotency-Key': body.idempotencyKey },
      body: JSON.stringify(body),
    });
  }

  listBookings() {
    return this.request<{ bookings: PassengerBooking[] }>('/api/bookings');
  }

  getBooking(id: string) {
    return this.request<{ booking: PassengerBooking }>(`/api/bookings/${id}`);
  }

  cancelBooking(id: string) {
    return this.request<{ booking: PassengerBooking }>(`/api/bookings/${id}/cancel`, {
      method: 'POST',
    });
  }

  createShareLink(bookingId: string) {
    return this.request<{ shareLink: { id: string; shareUrl: string; expiresAt: string } }>(
      `/api/bookings/${bookingId}/share-links`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  }

  getNotifications() {
    return this.request<{
      unreadCount: number;
      notifications: Array<{
        id: string;
        bookingId: string | null;
        eventType: string;
        priority: string;
        title: string;
        body: string;
        isRead: boolean;
        createdAt: string;
      }>;
    }>('/api/notifications');
  }

  markNotificationRead(id: string) {
    return this.request<{ success: boolean }>(`/api/notifications/${id}/read`, {
      method: 'PATCH',
    });
  }

  markAllNotificationsRead() {
    return this.request<{ success: boolean }>('/api/notifications/read-all', {
      method: 'PATCH',
    });
  }

  getSimulatorRun(scheduleId: number, date: string, runMode: RunMode = 'LIVE') {
    const qs = new URLSearchParams({ runDate: date, runMode });
    return this.request<{ state: Record<string, unknown> }>(
      `/api/simulator/${scheduleId}?${qs.toString()}`
    );
  }
}

export const passengerApi = new PassengerApiClient();
