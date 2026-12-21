import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';

// Database rules that docs/contract/pa5-interfaces.md section 8 relies on.
const labId = SEED_DATA.labs.ready.id;
const studentId = SEED_DATA.users.student.id;
const taId = SEED_DATA.users.taClassA.id;

async function deduction() {
  const constraint = await prisma.constraint.create({
    data: {
      labId,
      code: 'C9',
      text: 'Do not use `std::sort`.',
      deduction: 3,
      kind: 'BAN_LIST'
    }
  });
  const submission = await prisma.submission.create({
    data: { labId, studentId, code: 'int main() {}' }
  });
  const verdict = await prisma.constraintVerdict.create({
    data: {
      submissionId: submission.id,
      constraintId: constraint.id,
      verdict: 'VIOLATION',
      source: 'HARD_RULE'
    }
  });
  return { submission, verdict };
}

const submitWithKey = (idempotencyKey: string | null, lab = labId, student = studentId) =>
  prisma.submission.create({
    data: { labId: lab, studentId: student, code: 'int main() {}', idempotencyKey }
  });

describe('PA#5 schema', () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  it('a submission without telemetry or a key stores neither', async () => {
    expect(await submitWithKey(null)).toMatchObject({
      traceparent: null,
      idempotencyKey: null
    });
  });

  it('one key creates one submission per student and lab; no key never conflicts', async () => {
    await submitWithKey('key-1');
    await expect(submitWithKey('key-1')).rejects.toMatchObject({ code: 'P2002' });

    await submitWithKey('key-1', SEED_DATA.labs.adminReady.id);
    await submitWithKey('key-1', labId, SEED_DATA.users.reviewedStudent.id);
    await submitWithKey(null);
    await submitWithKey(null);
  });

  it('a deduction is appealed once, also after the appeal was rejected (FAQ-14)', async () => {
    const { submission, verdict } = await deduction();
    const data = {
      verdictId: verdict.id,
      submissionId: submission.id,
      studentId,
      explanation: 'I wrote the sort myself.'
    };
    const first = await prisma.appeal.create({ data });
    expect(first).toMatchObject({ status: 'PENDING', reason: null, decidedAt: null });

    await prisma.appeal.update({
      where: { id: first.id },
      data: {
        status: 'REJECTED',
        reason: 'Line 1 calls std::sort.',
        decidedById: taId,
        decidedAt: new Date()
      }
    });
    await expect(prisma.appeal.create({ data })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('mark changes keep the order they were written in, even at the same time', async () => {
    const { submission } = await deduction();
    const createdAt = new Date();
    for (const [oldScore, newScore] of [
      [7, 10],
      [10, 8]
    ]) {
      await prisma.markChange.create({
        data: {
          submissionId: submission.id,
          kind: 'MANUAL_ADJUSTMENT',
          oldScore,
          newScore,
          reason: 'Read the code again.',
          changedById: taId,
          createdAt
        }
      });
    }
    const latest = await prisma.markChange.findFirst({
      where: { submissionId: submission.id },
      orderBy: { seq: 'desc' }
    });
    expect(latest).toMatchObject({ oldScore: 10, newScore: 8 });
  });

  it('an attempt reserves spend once, and the reservation starts open', async () => {
    const { submission } = await deduction();
    const data = { submissionId: submission.id, attempt: 1, labId, amountUsd: 0.01 };
    expect(await prisma.spendReservation.create({ data })).toMatchObject({
      settledAt: null
    });
    await expect(prisma.spendReservation.create({ data })).rejects.toMatchObject({
      code: 'P2002'
    });
    await prisma.spendReservation.create({ data: { ...data, attempt: 2 } });
  });

  it('deleting a lab removes its appeals, mark changes and reservations', async () => {
    const { submission, verdict } = await deduction();
    const appeal = await prisma.appeal.create({
      data: {
        verdictId: verdict.id,
        submissionId: submission.id,
        studentId,
        explanation: 'I wrote the sort myself.'
      }
    });
    await prisma.markChange.create({
      data: {
        submissionId: submission.id,
        kind: 'APPEAL_ACCEPTED',
        oldScore: 7,
        newScore: 10,
        reason: 'The call is in a comment.',
        appealId: appeal.id,
        changedById: taId
      }
    });
    await prisma.spendReservation.create({
      data: { submissionId: submission.id, attempt: 1, labId, amountUsd: 0.01 }
    });

    await prisma.lab.delete({ where: { id: labId } });

    expect(
      await Promise.all([
        prisma.appeal.count(),
        prisma.markChange.count(),
        prisma.spendReservation.count()
      ])
    ).toEqual([0, 0, 0]);
  });
});
