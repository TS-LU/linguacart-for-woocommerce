<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * What a shop has to say about a printed book: delivery time, manufacturer, responsible person and
 * safety information. Each text can be set for the shop, for a product and for an edition, the
 * closest one counts. They are shown for what is shipped only. The plugin does not know which of
 * them a shop needs.
 */
final class Details {
	/** Fields, in the order they are shown in. */
	public const FIELDS = array( 'delivery', 'manufacturer', 'responsible', 'safety' );

	/** Order item meta: the delivery time the customer was told, in the language of the order. */
	public const ORDERED = 'linguacart_delivery_time';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'woocommerce_product_tabs', array( $this, 'tab' ), 20 );
		// Next to the button: the product page, and each variation as it is chosen.
		add_filter( 'woocommerce_get_stock_html', array( $this, 'next_to_stock' ), 20, 2 );
		add_filter( 'woocommerce_get_item_data', array( $this, 'cart_line' ), 10, 2 );
		add_action( 'woocommerce_checkout_create_order_line_item', array( $this, 'order_line' ), 10, 3 );
		add_filter( 'woocommerce_order_item_display_meta_key', array( $this, 'ordered_label' ), 10, 2 );
		add_filter( 'woocommerce_order_item_display_meta_value', array( $this, 'ordered_value' ), 10, 3 );
	}

	/** Meta key without language, option name for the shop, and key of the shop text. */
	public static function key( string $field ): string {
		return "linguacart_detail_$field";
	}

	/** The text stored with one product or edition. The language "" stands for the default language. */
	public static function stored( int $post_id, string $field, string $language ): string {
		return '' === $language
			? Translations::safe( get_post_meta( $post_id, '_' . self::key( $field ), true ), 'lines' )
			: Translations::post( $post_id, "detail_$field", $language );
	}

	public static function save( int $post_id, string $field, string $language, string $value ): void {
		if ( '' !== $language ) {
			Translations::save_post( $post_id, "detail_$field", $language, $value );
		} elseif ( '' === $value ) {
			delete_post_meta( $post_id, '_' . self::key( $field ) );
		} else {
			update_post_meta( $post_id, '_' . self::key( $field ), wp_slash( $value ) );
		}
	}

	/** Several lines of plain text. Browsers send them with other line ends. */
	public static function clean( string $value ): string {
		return sanitize_textarea_field( str_replace( array( "\r\n", "\r" ), "\n", $value ) );
	}

	/** The text for a product in a language: from the edition, else the product, else the shop. */
	public static function text( \WC_Product $product, string $field, string $language ): string {
		foreach ( array_filter( array( $product->get_id(), $product->get_parent_id() ) ) as $id ) {
			$text = '' === $language ? '' : self::stored( $id, $field, $language );
			$text = '' === $text ? self::stored( $id, $field, '' ) : $text;
			if ( '' !== $text ) {
				return $text;
			}
		}
		$text        = (string) get_option( self::key( $field ), '' );
		$translation = '' === $text || '' === $language ? '' : ShopTexts::translation( self::key( $field ), $language );
		return '' === $translation ? $text : $translation;
	}

	/** Whether the shop ships it. An external product is sold and shipped by another website. */
	private static function is_shipped( \WC_Product $product ): bool {
		return $product->needs_shipping() && ! $product->is_type( 'external' );
	}

	/** Delivery time, or an empty string for what is not shipped or not there. */
	public function delivery( \WC_Product $product, int $quantity = 1 ): string {
		if ( ! self::is_shipped( $product ) ) {
			return '';
		}
		$date = PreOrders::date( $product );
		if ( null !== $date ) {
			$text = PreOrders::text( $date, '' === Language::display( $this->provider ) );
		} else {
			// The usual time would be wrong for these.
			$text = ! $product->is_in_stock() || $product->is_on_backorder( $quantity ) ? '' : self::text( $product, 'delivery', Language::display( $this->provider ) );
		}
		/**
		 * Delivery time of a product or an edition. An empty text hides it.
		 *
		 * @param string      $text    Plain text in the language of the page.
		 * @param \WC_Product $product The product or edition.
		 */
		return (string) apply_filters( 'linguacart_delivery_time', $text, $product );
	}

	/**
	 * Everything there is to say about a product or an edition, without its ISBN.
	 *
	 * @return array<string, array{label: string, value: string}> Plain text per field.
	 */
	public function details( \WC_Product $product ): array {
		$details = array();
		foreach ( self::is_shipped( $product ) ? self::FIELDS : array() as $field ) {
			$value = 'delivery' === $field ? $this->delivery( $product ) : self::text( $product, $field, Language::display( $this->provider ) );
			if ( '' !== $value ) {
				$details[ $field ] = array(
					'label' => self::label( $field ),
					'value' => $value,
				);
			}
		}
		return $details;
	}

	public function tab( $tabs ) {
		$product = $GLOBALS['product'] ?? null;
		if ( ! $product instanceof \WC_Product ) {
			return $tabs;
		}
		$groups = $this->groups( $product );
		if ( $groups ) {
			$tabs['linguacart_details'] = array(
				'title'    => __( 'Product details', 'linguacart-for-woocommerce' ),
				'priority' => 25,
				'callback' => fn() => $this->print_groups( $groups ),
			);
		}
		return $tabs;
	}

	public function next_to_stock( $html, $product ) {
		$text = $product instanceof \WC_Product && Language::is_shop_request() ? $this->delivery( $product ) : '';
		return '' === $text ? $html : $html . '<p class="linguacart-delivery-time">' . esc_html( self::label( 'delivery' ) . ': ' . $text ) . '</p>';
	}

	public function cart_line( $data, $item ) {
		$product = $item['data'] ?? null;
		$text    = $product instanceof \WC_Product ? $this->delivery( $product, (int) ( $item['quantity'] ?? 1 ) ) : '';
		if ( '' !== $text ) {
			$data[] = array(
				'key'   => self::label( 'delivery' ),
				'value' => esc_html( $text ),
			);
		}
		return $data;
	}

	/** Kept with the order, so that a later change does not alter what the customer was told. */
	public function order_line( $item, $key, $values ): void {
		$product = $values['data'] ?? null;
		$text    = $product instanceof \WC_Product ? $this->delivery( $product, (int) ( $values['quantity'] ?? 1 ) ) : '';
		if ( '' !== $text ) {
			$item->update_meta_data( self::ORDERED, $text );
		}
	}

	public function ordered_label( $label, $meta ) {
		return self::ORDERED === ( $meta->key ?? '' ) ? self::label( 'delivery' ) : $label;
	}

	/** Emails to the shop are in the default language. A text changed since then stays as ordered. */
	public function ordered_value( $value, $meta, $item ) {
		if ( self::ORDERED !== ( $meta->key ?? '' ) || '' === Language::forced() || ! $item instanceof \WC_Order_Item_Product || ! function_exists( 'linguacart_order_language' ) ) {
			return $value;
		}
		$product = $item->get_product();
		$order   = $item->get_order();
		if ( ! $product || ! $order ) {
			return $value;
		}
		$ordered = linguacart_order_language( $order );
		$shown   = Language::forced();
		if ( $shown === $ordered ) {
			return $value;
		}
		$default = $this->provider->default_language();
		$date    = PreOrders::date( $product );
		if ( null !== $date ) {
			$told = Language::run( $this->provider, $ordered, static fn(): string => PreOrders::text( $date, $ordered === $default ) );
			return $told === $meta->value ? PreOrders::text( $date, $shown === $default ) : $value;
		}
		return self::text( $product, 'delivery', $ordered === $default ? '' : $ordered ) === $meta->value
			? self::text( $product, 'delivery', $shown === $default ? '' : $shown )
			: $value;
	}

	public static function label( string $field ): string {
		return array(
			'delivery'     => __( 'Delivery time', 'linguacart-for-woocommerce' ),
			'manufacturer' => __( 'Manufacturer', 'linguacart-for-woocommerce' ),
			'responsible'  => __( 'Responsible person in the EU', 'linguacart-for-woocommerce' ),
			'safety'       => __( 'Safety information', 'linguacart-for-woocommerce' ),
		)[ $field ];
	}

	/**
	 * The product, or its editions that customers can see. Editions with the same details are one
	 * group, so that an address is not repeated for each language.
	 *
	 * @return array<int, array{editions: array<int, array{name: string, code: string}>, details: array<string, array{label: string, value: string}>}>
	 */
	private function groups( \WC_Product $product ): array {
		$groups = array();
		foreach ( $product instanceof \WC_Product_Variable ? $product->get_available_variations( 'objects' ) : array( $product ) as $edition ) {
			$details = $this->details( $edition );
			$code    = $this->code( $edition );
			if ( ! $details && '' === $code ) {
				continue;
			}
			$key                          = md5( (string) wp_json_encode( $details ) );
			$groups[ $key ]['details']    = $details;
			$groups[ $key ]['editions'][] = array(
				'name' => $edition instanceof \WC_Product_Variation ? wc_get_formatted_variation( $edition->get_attributes(), true, false ) : '',
				'code' => $code,
			);
		}
		return array_values( $groups );
	}

	/** The ISBN of a product or an edition as it was entered, or an empty string. */
	public static function isbn( \WC_Product $product ): string {
		// Without the fallback to the product: an ISBN belongs to one edition.
		$code = (string) $product->get_global_unique_id( 'edit' );
		return preg_match( '/^97[89]\d{10}$|^\d{9}[\dX]$/i', str_replace( '-', '', $code ) ) ? $code : '';
	}

	/** The number of the book with its name. WooCommerce has one field for all kinds. */
	private function code( \WC_Product $product ): string {
		// Without the fallback to the product: an ISBN belongs to one edition.
		$code = (string) $product->get_global_unique_id( 'edit' );
		if ( '' === $code ) {
			return '';
		}
		return ( '' === self::isbn( $product ) ? 'GTIN ' : 'ISBN ' ) . $code;
	}

	/** Tables have the classes of WooCommerce's own, so that themes style them. */
	private function print_groups( array $groups ): void {
		echo '<div class="linguacart-details"><h2>' . esc_html__( 'Product details', 'linguacart-for-woocommerce' ) . '</h2>';
		foreach ( $groups as $group ) {
			echo '<table class="woocommerce-product-attributes shop_attributes"><tbody>';
			foreach ( $group['editions'] as $edition ) {
				$cells = array_filter( array( $edition['name'], $edition['code'] ), 'strlen' );
				if ( $cells ) {
					echo '<tr class="linguacart-edition"><th scope="row">' . esc_html( $edition['name'] ? $edition['name'] : strtok( $edition['code'], ' ' ) ) . '</th><td>'
						. esc_html( $edition['name'] ? $edition['code'] : substr( strstr( $edition['code'], ' ' ), 1 ) ) . '</td></tr>';
				}
			}
			foreach ( $group['details'] as $field => $detail ) {
				echo '<tr class="linguacart-detail-' . esc_attr( $field ) . '"><th scope="row">' . esc_html( $detail['label'] ) . '</th><td>'
					. wp_kses_post( nl2br( make_clickable( esc_html( $detail['value'] ) ) ) ) . '</td></tr>';
			}
			echo '</tbody></table>';
		}
		echo '</div>';
	}
}
