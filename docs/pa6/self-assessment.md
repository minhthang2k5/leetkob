# Self-assessment — PA#6 — 23120346-23120354-23120355

**Team total we claim: [TODO total] / 100** (build [TODO] + workflow [TODO])

LeeTKOB · class 2609-AWAD-23/3 · repository <https://github.com/minhthang2k5/leetkob> · deployment <https://ctt5.japaneast.cloudapp.azure.com>, whose [`/version`](https://ctt5.japaneast.cloudapp.azure.com/version) shows the commit we demo: [TODO Hữu Thắng: commit].

## 1. Who did what

| Student ID | Full name | Share (%) | What this member did (commits, files, log entries) |
| --- | --- | ---: | --- |
| 23120346 | Trần Vũ Quang | [TODO team] | Checker: hard rules, model adapters, guardrails, command line (`checker/`). Own cases and eval runs (`eval/`). First version of the API (PA#2). Telemetry of the checker, post-mortem of 22 Dec 2026 (PR #45). PA#6: C1 hard rules (`d6eea69`, `68e3a52`), C4 bounded abort-aware model retry / FU-4 (`b5ad6ce`, `430e99c`), C2 classes & members API + UI (`0e8cf23`, `e19259b`, `565fa6a`), C3 hand-labelled own cases (`4a95d05`, `Tool: none`). `AI-LOG.md` entries N2. |
| 23120354 | Trịnh Hồ Minh Thắng | [TODO team] | Contracts, database, API, screens and CI (`docs/contract/`, `backend/`, `frontend/`, `.github/`). PA#5: appeals, deadline, publish page (PRs #40, #48, #51, #53). PA#6: contract and migration (PR #57), editing constraints with FAQ-07 (`ac84138`, `13d3587`), CI on `main` and `test-guard` (`b1adf3c`, `3dc1d5b`), `AGENTS.md`; reviewed PRs #58 to #61. `AI-LOG.md` entries N0. |
| 23120355 | Võ Hữu Thắng | [TODO team] | Sandbox and its attack submissions, worker and queue, deployment, Grafana, load test (`sandbox/`, `worker/`, `deploy/`, `load/`). PA#6: limits and cost cap per lab (PR #59), a result for each test (PR #60), rechecks (PR #61), rolling out sandbox changes (PR #58). `AI-LOG.md` entries N1. |

Total: 100. Every member has read this file and agrees with it. [TODO team: confirm]

## 2. The final build — 60

| # | Feature | Max | Points |
| --- | --- | ---: | ---: |
| F1 | Accounts, roles and classes | 4 | [TODO] |
| F2 | A lab with tests and constraints | 4 | [TODO] |
| F3 | Submit and judge, in real time | 7 | [TODO] |
| F4 | The sandbox | 8 | [TODO] |
| F5 | Hard rules first | 6 | [TODO] |
| F6 | The model judges the semantic constraints | 6 | [TODO] |
| F7 | Guardrails on the model's output | 6 | [TODO] |
| F8 | The review queue and Publish | 6 | [TODO] |
| F9 | Published marks and appeals | 4 | [TODO] |
| F10 | The checker command and the eval gate | 5 | [TODO] |
| F11 | Logs, metrics and traces | 4 | [TODO] |
| | **Build total** | **60** | [TODO] |

## 3. Our LLM workflow — 40

### W1. One real change, through the whole workflow — 16

The change we present: **rechecking submissions after a TA edits a constraint (FAQ-07, worker side)**, PR [#61](https://github.com/minhthang2k5/leetkob/pull/61). [TODO team: choose. Quang's C1 if its brief names the tests the assistant must not edit; otherwise this one]

| # | What we show | Max | Points |
| --- | --- | ---: | ---: |
| W1.1 | The brief we gave the assistant: [`docs/briefs/b4-recheck-worker.md`](../briefs/b4-recheck-worker.md) has the goal, the files it may touch, what it must not do and how we know it is done. [TODO team: this brief does not name the tests it must not edit, which the rubric asks for; see the note above] | 4 | [TODO] |
| W1.2 | The commit before the handoff: `b7628d7` holds only the brief, so `git diff b7628d7 27a08e6` is the assistant's first version. | 2 | 2 |
| W1.3 | The check that ran after the change: CI was red on `941c5df`, where an existing worker test caught that the new code hid a failed write ([run](https://github.com/minhthang2k5/leetkob/actions/runs/52785689073)) and green on `8e5d37c` ([run](https://github.com/minhthang2k5/leetkob/actions/runs/52787208741)); after the review, green on `650908c` ([run](https://github.com/minhthang2k5/leetkob/actions/runs/52901984829)). | 4 | 4 |
| W1.4 | What we changed: the review of PR #61 found that a failed recheck closed its spend reservation, so retries could pass the cost cap, and that a recheck of an old wording still called the model. Both fixed in `d8272b4`, each with a test. | 4 | 4 |
| W1.5 | The entry "B4" in [`AI-LOG.md`](../../AI-LOG.md), with Changed and Rejected, cites `27a08e6`, `8e5d37c` and `d8272b4`. | 2 | 2 |

### W2. Checks that catch the assistant — 12

| # | What we show | Max | Points |
| --- | --- | ---: | ---: |
| W2.1 | The CI run of the commit we demo: [TODO Minh Thắng: link to the run of the push to `main`]. Since PA#6 every push to `main` has its own run ([`ci.yml`](../../.github/workflows/ci.yml)). | 4 | [TODO] |
| W2.2 | The job `eval` went red on PR [#26](https://github.com/minhthang2k5/leetkob/pull/26): the prompt written with the assistant took marks off two correct solutions ([red run](https://github.com/minhthang2k5/leetkob/actions/runs/46823548405) on `96444af`). Two fixes were still red (`6df82e7`, `7747092`); `344564d` passed ([green run](https://github.com/minhthang2k5/leetkob/actions/runs/46830461954)). | 4 | 4 |
| W2.3 | The job `test-guard` ([`scripts/test-guard.mjs`](../../scripts/test-guard.mjs)) is red when a pull request changes or removes existing tests, fixtures or labels, until someone other than the author approves it with a label. Seen on PR [TODO Minh Thắng: this PR, red run and green run]. | 4 | [TODO] |

### W3. Our instructions to the assistant — 6

| # | What we show | Max | Points |
| --- | --- | ---: | ---: |
| W3.1 | [`AGENTS.md`](../../AGENTS.md): stack and ports, business rules, commands, files never to touch. One brief per task in [`docs/briefs/`](../briefs/). | 2 | 2 |
| W3.2 | On PR [#60](https://github.com/minhthang2k5/leetkob/pull/60) the log cited six commits that did not exist after a rebase; the review caught it. The rule "cite hashes that exist, again after a rebase" was added in `be99fa4`. | 2 | 2 |
| W3.3 | "Never loosen a test, a case or a label in the commit that makes it pass" (`81ade35`, 23 Nov 2026). On 2 Dec the `eval` gate was red on PR #26; the fix changed only `checker/src/prompt.ts`, and no existing label has changed since 30 Nov (`git log -- eval/own-cases/labels.jsonl`). | 2 | 2 |

### W4. Decisions we kept for ourselves — 6

| # | What we show | Max | Points |
| --- | --- | ---: | ---: |
| W4.1 | The entries "B4" (`d8272b4`) and "B5" (`541dac5`) in [`AI-LOG.md`](../../AI-LOG.md): what the review changed in the assistant's code, matching the commits. | 2 | 2 |
| W4.2 | The database migration of PA#6: the assistant could propose it, not merge it. Võ Hữu Thắng and Trần Vũ Quang approved PR [#57](https://github.com/minhthang2k5/leetkob/pull/57) on 30 Dec 2026. `AGENTS.md` lists schema changes under "Ask first". | 2 | 2 |
| W4.3 | Hand-written and hand-labelled own cases `custom-insertion/s10` (local lambda shadowing trap) and `custom-insertion/s11` (disguised selection sort) in `eval/own-cases/` (`4a95d05`), logged with `Tool: none` in [`AI-LOG.md`](../../AI-LOG.md). Reason: evaluation labels are the ground truth the assistant is measured against, so the assistant must not author or label them. | 2 | 2 |

| Part | Max | Points |
| --- | ---: | ---: |
| Build total | 60 | [TODO] |
| Workflow total (W1–W4) | 40 | [TODO] |
| **Team total** | **100** | [TODO] |

## 4. What does not work yet

- No manual mark for a submission that was not Accepted (optional in FAQ-04).
- With 80 submissions in 10 seconds, the slowest 5% waited 100.5 s, above our target of 60 s ([`load/RESULT.md`](../../load/RESULT.md), Run 4).
- The server blocks adding a constraint or raising a deduction on an open lab, but cannot tell when new wording changes the meaning. The history of every edit is there so that a student can object.
- A lab cannot be deleted or reopened.
- [TODO team: anything that failed in the rehearsal of 4 Jan]
