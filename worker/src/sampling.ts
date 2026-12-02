import { createHash } from 'node:crypto';

/**
 * The PASS audit sample of a lab (brief section 3, FAQ-10, PA#4 rubric criterion 4):
 * a random 10% of the lab's PASS verdicts, rounded up, at least one when the lab has a PASS,
 * drawn by the server, never "the first ones".
 *
 * The draw is a ranking: every PASS pair gets the SHA-256 of (seed, lab, submission,
 * constraint), and the sample is the k pairs with the smallest hashes. The seed is a server
 * secret (WORKER_SAMPLE_SEED), so students cannot predict the sample, and a fixed seed makes
 * the draw reproducible in tests. The ranking does not depend on arrival order, so once the
 * last submission is judged the sample is exactly the k lowest-ranked PASS pairs of the lab.
 */

export interface PassPair {
  /** ConstraintVerdict id */
  id: string;
  submissionId: string;
  constraintId: string;
  isSampled: boolean;
  isReviewed: boolean;
}

export interface SampleChange {
  /** Verdict ids to mark isSampled = true */
  add: string[];
  /** Verdict ids to mark isSampled = false (never a reviewed one) */
  remove: string[];
}

/** k = ceil(10% of the PASS verdicts), so 1..10 PASS → 1, 11 → 2, 80 → 8, 85 → 9. */
export function passSampleSize(passCount: number): number {
  if (passCount <= 0) return 0;
  return Math.ceil(passCount / 10);
}

export function passRank(
  seed: string,
  labId: string,
  submissionId: string,
  constraintId: string
): string {
  return createHash('sha256')
    .update(JSON.stringify([seed, labId, submissionId, constraintId]))
    .digest('hex');
}

function byRank(a: { rank: string }, b: { rank: string }): number {
  if (a.rank === b.rank) return 0;
  return a.rank < b.rank ? -1 : 1;
}

/** The k PASS pairs of a lab that the seed ranks first. */
export function rankedPassSample(
  seed: string,
  labId: string,
  passes: PassPair[]
): Set<string> {
  const ranked = passes
    .map((p) => ({
      id: p.id,
      rank: passRank(seed, labId, p.submissionId, p.constraintId)
    }))
    .sort(byRank);
  return new Set(ranked.slice(0, passSampleSize(passes.length)).map((r) => r.id));
}

/**
 * What to change so that the sampled set is the ranked sample of the current PASS pairs.
 * A PASS the TA already reviewed as part of the sample stays sampled: its review is kept and
 * it only adds to the audit. An unreviewed sampled PASS that the ranking no longer selects
 * (more PASS verdicts arrived) leaves the sample and the review queue.
 */
export function selectPassSample(
  seed: string,
  labId: string,
  passes: PassPair[]
): SampleChange {
  const target = rankedPassSample(seed, labId, passes);
  const add: string[] = [];
  const remove: string[] = [];
  for (const p of passes) {
    if (target.has(p.id) && !p.isSampled) add.push(p.id);
    if (!target.has(p.id) && p.isSampled && !p.isReviewed) remove.push(p.id);
  }
  return { add, remove };
}
