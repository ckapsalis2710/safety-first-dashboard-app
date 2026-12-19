import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test, type TestContext } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import type { AlertDto } from '../../shared/alerts.js';
import { createApp, type AlertQueries } from '../app.ts';
import { createPostgresAlertQueries } from './alertQueries.ts';
import { createDatabase } from './connection.ts';
import { validateSeedTarget } from './seedDatabase.ts';
import { alerts, sites, workers } from './schema.ts';

const testUrl = () => {
  const url = validateSeedTarget();
  if (new URL(url).pathname !== '/safetyfirst_test') throw new Error('Integration test requires safetyfirst_test.');
  return url;
};

const startServer = async (t: TestContext, queries: AlertQueries) => {
  const server = createApp(queries).listen(0, '127.0.0.1');
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return `http://127.0.0.1:${address.port}`;
};

const getAlerts = async (baseUrl: string) => {
  const response = await fetch(`${baseUrl}/api/alerts`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return (await response.json() as { alerts: AlertDto[] }).alerts;
};

const acknowledge = (baseUrl: string, id: string) =>
  fetch(`${baseUrl}/api/alerts/${encodeURIComponent(id)}/acknowledge`, { method: 'PATCH' });

test('PostgreSQL worker Alerts API uses rollback-isolated records', async (t) => {
  const { db, pool } = createDatabase(testUrl());
  const rollback = new Error('Rollback HTTP test fixtures');
  try {
    await assert.rejects(db.transaction(async (tx) => {
      // Serialize fixture setup with other database tests, and preserve existing data.
      await tx.execute(sql`LOCK TABLE sites, workers, sources, alerts, incidents, sensor_readings, ppe_checks IN SHARE ROW EXCLUSIVE MODE`);
      const existing = await tx.execute(sql`SELECT 1 FROM (
        SELECT 1 FROM sites UNION ALL SELECT 1 FROM workers UNION ALL SELECT 1 FROM sources
        UNION ALL SELECT 1 FROM alerts UNION ALL SELECT 1 FROM incidents
        UNION ALL SELECT 1 FROM sensor_readings UNION ALL SELECT 1 FROM ppe_checks
      ) AS existing LIMIT 1`);
      assert.equal(existing.rows.length, 0, 'safetyfirst_test must have empty application tables');
      const [site] = await tx.insert(sites).values({ name: 'HTTP test site' }).returning();
      await tx.insert(workers).values({ id: 'W-test', siteId: site.id, name: 'Test worker', role: 'Operator' });
      const priorAcknowledgement = new Date('2026-07-14T08:30:00.123Z');
      const base = { siteId: site.id, workerId: 'W-test', type: 'fatigue' as const,
        severity: 'medium' as const, message: 'Supervisor review requested' };
      await tx.insert(alerts).values([
        { ...base, id: 'tie-b', occurredAt: new Date('2026-07-14T09:00:00Z') },
        { ...base, id: 'oldest', occurredAt: new Date('2026-07-14T08:00:00Z'), acknowledgedAt: priorAcknowledgement },
        { ...base, id: 'tie-a', occurredAt: new Date('2026-07-14T09:00:00Z') },
        { ...base, id: 'newest', occurredAt: new Date('2026-07-14T10:00:00.123Z') },
        { ...base, id: 'site-wide', workerId: null, occurredAt: new Date('2026-07-14T11:00:00Z') },
      ]);
      const url = await startServer(t, createPostgresAlertQueries(tx));
      const before = await getAlerts(url);

      await t.test('GET excludes workerless alerts and maps ordered DTOs', () => {
        assert.deepEqual(before.map((alert) => alert.id), ['newest', 'tie-a', 'tie-b', 'oldest']);
        assert.deepEqual(before[0], { id: 'newest', workerId: 'W-test', type: 'fatigue', severity: 'medium',
          message: base.message, timestamp: '2026-07-14T10:00:00.123Z', acknowledged: false });
        assert.equal(before[3].acknowledged, true);
      });

      await t.test('PATCH acknowledges exactly one record and GET reflects it', async () => {
        const [original] = await tx.select().from(alerts).where(eq(alerts.id, 'newest'));
        const response = await acknowledge(url, 'newest');
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await response.json(), { alert: { ...before[0], acknowledged: true } });
        const [updated] = await tx.select().from(alerts).where(eq(alerts.id, 'newest'));
        assert.ok(updated.acknowledgedAt instanceof Date);
        assert.deepEqual(updated, { ...original, acknowledgedAt: updated.acknowledgedAt });
        assert.deepEqual(await getAlerts(url), before.map((alert) =>
          alert.id === 'newest' ? { ...alert, acknowledged: true } : alert));
      });

      await t.test('repeated PATCH preserves first and preexisting acknowledgement timestamps', async () => {
        const [first] = await tx.select().from(alerts).where(eq(alerts.id, 'newest'));
        for (const id of ['newest', 'oldest']) {
          const response = await acknowledge(url, id);
          assert.equal(response.status, 200);
          const body = await response.json() as { alert: AlertDto };
          assert.equal(body.alert.acknowledged, true);
        }
        const [repeated] = await tx.select().from(alerts).where(eq(alerts.id, 'newest'));
        const [oldest] = await tx.select().from(alerts).where(eq(alerts.id, 'oldest'));
        assert.deepEqual(repeated.acknowledgedAt, first.acknowledgedAt);
        assert.deepEqual(oldest.acknowledgedAt, priorAcknowledgement);
      });

      for (const id of ['unknown', 'site-wide']) {
        await t.test(`PATCH returns 404 for ${id}`, async () => {
          const response = await acknowledge(url, id);
          assert.equal(response.status, 404);
          assert.deepEqual(await response.json(), { error: { code: 'ALERT_NOT_FOUND', message: 'Alert not found.' } });
        });
      }
      const [siteWide] = await tx.select().from(alerts).where(eq(alerts.id, 'site-wide'));
      assert.equal(siteWide.acknowledgedAt, null);
      throw rollback;
    }), (error) => error === rollback);
  } finally {
    await pool.end();
  }
});

test('database failures return JSON 500 responses while health remains available', async (t) => {
  const { db, pool } = createDatabase(testUrl());
  // A closed real pg pool makes both query paths reject without taking PostgreSQL down.
  await pool.end();
  const log = t.mock.method(console, 'error', () => {});
  const url = await startServer(t, createPostgresAlertQueries(db));
  for (const response of [await fetch(`${url}/api/alerts`), await acknowledge(url, 'any-alert')]) {
    assert.equal(response.status, 500);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
    });
  }
  assert.equal(log.mock.callCount(), 2);
  const health = await fetch(`${url}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok', service: 'safetyfirst-api' });
});
