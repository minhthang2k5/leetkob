#!/usr/bin/env bash
set -euo pipefail
umask 077
directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$directory"
mkdir -p backups
backup_dir="$(realpath backups)"
archive="$backup_dir/leetkob-$(date -u +%Y%m%dT%H%M%S)-$$.dump"
trap 'rm -f -- "$archive.partial"' EXIT
bash "$directory/compose.sh" exec -T postgres \
  pg_dump -U leetkob -d leetkob --format=custom > "$archive.partial"
[[ -s "$archive.partial" ]]
mv -- "$archive.partial" "$archive"
# Filenames originate only from this fixed directory and bounded naming convention.
mapfile -t copies < <(find "$backup_dir" -maxdepth 1 -type f -name 'leetkob-*.dump' -printf '%f\n' | sort -r)
for ((i=7; i<${#copies[@]}; i++)); do
  rm -- "$backup_dir/${copies[i]}"
done
printf 'Backup created: %s\n' "$archive"
