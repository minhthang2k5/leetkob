import { afterEach, describe, expect, it } from 'vitest';
import { DataPointType, MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import {
  QueueLabMetricsDb,
  registerQueueAndLabGauges
} from '../../src/metrics/queue-lab-gauges';

class TestMetricReader extends MetricReader {
  protected async onShutdown(): Promise<void> {}
  protected async onForceFlush(): Promise<void> {}
}

describe('Queue and lab spend OTel gauges (PA#5, 7.3)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  function createHarness(db: QueueLabMetricsDb, nowMs = 1_700_000_045_000) {
    const reader = new TestMetricReader();
    const provider = new MeterProvider({ readers: [reader] });
    const meter = provider.getMeter('leetkob-backend-test');
    const unregister = registerQueueAndLabGauges(db, {
      meter,
      now: () => nowMs
    });
    cleanups.push(async () => {
      unregister();
      await provider.shutdown();
    });
    return reader;
  }

  it('emits queue depth, oldest age, and per-lab spend without PII', async () => {
    const nowMs = 1_700_000_045_000;
    const oldestCreatedAt = new Date(nowMs - 45_000);
    const labA = '11111111-1111-4111-8111-111111111111';
    const labB = '22222222-2222-4222-8222-222222222222';
    let capturedSql = '';

    const db: QueueLabMetricsDb = {
      submission: {
        count: async () => 3,
        findFirst: async () => ({ createdAt: oldestCreatedAt })
      },
      $queryRaw: async <T>(query: TemplateStringsArray) => {
        capturedSql = query.join('?');
        return [
          { labId: labA, spendUsd: 1.42 },
          { labId: labB, spendUsd: 0.04 }
        ] as T;
      }
    };

    const reader = createHarness(db, nowMs);
    const { resourceMetrics, errors } = await reader.collect();

    expect(errors).toEqual([]);
    expect(capturedSql).toContain('model_calls');
    expect(capturedSql).toContain('spend_reservations');
    expect(capturedSql).toContain('"settledAt" IS NULL');

    const collected = resourceMetrics.scopeMetrics[0]?.metrics ?? [];
    const byName = new Map(collected.map((m) => [m.descriptor.name, m]));

    const depth = byName.get('leetkob.queue.depth');
    // '1' would become leetkob_queue_depth_ratio in Prometheus, unknown to the dashboard.
    expect(depth?.descriptor.unit).toBe('{submission}');
    expect(depth?.dataPointType).toBe(DataPointType.GAUGE);
    expect(depth?.dataPoints).toEqual([expect.objectContaining({ value: 3 })]);

    const age = byName.get('leetkob.queue.oldest_age');
    expect(age?.descriptor.unit).toBe('s');
    expect(age?.dataPointType).toBe(DataPointType.GAUGE);
    expect(age?.dataPoints).toEqual([expect.objectContaining({ value: 45 })]);

    const spend = byName.get('leetkob.lab.spend');
    expect(spend?.descriptor.unit).toBe('USD');
    expect(spend?.dataPointType).toBe(DataPointType.GAUGE);
    expect(spend?.dataPoints).toEqual([
      expect.objectContaining({ value: 1.42, attributes: { lab_id: labA } }),
      expect.objectContaining({ value: 0.04, attributes: { lab_id: labB } })
    ]);

    for (const metric of collected) {
      for (const dp of metric.dataPoints) {
        expect(Object.keys(dp.attributes)).not.toContain('submissionId');
        expect(Object.keys(dp.attributes)).not.toContain('studentId');
        expect(Object.keys(dp.attributes)).not.toContain('studentName');
      }
    }
  });

  it('emits 0 depth and 0 oldest age when queue is empty', async () => {
    const db: QueueLabMetricsDb = {
      submission: {
        count: async () => 0,
        findFirst: async () => null
      },
      $queryRaw: async <T>() => [] as T
    };

    const reader = createHarness(db);
    const { resourceMetrics, errors } = await reader.collect();

    expect(errors).toEqual([]);
    const collected = resourceMetrics.scopeMetrics[0]?.metrics ?? [];
    const byName = new Map(collected.map((m) => [m.descriptor.name, m]));

    expect(byName.get('leetkob.queue.depth')?.dataPoints[0]?.value).toBe(0);
    expect(byName.get('leetkob.queue.oldest_age')?.dataPoints[0]?.value).toBe(0);
  });

  it('swallows DB failures without failing metric collection', async () => {
    const db: QueueLabMetricsDb = {
      submission: {
        count: async () => {
          throw new Error('P1001: database unreachable');
        },
        findFirst: async () => null
      },
      $queryRaw: async <T>() => [] as T
    };

    const reader = createHarness(db);
    const result = await reader.collect();

    expect(result.errors).toEqual([]);
  });
});
