import { describe, expect, it, vi } from 'vitest';
import type { SemanticJudge } from '@leetkob/shared';
import { workerModelOptions, workerRuntimeOptions } from '../src/config';

describe('deployment model configuration', () => {
  it('defaults off even when a key is present, without constructing an adapter', () => {
    const factory = vi.fn();
    expect(workerModelOptions({ ANTHROPIC_API_KEY: 'test-only' }, factory)).toMatchObject(
      {
        labCapUsd: 3,
        checkOptions: { modelOff: true, timeoutMs: 30000 }
      }
    );
    expect(factory).not.toHaveBeenCalled();
  });
  it('requires an explicit supported mode, provider and key', () => {
    expect(() => workerModelOptions({ MODEL_OFF: 'false' })).toThrow('MODEL_OFF');
    expect(() => workerModelOptions({ MODEL_OFF: '0' })).toThrow('ANTHROPIC_API_KEY');
    expect(() =>
      workerModelOptions({ MODEL_OFF: '0', CHECKER_PROVIDER: 'unknown' })
    ).toThrow('CHECKER_PROVIDER');
  });
  it('wires the injected adapter and configured limits without making a model call', () => {
    const judge = { judge: vi.fn() } as SemanticJudge;
    const factory = vi.fn(() => judge);
    const options = workerModelOptions(
      {
        MODEL_OFF: '0',
        ANTHROPIC_API_KEY: 'test-only',
        ANTHROPIC_MODEL: 'fixture-model',
        CHECKER_LAB_COST_CAP_USD: '0.75',
        CHECKER_TIMEOUT_MS: '1234'
      },
      factory
    );
    expect(factory).toHaveBeenCalledWith('test-only', 'fixture-model');
    expect(options).toEqual({
      labCapUsd: 0.75,
      checkOptions: { modelOff: false, timeoutMs: 1234, judge }
    });
    expect(judge.judge).not.toHaveBeenCalled();
  });
  it('rejects invalid limits rather than silently enabling an unintended budget', () => {
    expect(() => workerModelOptions({ CHECKER_LAB_COST_CAP_USD: '-1' })).toThrow('cap');
    expect(() => workerModelOptions({ CHECKER_LAB_COST_CAP_USD: 'NaN' })).toThrow('cap');
    expect(() => workerModelOptions({ CHECKER_TIMEOUT_MS: '0' })).toThrow('timeout');
  });
  it('keeps Gemini offline even when both provider keys are configured', () => {
    const anthropic = vi.fn();
    const gemini = vi.fn();
    expect(
      workerModelOptions(
        {
          CHECKER_PROVIDER: 'gemini',
          GEMINI_API_KEY: 'test-only',
          GEMINI_MODEL: 'fixture-model',
          ANTHROPIC_API_KEY: 'other-test-only'
        },
        anthropic,
        gemini
      ).checkOptions?.modelOff
    ).toBe(true);
    expect(anthropic).not.toHaveBeenCalled();
    expect(gemini).not.toHaveBeenCalled();
  });
  it('requires the selected Gemini key without falling back to Anthropic', () => {
    const env = {
      MODEL_OFF: '0',
      CHECKER_PROVIDER: 'gemini',
      ANTHROPIC_API_KEY: 'other-test-only'
    };
    expect(() => workerModelOptions(env)).toThrow('GEMINI_API_KEY');
  });
  it('matches CLI auto selection with only a Gemini key and leaves the model optional', () => {
    const judge = { judge: vi.fn() } as SemanticJudge;
    const anthropic = vi.fn();
    const gemini = vi.fn(() => judge);
    expect(
      workerModelOptions(
        { MODEL_OFF: '0', GEMINI_API_KEY: 'test-only' },
        anthropic,
        gemini
      ).checkOptions?.judge
    ).toBe(judge);
    expect(gemini).toHaveBeenCalledWith('test-only', undefined);
    expect(anthropic).not.toHaveBeenCalled();
  });
  it('matches CLI Anthropic preference in auto mode with both keys', () => {
    const judge = { judge: vi.fn() } as SemanticJudge;
    const anthropic = vi.fn(() => judge);
    const gemini = vi.fn();
    workerModelOptions(
      {
        MODEL_OFF: '0',
        CHECKER_PROVIDER: 'auto',
        ANTHROPIC_API_KEY: 'anthropic-test',
        GEMINI_API_KEY: 'gemini-test'
      },
      anthropic,
      gemini
    );
    expect(anthropic).toHaveBeenCalledOnce();
    expect(gemini).not.toHaveBeenCalled();
  });
  it('selects only the configured Gemini factory and preserves limits', () => {
    const judge = { judge: vi.fn() } as SemanticJudge;
    const anthropic = vi.fn();
    const gemini = vi.fn(() => judge);
    const options = workerModelOptions(
      {
        MODEL_OFF: '0',
        CHECKER_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'test-only',
        GEMINI_MODEL: 'fixture-model',
        ANTHROPIC_API_KEY: 'other-test-only',
        CHECKER_LAB_COST_CAP_USD: '0.5',
        CHECKER_TIMEOUT_MS: '5000'
      },
      anthropic,
      gemini
    );
    expect(options).toEqual({
      labCapUsd: 0.5,
      checkOptions: { modelOff: false, timeoutMs: 5000, judge }
    });
    expect(gemini).toHaveBeenCalledWith('test-only', 'fixture-model');
    expect(anthropic).not.toHaveBeenCalled();
    expect(judge.judge).not.toHaveBeenCalled();
  });

  it('selects FIT-AI (OpenAiCompatJudge) when CHECKER_PROVIDER=fitai or only FITAI_API_KEY is set', () => {
    const judge = { judge: vi.fn() } as SemanticJudge;
    const anthropic = vi.fn();
    const gemini = vi.fn();
    const fitai = vi.fn(() => judge);
    const options = workerModelOptions(
      {
        MODEL_OFF: '0',
        CHECKER_PROVIDER: 'fitai',
        FITAI_API_KEY: 'fitai-test-key',
        FITAI_MODEL: 'Qwen-27B',
        FITAI_BASE_URL: 'https://api-fit.hcmus.edu.vn/v1'
      },
      anthropic,
      gemini,
      fitai
    );
    expect(options.checkOptions?.judge).toBe(judge);
    expect(fitai).toHaveBeenCalledWith(
      'fitai-test-key',
      'Qwen-27B',
      'https://api-fit.hcmus.edu.vn/v1'
    );
    expect(anthropic).not.toHaveBeenCalled();
    expect(gemini).not.toHaveBeenCalled();

    expect(() =>
      workerModelOptions({ MODEL_OFF: '0', CHECKER_PROVIDER: 'fitai' })
    ).toThrow('FITAI_API_KEY');
  });
});

describe('worker parallel runtime configuration', () => {
  it('defaults concurrency to 1 and reservationUsd to 0.02', () => {
    expect(workerRuntimeOptions({})).toEqual({
      concurrency: 1,
      reservationUsd: 0.02
    });
  });

  it('parses configured positive concurrency and non-negative reservationUsd', () => {
    expect(
      workerRuntimeOptions({ WORKER_CONCURRENCY: '4', WORKER_RESERVATION_USD: '0.05' })
    ).toEqual({
      concurrency: 4,
      reservationUsd: 0.05
    });
    expect(
      workerRuntimeOptions({ WORKER_CONCURRENCY: '2', WORKER_RESERVATION_USD: '0' })
    ).toEqual({
      concurrency: 2,
      reservationUsd: 0
    });
  });

  it('rejects invalid WORKER_CONCURRENCY or WORKER_RESERVATION_USD', () => {
    expect(() => workerRuntimeOptions({ WORKER_CONCURRENCY: '0' })).toThrow(
      'WORKER_CONCURRENCY'
    );
    expect(() => workerRuntimeOptions({ WORKER_CONCURRENCY: '1.5' })).toThrow(
      'WORKER_CONCURRENCY'
    );
    expect(() => workerRuntimeOptions({ WORKER_CONCURRENCY: 'abc' })).toThrow(
      'WORKER_CONCURRENCY'
    );
    expect(() => workerRuntimeOptions({ WORKER_RESERVATION_USD: '-0.01' })).toThrow(
      'WORKER_RESERVATION_USD'
    );
    expect(() => workerRuntimeOptions({ WORKER_RESERVATION_USD: 'NaN' })).toThrow(
      'WORKER_RESERVATION_USD'
    );
  });
});
