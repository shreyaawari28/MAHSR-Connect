# PRAVAHA — System Architecture & MERN Target Design

> **Phase 1B Architecture Document (Accepted Target Design)** — Prepared for adapting PRAVAHA (`MAHSR-Connect`) to a MongoDB + Mongoose 9 backend serving **both** the retained **React Native + Expo Passenger Mobile App (`mobile/`)** and the **React.js Operations Control Website (`web/`)** over a unified **Express.js + Socket.IO + TypeScript** backend.

---

## 1. Current Architecture (Baseline)

PRAVAHA is a multi-client TypeScript monorepo modeling the **12-station, 508.2 km Mumbai (BKC) ↔ Sabarmati High-Speed Rail (MAHSR)** corridor:

```text
+-----------------------------------------------------------------------+
|                        Client Applications                            |
|                                                                       |
|  mobile/ (React Native 0.88 + Expo 58)   web/ (React 19 + Vite 6)     |
|  - Passenger Companion App (13 screens)  - Operations Control Portal  |
|  - Auth, Train Search, Seat Picker       - 17 Lazy-Loaded Pages       |
|  - QR Ticket Wallet, BKC Terminal Map    - 3D Digital Twin (MapLibre  |
|  - Live Journey 3D Map, Recovery,          GL JS + Three.js)          |
|    Notifications (FCM/Notifee), Offline  - 3-Tier Webcam QR Scanner   |
|  - 4-Language i18n (EN/HI/GU/MR)         - Public Share Tracker       |
+--------------------+---------------------------------+----------------+
                     | HTTPS REST + Socket.IO          |
                     v                                 v
+-----------------------------------------------------------------------+
|              packages/contracts (@pravaha/contracts)                  |
|  Dual CJS/ESM: Zod Schemas, DTOs, Enums, Pricing, 3D Geo Math         |
+-----------------------------------------------------------------------+
                     |
                     v
+-----------------------------------------------------------------------+
|       backend/ (Node.js + Express 4 + Socket.IO Modular API)          |
|  - 11 Domain Modules (identity, catalog, reservation, ops, sim,       |
|    lifecycle, orchestration, recovery, navigation, comm, sharing)     |
|  - Transactional Outbox + PG LISTEN/NOTIFY + Scheduled FCM Worker     |
+-----------------------------------------------------------------------+
                     |
                     v
+-----------------------------------------------------------------------+
|          PostgreSQL (12 SQL Migrations, 29 Tables, Raw pg)            |
+-----------------------------------------------------------------------+
```

### Key Scope Boundary
- **`mobile/` (Passenger Companion)**: Retains all 13 passenger screens, offline wallet, BKC terminal wayfinding, localization (`EN`, `HI`, `GU`, `MR`), MapLibre Native live tracking, and native push notifications.
- **`web/` (Operations Control + Public Share)**: Retains all 17 operations and public tracking routes (`/track/:token`). **Passenger booking/ticketing workflows are NOT duplicated onto `web/`**; both clients share the same Express.js API and database.

---

## 2. Proposed MERN Architecture (Target)

The target architecture replaces PostgreSQL (`pg`) with **MongoDB + Mongoose** while preserving **100% of existing REST and Socket.IO API contracts** for both `mobile/` and `web/`:

```text
+-----------------------------------------------------------------------+
|  mobile/ (React Native + Expo)          web/ (React 19 + Vite)        |
|  Passenger Companion App                Operations Control & /track   |
|  (UI & UX Preserved Intact)             (UI & UX Preserved Intact)    |
+--------------------+---------------------------------+----------------+
                     | HTTPS REST + Socket.IO (JWT)    |
                     v                                 v
+-----------------------------------------------------------------------+
|              Shared Contracts (packages/contracts/)                   |
|  Zod Schemas | DTOs | Domain Enums | Fare/GST Math | Corridor Geo     |
+-----------------------------------+-----------------------------------+
                                    |
                                    v
+-----------------------------------------------------------------------+
|          Backend API & Realtime Engine (backend/src/)                 |
|                                                                       |
|  routes/       -> Express Routers + Zod validation + RBAC middleware  |
|  controllers/  -> Thin HTTP request/response handlers                 |
|  services/     -> Pure domain & business logic (driver-agnostic)      |
|  repositories/ -> Mongoose queries & ACID transaction boundaries      |
|  models/       -> Mongoose schemas, validation & compound/TTL indexes |
|  realtime/     -> Socket.IO gateway, room isolation & event bus       |
|  middleware/   -> Dual JWT/Clerk auth, RBAC, rate-limit, errorHandler |
+-----------------------------------+-----------------------------------+
                                    | Mongoose ODM (Replica Set ACID)
                                    v
+-----------------------------------------------------------------------+
|                   MongoDB / MongoDB Atlas Cluster                     |
|  Core: users | stations | trains | schedules | trainRuns | bookings | |
|        seatAllocations | counters | simulationClocks | boardingRecords |
|        | journeyStateHistory | domainOutboxEvents                       |
|  Supporting: processedDomainEvents | notifications | devicePushTokens |
|    scheduledNotifications | pushDeliveryLogs | operationalAnnouncements | |
|    simulationEvents | stationNavigationGraphs |                       |
|    journeyRecommendations | journeyRecoveryOffers | journeyShareLinks |
|    | otpChallenges                                                    |
+-----------------------------------------------------------------------+
```

---

## 3. Module Responsibilities

### 3.1 Backend Layer Separation (`backend/src/`)
1. **Routes & Controllers**: Parse request payloads/queries via `@pravaha/contracts/schemas`, enforce `requireAuth` / `requireOperations` RBAC, delegate to services, and return unchanged JSON DTOs.
2. **Services**: Implement business invariants (segment overlap rules, journey FSM transitions, `MAHSR1.*` HMAC-SHA256 QR signing/verification, 25-min platform headway checks, train kinematics, readiness scoring, recovery ranking).
3. **Repositories**: Encapsulate all Mongoose reads/writes, `.lean()` projections, and `mongoose.startSession()` + `session.withTransaction()` scopes.
4. **Models**: Define Mongoose schemas, field constraints, enum validation, and unique/TTL indexes.

### 3.2 Domain Modules (All 11 Retained for Mobile + Web Parity)
| Module | Primary Client(s) | Responsibility |
|---|---|---|
| `identity-access` | Mobile & Web | Email/password (`bcryptjs`), Guest JWT, Email/Phone OTP, Clerk/Google/Firebase identity bridging, profile & language/accessibility preferences. |
| `corridor-catalog` | Mobile & Web | 12 MAHSR stations, corridor GeoJSON, directional schedule search, segment-level class availability and seat maps. |
| `reservation-ticketing` | Mobile & Web | Transactional 5-min segment seat locking, idempotent booking creation, `MAHSR1.*` QR issuance/validation, cancellation, recovery swap execution. |
| `railway-operations` | Web | Operations overview KPIs, platform assignment with headway conflict checks, gate QR boarding scan, targeted announcements, bookings registry, analytics. |
| `virtual-railway-engine` | Web (controls) & Mobile (read) | Centralized `simulationClocks` (`LIVE`/`SANDBOX`), `trainRuns` + embedded `stops[]`, sinusoidal speed & coordinate kinematics (`geoKinematics.ts`), delay propagation. |
| `journey-lifecycle` | Mobile & Web | Authoritative booking FSM (`BOOKED` → `AT_STATION` → `BOARDING` → `ONBOARD` → `ARRIVING` → `COMPLETED` / `CANCELLED`) + audit history. |
| `journey-orchestration` | Mobile | Readiness buffer calculation, rule engine recommendations, checkpoint updates (`POST /api/bookings/:id/checkpoint`), acknowledgements. |
| `journey-recovery` | Mobile | Disruption detection, candidate run ranking, self-service rebooking swaps and staff assistance requests. |
| `station-navigation` | Mobile & Web (edge toggle) | Multi-level Dijkstra shortest path with step-free/wheelchair/edge-closure support. |
| `communication` | Mobile & Web | Notification inbox persistence, read/unread state, FCM device token lifecycle, scheduled pre-departure reminders, real-time Socket.IO alerts. |
| `journey-sharing` | Mobile (create/revoke) & Web (`/track/:token`) | Expiring SHA-256 token links returning PII-free live train telemetry. |

---

## 4. Data Flow (Mobile ↔ Express/MongoDB ↔ Web)

### 4.1 Segment-Locked Booking & QR Issuance (Mobile → Backend → Mobile)
1. Mobile passenger searches directional trains (`GET /api/trains/search`) and fetches segment-aware seat layout (`GET /api/trains/:scheduleId/seats?from=&to=&date=`).
2. Mobile locks selected seats (`POST /api/bookings/lock-seats`); backend runs a Mongoose transaction deleting expired `LOCKED` entries and inserting `seatAllocations` docs per `(trainRunId, seatKey, segmentIndex)` with a 5-min TTL.
3. Mobile confirms booking (`POST /api/bookings` with `Idempotency-Key`); backend verifies lock/conflicts, inserts/upgrades `seatAllocations` to `BOOKED`, creates `bookings` document with embedded `passengers[]` and HMAC-SHA256 `MAHSR1.*` `ticket`, creates confirmation `notifications` + `scheduledNotifications`, and emits `BOOKING_CREATED` / `NOTIFICATION_CREATED` post-commit via Socket.IO (+ FCM push when configured).

### 4.2 Gate QR Boarding & Live Journey Synchronization (Web ↔ Backend ↔ Mobile)
1. Web operator scans mobile passenger's QR code on `QrScannerPage` → `POST /api/operations/gate/scan`.
2. Backend verifies HMAC signature (`crypto.timingSafeEqual`), validates train, station, duplicate scan guard, and stop boarding window.
3. Inside a Mongoose transaction, backend transitions `bookings.journeyState` → `ONBOARD`, records `boardingRecords[]`, marks `ticket.validatedAt`, logs `simulationEvents`, and creates a passenger notification.
4. Post-commit Socket.IO broadcasts `PASSENGER_BOARDED` to `operations` and `user:{userId}`, updating Web Operations and automatically activating Mobile `LiveJourneyScreen`.

### 4.3 Train Simulation & Public Share Telemetry
1. `trainSimulator` ticks every `SIMULATOR_TICK_MS` (`2000ms`), updating `simulationClocks` and `trainRuns` + `stops[]`.
2. Socket.IO pushes `TRAIN_POSITION_UPDATED` and milestone events to `operations`, `schedule:{id}`, and `run:{id}` rooms so Web `CorridorGeoMap` (3D Digital Twin) and Mobile `LiveJourneyGeoMap` stay synchronized using shared `@pravaha/contracts` math.
3. Public viewers on Web `/track/:token` poll `GET /api/share/:token`, receiving PII-stripped train telemetry from `journeyShareLinks` + `trainRuns`.

---

## 5. Architecture Decisions

| Decision | Choice | Rationale |
|---|---|---|
| **Dual-Client Unified Backend** | **Retain `mobile/` (Passenger) + `web/` (Ops) sharing Express + MongoDB** | Eliminates duplicate passenger web UI work, preserves every existing mobile & web screen intact, and demonstrates cross-platform MERN + Mobile architecture over a single API. |
| **Database & ODM** | **MongoDB Replica Set + Mongoose 9** | Provides document flexibility for station/schedule/booking aggregates while supporting multi-document ACID transactions (`session.withTransaction()`) for concurrent bookings and recovery swaps. |
| **Segment Concurrency** | **Dedicated `seatAllocations` Collection** | Models `(trainRunId, seatId, segmentIndex)` (`[fromSeq, toSeq)`) with a compound unique index so overlapping segments fail deterministically with duplicate key `11000` -> HTTP `409 Conflict`, disjoint segments succeed, and TTL applies only where `kind: 'LOCKED'`. |
| **Separate Trains & Schedules** | **`trains` + `schedules` Collections** | Separates physical train fleet & embedded coach/seat inventory (`Train`) from route/timing/stop/fare templates (`Schedule`), keeping operational runs (`TrainRun`) independently isolated by `(scheduleId, runDate, runMode)`. |
| **Explicit Expiry + TTL Cleanup** | **In-Transaction Expiry Enforcement** | MongoDB TTL indexes clean up expired `LOCKED` holds, OTP challenges, and share links asynchronously (~60s sweep), while business logic explicitly enforces `expiresAt > now` inside ACID transactions. |
| **Optional Identity Uniqueness** | **Partial Unique Indexes** | Uses `$type: 'string'` / `$exists` partial unique indexes on `emailNormalized`, `phoneNormalized`, `googleSub`, `clerkUserId`, `ticket.ticketCode`, and `(userId, idempotencyKey)` instead of indexing `null` values. |
| **Audit & Boarding Separation** | **Referenced `boardingRecords` & `journeyStateHistory`** | Keeps `Booking` documents bounded by storing immutable audit transitions and gate boarding records in referenced collections rather than growing arrays. |
| **Index & Sequence Governance** | **Explicit `ensureIndexes` + `Counter` Collection** | Deploys indexes explicitly via CLI script (avoiding destructive startup `syncIndexes()`) and generates non-colliding numeric domain IDs via atomic `$inc` counters. |
| **API Contract Preservation** | **Explicit DTO Mapping** | Keeps numeric domain IDs (`stationId`, `trainId`, `scheduleId`, `seatId`, `trainRunId`) and UUID strings mapped explicitly in DTOs while never exposing internal MongoDB `_id`/`__v` metadata. |
| **Eventing & Reliability** | **Durable `domainOutboxEvents` + `processedDomainEvents`** | Replaces PostgreSQL `LISTEN/NOTIFY` + `SAVEPOINT` mechanics with a durable transactional outbox, consumer deduplication (`ProcessedDomainEvent`), and retry-safe `registerMongoPostCommitHook` dispatch while preserving `eventSeq` replay (`/api/realtime/events`). |
