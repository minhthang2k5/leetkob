// Order matters: telemetry reads the environment, and must load before express.
import 'dotenv/config';
import { shutdownTelemetry } from './telemetry';
import app from './app';
import { prisma } from './utils/prisma';
import { registerQueueAndLabGauges } from './metrics/queue-lab-gauges';
import { writeBackendLog } from './utils/logger';

const PORT = process.env.PORT || 3000;

registerQueueAndLabGauges(prisma);

const server = app.listen(PORT, () => {
  writeBackendLog('info', 'server.listening', { route: `:${PORT}` });
});

let shuttingDown = false;
function handleShutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => {
    void shutdownTelemetry();
  });
}

process.once('SIGTERM', handleShutdown);
process.once('SIGINT', handleShutdown);
