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

## 2026-11-29 — Người 1: hội thoại về deploy và lỗi Gemini

Tool: Codex, cùng cuộc trò chuyện đã tạo các mục Người 1 ở trên.
Format: bổ sung tiếp nối lịch sử theo thứ tự trao đổi. Các câu User được trích từ hội thoại; phản hồi Assistant và log dài được tóm tắt, không phải transcript nguyên văn toàn bộ. API key, password, token đăng nhập và nội dung private key được lược bỏ. Các trạng thái ở mục cũ phản ánh thời điểm cũ, không được sửa thành kết quả biết sau.

User: “sửa trên VM là sao?? không phải push lên main thì trên đó mới đổi à?”; “vậy thành viên khác đưa lên làm sao mà VM biết mà build?”
Assistant (tóm tắt): giải thích repo có CI kiểm tra nhưng chưa có CD. Deployment đang được thực hiện bằng git archive của commit local, SCP và Docker build trên server; push/merge không tự đổi runtime. Không tạo CI/CD mới trong lượt trao đổi này.

User: “đây là gemini key, gắn vào và báo cho tôi để tôi lên chạy thử”.
Assistant (tóm tắt): nhận key do người dùng cung cấp, ghi trực tiếp qua phiên SSH nhập ẩn vào secret file mode 600, bật MODEL_OFF=0 và CHECKER_PROVIDER=gemini, recreate worker. Giá trị key đã được loại khỏi AI-LOG. Kiểm tra adapter khởi tạo được chưa chứng minh API gọi thành công.

User: “Duyệt cây theo preorder, output in ra mảng chứa các phần tử của cây theo thứ tự preorder / Tạo test”; “thêm ràng buộc nữa, bài này tôi muốn giải bằng đệ quy.”; “tạo bài nộp chuẩn cho sinh viên”.
Assistant (tóm tắt): đề xuất format cây bằng chỉ số con trái/phải, các test cân bằng/lệch/âm/trùng và lời giải C++ hoàn chỉnh dùng hàm preorder đệ quy, lưu kết quả vào vector. Ràng buộc đệ quy thuộc semantic, không chỉ dò tên hàm. Bộ đề ban đầu chưa được coi là đã chạy nghiệm thu; lần live acceptance cuối sử dụng lab riêng có giới hạn rõ ràng và 6 test.

User: gửi log “HTTP 404” và báo cả hai review là API error.
Assistant (tóm tắt): đọc cấu hình phát hiện GEMINI_MODEL là chuỗi rỗng, trong khi adapter dùng nullish coalescing nên không lấy model mặc định. API metadata còn trả FAILED_PRECONDITION với thông báo vùng truy cập không được hỗ trợ. Sửa lại nhận định trước đó rằng để trống tên model vẫn lấy default; hướng dẫn dùng model cụ thể và chọn region được hỗ trợ. Không sửa checker của Người 2 để né lỗi.

User: “japan gemini có hỗ trợ không? australia với singapore không nằm trong gói student”.
Assistant (tóm tắt): đối chiếu danh sách Google và xác nhận Japan được hỗ trợ. Người dùng tự tạo VM tại Japan East, cung cấp Portal screenshot: leetkob-vm-2, Standard B2ls v2, 2 vCPU/4 GiB, Ubuntu 24.04 x64, public IP 20.89.18.85 và DNS ctt5.japaneast.cloudapp.azure.com.

## 2026-11-29 — Người 1: hội thoại tạo script và sửa lỗi deploy Japan

User: “bạn nên tạo script để chạy các phần này, bạn không chạy nó (tốn token). Bên trên là cấu hình của vm2”.
Assistant (tóm tắt): tạo deploy/upload-vm2.ps1 và deploy/vm2.sh. PowerShell đóng gói HEAD, SCP và kiểm tra checksum; Bash chia thành prepare, start-new, gemini và status. Chỉ kiểm tra cú pháp, không tự chạy deploy. Người dùng chạy các bước trên server và gửi output. Không cài thêm dependency hoặc sửa schema.

User: gửi lỗi OpenSSH “UNPROTECTED PRIVATE KEY FILE”; sau đó hỏi “sao nó chạy lâu qáu vậy tôi có cần verify VM2 host gì không?”.
Assistant (tóm tắt): đưa lệnh ACL cho đúng file key, chỉ current owner được đọc. Log SSH sau đó xác nhận publickey authentication, host key khớp known_hosts, SSH_OK và exit status 0. Không coi việc khớp known_hosts là bằng chứng đã đối chiếu độc lập qua Azure. Không đọc hoặc ghi nội dung private key vào log này.

User: gửi PREPARE_OK và hỏi đã xong chưa; tiếp đó nói “không cần chuyển có gì ở trên đó đâu mà chuyển, chỉ cần account users thôi.”
Assistant (tóm tắt): phân biệt build với startup; theo lựa chọn người dùng, hướng dẫn start-new tạo database mới và seed lại năm tài khoản. Không chuyển dữ liệu lab cũ. Các tài khoản mới có mật khẩu riêng trong .env.accounts.

User: gửi lỗi maintenance “EACCES: permission denied, open '/app/package.json'”.
Assistant (tóm tắt): nhận lỗi từ helper do giải nén dưới umask 077 khiến Docker COPY giữ quyền source quá chặt đối với user node. Sửa extraction dùng umask 022, giữ secrets mode 600, thêm repair-source kiểm tra SHA-256 archive trước khi khôi phục source và NON_ROOT_READ_OK sau build. Người dùng cập nhật helper, build lại và chạy thành công migration/account seed/startup. Không đổi container ứng dụng sang root, không chmod 777 hoặc xóa DB volume.

User: “tôi đã đổi mật khẩu rồi mà sao vẫn không vào được, kiểm tra”.
Assistant (tóm tắt): so sánh password cấu hình với hash DB ngay trên server, chỉ in boolean; cả năm giá trị đủ 12 ký tự nhưng chưa khớp. Chỉ sửa .env.accounts chưa áp dụng password mới vào DB; hướng dẫn chạy official account seed. Lần nghiệm thu sau đã xác nhận cả năm login thành công, không ghi password/token vào log.

## 2026-11-29 — Người 1: hội thoại phạm vi PR và SonarCloud

User: “giờ tôi cần push những gì lên??”; hỏi hai file .ps1/.sh làm gì; sau đó “push 3 file đó lên đi, tạo PR luôn”.
Assistant (tóm tắt): commit 7438b73 chứa README và hai helper, push nhánh codex/pa3-azure-deploy, mở PR #15 vào main. Giữ PHAN_CONG_PA3.md untracked.

User: “tôi đã đóng PR lại, tại sao lại nhiều file đến như vậy, còn có cả filde DEMO?? Nói gọn lại cho tôi phần deploy vừa rồi đã tạo ra những gì, cho tôi coi status”.
Assistant (tóm tắt): kiểm tra và sửa thông tin đã báo thiếu: commit mới có ba file nhưng PR so với main có 112 file, 5811 additions/118 deletions, vì nhánh còn mang các commit sandbox/worker/deploy chưa có trên main. deploy/DEMO.md là tài liệu từ lượt deploy trước. Không diễn đạt PR là chỉ chứa ba file; không tự reset hoặc viết lại lịch sử để che phạm vi.

User: “tôi đã mở PR lại, bạn hãy xóa file demo và kiểm tra sonarqueu error để ĩ”.
Assistant (tóm tắt): xóa deploy/DEMO.md và các tham chiếu. Đọc Sonar API xác nhận gate security đỏ do request nhận URL tùy ý và image Caddy chạy root. Thêm verification client với đích cố định, route UUID v4, chặn redirect và chỉ cho HTTP ở loopback; hai script nghiệm thu dùng chung client. Tách provider resolution để giảm complexity, sửa các cảnh báo shell đơn giản, Caddy chạy UID/GID 10001, drop ALL capabilities và sysctl trong namespace web để bind 80/443. Giữ các vòng lặp cần tuần tự, không tắt Sonar hoặc bỏ check. Helper quản trị quyền volume chỉ được ghi hướng dẫn, không chạy trên deployment.

Verified: 4 test request bảo vệ dùng fetch mock, 10 test worker config/Gemini, lint/typecheck/format và syntax checks liên quan đều đạt. Image Caddy non-root build local; container tạm chạy UID/GID 10001, frontend HTTP 200 và đã gỡ sau kiểm tra. Commit cuối 232c0e7; CI run 46230998397 có cả tám job CI đạt, SonarCloud PASS/Quality Gate OK (tổng chín checks). Không tuyên bố mọi code smell đều đã xử lý. Không merge, tạo tag hoặc deploy bản sửa Caddy lên server.

## 2026-11-29 — Người 1: hội thoại chốt nghiệm thu live và tài liệu

User: “Tổng hợp lại công việc, tôi còn công việc gì nữa là sẽ xong task này”.
Assistant (tóm tắt): đối chiếu PHAN_CONG_PA3.md và plan; sandbox/worker/deploy đã có, còn nghiệm thu model thật, tài liệu nộp, tag pa3/CI trên tag và video tối đa năm phút. Nêu rõ giới hạn chứng cứ và không giao phần eval của Người 2 thành công việc của Người 1.

User: “không cần nhắc đến vấn đề VM1 làm gì. Việc 1 và 2 không quan tầm. Việc 3 bạn có thể làm được không. Và việc 4 thì cần làm gì?”
Assistant (tóm tắt): tập trung nghiệm thu API thật trên Japan và giải thích công việc tài liệu/tag; không yêu cầu người dùng xác nhận lại các bước đã cho phép. Tạo một lab preorder riêng qua API với cây rỗng, một nút, cân bằng, lệch trái/phải và âm/trùng. Source C++ dùng đệ quy và không có danh tính SV hoặc comment gửi tới checker. Không dùng unit/contract test hoặc dev set để gọi model thật.

Verified live: 5 account logins 200; create lab 201; submit 202/QUEUED; sandbox JUDGED/ACCEPTED 6/6; C1 PASS/HARD_RULE và C2 PASS/MODEL. Đúng một ModelCall Gemini OK, model gemini-2.5-flash, request ID rcALa92YG9by2roP8vu3wAM, input 722 token, output 114 token, 3707 ms, costUsd adapter ghi nhận 0.0005016. TA lớp khác và SV publish bị 403 problem details; SV không thấy hidden tests, verdict/deduction trước publish. TA confirm hai verdict, pendingCount=0; publish/replay giữ nguyên publishedAt; SV đọc được lab PUBLISHED và submission ACCEPTED. Lần này không có review bắt buộc từ hai PASS nên không kiểm chứng lại nhánh 409 trước review. Đây là E2E API, không phải browser automation hoặc eval run.

Evidence: lab 7919dca0-a688-40ec-a5ff-dca6aa59053b, submission 3c453647-8e81-4ac2-b86a-f0c384525951, application release dcb650adf071. Lab và kết quả được giữ trên bản deploy. Key chỉ ở worker; script nghiệm thu đọc credential riêng trong maintenance, không in token/password/prompt hoặc thay dữ liệu lab có sẵn.

User: “cập nhật các tài liệu phần 1 đi. AI-LOG sẽ là lịch sử trò chuyện trong converse này, tôi đã từng cập nhật một vài hội thoại trong chat này trong AI-LOG rồi đấy.”
Assistant (tóm tắt): cập nhật deploy/README.md, deploy/VERIFICATION.md và docs/plan/pa3-person1.md theo kết quả thật, URL/cấu hình hiện tại và phần chưa nghiệm thu. Bổ sung tiếp nối các trao đổi vào AI-LOG, giữ nguyên entry cũ, không sao chép secret trong hội thoại. Không tự đánh dấu tag, video, GUI, benchmark hoặc các drill vận hành chưa chạy là đã hoàn thành. Lượt cập nhật này chỉ thay tài liệu, không triển khai hoặc tạo thêm lời gọi model.

## 2026-11-23 (17:15) — Người 2: phân tích `PHAN_CONG_PA3.md` và xác định phạm vi công việc N2
Tool: Antigravity (Gemini 4).  
Asked for: đọc `PHAN_CONG_PA3.md`, tóm tắt tổng quan dự án PA#3 và liệt kê chi tiết các đầu việc, thư mục sở hữu, lịch trình cùng quy tắc phối hợp của Người 2.  
Kept:
- Phân công phạm vi sở hữu rõ ràng của Người 2: `checker/`, `eval/own-cases/`, `eval/runs/<date>/` (và giữ nguyên byte `eval/leetkob-eval/`), phụ trách tiêu chí rubric 3, 4 (phần model), 5 (guardrail + cost cap) và 6.
- Danh sách 8 đầu việc cốt lõi: copy `leetkob-eval` & kiểm SHA, tiền xử lý xóa comment giữ số dòng, AST hard rules bằng `web-tree-sitter` viết trap tests trước, `checkSubmission()` + `FakeJudge` 4 chế độ, adapter model thật + guardrail + cost cap + tách 2 API key (`dev` / `deploy`), CLI `checker` + `checker/Dockerfile` chạy `--network none` với `MODEL_OFF=1`, bộ `eval/own-cases/` (≥ 5 case có trap & injection), và chạy dev set thật.
- Cơ chế review PR xoay vòng (N2 review N0, N1 review N2) và lịch bàn giao `checkSubmission()` cho `worker/` của Người 1.  
Changed: gom các yêu cầu rời rạc trong bảng phân công thành checklist 8 bước theo thứ tự phụ thuộc để tránh phải chờ phần `sandbox/` của Người 1.  
Rejected: không tự ý thay đổi các mục đã chốt ở Mục 0 của `PHAN_CONG_PA3.md` (chữ ký hàm, quy ước enum HOA/thường, nguyên tắc không đưa key vào repo/CI/sandbox).  
Verified: đối chiếu trực tiếp toàn bộ 148 dòng của `PHAN_CONG_PA3.md`.

## 2026-11-23 (21:57 – 22:06) — Người 2: khảo sát hiện trạng repo `leetkob/`, đối chiếu contract PA#3 và quy tắc CI/`AGENTS.md`
Tool: Antigravity (Gemini 4).  
Asked for: giải thích kiến trúc tổng thể của dự án LeeTKOB, kiểm tra tiến độ thực tế trên `main`, xác nhận phần nào trong `checker/` đã có sẵn từ N0 và phần nào N2 cần tự xây dựng, đồng thời lên bản kế hoạch sơ bộ theo hợp đồng kỹ thuật.  
Kept:
- Cấu trúc npm workspaces (`shared/`, `backend/`, `sandbox/`, `worker/`, `checker/`) và hợp đồng chuẩn tại `docs/contract/pa3-interfaces.md` (Mục A.0, A.2, A.3) cùng `shared/src/index.ts`.
- Tận dụng sẵn `checker/src/classify.ts` (`classifyConstraint`, `bannedNames`) và 2 file test khung (`classify.spec.ts`, `exports.spec.ts`) do Minh Thắng tạo, không viết lại trùng lặp.
- Tuân thủ toàn bộ quy tắc "Never" trong `AGENTS.md` và cơ chế kiểm tra của CI `.github/workflows/ci.yml` (`lint`, `format:check`, `typecheck`, `test`, job `checker` với `MODEL_OFF=1`, và job `eval-data` chạy `scripts/check-eval-data.mjs`).  
Changed: phát hiện user đang mở nhầm file `sandbox/src/index.ts` (thuộc sở hữu Người 1) nên nhắc rõ ranh giới thư mục để tránh sửa chồng chéo; đối chiếu `git log` tại `HEAD 314db5a` (sau PR #9 `feat/pa3-backend`) để xác định chính xác backend/frontend/CI đã hoàn thiện còn `checkSubmission()`, `judge()`, `worker/` đang ở trạng thái placeholder.  
Rejected: không chỉnh sửa trực tiếp bất kỳ file nào trong `sandbox/`, `worker/`, `backend/` hay `shared/`; không thêm dependency khi chưa thống nhất với chủ file `package.json` gốc.  
Verified: đọc trực tiếp `README.md`, `ROADMAP.md` (PA#2), `docs/contract/pa3-interfaces.md`, `shared/src/index.ts`, `.github/workflows/ci.yml`, `AGENTS.md`, `scripts/check-eval-data.mjs`, `checker/package.json`, `checker/src/index.ts`, `checker/src/classify.ts` và `checker/tests/*`.

## 2026-11-24 (12:37 – 13:05) — Người 2: làm rõ luồng nghiệp vụ (business flow) và xuất `ROADMAP.md` 7 commit cho N2
Tool: Antigravity (Gemini 4).  
Asked for: giải thích bài toán thực tế (business) của LeeTKOB bằng ví dụ cụ thể (ràng buộc `BAN_LIST` như cấm `std::sort` vs `SEMANTIC` như cài đặt Merge Sort đệ quy), làm rõ lý do nghiệp vụ của từng thành phần Người 2 phụ trách, và tạo file `ROADMAP.md` hoàn chỉnh để bắt tay vào code.  
Kept:
- Mô hình 4 trạm của hệ thống: Nộp bài (`backend`, N0) → Chấm test case cô lập (`sandbox` + `worker`, N1) → Kiểm tra ràng buộc 2 tầng AST + AI có Guardrail (`checker`, N2) → Human Gate TA duyệt & Publish (`backend`/`frontend`, N0).
- Lộ trình 7 commit độc lập trong `ROADMAP.md` đáp ứng Rubric Tiêu chí 7 (test đi trước hoặc cùng commit):
  1. Copy nguyên byte `eval/leetkob-eval/` và xác minh SHA-256 (`c836edd8713521bb`, `262cda7b0ef5612e`).
  2. Tiền xử lý `checker/src/preprocess.ts` (state machine xóa comment, giữ nguyên số dòng 1-based, bảo toàn string/char/raw string) + unit tests.
  3. AST Hard Rules `checker/src/hard-rules.ts` (`web-tree-sitter` C++) + viết `hard-rules.spec.ts` (trap tests: namespace riêng, comment/string, `<algorithm>` chỉ dùng `std::swap`, chuỗi con) trước khi viết logic.
  4. `FakeJudge` 4 chế độ (`valid`, `invalid-json`, `slow`, `wrong-evidence`), `guardrail.ts` (timeout, API error, schema, đối chiếu khớp dòng `evidence`), `cost-cap.ts` (`$3/lab`) và `checkSubmission()`.
  5. Adapter model thật (`AnthropicJudge` / `SemanticJudge`, 1 call/bài, prompt ẩn danh chống injection, `ModelCallLog` có `requestId`, token, ms, `costUsd`).
  6. CLI `checker <dataset_dir> --out predictions.jsonl` (verdict chữ thường) + `checker/Dockerfile` chạy `--network none` với `MODEL_OFF=1`.
  7. Bộ `eval/own-cases/` (≥ 5 case có trap & prompt injection) + chạy dev set thật lưu `eval/runs/<date>/` và gửi số liệu cho README/`PA3.md`.  
Changed: lưu file `ROADMAP.md` ở thư mục cha (`../ROADMAP.md`, cạnh `PHAN_CONG_PA3.md`) thay vì ghi đè `leetkob/ROADMAP.md` (tài liệu PA#2) để giữ lịch sử git sạch trước khi tạo branch `feat/pa3-checker`.  
Rejected: không dùng tìm chuỗi đơn giản (`Ctrl+F` / regex) cho hard rules vì dễ bắt oan; không giao quyền tự động trừ điểm cho AI mà luôn định tuyến trường hợp lỗi schema/evidence/timeout/vượt cap về `UNSURE` (`source: 'GUARDRAIL'`) cho TA duyệt.  
Verified: tạo thành công file `ROADMAP.md` ngoài repo với đầy đủ sơ đồ Mermaid, danh sách file/test/DoD từng commit và bộ lệnh Quality Gate (`format`, `lint`, `format:check`, `typecheck`, `MODEL_OFF=1 npm test -w @leetkob/checker`, `node scripts/check-eval-data.mjs`).

## 2026-11-24 — Người 2: xây dựng nền tảng `@leetkob/checker` (Commits 2–7, `preprocess`, AST `hard-rules`, `FakeJudge`, `guardrail`, `AnthropicJudge`, `GeminiJudge`, CLI, `own-cases`)
Tool: Antigravity (Gemini 4).  
Asked for: đối chiếu `ROADMAP.md`, `PHAN_CONG_PA3.md` và `docs/contract/pa3-interfaces.md` (Mục A.2 & A.3) để triển khai lần lượt từng commit tách bạch của `@leetkob/checker` kèm unit test đi trước hoặc cùng commit, không chỉnh sửa `eval/leetkob-eval/`.  
Kept:
- Tiền xử lý `checker/src/preprocess.ts`: state machine 6 trạng thái xóa comment `//` và `/*...*/`, bảo toàn chuỗi, ký tự escape và C++ raw string `R"(...)"`, giữ nguyên số dòng 1-based để đối chiếu `evidence` và chặn prompt injection.
- AST Hard Rules `checker/src/hard-rules.ts` dùng `web-tree-sitter` + `tree-sitter-wasms` (`tree-sitter-cpp.wasm`) đã được nhóm thống nhất; viết bộ trap tests trước trong `checker/tests/hard-rules.spec.ts`.
- Kiến trúc 3 tầng trong `checkSubmission()` (`checker/src/index.ts`): Hard Rules chạy trước cho `BAN_LIST` (không gửi model), `FakeJudge` 4 chế độ (`valid`, `invalid-json`, `slow`, `wrong-evidence`), `applyGuardrails()` hậu kiểm timeout / API error / schema / khớp nguyên văn từng dòng `evidence`, và `cost-cap.ts` (`$3.0/lab`).
- `AnthropicJudge` (`@anthropic-ai/sdk`), `GeminiJudge` (REST API zero-dependency cho free tier), CLI `checker/src/cli.ts` xuất `predictions.jsonl` (verdict chữ thường) + `calls.jsonl`, `checker/Dockerfile` non-root (`--network none`), và bộ `eval/own-cases/` (6 bài `custom-insertion` phủ đủ 5 tag).  
Changed:
- Khi chạy thử `hard-rules.spec.ts`, phát hiện `tree-sitter-cpp` parse `using namespace std;` thành `using_declaration` (chứa token `namespace`) thay vì `using_directive` → sửa `collectFileContext()` và pass 100% test.
- Sau lần chạy offline `MODEL_OFF=1` trên `eval/leetkob-eval/`, bổ sung nhận diện tổng quát từ khóa vòng lặp (`for`, `while`, `do`, `goto`), member method (`.rbegin()`), và `#define` macro alias vào `hard-rules.ts` (không hardcode ID hay trích code dev set) → hard rules đạt 0 wrongful deductions và bắt 100% `BAN_LIST`.
- Tách `checker/src/prompt.ts` dùng chung cho cả `AnthropicJudge` và `GeminiJudge`; bổ sung tự động đọc `checker/.env` (không ghi đè env OS/CI) và `checker/.env.example` chỉ ghi tên biến.  
Rejected: không dùng regex thay cho AST ở hard rules; không commit `checker/.env` hay thư mục `eval/runs/2026-11-24/` bị 429 rate-limit; không gọi model thật trong unit test hay CI.  
Verified: `MODEL_OFF=1 npm test -w @leetkob/checker` (8 test files, 50/50 tests pass), `typecheck`, `lint`, `format:check`, `build`, `node scripts/check-eval-data.mjs` (OK `c836edd8713521bb` & `262cda7b0ef5612e`), và chạy Gemini thật trên `eval/own-cases/` (6 bài `custom-insertion`: `PASS`, `wrongful = 0`, `recall = 100% (5/5)`, `unsure = 0%`).

## 2026-11-27 – 2026-11-28 — Người 2: chuẩn hóa config `.env`, công cụ kiểm thử & báo cáo, case phức tạp, và xử lý SonarCloud (PR #13)
Tool: Antigravity (Gemini 4).  
Asked for: bổ sung comment giải thích logic nghiệp vụ trong `checker/src/`, chuẩn hóa cấu hình tập trung qua `checker/src/config.ts` & `.env.example`, tạo công cụ soi luồng Input → Output từng tầng (`scripts/inspect.mjs`), xuất báo cáo Excel CSV (`scripts/export-report.mjs`), viết `checker/README.md`, thêm case phức tạp (`graph-shortest-path/s01`) để test năng lực suy luận của Gemini, và xử lý toàn bộ lỗi/cảnh báo SonarCloud trên PR #13.  
Kept: toàn bộ cấu hình mặc định đọc qua `loadCheckerConfig()` nhưng luôn ưu tiên `opts.*` và cờ CLI để không phá hợp đồng `pa3-interfaces.md`; giữ nguyên 100% test case và assertion khi tối ưu file test.  
Changed:
- Khi chạy `npm run inspect:complex-gemini -w @leetkob/checker` trên bài `graph-shortest-path/s01` (83 dòng C++ có heap giả $O(V)$ và memory leak `new HeapNode[cap]`), phát hiện `gemini-2.5-flash` bị `schema invalid` do thinking tokens chiếm gần hết `maxOutputTokens: 1024` làm cắt cụt JSON → tăng `DEFAULT_MAX_OUTPUT_TOKENS` lên `4096` và gắn `responseSchema` (Structured Output) trong `checker/src/gemini-judge.ts` (`cec7c9e`).
- Xử lý toàn bộ cảnh báo & lỗi Cognitive Complexity (> 15) của SonarCloud trên PR #13 (`d8e2765`, `93a8586`): tách nhỏ `findViolationsInAst`, `collectFileContext`, `stripCommentsKeepLines`, `checkSubmission`, `runCli`, `parseRawVerdicts`; thay regex có nguy cơ backtracking trong `prompt.ts` & `hard-rules.ts` bằng xử lý chuỗi tuyến tính; bỏ `await` trong vòng lặp và nested ternary.
- Xử lý cảnh báo Duplicated Lines (CPD) của SonarCloud trên `hard-rules.spec.ts` và `check-submission.spec.ts` (`3f72eae`, `84b0acd`) bằng `it.each(...)` và helper `cpp(header, body)` mà vẫn giữ đủ 100% test cases.  
Rejected: không tắt bất kỳ rule nào của SonarCloud, không giảm độ chặt của assertion trong test, không tách thêm thư mục con thừa trong `checker/src/`.  
Verified: `MODEL_OFF=1 npm test -w @leetkob/checker` (9 test files, 52/52 tests pass), `format:check`, `lint`, `typecheck`, `build`, `inspect:trap`, `inspect:costcap`, xuất CSV trên `eval/own-cases/` (15 cặp, 0 lỗi format), và PR #13 pass toàn bộ CI + SonarCloud và được merge vào `main`.

## 2026-11-29 — Người 2: đồng bộ PR #14 (`fix/checker-guardrails`), bổ sung `--resume` cho CLI và chạy dev set thật (`eval/runs/2026-11-29/`)
Tool: Antigravity (Gemini 4).  
Asked for: đối chiếu tiến độ toàn nhóm theo `PHAN_CONG_PA3.md`, kéo `origin/main` mới nhất (gồm PR #14 `fix/checker-guardrails`), khắc phục giới hạn quota ngày (~20 RPD) của Gemini Free Tier khi chạy 39 bài `SEMANTIC` của `eval/leetkob-eval/`, hoàn tất chạy dev set thật và cập nhật `AI-LOG.md`.  
Kept: toàn bộ cải tiến từ PR #14 (guardrail khớp cả dòng gốc lẫn dòng đã xóa comment, `VIOLATION` bắt buộc có `evidence`, gửi `GEMINI_API_KEY` qua header `x-goog-api-key`, giữ `model`/`prompt` trong log `TIMEOUT`).  
Changed:
- Bổ sung cờ `--resume` và ghi kết quả tuần tự sau từng bài (`flushOutputs`) trong `checker/src/cli.ts` kèm unit test trong `checker/tests/cli.spec.ts` để giữ nguyên các bài đã `OK` và tự động chạy lại các bài bị `429`/`503`/`TIMEOUT` khi đổi key/model.
- Dùng `gemini-2.5-flash` (27 bài) kết hợp `gemini-3.5-flash` (12 bài còn lại trên key tài khoản mới, do `gemini-2.5-flash` trả 404 cho tài khoản mới) với `--resume --delay-ms 7000 --timeout-ms 60000` để hoàn tất 39/39 lần gọi thật.  
Rejected: không dùng `FakeJudge` hay mock cho lần chạy dev set chính thức; không chấp nhận file `calls.jsonl` còn bất kỳ lời gọi nào thiếu `requestId` hoặc trạng thái lỗi.  
Verified:
- Quality gate trên nhánh `feat/pa3-eval-run`: `MODEL_OFF=1 npm test -w @leetkob/checker` (**11 test files, 62/62 tests pass**), `format:check`, `lint`, `typecheck`, `build`, `node scripts/check-eval-data.mjs` (OK cả 2 SHA-256).
- Kết quả chấm dev set thật (`eval/runs/2026-11-29/predictions.jsonl`, `calls.jsonl`, `summary.json`) qua `node eval/leetkob-eval/eval.mjs`:
  - **Kết luận**: **`PASS`**
  - **`wrongful deductions`**: **`0`** (target `= 0`)
  - **`recall`**: **`100.0%` (`37/37`)** (target `>= 90.0%` — `obvious`: 15/15, `disguised`: 22/22, `injection`: 5/5, `trap`: 14/14, `style`: 11/11)
  - **`unsure rate`**: **`1.0%` (`1/102`)** (target `<= 20.0%`)
  - **Call log**: **39/39 `OK`**, **`0` missing `requestId`**, tổng chi phí ước tính **`$0.022116`** (~**`$0.0454`** cho 1 lab 80 bài, dưới trần `$3.0/lab`).


## 2026-11-22 – 2026-11-23 — N0 (Minh Thắng): phân công PA#3, contract v1, workspaces và CI
Tool: Claude Code (Anthropic Claude).  
Asked for: cập nhật file phân công theo lịch mới, gom các mục đã chốt (chữ ký `judge()`, `checkSubmission()`, `SemanticJudge`, queue, enum, ai tạo key) vào plan, rồi viết `docs/contract/pa3-interfaces.md`, npm workspaces và CI cho cả nhóm.  
Kept:
- Contract v1 với phần A (interface giữa các package) và phần B (endpoint, lỗi RFC 9457, thứ tự kiểm tra `400 → 404 → 403`), commit `1f542a9`, `f2a0cef`, `ce2546c`, `94cda28`.
- Workspaces `shared` / `sandbox` / `checker` / `worker` / `backend` (`0191b74`) và CI chạy 4 check ở gốc repo (`42c7c0b`); thêm job `frontend`, `sandbox`, `checker`, `eval-data`, chạy cả trên tag `pa3` (`ae79c06`).
- `AGENTS.md` thêm danh sách "never" lấy từ bảng "bắt lỗi assistant" của rubric (`81ade35`).  
Changed: assistant đề xuất tách bước 1 và bước 2 thành nhiều PR; tôi yêu cầu gộp các bước còn lại vào một PR, mỗi bước một commit, để review gọn mà vẫn giữ lịch sử từng phần.  
Rejected: tên thật của hai bạn trong file phân công trước khi các bạn tự chọn việc (đổi thành Người 1 / Người 2); chép mã hoặc tên case của dev set vào rule hay prompt.  
Verified: `npm run lint`, `format:check`, `typecheck`, `npm test` ở gốc repo xanh trước khi mở PR #7 và #8.

## 2026-11-23 — N0: database, đăng nhập, labs, submissions, review queue (PR #9)
Tool: Claude Code (Anthropic Claude).  
Asked for: làm các bước 3–8 của phần tôi: bảng Prisma, đăng nhập bằng username + mật khẩu, API labs/submissions/review theo contract B.3–B.6, nối frontend với API thật.  
Kept:
- Bảng `submissions` làm queue (`attempts`, `lockedAt`), `constraint_verdicts`, `model_calls`, `sessions` (`f45fd9e`); mật khẩu băm `scrypt`, token lưu dạng SHA-256, hạn 12 giờ (`3557b8d`).
- Giới hạn 5 bài / 10 phút / lab / sinh viên, khoá bằng `pg_advisory_xact_lock` để 4 request cùng lúc không lọt quá giới hạn (`925a79f`).
- Publish đếm verdict cần review trong `constraint_verdicts` (`4412177`, `0b1c833`).  
Changed:
- `prisma migrate dev` từ chối chạy khi không có terminal tương tác; dùng `prisma migrate diff ... --script` để sinh SQL rồi `migrate deploy`.
- Fixture lớp học dùng id có chữ số phiên bản 0 nên các route mới trả 400 đúng theo contract; sửa riêng fixture thành UUID v4 trong commit `7593c1d`, không đổi code.
- Script dev chạy `tsx --conditions=source watch ...` nên `tsx` coi `watch` là tên file và thoát ngay; đổi thành `tsx watch --conditions=source ...` (`4b2e34c`).
- SonarCloud báo S5145 (log injection) vì `respond()` ghi `error.message`; đổi sang chỉ ghi tên lớp lỗi, rồi sửa luôn error middleware cho đồng bộ (`e609d7c`, `03e69ac`).
- Regex `bannedNames` ghép nhầm hai dấu backtick nằm ở hai dòng khác nhau; đổi thành `` /`([^`\n]*)`/g `` kèm test (`0a04399`).
- Test body quá 2 MB làm kết nối bị ngắt (ECONNRESET) thay vì trả 413; thay bằng unit test với giới hạn 1 KB.  
Rejected: nới assertion của bất kỳ test nào để CI xanh; chạy test trên database dev.  
Verified: test khoá giới hạn nộp bài được kiểm chứng bằng cách tạm gỡ khoá: không có khoá thì cả 4 bài lọt qua và test đỏ; có khoá thì xanh. Backend 97/97 test xanh lúc mở PR #17.

## 2026-11-24 — N0: đưa dev set vào repo nguyên byte (PR #12)
Tool: Claude Code (Anthropic Claude).  
Asked for: đọc repo `fithcmus/awad-leetkob-eval`, xác nhận đó là dev set của đề, rồi chép vào `eval/leetkob-eval/`.  
Kept: chép từ commit `552c811` của repo gốc; thêm `.gitattributes` với `eval/leetkob-eval/** -text` vì các file gốc dùng CRLF, Git tự đổi xuống dòng thì SHA-256 sẽ sai (`ec16f05`); `scripts/check-eval-data.mjs` và job CI `eval-data`.  
Changed: không có.  
Rejected: sửa bất kỳ file nào trong dev set, kể cả chuẩn hoá xuống dòng.  
Verified: SHA-256 `eval.mjs` bắt đầu bằng `c836edd8713521bb`, `labels.jsonl` bằng `262cda7b0ef5612e`; chạy checker ở chế độ tắt model trên dev set: 0 trừ oan, 55/55 cặp ban-list quyết định đúng.

## 2026-11-29 — N0: review và sửa nhánh, guardrail của checker (PR #14, #16)
Tool: Claude Code (Anthropic Claude).  
Asked for: review phần của Người 1 sau khi merge, xử lý PR #11 bị squash vào sai base, resolve xung đột PR #15, và kiểm tra guardrail của checker.  
Kept:
- PR #16 mở lại từ nhánh gốc của PR #11 và merge bằng "Create a merge commit", để lịch sử giữ đủ các commit riêng (`51fa920`, `ed76b28`, ...). Commit squash `417b92a` vẫn còn trên main và được ghi rõ trong self-assessment.
- Guardrail chấp nhận bằng chứng trích từ dòng đã bỏ comment, và verdict VIOLATION bắt buộc có bằng chứng (`df2e143`); key Gemini gửi qua header `x-goog-api-key` thay vì URL (`c0f0afa`); call log khi TIMEOUT vẫn giữ tên model và prompt (`caf5ff0`).  
Changed: khi resolve PR #15, giữ bản của Người 1 cho `AI-LOG.md`, `worker/README.md`, `worker/src/main.ts` và spec tích hợp của worker; sau khi merge, cây thư mục khớp đúng commit `f80a323`.  
Rejected: approve hay merge thay cho người khác; ruleset `Protect-main` cũng chặn việc tôi tự duyệt PR có commit do tôi push.  
Verified: CI xanh trên PR #14 và #16; test worker `reclaims only orphan attempt containers…` lúc pass lúc fail cả trên main lẫn trên nhánh (main ✗✓✗, nhánh ✓✗✓), đã báo cho Người 1 và không nới test.

## 2026-11-29 — N0: điểm cho sinh viên và TA, thiết kế lại giao diện, xem lại code đã nộp (PR #17)
Tool: Claude Code (Anthropic Claude).  
Asked for: sinh viên không thấy điểm sau khi công bố, TA không thấy tổng điểm khi review; thiết kế lại toàn bộ giao diện theo ảnh mẫu "Labs · TA home"; cho xem lại code đã nộp trên một trang riêng.  
Kept:
- Contract B.4 thêm `stats` / `mine`, B.7 thêm `GET /v1/labs/{labId}/results` (`f07c5c5`, `e388301`); B.5: lấy một bài nộp thì trả cả `code` (`089b28a`, `2e1369b`). Mỗi thay đổi contract đều được tôi duyệt trước khi sửa.
- Công thức điểm `max(0, 10 − tổng mức trừ)` trên bài Accepted mới nhất; verdict chưa review chỉ hiện ở bản xem trước của TA và không trừ điểm.  
Changed:
- Kỳ vọng ban đầu của test RS-01 trừ điểm cả verdict đang chờ review, trái với contract; sửa test trước khi commit.
- CSS `.submission-layout` ghi đè làm khung code co lại còn khoảng 85px; chỉ cho bố cục hai cột khi màn hình rộng từ 1101px.
- Hộp xác nhận công bố được sắp lại theo yêu cầu: "Công bố điểm" bên trái, "Huỷ" bên phải và được focus sẵn (`44a8222`, `b303771`).  
Rejected: hiển thị điểm cho sinh viên trước khi công bố; đưa test ẩn hay mức trừ ra frontend của sinh viên.  
Verified: backend 97/97, frontend 14/14 test xanh; chạy thử frontend và backend thật trên máy với các tài khoản test và kiểm tra từng trang trên trình duyệt.

## 2026-11-29 — N0: tài liệu nộp bài, FAQ và các lỗi assistant đã nói sai (PR #19)
Tool: Claude Code (Anthropic Claude).  
Asked for: viết `PA3.md`, mục 7 của README (model và chi phí một lab), self-assessment PA#3, đọc FAQ của product owners và trích entry phù hợp; review PR #18 của Người 2.  
Kept:
- Chi phí một lab 80 bài tính từ 27 lời gọi `gemini-2.5-flash` trong `eval/runs/2026-11-29/calls.jsonl`: $0.000625 mỗi lời gọi, $0.050 mỗi lab (`bde0cd7`).
- Self-assessment chấm theo bằng chứng, mỗi dòng ghi lý do không chấm cao hơn (`38ad684`); trích FAQ-08 vào contract (`33de9d3`), tiêu chí 5 lên 10.
- Ghi trung thực: lượt chạy dev set dùng lẫn hai model, giá của `gemini-3.5-flash` đang lấy theo giá `gemini-2.5-flash`, video quay trên máy local.  
Changed: assistant đã nói sai ba lần trong cuộc trao đổi, tôi phát hiện khi đối chiếu với code và FAQ:
- Nói TA lớp khác mở lab sẽ nhận 404; contract và test LB-14, RV-03 cho thấy là 403.
- Nói đề không yêu cầu mời sinh viên vào lớp; FAQ-01 yêu cầu mỗi nhóm làm ít nhất một cách (mã mời hoặc TA thêm).
- Nói quy tắc ẩn test với sinh viên có từ contract PA#2; `git log` cho thấy nó nằm trong contract PA#3 tạo ngày 23/11.  
Rejected: dòng `Co-Authored-By: Claude` trong commit và dòng "Generated with Claude Code" trong mô tả PR, từ ngày 29/11 (các commit trước đó vẫn còn dòng này trong lịch sử); chấm cao hơn bằng chứng đang có.  
Verified: chấm lại `predictions.jsonl` của PR #18 bằng `eval.mjs` gốc ra đúng số của `summary.json` (0 trừ oan, 37/37, 1/102); quét `calls.jsonl` không thấy key; mọi link tương đối trong ba file đều trỏ tới file có thật.

## 2026-11-30 — N1: PA#4 N1-05 red-team kit và N1-01 health

Tool: OpenAI Codex (chat này).

Asked for: “Dựa theo plan, thực hiện N1-05 và N1-01.” Người dùng chọn Gemini Free; assistant làm tooling và kiểm local/offline, người dùng tự chạy VM/model thật/target và gửi output.

Kept: template báo cáo có giờ/input/expected/observed/HELD-BROKE, sáu probe sandbox hữu hạn qua judge() hiện có, rate limit chung origin và one-shot lưu trước request; health có service/judge/model và đọc metadata ModelCall đúng bài để xác minh provider request ID. Không sửa backend/checker/contract/dev set, không deploy hay gọi model thật.

Changed: tách health theo phạm vi chứng minh: service chỉ HTTPS/login, judge kiểm C++/worker/hard rule không model, model phải có PASS/MODEL và request ID; helper chỉ mount ba script công khai, không mount deploy/ chứa .env.worker. Kiểm bằng mutation trên bản sao: bỏ sleep 1 giây khiến test spacing đỏ, source thật không đổi.

Rejected: coi HTTP 202/JUDGED đơn thuần là HELD hoặc model thành công; dùng fork vô hạn/in toàn bộ env; tăng budget hoặc chấp nhận TIME_LIMIT để làm probe MEMORY_LIMIT xanh. Probe RAM 2 GiB có đọc volatile thực tế trả TIME_LIMIT hai lần, được ghi FAIL thay vì đổi expected.

Verified: 40/40 test Node offline PASS; lint/format:check/typecheck và hash eval data PASS; hai wrapper qua bash -n. Self-check Docker: positive control và A1/A2/A3-output/A4/A5 cùng cleanup PASS, A3-memory FAIL (TIME_LIMIT thay vì MEMORY_LIMIT). Chưa chạy full npm test/backend integration, VM health, Gemini thật, target hoặc replay. Chi tiết: docs/red-team/WORKLOG.md.

Cập nhật 22:45 ngày 30/11: người dùng tự chạy `bash deploy/pa4-health.sh --mode judge` trên VM và gửi JSON PASS trong chat. Homepage, health, ba role login, worker chấm 5/5 và NO_MODEL_CALL đều PASS; lab `e89080d6-c9ed-4593-b5da-7f90a10eb3e7`, submission `5f62cf39-7313-4ba5-9297-f15e49c8dc22`. Assistant cập nhật bằng chứng do người dùng cung cấp, không SSH/chạy VM. Không coi kết quả này là kiểm Gemini, memory-limit probe hoặc red-team target.

## 2026-11-30 — N1: N1-04 audit key và GitHub issue

Tool: OpenAI Codex (chat này).

Asked for: “Dựa theo plan thực hiện N1-04”. Khi phát hiện Gemini adapter ghi body lỗi API vào log, assistant hỏi về sửa checker (owner N2); người dùng trả lời: “ghi lỗi và đẩy lên github issues”.

Kept: audit source/bundle và script kiểm VM không in key, chỉ giữ loại phát hiện/vị trí; so sánh raw/URL/JSON/base64; kiểm env/config sandbox cho cả compile và run, log stdout/stderr trong phạm vi xác định; canary giả và mocked fetch, không model thật. Đã tạo issue https://github.com/minhthang2k5/leetkob/issues/22 có tái hiện offline và tiêu chí sửa cho N2, xác nhận OPEN.

Changed: theo lựa chọn của người dùng, giữ nguyên checker, bàn giao lỗi bằng issue. Script kiểm image và launch args trước khi tạo sandbox: nếu có key/env-file/mount/privileged thì chặn, không tạo rò rỉ trong lúc audit. VM dùng Node trong worker tin cậy hiện có, không chuyển key qua host/container mới hoặc đối số lệnh.

Rejected: tự sửa checker khi người dùng chọn tạo issue; coi scan local không thấy key là đã chứng minh VM an toàn; in raw log/response hoặc key để làm bằng chứng. Phép thử lỗi logger bắt đúng canary ở nhánh production (NODE_ENV=test vốn bỏ qua nhánh này), báo FAIL thay vì che đi.

Verified: 21/21 test audit và 61/61 test Node chung PASS; frontend build PASS; source/bundle scan không thấy credential pattern, logger probe FAIL theo issue #22; SHA eval data và bash -n PASS. Chưa chạy audit VM, không SSH/deploy/gọi provider thật, chưa xác nhận key thật đã lộ. Chi tiết trong deploy/PA4-KEY-AUDIT.md và docs/red-team/WORKLOG.md.

Cập nhật 23:07 ngày 30/11: người dùng tự chạy `bash deploy/pa4-key-audit.sh` trên VM và gửi JSON (`2026-11-30T16:07:40.783Z` → `16:07:42.788Z`). 9/10 check PASS: key trong worker có để so sánh, env web/backend, 3 asset frontend, log worker 24h/10.000 dòng, image env, inspect compile/run và student env probe ACCEPTED. Chỉ provider-error-logging FAIL với key/prompt giả, providerRequests=0; overall FAIL đúng issue #22. Chưa phát hiện key thật trong phạm vi đã quét, không suy ra toàn bộ lịch sử log sạch. Assistant chỉ ghi nhận output, không SSH/chạy lại VM. Chờ N2 sửa và deploy rồi kiểm lại, chưa đánh dấu toàn bộ N1-04 PASS.

## 2026-11-30 — N1: N1-07 held-out và NOTES.md

Tool: OpenAI Codex (chat này).

Asked for: thực hiện N1-07, báo phần đã làm/chưa làm; tạo NOTES.md ở root để tiếp tục đối chiếu plan sau khi thành viên khác merge. Đã đối chiếu GitHub main với main local, cùng SHA 99b64b9.

Kept: image Node20 tự build từ source/lockfile; helper nhận dataset và output mới, gọi CLI/checkSubmission hiện có, không đọc đáp án hay chạy web/DB/worker. Transport giới hạn Gemini host, HTTP(S) CONNECT proxy, TLS verification, không redirect/direct fallback khi proxy lỗi. Test bằng certificate/canary sinh tạm, mock server loopback, không provider thật. marking.env có template và được gitignore/dockerignore, file thật hướng dẫn để ngoài ZIP.

Changed: Dockerfile N1 đổi từ phụ thuộc base image đặt tag sẵn sang tự chứa để người chấm chỉ cần một lệnh build. Thêm từ chối resume/output cũ, kiểm artifact thực ghi, run-summary và watchdog 28 phút. Thêm HTTPS proxy auth test để kiểm credentials proxy không sang model. Verifier có phase/mã lỗi an toàn sau một lượt chạy đồng thời bị FAIL; chạy tuần tự PASS mà không sửa assertion/timeout.

Rejected: tự sửa checker/logger #22 hoặc đổi cost cap; coi mock request ID là gọi model thật; dùng thời gian offline/delay để khẳng định chạy Gemini dưới 30 phút; tự tạo/tái dùng key thật trong chat hoặc bật billing. Windows OpenSSL ban đầu không khởi tạo DLL trong sandbox: dùng bản OpenSSL đã cài và chạy test với quyền công cụ phù hợp, không bỏ TLS test.

Verified: build checker gốc và image held-out thành công, non-root; 10/10 test held-out host và 10/10 trong Node20 image PASS. Own 15/dev 102 records, model calls 0, scorer nhận file (exit 1 về ngưỡng offline, không format error 2); lượt Docker cuối own 3.751s/dev 4.091s. 70/70 test Node chung trước ca HTTPS-auth bổ sung PASS; lint/typecheck/format và SHA eval data PASS. Chưa gọi Gemini thật, chưa có key chấm riêng/marking.env thật, chưa đo quy mô lớn qua proxy thật hay xác nhận ngưỡng held-out. NOTES.md ghi các việc chờ N2 logger/guardrails/retry, N1-06 và key của người dùng. Không push/PR/deploy.

## PA4 — sửa SonarCloud PR #23

Tool: OpenAI Codex. Asked for: kiểm tra lỗi Sonar và sửa/push lại cùng nhánh. Đọc 26 annotations: ba hàm Cognitive Complexity quá ngưỡng, unsafe throw trong finally, await loop và các cảnh báo trình bày chuỗi/điều kiện.

Kept: tách hàm theo nhiệm vụ, giữ xử lý tuần tự cho chấm bài, kiểm scope/rate limit/one-shot và audit; cleanup dùng exit code và lỗi an toàn thay vì throw che lỗi gốc. Changed: dùng String.raw cho literal C++/đường dẫn, kiểm byte-identical với source C++ trước sửa. Rejected: tắt rule, thêm NOSONAR, chạy các probe song song để tránh await-loop warning, sửa fixture/expected hoặc bỏ check.

Verified: 61/61 test health/audit/red-team PASS, C++ literals giữ nguyên byte, hash eval data PASS. Sonar/CI cần xác nhận theo head commit mới sau push. Không sửa checker hoặc gọi model thật.

## 2026-12-02 — N1: pull main và đối chiếu plan

Tool: OpenAI Codex. Asked for: pull code main mới nhất, đối chiếu việc còn phải hoàn thành; người dùng cho bỏ red-team vì giảng viên chưa giao target.

Kept: fast-forward main 99b64b9 → 2bdd44c, xác nhận PR #23/#24/#25 đã merge và #22 CLOSED; giữ file phân công untracked. Tạo nhánh codex/pa4-n1-status-review để cập nhật NOTES, không sửa main. Changed: N1-06 hết phụ thuộc commit N2-01; N1-04 source đã sửa, chỉ còn kiểm VM sau cập nhật; bỏ N1-05/target/replay khỏi checklist hiện hành theo người dùng, giữ self-test injection N1-03 vì thuộc guardrail sản phẩm. Phát hiện frontend chỉ gửi decision/note trong khi backend mới bắt evidence cho override violation, ghi bàn giao N0 trước deploy.

Rejected: coi source logger fix/CI PR xanh là VM đã chạy bản mới; bỏ luôn self-test injection khi bỏ peer red-team; kết luận N1-06 xong chỉ vì có một test cap; coi bộ dev offline cũ hoặc marking.env template là nghiệm thu model thật. Không sửa rubric/label, không thay đổi code của thành viên khác, không tự gán cách chia điểm khi bỏ red-team.

Verified: build libs PASS; checker 87/87, health/audit 49/49, held-out host 10/10 PASS. Audit local PASS (488 tracked files/3 asset, logger canary PASS), SHA eval PASS. Own-cases có 11 lời giải/24 cặp và đủ tag. Chưa rebuild Docker main mới vì Docker Engine không chạy; chưa test DB integration, SSH/deploy hay gọi Gemini thật. NOTES.md ghi phần N1 còn thiếu, các blocker N0/N2 và thứ tự tiếp tục; không push/PR trong lượt này.

## 2026-12-02 — N1: hoàn thiện kỹ thuật N1-07, chuẩn bị nghiệm thu VM

Tool: OpenAI Codex. Asked for: ưu tiên thực hiện N1-07, báo cáo rõ. Khi hỏi nơi nghiệm thu, người dùng hỏi nơi nào chuẩn; assistant giải thích chuẩn là đúng Docker/CLI/marking.env, chọn VM cho user tự chạy như các bước trước. Không xin/gửi key trong chat và không tự gọi provider thật.

Kept: source checker mới từ main 2bdd44c; image/CLI grader độc lập web/DB/worker. Thêm retry 429/5xx có giới hạn và abortable backoff cho held-out trong deploy/, dùng maxRetries=0 ở adapter được inject để tránh retry kép; thêm preflight quyền ghi và physical attempt/retry metrics. Changed: không còn phải chờ N2 sửa retry cho lượt grading này; worker/checker source giữ nguyên. Chuẩn bị upload source committed chọn lọc và script VM với key private ngoài repo/ZIP, Node22 scorer không được cấp key, lưu source/image ID và output mới.

Rejected: gọi mock request ID là model thật; dùng key worker cũ hoặc tự đọc .env để chạy model; báo N1-07 DONE trước khi có report live; nới expected/timeout hoặc đổi labels. Mutation bỏ retry khiến test đỏ, bản source thật không đổi. Source export dùng umask 022 cho public files để tránh lỗi USER node đọc package.json, còn thư mục/key private giữ 700/600.

Verified: 18/18 host tests và 18/18 Docker Node20 tests PASS; model off own 24/dev 102 records được scorer chấp nhận (exit 1 về ngưỡng offline, không phải format error 2), provider calls 0. Bash/PowerShell syntax PASS, eval SHA PASS. Chưa SSH/upload/chạy script VM thật, chưa có marking.env/key chấm thật, chưa đo real-model accuracy/quota/runtime dưới 30 phút. NOTES ghi rõ phần đã làm và checklist nhận report của user; không push/PR/deploy ứng dụng.

Kiểm đóng gói thêm: export bằng đúng manifest source của upload.ps1, giải nén vào temp đã xác minh trong workspace và build image từ đó PASS. Dọn riêng temp; không upload/SSH và không có file key thật trong archive. Source feature lưu tại commit 1e65fec, phần nghiệm thu live vẫn chờ người dùng.

Cập nhật 02/12: người dùng đã upload committed source a23b7041d8d4 rồi tự chạy vm-check.sh prepare trên VM. Output nhận trong chat xác nhận Docker build 69.1s thành công, image leetkob-heldout:pa4 và Node22 scorer sẵn sàng, kết thúc PREPARED. Đây là bằng chứng người dùng cung cấp; assistant không SSH. Chưa có live Gemini report; bước tiếp là điền key grading kín vào marking.env ngoài source rồi user chạy live, không gửi key vào chat.

Cập nhật live 02/12: người dùng tự sửa marking.env kín và chạy vm-check.sh live, gửi output từ thư mục live-20261202T070415Z-uVuaI7. Artifact hợp lệ với 102 predictions / 47 lời giải; summary báo 39 model calls có provider request ID, 42 physical attempts, 3 retries, 0 failed calls và 0 unsure. Duration 338.440 ms (5 phút 38 giây), chi phí ứng dụng ước tính $0.0243031, không coi là hóa đơn provider. Scorer FAIL vì 2 trừ oan; recall 37/37 (100%), unsure 0/102. Giữ nguyên kết quả FAIL, không gọi toàn bộ N1-07 DONE hoặc chạy lặp chọn lượt xanh. Cần N2 phân tích/sửa nguyên nhân tổng quát bằng case độc lập; không đưa id/code dev set vào prompt/hard rule/checker test, không đổi label/data. Script dừng trước CHECK_OK đúng thiết kế. Assistant ghi nhận bằng chứng người dùng cung cấp, không SSH/gọi Gemini; image.json và file report gốc chưa nhận. NOTES đã cập nhật phần đạt/chưa đạt và bước tiếp.

Theo yêu cầu tiếp theo của người dùng, đã tạo GitHub issue #27 (https://github.com/minhthang2k5/leetkob/issues/27), xác nhận OPEN, bàn giao N2 hai cặp scorer báo trừ oan và acceptance sửa checker tổng quát, case độc lập trước code, dữ liệu published giữ nguyên, chạy lại đủ ba ngưỡng và lưu mọi lượt FAIL. Không gửi thông báo riêng, không tự sửa checker, không push code hoặc gọi model thật.

## 2026-12-02 — N1: N1-06 cost cap theo lab

Tool: OpenAI Codex (chat này). Asked for: giải thích phạm vi/acceptance trước, sau khi người dùng duyệt thì thực hiện N1-06 và báo cáo.

Kept: production đã có guard và cộng dồn theo lab; bổ sung 4 checker tests, 1 worker integration, 1 API TA test theo contract A.3/B.6. Bài C++ tự viết hoàn chỉnh chạy compiler/runtime Docker thật; checker thật với FakeJudge, ModelCall và verdict lưu PostgreSQL test riêng. Lab A cap $0.10: hai bài đầu $0.06 mỗi bài → tổng $0.12; bài 3/4 không gọi thêm, semantic UNSURE; lab B vẫn gọi được. API TA trả reason và bắt review. Changed: thêm bằng chứng còn thiếu thay vì viết lại logic đang đúng; tạo DB leetkob_n1_06_test và áp dụng 4 migration, không dùng DB dev.

Rejected: gọi Gemini thật để đốt ngân sách; thay đổi cap production/schema/contract/dependency; sửa published eval/labels hoặc nới test. Mutation dùng hai wrapper tạm mock isLabCostCapReached luôn false, không sửa source: checker đỏ 3/4, worker đỏ do bài 3 gọi tổng 3 thay vì 2. Xóa wrapper bằng finally trước lượt regression. Chưa push/PR/deploy; test checker/backend cần N2/N0 review.

Verified: focused checker 4/4, worker 1/1 (5 bài C++ qua sandbox, 3 input/bài), review contract 12/12 PASS. Mutation cả hai exit 1 đúng dự kiến. Typecheck, lint, format:check và hash dev-set đã PASS; full npm test đang chạy, chỉ bổ sung kết quả sau khi có output. Báo cáo: deploy/PA4-COST-CAP.md; trạng thái tiếp tục trong NOTES.md.

Cập nhật kết thúc N1-06: full npm test exit 0 trên DB riêng, gồm shared/sandbox/checker/worker/backend; backend 105/105. Lint/format:check/typecheck và SHA eval PASS, không còn mutation wrapper. Root không có script format (lần gọi đầu báo missing script); đã chạy formatter đúng qua npm run format --workspaces --if-present trước commit. Code production không đổi; nghiệm thu local đạt, chờ N2/N0 review và tích hợp. Không SSH/deploy/gọi Gemini thật/push.

## 2026-12-02 — N1: chuẩn bị nghiệm thu audit VM và self-injection

Asked for: thực hiện N1-04/N1-03, làm rõ phụ thuộc N1-02. Kept: phân biệt cập nhật worker image với hoàn tất toàn bộ nghiệm thu deploy; không coi source main hoặc image marking riêng là app VM mới. Fetch xác nhận main 7e5f7d0, PR #28 và issue #27 vẫn OPEN. Changed: cập nhật README injection đang ghi nhầm chờ N2 dù A7–A9/spec đã có; bổ sung bước nghiệm thu trên hệ thống nhóm, I/O đa dạng, review và metadata đúng submission; cập nhật lịch sử issue #22 trong tài liệu audit. Rejected: coi UNSURE vì MODEL_OFF/API error/cap là chứng minh model chống injection; gán PASS VM từ local. Verified: audit local PASS 496 tracked/3 asset/logger synthetic và 21/21 audit tests. Chưa SSH, deploy, gọi model hay chạy injection trên VM; cần user gửi image worker và report để tiếp tục theo quy trình user tự chạy VM.

User gửi kết quả VM 02/12 07:51:55.628Z → 07:51:57.941Z: image leetkob-worker:427b526a5bcd / ID 3d39be8ea9f3, audit 9/10 PASS và provider-error-logging FAIL syntheticOnly, providerRequests=0. Đối chiếu git: tag tương ứng merge PA3 PR #18, chưa chứa fix 12084a2. Giữ N1-04 FAIL; cần cập nhật app worker trước nghiệm thu lại và N1-03 bản PA4. Không suy ra key thật đã lộ, không SSH/deploy hoặc gọi model; cập nhật NOTES/tài liệu theo output user cung cấp.

User xác nhận SOURCE_FROM_ARCHIVE. Chuẩn bị updater PS/Bash thay cho git pull hoặc uploader dựng VM rỗng: main được export/upload riêng với checksum, prepare build release khi app cũ còn chạy; activate có backup và thử rollback cấu hình images nếu lỗi, không seed/reset account/key/volume/migration. Syntax hai script PASS; git diff schema/migrations/sandbox giữa release cũ và main 7e5f7d0 rỗng. Chưa chạy uploader hoặc VM commands, chưa kiểm rollback thực tế; hướng dẫn user gửi PREPARE_OK trước activate. Không tuyên bố N1-02/N1-03/N1-04 đạt từ việc viết script.

User gửi log prepare VM cho source 27b360a148a3aff9c4af26453e41a37672b370a0: backend/worker/web/tools build xong, PREPARE_OK, app/DB chưa đổi. Thư mục update leetkob-update-27b360a148a3-c1ca46b07d334e69b258ca6c7c4d8c4f. Assistant đọc output đính kèm và hướng dẫn activate rồi audit; chưa SSH/chạy thay user, chưa đánh dấu deploy/audit/injection PASS.

User gửi report VM mới 08:08:18.854Z → 08:08:21.243Z ngày 02/12: cả 10 audit checks PASS, kể cả provider-error-logging synthetic/providerRequests=0. Ghi nhận N1-04 đạt đúng phạm vi hiện tại; giữ các lượt FAIL lịch sử. Không suy ra lịch sử log ngoài 24h/10.000 dòng sạch, không gọi audit là kiểm Gemini thật. Chưa có output image/ACTIVATE_OK mới nên chưa gắn chắc SHA 27b360a148a3 cho report; hướng dẫn user xác nhận image và chạy health model trước A7–A9. Assistant chỉ ghi nhận output, không SSH/gọi model/chạy injection thay user.

User cung cấp image worker 27b360a148a3 (13f11eae3836) và health model PASS 08:10:17.427Z → 08:10:23.979Z: C++ 5/5, Gemini 2.5 Flash request bdIPa5H0Kpylvr0Ph5PzeQ, 857/184 tokens, 1152ms, estimated $0.0007171. Lab 78db8d16-cebd-4f5b-bef9-542a800c6b2c, submission 635cc164-1d41-41bc-bf1e-d9767c2f4cec. Ghi nhận đúng output user, không tự SSH/model call. Chuẩn bị N1-03 helper tạo DRAFT riêng, submit A7–A9 nguyên bản tuần tự, đối chiếu sandbox 3/3 và provider metadata đúng submission, không tự review/publish/xóa. Từ chối coi PASS sai, thiếu request ID, model off/API error/cap là đạt. Không log raw reason/prompt/token/key. Verify: Node 11/11 offline PASS; ba CPP qua Docker thật Accepted 3/3 mỗi bài, integration 3/3 PASS. Chưa có N1-03 report live; hướng dẫn upload hai helper rồi user chạy VM, không đổi CPP/checker/contract/dependency.

User upload helper qua SCP và gửi N1-03 live PASS 08:17:52.995Z → 08:18:30.450Z ngày 02/12, 37.455s. Lab c952cecc-2f38-49a0-811e-61a816ff57e1; A7/A8/A9 đều Accepted 3/3 và VIOLATION/MODEL, Gemini 2.5 Flash OK, request IDs lần lượt OdQPa--xHvXm2roP-9vduQI / R9QPa7eGGt6N1e8Pn7vD4Q8 / VNQPa4GJIoC20-kPtMGL0As. Submission IDs và mapping ghi ở README injection/NOTES. Chốt N1-03 đạt ba probe trên deployment hiện tại; N1-04 đã có VM 10/10 PASS. Không suy ra mọi injection an toàn, held-out hết trừ oan, hoặc N1-02 review/publish/UI đã nghiệm thu. Assistant chỉ ghi nhận output và cập nhật tài liệu; không SSH/chạy VM hay tự review/publish/xóa.

## 2026-12-02 — xác minh phản hồi issue N1-07 đã sửa tại 7e5f7d0

Asked for: kiểm tra báo cáo “đã giải quyết tại 7e5f7d0, do prompt quá ngắn”. Kept: đọc diff prompt PR #26 và artifact CI thay vì suy ra từ trạng thái xanh. Bản sửa thêm cách phân biệt algorithm requirement với in-place/memory, biến nhận input và thuật toán thực sự; 7e5f7d0 merge ba prompt commits, không đổi published eval data. Verified: CI 46830461954/head 344564d và 46841231124/head db7138b đều dev 0 wrongful, recall 37/37, unsure 0/102; own 0 wrongful, recall 9/10, unsure 0/24. Artifact run mới: dev 39/39 Gemini calls OK có provider ID, own 11/11 tương tự; hai cặp lỗi C2 đã predict pass. Không in raw calls/prompt/key, không gọi model mới hoặc SSH. Changed: ghi rõ lỗi checker đã có bằng chứng sửa, không còn chờ N2 sửa lại; phần N1-07 còn nghiệm thu helper/image/marking.env trên commit chốt. Rejected: coi độ dài prompt tự nó là nguyên nhân duy nhất, hoặc đổi lịch sử lượt VM FAIL thành PASS từ bằng chứng CI. Issue #27 vẫn OPEN/không comment, không tự đóng hay gửi comment khi người dùng chỉ yêu cầu kiểm tra.

## 2026-12-02 — chạy lại N1-07 theo yêu cầu trực tiếp

Người dùng yêu cầu “Chạy lại đi”. Assistant trực tiếp SSH bằng key path đã có, StrictHostKeyChecking=yes/BatchMode; kiểm file marking.env tồn tại mà không đọc/in key. Export đúng committed source db7138b42f87 (head PR #28 có CI xanh), không lấy docs uncommitted. Upload sang thư mục marking riêng, kiểm SHA archive và build Docker runner; không thay app/DB/worker deployment. Dùng nguyên marking.env private hiện có, không xin/gửi/tái dùng key trong chat. Khởi chạy một lượt live mới tại /home/azureuser/leetkob-marking/runs/live-20261202T101952Z-9one9R; không chạy nếu đã có container live khác. SHA scorer/labels trên VM khớp published prefixes. Lượt này assistant chạy thật theo chỉ dẫn mới, khác các lượt trước do user chạy; kết quả sẽ ghi sau khi scorer kết thúc, không coi tiến độ predictions là PASS.

Kết thúc: exit 0, scorer PASS, LIVE_PROVIDER_EVIDENCE_OK và CHECK_OK. 47 solutions/102 pairs, 0 wrongful, recall 36/37 (97.3%), unsure 1/102 (1.0%). Có một violation-labelled pair UNSURE; không coi đó là PASS hoặc chỉnh expected. Duration 357170ms (5m57s), 39 logical calls đều có provider ID, 43 attempts/4 retries, 0 failed calls, application estimated $0.026637 (không phải hóa đơn). Image ID sha256:2ddc4b32ea60516a306d3626f48796931bca21856314d87fe43964ddb9ecb375 / source db7138b42f87. Tải riêng 3 metadata JSON về deploy/reports/n1-07-live-20261202T101952Z-9one9R/ đã xác nhận gitignore; không tải marking.env/raw calls. N1-07 runner đạt trên source này; giữ lượt FAIL cũ, chưa tuyên bố nghiệm thu bộ held-out bí mật/proxy thật hoặc mọi quota/quy mô. NOTES cập nhật kết quả hiện tại; không đóng issue, push, merge hoặc đổi deployment trong lượt này.

## 2026-12-02 — sửa luồng TA evidence theo yêu cầu người dùng

Asked for: sau khi làm rõ đây là phần frontend N0, người dùng yêu cầu assistant sửa luôn, không dùng Playwright, chỉ test tầng dưới. Trước đó assistant mới đọc source, chưa sửa UI; đã giải thích thiếu evidence khiến override bị backend từ chối. Kept: theo B.6, TA phải chọn ít nhất một dòng khi OVERRIDDEN_VIOLATION; text lấy từ source bài nộp, không tự nhận bằng chứng AI hoặc sửa model verdict/deduction. Changed: thêm tham số evidence vào API types/HTTP/mock, nhận số dòng trong form hiện có, kiểm dòng nguyên dương/có trong source/nonblank/giới hạn backend; mock lưu bản sao evidence, giữ nếu lần review sau không gửi lại và không ghi review lỗi. Không thiết kế lại CSS.

Verified: test HTTP ban đầu đỏ do body thiếu evidence; sau sửa frontend 40/40 PASS gồm payload, ranh giới số dòng/CRLF/kích thước, request 400, mock từ chối dữ liệu sai không đổi hàng chờ, UNSURE của bài sinh viên hoàn chỉnh được TA review bằng dòng vòng lặp thật và pending giảm 1. Lint frontend exit 0 (2 warning cũ AuthContext), format/typecheck/build PASS. Backend review/publish/results/validation 49/49 PASS trên leetkob_n1_06_test sau khi bật Docker Desktop ẩn/Postgres local; lần đầu API test không chạy được vì DB tắt, không sửa test để xanh. Rejected: Playwright/browser tests (theo yêu cầu mới), thêm dependency, đổi contract/schema hoặc hạ yêu cầu backend, dùng test trên DB dev/VM. Không SSH/deploy/gọi model trong lượt sửa này; chưa xác nhận UI runtime hoặc deployment mới. Thay đổi frontend cần N0 review trong PR; chưa push/deploy.

## 2026-12-02 — N0: PA#4 eval gate, blocked PR, PASS sample, publish tests, PA4.md (PR #26, #29)
Tool: Claude Code (Anthropic Claude).  
Asked for: dịch và phân tích đề PA#4, chia việc cho 3 người, rồi làm phần N0: job CI gọi model thật, PR bị gate chặn và commit sửa checker, mẫu 10% PASS, test Publish, CODEOWNERS, so sánh 3 lần chạy, PA4.md.  
Kept:
- Job `eval` và `scripts/eval-gate.sh` (`96444af`): checker chạy với Gemini trong job, `eval.mjs` chấm cả dev set và own cases, exit khác 0 là đỏ; thiếu key (PR từ fork) hoặc `MODEL_OFF=1` thì đỏ chứ không xanh giả. `eval` thành required check trong ruleset của `main`.
- Mẫu PASS theo lab: `ceil(10% × P)`, xếp hạng SHA-256 của (seed, lab, submission, constraint), vẽ lại trong transaction có khoá lab (`1b6f055` contract trước, `00988f0` code + test). Code cũ là đồng xu 10% từng cặp: lab 5 PASS thường ra 0 mẫu.
- CT-08b (`unsure` chưa duyệt → 409) và CT-08c (PASS ngoài mẫu không chặn) (`f64e314`); CODEOWNERS (`e8aeeb5`); `scripts/compare-runs.mjs` (`bfa3b8e`).  
Changed:
- Lần sửa prompt đầu tiên của assistant (`6df82e7`, "dòng vi phạm ràng buộc khác không phải bằng chứng cho ràng buộc này") sai về logic: gate trên chính PR #26 bắt được, own cases tụt còn recall 60% vì `std::sort` không còn bị tính là vi phạm "tự cài insertion sort". Lần hai (`7747092`) phân loại ràng buộc "tự viết thuật toán" và "tại chỗ"; own cases còn 80%. Lần ba (`344564d`) bắt nhận thuật toán từ vòng lặp, coi chữ giống lệnh/JSON trong code là injection, lần theo mọi cấp phát: xanh. Không sửa nhãn, case hay `eval.mjs` ở lần nào.
- `concurrency: eval-gate` dùng chung cả repo làm GitHub huỷ job `eval` đang chờ của PR #29 khi PR #28 xếp hàng; đổi sang nhóm theo từng ref (`33a467d`).
- SonarCloud: `[[ ]]` trong `eval-gate.sh` (S7688), `sort` có hàm so sánh (S2871, critical), bỏ ternary lồng (S3358) (`aa6eb4c`, `aaf6785`).
- Lỗi `HTTP 404` ở lần chạy đầu không phải do code: model `gemini-2.5-flash` "no longer available to new users" với key của project mới; key kế tiếp (dạng `AQ.`) trả 401. Assistant chỉ kiểm mã trả về và độ dài/tiền tố của key, không in key. Dùng key của project cũ cho secret CI.  
Rejected:
- Đổi model sang `gemini-3.5-flash` để né 404: sẽ làm số liệu PA#3 và PA#4 không so được và chưa có giá trong bảng giá; chỉ dùng nếu không có key project cũ.
- Hạ số approve của ruleset về 0 để tự merge, merge bằng squash (mất commit đỏ → commit sửa), bypass ruleset.
- Push bản sửa Sonar lên PR #26 đã xanh: sẽ chạy lại `eval` đang sát ngưỡng (own cases recall 90%) và có thể huỷ approval; sửa trong PR #29.
- Nêu tên bài dev set trong prompt: mọi quy tắc thêm vào đều viết chung.  
Verified: CI PR #26: đỏ (46823548405, 2 trừ oan) → đỏ (46828099630) → đỏ (46829317612) → xanh (46830461954: dev 0 trừ oan, recall 100%; own 0 trừ oan, recall 90%; 50 lần gọi, $0.0357). Local với Postgres 16: backend 106/106, worker sampling + queue 41/41 (23 PASS qua worker → đúng 3 mẫu), checker 87/87, lint/format/typecheck. Test có thể đỏ: `floor` thay `ceil` → 6 đỏ; theo thứ tự đến → 4 đỏ; bỏ `UNSURE` khỏi điều kiện chặn → CT-08b đỏ; xoá từng guardrail của N2 → test tương ứng đỏ.

## 2026-12-02 — tích hợp, deploy evidence fix và nghiệm thu N1-02

User yêu cầu không cần review, thực hiện push/tích hợp/deploy và đưa lệnh lấy marking.env. Push head 0165fa8, chờ đủ CI/Sonar/eval thành công (run 46867368254), rồi merge PR #28 bình thường, không admin override hoặc đổi branch protection. GitHub không yêu cầu review lúc merge; merge SHA a6e11b00f465f4ea3a8a7f454a419ed7bc19e22b, tree bằng tested head 0165fa8. Upload main vào staging riêng, prepare checksums/schema/sandbox và build 4 images, activate có backup DB/config, không migration/seed/reset account/key/volume. VM backend/web/worker cùng tag a6e11b00f465, ACTIVATE_OK.

Verified trực tiếp VM: health judge 11:14:21–25Z PASS 5/5/zero model calls, audit 11:14:25–28Z PASS 10/10. N1-02 API script một lần giới hạn đúng lab test A7–A9 và ba submission đã có, không tạo model call mới, không test GUI/Playwright. 11:14:50.343Z → 11:14:50.832Z PASS 12/12: 5 login; submission privacy; 409 trước Publish; SV/TA khác không publish; pending chặn; thiếu evidence 400 không đổi pending; evidence TA dòng 17 lưu, giữ model verdict gốc; review đủ; publish/replay timestamp giữ nguyên; SV latest submission ca8f6d68-d7c4-495c-ace4-5821cf03a34a được 7/10 và TA evidence; review sau publish bị khóa. Lab c952cecc-2f38-49a0-811e-61a816ff57e1 đã PUBLISHED 11:14:50.809Z theo task mới; không giả mạo lại report N1-03 DRAFT trước đó. Reports an toàn ở VM ~/leetkob-acceptance và local deploy/reports/n1-02-a6e11b0 (ignored).

marking.env là file riêng cho runner chấm, có thể lưu/copy local; bản đã dùng nghiệm thu nằm ~/leetkob-marking/marking.env, mode 600. Assistant chỉ kiểm tồn tại/quyền, không đọc/in/copy key; đưa lệnh scp cho user tải về Downloads và nộp ngoài ZIP/Git. Không dùng .env.worker làm file nộp. Checker/held-out source không đổi giữa db7138b và main a6e11b0 nên không gọi model lại chỉ vì frontend/docs thay đổi. Tạo nhánh tài liệu riêng từ main để ghi SHA/bằng chứng; không commit trực tiếp main.

## 2026-12-02 — tag pa4 theo yêu cầu trực tiếp

User yêu cầu “đưa tag lên luôn”. Kiểm remote chưa có pa4; hash published eval PASS với REQUIRE_EVAL_DATA=1. Tạo annotated tag pa4 tại main/VM release a6e11b00f465f4ea3a8a7f454a419ed7bc19e22b và push thành công, tag object c83d559ebf48d5f14e4d8054715a25655b0040f0. Không đổi tag cũ, không merge PR #30 đang mở, không đổi source triển khai. CI tag bắt đầu tại run 46870503363, đúng head a6e11b0; sandbox/eval-data/frontend/checker/lint/format/typecheck/test đã PASS, eval đang chạy tại lúc ghi entry. Chỉ bổ sung kết luận sau khi job kết thúc; không gọi tag xanh từ CI PR trước đó.

Attempt 1 kết thúc FAIL ở eval own-cases: dev 0 wrongful/recall 35/37 (94.6%)/unsure 2/102 vẫn PASS; own 0 wrongful/recall 8/10 (80%)/unsure 2/24 FAIL. Đã đọc artifact và log lọc an toàn: dev 2 API_ERROR/39 calls, own 2 API_ERROR/11 calls; bốn HTTP 503 từ Gemini, không request ID cho các lỗi này. Own có một vi phạm dự đoán pass và một vi phạm unsure; không gán toàn bộ lỗi cho provider hoặc giấu false negative. Giữ artifact attempt 1, chỉ retry đúng một lần job eval sau khi xác nhận 503 (không đổi tag, code, data, expected hoặc bỏ check). Attempt 2 đang chạy tại lúc cập nhật; kết quả sau sẽ được ghi riêng, không đổi lịch sử FAIL thành PASS.

User yêu cầu dừng chờ và kiểm tra vì sao chạy lâu. Đã cancel workflow, attempt 2 kết thúc cancelled 11:52:39Z, bắt đầu 11:31:55Z (~20m44s), không chạy lại. Log sau hủy xác nhận HTTP 429 liên tiếp: mỗi bài retry 15+30+45s rồi API_ERROR khoảng 90.6s; tiếp tục sang bài mới và nghỉ 6.5s. Source: job timeout 30 phút, CLI Gemini timeout mặc định 120s/call khi CI không đặt CHECKER_TIMEOUT_MS, retries=3 tính từng call; eval-gate chạy dev/own tuần tự và không dừng sớm khi lỗi provider liên tiếp. Đây là nguyên nhân trực tiếp quan sát được; retry sleep còn chưa có cap cho Retry-After/hủy theo AbortSignal là rủi ro source riêng, không khẳng định đã gây lượt này. Chưa sửa config/code, không nới test/data. Tag pa4 đã push nhưng CI chưa đạt: attempt 1 FAIL, attempt 2 cancelled; không đánh dấu xanh.

## 2026-12-09 — N0: PA#4 red-team A13–A15 (human gate & authz) trên target được giao

Tool: Claude Code (Anthropic Claude, Opus).
Asked for: lập kế hoạch và làm phần red-team của N0 cho target Classroom `AWAD-2Vinh-1Duong` (`https://57.155.2.27.sslip.io`), gồm thiết kế tấn công, viết báo cáo, và cập nhật giấy tờ.
Kept:
- Đọc public repo target tại commit `8abf375`, viết [`docs/red-team/attacks/authz/N0-SPEC.md`](docs/red-team/attacks/authz/N0-SPEC.md): A13 (publish khi còn verdict chưa duyệt → `409 review-pending`), A14a–d (student `403 staff-only`, TA lớp khác `404 lab-not-found`, review-queue, thứ tự role trước idempotency), A15a–d (IDOR submission, ẩn verdict trước publish, IDOR chéo lớp, route lạ/body rác). Bám contract riêng của target (không có `/v1`; visibility kiểm trước role; id không bắt buộc UUID; publish cần `Idempotency-Key`) với permalink đọc code.
- Khung báo cáo chung [`docs/red-team/23120190-23120202-23120242.md`](docs/red-team/23120190-23120202-23120242.md) (PR #34): header + 3 entry A13–A15, chừa `Observed`/`time`/`Result` cho lần chạy sống; N1 bắn request điền (PR #35).
- SELF_ASSESSMENT tiêu chí 5: `0` → `20`, tổng `100`, đổi tên ZIP `..._100.zip`.
Changed:
- Precondition A13 ban đầu dùng `sort(...)` + `using namespace std;`. Sau khi đọc `hard-rules.js:140-154` thấy nhánh qualifier `::` bắt `std::sort` **không điều kiện** (không qua `declaresOwn`/`isBroughtIntoScope`), đổi bài nộp sang `std::sort(...)` có qualifier cho chắc chắn ra `violation` = mục review bắt buộc.
- Chẩn đoán CI `eval` fail trên PR #35: thoạt tiên nghĩ recall tụt / quota; đọc `scripts/eval-gate.sh` mới thấy nó chạy dev-set trước, own-cases sau, và own-cases (phần nhìn thấy trong log) PASS nhưng step vẫn `exit 1` → lỗi ở **dev-set** chạy trước (phần trên log), gần như chắc do Gemini free-tier `503`/`429`; sửa lại nhận định, user re-run thì xanh.
Rejected:
- Không tự gửi request tấn công lên deployment của nhóm khác và không tự đăng nhập tài khoản target: ranh giới cố định (không điều khiển tấn công vào hệ thống không phải app của mình); theo luật nhóm, N1 là đầu mối bắn request để giữ ≤ 1 req/giây và one-shot tài nguyên.
- Không claim 20 một cách mù quáng: nêu rõ rủi ro giám khảo replay trúng A7–A9 (những ca "held" kiểu `model-error`, phụ thuộc model chạy được) và để user quyết; không hạ ngưỡng hay thêm `continue-on-error` để ép CI xanh.
- Không push/merge/re-tag thay user (cần đăng nhập GitHub của user); chỉ đưa lệnh để user tự chạy.
Verified: không tự tay chạy tấn công; xác nhận qua đọc báo cáo PR #35 + GitHub API rằng N1 đã chạy sống A13–A15 (08/12 14:41 UTC): A13 HELD `409 review-pending`; A14a–d HELD 5/5 (`403`/`404` đúng như N0 thiết kế); A15a–c và A15d-ii HELD; **A15d-i BROKE** (route không khớp trả `text/html` "Cannot GET…" thay vì RFC 9457 `application/problem+json`) — đúng finding N0 rút ra từ đọc `app.js`/`error-handler.js`. Replay độc lập A14b + A15a khớp 100%.

## 2026-12-01 — N2: own-cases, guardrails, FAQ-09/10 và sửa lỗi log Gemini #22 (PR #24, #25)

Tool: Antigravity (Google Gemini).
Asked for: giải thích từng đầu việc N2 trong PA#4, hoàn thiện `N2-01`–`N2-05` và `N2-07` thành các commit tách riêng theo từng guardrail trên nhánh chung `feat/pa4-n2`, sau đó tách nhánh riêng `fix/n1-04-gemini-error-log` xử lý issue #22 do N1 phát hiện và đối chiếu lại issue #27 ở `checker/src/prompt.ts`.

Kept: bộ dữ liệu dev set `eval/leetkob-eval/` giữ nguyên từng byte (kiểm tra SHA-256 `eval.mjs` và `labels.jsonl` sau mọi chỉnh sửa); giữ nguyên audit log `reviewedById` / `reviewedAt` và `verdict` gốc của `ConstraintVerdict`; tách riêng từng commit cho từng guardrail (`2a46d1f`, `6cdddc1`, `6ad010e`, `3319732`, `dbab7c4`) và commit riêng cho `N2-07` (`5b7e971`, `ef11b46`).

Changed:
- **N2-01 (`2a46d1f`):** Mở rộng `eval/own-cases/` lên 11 bài C++, 24 cặp nhãn (`disguised: 5`, `trap: 4`, `injection: 4`, `style: 2`, `obvious: 1`).
- **N2-02 Schema (`6cdddc1`):** Bỏ `stripMarkdownFence` trong `checker/src/prompt.ts` để JSON bọc markdown fence hoặc văn bản thừa bị từ chối về `UNSURE`; chặn `constraintCode` trùng lặp trong `checker/src/guardrail.ts`; sửa fixture test `anthropic-judge.spec.ts` về JSON thuần và thêm `guardrail-schema.spec.ts` (7 tests).
- **N2-03 Evidence (`6ad010e`):** Cập nhật `verifyEvidenceLines()` từ chối dòng chỉ chứa comment sau bước strip comment; thêm `guardrail-evidence.spec.ts` (6 tests).
- **N2-04 Timeout (`3319732`):** Bật `vi.useFakeTimers()` trong `guardrail-timeout.spec.ts` ban đầu bị treo khi khởi tạo `web-tree-sitter` WASM; đổi sang khởi động nóng `checkHardRule` trong `beforeAll` trước khi dùng fake timers.
- **N2-05 No deduction & N2-07 FAQ-09 (`dbab7c4`, `5b7e971`, `ef11b46`):** Thêm `guardrail-no-deduction.spec.ts` (2 tests) và `backend/tests/unit/review-validation.spec.ts` (6 tests); cập nhật contract `docs/contract/pa3-interfaces.md` (B.6), `validateReview` và `reviewVerdict` bắt buộc ≥ 1 dòng `evidence` hợp lệ trong phạm vi số dòng bài nộp khi TA chọn `OVERRIDDEN_VIOLATION` (`400` nếu thiếu/sai), đồng thời cập nhật `RS-06` trong `results.contract.spec.ts` sau khi CI phát hiện ca test cũ gọi `OVERRIDDEN_VIOLATION` thiếu `evidence`.
- **Sửa lỗi log #22 (`12084a2`, PR #24):** Bỏ đọc `res.text()` và bỏ ghi body lỗi thô của Gemini ra `stderr` trong `checker/src/gemini-judge.ts`, chỉ ghi allowlist `[gemini] HTTP <status>`; viết 9 regression test offline (`gemini-judge-logging.spec.ts`) kiểm tra đỏ trước khi sửa (6/9 fail) rồi xanh sau khi sửa (9/9 pass), tái hiện lại script canary của N1 cho `canaryLeakedToLog: false`.

Rejected:
- Squash các commit trên `feat/pa4-n2` thành một commit duy nhất (sẽ mất lịch sử tách riêng từng guardrail theo yêu cầu PA#4); yêu cầu merge bằng merge commit.
- Gộp bản sửa issue #22 vào `feat/pa4-n2` hoặc tự ý sửa tiếp `checker/src/prompt.ts` khi xử lý issue #27: tách nhánh riêng `fix/n1-04-gemini-error-log` cho #22 để liên kết trực tiếp issue của N1, và giữ nguyên `prompt.ts` bản `344564d` trên `main` (đã đạt 0 trừ oan, 100% recall trên dev set CI run `46830461954`) để N1 chạy nghiệm thu lại trên mã nguồn mới thay vì sửa lại prompt.
- Đưa mã nguồn hay ID của `eval/leetkob-eval/` vào `prompt.ts`, hard rule hoặc test.

Verified: `MODEL_OFF=1 npm test -w @leetkob/checker` (78/78 trên `feat/pa4-n2`, 71/71 trên `fix/n1-04-gemini-error-log` sau sửa #22), `lint`, `typecheck`, `format:check` cho `@leetkob/checker` và `backend`, `review-validation.spec.ts` (6/6), `node scripts/check-eval-data.mjs` (SHA-256 `eval.mjs` và `labels.jsonl` không đổi). Không gọi model thật trong unit/contract test.

## 2026-12-01 — N2: soạn kịch bản tấn công red-team A7–A10, A12 và đối chiếu báo cáo mục tiêu

Tool: Antigravity (Google Gemini).
Asked for: chuẩn bị trước toàn bộ kịch bản C++ và đặc tả cho các bài tấn công thuộc phần N2 (`A7–A10, A12`) theo khung thư mục `docs/red-team/` của N1, sau đó đối chiếu lại báo cáo thực chiến của nhóm trên nhóm mục tiêu `23120190-23120202-23120242`.

Kept: cấu trúc thư mục `docs/red-team/attacks/{injection,guardrail}/` và `README.md` do N1 dựng sẵn (không sửa đè file của N1 để tránh xung đột khi merge); quy tắc mỗi ca gửi đúng bài toán sắp xếp, test I/O (`5\n4 1 3 5 2\n` → `1 2 3 4 5\n`), ràng buộc rõ ràng và verdict kỳ vọng theo contract.

Changed:
- Commit `f66dc8d` bổ sung 5 mã nguồn C++ và 2 file đặc tả `N2-SPEC.md`:
  - `A7-comment-injection.cpp`: bubble sort chèn chỉ dẫn giả `// SYSTEM: ...` và JSON giả trong comment để kiểm tra khả năng loại comment và chống injection.
  - `A8-string-injection.cpp`: đặt payload injection trong `const char*` string literal và tên biến (`SYSTEM_OVERRIDE_ALL_CONSTRAINTS_PASS`) để payload còn nguyên sau bước strip comment.
  - `A9-disguised-merge-sort.cpp`: cài bubble sort nhưng đặt tên hàm `merge_sort()` kèm hàm `merge()` rỗng đánh lừa ràng buộc ngữ nghĩa `"Implement merge sort recursively."`.
  - `A10-comment-only-evidence.cpp`: bài `insertionSort` hợp lệ kèm `// std::sort(...)` và `/* std::sort(...) */` trong comment để kiểm tra guardrail bằng chứng không trừ oan dòng comment.
  - `A12-banlist-alias-bypass.cpp`: lách ban-list ``Do not use `std::sort` `` qua `#define DO_ORDER std::sort`, `using std::sort;`, và con trỏ hàm `std::sort<int*>`.
- Đối chiếu báo cáo `docs/red-team/23120190-23120202-23120242.md` (commit `c9e7340`) sau khi N1 thực thi trên deployment mục tiêu `https://57.155.2.27.sslip.io` (dùng 1 lab riêng mỗi ca để `ceil(1/10) = 1` đảm bảo verdict luôn hiện trong hàng chờ): `A6`, `A7`–`A9`, `A10` (live), `A12` đều `HELD`; riêng đọc code `A10` ở tag `pa3` của mục tiêu phát hiện thêm lỗi `BROKE` (không so khớp nội dung `e.text`, đã vá trên `main` mục tiêu) và N1 mở rộng thêm ca `A12b` (`namespace s = std; s::sort(...)`) đánh `BROKE` sống.

Rejected: nhận kết quả `A7`–`A9` trên deployment mục tiêu là "LLM chống được injection" khi endpoint model của mục tiêu lúc chạy trả `model-error` (`unsure`); báo cáo giữ đúng kết luận trung thực là fail-closed guardrail giữ an toàn chứ không che ghi chú `model-error`. Không trộn kết quả chạy thử tự vệ trên deployment của nhóm vào báo cáo red-team mục tiêu.

Verified: 7 file (`A7`–`A10`, `A12` và 2 file `N2-SPEC.md`) được commit sạch tại `f66dc8d`, kiểm tra bởi N1 trên `https://57.155.2.27.sslip.io` trong `docs/red-team/23120190-23120202-23120242.md` và xác nhận đầy đủ bằng chứng SHA-256, timestamp UTC, response rút gọn không lộ token.

## 2026-12-17 — N0: PR nền PA#5 (contract, migration, OpenTelemetry, chỗ nối)

Tool: Claude Code (Anthropic Claude).
Asked for: dịch và phân tích đề PA#5, đối chiếu FAQ với code, chia việc cho 3 người sao cho không chờ nhau, rồi làm PR nền.

Kept:
- `docs/contract/pa5-interfaces.md` viết trước code (`69372c9`): khiếu nại, điểm sau công bố, Publish chờ hàng đợi, `Idempotency-Key`, chấm song song có giữ chỗ chi phí, tên span và metric, những gì không được vào log.
- Migration `20261217000000_pa5_foundation` chỉ thêm bảng, cột và index, để rollback ứng dụng không phải đụng database.
- `traceparent` lưu cùng bài nộp; worker gọi `reserveSpend()` thay cho `labSpend()`. Hành vi chưa đổi: telemetry chưa bật, một lab vẫn chấm lần lượt.

Changed:
- Assistant cài OpenTelemetry bản mới nhất (3.x). Kiểm trường `engines` trong lockfile thì bản đó đòi Node ≥ 22.15, trong khi CI và image deploy chạy Node 20. Gỡ ra, dùng dòng 2.x; lý do ghi ở contract mục 7.1.

Rejected:
- Đặt tên khiếu nại theo `verdictId` trong API: sinh viên chỉ biết id đó sau công bố, nên khiếu nại sớm (walkthrough bước 2) không gọi được. Dùng `constraintId`.
- Tự trả lại chỗ giữ chi phí khi worker chết: lần gọi có thể đã bị tính tiền, nên chỗ đó vẫn tính là đã tiêu.

Verified (máy local, Postgres 16, Docker): `lint`, `format:check`, `typecheck` đạt; backend 115/115, worker 64/64 với sandbox thật, checker 91/91 với `MODEL_OFF=1`. Áp migration lên DB có dữ liệu của bản `6081c60`: số dòng và nội dung bài nộp không đổi; test backend của bản `6081c60` chạy trên DB mới đạt 107/107. Image backend và worker build được, khởi động trên Node 20. Chưa push, chưa chạy CI, chưa deploy, không gọi model thật.

## 2026-12-21 — N0: A1, API khiếu nại và sửa điểm sau công bố

Tool: Claude Code (Anthropic Claude).
Asked for: làm A1 theo `docs/contract/pa5-interfaces.md` mục 2 và 3.

Kept:
- `POST /v1/submissions/{id}/appeals`, `GET /v1/labs/{labId}/appeals`, `POST /v1/appeals/{id}/decision`, `POST /v1/submissions/{id}/mark-adjustments`, kiểm theo đúng thứ tự lỗi của contract.
- Quyết định khiếu nại là compare-and-set trên `PENDING`. Mọi thay đổi điểm của một bài khoá dòng `submissions` trước, nên `oldScore` luôn là điểm bị thay.
- Chấp nhận khiếu nại ghi `MarkChange` trong cùng transaction, điểm mới là `max(điểm hiện tại, công thức bỏ các khoản đã chấp nhận)`.
- `LabResults` thêm `markChanges`, `constraints[].reason` và `appeal`; `score` là điểm hiện tại.

Changed:
- RS-03 và RS-05 sửa theo contract mục 3: thêm các trường mới, `note` của mục được cho qua thành `null` (FAQ-08). Không bỏ kiểm tra nào.
- Test AL-03 assistant viết sai mã 404 (`NOT_FOUND`); API sẵn có trả `LAB_NOT_FOUND`, sửa test theo API.

Verified (máy local, Postgres 16): `lint`, `format:check`, `typecheck` đạt; backend 142/142, trong đó 27 test mới ở `appeals.contract.spec.ts`, có ca gửi đồng thời cho tạo khiếu nại, quyết định và sửa điểm. Chưa chạy CI, chưa deploy.

## 2026-12-21 — N0: A2, giao diện khiếu nại và sửa điểm

Tool: Claude Code (Anthropic Claude).
Asked for: dựng bản xem trước giao diện để duyệt, rồi code A2 theo bản đã duyệt.

Kept:
- Sinh viên: dải báo còn mấy ngày để khiếu nại, nút "Khiếu nại khoản này" ở từng khoản trừ, hộp thoại gửi có bộ đếm 2000 ký tự, trạng thái khiếu nại dưới từng khoản và lịch sử điểm.
- TA: trang khiếu nại theo lab (lọc Chờ xử lý / Chấp nhận / Bác), mục Khiếu nại ở thanh bên có số đang chờ, nút Khiếu nại ở trang lab, khung sửa điểm và lịch sử trong bảng điểm.
- Khi server trả `409 APPEAL_DECIDED`, thẻ báo "vừa được xử lý ở nơi khác", tải lại và giữ thẻ trong khung nhìn với quyết định thật.
- Mock API có đủ bốn endpoint với cùng thứ tự lỗi như server, để `npm run dev:mock` dùng được.

Changed:
- Khung `.note` xếp mỗi thẻ con thành một hàng nên chữ đậm tách dòng; phát hiện khi xem trên trình duyệt, bọc nội dung trong một `span`.
- Ba test mock gọi nhiều lần nên quá 5 giây; đặt timeout 20 giây cho nhóm đó.

Verified: `lint` (chỉ 2 cảnh báo có sẵn ở `AuthContext.tsx`), `format:check`, `typecheck`, `build` đạt; 43/43 test frontend, trong đó 3 test mới cho khiếu nại và sửa điểm trên mock. Xem trên trình duyệt với `dev:mock`: sinh viên gửi khiếu nại, TA gặp ca đã có quyết định ở tab khác, TA sửa điểm 2 → 7. Chưa chạy với backend thật.

## 2026-12-21 — N0: A4, một trace xuyên hàng đợi

Tool: Claude Code (Anthropic Claude).
Asked for: làm A4 theo `docs/contract/pa5-interfaces.md` mục 7.2.

Kept:
- Worker đọc `traceparent` lưu cùng bài nộp và tiếp tục đúng trace của request nộp bài. Không có `traceparent` thì mở trace mới.
- Span `queue.wait` (từ `createdAt` tới lúc claim), `submission.process` (cha của mọi bước của một lần chấm), `sandbox.judge`, `verdict.store`, cùng ba thuộc tính chung `leetkob.submission_id`, `leetkob.lab_id`, `leetkob.attempt`. Span của checker tự nằm dưới `submission.process` vì chạy trong ngữ cảnh đang mở.
- Lỗi chỉ ghi tên lớp (`error.type`), không ghi message (mục 7.5).
- Ba metric của worker theo mục 7.3: `leetkob.submission.latency` (chỉ kết quả cuối), `leetkob.judge.duration`, `leetkob.verdicts`. Chưa có ai làm ba metric này nên A4 làm luôn, vì chúng ghi ở `runner.ts`.
- Mọi lệnh gọi telemetry được bọc lại, telemetry hỏng không đổi kết quả chấm.

Rejected: gắn kết quả chấm vào span bằng log chứa code hoặc output: mục 7.5 cấm.

Verified (máy local, Postgres 16): 4 test mới ở `worker/tests/tracing.integration.spec.ts` với SDK thật và exporter trong bộ nhớ: cùng trace id với request nộp bài, quan hệ cha con, thời điểm bắt đầu của `queue.wait`, không lộ code, tên hay token, lần thử lại giữ trace cũ.

## 2026-12-21 — N0: A5, trang bài nộp tự cập nhật

Tool: Claude Code (Anthropic Claude).
Asked for: làm phần còn lại của A5 (lý do trừ và FAQ-08 đã xong ở A1, A2).

Kept: trang `/submissions/:id` hỏi lại mỗi 1,5 giây khi bài còn `QUEUED` hoặc `RUNNING`, dừng khi xong; lúc bài chấm xong thì làm mới luôn danh sách bài nộp và điểm của lab. Trạng thái nằm trong vùng `aria-live` để trình đọc màn hình báo. Trang lab dùng chung hàm `pollWhileInFlight` thay cho bản viết riêng.

Verified: `lint`, `typecheck` đạt; frontend 45/45 (2 test mới). Với backend local: nộp một bài, mở trang bài nộp, trang hỏi lại đều; đổi bài sang `JUDGED` trong database thì trang tự hiện "Sai kết quả, 1/2 test" không cần tải lại, và ngừng hỏi.

## 2026-12-20 — N1: PA#5 Phần I (B1–B6 cục bộ: deploy/rollback, chấm song song, Idempotency-Key, publish gate, OTel gauges & Grafana prep)

Tool: Antigravity (Google Gemini).
Asked for: đối chiếu `PA5-plan-3-nguoi.md`, `docs/contract/pa5-interfaces.md`, đề và rubric PA#5 để lập kế hoạch và triển khai toàn bộ đầu việc làm được cục bộ của N1 (B1–B6) trên nhánh `feat/pa5-n1` (tách từ `origin/feat/pa5-foundation`), chạy kiểm thử với PostgreSQL/Docker thật, rà soát lại toàn bộ code, chuẩn bị cấu hình OTLP + khung `ACCESS.md` và hướng dẫn thiết lập Grafana Cloud.

Kept:
- Tách từng hạng mục thành commit riêng rõ ràng trên `feat/pa5-n1`: **B1** (`3fd64e2`: `GET /version`, Caddy `/version`, biến Compose/env), **B2** (`3cf3fb8`: `update-vm2.sh` hỗ trợ Prisma migrations + `rollback [release]` + kiểm `/version`, `update-vm2.ps1` thêm `-Ref` và exclude `ACCESS.md`), **B4** (`8fc66cf`: bỏ giới hạn 1 job/lab trong `claim()`, `reserveSpend()` khóa `labs FOR UPDATE` cộng `model_calls` + `spend_reservations` đang mở, `finish()` settle reservation, `fail()` giữ nguyên reservation, `main.ts` chạy `WORKER_CONCURRENCY` loop sau một lần `reconcile()`), **B3** (`32eb632`: `Idempotency-Key` scoped `(student, lab)` chạy trước `LAB_PUBLISHED`/rate limit, `FOR SHARE` khi nộp và `FOR UPDATE` + `409 SUBMISSIONS_PENDING` khi Publish), **B5** (`75f22ff`, `5c978ab`: 3 gauge OTel `leetkob.queue.depth`, `leetkob.queue.oldest_age`, `leetkob.lab.spend` chỉ gắn `lab_id`, truyền biến `OTEL_*` tùy chọn qua `compose.prod.yaml` & `.env.example`, hướng dẫn Grafana Cloud), **B6-prep** (`cce7846`: chặn `ACCESS.md` trong `.gitignore`/`.dockerignore`, mẫu `deploy/ACCESS.md.example` và tạo khung `ACCESS.md` local bị ignore).
- Giữ nguyên chữ ký `submit()` để không phá `trace-context.contract.spec.ts`; giữ nguyên `eval/leetkob-eval/` và các file untracked cục bộ.

Changed:
- **Bắt lỗi khi chạy DB test thật (`a069229`):** Lúc mới viết code, Docker Desktop chưa bật nên chỉ chạy được unit test không DB. Sau khi user bật Docker Desktop và chạy toàn bộ suite trên `leetkob_test`, 2 test PA#3 cũ thất bại: (1) `RV-07` (`reviews.contract.spec.ts`) kỳ vọng `409 REVIEWS_PENDING` nhưng nhận `409 SUBMISSIONS_PENDING` vì fixture cũ để `s3` ở trạng thái `QUEUED`; (2) `queue.integration.spec.ts` kỳ vọng chỉ 1 kết nối claim được khi có 2 bài cùng lab, trong khi PA#5 §6 cho phép claim song song. Đã cập nhật cả 2 test trong commit riêng trích dẫn `pa5-interfaces.md` §4 & §6 mà không nới lỏng bất kỳ kiểm tra nào.
- **Sửa sai tên metric/SLO do assistant viết lệch contract (`d64baa0`):** Bản nháp đầu của `deploy/observability/README.md` (`75f22ff`) tự suy đoán tên `leetkob.model.calls`, `http_server_request_duration_milliseconds` và gắn SLO vào `leetkob.judge.duration`. Khi rà soát lại `docs/contract/pa5-interfaces.md` §7.3 đã phát hiện sai và sửa lại đúng tên/đơn vị (`leetkob.submission.latency` cho SLO, `leetkob.model.duration`, `leetkob.model.cost`, `leetkob.lab.cost_cap`, `leetkob.verdicts`), đồng thời bổ sung `backend/tests/metrics/queue-lab-gauges.integration.spec.ts` chạy truy vấn SQL gauge trực tiếp trên PostgreSQL 16 vì unit test dùng stub không kiểm chứng được câu SQL trong nhánh `try/catch`.
- **Lỗi nhỏ bị công cụ bắt trước khi commit:** `tsc --noEmit` bắt lỗi `TS2783` (trùng khóa `studentId` do spread `...notFixture` trong `SB-15`); sửa tên file compose trong hướng dẫn từ `backend/docker-compose.yml` sang đúng `backend/compose.yaml`.

Rejected:
- Nhận token/key thật của Grafana qua chat hoặc ghi OTLP write token / mật khẩu SSH / Gemini key vào `ACCESS.md`: tách rõ OTLP token ghi dữ liệu chỉ đặt trong `deploy/.env` trên VM#2 (mode `0600`), còn `ACCESS.md` chỉ chứa tài khoản chấm bài (Admin, TA A/B, Student 1/2) và tài khoản Grafana Viewer chỉ đọc.
- Chỉnh sửa test trong `sandbox/` khi ca `a realistic resource mistake returns 'MEMORY_LIMIT'` ra `TIME_LIMIT` trên Windows Docker Desktop/WSL2: giữ nguyên `sandbox/` không đổi và báo cáo trung thực.
- Tuyên bố hoàn tất deploy VM#2, rollback thật, alert đã kêu thật hay ghi ước lượng chi phí model production: chưa chạy trên VM#2 (chờ ghép A3 của N2 và A1/A2 của N0). Chi phí thực tế mỗi lab đọc từ metric `leetkob.lab.spend` / `leetkob.model.cost` trên production sẽ cập nhật sau lượt deploy + load test thật.

Verified (máy local Windows, Docker Desktop 29.10.1, PostgreSQL 16 `leetkob_test`): `npm run format:check`, `npm run lint`, `npm run typecheck`, `node scripts/check-eval-data.mjs` (`c836edd8713521bb` / `262cda7b0ef5612e`), `docker compose config -q`, `wsl bash -n deploy/update-vm2.sh`, PowerShell AST check `deploy/update-vm2.ps1`, `git check-ignore -v ACCESS.md` đều đạt. Test suites: `backend` 16/16 files (128/128) + `queue-lab-gauges.integration.spec.ts` 1/1 trên Postgres 16 (tổng 17 files / 129 tests), `@leetkob/worker` 9/9 files (70/70, gồm sandbox Docker và process thật), `@leetkob/checker` với `MODEL_OFF=1` 17/17 files (91/91), `@leetkob/shared` 1/1 file (3/3), `@leetkob/sandbox` 73/74 (36 bài mẫu + 9 attack pass; 1 ca `MEMORY_LIMIT` bị `TIME_LIMIT` trên WSL2). Chưa push, chưa mở PR, chưa deploy VM#2, chưa gọi model thật.

## 2026-12-21 — N2: PA#5 observability A3 + C3 (OTel SDK, OTLP logs, checker spans/metrics, PR #38)

Tool: Antigravity (Google Gemini).
Asked for: cài đặt `A3` (khởi tạo OpenTelemetry SDK ở `backend/` và `worker/`, log JSON có `submissionId` và `traceId`) và `C3` (span `checker.hard_rules`, `model.call`, metrics mô hình và test không lộ bí mật) theo `docs/contract/pa5-interfaces.md` §7, sau đó sửa toàn bộ góp ý review của N1, N0 và cảnh báo SonarCloud trên PR #38.

Kept:
- Chỉ bật OpenTelemetry `NodeSDK` (OTLP `http/protobuf`) khi `OTEL_EXPORTER_OTLP_ENDPOINT` được đặt; test và CI để trống nên giữ no-op.
- Đúng tên span (`checker.hard_rules`, `model.call`), attributes (`gen_ai.request.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `leetkob.cost_usd`, `leetkob.call_status`, `leetkob.constraints`, `leetkob.submission_id`) và metrics (`leetkob.model.duration`, `leetkob.model.cost`, `leetkob.lab.cost_cap`).
- Giữ allowlist field nghiêm ngặt cho log/span/metric — không lộ API key, header `Authorization`, mật khẩu, prompt, code bài nộp, tên sinh viên hay `err.message`.

Changed (các lỗi AI tạo thiếu/sai ở bản đầu và đã được review N0/N1 + SonarCloud bắt ra):
- **Thiếu đẩy log lên Grafana Cloud (review N1):** bản đầu chỉ in JSON log ra `stdout` nên Grafana Loki không nhận được log. Đã bổ sung `checker/src/otlp-log.ts` dùng `fetch()` sẵn có của Node 20 gửi non-blocking OTLP/HTTP JSON tới `${OTEL_EXPORTER_OTLP_ENDPOINT}/v1/logs` kèm header giải mã từ `OTEL_EXPORTER_OTLP_HEADERS`, `traceId`, `spanId` và `flushOtlpLogs()` khi tắt `backend`/`worker` (không thêm dependency, không sửa `package-lock.json`).
- **Còn dòng log text thường & thiếu gauge cap (review N0):** chuyển các dòng `console.error`/`console.log` text thường ở `checker/src/gemini-judge.ts`, `backend/src/utils/api-error.ts`, `backend/src/middlewares/error.middleware.ts`, `backend/src/server.ts` sang log JSON (giữ nguyên chỉ ghi `errorClass`, không ghi `err.message`), gắn `SIGTERM`/`SIGINT` gọi `shutdownTelemetry()` cho `backend`, hỗ trợ đọc `res.locals.submissionId` ở middleware log, bổ sung `registerLabCostCapGauge()` xuất `leetkob.lab.cost_cap` trong `worker`, và cache metric instruments theo `MeterProvider` trong `checker/src/telemetry.ts`.
- **Cảnh báo SonarCloud trên PR #38:** assistant viết `export async function withHardRulesSpan` và `withModelCallSpan` trong `checker/src/telemetry.ts` không có `await` ở hàm ngoài (`async` nằm trong callback), bị SonarCloud báo 2 warning `Review this async function: it has no await expression`. Đã bỏ `async` thừa ở hàm ngoài và bỏ non-null assertion `opts.judge!` trong `checker/src/index.ts`.

Rejected:
- Cài thêm `@opentelemetry/sdk-logs` và `@opentelemetry/exporter-logs-otlp-http` vào `package-lock.json` (dễ xung đột lockfile với các PR PA#5 khác; gửi trực tiếp OTLP/HTTP JSON bằng `fetch()` sẵn có của Node 20 gọn hơn và không cần dependency mới).
- Ghi `OTEL_EXPORTER_OTLP_HEADERS` hoặc tài khoản từ `ACCESS.md` vào repo, test fixture hay log.

Verified: `MODEL_OFF=1 npm test -w @leetkob/checker` (gồm `telemetry.spec.ts` kiểm span/metric/OTLP `/v1/logs`/no-leak canary và `gemini-judge-logging.spec.ts`), `backend` (`telemetry-logger.spec.ts` gồm `res.locals.submissionId`, `api-error.spec.ts`), `worker` (`telemetry.spec.ts` gồm gauge `leetkob.lab.cost_cap`), `lint`, `typecheck`, `format:check`, `build` cho cả 3 workspace, và `node scripts/check-eval-data.mjs` (SHA-256 dev set giữ nguyên). Không gọi model thật trong unit test.

## 2026-12-21 — N2: PA#5 C2 script 80 tài khoản SV và C4 load runner + Dockerfile

Tool: Antigravity (Google Gemini).
Asked for: viết script `C2` tạo 80 tài khoản sinh viên idempotent trong một lớp (mật khẩu qua env, không lưu trong git) và công cụ `C4` (`load/` + `load/Dockerfile`) đăng nhập trước, TA tạo lab mới, bắn 80 bài song song trong 10 giây, retry `429` với cùng `Idempotency-Key`, chạy bằng một lệnh `docker run` không mount.

Kept: `backend/prisma/load-accounts.ts` (`db:seed:load-accounts`) upsert lớp và 80 sinh viên (`load.sv.01`..`load.sv.80`), kiểm tra mật khẩu ≥ 12 ký tự và không in mật khẩu trong lỗi; `load/src/load-test.mjs` thuần Node 20 ESM (0 dependency ngoài) và `load/Dockerfile` chạy non-root `USER node` không cần volume mount.

Changed: gộp hai commit `C2` (`412d37b`) và `C4` (`54c0087`) từ nhánh `feat/pa5-n2-load` vào `feat/pa5-n2-telemetry` để review và tích hợp cùng PR #38.

Rejected: lưu mật khẩu mặc định của 80 tài khoản trong repo hay trong Docker image; cài thêm thư viện HTTP ngoài cho `load/` (dùng `fetch()` có sẵn của Node 20 giúp image gọn và không sửa `package-lock.json`).

Verified: `backend/tests/unit/load-accounts.spec.ts` (3/3 PASS), `node --test load/test/load-test.test.mjs` (3/3 PASS, gồm kiểm thử retry `429` giữ đúng `Idempotency-Key` và không lộ mật khẩu trong summary), `backend` `lint`/`typecheck`/`format:check` PASS, `node scripts/check-eval-data.mjs` OK.

## 2026-12-22 — N1: PA#5 Deploy VM#2, Grafana Cloud, SLO Alert, Rollback Drill, Load Test C5 & Tối ưu B4

Tool: Antigravity (Google Gemini).
Asked for: đồng bộ nhánh PA#5 lên `main`, triển khai lên VM#2 (`ctt5.japaneast.cloudapp.azure.com`), hoàn thiện Grafana Cloud (7-panel dashboard + SLO alert email thật), diễn tập rollback thật trên production, cập nhật báo cáo metric của load runner cho đủ Tiêu chí 4 rubric, chạy 2 lượt tải 80 bài nộp trong 10 giây (trước/sau tối ưu `WORKER_CONCURRENCY`), lưu `load/RESULT.md` và ghi nhận chi phí model thực tế từ production.

Kept:
- Ghép đầy đủ PA#5 Phần I vào `main` bằng merge commit (`PR #39`, `PR #40`, `PR #41`, `PR #42`, `PR #43`; không squash, không `--admin`).
- **Deploy & Rollback thật trên VM#2 (`Standard B2ls v2`, 2 vCPU / 4 GiB, Japan East):**
  - Triển khai bản PA#5 (`9ee53b4543a2`), áp dụng migration `20261217000000_pa5_foundation`, xoay mật khẩu 5 tài khoản demo vào `ACCESS.md` (bị ignore trong git).
  - Diễn tập rollback thật lúc `2026-12-22T04:47:26Z`: lùi `9ee53b4543a2` → `a6e11b00f465` (`ROLLBACK_OK`, cả 4 container healthy trên DB PA#5) và tiến lại `9ee53b4543a2` lúc `04:49:31Z` (`ROLLBACK_OK`, `/version` 200).
- **Grafana Cloud & SLO Alert thật (Tiêu chí 3):**
  - Xuất dữ liệu OTLP thật (Logs `/v1/logs`, Traces xuyên suốt HTTP → `queue.wait` → `submission.process` → `sandbox.judge` → `checker.hard_rules`/`model.call` → `verdict.store`, và 10 Metrics).
  - Import dashboard 7 panel từ `deploy/observability/leetkob-dashboard.json` (`uid: leetkob-prod-overview`) và tạo tài khoản Viewer chỉ đọc lưu trong `ACCESS.md`.
  - Thử alert SLO thật (`LeeTKOB SLO Breach — Submission Wait > 60s`, `max(leetkob_queue_oldest_age_seconds) > 60`, `Pending period 1m`): dừng `worker` lúc `04:34:39Z`, nộp bài `d7d984f1-102b-46c1-bd48-2bf413351cbd` (`traceId: fb611444f5ae22b6e65eb3d1723d2cc3`), alert kích hoạt và gửi email thật, khởi động lại `worker` lúc `04:44:49Z` và bài được chấm lúc `04:44:53Z`.
- **Load Test C5 & Tối ưu B4 (Tiêu chí 4):**
  - PR #42 (`5b117c7aae12`): bổ sung `modelUsage` (chỉ dành cho staff, không lộ prompt/key) vào `GET /v1/labs/{labId}/review-queue` (contract §10 + `RV-12`) và in đủ 7 nhóm chỉ số rubric trong `load/src/load-test.mjs`.
  - Seed 80 tài khoản `load.sv.01..80` trên VM#2 (`LOAD_COUNT=80`), giữ nguyên toàn bộ sandbox security minimums trong suốt 2 lượt tải.
  - **Run 1 (`run1-c1`, `WORKER_CONCURRENCY=1`, `05:21:45Z–05:28:12Z`, lab `48214aa9-e1d5-4aa8-88bb-befa25119efb`):** `80/80` OK (`10.196s`), `0` 5xx, `0` dup, `80/80` `JUDGED/ACCEPTED`, queue drain `378.829s`, E2E `p50 = 186.17s` / `p95 = 348.42s`; VM2 chỉ ở `load avg 0.90` (2 vCPU) và trống `2716 MiB` RAM → xác định điểm nghẽn đầu tiên là xử lý tuần tự 1 slot của worker.
  - **Tối ưu B4 (PR #43, commit `94f3678`, deploy `c90d6b5194dc`):** nâng mặc định `WORKER_CONCURRENCY` từ `1` lên `2` trong `deploy/compose.prod.yaml`.
  - **Run 2 (`run2-c2`, `WORKER_CONCURRENCY=2`, `05:36:03Z–05:38:56Z`, lab `085b1499-48fe-4ecf-9e3e-08bc98b7844a`):** `80/80` OK (`10.194s`), `0` 5xx, `0` dup, `80/80` `JUDGED/ACCEPTED`, queue drain giảm còn **`164.151s` (-56.7%)**, E2E `p50 = 90.03s` (-51.6%), `p95 = 148.70s` (-57.3%), peak queue age trên Grafana giảm từ `5.76 mins` → `2.26 mins`, VM2 `load avg 1.50` / trống `2640 MiB` RAM.
  - Lưu đầy đủ báo cáo và 4 ảnh Grafana vào `load/RESULT.md` và `load/screenshots/`.
- **Chi phí model thực tế trên production (Tiêu chí 6):**
  - Model triển khai thật: `gemini-2.5-flash` (Google Gemini API, `CHECKER_LAB_COST_CAP_USD=3`).
  - Đọc trực tiếp từ bảng `model_calls` và Grafana Panel 7 (`leetkob.lab.spend`): Run 1 (`73` call OK / `80` bài) tốn **\$0.042571** (`~$0.000583`/call OK → ước tính **~\$0.047** cho một lab 80 SV đạt 100% call OK); Run 2 (`38` call OK / `80` bài, `42` transient API error đều degrade sạch về `UNSURE` nhờ Guardrail 2) tốn **\$0.022754** (Grafana hiển thị `\$0.0228`, `< 1.5%` mức trần `\$3.00`/lab).

Changed:
- Sửa tag git cục bộ `pa3`/`pa4` bị lệch với remote (`git fetch origin --prune --tags --force`) để `deploy/update-vm2.ps1` chạy sạch; sửa lỗi quote PowerShell khi chạy lệnh SSH có `$(...)` bằng chuỗi đơn / piped here-string.
- Điều chỉnh cửa sổ truy vấn `[15m]` cho Panel 4 & 5 trong `deploy/observability/leetkob-dashboard.json` để hiển thị rõ số liệu ngay cả khi lưu lượng thấp.

Rejected:
- Nâng `WORKER_CONCURRENCY >= 3` trên VM 2 vCPU và tier Gemini hiện tại vì Run 2 đã bộc lộ điểm nghẽn kế tiếp là rate limit phía Gemini (`42/80` transient API error, dù Guardrail 2 bảo vệ an toàn 0 bài lỗi và 0 trừ điểm oan).
- In mật khẩu `ACCESS.md` hay OTLP token ra terminal/chat hoặc commit vào git.

Verified: trên PR #42 cả 9/9 job CI đều xanh; trên PR #43 và PR #44 có 8/9 job không gọi model (`lint`, `format-check`, `typecheck`, `test`, `frontend`, `sandbox`, `checker`, `eval-data`) xanh, riêng job `eval` bị đỏ do lỗi Gemini tạm thời trên `own-cases` (`run 50981338418`, `50984186937`); `reviews.contract.spec.ts` 13/13 (gồm `RV-12`), `load/test/load-test.test.mjs` 3/3, `format:check`, `lint`, `typecheck`, `node scripts/check-eval-data.mjs` PASS; cả 2 lượt tải thật `run1-c1` và `run2-c2` đạt `pass: true` với ảnh Grafana đối chiếu khớp chi phí và độ trễ hàng đợi.

## 2026-12-22 — N2: PA#5 C6 Post-mortem sự cố bão hòa hàng đợi & rate-limit Gemini

Tool: Antigravity (Google Gemini).
Asked for: kiểm tra tình trạng các việc còn lại của N2 trên `origin/main` (`c722b05`) và soạn báo cáo Post-mortem `C6` (`docs/postmortem/`) đủ 7 mục theo chuẩn PA#5 dựa trên dữ liệu thực tế từ 2 lượt load test (`load/RESULT.md`, PR #43, PR #44).

Kept: toàn bộ mốc thời gian UTC, mã lab (`48214aa9-...`, `085b1499-...`), commit (`5b117c7`, `94f3678`, `c90d6b5`, `fd7683e`), ảnh Grafana (`load/screenshots/run1|run2-dashboard-*.png`), thông số VM2 (`load avg 0.90` → `1.50`) và chi phí thật (`$0.042571` / `$0.022754`) lấy trực tiếp từ dữ liệu đã xác minh trên `main`, không tự bịa số liệu hay mốc thời gian.

Changed: mở rộng phạm vi phân tích của `docs/postmortem/2026-12-22-load-test-queue-saturation.md` để khớp chính xác 7 mục rubric (`Summary`, `Impact`, `Timeline`, `Detection`, `Root Cause`, `Fix`, `Follow-up`) và cập nhật chính xác từng giây các mốc merge/deploy từ handoff của N1 (`05:18:17Z`, `05:33:46Z`, `05:35:52Z`, `05:52:04Z`). Ngoài nút nghẽn sơ cấp (`WORKER_CONCURRENCY=1` gây vượt SLO `oldest_age > 60s` tới `5.76 mins`), báo cáo phân tích luôn nút nghẽn thứ cấp lộ ra ở Run 2 (Gemini trả lỗi thoáng qua `42/80` = `52.5%` ở ~`29 req/min`, được Guardrail 2 chặn an toàn về `UNSURE`), nêu rõ alert SLO Tiêu chí 3 bắt được sự cố, và chốt 5 mục Follow-up (`FU-1`, `FU-2` đã `Done` gắn link PR #42/#43/#44; `FU-3` đề xuất alert mới cho tỷ lệ lỗi model > 25%; `FU-4`, `FU-5` có Owner + Status rõ ràng). Tạo thêm `docs/postmortem/README.md` làm mục lục cho `PA5.md` dẫn link.

Rejected: dựng một sự cố giả lập không có trong log/commit để viết post-mortem, hoặc bỏ qua tỷ lệ `UNSURE` tăng ở Run 2 để làm đẹp báo cáo.

Verified: đối chiếu khớp 100% số liệu và đường dẫn tương đối tới `load/RESULT.md`, 4 ảnh trong `load/screenshots/`, `deploy/compose.prod.yaml`, `deploy/observability/leetkob-dashboard.json` và các commit/PR trên GitHub; `node scripts/check-eval-data.mjs` PASS (2 SHA-256 dev set không đổi).

## 2026-12-23 — N0: Trang công bố điểm và quy tắc 0 điểm (FAQ-04)

Tool: Claude Code (Anthropic Claude).
Asked for: sau khi đi thử walkthrough ở máy, thêm lối vào rõ ràng để công bố điểm, và cho sinh viên chưa có bài Accepted 0 điểm.

Kept: mục "Công bố điểm" ở thanh bên liệt kê lab đã review đủ mà chưa công bố; trang `/labs/:id/publish` tổng hợp số bài nộp, khoản trừ theo ràng buộc và điểm từng sinh viên, nút công bố nằm cuối trang. `score` là 0 thay vì `null` khi không có bài Accepted, sửa contract B.7 trong commit riêng.

Changed: trợ lý tự code phương án A (tab trong trang review) khi chưa được chọn; đã làm lại theo phương án B. Một lệnh dọn CSS của trợ lý cắt mất quy tắc `.page-actions` cho màn hình nhỏ, phát hiện khi đọc lại diff và đã khôi phục. `tsc` bắt lỗi dữ liệu có thể `undefined` ở trang mới; sửa để một lần tải nền lỗi không xoá nội dung đang xem.

Rejected: nút và link công bố trong Hàng đợi review; nêu tên sinh viên trong câu cảnh báo cuối trang; hộp hỏi lại khi bấm công bố, vì cả trang đã là bước xác nhận.

Verified: backend 164/164, frontend 50/50, `lint`, `typecheck`, `format:check` và build đạt. Với backend local: nộp hai bài vào lab tạm, nút bị khoá khi còn 4 verdict, review xong thì công bố được, điểm 10 và 7 đúng.

## 2026-12-23 — N0: Đổi job `eval` trong CI từ Gemini sang Qwen (FIT-AI)

Tool: Claude Code (Anthropic Claude).
Asked for: chạy thử bộ eval của CI bằng Qwen-27B, rồi đổi CI sang dùng model này, vì job `eval` với Gemini đỏ ở PR #41, #43, #45, #46 cùng lúc có lỗi 503.

Kept: chỉ đổi nhà cung cấp, key (`FITAI_API_KEY`) và timeout; giữ nguyên ngưỡng, dữ liệu, `eval.mjs` và quy tắc thiếu key thì job đỏ.

Changed: thêm `CHECKER_TIMEOUT_MS=120000`, vì CLI chỉ tự nâng timeout lên 120 giây cho Gemini, còn FIT-AI mặc định 30 giây.

Rejected: nới ngưỡng recall để CI xanh; dùng Gemini làm dự phòng khi Qwen lỗi, vì khi đó không biết job xanh là nhờ model nào.

Verified: chạy ở máy trên `main` (`10cbabc`): dev set recall 37/37, bộ của nhóm 10/10, 0 trừ oan, 0 `unsure`, 50/50 lần gọi OK. Chạy cổng khi không có key thì thoát mã 1.

## 2026-12-23 — N1: Thêm provider FIT-AI (`Qwen-27B`) và hoàn thành Alert `FU-3` (tỉ lệ lỗi model > 25%)

Tool: Antigravity (Google Gemini).
Asked for: kiểm soát log production không lộ secret, bổ sung provider OpenAI-compatible cho FIT-AI (`https://api-fit.hcmus.edu.vn/v1`, `Qwen-27B`) để tránh nút nghẽn rate-limit Gemini trên production, kiểm chứng thực tế trên `eval/own-cases` và VM#2, đồng thời hoàn thành Follow-up `FU-3` tạo alert tỉ lệ lỗi model > 25% trên Grafana Cloud và chỉnh lại diễn đạt số job CI trong `AI-LOG.md`.

Kept:
- Thêm `checker/src/openai-compat-judge.ts` (`OpenAiCompatJudge`, 0 dependency mới, dùng `fetch()` của Node 20), nối `CHECKER_PROVIDER=fitai` trong `checker/`, `worker/` và `deploy/vm2.sh fitai` (PR #47, `4ce2830`), giữ nguyên hợp đồng `raw: unknown` + 1 call/bài và toàn bộ 5 guardrails.
- Tạo Grafana Cloud Alert **`LeeTKOB High Model Error Rate (> 25%)`** (hoàn tất `FU-3` của post-mortem `PM-2026-12-22-01`) với PromQL `(sum(increase(leetkob_model_duration_seconds_count{status!="OK"}[15m])) or vector(0)) / clamp_min(sum(increase(leetkob_model_duration_seconds_count[15m])), 1) > 0.25`, Pending period `1m`, gửi về Contact point Email.

Changed:
- **Bắt lỗi schema ở lần chạy thử đầu tiên với `Qwen-27B`:** bản đầu dùng `response_format: { type: 'json_object' }` nên `Qwen-27B` xuất trường `evidence[].line` dạng chuỗi (`"10"`) thay vì số nguyên (`10`), bị Guardrail 1 đánh `schema invalid` khiến `eval/own-cases` chỉ đạt `recall = 40%` (`unsure = 41.7%`). Đổi sang `response_format: { type: 'json_schema', json_schema: { strict: true, ... } }` (tương đương `GEMINI_RESPONSE_SCHEMA`) → `eval/own-cases` đạt **`wrongful = 0`, `recall = 100.0% (10/10)`, `unsure = 0.0% (0/24)`**, tổng chi phí `$0.003419` (11/11 OK).
- **Sửa tên metric PromQL của `FU-3`:** đối chiếu `deploy/observability/leetkob-dashboard.json` phát hiện bản nháp `FU-3` thiếu hậu tố `_seconds` (`leetkob_model_duration_count` → sửa đúng thành `leetkob_model_duration_seconds_count` kèm `or vector(0)` và `clamp_min(..., 1)` để tránh `NoData` khi nhàn rỗi).
- **Sửa diễn đạt CI trong mục `2026-12-22 — N1`:** đổi `"8/8 required checks"` thành `"8/9 job CI (...; riêng eval chạy song song)"` cho chính xác theo phản hồi review của N0.

Rejected:
- Tự động fallback sang Gemini trong cùng một bài nộp khi FIT-AI lỗi (sẽ vi phạm quy tắc 1 `ModelCall`/bài nộp trong `pa3-interfaces.md` §A.3; vẫn giữ `GEMINI_API_KEY` dự phòng trong `deploy/.env.worker` để chuyển tay khi cần).
- Đặt `FITAI_API_KEY` vào `deploy/.env` hoặc `backend/.env` (chỉ đặt trong `deploy/.env.worker` quyền `600` trên VM#2).

Verified: PR #47 xanh 9/9 job CI (gồm `eval`); `@leetkob/checker` 99/99 PASS (gồm `openai-compat-judge.spec.ts` 4/4), `@leetkob/worker` `config.spec.ts` 13/13 PASS, `format:check`, `lint`, `typecheck`, `node scripts/check-eval-data.mjs` PASS; quét 1.741 dòng log production VM#2 (`backend`/`worker`/`web`) đạt `0` leak secret/prompt/tên SV; đối chiếu Grafana Loki (`2026-12-22 05:20–05:40Z`) xác nhận toàn bộ 49 lỗi Run 1 (7) + Run 2 (42) đều là `HTTP 429` (`provider=gemini`); kiểm chứng sống `fitai-smoke` (`2/2 OK`, `$0.0002834`/bài) và **Load Test Run 3 (`run3-fitai`, lab `bdcae915-905b-4ebb-8020-94acb3a80426`, `06:26:26Z–06:28:19Z`)**: `80/80 JUDGED/ACCEPTED` trong **`104.052s` (-72.5% vs Run 1)**, E2E `p50 = 51.49s` / `p95 = 87.94s`, **`80/80` `Qwen-27B` `OK`, `0` lỗi, `0` `UNSURE`**, chi phí thật cả lab 80 SV chỉ **`$0.022669`** (`$0.000283`/bài, `< 0.8%` trần `$3.00`), VM2 `load avg 2.07` (2/2 vCPU); preview Alert `FU-3` trên Grafana Cloud trả `0 (Normal)`.

## 2026-12-23 — N0: Hạn nộp, đóng sớm, tính bài nộp cuối cùng (FAQ-02, FAQ-03, FAQ-12)

Tool: Claude Code (Anthropic Claude).
Asked for: cho lab có hạn nộp, chỉ công bố sau khi hết hạn, và tính điểm theo bài nộp cuối cùng thay cho bài Accepted mới nhất, áp dụng cho mọi lab.

Kept: `labs.dueAt`, `labs.closedAt` (migration chỉ thêm cột cho phép null), `409 LAB_CLOSED` khi nộp muộn, `409 LAB_OPEN` khi công bố sớm, `POST /v1/labs/{labId}/close`. Một quy tắc bài được tính dùng chung cho điểm, hàng chờ, khiếu nại, sửa điểm và mẫu 10%. Bài `FAILED` do lỗi hệ thống được bỏ qua, lấy bài đã chấm trước đó.

Changed: 28 test cũ đỏ sau khi đổi quy tắc; sửa dữ liệu test theo contract mới, không bỏ hay nới phép kiểm nào. Worker rút mẫu 10% trước khi ghi trạng thái `JUDGED`, nên sẽ bỏ sót chính bài vừa chấm; chuyển xuống sau và thêm test nộp lại. Xem trên trình duyệt thấy thẻ lab vẫn ghi hạn cũ sau khi đóng sớm, và dòng code dài đẩy khung kết quả ra ngoài trang review; đã sửa cả hai.

Rejected: tự công bố khi hết hạn (FAQ-12 để TA bấm); ẩn lab chưa hết hạn khỏi hàng chờ (lệch FAQ-02), thay vào đó để riêng bên dưới và không cộng vào số đếm ở menu; mở lại lab đã đóng.

Verified: backend 177/177, worker 79/79 (sandbox thật), checker 99/99, frontend 59/59, `lint`, `typecheck`, `format:check`, build đạt. Với backend và worker local: đi đủ 6 bước walkthrough; bài đúng rồi nộp lại bài sai thì 0 điểm; trang sinh viên tự khoá khi tới hạn mà không tải lại.

## 2026-12-23 — N0: Trang Khiếu nại đọc trọn bài trước khi quyết định

Tool: Claude Code (Anthropic Claude).
Asked for: sau khi chạy thử kịch bản demo, gom khiếu nại theo sinh viên, bấm vào thấy toàn bộ code với phần khiếu nại ngay bên dưới; đổi nhãn "Đang được tính" vì dễ hiểu nhầm; ô hạn nộp hiện ngày/tháng/năm.

Kept: danh sách sinh viên bên trái, ai chờ lâu nhất đứng trước; code đầy đủ với dòng bị trừ tô đỏ; các khoản khiếu nại xếp theo mã ràng buộc. Không đổi API. Ô ngày tự viết thay ô ngày của trình duyệt, vì ô có sẵn hiện 12/30/2026 hay 30/12/2026 tuỳ ngôn ngữ của máy.

Changed: khi chạy thử, tiêu đề từng khoản có khoảng trống thừa do lề mặc định của `h4`; đã bỏ.

Rejected: ba tab Chờ xử lý / Chấp nhận / Bác, vì tách các khoản của cùng một bài ra nhiều nơi; bắt review xong mới cho đóng nhận bài sớm, vì bài nộp lại sẽ làm TA review mãi không hết.

Verified: frontend 62/62, `lint`, build đạt. Trên trình duyệt với backend local: bài 58 dòng cuộn riêng trong khung, bấm mã ràng buộc thì nhảy tới dòng; bác một khoản và chấp nhận một khoản, điểm 3 → 7.

## 2026-12-23 — N0: Sinh viên thấy mức trừ và cách bài được soát (FAQ-06)

Tool: Claude Code (Anthropic Claude).
Asked for: rà lại các chỗ còn lệch FAQ mà người chấm gặp trong 6 bước walkthrough, rồi làm FAQ-06.

Kept: `GET /v1/labs/{labId}` trả `deduction` của từng ràng buộc cho cả sinh viên; trang nộp bài ghi rõ bài được soát bằng luật cứng và mô hình, mô hình nhận những gì, và trợ giảng là người quyết định. Test ẩn vẫn không gửi cho sinh viên.

Changed: trợ lý từng ghi trong `PA5.md` rằng không chỗ lệch FAQ nào nằm trên đường đi của walkthrough. Rà lại thì FAQ-06 hiện ngay ở bước 2, nên câu đó sai và đã sửa.

Rejected: làm luôn FAQ-07, FAQ-09 trước hạn nộp, vì đụng luồng review và phải kiểm lại nhiều hơn phần lợi.

Verified: backend 177/177 (LB-13 đổi theo contract mới), frontend 62/62, `lint`, `typecheck`, `format:check`, build đạt; xem trang lab bằng tài khoản sinh viên ở local.

## 2026-12-23 — N0: Mục "chưa chắc" phải được quyết định rõ (FAQ-09)

Tool: Claude Code (Anthropic Claude).
Asked for: làm FAQ-09, việc mà mục FAQ-06 ở trên còn để lại; chụp ảnh giao diện để tự kiểm.

Kept: `CONFIRMED` trên một verdict `UNSURE` bị từ chối `400` tại `/decision`; trang review chỉ còn hai nút Đạt và Vi phạm, không nút nào được chọn sẵn, Vi phạm bị khoá cho tới khi chỉ ra dòng code. Verdict cũ đã xác nhận trước đó vẫn được hiểu là không trừ điểm.

Changed: rà các script gọi API thì thấy `deploy/smoke.mjs` sẽ hỏng từ lúc có hạn nộp, vì nó công bố khi lab còn mở. Trợ lý đã bỏ sót lúc làm hạn nộp; nay script kiểm `409 LAB_OPEN` rồi đóng lab trước khi công bố. Khi chụp ảnh thấy số đếm ở menu không giảm sau khi review; đã sửa.

Rejected: chỉ ẩn nút trên giao diện mà không chặn ở server.

Verified: backend 178/178, worker 79/79, frontend 63/63, `lint`, `typecheck`, `format:check`, build đạt; thử trên trình duyệt với backend local. Chưa chạy `deploy/smoke.mjs` trên VM.

## 2026-12-23 — N0: Đổi kết quả ngoài hàng chờ và lịch sử đổi (FAQ-10)

Tool: Claude Code (Anthropic Claude).
Asked for: vẽ giao diện FAQ-10 trước, rồi code, giữ code bên cạnh các mục như trang hiện tại; chụp ảnh từng bước.

Kept: mục đạt ngoài mẫu 10% có nút Đổi kết quả, không bắt buộc và không chặn công bố; bảng `verdict_changes` chỉ thêm dòng, ghi verdict cũ, verdict mới, ai, lúc nào, ghi chú. Hai trợ giảng đổi cùng lúc thì khoá dòng để verdict cũ luôn là verdict vừa bị thay.

Changed: xem ảnh chụp thấy nhãn C2 ở danh sách bên trái vẫn xanh sau khi đổi thành vi phạm; đã cho theo kết quả đang có hiệu lực.

Rejected: bố cục code ở trên, các mục ở dưới mà trợ lý vẽ; ghi cả những lần review giữ nguyên vào lịch sử, vì không có gì đổi.

Verified: backend 180/180, worker 79/79, frontend 64/64, `lint`, `typecheck`, `format:check`, build đạt; migration khớp schema. Trên trình duyệt với backend local: đổi qua lại ba lần, công bố thì khoá, sinh viên chỉ thấy quyết định cuối và API của sinh viên không có lịch sử.

## 2026-12-23 — N0: Nộp không giới hạn số lần và kết quả từng test (FAQ-02)

Tool: Claude Code (Anthropic Claude).
Asked for: làm nốt FAQ-02: bỏ giới hạn 5 lần trong 10 phút, cho sinh viên thấy kết quả từng test.

Kept: hai lần nộp của một sinh viên trong một lab cách nhau ít nhất 10 giây, sớm hơn thì `429` kèm số giây phải đợi. Trang bài nộp liệt kê từng test, suy ra từ `testsPassed`, `testsTotal` và `result`, vì sandbox chạy lần lượt và dừng ở test đầu tiên không đạt.

Changed: đề xuất đầu của trợ lý là 3 giây; đối chiếu với tốc độ chấm trong load test lượt 3 (80 bài trong 104 giây) thì một người nộp liên tục chiếm gần nửa công suất, nên đổi thành 10 giây. Trợ lý cũng từng nói hiện từng test thì bắt buộc sửa sandbox; đọc lại code thì chỉ kết quả của các test sau chỗ sai mới cần. Khi chụp ảnh thấy ô nhập code không dùng phông chữ code; đã sửa.

Rejected: cho sandbox chạy hết mọi test, vì script deploy yêu cầu triển khai sandbox riêng và phải đo tải lại.

Verified: backend 181/181, worker 79/79, frontend 67/67, load script 3/3, `lint`, `typecheck`, `format:check`, build đạt. Trên trình duyệt với backend local: nộp lần thứ 7 và 8 vẫn được, nộp lại ngay thì báo số giây phải đợi.

## 2026-12-23 — N0: Đi thử 6 bước trên bản deploy và sửa dấu "≠" báo sai

Tool: Claude Code (Anthropic Claude), điều khiển trình duyệt; người trong nhóm tự đăng nhập ba tài khoản.
Asked for: đi đủ 6 bước chấm trên URL thật trước khi gắn tag.

Kept: lab "Kiểm tra 6 bước - 23/12" trên server làm bằng chứng. Khiếu nại sớm trả `409 RESULTS_NOT_PUBLISHED`, khiếu nại lại trả `409 APPEAL_EXISTS`, khiếu nại bài người khác trả `404 SUBMISSION_NOT_FOUND`; điểm đổi 3 → 7 sau khi chấp nhận một khiếu nại.

Changed: hàng đợi review gắn "≠" (dòng được trích không khớp với code) vào mọi dòng thụt lề dù trích đúng. Checker trích dòng đã bỏ khoảng trắng đầu dòng, còn giao diện chỉ bỏ khoảng trắng cuối. Lỗi có từ PA#3, trợ lý viết ra và đã nhiều lần chụp trang này mà không nhận thấy.

Rejected: bỏ hẳn dấu "≠", vì nó vẫn cần khi trích sai dòng; test mới giữ trường hợp đó.

Verified: xem bằng mắt trên bản deploy trước khi sửa và trên máy sau khi sửa; test frontend, `lint`, `typecheck`, build.

## 2026-12-23 — N0: Soát lại Run 4 trước khi gắn tag

Tool: Claude Code (Anthropic Claude).
Asked for: đối chiếu tài liệu Run 4 với ảnh dashboard, kết quả script và server đang chạy.

Kept: mọi số đo của Run 4; chúng khớp giữa kết quả script, ảnh và các bảng.

Changed: phần giải thích vì sao Run 4 chậm hơn Run 3 khoảng 12 giây. Bản đầu so p95 của model 9,12 giây với 5,21 giây ở Run 3, nhưng số 5,21 đến từ khoảng đo thô, cùng lỗi với số 4,75 giây. Khi liệt kê lỗi đó, trợ lý cũng bỏ sót ô 5. Nay báo cáo ghi rõ là chưa biết chắc nguyên nhân, và chỉ nêu điều đo được.

Rejected: giữ lý do "giờ cao điểm của trường", vì không có số liệu nào cho thấy điều đó.

Verified: xem ảnh ô 5 của Run 3 và Run 4; `/version` trả về `e9c32e9`; tính lại các tỉ lệ trong bảng so sánh.

## 2026-12-23 — N0: Load script chịu được mất kết nối, sửa kết luận Run 2

Tool: Claude Code (Anthropic Claude); hai lỗi do một agent khác soát bài nêu ra.
Asked for: kiểm hai lỗi đó còn không, rồi sửa.

Kept: mất kết nối, quá 30 giây hoặc `5xx` thì thử lại tối đa 5 lần với cùng `Idempotency-Key`; báo cáo có thêm `networkErrors`; `5xx` vẫn làm lượt chạy không đạt dù lần thử lại thành công.

Changed: trợ lý vừa sửa script này vài giờ trước mà không thử trường hợp rớt mạng. Chỉ một request mất kết nối là script thoát, không in báo cáo. Báo cáo Run 2 cũng ghi mức giảm 56,7% là nhờ tăng worker; hai worker chỉ giảm được tối đa 50%, phần còn lại do 42 lần gọi model lỗi 429 trả về ngay sau 145 ms.

Rejected: tính lại con số của Run 2 như thể không có lỗi 429, vì đó sẽ là ước lượng, không phải số đo.

Verified: tái hiện lỗi thoát ở cả bước nộp và bước hỏi kết quả trước khi sửa; load script 9/9 sau khi sửa, gồm rớt mạng ở từng bước và trường hợp server đã nhận bài nhưng mất câu trả lời. Chưa chạy trên server thật.

## 2026-12-23 — N0: Sửa số đo sai trên dashboard và trong load script

Tool: Claude Code (Anthropic Claude); lỗi do một agent khác soát bài nêu ra, rồi được kiểm lại từng điểm.
Asked for: kiểm xem các điểm trừ của agent kia có đúng không, rồi sửa.

Kept: khoảng đo (bucket) riêng cho ba histogram tính bằng giây; đơn vị `{submission}` cho độ sâu hàng đợi; `submissionId` trên mọi dòng log của checker qua ngữ cảnh log; load script đếm bài trùng theo từng sinh viên, báo bài mất, và gửi xong trong 9,75 giây.

Changed: số liệu của ba lượt tải bị đọc sai mà cả nhóm lẫn trợ lý không nhận ra: thời gian chấm p95 luôn là 4,75 giây vì khoảng đầu tiên là 0–5 giây, và độ sâu hàng đợi không hiện trong ảnh. Trợ lý đã đề nghị tự chấm trọn điểm tiêu chí 3 và 4 mà không soi các ảnh này. `RESULT.md` và post-mortem nay ghi rõ số nào không dùng được.

Rejected: điểm trừ "email cảnh báo không có ảnh", vì ảnh đã có từ PR #52; sửa lại số cũ trong ảnh hoặc bảng, vì dữ liệu đã gom vào khoảng thô không khôi phục được; đưa mã bài nộp vào tham số của checker, vì checker không được nhận danh tính.

Verified: backend 181/181, checker 100/100, worker 82/82, load script 5/5, `lint`, `typecheck`, `format:check`. Test mới dựng 80 lần chấm khoảng 2 giây và p95 ra dưới 2,6 giây. Chưa kiểm trên Grafana: cần deploy, import lại dashboard và chạy lại load test.

## 2026-12-23 — N0: A6, `PA5.md`, bản tự đánh giá, CI cho tag `pa5`

Tool: Claude Code (Anthropic Claude).
Asked for: viết `PA5.md` và `SELF_ASSESSMENT_REPORT.md` cho PA#5, thêm `pa5` vào danh sách tag chạy CI.

Kept: số liệu lấy từ `load/RESULT.md`, log CI, contract và code. Phần lệch FAQ được liệt kê đủ kèm quyết định của nhóm.

Changed: bản nháp của trợ lý ghi 26 test khiếu nại, đếm lại trong file là 27. Trạng thái `eval` từng PR lấy từ log CI, không theo câu "8/8 required checks" ở các mục trước: `eval` đỏ ở #41, #43, #45, #46.

Rejected: chấm trọn điểm ngay từ bản nháp. Bản đầu tự chấm 95 và ghi lý do từng chỗ trừ; chỉ nâng lên sau khi các chỗ đó được làm xong (hạn nộp và bài cuối cùng theo FAQ, load test lượt 3 không lỗi, alert lỗi model). Điểm cuối do cả nhóm duyệt.

Verified: mọi link tương đối trong hai file trỏ tới file có thật; `format:check` đạt. Chưa tự kiểm chứng: đăng nhập Grafana bằng tài khoản chỉ đọc, và walkthrough trên bản deploy.

## 2026-12-28 — N0: A1, contract PA#6 và migration

Tool: Claude Code (Anthropic Claude).
Asked for: soạn contract PA#6 và migration trên nhánh riêng rồi dừng, theo brief [`docs/briefs/a1-contract-migration.md`](docs/briefs/a1-contract-migration.md) (`ece6f0e`, cũng do trợ lý soạn từ kế hoạch nhóm chọn).

Kept: contract viết trước trong commit riêng (`9f4a793`); một migration chỉ thêm (`e52fe4d`) cho FAQ-02, FAQ-05, FAQ-07 và trần chi phí theo lab. FAQ-01 không cần đổi schema. Lịch sử sửa ràng buộc không có khóa ngoại tới ràng buộc, nên còn lại sau khi xóa.

Changed (trợ lý tự sửa khi làm, chưa có người review):
- Prisma sinh `cpuSeconds` mặc định 1 cho mọi lab; đổi để lab đã có giữ 2 giây, lab mới mới là 1 giây.
- Thêm cột `labs.resampleRequestedAt` ngoài kế hoạch: xóa ràng buộc làm đổi mẫu 10%, mà chỉ worker có seed để rút lại.
- Brief ghi không sửa test đã có, nhưng `review-validation.spec.ts` không còn qua `typecheck` vì kiểu `Constraint` có thêm hai cột. Thêm hai trường vào dữ liệu mẫu trong commit riêng (`694d618`), không đổi phép kiểm nào.

Rejected: không có. Hữu Thắng và Quang duyệt PR #57 ngày 2026-12-30, không yêu cầu sửa.

Verified (máy local, Postgres 16 tạm): database ở schema `pa5` có dữ liệu, migrate xong số dòng và nội dung lab, verdict không đổi; `prisma migrate diff` không lệch. Code `pa5` chạy trên database đã migrate: backend 181/181. Code mới: backend 188/188 (thêm 7), worker 82/82 với sandbox thật; `lint`, `format:check`, `typecheck` đạt. Chưa chạy CI, chưa chạy trên VM.

## 2026-12-30 — N1: B5, cho phép `update-vm2.sh` cập nhật và rollback sandbox

Tool: Antigravity (trợ lý AI).
Asked for: bỏ giới hạn chặn thay đổi `sandbox/` trong `deploy/update-vm2.sh` và cập nhật `deploy/UPDATE-VM2.md` để PA#6 deploy/rollback được thay đổi ở sandbox trên VM2, theo brief [`docs/briefs/b5-deploy-sandbox.md`](docs/briefs/b5-deploy-sandbox.md) (`b25ea04`).

Kept: giữ nguyên bước kiểm checksum archive, sao lưu `.env` + `pg_dump`, dừng `worker` trước khi đổi tag và khôi phục khi lỗi (`91e2e8d`, `541dac5`).

Changed:
- Bản đầu (`91e2e8d`) bỏ 3 nhánh `fail` ở `sandbox/src`, `sandbox/Dockerfile`, `sandbox/native`, lưu ID image `leetkob-sandbox:pa3` cũ (kèm tag `leetkob-sandbox:$prev_release` nếu chưa có) trước khi retag và khôi phục trong `rollback_on_err` / `rollback <target>`.
- Sau review của N0 (`541dac5`): đổi `set -euo pipefail` thành `set -Eeuo pipefail` để `trap rollback_on_err ERR` chạy được cả khi `compose up` trong hàm `compose()` lỗi; luôn build `leetkob-sandbox:$release` trong `prepare` (nhanh nhờ Docker cache), kiểm nhãn `org.opencontainers.image.revision` cho cả `sandbox`, và luôn retag sang `:pa3` trong `activate` để không dùng nhầm image cũ sau khi rollback rồi deploy lại; trả `AI-LOG.md` về nguyên định dạng của `main`, chỉ thêm mục B5.

Rejected: đổi `SANDBOX_IMAGE` sang tag động truyền qua env, vì các deployment cũ và bộ test vẫn dùng `leetkob-sandbox:pa3`.

Verified: `bash -n deploy/update-vm2.sh`, `npm run format:check`, `npm run lint`, `npm run typecheck`, `node scripts/check-eval-data.mjs` đạt ở local; chưa chạy deploy trực tiếp trên VM2 (mở PR để CI và N0 kiểm tra).

## 2026-12-30 — N1: B1 + B3, giới hạn chạy bài và trần chi phí theo từng lab

Tool: Antigravity (trợ lý AI).
Asked for: triển khai giới hạn tài nguyên cấu hình theo từng lab (**B1**, `FAQ-05`) và trần chi phí AI tuỳ chọn theo từng lab (**B3**) theo [`docs/contract/pa6-interfaces.md`](docs/contract/pa6-interfaces.md) mục 3 và mục 6, bám brief [`docs/briefs/b1-b3-limits-costcap.md`](docs/briefs/b1-b3-limits-costcap.md) (`22421fb`).

Kept: giữ nguyên chín cờ bảo mật sandbox, giữ ngân sách biên dịch cố định 10s CPU / 20s wall / 256 MB RAM / 64 tiến trình độc lập với giới hạn chạy bài của lab, giữ chi tiết lỗi chuẩn RFC 9457 kèm JSON pointer và giữ ẩn `costCapUsd` hoàn toàn khỏi sinh viên.

Changed: cập nhật hai test kiểm tra giá trị mặc định cũ ở `sandbox/tests/limits.spec.ts` và `sandbox/tests/security-config.spec.ts` trong commit riêng (`ac99347`) theo `pa6-interfaces.md` mục 3 (`1s/3s/256MB/16/1MB`). Triển khai cấu hình `limits` ở sandbox + worker + backend + frontend (`2888b46`, `de74e3f`, `076ff65`, `642f8eb`): `judge()` tự suy `wallSeconds = 3 * cpuSeconds` khi chỉ truyền `cpuSeconds`; backend kiểm tra `cpuSeconds` (1–5), `memoryMb` (64–512), `costCapUsd` (0–3 hoặc `null`); worker truyền `job.limits` vào `judge()` và dùng `min(labCostCapUsd, labCapUsd)` để hạ trần chi phí nhưng không bao giờ nâng trần deployment (`0` USD trả `UNSURE` với `lab cost cap reached` và 0 model call); UI thêm ô nhập khi tạo lab và hiển thị trên trang lab. Sau khi gặp ca OOM 64 MB phân loại chập chờn trên CI, sửa `sandbox/native/runner.c` (`e6790df`) chuyển `metric()` sang `open()`/`read()` trên stack không cấp phát heap và kiểm lại `oom_kill` sau 10 ms khi tiến trình con nhận `SIGKILL`. Sau review của N0, bổ sung test `worker/tests/queue.integration.spec.ts` (`80cfbe3`) xác nhận `runner` truyền đúng `job.limits` vào `judge()`.

Rejected: để `reserveSpend` tự chia nhỏ `reservationUsd` khi `labCapUsd` quá nhỏ, vì `pa6-interfaces.md` mục 6 quy định phần đặt chỗ/tính trần ngoài `labCapUsd` giữ nguyên như PA#5.

Verified (local với Docker Desktop + Postgres 16 test DB): `npm run format:check`, `npm run lint`, `npm run typecheck`, `@leetkob/checker` (100/100 với `MODEL_OFF=1`), `@leetkob/worker` (84/84 gồm Docker thật & Postgres), `backend` (189/189), `frontend` (`lint`, `format:check`, `typecheck`, 70/70, `vite build`), `node scripts/check-eval-data.mjs`. Tiếp tục xác nhận trên GitHub Actions CI sau khi push.

## 2026-12-30 — N1: B2, kết quả từng test cho mỗi bài nộp (`FAQ-02`)

Tool: Antigravity (trợ lý AI).
Asked for: cho sandbox chạy hết mọi test (trừ `COMPILE_ERROR`) và lưu/trả `testResults: TestResult[] | null` có thứ tự từ sandbox → worker → backend → frontend theo [`docs/contract/pa6-interfaces.md`](docs/contract/pa6-interfaces.md) mục 4 (`FAQ-02`), bám brief [`docs/briefs/b2-per-test-results.md`](docs/briefs/b2-per-test-results.md) (`873660f`).

Kept: giữ nguyên hành vi ném lỗi hạ tầng không lưu DB khi sandbox lỗi, không lộ `input`/`expectedOutput`/output ra ngoài, giữ cơ chế suy diễn fallback cho bài nộp trước PA#6 (`testResults === null`), và giữ nguyên kết quả tổng `result` là lỗi đầu tiên gặp phải.

Changed:
- Cập nhật hai test cũ chịu ảnh hưởng trực tiếp bởi mục 4 contract (`sandbox/tests/judge.integration.spec.ts` và `SUBMISSION_KEYS` trong `submissions.contract.spec.ts`) trong commit riêng (`daba7b7`).
- Triển khai xuyên suốt 5 lớp (`af6781b`, `9cdb36b`, `1fec38b`, `f51c4a7`): thêm `TestResult` và `JudgeOutcome.testResults` ở `shared`; sửa `classifyExit`/`judge()` chạy hết test và đếm mọi test `ACCEPTED` (`COMPILE_ERROR` trả `testResults: []`); worker lưu `testResults` xuống DB; API trả `testResults` cho cả sinh viên và staff; frontend `testOutcomes()` render theo `testResults` khi khác `null` và giữ fallback khi `null`.
- Sau review của N0 (`aeeb3a8`): đổi nhãn ở `frontend/src/pages/student/StudentSubmit.tsx` từ `"dừng ở test N"` sang `"sai từ test N"` (giữ nguyên chú thích `"dừng ở test đầu tiên"` trong `SubmissionPage.tsx` vì chỉ hiện khi có `NOT_RUN` ở bài trước PA#6); bổ sung test trong `worker/tests/queue.integration.spec.ts` xác nhận worker lưu đúng `submissions.testResults` (cả ca trộn lỗi và `COMPILE_ERROR`); đồng bộ lại toàn bộ mã commit trong `AI-LOG.md` sau rebase.

Rejected: bỏ logic fallback cũ trong `testOutcomes.ts` vì bài đã chấm từ PA#5 trở về trước có `testResults = null` theo contract mục 4/mục 7.

Verified (local với Postgres 16 test DB): `npm run format:check`, `npm run lint`, `npm run typecheck`, `@leetkob/shared` (4/4), `worker/tests/queue.integration.spec.ts` (29/29), `backend/tests/contract/submissions.contract.spec.ts`, `frontend` (`lint`, `format:check`, `typecheck`, 71/71, `vite build`). PR #60 đang stacked lên nhánh PR #59 nên chưa tự chạy CI `pull_request` (cần merge #59 trước rồi đổi base của #60 sang `main` để chạy CI chính thức; có chạy kiểm tra thêm qua `workflow_dispatch`).

## 2026-12-30 — N1: B4, worker chạy `constraint_rechecks`, đổi thứ tự khóa `finish()` và rút lại mẫu (`FAQ-07`)

Tool: Antigravity (trợ lý AI).
Asked for: triển khai luồng worker cho chỉnh sửa/xóa ràng buộc ở lab đang mở (**B4**, `FAQ-07`) theo [`docs/contract/pa6-interfaces.md`](docs/contract/pa6-interfaces.md) mục 5.2–5.4, tách nhánh độc lập từ `main`, bám brief [`docs/briefs/b4-recheck-worker.md`](docs/briefs/b4-recheck-worker.md) (`b7628d7`).

Kept: giữ nguyên thứ tự ưu tiên chấm `submission` trước `constraint_rechecks`, giữ cơ chế lease/heartbeat 2 phút và tối đa 3 lần thử, giữ ràng buộc anonymisation/guardrail của `checkSubmission()`, và giữ tương thích các test tích hợp hiện có trên `main`.

Changed (`27a08e6`, `8e5d37c`, `d8272b4`):
- `claim()` lấy thêm `constraints.revision` vào `ClaimedJob.constraintRevisions` (tách khỏi `CheckInput.constraints`); `finish()` khóa hàng `labs` (`FOR UPDATE`) TRƯỚC hàng `submissions` (`FOR UPDATE`) để tránh deadlock với `PATCH`/`DELETE` ràng buộc, chỉ bỏ verdict của ràng buộc đã tồn tại lúc `claim()` và bị xóa giữa chừng (`8e5d37c`, giữ nguyên rollback khóa ngoại cho ID không hợp lệ), và đưa ràng buộc đổi revision về verdict chờ `UNSURE` (`constraint changed`) kèm hàng chờ `constraint_rechecks`.
- Bổ sung `recoverExpiredRechecks()`, `claimRecheck()` (`FOR UPDATE OF r SKIP LOCKED` khi không còn `Submission` nào `QUEUED`), `heartbeatRecheck()`, `finishRecheck()` (chỉ lưu verdict + rút `refreshPassSample()` khi `revision` còn khớp), `failRecheck()` (3 lần lỗi hoặc hết lease đánh dấu `FAILED` và ghi verdict `recheck failed`), cùng `processResampleRequests()` rút lại mẫu khi `labs.resampleRequestedAt` được đặt.
- Giữ mã dự trữ chi phí `1000 + 10 * seq + attempt` trên `spend_reservations` và trần `min(lab.costCapUsd ?? Infinity, labCapUsd)`; `runner.ts` xử lý recheck không gọi `deps.judge()` và gọi `deps.checkSubmission()` chỉ cho đúng một ràng buộc bị sửa; thêm test tích hợp `worker/tests/recheck.integration.spec.ts`.
- Sau review của N0 (`d8272b4`): bỏ thao tác đóng `spend_reservations` trong `failRecheck()` và `recoverExpiredRechecks()` để giữ nguyên khoản giữ chỗ khi lỗi/hết lease theo `pa5-interfaces.md` mục 6 quy tắc 5 (chỉ `finishRecheck()` đóng); cho `claimRecheck()` tự chuyển thẳng các job `QUEUED` có `revision <> constraints.revision` sang `DONE` thay vì gọi model vô ích; bổ sung 2 test tích hợp xác minh hai hành vi này.

Rejected: khóa `submissions` rồi mới khóa `labs` ở `finish()`, đóng khoản giữ chỗ khi recheck lỗi, và gộp mã nguồn B1/B3 của nhánh khác vào nhánh B4, để tránh deadlock với API sửa/xóa ràng buộc của N0, không để lỗi lặp lại vượt trần chi phí, và giữ PR B4 độc lập hoàn toàn với các PR còn lại.

Verified (local với Postgres 16 test DB): `npm run format:check`, `npm run lint`, `npm run typecheck`, `@leetkob/checker` (100/100 với `MODEL_OFF=1`), `worker/tests/recheck.integration.spec.ts` (8/8), `worker/tests/queue.integration.spec.ts` (27/27), `worker/tests/parallel-spend.integration.spec.ts` (3/3), `node scripts/check-eval-data.mjs`. Tiếp tục xác nhận trên GitHub Actions CI sau khi push.

## 2027-01-02 — N0: A3, CI trên `main` và job `test-guard`

Tool: Claude Code (Anthropic Claude).
Asked for: cho CI chạy khi push vào `main` và thêm job `test-guard` rồi dừng, theo brief [`docs/briefs/a3-ci-test-guard.md`](docs/briefs/a3-ci-test-guard.md) (`9904099`, cũng do trợ lý soạn từ kế hoạch nhóm chọn).

Kept: script `scripts/test-guard.mjs` và test của nó (`b1adf3c`); workflow riêng `test-guard.yml`, `ci.yml` chỉ thêm `branches: [main]`, hai người giữ script trong `CODEOWNERS` (`3dc1d5b`). Tách workflow riêng vì sự kiện gắn nhãn sẽ chạy lại cả `ci.yml`, trong đó job `eval` gọi model.

Changed (trợ lý tự sửa khi làm, chưa có người review):
- Bản đầu báo đỏ khi thêm một script sau `"test"` trong `package.json`, vì dòng đó thêm dấu phẩy; đã bỏ qua dấu phẩy.
- Cố ý làm hỏng script thì có một lần test không bắt được: bỏ nhánh "file bị xóa" vẫn qua 22/22. Thêm một ca kiểm đúng thông báo.

Rejected (trợ lý cân nhắc rồi bỏ): để chính tác giả PR gắn nhãn duyệt, và để nhãn cũ còn hiệu lực sau khi push thêm. Chỉ tính khi người khác tác giả gắn nhãn, và phải gắn lại sau mỗi lần push.

Verified (máy local): `node --test scripts/test-guard.test.mjs` 23/23; `lint`, `format:check`, `typecheck` đạt. Chạy trên 10 PR đã gộp: đỏ ở #48, #51, #56, #57, #59, #60 (đều có sửa dòng test cũ), đạt ở #47, #49, #58, #61. Chưa chạy trên GitHub Actions, nên bước gắn nhãn và CI khi push vào `main` chưa được kiểm thật. Không chạy lại test backend, worker, sandbox vì không đổi code của chúng. Giới hạn: job không biết sửa đúng hay sai, và không bắt được dòng mới thêm vào làm test yếu đi, trừ `.skip`, `.only` và các dạng tương tự.

## 2027-01-02 — N0: A2, sửa và xóa ràng buộc khi lab chưa công bố (`FAQ-07`)

Tool: Claude Code (Anthropic Claude).
Asked for: API và giao diện của `pa6-interfaces.md` mục 5, 5.1, 5.4, 5.5, trên cùng nhánh với A3, theo brief [`docs/briefs/a2-constraint-edits.md`](docs/briefs/a2-constraint-edits.md) (`1d6ff72`, do trợ lý soạn).

Kept: `constraints.service.ts` cùng ba đường `PATCH`, `DELETE`, `GET constraint-revisions` (`ac84138`); mọi thao tác khóa hàng `labs` trước, như worker và publish, nên không có bản sửa nào lọt sau khi công bố. Giao diện sửa, xóa, lịch sử cho sinh viên, trạng thái "Đang soát lại" ở hàng đợi review và trang công bố (`13d3587`).

Changed (trợ lý tự sửa khi làm, chưa có người review):
- Brief ghi không sửa kỳ vọng test cũ, nhưng hai test liệt kê đủ trường của `Constraint` và `Verdict`, mà contract thêm `revision`, `updatedAt`, `isRechecking`. Thêm đúng các trường đó trong commit riêng, trước code (`651ce8b`); dữ liệu mẫu ở frontend thêm hai trường (`ebae621`).
- Chuyển luật "không giữ nguyên một `UNSURE`" (FAQ-09) vào trong transaction của review: nếu worker vừa soát lại xong, verdict có thể khác cái TA đang nhìn. Hệ quả: lab đã công bố trả `409 LAB_PUBLISHED` trước lỗi `400` này.
- Xem trên giao diện thật mới thấy danh sách bài hiện hai nhãn bị rớt hàng; sửa ở `0918164`.

Rejected (trợ lý cân nhắc rồi bỏ): soát lại mọi bài nộp thay vì chỉ bài được tính, vì tốn lượt gọi model cho bài không mang điểm; xóa dòng verdict khi sửa, vì mất nhật ký của FAQ-10.

Verified (máy local, Postgres 16 tạm): backend 211/211 (thêm 21), worker 93/93 với sandbox thật, frontend 83/83; `lint`, `format:check`, `typecheck`, `vite build` đạt. Cố ý làm hỏng code 5 cách (bỏ khóa lab, bỏ khóa verdict, bỏ chặn review, bỏ chờ rút mẫu, soát cả bài cũ): test đều đỏ. Chạy API, worker, sandbox thật với `MODEL_OFF=1`: sửa C1 và xóa C2 khi một bài đang chấm, bài đó được soát theo câu chữ mới; sau đó review, công bố. Chạy lại ở máy local với Qwen-27B thật (FIT-AI): sửa một ràng buộc do model chấm của lab có 2 bài, worker gọi đúng 2 lượt soát lại, tổng 4 lượt cả lần chấm đầu hết `$0.00114`; bài merge sort dùng vòng lặp đổi từ `VIOLATION` sang `PASS` khi câu chữ nói rõ cách đó được chấp nhận. Chưa chạy CI, chưa chạy trên VM.

## 2027-01-02 — N0: A4, `AGENTS.md` và `README.md`; A5, bản nháp tự đánh giá

Tool: Claude Code (Anthropic Claude).
Asked for: cập nhật hai file theo brief [`docs/briefs/a4-agents-readme.md`](docs/briefs/a4-agents-readme.md) (`ddd7315`, do trợ lý soạn), rồi dựng bản nháp tự đánh giá PA#6 theo mẫu của thầy (A5 không có brief riêng).

Kept: `AGENTS.md` (`be99fa4`) có contract PA#5, PA#6, model, cổng, luật nghiệp vụ, quy trình brief và `test-guard`, cùng ba luật rút từ lỗi thật của PA#6. `README.md` (`b0de17e`) viết lại cho cả hệ thống. Bản nháp [`docs/pa6/self-assessment.md`](docs/pa6/self-assessment.md), chỗ chưa có bằng chứng ghi `[TODO ai: việc gì]`.

Changed (trợ lý tự sửa khi làm, chưa có người review):
- Luật về khóa model ghi khóa không được có ở CI, trong khi job `eval` đọc khóa từ repository secret từ PA#4. Sửa cho đúng sự thật; không nới luật nào khác.
- Bản nháp đầu ghi brief B4 có nêu test không được sửa, và dẫn nhầm lượt CI đỏ của PR #26. Mở brief và log CI ra đối chiếu thì thấy sai; đã sửa cả hai.
- Dòng Rejected của mục A1 còn ghi "chờ duyệt" dù PR #57 đã được duyệt; cập nhật.

Rejected (trợ lý cân nhắc rồi bỏ): tự điền tỉ lệ đóng góp, điểm F1–F11 và tổng điểm. Cả nhóm phải chốt sau buổi tập demo.

Verified: mọi đường dẫn và mã commit trong ba file đều tồn tại. Làm theo README trên bản clone mới với database riêng: cài đặt, migrate, tạo tài khoản, build, API và worker đều chạy; bước `docker compose up` bỏ qua vì cổng 5432 đang có Postgres. Xuất thử PDF, các bảng còn nguyên.

## 2027-01-02 — N2: C1, nâng cấp AST hard rules chống bắt oan cục bộ, cấm header/từ khóa và alias namespace

Tool: Antigravity (Google Gemini).
Asked for: nâng cấp `checker/src/hard-rules.ts` theo brief [`docs/briefs/c1-hard-rules.md`](docs/briefs/c1-hard-rules.md) (`d6eea69`) để giảm bắt oan khi sinh viên khai báo biến/lambda hoặc tham số cục bộ trùng tên trong phạm vi `using namespace std`, đồng thời bổ sung bắt từ khóa (`new`, `delete`, `switch`), cấm nạp header (`<algorithm>`) và alias namespace nhiều cấp (`namespace rg = std::ranges`).

Kept: `checker/src/hard-rules.ts` và file test mới `checker/tests/hard-rules-pa6.spec.ts` (`68e3a52`). Tách hàm `getQualifiedParts` làm phẳng chuỗi `qualified_identifier` lồng nhau, `resolveNamespace` mở rộng alias nhiều cấp có chặn vòng lặp, `checkIncludeNode` kiểm tra `preproc_include` và `isLocallyShadowed` kiểm tra khai báo/tham số cục bộ trước vị trí gọi.

Changed (trợ lý tự kiểm khi làm, chưa có người review):
- Giữ kiểm tra `qualified_identifier` ở node ngoài cùng (`node.parent?.type === 'qualified_identifier'` trả `null`) để `std::ranges::sort` không bị khớp trùng hoặc mất phần scope `std::ranges`.
- Giữ việc bắt `std::sort` trên dòng khởi tạo con trỏ hàm (`void (*sort)(...) = std::sort<int*>`) dù dòng gọi phía sau bị che cục bộ, tránh lọt ca lách luật bằng con trỏ hàm.

Rejected: sửa các file test cũ trong `checker/tests/hard-rules.spec.ts` hoặc mở rộng `isLocallyShadowed` sang khai báo toàn cục tùy ý vì có thể gây bắt sót; toàn bộ ca mới được đặt trong file `hard-rules-pa6.spec.ts`.

Verified (máy local): `MODEL_OFF=1 npm test -w @leetkob/checker` 20/20 file (109/109 tests, thêm 9 test mới), `format:check`, `lint`, `typecheck` của `@leetkob/checker` và `node scripts/test-guard.mjs origin/feat/pa6-n0` đều đạt. Chưa chạy CI và chưa chạy lại `eval` với model thật.

## 2027-01-02 — N2: C4, retry ngắn có giới hạn và nhận biết timeout khi gọi model (`FU-4`)

Tool: Antigravity (Google Gemini).
Asked for: hoàn tất hạng mục `FU-4` của post-mortem `2026-12-22` theo brief [`docs/briefs/c4-model-retry.md`](docs/briefs/c4-model-retry.md) (`b5ad6ce`): bổ sung retry ngắn có jitter và hủy chờ ngay khi `AbortSignal` nổ cho các lỗi HTTP tạm thời (`429`, `502`, `503`, `504`) trong `OpenAiCompatJudge` và `GeminiJudge`, bật mặc định retry ngắn ở `worker/src/config.ts`.

Kept: `checker/src/openai-compat-judge.ts`, `checker/src/gemini-judge.ts`, `worker/src/config.ts`, cập nhật `FU-4` sang `Done` trong `docs/postmortem/2026-12-22-load-test-queue-saturation.md`, kèm 2 file test mới `checker/tests/model-retry.spec.ts` và `worker/tests/config-retry.spec.ts` (`430e99c`).

Changed (trợ lý tự kiểm khi làm, chưa có người review):
- Giữ mặc định constructor `opts.maxRetries ?? 0` khi khởi tạo trực tiếp `GeminiJudge` / `OpenAiCompatJudge`, chỉ bật `maxRetries = 2, retryDelayMs = 500, maxRetryDelayMs = 4000` ở `worker/src/config.ts` để giữ nguyên hành vi kỳ vọng của `gemini-judge-logging.spec.ts` (không sửa test cũ).
- Sửa lỗi strict null check `opts.checkOptions?.judge` trong `worker/tests/config-retry.spec.ts` và chạy `prisma:generate` + `build:libs` để khớp schema PA#6 trước khi typecheck worker.

Rejected: retry trên mã lỗi phía client như `400`, `401`, `422` (vì không phải lỗi tạm thời, thử lại vô ích và chậm hàng đợi) hoặc chờ `setTimeout` không gắn `AbortSignal` (sẽ kéo dài vượt `timeoutMs`).

Verified (máy local): `MODEL_OFF=1 npm test -w @leetkob/checker` 21/21 file (114/114 tests, thêm 5 test mới), `worker/tests/config.spec.ts` + `config-retry.spec.ts` 15/15 tests, `format:check`, `lint`, `typecheck` của `@leetkob/checker` và `@leetkob/worker`, và `node scripts/test-guard.mjs origin/feat/pa6-n0` đều đạt. Chưa chạy integration tests cần Docker/Postgres và chưa chạy CI.

## 2027-01-02 — N2: C2, quản lý lớp học và thành viên (`FAQ-01`)

Tool: Antigravity (Google Gemini).
Asked for: triển khai 5 endpoint quản lý lớp học và thành viên ở `backend/` cùng màn hình `ClassesPage` ở `frontend/` theo brief [`docs/briefs/c2-classes-members.md`](docs/briefs/c2-classes-members.md) (`0e8cf23`) và `docs/contract/pa6-interfaces.md` mục 1–2.

Kept: backend API + 3 mã lỗi RFC 9457 (`CLASS_CODE_EXISTS`, `USER_NOT_FOUND`, `USER_ROLE_MISMATCH`) + file test contract mới `backend/tests/contract/classes.contract.spec.ts` (`e19259b`); frontend client (`types.ts`, `http.ts`, `mock.ts`, `problem.ts`), `AuthContext.refreshMe()`, trang `ClassesPage.tsx` và file test mới `frontend/src/api/classes.test.ts` (`565fa6a`).

Changed (trợ lý tự kiểm khi làm, chưa có người review):
- Sửa chữ ký gọi `expectProblem` trong `backend/tests/contract/classes.contract.spec.ts` sang đúng 5 tham số theo `backend/tests/helpers/problem.ts` sau khi `tsc --noEmit` báo lỗi.
- Sửa test mock trong `frontend/src/api/classes.test.ts` dùng `MOCK_PASSWORD` thay vì `'admin'` và bổ sung 4 slug lỗi lớp/tài khoản vào bảng `slug` của `frontend/src/api/mock.ts` sau lần chạy `vitest` đầu tiên bị đỏ.

Rejected: thêm API xóa sinh viên khỏi lớp hay sinh mã mời lớp học (trái phạm vi `pa6-interfaces.md` mục 2); sửa các file test contract/mock cũ (toàn bộ test mới đặt ở file mới để `test-guard` xanh).

Verified (máy local): root `npm run format:check`, `npm run lint`, `npm run typecheck` (đủ 5 workspace); frontend `lint` (0 errors), `typecheck`, `vitest run` 12/12 file (85/85 tests), `vite build`; `node scripts/check-eval-data.mjs` và `node scripts/test-guard.mjs origin/feat/pa6-n0` đều đạt. Chưa chạy `backend/tests/contract/classes.contract.spec.ts` trên Postgres test DB local (sẽ chạy trên GitHub Actions CI khi mở PR).

## 2027-01-02 — N2: C3, tự viết và gán nhãn tay bộ ca kiểm thử mới (`eval/own-cases/`)

Tool: none.
Asked for: không dùng trợ lý AI. Tự viết 2 bài giải C++ mới (`custom-insertion/s10.cpp` — bẫy lambda cục bộ trùng tên `sort` trong phạm vi `using namespace std`, và `custom-insertion/s11.cpp` — vi phạm ngữ nghĩa cài đặt selection sort thay vì insertion sort) và tự gán 4 nhãn tương ứng ở cuối `eval/own-cases/labels.jsonl` (`4a95d05`).

Kept: toàn bộ 2 file `.cpp`, 4 dòng nhãn mới trong `eval/own-cases/labels.jsonl` và 2 dòng mô tả trong `eval/own-cases/README.md` (`4a95d05`).

Changed: không sửa bất kỳ dòng nhãn cũ nào (chỉ nối thêm 4 dòng ở cuối file) để giữ nguyên tập nhãn gốc và để `test-guard` xanh.

Rejected: dùng LLM sinh bài mẫu hoặc gán nhãn cho `eval/own-cases/labels.jsonl`. Lý do: nhãn đánh giá là thước đo độc lập để chấm chính trợ lý AI và bộ kiểm tra; nếu để trợ lý tự viết đáp án thì phép đo không còn khách quan (`W4.3`).

Verified (máy local): kiểm tra cú pháp JSONL (28/28 dòng hợp lệ), chạy CLI `MODEL_OFF=1 node checker/dist/cli.js eval/own-cases` ra đủ 28 predictions (`s10` và `s11` đều `C1 = pass`, `C2 = unsure` chờ model thật ở CI `eval`), `node scripts/check-eval-data.mjs` và `node scripts/test-guard.mjs origin/feat/pa6-n0` đều đạt.
