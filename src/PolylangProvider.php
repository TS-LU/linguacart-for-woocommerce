<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Expects Polylang with the language as a directory and the default language without one. */
final class PolylangProvider implements LanguageProvider {
	/**
	 * With the shop page as front page, Polylang limits the product list to posts of the language.
	 * Products have none here, so the list would stay empty.
	 */
	public function keep_products( \WP_Query $query ): void {
		if ( ! $query->is_main_query() || 'product' !== $query->get( 'post_type' ) || pll_is_translated_post_type( 'product' ) ) {
			return;
		}
		$clauses = $query->get( 'tax_query' );
		if ( is_array( $clauses ) ) {
			$query->set( 'tax_query', array_filter( $clauses, static fn( $clause ) => ! is_array( $clause ) || 'language' !== ( $clause['taxonomy'] ?? '' ) ) );
		}
		unset( $query->query_vars['lang'] );
	}

	public function current(): string {
		$forced = Language::forced();
		return '' === $forced ? (string) pll_current_language() : $forced;
	}

	public function default_language(): string {
		return (string) pll_default_language();
	}

	public function locale( string $language ): string {
		$position = array_search( $language, $this->languages(), true );
		return false === $position ? '' : (string) ( pll_languages_list( array( 'fields' => 'locale' ) )[ $position ] ?? '' );
	}

	public function current_locale(): string {
		$forced = Language::forced();
		return '' === $forced ? (string) pll_current_language( 'locale' ) : $this->locale( $forced );
	}

	public function languages(): array {
		return (array) pll_languages_list();
	}

	public function names(): array {
		return array_combine( $this->languages(), (array) pll_languages_list( array( 'fields' => 'name' ) ) );
	}

	public function home_url( string $language ): string {
		return (string) pll_home_url( $language );
	}

	public function page_language( int $page_id ): string {
		return (string) pll_get_post_language( $page_id );
	}

	public function localize_url( string $url, string $language ): string {
		if ( '' === $language || $language === $this->default_language() ) {
			return $url;
		}
		// The stored option, because Polylang filters home_url() by language.
		// The scheme follows the address, so that an http option behind https still matches.
		$scheme = (string) wp_parse_url( $url, PHP_URL_SCHEME );
		$home   = untrailingslashit( set_url_scheme( (string) get_option( 'home' ), $scheme ) );
		if ( ! str_starts_with( $url, $home . '/' ) ) {
			return $url;
		}
		$path = substr( $url, strlen( $home ) + 1 );
		if ( $path === $language || str_starts_with( $path, $language . '/' ) ) {
			return $url;
		}
		return $home . '/' . $language . '/' . $path;
	}

	public function page_translation( int $page_id, string $language ): int {
		$translation = (int) pll_get_post( $page_id, $language );
		return $translation && 'publish' === get_post_status( $translation ) ? $translation : 0;
	}

	public function release_translations(): callable {
		// Polylang treats every admin-ajax.php request as one of the shop, background queues
		// included, and then loads the files of the language of the request in place of others.
		$filters  = function_exists( 'PLL' ) ? ( PLL()->filters ?? null ) : null;
		$callback = $filters ? array( $filters, 'load_textdomain_mofile' ) : null;
		$priority = $callback ? has_filter( 'load_textdomain_mofile', $callback ) : false;
		if ( false === $priority ) {
			return static function (): void {};
		}
		remove_filter( 'load_textdomain_mofile', $callback, $priority );
		return static function () use ( $callback, $priority ): void {
			add_filter( 'load_textdomain_mofile', $callback, $priority );
		};
	}
}
