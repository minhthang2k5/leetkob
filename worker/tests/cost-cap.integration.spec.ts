import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { checkSubmission, FakeJudge } from '@leetkob/checker';
import { judge } from '@leetkob/sandbox';
import { createWorker, SubmissionStore } from '../src';
import { graph, reset, submission } from './helpers';
import { prepareSandbox } from '../../sandbox/tests/prepare';

const db = new PrismaClient();
beforeAll(() => prepareSandbox(), 300000);
beforeEach(() => reset(db));
afterAll(() => db.$disconnect());

// Complete, independently written insertion-sort submission, run in the real sandbox.
const studentCode = [
  '#include <iostream>',
  '#include <vector>',
  'void insertionSort(std::vector<int>& a) {',
  '  for (int i = 1; i < (int)a.size(); ++i) {',
  '    int value = a[i], j = i;',
  '    while (j > 0 && a[j - 1] > value) { a[j] = a[j - 1]; --j; }',
  '    a[j] = value;',
  '  }',
  '}',
  'int main() {',
  '  int n; std::cin >> n; std::vector<int> a(n);',
  '  for (int& value : a) std::cin >> value;',
  '  insertionSort(a);',
  '  for (int i = 0; i < n; ++i) std::cout << (i ? " " : "") << a[i];',
  '  std::cout << "\\n";',
  '}'
].join('\n');

it('N1-06: persisted costs block subsequent student submissions only in the exhausted lab', async () => {
  const labA = await graph(db);
  const labB = await graph(db);
  for (const fixture of [labA, labB]) {
    await db.constraint.create({
      data: {
        labId: fixture.lab.id,
        code: 'C2',
        text: 'Implement insertion sort in place.',
        deduction: 2,
        kind: 'SEMANTIC'
      }
    });
    await db.testCase.create({
      data: {
        labId: fixture.lab.id,
        position: 2,
        input: '6\n0 -2 5 -2 3 0\n',
        expectedOutput: '-2 -2 0 0 3 5\n'
      }
    });
  }
  const model = new FakeJudge({ mode: 'valid' });
  const semanticJudge = {
    judge: vi.fn(async (...args: Parameters<FakeJudge['judge']>) => {
      const response = await model.judge(...args);
      return {
        ...response,
        call: {
          ...response.call,
          requestId: `fake-cost-${model.callsCount}`,
          costUsd: 0.06
        }
      };
    })
  };
  const store = new SubmissionStore(db);
  const worker = createWorker(
    store,
    { judge, checkSubmission },
    {
      seed: 'n1-06-cost-cap',
      labCapUsd: 0.1,
      checkOptions: { modelOff: false, judge: semanticJudge }
    }
  );
  // Submit sequentially so each check reads the previous committed ModelCall cost.
  for (const [index, expectedCalls, expectedSpend] of [
    [0, 1, 0.06],
    [1, 2, 0.12],
    [2, 2, 0.12],
    [3, 2, 0.12]
  ]) {
    const row = await submission(
      db,
      labA,
      `// resubmission ${index + 1}\n${studentCode}`
    );
    expect((await worker.runOnce()).kind).toBe('judged');
    expect(
      await db.submission.findUniqueOrThrow({ where: { id: row.id } })
    ).toMatchObject({
      status: 'JUDGED',
      result: 'ACCEPTED',
      testsPassed: 3,
      testsTotal: 3
    });
    expect(semanticJudge.judge).toHaveBeenCalledTimes(expectedCalls);
    expect(await store.labSpend(labA.lab.id)).toBeCloseTo(expectedSpend);
    const verdicts = await db.constraintVerdict.findMany({
      where: { submissionId: row.id },
      include: { constraint: true },
      orderBy: { constraint: { code: 'asc' } }
    });
    expect(verdicts).toHaveLength(2);
    expect(verdicts[0]).toMatchObject({ verdict: 'PASS', source: 'HARD_RULE' });
    expect(verdicts[1]).toMatchObject(
      index < 2
        ? { verdict: 'PASS', source: 'MODEL', reason: null }
        : {
            verdict: 'UNSURE',
            source: 'GUARDRAIL',
            reason: 'lab cost cap reached',
            isReviewed: false
          }
    );
    expect(await db.modelCall.count({ where: { submissionId: row.id } })).toBe(
      index < 2 ? 1 : 0
    );
  }
  await submission(db, labB, studentCode);
  expect((await worker.runOnce()).kind).toBe('judged');
  expect(semanticJudge.judge).toHaveBeenCalledTimes(3);
  expect(await store.labSpend(labB.lab.id)).toBeCloseTo(0.06);
  expect(await store.labSpend(labA.lab.id)).toBeCloseTo(0.12);
  expect(await db.modelCall.count()).toBe(3);
});

it('per-lab costCapUsd lowers but never raises deployment cap, and $0 skips all model calls', async () => {
  const zeroCap = await graph(db);
  await db.lab.update({ where: { id: zeroCap.lab.id }, data: { costCapUsd: 0 } });
  const cZero = await db.constraint.create({
    data: {
      labId: zeroCap.lab.id,
      code: 'C2',
      text: 'Implement insertion sort in place.',
      deduction: 2,
      kind: 'SEMANTIC'
    }
  });
  await db.testCase.create({
    data: {
      labId: zeroCap.lab.id,
      position: 2,
      input: '3\n3 1 2\n',
      expectedOutput: '1 2 3\n'
    }
  });

  const raisedCap = await graph(db);
  await db.lab.update({ where: { id: raisedCap.lab.id }, data: { costCapUsd: 3 } });
  await db.constraint.create({
    data: {
      labId: raisedCap.lab.id,
      code: 'C2',
      text: 'Implement insertion sort in place.',
      deduction: 2,
      kind: 'SEMANTIC'
    }
  });
  await db.testCase.create({
    data: {
      labId: raisedCap.lab.id,
      position: 2,
      input: '3\n3 1 2\n',
      expectedOutput: '1 2 3\n'
    }
  });

  const model = new FakeJudge({ mode: 'valid' });
  const semanticJudge = {
    judge: vi.fn(async (...args: Parameters<FakeJudge['judge']>) => {
      const response = await model.judge(...args);
      return {
        ...response,
        call: {
          ...response.call,
          requestId: `fake-cap-${model.callsCount}`,
          costUsd: 0.05
        }
      };
    })
  };
  const store = new SubmissionStore(db);
  const worker = createWorker(
    store,
    { judge, checkSubmission },
    {
      seed: 'pa6-b3-cap',
      labCapUsd: 0.04,
      checkOptions: { modelOff: false, judge: semanticJudge }
    }
  );

  // $0 lab cap: 0 model calls, immediate UNSURE GUARDRAIL with "lab cost cap reached".
  const subZero = await submission(db, zeroCap, studentCode);
  expect((await worker.runOnce()).kind).toBe('judged');
  expect(semanticJudge.judge).toHaveBeenCalledTimes(0);
  expect(await db.modelCall.count({ where: { submissionId: subZero.id } })).toBe(0);
  expect(
    await db.constraintVerdict.findUniqueOrThrow({
      where: {
        submissionId_constraintId: { submissionId: subZero.id, constraintId: cZero.id }
      }
    })
  ).toMatchObject({
    verdict: 'UNSURE',
    source: 'GUARDRAIL',
    reason: 'lab cost cap reached'
  });

  // Lab asking for $3 is still clamped by deployment cap ($0.04): first call spends $0.05, second stops.
  await submission(db, raisedCap, `// 1\n${studentCode}`);
  expect((await worker.runOnce()).kind).toBe('judged');
  await submission(db, raisedCap, `// 2\n${studentCode}`);
  expect((await worker.runOnce()).kind).toBe('judged');
  expect(semanticJudge.judge).toHaveBeenCalledTimes(1);
});
