<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** What other plugins know about pre-orders. The usual delivery time would be wrong for them. */
final class PreOrders {
	/** When a pre-order is available, 0 where no date is known, or null for what is no pre-order. */
	public static function date( \WC_Product $product ): ?int {
		$date = null;
		if ( class_exists( 'YITH_Pre_Order_Utils' ) && is_callable( array( 'YITH_Pre_Order_Utils', 'is_pre_order_active' ) )
			&& \YITH_Pre_Order_Utils::is_pre_order_active( $product ) ) {
			$date = is_callable( array( 'YITH_Pre_Order_Utils', 'calculate_availability_date_timestamp' ) )
				? (int) \YITH_Pre_Order_Utils::calculate_availability_date_timestamp( $product )
				: 0;
		}
		/**
		 * Date from which a pre-order is available, for other pre-order plugins.
		 *
		 * @param int|null    $date    Unix time, 0 where no date is known, null for what is no pre-order.
		 * @param \WC_Product $product The product or edition.
		 */
		$date = apply_filters( 'linguacart_preorder_date', $date, $product );
		return null === $date ? null : max( 0, (int) $date );
	}

	/** The text in place of the delivery time, in the language the code runs in. */
	public static function text( int $date, bool $default_language ): string {
		if ( $date <= 0 ) {
			return '';
		}
		/* translators: PHP date format. The default language uses the format of the WordPress settings. */
		$format = $default_language ? (string) get_option( 'date_format' ) : __( 'F j, Y', 'linguacart-for-woocommerce' );
		/* translators: %s: date */
		return sprintf( __( 'Pre-order, available from %s', 'linguacart-for-woocommerce' ), wp_date( $format, $date ) );
	}
}
