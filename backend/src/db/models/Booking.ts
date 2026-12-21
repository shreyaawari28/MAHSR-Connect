import crypto from 'node:crypto';
import {
  BoardingStatus,
  CoachClass,
  Gender,
  JourneyState,
  PassengerCheckpoint,
  PassengerIdType,
  RunMode,
  TicketStatus,
} from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface IBookingPassenger {
  passengerId: string;
  fullName: string;
  age: number;
  gender: Gender;
  idType: PassengerIdType;
  idLast4: string;
  seatId: number;
  coachCode: string;
  coachPosition?: number;
  seatNumber: string;
  passengerFareInr: number;
  accessibilityNeed: boolean;
}

export interface ITicketSnapshot {
  ticketId: string;
  ticketCode: string;
  qrPayload: string;
  qrSignature: string;
  status: TicketStatus;
  issuedAt: Date;
  validatedAt?: Date | null;
}

export interface IBooking {
  _id: string;
  bookingRef: string;
  userId: string;
  scheduleId: number;
  trainId?: number;
  trainRunId: number;
  runMode: RunMode;
  originStationId: number;
  destinationStationId: number;
  originCode: string;
  destinationCode: string;
  originStopSequence: number;
  destinationStopSequence: number;
  travelDate: string;
  coachClass: CoachClass;
  journeyState: JourneyState;
  totalFareInr: number;
  fareBreakdown: Record<string, unknown>;
  assignedPlatform: number;
  boardingGate: string;
  boardingStatus: BoardingStatus;
  paymentStatus: string;
  assistanceRequested: boolean;
  assistanceNote?: string | null;
  idempotencyKey?: string;
  idempotencyPayloadHash?: string;
  currentCheckpoint: PassengerCheckpoint;
  checkpointUpdatedAt?: Date | null;
  passengers: IBookingPassenger[];
  ticket?: ITicketSnapshot | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const bookingPassengerSchema = new Schema<IBookingPassenger>(
  {
    passengerId: { type: String, required: true, default: () => crypto.randomUUID() },
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    age: { type: Number, required: true, min: 1, max: 120 },
    gender: { type: String, required: true, enum: ['MALE', 'FEMALE', 'OTHER'] },
    idType: {
      type: String,
      required: true,
      enum: ['AADHAAR', 'PASSPORT', 'PAN', 'DRIVING_LICENSE'],
      default: 'AADHAAR',
    },
    idLast4: { type: String, required: true, default: '0000', match: /^\d{4}$/ },
    seatId: { type: Number, required: true, min: 1 },
    coachCode: { type: String, required: true, trim: true, maxlength: 10 },
    coachPosition: { type: Number, min: 1 },
    seatNumber: { type: String, required: true, trim: true, maxlength: 10 },
    passengerFareInr: { type: Number, required: true, min: 0 },
    accessibilityNeed: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const ticketSnapshotSchema = new Schema<ITicketSnapshot>(
  {
    ticketId: { type: String, required: true, default: () => crypto.randomUUID() },
    ticketCode: { type: String, required: true, trim: true, maxlength: 32 },
    qrPayload: { type: String, required: true },
    qrSignature: { type: String, required: true, maxlength: 128 },
    status: {
      type: String,
      required: true,
      enum: ['VALID', 'USED', 'CANCELLED'],
      default: 'VALID',
    },
    issuedAt: { type: Date, required: true, default: () => new Date() },
    validatedAt: { type: Date, default: null },
  },
  { _id: false }
);

const bookingSchema = new Schema<IBooking>(
  {
    _id: { type: String, default: () => crypto.randomUUID() },
    bookingRef: { type: String, required: true, trim: true, uppercase: true, maxlength: 16 },
    userId: { type: String, required: true, index: false },
    scheduleId: { type: Number, required: true, min: 1 },
    trainId: { type: Number, min: 1 },
    trainRunId: { type: Number, required: true, min: 1 },
    runMode: { type: String, required: true, enum: ['LIVE', 'SANDBOX'], default: 'LIVE' },
    originStationId: { type: Number, required: true, min: 1 },
    destinationStationId: { type: Number, required: true, min: 1 },
    originCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    destinationCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    originStopSequence: { type: Number, required: true, min: 1 },
    destinationStopSequence: { type: Number, required: true, min: 2 },
    travelDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    coachClass: {
      type: String,
      required: true,
      enum: ['BUSINESS', 'EXECUTIVE', 'STANDARD'],
    },
    journeyState: {
      type: String,
      required: true,
      enum: ['BOOKED', 'AT_STATION', 'BOARDING', 'ONBOARD', 'ARRIVING', 'COMPLETED', 'CANCELLED'],
      default: 'BOOKED',
    },
    totalFareInr: { type: Number, required: true, min: 0 },
    fareBreakdown: { type: Schema.Types.Mixed, required: true, default: {} },
    assignedPlatform: { type: Number, required: true, min: 1 },
    boardingGate: { type: String, required: true, trim: true, maxlength: 20 },
    boardingStatus: {
      type: String,
      required: true,
      enum: ['NOT_STARTED', 'OPEN', 'COMPLETED'],
      default: 'NOT_STARTED',
    },
    paymentStatus: { type: String, required: true, default: 'CONFIRMED', maxlength: 20 },
    assistanceRequested: { type: Boolean, required: true, default: false },
    assistanceNote: { type: String, default: null },
    idempotencyKey: { type: String, trim: true, maxlength: 120 },
    idempotencyPayloadHash: { type: String, maxlength: 64 },
    currentCheckpoint: {
      type: String,
      required: true,
      enum: [
        'NONE',
        'AT_ENTRANCE',
        'PASSED_SECURITY',
        'TICKET_VERIFIED',
        'AT_WAITING_AREA',
        'AT_BOARDING_GATE',
        'ON_PLATFORM',
        'AT_COACH',
        'BOARDED',
      ],
      default: 'NONE',
    },
    checkpointUpdatedAt: { type: Date, default: null },
    passengers: {
      type: [bookingPassengerSchema],
      required: true,
      validate: {
        validator: (p: IBookingPassenger[]) => Array.isArray(p) && p.length >= 1 && p.length <= 6,
        message: 'A booking must contain between 1 and 6 passengers',
      },
    },
    ticket: { type: ticketSnapshotSchema, default: null },
  },
  {
    collection: 'bookings',
    timestamps: true,
    versionKey: false,
  }
);

bookingSchema.pre('validate', function checkSegmentOrdering() {
  if (this.originStopSequence >= this.destinationStopSequence) {
    this.invalidate(
      'destinationStopSequence',
      'destinationStopSequence must be greater than originStopSequence'
    );
  }
});

bookingSchema.index({ bookingRef: 1 }, { unique: true });
bookingSchema.index(
  { 'ticket.ticketId': 1 },
  {
    unique: true,
    partialFilterExpression: { 'ticket.ticketId': { $type: 'string' } },
  }
);
bookingSchema.index(
  { 'ticket.ticketCode': 1 },
  {
    unique: true,
    partialFilterExpression: { 'ticket.ticketCode': { $type: 'string' } },
  }
);
bookingSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
bookingSchema.index({ userId: 1, createdAt: -1 });
bookingSchema.index({ userId: 1, journeyState: 1, createdAt: -1 });
bookingSchema.index({ scheduleId: 1, travelDate: 1 });
bookingSchema.index({ trainRunId: 1, journeyState: 1 });

export const BookingModel =
  models.Booking || model<IBooking>('Booking', bookingSchema, 'bookings');
