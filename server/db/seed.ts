import { parseArgs } from 'node:util';
import { createDatabase } from './connection.ts';
import { DEFAULT_REFERENCE_DATE, DEFAULT_SEED, generateDemoData } from './demoData.ts';
import { seedDatabase, validateSeedTarget } from './seedDatabase.ts';

try {
  const { values } = parseArgs({ options: { seed: { type: 'string' }, 'reference-date': { type: 'string' } } });
  const data = generateDemoData(values.seed === undefined ? DEFAULT_SEED : Number(values.seed),
    values['reference-date'] ?? DEFAULT_REFERENCE_DATE);
  const { db, pool } = createDatabase(validateSeedTarget());
  try {
    await seedDatabase(db, data);
    console.log('Synthetic demo data inserted:', Object.fromEntries(Object.entries(data).map(([key, rows]) => [key, rows.length])));
  } finally {
    await pool.end();
  }
} catch (error) {
  console.error('Seed failed:', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
}
