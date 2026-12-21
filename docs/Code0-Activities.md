# PRAVAHA — Code0 Development Activities Log

> This log tracks genuine AI-assisted development activities performed using the **Code0 VS Code extension** during the MERN adaptation of PRAVAHA (retaining both the **React Native + Expo Mobile Passenger App** and the **React.js Operations Control Website** over a shared Express + MongoDB backend).
> **Status:** Checkpoint 1 (Activity 1) is complete and verified. Activities 2–5 (Checkpoints 2–5) remain unfilled and unperformed. No Code0 usage has been fabricated.

---

## Activity 1 — Checkpoint 1: MongoDB Database Architecture Review

- **Objective:** Complete an independent Code0 database architecture review for the MongoDB/Mongoose migration, then implement all Mongoose models, explicit index deployment, atomic counters, and deterministic seeding for both `mobile/` (Passenger) and `web/` (Operations & `/track/:token`) over the shared Express backend.
- **Prompt:** *(Code0 Checkpoint 1 review executed externally against `backend/src/db/migrations/*`, `backend/src/db/seed.ts`, `backend/src/config/stations.ts`, `packages/contracts/src/*`, and `docs/Migration.md`; approved recommendations carried into Phase 1B.)*
- **Files involved:**
  - `docs/Architecture.md`, `docs/Migration.md`
  - `backend/src/db/counters.ts`, `backend/src/db/ensureIndexes.ts`, `backend/src/db/seed.mongo.ts`
  - `backend/src/db/models/*.ts` (`Counter`, `User`, `Station`, `Train`, `Schedule`, `TrainRun`, `Booking`, `SeatAllocation`, `SimulationClock`, `BoardingRecord`, `JourneyStateHistory`, `DomainOutboxEvent`, `ProcessedDomainEvent`, `Notification`, `DevicePushToken`, `ScheduledNotification`, `PushDeliveryLog`, `OperationalAnnouncement`, `SimulationEvent`, `StationNavigationGraph`, `JourneyRecommendation`, `JourneyRecoveryOffer`, `JourneyShareLink`, `OtpChallenge`)
  - `backend/src/__tests__/mongodb.models.test.ts`
- **Code0 suggestions:**
  - Separate `Train` (physical train & embedded coach/seat inventory) and `Schedule` (timings, stops, fares) collections instead of merging fleet inventory into schedules.
  - Transactional segment-level seat allocation (`seatAllocations` covering `[A, B)`) paired with ACID transactions (`withMongoTransaction`).
  - Explicit lock expiry checks inside reservation transactions alongside partial MongoDB TTL cleanup (`kind: 'LOCKED'`).
  - Partial unique indexes (`$type: 'string'`) for optional identifiers (`emailNormalized`, `phoneNormalized`, `googleSub`, `clerkUserId`, `ticket.ticketCode`, `(userId, idempotencyKey)`).
  - Separate referenced `boardingRecords` and `journeyStateHistory` collections rather than unbounded arrays inside `bookings`.
  - Durable transactional `domainOutboxEvents` collection (paired with `processedDomainEvents` for consumer deduplication).
  - Explicit index deployment script (`ensureMongoIndexes()`) instead of destructive startup `syncIndexes()`.
  - Preserve existing API numeric IDs and UUID strings in explicit DTO mapping without exposing MongoDB-internal `_id`/`__v` metadata.
  - Enforce `LIVE` and `SANDBOX` isolation in `simulationClocks` and `trainRuns` (`{ scheduleId, runDate, runMode }`).
- **Suggestions accepted:**
  - All 9 Code0 Checkpoint 1 architecture recommendations above were accepted by the developer and implemented by Antigravity in Phase 1B across `backend/src/db/models/`, `backend/src/db/counters.ts`, `backend/src/db/ensureIndexes.ts`, `backend/src/db/seed.mongo.ts`, `docs/Architecture.md`, and `docs/Migration.md`.
- **Suggestions rejected:**
- **Independent verification:** *(Antigravity Phase 1B audit & verification)* Under Node `v24.12.0`, audited all 24 Mongoose models, `seed.mongo.ts`, `ensureIndexes.ts`, and `counters.ts` against all 12 SQL migrations, `stations.ts` (`46` platforms verified: `6+4+4+2+4+2+4+4+4+2+4+6`), and `qrTicket.ts`. Fixed `BookingModel` partial unique index for `ticket.ticketId`, fixed `seed.mongo.ts` to produce schema-valid class-coherent sample bookings (`24` bookings, `1–6` passengers each) using `createSignedQrTicket()` and collision-safe `trainRunId` allocation, and synced `docs/Architecture.md` / `docs/Migration.md` (`Mongoose 9`, explicit `ensureIndexes.ts`). Verified `npm run test:mongo` (3 suites, 17/17 passed, 0 failed, 0 skipped against isolated `MongoMemoryReplSet`), `npm run typecheck:backend` (exit 0), `npm run typecheck:web` (exit 0), `npm run typecheck:mobile` (exit 0), `npm run build` (`contracts`, `backend`, `web` 2375 modules, exit 0), `npm run test:web` (3 suites, 11/11 passed, 0 failed, 0 skipped), and `npm run test:mobile` (9 suites, 42/42 passed, 0 failed, 0 skipped). Legacy PostgreSQL backend tests (`npm run test:backend`) were intentionally not run.
- **Final outcome:** Phase 1B Mongoose models (12 core + 12 supporting including `ProcessedDomainEvent`), partial/compound/TTL indexes, atomic numeric counters, and opt-in demo seeding implemented and verified in isolated tests; PostgreSQL remains active until repository/service migration in subsequent checkpoints.
- **Relevant commit:**
- **Evidence:** [Architecture.md](file:///d:/MAHSR-Connect/docs/Architecture.md), [Migration.md](file:///d:/MAHSR-Connect/docs/Migration.md), [mongodb.models.test.ts](file:///d:/MAHSR-Connect/backend/src/__tests__/mongodb.models.test.ts)

---

## Activity 2 — Checkpoint 2: Reservation Service Migration, Segment-Based Seat Allocation & Concurrency

- **Objective:** Migrate `ReservationRepository`, `ReservationService`, `GateControlService`, `executeRecoverySwap`, and transactional outbox persistence to Mongoose ACID transactions using `SeatAllocation`, preserving segment-level seat availability, 5-minute lock expiry, idempotency checks, QR boarding, and concurrent double-booking prevention for both `mobile/` and `web/`.
- **Prompt:** *(Code0 Checkpoint 2 review executed externally against Phase 1A/1B models, `transaction.ts`, `mongoErrors.ts`, `reservation-ticketing/*`, and `@pravaha/contracts`; accepted recommendations implemented in Phase 2B.)*
- **Files involved:**
  - `backend/src/db/outbox.mongo.ts`
  - `backend/src/modules/reservation-ticketing/reservation.mongo.service.ts`
  - `backend/src/modules/railway-operations/gateControl.mongo.service.ts`
  - `backend/src/modules/journey-recovery/recovery.mongo.service.ts`
  - `backend/src/__tests__/mongodb.phase2b.test.ts`
- **Code0 suggestions:**
  - Segment-based atomic reservations (`[fromSeq, toSeq)`) backed by unique `{ trainRunId, seatId, segmentIndex }`.
  - Explicit expired lock reclamation (`expiresAt <= now`) inside transactions without waiting for async TTL sweeps.
  - Conditional ownership validation (`userId`, `kind: 'LOCKED'`, `expiresAt > now`) during `LOCKED` → `BOOKED` transitions.
  - Explicit removal of lock-only fields (`$unset: { expiresAt: 1, lockToken: 1 }`) on `updateOne`/`updateMany` transitions.
  - Booking idempotency with request payload hash verification (`409` on mismatch, idempotent replay on match).
  - `UnknownTransactionCommitResult` reconciliation (`503 COMMIT_OUTCOME_UNKNOWN` + idempotency lookup).
  - Atomic cancellation releasing only matching `BOOKED` allocations and cancelling pending reminders.
  - Duplicate boarding prevention via conditional `Booking` update + unique `BoardingRecord` indexes.
  - Durable transactional outbox (`DomainOutboxEvent`) written inside the same ACID transaction.
  - Cancelled demo seed regression guard (already addressed in Phase 2A `seed.mongo.ts` and verified in `mongodb.models.test.ts`).
- **Suggestions accepted:**
  - All 10 Code0 Checkpoint 2 recommendations above were accepted and implemented by Antigravity in Phase 2A/2B.
- **Suggestions rejected:**
- **Independent verification:** *(Antigravity Phase 2B verification)* `npm run test:mongo` executed against isolated `MongoMemoryReplSet` instances (`mongodb.infra.test.ts`, `mongodb.models.test.ts`, `mongodb.phase2a.test.ts`, `mongodb.phase2b.test.ts`): **8 suites, 27 tests passed, 0 failed, 0 skipped**. Covers concurrent lock competition, non-overlapping segment reuse, failed multi-seat rollback, expired lock reclamation, foreign lock rejection, same-user lock replacement, idempotency, `$unset` verification, outbox rollback, cancellation & seat reuse, `LIVE`/`SANDBOX` isolation, QR boarding guards, `executeRecoverySwap` idempotency, and full end-to-end Express route workflow (`Register -> Search -> Seats -> Lock -> Book -> QR -> Gate Scan -> Onboard`).
- **Final outcome:** Phase 2B MongoDB reservation, booking, QR ticketing, gate boarding, recovery swap, and transactional outbox services implemented and verified in isolated tests; PostgreSQL remains active until Phase 3/4 cutover.
- **Relevant commit:**
- **Evidence:** [reservation.mongo.service.ts](file:///d:/MAHSR-Connect/backend/src/modules/reservation-ticketing/reservation.mongo.service.ts), [gateControl.mongo.service.ts](file:///d:/MAHSR-Connect/backend/src/modules/railway-operations/gateControl.mongo.service.ts), [recovery.mongo.service.ts](file:///d:/MAHSR-Connect/backend/src/modules/journey-recovery/recovery.mongo.service.ts), [mongodb.phase2b.test.ts](file:///d:/MAHSR-Connect/backend/src/__tests__/mongodb.phase2b.test.ts)

---

## Activity 3 — Checkpoint 3: Operations, Simulator & Journey Intelligence Backend Migration (Mobile + Web API Parity)

- **Objective:** Migrate `identity-access`, `railway-operations`, `virtual-railway-engine` (decomposing `trainSimulator.ts`), `journey-lifecycle`, `journey-orchestration`, `journey-recovery`, `station-navigation`, `communication`, and `journey-sharing` to Mongoose while preserving 100% of existing REST and Socket.IO contracts for both `mobile/` and `web/`.
- **Prompt:** *(To be recorded when Checkpoint 3 is executed)*
- **Files involved:**
  - `backend/src/modules/identity-access/*`
  - `backend/src/modules/railway-operations/*`
  - `backend/src/modules/virtual-railway-engine/*`
  - `backend/src/modules/journey-{lifecycle,orchestration,recovery,sharing}/*`
  - `backend/src/modules/station-navigation/*`
  - `backend/src/modules/communication/*`
  - `backend/src/realtime/{outbox.ts,domainEventBus.ts}`
- **Code0 suggestions:**
- **Suggestions accepted:**
- **Suggestions rejected:**
- **Independent verification:**
- **Final outcome:**
- **Relevant commit:**
- **Evidence:**

---

## Activity 4 — Checkpoint 4: QR Ticket Verification, Gate Boarding Workflow & Mobile/Web Real-Time Integration

- **Objective:** Verify end-to-end HMAC-SHA256 `MAHSR1.*` QR generation in `mobile/` (`QrTicketScreen.tsx`), 3-tier webcam/manual gate scanning in `web/` (`QrScannerPage.tsx`), Mongoose-backed `GateControlService`, and synchronized Socket.IO `PASSENGER_BOARDED` / `TRAIN_POSITION_UPDATED` updates across both clients.
- **Prompt:** *(To be recorded when Checkpoint 4 is executed)*
- **Files involved:**
  - `backend/src/modules/reservation-ticketing/qrTicket.ts`
  - `backend/src/modules/railway-operations/gateControl.service.ts`
  - `web/src/pages/QrScannerPage.tsx`
  - `mobile/src/screens/QrTicketScreen.tsx`
  - `mobile/src/screens/LiveJourneyScreen.tsx`
- **Code0 suggestions:**
- **Suggestions accepted:**
- **Suggestions rejected:**
- **Independent verification:**
- **Final outcome:**
- **Relevant commit:**
- **Evidence:**

---

## Activity 5 — Checkpoint 5: Automated Integration Testing, Debugging & Code Review

- **Objective:** Adapt backend integration tests to an isolated MongoDB replica set (`MongoMemoryReplSet` + `supertest`), verify all `web/` and `mobile/` test suites and TypeScript builds, remove obsolete PostgreSQL files after verification, and conduct a final code quality and security review.
- **Prompt:** *(To be recorded when Checkpoint 5 is executed)*
- **Files involved:**
  - `backend/src/__tests__/*`
  - `web/src/__tests__/*`
  - `mobile/src/__tests__/*`
  - `docs/Testing.md`
- **Code0 suggestions:**
- **Suggestions accepted:**
- **Suggestions rejected:**
- **Independent verification:**
- **Final outcome:**
- **Relevant commit:**
- **Evidence:**
