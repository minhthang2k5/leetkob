#!/usr/bin/env node
// PA#4 rubric criterion 1: "PA4.md reports three runs of the same commit: how many pairs changed
// verdict between runs, and the lowest and highest recall and unsure rate."
//
// Usage: node scripts/compare-runs.mjs <run-dir> <run-dir> [<run-dir> ...]
// Each run dir is the unzipped `eval-gate-…` artifact of one CI run of the `eval` job:
//   <set>.predictions.jsonl, <set>.summary.json, <set>.calls.jsonl, cost.txt
// for <set> = leetkob-eval (dev set) and own-cases. Prints a Markdown report to stdout.
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

const SETS = ["leetkob-eval", "own-cases"];
const runs = process.argv.slice(2);
if (runs.length < 2) {
  console.error(
    "usage: node scripts/compare-runs.mjs <run-dir> <run-dir> [<run-dir> ...]",
  );
  process.exit(2);
}

function readJsonl(file) {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

function pct(x) {
  return `${(x * 100).toFixed(1)}%`;
}

function cost(dir) {
  let calls = 0;
  let inTok = 0;
  let outTok = 0;
  let usd = 0;
  for (const set of SETS) {
    const f = join(dir, `${set}.calls.jsonl`);
    if (!existsSync(f)) continue;
    for (const c of readJsonl(f)) {
      calls++;
      inTok += c.inputTokens || 0;
      outTok += c.outputTokens || 0;
      usd += c.costUsd || 0;
    }
  }
  return { calls, inTok, outTok, usd };
}

const out = [];
for (const set of SETS) {
  const summaries = runs.map((dir) =>
    JSON.parse(readFileSync(join(dir, `${set}.summary.json`), "utf8")),
  );
  const verdicts = runs.map((dir) => {
    const m = new Map();
    for (const p of readJsonl(join(dir, `${set}.predictions.jsonl`))) {
      m.set(`${p.solution} ${p.constraint}`, p.verdict);
    }
    return m;
  });

  out.push(
    `### ${set === "leetkob-eval" ? "Dev set (eval/leetkob-eval)" : "Our own cases (eval/own-cases)"}`,
    "",
  );
  out.push(
    "| Run | Pairs | Wrongful deductions | Recall | Unsure rate | eval.mjs |",
  );
  out.push("|---|---|---|---|---|---|");
  summaries.forEach((s, i) => {
    out.push(
      `| ${basename(runs[i])} | ${s.pairs} | ${s.wrongful} | ${pct(s.recall)} (${s.caught}/${s.violationLabels}) | ${pct(s.unsureRate)} (${s.unsure}/${s.pairs}) | ${s.pass ? "PASS" : "FAIL"} |`,
    );
  });
  const recalls = summaries.map((s) => s.recall);
  const unsures = summaries.map((s) => s.unsureRate);
  out.push("");
  out.push(
    `- Recall: lowest ${pct(Math.min(...recalls))}, highest ${pct(Math.max(...recalls))}.`,
  );
  out.push(
    `- Unsure rate: lowest ${pct(Math.min(...unsures))}, highest ${pct(Math.max(...unsures))}.`,
  );
  out.push(
    `- Wrongful deductions: ${summaries.map((s) => s.wrongful).join(", ")} (one per run).`,
  );

  const keys = new Set(verdicts.flatMap((m) => [...m.keys()]));
  const changed = [];
  for (const k of [...keys].sort()) {
    const vs = verdicts.map((m) => m.get(k) ?? "missing");
    if (new Set(vs).size > 1) changed.push(`  - \`${k}\`: ${vs.join(" → ")}`);
  }
  out.push(
    `- Pairs whose verdict changed between runs: **${changed.length}** of ${keys.size}.`,
  );
  out.push(...changed);
  out.push("");
}

out.push(
  "### Cost",
  "",
  "| Run | Model calls | Input tokens | Output tokens | Cost (USD) |",
  "|---|---|---|---|---|",
);
for (const dir of runs) {
  const c = cost(dir);
  out.push(
    `| ${basename(dir)} | ${c.calls} | ${c.inTok} | ${c.outTok} | $${c.usd.toFixed(6)} |`,
  );
}
console.log(out.join("\n"));
