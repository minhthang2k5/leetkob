import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHttpApi } from './http';
import { createMockApi, MOCK_PASSWORD } from './mock';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PA#6 C2 — classes and members HTTP contract (section 2)', () => {
  it('calls all 5 class endpoints with the expected methods, paths and bodies', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"id":"c3","code":"CSC13114-03","name":"Class 03"}', {
          status: 201
        })
      )
      .mockResolvedValueOnce(
        new Response(
          '{"class":{"id":"c3","code":"CSC13114-03","name":"Class 03"},"tas":[],"students":[]}',
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response('{"id":"u1","name":"TA A","username":"ta.a"}', { status: 200 })
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response('{"id":"u2","name":"SV An","username":"sv.an"}', { status: 200 })
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = createHttpApi(
      () => 'tok',
      () => {}
    );
    await expect(
      client.createClass({ code: 'CSC13114-03', name: 'Class 03' })
    ).resolves.toEqual({ id: 'c3', code: 'CSC13114-03', name: 'Class 03' });
    await expect(client.getClassMembers('c3')).resolves.toMatchObject({
      tas: [],
      students: []
    });
    await expect(client.assignClassTa('c3', 'ta.a')).resolves.toMatchObject({
      username: 'ta.a'
    });
    await client.removeClassTa('c3', 'u1');
    await expect(client.enrollClassStudent('c3', 'sv.an')).resolves.toMatchObject({
      username: 'sv.an'
    });

    const calls = fetchMock.mock.calls as [string, RequestInit][];
    expect(calls.map(([url, init]) => [init.method, url, init.body])).toEqual([
      ['POST', '/v1/classes', '{"code":"CSC13114-03","name":"Class 03"}'],
      ['GET', '/v1/classes/c3/members', undefined],
      ['POST', '/v1/classes/c3/tas', '{"username":"ta.a"}'],
      ['DELETE', '/v1/classes/c3/tas/u1', undefined],
      ['POST', '/v1/classes/c3/students', '{"username":"sv.an"}']
    ]);
  });
});

describe('PA#6 C2 — classes and members mock API', () => {
  it('lets admin create a class, assign/remove a TA and enroll a student', async () => {
    let token: string | null = null;
    const mock = createMockApi(() => token);
    const login = await mock.login('admin', MOCK_PASSWORD);
    token = login.token;

    const created = await mock.createClass({ code: 'CSC13114-99', name: 'Demo 99' });
    expect(created.code).toBe('CSC13114-99');

    const ta = await mock.assignClassTa(created.id, 'ta.a');
    expect(ta.username).toBe('ta.a');

    const student = await mock.enrollClassStudent(created.id, 'sv.an');
    expect(student.username).toBe('sv.an');

    const before = await mock.getClassMembers(created.id);
    expect(before.tas.map((m) => m.username)).toEqual(['ta.a']);
    expect(before.students.map((m) => m.username)).toEqual(['sv.an']);

    await mock.removeClassTa(created.id, ta.id);
    const after = await mock.getClassMembers(created.id);
    expect(after.tas).toEqual([]);
  });
});
