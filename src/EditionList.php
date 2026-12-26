<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * All editions of a book in one list, each with its own quantity, and one button for all of them.
 * In place of the choice of one edition, for shops that switch it on. A plain form: it needs no
 * script. Nothing is added to the cart unless everything asked for can be.
 */
final class EditionList {
	public const OPTION = 'linguacart_edition_list';

	/** Name of the form fields. */
	private const QUANTITIES = 'linguacart_quantity';
	private const BOOK       = 'linguacart_add_editions';

	/** @var array<int, mixed> What WooCommerce's form would get for an edition, per ID. */
	private array $data = array();

	/** Set while WooCommerce's own form is taken off its hook. */
	private bool $replaced = false;

	public function __construct( private Editions $editions, private LanguageProvider $provider ) {}

	public function register(): void {
		if ( 'yes' !== get_option( self::OPTION, 'no' ) ) {
			return;
		}
		add_action( 'woocommerce_variable_add_to_cart', array( $this, 'replace_form' ), 1 );
		add_filter( 'render_block_woocommerce/add-to-cart-with-options', array( $this, 'replace_block' ), 10, 3 );
		// Where WooCommerce handles its own "add to cart".
		add_action( 'wp_loaded', array( $this, 'add_to_cart' ), 20 );
	}

	public function replace_form(): void {
		$product = $GLOBALS['product'] ?? null;
		$html    = $this->html( $product );
		if ( '' !== $html ) {
			$this->replaced = (bool) remove_action( 'woocommerce_variable_add_to_cart', 'woocommerce_variable_add_to_cart', 30 ) || $this->replaced;
			// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped where it is built.
			echo $html;
		} elseif ( $this->replaced ) {
			// Another product on the same page keeps WooCommerce's form.
			add_action( 'woocommerce_variable_add_to_cart', 'woocommerce_variable_add_to_cart', 30 );
			$this->replaced = false;
		}
	}

	public function replace_block( $content, $block, $instance = null ) {
		$id   = (int) ( $instance->context['postId'] ?? 0 );
		$html = $this->html( $id ? wc_get_product( $id ) : ( $GLOBALS['product'] ?? null ) );
		return '' === $html ? $content : $html;
	}

	/**
	 * The editions customers can see, or none where the usual form stays: not a book, a single
	 * edition, or one that leaves an attribute open.
	 *
	 * @return \WC_Product_Variation[]
	 */
	private function listed( $product ): array {
		$taxonomy  = Editions::taxonomy();
		$attribute = '' !== $taxonomy && $product instanceof \WC_Product_Variable ? ( $product->get_attributes( 'edit' )[ $taxonomy ] ?? null ) : null;
		if ( ! $attribute instanceof \WC_Product_Attribute || ! $attribute->get_variation() ) {
			return array();
		}
		$editions = array_values(
			array_filter(
				$product->get_available_variations( 'objects' ),
				// A filter of another plugin can take an edition out of WooCommerce's form, then out of the list too.
				fn( $edition ): bool => ! empty( $this->data( $product, $edition )['variation_is_visible'] )
			)
		);
		foreach ( $editions as $edition ) {
			if ( in_array( '', $edition->get_variation_attributes(), true ) ) {
				return array();
			}
		}
		/**
		 * Whether a book shows the list of its editions, where the list is switched on.
		 *
		 * @param bool        $show    True for a book with several editions.
		 * @param \WC_Product $product The book.
		 */
		return apply_filters( 'linguacart_edition_list', count( $editions ) > 1, $product ) ? $editions : array();
	}

	private function html( $product ): string {
		$editions = $this->listed( $product );
		if ( ! $editions ) {
			return '';
		}
		$posted    = $this->posted( $product->get_id() );
		$preferred = $this->preferred( $product, $editions );
		$page      = $this->provider->current();
		$varying   = $this->varying( $editions );
		$buyable   = array();
		$own       = false;
		foreach ( $editions as $edition ) {
			$buyable[ $edition->get_id() ] = $this->buyable( $product, $edition );
			$own                           = $own || ( '' !== $page && Editions::language_of( $edition ) === $page );
		}
		$nothing = ! in_array( true, $buyable, true );
		// Whether the prices differ as they are shown.
		$taxed_apart = $product->get_variation_price( 'min', true ) !== $product->get_variation_price( 'max', true );
		// The rows in sight, and those behind "more languages" with the languages they are in.
		$rows   = '';
		$more   = '';
		$others = array();
		$open   = false;
		foreach ( $this->sorted( $product, $editions, $preferred ) as $edition ) {
			$id      = $edition->get_id();
			$field   = 'linguacart-quantity-' . $id;
			$can_buy = $buyable[ $id ];
			// The texts WooCommerce's own form shows for a chosen edition, with what other plugins add to them.
			$data   = $this->data( $product, $edition );
			// WooCommerce leaves the price out where all editions cost the same: it stands above, once.
			// It compares without tax, so tax classes can still make the prices shown differ.
			$price = (string) ( $data['price_html'] ?? '' );
			if ( '' === $price && $taxed_apart && apply_filters( 'woocommerce_show_variation_price', true, $product, $edition ) ) {
				$price = '<span class="price">' . $edition->get_price_html() . '</span>';
			}
			$info   = (string) ( $data['availability_html'] ?? '' );
			$status = '';
			$input  = '';
			$value  = 0;
			if ( $can_buy ) {
				$limits = $this->limits( $product, $edition );
				$value  = null === $posted ? ( $preferred === $id ? $limits['min'] : 0 ) : ( $posted[ $id ] ?? 0 );
				if ( $limits['min'] > 1 ) {
					/* translators: %s: quantity */
					$info .= '<p class="linguacart-minimum">' . esc_html( sprintf( __( 'Minimum quantity: %s', 'linguacart-for-woocommerce' ), $limits['min'] ) ) . '</p>';
				}
				$field_html = sprintf(
					'<input type="number" class="input-text qty text" id="%1$s" name="%2$s[%3$d]" value="%4$s" min="0"%5$s step="%6$s" inputmode="numeric" autocomplete="off" aria-describedby="%7$s%1$s-info" />',
					esc_attr( $field ),
					esc_attr( self::QUANTITIES ),
					$id,
					esc_attr( (string) $value ),
					null === $limits['max'] ? '' : ' max="' . esc_attr( (string) $limits['max'] ) . '"',
					esc_attr( (string) $limits['step'] ),
					'' === $price ? '' : esc_attr( $field . '-price ' )
				);
				// Minus and plus stay hidden until the script shows them: without it they would do nothing.
				$name  = $this->short_name( $edition, $varying );
				$input = '<div class="quantity linguacart-stepper" data-min="' . esc_attr( (string) $limits['min'] ) . '">'
					/* translators: %s: name of an edition, for example "French, E-book" */
					. $this->step_button( -1, $field, sprintf( __( 'Decrease quantity: %s', 'linguacart-for-woocommerce' ), $name ) )
					. $field_html
					/* translators: %s: name of an edition, for example "French, E-book" */
					. $this->step_button( 1, $field, sprintf( __( 'Increase quantity: %s', 'linguacart-for-woocommerce' ), $name ) )
					. '</div>';
			} else {
				// In place of the quantity.
				$status = $this->status( $info, $nothing );
				$info   = '';
			}
			// A word with a hyphen, such as "E-Book", stays on one line.
			$shown       = preg_replace( '/[^\s,]+-[^\s,]+/u', '<span class="linguacart-word">$0</span>', esc_html( $this->short_name( $edition, $varying ) ) );
			$shown       = $this->flag( $edition ) . $shown;
			$label       = $can_buy
				/* translators: %s: name of an edition, for example "French, E-book" */
				? '<label class="linguacart-edition-name" for="' . esc_attr( $field ) . '"><span class="screen-reader-text">' . esc_html__( 'Quantity:', 'linguacart-for-woocommerce' ) . ' </span>' . $shown . '</label>'
				: '<span class="linguacart-edition-name">' . $shown . '</span>';
			$description = (string) ( $data['variation_description'] ?? '' );
			$info        = wp_kses_post( $info )
				. ( '' === $description ? '' : '<div class="linguacart-edition-description">' . wp_kses_post( $description ) . '</div>' );
			$described   = ' id="' . esc_attr( $field ) . '-info"';
			$row         = '<li class="linguacart-edition' . ( $can_buy ? '' : ' linguacart-unavailable' ) . '"><div class="linguacart-edition-text">' . $label
				. ( $can_buy || '' !== $info ? '<div class="linguacart-edition-info"' . ( $can_buy ? $described : '' ) . '>' . $info . '</div>' : '' )
				. '</div>' . ( '' === $price ? '' : '<div class="linguacart-edition-price" id="' . esc_attr( $field ) . '-price">' . wp_kses_post( $price ) . '</div>' )
				. ( $can_buy ? $input : '<div class="linguacart-edition-status">' . wp_kses_post( $status ) . '</div>' ) . '</li>';
			if ( ! $own || Editions::language_of( $edition ) === $page ) {
				$rows .= $row;
				continue;
			}
			$more .= $row;
			$open  = $open || $value > 0;

			$others[ (string) ( $edition->get_attributes( 'edit' )[ Editions::taxonomy() ] ?? '' ) ] = true;
		}
		if ( '' !== $more ) {
			$count = count( $others );
			/* translators: %d: number of languages */
			$summary = sprintf( _n( '%d more language', '%d more languages', $count, 'linguacart-for-woocommerce' ), $count );
			$more    = '<details class="linguacart-more"' . ( $open ? ' open' : '' ) . '><summary>' . esc_html( $summary ) . '</summary><ul>' . $more . '</ul></details>';
		}
		if ( '' !== $more || ! $nothing ) {
			$this->enqueue_script();
		}
		$this->enqueue_style();
		$button = '';
		if ( ! $nothing ) {
			$button = '<input type="hidden" name="' . esc_attr( self::BOOK ) . '" value="' . (int) $product->get_id() . '" />'
				. '<button type="submit" class="single_add_to_cart_button button alt' . esc_attr( function_exists( 'wc_wp_theme_get_element_class_name' ) && wc_wp_theme_get_element_class_name( 'button' ) ? ' ' . wc_wp_theme_get_element_class_name( 'button' ) : '' ) . '">'
				. esc_html( $product->single_add_to_cart_text() ) . '</button>';
		}
		$html = wp_kses_post( $this->editions->notice( $product ) )
			. '<form class="linguacart-edition-list" action="' . esc_url( $product->get_permalink() ) . '" method="post">'
			. '<fieldset><legend class="screen-reader-text">' . esc_html__( 'Editions', 'linguacart-for-woocommerce' ) . '</legend>'
			. '<ul>' . $rows . '</ul>' . $more . '</fieldset>' . $button . '</form>';
		/**
		 * The list of editions as it is shown, for themes that need another one. The fields are
		 * linguacart_quantity[edition ID] and linguacart_add_editions with the ID of the book.
		 *
		 * @param string                  $html     Escaped HTML.
		 * @param \WC_Product             $product  The book.
		 * @param \WC_Product_Variation[] $editions Its editions.
		 */
		return (string) apply_filters( 'linguacart_edition_list_html', $html, $product, $editions );
	}

	private function step_button( int $direction, string $field, string $label ): string {
		return '<button type="button" class="linguacart-step" data-direction="' . $direction . '" aria-controls="' . esc_attr( $field )
			. '" aria-label="' . esc_attr( $label ) . '" hidden>' . ( $direction < 0 ? '&minus;' : '+' ) . '</button>';
	}

	private function enqueue_style(): void {
		$file = dirname( __DIR__ ) . '/assets/edition-list.css';
		wp_enqueue_style( 'linguacart-edition-list', plugins_url( 'assets/edition-list.css', dirname( __DIR__ ) . '/linguacart-for-woocommerce.php' ), array(), (string) filemtime( $file ) );
	}

	/** Minus and plus, and the closed part stays open over a quantity or a refused one. The form works without. */
	private function enqueue_script(): void {
		$file = dirname( __DIR__ ) . '/assets/edition-list.js';
		wp_enqueue_script( 'linguacart-edition-list', plugins_url( 'assets/edition-list.js', dirname( __DIR__ ) . '/linguacart-for-woocommerce.php' ), array(), (string) filemtime( $file ), true );
	}

	/**
	 * The attributes besides the language in which the editions differ.
	 *
	 * @param \WC_Product_Variation[] $editions
	 * @return string[]
	 */
	private function varying( array $editions ): array {
		$values = array();
		foreach ( $editions as $edition ) {
			foreach ( $edition->get_attributes( 'edit' ) as $name => $value ) {
				$values[ $name ][ $value ] = true;
			}
		}
		unset( $values[ Editions::taxonomy() ] );
		return array_keys( array_filter( $values, static fn( $found ) => count( $found ) > 1 ) );
	}

	/**
	 * The language of an edition, with what else tells it apart from the others.
	 *
	 * @param string[] $varying
	 */
	private function short_name( \WC_Product_Variation $edition, array $varying ): string {
		$own  = $edition->get_attributes();
		$keep = array();
		foreach ( array_merge( array( Editions::taxonomy() ), $varying ) as $name ) {
			$key = sanitize_title( $name );
			if ( isset( $own[ $key ] ) ) {
				$keep[ $key ] = $own[ $key ];
			}
		}
		return $keep ? wp_strip_all_tags( wc_get_formatted_variation( $keep, true, false ) ) : $this->name( $edition );
	}

	/** A small flag before the name of the language, which says it. Nothing for a language without one. */
	private function flag( \WC_Product_Variation $edition ): string {
		$language = Editions::language_of( $edition );
		return '' === $language ? '' : self::flag_image( $language, $this->provider->locale( $language ) );
	}

	/** The picture for a language, also for the wish for one. The locale is empty for a language the shop does not have. */
	public static function flag_image( string $language, string $locale ): string {
		$code = strtolower( (string) strtok( '' === $locale ? $language : $locale, '_-' ) );
		$url  = preg_match( '/^[a-z]{2,3}$/', $code ) && is_file( dirname( __DIR__ ) . '/assets/flags/' . $code . '.svg' )
			? plugins_url( 'assets/flags/' . $code . '.svg', dirname( __DIR__ ) . '/linguacart-for-woocommerce.php' )
			: '';
		/**
		 * The flag beside the language of an edition. An empty text shows none.
		 *
		 * @param string $url      Address of the picture, empty for a language without one.
		 * @param string $language Language of the edition.
		 */
		$url = (string) apply_filters( 'linguacart_edition_flag', $url, $language );
		return '' === $url ? '' : '<img class="linguacart-flag" src="' . esc_url( $url ) . '" alt="" width="20" height="14" />';
	}

	/**
	 * What stands in place of the quantity of an edition that cannot be bought.
	 *
	 * @param string $availability Availability text of WooCommerce, with what other plugins made of it.
	 * @param bool   $nothing      Whether no edition of the book can be bought.
	 */
	private function status( string $availability, bool $nothing ): string {
		$not_yet = esc_html__( 'Not yet available', 'linguacart-for-woocommerce' );
		// Before a book appears, "out of stock" would say the wrong thing. Other texts stay.
		if ( $nothing ) {
			$sold_out     = preg_quote( __( 'Out of stock', 'woocommerce' ), '#' ); // phpcs:ignore WordPress.WP.I18n.TextDomainMismatch -- WooCommerce's own text is looked for.
			$availability = (string) preg_replace( '#(<p class="stock out-of-stock">)\s*' . $sold_out . '\s*(</p>)#u', '${1}' . $not_yet . '${2}', $availability );
		}
		if ( '' !== trim( wp_strip_all_tags( $availability ) ) ) {
			return $availability;
		}
		return '<p class="stock out-of-stock">' . ( $nothing ? $not_yet : esc_html__( 'Currently not available', 'linguacart-for-woocommerce' ) ) . '</p>' . $availability;
	}

	public function name( \WC_Product_Variation $edition ): string {
		return wp_strip_all_tags( wc_get_formatted_variation( $edition->get_attributes(), true, false ) );
	}

	/**
	 * What WooCommerce's variation form gets for an edition, filtered by other plugins.
	 *
	 * @return array<string, mixed> Empty where a plugin took the edition out.
	 */
	public function data( \WC_Product_Variable $product, \WC_Product_Variation $edition ): array {
		$id = $edition->get_id();
		if ( ! isset( $this->data[ $id ] ) ) {
			$data              = $product->get_available_variation( $edition );
			$this->data[ $id ] = is_array( $data ) ? $data : array();
		}
		return $this->data[ $id ];
	}

	public function buyable( \WC_Product_Variable $product, \WC_Product_Variation $edition ): bool {
		$data = $this->data( $product, $edition );
		return $edition->is_purchasable() && $edition->is_in_stock()
			&& ( $data['is_purchasable'] ?? true ) && ( $data['is_in_stock'] ?? true ) && ( $data['variation_is_active'] ?? true );
	}

	/**
	 * The quantities a customer may have of an edition. The filters of WooCommerce's quantity field
	 * count, and a step is read as the cart of WooCommerce reads it: quantities are multiples of it.
	 *
	 * @return array{min: int|float, max: int|float|null, step: int|float}
	 */
	public function limits( \WC_Product_Variable $product, \WC_Product_Variation $edition ): array {
		$data = $this->data( $product, $edition );
		$args = wc_get_quantity_input_args(
			array(
				'input_value' => 1,
				'min_value'   => $data['min_qty'] ?? $edition->get_min_purchase_quantity(),
				'max_value'   => $data['max_qty'] ?? $edition->get_max_purchase_quantity(),
			),
			$edition
		);
		// Read as a quantity: where those are whole numbers, a step below 1 would be none at all.
		$step = (float) wc_stock_amount( $args['step'] ?? 1 );
		$step = $step > 0 ? $step : 1;
		$min  = max( $step, ceil( (float) ( $args['min_value'] ?? 1 ) / $step - 0.00001 ) * $step );
		$max  = (float) ( $args['max_value'] ?? 0 );
		$max  = $max > 0 ? max( $min, floor( $max / $step + 0.00001 ) * $step ) : null;
		if ( $edition->is_sold_individually() ) {
			$max = 1;
		}
		return array(
			'min'  => wc_stock_amount( $min ),
			'max'  => null === $max ? null : wc_stock_amount( $max ),
			'step' => wc_stock_amount( $step ),
		);
	}

	/**
	 * The edition that starts with a quantity: the one WooCommerce would have preselected, or the
	 * one an address names, the link of a cart line for example. 0 where there is none.
	 *
	 * @param \WC_Product_Variation[] $editions
	 */
	private function preferred( \WC_Product_Variable $product, array $editions ): int {
		$selected = (array) $product->get_default_attributes();
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- only selects what is shown.
		foreach ( array_keys( $product->get_attributes( 'edit' ) ) as $name ) {
			$key = 'attribute_' . $name;
			if ( isset( $_GET[ $key ] ) && is_string( $_GET[ $key ] ) ) {
				$selected[ $name ] = sanitize_title( wp_unslash( $_GET[ $key ] ) );
			}
		}
		// phpcs:enable
		$taxonomy = Editions::taxonomy();
		if ( '' === (string) ( $selected[ $taxonomy ] ?? '' ) ) {
			return 0;
		}
		$best  = 0;
		$score = 0;
		foreach ( $editions as $edition ) {
			$own = $edition->get_attributes( 'edit' );
			if ( ( $own[ $taxonomy ] ?? '' ) !== $selected[ $taxonomy ] || ! $this->buyable( $product, $edition ) ) {
				continue;
			}
			$fits = 1 + count( array_intersect_assoc( $own, $selected ) );
			if ( $fits > $score ) {
				$best  = $edition->get_id();
				$score = $fits;
			}
		}
		return $best;
	}

	/**
	 * The preferred edition first, then the others in the language of the page, then the rest.
	 * Each part is sorted by language, then by format and further attributes, in the order the
	 * attributes have their values.
	 *
	 * @param \WC_Product_Variation[] $editions
	 * @return \WC_Product_Variation[]
	 */
	private function sorted( \WC_Product_Variable $product, array $editions, int $preferred ): array {
		$language = Editions::taxonomy();
		$orders   = array( $language => array() );
		foreach ( $product->get_attributes( 'edit' ) as $name => $attribute ) {
			if ( $attribute->get_variation() ) {
				$values          = $attribute->is_taxonomy() ? wc_get_product_terms( $product->get_id(), $attribute->get_name(), array( 'fields' => 'slugs' ) ) : $attribute->get_options();
				$orders[ $name ] = array_flip( array_values( (array) $values ) );
			}
		}
		$page = $this->provider->current();
		$keys = array();
		foreach ( $editions as $position => $edition ) {
			$own = $edition->get_attributes( 'edit' );
			$key = array( $edition->get_id() === $preferred ? 0 : ( '' !== $page && Editions::language_of( $edition ) === $page ? 1 : 2 ) );
			foreach ( $orders as $name => $order ) {
				$key[] = $order[ $own[ $name ] ?? '' ] ?? count( $order );
			}
			$key[]             = $position;
			$keys[ $position ] = $key;
		}
		// Arrays of the same length are compared value by value.
		asort( $keys );
		return array_map( static fn( $position ) => $editions[ $position ], array_keys( $keys ) );
	}

	/**
	 * The quantities of a form that was sent for this book, or null.
	 *
	 * @return array<int, int|float>|null
	 */
	private function posted( int $product_id ): ?array {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- adding to the cart has no nonce in WooCommerce either, so that pages can be cached.
		if ( ! isset( $_POST[ self::BOOK ], $_POST[ self::QUANTITIES ] ) || absint( wp_unslash( $_POST[ self::BOOK ] ) ) !== $product_id || ! is_array( $_POST[ self::QUANTITIES ] ) ) {
			return null;
		}
		$quantities = array();
		foreach ( map_deep( wp_unslash( $_POST[ self::QUANTITIES ] ), 'sanitize_text_field' ) as $id => $quantity ) {
			$quantity = is_string( $quantity ) ? wc_stock_amount( $quantity ) : 0;
			if ( $quantity > 0 ) {
				$quantities[ absint( $id ) ] = $quantity;
			}
		}
		// phpcs:enable
		return $quantities;
	}

	public function add_to_cart(): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- see posted().
		$id      = isset( $_POST[ self::BOOK ] ) ? absint( wp_unslash( $_POST[ self::BOOK ] ) ) : 0;
		$product = $id && WC()->cart ? wc_get_product( $id ) : null;
		if ( ! $product || post_password_required( $id ) ) {
			return;
		}
		$quantities = $this->posted( $id );
		if ( ! $quantities ) {
			wc_add_notice( __( 'Please enter a quantity for at least one edition.', 'linguacart-for-woocommerce' ), 'error' );
			return;
		}
		$editions = array();
		foreach ( $this->listed( $product ) as $edition ) {
			$editions[ $edition->get_id() ] = $edition;
		}
		// Every edition is looked at before the first one is added, to name all problems at once.
		$problems = array();
		foreach ( $quantities as $edition_id => $quantity ) {
			$problems[] = isset( $editions[ $edition_id ] )
				? $this->problem( $product, $editions[ $edition_id ], $quantity )
				: __( 'An edition you chose is no longer available.', 'linguacart-for-woocommerce' );
		}
		$problems = array_unique( array_filter( $problems ) );
		if ( ! $problems ) {
			$before  = WC()->cart->get_cart_contents();
			$removed = WC()->cart->get_removed_cart_contents();
			foreach ( $quantities as $edition_id => $quantity ) {
				if ( ! $this->add( $id, $editions[ $edition_id ], $quantity ) ) {
					// WooCommerce has said why. What was added a moment ago is taken out again.
					$this->take_back( $before, $removed );
					/* translators: %s: name of an edition */
					$problems[] = sprintf( __( '%s could not be added to the cart.', 'linguacart-for-woocommerce' ), $this->name( $editions[ $edition_id ] ) );
					break;
				}
			}
		}
		if ( $problems ) {
			foreach ( $problems as $problem ) {
				wc_add_notice( esc_html( $problem ), 'error' );
			}
			wc_add_notice( esc_html__( 'Nothing was added to the cart.', 'linguacart-for-woocommerce' ), 'error' );
			// The page is shown as usual, with the quantities as they were entered.
			$this->forget();
			return;
		}
		$this->say_added( $quantities, $editions );
		$redirect = (string) apply_filters( 'woocommerce_add_to_cart_redirect', '', $product );
		if ( '' === $redirect && 'yes' === get_option( 'woocommerce_cart_redirect_after_add' ) ) {
			$redirect = wc_get_cart_url();
		}
		// Reloading the page must not add everything again.
		wp_safe_redirect( '' === $redirect ? $product->get_permalink() : $redirect );
		exit;
	}

	/** Why an edition cannot be added in this quantity, or an empty string. Stock is left to WooCommerce. */
	public function problem( \WC_Product_Variable $product, \WC_Product_Variation $edition, $quantity ): string {
		$name = $this->name( $edition );
		if ( ! $this->buyable( $product, $edition ) ) {
			/* translators: %s: name of an edition */
			return sprintf( __( '%s cannot be bought at the moment.', 'linguacart-for-woocommerce' ), $name );
		}
		$limits  = $this->limits( $product, $edition );
		$in_cart = 0;
		foreach ( WC()->cart->get_cart_contents() as $item ) {
			$in_cart += (int) ( $item['variation_id'] ?? 0 ) === $edition->get_id() ? $item['quantity'] : 0;
		}
		if ( $edition->is_sold_individually() && $quantity + $in_cart > 1 ) {
			/* translators: %s: name of an edition */
			return sprintf( __( '%s: only one can be bought per order.', 'linguacart-for-woocommerce' ), $name );
		}
		if ( $quantity + $in_cart < $limits['min'] ) {
			/* translators: 1: name of an edition, 2: quantity */
			return sprintf( __( '%1$s: the minimum quantity is %2$s.', 'linguacart-for-woocommerce' ), $name, $limits['min'] );
		}
		if ( null !== $limits['max'] && $quantity + $in_cart > $limits['max'] ) {
			/* translators: 1: name of an edition, 2: quantity */
			return sprintf( __( '%1$s: the maximum quantity is %2$s, including what is already in your cart.', 'linguacart-for-woocommerce' ), $name, $limits['max'] );
		}
		$steps = ( $quantity + $in_cart ) / $limits['step'];
		if ( abs( $steps - round( $steps ) ) > 0.00001 ) {
			/* translators: 1: name of an edition, 2: size of a step */
			return sprintf( __( '%1$s: the quantity has to be a multiple of %2$s, including what is already in your cart.', 'linguacart-for-woocommerce' ), $name, $limits['step'] );
		}
		return '';
	}

	/**
	 * Has the editions read again when the page is shown after a form was checked: filters of other
	 * plugins that ask which page it is could not answer that at that moment.
	 */
	public function forget(): void {
		$this->data = array();
	}

	/**
	 * Puts the cart back as it was. Line by line, through the methods of WooCommerce: only those
	 * also write the cart it keeps with the account of a customer who is signed in.
	 *
	 * @param array<string, array<string, mixed>> $before  The lines before anything was added.
	 * @param array<string, array<string, mixed>> $removed The lines the customer could bring back.
	 */
	public function take_back( array $before, array $removed ): void {
		foreach ( WC()->cart->get_cart_contents() as $key => $item ) {
			if ( ! isset( $before[ $key ] ) ) {
				WC()->cart->remove_cart_item( $key );
			} elseif ( $item['quantity'] !== $before[ $key ]['quantity'] ) {
				WC()->cart->set_quantity( $key, $before[ $key ]['quantity'], false );
			}
		}
		// Nothing of this is something the customer has removed.
		WC()->cart->set_removed_cart_contents( $removed );
		WC()->cart->calculate_totals();
	}

	/**
	 * WooCommerce's message about what was added, which names a variation by the book only.
	 *
	 * @param array<int, int|float>             $quantities Per edition ID.
	 * @param array<int, \WC_Product_Variation> $editions   Per ID.
	 */
	public function say_added( array $quantities, array $editions ): void {
		$name = function ( $quoted, $id ) use ( $editions ) {
			$title = wp_strip_all_tags( get_the_title( $id ) );
			return isset( $editions[ $id ] ) && '' !== $title
				? str_replace( $title, esc_html( wp_strip_all_tags( get_the_title( $editions[ $id ]->get_parent_id() ) ) . ' (' . $this->name( $editions[ $id ] ) . ')' ), $quoted )
				: $quoted;
		};
		add_filter( 'woocommerce_add_to_cart_item_name_in_quotes', $name, 10, 2 );
		wc_add_to_cart_message( $quantities, true );
		remove_filter( 'woocommerce_add_to_cart_item_name_in_quotes', $name, 10 );
	}

	/** One edition, with the checks other plugins run on "add to cart". */
	public function add( int $product_id, \WC_Product_Variation $edition, $quantity ): bool {
		$attributes = $edition->get_variation_attributes();
		return apply_filters( 'woocommerce_add_to_cart_validation', true, $product_id, $quantity, $edition->get_id(), $attributes )
			&& false !== WC()->cart->add_to_cart( $product_id, $quantity, $edition->get_id(), $attributes );
	}
}
