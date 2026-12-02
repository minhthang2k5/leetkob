import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi, MOCK_PASSWORD } from './mock';
import { ApiError, describeProblem } from './problem';
import type { Api } from './types';

// The mock is what the UI is built against until the backend exists, so it must keep the
// rules the UI relies on. These tests pin those rules; they say nothing about the checker.

let token: string | null = null;
let api: Api;

async function as(username: string) {
  token = null;
  token = (await api.login(username, MOCK_PASSWORD)).token;
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  token = null;
  api = createMockApi(() => token);
});
afterEach(() => vi.useRealTimers());

async function firstLabOf(username: string) {
  await as(username);
  const me = await api.me();
  const labs = await api.listLabs(me.classes[0].id);
  return { me, lab: labs[0] };
}

describe('mock API keeps the server rules the UI relies on', () => {
  it('requires evidence for override violation and persists TA evidence through a later confirmation', async () => {
    const { lab } = await firstLabOf('ta.a');
    const queue = await api.getReviewQueue(lab.id);
    const item = queue.items.find((i) =>
      i.verdicts.some((v) => v.verdict === 'UNSURE' && !v.isReviewed)
    )!;
    const verdict = item.verdicts.find((v) => v.verdict === 'UNSURE' && !v.isReviewed)!;
    expect(verdict.requiresReview).toBe(true);
    // TA cites the insertion-sort loop in this complete submitted program, not a placeholder line.
    const line =
      item.code.split('\n').findIndex((text) => text.includes('while (j > 0')) + 1;
    expect(line).toBeGreaterThan(0);
    const evidence = [{ line, text: item.code.split('\n')[line - 1] }];
    await expect(
      api.review(verdict.id, 'OVERRIDDEN_VIOLATION', 'checked source')
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_REQUEST' });
    const before = await api.getReviewQueue(lab.id);
    expect(before.pendingCount).toBe(queue.pendingCount);
    const saved = await api.review(
      verdict.id,
      'OVERRIDDEN_VIOLATION',
      'checked source',
      evidence
    );
    expect(saved).toMatchObject({
      isReviewed: true,
      decision: 'OVERRIDDEN_VIOLATION',
      evidence,
      verdict: verdict.verdict
    });
    expect((await api.getReviewQueue(lab.id)).pendingCount).toBe(queue.pendingCount - 1);
    evidence[0].text = 'caller mutation must not overwrite stored evidence';
    const confirmed = await api.review(verdict.id, 'CONFIRMED');
    expect(confirmed.evidence).toEqual([{ line, text: item.code.split('\n')[line - 1] }]);
  });

  it.each(
    [
      [],
      [{ line: 0, text: 'invalid' }],
      [{ line: 1.5, text: 'invalid' }],
      [{ line: 1000000, text: 'outside source' }],
      [{ line: 1, text: '   ' }],
      [{ line: 1, text: 'x'.repeat(501) }],
      Array.from({ length: 21 }, () => ({ line: 1, text: 'too many' }))
    ].map((evidence) => ({ evidence }))
  )('does not save invalid review evidence $evidence', async ({ evidence }) => {
    const { lab } = await firstLabOf('ta.a');
    const queue = await api.getReviewQueue(lab.id);
    const verdict = queue.items.flatMap((i) => i.verdicts).find((v) => !v.isReviewed)!;
    await expect(
      api.review(verdict.id, 'OVERRIDDEN_VIOLATION', undefined, evidence)
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_REQUEST' });
    const after = await api.getReviewQueue(lab.id);
    expect(after.pendingCount).toBe(queue.pendingCount);
    expect(
      after.items.flatMap((i) => i.verdicts).find((v) => v.id === verdict.id)?.isReviewed
    ).toBe(false);
  });

  // Contract B.2: a failed login is 401 invalid-credentials, not unauthorized.
  it('rejects a wrong password with INVALID_CREDENTIALS', async () => {
    await expect(api.login('ta.a', 'wrong')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS'
    });
  });

  it('refuses a TA of another class with FORBIDDEN', async () => {
    const { lab } = await firstLabOf('ta.a');
    await as('ta.b');
    await expect(api.getReviewQueue(lab.id)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN'
    });
  });

  it('never gives a student the review queue', async () => {
    const { lab } = await firstLabOf('sv.an');
    await expect(api.getReviewQueue(lab.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('hides the tests from a student and shows only their own submissions', async () => {
    const { lab } = await firstLabOf('sv.an');
    expect((await api.getLab(lab.id)).tests).toEqual([]);
    const mine = await api.listSubmissions(lab.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].studentName).toBeUndefined();
  });

  it('moves a new submission from QUEUED to JUDGED', async () => {
    const { lab } = await firstLabOf('sv.an');
    const s = await api.submit(lab.id, 'int main() { return 0; }');
    expect(s.status).toBe('QUEUED');
    vi.advanceTimersByTime(4000);
    expect((await api.getSubmission(s.id)).status).toBe('JUDGED');
  });

  it('refuses to publish while a verdict needs review, then publishes once all are reviewed', async () => {
    const { lab } = await firstLabOf('ta.a');
    const queue = await api.getReviewQueue(lab.id);
    expect(queue.pendingCount).toBeGreaterThan(0);
    await expect(api.publish(lab.id)).rejects.toMatchObject({
      status: 409,
      code: 'REVIEWS_PENDING'
    });

    for (const v of queue.items
      .flatMap((i) => i.verdicts)
      .filter((x) => x.requiresReview)) {
      await api.review(v.id, 'CONFIRMED');
    }
    expect((await api.getReviewQueue(lab.id)).pendingCount).toBe(0);
    const receipt = await api.publish(lab.id);
    expect(receipt.status).toBe('PUBLISHED');
  });

  it('gives staff card stats whose pending count matches the review queue', async () => {
    const { lab } = await firstLabOf('ta.a');
    const queue = await api.getReviewQueue(lab.id);
    const card = (await api.listLabs(lab.classId)).find((l) => l.id === lab.id)!;
    expect(card.mine).toBeUndefined();
    expect(card.stats!.requiredReviews - card.stats!.reviewedRequired).toBe(
      queue.pendingCount
    );
  });

  it('shows a student their marks only after publish: 10 minus the deductions', async () => {
    const { lab } = await firstLabOf('sv.an');
    await expect(api.getResults(lab.id)).rejects.toMatchObject({
      status: 409,
      code: 'RESULTS_NOT_PUBLISHED'
    });

    await as('ta.a');
    const queue = await api.getReviewQueue(lab.id);
    for (const v of queue.items
      .flatMap((i) => i.verdicts)
      .filter((x) => x.requiresReview)) {
      await api.review(v.id, 'CONFIRMED');
    }
    await api.publish(lab.id);

    await as('sv.an');
    const { items } = await api.getResults(lab.id);
    expect(items).toHaveLength(1);
    const [mine] = items;
    if (mine.status === 'SCORED') {
      const deducted = mine.constraints.reduce((sum, c) => sum + c.deducted, 0);
      expect(mine.totalDeduction).toBe(deducted);
      expect(mine.score).toBe(Math.max(0, 10 - deducted));
      // Only the final outcome reaches the student, never the model's own verdict.
      expect(JSON.stringify(mine)).not.toMatch(/"verdict"|"source"|UNSURE/);
    } else {
      expect(mine.score).toBeNull();
    }
    const card = (await api.listLabs(lab.classId)).find((l) => l.id === lab.id)!;
    expect(card.stats).toBeUndefined();
    expect(card.mine!.score).toBe(mine.score);
  });

  it('gives a submission its code on its own route only; a peer gets 404', async () => {
    const { lab } = await firstLabOf('sv.an');
    const code = '#include <iostream>\nint main() { return 0; }\n';
    const sent = await api.submit(lab.id, code);

    const list = await api.listSubmissions(lab.id);
    expect(list.every((s) => !('code' in s))).toBe(true);
    expect((await api.getSubmission(sent.id)).code).toBe(code);

    await as('sv.binh');
    await expect(api.getSubmission(sent.id)).rejects.toMatchObject({
      status: 404,
      code: 'SUBMISSION_NOT_FOUND'
    });
  });

  it('cites evidence lines that exist in the submitted code', async () => {
    const { lab } = await firstLabOf('ta.a');
    const queue = await api.getReviewQueue(lab.id);
    for (const item of queue.items) {
      const lines = item.code.split('\n');
      for (const e of item.verdicts.flatMap((v) => v.evidence)) {
        expect(lines[e.line - 1]).toBe(e.text);
      }
    }
  });
});

describe('describeProblem', () => {
  it('tells the person what to do, keyed on the code, not the title', () => {
    const err = new ApiError({
      type: 'x',
      title: 'whatever',
      status: 409,
      code: 'REVIEWS_PENDING'
    });
    expect(describeProblem(err)).toMatch(/review/i);
  });

  it('says a failed login is a wrong username or password', () => {
    const err = new ApiError({
      type: 'x',
      title: 'Invalid credentials',
      status: 401,
      code: 'INVALID_CREDENTIALS',
      instance: '/v1/auth/login'
    });
    expect(describeProblem(err)).toBe('Sai tên đăng nhập hoặc mật khẩu.');
  });

  it('hides deductions from a student, like the server', async () => {
    const { lab } = await firstLabOf('sv.an');
    const seen = await api.getLab(lab.id);
    expect(seen.tests).toEqual([]);
    expect(seen.constraints.every((c) => !('deduction' in c))).toBe(true);
  });

  it('turns Retry-After into minutes for a 429', () => {
    const err = new ApiError({
      type: 'x',
      title: 'Too many submissions',
      status: 429,
      code: 'RATE_LIMITED',
      retryAfter: 125
    });
    expect(describeProblem(err)).toBe(
      'Bạn đã nộp 5 lần trong 10 phút. Thử lại sau khoảng 3 phút.'
    );
  });
});
