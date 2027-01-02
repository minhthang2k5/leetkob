import { describe, expect, it, vi } from 'vitest';
import type { SemanticRequest } from '@leetkob/shared';
import { GeminiJudge } from '../src/gemini-judge';
import { OpenAiCompatJudge } from '../src/openai-compat-judge';

const SAMPLE_REQ: SemanticRequest = {
  statement: 'Implement merge sort recursively.',
  constraints: [{ id: 'c1', code: 'C2', text: 'Use recursion.' }],
  code: 'void mergeSort(int l, int r) {\n  if (l >= r) return;\n}'
};

function fitAiOkResponse() {
  return new Response(
    JSON.stringify({
      id: 'chatcmpl-retry-ok',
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
      usage: { prompt_tokens: 120, completion_tokens: 30 }
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

function geminiOkResponse() {
  return new Response(
    JSON.stringify({
      responseId: 'gem-retry-ok',
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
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
            ]
          }
        }
      ],
      usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 }
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

describe('PA#6 C4 (FU-4) — bounded abort-aware retry on transient model errors', () => {
  it('OpenAiCompatJudge retries HTTP 429 and 503 and succeeds within timeout', async () => {
    const statuses = [429, 503, 200];
    let idx = 0;
    const fetchFn = vi.fn(async () => {
      const status = statuses[idx++];
      if (status === 200) return fitAiOkResponse();
      return new Response('{}', { status });
    }) as unknown as typeof fetch;

    const judge = new OpenAiCompatJudge({
      apiKey: 'fake-key',
      maxRetries: 2,
      retryDelayMs: 5,
      maxRetryDelayMs: 20,
      fetchFn
    });

    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 2000 });
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(res.call.status).toBe('OK');
    expect(res.call.requestId).toBe('chatcmpl-retry-ok');
  });

  it('GeminiJudge retries HTTP 503 and succeeds within timeout', async () => {
    let calls = 0;
    const fetchFn = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return new Response('{}', { status: 503 });
      return geminiOkResponse();
    }) as unknown as typeof fetch;

    const judge = new GeminiJudge({
      apiKey: 'fake-key',
      maxRetries: 2,
      retryDelayMs: 5,
      maxRetryDelayMs: 20,
      fetchFn
    });

    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 2000 });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(res.call.status).toBe('OK');
    expect(res.call.requestId).toBe('gem-retry-ok');
  });

  it('does not retry non-transient HTTP 400 or 422 errors', async () => {
    const fetchFn = vi.fn(
      async () => new Response('{}', { status: 422 })
    ) as unknown as typeof fetch;

    const judge = new OpenAiCompatJudge({
      apiKey: 'fake-key',
      maxRetries: 2,
      retryDelayMs: 5,
      maxRetryDelayMs: 20,
      fetchFn
    });

    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 2000 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(res.call.status).toBe('API_ERROR');
  });

  it('aborts promptly during backoff sleep when timeoutMs expires', async () => {
    const fetchFn = vi.fn(
      async () => new Response('{}', { status: 429 })
    ) as unknown as typeof fetch;

    const judge = new OpenAiCompatJudge({
      apiKey: 'fake-key',
      maxRetries: 2,
      retryDelayMs: 5_000,
      maxRetryDelayMs: 5_000,
      fetchFn
    });

    const started = Date.now();
    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 40 });
    const elapsed = Date.now() - started;

    expect(res.call.status).toBe('TIMEOUT');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(elapsed).toBeLessThan(1000);
  });

  it('GeminiJudge aborts promptly during backoff sleep when timeoutMs expires', async () => {
    const fetchFn = vi.fn(
      async () => new Response('{}', { status: 503 })
    ) as unknown as typeof fetch;

    const judge = new GeminiJudge({
      apiKey: 'fake-key',
      maxRetries: 2,
      retryDelayMs: 5_000,
      maxRetryDelayMs: 5_000,
      fetchFn
    });

    const started = Date.now();
    const res = await judge.judge(SAMPLE_REQ, { timeoutMs: 40 });
    const elapsed = Date.now() - started;

    expect(res.call.status).toBe('TIMEOUT');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(elapsed).toBeLessThan(1000);
  });
});
