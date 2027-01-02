<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** WooCommerce > Book languages: what was sold in which language, and which languages customers wish for. */
final class ReportPage {
	private const SLUG   = 'linguacart-languages';
	private const FORGET = 'linguacart_forget_wish';
	private const EXPORT = 'linguacart_export_report';

	/** Orders read at once. */
	private const ORDERS = 200;

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_action( 'admin_menu', array( $this, 'menu' ), 60 );
		add_action( 'admin_post_' . self::FORGET, array( $this, 'forget' ) );
		add_action( 'admin_post_' . self::EXPORT, array( $this, 'export' ) );
	}

	public function menu(): void {
		add_submenu_page( 'woocommerce', __( 'Book languages', 'linguacart-for-woocommerce' ), __( 'Book languages', 'linguacart-for-woocommerce' ), 'view_woocommerce_reports', self::SLUG, array( $this, 'render' ) );
	}

	private function url( string $tab ): string {
		return admin_url( 'admin.php?page=' . self::SLUG . '&tab=' . $tab );
	}

	public function render(): void {
		if ( ! current_user_can( 'view_woocommerce_reports' ) ) {
			return;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only selects what is shown.
		$tab = isset( $_GET['tab'] ) && 'wishes' === sanitize_key( wp_unslash( $_GET['tab'] ) ) ? 'wishes' : 'sales';
		echo '<div class="wrap"><h1>' . esc_html__( 'Book languages', 'linguacart-for-woocommerce' ) . '</h1><nav class="nav-tab-wrapper">';
		foreach ( array( 'sales' => __( 'Sales', 'linguacart-for-woocommerce' ), 'wishes' => __( 'Wished languages', 'linguacart-for-woocommerce' ) ) as $name => $label ) {
			echo '<a class="nav-tab' . ( $tab === $name ? ' nav-tab-active" aria-current="page' : '' ) . '" href="' . esc_url( $this->url( $name ) ) . '">' . esc_html( $label ) . '</a>';
		}
		echo '</nav>';
		if ( 'wishes' === $tab ) {
			$this->wishes();
		} else {
			$this->sales();
		}
		echo '</div>';
	}

	private function sales(): void {
		list( $from, $to ) = $this->period();
		echo '<form method="get" action="' . esc_url( admin_url( 'admin.php' ) ) . '"><p><input type="hidden" name="page" value="' . esc_attr( self::SLUG ) . '" />';
		echo '<label>' . esc_html__( 'From', 'linguacart-for-woocommerce' ) . ' <input type="date" name="from" value="' . esc_attr( $from ) . '" required /></label> ';
		echo '<label>' . esc_html__( 'To', 'linguacart-for-woocommerce' ) . ' <input type="date" name="to" value="' . esc_attr( $to ) . '" required /></label> ';
		echo '<button type="submit" class="button">' . esc_html__( 'Show', 'linguacart-for-woocommerce' ) . '</button></p></form>';
		if ( '' === Editions::taxonomy() ) {
			echo '<p>' . esc_html__( 'There is no attribute for the book language yet. Set it up under WooCommerce > Settings > Products > Book editions.', 'linguacart-for-woocommerce' ) . '</p>';
			return;
		}
		$sales = $this->collect( $from, $to );
		$this->download( array( 'tab' => 'sales', 'from' => $from, 'to' => $to ) );
		echo '<p>' . esc_html__( 'Orders that are paid for, by the day they were placed. Amounts are without tax and after discounts, refunds are taken off.', 'linguacart-for-woocommerce' ) . ' ' . esc_html__( 'A refund of an amount alone, without order lines, is taken off all parts of its order in proportion, tax and shipping included, so each book carries its share.', 'linguacart-for-woocommerce' ) . '</p>';
		if ( ! $sales['editions'] ) {
			echo '<p><strong>' . esc_html__( 'No editions were sold in this time.', 'linguacart-for-woocommerce' ) . '</strong></p>';
		} else {
			echo '<h2>' . esc_html__( 'By book language', 'linguacart-for-woocommerce' ) . '</h2>';
			$this->head( 'linguacart-by-language', array( __( 'Book language', 'linguacart-for-woocommerce' ), __( 'Books sold', 'linguacart-for-woocommerce' ), __( 'Net sales', 'linguacart-for-woocommerce' ) ) );
			foreach ( $sales['languages'] as $slug => $line ) {
				$this->row( array( $this->language_name( (string) $slug ), $line['quantity'] ), $this->money( $line['money'] ) );
			}
			echo '</tbody></table>';
			echo '<h2>' . esc_html__( 'By edition', 'linguacart-for-woocommerce' ) . '</h2>';
			$this->head( 'linguacart-by-edition', array( __( 'Book', 'linguacart-for-woocommerce' ), __( 'Edition', 'linguacart-for-woocommerce' ), __( 'Books sold', 'linguacart-for-woocommerce' ), __( 'Net sales', 'linguacart-for-woocommerce' ) ) );
			foreach ( $sales['editions'] as $line ) {
				$this->row( array( $line['book'], $line['edition'], $line['quantity'] ), $this->money( $line['money'] ) );
			}
			echo '</tbody></table>';
		}
		$names = $this->provider->names();
		if ( count( $names ) > 1 && $sales['shop'] ) {
			echo '<h2>' . esc_html__( 'By language of the shop', 'linguacart-for-woocommerce' ) . '</h2>';
			echo '<p>' . esc_html__( 'All orders, in the language the customer bought in. Totals include tax and shipping.', 'linguacart-for-woocommerce' ) . '</p>';
			$this->head( 'linguacart-by-shop', array( __( 'Language', 'linguacart-for-woocommerce' ), __( 'Orders', 'linguacart-for-woocommerce' ), __( 'Order totals', 'linguacart-for-woocommerce' ) ) );
			foreach ( $sales['shop'] as $language => $line ) {
				$name = '' === (string) $language ? __( 'Not recorded', 'linguacart-for-woocommerce' ) : ( $names[ $language ] ?? (string) $language );
				$this->row( array( $name, $line['orders'] ), $this->money( $line['money'] ) );
			}
			echo '</tbody></table>';
		}
	}

	/**
	 * A refund can name an amount only. What it leaves of the order, between 0 and 1: every line, tax and shipping
	 * included, keeps that share.
	 */
	private function kept( \WC_Order $order ): float {
		$assigned = 0.0;
		$amount   = 0.0;
		foreach ( $order->get_refunds() as $refund ) {
			$amount += (float) $refund->get_amount();
			foreach ( $refund->get_items( array( 'line_item', 'shipping', 'fee' ) ) as $item ) {
				$assigned -= (float) $item->get_total() + (float) $item->get_total_tax();
			}
		}
		$rest = (float) $order->get_total() - $assigned;
		$free = $amount - $assigned;
		return $free < 0.005 || $rest <= 0 ? 1.0 : max( 0.0, 1 - $free / $rest );
	}

	/**
	 * Goes through the orders of the time, in parts, and lets go of each part before the next.
	 *
	 * @return array{languages: array, editions: array, shop: array}
	 */
	private function collect( string $from, string $to ): array {
		$taxonomy  = Editions::taxonomy();
		$start     = ( new \DateTimeImmutable( "$from 00:00:00", wp_timezone() ) )->getTimestamp();
		$end       = ( new \DateTimeImmutable( "$to 23:59:59", wp_timezone() ) )->getTimestamp();
		$languages = array();
		$editions  = array();
		$shop      = array();
		$page      = 1;
		do {
			$orders = wc_get_orders(
				array(
					'type'         => 'shop_order',
					'status'       => wc_get_is_paid_statuses(),
					'date_created' => "$start...$end",
					'limit'        => self::ORDERS,
					'paged'        => $page++,
					'orderby'      => 'ID',
					'order'        => 'ASC',
				)
			);
			foreach ( $orders as $order ) {
				$currency = $order->get_currency();
				$language = (string) $order->get_meta( Emails::META );
				$shop[ $language ] ??= array(
					'orders' => 0,
					'counts' => array(),
					'money'  => array(),
				);
				++$shop[ $language ]['orders'];
				$shop[ $language ]['counts'][ $currency ] = ( $shop[ $language ]['counts'][ $currency ] ?? 0 ) + 1;
				$shop[ $language ]['money'][ $currency ] = ( $shop[ $language ]['money'][ $currency ] ?? 0 ) + (float) $order->get_total() - (float) $order->get_total_refunded();
				$kept = $this->kept( $order );
				foreach ( $order->get_items() as $item_id => $item ) {
					if ( ! $item instanceof \WC_Order_Item_Product || ! $item->get_variation_id() ) {
						continue;
					}
					// What the line says was bought, which stays when the edition is changed or deleted.
					$slug    = (string) $item->get_meta( $taxonomy );
					$edition = '' === $slug ? $item->get_product() : null;
					if ( $edition instanceof \WC_Product_Variation ) {
						$slug = (string) ( $edition->get_attributes( 'edit' )[ $taxonomy ] ?? '' );
					}
					if ( '' === $slug ) {
						continue;
					}
					// Refunded quantities come as negative numbers.
					$quantity = $item->get_quantity() + $order->get_qty_refunded_for_item( $item_id );
					$net      = $kept * ( (float) $item->get_total() - (float) $order->get_total_refunded_for_item( $item_id ) );
					if ( $quantity <= 0 && round( $net, 2 ) <= 0 ) {
						continue;
					}
					$key = $item->get_variation_id();
					$editions[ $key ] ??= array(
						'item'     => $item,
						'language' => $slug,
						'quantity' => 0,
						'counts'   => array(),
						'money'    => array(),
					);
					$languages[ $slug ] ??= array(
						'quantity' => 0,
						'counts'   => array(),
						'money'    => array(),
					);
					$editions[ $key ]['quantity']              += $quantity;
					$editions[ $key ]['counts'][ $currency ]    = ( $editions[ $key ]['counts'][ $currency ] ?? 0 ) + $quantity;
					$editions[ $key ]['money'][ $currency ]     = ( $editions[ $key ]['money'][ $currency ] ?? 0 ) + $net;
					$languages[ $slug ]['quantity']            += $quantity;
					$languages[ $slug ]['counts'][ $currency ]  = ( $languages[ $slug ]['counts'][ $currency ] ?? 0 ) + $quantity;
					$languages[ $slug ]['money'][ $currency ]   = ( $languages[ $slug ]['money'][ $currency ] ?? 0 ) + $net;
				}
			}
			$more = count( $orders ) === self::ORDERS;
			// WordPress keeps every order it has read. Without this a long time can use up the memory.
			unset( $orders, $order );
			if ( function_exists( 'wp_cache_supports' ) && wp_cache_supports( 'flush_runtime' ) ) {
				wp_cache_flush_runtime();
			}
		} while ( $more );
		foreach ( $editions as $id => $line ) {
			$editions[ $id ] = $line + $this->names_of( $line['item'], (int) $id );
		}
		$by_quantity = static fn( $a, $b ) => $b['quantity'] <=> $a['quantity'];
		uasort( $languages, $by_quantity );
		uasort( $editions, $by_quantity );
		uasort( $shop, static fn( $a, $b ) => $b['orders'] <=> $a['orders'] );
		return array(
			'languages' => $languages,
			'editions'  => $editions,
			'shop'      => $shop,
		);
	}

	/** @return array{book: string, edition: string} As the shop names them now, or as the order line did. */
	private function names_of( \WC_Order_Item_Product $item, int $variation_id ): array {
		$edition = wc_get_product( $variation_id );
		if ( ! $edition instanceof \WC_Product_Variation ) {
			return array(
				'book'    => $item->get_name(),
				'edition' => __( 'Deleted', 'linguacart-for-woocommerce' ),
			);
		}
		return array(
			'book'    => wp_strip_all_tags( get_the_title( $edition->get_parent_id() ) ),
			'edition' => wp_strip_all_tags( wc_get_formatted_variation( $edition->get_attributes(), true, false ) ),
		);
	}

	private function wishes(): void {
		if ( 'yes' !== get_option( Wishes::OPTION, 'no' ) ) {
			echo '<p>' . esc_html__( 'Customers cannot send wishes at the moment. Switch it on under WooCommerce > Settings > Products > Book editions.', 'linguacart-for-woocommerce' ) . '</p>';
		}
		$rows = Wishes::report();
		$this->download( array( 'tab' => 'wishes' ) );
		if ( ! $rows ) {
			echo '<p><strong>' . esc_html__( 'No wishes yet.', 'linguacart-for-woocommerce' ) . '</strong></p>';
			return;
		}
		echo '<p>' . esc_html__( 'A number per book and language. Nothing is stored about who wished, so one person can count more than once.', 'linguacart-for-woocommerce' ) . '</p>';
		$this->head( 'linguacart-wishes', array( __( 'Book', 'linguacart-for-woocommerce' ), __( 'Language', 'linguacart-for-woocommerce' ), __( 'Wishes', 'linguacart-for-woocommerce' ), __( 'State', 'linguacart-for-woocommerce' ), '' ) );
		foreach ( $rows as $row ) {
			$action = '';
			if ( current_user_can( 'manage_woocommerce' ) ) {
				$url    = wp_nonce_url( admin_url( 'admin-post.php?action=' . self::FORGET . '&book=' . $row['product'] . '&term=' . $row['term'] ), self::FORGET );
				/* translators: 1: book, 2: language */
				$label  = sprintf( __( 'Delete the wishes for %1$s in %2$s', 'linguacart-for-woocommerce' ), $row['book'], $row['language'] );
				$action = '<a href="' . esc_url( $url ) . '" aria-label="' . esc_attr( $label ) . '">' . esc_html__( 'Delete', 'linguacart-for-woocommerce' ) . '</a>';
			}
			$this->row(
				array(
					$row['book'],
					$row['language'],
					$row['wishes'],
					$row['state'],
				),
				$action
			);
		}
		echo '</tbody></table>';
	}

	public function forget(): void {
		check_admin_referer( self::FORGET );
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html_x( 'You are not allowed to do this.', 'book reports', 'linguacart-for-woocommerce' ), 403 );
		}
		Wishes::forget( isset( $_GET['book'] ) ? absint( $_GET['book'] ) : 0, isset( $_GET['term'] ) ? absint( $_GET['term'] ) : 0 );
		wp_safe_redirect( $this->url( 'wishes' ) );
		exit;
	}

	private function download( array $filter ): void {
		$url = wp_nonce_url( add_query_arg( array( 'action' => self::EXPORT ) + $filter, admin_url( 'admin-post.php' ) ), self::EXPORT );
		echo '<p><a class="button" id="linguacart-report-csv" href="' . esc_url( $url ) . '">' . esc_html__( 'Download CSV', 'linguacart-for-woocommerce' ) . '</a></p>';
	}

	public function export(): void {
		if ( ! current_user_can( 'view_woocommerce_reports' ) ) {
			wp_die( esc_html_x( 'You are not allowed to do this.', 'book reports', 'linguacart-for-woocommerce' ), 403 );
		}
		check_admin_referer( self::EXPORT );
		wc_set_time_limit( 0 );
		$wishes = isset( $_GET['tab'] ) && 'wishes' === sanitize_key( wp_unslash( $_GET['tab'] ) );
		nocache_headers();
		header( 'Content-Type: text/csv; charset=UTF-8' );
		header( 'Content-Disposition: attachment; filename="linguacart-' . ( $wishes ? 'wishes' : 'sales' ) . '-' . current_datetime()->format( 'Y-m-d' ) . '.csv"' );
		// phpcs:disable WordPress.WP.AlternativeFunctions -- writes the download stream, not a file.
		$out = fopen( 'php://output', 'wb' );
		if ( ! $out ) {
			exit;
		}
		fwrite( $out, "\xEF\xBB\xBF" );
		if ( $wishes ) {
			self::csv( $out, array( __( 'Book', 'linguacart-for-woocommerce' ), __( 'Language', 'linguacart-for-woocommerce' ), __( 'Wishes', 'linguacart-for-woocommerce' ), __( 'State', 'linguacart-for-woocommerce' ) ) );
			foreach ( Wishes::report() as $row ) {
				self::csv( $out, array( $row['book'], $row['language'], $row['wishes'], $row['state'] ) );
			}
		} else {
			list( $from, $to ) = $this->period();
			$sales = '' === Editions::taxonomy() ? array() : $this->collect( $from, $to );
			self::csv( $out, array( __( 'Group', 'linguacart-for-woocommerce' ), __( 'Book', 'linguacart-for-woocommerce' ), __( 'Edition', 'linguacart-for-woocommerce' ), __( 'Language', 'linguacart-for-woocommerce' ), __( 'Books sold', 'linguacart-for-woocommerce' ), __( 'Orders', 'linguacart-for-woocommerce' ), __( 'Currency', 'linguacart-for-woocommerce' ), __( 'Net sales', 'linguacart-for-woocommerce' ), __( 'Order totals', 'linguacart-for-woocommerce' ) ) );
			$names = $this->provider->names();
			foreach ( $sales as $group => $lines ) {
				if ( 'shop' === $group && count( $names ) <= 1 ) {
					continue;
				}
				foreach ( $lines as $key => $line ) {
					foreach ( $line['money'] as $currency => $amount ) {
						$row = match ( $group ) {
							'languages' => array( __( 'By book language', 'linguacart-for-woocommerce' ), '', '', $this->language_name( (string) $key ), $line['counts'][ $currency ], '', $currency, (float) $amount, '' ),
							'editions'  => array( __( 'By edition', 'linguacart-for-woocommerce' ), $line['book'], $line['edition'], '', $line['counts'][ $currency ], '', $currency, (float) $amount, '' ),
							'shop'      => array( __( 'By language of the shop', 'linguacart-for-woocommerce' ), '', '', '' === (string) $key ? __( 'Not recorded', 'linguacart-for-woocommerce' ) : ( $names[ $key ] ?? (string) $key ), '', $line['counts'][ $currency ], $currency, '', (float) $amount ),
						};
						self::csv( $out, $row );
					}
				}
			}
		}
		fclose( $out );
		// phpcs:enable
		exit;
	}

	/** Texts use the same formula protection as translation exports; signed amounts stay numbers. */
	private static function csv( $out, array $row ): void {
		$row = array_map( static fn( $cell ): string => is_string( $cell ) ? TranslationFile::escape( html_entity_decode( $cell, ENT_QUOTES | ENT_HTML5, 'UTF-8' ) ) : ( is_float( $cell ) ? number_format( $cell, wc_get_price_decimals(), '.', '' ) : (string) $cell ), $row );
		fputcsv( $out, $row, ',', '"', '' ); // phpcs:ignore WordPress.WP.AlternativeFunctions -- the download stream.
	}

	private function period(): array {
		$today = current_datetime();
		return array( $this->day( 'from', $today->modify( '-29 days' )->format( 'Y-m-d' ) ), $this->day( 'to', $today->format( 'Y-m-d' ) ) );
	}

	private function day( string $name, string $fallback ): string {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only selects what is shown.
		$day = isset( $_GET[ $name ] ) ? sanitize_text_field( wp_unslash( $_GET[ $name ] ) ) : '';
		return preg_match( '/^(\d{4})-(\d{2})-(\d{2})$/', $day, $part ) && checkdate( (int) $part[2], (int) $part[3], (int) $part[1] ) ? $day : $fallback;
	}

	private function language_name( string $slug ): string {
		$term = get_term_by( 'slug', $slug, Editions::taxonomy() );
		return $term instanceof \WP_Term ? $term->name : $slug;
	}

	/** @param array<string, float> $money Amount per currency. */
	private function money( array $money ): string {
		$amounts = array();
		foreach ( $money as $currency => $amount ) {
			$amounts[] = wc_price( $amount, array( 'currency' => $currency ) );
		}
		return implode( '<br />', $amounts );
	}

	/** @param string[] $titles */
	private function head( string $id, array $titles ): void {
		echo '<table class="widefat striped" id="' . esc_attr( $id ) . '" style="max-width:60em"><thead><tr>';
		foreach ( $titles as $title ) {
			// A column without a visible title holds the links.
			echo '<th scope="col">' . ( '' === $title ? '<span class="screen-reader-text">' . esc_html__( 'Actions', 'linguacart-for-woocommerce' ) . '</span>' : esc_html( $title ) ) . '</th>';
		}
		echo '</tr></thead><tbody>';
	}

	/**
	 * @param array<int, string|int|float> $texts
	 * @param string                       $html  Last cell, already escaped.
	 */
	private function row( array $texts, string $html ): void {
		echo '<tr>';
		foreach ( $texts as $text ) {
			echo '<td>' . esc_html( (string) $text ) . '</td>';
		}
		echo '<td>' . wp_kses_post( $html ) . '</td></tr>';
	}
}
