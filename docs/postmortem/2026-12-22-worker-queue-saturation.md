# Post-Mortem `PM-2026-12-22-01` — Worker Queue Saturation & SLO Breach Under 80-Submission Burst

- **Date:** 2026-12-22 (05:21–05:39 UTC / 12:21–12:39 +07:00)
- **Author:** Trần Vũ Quang (`23120346`, N2) — with live telemetry & tuning evidence from Võ Hữu Thắng (`23120355`, N1)
- **Status:** Mitigated & verified in production (follow-up P1/P2 items tracked for PA#6)
- **Severity:** SEV-2 (SLO breach on submission wait time; 0 data loss, 0 HTTP 5xx, 0 wrongful deductions)
- **Affected Service:** LeeTKOB production (`https://ctt5.japaneast.cloudapp.azure.com`) — `worker` & upstream Gemini model pipeline
- **Commits:** Baseline [`5b117c7`](https://github.com/minhthang2k5/leetkob/commit/5b117c7) (PR #42) → Fix [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f3678) (PR #43, merged at [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5)) → Verification report [`fd7683e`](https://github.com/minhthang2k5/leetkob/commit/fd7683e) (PR #44)

---

## 1. Summary

During the PA#5 baseline 80-student burst load test (`run1-c1`, 80 distinct students submitting within a 10-second window on Azure VM2 `Standard B2ls v2`, 2 vCPU / 4 GiB RAM), the production `worker` ran with its default serial configuration `WORKER_CONCURRENCY=1` in [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml). Although the API accepted all 80 submissions in `10.196 s` with `0` HTTP 5xx errors and `0` duplicates, the single-slot worker could only drain ~`12.6 jobs/min`, causing the queue's oldest `QUEUED` job age (`leetkob_queue_oldest_age_seconds`) to peak at **`5.76 minutes`** — breaching our **`60 s` queue-wait SLO** (`LeeTKOB SLO Breach — Submission Wait > 60s`) by **5.76×**, with end-to-end `p95` latency reaching **`348.42 s`** and total queue drain taking **`378.83 s` (6m 19s)**.

Host metrics on VM2 showed substantial unused capacity (`load average 0.90` on 2 vCPU, `2716 MiB` free RAM). Raising `WORKER_CONCURRENCY` from `1` to `2` in [PR #43 (`94f3678`)](https://github.com/minhthang2k5/leetkob/pull/43) overlapped Docker sandbox compilation/execution with Gemini HTTP I/O across both vCPUs, cutting queue drain time by **56.7%** (`378.83 s` → `164.15 s`), E2E `p95` by **57.3%** (`348.42 s` → `148.70 s`), and peak oldest-job age by **60.8%** (`5.76 mins` → `2.26 mins`) in Run 2 (`run2-c2`).

Run 2 simultaneously surfaced a **secondary upstream bottleneck**: at ~`29 req/min` across 2 concurrent workers, Gemini (`gemini-2.5-flash`) returned transient API errors on `42/80` calls (`52.5%`, up from `7/80` or `8.8%` in Run 1). Guardrail 2 contained every error cleanly by degrading those constraints to `UNSURE` (`source: GUARDRAIL`) for mandatory TA review — resulting in **0 failed submissions**, **0 timeouts**, and **0 wrongful deductions**, while identifying upstream rate-limit resilience as our top P1 follow-up.

---

## 2. Impact

| Dimension | Run 1 (`WORKER_CONCURRENCY=1`) | Run 2 (`WORKER_CONCURRENCY=2`) | Impact Assessment |
| --- | --- | --- | --- |
| **Student submissions lost / duplicated** | `0` lost, `0` duplicates (`80/80 ACCEPTED`) | `0` lost, `0` duplicates (`80/80 ACCEPTED`) | No data loss; `Idempotency-Key` & API held cleanly (`p95 < 300 ms`, `0` 5xx). |
| **Student wait time (E2E submit → `JUDGED`)** | `p50 = 186.17 s`, `p95 = 348.42 s`, `max = 367.66 s` | `p50 = 90.03 s`, `p95 = 148.70 s`, `max = 151.83 s` | Run 1 delayed feedback over 6 minutes; Run 2 cut wait time more than in half. |
| **Queue-wait SLO (`oldest_age <= 60 s`)** | **Breached** — peaked at `5.76 mins` (~5 min in breach) | **Breached briefly during burst** — peaked at `2.26 mins` (-60.8%) | Both runs completed well inside the 15-minute lab load-test target (`6m19s` and `2m44s`). |
| **TA review queue load (`UNSURE` verdicts)** | `7 / 80` (`8.8%`) | `42 / 80` (`52.5%`) | Upstream Gemini throttling in Run 2 shifted review effort onto TAs, with **0 wrongful deductions**. |
| **Model spend vs `$3.00` lab cap** | `$0.042571` (`1.42%` of cap) | `$0.022754` (`0.76%` of cap) | Well within budget; `reserveSpend()` prevented any cap overrun. |

---

## 3. Timeline (All Times UTC; +07:00 in Parentheses)

| Time (UTC) | Event | Evidence / Link |
| --- | --- | --- |
| `04:34:39Z` *(11:34)* | Pre-test SLO alert verification: worker intentionally stopped, submission `d7d984f1-102b-46c1-bd48-2bf413351cbd` (`traceId: fb611444f5ae22b6e65eb3d1723d2cc3`) queued; Grafana alert `LeeTKOB SLO Breach — Submission Wait > 60s` fired and delivered real email; worker restored `04:44:49Z`, judged `04:44:53Z`. | [`AI-LOG.md`](../../AI-LOG.md#L757-L760), [`deploy/observability/leetkob-dashboard.json`](../../deploy/observability/leetkob-dashboard.json) |
| `04:47:26Z` *(11:47)* | Rollback drill executed on VM2 (`9ee53b4543a2` → `a6e11b00f465` → `9ee53b4543a2`), confirming safe revert path before load testing. | [`AI-LOG.md`](../../AI-LOG.md#L755-L756) |
| `05:21:45Z` *(12:21)* | **Run 1 (`run1-c1`) starts** on release [`5b117c7`](https://github.com/minhthang2k5/leetkob/commit/5b117c7) (`WORKER_CONCURRENCY=1`), lab `48214aa9-e1d5-4aa8-88bb-befa25119efb`. 80 students begin submitting over 10 s. | [`load/RESULT.md` §3](../../load/RESULT.md#L56-L115) |
| `05:21:55Z` *(12:21)* | All `80/80` submissions accepted (`submitWindowSec = 10.196 s`, `p95 = 245 ms`, `0` 5xx, `0` 429 retries). Queue depth spikes to `80` on Grafana Panel 2. | [`run1-dashboard-top.png`](../../load/screenshots/run1-dashboard-top.png) |
| `05:22:46Z` *(12:22)* | **SLO breach detected & host inspected:** `leetkob_queue_oldest_age_seconds` exceeds `60 s`. VM2 snapshot shows `load average: 0.90` on 2 vCPU (`~1.1 vCPU` idle) and `2716 MiB` free RAM; `backend` 1.00% CPU, `postgres` 0.02% CPU, `worker` 13.18% CPU. | [`load/RESULT.md` §3–4](../../load/RESULT.md#L59-L63) |
| `05:27:30Z` *(12:27)* | Queue oldest-job age peaks at **`5.76 mins`** on Grafana Panel 3; 7 of 80 Gemini calls return transient errors (`UNSURE` via Guardrail 2). | [`run1-dashboard-top.png`](../../load/screenshots/run1-dashboard-top.png), [`run1-dashboard-bottom.png`](../../load/screenshots/run1-dashboard-bottom.png) |
| `05:28:12Z` *(12:28)* | **Run 1 finishes:** `80/80 JUDGED/ACCEPTED`, `queueDrainSec = 378.829 s`, E2E `p50 = 186.17 s`, `p95 = 348.42 s`, spend `$0.042571`. Bottleneck confirmed as serial worker (`WORKER_CONCURRENCY=1`). | [`load/RESULT.md` §2–3](../../load/RESULT.md#L29-L115) |
| `05:28:53Z` *(12:28)* | **Mitigation authored:** PR #43 ([`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f3678)) raises default `WORKER_CONCURRENCY` from `1` to `2` in `deploy/compose.prod.yaml`. | [PR #43](https://github.com/minhthang2k5/leetkob/pull/43), [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f3678) |
| `05:35:00Z` *(12:35)* | PR #43 merged at [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5) (CI 8/8 green) and deployed to VM2; `/version` & `/health` verified. | [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5) |
| `05:36:03Z` *(12:36)* | **Run 2 (`run2-c2`) starts** on [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5) (`WORKER_CONCURRENCY=2`), lab `085b1499-48fe-4ecf-9e3e-08bc98b7844a`. All `80/80` accepted in `10.194 s`. | [`load/RESULT.md` §5](../../load/RESULT.md#L137-L195) |
| `05:37:06Z` *(12:37)* | Mid-drain VM2 snapshot: `load average: 1.50` on 2 vCPU (~75% utilization), `2640 MiB` free RAM; peak queue age drops to **`2.26 mins`** (-60.8%). | [`load/RESULT.md` §5](../../load/RESULT.md#L140-L143), [`run2-dashboard-top.png`](../../load/screenshots/run2-dashboard-top.png) |
| `05:38:56Z` *(12:38)* | **Run 2 finishes:** `80/80 JUDGED/ACCEPTED`, `queueDrainSec = 164.151 s` (**-56.7%**), E2E `p95 = 148.70 s` (**-57.3%**), spend `$0.022754`. Secondary bottleneck observed: `42/80` Gemini calls hit transient upstream errors (`UNSURE`, 0 failures, 0 wrongful deductions). | [`load/RESULT.md` §5](../../load/RESULT.md#L145-L203), [`run2-dashboard-bottom.png`](../../load/screenshots/run2-dashboard-bottom.png) |
| `05:47:35Z` *(12:47)* | Verification report, 4 Grafana screenshots, and real production model cost merged in PR #44 ([`fd7683e`](https://github.com/minhthang2k5/leetkob/commit/fd7683e)). | [PR #44](https://github.com/minhthang2k5/leetkob/pull/44), [`load/RESULT.md`](../../load/RESULT.md) |

---

## 4. Root Cause Analysis

### 4.1 Primary Root Cause — Serial Default Worker Configuration (`WORKER_CONCURRENCY=1`)

1. **Why did 80 submissions take `378.8 s` to drain and breach the `60 s` queue-wait SLO?**
   Each accepted submission required ~`4.74 s` end-to-end (`~2–3 s` for `g++` compilation and test execution inside Docker + `~2–3 s` for the Gemini REST round-trip), and all 80 jobs ran strictly sequentially.
2. **Why did they run sequentially even though parallel judging (`B4`) was already implemented?**
   [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml) still defaulted to `WORKER_CONCURRENCY: ${WORKER_CONCURRENCY:-1}`, and `.env.worker` on VM2 did not override it.
3. **Why did `WORKER_CONCURRENCY=1` waste hardware?**
   During the Gemini HTTP round-trip (~50% of each job's wall time), the worker thread waited on network I/O while both vCPUs sat idle (`load average 0.90` on 2 vCPU, `2716 MiB` free RAM).
4. **Why wasn't this caught before production load testing?**
   Unit and CI integration tests run with `MODEL_OFF=1` and small fixtures (1–5 submissions), so single-slot queueing latency under an 80-submission burst never manifested until live load test `run1-c1`.

### 4.2 Secondary Bottleneck Uncovered — Upstream Gemini Rate-Limit Burst

When `WORKER_CONCURRENCY=2` cut drain time to `164.15 s`, outbound Gemini call rate rose from ~`12.6 req/min` to ~`29.2 req/min`. On the deployed API key tier, burst requests triggered transient HTTP 429/503 responses on `42/80` calls (`52.5%`). Because `GeminiJudge` in the worker uses `maxRetries = 0` (avoiding long sleeps that would stall worker leases), every transient error degraded cleanly to `UNSURE` via Guardrail 2 — keeping student results safe (0 failures, 0 wrongful deductions) at the cost of higher TA review volume.

---

## 5. Detection & Resolution

- **How it was detected:**
  - **Grafana Cloud (`leetkob-prod-overview`):** Panel 2 (`Queue Depth = 80`), Panel 3 (`Oldest QUEUED Age = 5.76 mins > 60 s SLO`), Panel 6 (`Model Calls`), and Panel 7 (`Lab Spend` vs `leetkob.lab.cost_cap`).
  - **Load runner output (`load/src/load-test.mjs`):** Reported `queueDrainSec = 378.829 s`, `e2eLatencySec.p95 = 348.416 s`, and staff-only `modelUsage` breakdown from `GET /v1/labs/{labId}/review-queue`.
  - **VM2 host snapshot:** `uptime` (`load avg 0.90 / 2 vCPU`) and `docker stats` proved neither CPU, RAM, backend, nor PostgreSQL was saturated.
- **How it was resolved:**
  - Raised default `WORKER_CONCURRENCY` from `1` to `2` in [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml) via [PR #43 (`94f3678`)](https://github.com/minhthang2k5/leetkob/pull/43), keeping all sandbox security minimums untouched (`--network none`, `--read-only`, `--cap-drop ALL`, non-root, `--pids-limit`, equal memory/swap) and relying on `FOR UPDATE SKIP LOCKED` + `reserveSpend()` to prevent duplicate judging and cost-cap races.
  - Verified in Run 2 (`c90d6b5`, lab `085b1499-48fe-4ecf-9e3e-08bc98b7844a`): queue drain dropped **56.7%** (`378.83 s` → `164.15 s`), E2E `p95` dropped **57.3%** (`348.42 s` → `148.70 s`), and peak queue age dropped **60.8%** (`5.76 mins` → `2.26 mins`).
  - Raising concurrency further (`>= 3`) was explicitly rejected on this 2-vCPU VM and API key tier because it would amplify upstream Gemini throttling without increasing valid model verdicts.

---

## 6. Lessons Learned (Blameless)

### What Went Well
- **Ingestion & idempotency were rock-solid:** `POST /v1/labs/{labId}/submissions` absorbed 80 concurrent submissions in `10.19 s` with `0` HTTP 5xx, `0` duplicates, and `p95 < 300 ms`.
- **Guardrails & cost-cap reservations protected students under upstream failure:** Even when 52.5% of Gemini calls failed transiently in Run 2, **0 submissions failed**, **0 wrongful deductions occurred**, and lab spend stayed under `$0.05` (`< 1.5%` of `$3.00` cap).
- **Observability eliminated guesswork:** Combining Grafana Panels 2–7 with VM2 `uptime`/`docker stats` isolated the serial-worker bottleneck within ~2 minutes and quantified the exact improvement in Run 2.

### What Could Be Improved
- **Production defaults lagged behind code capability:** `B4` shipped parallel worker support (`8fc66cf`), but `deploy/compose.prod.yaml` remained at `WORKER_CONCURRENCY=1` until Run 1 exposed it.
- **No short-backoff retry or pacing for transient Gemini 429/503s in the worker:** While `maxRetries = 0` protects worker latency, it turns brief upstream bursts into high `UNSURE` rates (`52.5%` in Run 2), increasing TA review effort.
- **No alert on high `UNSURE` / `model_error` ratio:** Our SLO alert catches queue wait (`oldest_age > 60 s`), but does not yet alert when upstream model errors exceed a threshold (e.g., `> 25%` over 5 minutes).

---

## 7. Action Items

| ID | Priority | Action | Owner | Target | Status / Verification |
| --- | --- | --- | --- | --- | --- |
| **AI-1** | P0 | Raise default `WORKER_CONCURRENCY` from `1` to `2` in `deploy/compose.prod.yaml` to match VM2's 2 vCPUs while keeping all sandbox security flags intact. | N1 (Hữu Thắng) | PA#5 | **DONE** — [PR #43 (`94f3678`)](https://github.com/minhthang2k5/leetkob/pull/43), verified in Run 2 (`-56.7%` drain time, `-57.3%` E2E p95). |
| **AI-2** | P1 | Add bounded, abort-aware short retry (1–2 retries, capped 2–5 s jittered backoff) or per-worker token-bucket pacing for Gemini HTTP 429/503 in `checker/`/`worker/` so transient bursts do not push `UNSURE` > 50%. | N2 (Quang) | PA#6 | **OPEN** — Verify with offline unit test (`429 → 200` within timeout) and re-run 80-student load test (`unsure < 10%`). |
| **AI-3** | P1 | Provision a higher-RPM Gemini billing tier (≥ 60 RPM) for live classroom labs before scaling concurrency beyond 2 or hosting back-to-back 80-student labs. | N2 + N1 | PA#6 | **OPEN** — Verify `modelErrorCalls < 5%` across an 80-student burst at `WORKER_CONCURRENCY=2`. |
| **AI-4** | P2 | Add a Grafana alert rule for elevated model error / `UNSURE` ratio (`> 25%` over 5 m using `leetkob_model_duration_count{status!="OK"}`) alongside the `oldest_age > 60 s` SLO alert. | N1 (Hữu Thắng) | PA#6 | **OPEN** — Trigger synthetic error burst and confirm alert transitions to `Firing`. |
| **AI-5** | P2 | Add a post-deploy smoke checklist item verifying `WORKER_CONCURRENCY` matches target VM vCPU count and running a 10-student mini-burst after release activation. | N1 + N0 | PA#6 | **OPEN** — Documented in `deploy/UPDATE-VM2.md` and executed on next release. |
