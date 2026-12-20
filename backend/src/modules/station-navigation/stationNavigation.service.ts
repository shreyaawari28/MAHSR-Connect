import {
  PassengerCheckpoint,
  StationNavEdgeDto,
  StationNavigationRouteResponse,
  StationNavNodeDto,
} from '@pravaha/contracts';
import { query, withTransaction } from '../../db/pool';
import { enqueueOutboxEvent } from '../../realtime/outbox';
import { computeStationRoute, resolveNodeCodeForCheckpoint } from './routingEngine';
import { ensureStationNavigationGraphs } from './stationGraphSeeder';

function createHttpError(message: string, statusCode: number): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

interface NodeDbRow {
  id: number;
  node_code: string;
  name: string;
  node_type: StationNavNodeDto['nodeType'];
  level_label: string;
  x_coord: string;
  y_coord: string;
  z_level: number;
  platform_number: number | null;
  gate_code: string | null;
  coach_code: string | null;
  is_step_free: boolean;
  is_accessible_facility: boolean;
  is_operational: boolean;
  is_illustrative: boolean;
}

interface EdgeDbRow {
  id: number;
  edge_code: string;
  from_node_id: number;
  to_node_id: number;
  from_node_code: string;
  to_node_code: string;
  distance_meters: string;
  traversal_seconds: number;
  direction: 'BIDIRECTIONAL' | 'FORWARD_ONLY';
  transition_type: StationNavEdgeDto['transitionType'];
  is_step_free: boolean;
  is_wheelchair_accessible: boolean;
  is_tactile_guided: boolean;
  is_operational: boolean;
  is_temporarily_closed: boolean;
  closure_reason: string | null;
  is_illustrative: boolean;
}

function mapNodeRow(r: NodeDbRow): StationNavNodeDto {
  return {
    id: r.id,
    nodeCode: r.node_code,
    name: r.name,
    nodeType: r.node_type,
    levelLabel: r.level_label,
    x: Number(r.x_coord),
    y: Number(r.y_coord),
    zLevel: r.z_level,
    platformNumber: r.platform_number,
    gateCode: r.gate_code,
    coachCode: r.coach_code,
    isStepFree: r.is_step_free,
    isAccessibleFacility: r.is_accessible_facility,
    isOperational: r.is_operational,
    isIllustrative: r.is_illustrative,
  };
}

function mapEdgeRow(r: EdgeDbRow): StationNavEdgeDto {
  return {
    id: r.id,
    edgeCode: r.edge_code,
    fromNodeId: r.from_node_id,
    toNodeId: r.to_node_id,
    fromNodeCode: r.from_node_code,
    toNodeCode: r.to_node_code,
    distanceMeters: Number(r.distance_meters),
    traversalSeconds: r.traversal_seconds,
    direction: r.direction,
    transitionType: r.transition_type,
    isStepFree: r.is_step_free,
    isWheelchairAccessible: r.is_wheelchair_accessible,
    isTactileGuided: r.is_tactile_guided,
    isOperational: r.is_operational,
    isTemporarilyClosed: r.is_temporarily_closed,
    closureReason: r.closure_reason,
    isIllustrative: r.is_illustrative,
  };
}

export class StationNavigationService {
  async getStationGraph(stationCode: string): Promise<{
    stationId: number;
    stationCode: string;
    stationName: string;
    isUnderground: boolean;
    platformCount: number;
    defaultGatePrefix: string;
    nodes: StationNavNodeDto[];
    edges: StationNavEdgeDto[];
  }> {
    await ensureStationNavigationGraphs();

    const code = stationCode.toUpperCase();
    const stRes = await query<{
      id: number;
      code: string;
      name: string;
      is_underground: boolean;
      platform_count: number;
      default_boarding_gate_prefix: string;
    }>(
      `SELECT id, code, name, is_underground, platform_count, default_boarding_gate_prefix
       FROM stations
       WHERE code = $1`,
      [code]
    );
    if (stRes.rowCount === 0) {
      throw createHttpError(`Station "${code}" not found`, 404);
    }
    const station = stRes.rows[0];

    const [nodesRes, edgesRes] = await Promise.all([
      query<NodeDbRow>(
        `SELECT id, node_code, name, node_type, level_label, x_coord, y_coord, z_level,
                platform_number, gate_code, coach_code, is_step_free, is_accessible_facility,
                is_operational, is_illustrative
         FROM station_navigation_nodes
         WHERE station_id = $1
         ORDER BY z_level ASC, x_coord ASC, y_coord ASC, id ASC`,
        [station.id]
      ),
      query<EdgeDbRow>(
        `SELECT e.id, e.edge_code, e.from_node_id, e.to_node_id,
                fn.node_code AS from_node_code, tn.node_code AS to_node_code,
                e.distance_meters, e.traversal_seconds, e.direction, e.transition_type,
                e.is_step_free, e.is_wheelchair_accessible, e.is_tactile_guided,
                e.is_operational, e.is_temporarily_closed, e.closure_reason, e.is_illustrative
         FROM station_navigation_edges e
         JOIN station_navigation_nodes fn ON fn.id = e.from_node_id
         JOIN station_navigation_nodes tn ON tn.id = e.to_node_id
         WHERE e.station_id = $1
         ORDER BY e.id ASC`,
        [station.id]
      ),
    ]);

    return {
      stationId: station.id,
      stationCode: station.code,
      stationName: station.name,
      isUnderground: station.is_underground,
      platformCount: station.platform_count,
      defaultGatePrefix: station.default_boarding_gate_prefix,
      nodes: nodesRes.rows.map(mapNodeRow),
      edges: edgesRes.rows.map(mapEdgeRow),
    };
  }

  async calculateNavigationRoute(options: {
    stationCode: string;
    fromNode?: string;
    checkpoint?: PassengerCheckpoint;
    toPlatform?: number;
    toNode?: string;
    coachCode?: string;
    stepFree?: boolean;
    wheelchair?: boolean;
    bookingId?: string;
    trainRunId?: number;
    requesterUserId?: string;
    requesterRole?: string;
  }): Promise<StationNavigationRouteResponse> {
    const graph = await this.getStationGraph(options.stationCode);

    let resolvedPlatform = options.toPlatform ?? 1;
    let resolvedGate: string | null = `${graph.defaultGatePrefix}-${resolvedPlatform}`;
    let resolvedCoach: string | null = options.coachCode?.toUpperCase() ?? null;
    let effectiveCheckpoint = options.checkpoint;
    let effectiveRunId = options.trainRunId;

    let stepFreeApplied = Boolean(options.stepFree);
    let wheelchairApplied = Boolean(options.wheelchair);

    if (options.bookingId) {
      const bookingRes = await query<{
        id: string;
        user_id: string;
        origin_station_id: number;
        destination_station_id: number;
        train_run_id: number | null;
        assigned_platform: number;
        boarding_gate: string;
        current_checkpoint: PassengerCheckpoint;
        coach_code: string | null;
      }>(
        `SELECT b.id, b.user_id, b.origin_station_id, b.destination_station_id, b.train_run_id,
                b.assigned_platform, b.boarding_gate, b.current_checkpoint,
                (SELECT p.coach_code FROM passengers p WHERE p.booking_id = b.id ORDER BY p.id ASC LIMIT 1) AS coach_code
         FROM bookings b
         WHERE b.id = $1`,
        [options.bookingId]
      );
      if (bookingRes.rowCount === 0) {
        throw createHttpError('Booking not found', 404);
      }
      const b = bookingRes.rows[0];
      if (
        options.requesterRole !== 'OPERATIONS_ADMIN' &&
        b.user_id !== options.requesterUserId
      ) {
        throw createHttpError('Not authorized to resolve navigation for this booking', 403);
      }
      if (!effectiveCheckpoint && b.origin_station_id === graph.stationId) {
        effectiveCheckpoint = b.current_checkpoint;
      }
      if (!effectiveRunId && b.train_run_id) {
        effectiveRunId = b.train_run_id;
      }
      if (!resolvedCoach && b.coach_code) {
        resolvedCoach = b.coach_code;
      }
      if (b.origin_station_id === graph.stationId && !options.toPlatform) {
        resolvedPlatform = b.assigned_platform;
        resolvedGate = b.boarding_gate;
      }
    }

    if (effectiveRunId) {
      const stopRes = await query<{
        assigned_platform: number;
        assigned_gate: string;
      }>(
        `SELECT assigned_platform, assigned_gate
         FROM train_run_stops
         WHERE train_run_id = $1 AND station_id = $2`,
        [effectiveRunId, graph.stationId]
      );
      if ((stopRes.rowCount ?? 0) > 0 && !options.toPlatform) {
        resolvedPlatform = stopRes.rows[0].assigned_platform;
        resolvedGate = stopRes.rows[0].assigned_gate;
      }
    }

    if (resolvedPlatform > graph.platformCount) {
      resolvedPlatform = 1;
      resolvedGate = `${graph.defaultGatePrefix}-1`;
    }

    if (options.requesterUserId && options.stepFree === undefined && options.wheelchair === undefined) {
      const prefRes = await query<{
        accessibility_prefs: {
          stepFreeRouteOnly?: boolean;
          wheelchairAssistance?: boolean;
        } | null;
      }>(`SELECT accessibility_prefs FROM users WHERE id = $1`, [options.requesterUserId]);
      const prefs = prefRes.rows[0]?.accessibility_prefs;
      if (prefs?.stepFreeRouteOnly) stepFreeApplied = true;
      if (prefs?.wheelchairAssistance) {
        wheelchairApplied = true;
        stepFreeApplied = true;
      }
    } else if (wheelchairApplied) {
      stepFreeApplied = true;
    }

    const fromNodeCode = options.fromNode
      ? options.fromNode.toUpperCase()
      : resolveNodeCodeForCheckpoint(effectiveCheckpoint, {
          platformNumber: resolvedPlatform,
          coachCode: resolvedCoach,
          stepFreeOnly: stepFreeApplied || wheelchairApplied,
        });

    let toNodeCode = options.toNode?.toUpperCase();
    if (!toNodeCode) {
      if (resolvedCoach) {
        const candidateCoachNode = `COACH_${resolvedPlatform}_${resolvedCoach}`;
        const hasCoachNode = graph.nodes.some((n) => n.nodeCode === candidateCoachNode);
        toNodeCode = hasCoachNode ? candidateCoachNode : `PLATFORM_${resolvedPlatform}`;
      } else {
        toNodeCode = `PLATFORM_${resolvedPlatform}`;
      }
    }

    const computed = computeStationRoute({
      nodes: graph.nodes,
      edges: graph.edges,
      fromNodeCode,
      toNodeCode,
      stepFreeOnly: stepFreeApplied,
      wheelchairRequired: wheelchairApplied,
    });

    return {
      stationCode: graph.stationCode,
      stationName: graph.stationName,
      isUnderground: graph.isUnderground,
      isIllustrativeLayout: true,
      reachable: computed.reachable,
      reroutedDueToClosure: computed.reroutedDueToClosure,
      closedEdgesEncountered: computed.closedEdgesEncountered,
      resolvedPlatform,
      resolvedGate,
      resolvedCoach,
      stepFreeApplied,
      wheelchairApplied,
      fromNodeCode,
      toNodeCode,
      totalDistanceMeters: computed.totalDistanceMeters,
      totalWalkSeconds: computed.totalWalkSeconds,
      totalWalkMinutes: computed.totalWalkMinutes,
      elevatorTransfers: computed.elevatorTransfers,
      unreachableReason: computed.unreachableReason,
      instructions: computed.instructions,
      geometry: computed.geometry,
      nodes: graph.nodes,
      edges: graph.edges,
      calculatedAt: new Date().toISOString(),
    };
  }

  async estimateWalkMinutesForBooking(options: {
    stationCode: string;
    checkpoint: PassengerCheckpoint;
    platformNumber: number;
    coachCode?: string | null;
    stepFreeOnly: boolean;
    wheelchairRequired: boolean;
    trainRunId?: number | null;
  }): Promise<{
    reachable: boolean;
    walkMinutes: number;
    reroutedDueToClosure: boolean;
    closedEdgesEncountered: string[];
    fromNodeCode: string;
    toNodeCode: string;
    unreachableReason?: string;
  }> {
    const route = await this.calculateNavigationRoute({
      stationCode: options.stationCode,
      checkpoint: options.checkpoint,
      toPlatform: options.platformNumber,
      coachCode: options.coachCode ?? undefined,
      stepFree: options.stepFreeOnly,
      wheelchair: options.wheelchairRequired,
      trainRunId: options.trainRunId ?? undefined,
    });

    return {
      reachable: route.reachable,
      walkMinutes: route.reachable ? route.totalWalkMinutes : 0,
      reroutedDueToClosure: route.reroutedDueToClosure,
      closedEdgesEncountered: route.closedEdgesEncountered,
      fromNodeCode: route.fromNodeCode,
      toNodeCode: route.toNodeCode,
      unreachableReason: route.unreachableReason,
    };
  }

  async updateEdgeStatus(
    edgeId: number,
    patch: {
      isTemporarilyClosed?: boolean;
      isOperational?: boolean;
      closureReason?: string | null;
    },
    actorUserId: string
  ) {
    await ensureStationNavigationGraphs();

    return withTransaction(async (client) => {
      const existing = await client.query<{
        id: number;
        station_id: number;
        edge_code: string;
        station_code: string;
        is_temporarily_closed: boolean;
        is_operational: boolean;
        closure_reason: string | null;
      }>(
        `SELECT e.id, e.station_id, e.edge_code, s.code AS station_code,
                e.is_temporarily_closed, e.is_operational, e.closure_reason
         FROM station_navigation_edges e
         JOIN stations s ON s.id = e.station_id
         WHERE e.id = $1
         FOR UPDATE OF e`,
        [edgeId]
      );
      if (existing.rowCount === 0) {
        throw createHttpError('Navigation edge not found', 404);
      }

      const row = existing.rows[0];
      const nextClosed = patch.isTemporarilyClosed ?? row.is_temporarily_closed;
      const nextOperational = patch.isOperational ?? row.is_operational;
      const nextReason =
        patch.closureReason !== undefined ? patch.closureReason : row.closure_reason;

      await client.query(
        `UPDATE station_navigation_edges
         SET is_temporarily_closed = $1,
             is_operational = $2,
             closure_reason = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [nextClosed, nextOperational, nextReason, edgeId]
      );

      await enqueueOutboxEvent(client, {
        aggregateType: 'STATION_NAVIGATION',
        aggregateId: `${row.station_code}:${row.id}`,
        eventType: 'STATION_EDGE_UPDATED',
        targetRooms: ['operations'],
        payload: {
          stationId: row.station_id,
          stationCode: row.station_code,
          edgeId: row.id,
          edgeCode: row.edge_code,
          isTemporarilyClosed: nextClosed,
          isOperational: nextOperational,
          closureReason: nextReason,
          updatedByUserId: actorUserId,
        },
      });

      return {
        edgeId: row.id,
        edgeCode: row.edge_code,
        stationCode: row.station_code,
        isTemporarilyClosed: nextClosed,
        isOperational: nextOperational,
        closureReason: nextReason,
      };
    });
  }
}

export const stationNavigationService = new StationNavigationService();
