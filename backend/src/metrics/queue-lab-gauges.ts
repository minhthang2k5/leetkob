import {
  BatchObservableResult,
  Meter,
  ObservableGauge,
  metrics
} from '@opentelemetry/api';

export interface LabSpendRow {
  labId: string;
  spendUsd: number;
}

export interface QueueLabMetricsDb {
  submission: {
    count: (args: { where: { status: 'QUEUED' } }) => Promise<number>;
    findFirst: (args: {
      where: { status: 'QUEUED' };
      orderBy: { createdAt: 'asc' };
      select: { createdAt: true };
    }) => Promise<{ createdAt: Date } | null>;
  };
  $queryRaw: <T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ) => Promise<T>;
}

export interface RegisterQueueLabGaugesOptions {
  meter?: Meter;
  now?: () => number;
}

/**
 * Registers observable gauges for submission queue backlog and per-lab spend
 * (docs/contract/pa5-interfaces.md, 7.3).
 * Attributes contain `lab_id` only; never `submissionId` or student PII.
 */
export function registerQueueAndLabGauges(
  db: QueueLabMetricsDb,
  options: RegisterQueueLabGaugesOptions = {}
): () => void {
  const meter = options.meter ?? metrics.getMeter('leetkob-backend');
  const now = options.now ?? Date.now;

  const queueDepth = meter.createObservableGauge('leetkob.queue.depth', {
    description: 'Number of submissions currently waiting in QUEUED status',
    // Not '1': Prometheus would rename the gauge to leetkob_queue_depth_ratio.
    unit: '{submission}'
  });

  const queueOldestAge = meter.createObservableGauge('leetkob.queue.oldest_age', {
    description: 'Age in seconds of the oldest QUEUED submission (0 when empty)',
    unit: 's'
  });

  const labSpend = meter.createObservableGauge('leetkob.lab.spend', {
    description: 'Recorded model spend plus unsettled spend reservations per lab',
    unit: 'USD'
  });

  const instruments: ObservableGauge[] = [queueDepth, queueOldestAge, labSpend];

  const collect = async (result: BatchObservableResult): Promise<void> => {
    try {
      const [depth, oldest, labSpends] = await Promise.all([
        db.submission.count({ where: { status: 'QUEUED' } }),
        db.submission.findFirst({
          where: { status: 'QUEUED' },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true }
        }),
        db.$queryRaw<LabSpendRow[]>`
          SELECT l.id AS "labId",
            COALESCE(mc.spent, 0)::double precision +
            COALESCE(sr.reserved, 0)::double precision AS "spendUsd"
          FROM labs l
          LEFT JOIN (
            SELECT s."labId", SUM(m."costUsd") AS spent
            FROM model_calls m
            JOIN submissions s ON s.id = m."submissionId"
            GROUP BY s."labId"
          ) mc ON mc."labId" = l.id
          LEFT JOIN (
            SELECT "labId", SUM("amountUsd") AS reserved
            FROM spend_reservations
            WHERE "settledAt" IS NULL
            GROUP BY "labId"
          ) sr ON sr."labId" = l.id
        `
      ]);

      const oldestAgeSec = oldest
        ? Math.max(0, (now() - oldest.createdAt.getTime()) / 1000)
        : 0;

      result.observe(queueDepth, depth);
      result.observe(queueOldestAge, oldestAgeSec);

      for (const row of labSpends) {
        result.observe(labSpend, Number(row.spendUsd ?? 0), { lab_id: row.labId });
      }
    } catch {
      // Telemetry failures must never disrupt API execution (pa5-interfaces.md, 7.1).
    }
  };

  meter.addBatchObservableCallback(collect, instruments);
  return () => meter.removeBatchObservableCallback(collect, instruments);
}
