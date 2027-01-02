# LeeTKOB — Automated C++ Lab Grading with AI Constraint Verification

[![Node Version](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue.svg)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-5.21-indigo.svg)](https://www.prisma.io/)
[![RFC 9457](https://img.shields.io/badge/RFC%209457-Problem%20Details-orange.svg)](https://datatracker.ietf.org/doc/html/rfc9457)

Course: CSC13114 · Class 2609-AWAD-23/3  
Milestone: PA#6 — Final build  
Deployment: <https://ctt5.japaneast.cloudapp.azure.com> ([`/version`](https://ctt5.japaneast.cloudapp.azure.com/version) shows the running commit)  
Authors: Team LeeTKOB — Tran Vu Quang (23120346), Trinh Ho Minh Thang (23120354), Vo Huu Thang (23120355)

---

## 1. About the Project

LeeTKOB grades introductory C++ labs. It runs each submission against hidden tests in a sandbox, then checks the lab's constraints ("do not call `std::sort`", "implement merge sort recursively") and proposes verdicts with the lines of code that prove them. A teaching assistant decides.

- **Hard rules first.** Ban-list constraints are decided by syntax-aware code; the model is never called for them.
- **A model for the rest**, which answers `pass`, `violation` or `unsure` with evidence lines and never sets a deduction.
- **The human gate.** Every violation, every unsure and a random 10% of the passes go to a TA. Marks appear only when a TA presses Publish, and the API refuses that while anything is still open.
- **Appeals.** After publish a student may appeal a deduction for seven days.

---

## 2. Architecture

```text
browser ── frontend (React) ── /v1 ── backend (Express) ── PostgreSQL ── worker ── sandbox (Docker)
                                                              queue        └────── checker (hard rules, model)
```

The API only stores a submission as `QUEUED`; the worker claims it from PostgreSQL, so a submission survives a restart of either.

| Folder      | What it is                                                                        |
| ----------- | --------------------------------------------------------------------------------- |
| `backend/`  | REST API, database schema and migrations (Prisma)                                 |
| `frontend/` | Screens for students, TAs and the admin; its own lockfile, not an npm workspace   |
| `worker/`   | Takes submissions and constraint rechecks from the queue, stores the verdicts     |
| `sandbox/`  | Compiles and runs C++ in a locked-down container; attack submissions in `attacks/` |
| `checker/`  | Hard rules, model adapters and guardrails; also a command line                    |
| `shared/`   | Types used by the packages above                                                  |
| `eval/`     | The published dev set (never edited), our own cases and committed runs            |
| `load/`     | Load test of 80 submissions and its results                                       |
| `deploy/`   | Images, Compose files and scripts for the VM                                      |
| `docs/`     | Contracts, task briefs, red-team report and post-mortem                           |

The specification is in [`docs/contract/`](docs/contract/): `publish.md`, `pa3-interfaces.md`, `pa5-interfaces.md`, `pa6-interfaces.md`.

---

## 3. Running It Locally

You need Node.js 20 or later, Docker and Git. Commands are for Bash; on Windows use Git Bash.

```bash
git clone https://github.com/minhthang2k5/leetkob.git
cd leetkob
npm ci
npm run init:env -w backend                  # creates backend/.env, never overwrites one
```

Open `backend/.env` and set the five `SEED_PASSWORD_*` values (at least 12 characters each). Then:

```bash
(cd backend && docker compose up -d)         # PostgreSQL on port 5432
npm run prisma:generate -w backend
npm run db:migrate -w backend
npm run db:seed:accounts -w backend          # admin, ta.a, ta.b, sv.an, sv.binh
docker build -t leetkob-sandbox:pa3 sandbox
npm run build:libs && npm run build -w @leetkob/worker
```

Start the three parts, each in its own terminal, from the repo root:

```bash
npm run dev -w backend                       # API: http://localhost:3000
```

```bash
MODEL_OFF=1 WORKER_SAMPLE_SEED=dev node --env-file=backend/.env worker/dist/main.js
```

```bash
cd frontend && npm ci && npm run dev         # http://localhost:5173
```

With `MODEL_OFF=1` no model is called and every semantic constraint is `unsure`. To see only the screens, `npm run dev:mock` in `frontend/` needs no backend.

---

## 4. Quality Gate

Each check is one command from the repo root and runs in every npm workspace:

| Check           | Command                | What it does                                  |
| --------------- | ---------------------- | --------------------------------------------- |
| Linting         | `npm run lint`         | ESLint                                        |
| Formatting      | `npm run format:check` | Prettier                                      |
| Type checking   | `npm run typecheck`    | `tsc --noEmit`, strict                        |
| Automated tests | `npm test`             | Vitest: unit, contract and integration tests  |

The backend and worker tests use their own database, `leetkob_test` (`TEST_DATABASE_URL`), and refuse any database whose name does not end in `_test`. Prepare it once with `npm run db:test:setup -w backend`. The sandbox and worker tests need Docker.

CI ([`ci.yml`](.github/workflows/ci.yml)) runs these on every pull request and every push to `main`, and adds:

- `frontend`: the same checks and the build of `frontend/`;
- `sandbox`: the attack submissions against the real sandbox;
- `checker` and `eval-data`: the checker with the model off, and the SHA-256 of the dev set;
- `eval`: the checker with the real model on the dev set and our own cases, scored by `eval.mjs`.

[`test-guard`](.github/workflows/test-guard.yml) is red when a pull request changes or removes existing tests, fixtures or labels, until a reviewer other than the author approves that with a label.

---

## 5. AI and model usage

**Model.** `Qwen-27B` on the school's FIT-AI endpoint, which has an OpenAI-compatible API (adapter: `checker/src/openai-compat-judge.ts`), in production since 2026-12-23. Before that, `gemini-2.5-flash`; its adapter and an Anthropic one are still in the code.

**When the model is called.** Only for an Accepted submission, only for its semantic constraints, and once per submission for all of them. After a TA edits a semantic constraint, each counted submission is checked again for that constraint only, one more call each. Ban-list constraints (`Do not use` / `Do not call` + names in backticks) never reach the model. The prompt holds the lab statement, the semantic constraints and the code with comments stripped. It holds no student name, no student id and no deduction.

**Cost of one lab of 80 submissions.** $0.0224, measured in production: 80 calls, all answered ([`load/RESULT.md`](load/RESULT.md), Run 4). That is $0.00028 per submission. Each Accepted resubmission is one more call.

**Limits.** Each call has a timeout, and its output is validated against a schema. Evidence must match a line of the submitted code. A timeout, a schema failure or evidence that does not match turns the verdict into `unsure`. The checker stops calling the model for a lab once its spend reaches the cap: $3 (`CHECKER_LAB_COST_CAP_USD`), or a lower one the TA set for the lab. The remaining verdicts become `unsure` for the TA.

**Keys.** A key lives only in git-ignored files (`checker/.env` for local runs, `deploy/.env.worker` for the worker) and, for the CI job `eval`, in a repository secret. It is never in the repository, the frontend, the sandbox or a log; the `.env.example` files list names without values. Unit and contract tests use a fake model and never call the provider; `MODEL_OFF=1` turns every model call off.

**Checker command.** From the repository root, after `npm ci` and `npm run build:libs`:

```bash
MODEL_OFF=1 node checker/dist/cli.js eval/leetkob-eval --model-off --out predictions.jsonl
node eval/leetkob-eval/eval.mjs --data eval/leetkob-eval --predictions predictions.jsonl
docker build -f checker/Dockerfile -t leetkob-checker .
```

The commands with Docker and the model on are in `PA3.md` and `checker/README.md`.

---

## 6. Where to Find Things

| Topic                                                   | File                                                                                    |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Deploy, update and roll back                            | [`deploy/README.md`](deploy/README.md), [`deploy/UPDATE-VM2.md`](deploy/UPDATE-VM2.md)   |
| Logs, metrics, traces, SLO and alert                    | [`PA5.md`](PA5.md), [`deploy/observability/`](deploy/observability/)                     |
| Load test                                               | [`load/RESULT.md`](load/RESULT.md)                                                      |
| Incident of 22 Dec 2026                                 | [post-mortem](docs/postmortem/2026-12-22-load-test-queue-saturation.md)                  |
| Rules for AI assistants, task briefs, log of AI use     | [`AGENTS.md`](AGENTS.md), [`docs/briefs/`](docs/briefs/), [`AI-LOG.md`](AI-LOG.md)       |
| Postman collection for publish                          | `backend/postman/`                                                                      |
| PA#2 handover                                           | [`HANDOVER.md`](HANDOVER.md)                                                            |

### PA4 held-out (N1-07)

Build bằng `docker build -f deploy/heldout/Dockerfile -t leetkob-heldout:pa4 .`. Chuẩn bị file key riêng ngoài thư mục ZIP, `/absolute/private/marking.env`, và output rỗng, UID 1000 ghi được. Một lệnh nhận bộ dữ liệu của người chấm:

```bash
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --tmpfs /tmp:rw,nosuid,nodev,size=64m --env-file /absolute/private/marking.env --mount type=bind,src=/absolute/held-out,dst=/data,readonly --mount type=bind,src=/absolute/output,dst=/out leetkob-heldout:pa4 /data --out /out/predictions.jsonl --calls-out /out/calls.jsonl
```

Model host: `generativelanguage.googleapis.com:443`; hỗ trợ `HTTPS_PROXY` HTTP(S) CONNECT. Không commit/nén `marking.env`; nộp riêng cạnh ZIP. Đầu ra và nghiệm thu: [hướng dẫn N1-07](deploy/heldout/README.md). Phần đã kiểm và việc chờ tích hợp được ghi trong [NOTES.md](NOTES.md); chưa khẳng định nghiệm thu Gemini thật.
