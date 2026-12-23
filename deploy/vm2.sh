#!/usr/bin/env bash
# User-run VM2 helper. No automatic migration from VM1, reset or volume deletion.
set -euo pipefail
umask 077
action="${1:-help}"
app="$HOME/leetkob"
fail() { echo "ERROR: $*" >&2; exit 1; }
compose() { sudo bash deploy/compose.sh "$@"; }
plain_value() { local name="$1"; sed -n "s/^$name=//p" deploy/.env; }
set_value() {
  local file="$1" name="$2" value="$3" line found=0 temp_file
  temp_file=$(mktemp "${file}.XXXXXX")
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == "$name="* ]]; then
      printf '%s=%s\n' "$name" "$value" >> "$temp_file"
      found=1
    else
      printf '%s\n' "$line" >> "$temp_file"
    fi
  done < "$file"
  if [[ "$found" == 0 ]]; then printf '%s=%s\n' "$name" "$value" >> "$temp_file"; fi
  chmod 600 "$temp_file"
  mv -f -- "$temp_file" "$file"
}
if [[ "$action" == unpack ]]; then
  [[ $# == 5 ]] || fail 'unpack needs archive, checksum, release and DNS'
  archive="$HOME/$2"; checksum="$3"; release="$4"; site="$5"
  [[ "$2" =~ ^leetkob-vm2-[a-f0-9]{12}-[a-f0-9]{32}/source.tar$ ]] || fail 'Invalid archive path'
  [[ "$checksum" =~ ^[a-f0-9]{64}$ && "$release" =~ ^[a-f0-9]{12}$ ]] || fail 'Invalid checksum/release'
  [[ "$site" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || fail 'Invalid DNS'
  printf '%s  %s\n' "$checksum" "$archive" | sha256sum -c -
  [[ ! -d "$app" || -z "$(ls -A "$app")" ]] || fail '~/leetkob is not empty; refusing to overwrite an existing deployment'
  mkdir -p "$app"
  chmod 700 "$app"
  # Public source must be readable by the non-root container user after Docker COPY.
  # Keep the restrictive umask for credentials, but not for archive extraction.
  (umask 022; tar --no-same-owner --no-same-permissions -xf "$archive" -C "$app")
  install -m 700 "${BASH_SOURCE[0]}" "$app/deploy/vm2.sh"
  printf '%s\n' "$release" > "$app/deploy/.vm2-release"
  printf '%s\n' "$site" > "$app/deploy/.vm2-site"
  echo 'UPLOAD_OK: source verified and installed in ~/leetkob'
  exit 0
fi
if [[ "$action" == help ]]; then
  echo 'Usage: bash ~/leetkob/deploy/vm2.sh {prepare|repair-source SHA256|start-new|gemini|fitai|status}'
  echo 'prepare: install Docker if missing, create private config, build sequentially; no database changes'
  echo 'repair-source SHA256: restore archived application source permissions; preserves .env files and database'
  echo 'start-new: explicitly initialize a NEW database and five demo accounts, then start the app'
  echo 'gemini: enter a key privately, check model-list API and enable Gemini with an explicit model'
  echo 'fitai: enter a FIT-AI key privately, check /models API and enable OpenAI-compatible provider (e.g. Qwen-27B)'
  exit 0
fi
[[ -d "$app/deploy" ]] || fail 'Upload the source first'
cd "$app"
case "$action" in
  repair-source)
    [[ "${2:-}" =~ ^[a-fA-F0-9]{64}$ ]] || fail 'Provide the original source SHA256 printed during upload'
    expected_checksum="${2,,}"
    release=$(<deploy/.vm2-release)
    [[ "$release" =~ ^[a-f0-9]{12}$ ]] || fail 'Invalid saved release'
    matched_archive=''
    for candidate in "$HOME"/leetkob-vm2-"$release"-*/source.tar; do
      [[ -f "$candidate" ]] || continue
      actual_checksum=$(sha256sum "$candidate")
      if [[ "${actual_checksum%% *}" == "$expected_checksum" ]]; then matched_archive="$candidate"; break; fi
    done
    [[ -n "$matched_archive" ]] || fail 'No original uploaded archive matches this checksum'
    # Restore only the public application inputs copied into images. None of the
    # deploy/.env* files, helper markers, volumes or account passwords are touched.
    (umask 022; tar --no-same-owner --no-same-permissions -xf "$matched_archive" -C "$app" \
      package.json package-lock.json shared sandbox checker worker backend frontend \
      deploy/smoke.mjs deploy/Caddyfile)
    echo 'SOURCE_PERMISSIONS_REPAIRED: run prepare again to rebuild images, then retry start-new'
    ;;
  prepare)
    . /etc/os-release
    [[ "$ID" == ubuntu && ( "$VERSION_ID" == 22.04 || "$VERSION_ID" == 24.04 ) ]] || fail 'Ubuntu 22.04/24.04 required'
    [[ "$(uname -m)" == x86_64 ]] || fail 'x64 required'
    if ! command -v docker >/dev/null; then sudo bash deploy/bootstrap-ubuntu.sh; fi
    sudo docker compose version
    [[ "$(sudo docker info --format '{{.CgroupVersion}}')" == 2 ]] || fail 'cgroup v2 required'
    release=$(<deploy/.vm2-release); site=$(<deploy/.vm2-site)
    if [[ ! -e deploy/.env && ! -e deploy/.env.worker && ! -e deploy/.env.accounts ]]; then
      docker_gid=$(stat -c '%g' /var/run/docker.sock)
      # Trusted configuration tool; this is NOT the student sandbox.
      sudo docker run --rm --user "$(id -u):$(id -g)" \
        --mount "type=bind,src=$PWD/deploy,dst=/work" -w /work \
        node:20-bookworm-slim node init-env.mjs "$site" "$release" "$docker_gid"
    fi
    for file in deploy/.env deploy/.env.worker deploy/.env.accounts; do
      [[ -f "$file" ]] || fail 'Incomplete existing config; do not regenerate credentials'
      chmod 600 "$file"
    done
    [[ "$(plain_value RELEASE_TAG)" == "$release" && "$(plain_value SITE_ADDRESS)" == "$site" ]] || fail 'Existing release/DNS differs; review config manually'
    set_value deploy/.env DEPLOY_SMALL 0
    compose --profile tools config --quiet
    for service in backend worker web maintenance; do compose --profile tools build "$service"; done
    sudo docker build -t leetkob-sandbox:pa3 sandbox
    # Verify the same non-root user can actually read build artifacts before DB startup.
    compose --profile tools run --rm --no-deps --pull never -T maintenance node -e \
      'const fs=require("node:fs"); for(const p of ["package.json","backend/package.json","backend/seed-dist/prisma/accounts.js","worker/dist/main.js","checker/dist/index.js"]) fs.accessSync(p,fs.constants.R_OK); console.log("NON_ROOT_READ_OK")'
    echo 'PREPARE_OK: images built; database and app have not been initialized by this step'
    echo 'Send this output before migrating VM1 data. For a NEW empty demo, use: bash deploy/vm2.sh start-new'
    ;;
  start-new)
    [[ -f deploy/.env ]] || fail 'Run prepare first'
    # A pre-existing volume may contain a restored database. Never seed it automatically.
    if sudo docker volume inspect leetkob-prod_pgdata >/dev/null 2>&1 && [[ ! -f deploy/.vm2-new-database ]]; then
      fail 'Existing database volume detected. Refusing new-database initialization'
    fi
    [[ "$(plain_value MODEL_OFF)" == 1 ]] || fail 'Initial startup requires MODEL_OFF=1'
    touch deploy/.vm2-new-database
    compose up -d --no-build --wait postgres
    compose --profile tools run --rm --pull never maintenance
    if [[ ! -f deploy/.vm2-accounts-ready ]]; then
      compose --profile tools run --rm --pull never maintenance node backend/seed-dist/prisma/accounts.js
      touch deploy/.vm2-accounts-ready
    fi
    compose up -d --no-build --wait backend worker web
    site=$(plain_value SITE_ADDRESS)
    curl --fail --retry 10 --retry-delay 3 --retry-connrefused "https://$site/health"
    printf '\nSTART_OK: https://%s (MODEL_OFF=1)\n' "$site"
    echo 'Read passwords privately with: nano ~/leetkob/deploy/.env.accounts'
    ;;
  gemini)
    [[ -f deploy/.env.worker ]] || fail 'Run prepare first'
    read -r -s -p 'Gemini API key (hidden): ' gemini_key
    printf '\n'
    [[ -n "$gemini_key" && "$gemini_key" != *[[:space:]]* ]] || fail 'Key must be nonempty with no whitespace'
    read -r -p 'Exact Gemini model ID (no models/ prefix, cannot be blank): ' gemini_model
    [[ "$gemini_model" =~ ^gemini-[a-zA-Z0-9._-]+$ ]] || fail 'A nonempty Gemini model ID is required'
    set_value deploy/.env.worker GEMINI_API_KEY "$gemini_key"
    set_value deploy/.env.worker GEMINI_MODEL "$gemini_model"
    unset gemini_key
    # Read-only metadata request. Key stays in the trusted worker environment.
    # Listing models does not guarantee a generateContent call will succeed.
    compose run --rm --no-deps --pull never -T worker node --input-type=module - <<'JS'
const key = process.env.GEMINI_API_KEY;
try {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', {
    headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(body.error?.message ?? '').replaceAll(key, '[REDACTED]');
    console.error(JSON.stringify({ httpStatus: response.status, status: body.error?.status, message }));
    process.exit(1);
  }
  const available = body.models?.some(m => m.name === `models/${process.env.GEMINI_MODEL}` && m.supportedGenerationMethods?.includes('generateContent'));
  if (!available) {
    console.error('Selected model is not listed with generateContent support. Available model IDs:');
    console.error(body.models?.filter(m => m.supportedGenerationMethods?.includes('generateContent')).map(m => m.name.replace(/^models\//, '')).join('\n'));
    process.exit(1);
  }
  console.log(`MODEL_LIST_OK: ${process.env.GEMINI_MODEL}`);
} catch (error) { console.error(`Metadata request failed: ${error.name}`); process.exit(1); }
JS
    set_value deploy/.env CHECKER_PROVIDER gemini
    set_value deploy/.env MODEL_OFF 0
    compose up -d --no-build --force-recreate worker
    echo 'GEMINI_CONFIGURED: metadata check passed. Submit a real demo solution to verify generation and verdicts.'
    ;;
  fitai)
    [[ -f deploy/.env.worker ]] || fail 'Run prepare first'
    read -r -s -p 'FIT-AI API key (hidden): ' fitai_key
    printf '\n'
    [[ -n "$fitai_key" && "$fitai_key" != *[[:space:]]* ]] || fail 'Key must be nonempty with no whitespace'
    read -r -p 'FIT-AI Base URL [https://api-fit.hcmus.edu.vn/v1]: ' fitai_url
    fitai_url="${fitai_url:-https://api-fit.hcmus.edu.vn/v1}"
    [[ "$fitai_url" =~ ^https://[a-zA-Z0-9._:/-]+$ ]] || fail 'A valid https:// Base URL is required'
    read -r -p 'FIT-AI model ID [Qwen-27B]: ' fitai_model
    fitai_model="${fitai_model:-Qwen-27B}"
    [[ "$fitai_model" =~ ^[a-zA-Z0-9._:/-]+$ ]] || fail 'A nonempty model ID is required'
    set_value deploy/.env.worker FITAI_API_KEY "$fitai_key"
    set_value deploy/.env.worker FITAI_BASE_URL "$fitai_url"
    set_value deploy/.env.worker FITAI_MODEL "$fitai_model"
    unset fitai_key
    compose run --rm --no-deps --pull never -T worker node --input-type=module - <<'JS'
const key = process.env.FITAI_API_KEY;
const base = (process.env.FITAI_BASE_URL || 'https://api-fit.hcmus.edu.vn/v1').replace(/\/+$/, '');
const model = process.env.FITAI_MODEL || 'Qwen-27B';
try {
  const response = await fetch(`${base}/models`, {
    headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = String(body.error?.message ?? '').replaceAll(key, '[REDACTED]');
    console.error(JSON.stringify({ httpStatus: response.status, message }));
    process.exit(1);
  }
  const ids = (body.data || []).map((m) => m.id);
  if (ids.length > 0 && !ids.includes(model)) {
    console.error('Selected model is not listed. Available models:', ids.join(', '));
    process.exit(1);
  }
  console.log(`FITAI_MODEL_OK: ${model}`);
} catch (error) { console.error(`Metadata request failed: ${error.name}`); process.exit(1); }
JS
    set_value deploy/.env CHECKER_PROVIDER fitai
    set_value deploy/.env MODEL_OFF 0
    compose up -d --no-build --force-recreate worker
    echo 'FITAI_CONFIGURED: metadata check passed and worker restarted with CHECKER_PROVIDER=fitai.'
    ;;
  status)
    compose ps
    site=$(plain_value SITE_ADDRESS)
    curl --fail --max-time 15 "https://$site/health"
    printf '\n'
    ;;
  *) fail "Unknown action: $action" ;;
esac
