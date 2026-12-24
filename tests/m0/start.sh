#!/usr/bin/env bash
# Builds the throwaway shop inside the container, then serves it. All data is invented.
set -euo pipefail
export WP_CLI_CACHE_DIR=/tmp/wp-cli
url="http://127.0.0.1:${PORT:-8377}"
wpc() { wp --allow-root --path=/var/www/html "$@"; }

mysqld_safe --user=mysql >/tmp/mysqld.log 2>&1 &
until mysqladmin ping --silent 2>/dev/null; do sleep 1; done
mysql -e "CREATE DATABASE wp; CREATE USER 'wp'@'localhost' IDENTIFIED BY 'wp'; GRANT ALL ON wp.* TO 'wp'@'localhost';"

cd /var/www/html
cp -a /usr/src/wordpress/. .
wpc config create --dbname=wp --dbuser=wp --dbpass=wp --dbhost=localhost:/run/mysqld/mysqld.sock --extra-php <<'PHP'
define( 'PLL_COOKIE', false );
define( 'WP_DEBUG', true );
define( 'WP_DEBUG_LOG', '/tmp/debug.log' );
define( 'WP_DEBUG_DISPLAY', false );
PHP
wpc core install --url="$url" --title="LinguaCart Test" --admin_user=admin --admin_password=admin-local-only --admin_email=admin@example.com --skip-email
wpc plugin install woocommerce --version="${WC_VERSION:-11.4.1}" --activate
wpc plugin install polylang --version="${PLL_VERSION:-3.9.3}" --activate
wpc plugin install yith-pre-order-for-woocommerce --version=3.22.0 --activate
wpc theme install storefront
# lifecycle.mjs installs the plugin itself, from the ZIP.
[ -n "${WITHOUT_PLUGIN:-}" ] || ln -s /plugin wp-content/plugins/linguacart-for-woocommerce
mkdir -p wp-content/mu-plugins
cp /plugin/tests/m0/probe.php wp-content/mu-plugins/
wpc eval-file /plugin/tests/m0/seed-languages.php
wpc rewrite structure '/%postname%/'
wpc language core install de_DE fr_FR it_IT
wpc site switch-language de_DE
wpc language plugin install woocommerce de_DE fr_FR it_IT
[ -n "${WITHOUT_PLUGIN:-}" ] || wpc plugin activate linguacart-for-woocommerce
wpc wc hpos enable --user=admin
wpc eval-file /plugin/tests/m0/seed-shop.php --user=admin
wpc rewrite flush
if [ -n "${OBJECT_CACHE:-}" ]; then
	redis-server --daemonize yes --save '' >/dev/null
	wpc plugin install redis-cache --version=3.1.2 --activate
	wpc redis enable
fi
a2enmod rewrite >/dev/null
printf '# BEGIN WordPress\nRewriteEngine On\nRewriteRule .* - [E=HTTP_AUTHORIZATION:%%{HTTP:Authorization}]\nRewriteBase /\nRewriteRule ^index\\.php$ - [L]\nRewriteCond %%{REQUEST_FILENAME} !-f\nRewriteCond %%{REQUEST_FILENAME} !-d\nRewriteRule . /index.php [L]\n# END WordPress\n' > .htaccess
chown -R www-data:www-data /var/www/html /tmp/debug.log 2>/dev/null || true
sed -ri "s/^Listen 80$/Listen ${PORT:-8377}/" /etc/apache2/ports.conf
sed -ri "s/:80>/:${PORT:-8377}>/" /etc/apache2/sites-enabled/000-default.conf
touch /tmp/mail.jsonl
chmod 666 /tmp/mail.jsonl
echo READY
exec apache2-foreground
