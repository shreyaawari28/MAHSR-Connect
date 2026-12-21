# PRAVAHA — Testing & Verification Strategy

> **Phase 0 Testing Baseline (Updated Scope)** — Covers backend, `web/` Operations Control Portal, and retained `mobile/` Passenger App test suites, target MongoDB testing strategy, critical workflows, and edge cases.

---

## 1. Existing Test Inventory

All three workspaces use Node's built-in `node:test` runner with `node:assert/strict` executed via `tsx --test`:

### 1.1 Backend (`backend/src/__tests__/`) — 17 Suites
| File | Scope | DB Dependency |
|---|---|---|
| `api.test.ts` | Health, 12 stations, guest auth, train search, seat lock, booking, QR validation, gate scan | Requires PostgreSQL (target: MongoDB) |
| `architecture_phase1.test.ts` | Modular boundaries & service contracts | Requires PostgreSQL |
| `phase0_security.test.ts` | Prod secret validation, DB SSL config, Socket.IO JWT handshake & room isolation, RBAC | Requires PostgreSQL |
| `phase2_infrastructure.test.ts` | 12-way concurrent booking race, segment overlap, outbox replay, clock/run isolation | Requires PostgreSQL |
| `operations.test.ts` | Overview KPIs, platform headway conflict (`409`), gate scan, targeted announcements | Requires PostgreSQL |
| `phase3_3a_station_navigation.test.ts` | Dijkstra shortest path, step-free/wheelchair constraints, edge closures | Requires PostgreSQL |
| `phase3_3b_journey_orchestration.test.ts` | Readiness buffer calculation, checkpoints, recommendation invalidation | Requires PostgreSQL |
| `phase3_3c_journey_recovery.test.ts` | Disruption detection, candidate ranking, atomic recovery swap | Requires PostgreSQL |
| `phase3_3d_smart_notifications.test.ts` | Priority ordering, user notification preferences, staleness | Requires PostgreSQL |
| `phase3_3f_journey_sharing.test.ts` | SHA-256 share token creation, PII stripping, expiry/revocation, IP rate limit | Requires PostgreSQL |
| `phase3_clock_movement_bugfixes.test.ts` | Simulation clock pause/speed/reset & monotonic train progression | Requires PostgreSQL |
| `phase3_geo_realtime_sync.test.ts` | Geo kinematics & Socket.IO real-time telemetry sync | Requires PostgreSQL |
| `otp.test.ts`, `emailOtpAndGoogleAuth.test.ts`, `firebaseAuth.test.ts`, `clerkAuth.test.ts`, `nativePushAndSchedule.test.ts` | Mobile OTP/SSO auth adapters & FCM push/scheduled reminders | Requires PostgreSQL |

### 1.2 Web (`web/src/__tests__/`) — 3 Suites (No DB Required)
- `contracts_and_clients.test.ts`: Validates `@pravaha/contracts` ESM exports, `StatusPill` tone mapping, and `OperationsApiClient` bearer header + `401` handler.
- `live_geo_sync.test.ts`: Validates `resolveTrainMarker`, bearing math, and 3D corridor GeoJSON helpers.
- `operations_clock_regression.test.ts`: Validates monotonic clock/telemetry update guards.

### 1.3 Mobile (`mobile/src/__tests__/`) — 9 Suites (Retained Active Reference & Client Tests)
- `active_journey_plan.test.ts`: Active journey prioritization & next-step text resolution.
- `auth_and_splash.test.ts`: Auth diagnostics, onboarding & session guards.
- `bkc_master_plan_wayfinding.test.ts`: 8-step BKC terminal wayfinding checkpoints & route segments.
- `contracts_and_clients.test.ts`: Metro contract resolution, fare breakdown, `401` logout guard.
- `live_geo_sync.test.ts`: Mobile 3D map geo math & backend coordinate precedence.
- `localization.test.ts`: 4-language (`en`, `hi`, `gu`, `mr`) translation coverage & locale formatting.
- `notifications.test.ts`: Notification deep-linking, unread counts & Android channels.
- `phase3_offline_experience.test.ts`: User-isolated `OfflineStore` + `SecureStore` QR redaction + offline Dijkstra.
- `runtime_bugfixes.test.ts`: Monotonic run/clock reconciliation & UI state guards.

---

## 2. Proposed MERN Testing Strategy

1. **Unit Tests (Zero DB)**:
   - Shared `@pravaha/contracts` pricing, corridor math, and Zod schemas.
   - `web/src/__tests__/` and `mobile/src/__tests__/` pure logic, localization, offline store, and API/Socket client suites.
   - Backend pure domain helpers (`qrTicket.ts`, `geoKinematics.ts`, `routingEngine.ts`, `readinessCalculator.ts`, `recoveryRanker.ts`, `journeyState.ts`).
2. **Backend Integration Tests (Isolated `MongoMemoryReplSet` + `supertest`)**:
   - Use `mongodb-memory-server` (`MongoMemoryReplSet`) in test setup so `session.withTransaction()` runs against real MongoDB ACID transactions without touching local/production databases.
   - Clear collections and run deterministic Mongo seeding per test suite.
3. **Cross-Client Contract & E2E Verification**:
   - Verify both `mobile/` API client payloads and `web/` API client payloads against live Express + MongoDB endpoints and Socket.IO broadcasts.

---

## 3. Critical Business Workflows & Edge Cases

| Workflow | Critical Edge Cases to Verify |
|---|---|
| **Auth & RBAC** | `PASSENGER` token calling `/api/operations/*` receives `403`; invalid/expired JWT rejected on REST & Socket.IO handshake; weak/default secrets blocked in `NODE_ENV=production`. |
| **Segment Seat Locking & Booking** | 12 concurrent requests for the same seat/segment → **1 `201` + 11 `409`**; non-overlapping segments on the same seat (`MUM→SRT` + `SRT→SBR`) both succeed; expired `LOCKED` allocations are evicted in-transaction; reused `idempotencyKey` with mismatched payload returns `409`. |
| **QR Ticketing & Gate Boarding** | Tampered `MAHSR1.*` payload rejected (`400 TAMPERED_TICKET`); cancelled ticket rejected (`409`); wrong train/station rejected (`409`); duplicate gate scan blocked (`409 ALREADY_BOARDED`); valid scan transitions `BOOKED/BOARDING → ONBOARD` and emits Socket.IO `PASSENGER_BOARDED` to both Web Ops and Mobile Passenger. |
| **Platform Dispatch** | Assigning a platform within `25` min headway of another active train on that platform returns `409`; exceeding `station.platformCount` returns `400`. |
| **Simulator & Live Tracking** | Clock pause halts train progression; `reset` clears delay/progress cleanly; `SANDBOX` mutations never leak into `LIVE` runs; out-of-order WS telemetry (`eventSeq`) is ignored by both Mobile and Web clients. |
| **Station Nav, Orchestration & Recovery** | Edge closure reroutes Dijkstra or triggers recovery; self-service recovery swap atomically releases old segments and books alternate train. |
| **Journey Sharing** | Public `/api/share/:token` strips passenger PII, seat numbers, bookingRef, and QR payload; revoked/expired tokens return `410`. |

---

## 4. Verification Checklist (For Checkpoints 1–5)
- [ ] `npm run build:contracts` succeeds cleanly (CJS + ESM + `.d.ts`).
- [ ] `npm run typecheck` (`contracts`, `backend`, `web`) + `npm run typecheck:mobile` (when mobile deps installed) pass with 0 errors.
- [ ] `npm run build` (`contracts`, `backend`, `web`) produces clean production bundles.
- [ ] `npm run test:web` and `npm run test:mobile` (note: align `mobile/package.json` glob on Windows if needed) pass all unit/regression tests.
- [ ] `npm run test:backend` passes all suites against isolated `MongoMemoryReplSet` with 0 skipped assertions and no production DB access.
- [ ] Cross-client E2E walkthrough verified: Mobile Passenger books & renders QR → Web Ops scans QR at gate → Mobile Passenger auto-transitions to `ONBOARD` live 3D map.

---

## 5. Known Limitations (Baseline)
- **PostgreSQL Test Coupling**: All 17 existing backend tests require a live PostgreSQL server until migrated in Checkpoints 1–5.
- **Mobile `node_modules` Not Installed Locally**: `mobile/` dependencies are not currently installed in this workspace, so `typecheck:mobile` and `test:mobile` were not executed in Phase 0.
- **Mobile Test Script Glob on Windows**: `mobile/package.json` uses `src/__tests__/*.test.ts` (identical to the Windows `cmd.exe` glob issue fixed in `web/package.json`), which requires either running in bash/WSL or updating `mobile/package.json`'s `test` script when mobile tests are run on Windows.
- **No Web DOM/Component Tests Yet**: `web/src/__tests__/` tests utilities, contracts, and API/realtime clients, not React DOM components.


## Phase 2A — Isolated MongoDB Auth, Catalog & TrainRun Verification

- **Suite:** `backend/src/__tests__/mongodb.phase2a.test.ts` (executed via `npm run test:mongo` against isolated `MongoMemoryReplSet`, zero Atlas writes)
- **Coverage:**
  - `MongoAuthRepository` + `AuthService` + `resolveClerkIdentityMongo` (registration, duplicate `409`, concurrent email race, login, invalid credentials `401`, JWT + role claims, guest users, expired OTP rejection, Clerk JIT with isolated test double)
  - `MongoCatalogRepository` + `CatalogService` (12 stations, 46 platforms, 8 directional schedules, invalid `MUM->MUM` rejection, seat inventory, class filtering, active vs expired `LOCKED` visibility)
  - `trainRunStore.mongo.ts` (6-way concurrent `ensureTrainRunMongo` deduplication, atomic `trainRunId` allocation, `LIVE`/`SANDBOX` isolation, date-specific run independence)
