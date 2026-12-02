#!/usr/bin/env bash
# PA#4 eval gate (rubric criterion 1). Run from the repository root after `npm ci` and
# `npm run build:libs`. It produces the predictions here, with the real model, then scores them
# with the published eval.mjs. It never reads a committed predictions file.
#
# Exit code: 0 only when both the dev set and our own cases meet the thresholds of section 3 of
# the brief (0 wrongful deductions, recall >= 90%, unsure <= 20%). Anything else fails the job.
set -euo pipefail

OUT_DIR="${EVAL_OUT_DIR:-eval-out}"
mkdir -p "$OUT_DIR"

# Pull requests from forks get no secrets. Without a key the checker would run with the model
# off and the gate would say nothing about a checker change, so the job fails instead of
# passing quietly. A maintainer reads the fork's code and pushes it to a branch of this
# repository to run the gate.
if [[ -z "${GEMINI_API_KEY:-}" ]]; then
  echo "::error::GEMINI_API_KEY is not available (pull request from a fork, or the secret is missing). The eval gate needs the real model."
  exit 1
fi
if [[ "${MODEL_OFF:-0}" == "1" ]]; then
  echo "::error::MODEL_OFF=1: the eval gate must run with the model on."
  exit 1
fi

status=0
for set in leetkob-eval own-cases; do
  data="eval/$set"
  echo "::group::checker on $data"
  node checker/dist/cli.js "$data" \
    --provider gemini \
    --out "$OUT_DIR/$set.predictions.jsonl" \
    --calls-out "$OUT_DIR/$set.calls.jsonl"
  echo "::endgroup::"

  echo "::group::eval.mjs on $data"
  # eval.mjs exits 1 below a threshold and 2 on an invalid file; both fail the gate.
  if node eval/leetkob-eval/eval.mjs \
    --data "$data" \
    --predictions "$OUT_DIR/$set.predictions.jsonl" \
    --json "$OUT_DIR/$set.summary.json"; then
    echo "eval $set: PASS"
  else
    code=$?
    echo "::error::eval.mjs on $set exited $code"
    status=1
  fi
  echo "::endgroup::"
done

# Cost of this run, from the call log written by the checker (rubric: the cost of one CI run).
node -e '
const fs = require("fs");
let calls = 0, inTok = 0, outTok = 0, usd = 0;
for (const f of process.argv.slice(1)) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const c = JSON.parse(line);
    calls++; inTok += c.inputTokens || 0; outTok += c.outputTokens || 0; usd += c.costUsd || 0;
  }
}
console.log(`model calls: ${calls}, input tokens: ${inTok}, output tokens: ${outTok}, cost: $${usd.toFixed(6)}`);
' "$OUT_DIR/leetkob-eval.calls.jsonl" "$OUT_DIR/own-cases.calls.jsonl" | tee "$OUT_DIR/cost.txt"

exit "$status"
