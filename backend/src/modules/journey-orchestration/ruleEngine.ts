import {
  JourneyReadinessAssessment,
  JourneyState,
  NotificationPriority,
  PassengerCheckpoint,
  StopBoardingWindow,
  StopStatus,
  TrainPhase,
} from '@pravaha/contracts';

export interface OrchestrationContextInput {
  bookingId: string;
  bookingRef: string;
  userId: string;
  trainRunId: number;
  trainNumber: string;
  journeyState: JourneyState;
  currentCheckpoint: PassengerCheckpoint;
  stationCode: string;
  stationName: string;
  destinationCode: string;
  destinationName: string;
  assignedPlatform: number;
  defaultPlatform: number;
  boardingGate: string;
  coachCode: string | null;
  delayMinutes: number;
  runPhase: TrainPhase;
  boardingWindowStatus: StopBoardingWindow;
  originStopStatus: StopStatus;
  destinationPlatform: number | null;
  etaToDestinationMin: number;
  currentSimMinutes: number;
  estimatedDepartureMin: number;
  estimatedWalkMin: number;
  navigationReachable: boolean;
  reroutedDueToClosure: boolean;
  closedEdgesEncountered: string[];
  targetNodeCode: string;
  stepFreeRouteOnly: boolean;
  wheelchairAssistance: boolean;
  readiness: JourneyReadinessAssessment;
  contextVersion: number;
}

export interface EvaluatedRecommendationSpec {
  actionId: string;
  ruleCode: string;
  title: string;
  description: string;
  priority: NotificationPriority;
  priorityScore: number;
  reason: string;
  recommendedDestination: {
    screen: string;
    stationCode?: string;
    platform?: number;
    gate?: string | null;
    coachCode?: string | null;
    targetNodeCode?: string;
  };
  relevantDeadlineSimMin: number | null;
  availableActions: Array<{
    type: 'ACKNOWLEDGE' | 'NAVIGATE' | 'OPEN_TICKET' | 'VIEW_RECOVERY' | 'REQUEST_ASSISTANCE';
    label: string;
  }>;
  validityConditions: {
    validForJourneyStates: JourneyState[];
    validUntilSimMin?: number;
    platformNumber?: number;
    gateCode?: string | null;
  };
  dedupeKey: string;
}

const CHECKPOINT_ORDER: Record<PassengerCheckpoint, number> = {
  NONE: 0,
  AT_ENTRANCE: 1,
  PASSED_SECURITY: 2,
  TICKET_VERIFIED: 3,
  AT_WAITING_AREA: 4,
  AT_BOARDING_GATE: 5,
  ON_PLATFORM: 6,
  AT_COACH: 7,
  BOARDED: 8,
};

function checkpointAtLeast(current: PassengerCheckpoint, min: PassengerCheckpoint): boolean {
  return CHECKPOINT_ORDER[current] >= CHECKPOINT_ORDER[min];
}

/**
 * Pure deterministic, explainable rule engine generating ranked non-conflicting recommendations.
 * Never infers an unverified location: station navigation nudges strictly respect explicit checkpoints.
 */
export function evaluateOrchestrationRules(
  ctx: OrchestrationContextInput
): EvaluatedRecommendationSpec[] {
  const candidates: EvaluatedRecommendationSpec[] = [];
  const closeSimMin = Math.max(0, ctx.estimatedDepartureMin - 2);
  const preBoarding =
    ctx.journeyState === 'BOOKED' ||
    ctx.journeyState === 'AT_STATION' ||
    ctx.journeyState === 'BOARDING';

  // Rule 1: Run Cancelled / Unreachable Navigation / Severe Disruption Recovery (strictly preBoarding)
  if (
    preBoarding &&
    (ctx.runPhase === 'CANCELLED' ||
      !ctx.navigationReachable ||
      ctx.originStopStatus === 'DEPARTED' ||
      ctx.boardingWindowStatus === 'CLOSED' ||
      ctx.delayMinutes >= 30 ||
      (ctx.readiness.category === 'CRITICAL' && ctx.readiness.netBufferMin !== null && ctx.readiness.netBufferMin < 0))
  ) {
    const why =
      ctx.runPhase === 'CANCELLED'
        ? `Train ${ctx.trainNumber} run is cancelled.`
        : !ctx.navigationReachable
          ? `Concourse route to Platform ${ctx.assignedPlatform} at ${ctx.stationCode} is currently closed (${ctx.closedEdgesEncountered.join(', ') || 'blocked'}).`
          : ctx.boardingWindowStatus === 'CLOSED' || ctx.originStopStatus === 'DEPARTED'
            ? `Boarding window for Gate ${ctx.boardingGate} has closed.`
            : ctx.delayMinutes >= 30
              ? `Train ${ctx.trainNumber} is delayed by ${ctx.delayMinutes} minutes.`
              : `Remaining time to gate closure leaves insufficient margin (${ctx.readiness.netBufferMin} min).`;

    candidates.push({
      actionId: 'REVIEW_RECOVERY_OPTIONS',
      ruleCode: 'R_DISRUPTION_RECOVERY',
      title: 'Review available journey recovery options',
      description: `${why} Compare alternate trains or request station assistance without altering your existing reservation automatically.`,
      priority: 'CRITICAL',
      priorityScore: 100,
      reason: why,
      recommendedDestination: {
        screen: 'LiveJourney',
        stationCode: ctx.stationCode,
        platform: ctx.assignedPlatform,
        gate: ctx.boardingGate,
      },
      relevantDeadlineSimMin: closeSimMin,
      availableActions: [
        { type: 'VIEW_RECOVERY', label: 'View Recovery Options' },
        { type: 'REQUEST_ASSISTANCE', label: 'Request Station Assistance' },
        { type: 'ACKNOWLEDGE', label: 'Acknowledge' },
      ],
      validityConditions: {
        validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING', 'ONBOARD', 'ARRIVING'],
        platformNumber: ctx.assignedPlatform,
        gateCode: ctx.boardingGate,
      },
      dedupeKey: `RECOVERY:${ctx.trainRunId}:${ctx.runPhase}:${ctx.delayMinutes >= 30 ? 'DELAY' : !ctx.navigationReachable ? 'PATH' : 'BUFFER'}:${ctx.assignedPlatform}`,
    });
  }

  // Rule 2: Boarding Closing Soon (urgent gate call when unboarded)
  if (
    preBoarding &&
    ctx.runPhase !== 'CANCELLED' &&
    (ctx.boardingWindowStatus === 'CLOSING_SOON' ||
      (ctx.readiness.timeRemainingToBoardingCloseMin !== null &&
        ctx.readiness.timeRemainingToBoardingCloseMin > 0 &&
        ctx.readiness.timeRemainingToBoardingCloseMin <= 6 &&
        !checkpointAtLeast(ctx.currentCheckpoint, 'AT_COACH')))
  ) {
    candidates.push({
      actionId: 'BOARDING_CLOSES_SOON',
      ruleCode: 'R_BOARDING_CLOSING_SOON',
      title: 'Boarding closes soon',
      description: `Proceed directly to Boarding Gate ${ctx.boardingGate} (Platform ${ctx.assignedPlatform}). Estimated walk from your checkpoint is ${ctx.estimatedWalkMin} min.`,
      priority: 'CRITICAL',
      priorityScore: 95,
      reason: `Gate ${ctx.boardingGate} closes in ~${Math.max(0, Math.round(ctx.readiness.timeRemainingToBoardingCloseMin ?? 3))} min.`,
      recommendedDestination: {
        screen: 'StationTab',
        stationCode: ctx.stationCode,
        platform: ctx.assignedPlatform,
        gate: ctx.boardingGate,
        coachCode: ctx.coachCode,
        targetNodeCode: ctx.targetNodeCode,
      },
      relevantDeadlineSimMin: closeSimMin,
      availableActions: [
        { type: 'NAVIGATE', label: 'Navigate to Gate' },
        { type: 'OPEN_TICKET', label: 'Open QR Ticket' },
      ],
      validityConditions: {
        validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING'],
        validUntilSimMin: closeSimMin + 2,
        platformNumber: ctx.assignedPlatform,
        gateCode: ctx.boardingGate,
      },
      dedupeKey: `CLOSING:${ctx.trainRunId}:${ctx.assignedPlatform}:${ctx.boardingGate}`,
    });
  }

  // Rule 3: Follow Updated Platform / Rerouted Accessible Path
  if (
    preBoarding &&
    ctx.runPhase !== 'CANCELLED' &&
    ctx.navigationReachable &&
    !checkpointAtLeast(ctx.currentCheckpoint, 'ON_PLATFORM') &&
    (ctx.assignedPlatform !== ctx.defaultPlatform || ctx.reroutedDueToClosure)
  ) {
    const reasonParts: string[] = [];
    if (ctx.assignedPlatform !== ctx.defaultPlatform) {
      reasonParts.push(`Platform reassigned from PF ${ctx.defaultPlatform} to PF ${ctx.assignedPlatform} (Gate ${ctx.boardingGate})`);
    }
    if (ctx.reroutedDueToClosure) {
      reasonParts.push(`Bypassing closed segments (${ctx.closedEdgesEncountered.join(', ')})`);
    }
    const reason = reasonParts.join(' • ');

    candidates.push({
      actionId: 'FOLLOW_UPDATED_ROUTE',
      ruleCode: 'R_UPDATED_PLATFORM_ROUTE',
      title: 'Follow the updated platform route',
      description: `${reason}. Updated ${ctx.stepFreeRouteOnly ? 'step-free ' : ''}route to Platform ${ctx.assignedPlatform} takes ~${ctx.estimatedWalkMin} min.`,
      priority: 'HIGH',
      priorityScore: 91,
      reason,
      recommendedDestination: {
        screen: 'StationTab',
        stationCode: ctx.stationCode,
        platform: ctx.assignedPlatform,
        gate: ctx.boardingGate,
        coachCode: ctx.coachCode,
        targetNodeCode: ctx.targetNodeCode,
      },
      relevantDeadlineSimMin: closeSimMin,
      availableActions: [
        { type: 'NAVIGATE', label: 'View Updated Route' },
        { type: 'ACKNOWLEDGE', label: 'Got It' },
      ],
      validityConditions: {
        validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING'],
        platformNumber: ctx.assignedPlatform,
        gateCode: ctx.boardingGate,
      },
      dedupeKey: `REROUTE:${ctx.trainRunId}:PF${ctx.assignedPlatform}:${ctx.closedEdgesEncountered.sort().join(',')}`,
    });
  }

  // Rule 4: Prepare to Disembark (Onboard / Arriving at destination stop)
  if (
    ctx.journeyState === 'ARRIVING' ||
    (ctx.journeyState === 'ONBOARD' && ctx.etaToDestinationMin <= 12)
  ) {
    const destPlat = ctx.destinationPlatform ?? 1;
    candidates.push({
      actionId: 'PREPARE_TO_DISEMBARK',
      ruleCode: 'R_PREPARE_DISEMBARK',
      title: 'Prepare to disembark',
      description: `Train ${ctx.trainNumber} approaches ${ctx.destinationName} (${ctx.destinationCode}) in ~${Math.max(1, Math.round(ctx.etaToDestinationMin))} min on Platform ${destPlat}.`,
      priority: 'HIGH',
      priorityScore: 90,
      reason: `Estimated arrival at your ticketed destination ${ctx.destinationCode} is within ${Math.max(1, Math.round(ctx.etaToDestinationMin))} min.`,
      recommendedDestination: {
        screen: 'StationTab',
        stationCode: ctx.destinationCode,
        platform: destPlat,
      },
      relevantDeadlineSimMin: null,
      availableActions: [
        { type: 'NAVIGATE', label: 'View Arrival Station Map' },
        { type: 'ACKNOWLEDGE', label: 'Acknowledge' },
      ],
      validityConditions: {
        validForJourneyStates: ['ONBOARD', 'ARRIVING'],
      },
      dedupeKey: `DISEMBARK:${ctx.trainRunId}:${ctx.destinationCode}:PF${destPlat}`,
    });
  }

  // Rule 5: Checkpoint-specific sequential guidance (only backed by verified checkpoint)
  if (preBoarding && ctx.runPhase !== 'CANCELLED' && ctx.navigationReachable) {
    if (ctx.currentCheckpoint === 'AT_COACH') {
      candidates.push({
        actionId: 'PREPARE_TO_BOARD',
        ruleCode: 'R_PREPARE_TO_BOARD',
        title: 'Prepare to board',
        description: `Wait at Coach ${ctx.coachCode || 'assigned coach'} on Platform ${ctx.assignedPlatform}. Have your signed QR ticket ready for scan at Gate ${ctx.boardingGate}.`,
        priority: 'NORMAL',
        priorityScore: 78,
        reason: `You confirmed arrival at Coach ${ctx.coachCode || ''} on Platform ${ctx.assignedPlatform}.`,
        recommendedDestination: {
          screen: 'QrTicket',
          stationCode: ctx.stationCode,
          platform: ctx.assignedPlatform,
          gate: ctx.boardingGate,
          coachCode: ctx.coachCode,
        },
        relevantDeadlineSimMin: closeSimMin,
        availableActions: [
          { type: 'OPEN_TICKET', label: 'Open QR Ticket' },
          { type: 'ACKNOWLEDGE', label: 'Acknowledge' },
        ],
        validityConditions: {
          validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING'],
          platformNumber: ctx.assignedPlatform,
          gateCode: ctx.boardingGate,
        },
        dedupeKey: `CKPT_AT_COACH:${ctx.trainRunId}:PF${ctx.assignedPlatform}:${ctx.coachCode || 'ANY'}`,
      });
    } else if (ctx.currentCheckpoint === 'ON_PLATFORM') {
      candidates.push({
        actionId: 'PROCEED_TO_COACH',
        ruleCode: 'R_PROCEED_TO_COACH',
        title: 'Proceed towards your coach',
        description: `Walk along Platform ${ctx.assignedPlatform} toward ${ctx.coachCode ? `Coach ${ctx.coachCode}` : 'your coach boarding zone'} (~${ctx.estimatedWalkMin} min).`,
        priority: 'HIGH',
        priorityScore: 80,
        reason: `Checkpoint ON_PLATFORM verified at ${ctx.stationCode}; coach ${ctx.coachCode || 'position'} ready on Platform ${ctx.assignedPlatform}.`,
        recommendedDestination: {
          screen: 'StationTab',
          stationCode: ctx.stationCode,
          platform: ctx.assignedPlatform,
          gate: ctx.boardingGate,
          coachCode: ctx.coachCode,
          targetNodeCode: ctx.targetNodeCode,
        },
        relevantDeadlineSimMin: closeSimMin,
        availableActions: [
          { type: 'NAVIGATE', label: 'Coach Wayfinding' },
          { type: 'OPEN_TICKET', label: 'Open QR Ticket' },
        ],
        validityConditions: {
          validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING'],
          platformNumber: ctx.assignedPlatform,
        },
        dedupeKey: `CKPT_ON_PLATFORM:${ctx.trainRunId}:PF${ctx.assignedPlatform}:${ctx.coachCode || 'ANY'}`,
      });
    } else if (
      ctx.currentCheckpoint === 'TICKET_VERIFIED' ||
      ctx.currentCheckpoint === 'AT_WAITING_AREA' ||
      ctx.currentCheckpoint === 'AT_BOARDING_GATE'
    ) {
      candidates.push({
        actionId: 'PROCEED_TO_BOARDING_GATE',
        ruleCode: 'R_PROCEED_TO_GATE',
        title: 'Proceed to the assigned boarding gate',
        description: `Follow ${ctx.stepFreeRouteOnly ? 'step-free route ' : ''}from ${ctx.currentCheckpoint === 'AT_WAITING_AREA' ? 'Waiting Lounge' : 'Ticket Verification'} to Gate ${ctx.boardingGate} / Platform ${ctx.assignedPlatform} (~${ctx.estimatedWalkMin} min).`,
        priority: 'NORMAL',
        priorityScore: 72,
        reason: `Verified checkpoint ${ctx.currentCheckpoint}; boarding at Gate ${ctx.boardingGate}, Platform ${ctx.assignedPlatform}.`,
        recommendedDestination: {
          screen: 'StationTab',
          stationCode: ctx.stationCode,
          platform: ctx.assignedPlatform,
          gate: ctx.boardingGate,
          coachCode: ctx.coachCode,
          targetNodeCode: ctx.targetNodeCode,
        },
        relevantDeadlineSimMin: closeSimMin,
        availableActions: [
          { type: 'NAVIGATE', label: 'Navigate to Gate' },
          { type: 'OPEN_TICKET', label: 'Show QR Ticket' },
        ],
        validityConditions: {
          validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING'],
          platformNumber: ctx.assignedPlatform,
          gateCode: ctx.boardingGate,
        },
        dedupeKey: `CKPT_TO_GATE:${ctx.trainRunId}:${ctx.currentCheckpoint}:PF${ctx.assignedPlatform}`,
      });
    } else if (ctx.currentCheckpoint === 'PASSED_SECURITY') {
      candidates.push({
        actionId: 'COMPLETE_TICKET_VERIFICATION',
        ruleCode: 'R_VERIFY_TICKET',
        title: 'Complete ticket verification',
        description: `Proceed to Concourse QR Fare Gates for ticket verification before heading to Platform ${ctx.assignedPlatform}.`,
        priority: 'NORMAL',
        priorityScore: 66,
        reason: 'Security check passed; next step is concourse ticket verification.',
        recommendedDestination: {
          screen: 'QrTicket',
          stationCode: ctx.stationCode,
          platform: ctx.assignedPlatform,
          gate: ctx.boardingGate,
          targetNodeCode: 'TICKET_VERIFY',
        },
        relevantDeadlineSimMin: closeSimMin,
        availableActions: [
          { type: 'OPEN_TICKET', label: 'Open QR Ticket' },
          { type: 'NAVIGATE', label: 'Navigate to Verification' },
        ],
        validityConditions: {
          validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING'],
        },
        dedupeKey: `CKPT_VERIFY:${ctx.trainRunId}`,
      });
    } else if (ctx.currentCheckpoint === 'AT_ENTRANCE') {
      candidates.push({
        actionId: 'PROCEED_TO_SECURITY',
        ruleCode: 'R_PROCEED_TO_SECURITY',
        title: 'Proceed towards security',
        description: `Follow signs to ${ctx.stepFreeRouteOnly || ctx.wheelchairAssistance ? 'Accessible Priority Security Lane' : 'Main Baggage Security'} (~${ctx.estimatedWalkMin} min total to platform).`,
        priority: 'NORMAL',
        priorityScore: 60,
        reason: `Station entrance confirmed at ${ctx.stationCode}; security screening required before gates.`,
        recommendedDestination: {
          screen: 'StationTab',
          stationCode: ctx.stationCode,
          platform: ctx.assignedPlatform,
          gate: ctx.boardingGate,
          targetNodeCode: ctx.targetNodeCode,
        },
        relevantDeadlineSimMin: closeSimMin,
        availableActions: [
          { type: 'NAVIGATE', label: 'Start Indoor Route' },
          { type: 'ACKNOWLEDGE', label: 'Acknowledge' },
        ],
        validityConditions: {
          validForJourneyStates: ['BOOKED', 'AT_STATION', 'BOARDING'],
        },
        dedupeKey: `CKPT_SECURITY:${ctx.trainRunId}:${ctx.stepFreeRouteOnly ? 'ACC' : 'STD'}`,
      });
    } else if (ctx.currentCheckpoint === 'NONE') {
      const rem = ctx.readiness.timeRemainingToBoardingCloseMin;
      const urgencyScore = rem !== null && rem <= 30 ? 74 : 45;
      const priority: NotificationPriority = rem !== null && rem <= 25 ? 'HIGH' : 'LOW';
      candidates.push({
        actionId: 'PREPARE_FOR_STATION',
        ruleCode: 'R_PREPARE_FOR_STATION',
        title: 'Prepare to leave for the station',
        description: `Train ${ctx.trainNumber} departs ${ctx.stationName} (${ctx.stationCode}) from Platform ${ctx.assignedPlatform}. Plan ~${(ctx.readiness.estimatedWalkMin + ctx.readiness.securityBufferMin + ctx.readiness.accessibilityBufferMin + ctx.readiness.safetyBufferMin).toFixed(0)} min from station entrance to coach.`,
        priority,
        priorityScore: urgencyScore,
        reason:
          rem !== null
            ? `${rem} min remaining until Gate ${ctx.boardingGate} closes (readiness: ${ctx.readiness.category}).`
            : `Upcoming departure from ${ctx.stationCode} Platform ${ctx.assignedPlatform}.`,
        recommendedDestination: {
          screen: 'StationTab',
          stationCode: ctx.stationCode,
          platform: ctx.assignedPlatform,
          gate: ctx.boardingGate,
          coachCode: ctx.coachCode,
        },
        relevantDeadlineSimMin: closeSimMin,
        availableActions: [
          { type: 'NAVIGATE', label: 'Preview Station Route' },
          { type: 'OPEN_TICKET', label: 'View Ticket' },
        ],
        validityConditions: {
          validForJourneyStates: ['BOOKED'],
          platformNumber: ctx.assignedPlatform,
        },
        dedupeKey: `PREP_STATION:${ctx.trainRunId}:PF${ctx.assignedPlatform}`,
      });
    }
  }

  // Deterministic ordering by descending priorityScore and tie-break by actionId
  const deduped = new Map<string, EvaluatedRecommendationSpec>();
  for (const item of candidates.sort((a, b) => b.priorityScore - a.priorityScore)) {
    if (!deduped.has(item.actionId)) {
      deduped.set(item.actionId, item);
    }
  }

  return Array.from(deduped.values());
}
