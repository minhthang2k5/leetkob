# LeeTKOB PA#5 Load Test (`C4`)

Self-contained load runner that:
1. Pre-logs in the TA and `STUDENT_COUNT` students (default `80`) before the burst window.
2. Creates a fresh lab (1 ban-list + 1 semantic constraint) via the TA account.
3. Submits `STUDENT_COUNT` C++ solutions concurrently within `WINDOW_SECONDS` (default `10`), attaching a unique `Idempotency-Key` per student.
4. Retries HTTP `429` responses after `Retry-After` using the **same `Idempotency-Key`** so no duplicate submissions are created. A dropped connection, a timeout (30 s) or a `5xx` is retried the same way, up to 5 times. Dropped connections are reported as `networkErrors`; any `5xx` still fails the run.
5. Polls until all submissions reach `JUDGED` or `FAILED` (or `MAX_WAIT_SECONDS`, default `840`s) and prints a JSON summary (counts, duplicates per student, lost submissions, `sendWindowSec` from first to last request, `5xx`, retries, p50/p95/p99 latency, pass/fail).

## 1. Seed 80 student accounts (on the target DB, idempotent)

```bash
LOAD_STUDENT_PASSWORD="<strong-password-12+-chars>" npm run db:seed:load-accounts -w backend
```

## 2. Build & run with one `docker run` command (no volume mounts)

```bash
docker build -t leetkob-load -f load/Dockerfile load

docker run --rm \
  -e BASE_URL="https://ctt5.japaneast.cloudapp.azure.com" \
  -e TA_USERNAME="ta.a" \
  -e TA_PASSWORD="<ta-password>" \
  -e STUDENT_PASSWORD="<load-student-password>" \
  -e STUDENT_COUNT="80" \
  -e WINDOW_SECONDS="10" \
  leetkob-load
```

## Environment Variables

| Variable | Default | Required | Notes |
| --- | --- | --- | --- |
| `BASE_URL` | — | Yes | Target HTTPS origin (no trailing slash) |
| `TA_USERNAME` | `ta.a` | No | TA of `CLASS_CODE` |
| `TA_PASSWORD` | — | Yes | Never commit to git |
| `STUDENT_PASSWORD` | — | Yes | Must match `LOAD_STUDENT_PASSWORD` |
| `CLASS_CODE` | `CSC13114-01` | No | Class where TA creates the load-test lab |
| `STUDENT_PREFIX` | `load.sv.` | No | Produces `load.sv.01`..`load.sv.80` |
| `STUDENT_COUNT` | `80` | No | Integer `1..500` |
| `WINDOW_SECONDS` | `10` | No | Burst window in seconds |
| `POLL_INTERVAL_MS` | `3000` | No | Polling interval for completion |
| `MAX_WAIT_SECONDS` | `840` | No | Max wait time (14 minutes, so that the whole run ends within 15) |
| `MAX_RETRIES_429` | `5` | No | Max retries per student on HTTP `429` |
