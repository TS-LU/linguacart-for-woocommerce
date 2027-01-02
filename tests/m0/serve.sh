#!/usr/bin/env bash
# Starts the throwaway shop on 127.0.0.1. Stop it with: docker stop linguacart-m0
# WITHOUT_PLUGIN=1 leaves the plugin out, for lifecycle.mjs.
# OBJECT_CACHE=1 adds a persistent object cache (Redis).
# SHOP and PORT name a second shop next to the first. The checks and scripts read them too.
# RUNNER can name a wrapper that is called in place of "docker run".
# KEEP_SHOP leaves an exited container for CI diagnosis; the caller removes it afterwards.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
port="${PORT:-8377}"
shop="${SHOP:-linguacart-m0}"
docker build -q -t "$shop" "$root/tests/m0" >/dev/null
run=(docker run)
[ -n "${RUNNER:-}" ] && run=("$RUNNER")
remove=(--rm)
[ -z "${KEEP_SHOP:-}" ] || remove=()
exec "${run[@]}" "${remove[@]}" --name "$shop" -e PORT="$port" -e WITHOUT_PLUGIN="${WITHOUT_PLUGIN:-}" -e OBJECT_CACHE="${OBJECT_CACHE:-}" \
	-p "127.0.0.1:$port:$port" -v "$root:/plugin:ro" "$shop" /plugin/tests/m0/start.sh
