import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { runMigrations } from '../db/migrate';
import { pool, query } from '../db/pool';
import { seedDatabase } from '../db/seed';
import { outboxDispatcher } from '../realtime/outbox';

const app = createApp();
const navTravelDate = new Date(
  Date.UTC(2029, 0, 1) + (660 + (Math.floor(Date.now() / 1000) % 150)) * 86400000
)
  .toISOString()
  .slice(0, 10);

describe('Checkpoint 3A — Dynamic Station Navigation Engine', () => {
  let opsToken = '';
  let paxAToken = '';
  let paxBToken = '';
  let bookingAId = '';
  let schedule89101Id = 0;
  const closedEdgeIdsToRestore: number[] = [];

  before(async () => {
    await runMigrations();
    await seedDatabase();

    const opsLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ops.control@mahsr-demo.in', password: 'OpsAdmin@2026' });
    assert.equal(opsLogin.status, 200);
    opsToken = opsLogin.body.token;

    const paxA = await request(app).post('/api/auth/guest').send({ fullName: 'Nav Passenger A' });
    const paxB = await request(app).post('/api/auth/guest').send({ fullName: 'Nav Passenger B' });
    paxAToken = paxA.body.token;
    paxBToken = paxB.body.token;

    const search = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: navTravelDate, passengers: 1 });
    assert.equal(search.status, 200);
    schedule89101Id = search.body.trains[0].scheduleId;

    const seatsRes = await request(app)
      .get(`/api/trains/${schedule89101Id}/seats`)
      .query({ date: navTravelDate, from: 'MUM', to: 'SBR' })
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(seatsRes.status, 200);
    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');
    assert.ok(freeSeat);

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({
        scheduleId: schedule89101Id,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate: navTravelDate,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Nav Passenger A', age: 29, gender: 'FEMALE', seatId: freeSeat.id }],
      });
    assert.equal(bookRes.status, 201);
    bookingAId = bookRes.body.booking.id;
  });

  after(async () => {
    for (const edgeId of closedEdgeIdsToRestore) {
      await query(
        `UPDATE station_navigation_edges
         SET is_temporarily_closed = FALSE, is_operational = TRUE, closure_reason = NULL
         WHERE id = $1`,
        [edgeId]
      );
    }
    await outboxDispatcher.stop();
    await pool.end();
  });

  it('serves illustrative station navigation graphs for corridor stations with structured 2D/3D nodes & coach targets', async () => {
    const graphRes = await request(app).get('/api/stations/MUM/navigation/graph');
    assert.equal(graphRes.status, 200);
    assert.equal(graphRes.body.isIllustrativeLayout, true);
    assert.equal(graphRes.body.stationCode, 'MUM');
    assert.ok(graphRes.body.nodes.some((n: { nodeCode: string }) => n.nodeCode === 'MAIN_ENTRANCE'));
    assert.ok(graphRes.body.nodes.some((n: { nodeCode: string }) => n.nodeCode === 'ELEVATOR_BANK'));
    assert.ok(graphRes.body.nodes.some((n: { nodeCode: string }) => n.nodeCode === 'COACH_1_C1'));

    const srtGraph = await request(app).get('/api/stations/SRT/navigation/graph');
    assert.equal(srtGraph.status, 200);
    assert.equal(srtGraph.body.stationCode, 'SRT');
  });

  it('calculates shortest-path and accessible step-free / wheelchair routing accurately', async () => {
    const standardRoute = await request(app)
      .get('/api/stations/MUM/navigation')
      .query({ fromNode: 'MAIN_ENTRANCE', toPlatform: 1, coachCode: 'C1', stepFree: 'false' });
    assert.equal(standardRoute.status, 200);
    assert.equal(standardRoute.body.reachable, true);
    assert.equal(standardRoute.body.fromNodeCode, 'MAIN_ENTRANCE');
    assert.equal(standardRoute.body.toNodeCode, 'COACH_1_C1');
    assert.ok(standardRoute.body.totalWalkSeconds > 0);
    assert.ok(standardRoute.body.geometry.length >= 4);
    assert.ok(
      standardRoute.body.instructions.some((s: { transitionType: string }) => s.transitionType === 'ESCALATOR'),
      'Standard shortest route uses fast escalator path when open'
    );

    const stepFreeRoute = await request(app)
      .get('/api/stations/MUM/navigation')
      .query({ fromNode: 'MAIN_ENTRANCE', toPlatform: 1, coachCode: 'C1', stepFree: 'true', wheelchair: 'true' });
    assert.equal(stepFreeRoute.status, 200);
    assert.equal(stepFreeRoute.body.reachable, true);
    assert.equal(stepFreeRoute.body.stepFreeApplied, true);
    assert.equal(stepFreeRoute.body.wheelchairApplied, true);
    assert.equal(
      stepFreeRoute.body.instructions.some(
        (s: { transitionType: string; isStepFree: boolean }) =>
          s.transitionType === 'ESCALATOR' || s.transitionType === 'STAIRS' || !s.isStepFree
      ),
      false,
      'Accessible step-free route must exclude escalators and stairs'
    );
    assert.ok(
      stepFreeRoute.body.instructions.some((s: { transitionType: string }) => s.transitionType === 'ELEVATOR'),
      'Accessible step-free route must route via elevator'
    );
  });

  it('reroutes dynamically when edges close and handles unreachable destinations gracefully', async () => {
    const graphRes = await request(app)
      .get('/api/operations/stations/MUM/navigation-edges')
      .set('Authorization', `Bearer ${opsToken}`);
    assert.equal(graphRes.status, 200);

    const escEdge = graphRes.body.edges.find(
      (e: { edgeCode: string }) => e.edgeCode === 'E_ESCALATOR_TO_GATE_1'
    );
    const stairsEdge = graphRes.body.edges.find(
      (e: { edgeCode: string }) => e.edgeCode === 'E_STAIRS_TO_GATE_1'
    );
    const gateEdge = graphRes.body.edges.find(
      (e: { edgeCode: string }) => e.edgeCode === 'E_GATE_1_TO_PLATFORM_1'
    );
    assert.ok(escEdge && stairsEdge && gateEdge);

    // Passenger cannot modify navigation edges
    const forbiddenClose = await request(app)
      .patch(`/api/operations/navigation/edges/${escEdge.id}`)
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({ isTemporarilyClosed: true, closureReason: 'Unauthorized' });
    assert.equal(forbiddenClose.status, 403);

    // Operations closes escalator edge -> shortest route dynamically reroutes
    closedEdgeIdsToRestore.push(escEdge.id);
    const closeEsc = await request(app)
      .patch(`/api/operations/navigation/edges/${escEdge.id}`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ isTemporarilyClosed: true, closureReason: 'Escalator maintenance' });
    assert.equal(closeEsc.status, 200);

    const rerouted = await request(app)
      .get('/api/stations/MUM/navigation')
      .query({ fromNode: 'MAIN_ENTRANCE', toPlatform: 1, stepFree: 'false' });
    assert.equal(rerouted.status, 200);
    assert.equal(rerouted.body.reachable, true);
    assert.equal(rerouted.body.reroutedDueToClosure, true);
    assert.ok(rerouted.body.closedEdgesEncountered.includes('E_ESCALATOR_TO_GATE_1'));
    assert.equal(
      rerouted.body.instructions.some((s: { transitionType: string }) => s.transitionType === 'ESCALATOR'),
      false
    );

    // Close final gate channel to Platform 1 -> route becomes unreachable gracefully
    closedEdgeIdsToRestore.push(gateEdge.id);
    await request(app)
      .patch(`/api/operations/navigation/edges/${gateEdge.id}`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ isTemporarilyClosed: true, closureReason: 'Gate inspection' });

    const unreachable = await request(app)
      .get('/api/stations/MUM/navigation')
      .query({ fromNode: 'MAIN_ENTRANCE', toPlatform: 1 });
    assert.equal(unreachable.status, 200);
    assert.equal(unreachable.body.reachable, false);
    assert.equal(unreachable.body.instructions.length, 0);
    assert.ok(unreachable.body.unreachableReason);

    // Reopen gate & escalator cleanly
    await request(app)
      .patch(`/api/operations/navigation/edges/${gateEdge.id}`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ isTemporarilyClosed: false, closureReason: null });
    await request(app)
      .patch(`/api/operations/navigation/edges/${escEdge.id}`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ isTemporarilyClosed: false, closureReason: null });
  });

  it('resolves booking platform changes dynamically and enforces cross-user booking authorization', async () => {
    const crossUserRes = await request(app)
      .get('/api/stations/MUM/navigation')
      .query({ bookingId: bookingAId })
      .set('Authorization', `Bearer ${paxBToken}`);
    assert.equal(crossUserRes.status, 403);

    const beforeAssign = await request(app)
      .get('/api/stations/MUM/navigation')
      .query({ bookingId: bookingAId })
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(beforeAssign.status, 200);
    const origPlat = beforeAssign.body.resolvedPlatform;
    const newPlat = origPlat === 4 ? 5 : 4;

    const assignRes = await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        scheduleId: schedule89101Id,
        stationCode: 'MUM',
        newPlatform: newPlat,
        newGate: `G-BKC-${newPlat}`,
        runDate: navTravelDate,
      });
    assert.equal(assignRes.status, 200);

    const afterAssign = await request(app)
      .get('/api/stations/MUM/navigation')
      .query({ bookingId: bookingAId })
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(afterAssign.status, 200);
    assert.equal(afterAssign.body.reachable, true);
    assert.equal(afterAssign.body.resolvedPlatform, newPlat);
    assert.ok(afterAssign.body.toNodeCode.startsWith(`COACH_${newPlat}_`));
  });
});
