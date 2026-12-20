import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { registerQueueAndLabGauges } from '../../src/metrics/queue-lab-gauges';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';

class TestMetricReader extends MetricReader {
  protected async onShutdown(): Promise<void> {}
  protected async onForceFlush(): Promise<void> {}
}

describe('Queue and lab spend OTel gauges against PostgreSQL (PA#5, 7.3)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  it('queries real queued backlog and sums model_calls + unsettled spend_reservations per lab', async () => {
    const labId = SEED_DATA.labs.ready.id;
    const studentId = SEED_DATA.users.student.id;
    const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);

    const oldest = await prisma.submission.create({
      data: {
        labId,
        studentId,
        code: 'int main() { return 0; }',
        status: 'QUEUED',
        createdAt: new Date(nowMs - 30_000)
      }
    });
    const newer = await prisma.submission.create({
      data: {
        labId,
        studentId,
        code: 'int main() { return 1; }',
        status: 'QUEUED',
        createdAt: new Date(nowMs - 10_000)
      }
    });

    await prisma.modelCall.create({
      data: {
        submissionId: oldest.id,
        provider: 'fake',
        model: 'test-model',
        requestId: 'req-1',
        inputTokens: 100,
        outputTokens: 20,
        ms: 50,
        costUsd: 0.15,
        status: 'OK',
        prompt: 'anonymised'
      }
    });
    // Open reservation (counts)
    await prisma.spendReservation.create({
      data: {
        submissionId: newer.id,
        attempt: 1,
        labId,
        amountUsd: 0.02,
        settledAt: null
      }
    });
    // Settled reservation (must NOT double-count)
    await prisma.spendReservation.create({
      data: {
        submissionId: oldest.id,
        attempt: 1,
        labId,
        amountUsd: 0.05,
        settledAt: new Date(nowMs - 5_000)
      }
    });

    const reader = new TestMetricReader();
    const provider = new MeterProvider({ readers: [reader] });
    const unregister = registerQueueAndLabGauges(prisma, {
      meter: provider.getMeter('leetkob-backend-pg-test'),
      now: () => nowMs
    });
    cleanups.push(async () => {
      unregister();
      await provider.shutdown();
    });

    const { resourceMetrics, errors } = await reader.collect();
    expect(errors).toEqual([]);

    const metrics = resourceMetrics.scopeMetrics[0]?.metrics ?? [];
    const byName = new Map(metrics.map((m) => [m.descriptor.name, m]));

    expect(byName.get('leetkob.queue.depth')?.dataPoints[0]?.value).toBe(2);
    expect(byName.get('leetkob.queue.oldest_age')?.dataPoints[0]?.value).toBe(30);

    const spendPoints = byName.get('leetkob.lab.spend')?.dataPoints ?? [];
    const readyLabPoint = spendPoints.find((dp) => dp.attributes.lab_id === labId);
    expect(readyLabPoint).toBeDefined();
    expect(Number(readyLabPoint?.value)).toBeCloseTo(0.17, 6);
  });
});
