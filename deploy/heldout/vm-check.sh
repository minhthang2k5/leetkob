#!/usr/bin/env bash
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd -- "$directory/../.." && pwd)"
private="${HOME}/leetkob-marking"
config="$private/marking.env"
image=leetkob-heldout:pa4
mode="${1:-prepare}"
if [[ "$(id -u)" == 0 ]]; then printf '%s\n' 'Run as azureuser, not root.'; exit 1; fi
cd "$root"
umask 077
mkdir -p "$private/runs"
chmod 700 "$private" "$private/runs"
if [[ "$mode" == prepare ]]; then
  revision=unknown
  if [[ -f "$root/SOURCE_SHA" ]]; then revision="$(cat "$root/SOURCE_SHA")"; fi
  [[ "$revision" == unknown || "$revision" =~ ^[a-f0-9]{12,40}$ ]] || { printf '%s\n' 'INVALID_SOURCE_SHA'; exit 1; }
  sudo docker build --label "org.opencontainers.image.revision=$revision" -f deploy/heldout/Dockerfile -t "$image" .
  sudo docker pull node:22-alpine
  if [[ ! -e "$config" ]]; then install -m 0600 "$directory/marking.env.example" "$config"; fi
  chmod 600 "$config"
  printf '%s\n' "PREPARED: standalone checker image; application/DB unchanged." "Edit privately: nano $config" "Then: bash $directory/vm-check.sh live"
  exit 0
fi
if [[ "$mode" != offline && "$mode" != live ]]; then printf '%s\n' 'Use prepare, offline or live.'; exit 1; fi
data="$(realpath -- "${2:-$root/eval/leetkob-eval}")"
[[ -d "$data/problems" && -d "$data/solutions" ]] || { printf '%s\n' 'INVALID_DATASET'; exit 1; }
if [[ "$mode" == live && ! -f "$config" ]]; then printf '%s\n' 'Missing private marking.env; run prepare first.'; exit 1; fi
out="$(mktemp -d "$private/runs/${mode}-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")"
container="leetkob-heldout-check-$(date -u +%Y%m%d%H%M%S)-$$"
cleanup() { sudo docker rm --force "$container" >/dev/null 2>&1 || :; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
flags=(--rm --pull never --name "$container" --user "$(id -u):$(id -g)" --read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64 --tmpfs /tmp:rw,nosuid,nodev,size=64m)
args=(/data --out /out/predictions.jsonl --calls-out /out/calls.jsonl)
if [[ "$mode" == offline ]]; then flags+=(--network none); args+=(--model-off)
else flags+=(--env-file "$config" --env MODEL_OFF=0 --env CHECKER_PROVIDER=gemini)
fi
printf '%s\n' "PRIVATE_OUTPUT: $out"
sudo docker image inspect "$image" --format '{"imageId":"{{.Id}}","source":"{{index .Config.Labels "org.opencontainers.image.revision"}}"}' > "$out/image.json"
sudo docker run "${flags[@]}" --mount "type=bind,src=$data,dst=/data,readonly" --mount "type=bind,src=$out,dst=/out" "$image" "${args[@]}"
# Scorer receives no API key. Exit 1 is metrics failure; do not hide it with || true.
sudo docker run --rm --pull never --network none --user "$(id -u):$(id -g)" --read-only --cap-drop ALL --security-opt no-new-privileges \
  --mount "type=bind,src=$root/eval/leetkob-eval/eval.mjs,dst=/eval.mjs,readonly" \
  --mount "type=bind,src=$data,dst=/data,readonly" --mount "type=bind,src=$out,dst=/out" \
  node:22-alpine node /eval.mjs --data /data --predictions /out/predictions.jsonl --json /out/eval-summary.json
if [[ "$mode" == live ]]; then
  sudo docker run --rm --pull never --network none --read-only --mount "type=bind,src=$out,dst=/out,readonly" --entrypoint node "$image" -e \
    'const s=require("/out/run-summary.json"); if(s.mode!=="gemini"||s.modelCalls<1||s.callsWithProviderRequestId<1)process.exit(1); console.log("LIVE_PROVIDER_EVIDENCE_OK");'
fi
printf '%s\n' "CHECK_OK: $mode; send run-summary.json and eval-summary.json only. Do not send marking.env or raw calls."
