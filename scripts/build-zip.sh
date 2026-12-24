#!/usr/bin/env bash
# Builds build/linguacart-for-woocommerce (the files that ship), the ZIP and its checksum. The same commit gives the
# same ZIP: files are sorted and have the time of the commit.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf build
mkdir -p build/linguacart-for-woocommerce
cp -r linguacart-for-woocommerce.php uninstall.php readme.txt LICENSE src assets languages build/linguacart-for-woocommerce/
find build/linguacart-for-woocommerce -exec touch -h -d "@$(git log -1 --format=%ct)" {} +
find build/linguacart-for-woocommerce -type d -exec chmod 755 {} + -o -type f -exec chmod 644 {} +
(cd build && find linguacart-for-woocommerce | LC_ALL=C sort | TZ=UTC zip -qX linguacart-for-woocommerce.zip -@ && sha256sum linguacart-for-woocommerce.zip > linguacart-for-woocommerce.zip.sha256)
echo "build/linguacart-for-woocommerce.zip"
