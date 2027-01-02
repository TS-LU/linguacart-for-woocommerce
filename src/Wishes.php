<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Customers can wish for a language a book does not have yet. Only a number per book and language is
 * kept: nothing about who wished, no address, no cookie. It shows what to translate next, it is not a vote.
 */
final class Wishes {
	public const OPTION = 'linguacart_language_wishes';

	/** Option per book and language: this, then the two IDs. */
	private const COUNT = 'linguacart_wish_';
	/** Option per hour: this, then the hour. */
	private const HOUR = 'linguacart_wishes_hour_';

	private const BOOK     = 'linguacart_wish_book';
	private const LANGUAGE = 'linguacart_wish_language';
	/** A field no one sees. Programs that fill in every field give themselves away. */
	private const TRAP     = 'linguacart_wish_website';
	private const DONE     = 'linguacart_wished';
	/** The terms that were counted, joined with a dash. */
	private const NOTED    = 'linguacart_wishes';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_action( 'before_delete_post', array( $this, 'forget_book' ) );
		if ( 'yes' !== get_option( self::OPTION, 'no' ) ) {
			return;
		}
		// Right after the form that adds an edition to the cart, in classic and block themes.
		add_action( 'woocommerce_variable_add_to_cart', array( $this, 'show' ), 40 );
		add_filter( 'render_block_woocommerce/add-to-cart-with-options', array( $this, 'after_block' ), 20, 3 );
		add_action( 'wp_loaded', array( $this, 'receive' ), 20 );
	}

	/**
	 * The values of the book language that the book has no edition in.
	 *
	 * @return array<int, string> Name per term ID.
	 */
	public static function missing( $product ): array {
		$taxonomy  = Editions::taxonomy();
		$attribute = '' !== $taxonomy && $product instanceof \WC_Product_Variable ? ( $product->get_attributes( 'edit' )[ $taxonomy ] ?? null ) : null;
		if ( ! $attribute instanceof \WC_Product_Attribute || ! $attribute->get_variation() ) {
			return array();
		}
		$has = array();
		foreach ( $product->get_children() as $id ) {
			$edition = wc_get_product( $id );
			if ( $edition instanceof \WC_Product_Variation && 'publish' === $edition->get_status() ) {
				$value = (string) ( $edition->get_attributes( 'edit' )[ $taxonomy ] ?? '' );
				// An edition for "any language" leaves nothing to wish for.
				if ( '' === $value ) {
					return array();
				}
				$has[ $value ] = true;
			}
		}
		$missing = array();
		$terms   = get_terms(
			array(
				'taxonomy'   => $taxonomy,
				'hide_empty' => false,
			)
		);
		foreach ( is_array( $terms ) ? $terms : array() as $term ) {
			if ( ! isset( $has[ $term->slug ] ) ) {
				$missing[ $term->term_id ] = $term->name;
			}
		}
		/**
		 * The languages a customer can wish for on a book: values of the book language attribute.
		 *
		 * @param array<int, string> $missing Name per term ID.
		 * @param \WC_Product        $product The book.
		 */
		return (array) apply_filters( 'linguacart_wish_languages', $missing, $product );
	}

	public function after_block( $html, $parsed, $block ): string {
		ob_start();
		$this->show( wc_get_product( $block->context['postId'] ?? 0 ) );
		return $html . ob_get_clean();
	}

	/** @param mixed $product The book, or the one of the page. */
	public function show( $product = null ): void {
		$product = $product instanceof \WC_Product ? $product : ( $GLOBALS['product'] ?? null );
		$missing = self::missing( $product );
		if ( ! $missing ) {
			return;
		}
		wp_enqueue_style( 'linguacart-wishes', plugins_url( 'assets/wishes.css', dirname( __DIR__ ) . '/linguacart-for-woocommerce.php' ), array(), (string) filemtime( dirname( __DIR__ ) . '/assets/wishes.css' ) );
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only selects what is shown.
		$done = isset( $_GET[ self::DONE ] ) ? sanitize_key( wp_unslash( $_GET[ self::DONE ] ) ) : '';
		// The answer ends in the ID of this box, so the browser scrolls here and, with the tabindex, reads it out.
		if ( '' !== $done && 'none' !== $done ) {
			echo '<div class="linguacart-wish" id="linguacart-wish" tabindex="-1">';
			echo '<p class="linguacart-wish-answer' . ( '0' === $done ? ' linguacart-wish-failed' : '' ) . '" role="status">' . esc_html( $this->answer( $done, $missing ) ) . '</p></div>';
			return;
		}
		$flags = array();
		foreach ( array_keys( $missing ) as $id ) {
			$flags[ $id ] = $this->flag( (int) $id );
		}
		$unticked = 'none' === $done;
		echo '<div class="linguacart-wish" id="linguacart-wish"' . ( $unticked ? ' tabindex="-1"' : '' ) . '>';
		// A few flags in the closed box show what it is about. The names follow inside.
		echo '<details' . ( $unticked ? ' open' : '' ) . '><summary><span class="linguacart-wish-title">' . esc_html__( 'Your language is missing?', 'linguacart-for-woocommerce' ) . '</span>';
		echo '<span class="linguacart-wish-flags" aria-hidden="true">' . wp_kses_post( implode( '', array_slice( array_filter( $flags ), 0, 3 ) ) ) . '</span></summary>';
		// No nonce, as for adding to the cart: pages can be cached.
		echo '<form method="post" action="' . esc_url( $product->get_permalink() ) . '">';
		if ( $unticked ) {
			echo '<p class="linguacart-wish-hint" role="alert">' . esc_html__( 'Please tick at least one language.', 'linguacart-for-woocommerce' ) . '</p>';
		}
		echo '<fieldset><legend>' . esc_html__( 'I would like this book in (more than one is fine):', 'linguacart-for-woocommerce' ) . '</legend><ul>';
		foreach ( $missing as $id => $name ) {
			echo '<li><label>' . ( '' === $flags[ $id ] ? '<span class="linguacart-flag" aria-hidden="true"></span>' : wp_kses_post( $flags[ $id ] ) )
				. '<span class="linguacart-wish-name">' . esc_html( $name ) . '</span>'
				. '<input type="checkbox" name="' . esc_attr( self::LANGUAGE ) . '[]" value="' . (int) $id . '" /></label></li>';
		}
		echo '</ul></fieldset><span hidden><input type="text" name="' . esc_attr( self::TRAP ) . '" value="" tabindex="-1" autocomplete="off" /></span>';
		echo '<input type="hidden" name="' . esc_attr( self::BOOK ) . '" value="' . (int) $product->get_id() . '" />';
		$class = function_exists( 'wc_wp_theme_get_element_class_name' ) ? (string) wc_wp_theme_get_element_class_name( 'button' ) : '';
		echo '<button type="submit" class="button' . esc_attr( '' === $class ? '' : " $class" ) . '">' . esc_html__( 'Send wish', 'linguacart-for-woocommerce' ) . '</button>';
		echo '<p class="linguacart-wish-note">' . esc_html__( 'Only the number of wishes is stored, nothing about you.', 'linguacart-for-woocommerce' ) . '</p>';
		echo '</form></details></div>';
	}

	/**
	 * What became of the wish. Only languages the book misses are named, whatever the address says.
	 *
	 * @param array<int, string> $missing Name per term ID.
	 */
	private function answer( string $done, array $missing ): string {
		if ( '0' === $done ) {
			return __( 'Your wish could not be noted just now. Please try again later.', 'linguacart-for-woocommerce' );
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only selects what is shown.
		$ids   = isset( $_GET[ self::NOTED ] ) ? array_map( 'absint', explode( '-', sanitize_key( wp_unslash( $_GET[ self::NOTED ] ) ) ) ) : array();
		$names = array_values( array_intersect_key( $missing, array_flip( $ids ) ) );
		$text  = $names
			/* translators: %s: one language or a list of them. */
			? sprintf( __( 'Thank you, we have noted your wish for %s.', 'linguacart-for-woocommerce' ), wp_sprintf_l( '%l', $names ) )
			: __( 'Thank you, your wish has been noted.', 'linguacart-for-woocommerce' );
		return '2' === $done ? $text . ' ' . __( 'The other languages could not be noted just now. Please try again later.', 'linguacart-for-woocommerce' ) : $text;
	}

	/** The flag of a value of the book language attribute. Its slug stands in where no language is set for it. */
	private function flag( int $term_id ): string {
		$term     = get_term( $term_id );
		$language = Editions::term_language( $term_id );
		if ( '' === $language ) {
			$language = $term instanceof \WP_Term ? $term->slug : '';
		}
		return '' === $language ? '' : EditionList::flag_image( $language, $this->provider->locale( $language ) );
	}

	public function receive(): void {
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- see show(). A wish only raises a number.
		if ( ! isset( $_POST[ self::BOOK ] ) ) {
			return;
		}
		$id = absint( wp_unslash( $_POST[ self::BOOK ] ) );
		// One value too: pages cached before this version send it that way.
		$sent = isset( $_POST[ self::LANGUAGE ] ) ? array_filter( (array) wp_unslash( $_POST[ self::LANGUAGE ] ), 'is_scalar' ) : array();
		$trap = ! empty( $_POST[ self::TRAP ] );
		// phpcs:enable
		$product = $id ? wc_get_product( $id ) : null;
		// Another website cannot send wishes through its visitors.
		$site = isset( $_SERVER['HTTP_SEC_FETCH_SITE'] ) ? sanitize_key( wp_unslash( $_SERVER['HTTP_SEC_FETCH_SITE'] ) ) : '';
		if ( ! $product || 'publish' !== $product->get_status() || post_password_required( $id ) || 'cross-site' === $site ) {
			return;
		}
		$missing = self::missing( $product );
		if ( ! $missing ) {
			return;
		}
		$query = array( self::DONE => 'none' );
		if ( $sent ) {
			// Each language once, and only those the book misses.
			$terms = array_intersect( array_unique( array_map( 'absint', $sent ) ), array_keys( $missing ) );
			$noted = $trap ? $terms : array_filter( $terms, fn( $term ) => $this->count( $id, $term ) );
			// A page from before the book got the language still gets an answer. Nothing is counted.
			$query = array( self::DONE => $noted || ! $terms ? ( count( $noted ) === count( $terms ) ? '1' : '2' ) : '0' );
			if ( $noted ) {
				$query[ self::NOTED ] = implode( '-', $noted );
			}
		}
		// Reloading the page must not send the wish again.
		wp_safe_redirect( add_query_arg( $query, $product->get_permalink() ) . '#linguacart-wish' );
		exit;
	}

	/** One more wish, unless the shop got too many in this hour. Without addresses no one can be told apart. */
	private function count( int $product_id, int $term_id ): bool {
		global $wpdb;
		/**
		 * Most wishes a shop counts in one hour, against programs that send them in bulk.
		 *
		 * @param int $limit 100.
		 */
		$limit = (int) apply_filters( 'linguacart_wishes_per_hour', 100 );
		$hour  = self::HOUR . (int) ( time() / HOUR_IN_SECONDS );
		// Checked and raised in one statement, so that wishes at the same moment cannot pass the limit together.
		// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		if ( $wpdb->query( $wpdb->prepare( "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, '0', 'off')", $hour ) ) ) {
			// A new hour: the counts of earlier ones are done with.
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s AND option_name <> %s", $wpdb->esc_like( self::HOUR ) . '%', $hour ) );
		}
		if ( ! $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->options} SET option_value = option_value + 1 WHERE option_name = %s AND option_value + 0 < %d", $hour, $limit ) ) ) {
			return false;
		}
		// Read by rows() only, past the option cache.
		return false !== $wpdb->query( $wpdb->prepare( "INSERT INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, '1', 'off') ON DUPLICATE KEY UPDATE option_value = option_value + 1", self::COUNT . $product_id . '_' . $term_id ) );
		// phpcs:enable
	}

	/** A book that is deleted for good takes its wishes along. */
	public function forget_book( $post_id ): void {
		if ( 'product' !== get_post_type( $post_id ) ) {
			return;
		}
		foreach ( self::rows() as $row ) {
			if ( $row['product'] === (int) $post_id ) {
				self::forget( $row['product'], $row['term'] );
			}
		}
	}

	/** @return array<int, array{product: int, term: int, wishes: int}> Most wished first. */
	public static function rows(): array {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching
		$found = $wpdb->get_results( $wpdb->prepare( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( self::COUNT ) . '%' ) );
		$rows  = array();
		foreach ( (array) $found as $option ) {
			if ( preg_match( '/^' . self::COUNT . '(\d+)_(\d+)$/', $option->option_name, $ids ) ) {
				$rows[] = array(
					'product' => (int) $ids[1],
					'term'    => (int) $ids[2],
					'wishes'  => (int) $option->option_value,
				);
			}
		}
		usort( $rows, static fn( $a, $b ) => array( $b['wishes'], $a['product'], $a['term'] ) <=> array( $a['wishes'], $b['product'], $b['term'] ) );
		return $rows;
	}

	/** The same book names, counts and availability for the report and its CSV. */
	public static function report(): array {
		$rows = array();
		foreach ( self::rows() as $row ) {
			$product = wc_get_product( $row['product'] );
			if ( ! $product ) {
				continue;
			}
			$term    = get_term( $row['term'], Editions::taxonomy() );
			$missing = self::missing( $product );
			$rows[]  = $row + array(
				'book'     => wp_strip_all_tags( $product->get_name() ),
				'language' => $term instanceof \WP_Term ? $term->name : __( 'Deleted', 'linguacart-for-woocommerce' ),
				'state'    => isset( $missing[ $row['term'] ] ) || ! $term instanceof \WP_Term ? _x( 'Missing', 'book reports', 'linguacart-for-woocommerce' ) : __( 'Available now', 'linguacart-for-woocommerce' ),
			);
		}
		return $rows;
	}

	public static function forget( int $product_id, int $term_id ): void {
		delete_option( self::COUNT . $product_id . '_' . $term_id );
	}
}
