import { withLogContext } from '@leetkob/checker';
import type { CheckOptions, CheckResult } from '@leetkob/shared';
import { withSandboxAttempt } from '@leetkob/sandbox';
import {
  MAX_ATTEMPTS,
  recheckReservationAttempt,
  SubmissionStore,
  type ClaimedJob,
  type ClaimedRecheck,
  type Lease,
  type RecheckLease
} from './store';
import type { WorkerDeps } from './index';
import {
  inSpan,
  jobAttributes,
  recordJudge,
  recordQueueWait,
  recordSubmissionLatency,
  recordVerdicts,
  setAttributes,
  submitContext
} from './tracing';
import type { Span } from '@opentelemetry/api';

export interface WorkerOptions {
  seed: string;
  checkOptions?: CheckOptions;
  labCapUsd?: number;
  heartbeatMs?: number;
  pollMs?: number;
  shutdownGraceMs?: number;
  onEvent?: (event: { type: string; submissionId?: string; attempt?: number }) => void;
}

export type WorkResult =
  | { kind: 'idle' }
  | { kind: 'judged' | 'retry' | 'failed' | 'lost'; lease: Lease }
  | {
      kind: 'rechecked' | 'recheck_retry' | 'recheck_failed' | 'recheck_lost';
      recheckId: string;
    }
  | { kind: 'resampled'; count: number };

function validateChecks(
  constraints: { id: string; code: string }[],
  checks: CheckResult
): void {
  const expected = new Set(constraints.map((c) => c.id));
  if (checks.calls.length > 1 || checks.verdicts.length !== expected.size)
    throw new Error('Checker contract mismatch');
  for (const v of checks.verdicts) {
    const constraint = constraints.find((c) => c.id === v.constraintId);
    if (
      !constraint ||
      !expected.delete(v.constraintId) ||
      v.constraintCode !== constraint.code
    )
      throw new Error('Checker contract mismatch');
  }
  for (const call of checks.calls) {
    if (
      !Number.isFinite(call.costUsd) ||
      call.costUsd < 0 ||
      [call.inputTokens, call.outputTokens, call.ms].some(
        (n) => !Number.isSafeInteger(n) || n < 0
      )
    ) {
      throw new Error('Checker call log mismatch');
    }
  }
}

function abortAware<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener('abort', abort);
      reject(new Error('Attempt cancelled'));
    };
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      }
    );
    if (signal.aborted) abort();
  });
}

/** One active job per instance; another process can consume a different lab concurrently. */
export function createWorker(
  store: SubmissionStore,
  deps: WorkerDeps,
  options: WorkerOptions
) {
  const heartbeatMs = options.heartbeatMs ?? 15000;
  const pollMs = options.pollMs ?? 1000;
  const graceMs = options.shutdownGraceMs ?? 10000;
  const labCapUsd = options.labCapUsd ?? 3;
  const checkOptions = options.checkOptions ?? { modelOff: true };
  if (
    !options.seed ||
    ![heartbeatMs, pollMs, graceMs].every(Number.isSafeInteger) ||
    !Number.isFinite(labCapUsd) ||
    labCapUsd < 0 ||
    heartbeatMs <= 0 ||
    heartbeatMs >= 120000 ||
    pollMs <= 0 ||
    graceMs < 0
  )
    throw new Error('Invalid worker configuration');
  if (!checkOptions.modelOff && !checkOptions.judge)
    throw new Error('A SemanticJudge is required when modelOff is false');

  const emit = (type: string, lease?: Lease) => {
    try {
      options.onEvent?.({ type, ...lease });
    } catch {
      /* Observability must not change a job outcome. */
    }
  };

  async function reconcile(): Promise<void> {
    for (const lease of await store.recoverExpired()) await deps.cleanupAttempt?.(lease);
    await store.recoverExpiredRechecks();
    if (deps.listAttempts && deps.cleanupAttempt) {
      for (const lease of await deps.listAttempts()) {
        if (!(await store.ownsLease(lease))) await deps.cleanupAttempt(lease);
      }
    }
  }

  async function runOnce(signal?: AbortSignal): Promise<WorkResult> {
    if (signal?.aborted) return { kind: 'idle' };
    for (const lease of await store.recoverExpired()) await deps.cleanupAttempt?.(lease);
    await store.recoverExpiredRechecks();
    const job = await store.claim();
    if (job) {
      // Section 7.2: continue the trace of the submit request across the queue.
      const parent = submitContext(job.traceparent);
      recordQueueWait(parent, job, new Date());
      return inSpan(
        'submission.process',
        jobAttributes(job),
        (span) => processJob(job, span, signal),
        parent
      );
    }
    const recheck = await store.claimRecheck();
    if (recheck) return processRecheck(recheck, signal);
    const count = await store.processResampleRequests(options.seed);
    if (count > 0) return { kind: 'resampled', count };
    return { kind: 'idle' };
  }

  async function processJob(
    job: ClaimedJob,
    processSpan: Span,
    signal?: AbortSignal
  ): Promise<WorkResult> {
    const lease = { submissionId: job.submissionId, attempt: job.attempt };
    const done = (result: WorkResult): WorkResult => {
      setAttributes(processSpan, { 'leetkob.outcome': result.kind });
      if (result.kind === 'failed') recordSubmissionLatency(job, 'failed');
      return result;
    };
    const controller = new AbortController();
    let lost = false;
    let heartbeat: Promise<void> | undefined;
    let shutdownTimer: ReturnType<typeof setTimeout> | undefined;
    let stage = 'JUDGE_INFRASTRUCTURE_ERROR';
    const lose = () => {
      lost = true;
      controller.abort();
    };
    const tick = () => {
      if (heartbeat) return;
      heartbeat = store
        .heartbeat(lease)
        .then((owned) => {
          if (!owned) lose();
        }, lose)
        .finally(() => {
          heartbeat = undefined;
        });
    };
    const interval = setInterval(tick, heartbeatMs);
    const stop = () => {
      shutdownTimer ??= setTimeout(() => controller.abort(), graceMs);
    };
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    emit('claimed', lease);
    try {
      const judgeStarted = Date.now();
      const outcome = await inSpan('sandbox.judge', jobAttributes(job), async (span) => {
        const judged = await withSandboxAttempt(lease, controller.signal, () =>
          deps.judge(job.input.code, job.tests, job.limits)
        );
        setAttributes(span, {
          'leetkob.result': judged.result,
          'leetkob.tests_passed': judged.testsPassed,
          'leetkob.tests_total': judged.testsTotal
        });
        return judged;
      });
      recordJudge(outcome.result, Date.now() - judgeStarted);
      setAttributes(processSpan, { 'leetkob.result': outcome.result });
      if (lost || !(await store.heartbeat(lease))) return done({ kind: 'lost', lease });
      if (controller.signal.aborted) throw new Error('Worker stopping');
      let checks: CheckResult = { verdicts: [], calls: [] };
      if (outcome.result === 'ACCEPTED') {
        stage = 'CHECKER_FAILURE';
        const effectiveLabCapUsd =
          job.labCostCapUsd === null ? labCapUsd : Math.min(job.labCostCapUsd, labCapUsd);
        const labSpentUsd = await store.reserveSpend({
          lease,
          labId: job.labId,
          labCapUsd: effectiveLabCapUsd
        });
        if (lost || !(await store.heartbeat(lease))) return done({ kind: 'lost', lease });
        if (controller.signal.aborted) throw new Error('Worker stopping');
        checks = await abortAware(
          withLogContext({ submissionId: job.submissionId }, () =>
            deps.checkSubmission(job.input, {
              ...checkOptions,
              labSpentUsd,
              labCapUsd: effectiveLabCapUsd
            })
          ),
          controller.signal
        );
        validateChecks(job.input.constraints, checks);
      }
      if (lost || !(await store.heartbeat(lease))) return done({ kind: 'lost', lease });
      if (controller.signal.aborted) throw new Error('Worker stopping');
      stage = 'PERSISTENCE_FAILURE';
      const finished = await inSpan('verdict.store', jobAttributes(job), () =>
        store.finish(lease, outcome, checks, options.seed, job.constraintRevisions)
      );
      emit(finished ? 'judged' : 'lost', lease);
      if (finished) {
        recordVerdicts(checks);
        recordSubmissionLatency(job, 'judged');
      }
      return done({ kind: finished ? 'judged' : 'lost', lease });
    } catch {
      if (lost) {
        emit('lost', lease);
        return done({ kind: 'lost', lease });
      }
      const changed = await store.fail(
        lease,
        controller.signal.aborted ? 'WORKER_STOPPED' : stage
      );
      const kind = changed ? (lease.attempt >= 3 ? 'failed' : 'retry') : 'lost';
      emit(kind, lease);
      return done({ kind, lease });
    } finally {
      clearInterval(interval);
      if (shutdownTimer) clearTimeout(shutdownTimer);
      signal?.removeEventListener('abort', stop);
      if (heartbeat) await heartbeat;
    }
  }

  async function processRecheck(
    recheck: ClaimedRecheck,
    signal?: AbortSignal
  ): Promise<WorkResult> {
    const lease: RecheckLease = {
      recheckId: recheck.recheckId,
      seq: recheck.seq,
      submissionId: recheck.submissionId,
      constraintId: recheck.constraintId,
      revision: recheck.revision,
      attempt: recheck.attempt
    };
    const controller = new AbortController();
    let lost = false;
    let heartbeat: Promise<void> | undefined;
    let shutdownTimer: ReturnType<typeof setTimeout> | undefined;
    let stage = 'CHECKER_FAILURE';
    const lose = () => {
      lost = true;
      controller.abort();
    };
    const tick = () => {
      if (heartbeat) return;
      heartbeat = store
        .heartbeatRecheck(lease)
        .then((owned) => {
          if (!owned) lose();
        }, lose)
        .finally(() => {
          heartbeat = undefined;
        });
    };
    const interval = setInterval(tick, heartbeatMs);
    const stop = () => {
      shutdownTimer ??= setTimeout(() => controller.abort(), graceMs);
    };
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    emit('recheck_claimed', { submissionId: lease.submissionId, attempt: lease.attempt });
    try {
      const effectiveLabCapUsd =
        recheck.labCostCapUsd === null
          ? labCapUsd
          : Math.min(recheck.labCostCapUsd, labCapUsd);
      const labSpentUsd = await store.reserveSpend({
        lease: {
          submissionId: lease.submissionId,
          attempt: recheckReservationAttempt(lease.seq, lease.attempt)
        },
        labId: recheck.labId,
        labCapUsd: effectiveLabCapUsd
      });
      if (lost || !(await store.heartbeatRecheck(lease))) {
        return { kind: 'recheck_lost', recheckId: lease.recheckId };
      }
      if (controller.signal.aborted) throw new Error('Worker stopping');
      const checks = await abortAware(
        withLogContext({ submissionId: lease.submissionId }, () =>
          deps.checkSubmission(recheck.input, {
            ...checkOptions,
            labSpentUsd,
            labCapUsd: effectiveLabCapUsd
          })
        ),
        controller.signal
      );
      validateChecks(recheck.input.constraints, checks);
      if (lost || !(await store.heartbeatRecheck(lease))) {
        return { kind: 'recheck_lost', recheckId: lease.recheckId };
      }
      if (controller.signal.aborted) throw new Error('Worker stopping');
      stage = 'PERSISTENCE_FAILURE';
      const finished = await store.finishRecheck(lease, checks, options.seed);
      const kind = finished ? 'rechecked' : 'recheck_lost';
      emit(kind, { submissionId: lease.submissionId, attempt: lease.attempt });
      if (finished) recordVerdicts(checks);
      return { kind, recheckId: lease.recheckId };
    } catch {
      if (lost) {
        emit('recheck_lost', {
          submissionId: lease.submissionId,
          attempt: lease.attempt
        });
        return { kind: 'recheck_lost', recheckId: lease.recheckId };
      }
      const changed = await store.failRecheck(
        lease,
        controller.signal.aborted ? 'WORKER_STOPPED' : stage
      );
      const kind = changed
        ? lease.attempt >= MAX_ATTEMPTS
          ? 'recheck_failed'
          : 'recheck_retry'
        : 'recheck_lost';
      emit(kind, { submissionId: lease.submissionId, attempt: lease.attempt });
      return { kind, recheckId: lease.recheckId };
    } finally {
      clearInterval(interval);
      if (shutdownTimer) clearTimeout(shutdownTimer);
      signal?.removeEventListener('abort', stop);
      if (heartbeat) await heartbeat;
    }
  }

  async function run(
    signal: AbortSignal,
    runOpts?: { skipReconcile?: boolean }
  ): Promise<void> {
    if (signal.aborted) return;
    if (!runOpts?.skipReconcile) await reconcile();
    while (!signal.aborted) {
      let result: WorkResult = { kind: 'idle' };
      try {
        result = await runOnce(signal);
      } catch {
        emit('infrastructure-error');
      }
      if (
        result.kind !== 'judged' &&
        result.kind !== 'rechecked' &&
        result.kind !== 'resampled' &&
        !signal.aborted
      ) {
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', done);
            resolve();
          };
          const timer = setTimeout(done, pollMs);
          signal.addEventListener('abort', done, { once: true });
          if (signal.aborted) done();
        });
      }
    }
  }
  return { runOnce, run, reconcile };
}
