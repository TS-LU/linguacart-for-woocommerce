#!/usr/bin/env bash
# Runs WordPress Plugin Check on the shipped files in the running test shop: in the container of
# tests/m0/serve.sh, or directly where there is no Docker and tests/m0/start.sh runs in place.
# Fails on any error.
set -euo pipefail
cd "$(dirname "$0")/.."
shop="${SHOP:-linguacart-m0}"
./scripts/build-zip.sh >/dev/null
if command -v docker >/dev/null; then
	in_shop() { docker exec "$shop" "$@"; }
	copy_in() { docker cp "$1" "$shop:$2"; }
else
	# Without Docker this works on /var/www/html, so it must be the test shop of tests/m0/start.sh.
	if [ ! -f /tmp/seed.json ]; then
		echo "No test shop here, refusing to install Plugin Check into /var/www/html" >&2
		exit 1
	fi
	in_shop() { "$@"; }
	copy_in() { cp -r "$1" "$2"; }
fi
wpc() { in_shop wp --allow-root --path=/var/www/html "$@"; }
wpc plugin install plugin-check --version=2.2.0 --activate >/dev/null 2>&1
in_shop rm -rf /tmp/check
in_shop mkdir -p /tmp/check
copy_in build/linguacart-for-woocommerce /tmp/check/linguacart-for-woocommerce
# A run that breaks must not count as "no errors".
report="$(wpc plugin check "${CHECK_PATH:-/tmp/check/linguacart-for-woocommerce}" --format=csv 2>/dev/null)"
printf '%s\n' "$report"
if printf '%s\n' "$report" | grep -q ',ERROR,'; then
	echo "Plugin Check: errors found" >&2
	exit 1
fi
echo "Plugin Check: no errors"
