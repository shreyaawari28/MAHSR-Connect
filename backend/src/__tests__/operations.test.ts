import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { pool } from '../db/pool';
import { seedDatabase } from '../db/seed';

const app = createApp();
const opsSeed = Math.floor(Date.now() / 1000) % 150;
const opsDatePrimary = new Date(Date.UTC(2029, 0, 1) + (180 + opsSeed) * 86400000)
  .toISOString()
  .slice(0, 10);
const opsDateSecondary = new Date(Date.UTC(2029, 0, 1) + (340 + opsSeed) * 86400000)
  .toISOString()
  .slice(0, 10);

describe('MAHSR Operations Control Center API & Cross-App Sync', () => {
  let opsToken = '';
  let passengerToken = '';
  let scheduleId = 0;
  let seatId = 0;
  let bookingId = '';
  let bookingRef = '';
  let qrPayload = '';

  before(async () => {
    await seedDatabase();
  });

  after(async () => {
    await pool.end();
  });

  it('Enforces authentication (401) and OPERATIONS_ADMIN role authorization (403)', async () => {
    const unauth = await request(app).get('/api/operations/overview');
    assert.equal(unauth.status, 401);

    const paxRes = await request(app).post('/api/auth/guest').send({ fullName: 'Unauthorized Pax' });
    passengerToken = paxRes.body.token;

    const forbidden = await request(app)
      .get('/api/operations/overview')
      .set('Authorization', `Bearer ${passengerToken}`);
    assert.equal(forbidden.status, 403);

    const forbiddenSim = await request(app)
      .post('/api/operations/simulator/1/start')
      .set('Authorization', `Bearer ${passengerToken}`);
    assert.equal(forbiddenSim.status, 403);

    const unauthSim = await request(app).post('/api/operations/simulator/1/start');
    assert.equal(unauthSim.status, 401);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ops.control@mahsr-demo.in', password: 'OpsAdmin@2026' });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.user.role, 'OPERATIONS_ADMIN');
    opsToken = loginRes.body.token;
  });

  it('Loads overview KPIs, trains, platforms, and supports cross-app E2E workflow', async () => {
    const overview = await request(app)
      .get('/api/operations/overview')
      .set('Authorization', `Bearer ${opsToken}`);
    assert.equal(overview.status, 200);
    assert.ok(overview.body.kpis.totalScheduledTrains >= 8);

    const trainsRes = await request(app)
      .get('/api/operations/trains')
      .set('Authorization', `Bearer ${opsToken}`);
    assert.equal(trainsRes.status, 200);
    const train89101 = trainsRes.body.trains.find(
      (t: { trainNumber: string }) => t.trainNumber === '89101'
    );
    assert.ok(train89101);
    scheduleId = train89101.scheduleId;

    await request(app)
      .post(`/api/simulator/${scheduleId}/reset`)
      .set('Authorization', `Bearer ${opsToken}`);

    // Passenger books a seat on Train 89101
    const seatsRes = await request(app)
      .get(`/api/trains/${scheduleId}/seats?date=${opsDatePrimary}`)
      .set('Authorization', `Bearer ${passengerToken}`);
    const c3 = seatsRes.body.coaches.find((c: { coachCode: string }) => c.coachCode === 'C3');
    seatId = c3.seats.find((s: { status: string }) => s.status === 'AVAILABLE').id;

    const bookRes = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${passengerToken}`)
      .send({
        scheduleId,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate: opsDatePrimary,
        coachClass: 'STANDARD',
        passengers: [
          {
            fullName: 'CrossApp Traveler',
            age: 32,
            gender: 'FEMALE',
            idType: 'AADHAAR',
            idLast4: '9876',
            seatId,
          },
        ],
      });
    assert.equal(bookRes.status, 201);
    bookingId = bookRes.body.booking.id;
    bookingRef = bookRes.body.booking.bookingRef;
    qrPayload = bookRes.body.booking.ticket.qrPayload;

    // Operator changes platform at MUM to Platform 2
    const assignRes = await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ scheduleId, stationCode: 'MUM', newPlatform: 2 });
    assert.equal(assignRes.status, 200);
    assert.equal(assignRes.body.newPlatform, 2);

    // Passenger booking immediately reflects Platform 2
    const paxBookingAfter = await request(app)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${passengerToken}`);
    assert.equal(paxBookingAfter.body.booking.assignedPlatform, 2);

    // Operator opens boarding and scans passenger QR at gate
    await request(app)
      .post(`/api/simulator/${scheduleId}/open-boarding`)
      .set('Authorization', `Bearer ${opsToken}`);

    const tamperedScan = await request(app)
      .post('/api/operations/gate/scan')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ qrPayload: qrPayload.slice(0, -4) + 'dead', expectedScheduleId: scheduleId });
    assert.equal(tamperedScan.status, 400);
    assert.equal(tamperedScan.body.code, 'TAMPERED_TICKET');

    const invalidScan = await request(app)
      .post('/api/operations/gate/scan')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ qrPayload: 'NOT-A-VALID-QR', expectedScheduleId: scheduleId });
    assert.equal(invalidScan.status, 400);
    assert.equal(invalidScan.body.code, 'INVALID_TICKET');

    const wrongTrainScan = await request(app)
      .post('/api/operations/gate/scan')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ qrPayload, expectedScheduleId: scheduleId + 1 });
    assert.equal(wrongTrainScan.status, 409);
    assert.equal(wrongTrainScan.body.code, 'WRONG_TRAIN');

    const validScan = await request(app)
      .post('/api/operations/gate/scan')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ qrPayload, expectedScheduleId: scheduleId, gateId: 'G-BKC-2' });
    assert.equal(validScan.status, 200);
    assert.equal(validScan.body.valid, true);
    assert.equal(validScan.body.ticket.journeyState, 'ONBOARD');

    // Duplicate scan blocked
    const dupScan = await request(app)
      .post('/api/operations/gate/scan')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ bookingRef });
    assert.equal(dupScan.status, 409);
    assert.equal(dupScan.body.code, 'ALREADY_BOARDED');

    // Targeted operational announcement reaches passenger
    const annRes = await request(app)
      .post('/api/operations/announcements')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        title: 'Priority Boarding Update',
        message: 'Coaches C1-C3 please proceed to Platform 2',
        announcementType: 'BOARDING_GATE',
        scheduleId,
        stationCode: 'MUM',
        targetAudience: 'TRAIN_PASSENGERS',
        priority: 'HIGH',
      });
    assert.equal(annRes.status, 201);
    assert.ok(annRes.body.announcement.deliveredCount >= 1);

    // Trigger approach & complete via simulator
    const approachRes = await request(app)
      .post(`/api/operations/simulator/${scheduleId}/trigger-approach`)
      .set('Authorization', `Bearer ${opsToken}`);
    assert.equal(approachRes.status, 200);
    assert.equal(approachRes.body.simulation.phase, 'APPROACHING');

    await request(app)
      .post(`/api/simulator/${scheduleId}/advance`)
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ deltaSimMinutes: 30 });

    const finalBooking = await request(app)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${passengerToken}`);
    assert.equal(finalBooking.body.booking.journeyState, 'COMPLETED');

    // Restore default platform 1 & reset simulator cleanly
    await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ scheduleId, stationCode: 'MUM', newPlatform: 1 });
    await request(app)
      .post(`/api/simulator/${scheduleId}/reset`)
      .set('Authorization', `Bearer ${opsToken}`);
  });

  it('Enforces station-scoped platform changes, invalid platform/cancelled ticket rejection, and isolated passenger targeting', async () => {
    const paxARes = await request(app).post('/api/auth/guest').send({ fullName: 'Targeted Pax A' });
    const paxBRes = await request(app).post('/api/auth/guest').send({ fullName: 'Unrelated Pax B' });
    const paxAToken = paxARes.body.token;
    const paxBToken = paxBRes.body.token;

    const trainsRes = await request(app)
      .get('/api/operations/trains')
      .set('Authorization', `Bearer ${opsToken}`);
    const t89101 = trainsRes.body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89101');
    const t89102 = trainsRes.body.trains.find((t: { trainNumber: string }) => t.trainNumber === '89102');

    const seatsA = await request(app)
      .get(`/api/trains/${t89101.scheduleId}/seats?date=${opsDateSecondary}`)
      .set('Authorization', `Bearer ${paxAToken}`);
    const seatAId = seatsA.body.coaches.find((c: { coachCode: string }) => c.coachCode === 'C2')
      .seats.find((s: { status: string }) => s.status === 'AVAILABLE').id;

    const seatsB = await request(app)
      .get(`/api/trains/${t89102.scheduleId}/seats?date=${opsDateSecondary}`)
      .set('Authorization', `Bearer ${paxBToken}`);
    const seatBId = seatsB.body.coaches.find((c: { coachCode: string }) => c.coachCode === 'C2')
      .seats.find((s: { status: string }) => s.status === 'AVAILABLE').id;

    const bookA = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxAToken}`)
      .send({
        scheduleId: t89101.scheduleId,
        originCode: 'MUM',
        destinationCode: 'SBR',
        travelDate: opsDateSecondary,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Targeted Pax A', age: 25, gender: 'MALE', idType: 'AADHAAR', idLast4: '1111', seatId: seatAId }],
      });
    assert.equal(bookA.status, 201);

    const bookB = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${paxBToken}`)
      .send({
        scheduleId: t89102.scheduleId,
        originCode: 'SBR',
        destinationCode: 'MUM',
        travelDate: opsDateSecondary,
        coachClass: 'STANDARD',
        passengers: [{ fullName: 'Unrelated Pax B', age: 26, gender: 'FEMALE', idType: 'AADHAAR', idLast4: '2222', seatId: seatBId }],
      });
    assert.equal(bookB.status, 201);

    // Invalid platform number rejected (400)
    const invalidPf = await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ scheduleId: t89101.scheduleId, stationCode: 'SRT', newPlatform: 6 });
    assert.equal(invalidPf.status, 400);

    // Station-scoped platform change at SRT must NOT alter Pax A's MUM booking platform
    const srtPlatformsRes = await request(app)
      .get('/api/operations/platforms?stationCode=SRT')
      .set('Authorization', `Bearer ${opsToken}`);
    const srtStop = srtPlatformsRes.body.stationTrains.find(
      (t: { scheduleId: number }) => t.scheduleId === t89101.scheduleId
    );
    const targetSrtPlatform = srtStop?.platformNumber === 3 ? 2 : 3;

    const srtChange = await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ scheduleId: t89101.scheduleId, stationCode: 'SRT', newPlatform: targetSrtPlatform });
    assert.equal(srtChange.status, 200);

    const bookAAfterSrt = await request(app)
      .get(`/api/bookings/${bookA.body.booking.id}`)
      .set('Authorization', `Bearer ${paxAToken}`);
    assert.equal(bookAAfterSrt.body.booking.assignedPlatform, 1);

    // Restore SRT back to 1
    await request(app)
      .post('/api/operations/platforms/assign')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ scheduleId: t89101.scheduleId, stationCode: 'SRT', newPlatform: 1 });

    // Targeted announcement for Train 89101 reaches Pax A, NOT Pax B
    await request(app)
      .post('/api/operations/announcements')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({
        title: '89101 Exclusive Alert',
        message: 'Boarding preparation for 89101 only',
        announcementType: 'GENERAL',
        scheduleId: t89101.scheduleId,
        targetAudience: 'TRAIN_PASSENGERS',
        priority: 'NORMAL',
      });

    const notifsA = await request(app).get('/api/notifications').set('Authorization', `Bearer ${paxAToken}`);
    const notifsB = await request(app).get('/api/notifications').set('Authorization', `Bearer ${paxBToken}`);
    assert.ok(notifsA.body.notifications.some((n: { title: string }) => n.title === '89101 Exclusive Alert'));
    assert.equal(notifsB.body.notifications.some((n: { title: string }) => n.title === '89101 Exclusive Alert'), false);

    // Cancel Pax B booking & verify QR Gate Scanner rejects CANCELLED_BOOKING
    await request(app).post(`/api/bookings/${bookB.body.booking.id}/cancel`).set('Authorization', `Bearer ${paxBToken}`);
    const scanCancelled = await request(app)
      .post('/api/operations/gate/scan')
      .set('Authorization', `Bearer ${opsToken}`)
      .send({ qrPayload: bookB.body.booking.ticket.qrPayload });
    assert.equal(scanCancelled.status, 409);
    assert.equal(scanCancelled.body.code, 'CANCELLED_BOOKING');
  });
});
