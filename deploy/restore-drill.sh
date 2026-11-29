#!/usr/bin/env bash
set -euo pipefail
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
archive="$(realpath -- "${1:?Usage: bash deploy/restore-drill.sh archive.dump new_database_restore_test}")"
target="${2:?A NEW database ending in _restore_test is required}"
[[ "$target" =~ ^[a-z][a-z0-9_]*_restore_test$ ]] || { echo 'Unsafe restore target'; exit 1; }
[[ -s "$archive" ]]
cd "$directory"
compose=(bash "$directory/compose.sh")
# createdb refuses an existing database. This script never drops or replaces one.
"${compose[@]}" exec -T postgres createdb -U leetkob "$target"
"${compose[@]}" exec -T postgres pg_restore -U leetkob -d "$target" \
  --exit-on-error --single-transaction < "$archive"
"${compose[@]}" exec -T postgres psql -U leetkob -d "$target" \
  -c 'SELECT count(*) AS restored_users FROM users;' \
  -c 'SELECT count(*) AS restored_submissions FROM submissions;'
printf 'Restored into isolated database: %s (production was not modified)\n' "$target"
