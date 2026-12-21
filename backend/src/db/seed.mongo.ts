import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  COACH_ORDER,
  CoachClass,
  computeBookingFareBreakdown,
  computeCoachClassFareInr,
  computeDistanceRatio,
  computeSegmentKm,
  Direction,
  RunMode,
  ServiceType,
} from '@pravaha/contracts';
import { MAHSR_STATIONS, StationConfig } from '../config/stations';
import { connectMongoDB, disconnectMongoDB } from './connection';
import { ensureCounterAtLeast, getNextSequence } from './counters';
import { ensureMongoIndexes } from './ensureIndexes';
import { createSignedQrTicket } from '../modules/reservation-ticketing/qrTicket';
import {
  BookingModel,
  IBooking,
  ICoachInventory,
  IScheduleStop,
  ISeatInventory,
  IStationNavEdge,
  IStationNavNode,
  ITrainRunStopSnapshot,
  normalizeEmailIdentifier,
  normalizePhoneIdentifier,
  ScheduleModel,
  SeatAllocationModel,
  SimulationClockModel,
  StationModel,
  StationNavigationGraphModel,
  TrainModel,
  TrainRunModel,
  UserModel,
} from './models';

export interface SeedMongoOptions {
  /** Explicit opt-in required to seed synthetic demo users & sample bookings. */
  includeDemoData?: boolean;
  /** Override run date (YYYY-MM-DD) for deterministic tests; defaults to today UTC date. */
  referenceDate?: string;
}

export interface SeedMongoSummary {
  stationsUpserted: number;
  platformsCount: number;
  trainsUpserted: number;
  schedulesUpserted: number;
  simulationClocksEnsured: number;
  trainRunsEnsured: number;
  navigationGraphsEnsured: number;
  demoUsersEnsured: number;
  sampleBookingsEnsured: number;
  sampleSeatAllocationsEnsured: number;
}

interface TrainSeedDef {
  trainId: number;
  scheduleId: number;
  trainNumber: string;
  trainName: string;
  serviceType: ServiceType;
  direction: Direction;
  departureHHMM: string;
  stopCodes: string[];
  totalDurationMin: number;
  baseFareStandard: number;
  baseFareExecutive: number;
  baseFareBusiness: number;
}

const TRAIN_DEFS: TrainSeedDef[] = [
  {
    trainId: 1,
    scheduleId: 1,
    trainNumber: '89101',
    trainName: 'Vande Bullet Rapid',
    serviceType: 'LIMITED_STOP',
    direction: 'NORTHBOUND',
    departureHHMM: '06:15',
    stopCodes: ['MUM', 'THN', 'SRT', 'VDD', 'ADI', 'SBR'],
    totalDurationMin: 127,
    baseFareStandard: 2450,
    baseFareExecutive: 4150,
    baseFareBusiness: 6400,
  },
  {
    trainId: 2,
    scheduleId: 2,
    trainNumber: '89103',
    trainName: 'Sabarmati Corridor Express',
    serviceType: 'ALL_STOP',
    direction: 'NORTHBOUND',
    departureHHMM: '08:30',
    stopCodes: ['MUM', 'THN', 'VIR', 'BSR', 'VAP', 'BLM', 'SRT', 'BRC', 'VDD', 'AND', 'ADI', 'SBR'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
  {
    trainId: 3,
    scheduleId: 3,
    trainNumber: '89105',
    trainName: 'Gujarat Business Flyer',
    serviceType: 'EXPRESS_SHUTTLE',
    direction: 'NORTHBOUND',
    departureHHMM: '13:45',
    stopCodes: ['MUM', 'SRT', 'VDD', 'ADI', 'SBR'],
    totalDurationMin: 118,
    baseFareStandard: 2650,
    baseFareExecutive: 4450,
    baseFareBusiness: 6850,
  },
  {
    trainId: 4,
    scheduleId: 4,
    trainNumber: '89107',
    trainName: 'Evening Horizon Bullet',
    serviceType: 'ALL_STOP',
    direction: 'NORTHBOUND',
    departureHHMM: '17:30',
    stopCodes: ['MUM', 'THN', 'VIR', 'BSR', 'VAP', 'BLM', 'SRT', 'BRC', 'VDD', 'AND', 'ADI', 'SBR'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
  {
    trainId: 5,
    scheduleId: 5,
    trainNumber: '89102',
    trainName: 'Mumbai BKC Rapid',
    serviceType: 'LIMITED_STOP',
    direction: 'SOUTHBOUND',
    departureHHMM: '07:00',
    stopCodes: ['SBR', 'ADI', 'VDD', 'SRT', 'THN', 'MUM'],
    totalDurationMin: 127,
    baseFareStandard: 2450,
    baseFareExecutive: 4150,
    baseFareBusiness: 6400,
  },
  {
    trainId: 6,
    scheduleId: 6,
    trainNumber: '89104',
    trainName: 'Western Corridor Shuttle',
    serviceType: 'ALL_STOP',
    direction: 'SOUTHBOUND',
    departureHHMM: '10:15',
    stopCodes: ['SBR', 'ADI', 'AND', 'VDD', 'BRC', 'SRT', 'BLM', 'VAP', 'BSR', 'VIR', 'THN', 'MUM'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
  {
    trainId: 7,
    scheduleId: 7,
    trainNumber: '89106',
    trainName: 'BKC Executive Flyer',
    serviceType: 'EXPRESS_SHUTTLE',
    direction: 'SOUTHBOUND',
    departureHHMM: '16:00',
    stopCodes: ['SBR', 'ADI', 'VDD', 'SRT', 'MUM'],
    totalDurationMin: 118,
    baseFareStandard: 2650,
    baseFareExecutive: 4450,
    baseFareBusiness: 6850,
  },
  {
    trainId: 8,
    scheduleId: 8,
    trainNumber: '89108',
    trainName: 'Night Star Bullet',
    serviceType: 'ALL_STOP',
    direction: 'SOUTHBOUND',
    departureHHMM: '19:20',
    stopCodes: ['SBR', 'ADI', 'AND', 'VDD', 'BRC', 'SRT', 'BLM', 'VAP', 'BSR', 'VIR', 'THN', 'MUM'],
    totalDurationMin: 178,
    baseFareStandard: 2250,
    baseFareExecutive: 3850,
    baseFareBusiness: 5950,
  },
];

interface CoachBlueprint {
  code: string;
  coachClass: CoachClass;
  layoutType: '2+1' | '2+2' | '3+2';
  rows: number;
  cols: string[];
  positionIndex: number;
}

const COACH_BLUEPRINTS: CoachBlueprint[] = [
  { code: 'B1', coachClass: 'BUSINESS', layoutType: '2+1', rows: 6, cols: ['A', 'B', 'C'], positionIndex: 1 },
  { code: 'E1', coachClass: 'EXECUTIVE', layoutType: '2+2', rows: 8, cols: ['A', 'B', 'C', 'D'], positionIndex: 2 },
  { code: 'E2', coachClass: 'EXECUTIVE', layoutType: '2+2', rows: 8, cols: ['A', 'B', 'C', 'D'], positionIndex: 3 },
  { code: 'C1', coachClass: 'STANDARD', layoutType: '3+2', rows: 10, cols: ['A', 'B', 'C', 'D', 'E'], positionIndex: 4 },
  { code: 'C2', coachClass: 'STANDARD', layoutType: '3+2', rows: 10, cols: ['A', 'B', 'C', 'D', 'E'], positionIndex: 5 },
  { code: 'C3', coachClass: 'STANDARD', layoutType: '3+2', rows: 10, cols: ['A', 'B', 'C', 'D', 'E'], positionIndex: 6 },
];

// Deterministic UUIDs for opt-in demo users so repeated seeds never duplicate records
const DEMO_PASSENGER_ID = '11111111-1111-4111-8111-111111111101';
const DEMO_OPS_ADMIN_ID = '11111111-1111-4111-8111-111111111102';
const DEMO_OCCUPANT_ID = '11111111-1111-4111-8111-111111111103';

function deterministicUuid(seedKey: string): string {
  const bytes = crypto.createHash('sha256').update(seedKey).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function addMinutesToHHMM(baseHHMM: string, offsetMinutes: number): string {
  const [hStr, mStr] = baseHHMM.split(':');
  const total = parseInt(hStr, 10) * 60 + parseInt(mStr, 10) + offsetMinutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60).toString().padStart(2, '0');
  const mm = (wrapped % 60).toString().padStart(2, '0');
  return `${hh}:${mm}`;
}

function hhmmToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  return (parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0);
}

function getSeatType(layoutType: '2+1' | '2+2' | '3+2', col: string): 'WINDOW' | 'AISLE' | 'MIDDLE' {
  if (layoutType === '2+1') return col === 'A' || col === 'C' ? 'WINDOW' : 'AISLE';
  if (layoutType === '2+2') return col === 'A' || col === 'D' ? 'WINDOW' : 'AISLE';
  if (col === 'A' || col === 'E') return 'WINDOW';
  if (col === 'B') return 'MIDDLE';
  return 'AISLE';
}

function buildTrainCoachesAndSeats(trainId: number): {
  coaches: ICoachInventory[];
  maxCoachId: number;
  maxSeatId: number;
} {
  // Deterministic non-overlapping coach/seat numbering:
  // train 1 -> coachIds 1..6, seatIds 1..232; train 2 -> coachIds 7..12, seatIds 233..464, etc.
  const seatsPerTrain = COACH_BLUEPRINTS.reduce((acc, cb) => acc + cb.rows * cb.cols.length, 0);
  let nextCoachId = (trainId - 1) * COACH_BLUEPRINTS.length + 1;
  let nextSeatId = (trainId - 1) * seatsPerTrain + 1;

  const coaches: ICoachInventory[] = COACH_BLUEPRINTS.map((cb) => {
    const coachId = nextCoachId++;
    const seats: ISeatInventory[] = [];
    for (let r = 1; r <= cb.rows; r++) {
      for (const col of cb.cols) {
        const seatType = getSeatType(cb.layoutType, col);
        seats.push({
          seatId: nextSeatId++,
          seatNumber: `${r}${col}`,
          rowNum: r,
          colLetter: col,
          seatType,
          isAccessible: r === 1 && seatType === 'AISLE',
        });
      }
    }
    return {
      coachId,
      coachCode: cb.code,
      coachClass: cb.coachClass,
      seatCount: seats.length,
      layoutType: cb.layoutType,
      positionIndex: cb.positionIndex,
      seats,
    };
  });

  return { coaches, maxCoachId: nextCoachId - 1, maxSeatId: nextSeatId - 1 };
}

function buildScheduleStops(
  def: TrainSeedDef,
  stationByCode: Map<string, StationConfig>
): IScheduleStop[] {
  const firstStation = stationByCode.get(def.stopCodes[0])!;
  const lastStation = stationByCode.get(def.stopCodes[def.stopCodes.length - 1])!;
  const totalSpanKm = Math.abs(lastStation.kmFromMumbai - firstStation.kmFromMumbai);
  const totalHaltBudget = Math.max(0, (def.stopCodes.length - 2) * 2);
  const runningMinutes = def.totalDurationMin - totalHaltBudget;

  let accumulatedHalts = 0;
  return def.stopCodes.map((code, idx) => {
    const st = stationByCode.get(code)!;
    const distFromOrigin = Math.abs(st.kmFromMumbai - firstStation.kmFromMumbai);
    const ratio = totalSpanKm > 0 ? distFromOrigin / totalSpanKm : 0;

    let arrOffset = Math.round(ratio * runningMinutes) + accumulatedHalts;
    let haltMin = 0;
    if (idx === 0) {
      arrOffset = 0;
    } else if (idx === def.stopCodes.length - 1) {
      arrOffset = def.totalDurationMin;
    } else {
      haltMin = 2;
      accumulatedHalts += haltMin;
    }
    const depOffset = idx === def.stopCodes.length - 1 ? arrOffset : arrOffset + haltMin;
    const platformNum = def.direction === 'NORTHBOUND' ? 1 : Math.min(2, st.platformCount);

    return {
      stationId: st.sequenceOrder,
      stationCode: st.code,
      stopSequence: idx + 1,
      arrivalOffsetMin: arrOffset,
      departureOffsetMin: depOffset,
      scheduledArrival: addMinutesToHHMM(def.departureHHMM, arrOffset),
      scheduledDeparture: addMinutesToHHMM(def.departureHHMM, depOffset),
      defaultPlatform: platformNum,
      defaultGate: `${st.defaultBoardingGatePrefix}-${platformNum}`,
      haltMinutes: haltMin,
      distanceKm: distFromOrigin,
    };
  });
}

function buildTrainRunStops(departureHHMM: string, stops: IScheduleStop[]): ITrainRunStopSnapshot[] {
  const baseDepMin = hhmmToMinutes(departureHHMM);
  return stops.map((s) => ({
    stationId: s.stationId,
    stationCode: s.stationCode,
    stopSequence: s.stopSequence,
    scheduledArrivalMin: baseDepMin + s.arrivalOffsetMin,
    scheduledDepartureMin: baseDepMin + s.departureOffsetMin,
    estimatedArrivalMin: baseDepMin + s.arrivalOffsetMin,
    estimatedDepartureMin: baseDepMin + s.departureOffsetMin,
    actualArrivalMin: null,
    actualDepartureMin: null,
    assignedPlatform: s.defaultPlatform,
    assignedGate: s.defaultGate,
    boardingWindowStatus: 'NOT_OPEN',
    stopStatus: 'PENDING',
    distanceKm: s.distanceKm,
  }));
}

function buildStationNavGraph(station: StationConfig): {
  nodes: IStationNavNode[];
  edges: IStationNavEdge[];
} {
  const streetLevel = station.isUnderground ? 'Street Forecourt' : 'Ground Entry';
  const concourseLevel = station.isUnderground ? 'Concourse B1' : 'Concourse L1';
  const platformLevel = station.isUnderground ? 'Platform B3' : 'Platform L2';
  const verticalZ = station.isUnderground ? -1 : 1;
  const platZ = station.isUnderground ? -3 : 2;
  const pCount = Math.max(1, Math.min(6, station.platformCount));
  const stationOffset = station.sequenceOrder * 1000;
  let nextNodeId = stationOffset + 1;
  let nextEdgeId = stationOffset + 1;

  const rawNodes: Array<Omit<IStationNavNode, 'nodeId'>> = [
    {
      nodeCode: 'MAIN_ENTRANCE',
      name: `${station.code} Main Forecourt Entrance`,
      nodeType: 'ENTRANCE',
      levelLabel: streetLevel,
      xCoord: 40,
      yCoord: 180,
      zLevel: 0,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: false,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'ACCESSIBLE_ENTRANCE',
      name: `${station.code} Step-Free Drop-Off Ramp`,
      nodeType: 'ENTRANCE',
      levelLabel: streetLevel,
      xCoord: 40,
      yCoord: 260,
      zLevel: 0,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: true,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'SECURITY_MAIN',
      name: 'Baggage X-Ray & Standard Security',
      nodeType: 'SECURITY',
      levelLabel: concourseLevel,
      xCoord: 120,
      yCoord: 180,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: false,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'SECURITY_PRIORITY',
      name: 'Accessible & Priority Security Lane',
      nodeType: 'SECURITY',
      levelLabel: concourseLevel,
      xCoord: 120,
      yCoord: 260,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: true,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'TICKET_VERIFY',
      name: 'QR Fare Gates & Concierge Check',
      nodeType: 'TICKET_VERIFICATION',
      levelLabel: concourseLevel,
      xCoord: 205,
      yCoord: 215,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: false,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'WAITING_LOUNGE',
      name: 'Central Concourse Waiting Hall',
      nodeType: 'WAITING_AREA',
      levelLabel: concourseLevel,
      xCoord: 245,
      yCoord: 130,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: false,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'ACCESSIBLE_RESTROOM',
      name: 'PRM Accessible Facility & Assistance Desk',
      nodeType: 'ACCESSIBLE_FACILITY',
      levelLabel: concourseLevel,
      xCoord: 245,
      yCoord: 300,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: true,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'ESCALATOR_BANK',
      name: 'High-Capacity Escalator Bank E1',
      nodeType: 'ESCALATOR',
      levelLabel: concourseLevel,
      xCoord: 310,
      yCoord: 145,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: false,
      isAccessibleFacility: false,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'STAIRS_BANK',
      name: 'Central Concourse Stairwell S1',
      nodeType: 'STAIRS',
      levelLabel: concourseLevel,
      xCoord: 310,
      yCoord: 205,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: false,
      isAccessibleFacility: false,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
    {
      nodeCode: 'ELEVATOR_BANK',
      name: 'Step-Free High-Speed Elevator Core L1',
      nodeType: 'ELEVATOR',
      levelLabel: concourseLevel,
      xCoord: 310,
      yCoord: 275,
      zLevel: verticalZ,
      platformNumber: null,
      gateCode: null,
      coachCode: null,
      isStepFree: true,
      isAccessibleFacility: true,
      isOperational: true,
      isIllustrative: true,
      metadata: {},
    },
  ];

  const baseEdges: Array<Omit<IStationNavEdge, 'edgeId' | 'updatedAt'>> = [
    {
      edgeCode: 'E_MAIN_TO_SEC_MAIN',
      fromNodeCode: 'MAIN_ENTRANCE',
      toNodeCode: 'SECURITY_MAIN',
      distanceMeters: 42,
      traversalSeconds: 45,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_MAIN_TO_ACC_ENTRY',
      fromNodeCode: 'MAIN_ENTRANCE',
      toNodeCode: 'ACCESSIBLE_ENTRANCE',
      distanceMeters: 28,
      traversalSeconds: 30,
      direction: 'BIDIRECTIONAL',
      transitionType: 'RAMP',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_ACC_ENTRY_TO_SEC_PRIORITY',
      fromNodeCode: 'ACCESSIBLE_ENTRANCE',
      toNodeCode: 'SECURITY_PRIORITY',
      distanceMeters: 35,
      traversalSeconds: 40,
      direction: 'BIDIRECTIONAL',
      transitionType: 'RAMP',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_SEC_MAIN_TO_TICKET',
      fromNodeCode: 'SECURITY_MAIN',
      toNodeCode: 'TICKET_VERIFY',
      distanceMeters: 48,
      traversalSeconds: 70,
      direction: 'FORWARD_ONLY',
      transitionType: 'SECURITY_LANE',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_SEC_PRIORITY_TO_TICKET',
      fromNodeCode: 'SECURITY_PRIORITY',
      toNodeCode: 'TICKET_VERIFY',
      distanceMeters: 50,
      traversalSeconds: 55,
      direction: 'FORWARD_ONLY',
      transitionType: 'SECURITY_LANE',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_TICKET_TO_LOUNGE',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'WAITING_LOUNGE',
      distanceMeters: 30,
      traversalSeconds: 30,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_TICKET_TO_ACC_FACILITY',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'ACCESSIBLE_RESTROOM',
      distanceMeters: 28,
      traversalSeconds: 28,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_TICKET_TO_ESCALATOR',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'ESCALATOR_BANK',
      distanceMeters: 52,
      traversalSeconds: 40,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: false,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_LOUNGE_TO_ESCALATOR',
      fromNodeCode: 'WAITING_LOUNGE',
      toNodeCode: 'ESCALATOR_BANK',
      distanceMeters: 35,
      traversalSeconds: 30,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: false,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_TICKET_TO_STAIRS',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'STAIRS_BANK',
      distanceMeters: 48,
      traversalSeconds: 42,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: false,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_TICKET_TO_ELEVATOR',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'ELEVATOR_BANK',
      distanceMeters: 56,
      traversalSeconds: 52,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
    {
      edgeCode: 'E_ACC_FACILITY_TO_ELEVATOR',
      fromNodeCode: 'ACCESSIBLE_RESTROOM',
      toNodeCode: 'ELEVATOR_BANK',
      distanceMeters: 32,
      traversalSeconds: 30,
      direction: 'BIDIRECTIONAL',
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
      isOperational: true,
      isTemporarilyClosed: false,
      closureReason: null,
      isIllustrative: true,
    },
  ];

  for (let p = 1; p <= pCount; p += 1) {
    const baseY = 70 + (p - 1) * Math.max(45, Math.floor(230 / Math.max(1, pCount - 1 || 1)));
    const gateCode = `${station.defaultBoardingGatePrefix}-${p}`;
    const gateNodeCode = `GATE_${p}`;
    const platNodeCode = `PLATFORM_${p}`;

    rawNodes.push(
      {
        nodeCode: gateNodeCode,
        name: `Boarding Gate ${gateCode}`,
        nodeType: 'BOARDING_GATE',
        levelLabel: platformLevel,
        xCoord: 410,
        yCoord: baseY,
        zLevel: platZ,
        platformNumber: p,
        gateCode,
        coachCode: null,
        isStepFree: true,
        isAccessibleFacility: false,
        isOperational: true,
        isIllustrative: true,
        metadata: {},
      },
      {
        nodeCode: platNodeCode,
        name: `Platform ${p} Boarding Zone`,
        nodeType: 'PLATFORM',
        levelLabel: platformLevel,
        xCoord: 495,
        yCoord: baseY,
        zLevel: platZ,
        platformNumber: p,
        gateCode,
        coachCode: null,
        isStepFree: true,
        isAccessibleFacility: false,
        isOperational: true,
        isIllustrative: true,
        metadata: {},
      }
    );

    const verticalPenalty = Math.abs(p - 1) * 12;
    baseEdges.push(
      {
        edgeCode: `E_ESCALATOR_TO_GATE_${p}`,
        fromNodeCode: 'ESCALATOR_BANK',
        toNodeCode: gateNodeCode,
        distanceMeters: 38 + verticalPenalty,
        traversalSeconds: 28 + Math.round(verticalPenalty * 0.7),
        direction: 'BIDIRECTIONAL',
        transitionType: 'ESCALATOR',
        isStepFree: false,
        isWheelchairAccessible: false,
        isTactileGuided: false,
        isOperational: true,
        isTemporarilyClosed: false,
        closureReason: null,
        isIllustrative: true,
      },
      {
        edgeCode: `E_STAIRS_TO_GATE_${p}`,
        fromNodeCode: 'STAIRS_BANK',
        toNodeCode: gateNodeCode,
        distanceMeters: 36 + verticalPenalty,
        traversalSeconds: 38 + Math.round(verticalPenalty * 0.8),
        direction: 'BIDIRECTIONAL',
        transitionType: 'STAIRS',
        isStepFree: false,
        isWheelchairAccessible: false,
        isTactileGuided: false,
        isOperational: true,
        isTemporarilyClosed: false,
        closureReason: null,
        isIllustrative: true,
      },
      {
        edgeCode: `E_ELEVATOR_TO_GATE_${p}`,
        fromNodeCode: 'ELEVATOR_BANK',
        toNodeCode: gateNodeCode,
        distanceMeters: 44 + verticalPenalty,
        traversalSeconds: 45 + Math.round(verticalPenalty * 0.75),
        direction: 'BIDIRECTIONAL',
        transitionType: 'ELEVATOR',
        isStepFree: true,
        isWheelchairAccessible: true,
        isTactileGuided: true,
        isOperational: true,
        isTemporarilyClosed: false,
        closureReason: null,
        isIllustrative: true,
      },
      {
        edgeCode: `E_GATE_${p}_TO_PLATFORM_${p}`,
        fromNodeCode: gateNodeCode,
        toNodeCode: platNodeCode,
        distanceMeters: 24,
        traversalSeconds: 22,
        direction: 'BIDIRECTIONAL',
        transitionType: 'GATE_CHANNEL',
        isStepFree: true,
        isWheelchairAccessible: true,
        isTactileGuided: true,
        isOperational: true,
        isTemporarilyClosed: false,
        closureReason: null,
        isIllustrative: true,
      }
    );

    let prevCoachNode = platNodeCode;
    COACH_ORDER.forEach((coachCode, idx) => {
      const coachNodeCode = `COACH_${p}_${coachCode}`;
      rawNodes.push({
        nodeCode: coachNodeCode,
        name: `Platform ${p} Coach ${coachCode} Zone`,
        nodeType: 'COACH_BOARDING',
        levelLabel: platformLevel,
        xCoord: 555 + idx * 45,
        yCoord: baseY,
        zLevel: platZ,
        platformNumber: p,
        gateCode: null,
        coachCode,
        isStepFree: true,
        isAccessibleFacility: false,
        isOperational: true,
        isIllustrative: true,
        metadata: {},
      });

      baseEdges.push({
        edgeCode: `E_P${p}_${prevCoachNode}_TO_${coachCode}`,
        fromNodeCode: prevCoachNode,
        toNodeCode: coachNodeCode,
        distanceMeters: 28,
        traversalSeconds: 22,
        direction: 'BIDIRECTIONAL',
        transitionType: 'PLATFORM_WALK',
        isStepFree: true,
        isWheelchairAccessible: true,
        isTactileGuided: true,
        isOperational: true,
        isTemporarilyClosed: false,
        closureReason: null,
        isIllustrative: true,
      });
      prevCoachNode = coachNodeCode;
    });
  }

  const now = new Date();
  return {
    nodes: rawNodes.map((n) => ({ ...n, nodeId: nextNodeId++ })),
    edges: baseEdges.map((e) => ({ ...e, edgeId: nextEdgeId++, updatedAt: now })),
  };
}

/**
 * Deterministic, idempotent MongoDB seeder for PRAVAHA.
 * Ensures all indexes exist before inserting/upserting reference catalog data,
 * avoids destructive wipes, never overwrites live operational clock/run mutations,
 * and requires explicit opt-in (`includeDemoData: true`) for demo users and sample bookings.
 */
export async function seedMongoDatabase(
  options: SeedMongoOptions = {}
): Promise<SeedMongoSummary> {
  const includeDemoData = Boolean(
    options.includeDemoData ?? process.env.SEED_DEMO_DATA === 'true'
  );
  const refDate = options.referenceDate || new Date().toISOString().slice(0, 10);
  const tomorrowDate = new Date(
    new Date(`${refDate}T00:00:00.000Z`).getTime() + 86400000
  )
    .toISOString()
    .slice(0, 10);

  // Create required indexes before dependent seed writes
  await ensureMongoIndexes();

  let stationsUpserted = 0;
  let platformsCount = 0;
  let trainsUpserted = 0;
  let schedulesUpserted = 0;
  let simulationClocksEnsured = 0;
  let trainRunsEnsured = 0;
  let navigationGraphsEnsured = 0;
  let demoUsersEnsured = 0;
  let sampleBookingsEnsured = 0;
  let sampleSeatAllocationsEnsured = 0;

  const stationByCode = new Map(MAHSR_STATIONS.map((s) => [s.code, s]));

  // 1. Seed 12 corridor stations & verified platforms (insert-only / catalog reference fields; never overwrite operational platform status)
  for (const st of MAHSR_STATIONS) {
    const platforms = Array.from({ length: st.platformCount }, (_, idx) => ({
      platformNumber: idx + 1,
      boardingGate: `${st.defaultBoardingGatePrefix}-${idx + 1}`,
      status: 'NORMAL' as const,
    }));
    platformsCount += platforms.length;

    await StationModel.updateOne(
      { code: st.code },
      {
        $setOnInsert: {
          stationId: st.sequenceOrder,
          code: st.code,
          platforms,
        },
        $set: {
          name: st.name,
          shortName: st.shortName,
          city: st.city,
          state: st.state,
          sequenceOrder: st.sequenceOrder,
          kmFromMumbai: st.kmFromMumbai,
          isUnderground: st.isUnderground,
          latitude: st.latitude,
          longitude: st.longitude,
          platformCount: st.platformCount,
          defaultBoardingGatePrefix: st.defaultBoardingGatePrefix,
          tagline: st.tagline,
          parkingInfo: st.parkingInfo,
          taxiInfo: st.taxiInfo,
          facilities: st.facilities,
          accessibilityNotes: st.accessibilityNotes,
        },
      },
      { upsert: true }
    );
    stationsUpserted += 1;

    // Seed StationNavigationGraph once per station (preserve any operational edge closures on repeat runs)
    const graphLayout = buildStationNavGraph(st);
    const graphRes = await StationNavigationGraphModel.updateOne(
      { stationId: st.sequenceOrder },
      {
        $setOnInsert: {
          stationId: st.sequenceOrder,
          stationCode: st.code,
          nodes: graphLayout.nodes,
          edges: graphLayout.edges,
        },
      },
      { upsert: true }
    );
    if (graphRes.upsertedCount > 0 || graphRes.matchedCount > 0) {
      navigationGraphsEnsured += 1;
    }
  }

  // 2. Seed 8 separate Trains (with train-owned coaches & seats) and 8 Schedules
  let maxCoachId = 0;
  let maxSeatId = 0;
  const stopsByScheduleId = new Map<number, IScheduleStop[]>();

  for (const def of TRAIN_DEFS) {
    const isNb = def.direction === 'NORTHBOUND';
    const inventory = buildTrainCoachesAndSeats(def.trainId);
    maxCoachId = Math.max(maxCoachId, inventory.maxCoachId);
    maxSeatId = Math.max(maxSeatId, inventory.maxSeatId);

    await TrainModel.updateOne(
      { trainId: def.trainId },
      {
        $setOnInsert: {
          trainId: def.trainId,
          trainNumber: def.trainNumber,
          status: 'ACTIVE',
          coaches: inventory.coaches,
        },
        $set: {
          trainName: def.trainName,
          serviceType: def.serviceType,
          direction: def.direction,
          routeCode: isNb ? 'MAHSR-NB' : 'MAHSR-SB',
          routeName: isNb
            ? 'Mumbai (BKC) → Sabarmati High-Speed Corridor'
            : 'Sabarmati → Mumbai (BKC) High-Speed Corridor',
          originStationCode: isNb ? 'MUM' : 'SBR',
          destinationStationCode: isNb ? 'SBR' : 'MUM',
          totalDistanceKm: 508.2,
          totalCoaches: inventory.coaches.length,
          maxSpeedKmh: 320,
        },
      },
      { upsert: true }
    );
    trainsUpserted += 1;

    const stops = buildScheduleStops(def, stationByCode);
    stopsByScheduleId.set(def.scheduleId, stops);

    await ScheduleModel.updateOne(
      { scheduleId: def.scheduleId },
      {
        $setOnInsert: {
          scheduleId: def.scheduleId,
        },
        $set: {
          trainId: def.trainId,
          trainNumber: def.trainNumber,
          direction: def.direction,
          departureTimeIst: def.departureHHMM,
          arrivalTimeIst: addMinutesToHHMM(def.departureHHMM, def.totalDurationMin),
          durationMinutes: def.totalDurationMin,
          baseFareStandard: def.baseFareStandard,
          baseFareExecutive: def.baseFareExecutive,
          baseFareBusiness: def.baseFareBusiness,
          runsOnDays: 'DAILY',
          isIllustrative: true,
          stops,
        },
      },
      { upsert: true }
    );
    schedulesUpserted += 1;
  }

  // 3. Seed centralized SimulationClocks (LIVE & SANDBOX) without overwriting active runtime state
  for (const mode of ['LIVE', 'SANDBOX'] as const) {
    await SimulationClockModel.updateOne(
      { _id: mode },
      {
        $setOnInsert: {
          _id: mode,
          activeRunDate: refDate,
          simMinutesSinceMidnight: 360,
          speedMultiplier: 120,
          isRunning: false,
          lastWallTickAt: new Date(),
          version: 1,
        },
      },
      { upsert: true }
    );
    simulationClocksEnsured += 1;
  }

  // 4. Seed baseline LIVE and SANDBOX TrainRuns for refDate cleanly (1..16) without overwriting live operational mutations
  let nextSeedRunId = 1;
  for (const def of TRAIN_DEFS) {
    const stops = stopsByScheduleId.get(def.scheduleId)!;
    const runStops = buildTrainRunStops(def.departureHHMM, stops);
    const firstCode = def.stopCodes[0];
    const secondCode = def.stopCodes[1] ?? firstCode;
    const firstArrivalOffset = stops[1]?.arrivalOffsetMin ?? 15;

    for (const runMode of ['LIVE', 'SANDBOX'] as const) {
      const deterministicRunId = nextSeedRunId++;
      await TrainRunModel.updateOne(
        { scheduleId: def.scheduleId, runDate: refDate, runMode },
        {
          $setOnInsert: {
            trainRunId: deterministicRunId,
            scheduleId: def.scheduleId,
            trainId: def.trainId,
            runDate: refDate,
            runMode,
            sandboxResetCount: 0,
            isRunning: false,
            speedMultiplier: 120,
            elapsedSimMinutes: 0,
            progressRatio: 0,
            currentKm: 0,
            currentSpeedKmh: 0,
            currentStationCode: firstCode,
            nextStationCode: secondCode,
            etaNextStationMin: firstArrivalOffset,
            etaDestinationMin: def.totalDurationMin,
            delayMinutes: 0,
            activePlatform: stops[0]?.defaultPlatform ?? 1,
            boardingStatus: 'NOT_STARTED',
            phase: 'SCHEDULED',
            telemetrySource: 'VIRTUAL_ENGINE',
            stops: runStops,
          },
        },
        { upsert: true }
      );
      trainRunsEnsured += 1;
    }
  }

  // Floor the trainRunId counter safely above both seeded runs (1..16) and any existing higher runtime run IDs
  const highestExistingRun = await TrainRunModel.findOne({})
    .sort({ trainRunId: -1 })
    .select({ trainRunId: 1 })
    .lean();
  let maxTrainRunIdFloor = Math.max(nextSeedRunId - 1, highestExistingRun?.trainRunId ?? 0);
  await ensureCounterAtLeast('trainRunId', maxTrainRunIdFloor);

  // 5. Explicit Opt-In Demo Data (never mixed into production defaults unless SEED_DEMO_DATA=true or includeDemoData=true)
  if (includeDemoData) {
    const demoPassHash = await bcrypt.hash('DemoPass@2026', 10);
    const opsPassHash = await bcrypt.hash('OpsAdmin@2026', 10);

    const demoAccounts = [
      {
        _id: DEMO_PASSENGER_ID,
        email: 'aarav.mehta@mahsr-demo.in',
        emailNormalized: normalizeEmailIdentifier('aarav.mehta@mahsr-demo.in'),
        emailVerified: true,
        phone: '+91 98201 44510',
        phoneNormalized: normalizePhoneIdentifier('+91 98201 44510'),
        phoneVerified: true,
        passwordHash: demoPassHash,
        fullName: 'Aarav Mehta',
        isGuest: false,
        authProvider: 'email' as const,
        role: 'PASSENGER' as const,
        preferredLanguage: 'en' as const,
      },
      {
        _id: DEMO_OPS_ADMIN_ID,
        email: 'ops.control@mahsr-demo.in',
        emailNormalized: normalizeEmailIdentifier('ops.control@mahsr-demo.in'),
        emailVerified: true,
        phone: '+91 98200 00001',
        phoneNormalized: normalizePhoneIdentifier('+91 98200 00001'),
        phoneVerified: true,
        passwordHash: opsPassHash,
        fullName: 'NHSRCL Operations Control',
        isGuest: false,
        authProvider: 'email' as const,
        role: 'OPERATIONS_ADMIN' as const,
        preferredLanguage: 'en' as const,
      },
      {
        _id: DEMO_OCCUPANT_ID,
        email: 'sample.occupant@mahsr-demo.in',
        emailNormalized: normalizeEmailIdentifier('sample.occupant@mahsr-demo.in'),
        emailVerified: true,
        phone: '+91 90000 00000',
        phoneNormalized: normalizePhoneIdentifier('+91 90000 00000'),
        phoneVerified: true,
        passwordHash: demoPassHash,
        fullName: 'Riya Patel',
        isGuest: false,
        authProvider: 'email' as const,
        role: 'PASSENGER' as const,
        preferredLanguage: 'en' as const,
      },
    ];

    for (const acc of demoAccounts) {
      await UserModel.updateOne(
        { emailNormalized: acc.emailNormalized },
        {
          $setOnInsert: acc,
        },
        { upsert: true }
      );
      demoUsersEnsured += 1;
    }

    // Seed deterministic, schema-valid, class-coherent sample occupied bookings & matching SeatAllocations
    // for the first 4 trains across refDate + tomorrowDate (1..6 passengers per booking).
    const sampleSeatPairs = new Set(['C1:1A', 'C1:2B', 'C1:3E', 'C1:4D', 'E1:1A', 'E1:2D', 'B1:1A', 'B1:3C']);
    const sampleDefs = TRAIN_DEFS.slice(0, 4);
    const classSuffix: Record<CoachClass, string> = {
      STANDARD: 'C',
      EXECUTIVE: 'E',
      BUSINESS: 'B',
    };

    for (const def of sampleDefs) {
      const trainDoc = await TrainModel.findOne({ trainId: def.trainId }).lean();
      const schedStops = stopsByScheduleId.get(def.scheduleId)!;
      if (!trainDoc || schedStops.length < 2) continue;

      const selectedByClass = new Map<
        CoachClass,
        Array<{ seatId: number; coachCode: string; coachClass: CoachClass; coachPosition: number; seatNumber: string }>
      >();
      for (const coach of trainDoc.coaches) {
        for (const seat of coach.seats) {
          if (sampleSeatPairs.has(`${coach.coachCode}:${seat.seatNumber}`)) {
            const list = selectedByClass.get(coach.coachClass) ?? [];
            list.push({
              seatId: seat.seatId,
              coachCode: coach.coachCode,
              coachClass: coach.coachClass,
              coachPosition: coach.positionIndex,
              seatNumber: seat.seatNumber,
            });
            selectedByClass.set(coach.coachClass, list);
          }
        }
      }

      const originStop = schedStops[0];
      const destStop = schedStops[schedStops.length - 1];
      const segmentKm = computeSegmentKm(originStop.distanceKm, destStop.distanceKm);
      const distanceRatio = computeDistanceRatio(segmentKm);

      for (const travelDate of [refDate, tomorrowDate]) {
        let actualRun = await TrainRunModel.findOne({
          scheduleId: def.scheduleId,
          runDate: travelDate,
          runMode: 'LIVE' satisfies RunMode,
        })
          .select({ trainRunId: 1 })
          .lean();

        if (!actualRun) {
          const allocatedRunId = await getNextSequence('trainRunId');
          maxTrainRunIdFloor = Math.max(maxTrainRunIdFloor, allocatedRunId);
          await TrainRunModel.updateOne(
            { scheduleId: def.scheduleId, runDate: travelDate, runMode: 'LIVE' satisfies RunMode },
            {
              $setOnInsert: {
                trainRunId: allocatedRunId,
                scheduleId: def.scheduleId,
                trainId: def.trainId,
                runDate: travelDate,
                runMode: 'LIVE',
                sandboxResetCount: 0,
                isRunning: false,
                speedMultiplier: 120,
                elapsedSimMinutes: 0,
                progressRatio: 0,
                currentKm: 0,
                currentSpeedKmh: 0,
                currentStationCode: def.stopCodes[0],
                nextStationCode: def.stopCodes[1] ?? def.stopCodes[0],
                etaNextStationMin: schedStops[1]?.arrivalOffsetMin ?? 15,
                etaDestinationMin: def.totalDurationMin,
                delayMinutes: 0,
                activePlatform: originStop.defaultPlatform,
                boardingStatus: 'NOT_STARTED',
                phase: 'SCHEDULED',
                telemetrySource: 'VIRTUAL_ENGINE',
                stops: buildTrainRunStops(def.departureHHMM, schedStops),
              },
            },
            { upsert: true }
          );

          actualRun = await TrainRunModel.findOne({
            scheduleId: def.scheduleId,
            runDate: travelDate,
            runMode: 'LIVE',
          })
            .select({ trainRunId: 1 })
            .lean();
        }

        const runId = actualRun!.trainRunId;
        const compactDate = travelDate.replace(/-/g, '').slice(4);

        for (const coachClass of ['STANDARD', 'EXECUTIVE', 'BUSINESS'] as const) {
          const classSeats = selectedByClass.get(coachClass);
          if (!classSeats || classSeats.length === 0) continue;

          const baseFare =
            coachClass === 'BUSINESS'
              ? def.baseFareBusiness
              : coachClass === 'EXECUTIVE'
                ? def.baseFareExecutive
                : def.baseFareStandard;
          const perSeatFare = computeCoachClassFareInr(baseFare, distanceRatio);
          const seatFares = classSeats.map(() => perSeatFare);
          const fareBreakdown = computeBookingFareBreakdown(seatFares);

          const bookingRef = `MHS${def.scheduleId}${classSuffix[coachClass]}${compactDate}`.slice(0, 16);
          const bookingId = deterministicUuid(`pravaha:seed-booking:${def.scheduleId}:${coachClass}:${travelDate}`);
          const ticketId = deterministicUuid(`pravaha:seed-ticket:${def.scheduleId}:${coachClass}:${travelDate}`);
          const ticketCode = `TKT${bookingRef}`;
          const issuedAtIso = `${refDate}T00:00:00.000Z`;
          const { qrPayload, qrSignature } = createSignedQrTicket({
            v: 1,
            ticketCode,
            bookingRef,
            trainNumber: def.trainNumber,
            originCode: originStop.stationCode,
            destinationCode: destStop.stationCode,
            travelDate,
            seats: classSeats.map((st) => `${st.coachCode}-${st.seatNumber}`),
            issuedAt: issuedAtIso,
          });

          const existingBooking = await BookingModel.findOne({ bookingRef })
            .select({ _id: 1 })
            .lean();

          let resolvedBookingId = existingBooking?._id ?? bookingId;

          if (!existingBooking) {
            const candidateBooking: IBooking = {
              _id: bookingId,
              bookingRef,
              userId: DEMO_OCCUPANT_ID,
              scheduleId: def.scheduleId,
              trainId: def.trainId,
              trainRunId: runId,
              runMode: 'LIVE',
              originStationId: originStop.stationId,
              destinationStationId: destStop.stationId,
              originCode: originStop.stationCode,
              destinationCode: destStop.stationCode,
              originStopSequence: originStop.stopSequence,
              destinationStopSequence: destStop.stopSequence,
              travelDate,
              coachClass,
              journeyState: 'BOOKED',
              totalFareInr: fareBreakdown.totalFareInr,
              fareBreakdown: { ...fareBreakdown, illustrative: true },
              assignedPlatform: originStop.defaultPlatform,
              boardingGate: originStop.defaultGate,
              boardingStatus: 'NOT_STARTED',
              paymentStatus: 'CONFIRMED',
              assistanceRequested: false,
              assistanceNote: null,
              currentCheckpoint: 'NONE',
              passengers: classSeats.map((st, idx) => ({
                passengerId: deterministicUuid(`pravaha:seed-pax:${bookingRef}:${st.seatId}`),
                fullName: `Corridor Passenger ${idx + 1}`,
                age: 28 + idx,
                gender: 'OTHER',
                idType: 'AADHAAR',
                idLast4: '4210',
                seatId: st.seatId,
                coachCode: st.coachCode,
                coachPosition: st.coachPosition,
                seatNumber: st.seatNumber,
                passengerFareInr: seatFares[idx] ?? baseFare,
                accessibilityNeed: false,
              })),
              ticket: {
                ticketId,
                ticketCode,
                qrPayload,
                qrSignature,
                status: 'VALID',
                issuedAt: new Date(issuedAtIso),
                validatedAt: null,
              },
            };

            // Enforce full Mongoose schema validation before upserting
            await new BookingModel(candidateBooking).validate();

            await BookingModel.updateOne(
              { bookingRef },
              {
                $setOnInsert: candidateBooking,
              },
              { upsert: true }
            );
            sampleBookingsEnsured += 1;
            resolvedBookingId = bookingId;

            for (const st of classSeats) {
              for (let seg = originStop.stopSequence; seg < destStop.stopSequence; seg += 1) {
                const allocRes = await SeatAllocationModel.updateOne(
                  { trainRunId: runId, seatId: st.seatId, segmentIndex: seg },
                  {
                    $setOnInsert: {
                      trainRunId: runId,
                      scheduleId: def.scheduleId,
                      travelDate,
                      seatId: st.seatId,
                      segmentIndex: seg,
                      kind: 'BOOKED',
                      userId: DEMO_OCCUPANT_ID,
                      bookingId: resolvedBookingId,
                    },
                  },
                  { upsert: true }
                );
                if (allocRes.upsertedCount > 0 || allocRes.matchedCount > 0) {
                  sampleSeatAllocationsEnsured += 1;
                }
              }
            }
          }
        }
      }
    }
  }

  // 6. Synchronize atomic Counter floors above seeded numeric IDs so future writes never collide
  await Promise.all([
    ensureCounterAtLeast('stationId', MAHSR_STATIONS.length),
    ensureCounterAtLeast('trainId', TRAIN_DEFS.length),
    ensureCounterAtLeast('scheduleId', TRAIN_DEFS.length),
    ensureCounterAtLeast('coachId', maxCoachId),
    ensureCounterAtLeast('seatId', maxSeatId),
    ensureCounterAtLeast('trainRunId', maxTrainRunIdFloor),
    ensureCounterAtLeast('journeyHistoryId', 0),
    ensureCounterAtLeast('simulationEventId', 0),
    ensureCounterAtLeast('domainOutboxDispatchSeq', 0),
  ]);

  return {
    stationsUpserted,
    platformsCount,
    trainsUpserted,
    schedulesUpserted,
    simulationClocksEnsured,
    trainRunsEnsured,
    navigationGraphsEnsured,
    demoUsersEnsured,
    sampleBookingsEnsured,
    sampleSeatAllocationsEnsured,
  };
}

if (require.main === module) {
  const includeDemoData =
    process.argv.includes('--demo') || process.env.SEED_DEMO_DATA === 'true';
  connectMongoDB()
    .then(async () => {
      const summary = await seedMongoDatabase({ includeDemoData });
      console.log(
        `[MongoDB Seed] Completed (includeDemoData=${includeDemoData}):`,
        JSON.stringify(summary)
      );
    })
    .then(async () => {
      await disconnectMongoDB();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[MongoDB Seed] Failed:', err);
      await disconnectMongoDB().catch(() => undefined);
      process.exit(1);
    });
}
