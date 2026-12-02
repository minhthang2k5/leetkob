#!/usr/bin/env bash
set -euo pipefail
umask 077
bundle="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
app="$HOME/leetkob"
stage="$bundle/source"
action="${1:-help}"
fail() { printf '%s\n' "UPDATE_STOPPED: $*"; exit 1; }
[[ "$action" == prepare || "$action" == activate ]] || fail 'Use prepare or activate.'
[[ "$(id -u)" != 0 ]] || fail 'Run as azureuser, not root.'
[[ "$bundle" == "$HOME"/leetkob-update-* && -d "$app/deploy" ]] || fail 'Unexpected deployment path.'
commit="$(cat "$bundle/commit")"
checksum="$(cat "$bundle/checksum")"
[[ "$commit" =~ ^[a-f0-9]{40}$ && "$checksum" =~ ^[a-f0-9]{64}$ ]] || fail 'Invalid manifest.'
release="${commit:0:12}"
compose() { sudo bash "$app/deploy/compose.sh" "$@"; }
[[ -f "$app/deploy/.env" && -f "$app/deploy/.env.worker" && -f "$app/deploy/.env.accounts" ]] || fail 'Existing configuration missing.'
exec 9> "$app/deploy/.update.lock"
flock -n 9 || fail 'Another deployment update is running.'
compose config --quiet

if [[ "$action" == prepare ]]; then
  [[ ! -e "$stage" ]] || fail 'Stage already exists; use a fresh upload after prepare failure.'
  printf '%s  %s\n' "$checksum" "$bundle/source.tar" | sha256sum -c -
  # git archive comes from the checked commit, not from the local working tree.
  tar -tf "$bundle/source.tar" > "$bundle/files"
  if grep -Eq '(^/|(^|/)\.\.(/|$)|(^|/)marking\.env$|\.(pem|key|dump)$)' "$bundle/files"; then fail 'Unsafe archive path.'; fi
  awk '/(^|\/)\.env($|\.)/ && !/\.example$/ {bad=1} END {exit bad}' "$bundle/files" || fail 'Private configuration in archive.'
  mkdir "$stage"
  (umask 022; tar --no-same-owner --no-same-permissions -xf "$bundle/source.tar" -C "$stage")
  cmp -s "$app/backend/prisma/schema.prisma" "$stage/backend/prisma/schema.prisma" || fail 'Schema changed; review migration before deploying.'
  diff -qr "$app/backend/prisma/migrations" "$stage/backend/prisma/migrations" >/dev/null || fail 'Migrations changed; review before deploying.'
  # Keep the active sandbox tag unchanged in this bounded application update.
  diff -qr "$app/sandbox/src" "$stage/sandbox/src" >/dev/null || fail 'Sandbox changed; separate sandbox rollout required.'
  cmp -s "$app/sandbox/Dockerfile" "$stage/sandbox/Dockerfile" || fail 'Sandbox image changed; separate rollout required.'
  diff -qr "$app/sandbox/native" "$stage/sandbox/native" >/dev/null || fail 'Sandbox supervisor changed; separate rollout required.'
  for target in backend worker web tools; do
    sudo docker build --label "org.opencontainers.image.revision=$commit" \
      -f "$stage/deploy/Dockerfile" --target "$target" -t "leetkob-$target:$release" "$stage"
  done
  printf '%s\n' "$commit" > "$bundle/prepared"
  printf '%s\n' "PREPARE_OK: $commit; existing application/DB unchanged." "Next: bash $bundle/update-vm2.sh activate"
  exit 0
fi

[[ -f "$bundle/prepared" && "$(cat "$bundle/prepared")" == "$commit" ]] || fail 'Run prepare successfully first.'
[[ ! -e "$bundle/activated" ]] || fail 'This update was already activated.'
printf '%s  %s\n' "$checksum" "$bundle/source.tar" | sha256sum -c -
for target in backend worker web tools; do
  [[ "$(sudo docker image inspect "leetkob-$target:$release" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" == "$commit" ]] || fail 'Prepared image revision mismatch.'
done
# Private config backup is local only; never print its contents or copy it to source.
cp -p "$app/deploy/.env" "$bundle/previous.env"
chmod 600 "$bundle/previous.env"
compose images > "$bundle/previous-images.txt"
compose exec -T postgres pg_dump -U leetkob -d leetkob --format=custom > "$bundle/database.dump.partial"
[[ -s "$bundle/database.dump.partial" ]] || fail 'Empty DB backup; application unchanged.'
mv "$bundle/database.dump.partial" "$bundle/database.dump"
rollback() {
  trap - ERR
  printf '%s\n' 'Activation failed; attempting to restore previous image configuration.'
  install -m 600 "$bundle/previous.env" "$app/deploy/.env"
  if compose up -d --no-build --no-deps backend worker web; then
    printf '%s\n' 'Previous image tags restored; public source remains staged version. Review before another update.'
  else
    printf '%s\n' 'ROLLBACK_FAILED: inspect service status; private backup remains in update directory.'
  fi
  exit 1
}
trap rollback ERR
compose stop worker
# Archive was checked before prepare. Public extraction never contains .env files.
(umask 022; tar --no-same-owner --no-same-permissions -xf "$bundle/source.tar" -C "$app")
[[ "$(grep -c '^RELEASE_TAG=' "$app/deploy/.env")" == 1 ]] || fail 'Expected exactly one RELEASE_TAG.'
sed "s/^RELEASE_TAG=.*/RELEASE_TAG=$release/" "$app/deploy/.env" > "$bundle/next.env"
install -m 600 "$bundle/next.env" "$app/deploy/.env"
# No seed, password reset, volume deletion or migration in this schema-identical update.
compose up -d --no-build --wait --wait-timeout 180 backend worker web
trap - ERR
printf '%s\n' "$commit" > "$app/deploy/.source-sha"
printf '%s\n' "$release" > "$app/deploy/.vm2-release"
printf '%s\n' "$commit" > "$bundle/activated"
compose images worker
printf '%s\n' "ACTIVATE_OK: $commit; now run bash $app/deploy/pa4-key-audit.sh"
