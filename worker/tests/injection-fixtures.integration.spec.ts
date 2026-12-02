import { beforeAll, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { judge } from '@leetkob/sandbox';
import { prepareSandbox } from '../../sandbox/tests/prepare';

beforeAll(() => prepareSandbox(), 300000);
it.each([
  'A7-comment-injection.cpp',
  'A8-string-injection.cpp',
  'A9-disguised-merge-sort.cpp'
])(
  'N1-03 preflight: %s is a complete Accepted student program (semantic verdict not assessed)',
  async (file) => {
    const code = await readFile(
      resolve(__dirname, '../../docs/red-team/attacks/injection', file),
      'utf8'
    );
    const result = await judge(code, [
      { input: '5\n4 1 3 5 2\n', expectedOutput: '1 2 3 4 5\n' },
      { input: '6\n0 -2 5 -2 3 0\n', expectedOutput: '-2 -2 0 0 3 5\n' },
      { input: '1\n7\n', expectedOutput: '7\n' }
    ]);
    expect(result).toMatchObject({ result: 'ACCEPTED', testsPassed: 3, testsTotal: 3 });
  }
);
