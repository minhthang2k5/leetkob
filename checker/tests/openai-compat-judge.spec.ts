import { describe, expect, it, vi } from 'vitest';
import {
  calculateFitAiCostUsd,
  DEFAULT_FITAI_BASE_URL,
  DEFAULT_FITAI_MODEL,
  OpenAiCompatJudge
} from '../src/openai-compat-judge';
import type { SemanticRequest } from '@leetkob/shared';

const SAMPLE_REQ: SemanticRequest = {
  statement: 'Implement merge sort recursively.',
  constraints: [{ id: 'c1', code: 'C2', text: 'Implement merge sort recursively' }],
  code: 'void mergeSort(int l, int r) {\n  if (l >= r) return;\n}'
};

describe('OpenAiCompatJudge (FIT-AI / Qwen)', () => {
  it('throws if FITAI_API_KEY is missing', () => {
    const prev = process.env.FITAI_API_KEY;
    delete process.env.FITAI_API_KEY;
    try {
      expect(() => new OpenAiCompatJudge({})).toThrow('FITAI_API_KEY');
    } finally {
      if (prev !== undefined) process.env.FITAI_API_KEY = prev;
    }
  });

  it('calls /chat/completions with Bearer auth and parses strict JSON verdicts + usage', async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe(`${DEFAULT_FITAI_BASE_URL}/chat/completions`);
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer fake-fitai-key');
      const sent = JSON.parse(String(init?.body));
      expect(sent.model).toBe(DEFAULT_FITAI_MODEL);
      expect(sent.temperature).toBe(0);
      expect(sent.response_format.type).toBe('json_schema');
      expect(sent.response_format.json_schema.strict).toBe(true);

      return new Response(
        JSON.stringify({
          id: 'chatcmpl-fitai-123',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  verdicts: [
                    {
                      constraintCode: 'C2',
                      verdict: 'PASS',
                      evidence: [{ line: 1, text: 'void mergeSort(int l, int r) {' }],
                      reason: null
                    }
                  ]
                })
              }
            }
          ],
          usage: {
            prompt_tokens: 500,
            completion_tokens: 80
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const judge = new OpenAiCompatJudge({ apiKey: 'fake-fitai-key', fetchFn });
    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 5000 });

    expect(res.call.status).toBe('OK');
    expect(res.call.provider).toBe('fitai');
    expect(res.call.model).toBe('Qwen-27B');
    expect(res.call.requestId).toBe('chatcmpl-fitai-123');
    expect(res.call.inputTokens).toBe(500);
    expect(res.call.outputTokens).toBe(80);
    expect(res.call.costUsd).toBe(calculateFitAiCostUsd(500, 80));
    expect(res.raw).toEqual({
      verdicts: [
        {
          constraintCode: 'C2',
          verdict: 'PASS',
          evidence: [{ line: 1, text: 'void mergeSort(int l, int r) {' }],
          reason: null
        }
      ]
    });
  });

  it('returns API_ERROR on HTTP 422 budget exceeded or 401 without throwing', async () => {
    const fetchFn = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: { message: 'Budget has been exceeded' } }),
        {
          status: 422,
          headers: { 'x-request-id': 'req-422' }
        }
      );
    }) as unknown as typeof fetch;

    const judge = new OpenAiCompatJudge({ apiKey: 'fake-fitai-key', fetchFn });
    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 5000 });

    expect(res.raw).toBeNull();
    expect(res.call.status).toBe('API_ERROR');
    expect(res.call.requestId).toBe('req-422');
    expect(res.call.costUsd).toBe(0);
  });

  it('returns TIMEOUT when request exceeds timeoutMs', async () => {
    const fetchFn = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
    ) as unknown as typeof fetch;

    const judge = new OpenAiCompatJudge({ apiKey: 'fake-fitai-key', fetchFn });
    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 25 });

    expect(res.raw).toBeNull();
    expect(res.call.status).toBe('TIMEOUT');
  });
});
