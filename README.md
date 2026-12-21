# PRAVAHA — Mumbai–Ahmedabad High-Speed Rail Passenger & Operations Platform

**PRAVAHA** (`MAHSR-Connect`) is a unified, responsive **MERN** railway passenger management and real-time operations control platform modeling the 12-station, 508.2 km Mumbai (BKC) ↔ Sabarmati High-Speed Rail corridor.

Originally started with a separate React Native/Expo client, the standalone native mobile application was consolidated into a single responsive React web platform so both **Passengers** and **Railway Operations Administrators** operate through any desktop or mobile browser over a shared **Express.js + Socket.IO + MongoDB Atlas** backend.

---

## Key Features

### Passenger Portal (`/passenger/*`)
- **Authentication & Guest Access:** Email/password registration, login, instant guest session, and role-isolated session persistence.
- **Train Search & Planning:** Directional corridor search across 12 stations and 8 schedules with segment-level availability and class fares (`STANDARD`, `EXECUTIVE`, `BUSINESS`).
- **Interactive Coach & Seat Selection:** Visual coach seat maps, server-authoritative segment availability, and 5-minute atomic seat locks with live countdown.
- **Booking Confirmation & Idempotency:** Multi-passenger booking creation with `Idempotency-Key` protection and demonstration payment confirmation.
- **Digital QR Ticket Wallet:** High-contrast ticket cards rendering backend-signed `MAHSR1.*` HMAC-SHA256 QR codes (`qrcode`), PNG download, print view, booking cancellation, and shareable live tracking links (`/track/:token`).
- **Live Journey Tracking & Alerts:** Real-time progress, speed, station transitions, platform/gate updates, in-app notifications, and language/accessibility preferences.

### Operations Control Portal (`/overview`, `/trains`, `/scanner`, `/simulator`, etc.)
- **Operations Overview & Fleet Registry:** Live KPIs, train schedules, and passenger/booking registry with search and filtering.
- **3D Corridor Digital Twin & Live Map:** Interactive MapLibre GL + Three.js corridor visualization and real-time fleet tracking.
- **3-Method QR Gate Scanner (`/scanner`):**
  1. **Live Camera:** `BarcodeDetector` + `jsQR` + `@zxing/browser` multi-tier webcam/rear-camera scanning.
  2. **QR Image Upload:** Local browser decoding of downloaded PNG/JPG/WebP QR ticket images.
  3. **Manual Entry:** Direct signed `MAHSR1.*` payload or booking reference lookup.
- **Platform Dispatch & Train Simulation:** Platform assignments, headway conflict checks, `LIVE`/`SANDBOX` isolated simulation clocks, delays, and announcements.

---

## Technology Stack

- **Database:** MongoDB Atlas / MongoDB Replica Set + **Mongoose 9** (`withMongoTransaction` ACID transactions, partial unique indexes, TTL lock cleanup)
- **Backend:** Node.js (`>=22.13.0` / `24.12.0` via `.nvmrc`), Express 4, TypeScript, Socket.IO, Zod
- **Frontend:** React 19, Vite 6, React Router 7, TanStack Query, MapLibre GL, Three.js, Recharts, `qrcode`, `jsqr`, `@zxing/browser`
- **Shared Contracts:** `@pravaha/contracts` (`packages/contracts`)

---

## Architecture Overview

```mermaid
flowchart LR
  Browser["Browser (Passenger Portal / Operations Portal / /track/:token)"]
  Web["web/ (React 19 + Vite 6 + MapLibre + Three.js)"]
  API["backend/ (Express 4 + Socket.IO + Mongoose 9)"]
  Contracts["packages/contracts (@pravaha/contracts)"]
  Mongo[("MongoDB Atlas (PRAVAHA)\n24 Collections + Replica Set ACID")]

  Browser --> Web
  Web -- "REST + Socket.IO (mahsr:event)" --> API
  Web --- Contracts
  API --- Contracts
  API --> Mongo
```

### Segment-Level Seat Allocation
Journeys from stop `A` to stop `B` occupy half-open segments `[A, B)` in `seatAllocations`, enforced by a unique compound index on `{ trainRunId, seatId, segmentIndex }`. Overlapping bookings fail deterministically (`11000` → HTTP `409 Conflict`), disjoint legs on the same seat succeed, and temporary `LOCKED` holds are explicitly reclaimed on expiration inside transactions alongside partial TTL cleanup.

---

## Repository Structure

```text
MAHSR-Connect/
├── backend/              # Express API, Mongoose models, outbox, simulator, tests
├── web/                  # Unified React 19 web app (Landing + Passenger + Operations)
├── packages/contracts/   # Shared Zod schemas, DTOs, enums, pricing, geo math
├── docs/                 # Architecture.md, Migration.md, Testing.md, Code0-Activities.md
└── package.json          # Monorepo scripts
```

---

## Prerequisites & Setup

- **Node.js:** `24.12.0` (see `.nvmrc`) or `>=22.13.0 <23`
- **MongoDB:** MongoDB Atlas cluster or local MongoDB Replica Set

### 1. Install Dependencies
```bash
npm install
npm --prefix packages/contracts install
npm --prefix backend install
npm --prefix web install
```

### 2. Configure Environment
Copy `.env.example` / `backend/.env.example` to `backend/.env` and configure:
- `MONGODB_URI` — MongoDB Atlas or local replica set connection string
- `MONGODB_DB_NAME` — `PRAVAHA`
- `JWT_SECRET` — Strong signing secret (`>=32` chars)
- `QR_SIGNING_SECRET` — Strong HMAC secret for `MAHSR1.*` tickets

### 3. Deploy Indexes & Seed Database
```bash
npm run db:mongo:indexes
npm run db:mongo:seed:demo
```

### 4. Start Backend & Web Application
```bash
# Terminal 1 — Backend API (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Unified Web App (http://localhost:5173)
npm run dev:web
```

- **Landing & Portal Entry:** `http://localhost:5173/`
- **Passenger Portal:** `http://localhost:5173/passenger`
- **Operations Portal:** `http://localhost:5173/login` (`/overview`, `/scanner`, `/simulator`, etc.)
- **Backend Health:** `http://localhost:4000/health`

---

## Testing & Validation

```bash
npm run typecheck        # Typechecks contracts, backend, and web
npm run build            # Builds contracts, backend, and web production bundle
npm run test:mongo       # Isolated MongoMemoryReplSet unit, model, concurrency & E2E tests
npm run test:web         # Web client regression tests
```

---

## AI Development Log (Code0)
AI-assisted architecture reviews and verification records are documented in [docs/Code0-Activities.md](docs/Code0-Activities.md) alongside [docs/Architecture.md](docs/Architecture.md), [docs/Migration.md](docs/Migration.md), and [docs/Testing.md](docs/Testing.md).

## Known Limitations
- Legacy PostgreSQL helper files (`backend/src/db/pool.ts`, `migrations/*.sql`) remain archived on disk for reference, while runtime startup (`backend/src/server.ts`) and all active routes operate on MongoDB Atlas (`PRAVAHA`).
- Native mobile push notifications (FCM) and native device features from the discontinued React Native app were replaced by in-app Socket.IO notifications and browser APIs.
