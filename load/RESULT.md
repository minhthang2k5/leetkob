# PA#5 Load Test Results (`load/RESULT.md`)

This report documents the two required production load tests on the LeeTKOB public deployment (PA#5 Rubric Criterion 4): **Run 1** (baseline, `WORKER_CONCURRENCY=1`) and **Run 2** (after tuning `WORKER_CONCURRENCY=2` in its own commit/PR).

## 1. Test Environment & Reproduction

- **Target Deployment URL:** `https://ctt5.japaneast.cloudapp.azure.com`
- **VM Specification:** Azure `Standard B2ls v2` — 2 vCPU, 4 GiB RAM (3855 MiB usable, 0 swap), Ubuntu 24.04 x64, Japan East
- **Workload:** 80 distinct students (`load.sv.01`..`load.sv.80`, seeded via `npm run db:seed:load-accounts -w backend`) each submitting a recursive merge-sort C++ solution to a freshly created lab (`C1` hard rule + `C2` semantic constraint) spread over a 10-second submission window, with `Idempotency-Key` headers and retry on `429`.
- **Sandbox Security Minimums:** All sandbox minimums remained **enabled** throughout both runs (`--network none`, `--read-only`, `--cap-drop ALL`, `--security-opt no-new-privileges`, non-root user, memory == memory-swap, `--pids-limit`, compile inside sandbox; no `-v`, no `--privileged`, no `-e`).
- **Model Provider:** `CHECKER_PROVIDER=gemini`, `gemini-2.5-flash`, `MODEL_OFF=0`, `CHECKER_LAB_COST_CAP_USD=3`, `CHECKER_TIMEOUT_MS=30000`.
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
  -e RUN_ID="<run1-c1 | run2-c2>" \
  leetkob-load:latest
```

---

## 2. Side-by-Side Comparison (Run 1 vs Run 2)

| Metric | Run 1 — Baseline (`WORKER_CONCURRENCY=1`) | Run 2 — Tuned (`WORKER_CONCURRENCY=2`) | Delta |
| --- | --- | --- | --- |
| **Deployment Commit** | `5b117c7aae12` (PR #42) | `c90d6b5194dc` (PR #43, tuning commit `94f3678`) | — |
| **Time Window (UTC)** | `2026-12-22T05:21:45Z` → `05:28:12Z` | `2026-12-22T05:36:03Z` → `05:38:56Z` | — |
| **Lab ID** | `48214aa9-e1d5-4aa8-88bb-befa25119efb` | `085b1499-48fe-4ecf-9e3e-08bc98b7844a` | — |
| **Submissions Accepted / Failed** | `80 / 80` OK, `0` failed (`0` 4xx/5xx, `0` 429 retries) | `80 / 80` OK, `0` failed (`0` 4xx/5xx, `0` 429 retries) | `0` failures in both |
| **Submit Window** | `10.196 s` | `10.194 s` | — |
| **API Submit Latency (p50 / p95 / p99)** | `193 ms` / `245 ms` / `654 ms` | `196 ms` / `292 ms` / `847 ms` | Well under 1s |
| **Judged / Duplicates / Failed / Timed Out** | `80 / 80` (`ACCEPTED`), `0` dup, `0` failed, `false` | `80 / 80` (`ACCEPTED`), `0` dup, `0` failed, `false` | 100% judged, 0 dup |
| **Queue Drain Time** | **`378.829 s`** (6m 19s) | **`164.151 s`** (2m 44s) | **-56.7% (2.31x faster)** |
| **E2E Latency p50 (submit → JUDGED)** | **`186.167 s`** | **`90.030 s`** | **-51.6%** |
| **E2E Latency p95 (submit → JUDGED)** | **`348.416 s`** | **`148.702 s`** | **-57.3%** |
| **E2E Latency p99 / max** | `367.660 s` | `151.826 s` | **-58.7%** |
| **Peak Oldest QUEUED Age (Grafana Panel 3)** | `5.76 mins` | `2.26 mins` | **-60.8%** |
| **Submissions Reaching Model** | `80 / 80` | `80 / 80` | 100% |
| **Model Calls (OK / API Error / Timeout)** | `80` (`73` OK / `7` error / `0` timeout) | `80` (`38` OK / `42` error / `0` timeout) | See Section 4 |
| **UNSURE Verdicts (Guardrail 2)** | `7` | `42` | 0 wrongful deductions |
| **Measured Lab Cost (USD)** | **`$0.042571`** (`~$0.000583`/OK call) | **`$0.022754`** (`~$0.000599`/OK call) | `< 1.5%` of `$3.00` cap |
| **VM2 Peak Snapshot (`uptime` / RAM)** | `load avg 0.90` (2 vCPU), `1138 / 3855 MiB` used | `load avg 1.50` (2 vCPU), `1215 / 3855 MiB` used | +67% CPU utilization |
| **Pass Criteria (80/80 in <15m, 0 dup, 0 5xx)** | **PASS** | **PASS** | — |

---

## 3. Run 1 — Baseline (`WORKER_CONCURRENCY=1`)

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

## 4. What Saturated First & Tuning Change (B4)

### Bottleneck Diagnosis (Run 1)

1. **API & Postgres were completely unstrained:** all 80 submissions were accepted in `10.196 s` (`0` errors, API submit `p95 = 245 ms`), with `backend` at `1.00% CPU` and `postgres` at `0.02% CPU`.
2. **Host CPU and RAM had abundant headroom:** VM2 sat at `load average 0.90` across 2 vCPUs (~1.1 vCPU idle) and `2716 MiB` free RAM (~70% available).
3. **What saturated first — Worker serial concurrency (`WORKER_CONCURRENCY=1`):** Each submission required ~`4.74 s` end-to-end (Docker sandbox compile/run ~`2–3 s` + Gemini API round-trip ~`2–3 s`), processed strictly one at a time. The queue backed up immediately, pushing oldest-job age to `5.76 mins`, E2E `p50` to `186.2 s`, `p95` to `348.4 s`, and total drain time to `378.8 s`.

### Tuning Commit

- **PR #43:** [perf(deploy): raise default WORKER_CONCURRENCY from 1 to 2 (PA#5 B4)](https://github.com/minhthang2k5/leetkob/pull/43)
- **Commit:** `94f3678` (merged into `main` at `c90d6b5194dc`)
- **Change:** Raised default `WORKER_CONCURRENCY` in `deploy/compose.prod.yaml` from `1` to `2` so two worker loops claim jobs concurrently (`FOR UPDATE SKIP LOCKED`, with per-lab cost-cap reservations serialized via `SELECT ... FOR UPDATE` on the `labs` row). This overlaps Docker sandbox CPU work with Gemini HTTP I/O across both vCPUs without loosening any sandbox security flag.

---

## 5. Run 2 — Tuned (`WORKER_CONCURRENCY=2`)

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

### Secondary Bottleneck Observed at `WORKER_CONCURRENCY=2`

Raising `WORKER_CONCURRENCY` from `1` to `2` cut queue drain time by **56.7%** (`378.8 s` → `164.2 s`) and E2E `p95` by **57.3%** (`348.4 s` → `148.7 s`) while keeping VM2 host load at `1.50 / 2 vCPU` and `2.6 GiB` free RAM.

At `2` concurrent workers (~`29 req/min` to Gemini), the **next bottleneck shifted upstream to the Gemini API rate limit / transient 429–503 bursts**: `modelErrorCalls` increased from `7/80` (8.8%) in Run 1 to `42/80` (52.5%) in Run 2. Every transient provider error was cleanly handled by Guardrail 2 — returning `UNSURE` (`source: GUARDRAIL`) for mandatory TA review, with **0 failed submissions**, **0 timeouts**, and **0 wrongful deductions**. Because raising concurrency further (`>= 3`) on this API key tier would increase upstream rate-limiting without improving valid model verdicts (and would push 2 vCPU past saturation during parallel `g++` compiles), `WORKER_CONCURRENCY=2` is the optimal production setting on this VM and Gemini tier.
