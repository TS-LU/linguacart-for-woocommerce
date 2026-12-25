<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Structured data on the page of a book, after schema.org: the Book, with one Book per edition.
 * Off until it is switched on, as themes and SEO plugins often publish the same.
 */
final class BookData {
	public const OPTION = 'linguacart_book_data';

	/** bookFormat per value of the format attribute. Other values, "printed" for one, name no format. */
	private const FORMATS = array(
		'e-book'    => 'EBook',
		'ebook'     => 'EBook',
		'paperback' => 'Paperback',
		'hardcover' => 'Hardcover',
		'audiobook' => 'AudiobookFormat',
	);

	public function register(): void {
		add_action( 'wp_footer', array( $this, 'print_data' ) );
	}

	public function print_data(): void {
		if ( 'yes' !== get_option( self::OPTION, 'no' ) || ! is_product() ) {
			return;
		}
		$product = wc_get_product( get_queried_object_id() );
		if ( ! $product || post_password_required( $product->get_id() ) ) {
			return;
		}
		$data = $this->data( $product );
		if ( $data ) {
			wp_print_inline_script_tag( (string) wp_json_encode( $data, JSON_HEX_TAG | JSON_HEX_AMP ), array( 'type' => 'application/ld+json' ) );
		}
	}

	/** @return array<string, mixed> Empty for what is no book. */
	private function data( \WC_Product $product ): array {
		$editions = array();
		$is_book  = '' !== Details::isbn( $product );
		$language = Editions::taxonomy();
		if ( $product instanceof \WC_Product_Variable ) {
			$is_book = '' !== $language && isset( $product->get_attributes( 'edit' )[ $language ] );
			foreach ( $product->get_available_variations( 'objects' ) as $variation ) {
				if ( $variation->variation_is_visible() ) {
					$editions[] = $this->edition( $variation );
					$is_book    = $is_book || '' !== Details::isbn( $variation );
				}
			}
		}
		$data = array();
		if ( $is_book ) {
			$url  = $product->get_permalink();
			$data = array(
				'@context' => 'https://schema.org',
				'@type'    => 'Book',
				'@id'      => $url . '#book',
				'name'     => $this->text( $product->get_name() ),
				'url'      => $url,
			);
			$series = Series::of( $product->get_id() );
			if ( $series ) {
				$data['isPartOf'] = array(
					'@type' => 'BookSeries',
					'name'  => $this->text( $series->name ),
				);
				$volume           = Series::volume( $product->get_id() );
				if ( $volume ) {
					$data['position'] = $volume;
				}
			}
			if ( $editions ) {
				$data['workExample'] = $editions;
			} else {
				$data += $this->sale( $product );
			}
		}
		/**
		 * The structured data of a book. An empty array prints none.
		 *
		 * @param array<string, mixed> $data    schema.org Book, or empty.
		 * @param \WC_Product          $product The product of the page.
		 */
		return (array) apply_filters( 'linguacart_book_data', $data, $product );
	}

	/** @return array<string, mixed> */
	private function edition( \WC_Product_Variation $edition ): array {
		$data     = array(
			'@type' => 'Book',
			'name'  => $this->text( $edition->get_name() ),
		);
		$language = Editions::language_of( $edition );
		if ( '' !== $language ) {
			$data['inLanguage'] = $language;
		}
		$format = (string) ( $edition->get_attributes( 'edit' )['pa_format'] ?? '' );
		if ( isset( self::FORMATS[ $format ] ) ) {
			$data['bookFormat'] = 'https://schema.org/' . self::FORMATS[ $format ];
		}
		return $data + $this->sale( $edition );
	}

	/** @return array<string, mixed> ISBN and offer, each only where there is one. */
	private function sale( \WC_Product $product ): array {
		$data = array();
		$isbn = Details::isbn( $product );
		if ( '' !== $isbn ) {
			$data['isbn'] = $isbn;
		}
		// No offer for what nobody can buy, for example while another plugin has closed the sale.
		// An external product is sold by another website, so this shop never counts it as purchasable.
		$closed = ! $product->is_purchasable() && ! $product->is_type( 'external' );
		if ( '' === (string) $product->get_price() || $closed || $product->is_type( 'variable' ) || $product->is_type( 'grouped' ) ) {
			return $data;
		}
		if ( null !== PreOrders::date( $product ) ) {
			$availability = 'PreOrder';
		} elseif ( ! $product->is_in_stock() ) {
			$availability = 'OutOfStock';
		} else {
			$availability = $product->is_on_backorder() ? 'BackOrder' : 'InStock';
		}
		$data['offers'] = array(
			'@type'         => 'Offer',
			// As the shop shows it, with or without tax.
			'price'         => wc_format_decimal( wc_get_price_to_display( $product ), wc_get_price_decimals() ),
			'priceCurrency' => get_woocommerce_currency(),
			'availability'  => 'https://schema.org/' . $availability,
			'url'           => $product->get_permalink(),
		);
		return $data;
	}

	private function text( string $text ): string {
		return html_entity_decode( wp_strip_all_tags( $text ), ENT_QUOTES, 'UTF-8' );
	}
}
