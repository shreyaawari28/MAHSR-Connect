import {
  PassengerCheckpoint,
  StationNavEdgeDto,
  StationNavInstructionDto,
  StationNavNodeDto,
} from '@pravaha/contracts';

export interface RouteComputeInput {
  nodes: StationNavNodeDto[];
  edges: StationNavEdgeDto[];
  fromNodeCode: string;
  toNodeCode: string;
  stepFreeOnly: boolean;
  wheelchairRequired: boolean;
}

export interface RouteComputeOutput {
  reachable: boolean;
  reroutedDueToClosure: boolean;
  closedEdgesEncountered: string[];
  totalDistanceMeters: number;
  totalWalkSeconds: number;
  totalWalkMinutes: number;
  elevatorTransfers: number;
  unreachableReason?: string;
  instructions: StationNavInstructionDto[];
  geometry: Array<{ nodeCode: string; x: number; y: number; z: number; levelLabel: string }>;
}

interface AdjEntry {
  edge: StationNavEdgeDto;
  toNodeId: number;
}

function buildInstructionText(
  fromNode: StationNavNodeDto,
  toNode: StationNavNodeDto,
  edge: StationNavEdgeDto
): string {
  const secLabel = `${edge.traversalSeconds}s (~${Math.round(edge.distanceMeters)}m)`;
  switch (edge.transitionType) {
    case 'ELEVATOR':
      return `Take Elevator (${fromNode.name}) to ${toNode.levelLabel} toward ${toNode.name} (${secLabel}).`;
    case 'ESCALATOR':
      return `Use Escalator via ${fromNode.name} to ${toNode.name} (${secLabel}).`;
    case 'STAIRS':
      return `Take Stairs via ${fromNode.name} to ${toNode.name} (${secLabel}).`;
    case 'RAMP':
      return `Follow step-free ramp from ${fromNode.name} to ${toNode.name} (${secLabel}).`;
    case 'SECURITY_LANE':
      return `Complete baggage & security screening to reach ${toNode.name} (${secLabel}).`;
    case 'GATE_CHANNEL':
      return `Pass through boarding gate ${fromNode.gateCode || fromNode.name} onto ${toNode.name} (${secLabel}).`;
    case 'PLATFORM_WALK':
      return `Walk along platform toward ${toNode.name} (${secLabel}).`;
    default:
      return `Proceed from ${fromNode.name} to ${toNode.name} (${secLabel}).`;
  }
}

function runDijkstra(
  nodesById: Map<number, StationNavNodeDto>,
  edges: StationNavEdgeDto[],
  startId: number,
  goalId: number,
  options: {
    ignoreClosures: boolean;
    stepFreeOnly: boolean;
    wheelchairRequired: boolean;
  }
): {
  found: boolean;
  pathEdges: Array<{ edge: StationNavEdgeDto; from: StationNavNodeDto; to: StationNavNodeDto }>;
  totalSeconds: number;
  totalMeters: number;
} {
  const adj = new Map<number, AdjEntry[]>();
  for (const nId of nodesById.keys()) {
    adj.set(nId, []);
  }

  for (const edge of edges) {
    const fromNode = nodesById.get(edge.fromNodeId);
    const toNode = nodesById.get(edge.toNodeId);
    if (!fromNode || !toNode) continue;

    if (!options.ignoreClosures) {
      if (!edge.isOperational || edge.isTemporarilyClosed) continue;
      if (!fromNode.isOperational || !toNode.isOperational) continue;
    }

    if (options.stepFreeOnly && !edge.isStepFree) continue;
    if (options.wheelchairRequired && (!edge.isStepFree || !edge.isWheelchairAccessible)) continue;

    adj.get(edge.fromNodeId)?.push({ edge, toNodeId: edge.toNodeId });
    if (edge.direction === 'BIDIRECTIONAL') {
      adj.get(edge.toNodeId)?.push({ edge, toNodeId: edge.fromNodeId });
    }
  }

  const dist = new Map<number, number>();
  const distMeters = new Map<number, number>();
  const prev = new Map<number, { prevNodeId: number; edge: StationNavEdgeDto }>();
  const visited = new Set<number>();

  for (const id of nodesById.keys()) {
    dist.set(id, Number.POSITIVE_INFINITY);
    distMeters.set(id, Number.POSITIVE_INFINITY);
  }
  dist.set(startId, 0);
  distMeters.set(startId, 0);

  while (true) {
    let u: number | null = null;
    let bestCost = Number.POSITIVE_INFINITY;

    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < bestCost) {
        bestCost = d;
        u = id;
      }
    }

    if (u === null || bestCost === Number.POSITIVE_INFINITY) break;
    if (u === goalId) break;
    visited.add(u);

    const neighbors = adj.get(u) ?? [];
    for (const next of neighbors) {
      if (visited.has(next.toNodeId)) continue;
      const altSec = bestCost + next.edge.traversalSeconds;
      const altMeters = (distMeters.get(u) ?? 0) + next.edge.distanceMeters;
      const currentDist = dist.get(next.toNodeId) ?? Number.POSITIVE_INFINITY;
      const currentMeters = distMeters.get(next.toNodeId) ?? Number.POSITIVE_INFINITY;

      // Prefer tactile-guided walkways only on equal walk time
      const currentPrevEdge = prev.get(next.toNodeId)?.edge;
      const betterTieBreak =
        altSec === currentDist &&
        (altMeters < currentMeters ||
          (altMeters === currentMeters &&
            next.edge.isTactileGuided &&
            !(currentPrevEdge?.isTactileGuided ?? false)));

      if (altSec < currentDist || betterTieBreak) {
        dist.set(next.toNodeId, altSec);
        distMeters.set(next.toNodeId, altMeters);
        prev.set(next.toNodeId, { prevNodeId: u, edge: next.edge });
      }
    }
  }

  if ((dist.get(goalId) ?? Number.POSITIVE_INFINITY) === Number.POSITIVE_INFINITY) {
    return { found: false, pathEdges: [], totalSeconds: 0, totalMeters: 0 };
  }

  const reconstructed: Array<{
    edge: StationNavEdgeDto;
    from: StationNavNodeDto;
    to: StationNavNodeDto;
  }> = [];
  let cursor: number | undefined = goalId;
  while (cursor !== undefined && cursor !== startId) {
    const step = prev.get(cursor);
    if (!step) break;
    const fromNode = nodesById.get(step.prevNodeId)!;
    const toNode = nodesById.get(cursor)!;
    reconstructed.unshift({ edge: step.edge, from: fromNode, to: toNode });
    cursor = step.prevNodeId;
  }

  return {
    found: true,
    pathEdges: reconstructed,
    totalSeconds: Math.round(dist.get(goalId) ?? 0),
    totalMeters: Number((distMeters.get(goalId) ?? 0).toFixed(1)),
  };
}

export function resolveNodeCodeForCheckpoint(
  checkpoint: PassengerCheckpoint | undefined,
  options: {
    platformNumber: number;
    coachCode?: string | null;
    stepFreeOnly?: boolean;
  }
): string {
  const accessible = Boolean(options.stepFreeOnly);
  switch (checkpoint) {
    case 'PASSED_SECURITY':
      return accessible ? 'SECURITY_PRIORITY' : 'SECURITY_MAIN';
    case 'TICKET_VERIFIED':
      return 'TICKET_VERIFY';
    case 'AT_WAITING_AREA':
      return 'WAITING_LOUNGE';
    case 'AT_BOARDING_GATE':
      return `GATE_${options.platformNumber}`;
    case 'ON_PLATFORM':
      return `PLATFORM_${options.platformNumber}`;
    case 'AT_COACH':
    case 'BOARDED':
      return options.coachCode
        ? `COACH_${options.platformNumber}_${options.coachCode}`
        : `PLATFORM_${options.platformNumber}`;
    case 'AT_ENTRANCE':
    case 'NONE':
    default:
      return accessible ? 'ACCESSIBLE_ENTRANCE' : 'MAIN_ENTRANCE';
  }
}

export function computeStationRoute(input: RouteComputeInput): RouteComputeOutput {
  const nodesById = new Map<number, StationNavNodeDto>();
  const nodesByCode = new Map<string, StationNavNodeDto>();
  for (const n of input.nodes) {
    nodesById.set(n.id, n);
    nodesByCode.set(n.nodeCode, n);
  }

  const startNode = nodesByCode.get(input.fromNodeCode);
  const goalNode = nodesByCode.get(input.toNodeCode);

  if (!startNode || !goalNode) {
    return {
      reachable: false,
      reroutedDueToClosure: false,
      closedEdgesEncountered: [],
      totalDistanceMeters: 0,
      totalWalkSeconds: 0,
      totalWalkMinutes: 0,
      elevatorTransfers: 0,
      unreachableReason: !startNode
        ? `Start node "${input.fromNodeCode}" does not exist in this station graph`
        : `Destination node "${input.toNodeCode}" does not exist in this station graph`,
      instructions: [],
      geometry: [],
    };
  }

  const liveRoute = runDijkstra(nodesById, input.edges, startNode.id, goalNode.id, {
    ignoreClosures: false,
    stepFreeOnly: input.stepFreeOnly,
    wheelchairRequired: input.wheelchairRequired,
  });

  const unconstrainedRoute = runDijkstra(nodesById, input.edges, startNode.id, goalNode.id, {
    ignoreClosures: true,
    stepFreeOnly: input.stepFreeOnly,
    wheelchairRequired: input.wheelchairRequired,
  });

  const blockedFromIdeal = unconstrainedRoute.pathEdges
    .filter((step) => step.edge.isTemporarilyClosed || !step.edge.isOperational)
    .map((step) => step.edge.edgeCode);

  if (!liveRoute.found) {
    return {
      reachable: false,
      reroutedDueToClosure: blockedFromIdeal.length > 0,
      closedEdgesEncountered: blockedFromIdeal,
      totalDistanceMeters: 0,
      totalWalkSeconds: 0,
      totalWalkMinutes: 0,
      elevatorTransfers: 0,
      unreachableReason:
        blockedFromIdeal.length > 0
          ? `Route blocked by closed or unavailable corridor segments: ${blockedFromIdeal.join(', ')}`
          : input.stepFreeOnly || input.wheelchairRequired
            ? 'No step-free / wheelchair-accessible route currently reaches the selected destination.'
            : 'No passable path currently connects the selected start and destination.',
      instructions: [],
      geometry: [],
    };
  }

  const instructions: StationNavInstructionDto[] = liveRoute.pathEdges.map((step, index) => ({
    stepIndex: index + 1,
    fromNodeCode: step.from.nodeCode,
    toNodeCode: step.to.nodeCode,
    fromLabel: step.from.name,
    toLabel: step.to.name,
    levelLabel: step.to.levelLabel,
    transitionType: step.edge.transitionType,
    distanceMeters: step.edge.distanceMeters,
    traversalSeconds: step.edge.traversalSeconds,
    isStepFree: step.edge.isStepFree,
    isTactileGuided: step.edge.isTactileGuided,
    instructionText: buildInstructionText(step.from, step.to, step.edge),
    fromCoord: { x: step.from.x, y: step.from.y, z: step.from.zLevel },
    toCoord: { x: step.to.x, y: step.to.y, z: step.to.zLevel },
  }));

  const geometry = [
    {
      nodeCode: startNode.nodeCode,
      x: startNode.x,
      y: startNode.y,
      z: startNode.zLevel,
      levelLabel: startNode.levelLabel,
    },
    ...liveRoute.pathEdges.map((step) => ({
      nodeCode: step.to.nodeCode,
      x: step.to.x,
      y: step.to.y,
      z: step.to.zLevel,
      levelLabel: step.to.levelLabel,
    })),
  ];

  const elevatorTransfers = liveRoute.pathEdges.filter(
    (s) => s.edge.transitionType === 'ELEVATOR'
  ).length;

  return {
    reachable: true,
    reroutedDueToClosure: blockedFromIdeal.length > 0,
    closedEdgesEncountered: blockedFromIdeal,
    totalDistanceMeters: liveRoute.totalMeters,
    totalWalkSeconds: liveRoute.totalSeconds,
    totalWalkMinutes: Number((liveRoute.totalSeconds / 60).toFixed(1)),
    elevatorTransfers,
    instructions,
    geometry,
  };
}
