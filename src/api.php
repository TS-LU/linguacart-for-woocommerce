<?php
/**
 * Functions for other plugins and themes. They exist only while a language plugin is active.
 */

defined( 'ABSPATH' ) || exit;

/** Language an order was placed in, the default language where none was stored. */
function linguacart_order_language( WC_Abstract_Order $order ): string {
	return LinguaCart\Plugin::$emails->order_language( $order );
}

/**
 * Runs the callback in a language: locale, product and term texts, shop texts and links.
 * For emails, cron jobs and documents that belong to an order.
 */
function linguacart_run_in_language( string $language, callable $callback ) {
	return LinguaCart\Language::run( LinguaCart\Plugin::$provider, $language, $callback );
}

/** Translation of a shop text registered with the linguacart_shop_texts filter. */
function linguacart_text( string $key, string $original ): string {
	return LinguaCart\Plugin::$texts->get( $key, $original );
}
