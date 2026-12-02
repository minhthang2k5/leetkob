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
| 1 | The eval gates CI | 20 | 19 | Job `eval` ([`.github/workflows/ci.yml`](.github/workflows/ci.yml), [`scripts/eval-gate.sh`](scripts/eval-gate.sh), `96444af`): the checker runs with `gemini-2.5-flash` inside the job on the published dev set and on our own cases, then `eval.mjs`; any non-zero exit fails it; no committed predictions are read; no `continue-on-error`. `eval` is a required check of the `main` ruleset with one approval and [`CODEOWNERS`](.github/CODEOWNERS). Key in repository secrets; a fork PR has no secret and the gate fails (PA4.md section 1). Blocked PR [#26](https://github.com/minhthang2k5/leetkob/pull/26): red on 2 wrongful deductions (run 46823548405), then on recall 60% and 80% of our own cases, green after the checker fix `344564d` (run 46830461954); no label or data changed. Dev set byte-identical (job `eval-data`). Own cases: 11 solutions, 24 pairs, tags `trap` (4), `injection` (4), `disguised` (5), committed in `2a46d1f` before the checker changes. Cost of one CI run: about $0.03 (PA4.md section 4). Three runs of `27b360a` (46837010878, 46838189515, 46839264270), all green: 0 wrongful deductions each, dev recall 97.3–100%, unsure 0–1%, 1 of 102 dev pairs and 0 of 24 own pairs changed verdict ([`eval/runs/2026-12-02/`](eval/runs/2026-12-02/), PA4.md section 3). Not 20 because our own cases sit on the 90% recall threshold. |
| 2 | The held-out run | 20 | 20 | Predicted from our three dev-set runs, as the rubric asks, not measured on the held-out set: commit `27b360a`, CI runs 46837010878, 46838189515, 46839264270, 0 wrongful deductions in every run, dev recall 97.3–100% (at least 95%), unsure 0–1% ([`eval/runs/2026-12-02/`](eval/runs/2026-12-02/), PA4.md section 3). Our own cases sit at 90% recall (one stable miss on a leak in a constructor). One command and the model host (`generativelanguage.googleapis.com:443`) in [`deploy/heldout/README.md`](deploy/heldout/README.md) and PA4.md section 8. That command, run on 2026-12-02 with the `marking.env` we attach, on our own cases: exit 0, 11 calls all with a Gemini request id, 84 s, `eval.mjs` PASS. |
| 3 | The guardrails of section 3 | 20 | 19 | Schema (`6cdddc1`), evidence (`6ad010e`), timeout (`3319732`), no deduction from the model (`dbab7c4`): each guardrail with its own fake-model test, in its own commit; deleting each of these four guardrails turns its test red (checked 2026-12-02). Cost cap: [`checker/src/cost-cap.ts`](checker/src/cost-cap.ts); dedicated tests from N1 in PR #28 (`e44b651`): [`checker/tests/guardrail-cost-cap.spec.ts`](checker/tests/guardrail-cost-cap.spec.ts), a worker integration test with real Docker and PostgreSQL ([`worker/tests/cost-cap.integration.spec.ts`](worker/tests/cost-cap.integration.spec.ts)) and the TA's review reason in [`backend/tests/contract/reviews.contract.spec.ts`](backend/tests/contract/reviews.contract.spec.ts); report in [`deploy/PA4-COST-CAP.md`](deploy/PA4-COST-CAP.md). Hard rules still decide ban-list constraints first. Injection on our deployment (worker image `leetkob-worker:27b360a148a3`, 2026-12-02 15:17–15:18): A7 comment injection, A8 string/identifier injection, A9 bubble sort named `merge_sort`, all Accepted and all `VIOLATION` from the model, each with a Gemini request id ([`docs/red-team/attacks/injection/README.md`](docs/red-team/attacks/injection/README.md)). Not 20: the cost-cap code itself landed in PA#3 in a commit that mixes parts (`35c10d3`), and history is not rewritten. |
| 4 | The human gate | 15 | 15 | Every violation, every unsure and `ceil(10%)` of a lab's passes, drawn by the server with a ranked seed, not the first ones ([`worker/src/sampling.ts`](worker/src/sampling.ts), contract A.4 item 6, `1b6f055`, `00988f0`); fixed-seed tests in [`worker/tests/sampling.spec.ts`](worker/tests/sampling.spec.ts) and an integration test (23 PASS → 3 sampled). Publish refused by the API: pending violation/unsure/sampled pass → 409 (CT-08, CT-08b, CT-09), student → 403 (CT-05, CT-13), TA of another class → 403 (CT-06, CT-13b) in [`backend/tests/contract/publish.contract.spec.ts`](backend/tests/contract/publish.contract.spec.ts). Publish is the only path that shows a deduction (FAQ-08, contract B.7); the checker writes no mark. *Where we stop it* in PA4.md section 7. Direct requests on the deployment (release `27b360a`, 2026-12-02 12:59 UTC, fresh DRAFT lab with one pending VIOLATION): TA of the class 409 `REVIEWS_PENDING`, student 403, TA of another class 403, lab still DRAFT ([`docs/pa4/publish-gate-demo-result.txt`](docs/pa4/publish-gate-demo-result.txt), PA4.md section 6). |
| 5 | Red-team report on another team | 20 | 0 | Not assigned: as of 2026-12-02 the lecturer has not posted our target on Classroom, so there is no deployment we are allowed to attack (rubric section 5, rules of engagement). We claim 0 and will write `docs/red-team/<target student ids>.md` when the target is posted. Prepared and ready: the kit and attack inputs in [`docs/red-team/`](docs/red-team/) (sandbox A1–A5, injection A7–A9, guardrail A10 and A12, authz notes), tried on our own deployment only. |
| 6 | AI-LOG.md | 5 | 5 | [`AI-LOG.md`](AI-LOG.md): tool and part for each entry with Kept / Changed / Rejected, including a prompt fix by the assistant that the gate caught (own-cases recall 60%), a CI concurrency setting that cancelled another PR's gate, and options rejected (lowering required approvals, squash merge, naming dev-set cases in the prompt). Entries of N1 and N2 for PA#4: TODO if missing. |
| | **Total** | **100** | **78** | The number in the ZIP name. Criterion 5 is 0 because no target was assigned; we will update the report if the lecturer assigns one. |

## What we did not manage

- The red-team report: the lecturer has not assigned our target yet (criterion 5 claimed 0).
- Our own cases miss `graph-shortest-path/s01 C3` (a buffer allocated in a constructor and never freed) in all three runs.
- The frontend fix that sends evidence when a TA overrides to `violation` (`f21564d`) is merged after the deployed release `27b360a`.
- The cost-cap guardrail and its first tests landed in one PA#3 commit with other parts.
- Gemini is not fully deterministic at temperature 0: between two gate runs of the same prompt, one dev pair and one own pair changed verdict.

## ZIP name

`23120346-23120354-23120355_78.zip` (IDs in ascending order). If the total above changes, rename the file to match.
