import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from './http';

afterEach(() => vi.unstubAllGlobals());

describe('review HTTP contract B.6', () => {
  it('sends the TA evidence with an override, including the exact source text', async () => {
    const evidence = [{ line: 3, text: '  std::sort(a.begin(), a.end());' }];
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await createHttpApi(
      () => 'test-session',
      () => {}
    ).review('verdict-id', 'OVERRIDDEN_VIOLATION', 'TA checked line 3', evidence);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/v1/verdicts/verdict-id/review');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer test-session',
      'Content-Type': 'application/json'
    });
    expect(JSON.parse(String(init.body))).toEqual({
      decision: 'OVERRIDDEN_VIOLATION',
      note: 'TA checked line 3',
      evidence
    });
  });

  it.each(['CONFIRMED', 'OVERRIDDEN_PASS'] as const)(
    '%s omits evidence when none was supplied',
    async (decision) => {
      const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      await createHttpApi(
        () => null,
        () => {}
      ).review('verdict-id', decision);
      const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(JSON.parse(String(init.body))).toEqual({ decision });
    }
  );

  it('preserves the backend evidence validation error instead of treating it as a saved review', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            type: 'https://leetkob.example/problems/invalid-request',
            title: 'Invalid request',
            status: 400,
            code: 'INVALID_REQUEST',
            instance: '/v1/verdicts/verdict-id/review',
            errors: [
              { pointer: '/evidence', detail: 'At least 1 evidence line is required.' }
            ]
          }),
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } }
        )
    );
    await expect(
      createHttpApi(
        () => null,
        () => {}
      ).review('verdict-id', 'OVERRIDDEN_VIOLATION')
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_REQUEST',
      problem: { errors: [{ pointer: '/evidence', detail: expect.any(String) }] }
    });
  });
});

describe('constraint edits HTTP contract (pa6-interfaces.md section 5)', () => {
  it('sends PATCH with only the given fields, and DELETE, which answers 204', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"revision":2}', { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    const client = createHttpApi(
      () => null,
      () => {}
    );
    await expect(
      client.editConstraint('lab-id', 'c-id', { deduction: 1 })
    ).resolves.toEqual({ revision: 2 });
    await client.deleteConstraint('lab-id', 'c-id');
    const calls = fetchMock.mock.calls as [string, RequestInit][];
    expect(calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ['PATCH', '/v1/labs/lab-id/constraints/c-id', '{"deduction":1}'],
      ['DELETE', '/v1/labs/lab-id/constraints/c-id', undefined]
    ]);
  });
});
