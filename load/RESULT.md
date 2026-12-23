# PA#5 Load Test Results (`load/RESULT.md`)

This report documents the production load tests on the LeeTKOB public deployment (PA#5 Rubric Criterion 4):
- **Run 1 (`run1-c1`):** baseline (`WORKER_CONCURRENCY=1`, `gemini-2.5-flash`) — surfaced serial worker saturation.
- **Run 2 (`run2-c2`):** after raising `WORKER_CONCURRENCY=2` ([PR #43](https://github.com/minhthang2k5/leetkob/pull/43), `94f3678`) — drain time fell by **56.7%**, but not from concurrency alone (see [section 5](#how-much-of-run-2-is-due-to-concurrency)), and the run surfaced secondary upstream Gemini `HTTP 429` rate-limiting (`42/80` calls degraded safely to `UNSURE`).
- **Run 3 (`run3-fitai`):** after adding and switching production to the FIT-AI OpenAI-compatible provider `Qwen-27B` ([PR #47](https://github.com/minhthang2k5/leetkob/pull/47), `4ce2830`, 4 concurrent reqs / \$2 daily quota, `WORKER_CONCURRENCY=2`) — **`80/80` model calls `OK` (`0` errors, `0` `UNSURE`)**, drain time **`104.05 s`** (**-72.5%** vs Run 1), E2E `p50 = 51.49 s`, `p95 = 87.94 s`, full 2/2 vCPU utilization (`load avg 2.07`), total lab cost **`$0.022669`**.
- **Run 4 (`run4-final`):** final verification on `e9c32e902f87` (after PR #53/#54 fixed `Queue Depth`, real histogram buckets for `judge.duration`, `sendWindowSec < 10 s`, per-student duplicate counting, and dropped-connection retries) — **`80/80` judged (`ACCEPTED`), `0` lost, `0` duplicates, `0` 5xx, `0` network errors, `sendWindowSec = 9.752 s`**, drain time **`116.153 s`** (-69.3% vs Run 1), E2E `p50 = 64.03 s`, `p95 = 100.54 s`, **`80/80` `Qwen-27B` `OK`, `0` `UNSURE`**, cost **`$0.022435`**, Panel 3 `Queue Depth` peaked at **`71`** and Panel 4 `Sandbox judge duration p95` measured real values **`5.83–11.3 s`**.

## 1. Test Environment & Reproduction

- **Target Deployment URL:** `https://ctt5.japaneast.cloudapp.azure.com`
- **VM Specification:** Azure `Standard B2ls v2` — 2 vCPU, 4 GiB RAM (3855 MiB usable, 0 swap), Ubuntu 24.04 x64, Japan East
- **Workload:** 80 distinct students (`load.sv.01`..`load.sv.80`, seeded via `npm run db:seed:load-accounts -w backend`) each submitting the same C++ solution, which reverses an array in place with two pointers, to a freshly created lab (`C1` hard rule + `C2` semantic constraint) spread over a 10-second submission window, with `Idempotency-Key` headers and retry on `429`.
- **Sandbox Security Minimums:** All sandbox minimums remained **enabled** throughout all four runs (`--network none`, `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, non-root user, memory == memory-swap, `--pids-limit`, compile inside sandbox; no `-v`, no `--privileged`, no `-e`).
- **Model Provider:**
  - Run 1 & Run 2: `CHECKER_PROVIDER=gemini`, `gemini-2.5-flash`, `MODEL_OFF=0`, `CHECKER_LAB_COST_CAP_USD=3`, `CHECKER_TIMEOUT_MS=30000`.
  - Run 3 & Run 4 (current production): `CHECKER_PROVIDER=fitai`, `FITAI_BASE_URL=https://api-fit.hcmus.edu.vn/v1`, `FITAI_MODEL=Qwen-27B`, `MODEL_OFF=0`, `CHECKER_LAB_COST_CAP_USD=3`, `CHECKER_TIMEOUT_MS=30000`.
- **Runner Command (single `docker run`, no volume mounts):**

```bash
docker build -t leetkob-load -f load/Dockerfile load

docker run --rm \
  -e BASE_URL="https://ctt5.japaneast.cloudapp.azure.com" \
  -e TA_USERNAME="ta.a" \
  -e TA_PASSWORD="<TA_PASSWORD>" \
  -e STUDENT_PASSWORD="<LOAD_STUDENT_PASSWORD>" \
  -e STUDENT_COUNT=80 \
  -e WINDOW_SECONDS=10 \
  -e RUN_ID="<run1-c1 | run2-c2 | run3-fitai | run4-final>" \
  leetkob-load:latest
```

---

### Known errors in the measurements of Runs 1–3

Found on 2026-12-23 when we checked the screenshots against the code. Whether a run passed comes from the script's own output and does not change.

| What | Why | Since fixed |
| --- | --- | --- |
| Panel 3 shows the age of the oldest job but **no queue depth** | The gauge had the unit `1`, which Prometheus most likely stored as `leetkob_queue_depth_ratio`; the panel asked for `leetkob_queue_depth` | Unit `{submission}`, and the panel reads both names |
| Panel 4 shows a **sandbox judge p95 of 4.75 s in every run** | The histogram kept the SDK's default buckets, the first being 0–5 s. Every value fell into it, and 95% of 5 s is 4.75 s. It is not a measurement | Buckets from 0.25 s, with a test |
| Panel 5 shows a **model p95 of about 5 s** in Run 3 (`4.88–5.21 s`) | Same cause, for the model's histogram. In Run 4, with finer buckets, it is `715 ms` over all 80 calls | Buckets below 1 s |
| Panel 4 shows a submission p95 of 7.75 min in Run 1; the script measured 348.4 s (5.8 min) | Same cause: one bucket from 250 s to 500 s. **Use the script's number** | Finer buckets, one boundary at the SLO's 60 s |
| The last request left about 10.0 s after the first, not clearly within 10 s | The script spread 80 requests over the full 10 s | The last one now leaves at 9.75 s; the report has `sendWindowSec` |
| `duplicates` was rows minus 80, so one failed and one double submission gave 0 | It compared totals | Counted per student. In these runs `submittedOk` and `uniqueSubmissions` are both 80, so there was no duplicate |

## 2. Side-by-Side Comparison (Run 1 → Run 2 → Run 3 → Run 4)

| Metric | Run 1 — Baseline (`Gemini`, `c=1`) | Run 2 — Concurrency (`Gemini`, `c=2`) | Run 3 — Provider (`FIT-AI Qwen-27B`, `c=2`) | Run 4 — Final (`FIT-AI Qwen-27B`, `c=2`) | Delta (Run 1 → 4) |
| --- | --- | --- | --- | --- | --- |
| **Deployment Commit** | `5b117c7aae12` (PR #42) | `c90d6b5194dc` (PR #43, `94f3678`) | `4ce2830b3c97` (PR #47) | `e9c32e902f87` (PR #53/#54) | — |
| **Time Window (UTC)** | `2026-12-22 05:21:45Z` → `05:28:12Z` | `2026-12-22 05:36:03Z` → `05:38:56Z` | `2026-12-23 06:26:26Z` → `06:28:19Z` | `2026-12-23 09:45:23Z` → `09:47:26Z` | — |
| **Lab ID** | `48214aa9-e1d5-4aa8-88bb-befa25119efb` | `085b1499-48fe-4ecf-9e3e-08bc98b7844a` | `bdcae915-905b-4ebb-8020-94acb3a80426` | `93898fc0-0628-4df9-87fc-f26ce131697a` | — |
| **Submissions Accepted / Lost / Failed** | `80/80`, `0` failed, `0` 5xx | `80/80`, `0` failed, `0` 5xx | `80/80`, `0` failed, `0` 5xx | `80/80`, `0` lost, `0` failed, `0` 5xx | `0` failures |
| **Send / Submit Window** | `10.196 s` | `10.194 s` | `10.115 s` | **`9.752 s` / `9.867 s`** | `< 10 s` verified |
| **API Submit Latency (p50 / p95 / p99)** | `193 ms` / `245 ms` / `654 ms` | `196 ms` / `292 ms` / `847 ms` | `109 ms` / `129 ms` / `144 ms` | `116 ms` / `137 ms` / `384 ms` | -39.9% / -44.1% |
| **Judged / Duplicates / Failed / Timed Out** | `80/80` (`ACCEPTED`), `0` dup, `false` | `80/80` (`ACCEPTED`), `0` dup, `false` | `80/80` (`ACCEPTED`), `0` dup, `false` | `80/80` (`ACCEPTED`), `0` dup, `false` | 100% judged |
| **Queue Drain Time** | **`378.829 s`** (6m 19s) | **`164.151 s`** (2m 44s) | **`104.052 s`** (1m 44s) | **`116.153 s`** (1m 56s) | **-69.3% (3.26× faster)** |
| **E2E Latency p50 (submit → JUDGED)** | **`186.167 s`** | **`90.030 s`** | **`51.485 s`** | **`64.032 s`** | **-65.6%** |
| **E2E Latency p95 (submit → JUDGED)** | **`348.416 s`** | **`148.702 s`** | **`87.944 s`** | **`100.539 s`** | **-71.1%** |
| **E2E Latency p99 / max** | `367.660 s` | `151.826 s` | `91.876 s` | `104.589 s` | **-71.6%** |
| **Peak Queue Depth / Oldest Age (Panel 3)** | n/a / `5.76 mins` | n/a / `2.26 mins` | n/a / `1.27 mins` | **`71` / `1.17 mins`** | **-79.7% age** |
| **Sandbox Judge p95 (Panel 4)** | `4.75 s` (bucket artifact) | `4.75 s` (bucket artifact) | `4.75 s` (bucket artifact) | **`5.83 s` (max `11.3 s`)** | Real buckets |
| **Submissions Reaching Model** | `80 / 80` | `80 / 80` | `80 / 80` | `80 / 80` | 100% |
| **Model Calls (OK / HTTP 429 / Timeout)** | `73` OK / `7` (`429`) / `0` timeout | `38` OK / `42` (`429`) / `0` timeout | **`80` OK / `0` error / `0` timeout** | **`80` OK / `0` error / `0` timeout** | **100% OK** |
| **UNSURE Verdicts (Guardrail 2)** | `7` (`8.8%`) | `42` (`52.5%`) | **`0` (`0.0%`)** | **`0` (`0.0%`)** | **0 UNSURE** |
| **Measured Lab Cost (USD)** | `$0.042571` (`~$0.000583`/OK) | `$0.022754` (`~$0.000599`/OK) | `$0.022669` (`$0.000283`/OK) | **`$0.022435`** (`$0.000280`/OK) | **-47.3% cheaper** |
| **VM2 Peak Snapshot (`uptime` / RAM)** | `load avg 0.90`, `1138 / 3855 MiB` | `load avg 1.50`, `1215 / 3855 MiB` | `load avg 2.07`, `1286 / 3855 MiB` | `load avg 2.34`, `1279 / 3855 MiB` | Full 2/2 vCPU |
| **Pass Criteria (80/80 in <15m, 0 dup, 0 5xx)** | **PASS** | **PASS** | **PASS** | **PASS** | — |

---

## 3. Run 1 — Baseline (`WORKER_CONCURRENCY=1`, `gemini-2.5-flash`)

- **Start / End (UTC):** `2026-12-22T05:21:45Z` → `2026-12-22T05:28:12Z`
- **Deployed Release:** `5b117c7aae12365c8f46ebf3dada1ccfc7f9c138`
- **VM2 Resource Snapshot (`2026-12-22T05:22:46Z`, mid-drain):**
  - Host: `load average: 0.90, 0.54, 0.30` (on 2 vCPU), `Mem: 1138 MiB used / 2716 MiB available`
  - Containers: `backend` `1.00% CPU / 151.4 MiB`, `postgres` `0.02% CPU / 49.79 MiB`, `worker` `13.18% CPU / 96.38 MiB`, `web` `0.11% CPU / 13.89 MiB`.

### Runner Output (`run1-c1`)

```json
{
  "runId": "run1-c1",
  "labId": "48214aa9-e1d5-4aa8-88bb-befa25119efb",
  "targetCount": 80,
  "submittedOk": 80,
  "failedSubmitCount": 0,
  "failedSubmitByStatus": {},
  "uniqueSubmissions": 80,
  "duplicates": 0,
  "judged": 80,
  "accepted": 80,
  "byResult": {
    "ACCEPTED": 80
  },
  "failed": 0,
  "pending": 0,
  "http429Retries": 0,
  "http5xx": 0,
  "replayedResponses": 0,
  "submitWindowSec": 10.196,
  "queueDrainSec": 378.829,
  "totalElapsedSec": 378.829,
  "timedOut": false,
  "submissionsReachedModel": 80,
  "modelCallsCount": 80,
  "modelOkCalls": 73,
  "modelErrorCalls": 7,
  "modelTimeoutCalls": 0,
  "modelCostUsd": 0.042571,
  "unsureVerdicts": 7,
  "submitLatencyMs": {
    "p50": 193,
    "p95": 245,
    "p99": 654,
    "max": 654
  },
  "e2eLatencySec": {
    "p50": 186.167,
    "p95": 348.416,
    "p99": 367.66,
    "max": 367.66
  },
  "pass": true
}
```

### Grafana Dashboard — Run 1 (`2026-12-22 05:20:00` to `05:30:00 UTC`)

![Run 1 Dashboard Top (Panels 1-4)](screenshots/run1-dashboard-top.png)

![Run 1 Dashboard Bottom (Panels 5-7)](screenshots/run1-dashboard-bottom.png)

---

## 4. What Saturated First & Tuning Change 1 (B4 — Concurrency)

### Bottleneck Diagnosis (Run 1)

1. **API & Postgres were completely unstrained:** all 80 submissions were accepted in `10.196 s` (`0` errors, API submit `p95 = 245 ms`), with `backend` at `1.00% CPU` and `postgres` at `0.02% CPU`.
2. **Host CPU and RAM had abundant headroom:** VM2 sat at `load average 0.90` across 2 vCPUs (~1.1 vCPU idle) and `2716 MiB` free RAM (~70% available).
3. **What saturated first — Worker serial concurrency (`WORKER_CONCURRENCY=1`):** Each submission required ~`4.74 s` end-to-end (Docker sandbox compile/run ~`2–3 s` + Gemini API round-trip ~`2–3 s`), processed strictly one at a time. The queue backed up immediately, pushing oldest-job age to `5.76 mins`, E2E `p50` to `186.2 s`, `p95` to `348.4 s`, and total drain time to `378.8 s`.

### Tuning Commit 1

- **PR #43:** [perf(deploy): raise default WORKER_CONCURRENCY from 1 to 2 (PA#5 B4)](https://github.com/minhthang2k5/leetkob/pull/43)
- **Commit:** `94f3678` (merged into `main` at `c90d6b5194dc`)
- **Change:** Raised default `WORKER_CONCURRENCY` in `deploy/compose.prod.yaml` from `1` to `2` so two worker loops claim jobs concurrently (`FOR UPDATE SKIP LOCKED`, with per-lab cost-cap reservations serialized via `SELECT ... FOR UPDATE` on the `labs` row). This overlaps Docker sandbox CPU work with model HTTP I/O across both vCPUs without loosening any sandbox security flag.

---

## 5. Run 2 — Tuned Concurrency (`WORKER_CONCURRENCY=2`, `gemini-2.5-flash`)

- **Start / End (UTC):** `2026-12-22T05:36:03Z` → `2026-12-22T05:38:56Z`
- **Deployed Release:** `c90d6b5194dcabf5d32610a01c840e1fe4ec72b5`
- **VM2 Resource Snapshot (`2026-12-22T05:37:06Z`, mid-drain):**
  - Host: `load average: 1.50, 0.71, 0.48` (on 2 vCPU, ~75% utilization), `Mem: 1215 MiB used / 2640 MiB available`
  - Containers: `backend` `16.77% CPU / 131 MiB`, `worker` `6.75% CPU / 154.7 MiB`, `postgres` `0.39% CPU / 53.32 MiB`, `web` `0.00% CPU / 14.66 MiB`.

### Runner Output (`run2-c2`)

```json
{
  "runId": "run2-c2",
  "labId": "085b1499-48fe-4ecf-9e3e-08bc98b7844a",
  "targetCount": 80,
  "submittedOk": 80,
  "failedSubmitCount": 0,
  "failedSubmitByStatus": {},
  "uniqueSubmissions": 80,
  "duplicates": 0,
  "judged": 80,
  "accepted": 80,
  "byResult": {
    "ACCEPTED": 80
  },
  "failed": 0,
  "pending": 0,
  "http429Retries": 0,
  "http5xx": 0,
  "replayedResponses": 0,
  "submitWindowSec": 10.194,
  "queueDrainSec": 164.151,
  "totalElapsedSec": 164.151,
  "timedOut": false,
  "submissionsReachedModel": 80,
  "modelCallsCount": 80,
  "modelOkCalls": 38,
  "modelErrorCalls": 42,
  "modelTimeoutCalls": 0,
  "modelCostUsd": 0.022754,
  "unsureVerdicts": 42,
  "submitLatencyMs": {
    "p50": 196,
    "p95": 292,
    "p99": 847,
    "max": 847
  },
  "e2eLatencySec": {
    "p50": 90.03,
    "p95": 148.702,
    "p99": 151.826,
    "max": 151.826
  },
  "pass": true
}
```

### Grafana Dashboard — Run 2 (`2026-12-22 05:35:00` to `05:42:00 UTC`)

![Run 2 Dashboard Top (Panels 1-4)](screenshots/run2-dashboard-top.png)

![Run 2 Dashboard Bottom (Panels 5-7)](screenshots/run2-dashboard-bottom.png)

### Secondary Bottleneck Observed in Run 2 & Tuning Change 2 (Provider Migration)

#### How much of Run 2 is due to concurrency

Drain time fell by **56.7%** (`378.8 s` → `164.2 s`) and E2E `p95` by **57.3%** (`348.4 s` → `148.7 s`). **Two workers cannot explain all of it.** At the same time per submission they can at best halve the drain time, to `378.8 / 2 = 189.4 s`. Run 2 was about 25 s faster than that because 42 of its 80 model calls failed with HTTP 429 after 145 ms on average, and the worker did not retry, so those submissions skipped most of the model's time. Run 1 had 7 such calls.

So concurrency accounts for **a cut of 50% at most**, and Run 2 is not a clean measurement of it. Run 3 has no failed call, but it also changed the provider, so it does not isolate concurrency either. What Run 3 does show is that the final configuration drains 80 submissions in `104.1 s` with every model call answered.

#### The next bottleneck

Raising `WORKER_CONCURRENCY` shifted the next bottleneck upstream to **Gemini API `HTTP 429` rate-limiting**: Grafana Cloud Loki logs (`{service_name=~".+"} |= "model.http_error"`, `2026-12-22 05:20–05:40 UTC`) confirmed **all 49 errors across Run 1 (7) and Run 2 (42) were `status=429` (`provider=gemini`)**. Every `429` degraded cleanly to `UNSURE` (`source: GUARDRAIL`) with **0 failed submissions** and **0 wrongful deductions**, but `52.5%` `UNSURE` adds unnecessary TA review workload.

![Grafana Loki Evidence — 49 HTTP 429 lines from Gemini across Run 1 & Run 2](screenshots/loki-run2-http-429.jpg)

- **PR #47:** [feat(checker,worker,deploy): add FIT-AI (OpenAI-compatible / Qwen-27B) provider](https://github.com/minhthang2k5/leetkob/pull/47)
- **Commits:** `f05d27c` (contract), `68dcd43` (`OpenAiCompatJudge` + strict `json_schema` + unit tests), `e27feb3` (`worker` + `deploy/vm2.sh fitai`), merged into `main` at `4ce2830b3c97`.
- **Change:** Added a zero-dependency OpenAI-compatible adapter for the course's FIT-AI gateway (`https://api-fit.hcmus.edu.vn/v1`, `Qwen-27B`, 4 concurrent requests, \$2/day budget) and switched production to `CHECKER_PROVIDER=fitai` while keeping `WORKER_CONCURRENCY=2` and all sandbox minimums intact.

---

## 6. Run 3 — Tuned Provider (`WORKER_CONCURRENCY=2`, `FIT-AI Qwen-27B`)

- **Start / End (UTC):** `2026-12-23T06:26:26Z` → `2026-12-23T06:28:19Z`
- **Deployed Release:** `4ce2830b3c9736382f69053d44ff6baefb8b29f6`
- **VM2 Resource Snapshot (`2026-12-23T06:27:39Z`, mid-drain):**
  - Host: `load average: 2.07, 0.76, 0.36` (full 2/2 vCPU saturation without thrashing), `Mem: 1286 MiB used / 2569 MiB available` (~67% RAM free)
  - Containers: `worker` `35.36% CPU / 173.7 MiB`, `postgres` `6.53% CPU / 54.67 MiB`, `backend` `0.16% CPU / 118.6 MiB`, `web` `0.00% CPU / 17.27 MiB`.

### Runner Output (`run3-fitai`)

```json
{
  "runId": "run3-fitai",
  "labId": "bdcae915-905b-4ebb-8020-94acb3a80426",
  "targetCount": 80,
  "submittedOk": 80,
  "failedSubmitCount": 0,
  "failedSubmitByStatus": {},
  "uniqueSubmissions": 80,
  "duplicates": 0,
  "judged": 80,
  "accepted": 80,
  "byResult": {
    "ACCEPTED": 80
  },
  "failed": 0,
  "pending": 0,
  "http429Retries": 0,
  "http5xx": 0,
  "replayedResponses": 0,
  "submitWindowSec": 10.115,
  "queueDrainSec": 104.052,
  "totalElapsedSec": 104.052,
  "timedOut": false,
  "submissionsReachedModel": 80,
  "modelCallsCount": 80,
  "modelOkCalls": 80,
  "modelErrorCalls": 0,
  "modelTimeoutCalls": 0,
  "modelCostUsd": 0.022669,
  "unsureVerdicts": 0,
  "submitLatencyMs": {
    "p50": 109,
    "p95": 129,
    "p99": 144,
    "max": 144
  },
  "e2eLatencySec": {
    "p50": 51.485,
    "p95": 87.944,
    "p99": 91.876,
    "max": 91.876
  },
  "pass": true
}
```

### Grafana Dashboard — Run 3 (`2026-12-23 06:25:00` to `06:31:00 UTC`)

![Run 3 Dashboard Top (Panels 1-4)](screenshots/run3-dashboard-top.png)

![Run 3 Dashboard Bottom (Panels 5-7)](screenshots/run3-dashboard-bottom.png)

---

## 7. Run 4 — Final Verification (`run4-final`, Fixed Metrics & Hardened Load Script)

- **Start / End (UTC):** `2026-12-23T09:45:23Z` → `2026-12-23T09:47:26Z`
- **Deployed Release:** `e9c32e902f87045aacc7faae11a32efd26cb2abf` (includes PR #53 observability/histogram fixes and PR #54 hardened load script)
- **VM2 Resource Snapshot (`2026-12-23T09:46:37Z`, mid-drain):**
  - Host: `load average: 2.34, 1.17, 0.53` (on 2 vCPU), `Mem: 1279 MiB used / 2575 MiB available` (3855 MiB total, 0 swap)
  - Containers: `worker` `25.21% CPU / 209.7 MiB`, `backend` `1.12% CPU / 141.3 MiB`, `postgres` `0.89% CPU / 52.89 MiB`, `web` `0.00% CPU / 13.41 MiB`.

### Runner Output (`run4-final`)

```json
{
  "runId": "run4-final",
  "labId": "93898fc0-0628-4df9-87fc-f26ce131697a",
  "targetCount": 80,
  "submittedOk": 80,
  "failedSubmitCount": 0,
  "failedSubmitByStatus": {},
  "uniqueSubmissions": 80,
  "duplicates": 0,
  "lost": 0,
  "judged": 80,
  "accepted": 80,
  "byResult": {
    "ACCEPTED": 80
  },
  "failed": 0,
  "pending": 0,
  "http429Retries": 0,
  "http5xx": 0,
  "networkErrors": 0,
  "replayedResponses": 0,
  "sendWindowSec": 9.752,
  "submitWindowSec": 9.867,
  "queueDrainSec": 116.153,
  "totalElapsedSec": 116.153,
  "timedOut": false,
  "submissionsReachedModel": 80,
  "modelCallsCount": 80,
  "modelOkCalls": 80,
  "modelErrorCalls": 0,
  "modelTimeoutCalls": 0,
  "modelCostUsd": 0.022435,
  "unsureVerdicts": 0,
  "submitLatencyMs": {
    "p50": 116,
    "p95": 137,
    "p99": 384,
    "max": 384
  },
  "e2eLatencySec": {
    "p50": 64.032,
    "p95": 100.539,
    "p99": 104.589,
    "max": 104.589
  },
  "pass": true
}
```

### Grafana Dashboard — Run 4 (`2026-12-23 09:44:00` to `09:50:00 UTC`)

![Run 4 Dashboard Top (Panels 1-4)](screenshots/run4-dashboard-top.png)

![Run 4 Dashboard Bottom (Panels 5-7)](screenshots/run4-dashboard-bottom.png)

### Difference Between Run 3 and Run 4 & Final Capacity Summary

- **Run 4 was about 12 s slower than Run 3** (drain `116.15 s` vs `104.05 s`, E2E `p50` `64.0 s` vs `51.5 s`, `p95` `100.5 s` vs `87.9 s`). **We cannot say for certain why.** What Run 4 shows is a slow start: in the first minute only about 7 model calls had finished, with a p95 of `9.12 s`; over all 80 calls the p95 was `715 ms`. The containers had been recreated shortly before, and the host load was a little higher (`2.34` vs `2.07`). We cannot compare model or judge time with Run 3, because its values came from the coarse buckets (section 1): its model p95 of `4.88–5.21 s` is not a measurement. Both runs drained in under **2 minutes**, far below the 15-minute limit.
- **Panel 4 and the script differ a little in Run 4** (submission p95 `1.92 min` = `115 s` against `100.5 s`): Prometheus estimates a percentile inside a bucket, here `90–120 s`. **The script's number is the exact one.**
- **Observability fixes verified live in Run 4:** Panel 3 now displays **`Queue Depth (QUEUED)`** peaking at **`71`** alongside `Oldest QUEUED Age` (`1.17 mins`), Panel 4 displays real **`Sandbox judge duration p95`** (`5.83 s`, max `11.3 s` — no longer the `4.75 s` default-bucket artifact), and the hardened load script verified `sendWindowSec = 9.752 s` (`< 10 s`), `lost = 0`, `duplicates = 0`, `networkErrors = 0`, **`80/80` `Qwen-27B` `OK`, `0` `UNSURE`**, and total lab cost **`$0.022435`** (`0.75%` of the `$3.00` lab cap) with all sandbox security minimums active.
