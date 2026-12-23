import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
  type Histogram
} from '@opentelemetry/sdk-metrics';

// docs/contract/pa5-interfaces.md 7.3. With the SDK's default buckets every judge time fell
// into 0-5 s, so the dashboard read 4.75 s whatever happened.

const exporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
const reader = new PeriodicExportingMetricReader({
  exporter,
  exportIntervalMillis: 3_600_000
});
const provider = new MeterProvider({ readers: [reader] });

/** As Prometheus' histogram_quantile: linear inside the bucket that holds the rank. */
function quantile(q: number, { buckets }: Histogram): number {
  const { boundaries, counts } = buckets;
  const rank = q * counts.reduce((a, b) => a + b, 0);
  let below = 0;
  for (let i = 0; i < counts.length; i++) {
    if (below + counts[i] >= rank) {
      const from = i === 0 ? 0 : boundaries[i - 1];
      const to = boundaries[Math.min(i, boundaries.length - 1)];
      return from + (to - from) * ((rank - below) / counts[i]);
    }
    below += counts[i];
  }
  return Infinity;
}

async function histogram(name: string): Promise<Histogram> {
  await reader.forceFlush();
  const found = exporter
    .getMetrics()
    .flatMap((r) => r.scopeMetrics.flatMap((s) => s.metrics))
    .filter((m) => m.descriptor.name === name)
    .at(-1);
  return found!.dataPoints[0].value as Histogram;
}

beforeAll(() => {
  metrics.setGlobalMeterProvider(provider);
});
afterAll(async () => {
  metrics.disable();
  await provider.shutdown();
});

describe('histogram buckets', () => {
  it('tell a judge time of about 2 seconds from the old constant 4.75', async () => {
    // Imported after the provider is set, as main.ts loads telemetry.ts first.
    const { recordJudge } = await import('../src/tracing');
    for (let i = 0; i < 80; i++) recordJudge('ACCEPTED', 1800 + i * 5); // 1.8 to 2.2 s
    const p95 = quantile(0.95, await histogram('leetkob.judge.duration'));
    expect(p95).toBeGreaterThan(1.5);
    expect(p95).toBeLessThan(2.6);
  });

  it('have a boundary at the 60 seconds of the SLO', async () => {
    const { SUBMISSION_LATENCY_BUCKETS, JUDGE_DURATION_BUCKETS } =
      await import('../src/tracing');
    expect(SUBMISSION_LATENCY_BUCKETS).toContain(60);
    for (const list of [SUBMISSION_LATENCY_BUCKETS, JUDGE_DURATION_BUCKETS])
      expect(list).toEqual([...list].sort((a, b) => a - b));
  });
});
