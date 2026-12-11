#!/usr/bin/env bash
# Advertises this Mac's HTTPS dev server to nearby test shells.
set -euo pipefail
cd "$(dirname "$0")/.."
branch="$(git branch --show-current)"
/usr/bin/dns-sd -R "em ($branch)" _em-dev._tcp local "${EM_DEV_PORT:-3000}" > /tmp/em-shell-bonjour.log 2>&1 &
bonjour_pid=$!
trap 'kill "$bonjour_pid" 2>/dev/null || true' EXIT
# Use the default HTTPS server: the shell trusts self-signed certificates on .local hosts only.
yarn exec vite --host --port "${EM_DEV_PORT:-3000}" --strictPort
