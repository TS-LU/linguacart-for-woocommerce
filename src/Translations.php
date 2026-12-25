<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Where translations live: post and term meta per field and language, labels of global
 * attributes in one option. The original fields are the default language.
 */
final class Translations {
	public const LABELS = 'linguacart_attribute_labels';

	/** Categories, tags and brands of products. Attributes have a taxonomy each. */
	private const TAXONOMIES = array( 'product_cat', 'product_tag', 'product_brand', Series::TAXONOMY );

	public static function register(): void {
		foreach ( array( 'post', 'term' ) as $type ) {
			add_filter( "add_{$type}_metadata", static fn( $done, $id, $key, $value, $unique ) => self::store_clean( $done, $type, (int) $id, $key, $value, static fn( $clean ) => add_metadata( $type, $id, $key, $clean, $unique ) ), 10, 5 );
			add_filter( "update_{$type}_metadata", static fn( $done, $id, $key, $value, $previous ) => self::store_clean( $done, $type, (int) $id, $key, $value, static fn( $clean ) => update_metadata( $type, $id, $key, $clean, $previous ) ), 10, 5 );
			add_filter(
				"update_{$type}_metadata_by_mid",
				static function ( $done, $meta_id, $value, $key ) use ( $type ) {
					$row = get_metadata_by_mid( $type, $meta_id );
					$id  = (int) ( $row->{"{$type}_id"} ?? 0 );
					// The only one of the three that takes the value without slashes.
					return self::store_clean( $done, $type, $id, $key || ! $row ? $key : $row->meta_key, $value, static fn( $clean ) => update_metadata_by_mid( $type, $meta_id, wp_unslash( $clean ), $key ) );
				},
				10,
				4
			);
		}
	}

	/**
	 * The forms of the plugin clean what they save. The product API of WooCommerce and other plugins
	 * write meta directly, so our keys are cleaned here, before anything reaches the database.
	 *
	 * @param callable(string):mixed $store Writes the clean text, given with slashes.
	 */
	private static function store_clean( $done, string $type, int $id, $key, $value, callable $store ) {
		if ( null !== $done || ! str_starts_with( self::meta_key( $key ), '_linguacart_' ) || Conversion::BACKUP === self::meta_key( $key ) ) {
			return $done;
		}
		$clean = is_scalar( $value ) ? self::clean( (string) $value, self::kind( self::meta_key( $key ) ) ) : '';
		if ( str_starts_with( self::meta_key( $key ), '_linguacart_slug_' ) ) {
			// Two products or terms never share an address.
			$clean = Slugs::unique( $type, $id, substr( self::meta_key( $key ), strlen( '_linguacart_slug_' ) ), $clean );
		}
		// Clean text passes: the second call ends here.
		return is_scalar( $value ) && (string) $value === $clean ? $done : $store( wp_slash( $clean ) );
	}

	/**
	 * The database takes keys that differ in case, accents, trailing spaces or invisible characters
	 * for the same one. Our keys are plain ASCII, so everything else is dropped.
	 */
	public static function meta_key( $key ): string {
		return strtolower( (string) preg_replace( '/[^\x20-\x7e]+/', '', remove_accents( trim( (string) $key ) ) ) );
	}

	/** Whether the database takes a meta key for one of ours, by the rules of its own collation. */
	public static function same_key( $key, string $own ): bool {
		global $wpdb;
		static $known = array();
		$key = (string) $key;
		if ( self::meta_key( $key ) === $own ) {
			return true;
		}
		if ( ! preg_match( '/[^\x20-\x7e]/', $key ) ) {
			return false;
		}
		// Wide or decorated letters for example. The empty first part gives the comparison the collation of the column.
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- compares two texts, reads no data.
		return $known[ $own ][ $key ] ??= (bool) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM ( SELECT meta_key FROM {$wpdb->postmeta} WHERE 1 = 0 UNION ALL SELECT %s ) own WHERE own.meta_key = %s", $own, $key ) );
	}

	/** Kind of the text under a meta key, for clean(). */
	public static function kind( string $key ): string {
		if ( str_starts_with( $key, '_linguacart_detail_' ) ) {
			return 'lines';
		}
		if ( preg_match( '/^_linguacart_(slug|oldslug)_/', $key ) ) {
			return 'slug';
		}
		return preg_match( '/^_linguacart_(short|long|description)_/', $key ) ? 'html' : 'text';
	}

	public static function is_shop_taxonomy( string $taxonomy ): bool {
		return in_array( $taxonomy, self::TAXONOMIES, true ) || str_starts_with( $taxonomy, 'pa_' );
	}

	/** @return string[] The ones that exist in this shop. */
	public static function taxonomies(): array {
		return array_values( array_filter( array_merge( self::TAXONOMIES, wc_get_attribute_taxonomy_names() ), 'taxonomy_exists' ) );
	}

	/** Cleans a text that was entered or read from a file. The kind is text, html, lines or slug. */
	public static function clean( string $value, string $kind ): string {
		return match ( $kind ) {
			'html'  => trim( wp_kses_post( $value ) ),
			'lines' => Details::clean( $value ),
			// Keeps the encoded characters of other scripts, which sanitize_text_field() removes.
			'slug'  => sanitize_title( $value ),
			default => sanitize_text_field( $value ),
		};
	}

	/** A stored text, safe to show even if something wrote it past the plugin. */
	public static function safe( mixed $value, string $kind ): string {
		static $known = array();
		$value = is_scalar( $value ) ? (string) $value : '';
		// Without "<" there is no markup. A page shows the same few texts many times.
		return str_contains( $value, '<' ) ? $known[ $kind . md5( $value ) ] ??= self::clean( $value, $kind ) : $value;
	}

	public static function post( int $post_id, string $field, string $language ): string {
		$key = self::key( $field, $language );
		return self::safe( get_post_meta( $post_id, $key, true ), self::kind( $key ) );
	}

	public static function term( int $term_id, string $field, string $language ): string {
		$key = self::key( $field, $language );
		return self::safe( get_term_meta( $term_id, $key, true ), self::kind( $key ) );
	}

	/** Label of a global attribute, which has no meta of its own. */
	public static function label( int $attribute_id, string $language ): string {
		$labels = (array) get_option( self::LABELS, array() );
		return self::safe( $labels[ $attribute_id ][ $language ] ?? '', 'text' );
	}

	/** An empty value removes the translation, so the default language shows again. */
	public static function save_post( int $post_id, string $field, string $language, string $value ): void {
		if ( '' === $value ) {
			delete_post_meta( $post_id, self::key( $field, $language ) );
		} else {
			update_post_meta( $post_id, self::key( $field, $language ), wp_slash( $value ) );
		}
	}

	public static function save_term( int $term_id, string $field, string $language, string $value ): void {
		if ( '' === $value ) {
			delete_term_meta( $term_id, self::key( $field, $language ) );
		} else {
			update_term_meta( $term_id, self::key( $field, $language ), wp_slash( $value ) );
		}
	}

	public static function save_label( int $attribute_id, string $language, string $value ): void {
		$labels = (array) get_option( self::LABELS, array() );
		if ( '' === $value ) {
			unset( $labels[ $attribute_id ][ $language ] );
		} else {
			$labels[ $attribute_id ][ $language ] = $value;
		}
		update_option( self::LABELS, $labels );
	}

	/** Field name for an attribute that belongs to one product. */
	public static function attribute_field( string $name ): string {
		return 'attribute_' . self::attribute_key( $name );
	}

	/** sanitize_title() transliterates by the locale of the request, "ö" for example. */
	public static function attribute_key( string $name ): string {
		return sanitize_title_with_dashes( remove_accents( $name, 'en_US' ) );
	}

	private static function key( string $field, string $language ): string {
		return "_linguacart_{$field}_{$language}";
	}
}
