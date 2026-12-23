# PA#5 — Final build and operations (LeeTKOB)

CSC13114 · class 2609-AWAD-23/3 · team LeeTKOB

## Team

| Student ID | Name | GitHub | PA#5 part |
|---|---|---|---|
| 23120346 | Trần Vũ Quang | `tvquang0511` | N2 — telemetry SDK, checker spans, load script, post-mortem |
| 23120354 | Trịnh Hồ Minh Thắng | `minhthang2k5` | N0 — contract and schema, appeals and marks, queue trace, UI, CI |
| 23120355 | Võ Hữu Thắng | `vhthawng` | N1 — deployment, parallel worker, Grafana, load runs |

## Links

| What the rubric asks for | Link |
|---|---|
| Public deployment | https://ctt5.japaneast.cloudapp.azure.com |
| Version endpoint | https://ctt5.japaneast.cloudapp.azure.com/version — `commit` is the full hash of the deployed release and must equal `git rev-parse pa5^{commit}` |
| Health | https://ctt5.japaneast.cloudapp.azure.com/health |
| Accounts and read-only Grafana login | `ACCESS.md`, in the ZIP only, never in git |
| Walkthrough video | https://drive.google.com/drive/folders/16z596xrzK4Vtnkx8ykY6JBe0X9AzQiAQ?usp=sharing — the folder was created before the tag; the recording is added after it |
| Load test | [`load/RESULT.md`](load/RESULT.md) — [section 5](#5-load-test) |
| Post-mortem | [`docs/postmortem/2026-12-22-load-test-queue-saturation.md`](docs/postmortem/2026-12-22-load-test-queue-saturation.md) |
| API contract of this milestone | [`docs/contract/pa5-interfaces.md`](docs/contract/pa5-interfaces.md) |
| CI of the `pa5` tag | https://github.com/minhthang2k5/leetkob/actions?query=branch%3Apa5 |
| Self-assessment | [`SELF_ASSESSMENT_REPORT.md`](SELF_ASSESSMENT_REPORT.md) |
| AI log | [`AI-LOG.md`](AI-LOG.md) |

## 1. Deploy and roll back

One Azure VM (`Standard B2ls v2`, 2 vCPU, 4 GiB, Japan East) runs Docker Compose ([`deploy/compose.prod.yaml`](deploy/compose.prod.yaml)): Caddy (HTTPS, static frontend), backend, worker, PostgreSQL. Plain HTTP answers a redirect to HTTPS.

**Deploy a commit or tag.** From a machine with the VM's SSH key, at the repository root:

```powershell
.\deploy\update-vm2.ps1 -KeyPath "<path to the VM key>" -Ref pa5
```

It uploads the source of that ref and prints the bundle name. Then on the VM:

```bash
bash ~/<bundle>/update-vm2.sh prepare    # builds the images, labelled with the commit
bash ~/<bundle>/update-vm2.sh activate   # backup, migrate, restart, checks /version
```

`activate` saves the configuration and a `pg_dump` first. If a step fails it restarts the previous release by itself.

**Roll back.** On the VM:

```bash
bash ~/leetkob/deploy/update-vm2.sh rollback                  # the release before this one
bash ~/leetkob/deploy/update-vm2.sh rollback <12-char-release>
```

The PA#5 migrations only add tables, types, nullable columns and indexes, so the earlier release runs on the migrated database and no data is restored. We rehearsed it in production on 2026-12-22: `9ee53b4543a2` → `a6e11b00f465` at 04:47:26Z, and forward again at 04:49:31Z ([`AI-LOG.md`](AI-LOG.md), N1 entry of that day). Details: [`deploy/UPDATE-VM2.md`](deploy/UPDATE-VM2.md).

**Configuration per environment.**

| Environment | Where | Example file |
|---|---|---|
| Production | `~/leetkob/deploy/.env` and `deploy/.env.worker` on the VM, mode 0600, not in git | [`deploy/.env.example`](deploy/.env.example), [`deploy/.env.worker.example`](deploy/.env.worker.example) |
| Local | `backend/.env`, not in git | [`backend/.env.example`](backend/.env.example) |
| CI | [`.github/workflows/ci.yml`](.github/workflows/ci.yml) and repository secrets | — |

The model key exists only in the worker's environment and in the CI secret of the `eval` job.

## 2. The walkthrough, step by step

| Step | Where | What to expect |
|---|---|---|
| 1. TA creates a lab | Labs → create a lab | A deadline (a week ahead by default), tests, and constraints with a deduction each. A ban such as ``Do not use `std::sort`.`` is decided by a hard rule; any other wording goes to the model |
| 2. Two students submit | The lab page | The state changes by itself from queued to the result; the page asks every 1.5 s while the submission is unfinished. The label **Bài sẽ tính điểm** marks the submission that counts |
| 2b. Student 2 appeals early | `POST /v1/submissions/{id}/appeals` | `409 RESULTS_NOT_PUBLISHED`. The page offers no appeal button before publish |
| 3. TA closes the lab, reviews, then publishes | **Công bố điểm** in the sidebar → **Xem tổng hợp** → **Đóng nhận bài ngay**; then **Hàng đợi review**; then back to **Công bố điểm** | FAQ-12 allows publishing only after the deadline. To go on without waiting for it, close the lab early: a warning says how much earlier than the deadline this is and how many students have not submitted. The publish button is at the end of the summary. It stays disabled, and the API answers 409, while the lab is open, a submission is being judged or a review is pending |
| 4. Students read their marks | The lab page or **Điểm của tôi** | The mark and each deduction with its constraint, evidence lines and reason |
| 5. Student 2 appeals; TA rejects | The student's mark; **Khiếu nại** for the TA | A reason is required and the student sees it. FAQ-14 does not allow reopening: a second appeal is `409 APPEAL_EXISTS`. A TA who was wrong corrects the mark in **Bảng điểm** with a reason |
| 6. Student 1 appeals student 2's submission | `POST /v1/submissions/{id}/appeals` | `404 SUBMISSION_NOT_FOUND`, the same answer as for a submission that does not exist |

Every change of a published mark is kept with the old mark, the new mark, who, when and why; rows are only added (contract section 3). The refusals above are tests AP-05, AP-07 and AP-04 of [`backend/tests/contract/appeals.contract.spec.ts`](backend/tests/contract/appeals.contract.spec.ts).

## 3. FAQ entries we rely on

Read at [`tkob-team/LeeTKOB-FAQ@2b82b90`](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md).

| FAQ | What the deployment does |
|---|---|
| 02 | A student submits as often as they like before the deadline, at least 10 seconds apart, and sees the result of each test, never its input or output. The last submission before the deadline counts, whatever its result. A submission our system failed to judge is skipped. Before the deadline the review queue shows each student's latest one, under **Còn nhận bài** |
| 03 | A lab has a deadline; a submission is refused by the time the server received it, not the time it was judged |
| 04 | A student whose counted submission is not Accepted, or who has none, gets 0 |
| 06 | From the moment a lab is open a student sees every constraint with its deduction. The submit form says how the code is reviewed: hard rules and a model, what the model receives, and that a TA decides, not the model |
| 08 | Before publish a student sees the judge result only; after it, each deduction with its evidence and reason. Rejected proposals and `unsure` never show |
| 09 | The TA sees why a verdict is `unsure` and has to decide **Đạt** or **Vi phạm**; there is no default, and the API refuses to confirm it. **Vi phạm** needs at least one line of code |
| 10 | The review queue holds every violation, every `unsure`, and 10% of the passes, rounded up. Outside it a TA can still open any submission (**Tất cả**) and change any verdict before publish. Every change keeps who, when, the old and the new verdict; students never see that record |
| 11 | Mark = 10 − deductions, never below 0; one deduction per constraint |
| 12 | A TA publishes a lab once, as a whole, after the deadline and with no review pending; it is never unpublished; later changes are per submission, with a reason |
| 13 | One appeal per deduction, within 7 days of publish, with an explanation; the TA answers with a reason |
| 14 | A rejected appeal cannot be reopened |

**Our own additions.** The FAQ does not ask for the 10 seconds between two submissions; without them one student could fill the queue for the whole class. It also says nothing about stopping a lab before its deadline. We let a TA do it, after a warning, so that a class that has finished does not wait. The announced deadline stays visible to students, and a closed lab is not reopened.

**Where we do not follow the FAQ yet.** Decided by the team: the walkthrough does not depend on any of these, so they wait for PA#6.

| FAQ | Today |
|---|---|
| 01 | Classes and members are seeded; no screen or invite code |
| 02 | Judging stops at the first test that fails, so the tests after it show **Chưa chạy** instead of a result |
| 04 | No manual mark for a submission that was not Accepted (optional in the FAQ) |
| 05 | Limits are fixed: 2 s CPU, 5 s wall, 256 MB, 64 processes, 64 KB of output per test |
| 07 | Constraints cannot be edited after the lab is created |

## 4. Observability

Grafana Cloud (logs in Loki, traces in Tempo, metrics in Prometheus), fed over OTLP by the backend and the worker. Dashboard **LeeTKOB Production Overview** (`uid: leetkob-prod-overview`); its URL and the read-only login are in `ACCESS.md`. Source: [`deploy/observability/leetkob-dashboard.json`](deploy/observability/leetkob-dashboard.json), set-up: [`deploy/observability/README.md`](deploy/observability/README.md).

| To find | Do this |
|---|---|
| Every log line of a submission | Explore → Loki, search the `submissionId`: backend and worker lines, one JSON object each with `time`, `level`, `service`, `msg` |
| Its trace | Open the `traceId` of one of those lines: HTTP request → `queue.wait` → `submission.process` → `sandbox.judge` → `checker.hard_rules` → `model.call` (model, tokens, cost) → `verdict.store` |
| Requests and errors, API latency | Panels 1 and 2 |
| Queue depth and age of the oldest job | Panel 3 (depth was missing in Runs 1–3 due to unit `1`; fixed and visible in Run 4 peaking at `71`, see [`load/RESULT.md`](load/RESULT.md)) |
| Submission latency (the SLO) and judge time | Panel 4 |
| Model calls, latency, errors and timeouts | Panel 5 |
| Share of `unsure` | Panel 6 |
| Lab spend against the cap | Panel 7 |

**SLO.** 95% of submissions reach a final result within 60 seconds (`leetkob.submission.latency`, submit to result).

**Alert.** `LeeTKOB SLO Breach — Submission Wait > 60s` fires when the oldest queued submission has waited more than 60 s for 1 minute. It watches the queue and not finished submissions, so a stopped worker is noticed too. It fired for real on 2026-12-22: the worker was stopped at 04:34:39Z, submission `d7d984f1-102b-46c1-bd48-2bf413351cbd` (trace `fb611444f5ae22b6e65eb3d1723d2cc3`) waited, the email arrived, and the submission was judged at 04:44:53Z after the worker came back at 04:44:49Z.

A second alert, `LeeTKOB High Model Error Rate (> 25%)`, fires when more than a quarter of the model calls of the last 15 minutes failed. We added it after the second load run ([post-mortem](docs/postmortem/2026-12-22-load-test-queue-saturation.md), FU-3).

The SLO is for normal traffic. A burst of 80 submissions in 10 seconds breaks it: p95 was 87.9 s in Run 3 and 100.5 s in Run 4.

No key, prompt, submitted code or student name goes into a log, span or metric (contract section 7.5); a test checks this for the model spans.

## 5. Load test

80 different students submit once each to one new lab within 10 seconds. The container needs only the network:

```bash
docker build -t leetkob-load -f load/Dockerfile load

docker run --rm \
  -e BASE_URL="https://ctt5.japaneast.cloudapp.azure.com" \
  -e TA_USERNAME="ta.a" \
  -e TA_PASSWORD="<from ACCESS.md>" \
  -e STUDENT_PASSWORD="<load-test student password, from ACCESS.md>" \
  leetkob-load
```

It prints a JSON report and stops after 15 minutes at most. All options: [`load/README.md`](load/README.md).

Runs 1–3 were made before labs had a deadline and before the observability/script fixes of PRs #53–#54; **Run 4 (`run4-final`, commit `e9c32e9`)** ran against the final build with the hardened load script (`sendWindowSec = 9.75 s < 10 s`, `lost = 0`, `networkErrors = 0`) and the fixed Grafana dashboard (Panel 3 `Queue Depth = 71`, Panel 4 real `Sandbox judge duration p95 = 5.83–11.3 s`).

| | Run 1, 22 Dec | Run 2, 22 Dec | Run 3, 23 Dec | Run 4, 23 Dec (`e9c32e9`) |
|---|---|---|---|---|
| Model, jobs at a time | `gemini-2.5-flash`, 1 | `gemini-2.5-flash`, 2 | `Qwen-27B`, 2 | `Qwen-27B`, 2 |
| Judged / lost / duplicated / 5xx | 80 / 0 / 0 / 0 | 80 / 0 / 0 / 0 | 80 / 0 / 0 / 0 | **80 / 0 / 0 / 0** |
| Submit to result, p50 / p95 | 186.2 s / 348.4 s | 90.0 s / 148.7 s | 51.5 s / 87.9 s | **64.0 s / 100.5 s** |
| Queue empty after | 378.8 s | 164.2 s | 104.1 s | **116.2 s** |
| Model calls OK / failed | 73 / 7 | 38 / 42 | 80 / 0 | **80 / 0** |
| Model cost | $0.0426 | $0.0228 | $0.0227 | **$0.0224** |

**What saturated first:** the worker, which judged one submission at a time while the VM was mostly idle. We raised `WORKER_CONCURRENCY` to 2 ([`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de), PR [#43](https://github.com/minhthang2k5/leetkob/pull/43)). **Then** the model provider: Gemini answered 42 of 80 calls with HTTP 429. Those calls failed at once, which also made run 2 look about 25 s faster than two workers can be. We moved production to Qwen-27B (PR [#47](https://github.com/minhthang2k5/leetkob/pull/47)). A failed call never costs a student marks: it becomes `unsure` and a TA decides.

## 6. Model

| | |
|---|---|
| In production | `Qwen-27B` on the school's FIT-AI endpoint (`CHECKER_PROVIDER=fitai`), since 2026-12-23, PR [#47](https://github.com/minhthang2k5/leetkob/pull/47); `gemini-2.5-flash` before |
| In the `eval` job of CI | The same model, since PR [#49](https://github.com/minhthang2k5/leetkob/pull/49) |
| Real cost of one lab of 80 submissions | $0.0224 in Run 4 ($0.0227 in Run 3), read from the recorded calls |
| Cost cap | $3 per lab; past it the checker makes no call and the constraint becomes `unsure` |

The `eval` job was red on PRs #41, #43, #45 and #46 while Gemini answered with HTTP 503; each failed call counts as a miss. With Qwen-27B on PR #49 ([run 51241504191](https://github.com/minhthang2k5/leetkob/actions/runs/51241504191)): dev set 37/37 violations caught, our own cases 10/10, 0 wrongful deductions, 0 `unsure`, 50 calls.
