<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * The translated part of an address: one per language for products, categories, tags, brands and
 * attribute values. Without one, the slug of the default language stays. Replaced slugs are kept,
 * so that their addresses still lead to the same place. The type is "post" or "term".
 */
final class Slugs {
	/** @var array<string, true> Objects that are being deleted, with all their meta. */
	private static array $deleted = array();

	public static function register(): void {
		foreach ( array( 'post', 'term' ) as $type ) {
			add_action( "update_{$type}_meta", static fn( $meta_id, $id, $key, $value ) => self::changed( $type, (int) $id, (string) $key, $value ), 10, 4 );
			add_action( "delete_{$type}_meta", static fn( $meta_ids, $id, $key ) => self::removed( $type, (int) $id, (string) $key ), 10, 3 );
		}
		foreach ( array( 'post' => 'before_delete_post', 'term' => 'pre_delete_term' ) as $type => $hook ) {
			add_action(
				$hook,
				static function ( $id ) use ( $type ): void {
					self::$deleted[ "$type:$id" ] = true;
				}
			);
		}
		add_filter( 'wp_update_term_data', array( self::class, 'renamed_term' ), 10, 3 );
		add_filter( 'wp_unique_post_slug', array( self::class, 'product_slug' ), 10, 6 );
		add_filter( 'wp_unique_term_slug', array( self::class, 'term_slug' ), 10, 3 );
		add_filter( 'woocommerce_duplicate_product_exclude_meta', array( self::class, 'not_duplicated' ) );
	}

	public static function key( string $language ): string {
		return "_linguacart_slug_$language";
	}

	private static function old_key( string $language ): string {
		return "_linguacart_oldslug_$language";
	}

	/** The translated slug, or an empty string. */
	public static function of( string $type, int $id, string $language ): string {
		$slug = get_metadata( $type, $id, self::key( $language ), true );
		return is_string( $slug ) && '' !== $slug ? sanitize_title( $slug ) : '';
	}

	/** Keeps a slug that is no longer in use. */
	public static function remember( string $type, int $id, string $language, string $slug ): void {
		if ( '' !== $slug && ! in_array( $slug, (array) get_metadata( $type, $id, self::old_key( $language ) ), true ) ) {
			add_metadata( $type, $id, self::old_key( $language ), $slug );
		}
	}

	private static function changed( string $type, int $id, string $key, $value ): void {
		$key = Translations::meta_key( $key );
		if ( ! str_starts_with( $key, '_linguacart_slug_' ) ) {
			return;
		}
		$language = substr( $key, strlen( '_linguacart_slug_' ) );
		$old      = self::of( $type, $id, $language );
		if ( $old !== $value ) {
			self::remember( $type, $id, $language, $old );
			delete_metadata( $type, $id, self::old_key( $language ), $value );
		}
	}

	private static function removed( string $type, int $id, string $key ): void {
		$key = Translations::meta_key( $key );
		if ( $id && ! isset( self::$deleted[ "$type:$id" ] ) && str_starts_with( $key, '_linguacart_slug_' ) ) {
			$language = substr( $key, strlen( '_linguacart_slug_' ) );
			self::remember( $type, $id, $language, self::of( $type, $id, $language ) );
		}
	}

	/**
	 * The slug, with a number where another product, or another term of the same taxonomy, already
	 * answers to it in this language.
	 */
	public static function unique( string $type, int $id, string $language, string $slug ): string {
		$taxonomy = '';
		if ( 'term' === $type ) {
			$term     = get_term( $id );
			$taxonomy = $term instanceof \WP_Term ? $term->taxonomy : '';
		}
		if ( '' === $slug || ( 'post' === $type ? 'product' !== get_post_type( $id ) : ! Translations::is_shop_taxonomy( $taxonomy ) ) ) {
			return $slug;
		}
		global $wp_rewrite;
		$reserved = array_merge( (array) ( $wp_rewrite->feeds ?? array() ), array( 'feed', 'embed', (string) ( $wp_rewrite->pagination_base ?? 'page' ) ) );
		$unique   = $slug;
		for ( $number = 2; in_array( $unique, $reserved, true ) || self::original_id( $taxonomy, $unique, $id ) || self::translated_id( $taxonomy, $unique, $id, self::key( $language ) ); $number++ ) {
			$unique = "$slug-$number";
		}
		return $unique;
	}

	/** A new product must not take an address that already leads to another one in some language. */
	public static function product_slug( $slug, $id, $status, $post_type, $parent, $original ) {
		if ( 'product' !== $post_type || ! self::translated_id( '', (string) $slug, (int) $id ) ) {
			return $slug;
		}
		$number = 2;
		do {
			$unique = "$original-" . $number++;
		} while ( self::original_id( '', $unique, (int) $id ) || self::translated_id( '', $unique, (int) $id ) );
		return $unique;
	}

	public static function term_slug( $slug, $term, $original ) {
		return self::free_term_slug( (string) $slug, (int) ( $term->term_id ?? 0 ), (string) ( $term->taxonomy ?? '' ) );
	}

	/** WordPress asks for a unique slug on an update only where another term has the same original one. */
	public static function renamed_term( $data, $term_id, $taxonomy ) {
		$term = get_term( (int) $term_id, (string) $taxonomy );
		if ( $term instanceof \WP_Term && isset( $data['slug'] ) && $term->slug !== $data['slug'] ) {
			$data['slug'] = self::free_term_slug( (string) $data['slug'], (int) $term_id, (string) $taxonomy );
		}
		return $data;
	}

	/** A term must not take an address that already leads to another one in some language. */
	private static function free_term_slug( string $slug, int $id, string $taxonomy ): string {
		if ( ! Translations::is_shop_taxonomy( $taxonomy ) || ! self::translated_id( $taxonomy, $slug, $id ) ) {
			return $slug;
		}
		$number = 2;
		do {
			$unique = "$slug-" . $number++;
		} while ( self::original_id( $taxonomy, $unique, $id ) || self::translated_id( $taxonomy, $unique, $id ) );
		return $unique;
	}

	/** A copy of a product gets addresses of its own. */
	public static function not_duplicated( $keys ) {
		foreach ( function_exists( 'pll_languages_list' ) ? (array) pll_languages_list() : array() as $language ) {
			array_push( $keys, self::key( $language ), self::old_key( $language ) );
		}
		return $keys;
	}

	/**
	 * What a part of a requested address stands for. The taxonomy is empty for products. In order:
	 * the slug of this language, the original one, a former one of this language, and the slug of
	 * any other language.
	 *
	 * @return array{0: string, 1: bool}|null The original slug, and whether this language has
	 *                                        another address now. Null for an unknown part.
	 */
	public static function resolve( string $taxonomy, string $slug, string $language ): ?array {
		$type  = '' === $taxonomy ? 'post' : 'term';
		$found = self::translated_id( $taxonomy, $slug, 0, self::key( $language ) );
		if ( $found ) {
			return self::target( $taxonomy, $found, false );
		}
		$found = self::original_id( $taxonomy, $slug );
		if ( $found ) {
			$own = self::of( $type, $found, $language );
			return array( $slug, '' !== $own && $own !== $slug );
		}
		$found = self::translated_id( $taxonomy, $slug, 0, self::old_key( $language ) ) ?: self::translated_id( $taxonomy, $slug );
		return $found ? self::target( $taxonomy, $found, true ) : null;
	}

	/** A draft that was never published has no slug yet, so there is no address to answer with. */
	private static function target( string $taxonomy, int $id, bool $moved ): ?array {
		$original = self::original_slug( $taxonomy, $id );
		return '' === $original ? null : array( $original, $moved );
	}

	private static function original_slug( string $taxonomy, int $id ): string {
		if ( '' === $taxonomy ) {
			return (string) get_post_field( 'post_name', $id );
		}
		$term = get_term( $id, $taxonomy );
		return $term instanceof \WP_Term ? $term->slug : '';
	}

	/** Object whose original slug this is, other than the excluded one. */
	private static function original_id( string $taxonomy, string $slug, int $except = 0 ): int {
		global $wpdb;
		// Asked directly: queries of WordPress are filtered by the language and by other plugins.
		// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		return (int) ( '' === $taxonomy
			? $wpdb->get_var( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'product' AND post_name = %s AND ID <> %d LIMIT 1", $slug, $except ) )
			: $wpdb->get_var( $wpdb->prepare( "SELECT t.term_id FROM {$wpdb->terms} t JOIN {$wpdb->term_taxonomy} tt ON tt.term_id = t.term_id WHERE tt.taxonomy = %s AND t.slug = %s AND t.term_id <> %d LIMIT 1", $taxonomy, $slug, $except ) ) );
		// phpcs:enable
	}

	/** Object that has this slug under the meta key, or without one under any language, now or before. */
	private static function translated_id( string $taxonomy, string $slug, int $except = 0, string $key = '' ): int {
		global $wpdb;
		$keys = '' === $key ? array( $wpdb->esc_like( '_linguacart_slug_' ) . '%', $wpdb->esc_like( '_linguacart_oldslug_' ) . '%' ) : array( $wpdb->esc_like( $key ), $wpdb->esc_like( $key ) );
		// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		return (int) ( '' === $taxonomy
			? $wpdb->get_var( $wpdb->prepare( "SELECT p.ID FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE ( m.meta_key LIKE %s OR m.meta_key LIKE %s ) AND m.meta_value = %s AND p.post_type = 'product' AND p.ID <> %d ORDER BY p.ID DESC LIMIT 1", $keys[0], $keys[1], $slug, $except ) )
			: $wpdb->get_var( $wpdb->prepare( "SELECT m.term_id FROM {$wpdb->termmeta} m JOIN {$wpdb->term_taxonomy} tt ON tt.term_id = m.term_id WHERE ( m.meta_key LIKE %s OR m.meta_key LIKE %s ) AND m.meta_value = %s AND tt.taxonomy = %s AND m.term_id <> %d ORDER BY m.term_id DESC LIMIT 1", $keys[0], $keys[1], $slug, $taxonomy, $except ) ) );
		// phpcs:enable
	}
}
