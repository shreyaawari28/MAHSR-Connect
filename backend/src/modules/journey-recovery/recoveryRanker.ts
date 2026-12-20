import { CoachClass } from '@pravaha/contracts';

export interface CandidateRunInput {
  trainRunId: number;
  scheduleId: number;
  trainNumber: string;
  departureMin: number;
  arrivalMin: number;
  originalDepartureMin: number;
  originalArrivalMin: number;
  delayMinutes: number;
  requiredSeats: number;
  preferredClass: CoachClass;
  availableByClass: Record<CoachClass, number>;
  stepFreeRouteAvailable: boolean;
  accessibilityRequired: boolean;
}

export interface ScoredCandidateResult {
  recommendedClass: CoachClass;
  availableSeatsCount: number;
  isSelfServiceConfirmable: boolean;
  requiresOperatorAssistance: boolean;
  rankScore: number;
  rankingFactors: {
    seatAvailabilityScore: number;
    departureProximityScore: number;
    arrivalImpactScore: number;
    accessibilityMatchScore: number;
  };
}

/**
 * Pure multi-factor ranker prioritizing seat availability, departure proximity,
 * arrival delay impact, and passenger accessibility preferences.
 */
export function scoreCandidateRecoveryRun(input: CandidateRunInput): ScoredCandidateResult {
  const classesToConsider: CoachClass[] = [
    input.preferredClass,
    ...(['STANDARD', 'EXECUTIVE', 'BUSINESS'] as CoachClass[]).filter(
      (c) => c !== input.preferredClass
    ),
  ];

  let chosenClass: CoachClass = input.preferredClass;
  let chosenSeats = input.availableByClass[input.preferredClass] ?? 0;

  if (chosenSeats < input.requiredSeats) {
    for (const c of classesToConsider) {
      if ((input.availableByClass[c] ?? 0) >= input.requiredSeats) {
        chosenClass = c;
        chosenSeats = input.availableByClass[c];
        break;
      }
    }
  }

  const hasEnoughSeats = chosenSeats >= input.requiredSeats;
  const sameClass = chosenClass === input.preferredClass;

  // Factor 1: Seat availability (0..35)
  const seatAvailabilityScore = hasEnoughSeats
    ? (sameClass ? 30 : 22) + Math.min(5, chosenSeats - input.requiredSeats)
    : 0;

  // Factor 2: Departure proximity (0..30) — downstream trains closer in schedule score higher
  const depDeltaHours = Math.max(0, (input.departureMin - input.originalDepartureMin) / 60);
  const departureProximityScore = Number(Math.max(4, 30 - depDeltaHours * 4.5).toFixed(2));

  // Factor 3: Arrival impact (0..20)
  const estArrival = input.arrivalMin + input.delayMinutes;
  const arrDeltaHours = Math.max(0, (estArrival - input.originalArrivalMin) / 60);
  const arrivalImpactScore = Number(Math.max(2, 20 - arrDeltaHours * 3).toFixed(2));

  // Factor 4: Accessibility compatibility (0..15)
  const accessibilityMatchScore = input.accessibilityRequired
    ? input.stepFreeRouteAvailable
      ? 15
      : 2
    : input.stepFreeRouteAvailable
      ? 12
      : 8;

  const rankScore = Number(
    (
      seatAvailabilityScore +
      departureProximityScore +
      arrivalImpactScore +
      accessibilityMatchScore
    ).toFixed(2)
  );

  return {
    recommendedClass: chosenClass,
    availableSeatsCount: chosenSeats,
    isSelfServiceConfirmable: hasEnoughSeats,
    requiresOperatorAssistance: !hasEnoughSeats,
    rankScore,
    rankingFactors: {
      seatAvailabilityScore,
      departureProximityScore,
      arrivalImpactScore,
      accessibilityMatchScore,
    },
  };
}
