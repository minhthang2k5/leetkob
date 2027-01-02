# Post-Mortem `PM-2026-12-22-01` — Queue Saturation, SLO Breach & Upstream Gemini `HTTP 429` Surge Under 80-Submission Burst

- **Date:** 2026-12-22 (`05:21:45Z`–`05:38:56Z` UTC) → Full provider mitigation verified 2026-12-23 (`06:26:26Z`–`06:28:19Z` UTC)
- **Authors:** Trần Vũ Quang (`23120346`, N2) & Võ Hữu Thắng (`23120355`, N1)
- **Severity:** SEV-2 (SLO breach on submission queue-wait time and 52.5% upstream `HTTP 429` model error rate in Run 2; `0` data loss, `0` HTTP 5xx, `0` wrongful deductions)
- **Service:** LeeTKOB production (`https://ctt5.japaneast.cloudapp.azure.com`, Azure `Standard B2ls v2` — 2 vCPU / 4 GiB RAM)
- **Status:** Fully mitigated & verified in production (`Run 3`: `80/80` OK, `0` model errors, `0` `UNSURE`, `104.05 s` drain)
- **Related Commits & PRs:** Baseline [PR #42 (`5b117c7`)](https://github.com/minhthang2k5/leetkob/pull/42) → Concurrency fix [PR #43 (`94f3678` / `c90d6b5`)](https://github.com/minhthang2k5/leetkob/pull/43) → Run 1–2 report [PR #44 (`fd7683e` / `c722b05`)](https://github.com/minhthang2k5/leetkob/pull/44) → Provider migration [PR #47 (`4ce2830`)](https://github.com/minhthang2k5/leetkob/pull/47)

---

## 1. Summary

During the PA#5 baseline 80-student load test (`run1-c1`, 80 distinct students submitting over a 10-second burst window on `https://ctt5.japaneast.cloudapp.azure.com`), the production `worker` ran with its default serial setting `WORKER_CONCURRENCY=1` in [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml). All 80 submissions were accepted cleanly by the API (`10.196 s`, `0` 5xx, `0` duplicates), but the single worker slot could only drain ~`12.6 jobs/min`, pushing the oldest `QUEUED` job age (`leetkob_queue_oldest_age_seconds`) to **`5.76 minutes`** — breaching our **`60 s` queue-wait SLO** by **5.76×** (E2E `p95 = 348.42 s`, total queue drain `378.83 s`) and firing our Grafana SLO alert email at `05:25Z` (`A = 170.685 s`).

Raising default `WORKER_CONCURRENCY` from `1` to `2` in [PR #43 (`94f3678`)](https://github.com/minhthang2k5/leetkob/pull/43) cut queue drain time by **56.7%** (`378.83 s` → `164.15 s`), E2E `p95` by **57.3%** (`348.42 s` → `148.70 s`), and peak queue age by **60.8%** (`5.76 mins` → `2.26 mins`) in Run 2 (`run2-c2`). Concurrency explains a cut of 50% at most; the rest came from failed model calls that returned at once ([`load/RESULT.md` §5](../../load/RESULT.md#how-much-of-run-2-is-due-to-concurrency)). The run surfaced a secondary upstream bottleneck: **42/80 Gemini calls returned `HTTP 429`** (verified in Grafana Loki `msg=model.http_error provider=gemini status=429`), all safely degraded to `UNSURE` by Guardrail 2. Adding a dedicated high-error-rate Grafana alert (`FU-3`) and migrating production to the course FIT-AI OpenAI-compatible gateway (`Qwen-27B`, 4 concurrent requests, [PR #47](https://github.com/minhthang2k5/leetkob/pull/47)) eliminated the `429` errors in Run 3 (`run3-fitai`: **`80/80` model calls `OK`, `0` `UNSURE`, `104.05 s` drain, `p50 = 51.49 s`, `$0.022669`**).

---

## 2. Impact

- **Affected labs & students:**
  - **Run 1 (`48214aa9-e1d5-4aa8-88bb-befa25119efb`):** All **80 submissions** (`load.sv.01`..`load.sv.80`) experienced elevated wait times (`p50 = 186.17 s`, `p95 = 348.42 s`, `max = 367.66 s`), breaching the `60 s` queue-wait SLO for ~5 minutes (`peak oldest QUEUED age = 5.76 mins`); `7/80` (`8.8%`) Gemini calls hit `HTTP 429` → `UNSURE`.
  - **Run 2 (`085b1499-48fe-4ecf-9e3e-08bc98b7844a`):** Wait time dropped by more than half (`peak oldest QUEUED age = 2.26 mins`), but doubling outbound Gemini request rate triggered **`42/80` (`52.5%`) `HTTP 429` responses**, turning 42 semantic verdicts into `UNSURE` for manual TA review.
  - **Run 3 (`bdcae915-905b-4ebb-8020-94acb3a80426`):** After switching to FIT-AI `Qwen-27B`, all **80/80 submissions** drained in `104.05 s` with **`0` model errors and `0` `UNSURE`**.
- **Correctness & data integrity:** **0 lost submissions, 0 duplicates, 0 HTTP 5xx errors, 0 wrong marks, and 0 wrongful deductions** across all three runs (`240/240 JUDGED/ACCEPTED`).
- **Model spend:** `$0.042571` in Run 1 (`1.42%` of `$3.00` cap), `$0.022754` in Run 2 (`0.76%` of cap), and **`$0.022669`** in Run 3 (`0.76%` of cap, `$0.000283`/call for 80/80 OK).

| Metric | Run 1 (`Gemini`, `c=1`) | Run 2 (`Gemini`, `c=2`) | Run 3 (`FIT-AI Qwen-27B`, `c=2`) | Total Delta |
| --- | --- | --- | --- | --- |
| Queue Drain Time | `378.829 s` (6m 19s) | `164.151 s` (2m 44s) | **`104.052 s`** (1m 44s) | **-72.5%** |
| E2E Latency `p50` / `p95` / `max` | `186.17 s` / `348.42 s` / `367.66 s` | `90.03 s` / `148.70 s` / `151.83 s` | **`51.49 s` / `87.94 s` / `91.88 s`** | **-72.3% / -74.8% / -75.0%** |
| Peak Oldest `QUEUED` Age (Panel 3) | `5.76 mins` | `2.26 mins` | **`1.27 mins`** | **-78.0%** |
| Submissions Accepted / Failed / Dup | `80/80`, `0`, `0` | `80/80`, `0`, `0` | **`80/80`, `0`, `0`** | `0` failures |
| Model `HTTP 429` → `UNSURE` | `7 / 80` (`8.8%`) | `42 / 80` (`52.5%`) | **`0 / 80` (`0.0%`)** | **Eliminated** |
| Measured Lab Cost | `$0.042571` | `$0.022754` | **`$0.022669`** | **-46.8%** |

---

## 3. Timeline (UTC)

| Time (UTC) | Event | Evidence / Link |
| --- | --- | --- |
| `2026-12-22T04:34:39Z` | Pre-test SLO alert drill: `worker` paused, submission `d7d984f1-102b-46c1-bd48-2bf413351cbd` (`traceId: fb611444f5ae22b6e65eb3d1723d2cc3`) queued; Grafana alert `LeeTKOB SLO Breach — Submission Wait > 60s` fired email at `04:43Z` (`A = 178.326 s`, `C = 1`); `worker` restored at `04:44:49Z`, judged at `04:44:53Z`. | [`AI-LOG.md`](../../AI-LOG.md#L757-L761), [`deploy/observability/leetkob-dashboard.json`](../../deploy/observability/leetkob-dashboard.json) |
| `2026-12-22T04:47:26Z` | Production rollback drill on VM2 (`9ee53b4543a2` → `a6e11b00f465` → `9ee53b4543a2`) confirmed safe revert prior to load testing. | [`AI-LOG.md`](../../AI-LOG.md#L755-L757) |
| `2026-12-22T05:18:17Z` | [PR #42](https://github.com/minhthang2k5/leetkob/pull/42) merged (`5b117c7`, 9/9 CI jobs passed including `eval`) and deployed to VM2 with default `WORKER_CONCURRENCY=1`. | [`5b117c7`](https://github.com/minhthang2k5/leetkob/commit/5b117c7aae12365c8f46ebf3dada1ccfc7f9c138) |
| `2026-12-22T05:21:45Z` | **Run 1 (`run1-c1`) starts:** 80 students (`load.sv.01..80`) submit to lab `48214aa9-e1d5-4aa8-88bb-befa25119efb` over `10.196 s` (`80/80` HTTP 202, `0` 5xx, API `p95 = 245 ms`). | [`load/RESULT.md` §3](../../load/RESULT.md), [`run1-dashboard-top.png`](../../load/screenshots/run1-dashboard-top.png) |
| `2026-12-22T05:22:46Z` | **Mid-drain VM2 snapshot & SLO threshold crossed:** `leetkob_queue_oldest_age_seconds` crosses `60 s`. Host shows `load avg 0.90` on 2 vCPU (`~1.1 vCPU` idle), `1138 / 3855 MiB` RAM (`2716 MiB` free), `backend` 1.00% CPU, `postgres` 0.02% CPU, `worker` 13.18% CPU → **bottleneck isolated to serial `WORKER_CONCURRENCY=1`**. | [`load/RESULT.md` §3–4](../../load/RESULT.md) |
| `2026-12-22T05:25:00Z` | **SLO Alert fires live during Run 1:** Grafana Cloud sends email alert `LeeTKOB SLO Breach — Submission Wait > 60s` (`Firing`, `A = 170.685 s`, `C = 1`), ~`3m 15s` after burst start (~`2m` after crossing `60 s`, matching `Pending period: 1m`). | [`alert-email-run1-0525z.png`](./screenshots/alert-email-run1-0525z.png) (`12:25 +07:00`, `A = 170.685 s`) |
| `2026-12-22T05:28:12Z` | **Run 1 finishes:** `80/80 JUDGED/ACCEPTED`, `queueDrainSec = 378.829 s`, E2E `p50 = 186.17 s`, `p95 = 348.42 s`, peak oldest `QUEUED` age `5.76 mins` (5.76× SLO), `7/80` Gemini `HTTP 429` → `UNSURE`, spend `$0.042571`. | [`load/RESULT.md` §3](../../load/RESULT.md), [`run1-dashboard-bottom.png`](../../load/screenshots/run1-dashboard-bottom.png) |
| `2026-12-22T05:28:53Z` | **Fix 1 authored:** commit [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de) raises default `WORKER_CONCURRENCY` from `1` to `2` in `deploy/compose.prod.yaml`. | [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de) |
| `2026-12-22T05:33:46Z` | [PR #43](https://github.com/minhthang2k5/leetkob/pull/43) merged at [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5194dcabf5d32610a01c840e1fe4ec72b5) (8/9 non-eval CI jobs passed; `eval` job failed on `run 50981338418` due to transient Gemini error on `own-cases`); deployed and activated on VM2 (`WORKER_CONCURRENCY=2`) at **`05:35:52Z`**. | [PR #43](https://github.com/minhthang2k5/leetkob/pull/43), [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5194dcabf5d32610a01c840e1fe4ec72b5) |
| `2026-12-22T05:36:03Z` | **Run 2 (`run2-c2`) starts** on `c90d6b5` (lab `085b1499-48fe-4ecf-9e3e-08bc98b7844a`) (`80/80` HTTP 202 in `10.194 s`). Mid-drain VM2 snapshot (`05:37:06Z`): `load avg 1.50` on 2 vCPU, `2640 MiB` RAM free. | [`load/RESULT.md` §5](../../load/RESULT.md) |
| `2026-12-22T05:38:56Z` | **Run 2 finishes:** `80/80 JUDGED/ACCEPTED`, `queueDrainSec = 164.151 s` (**-56.7%**), E2E `p50 = 90.03 s`, `p95 = 148.70 s`, peak queue age `2.26 mins`. Grafana SLO alert fired email at `05:39Z` (`A = 135.751 s`, `C = 1`). Loki logs confirm **`42/80` Gemini `HTTP 429`** (`msg=model.http_error provider=gemini status=429`, avg `145 ms`, e.g. `traceId: a4e02ba6046d8bed862d044d080d0514`), all degraded to `UNSURE` (`0` failed, `0` wrongful deductions), spend `$0.022754`. | [`load/RESULT.md` §5](../../load/RESULT.md), [`run2-dashboard-top.png`](../../load/screenshots/run2-dashboard-top.png), [`alert-email-run2-0539z.png`](./screenshots/alert-email-run2-0539z.png), [`loki-run2-http-429.jpg`](../../load/screenshots/loki-run2-http-429.jpg) |
| `2026-12-23T03:06:00Z` | **Fix 2 merged & deployed:** [PR #47](https://github.com/minhthang2k5/leetkob/pull/47) (`4ce2830`, **9/9 CI jobs passed including `eval`**) adds OpenAI-compatible FIT-AI provider (`Qwen-27B`, strict `json_schema`); deployed on VM2 (`03:08:14Z`) and verified live (`fitai-smoke`, `2/2 OK`, `$0.0002834`/call). | [PR #47](https://github.com/minhthang2k5/leetkob/pull/47), [`4ce2830`](https://github.com/minhthang2k5/leetkob/commit/4ce2830b3c9736382f69053d44ff6baefb8b29f6) |
| `2026-12-23T03:45:00Z` | **Detection follow-up `FU-3` deployed:** created Grafana Cloud alert rule **`LeeTKOB High Model Error Rate (> 25%)`** using `leetkob_model_duration_seconds_count` (`> 0.25` over `15m`, Pending `1m`, Email contact point). | [`alert-fu3-config.png`](./screenshots/alert-fu3-config.png) (`Series 1: 0 Normal` preview verified) |
| `2026-12-23T06:26:26Z` | **Run 3 (`run3-fitai`) starts & finishes (`06:28:19Z`):** `80/80 JUDGED/ACCEPTED` in **`104.052 s`** (**-72.5%** vs Run 1), E2E `p50 = 51.49 s`, `p95 = 87.94 s`, peak queue age `1.27 mins`, **`80/80` `Qwen-27B` `OK`, `0` errors, `0` `UNSURE`**, spend `$0.022669`, VM2 `load avg 2.07` (2/2 vCPU). | [`load/RESULT.md` §6](../../load/RESULT.md), [`run3-dashboard-top.png`](../../load/screenshots/run3-dashboard-top.png), [`run3-dashboard-bottom.png`](../../load/screenshots/run3-dashboard-bottom.png) |

---

## 4. Detection

- **Immediate automated alert during Run 1 & Run 2:** Our Criterion 3 SLO alert rule **`LeeTKOB SLO Breach — Submission Wait > 60s`** (`max(leetkob_queue_oldest_age_seconds) > 60`, `Pending period: 1m`, Email contact point) **did fire live during both runs**:
  - **Run 1 (`05:21:45Z` start):** `oldest_age` crossed `60 s` at `~05:22:45Z`, and the alert emailed staff at **`2026-12-22T05:25Z`** (`12:25 +07:00`, **`A = 170.685 s`**, `C = 1`) — **`~3m 15s` after the burst began**.
  - **Run 2 (`05:36:03Z` start):** The alert emailed staff at **`2026-12-22T05:39Z`** (`12:39 +07:00`, **`A = 135.751 s`**, `C = 1`) — **`~3m` after the burst began** (matching Panel 3's `2.26 mins` peak).
- **Dashboard & runner visibility:** Simultaneously visible on `load/src/load-test.mjs` stdout and Grafana Cloud dashboard `leetkob-prod-overview` (Panel 2 `API Latency` stayed fast at `p95 <= 471 ms`, Panel 3 `Queue Depth & Oldest Waiting Job Age` showed `Oldest QUEUED Age` climbing past `60 s` to `5.76 mins`, and Panel 4 `Submission Latency` tracked E2E delay). The panel's `Sandbox judge duration p95` of `4.75 s` is **not evidence**: the histogram's first bucket was `0–5 s`, so any judge time read as `4.75 s`; queue depth was missing from Panel 3, most likely because of its metric name. Both were found on 2026-12-23 and fixed ([`load/RESULT.md` §1](../../load/RESULT.md)). The root cause below rests on the queue age, the host load and the script's timings, not on that number.
- **Detection gap identified & closed (`FU-3`):** While queue-wait SLO alerting worked as designed during Run 1 & Run 2, we initially had **no alert rule** for elevated upstream model error / `UNSURE` rates (`42/80` = `52.5%` `HTTP 429` in Run 2). That detection gap is now **closed** in Grafana Cloud via Follow-up `FU-3` (**`LeeTKOB High Model Error Rate (> 25%)`**).

![SLO Alert Email — Run 1 (05:25Z / 12:25 +07:00, A = 170.685 s)](./screenshots/alert-email-run1-0525z.png)

![SLO Alert Email — Run 2 (05:39Z / 12:39 +07:00, A = 135.751 s)](./screenshots/alert-email-run2-0539z.png)

![Grafana Alert FU-3 Configuration — High Model Error Rate (> 25%)](./screenshots/alert-fu3-config.png)

---

## 5. Root Cause

### Primary Root Cause — Serial Default Worker Configuration (`WORKER_CONCURRENCY=1`)
1. Each accepted submission executes a sequential pipeline of **Docker sandbox compile + run (~`2–3 s`, CPU-bound)** followed by a **model REST API call (~`2–4 s`, network I/O-bound)** — averaging **`4.74 s` per submission** in Run 1.
2. Although parallel worker claiming (`FOR UPDATE SKIP LOCKED`) and serialized per-lab cost-cap reservations (`reserveSpend()`) were already implemented in `B4`, [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml) still defaulted to `WORKER_CONCURRENCY: ${WORKER_CONCURRENCY:-1}`, and VM2's `.env` did not override it.
3. With only 1 active worker slot on a 2-vCPU VM, ~50% of wall time was spent waiting on Gemini HTTP I/O while the second vCPU sat idle (`load avg 0.90`, `2716 MiB` free RAM). Under an 80-submission burst, linear queueing pushed wait times to `5.76 mins`.
4. Unit and CI integration tests run with `MODEL_OFF=1` and 1–5 submissions, so single-slot queueing latency under realistic 80-student load was never triggered prior to `run1-c1`.

### Secondary Root Cause Exposed in Run 2 — Upstream Gemini `HTTP 429` Rate-Limit Quota
Doubling worker concurrency to `2` raised outbound Gemini request rate from ~`12.6 req/min` to ~`29.2 req/min`, exceeding the deployed Gemini API key's per-minute request quota. Grafana Cloud Loki (`{service_name=~".+"} |= "model.http_error"`, `2026-12-22 05:20–05:40 UTC`) shows **49 matching lines — 100% with `provider=gemini` and `status=429`** (`7` in Run 1 + `42` in Run 2; Postgres `model_calls` confirms fast-fail `API_ERROR` in `64–917 ms`, avg `145 ms`, e.g. `traceId: a4e02ba6046d8bed862d044d080d0514`, `29bf7de826df368c78c2e807b4d345f3`). Because the worker constructs `GeminiJudge` with `maxRetries = 0` (to avoid stalling worker leases), every `HTTP 429` fell back cleanly to `UNSURE` (`source: GUARDRAIL`), preserving grading safety (`0` failed jobs, `0` wrongful deductions) at the expense of higher TA review load.

---

## 6. Fix

1. **Worker Concurrency (`WORKER_CONCURRENCY=1 → 2`):** [PR #43](https://github.com/minhthang2k5/leetkob/pull/43) (commit [`94f3678`](https://github.com/minhthang2k5/leetkob/commit/94f36787f9bca5fa1eca0e72db22aa7e304891de), merged at [`c90d6b5`](https://github.com/minhthang2k5/leetkob/commit/c90d6b5194dcabf5d32610a01c840e1fe4ec72b5)) raised default `WORKER_CONCURRENCY` from `1` to `2` in [`deploy/compose.prod.yaml`](../../deploy/compose.prod.yaml), after which drain time fell by **56.7%** (`378.83 s` → `164.15 s`) and E2E `p95` by **57.3%** (`348.42 s` → `148.70 s`). Two workers can at best halve the drain time (`189.4 s`); the remaining 25 s came from the 42 calls that failed with HTTP 429 in 145 ms on average instead of waiting for the model.
2. **Provider Migration to FIT-AI (`Qwen-27B`, 4 concurrent reqs):** [PR #47](https://github.com/minhthang2k5/leetkob/pull/47) (merged at [`4ce2830`](https://github.com/minhthang2k5/leetkob/commit/4ce2830b3c9736382f69053d44ff6baefb8b29f6), 9/9 CI checks passed) added `OpenAiCompatJudge` (`CHECKER_PROVIDER=fitai`, `https://api-fit.hcmus.edu.vn/v1`, `Qwen-27B`, strict `json_schema` matching `GEMINI_RESPONSE_SCHEMA`).
3. **Verification (Run 3, `4ce2830`, lab `bdcae915-905b-4ebb-8020-94acb3a80426`):**
   - Queue drain time dropped to **`104.052 s`** (**-72.5%** vs Run 1, 3.64× faster).
   - E2E `p50 = 51.49 s` (**-72.3%**), `p95 = 87.94 s` (**-74.8%**), peak oldest `QUEUED` age **`1.27 mins`** (**-78.0%**).
   - **`80/80` model calls `OK`, `0` `HTTP 429`, `0` `UNSURE`**, total cost **`$0.022669`**, VM2 cleanly utilizing **2/2 vCPUs** (`load avg 2.07`, `2569 MiB` RAM free), with all sandbox security minimums active throughout.

---

## 7. Follow-up

| ID | Action | Category | Owner | Status | Evidence / Verification |
| --- | --- | --- | --- | --- | --- |
| **FU-1** | Add staff-only `modelUsage` summary (`RV-12`), `queueDrainSec`, and `failedSubmitByStatus` to `GET /v1/labs/{labId}/review-queue` and `load/src/load-test.mjs` so load bottlenecks and model error rates are directly measurable. | Detection / Metrics | N1 (Hữu Thắng) | **Done** | [PR #42 (`5b117c7`)](https://github.com/minhthang2k5/leetkob/pull/42) |
| **FU-2** | Raise default `WORKER_CONCURRENCY` from `1` to `2` in `deploy/compose.prod.yaml`, verify with Run 2, and publish `load/RESULT.md` + Grafana screenshots. | Mitigation / Verification | N1 (Hữu Thắng) | **Done** | [PR #43 (`94f3678` / `c90d6b5`)](https://github.com/minhthang2k5/leetkob/pull/43), [PR #44 (`c722b05`)](https://github.com/minhthang2k5/leetkob/pull/44) |
| **FU-3** | Add a Grafana Cloud alert rule (`LeeTKOB High Model Error Rate (> 25%)`, Pending `1m`, Email contact point) firing when upstream model error / timeout ratio exceeds `25%` over 15 minutes: `(sum(increase(leetkob_model_duration_seconds_count{status!="OK"}[15m])) or vector(0)) / clamp_min(sum(increase(leetkob_model_duration_seconds_count[15m])), 1) > 0.25`. | **Detection (New Alert)** | N1 + N2 | **Done** | Configured & saved in Grafana Cloud ([`alert-fu3-config.png`](./screenshots/alert-fu3-config.png), `Series 1: 0 Normal` preview verified 2026-12-23) |
| **FU-4** | Add bounded, abort-aware short retry with jittered exponential backoff (1–2 retries, capped 2–5 s) in `checker/src/gemini-judge.ts` and `checker/src/openai-compat-judge.ts` for transient HTTP 429/503s. | Resilience / Code + Test | N2 (Quang) | **Done** (PA#6 C4) | Implemented in `checker/src/openai-compat-judge.ts`, `checker/src/gemini-judge.ts` & `worker/src/config.ts`; verified offline in `checker/tests/model-retry.spec.ts` & `worker/tests/config-retry.spec.ts` |
| **FU-5** | Migrate production worker from free-tier Gemini to a higher-concurrency provider (FIT-AI `Qwen-27B`, 4 concurrent reqs / \$2/day) and re-run the 80-student load test to confirm `< 5%` model errors. | Capacity / Mitigation | N1 (Hữu Thắng) | **Done** | [PR #47 (`4ce2830`)](https://github.com/minhthang2k5/leetkob/pull/47) + Run 3 (`80/80 OK`, `0%` errors, `104.05 s` drain, [`load/RESULT.md` §6](../../load/RESULT.md)) |
