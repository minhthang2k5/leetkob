# Post-Mortem `PM-2026-12-22-01` — Queue Saturation & SLO Breach Under 80-Submission Burst (`WORKER_CONCURRENCY=1`)

- **Date:** 2026-12-22 (`05:21:45Z`–`05:38:56Z` UTC / `12:21`–`12:38 +07:00`)
- **Author:** Trần Vũ Quang (`23120346`, N2) — with production load-test & Grafana evidence from Võ Hữu Thắng (`23120355`, N1)
- **Severity:** SEV-2 (SLO breach on submission queue-wait time; `0` data loss, `0` HTTP 5xx, `0` wrongful deductions)
- **Service:** LeeTKOB production (`https://ctt5.japaneast.cloudapp.azure.com`, Azure `Standard B2ls v2` — 2 vCPU / 4 GiB RAM)
- **Status:** Mitigated & verified in production (`Run 2` pass; P1/P2 follow-ups tracked below)
- **Related Commits & PRs:** Baseline [PR #42 (`5b117c7`)](https://github.com/minhthang2k5/leetkob/pull/42) → Fix [PR #43 (`94f3678` / `c90d6b5`)](https://github.com/minhthang2k5/leetkob/pull/43) → Verification report [PR #44 (`fd7683e` / `c722b05`)](https://github.com/minhthang2k5/leetkob/pull/44)

---

## 1. Summary

During the PA#5 baseline 80-student load test (`run1-c1`, 80 distinct students submitting over a 10-second burst window on `https://ctt5.japaneast.cloudapp.azure.com`), the production `worker` ran with its default serial setting `WORKER_CONCURRENCY=1` in [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml). All 80 submissions were accepted cleanly by the API (`10.196 s`, `0` 5xx, `0` duplicates), but the single worker slot could only drain ~`12.6 jobs/min`, pushing the oldest `QUEUED` job age (`leetkob_queue_oldest_age_seconds`) to **`5.76 minutes`** — breaching our **`60 s` queue-wait SLO** by **5.76×** (E2E `p95 = 348.42 s`, total queue drain `378.83 s`).

Raising default `WORKER_CONCURRENCY` from `1` to `2` in [PR #43 (`94f3678`)](https://github.com/minhthang2k5/leetkob/pull/43) overlapped Docker sandbox CPU work with Gemini HTTP I/O across both vCPUs, cutting queue drain time by **56.7%** (`378.83 s` → `164.15 s`), E2E `p95` by **57.3%** (`348.42 s` → `148.70 s`), and peak queue age by **60.8%** (`5.76 mins` → `2.26 mins`) in Run 2 (`run2-c2`). Run 2 also surfaced the next bottleneck upstream: Gemini rate-limiting caused `42/80` transient `API_ERROR` responses, all safely degraded to `UNSURE` by Guardrail 2 with **0 failed submissions** and **0 wrongful deductions**.

---

## 2. Impact

- **Affected lab & students:** All **80 submissions** of lab `48214aa9-e1d5-4aa8-88bb-befa25119efb` (`load.sv.01`..`load.sv.80`) experienced elevated wait times (`p50 = 186.17 s`, `p95 = 348.42 s`, `max = 367.66 s`), breaching the `60 s` queue-wait SLO for ~5 minutes (`peak oldest QUEUED age = 5.76 mins`).
- **Correctness & data integrity:** **0 lost submissions, 0 duplicates, 0 HTTP 5xx errors, 0 wrong marks, and 0 wrongful deductions** across both Run 1 and Run 2 (`80/80 JUDGED/ACCEPTED` in both runs).
- **TA review workload:** In Run 1, `7/80` (`8.8%`) semantic verdicts degraded to `UNSURE` due to transient Gemini errors; after doubling worker concurrency in Run 2, upstream Gemini throttling pushed `UNSURE` to `42/80` (`52.5%`), increasing TA manual review effort without risking unfair deductions.
- **Model spend:** `$0.042571` in Run 1 (`1.42%` of the `$3.00` lab cap) and `$0.022754` in Run 2 (`0.76%` of cap).

| Metric | Run 1 (`WORKER_CONCURRENCY=1`) | Run 2 (`WORKER_CONCURRENCY=2`) | Delta |
| --- | --- | --- | --- |
| Queue Drain Time | `378.829 s` (6m 19s) | `164.151 s` (2m 44s) | **-56.7%** |
| E2E Latency `p50` / `p95` / `max` | `186.17 s` / `348.42 s` / `367.66 s` | `90.03 s` / `148.70 s` / `151.83 s` | **-51.6%** / **-57.3%** / **-58.7%** |
| Peak Oldest `QUEUED` Age (Grafana Panel 3) | `5.76 mins` | `2.26 mins` | **-60.8%** |
| Submissions Accepted / Failed / Duplicates | `80/80`, `0` failed, `0` dup | `80/80`, `0` failed, `0` dup | `0` failures |
| Gemini `API_ERROR` → `UNSURE` (Guardrail 2) | `7 / 80` (`8.8%`) | `42 / 80` (`52.5%`) | Upstream rate limit |
| Measured Lab Cost (`gemini-2.5-flash`) | `$0.042571` | `$0.022754` | `< 1.5%` of `$3.00` cap |

---

## 3. Timeline (UTC)

| Time (UTC) | Event | Evidence / Link |
| --- | --- | --- |
| `2026-12-22T04:34:39Z` | Pre-test SLO alert drill: `worker` paused, submission `d7d984f1-102b-46c1-bd48-2bf413351cbd` (`traceId: fb611444f5ae22b6e65eb3d1723d2cc3`) queued; Grafana alert `LeeTKOB SLO Breach — Submission Wait > 60s` fired and delivered email; `worker` restored at `04:44:49Z`, judged at `04:44:53Z`. | [`AI-LOG.md`](../../AI-LOG.md#L757-L760), [`deploy/observability/leetkob-dashboard.json`](../../deploy/observability/leetkob-dashboard.json) |
| `2026-12-22T04:47:26Z` | Production rollback drill on VM2 (`9ee53b4543a2` → `a6e11b00f465` → `9ee53b4543a2`) confirmed safe revert prior to load testing. | [`AI-LOG.md`](../../AI-LOG.md#L755-L756) |
| `2026-12-22T05:18:17Z` | [PR #42](https://github.com/minhthang2k5/leetkob/pull/42) merged (`5b117c7`) and deployed to VM2 with default `WORKER_CONCURRENCY=1`. | [`5b117c7`](https://github.com/minhthang2k5/leetkob/commit/5b117c7aae12365c8f46ebf3dada1ccfc7f9c138) |
| `2026-12-22T05:21:45Z` | **Run 1 (`run1-c1`) starts:** 80 students (`load.sv.01..80`) submit to lab `48214aa9-e1d5-4aa8-88bb-befa25119efb` over `10.196 s` (`80/80` HTTP 202, `0` 5xx, API `p95 = 245 ms`). | [`load/RESULT.md` §3](../../load/RESULT.md#L56-L115), [`run1-dashboard-top.png`](../../load/screenshots/run1-dashboard-top.png) |
| `2026-12-22T05:22:46Z` | **Mid-drain VM2 snapshot & SLO breach:** `leetkob_queue_oldest_age_seconds` crosses `60 s`. Host shows `load avg 0.90` on 2 vCPU (`~1.1 vCPU` idle), `1138 / 3855 MiB` RAM (`2716 MiB` free), `backend` 1.00% CPU, `postgres` 0.02% CPU, `worker` 13.18% CPU → **bottleneck isolated to serial `WORKER_CONCURRENCY=1`**. | [`load/RESULT.md` §3–4](../../load/RESULT.md#L59-L63) |
| `2026-12-22T05:28:12Z` | **Run 1 finishes:** `80/80 JUDGED/ACCEPTED`, `queueDrainSec = 378.829 s`, E2E `p50 = 186.17 s`, `p95 = 348.42 s`, peak oldest `QUEUED` age `5.76 mins` (5.76× SLO), `7/80` Gemini `API_ERROR` → `UNSURE`, spend `$0.042571`. | [`load/RESULT.md` §3](../../load/RESULT.md#L64-L115), [`run1-dashboard-top.png`](../../load/screenshots/run1-dashboard-top.png), [`run1-dashboard-bottom.png`](../../load/screenshots/run1-dashboard-bottom.png) |
| `2026-12-22T05:28:53Z` | **Fix authored:** commit [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de) raises default `WORKER_CONCURRENCY` from `1` to `2` in `deploy/compose.prod.yaml`. | [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de) |
| `2026-12-22T05:33:46Z` | [PR #43](https://github.com/minhthang2k5/leetkob/pull/43) merged at [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5194dcabf5d32610a01c840e1fe4ec72b5) after 8/8 required CI checks pass; deployed and activated on VM2 (`WORKER_CONCURRENCY=2`) at **`05:35:52Z`**. | [PR #43](https://github.com/minhthang2k5/leetkob/pull/43), [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5194dcabf5d32610a01c840e1fe4ec72b5) |
| `2026-12-22T05:36:03Z` | **Run 2 (`run2-c2`) starts** on `c90d6b5` (lab `085b1499-48fe-4ecf-9e3e-08bc98b7844a`) to verify the fix (`80/80` HTTP 202 in `10.194 s`). | [`load/RESULT.md` §5](../../load/RESULT.md#L137-L195) |
| `2026-12-22T05:37:06Z` | Mid-drain VM2 snapshot: `load avg 1.50` on 2 vCPU (~75% utilization), `1215 / 3855 MiB` RAM (`2640 MiB` free). | [`load/RESULT.md` §5](../../load/RESULT.md#L140-L143) |
| `2026-12-22T05:38:56Z` | **Run 2 finishes:** `80/80 JUDGED/ACCEPTED`, `queueDrainSec = 164.151 s` (**-56.7%**), E2E `p50 = 90.03 s` (**-51.6%**), `p95 = 148.70 s` (**-57.3%**), peak queue age `2.26 mins` (**-60.8%**). Secondary bottleneck observed: `42/80` Gemini rate-limit `API_ERROR` → `UNSURE` (`0` failed, `0` wrongful deductions), spend `$0.022754`. | [`load/RESULT.md` §5](../../load/RESULT.md#L145-L203), [`run2-dashboard-top.png`](../../load/screenshots/run2-dashboard-top.png), [`run2-dashboard-bottom.png`](../../load/screenshots/run2-dashboard-bottom.png) |
| `2026-12-22T05:52:04Z` | [PR #44](https://github.com/minhthang2k5/leetkob/pull/44) merged (`c722b05`, content commit `fd7683e`), publishing `load/RESULT.md`, 4 Grafana screenshots, and real production model cost in `AI-LOG.md`. | [PR #44](https://github.com/minhthang2k5/leetkob/pull/44), [`c722b05`](https://github.com/minhthang2k5/leetkob/commit/c722b05e0d5961879e79199ac0bd064c73ab7e21) |

---

## 4. Detection

- **Immediate detection during Run 1:** Observed simultaneously via `load/src/load-test.mjs` stdout metrics (`queueDrainSec = 378.829 s`, `e2eLatencySec.p95 = 348.416 s`) and Grafana Cloud dashboard `leetkob-prod-overview` (Panel 2 `API Latency` stayed fast at `p95 <= 471 ms`, Panel 3 `Queue Depth & Oldest Waiting Job Age` showed `Oldest QUEUED Age` climbing past `60 s` to `5.76 mins`, and Panel 4 `Submission Latency` tracked E2E delay while `Sandbox judge duration p95` stayed flat at `4.75 s`).
- **SLO Alert coverage (Criterion 3):** Our production alert rule **`LeeTKOB SLO Breach — Submission Wait > 60s`** (`max(leetkob_queue_oldest_age_seconds) > 60` for `Pending period: 1m`, verified live with real email delivery at `04:34:39Z` the same day on submission `d7d984f1-102b-46c1-bd48-2bf413351cbd`) **directly catches this class of queue-saturation incident** whenever oldest-job wait stays above `60 s` for more than 1 minute.
- **Detection gap identified:** While queue-wait SLO alerting worked as designed, we currently have **no alert rule** for elevated upstream model error / `UNSURE` rates (`42/80` = `52.5%` in Run 2). That gap is addressed in Follow-up `FU-3`.

---

## 5. Root Cause

### Primary Root Cause — Serial Default Worker Configuration (`WORKER_CONCURRENCY=1`)
1. Each accepted submission executes a sequential pipeline of **Docker sandbox compile + run (~`2–3 s`, CPU-bound)** followed by a **Gemini REST API call (~`2–3 s`, network I/O-bound)** — averaging **`4.74 s` per submission**.
2. Although parallel worker claiming (`FOR UPDATE SKIP LOCKED`) and serialized per-lab cost-cap reservations (`reserveSpend()`) were already implemented in `B4`, [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml) still defaulted to `WORKER_CONCURRENCY: ${WORKER_CONCURRENCY:-1}`, and VM2's `.env.worker` did not override it.
3. With only 1 active worker slot on a 2-vCPU VM, ~50% of wall time was spent waiting on Gemini HTTP I/O while the second vCPU sat idle (`load avg 0.90`, `2716 MiB` free RAM). Under an 80-submission burst, linear queueing immediately pushed wait times to `5.76 mins`.
4. Unit and CI integration tests run with `MODEL_OFF=1` and 1–5 submissions, so single-slot queueing latency under realistic 80-student load was never triggered prior to `run1-c1`.

### Secondary Bottleneck Exposed in Run 2 — Upstream Gemini Rate-Limit Burst
Doubling worker concurrency to `2` raised outbound Gemini request rate from ~`12.6 req/min` to ~`29.2 req/min`, hitting transient HTTP 429/503 responses on `42/80` (`52.5%`) calls on the deployed API key tier. Because the worker constructs `GeminiJudge` with `maxRetries = 0` (to prevent long sleeps from stalling worker leases), every transient provider error fell back cleanly to `UNSURE` (`source: GUARDRAIL`), preserving grading safety (`0` failed jobs, `0` wrongful deductions) at the expense of higher TA review load.

---

## 6. Fix

- **Change:** [PR #43](https://github.com/minhthang2k5/leetkob/pull/43) (commit [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de), merged at [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5194dcabf5d32610a01c840e1fe4ec72b5)) raised default `WORKER_CONCURRENCY` from `1` to `2` in [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml).
- **Safety preserved:** All sandbox security minimums (`--network none`, `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, non-root user, `--pids-limit`, equal memory/swap, compile inside sandbox) remained enabled without exception; `FOR UPDATE SKIP LOCKED` and `reserveSpend()` prevented duplicate judging and cost-cap races.
- **Verification (Run 2, `c90d6b5`, lab `085b1499-48fe-4ecf-9e3e-08bc98b7844a`):**
  - Queue drain time dropped **56.7%** (`378.829 s` → `164.151 s`, 2.31× faster).
  - E2E `p50` dropped **51.6%** (`186.17 s` → `90.03 s`); `p95` dropped **57.3%** (`348.42 s` → `148.70 s`).
  - Peak oldest `QUEUED` age dropped **60.8%** (`5.76 mins` → `2.26 mins`); VM2 utilization rose cleanly to `load avg 1.50` / `2 vCPU` with `2640 MiB` RAM free.
- **Why not `WORKER_CONCURRENCY >= 3`:** Pushing concurrency beyond 2 on a 2-vCPU VM and the current Gemini tier would saturate parallel `g++` compiles and worsen upstream rate-limiting (`42/80` `API_ERROR` already observed at concurrency 2).

---

## 7. Follow-up

| ID | Action | Category | Owner | Status | Evidence / Verification |
| --- | --- | --- | --- | --- | --- |
| **FU-1** | Add staff-only `modelUsage` summary (`RV-12`), `queueDrainSec`, and `failedSubmitByStatus` to `GET /v1/labs/{labId}/review-queue` and `load/src/load-test.mjs` so load bottlenecks and model error rates are directly measurable. | Detection / Metrics | N1 (Hữu Thắng) | **Done** | [PR #42 (`5b117c7`)](https://github.com/minhthang2k5/leetkob/pull/42) |
| **FU-2** | Raise default `WORKER_CONCURRENCY` from `1` to `2` in `deploy/compose.prod.yaml`, verify with Run 2, and publish `load/RESULT.md` + 4 Grafana screenshots. | Mitigation / Verification | N1 (Hữu Thắng) | **Done** | [PR #43 (`94f3678` / `c90d6b5`)](https://github.com/minhthang2k5/leetkob/pull/43), [PR #44 (`c722b05`)](https://github.com/minhthang2k5/leetkob/pull/44) |
| **FU-3** | Add a Grafana alert rule (and PromQL panel threshold) firing when upstream model error / `UNSURE` ratio exceeds `25%` over 5 minutes (`sum(rate(leetkob_model_duration_count{status!="OK"}[5m])) / sum(rate(leetkob_model_duration_count[5m])) > 0.25`) so upstream Gemini throttling pages staff automatically. | **Detection (New Alert)** | N1 + N2 | **Open** (PA#6) | Verify via synthetic error burst firing alert in Grafana Cloud |
| **FU-4** | Add bounded, abort-aware short retry with jittered exponential backoff (1–2 retries, capped 2–5 s) in `checker/src/gemini-judge.ts` for transient HTTP 429/503s so brief bursts do not turn >50% of a lab into `UNSURE`. | Resilience / Code + Test | N2 (Quang) | **Open** (PA#6) | Offline unit test (`429 → 200` within timeout) + 80-student load test `< 10%` `UNSURE` |
| **FU-5** | Provision a higher-RPM Gemini billing tier (≥ 60 RPM) for classroom labs and add a post-deploy check in `deploy/UPDATE-VM2.md` verifying `WORKER_CONCURRENCY` matches VM vCPU count. | Capacity / Process | N2 + N1 | **Open** (PA#6) | Re-run 80-student burst with `modelErrorCalls < 5%` |
