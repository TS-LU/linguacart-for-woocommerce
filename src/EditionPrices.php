<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * The same price for every language of a book, unless an edition has its own. The price is copied
 * from the edition in the default language with otherwise equal attributes whenever one of the two
 * is saved, so everything that reads prices finds an ordinary one.
 */
final class EditionPrices {
	/** Variation meta: "yes" follows the default language, "no" has its own price. */
	public const META = '_linguacart_same_price';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_action( 'woocommerce_before_product_object_save', array( $this, 'follow' ) );
		add_action( 'woocommerce_after_product_object_save', array( $this, 'pass_on' ) );
	}

	/** Without a decision, an edition with a price keeps it and one without follows. */
	public static function follows( \WC_Product_Variation $variation ): bool {
		$choice = (string) $variation->get_meta( self::META, true, 'edit' );
		return 'yes' === $choice || ( '' === $choice && '' === (string) $variation->get_regular_price( 'edit' ) );
	}

	public function follow( $product ): void {
		if ( ! $product instanceof \WC_Product_Variation || ! $this->is_other_edition( $product ) || ! self::follows( $product ) ) {
			return;
		}
		foreach ( $this->siblings( $product ) as $sibling ) {
			if ( Editions::language_of( $sibling ) === $this->provider->default_language() && '' !== (string) $sibling->get_regular_price( 'edit' ) ) {
				$product->set_regular_price( $sibling->get_regular_price( 'edit' ) );
				$product->set_sale_price( $sibling->get_sale_price( 'edit' ) );
				$product->set_date_on_sale_from( $sibling->get_date_on_sale_from( 'edit' ) );
				$product->set_date_on_sale_to( $sibling->get_date_on_sale_to( 'edit' ) );
				$product->update_meta_data( self::META, 'yes' );
				return;
			}
		}
	}

	public function pass_on( $product ): void {
		if ( ! $product instanceof \WC_Product_Variation || Editions::language_of( $product ) !== $this->provider->default_language()
			|| '' === (string) $product->get_regular_price( 'edit' ) ) {
			return;
		}
		foreach ( $this->siblings( $product ) as $sibling ) {
			if ( $this->is_other_edition( $sibling ) && self::follows( $sibling ) && self::price( $sibling ) !== self::price( $product ) ) {
				$sibling->save();
			}
		}
	}

	private function is_other_edition( \WC_Product_Variation $variation ): bool {
		$taxonomy = Editions::taxonomy();
		return '' !== $taxonomy && '' !== (string) ( $variation->get_attributes( 'edit' )[ $taxonomy ] ?? '' )
			&& Editions::language_of( $variation ) !== $this->provider->default_language();
	}

	/**
	 * Editions of the same book that differ in the language only.
	 *
	 * @return \WC_Product_Variation[]
	 */
	private function siblings( \WC_Product_Variation $variation ): array {
		$taxonomy = Editions::taxonomy();
		$others   = static function ( \WC_Product_Variation $edition ) use ( $taxonomy ): array {
			$attributes = $edition->get_attributes( 'edit' );
			unset( $attributes[ $taxonomy ] );
			ksort( $attributes );
			return $attributes;
		};
		$siblings = array();
		if ( ! $variation->get_parent_id( 'edit' ) ) {
			return $siblings;
		}
		// Read from the database: the list WooCommerce caches is refreshed after a save only.
		$ids = get_posts(
			array(
				'post_type'        => 'product_variation',
				'post_parent'      => $variation->get_parent_id( 'edit' ),
				'post_status'      => array( 'publish', 'private' ),
				'numberposts'      => -1,
				'fields'           => 'ids',
				'orderby'          => array(
					'menu_order' => 'ASC',
					'ID'         => 'ASC',
				),
				'suppress_filters' => true, // phpcs:ignore WordPressVIPMinimum.Performance.WPQueryParams.SuppressFilters_suppress_filters -- no language filter.
			)
		);
		foreach ( $ids as $id ) {
			$sibling = (int) $id === $variation->get_id() ? null : wc_get_product( $id );
			if ( $sibling instanceof \WC_Product_Variation && $others( $sibling ) === $others( $variation ) ) {
				$siblings[] = $sibling;
			}
		}
		return $siblings;
	}

	/** @return string[] */
	private static function price( \WC_Product_Variation $variation ): array {
		return array_map(
			'strval',
			array(
				$variation->get_regular_price( 'edit' ),
				$variation->get_sale_price( 'edit' ),
				$variation->get_date_on_sale_from( 'edit' ),
				$variation->get_date_on_sale_to( 'edit' ),
			)
		);
	}
}
