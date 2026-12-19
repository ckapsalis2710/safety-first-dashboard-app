import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm';
import type { AlertDto } from '../../shared/alerts.js';
import type { AlertQueries } from '../app.ts';
import type { createDatabase } from './connection.ts';
import { alerts } from './schema.ts';

type Database = ReturnType<typeof createDatabase>['db'];
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const toAlertDto = (row: typeof alerts.$inferSelect): AlertDto => {
  // Both queries enforce this invariant, while Drizzle keeps the column nullable.
  if (row.workerId === null) throw new Error('Worker-linked alert expected.');
  return {
    id: row.id,
    workerId: row.workerId,
    type: row.type,
    severity: row.severity,
    message: row.message,
    timestamp: row.occurredAt.toISOString(),
    acknowledged: row.acknowledgedAt !== null,
  };
};

export const createPostgresAlertQueries = (db: Database | Transaction): AlertQueries => ({
  async listAlerts() {
    // The current worker-focused API deliberately excludes site-wide records.
    const rows = await db.select().from(alerts).where(isNotNull(alerts.workerId))
      .orderBy(desc(alerts.occurredAt), asc(alerts.id));
    return rows.map(toAlertDto);
  },
  async acknowledgeAlert(id) {
    // A single UPDATE locks the row and preserves the first timestamp even under races.
    const [row] = await db.update(alerts)
      .set({ acknowledgedAt: sql`coalesce(${alerts.acknowledgedAt}, clock_timestamp())` })
      .where(and(eq(alerts.id, id), isNotNull(alerts.workerId)))
      .returning();
    return row ? toAlertDto(row) : undefined;
  },
});
