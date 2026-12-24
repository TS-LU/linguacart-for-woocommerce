#!/usr/bin/env bash
# Starts the throwaway shop on 127.0.0.1. Stop it with: docker stop linguacart-m0
# WITHOUT_PLUGIN=1 leaves the plugin out, for lifecycle.mjs.
# RUNNER can name a wrapper that is called in place of "docker run".
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
port="${PORT:-8377}"
docker build -q -t linguacart-m0 "$root/tests/m0" >/dev/null
run=(docker run)
[ -n "${RUNNER:-}" ] && run=("$RUNNER")
exec "${run[@]}" --rm --name linguacart-m0 -e PORT="$port" -e WITHOUT_PLUGIN="${WITHOUT_PLUGIN:-}" -p "127.0.0.1:$port:$port" \
	-v "$root:/plugin:ro" linguacart-m0 /plugin/tests/m0/start.sh
