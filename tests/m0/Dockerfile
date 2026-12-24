# Disposable WordPress with its database in one container, so a run is one capped test process.
FROM wordpress:7.2-php8.5-apache@sha256:d010d86f6888f30257e8dc9c296b3337e82f674fd9073ec771f6378514a9bdc6
LABEL linguacart.test-shop=1
RUN apt-get update \
	&& apt-get install -y --no-install-recommends mariadb-server redis-server unzip \
	&& rm -rf /var/lib/apt/lists/* \
	&& curl -sSfLo /usr/local/bin/wp https://github.com/wp-cli/wp-cli/releases/download/v2.12.0/wp-cli-2.12.0.phar \
	&& echo 'be928f6b8ca1e8dfb9d2f4b75a13aa4aee0896f8a9a0a1c45cd5d2c98605e6172e6d014dda2e27f88c98befc16c040cbb2bd1bfa121510ea5cdf5f6a30fe8832  /usr/local/bin/wp' | sha512sum -c - \
	&& chmod +x /usr/local/bin/wp
