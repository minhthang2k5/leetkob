import { describe, expect, it } from 'vitest';
import { GeminiJudge, OpenAiCompatJudge } from '@leetkob/checker';
import { workerModelOptions } from '../src/config';

describe('PA#6 C4 (FU-4) — worker enables bounded short retry by default', () => {
  it('configures OpenAiCompatJudge with bounded short retries when FIT-AI is selected', () => {
    const opts = workerModelOptions({
      MODEL_OFF: '0',
      CHECKER_PROVIDER: 'fitai',
      FITAI_API_KEY: 'test-fitai-key'
    });
    const judge = opts.checkOptions?.judge as unknown as {
      maxRetries: number;
      retryDelayMs: number;
      maxRetryDelayMs: number;
    };
    expect(judge).toBeInstanceOf(OpenAiCompatJudge);
    expect(judge.maxRetries).toBe(2);
    expect(judge.retryDelayMs).toBe(500);
    expect(judge.maxRetryDelayMs).toBe(4000);
  });

  it('configures GeminiJudge with bounded short retries when Gemini is selected', () => {
    const opts = workerModelOptions({
      MODEL_OFF: '0',
      CHECKER_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'test-gemini-key'
    });
    const judge = opts.checkOptions?.judge as unknown as {
      maxRetries: number;
      retryDelayMs: number;
      maxRetryDelayMs: number;
    };
    expect(judge).toBeInstanceOf(GeminiJudge);
    expect(judge.maxRetries).toBe(2);
    expect(judge.retryDelayMs).toBe(500);
    expect(judge.maxRetryDelayMs).toBe(4000);
  });
});
