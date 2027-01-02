#!/usr/bin/env bash
# Builds the throwaway shop inside the container, then serves it. All data is invented.
set -euo pipefail
export WP_CLI_CACHE_DIR=/tmp/wp-cli
url="http://127.0.0.1:${PORT:-8377}"
wpc() { wp --allow-root --path=/var/www/html "$@"; }

mysql_error_log=/tmp/mariadb-error.log
mysql_pid_file=/run/mysqld/mysqld.pid
install -o mysql -g mysql -m 0644 /dev/null "$mysql_error_log"
mysql_start_failed() {
	echo "$1" >&2
	for log in /tmp/mysqld.log "$mysql_error_log"; do
		printf '\n%s:\n' "$log" >&2
		cat "$log" >&2 || true
	done
	exit 1
}
mysqld_safe --user=mysql --skip-syslog --log-error="$mysql_error_log" --pid-file="$mysql_pid_file" >/tmp/mysqld.log 2>&1 &
mysql_safe_pid=$!
mysql_server_pid=
mysql_deadline=$((SECONDS + 240))
while true; do
	if ! kill -0 "$mysql_safe_pid" 2>/dev/null; then
		mysql_start_failed 'mysqld_safe exited before MariaDB became ready.'
	fi
	# Keep the first server PID so an automatic restart cannot hide its exit.
	if [ -z "$mysql_server_pid" ] && [ -s "$mysql_pid_file" ]; then
		mysql_server_pid=$(cat "$mysql_pid_file" 2>/dev/null) || mysql_server_pid=
	fi
	if [ -n "$mysql_server_pid" ] && ! kill -0 "$mysql_server_pid" 2>/dev/null; then
		mysql_start_failed 'mariadbd exited before MariaDB became ready.'
	fi
	if mysqladmin ping --silent >/dev/null 2>&1; then
		break
	fi
	if (( SECONDS >= mysql_deadline )); then
		mysql_start_failed 'MariaDB did not become ready within 240 seconds.'
	fi
	sleep 1
done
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
