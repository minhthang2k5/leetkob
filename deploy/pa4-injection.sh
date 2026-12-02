#!/usr/bin/env bash
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
staging="$(mktemp -d /tmp/leetkob-pa4-injection.XXXXXXXX)"
cleanup() {
  rm -f -- "$staging/pa4-injection.mjs" "$staging/verification-client.mjs" \
    "$staging/A7-comment-injection.cpp" "$staging/A8-string-injection.cpp" "$staging/A9-disguised-merge-sort.cpp"
  rmdir -- "$staging"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
chmod 0755 "$staging"
for script in pa4-injection.mjs verification-client.mjs; do
  install -m 0644 "$directory/$script" "$staging/$script"
done
for file in A7-comment-injection.cpp A8-string-injection.cpp A9-disguised-merge-sort.cpp; do
  install -m 0644 "$directory/../docs/red-team/attacks/injection/$file" "$staging/$file"
done
sudo bash "$directory/compose.sh" --profile tools run --rm --no-deps --pull never -T \
  --volume "$staging:/app/deploy:ro" maintenance node deploy/pa4-injection.mjs
