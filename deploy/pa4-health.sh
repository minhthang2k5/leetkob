#!/usr/bin/env bash
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# Stage public scripts only. Never mount deploy/ with its .env.worker into tools.
staging="$(mktemp -d /tmp/leetkob-pa4-health.XXXXXXXX)"
cleanup() {
  rm -f -- "$staging/pa4-health.mjs" "$staging/pa4-health-core.mjs" "$staging/verification-client.mjs"
  rmdir -- "$staging"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
chmod 0755 "$staging"
for script in pa4-health.mjs pa4-health-core.mjs verification-client.mjs; do
  install -m 0644 "$directory/$script" "$staging/$script"
done
sudo bash "$directory/compose.sh" --profile tools run --rm --no-deps --pull never -T \
  --volume "$staging:/app/deploy:ro" maintenance node deploy/pa4-health.mjs "$@"
