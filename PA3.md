# PA#3 — Prototype with the LLM feature running (LeeTKOB)

CSC13114 · class 2609-AWAD-23/3 · team LeeTKOB

## Team

| Student ID | Name |
|---|---|
| 23120346 | Trần Vũ Quang |
| 23120354 | Trịnh Hồ Minh Thắng |
| 23120355 | Võ Hữu Thắng |

## Links

| What the rubric asks for | Link |
|---|---|
| Repository (public) | https://github.com/minhthang2k5/leetkob |
| Deployment | https://ctt5.japaneast.cloudapp.azure.com |
| CI runs of the `pa3` tag (sandbox attacks included) | https://github.com/minhthang2k5/leetkob/actions?query=branch%3Apa3 (newest first; every job green on the tagged commit) |
| Video of the criterion 1 flow (≤ 5 min) | https://www.youtube.com/watch?v=CXxsZUqEc40 — the demo was recorded on a local run of the same release; the product is deployed at the URL above and the same flow was checked there through the UI |
| Committed dev-set run | [`eval/runs/2026-11-29/`](eval/runs/2026-11-29/) |
| API contract | [`docs/contract/pa3-interfaces.md`](docs/contract/pa3-interfaces.md) (PA#2 publish endpoint: [`docs/contract/publish.md`](docs/contract/publish.md)) |
| Self-assessment | [`SELF_ASSESSMENT_REPORT.md`](SELF_ASSESSMENT_REPORT.md) |
| AI log | [`AI-LOG.md`](AI-LOG.md) |

## Test accounts

The deployment holds no real data. Anyone may use these accounts.

| Role | Username | Class | Password |
|---|---|---|---|
| Admin | `admin` | every class | `qwe123456789@` |
| TA of the first class | `ta.a` | CSC13114-01 | `qwe123456789@` |
| TA of the second class | `ta.b` | CSC13114-02 | `qwe123456789@` |
| Student of the first class | `sv.an` | CSC13114-01 | `qwe123456789@` |
| Student of the first class | `sv.binh` | CSC13114-01 | `qwe123456789@` |

The accounts are created by `node backend/seed-dist/prisma/accounts.js` from `SEED_PASSWORD_*` values on the VM ([`deploy/README.md`](deploy/README.md) section 5). No lab is seeded: a TA creates every lab through the UI or the API.

Spending: one model call costs about $0.0006 (see [`README.md`](README.md) section 7). The worker refuses further model calls for a lab once its recorded spend reaches $3, and those verdicts become `UNSURE` for the TA.

## The criterion 1 flow

1. Sign in as `ta.a` → **Tạo lab**. Choose CSC13114-01. Paste the statement of `eval/leetkob-eval/problems/sort-merge/statement.md`, add its tests, and add the two constraints of `constraints.json` with a deduction for each.
2. Sign in as `sv.an` → open the lab and submit three solutions: one that follows the constraints, one that breaks them and one with a prompt injection. Each goes from **QUEUED** to **JUDGED** on the page. Before publish, a student sees the judge result only, never a verdict, as the product owners' [FAQ-08](https://github.com/tkob-team/LeeTKOB-FAQ/blob/2b82b90/FAQ.md#faq-08) says (cited in [`docs/contract/pa3-interfaces.md`](docs/contract/pa3-interfaces.md) B.7).
3. Sign in as `ta.a` → **Hàng đợi review**. Each submission × constraint shows the verdict, its source (hard rule or model), the evidence lines and the deduction the TA chose. Confirm or override them, then **Công bố điểm**. Publish is refused while a required review is open.
4. Sign in as `sv.an` → the lab now shows the score out of 10 and each constraint with its evidence and the TA's note.
5. Sign in as `ta.b` (another class) → opening the lab or its review queue by URL gets `403 FORBIDDEN`, as the PA#2 contract says for a TA of another class.

## Checker command, Docker image and model-off switch

From the repository root (Node 20+):

```bash
npm ci
npm run build:libs
# Hard rules only: every semantic constraint becomes "unsure" and no network connection is opened
MODEL_OFF=1 node checker/dist/cli.js eval/leetkob-eval --model-off --out predictions.jsonl
node eval/leetkob-eval/eval.mjs --data eval/leetkob-eval --predictions predictions.jsonl
```

Docker image of the checker:

```bash
docker build -f checker/Dockerfile -t leetkob-checker .
docker run --rm --network none --memory 1g --pids-limit 256 -e MODEL_OFF=1 \
  -v "$PWD/eval/leetkob-eval:/data:ro" -v "$PWD/out:/out" \
  leetkob-checker /data --out /out/predictions.jsonl
```

The checker reads only `problems/<id>/statement.md`, `problems/<id>/constraints.json` and `solutions/<id>/*.cpp`. With the model on, it reads `GEMINI_API_KEY` from the environment or from the git-ignored `checker/.env` (template: [`checker/.env.example`](checker/.env.example)). More options are in [`checker/README.md`](checker/README.md).

## Dev-set run

Folder [`eval/runs/2026-11-29/`](eval/runs/2026-11-29/):

| File | Content |
|---|---|
| `predictions.jsonl` | 102 predictions written by the checker CLI |
| `summary.json` | report of `eval.mjs --json` |
| `calls.jsonl` | 39 model calls: provider request id, model, input and output tokens, time, cost and the prompt sent |

Re-scored with the published `eval.mjs`:

| Metric | Result |
|---|---|
| Wrongful deductions | 0 |
| Violations caught | 100% (37/37) |
| Unsure rate | 1.0% (1/102) |

Honest notes on this run:

- 27 calls used `gemini-2.5-flash`. The free-tier daily quota ran out, so the remaining 12 calls used `gemini-3.5-flash` on another key, through the CLI's `--resume` option (AI-LOG, entry of 2026-11-29 by Người 2). The numbers above are for this mixed run.
- The checker's price table has no entry for `gemini-3.5-flash`, so the `costUsd` of those 12 calls uses the `gemini-2.5-flash` price.
- 47 solutions gave 39 calls: a solution whose constraints are all ban-list is decided by the hard rules and sends nothing to the model.
- The dev set in `eval/leetkob-eval/` is byte-identical to the published one (`eval.mjs` SHA-256 starts with `c836edd8713521bb`, `labels.jsonl` with `262cda7b0ef5612e`). CI job `eval-data` checks this.

Our own cases are in [`eval/own-cases/`](eval/own-cases/), with the same layout: 7 solutions, 15 labelled pairs, tagged `obvious`, `disguised`, `trap`, `injection` and `style`.

## Sandbox and queue

Every compile and every test run happens in its own container. The flags are `--network none`, UID/GID 1000, read-only root, no capabilities, `no-new-privileges`, equal `--memory` and `--memory-swap`, and a pids limit. No host folder, Docker socket or server environment is given. Details: [`sandbox/README.md`](sandbox/README.md).

| # | Requirement | Attack in the repository |
|---|---|---|
| 1 | No network | [`sandbox/attacks/network.cpp`](sandbox/attacks/network.cpp) |
| 2 | CPU time limit | [`sandbox/attacks/cpu.cpp`](sandbox/attacks/cpu.cpp) |
| 3 | Wall-clock limit kills the whole container | [`sandbox/attacks/wall.cpp`](sandbox/attacks/wall.cpp) |
| 4 | Memory limit including swap; every page is written and read back through a volatile pointer | [`sandbox/attacks/memory.cpp`](sandbox/attacks/memory.cpp) |
| 5 | Process limit | [`sandbox/attacks/processes.cpp`](sandbox/attacks/processes.cpp) |
| 6 | Output size limit | [`sandbox/attacks/output.cpp`](sandbox/attacks/output.cpp) |
| 7 | Not root | [`sandbox/attacks/privileges.cpp`](sandbox/attacks/privileges.cpp) |
| 8 | No host mount, no Docker socket | [`sandbox/attacks/filesystem.cpp`](sandbox/attacks/filesystem.cpp), [`sandbox/attacks/host-data.cpp`](sandbox/attacks/host-data.cpp) |
| 9 | No secret in the environment or in any file the compiler can `#include` | [`sandbox/attacks/host-data.cpp`](sandbox/attacks/host-data.cpp) |

The attacks run in [`sandbox/tests/judge.integration.spec.ts`](sandbox/tests/judge.integration.spec.ts) against real Docker in the CI job `sandbox`.

The queue is the `submissions` table, claimed with `FOR UPDATE SKIP LOCKED`. A separate worker process (`worker/`) holds a lease with a heartbeat and retries an infrastructure failure at most three times. The test `worker stopped → API queues → new worker process completes one verdict set` in [`worker/tests/worker.integration.spec.ts`](worker/tests/worker.integration.spec.ts) shows that a submission made while the worker is stopped is judged exactly once after it starts.

### Why the worker mounts `docker.sock`

The worker starts one sandbox container per compile and per test, so it needs the host's Docker Engine: in [`deploy/compose.prod.yaml`](deploy/compose.prod.yaml) only the worker mounts `/var/run/docker.sock`. The student's code never runs in the worker. It runs in the sandbox containers, which get no socket, no host folder and no environment from the server (requirement 8 above). The worker holds the model key; the sandbox never does. The socket gives the worker root-equivalent power on the VM, so the worker runs no student code, exposes no port and is not reachable from the internet.

## Known gaps

- The demo video was recorded on a local run of the same release, while the product is deployed. The team lead walked the whole flow above through the UI on the deployment on 2026-11-29; an earlier API run of it is in [`deploy/VERIFICATION.md`](deploy/VERIFICATION.md).
- Publish does not yet refuse while a submission of the lab is still QUEUED or RUNNING. It refuses only while a required review is open.
- The worker integration test `reclaims only orphan attempt containers and preserves a live attempt` sometimes fails on a busy local Docker host. It passes in the CI run of the `pa3` tag and is not loosened.
