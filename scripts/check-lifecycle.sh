#!/usr/bin/env bash
# Checks build/linguacart-for-woocommerce.zip in a fresh shop started with WITHOUT_PLUGIN=1 tests/m0/serve.sh: update from
# an earlier state, deactivation, deletion with and without its data, first installation.
set -euo pipefail
cd "$(dirname "$0")/.."
(cd build && sha256sum -c linguacart-for-woocommerce.zip.sha256)
# tests/m0/previous.zip is the state before import, export and uninstall.php, with today's names of folder and main file.
docker exec linguacart-m0 mkdir -p /tmp/zips
docker cp -q build/linguacart-for-woocommerce.zip linguacart-m0:/tmp/zips/linguacart-for-woocommerce.zip
docker cp -q tests/m0/previous.zip linguacart-m0:/tmp/zips/previous.zip
node tests/m0/lifecycle.mjs
