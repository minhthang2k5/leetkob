import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SemanticRequest } from '@leetkob/shared';
import { GeminiJudge } from '../src/gemini-judge';
import { OpenAiCompatJudge } from '../src/openai-compat-judge';
import { withLogContext } from '../src/otlp-log';

const CANARY_KEY = 'PA4_OFFLINE_KEY_CANARY_9f8a7b6c';
const PROMPT_MARKER = 'PA4_PROMPT_MARKER_3d4e5f6a';

const SAMPLE_REQ: SemanticRequest = {
  statement: `Compute a recursive sum. Marker: ${PROMPT_MARKER}`,
  constraints: [{ id: 'offline-c1', code: 'C1', text: 'Use recursion.' }],
  code: 'int sum(int n){return n ? n + sum(n-1) : 0;}'
};

describe('GeminiJudge production logging hygiene (N1-04)', () => {
  let prevNodeEnv: string | undefined;
  let captured: string[];
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    captured = [];
    errorSpy = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      captured.push(args.map(String).join(' '));
    });
  });

  afterEach(() => {
    errorSpy.mockRestore();
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
  });

  it.each([400, 401, 403, 429, 500, 503])(
    'HTTP %i error logs only allowlisted metadata without key or prompt markers',
    async (status) => {
      const judge = new GeminiJudge({
        apiKey: CANARY_KEY,
        maxRetries: 0,
        fetchFn: async () =>
          new Response(
            JSON.stringify({
              error: {
                message: `Rejected credential ${CANARY_KEY} while echoing ${PROMPT_MARKER}`
              }
            }),
            { status }
          )
      });

      const result = await judge.judge(SAMPLE_REQ, { timeoutMs: 1000 });

      expect(result.call.status).toBe('API_ERROR');
      expect(captured).toHaveLength(1);
      const parsed = JSON.parse(captured[0]);
      expect(parsed).toMatchObject({
        level: 'warn',
        service: 'worker',
        msg: 'model.http_error',
        provider: 'gemini',
        status
      });
      expect(typeof parsed.time).toBe('string');
      expect(captured.some((line) => line.includes(CANARY_KEY))).toBe(false);
      expect(captured.some((line) => line.includes(PROMPT_MARKER))).toBe(false);
    }
  );

  it('puts the submission id on every model line, and never in what is sent (7.4)', async () => {
    const sent: string[] = [];
    const fetchFn = async (_url: unknown, init?: RequestInit) => {
      sent.push(String(init?.body));
      return new Response('{}', { status: 429, headers: { 'Retry-After': '0' } });
    };
    const options = { apiKey: CANARY_KEY, maxRetries: 1, retryDelayMs: 1, fetchFn };
    const judges = [new GeminiJudge(options), new OpenAiCompatJudge(options)];

    // Two jobs at once: neither may borrow the other's id.
    await Promise.all(
      judges.map((judge, i) =>
        withLogContext({ submissionId: `sub-${i}` }, () =>
          judge.judge(SAMPLE_REQ, { timeoutMs: 5000 })
        )
      )
    );

    const lines = captured.map((line) => JSON.parse(line));
    expect(lines).toHaveLength(4);
    for (const [i, provider] of ['gemini', 'fitai'].entries())
      expect(
        lines
          .filter((l) => l.provider === provider)
          .map((l) => [l.msg, l.submissionId])
          .sort()
      ).toEqual([
        ['model.http_error', `sub-${i}`],
        ['model.rate_limit_retry', `sub-${i}`]
      ]);
    expect(sent.join()).not.toContain('sub-');
  });

  it('HTTP 429 retry then 200 success never leaks key or prompt markers to logs', async () => {
    let calls = 0;
    const judge = new GeminiJudge({
      apiKey: CANARY_KEY,
      maxRetries: 1,
      retryDelayMs: 1,
      fetchFn: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(
            JSON.stringify({
              error: { message: `Rate limited ${CANARY_KEY} ${PROMPT_MARKER}` }
            }),
            { status: 429 }
          );
        }
        return new Response(
          JSON.stringify({
            responseId: 'resp-ok-1',
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        verdicts: [
                          {
                            constraintCode: 'C1',
                            verdict: 'PASS',
                            evidence: [],
                            reason: null
                          }
                        ]
                      })
                    }
                  ]
                }
              }
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 }
          }),
          { status: 200 }
        );
      }
    });

    const result = await judge.judge(SAMPLE_REQ, { timeoutMs: 2000 });

    expect(result.call.status).toBe('OK');
    expect(captured.some((line) => line.includes(CANARY_KEY))).toBe(false);
    expect(captured.some((line) => line.includes(PROMPT_MARKER))).toBe(false);
  });

  it('HTTP 200 success writes nothing to stderr and never leaks markers', async () => {
    const judge = new GeminiJudge({
      apiKey: CANARY_KEY,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            responseId: 'resp-ok-2',
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        verdicts: [
                          {
                            constraintCode: 'C1',
                            verdict: 'PASS',
                            evidence: [],
                            reason: null
                          }
                        ]
                      })
                    }
                  ]
                }
              }
            ],
            usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 6 }
          }),
          { status: 200 }
        )
    });

    const result = await judge.judge(SAMPLE_REQ, { timeoutMs: 1000 });

    expect(result.call.status).toBe('OK');
    expect(captured).toEqual([]);
  });

  it('transport error returns API_ERROR without logging exception message containing markers', async () => {
    const judge = new GeminiJudge({
      apiKey: CANARY_KEY,
      fetchFn: async () => {
        throw new Error(
          `ECONNRESET header x-goog-api-key=${CANARY_KEY} body=${PROMPT_MARKER}`
        );
      }
    });

    const result = await judge.judge(SAMPLE_REQ, { timeoutMs: 1000 });

    expect(result.call.status).toBe('API_ERROR');
    expect(captured).toEqual([]);
    expect(captured.some((line) => line.includes(CANARY_KEY))).toBe(false);
    expect(captured.some((line) => line.includes(PROMPT_MARKER))).toBe(false);
  });
});
