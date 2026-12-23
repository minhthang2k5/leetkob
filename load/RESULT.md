# PA#5 Load Test Results (`load/RESULT.md`)

This report documents the production load tests on the LeeTKOB public deployment (PA#5 Rubric Criterion 4):
- **Run 1 (`run1-c1`):** baseline (`WORKER_CONCURRENCY=1`, `gemini-2.5-flash`) — surfaced serial worker saturation.
- **Run 2 (`run2-c2`):** after raising `WORKER_CONCURRENCY=2` ([PR #43](https://github.com/minhthang2k5/leetkob/pull/43), `94f3678`) — drain time fell by **56.7%**, but not from concurrency alone (see [section 5](#how-much-of-run-2-is-due-to-concurrency)), and the run surfaced secondary upstream Gemini `HTTP 429` rate-limiting (`42/80` calls degraded safely to `UNSURE`).
- **Run 3 (`run3-fitai`):** after adding and switching production to the FIT-AI OpenAI-compatible provider `Qwen-27B` ([PR #47](https://github.com/minhthang2k5/leetkob/pull/47), `4ce2830`, 4 concurrent reqs / \$2 daily quota, `WORKER_CONCURRENCY=2`) — **`80/80` model calls `OK` (`0` errors, `0` `UNSURE`)**, drain time **`104.05 s`** (**-72.5%** vs Run 1), E2E `p50 = 51.49 s`, `p95 = 87.94 s`, full 2/2 vCPU utilization (`load avg 2.07`), total lab cost **`$0.022669`**.

## 1. Test Environment & Reproduction

- **Target Deployment URL:** `https://ctt5.japaneast.cloudapp.azure.com`
- **VM Specification:** Azure `Standard B2ls v2` — 2 vCPU, 4 GiB RAM (3855 MiB usable, 0 swap), Ubuntu 24.04 x64, Japan East
- **Workload:** 80 distinct students (`load.sv.01`..`load.sv.80`, seeded via `npm run db:seed:load-accounts -w backend`) each submitting the same C++ solution, which reverses an array in place with two pointers, to a freshly created lab (`C1` hard rule + `C2` semantic constraint) spread over a 10-second submission window, with `Idempotency-Key` headers and retry on `429`.
- **Sandbox Security Minimums:** All sandbox minimums remained **enabled** throughout all three runs (`--network none`, `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, non-root user, memory == memory-swap, `--pids-limit`, compile inside sandbox; no `-v`, no `--privileged`, no `-e`).
- **Model Provider:**
  - Run 1 & Run 2: `CHECKER_PROVIDER=gemini`, `gemini-2.5-flash`, `MODEL_OFF=0`, `CHECKER_LAB_COST_CAP_USD=3`, `CHECKER_TIMEOUT_MS=30000`.
  - Run 3 (current production): `CHECKER_PROVIDER=fitai`, `FITAI_BASE_URL=https://api-fit.hcmus.edu.vn/v1`, `FITAI_MODEL=Qwen-27B`, `MODEL_OFF=0`, `CHECKER_LAB_COST_CAP_USD=3`, `CHECKER_TIMEOUT_MS=30000`.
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
  -e RUN_ID="<run1-c1 | run2-c2 | run3-fitai>" \
  leetkob-load:latest
```

---

### Known errors in the measurements of Runs 1–3

Found on 2026-12-23 when we checked the screenshots against the code. The marks of the runs come from the script's own output and do not change.

| What | Why | Since fixed |
| --- | --- | --- |
| Panel 3 shows the age of the oldest job but **no queue depth** | The gauge had the unit `1`, which Prometheus most likely stored as `leetkob_queue_depth_ratio`; the panel asked for `leetkob_queue_depth` | Unit `{submission}`, and the panel reads both names |
| Panel 4 shows a **sandbox judge p95 of 4.75 s in every run** | The histogram kept the SDK's default buckets, the first being 0–5 s. Every value fell into it, and 95% of 5 s is 4.75 s. It is not a measurement | Buckets from 0.25 s, with a test |
| Panel 4 shows a submission p95 of 7.75 min in Run 1; the script measured 348.4 s (5.8 min) | Same cause: one bucket from 250 s to 500 s. **Use the script's number** | Finer buckets, one boundary at the SLO's 60 s |
| The last request left about 10.0 s after the first, not clearly within 10 s | The script spread 80 requests over the full 10 s | The last one now leaves at 9.75 s; the report has `sendWindowSec` |
| `duplicates` was rows minus 80, so one failed and one double submission gave 0 | It compared totals | Counted per student. In these runs `submittedOk` and `uniqueSubmissions` are both 80, so there was no duplicate |

## 2. Side-by-Side Comparison (Run 1 → Run 2 → Run 3)

| Metric | Run 1 — Baseline (`Gemini`, `c=1`) | Run 2 — Concurrency (`Gemini`, `c=2`) | Run 3 — Provider (`FIT-AI Qwen-27B`, `c=2`) | Total Delta (Run 1 → 3) |
| --- | --- | --- | --- | --- |
| **Deployment Commit** | `5b117c7aae12` (PR #42) | `c90d6b5194dc` (PR #43, `94f3678`) | `4ce2830b3c97` (PR #47) | — |
| **Time Window (UTC)** | `2026-12-22 05:21:45Z` → `05:28:12Z` | `2026-12-22 05:36:03Z` → `05:38:56Z` | `2026-12-23 06:26:26Z` → `06:28:19Z` | — |
| **Lab ID** | `48214aa9-e1d5-4aa8-88bb-befa25119efb` | `085b1499-48fe-4ecf-9e3e-08bc98b7844a` | `bdcae915-905b-4ebb-8020-94acb3a80426` | — |
| **Submissions Accepted / Failed** | `80 / 80` OK, `0` failed, `0` 5xx | `80 / 80` OK, `0` failed, `0` 5xx | `80 / 80` OK, `0` failed, `0` 5xx | `0` failures |
| **Submit Window** | `10.196 s` | `10.194 s` | `10.115 s` | — |
| **API Submit Latency (p50 / p95 / p99)** | `193 ms` / `245 ms` / `654 ms` | `196 ms` / `292 ms` / `847 ms` | `109 ms` / `129 ms` / `144 ms` | -43.5% / -47.3% |
| **Judged / Duplicates / Failed / Timed Out** | `80/80` (`ACCEPTED`), `0` dup, `false` | `80/80` (`ACCEPTED`), `0` dup, `false` | `80/80` (`ACCEPTED`), `0` dup, `false` | 100% judged |
| **Queue Drain Time** | **`378.829 s`** (6m 19s) | **`164.151 s`** (2m 44s) | **`104.052 s`** (1m 44s) | **-72.5% (3.64× faster)** |
| **E2E Latency p50 (submit → JUDGED)** | **`186.167 s`** | **`90.030 s`** | **`51.485 s`** | **-72.3%** |
| **E2E Latency p95 (submit → JUDGED)** | **`348.416 s`** | **`148.702 s`** | **`87.944 s`** | **-74.8%** |
| **E2E Latency p99 / max** | `367.660 s` | `151.826 s` | `91.876 s` | **-75.0%** |
| **Peak Oldest QUEUED Age (Grafana Panel 3)** | `5.76 mins` | `2.26 mins` | **`1.27 mins`** | **-78.0%** |
| **Submissions Reaching Model** | `80 / 80` | `80 / 80` | `80 / 80` | 100% |
| **Model Calls (OK / HTTP 429 / Timeout)** | `73` OK / `7` (`429`) / `0` timeout | `38` OK / `42` (`429`) / `0` timeout | **`80` OK / `0` error / `0` timeout** | **100% OK** |
| **UNSURE Verdicts (Guardrail 2)** | `7` (`8.8%`) | `42` (`52.5%`) | **`0` (`0.0%`)** | **0 UNSURE** |
| **Measured Lab Cost (USD)** | `$0.042571` (`~$0.000583`/OK call) | `$0.022754` (`~$0.000599`/OK call) | **`$0.022669`** (`$0.000283`/OK call) | **-46.8% cheaper** |
| **VM2 Peak Snapshot (`uptime` / RAM)** | `load avg 0.90`, `1138 / 3855 MiB` | `load avg 1.50`, `1215 / 3855 MiB` | `load avg 2.07`, `1286 / 3855 MiB` | Full 2/2 vCPU |
| **Pass Criteria (80/80 in <15m, 0 dup, 0 5xx)** | **PASS** | **PASS** | **PASS** | — |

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

### Final Capacity Summary

With `WORKER_CONCURRENCY=2` and `CHECKER_PROVIDER=fitai` (`Qwen-27B`), the system drained all **80 submissions in `104.05 s`** (**3.64× faster** than Run 1's `378.83 s`), achieved **`80/80` successful model calls (`0` errors, `0` `UNSURE`)**, kept **API submit `p95 = 129 ms`** and **E2E `p50 = 51.49 s` / `p95 = 87.94 s`**, cost only **`$0.022669`** (`0.76%` of the `$3.00` lab cap), and saturated **2/2 vCPUs** cleanly (`load avg 2.07`, `2.57 GiB` RAM free) with all sandbox security minimums active.
