// Must stay first: see telemetry.ts.
import { logWorkerEvent, registerLabCostCapGauge, shutdownTelemetry } from './telemetry';
import { PrismaClient } from '@prisma/client';
import { createWorker, defaultDeps, SubmissionStore } from './index';
import { workerModelOptions } from './config';

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  if (!process.env.WORKER_SAMPLE_SEED) throw new Error('WORKER_SAMPLE_SEED is required');
  const modelOptions = workerModelOptions();
  if (typeof modelOptions.labCapUsd === 'number') {
    registerLabCostCapGauge(modelOptions.labCapUsd);
  }
  const db = new PrismaClient();
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  try {
    const worker = createWorker(new SubmissionStore(db), defaultDeps, {
      seed: process.env.WORKER_SAMPLE_SEED,
      ...modelOptions,
      onEvent: (event) => logWorkerEvent(event)
    });
    await worker.run(controller.signal);
  } finally {
    process.removeListener('SIGTERM', stop);
    process.removeListener('SIGINT', stop);
    await db.$disconnect();
    await shutdownTelemetry();
  }
}

if (require.main === module) {
  main().catch(() => {
    console.error(
      'Worker could not start or continue; check configuration and infrastructure.'
    );
    process.exitCode = 1;
  });
}
