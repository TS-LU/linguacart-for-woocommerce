#!/usr/bin/env bash
# Replaces the test shop with a fresh one in the background and waits until it answers. For CI.
set -euo pipefail
cd "$(dirname "$0")/.."
shop="${SHOP:-linguacart-m0}"
# A left-over shop would be checked instead of this commit.
docker rm --force --volumes "$shop" >/dev/null 2>&1 || true
tests/m0/serve.sh > shop.log 2>&1 &
pid=$!
for _ in $(seq 1 300); do
	kill -0 "$pid" 2>/dev/null || break
	curl -sf -o /dev/null "http://127.0.0.1:${PORT:-8377}/produkt/testbuch/" && exit 0
	sleep 2
done
cat shop.log
exit 1
