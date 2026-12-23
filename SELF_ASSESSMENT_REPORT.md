# Self-Assessment Report — PA#5 Final build and operations

CSC13114 · class 2609-AWAD-23/3 · team LeeTKOB
Repository: https://github.com/minhthang2k5/leetkob · evidence links: [`PA5.md`](PA5.md). The PA#4 report is at the `pa4` tag.

## Team

| Student ID | Name |
|---|---|
| 23120346 | Trần Vũ Quang |
| 23120354 | Trịnh Hồ Minh Thắng |
| 23120355 | Võ Hữu Thắng |

Each row claims only what a file, commit, PR, CI run or log line shows. Where a requirement is only partly met, the score says so.

| # | Criterion | Max | Claimed | Evidence |
|---|---|---:|---:|---|
| 1 | A public deployment of `pa5` | 10 | 10 | https://ctt5.japaneast.cloudapp.azure.com over HTTPS; plain HTTP redirects. [`/version`](https://ctt5.japaneast.cloudapp.azure.com/version) returns the full commit hash of the running release. Accounts for every role in `ACCESS.md` (ZIP only). Deploy, configuration per environment and rollback: [`PA5.md`](PA5.md) section 1, [`deploy/UPDATE-VM2.md`](deploy/UPDATE-VM2.md). Rollback rehearsed in production on 2026-12-22, 04:47:26Z–04:49:31Z ([`AI-LOG.md`](AI-LOG.md)). |
| 2 | Publish, appeals and live results | 20 | 20 | The six steps with the expected answer of each: [`PA5.md`](PA5.md) section 2. The submission page follows the state without a reload ([`frontend/src/lib/polling.ts`](frontend/src/lib/polling.ts)). Appeals and marks after publish: [`backend/src/services/appeals.service.ts`](backend/src/services/appeals.service.ts), 27 numbered contract cases in [`appeals.contract.spec.ts`](backend/tests/contract/appeals.contract.spec.ts), among them an appeal before publish (AP-05, 409), another student's submission (AP-04, 404), a second appeal (AP-07, 409), rejection with a reason (AD-01), acceptance that changes the mark and logs who, when and why (AD-02), two decisions at once (AD-08). Deadline, closing early, and the last submission as the one that counts (FAQ-02, FAQ-03, FAQ-12): contract [section 11](docs/contract/pa5-interfaces.md), cases DL-01 to DL-11 in [`deadline.contract.spec.ts`](backend/tests/contract/deadline.contract.spec.ts). FAQ entries we rely on and the ones we do not follow yet: [`PA5.md`](PA5.md) section 3. PRs [#40](https://github.com/minhthang2k5/leetkob/pull/40), [#48](https://github.com/minhthang2k5/leetkob/pull/48). |
| 3 | Logs, metrics and traces | 20 | 20 | One trace from the HTTP request across the queue to the stored verdict ([`worker/src/tracing.ts`](worker/src/tracing.ts), [`worker/tests/tracing.integration.spec.ts`](worker/tests/tracing.integration.spec.ts)); the model span carries model, tokens and cost ([`checker/src/telemetry.ts`](checker/src/telemetry.ts)). JSON logs searchable by `submissionId`. Dashboard with 7 panels ([`leetkob-dashboard.json`](deploy/observability/leetkob-dashboard.json)), screenshots from the load runs in [`load/screenshots/`](load/screenshots/). SLO and alert in [`PA5.md`](PA5.md) section 4; the alert fired on 2026-12-22 for submission `d7d984f1-102b-46c1-bd48-2bf413351cbd`. A second alert watches the share of failed model calls. |
| 4 | Load test: 80 submissions at once | 20 | 20 | [`load/RESULT.md`](load/RESULT.md), script and `Dockerfile` in [`load/`](load/). Four runs on the public deployment, 22 and 23 Dec 2026: 80 of 80 judged in each, 0 lost, 0 duplicate, 0 5xx; the queue was empty after 378.8 s, 164.2 s, 104.1 s and 116.2 s (`run4-final` on `e9c32e9`, `sendWindowSec = 9.75 s`, `80/80` `Qwen-27B` `OK`, `0` `UNSURE`, `$0.0224`, Panel 3 `Queue Depth = 71`, Panel 4 `Sandbox judge duration p95 = 5.83–11.3 s`). The serial worker saturated first ([`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de), PR [#43](https://github.com/minhthang2k5/leetkob/pull/43)), then the Gemini rate limit: 42 of 80 calls failed in the second run, none in Runs 3 and 4 with Qwen-27B (PR [#47](https://github.com/minhthang2k5/leetkob/pull/47)). |
| 5 | One incident post-mortem | 20 | 20 | [`docs/postmortem/2026-12-22-load-test-queue-saturation.md`](docs/postmortem/2026-12-22-load-test-queue-saturation.md): a real event in production, all seven sections, a timeline that points to commits, PRs and measurements, the fixes verified by two more runs, follow-ups with owner and status. Four are done, among them the alert on failed model calls (FU-3), which changes how such an incident is detected. One is open with an owner: the retry of a failed model call (FU-4, PA#6). |
| 6 | `AI-LOG.md` | 10 | 10 | [`AI-LOG.md`](AI-LOG.md): PA#5 entries from all three members for deployment, dashboard and alert, load script, post-mortem, appeals, tracing and UI, with Kept, Changed, Rejected and Verified. Mistakes of the assistant and what caught them: metric names that did not match the contract (review against it), two old tests broken by the new publish rule (test suite), a style rule deleted by a clean-up command (reading the diff). Model and real cost of one lab in production: `Qwen-27B`, $0.0224 in Run 4 / $0.0227 in Run 3 (before that `gemini-2.5-flash`, $0.0426). |
| | **Total** | **100** | **100** | The number in the ZIP name. |

## What we did not manage

- **FAQ gaps.** No editing of constraints, no class management screens, no manual mark for a submission that was not Accepted, and sandbox limits that differ from the FAQ's. The full list is in [`PA5.md`](PA5.md) section 3.
- **The SLO under a burst.** With 80 submissions in 10 seconds p95 was 87.9 s in Run 3 and 100.5 s in Run 4, above the 60 s target.
- **Wrong numbers on our dashboard in Runs 1–3 (fixed and verified in Run 4).** In load runs 1 to 3 queue depth was missing and the judge time always read 4.75 s: the first because of the `1` unit (`_ratio` suffix), the second because of default histogram buckets. We fixed both on 2026-12-23 (PR #53) and verified live in Run 4 (`Queue Depth` peaked at `71`, `Sandbox judge duration p95` measured `5.83–11.3 s`, [`load/RESULT.md`](load/RESULT.md) section 7).
- **Model errors under load.** Going from one job at a time to two raised failed Gemini calls from 7 to 42 of 80. No mark was wrong, but a TA had more to review. Changing the provider removed them; the worker still does not retry a failed call.
- **A red gate.** The `eval` job was red on PRs #41, #43, #45 and #46, and cancelled by the merge on #44; branch protection on `main` was switched off from 2026-12-22. The logs show HTTP 503 from Gemini. No deduction was wrongful in those runs. The job passes since #47.
- **Reviews.** Most PA#5 pull requests were merged without an approving review from another member.

## ZIP name

`23120346-23120354-23120355_100.zip` (IDs in ascending order). If the total above changes, rename the file to match.
