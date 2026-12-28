# LeeTKOB PA#6 — Interfaces and API Contract, Version 1

CSC13114 · PA#6 LeeTKOB · proposed 28 Dec 2026

This file is the specification of what PA#6 adds. It extends `publish.md`, `pa3-interfaces.md` and
`pa5-interfaces.md`; where a section below says it replaces a rule there, this file wins once the PR that implements it
is merged (section 8). Conventions, authentication and the error format are those of `pa3-interfaces.md` B.1 and B.2.

If the code and this file disagree, the code is wrong. To change this file, use its own commit that says why.

FAQ entries are cited at the version the team read:
[`tkob-team/LeeTKOB-FAQ`](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md), 28 Dec 2026.

---

## 1. Errors

New problem types, RFC 9457 as before:

| Slug                   | HTTP | Code                   | Title                            | Trigger                                                                     |
| ---------------------- | ---- | ---------------------- | -------------------------------- | --------------------------------------------------------------------------- |
| `class-code-exists`    | 409  | `CLASS_CODE_EXISTS`    | Class code already used          | Creating a class with the code of another class (section 2).                |
| `user-not-found`       | 404  | `USER_NOT_FOUND`       | User not found                   | No account has this username (section 2).                                   |
| `user-role-mismatch`   | 409  | `USER_ROLE_MISMATCH`   | Account has another role         | Assigning an account that is not a TA, or enrolling one that is not a student. |
| `constraint-not-found` | 404  | `CONSTRAINT_NOT_FOUND` | Constraint not found             | The constraint does not exist, or belongs to another lab (section 5).       |
| `deduction-increase`   | 409  | `DEDUCTION_INCREASE`   | A deduction can only be lowered  | Editing a constraint with a higher deduction (section 5).                   |
| `rechecks-pending`     | 409  | `RECHECKS_PENDING`     | Constraints are being rechecked  | Publishing, or reviewing a verdict, before its recheck is done (section 5). |

Existing types keep their meaning.

## 2. Classes and members (FAQ-01)

| Method | Path                                    | Who                    | Response           |
| ------ | --------------------------------------- | ---------------------- | ------------------ |
| POST   | `/v1/classes`                           | admin                  | `201 ClassSummary` |
| GET    | `/v1/classes/{classId}/members`         | TA of the class, admin | `ClassMembers`     |
| POST   | `/v1/classes/{classId}/tas`             | admin                  | `200 Member`       |
| DELETE | `/v1/classes/{classId}/tas/{userId}`    | admin                  | `204`              |
| POST   | `/v1/classes/{classId}/students`        | TA of the class, admin | `200 Member`       |

```jsonc
// POST /v1/classes
{ "code": "CSC13114-03", "name": "C++ Programming, class 03" }

// POST /v1/classes/{classId}/tas and /students
{ "username": "sv.an" }

Member = { "id", "name", "username" }
ClassMembers = { "class": ClassSummary, "tas": [Member], "students": [Member] }   // each by name
```

- `code` is 1–32 characters and `name` 1–200, both trimmed and not blank. `username` is 1–100 characters.
- Order of answers: `400` → `404 CLASS_NOT_FOUND` → `403 FORBIDDEN` → `404 USER_NOT_FOUND` → `409`. `POST /v1/classes`
  answers `400` → `403` → `409 CLASS_CODE_EXISTS`; the unique `classes.code` decides between two requests at once.
- Adding a member twice, or removing a TA who is not assigned, changes nothing and answers the same.
- Access is read from the database on every request, so a removed TA loses the class at once, without logging in again.
  Labs and reviews they made stay.
- The FAQ asks for at least one way for a student to join: here a TA adds them. There is no invite code. Accounts are
  still created by the seed scripts, and a student is not removed from a class through the API.
- An admin lists every class with `GET /v1/me`, as before (B.3).

## 3. Limits per lab (FAQ-05)

Replaces the defaults in `pa3-interfaces.md` A.1.

`POST /v1/classes/{classId}/labs` accepts an optional `limits`:

```jsonc
"limits": { "cpuSeconds": 1, "memoryMb": 256 }   // either may be left out
```

| Limit, per test       | Value                                  | Past it         |
| --------------------- | -------------------------------------- | --------------- |
| CPU time              | integer 1–5 s, default 1               | `TIME_LIMIT`    |
| Wall time             | always 3 × the CPU time                | `TIME_LIMIT`    |
| Memory, swap included | integer 64–512 MB, default 256         | `MEMORY_LIMIT`  |
| Processes and threads | 16, fixed                              | the system refuses to create more |
| Output                | 1 MB, fixed (stdout and stderr)        | `OUTPUT_LIMIT`  |

- Anything outside a range is `400` with a pointer such as `/limits/cpuSeconds`.
- Every `Lab` response carries `limits: { cpuSeconds, wallSeconds, memoryMb }`, for students too. They are fixed when the
  lab is created.
- **Compiling** does not use the lab's limits: always 10 CPU seconds, 20 wall seconds, 256 MB and 64 processes, with the
  same isolation. A lab with 64 MB would otherwise fail in `g++`, not in the student's program. A submission that
  passes a limit while compiling is `COMPILE_ERROR`.
- `OUTPUT_LIMIT` stays its own result. The FAQ files it under a runtime error; the student learns more this way.
- The worker passes the lab's values to `judge()` as `limits`. The nine sandbox minimums do not change.
- Labs created before this migration keep 2 CPU seconds, so students of an open lab are not judged by a stricter rule than
  the one they started with.

## 4. A result for each test (FAQ-02)

Replaces `pa3-interfaces.md` A.1 rule 3, first sentence, and the "Per test" rule of B.5.

```ts
export type TestResult = Exclude<JudgeResult, 'COMPILE_ERROR'>;

export interface JudgeOutcome {
  // the fields of A.1, and:
  testResults: TestResult[]; // one per test, in order; empty when compiling failed
}
```

- `judge()` runs every test, also after one failed. `result` is that of the first test that is not `ACCEPTED`.
  `testsPassed` counts every accepted test, no longer only those before the first failure.
- An infrastructure failure still throws, and nothing is stored.
- `submissions.testResults` stores the list. `Submission` gains `testResults: TestResult[] | null`, for the student too.
  It is `null` until judged and for submissions judged before PA#6: for those a client uses the old rule, that tests
  after the first failure did not run.
- The input, the expected output and the output of a test are still never sent to a student.
- A wrong submission now takes longer: at worst `tests × 3 × cpuSeconds` of wall time. The lease is renewed as before.

## 5. Editing constraints of an open lab (FAQ-07)

A lab takes submissions from the moment it is created, so the middle row of the FAQ's table holds until publish.

| Method | Path                                              | Who                                          | Response                 |
| ------ | ------------------------------------------------- | -------------------------------------------- | ------------------------ |
| PATCH  | `/v1/labs/{labId}/constraints/{constraintId}`     | TA of the class, admin                       | `200 Constraint`         |
| DELETE | `/v1/labs/{labId}/constraints/{constraintId}`     | TA of the class, admin                       | `204`                    |
| GET    | `/v1/labs/{labId}/constraint-revisions`           | TA of the class, admin, student of the class | `ConstraintRevision[]`   |

```jsonc
// PATCH: at least one of the two
{ "text": "Do not call `std::sort`.", "deduction": 2 }

ConstraintRevision = {              // newest first
  "id", "constraintId", "constraintCode",
  "action": "EDITED" | "DELETED",
  "oldText", "newText": null | "…", "oldDeduction", "newDeduction": null | 2,   // null when deleted
  "createdAt",
  "changedBy": null | "TA A"        // TA and admin only
}
```

- `Constraint` gains `revision` (1 when created, one more for each edit) and `updatedAt` (`null` until edited). `Lab` gains
  `constraintsChangedAt`, the time of the latest edit or deletion, or `null`. Students see all three.
- `text` and `deduction` have the limits of B.4. `kind` is computed again from the new text.
- Order of answers: `400` → `404 LAB_NOT_FOUND` → `403` → `404 CONSTRAINT_NOT_FOUND` → `409 LAB_PUBLISHED` →
  `409 DEDUCTION_INCREASE`.
- There is no route to add a constraint. Whether new wording changes the meaning is for the TA to judge, as the FAQ says; the
  revisions let a student compare.
- A `PATCH` that changes nothing answers `200` and records nothing.

### 5.1 What an edit does

In one transaction that locks the lab row:

1. store the new text, deduction, kind, `revision` and `updatedAt`, and one `constraint_revisions` row;
2. for each **counted** submission that has a verdict on this constraint, put the verdict back to waiting: `UNSURE`,
   `GUARDRAIL`, reason `constraint changed`, no evidence, not sampled, not reviewed, no decision or note;
3. if a TA had changed or confirmed that verdict, add a `verdict_changes` row from the verdict in force to `UNSURE`, so the
   record of FAQ-10 stays complete. The verdict row is never deleted by an edit;
4. queue one recheck per such submission, for the new `revision`. Rechecks of older revisions still `QUEUED` become `DONE`.

Every edit does this, also one that only lowers the deduction: the FAQ says each edit cancels the old proposals.

### 5.2 Rechecking

- The worker claims from `constraint_rechecks` with `FOR UPDATE SKIP LOCKED`, only when no submission is `QUEUED`. Lease,
  heartbeat, 3 attempts and fencing are those of A.4 rule 3.
- It does not run the sandbox. It calls `checkSubmission()` with the edited constraint only, so a semantic constraint costs
  one more model call for that submission. Guardrails, anonymisation and the cost cap apply as usual.
- The result is stored only if the constraint still has the recheck's `revision`; then the PASS sample is redrawn (A.4
  rule 6). Otherwise the result is dropped, since a newer recheck exists.
- After 3 failed attempts the recheck is `FAILED` and the verdict stays `UNSURE` with the reason `recheck failed`. A TA
  decides it like any other `UNSURE`; it no longer blocks.
- `spend_reservations` is unique on (submission, attempt). A recheck reserves with
  `attempt = 1000 + 10 × constraint_rechecks.seq + its own attempt`, which no judging attempt can have.

### 5.3 An edit while a submission is being judged

- `claim()` returns the `revision` of each constraint. `finish()` compares it with the stored one: a constraint that was
  edited meanwhile gets the waiting verdict of 5.1 and a recheck; one that was deleted is left out.
- **Lock order: the lab row first, then submission rows.** `finish()` locks the submission first today and the lab later;
  it must change, or an edit and a finishing submission can wait for each other.

### 5.4 Deleting

- The constraint goes with its verdicts, their changes and its rechecks: they no longer affect a mark. The
  `constraint_revisions` row stays, with the text and the deduction it had.
- Fewer PASS verdicts may need another sample, and only the worker holds the seed. The API sets
  `labs.resampleRequestedAt`; the worker redraws the sample and clears it.
- The last constraint may be deleted. Every Accepted submission of that lab is then worth 10.

### 5.5 Review and publish

- `Verdict` gains `isRechecking: boolean`. Reviewing such a verdict is `409 RECHECKS_PENDING`, after the `403` and
  `409 LAB_PUBLISHED` checks.
- Publish answers `409 RECHECKS_PENDING` while the lab has a recheck `QUEUED` or `RUNNING`, or a sample to redraw: after
  `409 SUBMISSIONS_PENDING` and before `409 REVIEWS_PENDING`.

## 6. Cost cap per lab

- `POST /v1/classes/{classId}/labs` accepts an optional `costCapUsd`, a number from 0 to 3; anything else is `400` with the
  pointer `/costCapUsd`. Without it, or with `null`, the lab uses the cap of the deployment.
- `Lab` carries `costCapUsd` for a TA of the class and an admin; a student never gets the field.
- The worker's `labCapUsd` for a job is the smaller of the lab's cap and `CHECKER_LAB_COST_CAP_USD`: a TA can lower the
  cap, never raise it. The rest of `pa5-interfaces.md` section 6 is unchanged.
- With a cap of 0 no model call is made and every semantic constraint is `UNSURE` with `lab cost cap reached`.

## 7. Database

Migration `20261228000000_pa6_foundation` only adds tables, types, columns that are nullable or have a default, and
indexes. The `pa5` release keeps working on the migrated database, so the application can be rolled back without touching
data.

| Object                                       | Purpose                                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| `labs.cpuSeconds`, `labs.memoryMb`           | Section 3. New labs default to 1 and 256; labs that existed before get 2 and 256.       |
| `labs.costCapUsd`                            | Section 6. Null: the cap of the deployment.                                             |
| `labs.resampleRequestedAt`                   | Section 5.4. Null: nothing to redraw.                                                   |
| `submissions.testResults`                    | Section 4. Null: not judged, or judged before PA#6.                                     |
| `constraints.revision`, `constraints.updatedAt` | Section 5.                                                                           |
| `constraint_revisions`                       | Append-only record of edits. `constraintId` has no foreign key, so the row outlives a deleted constraint. |
| `constraint_rechecks`                        | Queue of section 5.2. One per (submission, constraint, revision).                       |

Section 2 needs no change: `classes`, `class_tas` and `class_students` exist since PA#3.

## 8. Delivery

| Section        | Delivered by                                                                      |
| -------------- | --------------------------------------------------------------------------------- |
| 7              | A1, this PR: the schema only. No behaviour changes until the parts below are merged. |
| 2              | C2 (Quang)                                                                        |
| 3              | B1 (Hữu Thắng)                                                                    |
| 4              | B2 (Hữu Thắng)                                                                    |
| 5, 5.1, 5.4, 5.5 | A2 (Minh Thắng)                                                                 |
| 5.2, 5.3       | B4 (Hữu Thắng), and the redraw of 5.4                                             |
| 6              | B3 (Hữu Thắng)                                                                    |

Each part registers its own problem types of section 1.

---

## Changelog

| Date       | Version | Change                                                                                                   |
| ---------- | ------- | -------------------------------------------------------------------------------------------------------- |
| 2026-12-28 | v1      | First version: classes and members, limits per lab, a result for each test, editing constraints, cost cap per lab. |

## Decisions and sources

| Decision                                                                                       | Status        | Source         |
| ---------------------------------------------------------------------------------------------- | ------------- | -------------- |
| Admin creates classes and assigns TAs; a TA adds students.                                     | From the FAQ. | FAQ-01         |
| No invite code: the FAQ asks for one of the two ways.                                          | Team default. | FAQ-01         |
| Default limits and the ranges a TA may choose.                                                 | From the FAQ. | FAQ-05         |
| Compiling keeps its own memory and process limits; open labs keep 2 CPU seconds.               | Team default. | This PR        |
| A student sees the result of each test, never its input or output.                             | From the FAQ. | FAQ-02         |
| No new constraint and no higher deduction once a lab takes submissions; every edit is rechecked and recorded. | From the FAQ. | FAQ-07 |
| A recheck covers counted submissions only, and does not run the tests again.                   | Team default. | FAQ-02, FAQ-07 |
| A TA may lower a lab's cost cap, never raise it.                                               | Team default. | PA#4 rubric, G4 |
