# LeeTKOB Observability Setup (Grafana Cloud OTLP)

This guide covers connecting the LeeTKOB backend and worker OpenTelemetry telemetry to Grafana Cloud Free and building the required dashboard panels and SLO alerts specified in `docs/contract/pa5-interfaces.md` (Section 7).

> **Security:** Never commit real OTLP tokens, endpoints with embedded credentials, or passwords to git or `.env.example`. Configure secrets only in the runtime environment on VM#2 (`deploy/.env.worker` / compose runtime env).

---

## 1. Environment Variables (Names Only)

When the OpenTelemetry SDK is registered in `backend/src/telemetry.ts` and `worker/src/telemetry.ts` (`pa5-interfaces.md` Section 7.1), telemetry stays disabled until `OTEL_EXPORTER_OTLP_ENDPOINT` is set.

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

## 3. Required Dashboard Panels (`pa5-interfaces.md` Section 7.3)

Create one Grafana dashboard (`LeeTKOB Production Overview`) covering all metrics in `docs/contract/pa5-interfaces.md` Section 7.3:

| #   | Panel                                         | Contract Metric(s) & Unit                                                                                                                  | Labels / Query Focus                                                                                                               |
| :-- | :-------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Request Rate & 5xx Error Rate**             | `http.server.request.duration` (histogram, `s`, backend)                                                                                   | Request rate by `method`, `route`, `status code`; ratio of `5xx` responses over total                                              |
| 2   | **API Latency (p95)**                         | `http.server.request.duration` (histogram, `s`, backend)                                                                                   | `histogram_quantile(0.95, ...)` in seconds grouped by route                                                                        |
| 3   | **Queue Depth & Oldest Age**                  | `leetkob.queue.depth` (gauge, backend), `leetkob.queue.oldest_age` (gauge, `s`, backend)                                                   | Live count of `QUEUED` submissions and age in seconds of the oldest waiting job                                                    |
| 4   | **Submission Latency (SLO) & Judge Duration** | `leetkob.submission.latency` (histogram, `s`, worker), `leetkob.judge.duration` (histogram, `s`, worker)                                   | End-to-end submit-to-final latency by `outcome` (`judged`, `failed`) for the SLO; sandbox judge time by `result`                   |
| 5   | **Model Calls & Unsure Share**                | `leetkob.model.duration` (histogram, `s`, checker), `leetkob.verdicts` (counter, worker)                                                   | Model call count, latency, errors/timeouts by `model`, `status`; share of `verdict="UNSURE"` by `source`                           |
| 6   | **Lab Spend vs Cost Cap**                     | `leetkob.lab.spend` (gauge, `USD`, backend), `leetkob.lab.cost_cap` (gauge, `USD`, worker), `leetkob.model.cost` (counter, `USD`, checker) | Per-lab spend (`lab_id` label only: `model_calls.costUsd` + unsettled `spend_reservations`) plotted against `leetkob.lab.cost_cap` |

> All custom attributes use low-cardinality labels (`lab_id`, `outcome`, `result`, `model`, `status`, `verdict`, `source`). No metric may carry `submissionId` or student PII (`pa5-interfaces.md` Section 7.3 & 7.5).

---

## 4. SLO & Alert Rules

### SLO Definition

- **Target:** **95% of submissions reach a final result within 60 seconds** (`p95(leetkob.submission.latency) <= 60s`).
- Measured via the worker's `leetkob.submission.latency` histogram (submit to final result, `outcome`), monitored alongside `leetkob.queue.oldest_age` so queue stalls trigger before completions finish.

### Recommended Grafana Alert Rules

1. **Submission Latency / SLO Burn (`Severity: Warning -> Critical`)**
   - Condition: `p95(leetkob.submission.latency) > 60s` OR `leetkob.queue.oldest_age > 60` for `5m`.
2. **Stalled Worker / Queue Backlog (`Severity: Critical`)**
   - Condition: `leetkob.queue.depth > 0` AND `leetkob.queue.oldest_age > 120` for `5m`.
3. **API 5xx Spike (`Severity: Critical`)**
   - Condition: 5xx fraction of `http.server.request.duration` count > `5%` over `5m`.
4. **Lab Spend Approaching Cap (`Severity: Warning`)**
   - Condition: `leetkob.lab.spend >= 0.8 * leetkob.lab.cost_cap` (default `$2.40` on `$3.00` cap).
