import { describe, expect, it, vi } from 'vitest';
import type { SemanticJudge } from '@leetkob/shared';
import { workerModelOptions } from '../src/config';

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
      workerModelOptions({ MODEL_OFF: '0', CHECKER_PROVIDER: 'gemini' })
    ).toThrow('contract');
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
});
