<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Runs code in a given language, whatever the request is: cron, the admin and REST requests
 * included. Used for emails, which have the language of the order and not of the person or job
 * that sends them.
 */
final class Language {
	/** @var array<int, array{language: string, switched: bool, locale: string, release: callable}> Innermost last. */
	private static array $stack = array();

	/** The language forced on this code, or an empty string. */
	public static function forced(): string {
		$top = end( self::$stack );
		return false === $top ? '' : $top['language'];
	}

	/** The locale of the forced language, whatever the request would answer. */
	public static function locale( $locale ) {
		$top = end( self::$stack );
		return false === $top || '' === $top['locale'] ? $locale : $top['locale'];
	}

	public static function enter( LanguageProvider $provider, string $language ): void {
		$locale = $provider->locale( $language );
		// Before the switch: it loads translations at once, and they are kept for the request.
		$release = $provider->release_translations();
		if ( ! self::$stack ) {
			add_filter( 'locale', array( self::class, 'locale' ), PHP_INT_MAX );
		}
		self::$stack[] = array(
			'language' => $language,
			'switched' => false,
			'locale'   => '',
			'release'  => $release,
		);
		$switched = '' !== $locale && switch_to_locale( $locale );
		if ( $switched ) {
			WC()->load_plugin_textdomain();
		}
		$last = array_key_last( self::$stack );
		// Only now: the switch does nothing where the locale already answers the one asked for.
		self::$stack[ $last ]['switched'] = $switched;
		self::$stack[ $last ]['locale']   = $locale;
		/** Fires after the forced language changed, with the new one or an empty string. */
		do_action( 'linguacart_language_forced', self::forced() );
	}

	public static function leave(): void {
		$top = array_pop( self::$stack );
		if ( null === $top ) {
			return;
		}
		if ( $top['switched'] ) {
			restore_previous_locale();
			WC()->load_plugin_textdomain();
		}
		$top['release']();
		if ( ! self::$stack ) {
			remove_filter( 'locale', array( self::class, 'locale' ), PHP_INT_MAX );
		}
		do_action( 'linguacart_language_forced', self::forced() );
	}

	/**
	 * @template T
	 * @param callable():T $callback
	 * @return T
	 */
	public static function run( LanguageProvider $provider, string $language, callable $callback ) {
		self::enter( $provider, $language );
		try {
			return $callback();
		} finally {
			self::leave();
		}
	}

	/**
	 * The language texts are shown in, or an empty string where the original has to stay: in the
	 * default language, in cron, in the admin and its AJAX requests, and in REST requests other
	 * than the Store API. A forced language wins over all of these.
	 */
	public static function display( LanguageProvider $provider ): string {
		$language = self::forced();
		if ( '' === $language ) {
			if ( ! self::is_shop_request() ) {
				return '';
			}
			$language = $provider->current();
		}
		return $language === $provider->default_language() ? '' : $language;
	}

	/** Whether a customer sees the answer: not in cron, the admin and REST requests other than the Store API. */
	public static function is_shop_request(): bool {
		if ( wp_doing_cron() || ( is_admin() && ! self::is_shop_ajax() ) ) {
			return false;
		}
		return ! wp_is_serving_rest_request()
			|| str_starts_with( (string) ( $GLOBALS['wp']->query_vars['rest_route'] ?? '' ), '/wc/store/' );
	}

	/** admin-ajax.php called by a shop page. Background requests come without a referer. */
	private static function is_shop_ajax(): bool {
		$referer = (string) wp_get_referer();
		return wp_doing_ajax() && '' !== $referer && ! str_starts_with( $referer, admin_url() );
	}
}
