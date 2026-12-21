import {
  StationNavEdgeTransitionType,
  StationNavNodeType,
} from '@pravaha/contracts';
import { Schema, model, models } from 'mongoose';

export interface IStationNavNode {
  nodeId: number;
  nodeCode: string;
  name: string;
  nodeType: StationNavNodeType;
  levelLabel: string;
  xCoord: number;
  yCoord: number;
  zLevel: number;
  platformNumber?: number | null;
  gateCode?: string | null;
  coachCode?: string | null;
  isStepFree: boolean;
  isAccessibleFacility: boolean;
  isOperational: boolean;
  isIllustrative: boolean;
  metadata: Record<string, unknown>;
}

export interface IStationNavEdge {
  edgeId: number;
  edgeCode: string;
  fromNodeCode: string;
  toNodeCode: string;
  distanceMeters: number;
  traversalSeconds: number;
  direction: 'BIDIRECTIONAL' | 'FORWARD_ONLY';
  transitionType: StationNavEdgeTransitionType;
  isStepFree: boolean;
  isWheelchairAccessible: boolean;
  isTactileGuided: boolean;
  isOperational: boolean;
  isTemporarilyClosed: boolean;
  closureReason?: string | null;
  isIllustrative: boolean;
  updatedAt: Date;
}

export interface IStationNavigationGraph {
  stationId: number;
  stationCode: string;
  nodes: IStationNavNode[];
  edges: IStationNavEdge[];
  createdAt?: Date;
  updatedAt?: Date;
}

const stationNavNodeSchema = new Schema<IStationNavNode>(
  {
    nodeId: { type: Number, required: true, min: 1 },
    nodeCode: { type: String, required: true, trim: true, maxlength: 48 },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    nodeType: {
      type: String,
      required: true,
      enum: [
        'ENTRANCE',
        'SECURITY',
        'TICKET_VERIFICATION',
        'BOARDING_GATE',
        'PLATFORM',
        'COACH_BOARDING',
        'ELEVATOR',
        'ESCALATOR',
        'STAIRS',
        'WAITING_AREA',
        'ACCESSIBLE_FACILITY',
      ],
    },
    levelLabel: { type: String, required: true, maxlength: 40 },
    xCoord: { type: Number, required: true },
    yCoord: { type: Number, required: true },
    zLevel: { type: Number, required: true, default: 0 },
    platformNumber: { type: Number, default: null },
    gateCode: { type: String, default: null, maxlength: 24 },
    coachCode: { type: String, default: null, maxlength: 10 },
    isStepFree: { type: Boolean, required: true, default: true },
    isAccessibleFacility: { type: Boolean, required: true, default: false },
    isOperational: { type: Boolean, required: true, default: true },
    isIllustrative: { type: Boolean, required: true, default: true },
    metadata: { type: Schema.Types.Mixed, required: true, default: {} },
  },
  { _id: false }
);

const stationNavEdgeSchema = new Schema<IStationNavEdge>(
  {
    edgeId: { type: Number, required: true, min: 1 },
    edgeCode: { type: String, required: true, trim: true, maxlength: 80 },
    fromNodeCode: { type: String, required: true, trim: true, maxlength: 48 },
    toNodeCode: { type: String, required: true, trim: true, maxlength: 48 },
    distanceMeters: { type: Number, required: true, min: 0 },
    traversalSeconds: { type: Number, required: true, min: 0 },
    direction: {
      type: String,
      required: true,
      enum: ['BIDIRECTIONAL', 'FORWARD_ONLY'],
      default: 'BIDIRECTIONAL',
    },
    transitionType: {
      type: String,
      required: true,
      enum: [
        'WALKWAY',
        'ELEVATOR',
        'ESCALATOR',
        'STAIRS',
        'RAMP',
        'SECURITY_LANE',
        'GATE_CHANNEL',
        'PLATFORM_WALK',
      ],
      default: 'WALKWAY',
    },
    isStepFree: { type: Boolean, required: true, default: true },
    isWheelchairAccessible: { type: Boolean, required: true, default: true },
    isTactileGuided: { type: Boolean, required: true, default: true },
    isOperational: { type: Boolean, required: true, default: true },
    isTemporarilyClosed: { type: Boolean, required: true, default: false },
    closureReason: { type: String, default: null },
    isIllustrative: { type: Boolean, required: true, default: true },
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  { _id: false }
);

const stationNavigationGraphSchema = new Schema<IStationNavigationGraph>(
  {
    stationId: { type: Number, required: true, min: 1 },
    stationCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 10 },
    nodes: { type: [stationNavNodeSchema], required: true, default: [] },
    edges: { type: [stationNavEdgeSchema], required: true, default: [] },
  },
  {
    collection: 'stationNavigationGraphs',
    timestamps: true,
    versionKey: false,
  }
);

stationNavigationGraphSchema.index({ stationId: 1 }, { unique: true });
stationNavigationGraphSchema.index({ stationCode: 1 }, { unique: true });

export const StationNavigationGraphModel =
  models.StationNavigationGraph ||
  model<IStationNavigationGraph>(
    'StationNavigationGraph',
    stationNavigationGraphSchema,
    'stationNavigationGraphs'
  );
