#!/usr/bin/env bash
# Checks build/linguacart-for-woocommerce.zip in a fresh shop started with WITHOUT_PLUGIN=1 tests/m0/serve.sh: update from
# an earlier state, deactivation, deletion with and without its data, first installation. Then turns the shop into a
# network of three and checks the ZIP there.
set -euo pipefail
cd "$(dirname "$0")/.."
shop="${SHOP:-linguacart-m0}"
(cd build && sha256sum -c linguacart-for-woocommerce.zip.sha256)
# tests/m0/previous.zip is the state before import, export and uninstall.php, with today's names of folder and main file.
docker exec "$shop" mkdir -p /tmp/zips
docker cp -q build/linguacart-for-woocommerce.zip "$shop":/tmp/zips/linguacart-for-woocommerce.zip
docker cp -q tests/m0/previous.zip "$shop":/tmp/zips/previous.zip
node tests/m0/lifecycle.mjs
node tests/m0/network.mjs
