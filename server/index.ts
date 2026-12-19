import { createApp } from './app.ts';
import { createPostgresAlertQueries } from './db/alertQueries.ts';
import { createDatabase } from './db/connection.ts';

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT must be an integer between 0 and 65535.');
}

const { db, pool } = createDatabase();
const app = createApp(createPostgresAlertQueries(db));
const server = app.listen(port, () => {
  const address = server.address();
  if (address && typeof address !== 'string') {
    console.log(`Alerts API listening at http://localhost:${address.port}`);
  }
});

let closing = false;
const shutdown = () => {
  if (closing) return;
  closing = true;
  // Drain HTTP requests before closing connections used by their database queries.
  server.close(() => {
    pool.end().catch((error: unknown) => {
      console.error('Unable to close database pool:', error);
      process.exitCode = 1;
    });
  });
};

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
pool.on('error', (error) => console.error('Idle database connection failed:', error));

server.on('error', (error) => {
  console.error('Unable to start Alerts API:', error);
  process.exitCode = 1;
  shutdown();
});
