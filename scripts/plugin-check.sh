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
# Runtime checks in 2.2.0 need an active installed plugin and the early CLI bootstrap.
# Snapshot the throwaway shop: runtime preparation, activation and failing checks can all write to it.
in_shop test -f /tmp/seed.json
backup="$(in_shop mktemp -d /tmp/linguacart-plugin-check.XXXXXX)"
content=/var/www/html/wp-content
wpc db export "$backup/database.sql" --quiet
in_shop cp -a "$content" "$backup/wp-content"
if in_shop test -e /var/www/html/.htaccess; then
	in_shop cp -a /var/www/html/.htaccess "$backup/htaccess"
fi
for file in debug.log mail.jsonl; do
	if in_shop test -e "/tmp/$file"; then
		in_shop cp -a "/tmp/$file" "$backup/$file"
	fi
done
cleanup() {
	local result=$?
	trap - EXIT
	# Stop on a failed restore and keep the snapshot for diagnosis.
	in_shop rm -rf "$content" || exit 1
	in_shop mv "$backup/wp-content" "$content" || exit 1
	wpc db reset --yes --quiet || exit 1
	wpc db import "$backup/database.sql" --quiet || exit 1
	in_shop rm -f /var/www/html/.htaccess || exit 1
	if in_shop test -e "$backup/htaccess"; then
		in_shop mv "$backup/htaccess" /var/www/html/.htaccess || exit 1
	fi
	for file in debug.log mail.jsonl; do
		in_shop rm -f "/tmp/$file" || exit 1
		if in_shop test -e "$backup/$file"; then
			in_shop mv "$backup/$file" "/tmp/$file" || exit 1
		fi
	done
	in_shop rm -rf "$backup"
	exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
in_shop rm -rf "$content/plugins/linguacart-for-woocommerce" "$content/plugins/plugin-check"
in_shop rm -f "$content/object-cache.php"
if [ -n "${CHECK_PATH:-}" ]; then
	# An alternative fixture in the test shop still has to be installed at the real plugin basename.
	in_shop cp -a "$CHECK_PATH" "$content/plugins/linguacart-for-woocommerce"
else
	copy_in build/linguacart-for-woocommerce "$content/plugins/linguacart-for-woocommerce"
fi
wpc plugin install plugin-check --version=2.2.0 >/dev/null
wpc plugin activate linguacart-for-woocommerce >/dev/null
# Keep "plugin check" first: CLI_Runner::is_plugin_check() in 2.2.0 reads argv[1] and argv[2].
# A run that breaks must not count as "no errors".
report="$(in_shop wp plugin check linguacart-for-woocommerce --allow-root --path=/var/www/html --require="$content/plugins/plugin-check/cli.php" --format=csv 2>&1)" || { printf '%s\n' "$report"; exit 1; }
printf '%s\n' "$report"
# Plugin Check 2.2.0 can omit runtime PHP diagnostics from its CSV findings.
if printf '%s\n' "$report" | grep -E ",ERROR,|^(PHP )?(Warning|Notice|Deprecated|Fatal error|Parse error):.* in $content/plugins/linguacart-for-woocommerce/" >/dev/null; then
	echo "Plugin Check: errors found" >&2
	exit 1
fi
echo "Plugin Check: no errors"
