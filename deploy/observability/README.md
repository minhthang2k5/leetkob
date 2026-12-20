# LeeTKOB Observability Setup (Grafana Cloud OTLP)

This guide covers connecting the LeeTKOB backend and worker OpenTelemetry telemetry to Grafana Cloud Free and building the six required dashboard panels and SLO alerts specified in `docs/contract/pa5-interfaces.md` (Section 7).

> **Security:** Never commit real OTLP tokens, endpoints with embedded credentials, or passwords to git or `.env.example`. Configure secrets only in the runtime environment on VM#2 (`deploy/.env.worker` / compose runtime env).

---

## 1. Environment Variables (Names Only)

When the OpenTelemetry SDK is registered in `backend/src/telemetry.ts` and the worker entrypoint (`pa5-interfaces.md` Section 7.1), telemetry stays disabled until `OTEL_EXPORTER_OTLP_ENDPOINT` is set.

Set these variables in the VM#2 runtime environment:

| Variable                      | Purpose                                                  | Typical Value / Example                                |
| :---------------------------- | :------------------------------------------------------- | :----------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Grafana Cloud OTLP gateway URL                           | `https://otlp-gateway-prod-<region>.grafana.net/otlp`  |
| `OTEL_EXPORTER_OTLP_HEADERS`  | Basic auth header with Grafana instance ID and API token | `Authorization=Basic <base64-instanceId-token>`        |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | OTLP transport                                           | `http/protobuf`                                        |
| `OTEL_SERVICE_NAME`           | Service label per container                              | `leetkob-backend` (backend), `leetkob-worker` (worker) |
| `OTEL_RESOURCE_ATTRIBUTES`    | Optional resource tags                                   | `deployment.environment=production`                    |

---

## 2. Grafana Cloud Free Stack Setup

1. Create or open a Grafana Cloud Free stack.
2. Open **Connections -> Add new connection -> OpenTelemetry (OTLP)** (or **Administration -> Access Policies**).
3. Create an API token scoped to write metrics, traces, and logs (`metrics:write`, `traces:write`, `logs:write`).
4. Copy the stack's OTLP Gateway URL and encoded `Authorization=Basic ...` header into the VM#2 environment (never commit these values).
5. Restart `backend` and `worker` with Docker Compose and verify incoming series/traces in **Explore** filtering by `service_name` (`leetkob-backend`, `leetkob-worker`).
6. Create a read-only viewer account or shared read-only dashboard link and record it in the team's private `ACCESS.md` (gitignored).

---

## 3. Six Required Dashboard Panels

Create one Grafana dashboard (`LeeTKOB Production Overview`) with the six panels from `docs/contract/pa5-interfaces.md` Section 7.3:

| #   | Panel                            | Metric / Signal                                                                | Notes / Query Focus                                                                                              |
| :-- | :------------------------------- | :----------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| 1   | **Request Rate**                 | HTTP span / server request counter (`http.server.request.duration` count rate) | `sum by (http_route, http_response_status_code) (rate(http_server_request_duration_milliseconds_count[5m]))`     |
| 2   | **Latency (p95)**                | `http.server.request.duration`                                                 | `histogram_quantile(0.95, sum by (le, http_route) (rate(http_server_request_duration_milliseconds_bucket[5m])))` |
| 3   | **5xx Error Rate**               | HTTP responses with `5xx` status                                               | Ratio of `http_response_status_code=~"5.."` request rate over total request rate                                 |
| 4   | **Queue Depth & Oldest Age**     | `leetkob.queue.depth`, `leetkob.queue.oldest_age`                              | Plotted from backend observable gauges (`unit: 1` and `unit: s`) to spot queue buildup early                     |
| 5   | **Judge Duration & Model Calls** | `leetkob.judge.duration`, `leetkob.model.calls`                                | p95/p99 end-to-end judge time (`histogram_quantile(0.95, ...)`) + model call success vs error rate               |
| 6   | **Lab Spend (USD)**              | `leetkob.lab.spend` (`lab_id` attribute)                                       | Current cost per lab (`model_calls.costUsd` + unsettled `spend_reservations`) against `CHECKER_LAB_COST_CAP_USD` |

> All custom attributes use low-cardinality labels (`lab_id`, `result`, `provider`, `status`). Never attach `submissionId` or student identity to metrics.

---

## 4. SLO & Alert Rules

### SLO Definition

- **Target:** **95% of submissions are judged within 60 seconds** (`p95(leetkob.judge.duration) <= 60s`).
- Measured via the worker's `leetkob.judge.duration` histogram (`end_to_end` from `createdAt` / `claim` completion; track `leetkob.queue.oldest_age` alongside it so queuing time is never hidden).

### Recommended Grafana Alert Rules

1. **Judging Latency / SLO Burn (`Severity: Warning -> Critical`)**
   - Condition: `leetkob.queue.oldest_age > 60` OR `p95(leetkob.judge.duration) > 60s` for `5m`.
2. **Stalled Worker / Queue Backlog (`Severity: Critical`)**
   - Condition: `leetkob.queue.depth > 0` AND `leetkob.queue.oldest_age > 120` for `5m`.
3. **API 5xx Spike (`Severity: Critical`)**
   - Condition: 5xx fraction > `5%` over `5m`.
4. **Lab Spend Approaching Cap (`Severity: Warning`)**
   - Condition: `leetkob.lab.spend >= 0.8 * CHECKER_LAB_COST_CAP_USD` (default `$2.40` on `$3.00` cap).
