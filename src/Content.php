<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Shows product and term texts in the language of the request. Missing translations fall back to
 * the original. Code that stores what it has read has to run inside original().
 */
final class Content {
	/** Above zero while original values are needed. */
	private static int $suspended = 0;

	/** Set when another plugin keeps its own data store for variations. */
	private static bool $foreign_store = false;

	public function __construct( private LanguageProvider $provider ) {}

	/**
	 * Runs the callback without any translation.
	 *
	 * @template T
	 * @param callable():T $callback
	 * @return T
	 */
	public static function original( callable $callback ) {
		++self::$suspended;
		try {
			return $callback();
		} finally {
			--self::$suspended;
		}
	}

	public function register(): void {
		// Last, so that a replacement by another plugin is seen.
		add_filter( 'woocommerce_data_stores', array( $this, 'data_stores' ), PHP_INT_MAX );
		add_filter( 'woocommerce_get_product_terms', array( $this, 'product_terms' ), 9, 4 );

		// Before texturize, autop, blocks and shortcodes, so translations get the same treatment.
		add_filter( 'the_title', array( $this, 'title' ), 9, 2 );
		add_filter( 'single_post_title', array( $this, 'document_title' ), 9, 2 );
		add_filter( 'the_content', array( $this, 'content' ), 1 );
		add_filter( 'get_the_excerpt', array( $this, 'excerpt' ), 1, 2 );
		add_filter( 'woocommerce_short_description', array( $this, 'short_description' ), 1 );

		add_filter( 'woocommerce_product_tabs', array( $this, 'tabs' ), 9 );

		add_filter( 'woocommerce_product_get_name', array( $this, 'product_name' ), 9, 2 );
		add_filter( 'woocommerce_product_variation_get_name', array( $this, 'product_name' ), 9, 2 );
		add_filter( 'woocommerce_product_title', array( $this, 'product_name' ), 9, 2 );
		add_filter( 'woocommerce_product_get_short_description', array( $this, 'product_short_description' ), 9, 2 );
		add_filter( 'woocommerce_product_get_description', array( $this, 'product_description' ), 9, 2 );
		add_filter( 'woocommerce_product_variation_get_description', array( $this, 'product_description' ), 9, 2 );

		add_filter( 'get_term', array( $this, 'term' ), 9 );
		add_filter( 'term_description', array( $this, 'term_description' ), 9, 4 );
		add_filter( 'woocommerce_taxonomy_archive_description_raw', array( $this, 'archive_description' ), 9, 2 );
		add_filter( 'wp_update_term_data', array( $this, 'keep_term_name' ), 10, 3 );

		add_filter( 'woocommerce_attribute_label', array( $this, 'attribute_label' ), 9, 3 );
		add_filter( 'get_post_metadata', array( $this, 'image_alt' ), 9, 3 );
	}

	public function title( $title, $post_id = 0 ) {
		$post = $post_id ? get_post( $post_id ) : null;
		return $post ? $this->name( (string) $title, $post ) : $title;
	}

	public function document_title( $title, $post = null ) {
		return $post instanceof \WP_Post ? $this->name( (string) $title, $post ) : $title;
	}

	public function content( $content ) {
		$post = get_post();
		// the_content also runs for texts that are not the current product.
		if ( ! $post || 'product' !== $post->post_type || trim( (string) $content ) !== trim( $post->post_content ) ) {
			return $content;
		}
		return $this->post_text( $post->ID, 'long', (string) $content );
	}

	public function excerpt( $excerpt, $post = null ) {
		if ( ! $post instanceof \WP_Post || 'product' !== $post->post_type || $excerpt !== $post->post_excerpt ) {
			return $excerpt;
		}
		return $this->post_text( $post->ID, 'short', (string) $excerpt );
	}

	public function short_description( $excerpt ) {
		$post = get_post();
		// An empty text belongs to the product only on its own page.
		if ( '' === $excerpt && ( ! $post || get_queried_object_id() !== $post->ID ) ) {
			return $excerpt;
		}
		return $this->excerpt( $excerpt, $post );
	}

	/** @param array<string, string> $stores */
	public function data_stores( array $stores ): array {
		// Only WooCommerce's own store is replaced. Another plugin's store stays.
		self::$foreign_store = 'WC_Product_Variation_Data_Store_CPT' !== ( $stores['product-variation'] ?? null );
		if ( ! self::$foreign_store ) {
			$stores['product-variation'] = VariationDataStore::class;
		}
		return $stores;
	}

	/**
	 * WooCommerce caches these lists under a key without a language, so with a persistent object
	 * cache one language would show, and be stored, in another. They are read again instead.
	 */
	public function product_terms( $terms, $product_id, $taxonomy, $args ) {
		return Translations::is_shop_taxonomy( (string) $taxonomy ) ? wp_get_post_terms( $product_id, $taxonomy, $args ) : $terms;
	}

	/** A product without an original description still shows a translated one. */
	public function tabs( $tabs ) {
		$post     = get_post();
		$language = $this->language();
		if ( isset( $tabs['description'] ) || '' === $language || ! $post || '' === Translations::post( $post->ID, 'long', $language ) ) {
			return $tabs;
		}
		$tabs['description'] = array(
			'title'    => __( 'Description', 'woocommerce' ), // phpcs:ignore WordPress.WP.I18n.TextDomainMismatch -- WooCommerce's own tab title.
			'priority' => 10,
			'callback' => 'woocommerce_product_description_tab',
		);
		return $tabs;
	}

	public function product_name( $name, $product ) {
		// A new product has no ID yet, and get_post( 0 ) would answer with the current post.
		$post = $product->get_id() ? get_post( $product->get_id() ) : null;
		if ( ! $post ) {
			return $name;
		}
		return $product instanceof \WC_Product_Variation
			? $this->variation_name( (string) $name, $product, $post )
			: $this->name( (string) $name, $post );
	}

	public function product_short_description( $text, $product ) {
		return $this->post_text( $product->get_id(), 'short', (string) $text );
	}

	public function product_description( $text, $product ) {
		return $this->post_text( $product->get_id(), 'long', (string) $text );
	}

	public function term( $term ) {
		// The taxonomy first: asking for the language reads terms of Polylang, which come back here.
		if ( ! $term instanceof \WP_Term || ! Translations::is_shop_taxonomy( $term->taxonomy ) ) {
			return $term;
		}
		$language = $this->language();
		if ( '' === $language ) {
			return $term;
		}
		$name = Translations::term( $term->term_id, 'name', $language );
		if ( '' === $name ) {
			return $term;
		}
		$term       = clone $term;
		$term->name = $name;
		return $term;
	}

	/** The description is replaced where it is printed, so that it is never written back. */
	public function term_description( $description, $term_id = 0, $taxonomy = '', $context = 'display' ) {
		$language = $this->language();
		if ( '' === $language || 'display' !== $context || ! Translations::is_shop_taxonomy( (string) $taxonomy ) ) {
			return $description;
		}
		$translation = Translations::term( (int) $term_id, 'description', $language );
		return '' === $translation ? $description : $translation;
	}

	public function archive_description( $description, $term ) {
		return $term instanceof \WP_Term
			? $this->term_description( $description, $term->term_id, $term->taxonomy )
			: $description;
	}

	/** wp_update_term() starts from get_term(), which may carry the translated name. */
	public function keep_term_name( $data, $term_id, $taxonomy ) {
		$language = $this->language();
		if ( '' === $language || ! Translations::is_shop_taxonomy( (string) $taxonomy ) ) {
			return $data;
		}
		$translation = Translations::term( (int) $term_id, 'name', $language );
		// Encoded the way wp_update_term() does it, "&" for example.
		if ( '' === $translation
			|| wp_unslash( sanitize_term_field( 'name', wp_slash( $translation ), (int) $term_id, $taxonomy, 'db' ) ) !== $data['name'] ) {
			return $data;
		}
		$term = self::original( fn() => get_term( (int) $term_id, $taxonomy ) );
		if ( $term instanceof \WP_Term ) {
			$data['name'] = $term->name;
		}
		return $data;
	}

	public function attribute_label( $label, $name, $product = null ) {
		$language = $this->language();
		if ( '' === $language ) {
			return $label;
		}
		if ( taxonomy_is_product_attribute( (string) $name ) ) {
			$translation = Translations::label( wc_attribute_taxonomy_id_by_name( (string) $name ), $language );
		} else {
			// The variation form asks without a product.
			$product = $product instanceof \WC_Product ? $product : ( $GLOBALS['product'] ?? null );
			if ( ! $product instanceof \WC_Product ) {
				return $label;
			}
			$id          = $product->get_parent_id() ? $product->get_parent_id() : $product->get_id();
			$translation = Translations::post( $id, Translations::attribute_field( $this->attribute_name( $id, (string) $name ) ), $language );
		}
		return '' === $translation ? $label : $translation;
	}

	public function image_alt( $value, $post_id, $meta_key ) {
		if ( '_wp_attachment_image_alt' !== $meta_key ) {
			return $value;
		}
		$language    = $this->language();
		$translation = '' === $language ? '' : Translations::post( (int) $post_id, 'alt', $language );
		// get_metadata() takes the first entry when a single value is asked for.
		return '' === $translation ? $value : array( $translation );
	}

	/** A variation is named after its product, followed by its attribute values. */
	private function name( string $name, \WP_Post $post ): string {
		$language = $this->language();
		if ( '' === $language ) {
			return $name;
		}
		if ( 'product_variation' === $post->post_type ) {
			$post = get_post( $post->post_parent );
		}
		if ( $post && 'page' === $post->post_type ) {
			return $this->shop_title( $name, $post, $language );
		}
		if ( ! $post || 'product' !== $post->post_type || '' === $post->post_title ) {
			return $name;
		}
		$translation = Translations::post( $post->ID, 'title', $language );
		if ( '' === $translation ) {
			return $name;
		}
		if ( $name === $post->post_title || str_starts_with( $name, $post->post_title . ' - ' ) ) {
			return $translation . substr( $name, strlen( $post->post_title ) );
		}
		// "Private: …" and "Protected: …".
		if ( ( 'private' === $post->post_status || '' !== $post->post_password ) && str_ends_with( $name, $post->post_title ) ) {
			return substr( $name, 0, -strlen( $post->post_title ) ) . $translation;
		}
		return $name;
	}

	/** The product list is headed with the title of the shop page, here of its translation. */
	private function shop_title( string $name, \WP_Post $page, string $language ): string {
		if ( ! function_exists( 'wc_get_page_id' ) || wc_get_page_id( 'shop' ) !== $page->ID || $name !== $page->post_title ) {
			return $name;
		}
		$translation = $this->provider->page_translation( $page->ID, $language );
		$title       = $translation ? (string) get_post_field( 'post_title', $translation ) : '';
		return '' === $title ? $name : $title;
	}

	private function variation_name( string $name, \WC_Product_Variation $product, \WP_Post $post ): string {
		$parent = $this->language() && $post->post_parent ? get_post( $post->post_parent ) : null;
		if ( ! $parent || ! str_starts_with( $name, $parent->post_title . ' - ' ) ) {
			return $this->name( $name, $post );
		}
		$values = fn(): string => wc_get_formatted_variation( $product->get_attributes(), true, false );
		// Only a suffix made of the attribute values is rebuilt, one set by hand stays.
		if ( substr( $name, strlen( $parent->post_title . ' - ' ) ) !== self::original( $values ) ) {
			return $this->name( $name, $post );
		}
		return $this->name( $parent->post_title, $parent ) . ' - ' . $values();
	}

	/**
	 * The name of a product's own attribute. WooCommerce also asks with the key it made of the
	 * name, in the locale of whoever saved the product.
	 */
	private function attribute_name( int $product_id, string $name ): string {
		foreach ( (array) get_post_meta( $product_id, '_product_attributes', true ) as $key => $attribute ) {
			if ( $key === $name && isset( $attribute['name'] ) ) {
				return (string) $attribute['name'];
			}
		}
		return $name;
	}

	private function post_text( int $post_id, string $field, string $original ): string {
		$language = $this->language();
		if ( '' === $language || $post_id <= 0 || ! in_array( get_post_type( $post_id ), array( 'product', 'product_variation' ), true ) ) {
			return $original;
		}
		$translation = Translations::post( $post_id, $field, $language );
		return '' === $translation ? $original : $translation;
	}

	/** The language to translate into, or an empty string where the original has to stay. */
	private function language(): string {
		if ( self::$suspended || ( self::$foreign_store && $this->is_building_stored_text() ) ) {
			return '';
		}
		return Language::display( $this->provider );
	}

	/**
	 * With another data store for variations, the texts WooCommerce is about to store are only
	 * recognised by the method that builds them.
	 */
	private function is_building_stored_text(): bool {
		$functions = array_column( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS ), 'function' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_debug_backtrace
		return (bool) array_intersect( $functions, array( 'generate_product_title', 'generate_attribute_summary' ) );
	}
}
