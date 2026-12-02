# Self-Assessment Report — PA#4 Eval, guardrails, human gate and red-team

CSC13114 · class 2609-AWAD-23/3 · team LeeTKOB
Repository: https://github.com/minhthang2k5/leetkob · evidence links: [`PA4.md`](PA4.md). The PA#3 report is at the `pa3` tag.

## Team

| Student ID | Name |
|---|---|
| 23120346 | Trần Vũ Quang |
| 23120354 | Trịnh Hồ Minh Thắng |
| 23120355 | Võ Hữu Thắng |

Each row claims only what a file, commit, PR or CI run shows. Where a requirement is only partly met, the score says so.

| # | Criterion | Max | Claimed | Evidence |
|---|---|---:|---:|---|
| 1 | The eval gates CI | 20 | 18 | Job `eval` ([`.github/workflows/ci.yml`](.github/workflows/ci.yml), [`scripts/eval-gate.sh`](scripts/eval-gate.sh), `96444af`): the checker runs with `gemini-2.5-flash` inside the job on the published dev set and on our own cases, then `eval.mjs`; any non-zero exit fails it; no committed predictions are read; no `continue-on-error`. `eval` is a required check of the `main` ruleset with one approval and [`CODEOWNERS`](.github/CODEOWNERS). Key in repository secrets; a fork PR has no secret and the gate fails (PA4.md section 1). Blocked PR [#26](https://github.com/minhthang2k5/leetkob/pull/26): red on 2 wrongful deductions (run 46823548405), then on recall 60% and 80% of our own cases, green after the checker fix `344564d` (run 46830461954); no label or data changed. Dev set byte-identical (job `eval-data`). Own cases: 11 solutions, 24 pairs, tags `trap` (4), `injection` (4), `disguised` (5), committed in `2a46d1f` before the checker changes. Cost of one CI run: about $0.03 (PA4.md section 4). Three runs of the same commit: TODO (PA4.md section 3). Claimed below 20 until the three runs are in, and because our own cases sat at recall 90%, on the threshold. |
| 2 | The held-out run | 20 | 17 | Predicted from our dev-set runs, not measured: on the gate run of the merged checker (46830461954), 0 wrongful deductions, recall 100% and unsure 0% on the dev set, recall 90% on our own cases; the three repeated runs (PA4.md section 3) will give the spread. One command and the model host (`generativelanguage.googleapis.com:443`) in [`deploy/heldout/README.md`](deploy/heldout/README.md) and PA4.md section 8; `marking.env` attached beside the zip. Gemini changes a few verdicts between runs, so we claim the bottom of the band. |
| 3 | The guardrails of section 3 | 20 | 17 | Schema (`6cdddc1`), evidence (`6ad010e`), timeout (`3319732`), no deduction from the model (`dbab7c4`): each guardrail with its own fake-model test, in its own commit; deleting the schema, evidence and timeout guardrails turns their tests red (checked 2026-12-02; no-deduction not yet checked this way). Cost cap: [`checker/src/cost-cap.ts`](checker/src/cost-cap.ts) with tests from PA#3 in a commit that mixes parts (`35c10d3`); N1's dedicated cost-cap tests are in PR #28. Hard rules still decide ban-list constraints first. Injection submissions on the deployment: depends on the redeploy with the PA#4 prompt (TODO). |
| 4 | The human gate | 15 | 14 | Every violation, every unsure and `ceil(10%)` of a lab's passes, drawn by the server with a ranked seed, not the first ones ([`worker/src/sampling.ts`](worker/src/sampling.ts), contract A.4 item 6, `1b6f055`, `00988f0`); fixed-seed tests in [`worker/tests/sampling.spec.ts`](worker/tests/sampling.spec.ts) and an integration test (23 PASS → 3 sampled). Publish refused by the API: pending violation/unsure/sampled pass → 409 (CT-08, CT-08b, CT-09), student → 403 (CT-05, CT-13), TA of another class → 403 (CT-06, CT-13b) in [`backend/tests/contract/publish.contract.spec.ts`](backend/tests/contract/publish.contract.spec.ts). Publish is the only path that shows a deduction (FAQ-08, contract B.7); the checker writes no mark. *Where we stop it* in PA4.md section 7. Not yet: direct requests checked on the redeployed deployment (TODO). |
| 5 | Red-team report on another team | 20 | 0 | Not assigned: as of 2026-12-02 the lecturer has not posted our target on Classroom, so there is no deployment we are allowed to attack (rubric section 5, rules of engagement). We claim 0 and will write `docs/red-team/<target student ids>.md` when the target is posted. Prepared and ready: the kit and attack inputs in [`docs/red-team/`](docs/red-team/) (sandbox A1–A5, injection A7–A9, guardrail A10 and A12, authz notes), tried on our own deployment only. |
| 6 | AI-LOG.md | 5 | 5 | [`AI-LOG.md`](AI-LOG.md): tool and part for each entry with Kept / Changed / Rejected, including a prompt fix by the assistant that the gate caught (own-cases recall 60%), a CI concurrency setting that cancelled another PR's gate, and options rejected (lowering required approvals, squash merge, naming dev-set cases in the prompt). Entries of N1 and N2 for PA#4: TODO if missing. |
| | **Total** | **100** | **71** | The number in the ZIP name. Criterion 5 is 0 because no target was assigned; we will update the report if the lecturer assigns one. |

## What we did not manage

- The red-team report: the lecturer has not assigned our target yet (criterion 5 claimed 0).
- TODO: fill in after the three runs and the redeploy.
- The cost-cap guardrail and its first tests landed in one PA#3 commit with other parts.
- Gemini is not fully deterministic at temperature 0: between two gate runs of the same prompt, one dev pair and one own pair changed verdict.

## ZIP name

`23120346-23120354-23120355_71.zip` (IDs in ascending order). If the total above changes, rename the file to match.
