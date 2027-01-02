import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi, MOCK_PASSWORD } from './mock';
import type { Api, Lab } from './types';

// The rules of pa6-interfaces.md section 5 the screens rely on, kept by the mock.

let token: string | null = null;
let api: Api;
let lab: Lab;

async function as(username: string) {
  token = null;
  token = (await api.login(username, MOCK_PASSWORD)).token;
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 200 });
  token = null;
  api = createMockApi(() => token);
  await as('ta.a');
  const me = await api.me();
  lab = await api.getLab((await api.listLabs(me.classes[0].id))[0].id);
});
afterEach(() => vi.useRealTimers());

describe('mock: editing constraints before publish (FAQ-07)', () => {
  it('rechecks after an edit: reviews are undone, recorded, and refused meanwhile', async () => {
    const [c1] = lab.constraints;
    const verdictsOfC1 = async () =>
      (await api.getReviewQueue(lab.id)).items
        .flatMap((i) => i.verdicts)
        .filter((v) => v.constraintId === c1.id);
    const reviewed = (await verdictsOfC1()).find((v) => v.verdict === 'VIOLATION')!;
    await api.review(reviewed.id, 'CONFIRMED');

    const edited = await api.editConstraint(lab.id, c1.id, { deduction: 1 });
    expect(edited).toMatchObject({ deduction: 1, text: c1.text, revision: 2 });

    const waiting = await verdictsOfC1();
    expect(waiting.length).toBeGreaterThan(0);
    for (const v of waiting) {
      expect(v).toMatchObject({ isRechecking: true, verdict: 'UNSURE', decision: null });
    }
    expect(waiting.find((v) => v.id === reviewed.id)!.changes.at(-1)).toMatchObject({
      from: 'VIOLATION',
      to: 'UNSURE',
      note: 'constraint changed'
    });
    await expect(api.review(reviewed.id, 'OVERRIDDEN_PASS')).rejects.toMatchObject({
      code: 'RECHECKS_PENDING'
    });
    await api.closeLab(lab.id);
    await expect(api.publish(lab.id)).rejects.toMatchObject({ code: 'RECHECKS_PENDING' });

    vi.setSystemTime(Date.now() + 5000);
    expect((await verdictsOfC1()).find((v) => v.id === reviewed.id)).toMatchObject({
      isRechecking: false,
      verdict: 'VIOLATION',
      isReviewed: false
    });
  });

  it('lets nobody raise a deduction, and no student edit', async () => {
    const [c1] = lab.constraints;
    await expect(
      api.editConstraint(lab.id, c1.id, { deduction: c1.deduction + 1 })
    ).rejects.toMatchObject({ status: 409, code: 'DEDUCTION_INCREASE' });
    await as('sv.an');
    await expect(api.deleteConstraint(lab.id, c1.id)).rejects.toMatchObject({
      status: 403
    });
  });

  it('shows a student what changed and when, not who changed it', async () => {
    const [c1, c2] = lab.constraints;
    await api.editConstraint(lab.id, c1.id, { text: 'Sort it yourself.' });
    await api.deleteConstraint(lab.id, c2.id);
    expect((await api.listConstraintRevisions(lab.id))[0].changedBy).toBe(
      'Nguyễn Thu Hà'
    );

    await as('sv.an');
    const seen = await api.getLab(lab.id);
    expect(seen.constraints).toHaveLength(1);
    expect(seen.constraintsChangedAt).not.toBeNull();
    const history = await api.listConstraintRevisions(lab.id);
    expect(history.map((r) => [r.constraintCode, r.action])).toEqual([
      ['C2', 'DELETED'],
      ['C1', 'EDITED']
    ]);
    expect(history[1]).toMatchObject({
      oldText: c1.text,
      newText: 'Sort it yourself.'
    });
    for (const r of history) expect(r).not.toHaveProperty('changedBy');
  });
});
