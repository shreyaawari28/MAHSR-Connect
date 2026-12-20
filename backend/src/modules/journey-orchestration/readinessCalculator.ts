import {
  JourneyReadinessAssessment,
  JourneyState,
  PassengerCheckpoint,
  ReadinessCategory,
  StopBoardingWindow,
  TrainPhase,
} from '@pravaha/contracts';

export interface ReadinessInput {
  journeyState: JourneyState;
  checkpoint: PassengerCheckpoint;
  runPhase: TrainPhase;
  boardingWindowStatus: StopBoardingWindow;
  estimatedDepartureMin: number;
  currentSimMinutesSinceMidnight: number;
  runDate: string;
  clockActiveRunDate: string;
  estimatedWalkMin: number;
  navigationReachable: boolean;
  stepFreeOnly: boolean;
  wheelchairRequired: boolean;
}

const CHECKPOINTS_PAST_SECURITY = new Set<PassengerCheckpoint>([
  'PASSED_SECURITY',
  'TICKET_VERIFIED',
  'AT_WAITING_AREA',
  'AT_BOARDING_GATE',
  'ON_PLATFORM',
  'AT_COACH',
  'BOARDED',
]);

const CHECKPOINTS_ON_PLATFORM = new Set<PassengerCheckpoint>([
  'ON_PLATFORM',
  'AT_COACH',
  'BOARDED',
]);

function diffCalendarDays(targetIso: string, baseIso: string): number {
  const t = Date.parse(`${targetIso}T00:00:00Z`);
  const b = Date.parse(`${baseIso}T00:00:00Z`);
  if (!Number.isFinite(t) || !Number.isFinite(b)) return 0;
  return Math.round((t - b) / 86400000);
}

/**
 * Computes deterministic boarding readiness using:
 * timeRemainingUntilBoardingCloses - (estimatedWalk + security + accessibility + safetyBuffer).
 */
export function calculateBoardingReadiness(input: ReadinessInput): JourneyReadinessAssessment {
  const walkMin = CHECKPOINTS_ON_PLATFORM.has(input.checkpoint)
    ? Math.min(input.estimatedWalkMin, 1.5)
    : input.estimatedWalkMin;

  const securityBufferMin = CHECKPOINTS_PAST_SECURITY.has(input.checkpoint)
    ? 0
    : input.wheelchairRequired || input.stepFreeOnly
      ? 3
      : 4;

  const accessibilityBufferMin =
    input.wheelchairRequired ? 3 : input.stepFreeOnly ? 2 : 0;

  const safetyBufferMin =
    input.checkpoint === 'AT_COACH' || input.checkpoint === 'BOARDED' ? 0 : 3;

  if (
    input.journeyState === 'ONBOARD' ||
    input.journeyState === 'ARRIVING' ||
    input.journeyState === 'COMPLETED' ||
    input.checkpoint === 'BOARDED'
  ) {
    return {
      category: 'ON_TRACK',
      timeRemainingToBoardingCloseMin: 0,
      estimatedWalkMin: 0,
      securityBufferMin: 0,
      accessibilityBufferMin: 0,
      safetyBufferMin: 0,
      netBufferMin: 0,
      summary: 'Already boarded; monitoring in-transit arrival milestones.',
    };
  }

  if (input.journeyState === 'CANCELLED' || input.runPhase === 'CANCELLED') {
    return {
      category: 'CRITICAL',
      timeRemainingToBoardingCloseMin: -1,
      estimatedWalkMin: walkMin,
      securityBufferMin,
      accessibilityBufferMin,
      safetyBufferMin,
      netBufferMin: -1,
      summary: 'Train run is cancelled; review journey recovery alternatives.',
    };
  }

  const dayDiff = diffCalendarDays(input.runDate, input.clockActiveRunDate);
  // Boarding gate closes 2 simulated minutes before estimated stop departure
  const boardingCloseMin = input.estimatedDepartureMin - 2;
  const rawRemainingMin = Number(
    (dayDiff * 1440 + boardingCloseMin - input.currentSimMinutesSinceMidnight).toFixed(1)
  );

  const timeRemaining =
    input.boardingWindowStatus === 'CLOSED'
      ? Math.min(rawRemainingMin, -1)
      : rawRemainingMin;

  const requiredMin = walkMin + securityBufferMin + accessibilityBufferMin + safetyBufferMin;
  const netBufferMin = Number((timeRemaining - requiredMin).toFixed(1));

  let category: ReadinessCategory = 'ON_TRACK';
  if (!input.navigationReachable || netBufferMin < 0 || input.boardingWindowStatus === 'CLOSED') {
    category = 'CRITICAL';
  } else if (netBufferMin < 4 || input.boardingWindowStatus === 'CLOSING_SOON') {
    category = 'AT_RISK';
  } else if (netBufferMin < 10) {
    category = 'ATTENTION_REQUIRED';
  }

  const summary = !input.navigationReachable
    ? 'Station route to gate/platform is currently blocked; alternate path or staff assistance needed.'
    : netBufferMin < 0
      ? `Insufficient margin (${netBufferMin} min): ${Math.max(0, timeRemaining)} min to gate close vs ${requiredMin.toFixed(1)} min needed.`
      : `${timeRemaining} min until boarding closes; ${requiredMin.toFixed(1)} min estimated path + buffers (${netBufferMin} min margin).`;

  return {
    category,
    timeRemainingToBoardingCloseMin: timeRemaining,
    estimatedWalkMin: walkMin,
    securityBufferMin,
    accessibilityBufferMin,
    safetyBufferMin,
    netBufferMin,
    summary,
  };
}
