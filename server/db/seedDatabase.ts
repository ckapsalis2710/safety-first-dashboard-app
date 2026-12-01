import { sql } from 'drizzle-orm';
import type { createDatabase } from './connection.ts';
import type { DemoData } from './demoData.ts';
import * as schema from './schema.ts';

type Database = ReturnType<typeof createDatabase>['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export function validateSeedTarget(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL must be explicitly provided.');
  const target = new URL(connectionString);
  if (!['postgres:', 'postgresql:'].includes(target.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
      !['/safetyfirst_dev', '/safetyfirst_test'].includes(target.pathname) ||
      (process.env.NODE_ENV && !['development', 'test'].includes(process.env.NODE_ENV))) {
    throw new Error('Seed requires a local safetyfirst_dev or safetyfirst_test database and a development/test environment.');
  }
  return connectionString;
}

export async function seedDatabase(db: Database | Transaction, data: DemoData) {
  await db.transaction(async (tx) => {
    // Hold write locks through commit so the emptiness check also covers concurrent seeds.
    await tx.execute(sql`LOCK TABLE sites, workers, sources, alerts, incidents, sensor_readings, ppe_checks IN SHARE ROW EXCLUSIVE MODE`);
    const existing = await tx.execute(sql`SELECT 1 FROM (
      SELECT 1 FROM sites UNION ALL SELECT 1 FROM workers UNION ALL SELECT 1 FROM sources
      UNION ALL SELECT 1 FROM alerts UNION ALL SELECT 1 FROM incidents
      UNION ALL SELECT 1 FROM sensor_readings UNION ALL SELECT 1 FROM ppe_checks
    ) AS existing LIMIT 1`);
    if (existing.rows.length) throw new Error('Seed aborted: application tables must all be empty. Existing data was preserved.');
    await tx.insert(schema.sites).values(data.sites);
    await tx.insert(schema.workers).values(data.workers);
    await tx.insert(schema.sources).values(data.sources);
    await tx.insert(schema.alerts).values(data.alerts);
    await tx.insert(schema.incidents).values(data.incidents);
    // Small batches stay comfortably below PostgreSQL's bind parameter limit.
    for (let offset = 0; offset < data.sensorReadings.length; offset += 500) {
      await tx.insert(schema.sensorReadings).values(data.sensorReadings.slice(offset, offset + 500));
    }
    await tx.insert(schema.ppeChecks).values(data.ppeChecks);
  });
}
