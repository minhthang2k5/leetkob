import {
  ROOT_CONTEXT,
  SpanStatusCode,
  context,
  metrics,
  propagation,
  trace,
  type Attributes,
  type Context,
  type Span
} from '@opentelemetry/api';
import type { CheckResult } from '@leetkob/shared';
import type { ClaimedJob } from './store';

// docs/contract/pa5-interfaces.md section 7. Everything here goes through
// @opentelemetry/api, which does nothing until worker/src/telemetry.ts registers the SDK.
// A telemetry failure must never change the outcome of a job, so every call is guarded.

const tracer = trace.getTracer('leetkob-worker');
const meter = metrics.getMeter('leetkob-worker');

// Seconds. The SDK's defaults (0, 5, 10, 25, ...) suit milliseconds: they put every judge time
// in one bucket. 60 is a boundary because the SLO is read there (section 7.3).
export const SUBMISSION_LATENCY_BUCKETS = [
  1, 2.5, 5, 7.5, 10, 15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 450, 600,
  900
];
export const JUDGE_DURATION_BUCKETS = [
  0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10, 15, 20, 30, 60
];

const submissionLatency = meter.createHistogram('leetkob.submission.latency', {
  description: 'From submit to the final result of a submission',
  unit: 's',
  advice: { explicitBucketBoundaries: SUBMISSION_LATENCY_BUCKETS }
});
const judgeDuration = meter.createHistogram('leetkob.judge.duration', {
  description: 'Compile and tests in the sandbox',
  unit: 's',
  advice: { explicitBucketBoundaries: JUDGE_DURATION_BUCKETS }
});
const verdictCount = meter.createCounter('leetkob.verdicts', {
  description: 'Verdicts stored, by value and source'
});

function safely(fn: () => void): void {
  try {
    fn();
  } catch {
    /* Observability must not change a job outcome. */
  }
}

/** Section 7.2: common attributes of the worker's spans. Never code, names or output. */
export function jobAttributes(job: ClaimedJob): Attributes {
  return {
    'leetkob.submission_id': job.submissionId,
    'leetkob.lab_id': job.labId,
    'leetkob.attempt': job.attempt
  };
}

/** The trace of the submit request, stored with the row; a new trace when there is none. */
export function submitContext(traceparent: string | null): Context {
  if (!traceparent) return ROOT_CONTEXT;
  try {
    return propagation.extract(ROOT_CONTEXT, { traceparent });
  } catch {
    return ROOT_CONTEXT;
  }
}

/** `queue.wait`: from the submit (`queuedAt`) to the claim, recorded after the fact. */
export function recordQueueWait(parent: Context, job: ClaimedJob, claimedAt: Date): void {
  safely(() => {
    tracer
      .startSpan(
        'queue.wait',
        { startTime: job.queuedAt, attributes: jobAttributes(job) },
        parent
      )
      .end(claimedAt);
  });
}

/**
 * Runs `work` inside a span that is active for everything it awaits, so spans made deeper
 * down (sandbox, checker, model) become its children. The span ends however `work` ends;
 * an error is marked by its class name only (section 7.5: never the message).
 */
export async function inSpan<T>(
  name: string,
  attributes: Attributes,
  work: (span: Span) => Promise<T>,
  parent: Context = context.active()
): Promise<T> {
  const span = tracer.startSpan(name, { attributes }, parent);
  try {
    return await context.with(trace.setSpan(parent, span), () => work(span));
  } catch (error) {
    safely(() => {
      span.setStatus({ code: SpanStatusCode.ERROR });
      span.setAttribute('error.type', error instanceof Error ? error.name : typeof error);
    });
    throw error;
  } finally {
    safely(() => span.end());
  }
}

export function setAttributes(span: Span, attributes: Attributes): void {
  safely(() => span.setAttributes(attributes));
}

export function recordJudge(result: string, ms: number): void {
  safely(() => judgeDuration.record(ms / 1000, { result }));
}

export function recordVerdicts(checks: CheckResult): void {
  safely(() => {
    for (const v of checks.verdicts) {
      verdictCount.add(1, { verdict: v.verdict, source: v.source });
    }
  });
}

/** The SLO metric: only final outcomes, so a retried attempt is not counted twice. */
export function recordSubmissionLatency(
  job: ClaimedJob,
  outcome: 'judged' | 'failed',
  now: Date = new Date()
): void {
  safely(() =>
    submissionLatency.record((now.getTime() - job.queuedAt.getTime()) / 1000, { outcome })
  );
}
