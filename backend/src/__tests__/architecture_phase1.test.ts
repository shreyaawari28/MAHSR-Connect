import { computeBookingFareBreakdown, computeSegmentKm, CORRIDOR_CONSTANTS } from '@pravaha/contracts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { runMigrations } from '../db/migrate';
import { pool } from '../db/pool';
import { seedDatabase } from '../db/seed';

const EXPECTED_MODULES = [
  'communication',
  'corridor-catalog',
  'identity-access',
  'journey-lifecycle',
  'journey-orchestration',
  'journey-recovery',
  'journey-sharing',
  'railway-operations',
  'reservation-ticketing',
  'station-navigation',
  'virtual-railway-engine',
] as const;

const MODULES_ROOT = path.resolve(__dirname, '../modules');

function collectTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('Phase 1 — Backend Modularization & Shared Contracts', () => {
  const app = createApp();

  before(async () => {
    await runMigrations();
    await seedDatabase();
  });

  after(async () => {
    await pool.end();
  });

  it('organizes domain logic into the expected modular monolith directories with barrel exports', () => {
    for (const mod of EXPECTED_MODULES) {
      const modDir = path.join(MODULES_ROOT, mod);
      assert.ok(fs.existsSync(modDir), `Missing module directory: ${mod}`);
      assert.ok(fs.existsSync(path.join(modDir, 'index.ts')), `Missing barrel index.ts in module: ${mod}`);
    }
  });

  it('enforces acyclic module dependencies and barrel-only cross-module imports', () => {
    const graph = new Map<string, Set<string>>();
    for (const mod of EXPECTED_MODULES) {
      graph.set(mod, new Set<string>());
    }

    const importRegex = /from\s+['"]([^'"]+)['"]/g;

    for (const mod of EXPECTED_MODULES) {
      const modDir = path.join(MODULES_ROOT, mod);
      const tsFiles = collectTsFiles(modDir);

      for (const filePath of tsFiles) {
        const content = fs.readFileSync(filePath, 'utf8');
        let match: RegExpExecArray | null;
        while ((match = importRegex.exec(content)) !== null) {
          const specifier = match[1];
          if (!specifier.startsWith('.')) continue;

          const resolved = path.resolve(path.dirname(filePath), specifier);
          const relFromModules = path.relative(MODULES_ROOT, resolved).replace(/\\/g, '/');

          if (relFromModules.startsWith('..')) {
            continue; // Shared infrastructure (config, db, middleware, realtime)
          }

          const targetSegments = relFromModules.split('/');
          const targetModule = targetSegments[0];
          if (!targetModule || targetModule === mod) {
            continue;
          }

          assert.ok(
            (EXPECTED_MODULES as readonly string[]).includes(targetModule),
            `${mod}/${path.basename(filePath)} imports unknown module path: ${specifier}`
          );

          assert.ok(
            targetSegments.length === 1 || targetSegments[1] === 'index',
            `Cross-module import in ${mod}/${path.basename(filePath)} must target module barrel (${targetModule}), got: ${specifier}`
          );

          graph.get(mod)!.add(targetModule);
        }
      }
    }

    // DFS cycle check across module graph
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const visit = (node: string, stack: string[]) => {
      if (visiting.has(node)) {
        assert.fail(`Cyclic dependency detected across backend modules: ${[...stack, node].join(' -> ')}`);
      }
      if (visited.has(node)) return;
      visiting.add(node);
      for (const dep of graph.get(node) ?? []) {
        visit(dep, [...stack, node]);
      }
      visiting.delete(node);
      visited.add(node);
    };

    for (const mod of EXPECTED_MODULES) {
      visit(mod, []);
    }
  });

  it('keeps route controllers free of direct database pool or inline SQL calls', () => {
    for (const mod of EXPECTED_MODULES) {
      const modDir = path.join(MODULES_ROOT, mod);
      const routeFiles = collectTsFiles(modDir).filter((f) => f.endsWith('.routes.ts'));
      for (const routeFile of routeFiles) {
        const content = fs.readFileSync(routeFile, 'utf8');
        assert.equal(
          /db\/pool|\bquery\s*\(|\bwithTransaction\s*\(/.test(content),
          false,
          `Route controller ${mod}/${path.basename(routeFile)} must delegate persistence to a service/repository`
        );
      }
    }
  });

  it('computes authoritative corridor pricing and distance breakdown via @pravaha/contracts', () => {
    const fullKm = computeSegmentKm(0, CORRIDOR_CONSTANTS.totalDistanceKm);
    assert.equal(fullKm, CORRIDOR_CONSTANTS.totalDistanceKm);

    const breakdown = computeBookingFareBreakdown([5200, 5200]);

    assert.equal(breakdown.baseFareTotal, 10400);
    assert.equal(breakdown.convenienceFee, CORRIDOR_CONSTANTS.convenienceFeePerPaxInr * 2);
    assert.equal(breakdown.gstInr, Math.round(10400 * CORRIDOR_CONSTANTS.gstRate));
    assert.equal(
      breakdown.totalFareInr,
      breakdown.baseFareTotal + breakdown.gstInr + breakdown.convenienceFee
    );
  });

  it('hydrates multiple passenger bookings cleanly without N+1 per-booking query loops', async () => {
    const travelDate = new Date(
      Date.UTC(2029, 0, 1) + ((Math.floor(Date.now() / 1000) % 200) + 1) * 86400000
    )
      .toISOString()
      .slice(0, 10);
    const guestRes = await request(app).post('/api/auth/guest').send({ fullName: 'Batch Query User' });
    assert.equal(guestRes.status, 201);
    const guestToken = guestRes.body.token as string;

    const searchRes = await request(app)
      .get('/api/trains/search')
      .query({ from: 'MUM', to: 'SBR', date: travelDate, passengers: 1 });
    assert.equal(searchRes.status, 200);
    const scheduleId = searchRes.body.trains[0].scheduleId as number;

    const seatsRes = await request(app)
      .get(`/api/trains/${scheduleId}/seats`)
      .query({ date: travelDate })
      .set('Authorization', `Bearer ${guestToken}`);
    assert.equal(seatsRes.status, 200);

    const stdCoach = seatsRes.body.coaches.find((c: { coachClass: string }) => c.coachClass === 'STANDARD');
    const available = stdCoach.seats.filter((s: { status: string }) => s.status === 'AVAILABLE');
    assert.ok(available.length >= 2, 'Expected at least 2 available standard seats');

    for (let i = 0; i < 2; i++) {
      const seatId = available[i].id as number;
      const bookRes = await request(app)
        .post('/api/bookings')
        .set('Authorization', `Bearer ${guestToken}`)
        .send({
          scheduleId,
          originCode: 'MUM',
          destinationCode: 'SBR',
          travelDate,
          coachClass: 'STANDARD',
          passengers: [
            {
              fullName: `Batch Passenger ${i + 1}`,
              age: 26 + i,
              gender: 'OTHER',
              idType: 'AADHAAR',
              idLast4: `120${i}`,
              seatId,
            },
          ],
        });
      assert.equal(bookRes.status, 201);
    }

    let queryCount = 0;
    const origQuery = pool.query.bind(pool);
    (pool as { query: typeof pool.query }).query = ((...args: Parameters<typeof pool.query>) => {
      queryCount += 1;
      return origQuery(...args);
    }) as typeof pool.query;

    try {
      const listRes = await request(app)
        .get('/api/bookings')
        .set('Authorization', `Bearer ${guestToken}`);
      assert.equal(listRes.status, 200);
      assert.equal(listRes.body.bookings.length, 2);
      for (const b of listRes.body.bookings) {
        assert.equal(b.passengers.length, 1);
        assert.ok(b.ticket?.qrPayload);
      }
      // 1 hydrated SQL query (+ at most 1 simulation lookup per unique scheduleId), never N+1 per booking
      assert.ok(queryCount <= 3, `Expected bounded query count (<=3) for 2 bookings, observed ${queryCount}`);
    } finally {
      (pool as { query: typeof pool.query }).query = origQuery;
    }
  });
});
