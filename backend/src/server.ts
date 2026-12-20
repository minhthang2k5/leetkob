// Order matters: telemetry reads the environment, and must load before express.
import 'dotenv/config';
import './telemetry';
import app from './app';
import { prisma } from './utils/prisma';
import { registerQueueAndLabGauges } from './metrics/queue-lab-gauges';

const PORT = process.env.PORT || 3000;

registerQueueAndLabGauges(prisma);

app.listen(PORT, () => {
  console.log(`[LeeTKOB Backend] Server listening on port ${PORT}`);
});
