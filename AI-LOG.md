# AI Usage Log (AI-LOG.md)

CSC13114 · PA#2 LeeTKOB · Team AI Log

Team: Trần Vũ Quang (23120346), Trịnh Hồ Minh Thắng (23120354), Võ Hữu Thắng (23120355)

## 2026-11-08 — Team planning and role breakdown (PA#2)

Tool: Antigravity (Gemini 3.8 Flash).  
Asked for: analyze `PA2_TEAM_PLAN (1).md`, explain the scope, requirements, and break down tasks for a 3-person team.  
Kept: the sequential handover workflow (Package 0 through Package 4) to eliminate constant cross-team blocking.  
Changed: clarified responsibility boundaries so that N2 implements both unit and contract tests in Vitest + Supertest, while N3 focuses strictly on the API contract specification, test cases, and self-assessment report.  
Rejected: parallel work division originally conceived in earlier drafts; rejected because contract ambiguities would cause N2 and N1 to write conflicting code and CI gates simultaneously.

## 2026-11-09 — Drafting API contract and test specifications (PA#2 N3 Package 1)

Tool: Antigravity (Gemini 3.8 Flash).  
Asked for: draft `docs/contract/publish.md` and `docs/contract/publish-test-cases.md` from the project brief, rubric, and IA#3 `CONTRACT.md` template.  
Kept: 5-section layout from IA#3, RFC 9457 Problem Details format with `application/problem+json`, and domain constraints for the LeeTKOB Human Gate (100% violation, 100% unsure, 10% sampled pass).  
Changed: initial draft followed `CONTRACT.md` in requiring an `Idempotency-Key` header; changed to state-based idempotency because `POST /labs/{labId}/publish` has no variable body and operates on a designated resource URI.  
Rejected: generic error responses (`{ "error": "message" }`) and generic authorization ("authenticated"); replaced with strict tenancy ownership rules (TA assigned to the class).

## 2026-11-09 — Subagent review and security architecture audit

Tool: Antigravity (Research Subagent).  
Asked for: audit `docs/contract/publish.md` and `docs/contract/publish-test-cases.md` against the rubric and lecture slides.  
Kept: confirmation that the contract achieves the highest rubric band (21–25 pts) and covers the necessary deliberate break scenarios.  
Changed: in the contract's processing order, Resource Existence (`404`) was initially checked before Role Validation (`403`). Changed to reject `STUDENT` callers with `403 Forbidden` immediately before database lookups, preventing an information disclosure oracle where students could probe valid lab UUIDs.  
Rejected: initial 13 test cases lacked an extensibility test; added `CT-14` to explicitly test that unexpected request bodies are ignored without corrupting server state.

## 2026-11-09 — Backend Implementation and Contract Test Suite (PA#2 N2 Package 2)

Tool: Antigravity (Gemini 3.8 Flash).  
Asked for: create `ROADMAP.md`, folder structure isolated in `backend/`, Express + TypeScript backend, Prisma schema & seed data, RFC 9457 Problem Details middlewares, core `POST /v1/labs/:labId/publish` endpoint, and full 14 contract tests in Vitest + Supertest.  
Kept: `backend/` isolation, strict processing order enforcing role security before database lookup, atomic publication inside `prisma.$transaction`, and explicit verification of `Idempotent-Replayed: true` header.  
Changed: moved `compose.yaml` into `backend/` directory as requested by N2; structured `src/app.ts` to export the Express instance without starting the listener, allowing Supertest to execute in-memory tests cleanly.  
Rejected: combining dev and test databases into one schema; separated environment URLs in `.env.example` to ensure test runs never purge local development data.

## 2026-11-11 — Team lead (N1): audit of the repository against the brief, rubric and plan

Tool: Claude Code (Claude Sonnet 5.5).
Asked for: compare the repository with the brief, the rubric, `requirement.txt` and `PA2_TEAM_PLAN.md`, and say what the packages of N2 and N3 still lacked.
Kept: the finding that the repo had no CI, `AGENTS.md`, branch protection, `PA2.md` or self-assessment, and that the contract and backend structure were sound.
Changed: the assistant ran the four checks on a fresh clone instead of trusting the handover: `format:check` was red on 15 files, there was no `package-lock.json`, and the tests could not run without a database.
Rejected: the handover's claim "14/14 tests green". With the database up the real result was 13/14 (CT-07 failed); the claim was not repeated anywhere.

## 2026-11-11 — Team lead (N1): fixes to the backend and test package (N2)

Tool: Claude Code (Claude Sonnet 5.5).
Asked for: fix the problems found in the audit, one commit per kind of change.
Kept: the 14 contract tests, the problem-details helpers and the route structure; fixes went in as separate commits (`f7985fc`, `20603d2`, `b681c49`, `56e078f`, `47ceb68`, `6dde8bc`).
Changed: (a) CT-07 sent an id that is not a UUID v4, so the API correctly answered 400; the fixture was corrected in a test-only commit and the validator was then tightened from v1-5 to v4 in a separate commit. (b) The publish transition was read-then-write; it became one conditional `updateMany` (status = DRAFT) so two concurrent requests cannot overwrite `publishedAt`. (c) Tests used `DATABASE_URL` and `resetTestDatabase()` deletes every row; tests now use `TEST_DATABASE_URL` and the helper refuses any database whose name does not end in `_test`. (d) The first CT-15 used `vi.spyOn(prisma.lab, 'findUnique')`, which left the delegate returning `undefined` for later tests; it was changed to spy on `prisma.$transaction`.
Rejected: changing the test and the code in one commit to turn CT-07 green; leaving the validator at v1-5 and loosening the contract instead.

## 2026-11-11 — Team lead (N1): contract check against the IA#3 `CONTRACT.md`

Tool: Claude Code (Claude Sonnet 5.5).
Asked for: compare `docs/contract/publish.md` with the IA#3 template and look for gaps.
Kept: the five-section layout of the contract; the template's rule that every `/v1` error is problem details.
Changed: the assistant probed the running app and found a malformed JSON body gave 500 and an unknown `/v1` path gave an HTML 404. The contract got the type `route-not-found` and the sentence that the publish body is never read (commit `7fa222e`); tests CT-16 and CT-17 were written first and seen failing (`1837f49`), then the code was fixed (`642c66f`).
Rejected: answering a malformed body with 400 `invalid-json` (the endpoint takes no body, so the body parser was removed instead).

## 2026-11-11 — Team lead (N1): `AGENTS.md` and the CI workflow

Tool: Claude Code (Claude Sonnet 5.5).
Asked for: write the rules file with the three permission tiers and a workflow with the same four commands as local.
Kept: one job per check so each is its own required check; the table in `AGENTS.md` linking six rules to commits that really happened.
Changed: the first CI run on PR #1 failed the SonarCloud quality gate (rules S6505 and S8543: `npm ci` without `--ignore-scripts`, `npx`). The workflow now uses `npm ci --ignore-scripts` and `npm run prisma:generate` (commit `5172be0`), checked locally before pushing.
Rejected: making SonarCloud a required check (an outside tool unrelated to the contract could block the merge); writing the admin-may-publish rule as "confirmed by the product owners" (it is the team lead's decision; the contract says so).

## 2026-11-11 — Team lead (N1): branch protection and the red-to-green evidence

Tool: Claude Code (Claude Sonnet 5.5) for checking and for the evidence PR; the ruleset itself was set up by the team lead in the GitHub settings.
Asked for: review the ruleset screenshots and build one deliberate contract break.
Kept: the four required checks, 1 approval, empty bypass list, blocked force-push; the API record in `docs/evidence/main-protection-ruleset.json`.
Changed: the first ruleset screenshots showed enforcement Disabled and 0 targets; the assistant said they would prove `main` was unprotected, and after the fix the API showed it Active on `~DEFAULT_BRANCH`. For the break (PR #2, commit `2bea594`) the guard was commented out instead of using `if (false && ...)`, so ESLint stayed green and only CT-08 and CT-09 failed; the fix commit is `546c0e9`.
Rejected: merging PR #2 (it was closed unmerged); presenting the blocked PR as blocked by the red check alone (it also lacked its approval; `PA2.md` says both).

## 2026-11-11 — Team lead (N1): `PA2.md`, self-assessment and this log

Tool: Claude Code (Claude Sonnet 5.5).
Asked for: write `PA2.md` and `SELF_ASSESSMENT_REPORT.md`, then raise the score where the rubric's top band is met.
Kept: scores tied to a file, commit, PR or run; the "what we did not manage" section.
Changed: the first draft claimed 90; criteria 1, 3, 4, 5 and 6 were raised to full marks (total 96).
Rejected: scoring 100 (an old template in the git history claimed 100 while branch protection did not exist yet); full marks for criterion 2 (`.env.example` has local default values and there is no model key or spending cap).
Note: commits made with the assistant up to PR #2 carry a `Co-Authored-By: Claude` trailer; from the evidence PR onward the team lead asked for it to be left out. AI use is recorded here.

## 2026-11-11 — Team lead (N1): value-free `.env.example`

Tool: Claude Code (Claude Sonnet 5.5).
Asked for: raise criterion 2 by making `.env.example` list every variable without values, without breaking a fresh clone.
Kept: the four variable names and the dev/test database split.
Changed: `.env.example` now holds names only, and a new `npm run init:env` fills the local development defaults into `.env` and never overwrites an existing one; checked on a fresh clone with all four checks green (20/20 tests).
Rejected: claiming a spending cap for a model key that does not exist (the assistant refused to word it that way); scoring criterion 2 at 10 (the self-score is 8).

## 2026-11-23 — Người 1: sandbox phase 1–2

Tool: Codex.
Asked for: implement only the C++ sandbox and its tests, with complete realistic student attempts and nine bounded security probes; stop before the worker.
Kept: shared interfaces, deterministic output comparison, compile inside Docker, network none, UID 1000, equal memory/swap, pids cap, read-only root, dropped capabilities, no-new-privileges, no server env or host bind mounts, and per-test isolation.
Changed: real GCC compilation sometimes exceeded the initial 2-second CPU budget. The user explicitly approved separating compilation (10 CPU seconds / 20 wall seconds) from program execution (2 / 5); contract commit `007b3b5` precedes implementation. No dependency or schema was added. After a machine reset, both memory checks passed with their original 2s CPU / 5s wall / 256 MiB settings, unchanged source and expected verdicts.
Verified: root lint, format:check, typecheck and npm test all returned 0. Sandbox: 72/72 tests against real Docker, including 36 baseline student attempts, 3 resource mistakes, 9 security groups and boundary/recovery checks. All workspaces: 176 tests passed (shared 3, sandbox 72, checker 12, worker wiring 1, backend 88). Backend tests used leetkob_test only. See sandbox/VERIFICATION.md.
Rejected: relabelling failures or increasing the memory-test CPU limit without approval; passing student output off as supervisor metadata; claiming worker, deployment, remote CI or model evaluation is complete. No real model was called, no key was created, and the published dev set was not changed.

## 2026-11-23 — Người 1: bước 4, worker Postgres

Tool: Codex.
Asked for: complete the worker on the existing PA3 schema, with realistic integration verification and no real model calls.
Kept: Postgres SKIP LOCKED queue, existing sandbox/checker signatures, API enqueue-only behavior, student identity and deductions outside checker input, and all sandbox isolation flags.
Changed: the user explicitly approved a direct Prisma client dependency at the repo's existing version, renewable lockedAt leases (15s heartbeat / 2min expiry), and labSpentUsd/labCapUsd in CheckOptions. Contract commit `01d2f4e` precedes implementation; no schema change or dependency upgrade. Added claim/attempt fencing, transactional verdict/call persistence, stable PASS sampling, retry, shutdown and Docker attempt reconciliation. Automatic verdict writes check isReviewed atomically; a concurrency test verifies that a TA review committing while the worker waits for the row lock is preserved.
Verified: root lint, format:check, typecheck and npm test passed. 207 tests passed in 21 files: shared 3, sandbox 72, checker 12, worker 32, backend 88. Worker tests use real PostgreSQL, HTTP API, spawned Node processes, SIGKILL and GCC/Docker; the checker is explicitly fake. Container inventory was empty after testing. See worker/VERIFICATION.md and the updated plan artifact.
Rejected: a production fake-checker fallback, claiming provider calls are exactly once across crash, changing N0's publish policy without agreement, or claiming deploy/real checker integration is complete. The checker export remains a placeholder owned by N2. The eval-data check warned that the published dev set has not been copied in; its hashes were not claimed verified. No real model call, secret, push, PR or deployment was made.

## 2026-11-23 — Người 1: PR #11 SonarCloud security fixes

Tool: Codex.
Asked for: review and fix the failing PR #11 checks.
Found: the original GitHub CI run 45209907800 passed all eight jobs. SonarCloud failed its security rating on a world-writable filesystem probe directory and PATH-based Docker launches; it also flagged backtracking in output normalization.
Changed: the probe is owned by UID 1000 with mode 0700 (its existing EROFS assertion and fixture remain unchanged); Docker launches use known absolute installation paths; output trimming uses a linear backwards scan. Kept the same GCC image digest, removed its redundant tag, and extracted exit classification without changing verdict behavior. No checks or rules were disabled.
Verified locally before push: sandbox lint, format:check, typecheck and 14 targeted regression tests passed, including Docker with PATH empty and a long significant whitespace run. Full CI and SonarCloud are rerun on the fix; their final results must be read from the new run, not inferred from the old one.

## 2026-11-23 — Người 1: CI shutdown fixture timestamp tie

Tool: Codex.
Found: on fix commit 1be1ac7 SonarCloud passed with zero open vulnerabilities and seven CI jobs passed, but root test failed when shutdown waited for the first-inserted submission to become RUNNING. PostgreSQL can give consecutive inserts equal millisecond timestamps; the queue legitimately orders those ties by UUID, so it can claim the second insert instead. A diagnostic against the guarded test DB reproduced this using equal timestamps and reversed UUID order, then removed its own fixtures.
Changed: the user explicitly approved clarifying createdAt/id ordering in contract commit 9617d65 on PR #10. Only after that commit, two queue fixtures requiring an older first job explicitly set its createdAt earlier. The fixture correction has its own commit, without implementation changes, assertion removal or timeout changes. No rule, test, check or label was loosened.
Verified locally: 27/27 queue/sampling/wiring tests passed, plus worker lint, format:check and typecheck. Full remote CI is rerun on the new head before reporting completion.

## 2026-11-29 — Người 1: phase 5 deployment preparation

Tool: Codex.
Asked for: execute phase 5 and guide Azure deployment step by step. The user has Students $100 credit, initially no VM; after comparing available sizes they selected a 2 vCPU/1 GiB Ubuntu 22.04 VM in Australia at the Portal's $8.69/month price for a short demo.
Found: PR #11 was merged into the contract branch, so origin/main still had sandbox/worker placeholders. Created codex/pa3-azure-deploy from main 8815b4a and merged the already reviewed prerequisite branch 417b92a locally, preserving N2's new checker and lockfile dependencies.
Changed: production images/Compose/Caddy, private DB network, worker-only Docker socket, generated ignored credentials, account seed, smoke, backup/isolated restore drill, Ubuntu bootstrap and a small-memory profile with prebuilt image export. Worker now connects the real checker and explicit Anthropic opt-in; default model-off never constructs a provider adapter. No dependency upgrade, schema/backend/checker/CI/eval modification or production fake fallback.
Verified locally: root lint/format/typecheck and 254 tests passed; frontend checks/build and 11 tests passed; dev-set SHA prefixes matched. Linux images built, official migrations and 5 account seed succeeded. Real HTTP→Postgres→Docker→real checker model-off→review/publish smoke passed on default and small-memory configurations; restore drills returned 5 users/1 then 2 submissions in new databases. See deploy/VERIFICATION.md for environment, limitations and exact scope.
Not claimed: Azure VM/public HTTPS, real provider calls, peak memory on 1 GiB, remote CI, tag or video. No Azure resource was created by the assistant; waiting for the VM's public IP/FQDN and SSH details. No key/password is in git or logs. A temporary local Compose tmpfs quoting error was fixed without loosening tests or sandbox isolation.

## 2026-11-29 — Người 1: Azure bootstrap and Windows SSH key permissions

Tool: Codex.
Asked for: continue the authorized phase 5 deployment after the user created the VM and encountered OpenSSH's private-key permissions error.
Changed: removed broad inherited permissions on the single named private-key file, retaining access for its current owner without reading or logging the key. SSH then succeeded with strict host-key checking. Uploaded the committed source and prebuilt Linux image bundle, verified their SHA-256 hashes remotely, installed Docker Engine 29.10.1 / Compose v5.8.1 and enabled 2 GiB host swap; cgroup v2 confirmed. Student sandbox limits were not changed.
Observed: VM is Ubuntu 22.04.5 LTS x86-64 with about 891 MiB RAM. Docker load reported backend/worker/web loaded and remains in progress; subsequent diagnostic SSH connections timed out, so no app startup or database migration was attempted. Waiting for the real Azure DNS FQDN and responsive SSH before HTTPS and application setup. The originally selected Australia East region was blocked by subscription policy; the successful VM's actual region/SKU are not yet confirmed.
Not claimed: completed image import, application health, public HTTPS, cloud E2E, backup/restore or real provider calls. No cloud secret or key contents were logged or committed.

## 2026-11-29 — Người 1: chuyển plan sang VM 4 GiB

Tool: Codex.
Asked for: update the deployment plan after the user created a 4 GiB VM, then wait for its connection details; stop using the 1 GiB approach.
Changed: the plan and deployment guide now use production Compose with DEPLOY_SMALL=0 and sequential Docker builds on the VM. The small-memory override, mandatory host swap and PC image-bundle transfer are no longer in the active procedure. Added the required VM/SSH/DNS/pricing inputs and ordered HTTPS, model-off E2E, resource measurement, restart/recovery and backup/restore acceptance steps. Sandbox limits and the one-worker starting configuration stay the same.
Evidence: kept observations from the 1 GiB attempt as explicitly historical, without treating them as verification of the 4 GiB VM. No SSH, deployment, cloud resource change, code/contract/schema change or new test run was performed for this documentation update. Actual SKU, CPU, region, OS, architecture, price and connection details remain pending from the user.

## 2026-11-29 — Người 1: nhận thông tin VM 4 GiB

Tool: Codex.
Asked for: continue the authorized deployment using the new VM and the replaced key at the existing local path.
Observed: the user's Portal screenshot identifies B2als v2, 2 vCPU/4 GiB, Ubuntu 24.04 x64 and its new public IP/FQDN. DNS A resolves to the supplied IP; port 22 returns an Ubuntu OpenSSH banner. The replacement key inherited broad permissions again, so ACL was restricted to the current owner on that one file without reading its contents.
Prepared: synchronized the plan, guide and verification status for production Compose and sequential builds. Strict SSH checking refused the first connection because the new host is not in known_hosts; requested the public ED25519 fingerprint from Azure Run Command for independent comparison before authentication. No host key was blindly accepted, no application credentials were created and no cloud state was changed at this point.

## 2026-11-29 — Người 1: deploy và nghiệm thu VM 4 GiB

Tool: Codex.
Authorization: the user verified the new VM's ED25519 fingerprint through Azure Run Command; deployment was already requested. Saved only that verified host key, then kept strict checking. The user separately approved copying the named DB dump to the named gitignored PC path after automatic approval review initially rejected the export; no workaround or export occurred before that confirmation.
Changed: uploaded verified source release 809e7365b6b0, installed official Docker/Compose on Ubuntu 24.04 x64 in East Asia, sequentially built production images, generated VM-only credentials, applied four official migrations and seeded five accounts. Started Caddy/backend/worker/Postgres with production Compose, model-off and unchanged sandbox isolation/limits. Added a restart acceptance helper using a complete recursive merge-sort submission and five realistic inputs, plus instructions for the user to try the GUI themselves.
Verified on Azure: public frontend/health 200 and HTTP→HTTPS 308 with TLS validation; full HTTPS smoke passed five logins, queue/Docker/real checker/tenant/privacy/review/publish/replay. Worker stopped→API QUEUED→worker started→ACCEPTED 5/5; after a full service-stack restart the same submission/verdicts remained. DB read-only checks: five users, two submissions, four unique verdicts, each submission one attempt, zero ModelCall. Backup restored into a new _restore_test database with five users/two submissions. Authorized PC copy matched SHA-256 and received owner-only ACL; daily root backup cron installed at 02:15 UTC, retaining seven. All four service containers were running, OOMKilled false/RestartCount zero at the last check.
Corrected: Compose run does not support --no-build; maintenance commands now use --pull never with prebuilt images. The first command stopped before migration. Windows curl had a local Schannel/LSA error; public HTTPS was verified with Node fetch without disabling certificate checks. No test/fixture/timeout/label was loosened, no dependency/schema/contract/backend/checker/eval change or real provider call was made.
Limits: snapshots are not a multi-user or peak-memory benchmark. No GUI automation, VM reboot/crash drill, app rollback to an earlier production release, first scheduled cron firing, remote phase-5 CI, push/PR/tag/video or model-enabled acceptance is claimed. N0 still owns the policy for publishing with queued/running submissions. See deploy/VERIFICATION.md and the updated plan.

## 2026-11-29 — Người 1: reuse Gemini adapter from main

User approved Gemini provider support, then clarified that the worker should simply reuse the checker. Fetched origin/main 8815b4a and verified it is an ancestor of this branch; checker has no diff from main, including its Gemini adapter and key configuration. Main still specified Anthropic in the contract and AGENTS.md; contract changes 5170ed5/e2fc653 precede tests and implementation.
Worker now constructs the existing GeminiJudge and passes it to checkSubmission. Provider auto matches checker CLI (only Gemini key selects Gemini; otherwise Anthropic); explicit selection wins, and optional models retain adapter defaults. MODEL_OFF still defaults to 1. No checker code, dependency, schema or CI was changed. Added provider-selection tests and a complete Fibonacci submission flowing through worker options, real checker and real Gemini adapter with only HTTP mocked; confirms comment removal, hard-rule exclusion from model input, one call, logs and cost-cap suppression. Ten worker tests and ten checker regression tests passed; worker lint/typecheck passed. Existing user-edited password guidance is included. No live model call or auto-deploy pipeline is claimed.
