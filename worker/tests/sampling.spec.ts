import { describe, expect, it } from 'vitest';
import {
  passSampleSize,
  rankedPassSample,
  selectPassSample,
  type PassPair
} from '../src/sampling';

const SEED = 'fixture-seed';
const LAB = 'lab-1';

/** n PASS pairs in arrival order: submission s0, s1, ... on one constraint. */
function passes(n: number, constraintId = 'C1'): PassPair[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `v${i}`,
    submissionId: `s${i}`,
    constraintId,
    isSampled: false,
    isReviewed: false
  }));
}

describe('PASS audit sample size: ceil(10%), at least one when a PASS exists', () => {
  it.each([
    [0, 0],
    [1, 1],
    [9, 1],
    [10, 1],
    [11, 2],
    [20, 2],
    [21, 3],
    [80, 8],
    [85, 9],
    [160, 16]
  ])('%i PASS verdicts → %i sampled', (p, k) => {
    expect(passSampleSize(p)).toBe(k);
    expect(rankedPassSample(SEED, LAB, passes(p)).size).toBe(k);
  });
});

describe('PASS audit sample is drawn by the server seed (fixed seed)', () => {
  it('a fixed seed always draws the same pairs, whatever the arrival order', () => {
    const pairs = passes(80);
    const first = [...rankedPassSample(SEED, LAB, pairs)].sort();
    const reversed = [...rankedPassSample(SEED, LAB, [...pairs].reverse())].sort();
    expect(first).toEqual(reversed);
    // The sample for this seed, pinned so that a change of the draw is visible in review.
    expect(first).toMatchInlineSnapshot(`
      [
        "v25",
        "v38",
        "v40",
        "v42",
        "v46",
        "v56",
        "v6",
        "v60",
      ]
    `);
  });

  it('is not the first pairs to arrive', () => {
    for (const n of [20, 50, 80, 200]) {
      const pairs = passes(n);
      const sample = [...rankedPassSample(SEED, LAB, pairs)];
      const firstK = pairs.slice(0, sample.length).map((p) => p.id);
      expect(sample.sort()).not.toEqual(firstK.sort());
    }
  });

  it('another seed, another lab or another constraint draws a different sample', () => {
    const pairs = passes(80);
    const base = [...rankedPassSample(SEED, LAB, pairs)].sort();
    expect([...rankedPassSample('other-seed', LAB, pairs)].sort()).not.toEqual(base);
    expect([...rankedPassSample(SEED, 'lab-2', pairs)].sort()).not.toEqual(base);
    expect([...rankedPassSample(SEED, LAB, passes(80, 'C2'))].sort()).not.toEqual(base);
  });

  it('spreads over the pairs: about 10% over many draws', () => {
    let hitsInFirstTen = 0;
    for (let lab = 0; lab < 200; lab++) {
      const sample = rankedPassSample(SEED, `lab-${lab}`, passes(100));
      for (let i = 0; i < 10; i++) if (sample.has(`v${i}`)) hitsInFirstTen++;
    }
    // 200 labs × 10 sampled of 100: the first ten pairs should hold ~10% of 2000 picks.
    expect(hitsInFirstTen).toBeGreaterThan(120);
    expect(hitsInFirstTen).toBeLessThan(280);
  });
});

describe('redrawing the sample as PASS verdicts arrive', () => {
  it('adds the ranked pairs and removes unranked unreviewed ones', () => {
    const pairs = passes(30);
    const target = rankedPassSample(SEED, LAB, pairs);
    const stale = pairs.find((p) => !target.has(p.id))!;
    stale.isSampled = true;
    const { add, remove } = selectPassSample(SEED, LAB, pairs);
    expect(new Set(add)).toEqual(target);
    expect(remove).toEqual([stale.id]);
  });

  it('never unsamples a PASS the TA already reviewed', () => {
    const pairs = passes(30);
    const target = rankedPassSample(SEED, LAB, pairs);
    const reviewed = pairs.find((p) => !target.has(p.id))!;
    reviewed.isSampled = true;
    reviewed.isReviewed = true;
    expect(selectPassSample(SEED, LAB, pairs).remove).not.toContain(reviewed.id);
  });

  it('once every submission is judged the sample is exactly ceil(10%) of the lab', () => {
    // Simulate 85 PASS verdicts arriving one by one, applying each redraw.
    const all = passes(85);
    const state: PassPair[] = [];
    for (const next of all) {
      state.push({ ...next });
      const { add, remove } = selectPassSample(SEED, LAB, state);
      for (const p of state) {
        if (add.includes(p.id)) p.isSampled = true;
        if (remove.includes(p.id)) p.isSampled = false;
      }
    }
    const sampled = state.filter((p) => p.isSampled).map((p) => p.id);
    expect(sampled).toHaveLength(9);
    expect(new Set(sampled)).toEqual(rankedPassSample(SEED, LAB, all));
  });
});
