#!/usr/bin/env node
// "Never edit a test, a fixture or a label just to make a check pass" (AGENTS.md section 4),
// checked by a machine (PA#6 rubric W2.3). Lists the changes to EXISTING tests, fixtures and
// labels between <base> and HEAD. It cannot tell a good change from a bad one: it makes a
// person look at it. New files and new test cases pass.
//
//   node scripts/test-guard.mjs [base]        (default: origin/main)
//
// TEST_CHANGE_APPROVED=1 (set by .github/workflows/test-guard.yml when someone other than the
// author puts the label `test-change-approved` on the pull request) lists them and passes.
// Exit 0 = nothing to approve, or approved; 1 = needs approval; 2 = git failed.
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'origin/main';
const approved = process.env.TEST_CHANGE_APPROVED === '1';

const TEST_CODE = /\.(spec|test)\.[cm]?[jt]sx?$|(^|\/)tests\/.*\.[cm]?[jt]sx?$/;
const TEST_CONFIG = /(^|\/)vitest\.config\.[cm]?[jt]s$/;
const TEST_DATA = /(^|\/)tests\/|(^|\/)attacks\/|^eval\/(own-cases|leetkob-eval)\//;
// Notes next to the tests; statement.md and the specifications of the attacks are not notes.
const NOTES = /(^|\/)README\.md$/;

const SWITCHED_OFF =
  /\b(it|test|describe|suite)(\.\w+)*\.(skip|only|todo|fails|skipIf|runIf)\b|\bx(it|describe)\s*\(/;
const TEST_COMMAND = /^\s*"(pre|post)?test"\s*:/;
const IMPORT = /^\s*import\b.*\bfrom\s+(['"][^'"]+['"]);?\s*$/;

function git(...args) {
  // core.quotePath=false keeps non-ASCII file names readable.
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
}

function kindOf(path) {
  if (path.endsWith('package.json')) return 'package';
  if (NOTES.test(path)) return null;
  if (TEST_CONFIG.test(path)) return 'data';
  if (TEST_CODE.test(path)) return 'code';
  if (TEST_DATA.test(path)) return path.endsWith('.jsonl') ? 'labels' : 'data';
  return null;
}

/** Removed and added lines of one file, without the file header. */
function changedLines(range, path) {
  const out = git(
    'diff',
    '--no-ext-diff',
    '--no-color',
    '--no-renames',
    '-U0',
    range,
    '--',
    path
  );
  const removed = [];
  const added = [];
  let inHunk = false;
  for (const line of out.split('\n')) {
    if (line.startsWith('@@')) inHunk = true;
    else if (inHunk && line.startsWith('-')) removed.push(line.slice(1));
    else if (inHunk && line.startsWith('+')) added.push(line.slice(1));
  }
  return { removed, added };
}

/** An import that only brings in other names from the same module is not a changed test. */
function withoutWidenedImports(removed, added) {
  const sources = new Set(added.map((l) => IMPORT.exec(l)?.[1]).filter(Boolean));
  return removed.filter((l) => !sources.has(IMPORT.exec(l)?.[1]));
}

function findingsOf(range) {
  const fields = git('diff', '--no-renames', '--name-status', '-z', range).split('\0');
  const findings = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [status, path] = [fields[i], fields[i + 1]];
    const kind = kindOf(path);
    if (!kind || status === 'A') continue;
    if (status === 'D') {
      // A deleted package.json takes its package away with it; its tests are listed themselves.
      if (kind !== 'package')
        findings.push({ path, why: 'file deleted or renamed', lines: [] });
      continue;
    }
    const { removed, added } = changedLines(range, path);
    if (kind === 'package') {
      // A script added after "test" only gives that line a comma.
      const commands = (from) =>
        from.filter((l) => TEST_COMMAND.test(l)).map((l) => l.replace(/,\s*$/, ''));
      const [before, after] = [commands(removed), commands(added)];
      const lines = [...before.map((l) => `-${l}`), ...after.map((l) => `+${l}`)];
      if (before.join() !== after.join())
        findings.push({ path, why: 'test command changed', lines });
      continue;
    }
    if (kind === 'data') {
      const lines = [...removed.map((l) => `-${l}`), ...added.map((l) => `+${l}`)];
      findings.push({ path, why: 'test data or test configuration changed', lines });
      continue;
    }
    const gone = kind === 'code' ? withoutWidenedImports(removed, added) : removed;
    if (gone.length) {
      const why = `${gone.length} existing line(s) changed or removed`;
      findings.push({ path, why, lines: gone.map((l) => `-${l}`) });
    }
    const off = kind === 'code' ? added.filter((l) => SWITCHED_OFF.test(l)) : [];
    if (off.length) {
      findings.push({ path, why: 'test switched off', lines: off.map((l) => `+${l}`) });
    }
  }
  return findings;
}

let findings;
try {
  // Three dots: only what this branch brings in, not what main gained meanwhile.
  findings = findingsOf(`${base}...HEAD`);
} catch (error) {
  console.error(`FAIL cannot compare with ${base}: ${error.message}`);
  process.exit(2);
}

if (findings.length === 0) {
  console.log('OK   no existing test, fixture or label was changed.');
  process.exit(0);
}

const SHOWN = 8;
for (const { path, why, lines } of findings) {
  console.log(`${approved ? 'SEEN' : 'FAIL'} ${path}: ${why}`);
  for (const line of lines.slice(0, SHOWN)) console.log(`       ${line.slice(0, 160)}`);
  if (lines.length > SHOWN)
    console.log(`       ... ${lines.length - SHOWN} more line(s)`);
}
if (approved) {
  console.log('\nOK   approved by a reviewer with the label "test-change-approved".');
  process.exit(0);
}
console.error(
  '\nFAIL existing tests, fixtures or labels were changed. If the contract requires it, say where in' +
    '\n     the pull request. A reviewer other than the author reads the lines above, then adds the' +
    '\n     label "test-change-approved". After another push: remove the label and add it again.'
);
process.exit(1);
