#!/usr/bin/env bash
set -euo pipefail
umask 077
bundle="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
app="$HOME/leetkob"
stage="$bundle/source"
action="${1:-help}"
fail() { printf '%s\n' "UPDATE_STOPPED: $*"; exit 1; }
[[ "$action" == prepare || "$action" == activate || "$action" == rollback ]] || fail 'Use prepare, activate or rollback.'
[[ "$(id -u)" != 0 ]] || fail 'Run as azureuser, not root.'
[[ -d "$app/deploy" ]] || fail 'Unexpected deployment path.'
compose() { sudo bash "$app/deploy/compose.sh" "$@"; }
[[ -f "$app/deploy/.env" && -f "$app/deploy/.env.worker" && -f "$app/deploy/.env.accounts" ]] || fail 'Existing configuration missing.'

set_env_var() {
  local key="$1" val="$2" src="$3" dst="$4"
  if grep -q "^${key}=" "$src"; then
    sed "s|^${key}=.*|${key}=${val}|" "$src" > "$dst"
  else
    { cat "$src"; printf '%s=%s\n' "$key" "$val"; } > "$dst"
  fi
}

verify_backend_version() {
  local expected="$1"
  compose exec -T backend node -e "
    fetch('http://127.0.0.1:3000/version')
      .then((r) => { if (!r.ok) process.exit(1); return r.json(); })
      .then((d) => { if (d.commit !== process.argv[1]) { console.error(d); process.exit(1); } })
      .catch((e) => { console.error(e); process.exit(1); });
  " "$expected"
}

exec 9> "$app/deploy/.update.lock"
flock -n 9 || fail 'Another deployment update is running.'
compose config --quiet

if [[ "$action" == rollback ]]; then
  target="${2:-}"
  if [[ -z "$target" && -f "$app/deploy/.previous-release" ]]; then
    target="$(cat "$app/deploy/.previous-release")"
  fi
  [[ "$target" =~ ^[a-f0-9]{12}$ ]] || fail 'Missing or invalid rollback release tag (pass 12-char tag or keep .previous-release).'

  target_sha="${3:-}"
  if [[ -z "$target_sha" && -f "$app/deploy/.previous-release" && "$(cat "$app/deploy/.previous-release")" == "$target" && -f "$app/deploy/.previous-sha" ]]; then
    target_sha="$(cat "$app/deploy/.previous-sha")"
  fi
  if [[ -z "$target_sha" ]]; then
    target_sha="$(sudo docker image inspect "leetkob-backend:$target" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' 2>/dev/null || true)"
  fi
  [[ "$target_sha" =~ ^[a-f0-9]{40}$ ]] || target_sha="$target"

  for target_svc in backend worker web; do
    sudo docker image inspect "leetkob-$target_svc:$target" >/dev/null 2>&1 || fail "Missing local image leetkob-$target_svc:$target"
  done

  prev_env="$(mktemp "$app/deploy/.env.rollback.XXXXXX")"
  tmp1="$(mktemp "$app/deploy/.env.tmp1.XXXXXX")"
  tmp2="$(mktemp "$app/deploy/.env.tmp2.XXXXXX")"
  cp -p "$app/deploy/.env" "$prev_env"
  chmod 600 "$prev_env"
  cleanup_rb() { rm -f "$tmp1" "$tmp2" "$prev_env"; }
  trap cleanup_rb EXIT

  compose stop worker
  if sudo docker image inspect "leetkob-sandbox:$target" >/dev/null 2>&1; then
    sudo docker tag "leetkob-sandbox:$target" "leetkob-sandbox:pa3"
  fi
  set_env_var RELEASE_TAG "$target" "$app/deploy/.env" "$tmp1"
  set_env_var APP_COMMIT_SHA "$target_sha" "$tmp1" "$tmp2"
  install -m 600 "$tmp2" "$app/deploy/.env"
  compose up -d --no-build --wait --wait-timeout 180 backend worker web
  verify_backend_version "$target_sha" || printf '%s\n' 'WARN: /version did not return expected SHA (may be a pre-B1 release).'
  printf '%s\n' "$target_sha" > "$app/deploy/.source-sha"
  printf '%s\n' "$target" > "$app/deploy/.vm2-release"
  compose images backend worker web
  printf '%s\n' "ROLLBACK_OK: $target ($target_sha)"
  exit 0
fi

[[ "$bundle" == "$HOME"/leetkob-update-* ]] || fail 'Unexpected bundle path for prepare/activate.'
commit="$(cat "$bundle/commit")"
checksum="$(cat "$bundle/checksum")"
[[ "$commit" =~ ^[a-f0-9]{40}$ && "$checksum" =~ ^[a-f0-9]{64}$ ]] || fail 'Invalid manifest.'
release="${commit:0:12}"

if [[ "$action" == prepare ]]; then
  [[ ! -e "$stage" ]] || fail 'Stage already exists; use a fresh upload after prepare failure.'
  printf '%s  %s\n' "$checksum" "$bundle/source.tar" | sha256sum -c -
  # git archive comes from the checked commit, not from the local working tree.
  tar -tf "$bundle/source.tar" > "$bundle/files"
  if grep -Eq '(^/|(^|/)\.\.(/|$)|(^|/)(marking\.env|ACCESS\.md)$|\.(pem|key|dump)$)' "$bundle/files"; then fail 'Unsafe archive path.'; fi
  awk '/(^|\/)\.env($|\.)/ && !/\.example$/ {bad=1} END {exit bad}' "$bundle/files" || fail 'Private configuration in archive.'
  mkdir "$stage"
  (umask 022; tar --no-same-owner --no-same-permissions -xf "$bundle/source.tar" -C "$stage")
  if ! diff -qr "$app/backend/prisma/migrations" "$stage/backend/prisma/migrations" >/dev/null 2>&1; then
    printf '1\n' > "$bundle/migrations-changed"
  fi
  rm -f "$bundle/sandbox-image-changed"
  sandbox_note='sandbox unchanged'
  if ! diff -qr "$app/sandbox/src" "$stage/sandbox/src" >/dev/null 2>&1; then
    sandbox_note='sandbox runner changed (bundled in worker image)'
  fi
  if ! cmp -s "$app/sandbox/Dockerfile" "$stage/sandbox/Dockerfile" \
    || ! diff -qr "$app/sandbox/native" "$stage/sandbox/native" >/dev/null 2>&1 \
    || ! sudo docker image inspect "leetkob-sandbox:pa3" >/dev/null 2>&1; then
    printf '1\n' > "$bundle/sandbox-image-changed"
    sandbox_note='sandbox image rebuilt (will retag during activate)'
    sudo docker build --label "org.opencontainers.image.revision=$commit" \
      -t "leetkob-sandbox:$release" "$stage/sandbox"
  else
    sudo docker tag "leetkob-sandbox:pa3" "leetkob-sandbox:$release"
  fi
  for target in backend worker web tools; do
    sudo docker build --label "org.opencontainers.image.revision=$commit" \
      -f "$stage/deploy/Dockerfile" --target "$target" -t "leetkob-$target:$release" "$stage"
  done
  printf '%s\n' "$commit" > "$bundle/prepared"
  mig_note='schema unchanged'
  if [[ -f "$bundle/migrations-changed" ]]; then
    mig_note='new Prisma migrations detected (will apply during activate)'
  fi
  printf '%s\n' "PREPARE_OK: $commit ($mig_note; $sandbox_note); existing application/DB unchanged." "Next: bash $bundle/update-vm2.sh activate"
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
prev_release="$(sed -n 's/^RELEASE_TAG=//p' "$app/deploy/.env" | head -n1)"
prev_sha=""
if [[ -f "$app/deploy/.source-sha" ]]; then
  prev_sha="$(cat "$app/deploy/.source-sha")"
fi
compose images > "$bundle/previous-images.txt"
compose exec -T postgres pg_dump -U leetkob -d leetkob --format=custom > "$bundle/database.dump.partial"
[[ -s "$bundle/database.dump.partial" ]] || fail 'Empty DB backup; application unchanged.'
mv "$bundle/database.dump.partial" "$bundle/database.dump"

rollback_on_err() {
  trap - ERR
  printf '%s\n' 'Activation failed; attempting to restore previous image configuration.'
  install -m 600 "$bundle/previous.env" "$app/deploy/.env"
  if [[ -f "$bundle/previous-sandbox-image" ]]; then
    prev_sandbox_id="$(cat "$bundle/previous-sandbox-image")"
    if [[ -n "$prev_sandbox_id" ]]; then
      sudo docker tag "$prev_sandbox_id" "leetkob-sandbox:pa3" >/dev/null 2>&1 || true
    fi
  fi
  if compose up -d --no-build --no-deps backend worker web; then
    printf '%s\n' 'Previous image tags restored; public source remains staged version. Review before another update.'
  else
    printf '%s\n' 'ROLLBACK_FAILED: inspect service status; private backup remains in update directory.'
  fi
  exit 1
}
trap rollback_on_err ERR

compose stop worker
rm -f "$bundle/previous-sandbox-image"
if [[ -f "$bundle/sandbox-image-changed" ]] && sudo docker image inspect "leetkob-sandbox:$release" >/dev/null 2>&1; then
  prev_sandbox_id="$(sudo docker image inspect --format '{{.Id}}' "leetkob-sandbox:pa3" 2>/dev/null || true)"
  if [[ -n "$prev_sandbox_id" ]]; then
    printf '%s\n' "$prev_sandbox_id" > "$bundle/previous-sandbox-image"
    if [[ -n "$prev_release" ]] && ! sudo docker image inspect "leetkob-sandbox:$prev_release" >/dev/null 2>&1; then
      sudo docker tag "$prev_sandbox_id" "leetkob-sandbox:$prev_release" >/dev/null 2>&1 || true
    fi
  fi
  sudo docker tag "leetkob-sandbox:$release" "leetkob-sandbox:pa3"
fi
# Archive was checked before prepare. Public extraction never contains .env files.
(umask 022; tar --no-same-owner --no-same-permissions -xf "$bundle/source.tar" -C "$app")
[[ "$(grep -c '^RELEASE_TAG=' "$app/deploy/.env")" == 1 ]] || fail 'Expected exactly one RELEASE_TAG.'
set_env_var RELEASE_TAG "$release" "$app/deploy/.env" "$bundle/next.env.1"
set_env_var APP_COMMIT_SHA "$commit" "$bundle/next.env.1" "$bundle/next.env"
rm -f "$bundle/next.env.1"
install -m 600 "$bundle/next.env" "$app/deploy/.env"
# Additive-only Prisma migrations (safe for rollback); no seed, password reset, or volume deletion.
compose --profile tools run --rm --no-deps --pull never maintenance
compose up -d --no-build --wait --wait-timeout 180 backend worker web
verify_backend_version "$commit"
trap - ERR

if [[ -n "$prev_release" && "$prev_release" != "$release" ]]; then
  printf '%s\n' "$prev_release" > "$app/deploy/.previous-release"
  if [[ -n "$prev_sha" ]]; then
    printf '%s\n' "$prev_sha" > "$app/deploy/.previous-sha"
  fi
fi
printf '%s\n' "$commit" > "$app/deploy/.source-sha"
printf '%s\n' "$release" > "$app/deploy/.vm2-release"
printf '%s\n' "$commit" > "$bundle/activated"
compose images backend worker web
printf '%s\n' "ACTIVATE_OK: $commit; /version verified. Rollback command: bash $app/deploy/update-vm2.sh rollback $prev_release"
