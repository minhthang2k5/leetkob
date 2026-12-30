# LeeTKOB PA#3 — Interfaces and API Contract, Version 1

CSC13114 · PA#3 LeeTKOB · proposed 23 Nov 2026

This file is the specification for PA#3. It has two parts:

- **Part A** — the TypeScript interfaces between the packages (`sandbox`, `checker`, `worker`, `backend`).
  They live in `shared/` so every package imports the same types.
- **Part B** — the new HTTP endpoints. `docs/contract/publish.md` stays the specification for
  `POST /v1/labs/{labId}/publish`; nothing here changes it.

If the code and this file disagree, the code is wrong. To change this file, open a PR that changes only
this file and says why; it needs one approval like any other PR.

PA#5 extends this file in [`pa5-interfaces.md`](pa5-interfaces.md): appeals, marks after publish, idempotent submit,
parallel judging of one lab (replaces part of A.4 rule 8) and telemetry.

PA#6 extends it in [`pa6-interfaces.md`](pa6-interfaces.md): classes and members, limits per lab (replaces the defaults of
A.1), a result for each test (replaces part of A.1 rule 3), editing constraints and a cost cap per lab.

Owners: **N0** = backend, API, DB, CI (Minh Thắng) · **N1** = sandbox, worker, deploy · **N2** = checker, model, eval.

---

## Part A — Interfaces between packages

### A.0 Conventions

- Enum values are UPPERCASE (`PASS`, `VIOLATION`, `UNSURE`), the same in the DB, the API and the UI.
  Only the checker CLI writes lowercase verdicts in `predictions.jsonl`, because `eval.mjs` expects them (brief, section 6).
- Line numbers always refer to the **code as submitted**; line 1 is the first line of the file.
- No interface below carries a student name, student id, email or any secret.

### A.1 `judge()` — sandbox (owner N1)

```ts
export interface Limits {
  cpuSeconds: number; // default 2 per test execution (compilation budget is separate, rule 4)
  wallSeconds: number; // default 5 per test execution; past it the whole container is killed
  memoryMb: number; // default 256; swap = memory (no extra swap)
  pids: number; // default 64
  outputBytes: number; // default 64 * 1024
}

export interface TestCase {
  input: string;
  expectedOutput: string;
}

export type JudgeResult =
  | "ACCEPTED"
  | "WRONG_ANSWER"
  | "TIME_LIMIT"
  | "MEMORY_LIMIT"
  | "RUNTIME_ERROR"
  | "COMPILE_ERROR"
  | "OUTPUT_LIMIT";

export interface JudgeOutcome {
  result: JudgeResult;
  testsPassed: number;
  testsTotal: number;
  compileOutput: string | null; // at most 4 KB, only for COMPILE_ERROR
  durationMs: number;
}

export function judge(
  code: string,
  tests: TestCase[],
  limits?: Partial<Limits>,
): Promise<JudgeOutcome>;
```

Rules:

1. A fault of the submission (wrong output, timeout, memory, crash, compile error) **returns** a `JudgeOutcome`; it never throws.
2. `judge()` throws only when the infrastructure fails (for example the Docker daemon is down). The worker then retries.
3. Stops at the first failing test. Output comparison ignores trailing spaces on each line and trailing empty lines.
4. Compilation runs inside the sandbox too, with a separate fixed budget of **10 CPU seconds and 20 wall seconds**.
   `Limits.cpuSeconds` and `Limits.wallSeconds` apply to each execution of the student's program, not to the compiler.
   The memory, swap, pids and output restrictions and all isolation flags still apply during compilation.
   This avoids charging GCC's header parsing/linking against the student's 2-second runtime budget.
5. `judge()` never receives an API key or any server environment variable.

### A.2 `checkSubmission()` — checker (owner N2)

```ts
export type VerdictValue = "PASS" | "VIOLATION" | "UNSURE";
export type VerdictSource = "HARD_RULE" | "MODEL" | "GUARDRAIL";

export interface CheckConstraint {
  id: string;
  code: string;
  text: string;
} // code = "C1"

export interface CheckInput {
  statement: string;
  constraints: CheckConstraint[];
  code: string; // the code as submitted; the checker removes comments and keeps line numbers
}

export interface CheckVerdict {
  constraintId: string;
  constraintCode: string;
  verdict: VerdictValue;
  source: VerdictSource;
  evidence: { line: number; text: string }[];
  reason: string | null; // e.g. "timeout", "schema invalid", "evidence line 12 does not match"
}

export interface CheckOptions {
  modelOff: boolean; // MODEL_OFF=1: hard rules only, semantic constraints become UNSURE, no network
  judge?: SemanticJudge; // required when modelOff is false
  timeoutMs?: number; // default 30_000 per model call
  labSpentUsd?: number; // worker's sum of persisted ModelCall.costUsd for this lab
  labCapUsd?: number; // configured cap; checker decides whether to call the model
}

export interface CheckResult {
  verdicts: CheckVerdict[]; // exactly one per constraint, in input order
  calls: ModelCallLog[]; // empty when no model call was made; the worker stores them in ModelCall
}

export function checkSubmission(
  input: CheckInput,
  opts: CheckOptions,
): Promise<CheckResult>;

export type ConstraintKind = "BAN_LIST" | "SEMANTIC";
export function classifyConstraint(text: string): ConstraintKind; // pure; the API uses it for Constraint.kind
```

Rules:

1. No field about deductions. Deductions belong to the TA and live in the DB.
2. The checker never touches the DB and never receives an identity. The worker passes only statement, constraints and code.
3. A constraint decided by a hard rule is **not** sent to the model (the call log shows it).
4. Guardrails live in the checker, not in the model adapter: schema check, every evidence line must match the code at that line,
   timeout. If any check fails, the verdict becomes `UNSURE` with `source: 'GUARDRAIL'`.
5. The CLI (`checker <dataset_dir> --out predictions.jsonl`) calls this same function, so the web flow and the graded command agree.

### A.3 `SemanticJudge` — model adapter inside the checker (owner N2)

```ts
export interface SemanticRequest {
  statement: string;
  constraints: CheckConstraint[]; // only semantic constraints a hard rule did not decide
  code: string; // comments removed, line numbers kept
}

export interface ModelCallLog {
  provider: string; // "anthropic", "gemini", or "fitai" (OpenAI-compatible)
  model: string; // chosen by N2 before the real dev-set run
  requestId: string | null; // the provider's request id (required on the real dev-set run)
  inputTokens: number;
  outputTokens: number;
  ms: number;
  costUsd: number;
  status: "OK" | "TIMEOUT" | "API_ERROR";
  prompt: string; // the anonymised prompt, to show no comments or identity were sent
}

export interface SemanticJudge {
  judge(
    req: SemanticRequest,
    opts: { timeoutMs: number },
  ): Promise<{ raw: unknown; call: ModelCallLog }>;
}
```

Rules:

1. The adapter returns **`raw: unknown`** (not trusted). The checker validates it.
2. **One model call per submission**, with every remaining semantic constraint in the same request.
3. A `FakeJudge` with four modes ships with the checker: `valid`, `invalid-json`, `slow` (exceeds the timeout),
   `wrong-evidence`. Unit and contract tests use it; they never open the network or need a key.
4. **Cost cap per lab** (brief, section 3): before calling the model the checker is told the lab's spend so far;
   past the cap it does not call the model and the semantic constraints become `UNSURE` with
   `reason: "lab cost cap reached"`. The cap amount is N2's decision and is recorded in `README.md`.
5. Deployments support Anthropic, Gemini, or FIT-AI (OpenAI-compatible Chat Completions,
   e.g. `https://api-fit.hcmus.edu.vn/v1`, `Qwen-27B`). The worker defaults to `MODEL_OFF=1`;
   merely providing a key never enables calls. With `MODEL_OFF=0`, `CHECKER_PROVIDER` selects
   `anthropic`, `gemini`, `fitai`, or `auto` (default). Auto matches the checker CLI: only a Gemini key
   selects Gemini; only a FIT-AI key selects FIT-AI; otherwise Anthropic is selected. Explicit selection takes precedence and
   unknown providers are rejected. The selected key is required. Optional model variables use
   the existing adapter defaults, just as in the checker CLI. Keys are supplied
   only to the trusted worker environment, never frontend, CI, image builds or student sandboxes.
   One call per submission, anonymisation, guardrails, timeout and cost-cap rules apply to all providers.

### A.4 Queue — `submissions` table (N0 creates jobs, N1 consumes them)

```ts
export interface JudgeJob {
  submissionId: string;
} // the only payload
```

Rules:

1. The queue is the `submissions` table in Postgres. The worker claims a job with `SELECT ... FOR UPDATE SKIP LOCKED`. No Redis.
   Eligible jobs are ordered by `createdAt` ascending, then `id` ascending when timestamps are equal.
   Equal timestamps do not establish insertion order; fixtures requiring an older job must use distinct timestamps.
2. The job carries only `submissionId`. The worker reads code, tests and constraints from the DB. No code or secret in the job.
3. Status: `QUEUED → RUNNING → JUDGED`, or `FAILED` after 3 attempts. Columns `attempts` and `lockedAt`.
   `lockedAt` is a renewable lease: the owner refreshes it every 15 seconds while working.
   A row `RUNNING` with no refresh for more than 2 minutes is reclaimed as `QUEUED`, or `FAILED`
   if it has already reached 3 attempts. Every refresh/result/failure write checks both status and
   the claimed `attempts` value; an old attempt cannot overwrite a new owner.
4. The submit endpoint only inserts a `QUEUED` row and returns `202`. **No judging inside the request handler.**
5. Judged exactly once: `ConstraintVerdict` has `@@unique([submissionId, constraintId])` and the worker upserts.
6. The worker samples the `PASS` verdicts of each lab as `isSampled`: exactly `ceil(10% × P)` of the lab's
   `P` PASS verdicts of counted submissions (B.7), at least one when `P ≥ 1` (FAQ-10). The draw ranks every PASS pair by
   SHA-256 of (seed, lab, submission, constraint) and takes the `k` smallest, so it is random to students
   (the seed is a server secret, `WORKER_SAMPLE_SEED`), reproducible with a fixed seed, and never "the first
   ones" to arrive. Each time a submission's verdicts are written, the worker redraws the sample of the whole
   lab in the same transaction, with the lab row locked; once the last submission is judged, the sample is the
   `k` top-ranked PASS pairs of the lab. A sampled PASS the TA already reviewed stays sampled; an unreviewed
   one the ranking no longer selects leaves the sample.
7. The worker calls `checkSubmission()` only when `judge()` returned `ACCEPTED`.
8. The worker passes `labSpentUsd` and `labCapUsd` in `CheckOptions`, never a lab or student identity.
   Healthy attempts of one lab are processed serially so the next checker sees committed call costs;
   other labs can be processed concurrently. Provider calls are not guaranteed exactly once across a crash.

---

## Part B — HTTP API

### B.1 Conventions

Same as `docs/contract/publish.md` section 1: everything under `/v1`, JSON UTF-8, timestamps ISO 8601 UTC with
milliseconds, ids are UUID v4, `Authorization: Bearer <token>` on every route except login, unknown response fields
are ignored by clients, unknown body fields are ignored by the server.

Every permission check happens on the server. The UI only hides what the server would refuse anyway.

### B.2 Errors

RFC 9457 problem details exactly as in `publish.md` section 2. Every slug there keeps its meaning. New slugs:

| Slug                    | HTTP Status | Code                    | Title                 | Trigger Condition                                                                                                          |
| ----------------------- | ----------- | ----------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `invalid-credentials`   | 401         | `INVALID_CREDENTIALS`   | Invalid credentials   | Login with an unknown username or a wrong password. The same answer for both, so it does not reveal which usernames exist. |
| `class-not-found`       | 404         | `CLASS_NOT_FOUND`       | Class not found       | `classId` is a valid UUID but no class exists.                                                                             |
| `submission-not-found`  | 404         | `SUBMISSION_NOT_FOUND`  | Submission not found  | `submissionId` is a valid UUID but no submission exists, or it belongs to another student.                                 |
| `verdict-not-found`     | 404         | `VERDICT_NOT_FOUND`     | Verdict not found     | `verdictId` is a valid UUID but no verdict exists.                                                                         |
| `lab-published`         | 409         | `LAB_PUBLISHED`         | Lab already published | Submitting to, or reviewing a verdict of, a lab that is already published.                                                 |
| `rate-limited`          | 429         | `RATE_LIMITED`          | Too many submissions  | A student submitted again too soon (B.5).     The response has a `Retry-After` header in seconds.                         |
| `results-not-published` | 409         | `RESULTS_NOT_PUBLISHED` | Results not published | A student asks for the results (B.7) of a lab that is not published yet.                                                   |

`invalid-request` (400) also covers a body that fails validation; `errors[]` lists each `{ pointer, detail }`.

### B.3 Auth

| Method | Path             | Body                         | 200 response                                  |
| ------ | ---------------- | ---------------------------- | --------------------------------------------- |
| POST   | `/v1/auth/login` | `{ "username", "password" }` | `{ "token", "user": User }`                   |
| GET    | `/v1/me`         | –                            | `{ "user": User, "classes": ClassSummary[] }` |

- `User = { id, name, username, role: "ADMIN" | "TA" | "STUDENT" }`
- `ClassSummary = { id, code, name }`: for a TA the classes they are assigned to, for a student the classes they are
  enrolled in, for an admin every class.
- Passwords are hashed with `scrypt` from `node:crypto` (no new dependency) and a per-user salt. The token is an opaque
  random string (32 random bytes, base64url); the DB stores only its SHA-256 hash, so a copy of the DB holds no usable
  token. It is never a password and never logged.
- A token expires **12 hours** after login. After that, every route answers `401 unauthorized`, as for an unknown
  token; the client logs in again. There is no logout endpoint in v1.
- Login body validation: `username` and `password` are required strings, at most 100 and 200 characters. A body that is
  missing, not JSON, or not an object is `400 invalid-request` with `errors[]` pointers (`/username`, `/password`).
- The test accounts of the deployment (1 admin, 2 TAs of two classes, 2 students of the first TA's class) are created
  by `npm run db:seed:accounts -w backend`, which reads their passwords from environment variables. No password is in git.
- PA#2 fixture tokens (`users.token`) still authenticate in the test database only; deployed accounts have none.

### B.4 Labs

| Method | Path                         | Who                                          | Response            |
| ------ | ---------------------------- | -------------------------------------------- | ------------------- |
| GET    | `/v1/classes/{classId}/labs` | TA of the class, admin, student of the class | `LabSummary[]`      |
| POST   | `/v1/classes/{classId}/labs` | TA of the class, admin                       | `201 Lab`           |
| GET    | `/v1/labs/{labId}`           | TA of the class, admin, student of the class | `Lab`               |
| POST   | `/v1/labs/{labId}/publish`   | unchanged, see `publish.md`                  | `LabPublishReceipt` |

```jsonc
// POST /v1/classes/{classId}/labs
{
  "title": "Sorting — merge sort",
  "statement": "markdown text",
  "tests": [{ "input": "3\n3 1 2\n", "expectedOutput": "1 2 3\n" }],
  "constraints": [
    {
      "code": "C1",
      "text": "Do not use `std::sort` or `std::stable_sort`.",
      "deduction": 3,
    },
    {
      "code": "C2",
      "text": "Implement merge sort recursively.",
      "deduction": 5,
    },
  ],
}
```

- `LabSummary = { id, classId, title, status: "DRAFT" | "PUBLISHED", publishedAt, createdAt, dueAt, closedAt,
isOpen, stats?, mine? }` (`dueAt`, `closedAt`, `isOpen`: `pa5-interfaces.md` section 11)
  (additive, 2026-11-29; clients that ignore them keep working):
  - `stats` (TA of the class and admin only) `= { submissions, studentsSubmitted, students, constraints,
requiredReviews, reviewedRequired }`: all submissions of the lab, distinct students who submitted, students
    enrolled in the class, constraints of the lab, verdicts of counted submissions (B.7) needing review (VIOLATION,
    UNSURE, sampled PASS) and how many of those are reviewed. `requiredReviews - reviewedRequired` equals the publish `pendingCount`.
  - `mine` (student only) `= { submissions, constraints, score }`: their own submission count, the lab's constraint
    count, and their score from B.7 once the lab is published (`null` before publish; 0 when the counted submission is not Accepted).
- `Lab = LabSummary & { statement, tests: TestCase[], constraints: Constraint[] }`
- `Constraint = { id, code, text, deduction, kind: "BAN_LIST" | "SEMANTIC" }`. `kind` is set by the server with
  `classifyConstraint()` (A.2); a client value is ignored.
- A student gets `tests: []` (hidden tests stay hidden) and every constraint with its `deduction`, from the moment the
  lab is open, as [FAQ-06](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-06) says (changed
  2026-12-23; it was left out). Whether a submission breaks a constraint is still not shown before publish (B.5).
- A TA of another class gets `403 FORBIDDEN` on every lab route, as in `publish.md`.
- Validation: at least 1 test and at least 1 constraint, constraint codes unique in the lab, `deduction` an integer ≥ 0.
  Upper limits, each a `400 invalid-request` with a pointer such as `/tests/3/input`:

  | Field         | Limit                                                                                        |
  | ------------- | -------------------------------------------------------------------------------------------- |
  | `title`       | 1–200 characters                                                                             |
  | `statement`   | 1–50 000 characters                                                                          |
  | `tests`       | 1–50 items; `input` and `expectedOutput` strings of at most 64 KB (UTF-8) each, may be empty |
  | `constraints` | 1–20 items; `code` 1–16 characters, `text` 1–2 000 characters, `deduction` integer 0–100     |
  | whole body    | at most 2 MB                                                                                 |

- Unknown fields are ignored. The lab is created as `DRAFT`; tests keep the order they were sent in.
- Every lab route answers in this order: `400` (id not a UUID v4), `404` (no such class or lab), `403` (not allowed).

### B.5 Submissions

| Method | Path                             | Who                                            | Response                                 |
| ------ | -------------------------------- | ---------------------------------------------- | ---------------------------------------- |
| POST   | `/v1/labs/{labId}/submissions`   | student of the class                           | `202 Submission` with `status: "QUEUED"` |
| GET    | `/v1/labs/{labId}/submissions`   | student: own only; TA of the class, admin: all | `Submission[]`, newest first             |
| GET    | `/v1/submissions/{submissionId}` | owner, TA of the class, admin                  | `Submission & { code }`                  |

```jsonc
// POST /v1/labs/{labId}/submissions
{ "code": "#include <iostream>\n..." }   // UTF-8, at most 64 KB

Submission = {
  "id", "labId", "studentName" /* TA and admin only */, "createdAt", "judgedAt",
  "status": "QUEUED" | "RUNNING" | "JUDGED" | "FAILED",
  "result": null | "ACCEPTED" | "WRONG_ANSWER" | "TIME_LIMIT" | "MEMORY_LIMIT"
          | "RUNTIME_ERROR" | "COMPILE_ERROR" | "OUTPUT_LIMIT",
  "testsPassed": 3, "testsTotal": 5,
  "compileOutput": "first 4 KB of compiler output, or null"
}
```

- The handler stores the row as `QUEUED` and returns. Judging happens only in the worker (A.4).
- Only a **student enrolled in the lab's class** may submit; a TA or an admin gets `403 FORBIDDEN`. A published lab
  takes no more submissions: `409 LAB_PUBLISHED`; nor does one past its deadline: `409 LAB_CLOSED` (`pa5-interfaces.md`
  section 11). `code` must not be blank and is at most 64 KB (UTF-8); the body at most 256 KB.
- **Submission limit:** before the deadline a student may submit as often as they like, as
  [FAQ-02](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-02) says, but **at least 10 seconds apart in
  one lab**; sooner is `429 RATE_LIMITED`, and `Retry-After` is the number of seconds left (changed 2026-12-23; it was 5
  per 10 minutes). Of two requests at the same moment one passes. The gap is a team decision: it keeps one student from
  filling the queue.
- **Per test** (FAQ-02): tests run in order and stop at the first one that fails. So tests 1 to `testsPassed` passed, the
  next one ended with `result`, and the rest did not run. A client shows each test from these fields; the input and
  output of a test are never sent to a student.
- Before the lab is published, a student's `Submission` **never** contains constraint verdicts or deductions.
- A student asking for another student's submission gets `404 SUBMISSION_NOT_FOUND` (does not reveal that it exists).
- Only `GET /v1/submissions/{submissionId}` carries `code`: the source exactly as submitted (comments included), for
  the owner, a TA of the class or an admin, so a student can re-read what was judged (and later appeal, PA#5). The list
  `GET /v1/labs/{labId}/submissions` never carries `code`: up to 64 KB per submission would make a lab's list heavy,
  and the list is polled while judging runs. (Additive, 2026-11-29.)

### B.6 Review queue (TA of the class, admin)

| Method | Path                              | Response                   |
| ------ | --------------------------------- | -------------------------- |
| GET    | `/v1/labs/{labId}/review-queue`   | `ReviewQueue`              |
| POST   | `/v1/verdicts/{verdictId}/review` | `Verdict` after the review |

```jsonc
ReviewQueue = {
  "labId", "labStatus", "pendingCount",
  "items": [{
    "submission": Submission,
    "code": "the code as submitted, with comments, for the TA",
    "verdicts": [Verdict]
  }]
}

Verdict = {
  "id", "constraintId", "constraintCode", "constraintText", "deduction",
  "verdict": "PASS" | "VIOLATION" | "UNSURE",
  "source": "HARD_RULE" | "MODEL" | "GUARDRAIL",
  "evidence": [{ "line": 12, "text": "std::sort(a, a + n);" }],
  "reason": "short text from the hard rule or the guardrail, or null",
  "requiresReview": true,   // VIOLATION, UNSURE, or a sampled PASS
  "isSampled": false,
  "isReviewed": false,
  "decision": null | "CONFIRMED" | "OVERRIDDEN_PASS" | "OVERRIDDEN_VIOLATION",
  "reviewNote": null,
  "changes": [VerdictChange]   // oldest first (added 2026-12-23)
}

VerdictChange = {
  "id", "from": "PASS", "to": "VIOLATION",   // the verdict in force before and after
  "note": null | "TA's review note", "createdAt", "changedBy": null | "TA A"
}

// POST /v1/verdicts/{verdictId}/review
{
  "decision": "CONFIRMED" | "OVERRIDDEN_PASS" | "OVERRIDDEN_VIOLATION",
  "note": "optional, at most 1000 chars",
  "evidence": [{ "line": 3, "text": "std::sort(a, a + n);" }] // required (>= 1 item) when decision is OVERRIDDEN_VIOLATION (FAQ-09)
}
```

- Who: a TA of the lab's class or an admin. A student or a TA of another class gets `403 FORBIDDEN`; the order is
  `400` → `404` (`LAB_NOT_FOUND` / `VERDICT_NOT_FOUND`) → `403`, as in B.4.
- `items` holds the counted submission (B.7) of each student, newest first, with its verdicts ordered by constraint
  code (changed 2026-12-23, FAQ-02; it was every submission). One the sandbox did not accept has `verdicts: []`. While
  the lab is open the list is provisional: a newer submission replaces the student's item and needs its own review.
- `requiresReview` is computed, never stored: `verdict` is `VIOLATION` or `UNSURE`, or `isSampled` is true.
- Review body: `decision` is required and one of the three values; `note` is optional, a string of at most 1 000
  characters; `evidence` is optional in general, and **required (at least 1 `{ line, text }` item with `line` within
  the submission's line count)** when `decision` is `OVERRIDDEN_VIOLATION` (FAQ-09). Anything else is `400 invalid-request`
  with pointers `/decision`, `/note`, `/evidence`. The review records who and when (FAQ-10).
- An `UNSURE` has nothing to confirm: the TA decides `OVERRIDDEN_PASS` or `OVERRIDDEN_VIOLATION`, as
  [FAQ-09](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-09) says. `CONFIRMED` on it is
  `400 invalid-request` with the pointer `/decision`, after the `404` and `403` checks (changed 2026-12-23; it was
  accepted and deducted nothing).
- A TA may review **any** verdict of the lab, also one with `requiresReview: false`, as
  [FAQ-10](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-10) says; that never blocks publish.
- `changes` records every time the verdict in force changed: the automatic one, then whatever the TA last decided. A
  review that keeps it adds nothing. Rows are only added. Two reviews at once are serialised, so `from` is always the
  verdict being replaced. Never sent to a student.
- A review may be changed again until the lab is published; after that `409 LAB_PUBLISHED`.
- The PA#2 table `submission_reviews` is replaced by these verdicts: publish now counts pending verdicts of the lab's
  submissions. Behaviour of `publish.md` is unchanged.
- `pendingCount` = verdicts of the counted submissions with `requiresReview: true` and `isReviewed: false`. `POST /v1/labs/{labId}/publish`
  keeps refusing with `409 REVIEWS_PENDING` while it is above 0, as in `publish.md`.
- The automatic verdict is kept; the TA's decision is stored next to it, so the eval can compare model and human.

### B.7 Results (marks)

| Method | Path                       | Who                                                                                                                                  | Response     |
| ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| GET    | `/v1/labs/{labId}/results` | TA of the class, admin: every student, any time (a preview before publish); student of the class: only their own, only after publish | `LabResults` |

```jsonc
LabResults = {
  "labId", "labStatus", "publishedAt",
  "items": [StudentResult]          // staff: one per enrolled student, by name; student: exactly one (theirs)
}
StudentResult = {
  "studentId", "studentName",
  "status": "SCORED" | "NO_ACCEPTED_SUBMISSION",
  "submissionId": null | "…",       // the counted submission, Accepted or not; null when there is none
  "submittedAt": null | "…",
  "score": 7,                       // max(0, 10 - totalDeduction); 0 when NO_ACCEPTED_SUBMISSION
  "totalDeduction": 3,
  "constraints": [{                 // by constraint code; empty when NO_ACCEPTED_SUBMISSION
    "constraintId", "code", "text", "deduction",
    "outcome": "PASS" | "VIOLATION" | "PENDING_REVIEW",
    "deducted": 3,                  // deduction when outcome is VIOLATION, else 0
    "evidence": [{ "line": 6, "text": "std::sort(a, a + 3);" }],   // only when outcome is VIOLATION
    "note": null | "TA's review note"
  }]
}
```

- **Scale:** a lab is marked out of 10 and each constraint's `deduction` is taken off that 10 (the dev set's README:
  "the number of points out of 10 that the TA takes off"). `score = max(0, 10 - totalDeduction)`. Team decision.
- **Counted submission:** the student's last judged submission, whatever its result, as
  [FAQ-02](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-02) says (changed 2026-12-23; it was the
  latest `ACCEPTED` one). A `FAILED` submission is skipped: the infrastructure failed, not the student. When the
  counted submission is not `ACCEPTED`, or there is none, the student is `NO_ACCEPTED_SUBMISSION` with `score: 0`, as
  [FAQ-04](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-04) says (changed 2026-12-23; it was
  `null`). `status` still tells it from an Accepted submission that lost every mark.
- **Outcome** is the final one, after review: `OVERRIDDEN_PASS` → PASS, `OVERRIDDEN_VIOLATION` → VIOLATION; otherwise
  the automatic verdict, where `VIOLATION` → VIOLATION and `PASS` → PASS. An `UNSURE` confirmed before 2026-12-23 counts as PASS
  (no proof, no deduction). `PENDING_REVIEW` appears only in a staff preview, for a verdict still needing review; it
  deducts nothing. The model's own verdict, source and reason are never in this response.
- A student gets `409 RESULTS_NOT_PUBLISHED` before publish. Order of answers: `400` → `404` → `403` → `409`, as in B.4.
- What a student sees follows the product owners'
  [FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-08): before publish, the judge result
  only, never a verdict of the hard rules or the model; after publish, each deduction with its constraint, deduction,
  evidence lines and reason (here the TA note). A student never sees a proposal the TA rejected, an `UNSURE` verdict
  or whether the submission was in the 10% sample: this response has no model verdict, source or reason, and an
  `OVERRIDDEN_PASS` or a confirmed `UNSURE` shows as `PASS`.

---

## Changelog

| Date       | Version                                        | Change                                                                                                                                                                                                                                                                      |
| ---------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-23 | v1                                             | First version: package interfaces (judge, checkSubmission, SemanticJudge, queue) and the PA#3 endpoints. `publish.md` unchanged.                                                                                                                                            |
| 2026-11-23 | v1 (clarification)                             | B.3: token format, stored as a hash, 12-hour expiry, login body limits, how the test accounts are created, PA#2 fixture tokens. No path, field or status changes.                                                                                                           |
| 2026-11-23 | v1 (clarification)                             | B.4/B.5: upper size limits, order of 400/404/403, who may submit, sliding submission window and `Retry-After`. No path, field or status changes.                                                                                                                            |
| 2026-11-23 | v1 (clarification)                             | B.6: who may review, order of answers, which submissions the queue lists, review body rules, publish reads the new verdicts. No path, field or status changes.                                                                                                              |
| 2026-11-23 | v1 (clarification, user approved)              | A.1: CPU/wall limits apply per test execution; compilation has a separate 10s CPU/20s wall budget with the same isolation and other resource restrictions. Real GCC compilation of valid submissions sometimes exceeded 2 CPU seconds. No interface or result enum changes. |
| 2026-11-23 | v1 (additive and clarification, user approved) | A.2/A.4: worker supplies lab spend/cap values; lockedAt is a renewable lease with a 15s heartbeat, 2-minute expiry and attempt fencing. No schema change.                                                                                                                   |
| 2026-11-23 | v1 (clarification, user approved)              | A.4: claim order is createdAt, then id for timestamp ties. CI exposed a shutdown fixture assuming two same-millisecond inserts had distinct ages; no queue behavior or timeout changes.                                                                                     |
| 2026-11-29 | v1 (additive, user approved)                   | B.4: optional `stats` (staff) and `mine` (student) on `LabSummary`. B.7: new `GET /v1/labs/{labId}/results` with score = 10 - deductions on the latest Accepted submission; B.2: `results-not-published`. No existing field or status changes.                              |
| 2026-11-29 | v1 (additive, user approved)                   | B.5: `GET /v1/submissions/{submissionId}` also returns `code` (owner, TA of the class, admin); the list stays without it. No existing field or status changes.                                                                                                              |
| 2026-11-29 | v1 (clarification, user approved)              | B.7 and "Decisions and sources": what a student sees before and after publish now cites the product owners' FAQ-08 instead of a team default. No path, field or status changes.                                                                                            |
| 2026-12-17 | v1 (pointer) | PA#5 additions live in `pa5-interfaces.md`. A.4 rule 8 (one attempt per lab at a time) and B.7 (`reason`, `appeal`, `markChanges`) change there, each once its PR is merged. |

## Decisions and sources

| Decision                                                                                                                     | Status                                                                                    | Source                                       |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------- |
| Hard rules first, the model only for constraints they cannot decide; verdicts PASS / VIOLATION / UNSURE with evidence lines. | From the brief.                                                                           | Class project brief, sections 2–3.           |
| Every VIOLATION, every UNSURE and a random 10% of PASS go to a TA; marks are published only after review.                    | From the brief.                                                                           | Class project brief, section 3 (Human gate). |
| Judging runs in a separate worker, never in the request handler; each submission is judged exactly once.                     | From the rubric.                                                                          | PA#3 rubric, criterion 4.                    |
| Queue = Postgres table with `SKIP LOCKED`, payload `{ submissionId }`.                                                       | Team decision, 23/11 meeting.                                                             | `CHOT_INTERFACES.md` (team notes).           |
| Providers Anthropic or Gemini; model and cost caps chosen explicitly for deployment.                                         | Gemini deployment support approved by the user on 29/11; adapter already present on main. | Team notes and user authorisation.           |
| Hard rules parse C++ with `web-tree-sitter` (new dependency, agreed by the team).                                            | Team decision, 23/11 meeting.                                                             | Team notes.                                  |
| Students see judge status and result only, never verdicts or deductions, before publish.                                     | From the product owners' FAQ.                                                             | [FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-08) (2026-10-25). |
| Login with username + password (`scrypt`), opaque session token.                                                             | Team default.                                                                             | Team notes.                                  |
| Submissions of one student at least 10 s apart.                                                                              | Team default (N0).                                                                        | Team notes.                                  |
