import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { createDatabase } from './connection.ts';
import { generateDemoData } from './demoData.ts';
import { seedDatabase, validateSeedTarget } from './seedDatabase.ts';

test('generation is deterministic and seeds change generated measurements', () => {
  assert.deepEqual(generateDemoData(), generateDemoData());
  assert.notDeepEqual(generateDemoData(1).sensorReadings, generateDemoData(2).sensorReadings);
  assert.throws(() => generateDemoData(-1));
  assert.throws(() => generateDemoData(1, 'invalid'));
});

test('demo counts, relationships, observations and historical attribution are coherent', () => {
  const data = generateDemoData();
  assert.deepEqual([data.sites.length, data.workers.length, data.sources.length, data.alerts.length, data.incidents.length],
    [3, 15, 19, 150, 24]);
  const sites = new Set(data.sites.map((site) => site.id));
  const workers = new Map(data.workers.map((worker) => [worker.id, worker]));
  const sources = new Map(data.sources.map((source) => [source.id, source]));
  for (const rows of Object.values(data)) {
    assert.equal(new Set(rows.map((row: { id?: string }) => row.id)).size, rows.length);
  }
  for (const worker of data.workers) assert.ok(sites.has(worker.siteId));
  const assigned = new Set();
  for (const source of data.sources) {
    assert.ok(sites.has(source.siteId));
    if (source.workerId) {
      assert.equal(source.kind, 'wearable');
      assert.equal(workers.get(source.workerId)?.siteId, source.siteId);
      assert.ok(!assigned.has(source.workerId));
      assigned.add(source.workerId);
    }
  }
  assert.equal(assigned.size, 15);
  assert.equal(data.alerts.filter((alert) => !alert.acknowledgedAt).length, 6);
  assert.equal(new Set(data.alerts.map((alert) => alert.type)).size, 6);
  assert.equal(new Set(data.alerts.map((alert) => alert.severity)).size, 4);
  for (const alert of data.alerts) {
    assert.ok(sites.has(alert.siteId));
    if (alert.workerId) assert.ok(workers.has(alert.workerId));
    if (alert.sourceId) {
      const source = sources.get(alert.sourceId)!;
      assert.equal(source.siteId, alert.siteId);
      if (source.workerId) assert.equal(source.workerId, alert.workerId);
      assert.ok(alert.occurredAt <= source.lastSeenAt!);
    }
    if (alert.acknowledgedAt) assert.ok(alert.acknowledgedAt >= alert.occurredAt);
  }
  assert.ok(data.alerts.some((alert) => alert.workerId && alert.siteId !== workers.get(alert.workerId)?.siteId));
  assert.ok(data.incidents.some((incident) => incident.siteId !== workers.get(incident.workerId!)?.siteId));
  for (const incident of data.incidents) {
    assert.ok(sites.has(incident.siteId));
    assert.equal(incident.roleAtOccurrence, workers.get(incident.workerId!)?.role);
    assert.match(incident.occurredOn, /^\d{4}-\d{2}-\d{2}$/);
  }
  for (const reading of data.sensorReadings) {
    const source = sources.get(reading.sourceId)!;
    assert.ok(source);
    assert.equal(reading.siteId, source.siteId);
    assert.ok(reading.observedAt <= source.lastSeenAt!);
    assert.ok(Number.isFinite(reading.value));
    if (reading.workerId) assert.equal(source.workerId, reading.workerId);
    if (reading.metric === 'heart_rate_bpm') {
      assert.ok(reading.workerId && workers.has(reading.workerId));
      assert.ok(reading.value > 0);
    }
    if (reading.metric === 'battery_pct') assert.ok(reading.value >= 0 && reading.value <= 100);
    if (reading.metric === 'co_ppm') assert.ok(reading.value >= 0);
  }
  assert.equal(new Set(data.sensorReadings.map((reading) => reading.observedAt.toISOString().slice(0, 10))).size, 30);
  for (const check of data.ppeChecks) {
    assert.equal(check.siteId, workers.get(check.workerId)?.siteId);
    assert.ok([check.helmet, check.vest, check.gloves, check.glasses, check.shoes].some((item) => item != null));
  }
  assert.ok(data.ppeChecks.some((check) => check.gloves === false));
  assert.ok(data.ppeChecks.some((check) => check.glasses === null));
});

test('seed target requires a local development or test database', () => {
  assert.throws(() => validateSeedTarget('postgresql://user:pass@example.com/safetyfirst_dev'));
  assert.throws(() => validateSeedTarget('postgresql://localhost/production'));
});

test('PostgreSQL seed is atomic and refuses populated tables', async () => {
  const url = validateSeedTarget();
  if (new URL(url).pathname !== '/safetyfirst_test') throw new Error('Integration test requires safetyfirst_test.');
  const { db, pool } = createDatabase(url);
  const rollback = new Error('Rollback integration verification');
  try {
    await assert.rejects(db.transaction(async (tx) => {
      const data = generateDemoData();
      const invalid = structuredClone(data);
      invalid.ppeChecks[0].workerId = 'nonexistent-worker';
      await assert.rejects(seedDatabase(tx, invalid));
      const count = await tx.execute(sql`SELECT count(*)::int AS count FROM sites`);
      assert.equal(count.rows[0].count, 0, 'Failed insertion must roll back earlier tables');
      await seedDatabase(tx, data);
      await tx.execute(sql`UPDATE alerts SET acknowledged_at = occurred_at WHERE id = 'demo-alert-001'`);
      await assert.rejects(seedDatabase(tx, data), /tables must all be empty/);
      const counts = await tx.execute(sql`SELECT
        (SELECT count(*) FROM sites)::int AS sites,
        (SELECT count(*) FROM workers)::int AS workers,
        (SELECT count(*) FROM sources)::int AS sources,
        (SELECT count(*) FROM alerts)::int AS alerts,
        (SELECT count(*) FROM incidents)::int AS incidents,
        (SELECT count(*) FROM sensor_readings)::int AS readings,
        (SELECT count(*) FROM ppe_checks)::int AS ppe`);
      assert.deepEqual(counts.rows[0], { sites: 3, workers: 15, sources: 19, alerts: 150,
        incidents: 24, readings: data.sensorReadings.length, ppe: data.ppeChecks.length });
      const acknowledged = await tx.execute(sql`SELECT acknowledged_at FROM alerts WHERE id='demo-alert-001'`);
      assert.ok(acknowledged.rows[0].acknowledged_at);
      throw rollback;
    }), (error) => error === rollback);
  } finally {
    await pool.end();
  }
});
