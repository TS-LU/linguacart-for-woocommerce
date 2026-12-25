<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Every text of the shop that can be translated, with its translations: for the list of missing
 * texts, and for export and import. Reads the stored values, never what a page would show.
 *
 * An entry is array{type: string, id: int, field: string, reference: string, kind: string,
 * original: string, translations: array<string, string>}. The reference names the object without
 * its ID, so that a file from another shop is recognised.
 */
final class Catalog {
	private const STATUSES = array( 'publish', 'future', 'draft', 'pending', 'private' );

	/** Entries of the object asked for last: the rows of a file come object by object. */
	private array $last = array();

	public function __construct( private LanguageProvider $provider, private TextsPage $texts ) {}

	/** @return array<string, string> Name per language to translate into. */
	public function targets(): array {
		$names = $this->provider->names();
		unset( $names[ $this->provider->default_language() ] );
		return $names;
	}

	/**
	 * All texts that have an original or a translation.
	 *
	 * @param bool $missing Only those that lack a translation.
	 */
	public function entries( bool $missing = false ): \Generator {
		foreach ( $this->objects() as list( $type, $id ) ) {
			foreach ( $this->read( $type, $id ) as $entry ) {
				$translated = array_filter( $entry['translations'], 'strlen' );
				if ( $missing ? $this->missing( $entry ) : ( '' !== $entry['original'] || $translated ) ) {
					yield $entry;
				}
			}
		}
	}

	/** @return string[] Languages in which customers see the default language. */
	public function missing( array $entry ): array {
		// An address of its own is optional.
		return 'slug' === $entry['field'] || ! empty( $entry['optional'] ) || '' === trim( $entry['original'] ) ? array() : array_keys( $entry['translations'], '', true );
	}

	/** One text, or null where the shop has no such object or field. */
	public function find( string $type, int $id, string $field ): ?array {
		if ( ( $this->last['object'] ?? '' ) !== "$type:$id" ) {
			$this->last = array(
				'object'  => "$type:$id",
				'entries' => array_column( $this->read( $type, $id ), null, 'field' ),
			);
		}
		return $this->last['entries'][ $field ] ?? null;
	}

	public function save( array $entry, string $language, string $value ): void {
		$this->last = array();
		match ( $entry['type'] ) {
			'product', 'variation', 'image' => Translations::save_post( $entry['id'], $entry['field'], $language, $value ),
			'term'                          => Translations::save_term( $entry['id'], $entry['field'], $language, $value ),
			'attribute'                     => Translations::save_label( $entry['id'], $language, $value ),
			'shop'                          => ShopTexts::save( $entry['field'], $language, $value ),
		};
	}

	/** Whether the current user may edit the object of an entry. */
	public function may_edit( array $entry ): bool {
		return match ( $entry['type'] ) {
			'product', 'variation', 'image' => current_user_can( 'edit_post', $entry['id'] ),
			'term'                          => current_user_can( 'edit_term', $entry['id'] ),
			'attribute'                     => current_user_can( 'manage_product_terms' ),
			default                         => current_user_can( 'manage_woocommerce' ),
		};
	}

	/** @return \Generator<int, array{0: string, 1: int}> Each product is followed by its editions and images. */
	private function objects(): \Generator {
		$images = array();
		$page   = 0;
		$fresh  = static function ( array $ids ) use ( &$images ): \Generator {
			foreach ( array_unique( array_filter( array_map( 'intval', $ids ) ) ) as $image ) {
				if ( ! isset( $images[ $image ] ) ) {
					$images[ $image ] = true;
					yield array( 'image', $image );
				}
			}
		};
		do {
			$ids = $this->posts( 'product', array( 'posts_per_page' => 100, 'offset' => 100 * $page++ ) );
			update_postmeta_cache( $ids );
			foreach ( $ids as $id ) {
				yield array( 'product', $id );
				$own        = array_merge( array( get_post_meta( $id, '_thumbnail_id', true ) ), explode( ',', (string) get_post_meta( $id, '_product_image_gallery', true ) ) );
				$variations = $this->posts( 'product_variation', array( 'post_parent' => $id, 'posts_per_page' => -1 ) );
				update_postmeta_cache( $variations );
				foreach ( $variations as $variation ) {
					yield array( 'variation', $variation );
					$own[] = get_post_meta( $variation, '_thumbnail_id', true );
				}
				yield from $fresh( $own );
			}
		} while ( $ids );
		foreach ( Translations::taxonomies() as $taxonomy ) {
			$terms = get_terms(
				array(
					'taxonomy'   => $taxonomy,
					'hide_empty' => false,
					'fields'     => 'ids',
				)
			);
			foreach ( is_array( $terms ) ? $terms : array() as $term ) {
				yield array( 'term', (int) $term );
				// Category and brand images.
				yield from $fresh( array( get_term_meta( $term, 'thumbnail_id', true ) ) );
			}
		}
		// Images that are used elsewhere, once they have a translation.
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- once per export or list.
		yield from $fresh( $wpdb->get_col( $wpdb->prepare( "SELECT DISTINCT post_id FROM {$wpdb->postmeta} WHERE meta_key LIKE %s ORDER BY post_id", $wpdb->esc_like( '_linguacart_alt_' ) . '%' ) ) );
		foreach ( wc_get_attribute_taxonomies() as $attribute ) {
			yield array( 'attribute', (int) $attribute->attribute_id );
		}
		yield array( 'shop', 0 );
	}

	/** @return int[] */
	private function posts( string $type, array $query ): array {
		return array_map(
			'intval',
			get_posts(
				$query + array(
					'post_type'        => $type,
					'post_status'      => self::STATUSES,
					'fields'           => 'ids',
					'orderby'          => 'ID',
					'order'            => 'ASC',
					'suppress_filters' => true, // phpcs:ignore WordPressVIPMinimum.Performance.WPQueryParams.SuppressFilters_suppress_filters -- no language filter.
				)
			)
		);
	}

	/** @return array<int, array<string, mixed>> All fields of an object, empty ones included. */
	private function read( string $type, int $id ): array {
		return Content::original(
			fn(): array => match ( $type ) {
				'product'   => $this->product( $id ),
				'variation' => $this->variation( $id ),
				'image'     => $this->image( $id ),
				'term'      => $this->term( $id ),
				'attribute' => $this->attribute( $id ),
				'shop'      => 0 === $id ? $this->shop() : array(),
				default     => array(),
			}
		);
	}

	private function product( int $id ): array {
		$post = get_post( $id );
		if ( ! $post || 'product' !== $post->post_type ) {
			return array();
		}
		$fields = array(
			'title' => array( 'text', $post->post_title ),
			'slug'  => array( 'slug', urldecode( $post->post_name ) ),
			'short' => array( 'html', $post->post_excerpt ),
			'long'  => array( 'html', $post->post_content ),
		);
		foreach ( (array) get_post_meta( $id, '_product_attributes', true ) as $attribute ) {
			// Global attributes are translated once, for all products.
			if ( is_array( $attribute ) && empty( $attribute['is_taxonomy'] ) && '' !== (string) ( $attribute['name'] ?? '' ) ) {
				$fields[ Translations::attribute_field( $attribute['name'] ) ] = array( 'text', $attribute['name'] );
			}
		}
		return $this->post_entries( 'product', $id, $post->post_name, $fields + $this->details( $id ) );
	}

	private function variation( int $id ): array {
		$post = get_post( $id );
		if ( ! $post || 'product_variation' !== $post->post_type ) {
			return array();
		}
		$values = array();
		foreach ( (array) get_post_meta( $id ) as $key => $value ) {
			if ( str_starts_with( (string) $key, 'attribute_' ) ) {
				$values[ $key ] = $value[0];
			}
		}
		ksort( $values );
		$parent = get_post( $post->post_parent );
		$fields = array( 'long' => array( 'html', get_post_meta( $id, '_variation_description', true ) ) );
		return $this->post_entries( 'variation', $id, ( $parent ? $parent->post_name : '' ) . ': ' . implode( ', ', $values ), $fields + $this->details( $id ) );
	}

	private function image( int $id ): array {
		return 'attachment' === get_post_type( $id )
			? $this->post_entries( 'image', $id, wp_basename( (string) get_post_meta( $id, '_wp_attached_file', true ) ), array( 'alt' => array( 'text', get_post_meta( $id, '_wp_attachment_image_alt', true ) ) ) )
			: array();
	}

	/** @return array<string, array{0: string, 1: mixed}> */
	private function details( int $id ): array {
		$fields = array();
		foreach ( Details::FIELDS as $field ) {
			$fields[ "detail_$field" ] = array( 'lines', Details::stored( $id, $field, '' ) );
		}
		return $fields;
	}

	private function term( int $id ): array {
		$term = get_term( $id );
		if ( ! $term instanceof \WP_Term || ! Translations::is_shop_taxonomy( $term->taxonomy ) ) {
			return array();
		}
		$entries = array();
		// WordPress stores "&" in names as an entity, translations are stored as entered.
		foreach ( array( 'name' => array( 'text', wp_specialchars_decode( $term->name, ENT_QUOTES ) ), 'slug' => array( 'slug', urldecode( $term->slug ) ), 'description' => array( 'html', $term->description ) ) as $field => list( $kind, $original ) ) {
			// A series has no page of its own: only its name is shown.
			if ( Series::TAXONOMY === $term->taxonomy && 'name' !== $field ) {
				continue;
			}
			$entries[] = $this->entry( 'term', $id, $field, $term->taxonomy . ': ' . $term->slug, $kind, $original, static fn( $language ) => Translations::term( $id, $field, $language ) );
		}
		return $entries;
	}

	private function attribute( int $id ): array {
		foreach ( wc_get_attribute_taxonomies() as $attribute ) {
			if ( (int) $attribute->attribute_id === $id ) {
				return array( $this->entry( 'attribute', $id, 'label', wc_attribute_taxonomy_name( $attribute->attribute_name ), 'text', $attribute->attribute_label, static fn( $language ) => Translations::label( $id, $language ) ) );
			}
		}
		return array();
	}

	private function shop(): array {
		$entries = array();
		foreach ( $this->texts->fields() as $key => $field ) {
			$entry = $this->entry( 'shop', 0, (string) $key, 'shop', (string) $field['type'], $field['original'], static fn( $language ) => ShopTexts::translation( (string) $key, $language ) );
			// A name another plugin translates itself can be replaced, but is not missing.
			if ( ! empty( $field['external'] ) && ! array_filter( $entry['translations'], 'strlen' ) ) {
				$entry['optional'] = true;
			}
			$entries[] = $entry;
		}
		return $entries;
	}

	/** @param array<string, array{0: string, 1: mixed}> $fields Kind and original per field. */
	private function post_entries( string $type, int $id, string $reference, array $fields ): array {
		$entries = array();
		foreach ( $fields as $field => list( $kind, $original ) ) {
			$entries[] = $this->entry( $type, $id, (string) $field, $reference, $kind, $original, static fn( $language ) => Translations::post( $id, (string) $field, $language ) );
		}
		return $entries;
	}

	private function entry( string $type, int $id, string $field, string $reference, string $kind, $original, callable $translation ): array {
		$languages = array_keys( $this->targets() );
		return array(
			'type'         => $type,
			'id'           => $id,
			'field'        => $field,
			'reference'    => $reference,
			'kind'         => $kind,
			'original'     => (string) $original,
			'translations' => array_combine( $languages, array_map( $translation, $languages ) ),
		);
	}
}
