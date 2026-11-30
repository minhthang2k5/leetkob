#!/usr/bin/env bash
# Fixed wrapper, never eval arbitrary shell commands or log argv containing credentials.
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec node "$directory/../run.mjs" "$@"
