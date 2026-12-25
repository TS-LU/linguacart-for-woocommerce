<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Series of books: a volume number per book, the other volumes on its page, and the whole series
 * in one edition with one button. A series is a term, so that its name can be translated.
 */
final class Series {
	public const TAXONOMY = 'linguacart_series';
	public const VOLUME   = '_linguacart_volume';
	private const BOOK    = 'linguacart_add_series';
	private const EDITION = 'linguacart_series_edition';

	public function __construct( private EditionList $editions, private LanguageProvider $provider ) {}

	public function register(): void {
		add_action( 'init', array( $this, 'taxonomy' ), 5 );
		add_action( 'woocommerce_product_options_general_product_data', array( $this, 'fields' ) );
		add_action( 'woocommerce_admin_process_product_object', array( $this, 'save' ) );
		add_action( 'woocommerce_after_single_product_summary', array( $this, 'show' ), 5 );
		add_action( 'wp_loaded', array( $this, 'add_to_cart' ), 20 );
	}

	public function taxonomy(): void {
		register_taxonomy(
			self::TAXONOMY,
			array( 'product' ),
			array(
				'labels'             => array(
					'name'          => __( 'Series', 'linguacart-for-woocommerce' ),
					'singular_name' => __( 'Series', 'linguacart-for-woocommerce' ),
					'menu_name'     => __( 'Series', 'linguacart-for-woocommerce' ),
					'add_new_item'  => __( 'Add series', 'linguacart-for-woocommerce' ),
					'edit_item'     => __( 'Edit series', 'linguacart-for-woocommerce' ),
					'search_items'  => __( 'Search series', 'linguacart-for-woocommerce' ),
					'not_found'     => __( 'No series found.', 'linguacart-for-woocommerce' ),
				),
				'public'             => false,
				'show_ui'            => true,
				'show_admin_column'  => true,
				'show_in_quick_edit' => false,
				// A book belongs to one series: the field is with the product data.
				'meta_box_cb'        => false,
				'rewrite'            => false,
				'query_var'          => false,
				'capabilities'       => array(
					'manage_terms' => 'manage_product_terms',
					'edit_terms'   => 'edit_product_terms',
					'delete_terms' => 'delete_product_terms',
					'assign_terms' => 'assign_product_terms',
				),
			)
		);
	}

	public static function of( int $product_id ): ?\WP_Term {
		$terms = get_the_terms( $product_id, self::TAXONOMY );
		return is_array( $terms ) && $terms ? reset( $terms ) : null;
	}

	/** Volume number of a book, 0 where it has none. */
	public static function volume( int $product_id ): int {
		return (int) get_post_meta( $product_id, self::VOLUME, true );
	}

	public function fields(): void {
		global $product_object;
		$id     = $product_object instanceof \WC_Product ? $product_object->get_id() : 0;
		$series = $id ? self::of( $id ) : null;
		$names  = get_terms(
			array(
				'taxonomy'   => self::TAXONOMY,
				'hide_empty' => false,
				'fields'     => 'names',
			)
		);
		echo '<div class="options_group">';
		woocommerce_wp_text_input(
			array(
				'id'                => 'linguacart_series_name',
				'label'             => __( 'Series', 'linguacart-for-woocommerce' ),
				'value'             => $series ? wp_specialchars_decode( $series->name, ENT_QUOTES ) : '',
				'description'       => __( 'Name of the series of this book. A new name starts a new series. Translate and rename series under Products > Series.', 'linguacart-for-woocommerce' ),
				'desc_tip'          => true,
				'custom_attributes' => array( 'list' => 'linguacart-series-names' ),
			)
		);
		echo '<datalist id="linguacart-series-names">';
		foreach ( is_array( $names ) ? $names : array() as $name ) {
			echo '<option value="' . esc_attr( wp_specialchars_decode( $name, ENT_QUOTES ) ) . '"></option>';
		}
		echo '</datalist>';
		woocommerce_wp_text_input(
			array(
				'id'                => 'linguacart_volume',
				'label'             => __( 'Volume number', 'linguacart-for-woocommerce' ),
				'type'              => 'number',
				'value'             => $id && self::volume( $id ) ? (string) self::volume( $id ) : '',
				'custom_attributes' => array(
					'min'  => '1',
					'step' => '1',
				),
			)
		);
		echo '</div>';
	}

	public function save( \WC_Product $product ): void {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- WooCommerce has checked it before this hook.
		if ( ! isset( $_POST['linguacart_series_name'], $_POST['linguacart_volume'] ) || ! current_user_can( 'assign_product_terms' ) ) {
			return;
		}
		$name   = trim( sanitize_text_field( wp_unslash( $_POST['linguacart_series_name'] ) ) );
		$volume = absint( wp_unslash( $_POST['linguacart_volume'] ) );
		// phpcs:enable
		$term = '' === $name ? 0 : $this->term( $name );
		if ( null !== $term ) {
			wp_set_object_terms( $product->get_id(), $term ? array( $term ) : array(), self::TAXONOMY );
		}
		if ( $volume ) {
			$product->update_meta_data( self::VOLUME, (string) $volume );
		} else {
			$product->delete_meta_data( self::VOLUME );
		}
	}

	/**
	 * The series of this name, created where there is none. WordPress itself would also take a series
	 * that had this name before it was renamed, because it keeps the address.
	 */
	private function term( string $name ): ?int {
		$found = get_terms(
			array(
				'taxonomy'   => self::TAXONOMY,
				'hide_empty' => false,
				'name'       => $name,
				'fields'     => 'ids',
			)
		);
		if ( is_array( $found ) && $found ) {
			return (int) reset( $found );
		}
		$term = wp_insert_term( $name, self::TAXONOMY );
		return is_wp_error( $term ) ? null : (int) $term['term_id'];
	}

	/**
	 * The published books of a series, by volume number. Books without a number come last. A book
	 * hidden from the catalog is only listed on its own page.
	 *
	 * @param int $current The book of the page.
	 * @return \WC_Product[]
	 */
	private function books( \WP_Term $series, int $current ): array {
		$books = array();
		foreach ( (array) get_objects_in_term( $series->term_id, self::TAXONOMY ) as $id ) {
			$book = wc_get_product( $id );
			if ( $book && 'publish' === $book->get_status() && ( $book->get_id() === $current || 'hidden' !== $book->get_catalog_visibility() ) ) {
				$books[] = $book;
			}
		}
		usort(
			$books,
			static fn( $a, $b ) => array( self::volume( $a->get_id() ) ?: PHP_INT_MAX, $a->get_name(), $a->get_id() )
				<=> array( self::volume( $b->get_id() ) ?: PHP_INT_MAX, $b->get_name(), $b->get_id() )
		);
		return $books;
	}

	/** "Volume 2: Title", or the title alone. */
	private function label( \WC_Product $book ): string {
		$volume = self::volume( $book->get_id() );
		$title  = wp_strip_all_tags( $book->get_name() );
		/* translators: 1: volume number, 2: book title */
		return $volume ? sprintf( __( 'Volume %1$s: %2$s', 'linguacart-for-woocommerce' ), $volume, $title ) : $title;
	}

	public function show(): void {
		$product = $GLOBALS['product'] ?? null;
		$series  = $product instanceof \WC_Product ? self::of( $product->get_id() ) : null;
		if ( ! $series || post_password_required( $product->get_id() ) ) {
			return;
		}
		$books = $this->books( $series, $product->get_id() );
		$next  = null;
		$items = '';
		$own   = self::volume( $product->get_id() );
		foreach ( $books as $book ) {
			$current = $book->get_id() === $product->get_id();
			if ( ! $current && ! $next && $own && self::volume( $book->get_id() ) > $own ) {
				$next = $book;
			}
			$items .= '<li>' . ( $current
				? '<span aria-current="page">' . esc_html( $this->label( $book ) ) . '</span>'
				: '<a href="' . esc_url( $book->get_permalink() ) . '">' . esc_html( $this->label( $book ) ) . '</a>' ) . '</li>';
		}
		$file = dirname( __DIR__ ) . '/assets/series.css';
		wp_enqueue_style( 'linguacart-series', plugins_url( 'assets/series.css', dirname( __DIR__ ) . '/linguacart-for-woocommerce.php' ), array(), (string) filemtime( $file ) );
		/* translators: %s: name of a series */
		$html = '<section class="linguacart-series"><h2>' . esc_html( sprintf( __( 'Series: %s', 'linguacart-for-woocommerce' ), wp_specialchars_decode( $series->name, ENT_QUOTES ) ) ) . '</h2>';
		if ( $next ) {
			$html .= '<p class="linguacart-next-volume">' . esc_html__( 'Next volume:', 'linguacart-for-woocommerce' ) . ' <a href="' . esc_url( $next->get_permalink() ) . '">' . esc_html( $this->label( $next ) ) . '</a></p>';
		}
		$html .= '<ul class="linguacart-volumes">' . $items . '</ul>' . $this->form( $product, $books ) . '</section>';
		/**
		 * The series on the page of a book, for themes that need another view.
		 *
		 * @param string        $html    Escaped HTML.
		 * @param \WC_Product   $product The book of the page.
		 * @param \WC_Product[] $books   The books of the series, in their order.
		 */
		echo apply_filters( 'linguacart_series_html', $html, $product, $books ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
	}

	/** @param \WC_Product[] $books */
	private function form( \WC_Product $product, array $books ): string {
		if ( count( $books ) < 2 ) {
			return '';
		}
		$page     = $this->provider->current();
		$choices  = array();
		$selected = '';
		foreach ( $books as $book ) {
			foreach ( $this->editions_of( $book ) as $edition ) {
				$key = $this->key( $edition );
				if ( ! $this->editions->buyable( $book, $edition ) ) {
					continue;
				}
				$choices[ $key ] ??= $this->editions->name( $edition );
				if ( '' === $selected && '' !== $page && Editions::language_of( $edition ) === $page ) {
					$selected = $key;
				}
			}
		}
		if ( ! $choices ) {
			return '';
		}
		asort( $choices, SORT_NATURAL | SORT_FLAG_CASE );
		$options = '';
		foreach ( $choices as $key => $name ) {
			$options .= '<option value="' . esc_attr( $key ) . '"' . selected( $selected, $key, false ) . '>' . esc_html( $name ) . '</option>';
		}
		$theme = function_exists( 'wc_wp_theme_get_element_class_name' ) ? (string) wc_wp_theme_get_element_class_name( 'button' ) : '';
		return '<form class="linguacart-series-form" action="' . esc_url( $product->get_permalink() ) . '" method="post">'
			. '<label for="linguacart-series-edition">' . esc_html__( 'Edition of all volumes', 'linguacart-for-woocommerce' ) . '</label>'
			. '<select id="linguacart-series-edition" name="' . esc_attr( self::EDITION ) . '">' . $options . '</select>'
			. '<input type="hidden" name="' . esc_attr( self::BOOK ) . '" value="' . (int) $product->get_id() . '" />'
			. '<button type="submit" class="button alt ' . esc_attr( $theme ) . '">' . esc_html__( 'Add the whole series to cart', 'linguacart-for-woocommerce' ) . '</button></form>';
	}

	/** @return \WC_Product_Variation[] The editions customers see that have a book language. */
	private function editions_of( \WC_Product $book ): array {
		$language = Editions::taxonomy();
		if ( '' === $language || ! $book instanceof \WC_Product_Variable || post_password_required( $book->get_id() ) ) {
			return array();
		}
		return array_values(
			array_filter(
				$book->get_available_variations( 'objects' ),
				fn( $edition ): bool => '' !== (string) ( $edition->get_attributes( 'edit' )[ $language ] ?? '' )
					&& ! in_array( '', $edition->get_variation_attributes(), true )
					&& ! empty( $this->editions->data( $book, $edition )['variation_is_visible'] )
			)
		);
	}

	private function key( \WC_Product_Variation $edition ): string {
		$attributes = $edition->get_variation_attributes();
		ksort( $attributes );
		return http_build_query( $attributes );
	}

	/**
	 * The editions of a book that fit a choice: the same language, and nothing that contradicts it.
	 * Those with exactly the chosen attributes come alone.
	 *
	 * @param array<string, string> $choice Attributes, as get_variation_attributes() names them.
	 * @return \WC_Product_Variation[]
	 */
	private function matching( \WC_Product $book, array $choice ): array {
		$language = 'attribute_' . sanitize_title( Editions::taxonomy() );
		$fits     = array();
		foreach ( $this->editions_of( $book ) as $edition ) {
			$own = $edition->get_variation_attributes();
			if ( ( $own[ $language ] ?? '' ) !== ( $choice[ $language ] ?? null ) || array_diff_assoc( array_intersect_key( $own, $choice ), $choice ) ) {
				continue;
			}
			ksort( $own );
			if ( $own === $choice ) {
				return array( $edition );
			}
			$fits[] = $edition;
		}
		return $fits;
	}

	public function add_to_cart(): void {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- adding to the cart has no nonce in WooCommerce either, so that pages can be cached.
		$id     = isset( $_POST[ self::BOOK ] ) ? absint( wp_unslash( $_POST[ self::BOOK ] ) ) : 0;
		// phpcs:enable
		$product = $id && WC()->cart ? wc_get_product( $id ) : null;
		$series  = $product ? self::of( $id ) : null;
		if ( ! $series || 'publish' !== $product->get_status() || post_password_required( $id ) ) {
			return;
		}
		// The values are percent encoded, which sanitize_text_field() would remove from slugs of other scripts.
		// phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- only compared with the attributes of editions.
		$posted = isset( $_POST[ self::EDITION ] ) && is_string( $_POST[ self::EDITION ] ) ? (string) wp_unslash( $_POST[ self::EDITION ] ) : '';
		parse_str( $posted, $choice );
		$choice = array_filter( $choice, 'is_string' );
		ksort( $choice );
		$quantities = array();
		$added      = array();
		$left_out   = array();
		foreach ( $this->books( $series, $id ) as $book ) {
			$fits = $this->matching( $book, $choice );
			if ( ! $fits ) {
				/* translators: %s: book title with its volume number */
				$left_out[] = sprintf( __( '%s: there is no such edition.', 'linguacart-for-woocommerce' ), $this->label( $book ) );
				continue;
			}
			if ( count( $fits ) > 1 ) {
				/* translators: %s: book title with its volume number */
				$left_out[] = sprintf( __( '%s: there are several such editions, choose one on the page of the book.', 'linguacart-for-woocommerce' ), $this->label( $book ) );
				continue;
			}
			$edition  = $fits[0];
			$quantity = $this->editions->limits( $book, $edition )['min'];
			$problem  = $this->editions->problem( $book, $edition, $quantity );
			if ( '' === $problem ) {
				$before  = WC()->cart->get_cart_contents();
				$removed = WC()->cart->get_removed_cart_contents();
				if ( ! $this->editions->add( $book->get_id(), $edition, $quantity ) ) {
					// WooCommerce may have the volume in the cart already when another plugin stops it.
					$this->editions->take_back( $before, $removed );
					/* translators: %s: name of an edition */
					$problem = sprintf( __( '%s could not be added to the cart.', 'linguacart-for-woocommerce' ), $this->editions->name( $edition ) );
				}
			}
			if ( '' !== $problem ) {
				$left_out[] = $this->label( $book ) . ': ' . $problem;
				continue;
			}
			$quantities[ $edition->get_id() ] = $quantity;
			$added[ $edition->get_id() ]      = $edition;
		}
		if ( $added ) {
			$this->editions->say_added( $quantities, $added );
		}
		foreach ( $left_out as $line ) {
			/* translators: %s: a volume and the reason */
			wc_add_notice( esc_html( sprintf( __( 'Not added: %s', 'linguacart-for-woocommerce' ), $line ) ), $added ? 'notice' : 'error' );
		}
		if ( ! $added ) {
			// The page is shown as usual.
			$this->editions->forget();
			return;
		}
		$redirect = (string) apply_filters( 'woocommerce_add_to_cart_redirect', '', $product );
		if ( '' === $redirect && 'yes' === get_option( 'woocommerce_cart_redirect_after_add' ) ) {
			$redirect = wc_get_cart_url();
		}
		// Reloading the page must not add everything again.
		wp_safe_redirect( '' === $redirect ? $product->get_permalink() : $redirect );
		exit;
	}
}
