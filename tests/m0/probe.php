<?php
/**
 * Test helper: prints what WooCommerce thinks the current page is, the way shop rules for
 * payment and pre-orders would see it.
 */
add_action(
	'wp_footer',
	static function (): void {
		printf(
			"\n<!-- probe lang=%s cart=%d checkout=%d account=%d shop=%d product=%d -->\n",
			esc_html( function_exists( 'pll_current_language' ) ? (string) pll_current_language() : '' ),
			is_cart(),
			is_checkout(),
			is_account_page(),
			is_shop(),
			is_product()
		);
	},
	999
);

// The language switcher of Polylang, the way a theme or menu would ask for it.
add_action(
	'wp_footer',
	static function (): void {
		if ( function_exists( 'pll_the_languages' ) ) {
			echo '<ul id="probe-switcher">' . wp_kses_post( (string) pll_the_languages( array( 'echo' => 0, 'show_wrapper' => false ) ) ) . '</ul>';
		}
	},
	998
);

// Emails are kept for the checks instead of being sent.
add_filter(
	'pre_wp_mail',
	static function ( $sent, array $mail ) {
		$mail['locale'] = determine_locale();
		file_put_contents( '/tmp/mail.jsonl', wp_json_encode( $mail ) . "\n", FILE_APPEND | LOCK_EX );
		return true;
	},
	10,
	2
);

// Stands for an email that a cron job sends.
add_action(
	'linguacart_test_invoice',
	static function ( $order_id ): void {
		WC()->mailer()->emails['WC_Email_Customer_Invoice']->trigger( $order_id );
	}
);

// The ways a payment can reach the shop, for paths.mjs. Each one is a real request or run.
add_action(
	'linguacart_test_pay',
	static function ( $order_id ): void {
		wc_get_order( $order_id )->payment_complete();
	}
);
$linguacart_test_pay = static function (): void {
	foreach ( array_filter( array_map( 'absint', explode( ',', (string) ( $_GET['lc_pay'] ?? '' ) ) ) ) as $order_id ) { // phpcs:ignore
		do_action( 'linguacart_test_pay', $order_id );
	}
};
add_action( 'template_redirect', $linguacart_test_pay, 0 );
add_action( 'woocommerce_api_linguacart_test', $linguacart_test_pay );
foreach ( array( 'wc_ajax_linguacart_test', 'wp_ajax_linguacart_test', 'wp_ajax_nopriv_linguacart_test' ) as $hook ) {
	add_action(
		$hook,
		static function () use ( $linguacart_test_pay ): void {
			$linguacart_test_pay();
			wp_die( 'ok' );
		}
	);
}
add_action(
	'wp_ajax_linguacart_test_nonce',
	static function (): void {
		wp_die( esc_html( wp_create_nonce( (string) ( $_GET['for'] ?? '' ) ) ) ); // phpcs:ignore
	}
);
