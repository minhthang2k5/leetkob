# LeeTKOB PA#5 — Interfaces and API Contract, Version 1

CSC13114 · PA#5 LeeTKOB · proposed 17 Dec 2026

This file is the specification of what PA#5 adds. It extends `publish.md` and `pa3-interfaces.md`; where a
section below says it replaces a rule there, this file wins once the PR that implements it is merged (section 9).
Conventions, authentication and the error format are those of `pa3-interfaces.md` B.1 and B.2.
PA#6 extends this file in [`pa6-interfaces.md`](pa6-interfaces.md).

If the code and this file disagree, the code is wrong. To change this file, use its own commit that says why.

FAQ entries are cited at the version the team read:
[`tkob-team/LeeTKOB-FAQ`](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md), 17 Dec 2026.

---

## 1. Errors

New problem types, RFC 9457 as before:

| Slug                       | HTTP | Code                       | Title                             | Trigger                                                                             |
| -------------------------- | ---- | -------------------------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| `submissions-pending`      | 409  | `SUBMISSIONS_PENDING`      | Submissions are still being judged | Publish while a submission of the lab is `QUEUED` or `RUNNING` (section 4).         |
| `appeal-window-closed`     | 409  | `APPEAL_WINDOW_CLOSED`     | Appeal window closed              | An appeal more than 7 days after publish.                                           |
| `not-appealable`           | 409  | `NOT_APPEALABLE`           | Nothing to appeal                 | The constraint took no marks off, or the submission is not the counted one.         |
| `appeal-exists`            | 409  | `APPEAL_EXISTS`            | Deduction already appealed        | A second appeal on the same deduction, whatever the first one's outcome.            |
| `appeal-not-found`         | 404  | `APPEAL_NOT_FOUND`         | Appeal not found                  | `appealId` is a valid UUID but no appeal exists.                                    |
| `appeal-decided`           | 409  | `APPEAL_DECIDED`           | Appeal already decided            | A second decision on an appeal.                                                     |
| `submission-not-counted`   | 409  | `SUBMISSION_NOT_COUNTED`   | Submission does not count         | Adjusting the mark of a submission that is not the student's counted one.           |
| `idempotency-key-reused`   | 409  | `IDEMPOTENCY_KEY_REUSED`   | Idempotency key reused            | The same `Idempotency-Key` with a different `code` (section 5).                     |
| `lab-closed`               | 409  | `LAB_CLOSED`               | Lab takes no more submissions     | A submission received after the deadline (section 11).                               |
| `lab-open`                 | 409  | `LAB_OPEN`                 | Lab still takes submissions       | Publish before the deadline (section 11).                                           |

Existing types used below keep their meaning: `results-not-published`, `submission-not-found`, `forbidden`,
`invalid-request`.

## 2. Appeals (FAQ-13, FAQ-14)

| Method | Path                                      | Who                                              | Response     |
| ------ | ----------------------------------------- | ------------------------------------------------ | ------------ |
| POST   | `/v1/submissions/{submissionId}/appeals`  | the student who owns the submission              | `201 Appeal` |
| GET    | `/v1/labs/{labId}/appeals`                | TA of the class, admin: all; student: their own  | `Appeal[]`   |
| POST   | `/v1/appeals/{appealId}/decision`         | TA of the class, admin                           | `200 Appeal` |

```jsonc
// POST /v1/submissions/{submissionId}/appeals
{ "constraintId": "…", "explanation": "I wrote the merge sort myself, see lines 8 to 30." }

// POST /v1/appeals/{appealId}/decision
{ "decision": "ACCEPTED" | "REJECTED", "reason": "Line 12 calls std::sort." }

Appeal = {
  "id", "labId", "submissionId", "constraintId", "constraintCode",
  "studentName",                    // TA and admin only
  "status": "PENDING" | "ACCEPTED" | "REJECTED",
  "explanation", "createdAt",
  "reason": null | "…",             // the TA's reason, shown to the student
  "decidedAt": null | "…",
  "decidedBy": null | "TA A"        // TA and admin only
}
```

- `explanation` and `reason` are required, not blank, at most 2 000 characters.
- An appeal names a **constraint**, not a verdict: a student knows the constraint ids before publish, so the request
  can be made early and refused without saying whether a deduction exists.
- Order of answers when creating one. Each check runs only if the ones above it passed:
  1. `400 INVALID_REQUEST`: bad ids or body.
  2. `403 FORBIDDEN`: the caller is a TA or an admin.
  3. `404 SUBMISSION_NOT_FOUND`: no such submission, or it belongs to another student (same answer, as in B.5).
  4. `409 RESULTS_NOT_PUBLISHED`: the lab is not published.
  5. `409 NOT_APPEALABLE`: the submission is not the counted one, or the constraint took no marks off it. A constraint
     of another lab, or one that does not exist, answers the same.
  6. `409 APPEAL_EXISTS`: this deduction was appealed before.
  7. `409 APPEAL_WINDOW_CLOSED`: more than 7 × 24 hours since `publishedAt`, by the server's clock.
- **One appeal per deduction.** A rejected appeal is never reopened (FAQ-14). A TA who finds they were wrong corrects the
  mark with section 3.
- Order of answers when deciding: `400` → `404 APPEAL_NOT_FOUND` → `403 FORBIDDEN` → `409 APPEAL_DECIDED`. The decision is
  a compare-and-set on `PENDING`: of two simultaneous decisions exactly one is stored.
- `GET /v1/labs/{labId}/appeals` answers `400` → `404` → `403` as in B.4; newest first. Before publish it is empty.

## 3. Marks after publish (FAQ-12)

| Method | Path                                              | Who                    | Response                 |
| ------ | ------------------------------------------------- | ---------------------- | ------------------------ |
| POST   | `/v1/submissions/{submissionId}/mark-adjustments` | TA of the class, admin | `201 MarkChange`         |

```jsonc
// POST /v1/submissions/{submissionId}/mark-adjustments
{ "score": 8, "reason": "The evidence line was in unused code." }

MarkChange = {
  "id", "kind": "APPEAL_ACCEPTED" | "MANUAL_ADJUSTMENT",
  "oldScore": 5, "newScore": 8, "reason": "…", "createdAt",
  "changedBy": "TA A"               // TA and admin only
}
```

- `score` is an integer from 0 to 10; `reason` is required, not blank, at most 2 000 characters.
- Order of answers: `400` → `404 SUBMISSION_NOT_FOUND` → `403 FORBIDDEN` → `409 RESULTS_NOT_PUBLISHED` →
  `409 SUBMISSION_NOT_COUNTED`.
- **The current mark** is the `newScore` of the latest `MarkChange`, or the formula of B.7 when there is none.
- **Accepting an appeal** removes that deduction. The new mark is the larger of the current mark and the formula
  without the accepted deductions, so accepting never lowers a mark a TA set by hand. It always writes a `MarkChange`,
  in the same transaction as the decision, with the TA's reason.
- Changes to one submission are serialised by locking its row, so `oldScore` is always the mark being replaced.
- Rows are only added, never edited or deleted.

`LabResults` (B.7) gains, additively:

- `StudentResult.markChanges: MarkChange[]`, oldest first; `score` becomes the current mark.
- Each item of `constraints` gains `reason: string | null`, why marks came off: the TA's note, or the automatic reason
  when the TA left none; and `appeal: Appeal | null`. Both `reason` and `note` are `null` unless `outcome` is
  `VIOLATION`, so a proposal the TA rejected leaves no trace (FAQ-08).
- A deduction removed by an accepted appeal shows `outcome: "PASS"`, `deducted: 0` and its `appeal`.

## 4. Publish waits for the queue

Extends `publish.md` section 4. After the role, ownership and replay checks, and before the review check, publish
answers `409 SUBMISSIONS_PENDING` while any submission of the lab is `QUEUED` or `RUNNING`. The worker takes no job of a
published lab, so publishing early would leave that submission waiting for ever.

Publish takes the lab row `FOR UPDATE` before it counts; submitting takes it `FOR SHARE` before it checks the status.
A submission is therefore either counted by publish or refused with `409 LAB_PUBLISHED`. A `FAILED` submission does not
block.

## 5. Submitting twice

`POST /v1/labs/{labId}/submissions` accepts an optional `Idempotency-Key` header, 1 to 100 characters from
`A–Z a–z 0–9 . _ -`; anything else is `400`.

- The key is scoped to (student, lab). The first request creates the submission and answers `202`.
- The same key and the same `code` answers `202` with the stored submission and the header `Idempotent-Replayed: true`.
  It creates nothing and does not count towards the submission limit, so it also works after publish.
- The same key with another `code` is `409 IDEMPOTENCY_KEY_REUSED`.
- Two simultaneous requests with one key create one submission; the database enforces it.

## 6. Judging a lab in parallel, within the cost cap

Replaces, in A.4 rule 8, "healthy attempts of one lab are processed serially".

1. Several submissions of one lab may be `RUNNING` at once. How many is set per worker by `WORKER_CONCURRENCY`
   (default 1). Claiming, leases, fencing and "judged exactly once" are unchanged.
2. Before `checkSubmission()` the worker calls `store.reserveSpend({ lease, labId, labCapUsd })`, which returns the
   `labSpentUsd` to pass to the checker. In one short transaction that locks the lab row it adds up the recorded
   `model_calls` and the open reservations of the lab, then:
   - if that sum plus one more reservation stays within the cap, it stores the reservation and returns the sum;
   - otherwise it stores nothing and returns at least `labCapUsd`, so the checker makes no call and the semantic
     constraints become `UNSURE` with `lab cost cap reached`.
3. A reservation is an upper bound of what one call can cost with the deployed model.
4. `store.finish()` settles the reservation in the transaction that records the real `model_calls`. From then on only the
   recorded cost counts.
5. An attempt that fails or dies after reserving may already have been billed. Its reservation stays open and keeps
   counting as spent. It is never released automatically.

Until this is implemented `reserveSpend()` returns the recorded spend, stores nothing, and labs are still judged serially.

## 7. Traces, metrics and logs

### 7.1 Switching it on

Code uses `@opentelemetry/api`, which does nothing until a process registers the SDK. `backend/src/telemetry.ts` and
`worker/src/telemetry.ts` are loaded first by their process and register it only when `OTEL_EXPORTER_OTLP_ENDPOINT` is
set. Tests and CI leave it unset. A telemetry failure never changes a response or the outcome of a job.

Packages stay on the OpenTelemetry 2.x line (`sdk-node` 0.223.x): 3.x needs Node 22.15, and CI and the images run Node 20.

### 7.2 One trace across the queue

When a submission is created the API stores the W3C `traceparent` of the active span in `submissions.traceparent`
(`null` when telemetry is off). `claim()` returns it with `queuedAt`; the worker continues that trace. A later attempt
continues the same trace with a higher `leetkob.attempt`. Neither value is ever part of an API response.

| Span                    | Process | Covers                                             | Attributes beyond the common ones                                                                                           |
| ----------------------- | ------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| HTTP server span        | backend | the submit request                                 | method, route, status code                                                                                                  |
| `queue.wait`            | worker  | `queuedAt` to the claim                            |                                                                                                                             |
| `submission.process`    | worker  | one attempt; parent of the spans below             | `leetkob.result`                                                                                                            |
| `sandbox.judge`         | worker  | compile and tests in the sandbox                   | `leetkob.result`, `leetkob.tests_passed`, `leetkob.tests_total`                                                             |
| `checker.hard_rules`    | worker  | the AST rules                                      | `leetkob.constraints`                                                                                                       |
| `model.call`            | worker  | one call to the provider                           | `gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `leetkob.cost_usd`, `leetkob.call_status` |
| `verdict.store`         | worker  | the transaction that writes verdicts and the result |                                                                                                                             |

Common attributes of the worker's spans: `leetkob.submission_id`, `leetkob.lab_id`, `leetkob.attempt`. The HTTP span of a
submit carries `leetkob.submission_id` too. Spans made inside `checker/` get them from their parent, because the
checker is never given an identity.

### 7.3 Metrics

| Name                           | Kind          | Labels                          | Recorded by | Dashboard                              |
| ------------------------------ | ------------- | ------------------------------- | ----------- | -------------------------------------- |
| `http.server.request.duration` | histogram, s  | method, route, status code      | backend     | request rate, errors                   |
| `leetkob.queue.depth`          | gauge         |                                 | backend     | queue depth                            |
| `leetkob.queue.oldest_age`     | gauge, s      |                                 | backend     | age of the oldest `QUEUED` job         |
| `leetkob.submission.latency`   | histogram, s  | `outcome`: judged, failed       | worker      | submit to final result; the SLO        |
| `leetkob.judge.duration`       | histogram, s  | `result`                        | worker      | judge time                             |
| `leetkob.model.duration`       | histogram, s  | `model`, `status`               | checker     | model calls: count, latency, errors, timeouts |
| `leetkob.model.cost`           | counter, USD  | `model`                         | checker     | model spend                            |
| `leetkob.lab.spend`            | gauge, USD    | `lab_id`                        | backend     | spend against the cap                  |
| `leetkob.lab.cost_cap`         | gauge, USD    |                                 | worker      | spend against the cap                  |
| `leetkob.verdicts`             | counter       | `verdict`, `source`             | worker      | share of `unsure`                      |

No metric carries a submission id: ids belong in traces and logs.

- The three histograms in seconds set their own bucket boundaries, fine where values fall and with one at 60 s for the
  SLO. The SDK's defaults start at 0–5 s, so every judge time read as 4.75 s (changed 2026-12-23).
- `leetkob.queue.depth` has the unit `{submission}`. With the unit `1` Prometheus stores a gauge as
  `leetkob_queue_depth_ratio`, which the dashboard did not look for (changed 2026-12-23; the dashboard reads both names).

### 7.4 Logs

One JSON object per line on stdout, with `time` (ISO 8601 UTC), `level` (`debug`, `info`, `warn`, `error`), `service`
(`backend` or `worker`), `msg`, and, when there is one, `submissionId`, `attempt` and `traceId`. Searching one
`submissionId` finds every line of that submission in both services. That includes what the checker logs about a model
call: the worker keeps the id in the logging context around `checkSubmission()`, so it is on the line but is never an
argument of the checker and never in a prompt.

### 7.5 Never in a log, a span or a metric

The model API key or any other secret, `Authorization` headers, passwords, session tokens; a prompt, submitted code,
compiler or program output, test data; a student's name, username or student number; the message of an exception (log its
class name, as today). A test checks this for the model spans.

## 8. Database

Migrations `20261217000000_pa5_foundation`, `20261223000000_lab_deadline` and `20261223100000_verdict_changes` only add tables, types, nullable columns
and indexes. The release before them
keeps working on the migrated database, so the application can be rolled back without touching data.

| Object                        | Purpose                                                                                                              |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `appeals`                     | One per deduction: `verdictId` is unique. Status, explanation, who decided, when and why.                            |
| `mark_changes`                | Append-only record of marks after publish. `seq` gives their order.                                                  |
| `spend_reservations`          | Section 6. One per (submission, attempt); open while `settledAt` is null.                                            |
| `labs.dueAt`, `labs.closedAt` | Section 11.                                                                                                          |
| `verdict_changes`             | Append-only record of verdicts a TA changed (`pa3-interfaces.md` B.6, FAQ-10). `seq` gives their order.              |
| `submissions.traceparent`     | Section 7.2.                                                                                                         |
| `submissions.idempotencyKey`  | Section 5. Unique with (student, lab); rows without a key do not conflict.                                           |

## 9. Delivery

| Section     | Delivered by                                       |
| ----------- | -------------------------------------------------- |
| 1, 8        | This PR: the problem types and the schema          |
| 7.1, 7.2    | This PR: packages, empty `telemetry.ts`, the stored `traceparent` |
| 6           | This PR: the `reserveSpend()` call; B4: the rest   |
| 2, 3        | A1 (API), A2 (UI), A5 (`reason` and `note` in B.7) |
| 4, 5        | B3                                                 |
| 7.2 – 7.5   | A3 (SDK, logs), A4 (worker spans), C3 (checker spans and metrics), B5 (dashboard, queue and lab gauges) |
| 10          | Load-test reporting (`modelUsage` on review-queue) |

## 10. Staff Model Usage Summary on Review Queue

Extends `GET /v1/labs/{labId}/review-queue` (TA of the class or admin only, `pa3-interfaces.md` B.6), additively, with a `modelUsage` summary object so the self-contained PA#5 load runner can report how many submissions reached the model and their total cost without database access:

```jsonc
"modelUsage": {
  "submissionsReachedModel": 80, // distinct submissions of this lab with >= 1 ModelCall row
  "callsCount": 80,              // total ModelCall rows for this lab
  "okCalls": 79,
  "errorCalls": 1,
  "timeoutCalls": 0,
  "costUsd": 0.0524              // sum of ModelCall.costUsd for this lab
}
```

- Never exposed to students (the review-queue route already refuses students with `403 FORBIDDEN`).
- Never includes prompts, API keys, provider request ids, or student identities.

## 11. Deadline and counted submission (FAQ-02, FAQ-03, FAQ-12)

`POST /v1/classes/{classId}/labs` accepts an optional `dueAt`: an ISO 8601 date-time with an offset, later than now;
anything else is `400` with the pointer `/dueAt`. Without it, or with `null`, the lab stays open until a TA closes it.
The deadline cannot be changed afterwards. Every `LabSummary` and `Lab` carries:

| Field      | Meaning                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `dueAt`    | The announced deadline, or `null`                                                                    |
| `closedAt` | When a TA closed the lab before its deadline, or `null`                                              |
| `isOpen`   | Whether a submission would be taken now, by the server's clock: not published, not closed, not due   |

- **Submitting.** `409 LAB_CLOSED` when the server received the request at or after `dueAt` or `closedAt`. The time the
  request arrived counts, not the time it is judged: a submission in the queue at the deadline stays valid. The check
  comes after the replay of section 5 and after `409 LAB_PUBLISHED`, before the submission limit.
- **Closing early.** `POST /v1/labs/{labId}/close`, no body, TA of the class or admin, answers `200 LabSummary` with
  `closedAt` set. Order: `400` → `404` → `403`. On a lab that is no longer open it changes nothing and answers the same,
  so repeating it is safe. A closed lab is not reopened. The FAQ has no such action: it is a team decision, so that a TA
  who has every submission does not wait for the deadline.
- **Publishing.** After the replay check and before section 4, publish answers `409 LAB_OPEN` while `isOpen` is true.
- **Counted submission** (B.7): each student's last judged submission. The marks, the review queue, `stats`, appeals,
  mark adjustments and the 10% sample all use it. The rule holds for every lab, also those created before this section.
  Only a counted submission with result `ACCEPTED` can be appealed or have its mark adjusted.

---

## Changelog

| Date       | Version | Change                                                                                                  |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------- |
| 2026-12-17 | v1      | First version: appeals, marks after publish, publish waits for the queue, idempotent submit, parallel judging with reservations, telemetry names. |
| 2026-12-22 | v1.1    | Add additive staff-only `modelUsage` aggregate to `GET /v1/labs/{labId}/review-queue` for PA#5 rubric criterion 4 load-test reporting. |
| 2026-12-23 | v1.2    | Section 11: a lab has a deadline and can be closed early, publish waits for it, and the counted submission is the last judged one (FAQ-02, FAQ-03, FAQ-12). |

## Decisions and sources

| Decision                                                                                          | Status             | Source                     |
| ------------------------------------------------------------------------------------------------- | ------------------ | -------------------------- |
| Appeal one deduction, after publish, within 7 days, with an explanation; the TA answers with a reason. | From the FAQ.  | FAQ-13                     |
| One appeal per deduction, never reopened; the TA may still correct the mark.                      | From the FAQ.      | FAQ-14, FAQ-12             |
| After publish a mark changes per submission, always with a reason, and the old mark is kept.      | From the FAQ.      | FAQ-12                     |
| A student sees each deduction with its reason, never a rejected proposal.                         | From the FAQ.      | FAQ-08                     |
| The trace crosses the queue into the worker; the model span shows the model and its tokens or cost. | From the rubric. | PA#5 rubric, criterion 3   |
| Another student's submission answers `404`, not `403`, to an appeal.                              | Team default, as in B.5. | `pa3-interfaces.md` B.5 |
| Accepting an appeal never lowers a mark set by hand; marks are whole numbers.                     | Team default.      | This PR                    |
| An unsettled reservation keeps counting as spent.                                                 | Team default.      | This PR                    |
