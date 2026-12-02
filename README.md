# LeeTKOB — Automated C++ Lab Grading with AI Constraint Verification

[![Node Version](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue.svg)](https://www.typescriptlang.org/)
[![Prisma](https://img.shields.io/badge/Prisma-5.21-indigo.svg)](https://www.prisma.io/)
[![RFC 9457](https://img.shields.io/badge/RFC%209457-Problem%20Details-orange.svg)](https://datatracker.ietf.org/doc/html/rfc9457)

Course: CSC13114 · Class 2609-AWAD-23/3  
Milestone: PA#2 — Harness and Quality Gate  
Authors: Team LeeTKOB — Tran Vu Quang (23120346), Trinh Ho Minh Thang (23120354), Vo Huu Thang (23120355)

---

## 1. About the Project

LeeTKOB is an automated grading and semantic constraint review platform for introductory C++ programming labs. It eliminates wrongful deductions by combining deterministic AST-level hard rules with an LLM judge, protected by a strict Human Gate:

- Accepted C++ submissions undergo automated constraint checks returning pass, violation, or unsure.
- The Human Gate: Marks are never published automatically. 100% of violation verdicts, 100% of unsure verdicts, and a random 10% audit sample of pass verdicts are queued for Teaching Assistant (TA) review.
- Publication Endpoint: Marks can only be released when an authorized TA verifies all required reviews and triggers `POST /v1/labs/{labId}/publish`.

---

## 2. Repository Architecture (N2 Package 2)

All application source code, tests, and database management are encapsulated inside the `backend/` directory:

```text
leetkob/
├── docs/
│   └── contract/
│       ├── publish.md           # API Ground Truth Contract (RFC 9457, idempotency, RBAC)
│       └── publish-test-cases.md# Detailed Contract Test Specifications (CT-01 -> CT-15)
├── backend/                     # Backend application workspace (N2)
│   ├── compose.yaml             # Docker Compose service for PostgreSQL 16
│   ├── .env.example             # Variable names only, no values (npm run init:env fills .env)
│   ├── .eslintrc.json           # ESLint TypeScript configuration
│   ├── .prettierrc              # Prettier formatting configuration
│   ├── package.json             # Scripts & dependencies
│   ├── tsconfig.json            # Strict TypeScript compiler options
│   ├── vitest.config.ts         # Vitest test runner configuration
│   ├── README.md                # Dedicated backend documentation
│   ├── postman/                 # Postman collection + local environment
│   ├── docker/initdb/           # Creates the isolated leetkob_test database
│   ├── scripts/                 # db-test-setup.js (migrations for the test DB)
│   ├── prisma/
│   │   ├── schema.prisma        # Models: users, classes, labs, tests, constraints, submissions, verdicts, sessions, model calls
│   │   └── seed.ts              # Canonical test fixtures for the contract tests
│   ├── src/                     # Express application source code
│   │   ├── app.ts               # In-memory Express instance (imported by Supertest)
│   │   ├── server.ts            # Standalone HTTP listener
│   │   ├── types/               # RFC 9457 & Auth TypeScript interfaces
│   │   ├── utils/               # Prisma singleton & RFC 9457 problem creators
│   │   ├── middlewares/         # Bearer auth, UUID v4 validation, and 500 error handler
│   │   ├── routes/              # Modular routing mounted under /v1
│   │   ├── controllers/         # Request handling & HTTP response mapping
│   │   └── services/            # Core business invariants & atomic transactions
│   └── tests/                   # Automated test suite
│       ├── helpers/             # Database resets & mock auth token fixtures
│       └── contract/            # Contract Tests (Vitest + Supertest)
├── AI-LOG.md                    # Auditable AI usage log
├── ROADMAP.md                   # N2 Internal development roadmap
└── README.md                    # Project root documentation
```

---

## 3. The 4 Deterministic Quality Gate Checks

Per project rules and rubric requirements, each quality gate is triggered via a single, non-interactive command from the repo root (it runs in every npm workspace: `shared`, `sandbox`, `checker`, `worker`, `backend`):

| Check            | Command                | Description                                                   |
| ---------------- | ---------------------- | ------------------------------------------------------------- |
| Linting          | `npm run lint`         | Runs `eslint src tests --ext .ts` without hanging.            |
| Formatting       | `npm run format:check` | Verifies style compliance with `prettier --check`.            |
| Type Checking    | `npm run typecheck`    | Validates strict static typing with `tsc --noEmit`.           |
| Contract Testing | `npm test`             | Executes all contract tests via `vitest run` (exit code 0/1). |

---

## 4. Getting Started (Local Setup)

### Prerequisites

- Node.js v20+ LTS
- Docker & Docker Compose (or managed cloud PostgreSQL)
- Git

### Step 1: Clone the repository

```bash
git clone https://github.com/minhthang2k5/leetkob.git
cd leetkob
```

### Step 2: Install dependencies

One lockfile at the repo root installs every workspace. The later steps run inside `backend/`.

```bash
npm ci
cd backend
```

### Step 3: Setup environment variables

`.env.example` lists every variable and holds no values. Create your local `.env` (it fills in the local development defaults and never overwrites an existing `.env`):

```bash
npm run init:env
```

### Step 4: Start PostgreSQL with Docker Compose

```bash
docker compose up -d
```

Verify the container is healthy:

```bash
docker compose ps
```

### Step 5: Run Prisma Migrations and Seed Database

```bash
npm run db:migrate        # applies prisma/migrations to the dev database
npx prisma db seed        # optional: sample data in the dev database
```

### Step 6: Start the Development Server

```bash
npm run dev
```

The server will start at `http://localhost:3000`. Test the health check endpoint:

```bash
curl http://localhost:3000/health
```

---

## 5. Running Contract Tests

Run all contract tests (covering Happy path, Admin role, Student 403, Ownership 403, UUID 400, Reviews Pending 409, Idempotency Replay, Concurrency, and Extensibility):

The tests use their own database, `leetkob_test` (from `TEST_DATABASE_URL`), and never touch the dev database. The helper refuses to reset any database whose name does not end in `_test`. With PostgreSQL running (`docker compose up -d`) and `.env` created, prepare the test database once and run the tests:

```bash
cd backend
npm run db:test:setup   # once: applies migrations to leetkob_test
npm test
```

If your Docker volume was created before `leetkob_test` existed, create it once: `docker compose exec postgres psql -U postgres -c "CREATE DATABASE leetkob_test;"`.

Expected result:

```text
Test Files  1 passed (1)
     Tests  20 passed (20)
```

---

## 6. Postman Collection

A complete Postman test suite is provided under `backend/postman/`:

1. Open Postman -> Click Import.
2. Select `backend/postman/LeeTKOB_PA2_Publish.postman_collection.json`.
3. Select `backend/postman/LeeTKOB_Local.postman_environment.json`.
4. Run the collection. All 10 requests include automated test assertions verifying status codes, RFC 9457 problem schemas, and the `Idempotent-Replayed: true` header.

---

## 7. AI and model usage

**Model.** Google `gemini-2.5-flash` through the Gemini REST API (adapter: `checker/src/gemini-judge.ts`). The deployed worker uses this model (`deploy/README.md`). An Anthropic adapter exists, but it is not used.

**When the model is called.** Only for an Accepted submission, only for its semantic constraints, and once per submission for all of them. Ban-list constraints (`Do not use` / `Do not call` + names in backticks) are decided by the AST hard rules and never reach the model. The prompt holds the lab statement, the semantic constraints and the code with comments stripped. It holds no student name, no student id and no deduction. The model returns `pass` / `violation` / `unsure` with evidence lines. A TA sets every deduction.

**Cost of one lab of 80 submissions.** Measured on the 27 `gemini-2.5-flash` calls of the committed dev-set run (`eval/runs/2026-11-29/calls.jsonl`): 21,615 input and 4,157 output tokens, so on average 800.6 input and 154.0 output tokens per call. At $0.30 per million input tokens and $2.50 per million output tokens:

```text
one call   = 800.6 × 0.30 / 1,000,000 + 154.0 × 2.50 / 1,000,000
           = 0.000240 + 0.000385 = $0.000625
one lab    = 80 Accepted submissions × 1 call × $0.000625 = $0.050
```

A student may resubmit, and each Accepted resubmission is one more call. A lab where every one of the 80 students resubmits once costs about $0.10. A longer statement or longer code costs more; the live call on the deployment used 722 + 114 tokens ($0.0005).

**Limits.** Each call has a timeout, and its output is validated against a schema. Evidence must match a line of the submitted code. A timeout, a schema failure or evidence that does not match turns the verdict into `unsure`. The checker stops calling the model for a lab once its recorded spend reaches $3 (`CHECKER_LAB_COST_CAP_USD`); the remaining verdicts become `unsure` for the TA. The key has a budget set at the provider.

**Keys.** The key lives only in the git-ignored `checker/.env` (local runs) and `deploy/.env.worker` on the VM (worker). It is never in the repository, CI, the frontend, the sandbox or a log; `checker/.env.example` lists the variable names without values. Unit and contract tests use a fake model and never call the provider; `MODEL_OFF=1` turns every model call off.

**Checker command.** From the repository root, after `npm ci` and `npm run build:libs`:

```bash
MODEL_OFF=1 node checker/dist/cli.js eval/leetkob-eval --model-off --out predictions.jsonl
node eval/leetkob-eval/eval.mjs --data eval/leetkob-eval --predictions predictions.jsonl
docker build -f checker/Dockerfile -t leetkob-checker .
```

The commands with Docker and the model on are in `PA3.md` and `checker/README.md`.

---

## 8. Handover Reference

### PA4 checks and guardrail tests (what the graders run)

From the repository root, Node 22 (the published `eval.mjs` needs it). No step below needs a model key or the network after `npm ci`:

```bash
npm ci
npm run build:libs
node scripts/check-eval-data.mjs                 # dev set byte-identical to the published one
npm test -w @leetkob/checker                     # checker: hard rules and the five guardrails, fake model
npx vitest run --root checker tests/guardrail-schema.spec.ts tests/guardrail-evidence.spec.ts   tests/guardrail-timeout.spec.ts tests/guardrail-cost-cap.spec.ts tests/guardrail-no-deduction.spec.ts
npm run lint && npm run format:check && npm run typecheck
```

Backend and worker tests need PostgreSQL (`docker compose up -d` in `backend/`, then `npm run db:test:setup -w backend` with `TEST_DATABASE_URL` ending in `_test`):

```bash
npm test -w backend                              # publish refused: CT-05/06/08/08b/09/13/13b
npx vitest run --root worker tests/sampling.spec.ts tests/queue.integration.spec.ts   # ceil(10%) PASS sample
```

The eval gate itself (CI job `eval`, needs `GEMINI_API_KEY`): `bash scripts/eval-gate.sh`. Model: `gemini-2.5-flash`, host `generativelanguage.googleapis.com:443`. Details, runs and costs: [`PA4.md`](PA4.md).

### PA4 held-out (N1-07)

Build bằng `docker build -f deploy/heldout/Dockerfile -t leetkob-heldout:pa4 .`. Chuẩn bị file key riêng ngoài thư mục ZIP, `/absolute/private/marking.env`, và output rỗng, UID 1000 ghi được. Một lệnh nhận bộ dữ liệu của người chấm:

```bash
docker run --rm --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --tmpfs /tmp:rw,nosuid,nodev,size=64m --env-file /absolute/private/marking.env --mount type=bind,src=/absolute/held-out,dst=/data,readonly --mount type=bind,src=/absolute/output,dst=/out leetkob-heldout:pa4 /data --out /out/predictions.jsonl --calls-out /out/calls.jsonl
```

Model host: `generativelanguage.googleapis.com:443`; hỗ trợ `HTTPS_PROXY` HTTP(S) CONNECT. Không commit/nén `marking.env`; nộp riêng cạnh ZIP. Đầu ra và nghiệm thu: [hướng dẫn N1-07](deploy/heldout/README.md). Phần đã kiểm và việc chờ tích hợp được ghi trong [NOTES.md](NOTES.md); chưa khẳng định nghiệm thu Gemini thật.

- API Contract Specification: Refer to `docs/contract/publish.md`.
- Handover Details & Deliberate Break Recipe for N1: Refer to `backend/HANDOVER.md`.
