<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * WooCommerce keeps some finished texts and does not know that they have a language: in the object
 * cache, in an option, in the session and in the browser. Each of them gets one copy per language
 * here, or the names of the language when it is read.
 */
final class Caches {
	/** Option of WooCommerce with the category tree for its filter blocks, one per taxonomy. */
	private const TREE = 'wc_taxonomy_hierarchy_';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		// Object cache: categories on a classic shop page, and the product and review widgets.
		add_filter( 'woocommerce_get_product_subcategories_cache_key', fn( $key ) => $key ? $this->key( (string) $key, 'terms' ) : $key, 20 );
		add_filter( 'woocommerce_cached_widget_id', fn( $key ) => $this->key( (string) $key, 'posts', 'terms', 'comments' ), 20 );

		foreach ( array( 'product_cat', 'product_brand' ) as $taxonomy ) {
			add_filter( 'option_' . self::TREE . $taxonomy, fn( $map ) => $this->with_names( $map, $taxonomy ) );
			// What is stored stays right without this plugin.
			add_filter( 'pre_update_option_' . self::TREE . $taxonomy, fn( $map ) => Content::original( fn() => $this->with_names( $map, $taxonomy ) ) );
		}

		// Browser: the classic mini cart. The hash tells whether the copy is current, so it is kept per language too.
		add_filter( 'woocommerce_cart_fragment_name', array( $this, 'per_language' ), 20 );
		add_filter( 'woocommerce_cart_hash_key', array( $this, 'per_language' ), 20 );

		// Session: names of shipping methods are kept until the package changes.
		add_filter( 'woocommerce_cart_shipping_packages', array( $this, 'packages' ), 20 );
	}

	public function per_language( $key ) {
		$language = $this->provider->current();
		return '' === $language || $language === $this->provider->default_language() ? $key : $key . '_' . $language;
	}

	public function packages( $packages ) {
		$language = $this->provider->current();
		if ( '' === $language || ! is_array( $packages ) ) {
			return $packages;
		}
		foreach ( $packages as $key => $package ) {
			if ( is_array( $package ) ) {
				$packages[ $key ]['linguacart_language'] = $language;
			}
		}
		return $packages;
	}

	/**
	 * WooCommerce deletes only the keys it knows. So the time of the last change is part of the key,
	 * the way WordPress does it for its own queries. It also changes with a translation.
	 */
	private function key( string $key, string ...$groups ): string {
		return implode( ':', array( $key, Language::display( $this->provider ), ...array_map( 'wp_cache_get_last_changed', $groups ) ) );
	}

	/** The tree with the names a page would show now, whatever language it was stored in. */
	private function with_names( $map, string $taxonomy ) {
		if ( ! is_array( $map ) || ! is_array( $map['tree'] ?? null ) ) {
			return $map;
		}
		_prime_term_caches( array_keys( (array) ( $map['ancestors'] ?? array() ) ) );
		$map['tree'] = $this->name_branch( $map['tree'], $taxonomy );
		return $map;
	}

	private function name_branch( array $branch, string $taxonomy ): array {
		foreach ( $branch as $id => $entry ) {
			$term = get_term( (int) $id, $taxonomy );
			if ( $term instanceof \WP_Term ) {
				$branch[ $id ]['name'] = $term->name;
			}
			if ( is_array( $entry['children'] ?? null ) ) {
				$branch[ $id ]['children'] = $this->name_branch( $entry['children'], $taxonomy );
			}
		}
		return $branch;
	}
}
