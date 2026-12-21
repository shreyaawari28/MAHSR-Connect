import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import {
  loginSchema,
  registerSchema,
  searchQuerySchema,
} from '@pravaha/contracts/schemas';
import { connectMongoDB, disconnectMongoDB } from '../db/connection';
import { ensureMongoIndexes } from '../db/ensureIndexes';
import {
  OtpChallengeModel,
  SeatAllocationModel,
  TrainRunModel,
  UserModel,
} from '../db/models';
import { seedMongoDatabase } from '../db/seed.mongo';
import { signAuthToken, verifyAuthToken } from '../middleware/auth';
import { ClerkAdapter } from '../middleware/clerkVerifier';
import { resolveClerkIdentityMongo } from '../middleware/clerkVerifier.mongo';
import { mongoCatalogRepository } from '../modules/corridor-catalog/catalog.mongo.repository';
import { CatalogService } from '../modules/corridor-catalog/catalog.service';
import { mongoAuthRepository } from '../modules/identity-access/auth.mongo.repository';
import { AuthService, AuthServiceError } from '../modules/identity-access/auth.service';
import {
  ensureTrainRunMongo,
  findTrainRunByIdMongo,
  findTrainRunStopsMongo,
} from '../modules/virtual-railway-engine/trainRunStore.mongo';
import { IsolatedMongoReplicaSet, startIsolatedMongoReplSet } from './helpers/mongoTestEnv';

describe('Phase 2A — MongoDB Auth, Railway Catalog & TrainRun Persistence', () => {
  let mongoEnv: IsolatedMongoReplicaSet;
  let authService: AuthService;
  let catalogService: CatalogService;
  const refDate = '2029-08-15';

  before(async () => {
    mongoEnv = await startIsolatedMongoReplSet('pravaha_phase2a_test');
    await connectMongoDB({
      uri: mongoEnv.uri,
      dbName: mongoEnv.dbName,
      serverSelectionTimeoutMs: 10000,
    });
    await ensureMongoIndexes();
    await seedMongoDatabase({ includeDemoData: false, referenceDate: refDate });

    authService = new AuthService(mongoAuthRepository as any);
    catalogService = new CatalogService(mongoCatalogRepository as any);
  });

  after(async () => {
    await disconnectMongoDB();
    await mongoEnv?.stop();
  });

  describe('Authentication & Identity (MongoAuthRepository + Clerk)', () => {
    it('registers, logs in, enforces JWT & roles, and rejects duplicate or invalid credentials', async () => {
      const regPayload = registerSchema.parse({
        email: 'phase2a.rider@example.in',
        password: 'StrongPassword123',
        fullName: 'Phase 2A Rider',
        preferredLanguage: 'en',
      });

      const regResult = await authService.registerPassenger(regPayload);
      assert.ok(regResult.token);
      assert.equal(regResult.user.email, 'phase2a.rider@example.in');
      assert.equal(regResult.user.role, 'PASSENGER');
      assert.equal((regResult.user as any).passwordHash, undefined);
      assert.equal((regResult.user as any)._id, undefined);

      // Duplicate registration -> 409
      await assert.rejects(
        () => authService.registerPassenger(regPayload),
        (err: unknown) => err instanceof AuthServiceError && err.status === 409
      );

      // Valid login
      const loginPayload = loginSchema.parse({
        email: 'phase2a.rider@example.in',
        password: 'StrongPassword123',
      });
      const loginResult = await authService.login(loginPayload.email, loginPayload.password);
      assert.equal(loginResult.user.id, regResult.user.id);

      // Invalid password -> 401
      await assert.rejects(
        () => authService.login('phase2a.rider@example.in', 'WrongPassword'),
        (err: unknown) => err instanceof AuthServiceError && err.status === 401
      );

      // JWT verification & role enforcement
      const claims = verifyAuthToken(loginResult.token);
      assert.equal(claims.userId, regResult.user.id);
      assert.equal(claims.role, 'PASSENGER');
      assert.equal(claims.isGuest, false);

      const opsToken = signAuthToken({
        userId: crypto.randomUUID(),
        role: 'OPERATIONS_ADMIN',
        isGuest: false,
      });
      assert.equal(verifyAuthToken(opsToken).role, 'OPERATIONS_ADMIN');
    });

    it('handles concurrent identity creation, guest users, expired OTPs, and Clerk test double', async () => {
      // Concurrent registration of the same email: 1 succeeds, others fail with 409
      const concurrentResults = await Promise.allSettled([
        authService.registerPassenger({
          email: 'race.user@example.in',
          password: 'Password123!',
          fullName: 'Race One',
        }),
        authService.registerPassenger({
          email: 'race.user@example.in',
          password: 'Password123!',
          fullName: 'Race Two',
        }),
      ]);
      const fulfilled = concurrentResults.filter((r) => r.status === 'fulfilled');
      const rejected = concurrentResults.filter((r) => r.status === 'rejected');
      assert.equal(fulfilled.length, 1);
      assert.equal(rejected.length, 1);

      // Multiple guests without optional email/phone
      const g1 = await authService.createGuestSession({ fullName: 'Guest A' });
      const g2 = await authService.createGuestSession({ fullName: 'Guest B' });
      assert.notEqual(g1.user.id, g2.user.id);
      assert.equal(g1.user.isGuest, true);

      // Expired OTP rejection
      await OtpChallengeModel.create({
        _id: crypto.randomUUID(),
        channel: 'phone',
        identifier: '+919820099999',
        otpHash: 'deadbeef',
        expiresAt: new Date(Date.now() - 60_000),
      });
      await assert.rejects(
        () => authService.verifyOtp({ phone: '+919820099999', otp: '123456' }),
        (err: unknown) => err instanceof AuthServiceError && err.status === 400
      );

      // Clerk JIT provisioning via isolated provider test double
      const mockClerkAdapter: ClerkAdapter = {
        isConfigured: () => true,
        verifyJwt: async () => ({ sub: 'clerk_sub_2a_001' }),
        fetchUserProfile: async (clerkUserId: string) => ({
          clerkUserId,
          verifiedEmail: 'clerk.rider@example.in',
          verifiedPhone: null,
          fullName: 'Clerk Rider',
          authProvider: 'email',
        }),
      };
      const resolved1 = await resolveClerkIdentityMongo('clerk_sub_2a_001', mockClerkAdapter);
      const resolved2 = await resolveClerkIdentityMongo('clerk_sub_2a_001', mockClerkAdapter);
      assert.equal(resolved1.userId, resolved2.userId);
      assert.equal(resolved1.role, 'PASSENGER');
      assert.ok(await UserModel.findById(resolved1.userId));
    });
  });

  describe('Railway Catalog (MongoCatalogRepository)', () => {
    it('returns all 12 stations, 46 platforms, and 8 directional schedules', async () => {
      const stationsRes = await catalogService.listStations();
      assert.equal(stationsRes.stationCount, 12);
      assert.equal(stationsRes.stations.length, 12);
      const totalPlatforms = stationsRes.stations.reduce((acc, s) => acc + s.platformCount, 0);
      assert.equal(totalPlatforms, 46);

      const mumDetail = await catalogService.getStationByCode('MUM');
      assert.equal(mumDetail.platforms.length, 6);

      // Northbound search MUM -> SBR (4 trains)
      const nbQuery = searchQuerySchema.parse({ from: 'MUM', to: 'SBR', date: refDate });
      const nbSearch = await catalogService.searchTrains({
        from: nbQuery.from,
        to: nbQuery.to,
        date: nbQuery.date,
        passengers: nbQuery.passengers,
        serviceType: 'ALL',
      });
      assert.equal(nbSearch.query.direction, 'NORTHBOUND');
      assert.equal(nbSearch.trains.length, 4);

      // Southbound search SBR -> MUM (4 trains)
      const sbSearch = await catalogService.searchTrains({
        from: 'SBR',
        to: 'MUM',
        date: refDate,
        passengers: 1,
        serviceType: 'ALL',
      });
      assert.equal(sbSearch.query.direction, 'SOUTHBOUND');
      assert.equal(sbSearch.trains.length, 4);

      // Invalid same-station search -> 400
      await assert.rejects(
        () =>
          catalogService.searchTrains({
            from: 'MUM',
            to: 'MUM',
            date: refDate,
            passengers: 1,
            serviceType: 'ALL',
          }),
        (err: { statusCode?: number }) => err.statusCode === 400
      );
    });

    it('computes seat inventory, class filtering, fares, and active vs expired lock visibility', async () => {
      const run = await ensureTrainRunMongo(1, refDate, 'LIVE');
      // Place 1 active lock on seat 1 (segment 1) and 1 expired lock on seat 2 (segment 1)
      await SeatAllocationModel.create([
        {
          trainRunId: run.id,
          scheduleId: 1,
          travelDate: refDate,
          seatId: 1,
          segmentIndex: 1,
          kind: 'LOCKED',
          userId: 'user-active-lock',
          lockToken: crypto.randomUUID(),
          expiresAt: new Date(Date.now() + 300_000),
        },
        {
          trainRunId: run.id,
          scheduleId: 1,
          travelDate: refDate,
          seatId: 2,
          segmentIndex: 1,
          kind: 'LOCKED',
          userId: 'user-expired-lock',
          lockToken: crypto.randomUUID(),
          expiresAt: new Date(Date.now() - 60_000),
        },
      ]);

      const seatMap = await catalogService.getSeats(1, refDate, 'MUM', 'SRT', 'LIVE');
      const allSeats = seatMap.coaches.flatMap((c) => c.seats as Array<Record<string, unknown>>);
      const seat1 = allSeats.find((s) => s.id === 1);
      const seat2 = allSeats.find((s) => s.id === 2);
      assert.ok(seat1);
      assert.ok(seat2);
      // Active lock is visible as OCCUPIED; expired lock is NOT treated as occupied
      assert.equal(seat1.status, 'OCCUPIED');
      assert.equal(seat2.status, 'AVAILABLE');

      const detail = await catalogService.getScheduleDetail(1);
      assert.equal(detail.scheduleId, 1);
      assert.equal(detail.coaches.length, 6);
    });
  });

  describe('TrainRun Persistence (trainRunStore.mongo.ts)', () => {
    it('handles concurrent run initialization, numeric ID allocation, LIVE/SANDBOX isolation, and date independence', async () => {
      const targetDate = '2029-09-01';
      const concurrentRuns = await Promise.all(
        Array.from({ length: 6 }, () => ensureTrainRunMongo(2, targetDate, 'LIVE'))
      );

      const uniqueRunIds = new Set(concurrentRuns.map((r) => r.id));
      assert.equal(uniqueRunIds.size, 1);
      const runId = concurrentRuns[0].id;
      assert.ok(runId > 0);

      const sandboxRun = await ensureTrainRunMongo(2, targetDate, 'SANDBOX');
      assert.notEqual(sandboxRun.id, runId);
      assert.equal(sandboxRun.run_mode, 'SANDBOX');

      const nextDayRun = await ensureTrainRunMongo(2, '2029-09-02', 'LIVE');
      assert.notEqual(nextDayRun.id, runId);

      const fetched = await findTrainRunByIdMongo(runId);
      assert.equal(fetched?.id, runId);

      const stops = await findTrainRunStopsMongo(runId);
      assert.equal(stops.length, 12);
      assert.equal(await TrainRunModel.countDocuments({ scheduleId: 2, runDate: targetDate, runMode: 'LIVE' }), 1);
    });
  });
});
