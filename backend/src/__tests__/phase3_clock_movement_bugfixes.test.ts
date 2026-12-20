import http from 'http';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { runMigrations } from '../db/migrate';
import { pool, query } from '../db/pool';
import { seedDatabase } from '../db/seed';
import { trainSimulator } from '../modules/virtual-railway-engine';
import { outboxDispatcher } from '../realtime/outbox';
import { initSocketServer } from '../realtime/socketServer';

const app = createApp();

function connectSocketIoWithEvents(
  port: number,
  token: string
): Promise<{
  ws: WebSocket;
  packets: string[];
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    const packets: string[] = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        ws.close();
        reject(new Error('Socket.IO connect timeout'));
      }
    }, 5000);

    ws.onmessage = (ev) => {
      const data = String(ev.data);
      packets.push(data);
      if (data.startsWith('0')) {
        ws.send(`40${JSON.stringify({ token })}`);
        return;
      }
      if (data === '2') {
        ws.send('3');
        return;
      }
      if (!settled && data.startsWith('40')) {
        settled = true;
        clearTimeout(timer);
        resolve({ ws, packets });
      }
    };

    ws.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('Socket.IO websocket error'));
      }
    };
  });
}

describe('Critical Runtime Bug Fixes — Clock, Pause/Resume, Speed Multipliers & Movement', () => {
  let server: http.Server;
  let port = 0;
  let opsToken = '';
  let paxToken = '';
  let origLiveClock: { activeRunDate: string; simMinutesSinceMidnight: number; speedMultiplier: number };
  let origSandboxClock: { activeRunDate: string; simMinutesSinceMidnight: number; speedMultiplier: number };

  const testDate = new Date(
    Date.UTC(2031, 0, 1) + ((Math.floor(Date.now() / 1000) % 1000) + 10) * 86400000
  )
    .toISOString()
    .slice(0, 10);

  before(async () => {
    await runMigrations();
    await seedDatabase();

    const [liveClk, sbClk] = await Promise.all([
      trainSimulator.getClock('LIVE'),
      trainSimulator.getClock('SANDBOX'),
    ]);
    origLiveClock = liveClk;
    origSandboxClock = sbClk;

    server = http.createServer(app);
    initSocketServer(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });

    const opsLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ops.control@mahsr-demo.in', password: 'OpsAdmin@2026' });
    assert.equal(opsLogin.status, 200);
    opsToken = opsLogin.body.token;

    const paxRes = await request(app).post('/api/auth/guest').send({ fullName: 'Clock Sync Passenger' });
    assert.equal(paxRes.status, 201);
    paxToken = paxRes.body.token;
  });

  after(async () => {
    trainSimulator.stopLoop();
    await trainSimulator.pauseClock('LIVE');
    await trainSimulator.pauseClock('SANDBOX');
    await trainSimulator.resetClock({
      environment: 'LIVE',
      activeRunDate: origLiveClock.activeRunDate,
      simMinutesSinceMidnight: origLiveClock.simMinutesSinceMidnight,
    });
    await trainSimulator.setClockSpeed('LIVE', origLiveClock.speedMultiplier);
    await trainSimulator.resetClock({
      environment: 'SANDBOX',
      activeRunDate: origSandboxClock.activeRunDate,
      simMinutesSinceMidnight: origSandboxClock.simMinutesSinceMidnight,
    });
    await trainSimulator.setClockSpeed('SANDBOX', origSandboxClock.speedMultiplier);

    await outboxDispatcher.stop();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  });

  it('supports dynamic speed changes (1x, 10x, 30x, 60x, 120x) on centralized clock and fleet without reverting to 120x', async () => {
    await request(app)
      .post('/api/operations/simulator/clock/reset')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX', activeRunDate: testDate, simMinutesSinceMidnight: 375 });

    for (const speed of [1, 10, 30, 60, 120, 30]) {
      const spRes = await request(app)
        .post('/api/operations/simulator/clock/speed')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ environment: 'SANDBOX', speedMultiplier: speed });
      assert.equal(spRes.status, 200);
      assert.equal(spRes.body.clock.speedMultiplier, speed);

      const clkGet = await request(app).get('/api/simulator/clock?environment=SANDBOX');
      assert.equal(clkGet.status, 200);
      assert.equal(clkGet.body.clock.speedMultiplier, speed);

      const fleetRes = await request(app)
        .get(`/api/operations/trains?runMode=SANDBOX&date=${testDate}`)
        .set('Authorization', `Bearer ${opsToken}`);
      assert.equal(fleetRes.status, 200);
      assert.equal(fleetRes.body.clock.speedMultiplier, speed);
      assert.ok(
        fleetRes.body.trains.every((t: { simulation: { speedMultiplier: number } }) => t.simulation.speedMultiplier === speed),
        `Expected all trains on SANDBOX ${testDate} to reflect ${speed}x`
      );
    }

    // Scoped fleet speed change stays isolated from newer bookings on other dates
    const t89101 = (
      await request(app)
        .get(`/api/operations/trains?runMode=SANDBOX&date=${testDate}`)
        .set('Authorization', `Bearer ${opsToken}`)
    ).body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89101');

    const scopedRes = await request(app)
      .post(`/api/operations/simulator/${t89101.scheduleId}/speed`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        speedMultiplier: 10,
        runDate: testDate,
        runMode: 'SANDBOX',
        trainRunId: t89101.trainRunId,
      });
    assert.equal(scopedRes.status, 200);
    assert.equal(scopedRes.body.simulation.speedMultiplier, 10);

    const verifyFleet = await request(app)
      .get(`/api/operations/trains?runMode=SANDBOX&date=${testDate}`)
      .set('Authorization', `Bearer ${opsToken}`);
    const refreshed = verifyFleet.body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89101');
    assert.equal(refreshed.simulation.speedMultiplier, 10);
  });

  it('freezes clock & movement cleanly on pause and resumes without wall-clock jump or backward regression', async () => {
    await request(app)
      .post('/api/operations/simulator/clock/reset')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX', activeRunDate: testDate, simMinutesSinceMidnight: 390 });
    await request(app)
      .post('/api/operations/simulator/clock/speed')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX', speedMultiplier: 60 });

    // Start clock -> advance to establish active movement on multiple trains -> pause
    const startRes = await request(app)
      .post('/api/operations/simulator/clock/start')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX', speedMultiplier: 60 });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.body.clock.isRunning, true);

    const advRes = await request(app)
      .post('/api/operations/simulator/clock/advance')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX', deltaSimMinutes: 45 }); // -> 435 min (07:15 IST: moves 89101 and 89102)
    assert.equal(advRes.status, 200);
    assert.ok(advRes.body.updatedRuns.length >= 2);

    const pauseRes = await request(app)
      .post('/api/operations/simulator/clock/pause')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX' });
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.body.clock.isRunning, false);
    const pausedSimMin = pauseRes.body.clock.simMinutesSinceMidnight;

    // Even if last_wall_tick_at is older (simulating sleeping 1.2s+ while paused), paused time MUST NOT jump
    await query(
      `UPDATE simulation_clock SET last_wall_tick_at = NOW() - INTERVAL '30 seconds' WHERE environment = 'SANDBOX'`
    );
    await (trainSimulator as unknown as { tickAllRunning: () => Promise<void> }).tickAllRunning();

    const whilePaused = await request(app).get('/api/simulator/clock?environment=SANDBOX');
    assert.equal(whilePaused.body.clock.isRunning, false);
    assert.equal(whilePaused.body.clock.simMinutesSinceMidnight, pausedSimMin);

    // Resume clock -> resumes cleanly from pausedSimMin without jumping forward by 30s * 60x = 30m!
    const resumeRes = await request(app)
      .post('/api/operations/simulator/clock/start')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX' });
    assert.equal(resumeRes.status, 200);
    assert.equal(resumeRes.body.clock.isRunning, true);
    assert.ok(
      resumeRes.body.clock.simMinutesSinceMidnight - pausedSimMin < 1,
      `Expected no wall-clock jump on resume; delta=${resumeRes.body.clock.simMinutesSinceMidnight - pausedSimMin}`
    );

    // Pause again cleanly
    await request(app)
      .post('/api/operations/simulator/clock/pause')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX' });
  });

  it('prevents backward position jumps on delay injection and broadcasts clock updates across operations & passenger sockets', async () => {
    const opsSock = await connectSocketIoWithEvents(port, opsToken);
    const paxSock = await connectSocketIoWithEvents(port, paxToken);

    try {
      await request(app)
        .post('/api/operations/simulator/clock/reset')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ environment: 'LIVE', activeRunDate: testDate, simMinutesSinceMidnight: 375 });

      const advRes = await request(app)
        .post('/api/operations/simulator/clock/advance')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ environment: 'LIVE', deltaSimMinutes: 60 }); // 89101 now 60m elapsed (> 200 km covered)
      assert.equal(advRes.status, 200);

      const speedRes = await request(app)
        .post('/api/operations/simulator/clock/speed')
        .set('Authorization', `Bearer ${opsToken}`)
        .send({ environment: 'LIVE', speedMultiplier: 30 });
      assert.equal(speedRes.status, 200);

      await new Promise((r) => setTimeout(r, 120));
      const opsJoined = opsSock.packets.join('\n');
      const paxJoined = paxSock.packets.join('\n');
      assert.equal(opsJoined.includes('SIMULATION_CLOCK_UPDATED'), true);
      assert.equal(paxJoined.includes('SIMULATION_CLOCK_UPDATED'), true);
      assert.equal(paxJoined.includes('"speedMultiplier":30'), true);

      // Delay injection on mid-journey 89101 must increase ETA without moving currentKm/progressRatio backward
      const beforeFleet = await request(app)
        .get(`/api/operations/trains?runMode=LIVE&date=${testDate}`)
        .set('Authorization', `Bearer ${opsToken}`);
      const before89101 = beforeFleet.body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89101');
      assert.ok(before89101.simulation.currentKm > 100);

      const delayRes = await request(app)
        .post(`/api/operations/simulator/${before89101.scheduleId}/delay`)
        .set('Authorization', `Bearer ${opsToken}`)
        .send({
          delayMinutes: 30,
          reason: 'Track inspection speed order',
          runDate: testDate,
          runMode: 'LIVE',
          trainRunId: before89101.trainRunId,
        });
      assert.equal(delayRes.status, 200);
      assert.ok(
        delayRes.body.simulation.currentKm >= before89101.simulation.currentKm,
        'Delay must never move train geographic km backward'
      );
      assert.ok(
        delayRes.body.simulation.progressRatio >= before89101.simulation.progressRatio,
        'Delay must never move train progressRatio backward'
      );
      assert.ok(
        delayRes.body.simulation.etaDestinationMin > before89101.simulation.etaDestinationMin,
        'Delay must propagate to destination ETA'
      );
    } finally {
      opsSock.ws.close();
      paxSock.ws.close();
    }
  });

  it('returns numeric trainRunId on serialized bookings and ticks individually started runs even before clock departure', async () => {
    const seatsRes = await request(app)
      .get('/api/trains/1/seats')
      .query({ date: testDate, from: 'MUM', to: 'SBR' })
      .set('Authorization', `Bearer ${paxToken}`);
    assert.equal(seatsRes.status, 200);
    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const freeSeat = stdCoach.seats.find((s: { status: string }) => s.status === 'AVAILABLE');

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxToken}`)
      .send({
        scheduleId: 1,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate: testDate,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Bigint Type Check', age: 29, gender: 'MALE', seatId: freeSeat.id }],
      });
    assert.equal(bookRes.status, 201);
    const createdId = bookRes.body.booking.id as string;
    assert.equal(typeof bookRes.body.booking.trainRunId, 'number');

    const listRes = await request(app)
      .get('/api/bookings')
      .set('Authorization', `Bearer ${paxToken}`);
    assert.equal(listRes.status, 200);
    const listed = listRes.body.bookings.find((b: { id: string }) => b.id === createdId);
    assert.ok(listed);
    assert.equal(typeof listed.trainRunId, 'number');
    assert.equal(typeof listed.simulation.trainRunId, 'number');

    // Individual SANDBOX run started while SANDBOX clock is on another date/pre-departure must still advance
    await request(app)
      .post('/api/operations/simulator/clock/reset')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX', activeRunDate: testDate, simMinutesSinceMidnight: 300 });
    await request(app)
      .post('/api/operations/simulator/clock/start')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX', speedMultiplier: 60 });

    const startRunRes = await request(app)
      .post('/api/operations/simulator/1/start')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ runDate: testDate, runMode: 'SANDBOX', speedMultiplier: 60 });
    assert.equal(startRunRes.status, 200);
    const runId = Number(startRunRes.body.simulation.trainRunId);
    const beforeElapsed = Number(startRunRes.body.simulation.elapsedSimMinutes);

    await query(
      `UPDATE train_runs SET updated_at = NOW() - INTERVAL '2 seconds' WHERE id = $1`,
      [runId]
    );
    await (trainSimulator as unknown as { tickAllRunning: () => Promise<void> }).tickAllRunning();

    const afterStatus = await request(app)
      .get(`/api/operations/trains?runMode=SANDBOX&date=${testDate}`)
      .set('Authorization', `Bearer ${opsToken}`);
    assert.equal(afterStatus.status, 200);
    const updatedRun = afterStatus.body.trains.find((t: { scheduleId: number }) => t.scheduleId === 1);
    assert.ok(updatedRun);
    assert.ok(
      updatedRun.simulation.elapsedSimMinutes > beforeElapsed,
      `Expected individually running train before clock departure to tick forward (${beforeElapsed} -> ${updatedRun.simulation.elapsedSimMinutes})`
    );

    await request(app)
      .post('/api/operations/simulator/clock/pause')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ environment: 'SANDBOX' });
  });
});
