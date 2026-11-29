import { afterEach, expect, it, vi } from 'vitest';
import { checkSubmission } from '@leetkob/checker';
import { workerModelOptions } from '../src/config';

afterEach(() => vi.unstubAllGlobals());

it('passes a complete student submission through worker options and real checker/Gemini adapter with only HTTP mocked', async () => {
  const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    const prompt = body.contents[0].parts[0].text as string;
    expect(prompt).not.toContain('Student An');
    expect(prompt).not.toContain('Do not use');
    return new Response(
      JSON.stringify({
        responseId: 'test-response-id',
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
                        evidence: [
                          { line: 5, text: '  return fib(n - 1) + fib(n - 2);' }
                        ],
                        reason: null
                      }
                    ]
                  })
                }
              ]
            }
          }
        ],
        usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 30 }
      }),
      { status: 200 }
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  const options = workerModelOptions({ MODEL_OFF: '0', GEMINI_API_KEY: 'test-only' });
  const input = {
    statement: 'Read n and print its Fibonacci number. Use recursion.',
    constraints: [
      { id: 'ban', code: 'C1', text: 'Do not use `std::sort`.' },
      { id: 'recursive', code: 'C2', text: 'Implement Fibonacci recursively.' }
    ],
    code: [
      '// Student An: personal comment',
      '#include <iostream>',
      'int fib(int n) {',
      '  if (n <= 1) return n;',
      '  return fib(n - 1) + fib(n - 2);',
      '}',
      'int main() { int n; std::cin >> n; std::cout << fib(n) << "\\n"; }'
    ].join('\n')
  };
  const result = await checkSubmission(input, options.checkOptions!);
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(result.verdicts).toMatchObject([
    { constraintCode: 'C1', verdict: 'PASS', source: 'HARD_RULE' },
    { constraintCode: 'C2', verdict: 'PASS', source: 'MODEL' }
  ]);
  expect(result.calls).toHaveLength(1);
  expect(result.calls[0]).toMatchObject({
    provider: 'gemini',
    requestId: 'test-response-id',
    inputTokens: 100,
    outputTokens: 30
  });
  const capped = await checkSubmission(input, {
    ...options.checkOptions!,
    labSpentUsd: 3,
    labCapUsd: 3
  });
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(capped.calls).toHaveLength(0);
  expect(capped.verdicts[1]).toMatchObject({
    verdict: 'UNSURE',
    reason: 'lab cost cap reached'
  });
});
