import { CORRIDOR_CONSTANTS } from './corridor.js';
import type { CoachClass } from './enums.js';

export interface ClassBaseFares {
  STANDARD: number;
  EXECUTIVE: number;
  BUSINESS: number;
}

export interface FareBreakdown {
  baseFareTotal: number;
  convenienceFee: number;
  gstInr: number;
  totalFareInr: number;
  isIllustrative: true;
}

export function computeSegmentKm(fromKm: number, toKm: number): number {
  return Math.max(CORRIDOR_CONSTANTS.minSegmentKm, Math.abs(toKm - fromKm));
}

export function computeDistanceRatio(segmentKm: number): number {
  return Math.max(
    CORRIDOR_CONSTANTS.minDistanceRatio,
    Math.min(1, segmentKm / CORRIDOR_CONSTANTS.totalDistanceKm)
  );
}

/** Deterministic illustrative tariff scaling aligned across backend & client UI previews. */
export function computeCoachClassFareInr(baseClassFare: number, distanceRatio: number): number {
  const step = CORRIDOR_CONSTANTS.fareRoundingStepInr;
  return Math.max(
    CORRIDOR_CONSTANTS.minStandardFareInr,
    Math.round((baseClassFare * distanceRatio) / step) * step
  );
}

export function computeAllClassFaresInr(
  baseFares: ClassBaseFares,
  fromKm: number,
  toKm: number
): Record<CoachClass, number> {
  const segmentKm = computeSegmentKm(fromKm, toKm);
  const ratio = computeDistanceRatio(segmentKm);
  return {
    STANDARD: computeCoachClassFareInr(baseFares.STANDARD, ratio),
    EXECUTIVE: computeCoachClassFareInr(baseFares.EXECUTIVE, ratio),
    BUSINESS: computeCoachClassFareInr(baseFares.BUSINESS, ratio),
  };
}

export function computeBookingFareBreakdown(perSeatFares: number[]): FareBreakdown {
  const baseFareTotal = perSeatFares.reduce((sum, f) => sum + f, 0);
  const convenienceFee = CORRIDOR_CONSTANTS.convenienceFeePerPaxInr * perSeatFares.length;
  const gstInr = Math.round(baseFareTotal * CORRIDOR_CONSTANTS.gstRate);
  const totalFareInr = baseFareTotal + convenienceFee + gstInr;
  return {
    baseFareTotal,
    convenienceFee,
    gstInr,
    totalFareInr,
    isIllustrative: true,
  };
}
