import { AnthropicJudge, DEFAULT_ANTHROPIC_MODEL, GeminiJudge } from '@leetkob/checker';
import type { SemanticJudge } from '@leetkob/shared';
import type { WorkerOptions } from './runner';

type JudgeFactory = (apiKey: string, model?: string) => SemanticJudge;

/** Explicit opt-in to provider calls; never infer permission from a key's presence. */
export function workerModelOptions(
  env: NodeJS.ProcessEnv = process.env,
  makeJudge: JudgeFactory = (apiKey, model) => new AnthropicJudge({ apiKey, model }),
  makeGeminiJudge: JudgeFactory = (apiKey, model) => new GeminiJudge({ apiKey, model })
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
  const selection = env.CHECKER_PROVIDER ?? 'auto';
  if (!['auto', 'anthropic', 'gemini'].includes(selection))
    throw new Error('CHECKER_PROVIDER must be auto, anthropic or gemini');
  const provider =
    selection === 'auto'
      ? env.GEMINI_API_KEY && !env.ANTHROPIC_API_KEY
        ? 'gemini'
        : 'anthropic'
      : selection;
  let judge: SemanticJudge;
  if (provider === 'gemini') {
    if (!env.GEMINI_API_KEY?.trim()) throw new Error('GEMINI_API_KEY is required');
    judge = makeGeminiJudge(env.GEMINI_API_KEY, env.GEMINI_MODEL);
  } else if (provider === 'anthropic') {
    if (!env.ANTHROPIC_API_KEY?.trim()) throw new Error('ANTHROPIC_API_KEY is required');
    judge = makeJudge(
      env.ANTHROPIC_API_KEY,
      env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL
    );
  } else {
    throw new Error('CHECKER_PROVIDER must be anthropic or gemini');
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
