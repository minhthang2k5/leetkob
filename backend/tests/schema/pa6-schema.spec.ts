import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';

// Database rules that docs/contract/pa6-interfaces.md section 7 relies on.
const labId = SEED_DATA.labs.ready.id;
const studentId = SEED_DATA.users.student.id;
const taId = SEED_DATA.users.taClassA.id;

async function constraintWithSubmission() {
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
  return { constraint, submission };
}

const recordEdit = (constraintId: string) =>
  prisma.constraintRevision.create({
    data: {
      labId,
      constraintId,
      constraintCode: 'C9',
      action: 'EDITED',
      oldText: 'Do not use `std::sort`.',
      newText: 'Do not call `std::sort`.',
      oldDeduction: 3,
      newDeduction: 2,
      changedById: taId
    }
  });

describe('PA#6 schema', () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  it('a new lab gets the default limits of FAQ-05 and the cap of the deployment', async () => {
    const lab = await prisma.lab.create({
      data: { classId: SEED_DATA.classes.classA.id, title: 'Defaults' }
    });
    expect(lab).toMatchObject({
      cpuSeconds: 1,
      memoryMb: 256,
      costCapUsd: null,
      resampleRequestedAt: null
    });
  });

  it('a lab can have a cap of 0, which is not the same as no cap', async () => {
    const lab = await prisma.lab.update({
      where: { id: labId },
      data: { costCapUsd: 0 }
    });
    expect(lab.costCapUsd).toBe(0);
  });

  it('test results are unknown until judged, then keep their order', async () => {
    const { submission } = await constraintWithSubmission();
    expect(submission.testResults).toBeNull();

    const testResults = ['ACCEPTED', 'WRONG_ANSWER', 'ACCEPTED', 'TIME_LIMIT'];
    await prisma.submission.update({
      where: { id: submission.id },
      data: { testResults }
    });
    const stored = await prisma.submission.findUniqueOrThrow({
      where: { id: submission.id }
    });
    expect(stored.testResults).toEqual(testResults);
  });

  it('a constraint starts at revision 1 and was never edited', async () => {
    const { constraint } = await constraintWithSubmission();
    expect(constraint).toMatchObject({ revision: 1, updatedAt: null });
  });

  it('the record of an edit outlives the constraint, but not the lab', async () => {
    const { constraint } = await constraintWithSubmission();
    await recordEdit(constraint.id);

    await prisma.constraint.delete({ where: { id: constraint.id } });
    expect(await prisma.constraintRevision.findMany()).toMatchObject([
      { constraintId: constraint.id, oldDeduction: 3, newDeduction: 2 }
    ]);

    await prisma.lab.delete({ where: { id: labId } });
    expect(await prisma.constraintRevision.count()).toBe(0);
  });

  it('a submission is rechecked once per revision, and the job starts queued', async () => {
    const { constraint, submission } = await constraintWithSubmission();
    const data = {
      submissionId: submission.id,
      constraintId: constraint.id,
      revision: 2
    };
    expect(await prisma.constraintRecheck.create({ data })).toMatchObject({
      status: 'QUEUED',
      attempts: 0,
      lockedAt: null,
      finishedAt: null
    });
    await expect(prisma.constraintRecheck.create({ data })).rejects.toMatchObject({
      code: 'P2002'
    });
    await prisma.constraintRecheck.create({ data: { ...data, revision: 3 } });
  });

  it('deleting a constraint removes its rechecks', async () => {
    const { constraint, submission } = await constraintWithSubmission();
    await prisma.constraintRecheck.create({
      data: { submissionId: submission.id, constraintId: constraint.id, revision: 2 }
    });
    await prisma.constraint.delete({ where: { id: constraint.id } });
    expect(await prisma.constraintRecheck.count()).toBe(0);
  });
});
