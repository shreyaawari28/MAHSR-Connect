import { COACH_ORDER } from '@pravaha/contracts';
import { PoolClient } from 'pg';
import { query, withTransaction } from '../../db/pool';

interface StationRow {
  id: number;
  code: string;
  name: string;
  platform_count: number;
  default_boarding_gate_prefix: string;
  is_underground: boolean;
}

interface NodeSeedDef {
  nodeCode: string;
  name: string;
  nodeType:
    | 'ENTRANCE'
    | 'SECURITY'
    | 'TICKET_VERIFICATION'
    | 'BOARDING_GATE'
    | 'PLATFORM'
    | 'COACH_BOARDING'
    | 'ELEVATOR'
    | 'ESCALATOR'
    | 'STAIRS'
    | 'WAITING_AREA'
    | 'ACCESSIBLE_FACILITY';
  levelLabel: string;
  xCoord: number;
  yCoord: number;
  zLevel: number;
  platformNumber?: number | null;
  gateCode?: string | null;
  coachCode?: string | null;
  isStepFree: boolean;
  isAccessibleFacility?: boolean;
}

interface EdgeSeedDef {
  edgeCode: string;
  fromNodeCode: string;
  toNodeCode: string;
  distanceMeters: number;
  traversalSeconds: number;
  direction?: 'BIDIRECTIONAL' | 'FORWARD_ONLY';
  transitionType:
    | 'WALKWAY'
    | 'ELEVATOR'
    | 'ESCALATOR'
    | 'STAIRS'
    | 'RAMP'
    | 'SECURITY_LANE'
    | 'GATE_CHANNEL'
    | 'PLATFORM_WALK';
  isStepFree: boolean;
  isWheelchairAccessible: boolean;
  isTactileGuided: boolean;
}

function buildIllustrativeStationLayout(station: StationRow): {
  nodes: NodeSeedDef[];
  edges: EdgeSeedDef[];
} {
  const streetLevel = station.is_underground ? 'Street Forecourt' : 'Ground Entry';
  const concourseLevel = station.is_underground ? 'Concourse B1' : 'Concourse L1';
  const platformLevel = station.is_underground ? 'Platform B3' : 'Platform L2';
  const verticalZ = station.is_underground ? -1 : 1;
  const platZ = station.is_underground ? -3 : 2;
  const pCount = Math.max(1, Math.min(6, station.platform_count));

  const nodes: NodeSeedDef[] = [
    {
      nodeCode: 'MAIN_ENTRANCE',
      name: `${station.code} Main Forecourt Entrance`,
      nodeType: 'ENTRANCE',
      levelLabel: streetLevel,
      xCoord: 40,
      yCoord: 180,
      zLevel: 0,
      isStepFree: true,
    },
    {
      nodeCode: 'ACCESSIBLE_ENTRANCE',
      name: `${station.code} Step-Free Drop-Off Ramp`,
      nodeType: 'ENTRANCE',
      levelLabel: streetLevel,
      xCoord: 40,
      yCoord: 260,
      zLevel: 0,
      isStepFree: true,
      isAccessibleFacility: true,
    },
    {
      nodeCode: 'SECURITY_MAIN',
      name: 'Baggage X-Ray & Standard Security',
      nodeType: 'SECURITY',
      levelLabel: concourseLevel,
      xCoord: 120,
      yCoord: 180,
      zLevel: verticalZ,
      isStepFree: true,
    },
    {
      nodeCode: 'SECURITY_PRIORITY',
      name: 'Accessible & Priority Security Lane',
      nodeType: 'SECURITY',
      levelLabel: concourseLevel,
      xCoord: 120,
      yCoord: 260,
      zLevel: verticalZ,
      isStepFree: true,
      isAccessibleFacility: true,
    },
    {
      nodeCode: 'TICKET_VERIFY',
      name: 'QR Fare Gates & Concierge Check',
      nodeType: 'TICKET_VERIFICATION',
      levelLabel: concourseLevel,
      xCoord: 205,
      yCoord: 215,
      zLevel: verticalZ,
      isStepFree: true,
    },
    {
      nodeCode: 'WAITING_LOUNGE',
      name: 'Central Concourse Waiting Hall',
      nodeType: 'WAITING_AREA',
      levelLabel: concourseLevel,
      xCoord: 245,
      yCoord: 130,
      zLevel: verticalZ,
      isStepFree: true,
    },
    {
      nodeCode: 'ACCESSIBLE_RESTROOM',
      name: 'PRM Accessible Facility & Assistance Desk',
      nodeType: 'ACCESSIBLE_FACILITY',
      levelLabel: concourseLevel,
      xCoord: 245,
      yCoord: 300,
      zLevel: verticalZ,
      isStepFree: true,
      isAccessibleFacility: true,
    },
    {
      nodeCode: 'ESCALATOR_BANK',
      name: 'High-Capacity Escalator Bank E1',
      nodeType: 'ESCALATOR',
      levelLabel: concourseLevel,
      xCoord: 310,
      yCoord: 145,
      zLevel: verticalZ,
      isStepFree: false,
    },
    {
      nodeCode: 'STAIRS_BANK',
      name: 'Central Concourse Stairwell S1',
      nodeType: 'STAIRS',
      levelLabel: concourseLevel,
      xCoord: 310,
      yCoord: 205,
      zLevel: verticalZ,
      isStepFree: false,
    },
    {
      nodeCode: 'ELEVATOR_BANK',
      name: 'Step-Free High-Speed Elevator Core L1',
      nodeType: 'ELEVATOR',
      levelLabel: concourseLevel,
      xCoord: 310,
      yCoord: 275,
      zLevel: verticalZ,
      isStepFree: true,
      isAccessibleFacility: true,
    },
  ];

  const edges: EdgeSeedDef[] = [
    {
      edgeCode: 'E_MAIN_TO_SEC_MAIN',
      fromNodeCode: 'MAIN_ENTRANCE',
      toNodeCode: 'SECURITY_MAIN',
      distanceMeters: 42,
      traversalSeconds: 45,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
    },
    {
      edgeCode: 'E_MAIN_TO_ACC_ENTRY',
      fromNodeCode: 'MAIN_ENTRANCE',
      toNodeCode: 'ACCESSIBLE_ENTRANCE',
      distanceMeters: 28,
      traversalSeconds: 30,
      transitionType: 'RAMP',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
    },
    {
      edgeCode: 'E_ACC_ENTRY_TO_SEC_PRIORITY',
      fromNodeCode: 'ACCESSIBLE_ENTRANCE',
      toNodeCode: 'SECURITY_PRIORITY',
      distanceMeters: 35,
      traversalSeconds: 40,
      transitionType: 'RAMP',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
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
    },
    {
      edgeCode: 'E_TICKET_TO_LOUNGE',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'WAITING_LOUNGE',
      distanceMeters: 30,
      traversalSeconds: 30,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
    },
    {
      edgeCode: 'E_TICKET_TO_ACC_FACILITY',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'ACCESSIBLE_RESTROOM',
      distanceMeters: 28,
      traversalSeconds: 28,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
    },
    {
      edgeCode: 'E_TICKET_TO_ESCALATOR',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'ESCALATOR_BANK',
      distanceMeters: 52,
      traversalSeconds: 40,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: false,
    },
    {
      edgeCode: 'E_LOUNGE_TO_ESCALATOR',
      fromNodeCode: 'WAITING_LOUNGE',
      toNodeCode: 'ESCALATOR_BANK',
      distanceMeters: 35,
      traversalSeconds: 30,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: false,
    },
    {
      edgeCode: 'E_TICKET_TO_STAIRS',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'STAIRS_BANK',
      distanceMeters: 48,
      traversalSeconds: 42,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: false,
    },
    {
      edgeCode: 'E_TICKET_TO_ELEVATOR',
      fromNodeCode: 'TICKET_VERIFY',
      toNodeCode: 'ELEVATOR_BANK',
      distanceMeters: 56,
      traversalSeconds: 52,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
    },
    {
      edgeCode: 'E_ACC_FACILITY_TO_ELEVATOR',
      fromNodeCode: 'ACCESSIBLE_RESTROOM',
      toNodeCode: 'ELEVATOR_BANK',
      distanceMeters: 32,
      traversalSeconds: 30,
      transitionType: 'WALKWAY',
      isStepFree: true,
      isWheelchairAccessible: true,
      isTactileGuided: true,
    },
  ];

  for (let p = 1; p <= pCount; p += 1) {
    const baseY = 70 + (p - 1) * Math.max(45, Math.floor(230 / Math.max(1, pCount - 1 || 1)));
    const gateCode = `${station.default_boarding_gate_prefix}-${p}`;
    const gateNodeCode = `GATE_${p}`;
    const platNodeCode = `PLATFORM_${p}`;

    nodes.push(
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
        isStepFree: true,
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
        isStepFree: true,
      }
    );

    const verticalPenalty = Math.abs(p - 1) * 12;
    edges.push(
      {
        edgeCode: `E_ESCALATOR_TO_GATE_${p}`,
        fromNodeCode: 'ESCALATOR_BANK',
        toNodeCode: gateNodeCode,
        distanceMeters: 38 + verticalPenalty,
        traversalSeconds: 28 + Math.round(verticalPenalty * 0.7),
        transitionType: 'ESCALATOR',
        isStepFree: false,
        isWheelchairAccessible: false,
        isTactileGuided: false,
      },
      {
        edgeCode: `E_STAIRS_TO_GATE_${p}`,
        fromNodeCode: 'STAIRS_BANK',
        toNodeCode: gateNodeCode,
        distanceMeters: 36 + verticalPenalty,
        traversalSeconds: 38 + Math.round(verticalPenalty * 0.8),
        transitionType: 'STAIRS',
        isStepFree: false,
        isWheelchairAccessible: false,
        isTactileGuided: false,
      },
      {
        edgeCode: `E_ELEVATOR_TO_GATE_${p}`,
        fromNodeCode: 'ELEVATOR_BANK',
        toNodeCode: gateNodeCode,
        distanceMeters: 44 + verticalPenalty,
        traversalSeconds: 45 + Math.round(verticalPenalty * 0.75),
        transitionType: 'ELEVATOR',
        isStepFree: true,
        isWheelchairAccessible: true,
        isTactileGuided: true,
      },
      {
        edgeCode: `E_GATE_${p}_TO_PLATFORM_${p}`,
        fromNodeCode: gateNodeCode,
        toNodeCode: platNodeCode,
        distanceMeters: 24,
        traversalSeconds: 22,
        transitionType: 'GATE_CHANNEL',
        isStepFree: true,
        isWheelchairAccessible: true,
        isTactileGuided: true,
      }
    );

    // Coach boarding zones ordered along the platform spine (B1 -> E1 -> E2 -> C1 -> C2 -> C3)
    let prevCoachNode = platNodeCode;
    COACH_ORDER.forEach((coachCode, idx) => {
      const coachNodeCode = `COACH_${p}_${coachCode}`;
      nodes.push({
        nodeCode: coachNodeCode,
        name: `Platform ${p} Coach ${coachCode} Zone`,
        nodeType: 'COACH_BOARDING',
        levelLabel: platformLevel,
        xCoord: 555 + idx * 45,
        yCoord: baseY,
        zLevel: platZ,
        platformNumber: p,
        coachCode,
        isStepFree: true,
      });

      edges.push({
        edgeCode: `E_P${p}_${prevCoachNode}_TO_${coachCode}`,
        fromNodeCode: prevCoachNode,
        toNodeCode: coachNodeCode,
        distanceMeters: 28,
        traversalSeconds: 22,
        transitionType: 'PLATFORM_WALK',
        isStepFree: true,
        isWheelchairAccessible: true,
        isTactileGuided: true,
      });
      prevCoachNode = coachNodeCode;
    });
  }

  return { nodes, edges };
}

let graphsEnsured = false;

export async function ensureStationNavigationGraphs(client?: PoolClient): Promise<void> {
  if (graphsEnsured && !client) {
    const existingCount = await query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM station_navigation_nodes`
    );
    if (Number(existingCount.rows[0]?.c ?? 0) > 0) {
      return;
    }
  }

  const runSeed = async (tx: PoolClient) => {
    const stationsRes = await tx.query<StationRow>(
      `SELECT id, code, name, platform_count, default_boarding_gate_prefix, is_underground
       FROM stations
       ORDER BY sequence_order ASC`
    );

    for (const station of stationsRes.rows) {
      const countRes = await tx.query<{ c: string }>(
        `SELECT COUNT(*)::text AS c FROM station_navigation_nodes WHERE station_id = $1`,
        [station.id]
      );
      if (Number(countRes.rows[0]?.c ?? 0) > 0) {
        continue;
      }

      const layout = buildIllustrativeStationLayout(station);
      const nodeIdByCode = new Map<string, number>();

      for (const n of layout.nodes) {
        const inserted = await tx.query<{ id: number }>(
          `INSERT INTO station_navigation_nodes (
             station_id, node_code, name, node_type, level_label, x_coord, y_coord, z_level,
             platform_number, gate_code, coach_code, is_step_free, is_accessible_facility, is_illustrative
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE)
           ON CONFLICT (station_id, node_code) DO UPDATE SET name = EXCLUDED.name
           RETURNING id`,
          [
            station.id,
            n.nodeCode,
            n.name,
            n.nodeType,
            n.levelLabel,
            n.xCoord,
            n.yCoord,
            n.zLevel,
            n.platformNumber ?? null,
            n.gateCode ?? null,
            n.coachCode ?? null,
            n.isStepFree,
            n.isAccessibleFacility ?? false,
          ]
        );
        nodeIdByCode.set(n.nodeCode, inserted.rows[0].id);
      }

      for (const e of layout.edges) {
        const fromId = nodeIdByCode.get(e.fromNodeCode);
        const toId = nodeIdByCode.get(e.toNodeCode);
        if (!fromId || !toId) continue;

        await tx.query(
          `INSERT INTO station_navigation_edges (
             station_id, edge_code, from_node_id, to_node_id, distance_meters, traversal_seconds,
             direction, transition_type, is_step_free, is_wheelchair_accessible, is_tactile_guided,
             is_illustrative
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE)
           ON CONFLICT (station_id, edge_code) DO NOTHING`,
          [
            station.id,
            e.edgeCode,
            fromId,
            toId,
            e.distanceMeters,
            e.traversalSeconds,
            e.direction ?? 'BIDIRECTIONAL',
            e.transitionType,
            e.isStepFree,
            e.isWheelchairAccessible,
            e.isTactileGuided,
          ]
        );
      }
    }
  };

  if (client) {
    await runSeed(client);
  } else {
    await withTransaction(runSeed);
    graphsEnsured = true;
  }
}

export function resetStationGraphCacheForTests(): void {
  graphsEnsured = false;
}
