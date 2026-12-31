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
  it('requires evidence for override violation and persists TA evidence through a later decision', async () => {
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
    // An UNSURE is decided again, never confirmed (FAQ-09); the TA's lines stay on record.
    const later = await api.review(verdict.id, 'OVERRIDDEN_PASS');
    expect(later.evidence).toEqual([{ line, text: item.code.split('\n')[line - 1] }]);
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
    // The deadline comes first (pa5-interfaces.md section 11): close the lab, then review.
    await expect(api.publish(lab.id)).rejects.toMatchObject({ code: 'LAB_OPEN' });
    expect(await api.closeLab(lab.id)).toMatchObject({ isOpen: false });
    await expect(api.publish(lab.id)).rejects.toMatchObject({
      status: 409,
      code: 'REVIEWS_PENDING'
    });

    for (const v of queue.items
      .flatMap((i) => i.verdicts)
      .filter((x) => x.requiresReview)) {
      await api.review(v.id, v.verdict === 'UNSURE' ? 'OVERRIDDEN_PASS' : 'CONFIRMED');
    }
    expect((await api.getReviewQueue(lab.id)).pendingCount).toBe(0);
    const receipt = await api.publish(lab.id);
    expect(receipt.status).toBe('PUBLISHED');
  });

  it('lets a TA change a PASS outside the queue and records each change (FAQ-10)', async () => {
    const { lab } = await firstLabOf('ta.a');
    const queue = await api.getReviewQueue(lab.id);
    const pass = queue.items.flatMap((i) => i.verdicts).find((v) => !v.requiresReview)!;
    expect((await api.review(pass.id, 'CONFIRMED')).changes).toEqual([]);
    const evidence = [{ line: 1, text: '#include <iostream>' }];
    await api.review(pass.id, 'OVERRIDDEN_VIOLATION', 'missed', evidence);
    const back = await api.review(pass.id, 'CONFIRMED');
    expect(back.changes).toMatchObject([
      { from: 'PASS', to: 'VIOLATION', note: 'missed', changedBy: 'Nguyễn Thu Hà' },
      { from: 'VIOLATION', to: 'PASS', note: null }
    ]);
    expect((await api.getReviewQueue(lab.id)).pendingCount).toBe(queue.pendingCount);
  });

  it('refuses to confirm an UNSURE: the TA picks pass or violation (FAQ-09)', async () => {
    const { lab } = await firstLabOf('ta.a');
    const unsure = (await api.getReviewQueue(lab.id)).items
      .flatMap((i) => i.verdicts)
      .find((v) => v.verdict === 'UNSURE')!;
    await expect(api.review(unsure.id, 'CONFIRMED')).rejects.toMatchObject({
      code: 'INVALID_REQUEST'
    });
    expect((await api.review(unsure.id, 'OVERRIDDEN_PASS')).isReviewed).toBe(true);
  });

  it('counts the last judged submission, and refuses one after the lab is closed', async () => {
    const { lab } = await firstLabOf('sv.binh');
    await api.submit(lab.id, 'while (1) {} int main() {}'); // TIME_LIMIT after an Accepted one
    vi.advanceTimersByTime(4000);
    await as('ta.a');
    const row = (await api.getResults(lab.id)).items.find((i) =>
      /Bình/.test(i.studentName)
    )!;
    expect(row).toMatchObject({ status: 'NO_ACCEPTED_SUBMISSION', score: 0 });
    expect(row.submissionId).not.toBeNull();

    await api.closeLab(lab.id);
    await as('sv.binh');
    await expect(api.submit(lab.id, 'int main() {}')).rejects.toMatchObject({
      code: 'LAB_CLOSED'
    });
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
      await api.review(v.id, v.verdict === 'UNSURE' ? 'OVERRIDDEN_PASS' : 'CONFIRMED');
    }
    await api.closeLab(lab.id);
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
      expect(mine.score).toBe(0);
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

// Each mock call waits like a network round trip, and these flows make many calls.
describe(
  'mock appeals and marks after publish (pa5-interfaces.md sections 2, 3)',
  { timeout: 20_000 },
  () => {
    async function publishFirstLab() {
      const { lab } = await firstLabOf('ta.a');
      const queue = await api.getReviewQueue(lab.id);
      for (const v of queue.items
        .flatMap((i) => i.verdicts)
        .filter((x) => x.requiresReview)) {
        await api.review(v.id, v.verdict === 'UNSURE' ? 'OVERRIDDEN_PASS' : 'CONFIRMED');
      }
      await api.closeLab(lab.id);
      await api.publish(lab.id);
      return lab;
    }

    /** A student of class A whose counted submission has a deduction. */
    async function studentWithDeduction(labId: string) {
      for (const username of ['sv.an', 'sv.binh', 'sv.chi', 'sv.dung']) {
        await as(username);
        const [mine] = (await api.getResults(labId)).items;
        const row = mine.constraints.find((c) => c.deducted > 0);
        if (mine.submissionId && row) return { username, mine, row };
      }
      throw new Error('the seed has no deduction to appeal');
    }

    it('lets a student appeal a deduction once; accepting removes it and logs the change', async () => {
      const lab = await publishFirstLab();
      const { username, mine, row } = await studentWithDeduction(lab.id);

      const appeal = await api.createAppeal(
        mine.submissionId!,
        row.constraintId,
        'Em tự viết.'
      );
      expect(appeal).toMatchObject({ status: 'PENDING', constraintCode: row.code });
      expect(appeal).not.toHaveProperty('studentName');
      await expect(
        api.createAppeal(mine.submissionId!, row.constraintId, 'Lần nữa.')
      ).rejects.toMatchObject({ status: 409, code: 'APPEAL_EXISTS' });

      await as('ta.a');
      const [listed] = await api.listAppeals(lab.id);
      expect(listed.studentName).toBeTruthy();
      await expect(api.decideAppeal(listed.id, 'ACCEPTED', '  ')).rejects.toMatchObject({
        status: 400
      });
      const decided = await api.decideAppeal(listed.id, 'ACCEPTED', 'Đúng là tự viết.');
      expect(decided.status).toBe('ACCEPTED');
      await expect(
        api.decideAppeal(listed.id, 'REJECTED', 'Đổi ý.')
      ).rejects.toMatchObject({ status: 409, code: 'APPEAL_DECIDED' });

      await as(username);
      const [after] = (await api.getResults(lab.id)).items;
      const removed = after.constraints.find((c) => c.constraintId === row.constraintId)!;
      expect(removed).toMatchObject({ outcome: 'PASS', deducted: 0 });
      expect(removed.appeal?.status).toBe('ACCEPTED');
      expect(after.score).toBe(Math.min(10, mine.score! + row.deducted));
      expect(after.markChanges).toEqual([
        expect.objectContaining({
          kind: 'APPEAL_ACCEPTED',
          oldScore: mine.score,
          newScore: after.score
        })
      ]);
      expect(after.markChanges[0]).not.toHaveProperty('changedBy');
    });

    it('refuses an appeal before publish and from staff', async () => {
      const { lab } = await firstLabOf('ta.a');
      await expect(api.listAppeals(lab.id)).resolves.toEqual([]);
      await expect(
        api.createAppeal('00000000-0000-4000-8000-000000000000', 'x', 'why')
      ).rejects.toMatchObject({ status: 403 });
    });

    it('lets a TA set a mark 0–10 with a reason; each change records the mark it replaced', async () => {
      const lab = await publishFirstLab();
      const { mine } = await studentWithDeduction(lab.id);
      await expect(api.adjustMark(mine.submissionId!, 9, 'x')).rejects.toMatchObject({
        status: 403
      });

      await as('ta.a');
      await expect(api.adjustMark(mine.submissionId!, 11, 'x')).rejects.toMatchObject({
        status: 400
      });
      const first = await api.adjustMark(mine.submissionId!, 9, 'Kiểm tra lại.');
      expect(first).toMatchObject({
        oldScore: mine.score,
        newScore: 9,
        kind: 'MANUAL_ADJUSTMENT'
      });
      const second = await api.adjustMark(mine.submissionId!, 0, 'Chép bài.');
      expect(second.oldScore).toBe(9);
      const row = (await api.getResults(lab.id)).items.find(
        (i) => i.submissionId === mine.submissionId
      )!;
      expect(row.score).toBe(0);
      expect(row.markChanges.map((m) => m.newScore)).toEqual([9, 0]);
      expect(row.markChanges[0].changedBy).toBeTruthy();
    });
  }
);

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

  it('hides the tests from a student but shows each deduction, like the server', async () => {
    const { lab } = await firstLabOf('sv.an');
    const seen = await api.getLab(lab.id);
    expect(seen.tests).toEqual([]);
    expect(seen.constraints.every((c) => c.deduction > 0)).toBe(true);
  });

  it('hides costCapUsd from students and persists custom lab limits and cost cap for staff', async () => {
    await as('ta.a');
    const me = await api.me();
    const created = await api.createLab(me.classes[0].id, {
      title: 'Custom limits lab',
      statement: 'Sort fast.',
      tests: [{ input: '1\n', expectedOutput: '1\n' }],
      constraints: [{ code: 'C1', text: 'Do not use `std::sort`.', deduction: 2 }],
      limits: { cpuSeconds: 3, memoryMb: 128 },
      costCapUsd: 1.5
    });
    expect(created.limits).toEqual({ cpuSeconds: 3, wallSeconds: 9, memoryMb: 128 });
    expect(created.costCapUsd).toBe(1.5);

    await as('sv.an');
    const studentView = await api.getLab(created.id);
    expect(studentView.limits).toEqual({ cpuSeconds: 3, wallSeconds: 9, memoryMb: 128 });
    expect('costCapUsd' in studentView).toBe(false);
  });

  it('says how many seconds to wait after a 429', () => {
    const err = new ApiError({
      type: 'x',
      title: 'Too many submissions',
      status: 429,
      code: 'RATE_LIMITED',
      retryAfter: 7
    });
    expect(describeProblem(err)).toBe(
      'Hai lần nộp phải cách nhau 10 giây. Đợi thêm 7 giây rồi nộp lại.'
    );
  });
});
