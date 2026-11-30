#!/usr/bin/env bash
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# Execute the audit in the existing trusted worker. Its key never goes to a new
# container, host file, command argument, frontend or student sandbox.
if ! worker="$(sudo bash "$directory/compose.sh" ps --quiet worker 2>/dev/null)"; then
  printf '%s\n' '{"task":"N1-04","status":"BLOCKED","reason":"COMPOSE_UNAVAILABLE; raw diagnostics omitted"}'
  exit 1
fi
if [[ ! "$worker" =~ ^[a-f0-9]{12,64}$ ]]; then
  printf '%s\n' '{"task":"N1-04","status":"BLOCKED","reason":"EXPECTED_ONE_RUNNING_WORKER"}'
  exit 1
fi
sudo docker exec -i "$worker" node --input-type=module - --mode vm --worker-id "$worker" < "$directory/pa4-key-audit.mjs"
