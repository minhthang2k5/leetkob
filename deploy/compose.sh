#!/usr/bin/env bash
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$directory"
files=(-f compose.prod.yaml)
# Same profile is used for start/stop, backup, restore and one-off tools.
if grep -qE '^DEPLOY_SMALL=1[[:space:]]*$' .env; then
  files+=(-f compose.small.yaml)
fi
exec docker compose --env-file .env "${files[@]}" "$@"
