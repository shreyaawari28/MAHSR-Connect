# PRAVAHA (`MAHSR Connect`) — Current Project Status

> **Last Updated:** 2026-12-18  
> **Scope:** Inventory of all implemented modules, screens, pages, database migrations, real-time infrastructure, tests, and deployment targets currently present in the repository.

---

## 1. Executive Summary

PRAVAHA is an integrated passenger companion, railway operations control centre, and real-time 3D digital twin for the 12-station, 508.2 km Mumbai (BKC) ↔ Sabarmati High-Speed Rail (MAHSR) corridor (`MUM` → `SBR`).

The monorepo is structured into four workspaces:
1. **`packages/contracts` (`@pravaha/contracts`)** — Dual CJS/ESM shared TypeScript schemas, DTOs, enums, fare/tax calculators, and 3D corridor geospatial math.
2. **`backend/`** — Modular monolith (Node.js, Express, PostgreSQL, Socket.IO, FCM) with 11 domain modules, 12 ordered SQL migrations, transactional outbox eventing, and a Virtual Railway Engine.
3. **`web/`** — Operations Control Centre (React 19, Vite 6, MapLibre GL JS, Three.js) with 17 lazy-loaded pages, a WebGL 3D Digital Twin, and a 3-tier gate QR scanner.
4. **`mobile/`** — Android Passenger App (React Native 0.88, Expo 58, MapLibre Native, Notifee, FCM) with 13 screens, 4-language i18n (`EN`, `HI`, `GU`, `MR`), BKC terminal indoor wayfinding, and an offline ticket wallet.

---

## 2. Shared Contracts (`packages/contracts`)

Built via `packages/contracts/scripts/build.mjs` into both CommonJS (`dist/cjs`) and ES Modules (`dist/esm`):
- **Validation (`src/schemas.ts`)**: Shared Zod schemas for auth, bookings, seat locks, gate scans, platform assignments, announcements, simulation clock controls, and station navigation.
- **Domain DTOs & Enums (`src/dtos.ts`, `src/enums.ts`, `src/events.ts`)**: Unified booking/journey lifecycle states, train run snapshots, simulation clock DTOs, and Socket.IO event payloads.
- **Corridor & Geospatial Engine (`src/corridor.ts`, `src/geospatial.ts`)**: 12 verified MAHSR station coordinates, inter-station distances (`508.2 km`), elevation/viaduct/tunnel builders, and shared route interpolation (`evaluateRoutePositionAtGeoPoint`) used by both Web and Mobile.
- **Pricing (`src/pricing.ts`)**: Shared fare and tax engine (`₹45` convenience fee + `5%` GST).

---

## 3. Backend (`backend/`)

### 3.1 Core Infrastructure & Security
- **Startup Lifecycle (`src/server.ts`)**: Production secret enforcement (`assertSecureProductionConfig` for `JWT_SECRET` / `QR_SIGNING_SECRET` ≥ 32 chars and non-localhost `DATABASE_URL`), DB connectivity check (`verifyDatabaseConnection`), ordered migrations (`001`–`012`), and idempotent seeding (`seedDatabase`).
- **Database Pool (`src/db/pool.ts`)**: `pg` pool with automatic TLS detection (`resolvePgSslConfig`) for Railway (`.rlwy.net`), Neon, Supabase, and plaintext local/internal links.
- **Middleware (`src/middleware/`)**: Dual JWT/Clerk verification (`auth.ts`, `clerkVerifier.ts`), IP rate limiters (`rateLimit.ts`), Zod param validation (`validateParams.ts`), and centralized error handling (`errorHandler.ts`).
- **API Docs (`src/routes/docs.ts`)**: Interactive API documentation served at `/api/docs`.

### 3.2 Domain Modules (`src/modules/`) — 11 Implemented
| Module | Implemented Capabilities |
|---|---|
| `identity-access` | Email/password (`bcryptjs`), Guest HS256 JWTs, Email OTP (`resend`/`brevo`/`smtp`), Phone OTP (`Twilio`/`MSG91`), Clerk, Firebase & Google Sign-In identity bridging. |
| `corridor-catalog` | Station catalog, corridor GeoJSON, train schedules, and parallelized segment-level seat availability queries. |
| `reservation-ticketing` | Row-locked 5-minute segment locks (`seat_lock_segments`), idempotent bookings (`FOR UPDATE`), `MAHSR1.*` HMAC-SHA256 QR payload generation/verification, and cancellations. |
| `railway-operations` | Role-gated (`OPERATIONS_ADMIN`) dispatch, gate QR validation, platform assignments, targeted announcements, operational KPIs, and audit logs. |
| `virtual-railway-engine` | Centralized `simulation_clock` (`LIVE` & `SANDBOX`), date-isolated `train_runs`, kinematics tick progression (`geoKinematics.ts`), and speed/pause/reset controls. |
| `journey-lifecycle` | Passenger journey state machine (`BOOKED` → `BOARDING` → `ONBOARD` → `ARRIVED` / `MISSED`) synced with train runs. |
| `journey-orchestration` | Proactive travel readiness cards (`readinessCalculator.ts`), rule engine (`ruleEngine.ts`), departure countdown context, and station transition prompts. |
| `journey-recovery` | Automated disruption detection and ranked alternate train rebooking offers (`recoveryRanker.ts`). |
| `station-navigation` | Concourse and step-free/wheelchair shortest-path routing (`routingEngine.ts`, `station_navigation_edges`) and BKC terminal waypoint graph (`stationGraphSeeder.ts`). |
| `communication` | Notification inbox persistence, FCM push token lifecycle (`fcmPush.service.ts`), and background `scheduledNotificationsService` for pre-departure reminders. |
| `journey-sharing` | Expiring SHA-256 token links exposing PII-stripped live train progress via `/api/share/:token`. |

### 3.3 Real-Time & Provider Abstraction
- **Transactional Outbox (`src/realtime/outbox.ts`)**: Atomic `enqueueOutboxEvent` inside DB transactions, PostgreSQL `LISTEN/NOTIFY` (`domain_outbox_channel`) + `FOR UPDATE SKIP LOCKED` polling with bounded exponential backoff.
- **Socket.IO Gateway (`src/realtime/socketServer.ts`)**: Authenticated handshake (Clerk or HS256 JWT), `perMessageDeflate`, claim-derived room isolation (`user:{id}`, `operations`, `clock:LIVE`, `clock:SANDBOX`, `schedule:{id}`, `run:{id}`), monotonic `eventSeq`, and `/api/realtime/events?afterSeq=...` catch-up replay.
- **Railway Provider (`src/providers/railway/`)**: `IRailwayDataProvider` interface backed by `virtualRailwayProvider.ts` (with `liveFeedProvider.stub.ts` ready for live telemetry).

### 3.4 Database Migrations (`src/db/migrations/`) — 12 Migrations
- `001_initial_schema.sql`: Users, stations, schedules, bookings, overlapping segment uniqueness constraints, audit logs.
- `002`–`003`: Targeted announcements and phone OTP verification.
- `004`–`005`: `train_runs`, `simulation_clock`, `domain_outbox_events`, `station_navigation_edges`, journey lifecycle, orchestration & recovery tables.
- `006`–`007`: Email OTP, Google Auth, and Clerk identity columns.
- `008`, `009`, `012`: Native FCM device tokens, persistent scheduled notification queue, and schema reconciliation.
- `010`–`011`: Performance and real-time simulation indexes.

---

## 4. Web Operations Control Centre (`web/`)

- **Framework & Build**: React 19, TypeScript 5.7, Vite 6.1, React Router 7.2, TanStack React Query 5.66, Recharts 2.15, Socket.IO Client 4.8.
- **Bundle & Routing**: All 17 route pages are lazy-loaded (`React.lazy` + `Suspense`) with Rollup `manualChunks` (`vendor-three`, `vendor-maplibre`, `vendor-charts`, `vendor-qr`, `vendor-react`, `vendor-app`) and Vercel SPA rewrite (`web/vercel.json`).
- **3D Digital Twin (`CorridorGeoMap.tsx`, `DigitalTwinThreeLayer.ts`)**: MapLibre GL JS dark vector basemap with extruded 3D buildings, optional Terrarium DEM terrain, and a custom Three.js WebGL layer rendering double-track steel rails, sleepers, viaduct piers, tunnel portals, and curve-aligned bullet trains.
- **Gate QR Scanner (`QrScannerPage.tsx`)**: 3-tier decoding pipeline — `BarcodeDetector` fast path (`90ms`), native 1:1 center-reticle crop for `jsQR`, and `800px` `@zxing/browser` fallback + manual paste.
- **17 Implemented Pages (`web/src/pages/`)**:
  - Public / Auth: `LandingPage`, `LoginPage`, `PublicTrackPage`, `NotFoundPage`
  - Operations: `OverviewPage`, `LiveOperationsMonitorPage`, `LiveTrackingPage`, `TrainsPage`, `TrainDetailPage`, `PlatformsPage`, `BookingsPage`, `QrScannerPage`, `AnnouncementsPage`, `SimulatorPage`, `OperationsReportsPage`, `EventsAuditPage`, `SettingsPage`

---

## 5. Mobile Passenger App (`mobile/`)

- **Framework & Build**: React Native `0.88.1` (New Architecture + Hermes), Expo SDK `~58.1.1`, React Navigation 7, Reanimated 4.7, `com.mahsrconnect.passenger` (`versionName: "1.0.2"`, `versionCode: 4`, `arm64-v8a` release APK).
- **Auth & Security**: Multi-provider sign-in (`@clerk/expo`, Google Sign-In, Firebase Phone Auth, Guest JWT), `expo-secure-store` persistence, `usesCleartextTraffic: false`, and release guard in `src/config/api.ts` blocking `localhost` / `10.0.2.2`.
- **3D Map & Indoor Navigation**:
  - `LiveJourneyGeoMap.tsx`: `@maplibre/maplibre-react-native` 3D corridor view with 6 camera modes.
  - `BkcTerminalMasterMap.tsx` & `offlineStationRouter.ts`: Interactive BKC terminal master-plan wayfinding with an 8-step checkpoint sequence (Entrance → Security → QR → Lounge → Gate → Platform → Coach → Seat) and step-free/wheelchair routing.
- **Push Notifications & Offline Wallet**:
  - `@react-native-firebase/messaging` + `@notifee/react-native` for background/closed-app system tray notifications and deep linking (`notificationDeepLink.ts`).
  - User-isolated `offlineStore.ts` caching active QR tickets (`QrCodeMatrix.tsx`) and station graphs.
- **Localization (`src/i18n/`)**: Full translations for English (`en`), Hindi (`hi`), Gujarati (`gu`), and Marathi (`mr`).
- **13 Implemented Screens (`mobile/src/screens/`)**:
  `SplashOnboardingScreen`, `HomePlannerScreen` (with active journey companion), `TrainSearchResultsScreen`, `TrainDetailsScreen`, `CoachSeatSelectionScreen`, `BookingConfirmationScreen`, `MyTicketsScreen`, `QrTicketScreen`, `PlatformBoardingScreen`, `StationNavigationScreen`, `LiveJourneyScreen`, `NotificationCentreScreen`, `ProfileSettingsScreen`.

---

## 6. Automated Test Suites Present in Repo

- **Backend (`backend/src/__tests__/`)** — 17 test files covering API contracts, Phase 0 security, Phase 1–3 architecture/infrastructure, OTP, Clerk/Firebase/Google auth, operations, station navigation, journey orchestration, journey recovery, smart notifications, native push/scheduling, journey sharing, clock/movement bugfixes, and geo realtime sync.
- **Web (`web/src/__tests__/`)** — 3 test files covering contracts/clients, live geo sync, and operations clock regression.
- **Mobile (`mobile/src/__tests__/`)** — 9 test files covering active journey plan, auth/splash, BKC master-plan wayfinding, contracts/clients, live geo sync, localization, notifications, offline experience, and runtime bugfixes.

---

## 7. Recent Git Milestones

- `633eb1d` — Expanded `README.md` with complete system and technology architecture
- `0e99965` / `dd4e8b6` — Optimized Web QR scanner (1:1 reticle crop), 3D maps, and realtime sync
- `35fd35a` — Fixed mobile welcome screen layout, production API/WS config, and push schema alignment
- `ac1c5a9` / `eb768bc` / `b766078` — Added Vercel SPA rewrite, auto-build for `@pravaha/contracts`, Railway SSL detection, and production DB verification
- `faa23da` — Finalized PRAVAHA deployment release
- `67a971a` — Added active journey companion on Plan tab and interactive BKC master-plan Station Navigation

---

## 8. Known Limitations & Prototype Scope

- **Simulated Telemetry**: Schedules, fares, payments, and train kinematics are driven by the PostgreSQL-backed Virtual Railway Engine (`IRailwayDataProvider`), not a live NHSRCL feed.
- **Corridor Geometry & Tiles**: Uses `STATION_SEQUENCE_APPROXIMATE` interpolation between the 12 verified station coordinates; 3D basemaps/terrain rely on OpenFreeMap/Terrarium endpoints with built-in dark offline fallback styling.
- **Android OS Background Policy**: FCM delivers pushes when backgrounded or swiped from recents, but manually force-stopping the app pauses receivers until reopened.
