import express, { type ErrorRequestHandler } from 'express';
import type { AlertDto, ApiError } from '../shared/alerts.js';

export interface AlertQueries {
  listAlerts(): Promise<AlertDto[]>;
  acknowledgeAlert(id: string): Promise<AlertDto | undefined>;
}

// Keep independent in-memory state for the existing isolated HTTP tests.
const inMemoryAlerts = (initialAlerts: readonly AlertDto[]): AlertQueries => {
  const alerts: AlertDto[] = structuredClone([...initialAlerts]);
  return {
    async listAlerts() {
      return [...alerts].sort((a, b) => {
        const timeDifference = Date.parse(b.timestamp) - Date.parse(a.timestamp);
        if (timeDifference !== 0) return timeDifference;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
    },
    async acknowledgeAlert(id) {
      const alert = alerts.find((item) => item.id === id);
      if (alert) alert.acknowledged = true;
      return alert;
    },
  };
};

export const createApp = (source: readonly AlertDto[] | AlertQueries) => {
  const app = express();
  const queries = 'listAlerts' in source ? source : inMemoryAlerts(source);

  app.disable('x-powered-by');
  app.disable('etag');
  app.use('/api', (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Liveness only: confirms HTTP service availability, not dependency readiness.
  app.get('/health', (_request, response) => {
    response.status(200).json({ status: 'ok', service: 'safetyfirst-api' });
  });

  app.get('/api/alerts', async (_request, response) => {
    response.json({ alerts: await queries.listAlerts() });
  });

  app.patch('/api/alerts/:id/acknowledge', async (request, response) => {
    const alert = await queries.acknowledgeAlert(request.params.id);
    if (!alert) {
      response.status(404).json({
        error: { code: 'ALERT_NOT_FOUND', message: 'Alert not found.' },
      } satisfies ApiError);
      return;
    }

    response.json({ alert });
  });

  const handleError: ErrorRequestHandler = (error, _request, response, next) => {
    console.error(error);
    if (response.headersSent) {
      next(error);
      return;
    }
    response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
    } satisfies ApiError);
  };
  app.use(handleError);

  return app;
};
