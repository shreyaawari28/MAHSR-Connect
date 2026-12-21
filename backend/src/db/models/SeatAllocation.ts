import { Schema, model, models } from 'mongoose';

export type SeatAllocationKind = 'LOCKED' | 'BOOKED';

export interface ISeatAllocation {
  trainRunId: number;
  scheduleId: number;
  travelDate: string;
  seatId: number;
  segmentIndex: number;
  kind: SeatAllocationKind;
  userId: string;
  bookingId?: string;
  lockToken?: string;
  expiresAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

const seatAllocationSchema = new Schema<ISeatAllocation>(
  {
    trainRunId: { type: Number, required: true, min: 1 },
    scheduleId: { type: Number, required: true, min: 1 },
    travelDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    seatId: { type: Number, required: true, min: 1 },
    // Stop sequence segment [A, B) is stored as integers A, A+1, ..., B-1
    segmentIndex: { type: Number, required: true, min: 1 },
    kind: { type: String, required: true, enum: ['LOCKED', 'BOOKED'] },
    userId: { type: String, required: true },
    bookingId: { type: String },
    lockToken: { type: String },
    expiresAt: { type: Date },
  },
  {
    collection: 'seatAllocations',
    timestamps: true,
    versionKey: false,
  }
);

seatAllocationSchema.pre('validate', function enforceAllocationKindInvariants() {
  if (this.kind === 'LOCKED') {
    if (!this.lockToken) {
      this.invalidate('lockToken', 'lockToken is required for LOCKED seat allocations');
    }
    if (!(this.expiresAt instanceof Date) || Number.isNaN(this.expiresAt.getTime())) {
      this.invalidate('expiresAt', 'expiresAt is required for LOCKED seat allocations');
    }
  } else if (this.kind === 'BOOKED') {
    if (!this.bookingId) {
      this.invalidate('bookingId', 'bookingId is required for BOOKED seat allocations');
    }
    // Never retain expiresAt on confirmed bookings so TTL cleanup cannot drop sold seats
    this.expiresAt = undefined;
  }
});

// Guarantees no double booking or overlapping segment locks for the same run, seat, and leg [A, B)
seatAllocationSchema.index({ trainRunId: 1, seatId: 1, segmentIndex: 1 }, { unique: true });
// TTL cleanup ONLY targets temporary holds; confirmed BOOKED rows are immune
seatAllocationSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    partialFilterExpression: { kind: 'LOCKED' },
  }
);
seatAllocationSchema.index({ bookingId: 1 }, { partialFilterExpression: { bookingId: { $type: 'string' } } });
seatAllocationSchema.index({ trainRunId: 1, userId: 1, kind: 1 });

export const SeatAllocationModel =
  models.SeatAllocation ||
  model<ISeatAllocation>('SeatAllocation', seatAllocationSchema, 'seatAllocations');
