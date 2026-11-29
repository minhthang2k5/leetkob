#!/usr/bin/env bash
set -euo pipefail
[[ "$EUID" -eq 0 ]] || { echo 'Run with sudo'; exit 1; }
swap_path=/swapfile-leetkob
if [[ -e "$swap_path" ]]; then
  echo 'Swap file already exists; inspect swapon --show rather than overwriting it.'
  exit 1
fi
# Fixed new path, never repurpose an existing file/device.
fallocate -l 2G "$swap_path"
chmod 600 "$swap_path"
mkswap "$swap_path"
swapon "$swap_path"
if ! grep -q '^/swapfile-leetkob ' /etc/fstab; then
  printf '/swapfile-leetkob none swap sw 0 0\n' >> /etc/fstab
fi
swapon --show
