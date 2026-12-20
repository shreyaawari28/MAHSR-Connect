import type {
  PassengerCheckpoint,
  StationNavigationRouteResponse,
  StationNavEdgeDto,
  StationNavInstructionDto,
  StationNavNodeDto,
} from '@pravaha/contracts';
import type { CachedStationGraph } from './offlineStore';

export function resolveCheckpointNodeCode(
  checkpoint: PassengerCheckpoint | undefined,
  platformNumber: number,
  coachCode?: string | null,
  stepFreeOnly?: boolean
): string {
  switch (checkpoint) {
    case 'PASSED_SECURITY':
      return stepFreeOnly ? 'SECURITY_PRIORITY' : 'SECURITY_MAIN';
    case 'TICKET_VERIFIED':
      return 'TICKET_VERIFY';
    case 'AT_WAITING_AREA':
      return 'WAITING_LOUNGE';
    case 'AT_BOARDING_GATE':
      return `GATE_${platformNumber}`;
    case 'ON_PLATFORM':
      return `PLATFORM_${platformNumber}`;
    case 'AT_COACH':
    case 'BOARDED':
      return coachCode ? `COACH_${platformNumber}_${coachCode}` : `PLATFORM_${platformNumber}`;
    case 'AT_ENTRANCE':
    case 'NONE':
    default:
      return stepFreeOnly ? 'ACCESSIBLE_ENTRANCE' : 'MAIN_ENTRANCE';
  }
}

export function computeOfflineStationRoute(
  graph: CachedStationGraph,
  params: {
    checkpoint?: PassengerCheckpoint;
    toPlatform: number;
    coachCode?: string | null;
    stepFree: boolean;
    wheelchair: boolean;
  }
): StationNavigationRouteResponse {
  const fromNodeCode = resolveCheckpointNodeCode(
    params.checkpoint,
    params.toPlatform,
    params.coachCode,
    params.stepFree || params.wheelchair
  );
  const candidateCoach = params.coachCode
    ? `COACH_${params.toPlatform}_${params.coachCode}`
    : null;
  const toNodeCode =
    candidateCoach && graph.nodes.some((n) => n.nodeCode === candidateCoach)
      ? candidateCoach
      : `PLATFORM_${params.toPlatform}`;

  const byId = new Map<number, StationNavNodeDto>();
  const byCode = new Map<string, StationNavNodeDto>();
  for (const n of graph.nodes) {
    byId.set(n.id, n);
    byCode.set(n.nodeCode, n);
  }

  const start = byCode.get(fromNodeCode);
  const goal = byCode.get(toNodeCode);
  if (!start || !goal) {
    return {
      stationCode: graph.stationCode,
      stationName: graph.stationName,
      isUnderground: graph.isUnderground,
      isIllustrativeLayout: true,
      reachable: false,
      reroutedDueToClosure: false,
      closedEdgesEncountered: [],
      resolvedPlatform: params.toPlatform,
      resolvedGate: null,
      resolvedCoach: params.coachCode ?? null,
      stepFreeApplied: params.stepFree,
      wheelchairApplied: params.wheelchair,
      fromNodeCode,
      toNodeCode,
      totalDistanceMeters: 0,
      totalWalkSeconds: 0,
      totalWalkMinutes: 0,
      elevatorTransfers: 0,
      unreachableReason: 'Offline cached station graph does not cover target platform/node.',
      instructions: [],
      geometry: [],
      nodes: graph.nodes,
      edges: graph.edges,
      calculatedAt: graph.cachedAt,
    };
  }

  const adj = new Map<number, Array<{ to: number; edge: StationNavEdgeDto }>>();
  for (const n of graph.nodes) adj.set(n.id, []);
  for (const e of graph.edges) {
    if (!e.isOperational || e.isTemporarilyClosed) continue;
    if (params.stepFree && !e.isStepFree) continue;
    if (params.wheelchair && (!e.isStepFree || !e.isWheelchairAccessible)) continue;
    adj.get(e.fromNodeId)?.push({ to: e.toNodeId, edge: e });
    if (e.direction === 'BIDIRECTIONAL') {
      adj.get(e.toNodeId)?.push({ to: e.fromNodeId, edge: e });
    }
  }

  const dist = new Map<number, number>();
  const prev = new Map<number, { prevId: number; edge: StationNavEdgeDto }>();
  const visited = new Set<number>();
  for (const n of graph.nodes) dist.set(n.id, Number.POSITIVE_INFINITY);
  dist.set(start.id, 0);

  while (true) {
    let u: number | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const [id, d] of dist.entries()) {
      if (!visited.has(id) && d < best) {
        best = d;
        u = id;
      }
    }
    if (u === null || best === Number.POSITIVE_INFINITY || u === goal.id) break;
    visited.add(u);
    for (const next of adj.get(u) ?? []) {
      const alt = best + next.edge.traversalSeconds;
      if (alt < (dist.get(next.to) ?? Number.POSITIVE_INFINITY)) {
        dist.set(next.to, alt);
        prev.set(next.to, { prevId: u, edge: next.edge });
      }
    }
  }

  if ((dist.get(goal.id) ?? Number.POSITIVE_INFINITY) === Number.POSITIVE_INFINITY) {
    return {
      stationCode: graph.stationCode,
      stationName: graph.stationName,
      isUnderground: graph.isUnderground,
      isIllustrativeLayout: true,
      reachable: false,
      reroutedDueToClosure: false,
      closedEdgesEncountered: [],
      resolvedPlatform: params.toPlatform,
      resolvedGate: null,
      resolvedCoach: params.coachCode ?? null,
      stepFreeApplied: params.stepFree,
      wheelchairApplied: params.wheelchair,
      fromNodeCode,
      toNodeCode,
      totalDistanceMeters: 0,
      totalWalkSeconds: 0,
      totalWalkMinutes: 0,
      elevatorTransfers: 0,
      unreachableReason: 'No cached accessible path found.',
      instructions: [],
      geometry: [],
      nodes: graph.nodes,
      edges: graph.edges,
      calculatedAt: graph.cachedAt,
    };
  }

  const steps: Array<{ from: StationNavNodeDto; to: StationNavNodeDto; edge: StationNavEdgeDto }> = [];
  let cur: number | undefined = goal.id;
  while (cur !== undefined && cur !== start.id) {
    const p = prev.get(cur);
    if (!p) break;
    steps.unshift({ from: byId.get(p.prevId)!, to: byId.get(cur)!, edge: p.edge });
    cur = p.prevId;
  }

  let totalMeters = 0;
  let totalSec = 0;
  let elevators = 0;
  const instructions: StationNavInstructionDto[] = steps.map((s, idx) => {
    totalMeters += s.edge.distanceMeters;
    totalSec += s.edge.traversalSeconds;
    if (s.edge.transitionType === 'ELEVATOR') elevators += 1;
    return {
      stepIndex: idx + 1,
      fromNodeCode: s.from.nodeCode,
      toNodeCode: s.to.nodeCode,
      fromLabel: s.from.name,
      toLabel: s.to.name,
      levelLabel: s.to.levelLabel,
      transitionType: s.edge.transitionType,
      distanceMeters: s.edge.distanceMeters,
      traversalSeconds: s.edge.traversalSeconds,
      isStepFree: s.edge.isStepFree,
      isTactileGuided: s.edge.isTactileGuided,
      instructionText: `${s.from.name} → ${s.to.name} (${s.edge.traversalSeconds}s, ${Math.round(s.edge.distanceMeters)}m)`,
      fromCoord: { x: s.from.x, y: s.from.y, z: s.from.zLevel },
      toCoord: { x: s.to.x, y: s.to.y, z: s.to.zLevel },
    };
  });

  return {
    stationCode: graph.stationCode,
    stationName: graph.stationName,
    isUnderground: graph.isUnderground,
    isIllustrativeLayout: true,
    reachable: true,
    reroutedDueToClosure: false,
    closedEdgesEncountered: [],
    resolvedPlatform: params.toPlatform,
    resolvedGate: null,
    resolvedCoach: params.coachCode ?? null,
    stepFreeApplied: params.stepFree,
    wheelchairApplied: params.wheelchair,
    fromNodeCode,
    toNodeCode,
    totalDistanceMeters: Number(totalMeters.toFixed(1)),
    totalWalkSeconds: totalSec,
    totalWalkMinutes: Number((totalSec / 60).toFixed(1)),
    elevatorTransfers: elevators,
    instructions,
    geometry: [
      { nodeCode: start.nodeCode, x: start.x, y: start.y, z: start.zLevel, levelLabel: start.levelLabel },
      ...steps.map((s) => ({
        nodeCode: s.to.nodeCode,
        x: s.to.x,
        y: s.to.y,
        z: s.to.zLevel,
        levelLabel: s.to.levelLabel,
      })),
    ],
    nodes: graph.nodes,
    edges: graph.edges,
    calculatedAt: graph.cachedAt,
  };
}
