# PRAVAHA — PostgreSQL to MongoDB Migration Guide

> **Phase 1B Migration Blueprint (Accepted Design)** — Covers full backend migration from PostgreSQL (`pg`) to MongoDB (`mongoose` 9) while **preserving 100% of API contracts and compatibility for both `mobile/` (React Native + Expo) and `web/` (React.js Operations Portal)**. Phase 1A infrastructure and Phase 1B Mongoose models/indexes/seed scripts are implemented; PostgreSQL runtime startup, repositories, and services remain active until subsequent migration checkpoints.

---

## 1. Existing PostgreSQL Dependencies

### 1.1 Infrastructure, Pool & Migrations
- [backend/src/db/pool.ts](file:///d:/MAHSR-Connect/backend/src/db/pool.ts): `pg` `Pool`, `resolvePgSslConfig`, `withTransaction`, `withTransactionRetry` (retries PG `40P01`/`40001`), `registerPostCommitHook`.
- [backend/src/db/migrate.ts](file:///d:/MAHSR-Connect/backend/src/db/migrate.ts): Sequential runner for `backend/src/db/migrations/001`–`012_*.sql`.
- [backend/src/db/seed.ts](file:///d:/MAHSR-Connect/backend/src/db/seed.ts): Idempotent seeder for 12 stations, 42 platforms, 2 routes, 8 trains/schedules, stops, coaches, seats, `train_runs`, `train_run_stops`, legacy `simulation_states`, 3 demo users, and sample bookings.
- [backend/src/db/migrations/](file:///d:/MAHSR-Connect/backend/src/db/migrations/001_initial_schema.sql): 12 SQL files defining 29 tables, `PL/pgSQL` blocks, `LATERAL generate_series`, `LISTEN/NOTIFY`, `FOR UPDATE`, `SAVEPOINT`, and sequences.

### 1.2 PostgreSQL-Dependent Source Files
| Category | Files Containing Direct `pg` / SQL Calls |
|---|---|
| **App & Server** | `backend/src/app.ts` (`/health` `SELECT 1`), `backend/src/server.ts` (`verifyDatabaseConnection`, `runMigrations`, `seedDatabase`, `pool.end`), `backend/src/config/env.ts` (`DATABASE_URL` / `PG*`) |
| **Middleware & Error Handling** | `backend/src/middleware/errorHandler.ts` (PG `23505`), `backend/src/middleware/clerkVerifier.ts` (Clerk JIT user lookup/provisioning in `users`) |
| **Realtime** | `backend/src/realtime/outbox.ts` (`pg.Client` `LISTEN`, `FOR UPDATE SKIP LOCKED`, `domain_outbox_dispatch_seq`, `?|` JSONB operator), `backend/src/realtime/domainEventBus.ts` (`SAVEPOINT`, `processed_domain_events`) |
| **Identity & Access** | `backend/src/modules/identity-access/auth.repository.ts` |
| **Corridor Catalog** | `backend/src/modules/corridor-catalog/catalog.repository.ts` |
| **Reservation & Ticketing** | `backend/src/modules/reservation-ticketing/reservation.repository.ts`, `reservation.service.ts` |
| **Railway Operations** | `backend/src/modules/railway-operations/operations.repository.ts`, `gateControl.service.ts`, `platformDispatch.service.ts`, `announcements.service.ts`, `opsRegistry.service.ts` |
| **Virtual Railway Engine** | `backend/src/modules/virtual-railway-engine/trainRunStore.ts`, `trainSimulator.ts` |
| **Journey Lifecycle** | `backend/src/modules/journey-lifecycle/journeyState.ts`, `journeySubscribers.ts` |
| **Journey Orchestration** | `backend/src/modules/journey-orchestration/orchestration.service.ts`, `orchestrationSubscribers.ts` |
| **Journey Recovery** | `backend/src/modules/journey-recovery/recovery.service.ts`, `recoverySubscribers.ts` |
| **Journey Sharing** | `backend/src/modules/journey-sharing/share.service.ts` |
| **Station Navigation** | `backend/src/modules/station-navigation/stationGraphSeeder.ts`, `stationNavigation.service.ts` |
| **Communication** | `backend/src/modules/communication/notification.service.ts`, `fcmPush.service.ts`, `scheduledNotifications.service.ts` |
| **Tests** | All 17 files in `backend/src/__tests__/*.test.ts` |

---

## 2. Proposed MongoDB Collection Architecture (Approved Phase 1B Design)

Key architectural principles applied after Code0 Checkpoint 1 review:
- **Separate `trains` and `schedules`** (`Train` owns bounded embedded `coaches[]` & `seats[]`; `Schedule` owns directional timings, base fares, and bounded `stops[]`).
- **Explicit DTO mapping** without exposing internal MongoDB `_id`/`__v` fields.
- **Segment-level `seatAllocations` + `withMongoTransaction()`** covering segments `[A, B)` with explicit expiry checks inside transactions alongside partial TTL cleanup (`kind: 'LOCKED'`).
- **Partial unique indexes** for optional identifiers (`emailNormalized`, `phoneNormalized`, `googleSub`, `clerkUserId`, `ticket.ticketCode`, `(userId, idempotencyKey)`).
- **Separate referenced collections** for `boardingRecords`, `journeyStateHistory`, `domainOutboxEvents`, and `processedDomainEvents`.
- **Explicit index deployment** (`ensureMongoIndexes()` CLI script) instead of destructive startup `syncIndexes()`.
- **LIVE & SANDBOX isolation** via `simulationClocks` (`_id: 'LIVE' | 'SANDBOX'`) and `trainRuns` (`{ scheduleId, runDate, runMode }`).
- **Deterministic, idempotent seeding** (`backend/src/db/seed.mongo.ts`) with explicit opt-in (`SEED_DEMO_DATA=true` / `--demo`) for demo users & sample bookings.

### 2.1 Core Collections

1. **`users`** (`User`): UUID `_id`, `email`, `emailNormalized`, `emailVerified`, `phone`, `phoneNormalized`, `phoneVerified`, `passwordHash`, `fullName`, `isGuest`, `authProvider`, `googleSub`, `clerkUserId`, `role`, `preferredLanguage`, bounded `notificationPrefs` & `accessibilityPrefs`. Partial unique indexes (`{ $type: 'string' }`) on optional normalized identity fields.
2. **`stations`** (`Station`): `stationId` (`1..12`), `code`, `sequenceOrder` (`1..12`), coordinates, bounded `parkingInfo`, `taxiInfo`, `facilities[]`, and embedded `platforms[]` (46 total platforms verified from `backend/src/config/stations.ts`: `6+4+4+2+4+2+4+4+4+2+4+6 = 46`, correcting the earlier 42 estimate).
3. **`trains`** (`Train`): `trainId` (`1..8`), `trainNumber`, `trainName`, `serviceType`, `direction`, corridor route metadata, and train-owned embedded `coaches[]` + nested `seats[]` (preserving numeric `coachId` and `seatId`).
4. **`schedules`** (`Schedule`): `scheduleId` (`1..8`), `trainId` reference, `trainNumber`, `direction`, `departureTimeIst`, `arrivalTimeIst`, `durationMinutes`, `baseFareStandard`, `baseFareExecutive`, `baseFareBusiness`, and embedded ordered `stops[]`.
5. **`trainRuns`** (`TrainRun`): `trainRunId` (numeric sequence), `{ scheduleId, runDate, runMode }` unique compound key separating `LIVE` and `SANDBOX`, clock/kinematics/phase/delay state, and embedded `stops[]`.
6. **`bookings`** (`Booking`): UUID `_id`, `bookingRef`, `userId`, `scheduleId`, `trainId`, `trainRunId`, `runMode`, origin/destination IDs & stop sequences, `travelDate`, `coachClass`, `journeyState`, historical `totalFareInr` & `fareBreakdown`, `idempotencyKey` (partial unique `{ userId: 1, idempotencyKey: 1 }` where string), `currentCheckpoint`, embedded `passengers[]`, and embedded `ticket` snapshot (`MAHSR1.*` with partial unique `ticket.ticketCode`).
7. **`seatAllocations`** (`SeatAllocation`): one doc per `(trainRunId, seatId, segmentIndex)` (`[fromSeq, toSeq)`), `kind: 'LOCKED' | 'BOOKED'`, `userId`, `bookingId`, `lockToken`, `expiresAt`. Unique `{ trainRunId: 1, seatId: 1, segmentIndex: 1 }` + TTL `{ expiresAt: 1 }` (`partialFilterExpression: { kind: 'LOCKED' }`).
8. **`counters`** (`Counter`): atomic `$inc` sequence generator (`stationId`, `trainId`, `scheduleId`, `trainRunId`, `journeyHistoryId`, `simulationEventId`, `domainOutboxDispatchSeq`, etc.).
9. **`simulationClocks`** (`SimulationClock`): `_id: 'LIVE' | 'SANDBOX'`, `activeRunDate`, `simMinutesSinceMidnight`, `speedMultiplier`, `isRunning`, `lastWallTickAt`, `version`.
10. **`boardingRecords`** (`BoardingRecord`): separate referenced boarding gate records (`_id` UUID, `bookingId` unique, `ticketId` unique, `trainRunId`, `boardedAt`, `gateScanned`, `platformUsed`, `verifiedBy`).
11. **`journeyStateHistory`** (`JourneyStateHistory`): separate referenced audit transitions (`historyId`, `bookingId`, `fromState`, `toState`, `reason`, `triggeredBy`, `createdAt`).
12. **`domainOutboxEvents`** (`DomainOutboxEvent`): durable transactional outbox (`eventId` UUID, `dispatchSeq`, `aggregateType`, `aggregateId`, `eventType`, `targetRooms`, `payload`, `status`, `attempts`, `maxAttempts`, `nextAttemptAt`, `dispatchedAt`).

### 2.2 Supporting Collections (Including Consumer Deduplication)
| Collection | Model | Justification (Mobile / Web Parity) |
|---|---|---|
| `processedDomainEvents` | `ProcessedDomainEvent` | Idempotent event-consumer claim store (`{ consumerName, eventId }` unique) replacing PG `processed_domain_events`. |
| `notifications` | `Notification` | Passenger inbox alerts with `{ userId: 1, dedupeKey: 1 }` unique index, priority, staleness, and actionable deep-link params. |
| `devicePushTokens` | `DevicePushToken` | Android FCM tokens (`{ fcmToken: 1 }` unique, `{ userId: 1, isActive: 1 }`). |
| `scheduledNotifications` | `ScheduledNotification` | T-60m/T-20m reminder queue with unique `dedupeKey` & `{ userId: 1, dedupeKey: 1 }`. |
| `pushDeliveryLogs` | `PushDeliveryLog` | Idempotent FCM delivery audit logs matching `008` + `012` partial unique constraints. |
| `operationalAnnouncements` | `OperationalAnnouncement` | Web `AnnouncementsPage` broadcasts and delivery metrics. |
| `simulationEvents` | `SimulationEvent` | Web `EventsAuditPage` & `OperationsReportsPage` audit trail. |
| `stationNavigationGraphs` | `StationNavigationGraph` | 12 docs embedding bounded `nodes[]` & `edges[]` for `mobile/` `StationNavigationScreen` & `web/` `PlatformsPage`. |
| `journeyRecommendations` | `JourneyRecommendation` | Orchestration readiness cards & checkpoint rules (`{ bookingId: 1, dedupeKey: 1 }`). |
| `journeyRecoveryOffers` | `JourneyRecoveryOffer` | Disruption recovery candidate ranking & self-service swaps (`{ bookingId: 1, dedupeKey: 1 }`). |
| `journeyShareLinks` | `JourneyShareLink` | Expiring SHA-256 hashed tokens (`tokenHash` unique + TTL on `expiresAt`) for `web/` `/track/:token`. |
| `otpChallenges` | `OtpChallenge` | Unified SMS (`'phone'`) & Email (`'email'`) OTP challenge store with MongoDB TTL on `expiresAt`. |

---

## 3. Mobile + Web API Contract Compatibility Checklist

To ensure zero regressions in `mobile/` and `web/`:
- [ ] Preserve numeric `scheduleId` (`1..8`), `trainId`, `seatId`, and `trainRunId` in all JSON responses (do not break `requireIntParam` or Zod `z.number().int().positive()`).
- [ ] Preserve UUID string `id` for `users`, `bookings`, `notifications`, `journeyRecommendations`, `journeyRecoveryOffers`, `journeyShareLinks` (do not break `requireUuidParam` or Zod `z.string().uuid()`).
- [ ] Preserve `MAHSR1.<base64url>.<hmac>` QR format and `/api/operations/gate/scan` response codes (`VALID_TICKET`, `TAMPERED_TICKET`, `INVALID_TICKET`, `WRONG_TRAIN`, `ALREADY_BOARDED`, `CANCELLED_BOOKING`, `NOT_ELIGIBLE_FOR_BOARDING`).
- [ ] Preserve all Socket.IO event names, `REALTIME_EVENT_CHANNEL` (`'mahsr:event'`), `eventSeq`, `clockVersion`, and room isolation (`user:{id}`, `operations`, `schedule:{id}`, `run:{id}`).

---

## 4. File-by-File Migration Checklist

| Existing File | Action | Target MERN Replacement |
|---|---|---|
| `backend/src/db/pool.ts` | Replace | `backend/src/db/connection.ts` (Mongoose connect/disconnect + `withMongoTransaction` + atomic `nextSequence` counter helper) |
| `backend/src/db/migrate.ts` & `migrations/*.sql` | Keep as reference → Archive after parity | Explicit index deployment script (`backend/src/db/ensureIndexes.ts` / `npm run db:mongo:indexes`) — **never** destructive `syncIndexes()` on startup |
| `backend/src/db/seed.ts` | Keep PG seed → Add Mongo seed | `backend/src/db/seed.mongo.ts` (deterministic, idempotent Mongoose upserts using `@pravaha/contracts` + `stations.ts`, opt-in `--demo`) |
| `backend/src/config/env.ts` | Update | Support `MONGODB_URI` while preserving auth/email/FCM/CORS/JWT/QR env keys |
| `backend/src/middleware/errorHandler.ts` | Update | Map Mongoose `ValidationError`, `CastError`, and Mongo `11000` duplicate key → `409` |
| `backend/src/middleware/clerkVerifier.ts` | Keep PG + Add Mongo resolver | `backend/src/middleware/clerkVerifier.mongo.ts` (`resolveClerkIdentityMongo` using `UserModel`) |
| `backend/src/modules/identity-access/*` | Migrated (Isolated) | `backend/src/modules/identity-access/auth.mongo.repository.ts` (`MongoAuthRepository` using `UserModel` + `OtpChallengeModel`) |
| `backend/src/modules/corridor-catalog/*` | Migrated (Isolated) | `backend/src/modules/corridor-catalog/catalog.mongo.repository.ts` (`MongoCatalogRepository` + `CatalogService` DI) |
| `backend/src/modules/virtual-railway-engine/*` | TrainRun Migrated (Isolated) | `backend/src/modules/virtual-railway-engine/trainRunStore.mongo.ts` (`ensureTrainRunMongo`, `findTrainRunByIdMongo`, `findTrainRunStopsMongo`); `trainSimulator.ts` deferred |
| `backend/src/modules/journey-lifecycle/*` | Refactor | `journeyState.ts` + `journeySubscribers.ts` via Mongoose sessions |
| `backend/src/modules/journey-orchestration/*` | Refactor | `JourneyRecommendationModel` + `orchestration.service.ts` |
| `backend/src/modules/journey-recovery/*` | Refactor | `JourneyRecoveryOfferModel` + `recovery.service.ts` |
| `backend/src/modules/journey-sharing/*` | Refactor | `JourneyShareLinkModel` + `share.service.ts` |
| `backend/src/modules/station-navigation/*` | Refactor | `StationNavigationGraphModel` + `stationGraphSeeder.ts` + `stationNavigation.service.ts` |
| `backend/src/modules/communication/*` | Refactor | `NotificationModel`, `DevicePushTokenModel`, `ScheduledNotificationModel`, `PushDeliveryLogModel` |
| `backend/src/realtime/outbox.ts` & `domainEventBus.ts` | Refactor | Durable `DomainOutboxEventModel` + `ProcessedDomainEventModel` + retry-safe `registerMongoPostCommitHook` + `eventSeq` replay without PG `LISTEN`/`SAVEPOINT` |
| `backend/src/routes/docs.ts` | Update | Align documented endpoints with full mobile + web API surface |
| `mobile/` & `web/` | **Preserve UI/UX & Contracts** | Verify end-to-end against Mongoose backend without altering mobile or web visual designs |

---

## 5. Migration Phases, Risks & Acceptance Criteria

### Migration Phases
1. **Checkpoint 1**: MongoDB connection, Mongoose schemas/models, indexes, and idempotent seed script.
2. **Checkpoint 2**: Core reservation (`seatAllocations` ACID transactions), catalog, and auth repositories migrated to Mongoose.
3. **Checkpoint 3**: Operations, simulator, journey intelligence (`lifecycle`, `orchestration`, `recovery`, `navigation`, `sharing`), and communication migrated to Mongoose with mobile/web API parity.
4. **Checkpoint 4**: QR ticket verification, gate boarding workflow, and Socket.IO real-time synchronization verified across both `mobile/` and `web/`.
5. **Checkpoint 5**: Automated integration tests (`MongoMemoryReplSet` + `supertest`), debugging, code review, and cleanup of obsolete PostgreSQL references.

### Key Risks
- **Replica Set Requirement**: `session.withTransaction()` requires a MongoDB replica set (Atlas or local `rs0` / `MongoMemoryReplSet`).
- **Lock TTL Timing**: MongoDB TTL deletion is background-periodic (~60s), so `lockSeats` and `createBooking` **must** explicitly remove expired `LOCKED` allocations (`expiresAt <= now`) inside the transaction.
- **ID Type Parity**: Switching numeric IDs (`scheduleId`, `trainRunId`, `seatId`) or UUID strings to raw `ObjectId` strings without a mapping layer would break `mobile/` and `web/` Zod validation—hence the explicit numeric/UUID ID fields in the schema design above.

### Acceptance Criteria
- Zero `pg` runtime dependencies in `backend/`.
- Both `mobile/` and `web/` authenticate, query, book, scan QR, and receive live Socket.IO updates against the MongoDB-backed Express API without contract regressions.
- 12-way concurrent seat booking race test results in 1 `201` and 11 `409` responses.
