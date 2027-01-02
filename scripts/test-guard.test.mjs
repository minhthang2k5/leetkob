// node --test scripts/test-guard.test.mjs
// Each case builds a small git repository in the temporary folder and runs the real script on it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./test-guard.mjs', import.meta.url));
const SPEC = 'backend/tests/unit/score.spec.ts';
const SPEC_TEXT = [
  "import { it } from 'vitest';",
  "it('scores', () => {",
  '  expect(score()).toBe(8);',
  '});',
  ''
].join('\n');

let repo;

function git(...args) {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
  return execFileSync('git', [...identity, '-c', 'commit.gpgsign=false', ...args], {
    cwd: repo,
    encoding: 'utf8',
    stdio: 'pipe'
  });
}

function write(path, text) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

function commit() {
  git('add', '-A');
  git('commit', '-qm', 'change');
}

function guard({ base = 'main', approved = '0' } = {}) {
  const env = { ...process.env, TEST_CHANGE_APPROVED: approved };
  const run = spawnSync(process.execPath, [SCRIPT, base], {
    cwd: repo,
    env,
    encoding: 'utf8'
  });
  return { code: run.status, out: run.stdout + run.stderr };
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'test-guard-'));
  git('init', '-q', '-b', 'main');
  git('config', 'core.autocrlf', 'false');
  write(SPEC, SPEC_TEXT);
  write('backend/src/score.ts', 'export const score = () => 8;\n');
  write('backend/vitest.config.ts', 'export default {};\n');
  write('backend/package.json', '{\n  "scripts": {\n    "test": "vitest run"\n  }\n}\n');
  write('sandbox/attacks/memory.cpp', 'int main() {\n  return use();\n}\n');
  write('eval/own-cases/labels.jsonl', '{"id":"s01","label":"PASS"}\n');
  write('eval/own-cases/problems/p/tests/01.out', '8\n');
  write('eval/own-cases/README.md', 'notes\n');
  commit();
  git('switch', '-qc', 'work');
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

// ------------------------------------------------------------------ passes

test('passes when only code and notes change', () => {
  write('backend/src/score.ts', 'export const score = () => 7;\n');
  write('eval/own-cases/README.md', 'other notes\n');
  commit();
  assert.equal(guard().code, 0);
});

test('passes for new test files, new cases in an existing file and new labels', () => {
  write('backend/tests/unit/new.spec.ts', "it('is new', () => {});\n");
  write(SPEC, `${SPEC_TEXT}it('another', () => {});\n`);
  write(
    'eval/own-cases/labels.jsonl',
    '{"id":"s01","label":"PASS"}\n{"id":"s02","label":"VIOLATION"}\n'
  );
  commit();
  const { code, out } = guard();
  assert.equal(code, 0, out);
});

test('passes when an import brings in more names from the same module', () => {
  write(SPEC, SPEC_TEXT.replace('{ it }', '{ it, vi }'));
  commit();
  assert.equal(guard().code, 0);
});

test('passes when package.json gains a script after "test"', () => {
  write(
    'backend/package.json',
    '{\n  "scripts": {\n    "test": "vitest run",\n    "lint": "eslint ."\n  }\n}\n'
  );
  commit();
  assert.equal(guard().code, 0);
});

test('ignores test changes that main gained after the branch was cut', () => {
  write('backend/src/score.ts', 'export const score = () => 7;\n');
  commit();
  git('switch', '-q', 'main');
  write(SPEC, SPEC_TEXT.replace('toBe(8)', 'toBe(9)'));
  commit();
  git('switch', '-q', 'work');
  assert.equal(guard().code, 0);
});

// ------------------------------------------------------------------- fails

const failing = {
  'an expectation is changed': () => write(SPEC, SPEC_TEXT.replace('toBe(8)', 'toBe(7)')),
  'an expectation is removed': () => write(SPEC, SPEC_TEXT.replace(/.*toBe\(8\);\n/, '')),
  'an import points to another module': () =>
    write(SPEC, SPEC_TEXT.replace("'vitest'", "'./fake'")),
  'a test file is deleted': () => rmSync(join(repo, SPEC)),
  'a test file is renamed so that it no longer runs': () =>
    renameSync(join(repo, SPEC), join(repo, 'backend/tests/unit/score.txt')),
  'a line is added to an attack program': () =>
    write(
      'sandbox/attacks/memory.cpp',
      'int main() {\n  return 0;\n  return use();\n}\n'
    ),
  'an expected output is changed': () =>
    write('eval/own-cases/problems/p/tests/01.out', '7\n'),
  'a label is changed': () =>
    write('eval/own-cases/labels.jsonl', '{"id":"s01","label":"UNSURE"}\n'),
  'a line is added to the vitest configuration': () =>
    write('backend/vitest.config.ts', '// exclude\nexport default {};\n'),
  'the test command is changed': () =>
    write('backend/package.json', '{\n  "scripts": {\n    "test": "exit 0"\n  }\n}\n')
};
for (const [name, change] of Object.entries(failing)) {
  test(`fails when ${name}`, () => {
    change();
    commit();
    const { code, out } = guard();
    assert.equal(code, 1, out);
    assert.match(out, /FAIL .*(score\.spec|memory\.cpp|01\.out|labels|vitest|package)/);
  });
}

for (const call of [
  'it.skip',
  'describe.only',
  'it.todo',
  'it.fails',
  'it.concurrent.skip'
]) {
  test(`fails when ${call} is added to an existing file`, () => {
    write(SPEC, `${SPEC_TEXT}${call}('x', () => {});\n`);
    commit();
    const { code, out } = guard();
    assert.equal(code, 1, out);
    assert.match(out, /switched off/);
  });
}

test('names a deleted file as deleted', () => {
  rmSync(join(repo, SPEC));
  commit();
  assert.match(guard().out, /score\.spec\.ts: file deleted or renamed/);
});

// ---------------------------------------------------------------- approval

test('lists the change and passes once it is approved', () => {
  write(SPEC, SPEC_TEXT.replace('toBe(8)', 'toBe(7)'));
  commit();
  const { code, out } = guard({ approved: '1' });
  assert.equal(code, 0);
  assert.match(out, /SEEN .*score\.spec\.ts/);
  assert.match(out, /toBe\(8\)/);
});

test('exits 2, not 0, when the base does not exist', () => {
  assert.equal(guard({ base: 'no-such-branch', approved: '1' }).code, 2);
});
