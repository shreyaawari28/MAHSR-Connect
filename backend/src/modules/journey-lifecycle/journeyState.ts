import { JourneyState } from '@pravaha/contracts';
import { PoolClient } from 'pg';

const ALLOWED_TRANSITIONS: Record<JourneyState, JourneyState[]> = {
  BOOKED: ['AT_STATION', 'BOARDING', 'CANCELLED'],
  AT_STATION: ['BOARDING', 'CANCELLED'],
  BOARDING: ['ONBOARD', 'CANCELLED'],
  ONBOARD: ['ARRIVING', 'COMPLETED'],
  ARRIVING: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

/** Checks whether a booking journey state transition is permitted. */
export function canTransitionJourneyState(
  fromState: JourneyState,
  toState: JourneyState
): boolean {
  if (fromState === toState) return false;
  return ALLOWED_TRANSITIONS[fromState]?.includes(toState) ?? false;
}

/** Asserts that a booking journey state transition is valid, throwing 409 otherwise. */
export function assertValidTransition(
  fromState: JourneyState,
  toState: JourneyState
): void {
  if (!canTransitionJourneyState(fromState, toState)) {
    throw new JourneyTransitionError(
      `Invalid journey state transition from ${fromState} to ${toState}`
    );
  }
}

export class JourneyTransitionError extends Error {
  public readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'JourneyTransitionError';
  }
}

/** Atomically transitions a booking's journey state and appends an audit history row. */
export async function transitionBookingState(
  client: PoolClient,
  bookingId: string,
  toState: JourneyState,
  reason: string,
  triggeredBy: string
): Promise<{ fromState: JourneyState; toState: JourneyState }> {
  const res = await client.query<{ journey_state: JourneyState }>(
    'SELECT journey_state FROM bookings WHERE id = $1 FOR UPDATE',
    [bookingId]
  );

  if (res.rowCount === 0) {
    throw new Error(`Booking ${bookingId} not found`);
  }

  const fromState = res.rows[0].journey_state;
  assertValidTransition(fromState, toState);

  await client.query(
    `UPDATE bookings SET journey_state = $1, updated_at = NOW() WHERE id = $2`,
    [toState, bookingId]
  );

  await client.query(
    `INSERT INTO journey_state_history (booking_id, from_state, to_state, reason, triggered_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [bookingId, fromState, toState, reason, triggeredBy]
  );

  return { fromState, toState };
}
