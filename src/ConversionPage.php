<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Products > Book editions: turns simple products into books with editions and back, with the rules
 * of "wp linguacart editions convert" and "restore". The browser sends the products in small parts,
 * so no request runs into a time limit: first a dry run, then, once confirmed, the change.
 */
final class ConversionPage {
	private const SLUG   = 'linguacart-conversion';
	private const ACTION = 'linguacart_conversion';

	/** Products listed on one page. */
	private const PER_PAGE = 200;

	/** Most products in one request: many for a dry run, few where they are changed. */
	private const CHECKED = 10;
	private const CHANGED = 1;

	public function __construct( private string $plugin_file ) {}

	public function register(): void {
		add_action( 'admin_menu', array( $this, 'menu' ), 61 );
		add_action( 'wp_ajax_' . self::ACTION, array( $this, 'handle' ) );
	}

	public static function url( bool $restore = false ): string {
		return admin_url( 'edit.php?post_type=product&page=' . self::SLUG . ( $restore ? '&way=restore' : '' ) );
	}

	public function menu(): void {
		$page = add_submenu_page( 'edit.php?post_type=product', __( 'Book editions', 'linguacart-for-woocommerce' ), __( 'Book editions', 'linguacart-for-woocommerce' ), 'manage_woocommerce', self::SLUG, array( $this, 'render' ) );
		if ( $page ) {
			add_action( "admin_print_scripts-$page", array( $this, 'enqueue' ) );
		}
	}

	public function enqueue(): void {
		$file = dirname( $this->plugin_file ) . '/assets/conversion.js';
		wp_enqueue_script( self::SLUG, plugins_url( 'assets/conversion.js', $this->plugin_file ), array(), (string) filemtime( $file ), true );
		wp_localize_script(
			self::SLUG,
			'linguacartConversion',
			array(
				'url'     => admin_url( 'admin-ajax.php' ),
				'action'  => self::ACTION,
				'nonce'   => wp_create_nonce( self::ACTION ),
				'checked' => self::CHECKED,
				'changed' => self::CHANGED,
				'texts'   => array(
					'none'     => __( 'Choose at least one product.', 'linguacart-for-woocommerce' ),
					'language' => __( 'Choose the language of the books.', 'linguacart-for-woocommerce' ),
					/* translators: 1: products done, 2: products in total */
					'checking' => __( 'Dry run: %1$s of %2$s', 'linguacart-for-woocommerce' ),
					/* translators: 1: products done, 2: products in total */
					'changing' => __( 'Changing: %1$s of %2$s. Keep this page open.', 'linguacart-for-woocommerce' ),
					/* translators: 1: products that can be changed, 2: products that are blocked */
					'ready'    => __( 'Dry run finished, nothing was changed: %1$s can be changed, %2$s are blocked.', 'linguacart-for-woocommerce' ),
					/* translators: 1: products changed, 2: products not changed */
					'done'     => __( 'Finished: %1$s changed, %2$s not changed.', 'linguacart-for-woocommerce' ),
					'can'      => __( 'Can be changed', 'linguacart-for-woocommerce' ),
					'blocked'  => __( 'Blocked', 'linguacart-for-woocommerce' ),
					'changedOk' => __( 'Changed', 'linguacart-for-woocommerce' ),
					'failed'   => __( 'Not changed', 'linguacart-for-woocommerce' ),
					'lost'     => __( 'No answer from the server. Reload the page to see how far it got.', 'linguacart-for-woocommerce' ),
				),
			)
		);
	}

	/** One part of a dry run or of a change. */
	public function handle(): void {
		if ( ! check_ajax_referer( self::ACTION, 'nonce', false ) || ! current_user_can( 'manage_woocommerce' ) ) {
			wp_send_json_error( __( 'You are not allowed to do this. Reload the page and try again.', 'linguacart-for-woocommerce' ), 403 );
		}
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- checked above.
		$restore = isset( $_POST['way'] ) && 'restore' === $_POST['way'];
		$apply   = isset( $_POST['apply'] ) && '1' === $_POST['apply'];
		if ( $apply && ( ! isset( $_POST['backup'] ) || '1' !== $_POST['backup'] ) ) {
			wp_send_json_error( __( 'Confirm first that there is a backup of the database.', 'linguacart-for-woocommerce' ), 400 );
		}
		$ids        = isset( $_POST['ids'] ) && is_array( $_POST['ids'] ) ? array_values( array_unique( array_filter( array_map( 'absint', wp_unslash( $_POST['ids'] ) ) ) ) ) : array();
		$attributes = array();
		foreach ( isset( $_POST['attributes'] ) && is_array( $_POST['attributes'] ) ? wp_unslash( $_POST['attributes'] ) : array() as $taxonomy => $slug ) { // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- both are cleaned below.
			if ( is_string( $slug ) && '' !== $slug ) {
				$attributes[ sanitize_key( $taxonomy ) ] = sanitize_title( $slug );
			}
		}
		$old_orders = isset( $_POST['old_orders'] ) && '1' === $_POST['old_orders'];
		// phpcs:enable
		if ( ! $ids || count( $ids ) > ( $apply ? self::CHANGED : self::CHECKED ) ) {
			wp_send_json_error( __( 'Wrong number of products.', 'linguacart-for-woocommerce' ), 400 );
		}
		wc_set_time_limit( 0 );
		$results = array();
		foreach ( $ids as $id ) {
			$results[] = array(
				'id'   => $id,
				'name' => html_entity_decode( (string) get_post_field( 'post_title', $id ), ENT_QUOTES, 'UTF-8' ),
			) + $this->one( $id, $restore, $apply, $attributes, $old_orders );
		}
		wp_send_json_success( $results );
	}

	/**
	 * @param array<string, string> $attributes
	 * @return array{ok: bool, message: string}
	 */
	private function one( int $id, bool $restore, bool $apply, array $attributes, bool $old_orders ): array {
		try {
			if ( 'product' !== get_post_type( $id ) || ! current_user_can( 'edit_product', $id ) ) {
				throw new \RuntimeException( 'no such product' );
			}
			$reason = $restore ? Conversion::restore_obstacle( $id ) : Conversion::obstacle( $id, $attributes, $old_orders );
			if ( '' !== $reason ) {
				throw new \RuntimeException( esc_html( $reason ) );
			}
			if ( ! $apply ) {
				$message = $restore ? Conversion::restore_plan( $id ) : Conversion::plan( $id, $attributes );
			} elseif ( $restore ) {
				Conversion::restore( $id );
				$message = 'simple again';
			} else {
				$message = 'converted, edition ' . Conversion::convert( $id, $attributes, $old_orders );
			}
		} catch ( \Throwable $error ) {
			return array(
				'ok'      => false,
				'message' => wp_specialchars_decode( $error->getMessage(), ENT_QUOTES ),
			);
		}
		return array(
			'ok'      => true,
			'message' => $message,
		);
	}

	public function render(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- only what is listed.
		$restore = isset( $_GET['way'] ) && 'restore' === $_GET['way'];
		$search  = isset( $_GET['s'] ) ? sanitize_text_field( wp_unslash( $_GET['s'] ) ) : '';
		$paged   = isset( $_GET['paged'] ) ? max( 1, absint( $_GET['paged'] ) ) : 1;
		// phpcs:enable

		echo '<div class="wrap" id="linguacart-conversion"><h1>' . esc_html__( 'Book editions', 'linguacart-for-woocommerce' ) . '</h1>';
		echo '<nav class="nav-tab-wrapper">';
		foreach ( array(
			array( false, __( 'Turn into editions', 'linguacart-for-woocommerce' ) ),
			array( true, __( 'Turn back into simple products', 'linguacart-for-woocommerce' ) ),
		) as list( $way, $label ) ) {
			echo '<a class="nav-tab' . ( $way === $restore ? ' nav-tab-active' : '' ) . '" href="' . esc_url( self::url( $way ) ) . '">' . esc_html( $label ) . '</a>';
		}
		echo '</nav>';

		if ( ! $restore && '' === Editions::taxonomy() ) {
			echo '<div class="notice notice-warning inline"><p>' . esc_html__( 'First choose the attribute with the book language.', 'linguacart-for-woocommerce' )
				. ' <a href="' . esc_url( admin_url( 'admin.php?page=wc-settings&tab=products&section=' . EditionsAdmin::SECTION ) ) . '">' . esc_html__( 'Settings', 'linguacart-for-woocommerce' ) . '</a></p></div></div>';
			return;
		}

		echo '<p>' . esc_html(
			$restore
				? __( 'All editions of a product are deleted, and it gets back what it had before the conversion, as it was then. Products with an ordered edition cannot be turned back.', 'linguacart-for-woocommerce' )
				: __( 'A simple product becomes a variable one with its first edition. Address, texts, images and categories stay. Price, SKU, ISBN, stock, files and shipping data move to the edition. The product disappears from carts it is in.', 'linguacart-for-woocommerce' )
		) . '</p>';
		echo '<div class="notice notice-warning inline"><p><strong>' . esc_html__( 'Back up the database before you change products, and choose a time when the shop sells little.', 'linguacart-for-woocommerce' ) . '</strong></p></div>';

		echo '<form method="get"><input type="hidden" name="post_type" value="product" /><input type="hidden" name="page" value="' . esc_attr( self::SLUG ) . '" />';
		if ( $restore ) {
			echo '<input type="hidden" name="way" value="restore" />';
		}
		echo '<p class="search-box"><label class="screen-reader-text" for="linguacart-search">' . esc_html__( 'Search products', 'linguacart-for-woocommerce' ) . '</label><input type="search" id="linguacart-search" name="s" value="' . esc_attr( $search ) . '" /> ';
		submit_button( __( 'Search products', 'linguacart-for-woocommerce' ), '', '', false );
		echo '</p></form>';

		echo '<form id="linguacart-form" data-way="' . ( $restore ? 'restore' : 'convert' ) . '">';
		if ( ! $restore ) {
			$this->choices();
		}
		$pages = $this->table( $restore, $search, $paged );
		if ( $pages > 1 ) {
			echo '<div class="tablenav"><div class="tablenav-pages">';
			// paginate_links() escapes what it prints.
			echo wp_kses_post(
				(string) paginate_links(
					array(
						'base'    => add_query_arg( 'paged', '%#%', '' === $search ? self::url( $restore ) : add_query_arg( 's', rawurlencode( $search ), self::url( $restore ) ) ),
						'format'  => '',
						'current' => $paged,
						'total'   => $pages,
					)
				)
			);
			echo '</div></div>';
		}
		echo '<p><button type="submit" class="button button-primary" id="linguacart-check">' . esc_html__( 'Dry run', 'linguacart-for-woocommerce' ) . '</button></p></form>';

		echo '<p id="linguacart-progress" role="status" aria-live="polite"></p>';
		echo '<table class="widefat striped" id="linguacart-results" hidden><thead><tr><th>' . esc_html__( 'Product', 'linguacart-for-woocommerce' ) . '</th><th>' . esc_html__( 'Result', 'linguacart-for-woocommerce' ) . '</th><th>' . esc_html__( 'Details', 'linguacart-for-woocommerce' ) . '</th></tr></thead><tbody></tbody></table>';
		echo '<div id="linguacart-confirm" hidden><p><label><input type="checkbox" id="linguacart-backup" /> ' . esc_html__( 'I have a backup of the database.', 'linguacart-for-woocommerce' ) . '</label></p>';
		echo '<p><button type="button" class="button button-primary" id="linguacart-apply" disabled>'
			. esc_html( $restore ? __( 'Turn back now', 'linguacart-for-woocommerce' ) : __( 'Convert now', 'linguacart-for-woocommerce' ) ) . '</button></p></div>';
		echo '</div>';
	}

	/** Language, format and further attributes of the first edition. */
	private function choices(): void {
		$language   = Editions::taxonomy();
		$taxonomies = array( $language );
		foreach ( wc_get_attribute_taxonomies() as $attribute ) {
			$taxonomy = wc_attribute_taxonomy_name( $attribute->attribute_name );
			if ( $taxonomy !== $language ) {
				$taxonomies[] = $taxonomy;
			}
		}
		echo '<table class="form-table" role="presentation"><tbody>';
		foreach ( $taxonomies as $taxonomy ) {
			$terms   = get_terms(
				array(
					'taxonomy'   => $taxonomy,
					'hide_empty' => false,
				)
			);
			$options = '';
			foreach ( is_array( $terms ) ? $terms : array() as $term ) {
				// A value without a language of the shop does not say which language a book has.
				if ( $taxonomy !== $language || '' !== Editions::term_language( $term->term_id ) ) {
					$options .= '<option value="' . esc_attr( $term->slug ) . '">' . esc_html( $term->name ) . '</option>';
				}
			}
			$id    = 'linguacart-attribute-' . $taxonomy;
			$label = $taxonomy === $language ? __( 'Language of the existing books', 'linguacart-for-woocommerce' ) : wc_attribute_label( $taxonomy );
			echo '<tr><th scope="row"><label for="' . esc_attr( $id ) . '">' . esc_html( $label ) . '</label></th><td><select id="' . esc_attr( $id ) . '" data-attribute="' . esc_attr( $taxonomy ) . '"' . ( $taxonomy === $language ? ' required' : '' ) . '>'
				. '<option value="">' . esc_html( $taxonomy === $language ? __( 'Please choose', 'linguacart-for-woocommerce' ) : __( 'Not set', 'linguacart-for-woocommerce' ) ) . '</option>' . $options . '</select></td></tr>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped where it was built.
		}
		echo '<tr><th scope="row">' . esc_html__( 'Old orders', 'linguacart-for-woocommerce' ) . '</th><td><label><input type="checkbox" id="linguacart-old-orders" /> '
			. esc_html__( 'Also convert books with a file that are in failed or cancelled orders older than 30 days. Customers cannot pay these orders afterwards.', 'linguacart-for-woocommerce' ) . '</label></td></tr>';
		echo '</tbody></table>';
	}

	/**
	 * Simple products, or converted ones for the way back. Books whose change was interrupted are in
	 * both lists, above the others.
	 *
	 * @return int Number of pages.
	 */
	private function table( bool $restore, string $search, int $paged ): int {
		$interrupted = Conversion::interrupted_books();
		$args        = array(
			'post_type'      => 'product',
			'post_status'    => array( 'publish', 'future', 'draft', 'pending', 'private' ),
			'posts_per_page' => self::PER_PAGE,
			'paged'          => $paged,
			'orderby'        => 'title',
			'order'          => 'ASC',
			's'              => $search,
			'fields'         => 'ids',
			'lang'           => '',
			// phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query -- one page of the admin.
			'meta_query'     => array(
				array(
					'key'     => Conversion::BACKUP,
					'compare' => $restore ? 'EXISTS' : 'NOT EXISTS',
				),
			),
		);
		if ( ! $restore ) {
			// phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_tax_query -- as above.
			$args['tax_query'] = array(
				array(
					'taxonomy' => 'product_type',
					'field'    => 'slug',
					'terms'    => 'simple',
				),
			);
		}
		if ( $interrupted ) {
			$args['post__not_in'] = $interrupted; // phpcs:ignore WordPressVIPMinimum.Performance.WPQueryParams.PostNotIn_post__not_in -- few, if any.
		}
		$query = new \WP_Query( $args );
		$ids   = array_merge( 1 === $paged && '' === $search ? $interrupted : array(), $query->posts );

		if ( ! $ids ) {
			echo '<p id="linguacart-nothing">' . esc_html__( 'No such products.', 'linguacart-for-woocommerce' ) . '</p>';
			return (int) $query->max_num_pages;
		}
		echo '<table class="wp-list-table widefat striped" id="linguacart-products"><thead><tr><td class="manage-column column-cb check-column"><input type="checkbox" id="linguacart-all" aria-label="' . esc_attr__( 'Select all', 'linguacart-for-woocommerce' ) . '" /></td>';
		foreach ( array( __( 'Product', 'linguacart-for-woocommerce' ), 'ID', __( 'SKU', 'linguacart-for-woocommerce' ), __( 'Price', 'linguacart-for-woocommerce' ), __( 'Status', 'linguacart-for-woocommerce' ) ) as $head ) {
			echo '<th scope="col">' . esc_html( $head ) . '</th>';
		}
		echo '</tr></thead><tbody>';
		foreach ( $ids as $id ) {
			$product = wc_get_product( $id );
			if ( ! $product ) {
				continue;
			}
			$status = get_post_status_object( $product->get_status() );
			$status = $status ? $status->label : $product->get_status();
			if ( in_array( $id, $interrupted, true ) ) {
				$status .= ', ' . __( 'change not complete', 'linguacart-for-woocommerce' );
			}
			printf(
				'<tr><th scope="row" class="check-column"><input type="checkbox" name="ids[]" value="%1$d" id="linguacart-product-%1$d" /></th><td><label for="linguacart-product-%1$d">%2$s</label> <a href="%3$s">%4$s</a></td><td>%1$d</td><td>%5$s</td><td>%6$s</td><td>%7$s</td></tr>',
				(int) $id,
				esc_html( $product->get_name() ),
				esc_url( (string) get_edit_post_link( $id, 'raw' ) ),
				esc_html__( 'Edit', 'linguacart-for-woocommerce' ),
				esc_html( $product->get_sku() ),
				wp_kses_post( $product->get_price_html() ),
				esc_html( $status )
			);
		}
		echo '</tbody></table>';
		return (int) $query->max_num_pages;
	}
}
