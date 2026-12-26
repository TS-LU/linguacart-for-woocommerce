<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * The same book in two languages, bought together. Both editions go into the cart as ordinary lines,
 * so stock, refunds and the sales report are those of any other sale. A discount, where the shop has
 * set one, is taken off the prices of those lines, as long as two languages of a book are in the cart.
 */
final class Bundle {
	public const OPTION   = 'linguacart_bundle';
	public const DISCOUNT = 'linguacart_bundle_discount';

	/** Name of the form fields. */
	private const BOOK   = 'linguacart_set_book';
	private const FIRST  = 'linguacart_set_first';
	private const SECOND = 'linguacart_set_second';

	/** Note on an order line. */
	private const META = 'linguacart_set_discount';

	/** @var \WeakMap<\WC_Product, array{0: float, 1: float}> Price of a cart line before and after the discount. */
	private \WeakMap $prices;

	/** @var array<string, float> Money taken off each cart line, by its key. */
	private array $taken = array();

	public function __construct( private EditionList $list, private LanguageProvider $provider ) {
		$this->prices = new \WeakMap();
	}

	public function register(): void {
		// Also with the offer switched off: orders placed with it keep their note.
		add_filter( 'woocommerce_order_item_display_meta_key', array( $this, 'meta_label' ), 10, 2 );
		add_filter( 'woocommerce_order_item_display_meta_value', array( $this, 'meta_value' ), 10, 2 );
		if ( 'yes' !== get_option( self::OPTION, 'no' ) ) {
			return;
		}
		// Between the list of editions and the wish for a language.
		add_action( 'woocommerce_variable_add_to_cart', array( $this, 'show' ), 35 );
		add_filter( 'render_block_woocommerce/add-to-cart-with-options', array( $this, 'after_block' ), 15, 3 );
		add_action( 'wp_loaded', array( $this, 'receive' ), 20 );
		// Others see the price of the shop first, and the discount comes after their changes.
		add_action( 'woocommerce_before_calculate_totals', array( $this, 'restore' ), PHP_INT_MIN );
		add_action( 'woocommerce_before_calculate_totals', array( $this, 'discount' ), 1000 );
		// The mini cart shows a cart from the session without calculating it again.
		add_action( 'woocommerce_cart_loaded_from_session', array( $this, 'discount' ), 1000 );
		add_filter( 'woocommerce_get_item_data', array( $this, 'item_data' ), 10, 2 );
		add_action( 'woocommerce_checkout_create_order_line_item', array( $this, 'order_line' ), 10, 2 );
	}

	/** The discount in percent, 0 without one. */
	public static function percent(): float {
		return min( 90.0, max( 0.0, (float) wc_format_decimal( get_option( self::DISCOUNT, '' ) ) ) );
	}

	/**
	 * The editions that can be bought now, those in the language of the page first.
	 *
	 * @return array<int, \WC_Product_Variation>
	 */
	private function editions( $product ): array {
		$taxonomy  = Editions::taxonomy();
		$attribute = '' !== $taxonomy && $product instanceof \WC_Product_Variable ? ( $product->get_attributes( 'edit' )[ $taxonomy ] ?? null ) : null;
		if ( ! $attribute instanceof \WC_Product_Attribute || ! $attribute->get_variation() ) {
			return array();
		}
		$page  = $this->provider->current();
		$first = array();
		$rest  = array();
		foreach ( $product->get_available_variations( 'objects' ) as $edition ) {
			// One that leaves a choice open, the language for example, cannot go into the cart as it is.
			if ( '' === Editions::language_of( $edition ) || in_array( '', $edition->get_variation_attributes(), true )
				|| ! $edition->variation_is_visible() || ! $this->list->buyable( $product, $edition ) ) {
				continue;
			}
			if ( Editions::language_of( $edition ) === $page ) {
				$first[ $edition->get_id() ] = $edition;
			} else {
				$rest[ $edition->get_id() ] = $edition;
			}
		}
		$editions  = $first + $rest;
		$languages = array_unique( array_map( array( Editions::class, 'language_of' ), $editions ) );
		/**
		 * Whether a book offers two languages together, where the offer is switched on.
		 *
		 * @param bool        $show    True for a book that can be bought in two languages.
		 * @param \WC_Product $product The book.
		 */
		return apply_filters( 'linguacart_bundle', count( $languages ) > 1, $product ) ? $editions : array();
	}

	public function after_block( $html, $parsed, $block ): string {
		ob_start();
		$this->show( wc_get_product( $block->context['postId'] ?? 0 ) );
		return $html . ob_get_clean();
	}

	/** @param mixed $product The book, or the one of the page. */
	public function show( $product = null ): void {
		$product  = $product instanceof \WC_Product ? $product : ( $GLOBALS['product'] ?? null );
		$editions = $this->editions( $product );
		if ( ! $editions ) {
			return;
		}
		$file = dirname( __DIR__ ) . '/assets/bundle.css';
		wp_enqueue_style( 'linguacart-bundle', plugins_url( 'assets/bundle.css', dirname( __DIR__ ) . '/linguacart-for-woocommerce.php' ), array(), (string) filemtime( $file ) );
		$first = (int) array_key_first( $editions );
		foreach ( $editions as $id => $edition ) {
			if ( Editions::language_of( $edition ) !== Editions::language_of( $editions[ $first ] ) ) {
				$second = $id;
				break;
			}
		}
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- only keeps a refused choice.
		$chosen = isset( $_POST[ self::BOOK ] ) && absint( wp_unslash( $_POST[ self::BOOK ] ) ) === $product->get_id();
		$values = array(
			self::FIRST  => $chosen && isset( $_POST[ self::FIRST ] ) ? absint( wp_unslash( $_POST[ self::FIRST ] ) ) : $first,
			self::SECOND => $chosen && isset( $_POST[ self::SECOND ] ) ? absint( wp_unslash( $_POST[ self::SECOND ] ) ) : (int) ( $second ?? $first ),
		);
		// phpcs:enable
		$percent = self::percent();
		echo '<form class="linguacart-set" method="post" action="' . esc_url( $product->get_permalink() ) . '"><fieldset>';
		echo '<legend>' . esc_html__( 'Two languages together', 'linguacart-for-woocommerce' ) . '</legend>';
		if ( $percent > 0 ) {
			/* translators: %s: a percentage, such as 10 % */
			echo '<p class="linguacart-set-offer">' . esc_html( sprintf( __( '%s off both books when you buy two languages together.', 'linguacart-for-woocommerce' ), $this->percent_text( $percent ) ) ) . '</p>';
		}
		$labels = array(
			self::FIRST  => __( 'First language', 'linguacart-for-woocommerce' ),
			self::SECOND => __( 'Second language', 'linguacart-for-woocommerce' ),
		);
		foreach ( $labels as $field => $label ) {
			echo '<label for="' . esc_attr( "$field-" . $product->get_id() ) . '">' . esc_html( $label ) . '</label>';
			echo '<select id="' . esc_attr( "$field-" . $product->get_id() ) . '" name="' . esc_attr( $field ) . '">';
			foreach ( $editions as $id => $edition ) {
				$price = html_entity_decode( wp_strip_all_tags( wc_price( wc_get_price_to_display( $edition ) ) ), ENT_QUOTES, 'UTF-8' );
				echo '<option value="' . (int) $id . '"' . selected( $values[ $field ], $id, false ) . '>' . esc_html( $this->list->name( $edition ) . ' – ' . $price ) . '</option>';
			}
			echo '</select>';
		}
		echo '</fieldset><input type="hidden" name="' . esc_attr( self::BOOK ) . '" value="' . (int) $product->get_id() . '" />';
		$class = function_exists( 'wc_wp_theme_get_element_class_name' ) ? (string) wc_wp_theme_get_element_class_name( 'button' ) : '';
		echo '<button type="submit" class="button alt' . esc_attr( '' === $class ? '' : " $class" ) . '">' . esc_html__( 'Add both to cart', 'linguacart-for-woocommerce' ) . '</button></form>';
	}

	public function receive(): void {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- adding to the cart has no nonce in WooCommerce either, so that pages can be cached.
		$id     = isset( $_POST[ self::BOOK ] ) ? absint( wp_unslash( $_POST[ self::BOOK ] ) ) : 0;
		$chosen = array(
			isset( $_POST[ self::FIRST ] ) ? absint( wp_unslash( $_POST[ self::FIRST ] ) ) : 0,
			isset( $_POST[ self::SECOND ] ) ? absint( wp_unslash( $_POST[ self::SECOND ] ) ) : 0,
		);
		// phpcs:enable
		$product = $id && WC()->cart ? wc_get_product( $id ) : null;
		if ( ! $product || 'publish' !== $product->get_status() || post_password_required( $id ) ) {
			return;
		}
		$editions = $this->editions( $product );
		$both     = array_values( array_intersect_key( $editions, array_flip( $chosen ) ) );
		if ( 2 !== count( $both ) || Editions::language_of( $both[0] ) === Editions::language_of( $both[1] ) ) {
			wc_add_notice( esc_html__( 'Please choose two different languages.', 'linguacart-for-woocommerce' ), 'error' );
			$this->list->forget();
			return;
		}
		$quantities = array();
		$problems   = array();
		foreach ( $both as $edition ) {
			// One book, or as many as the shop sells at least.
			$quantities[ $edition->get_id() ] = $this->list->limits( $product, $edition )['min'];
			$problems[]                       = $this->list->problem( $product, $edition, $quantities[ $edition->get_id() ] );
		}
		$problems = array_unique( array_filter( $problems ) );
		if ( ! $problems ) {
			$before  = WC()->cart->get_cart_contents();
			$removed = WC()->cart->get_removed_cart_contents();
			foreach ( $both as $edition ) {
				if ( ! $this->list->add( $id, $edition, $quantities[ $edition->get_id() ] ) ) {
					// WooCommerce has said why. A set comes as a whole or not at all.
					$this->list->take_back( $before, $removed );
					/* translators: %s: name of an edition */
					$problems[] = sprintf( __( '%s could not be added to the cart.', 'linguacart-for-woocommerce' ), $this->list->name( $edition ) );
					break;
				}
			}
		}
		if ( $problems ) {
			foreach ( $problems as $problem ) {
				wc_add_notice( esc_html( $problem ), 'error' );
			}
			wc_add_notice( esc_html__( 'Nothing was added to the cart.', 'linguacart-for-woocommerce' ), 'error' );
			$this->list->forget();
			return;
		}
		$this->list->say_added( $quantities, $editions );
		$redirect = (string) apply_filters( 'woocommerce_add_to_cart_redirect', '', $product );
		if ( '' === $redirect && 'yes' === get_option( 'woocommerce_cart_redirect_after_add' ) ) {
			$redirect = wc_get_cart_url();
		}
		// Reloading the page must not add both again.
		wp_safe_redirect( '' === $redirect ? $product->get_permalink() : $redirect );
		exit;
	}

	/**
	 * Which quantity of each cart line gets the discount: as many pairs of two different languages
	 * of a book as the cart holds, made of the most expensive copies that can be paired so. The order
	 * in which the books came into the cart makes no difference.
	 *
	 * @param array<string, array<string, mixed>> $lines Cart lines with their price before the discount as "price".
	 * @return array<string, int> Copies per line.
	 */
	public static function pairs( array $lines ): array {
		$books = array();
		foreach ( $lines as $key => $line ) {
			$books[ $line['book'] ][] = array( (string) $key, (float) $line['price'], (int) floor( (float) $line['quantity'] ), $line['language'] );
		}
		$found = array();
		foreach ( $books as $copies ) {
			$count = array();
			foreach ( $copies as list( , , $quantity, $language ) ) {
				$count[ $language ] = ( $count[ $language ] ?? 0 ) + $quantity;
			}
			// Every pair takes one copy from outside the largest language.
			$pairs = min( intdiv( array_sum( $count ), 2 ), array_sum( $count ) - max( $count ) );
			// The most expensive first, and no language more often than there are pairs.
			usort( $copies, static fn( $a, $b ) => array( $b[1], $a[0] ) <=> array( $a[1], $b[0] ) );
			$left = 2 * $pairs;
			$used = array();
			foreach ( $copies as list( $key, , $quantity, $language ) ) {
				$take              = min( $quantity, $left, $pairs - ( $used[ $language ] ?? 0 ) );
				$left             -= $take;
				$used[ $language ] = ( $used[ $language ] ?? 0 ) + $take;
				$found[ $key ]     = $take;
			}
		}
		return array_filter( $found );
	}

	/** Puts back what an earlier run has taken off, where nothing else has set a new price since. */
	public function restore( $cart ): void {
		foreach ( $cart->get_cart_contents() as $item ) {
			$product = $item['data'] ?? null;
			if ( $product instanceof \WC_Product && isset( $this->prices[ $product ] )
				&& abs( (float) $product->get_price() - $this->prices[ $product ][1] ) < 0.000001 ) {
				$product->set_price( $this->prices[ $product ][0] );
			}
		}
	}

	public function discount( $cart ): void {
		$this->restore( $cart );
		$percent     = self::percent();
		$this->taken = array();
		$lines       = array();
		foreach ( $cart->get_cart_contents() as $key => $item ) {
			$product = $item['data'] ?? null;
			if ( ! $product instanceof \WC_Product_Variation ) {
				continue;
			}
			$language = Editions::language_of( $product );
			if ( $percent > 0 && '' !== $language ) {
				$lines[ $key ] = array(
					'book'     => $product->get_parent_id(),
					'language' => $language,
					'price'    => (float) $product->get_price(),
					'quantity' => $item['quantity'],
				);
			}
		}
		foreach ( self::pairs( $lines ) as $key => $copies ) {
			$item    = $cart->get_cart_contents()[ $key ];
			$product = $item['data'];
			$price   = (float) $lines[ $key ]['price'];
			$off     = round( $copies * $price * $percent / 100, wc_get_price_decimals() );
			if ( $off <= 0 ) {
				continue;
			}
			$less                     = $price - $off / (float) $item['quantity'];
			$this->prices[ $product ] = array( $price, $less );
			$this->taken[ $key ]      = $off;
			$product->set_price( $less );
		}
	}

	public function item_data( $data, $item ) {
		$key = (string) ( $item['key'] ?? '' );
		if ( isset( $this->taken[ $key ] ) ) {
			$data[] = array(
				'key'   => __( 'Two languages together', 'linguacart-for-woocommerce' ),
				'value' => '−' . $this->percent_text( self::percent() ),
			);
		}
		return $data;
	}

	/** Keeps on the order what was taken off, for the shop and the invoice. */
	public function order_line( $line, $key ): void {
		if ( isset( $this->taken[ $key ] ) ) {
			$line->add_meta_data( self::META, self::percent(), true );
		}
	}

	public function meta_label( $label, $meta ) {
		return self::META === $meta->key ? __( 'Two languages together', 'linguacart-for-woocommerce' ) : $label;
	}

	public function meta_value( $value, $meta ) {
		return self::META === $meta->key ? '−' . $this->percent_text( (float) $meta->value ) : $value;
	}

	private function percent_text( float $percent ): string {
		/* translators: %s: a number. */
		return sprintf( __( '%s%%', 'linguacart-for-woocommerce' ), wc_format_localized_decimal( (string) $percent ) );
	}
}
