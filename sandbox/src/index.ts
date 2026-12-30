import type { JudgeFn, JudgeResult, Limits, TestResult } from '@leetkob/shared';
import { performance } from 'node:perf_hooks';
import { isUtf8 } from 'node:buffer';
import { COMPILATION_BUDGET, runContainer, SandboxInfrastructureError } from './docker';
import { outputsEqual } from './output';

export { SandboxInfrastructureError } from './docker';
export { withSandboxAttempt, cleanupSandboxAttempt, listSandboxAttempts } from './scope';

/** Default limits from docs/contract/pa6-interfaces.md, section 3. */
export const DEFAULT_LIMITS: Limits = {
  cpuSeconds: 1,
  wallSeconds: 3,
  memoryMb: 256,
  pids: 16,
  outputBytes: 1024 * 1024
};

/** Submission failures are outcomes; only Docker/runner failures are exceptions. */
export const judge: JudgeFn = async (code, tests, overrides = {}) => {
  const wallSeconds =
    overrides.wallSeconds ??
    (overrides.cpuSeconds !== undefined
      ? overrides.cpuSeconds * 3
      : DEFAULT_LIMITS.wallSeconds);
  const limits = { ...DEFAULT_LIMITS, ...overrides, wallSeconds };
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError(`Invalid sandbox limit: ${key}`);
    }
  }
  const started = performance.now();
  let testsPassed = 0;
  const testResults: TestResult[] = [];
  const outcome = (
    result: JudgeResult,
    compileOutput: string | null = null,
    orderedTests: TestResult[] = testResults
  ) => ({
    result,
    testsPassed,
    testsTotal: tests.length,
    testResults: orderedTests,
    compileOutput,
    durationMs: Math.round(performance.now() - started)
  });
  const compiled = await runContainer('compile', Buffer.from(code), '', {
    ...limits,
    ...COMPILATION_BUDGET
  });
  if (compiled.result !== 'ACCEPTED') {
    return outcome(
      'COMPILE_ERROR',
      compiled.stderr
        .subarray(0, 4096)
        .toString('utf8')
        .replace(/\uFFFD$/, ''),
      []
    );
  }
  if (compiled.stdout.length === 0) {
    throw new SandboxInfrastructureError('Compiler produced no executable');
  }
  let firstFailure: TestResult | null = null;
  for (const test of tests) {
    const run = await runContainer('run', compiled.stdout, test.input, limits);
    let testResult: TestResult;
    if (run.result === 'COMPILE_ERROR') {
      testResult = 'RUNTIME_ERROR';
    } else if (run.result !== 'ACCEPTED') {
      testResult = run.result;
    } else if (
      !isUtf8(run.stdout) ||
      !outputsEqual(run.stdout.toString('utf8'), test.expectedOutput)
    ) {
      testResult = 'WRONG_ANSWER';
    } else {
      testResult = 'ACCEPTED';
      testsPassed++;
    }
    testResults.push(testResult);
    firstFailure ??= testResult === 'ACCEPTED' ? null : testResult;
  }
  return outcome(firstFailure ?? 'ACCEPTED');
};
