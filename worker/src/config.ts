import {
  AnthropicJudge,
  DEFAULT_ANTHROPIC_MODEL,
  GeminiJudge,
  OpenAiCompatJudge
} from '@leetkob/checker';
import type { SemanticJudge } from '@leetkob/shared';
import type { WorkerOptions } from './runner';

type JudgeFactory = (apiKey: string, model?: string) => SemanticJudge;
type FitAiJudgeFactory = (
  apiKey: string,
  model?: string,
  baseUrl?: string
) => SemanticJudge;

function resolveProvider(env: NodeJS.ProcessEnv): 'anthropic' | 'gemini' | 'fitai' {
  const selection = env.CHECKER_PROVIDER ?? 'auto';
  if (selection === 'anthropic' || selection === 'gemini' || selection === 'fitai') {
    return selection;
  }
  if (selection !== 'auto') {
    throw new Error('CHECKER_PROVIDER must be auto, anthropic, gemini or fitai');
  }
  if (env.GEMINI_API_KEY && !env.ANTHROPIC_API_KEY) return 'gemini';
  if (env.FITAI_API_KEY && !env.ANTHROPIC_API_KEY && !env.GEMINI_API_KEY) return 'fitai';
  return 'anthropic';
}

const DEFAULT_WORKER_MODEL_RETRIES = 2;
const DEFAULT_WORKER_RETRY_DELAY_MS = 500;
const DEFAULT_WORKER_MAX_RETRY_DELAY_MS = 4_000;

/** Explicit opt-in to provider calls; never infer permission from a key's presence. */
export function workerModelOptions(
  env: NodeJS.ProcessEnv = process.env,
  makeJudge: JudgeFactory = (apiKey, model) => new AnthropicJudge({ apiKey, model }),
  makeGeminiJudge: JudgeFactory = (apiKey, model) =>
    new GeminiJudge({
      apiKey,
      model,
      maxRetries: DEFAULT_WORKER_MODEL_RETRIES,
      retryDelayMs: DEFAULT_WORKER_RETRY_DELAY_MS,
      maxRetryDelayMs: DEFAULT_WORKER_MAX_RETRY_DELAY_MS
    }),
  makeFitAiJudge: FitAiJudgeFactory = (apiKey, model, baseUrl) =>
    new OpenAiCompatJudge({
      apiKey,
      model,
      baseUrl,
      maxRetries: DEFAULT_WORKER_MODEL_RETRIES,
      retryDelayMs: DEFAULT_WORKER_RETRY_DELAY_MS,
      maxRetryDelayMs: DEFAULT_WORKER_MAX_RETRY_DELAY_MS
    })
): Pick<WorkerOptions, 'checkOptions' | 'labCapUsd'> {
  const mode = env.MODEL_OFF ?? '1';
  if (mode !== '0' && mode !== '1') throw new Error('MODEL_OFF must be 0 or 1');
  const labCapUsd = Number(env.CHECKER_LAB_COST_CAP_USD ?? env.LAB_COST_CAP_USD ?? '3');
  const timeoutMs = Number(env.CHECKER_TIMEOUT_MS ?? '30000');
  if (!Number.isFinite(labCapUsd) || labCapUsd < 0)
    throw new Error('Invalid lab cost cap');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)
    throw new Error('Invalid checker timeout');
  if (mode === '1') return { labCapUsd, checkOptions: { modelOff: true, timeoutMs } };
  const provider = resolveProvider(env);
  let judge: SemanticJudge;
  if (provider === 'fitai') {
    if (!env.FITAI_API_KEY?.trim()) throw new Error('FITAI_API_KEY is required');
    judge = makeFitAiJudge(
      env.FITAI_API_KEY,
      env.FITAI_MODEL || undefined,
      env.FITAI_BASE_URL || undefined
    );
  } else if (provider === 'gemini') {
    if (!env.GEMINI_API_KEY?.trim()) throw new Error('GEMINI_API_KEY is required');
    judge = makeGeminiJudge(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  } else {
    if (!env.ANTHROPIC_API_KEY?.trim()) throw new Error('ANTHROPIC_API_KEY is required');
    judge = makeJudge(
      env.ANTHROPIC_API_KEY,
      env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL
    );
  }
  return {
    labCapUsd,
    checkOptions: {
      modelOff: false,
      timeoutMs,
      judge
    }
  };
}

export interface WorkerRuntimeOptions {
  concurrency: number;
  reservationUsd: number;
}

/** Parallel worker concurrency and spend reservation amount (pa5-interfaces.md 6). */
export function workerRuntimeOptions(
  env: NodeJS.ProcessEnv = process.env
): WorkerRuntimeOptions {
  const concurrency = Number(env.WORKER_CONCURRENCY ?? '1');
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new Error('WORKER_CONCURRENCY must be a positive integer');
  }
  const reservationUsd = Number(env.WORKER_RESERVATION_USD ?? '0.02');
  if (!Number.isFinite(reservationUsd) || reservationUsd < 0) {
    throw new Error('WORKER_RESERVATION_USD must be a non-negative number');
  }
  return { concurrency, reservationUsd };
}
