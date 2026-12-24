<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Lets a search find translated texts. WordPress and WooCommerce compare title, short and long
 * description with the words of the customer. Each of these comparisons gets the translation of
 * the same text into the language of the page next to it. So order, excluded words and everything
 * else about a search stay as they are, and the original texts are still found.
 */
final class Search {
	private const FIELDS = array(
		'post_title'   => 'title',
		'post_excerpt' => 'short',
		'post_content' => 'long',
	);

	/** @var array<int, true> Sites of the network whose translations changed. */
	private array $sites = array();

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		// Search pages and blocks, and the search of the Store API, which has a parameter of its own.
		add_filter( 'posts_clauses', array( $this, 'clauses' ), 100, 2 );
		// The numbers and prices in the classic filter widgets on a search page.
		add_filter( 'woocommerce_get_filtered_term_product_counts_query', array( $this, 'counts' ), 100 );
		add_filter( 'woocommerce_price_filter_sql', array( $this, 'widget' ), 100 );
		// The filter blocks keep their numbers under a key made of the query. Only that of a search page has the language.
		add_filter( 'query_loop_block_query_vars', array( $this, 'mark' ), 100 );
		foreach ( array( 'added', 'updated', 'deleted' ) as $change ) {
			add_action( "{$change}_post_meta", array( $this, 'changed' ), 10, 3 );
		}
	}

	/** Gives a search the language it is made in. WordPress ignores the entry, the key of WooCommerce changes with it. */
	public function mark( $query ) {
		$language = is_array( $query ) && '' !== (string) ( $query['s'] ?? '' ) ? Language::display( $this->provider ) : '';
		return '' === $language ? $query : array( 'linguacart_search' => $language ) + $query;
	}

	/** WooCommerce renews the numbers of the filter blocks when a product is saved, not when a translation is. */
	public function changed( $meta_id, $post_id, $key ): void {
		if ( preg_match( '/^_linguacart_(' . implode( '|', self::FIELDS ) . ')_/', (string) $key ) ) {
			// In a network the change can be made from another site, which the request leaves before its end.
			$this->sites[ get_current_blog_id() ] = true;
			add_action( 'shutdown', array( $this, 'renew_numbers' ) );
		}
	}

	public function renew_numbers(): void {
		foreach ( array_keys( $this->sites ) as $site ) {
			if ( is_multisite() ) {
				switch_to_blog( $site );
			}
			// Without a version there is nothing kept.
			if ( get_transient( 'filter_data-transient-version' ) ) {
				\WC_Cache_Helper::get_transient_version( 'filter_data', true );
				\WC_Cache_Helper::invalidate_cache_group( 'filter_data' );
				delete_transient( 'wc_filter_data_entry_count' );
			}
			if ( is_multisite() ) {
				restore_current_blog();
			}
		}
		$this->sites = array();
	}

	/** @param array<string, string> $clauses */
	public function clauses( $clauses, $query ) {
		if ( ! is_array( $clauses ) || ! $query instanceof \WP_Query || ( '' === (string) $query->get( 's' ) && ! $query->get( 'search' ) ) ) {
			return $clauses;
		}
		foreach ( array( 'where', 'orderby' ) as $part ) {
			$clauses[ $part ] = $this->extend( (string) ( $clauses[ $part ] ?? '' ) );
		}
		return $clauses;
	}

	/** @param array<string, string> $query */
	public function counts( $query ) {
		if ( is_search() && is_array( $query ) && isset( $query['where'] ) ) {
			$query['where'] = $this->extend( (string) $query['where'] );
		}
		return $query;
	}

	public function widget( $sql ) {
		return is_search() ? $this->extend( (string) $sql ) : $sql;
	}

	/** Adds the translation to every comparison with a text of a product. */
	private function extend( string $sql ): string {
		global $wpdb;
		$language = Language::display( $this->provider );
		if ( '' === $language ) {
			return $sql;
		}
		// Quoted texts are passed over as a whole: words of a visitor may look like a comparison.
		$quoted   = "'(?:[^'\\\\]|\\\\.)*+'";
		$extended = preg_replace_callback(
			"/(?:$quoted|\"(?:[^\"\\\\]|\\\\.)*+\")(*SKIP)(*FAIL)|" . preg_quote( $wpdb->posts, '/' ) . "\\.(post_title|post_excerpt|post_content) (NOT )?LIKE ($quoted)/s",
			static function ( array $found ) use ( $wpdb, $language ): string {
				list( $original, $column, $not, $words ) = $found;
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- the words are taken from the query as they are, already escaped.
				$translation = $wpdb->prepare( "EXISTS ( SELECT 1 FROM {$wpdb->postmeta} lc WHERE lc.post_id = {$wpdb->posts}.ID AND lc.meta_key = %s AND lc.meta_value LIKE ", '_linguacart_' . self::FIELDS[ $column ] . '_' . $language ) . $words . ' )';
				return '' === $not ? "( $original OR $translation )" : "( $original AND NOT $translation )";
			},
			$sql
		);
		return $extended ?? $sql;
	}
}
