<?php
/**
 * An email sent while another text is being built, and an email whose template throws. Afterwards
 * the language has to be the one from before. Called by paths.mjs.
 */
$order = static function ( string $language ): WC_Order {
	$order = wc_create_order();
	$order->set_billing_email( "nested-$language@example.com" );
	$order->update_meta_data( '_linguacart_language', $language );
	$order->save();
	return $order;
};
$fr    = $order( 'fr' );
$it    = $order( 'it' );
$de    = $order( 'de' );
$mails = WC()->mailer()->emails;
// A word of WooCommerce, a month of WordPress and the locale.
$state = static fn(): array => array( __( 'Subtotal:', 'woocommerce' ), date_i18n( 'F', 0 ), determine_locale(), LinguaCart\Language::forced(), is_locale_switched(), has_filter( 'plugin_locale', 'get_locale' ) );
$words = static fn(): array => array_slice( $state(), 0, 4 );
$out   = array();
$plain = $state();

// Inside linguacart_run_in_language().
foreach ( array( 'it' => $it, 'fr' => $fr, 'de' => $de ) as $language => $inner ) {
	list( $before, $after ) = linguacart_run_in_language(
		'fr',
		static function () use ( $words, $mails, $inner ): array {
			$before = $words();
			$mails['WC_Email_Customer_Invoice']->trigger( $inner->get_id() );
			return array( $before, $words() );
		}
	);
	$out[ "text after a $language email stays French" ] = array( 'janvier' === $before[1] && $before === $after, array( $before, $after ) );
	$out[ "all is as before after that ($language)" ]   = array( $state() === $plain, array( $plain, $state() ) );
}

// Inside another email.
foreach ( array( 'it' => $it, 'fr' => $fr, 'de' => $de ) as $language => $inner ) {
	$seen = array();
	$hook = static function () use ( &$seen, &$hook, $words, $mails, $inner ): void {
		remove_action( 'woocommerce_email_before_order_table', $hook );
		$seen[] = $words();
		$mails['WC_Email_Customer_Note']->trigger( array( 'order_id' => $inner->get_id(), 'customer_note' => 'x' ) );
		$seen[] = $words();
	};
	add_action( 'woocommerce_email_before_order_table', $hook );
	$mails['WC_Email_Customer_Invoice']->trigger( $fr->get_id() );
	$out[ "an email stays French after a $language email inside it" ] = array( 2 === count( $seen ) && 'janvier' === $seen[0][1] && $seen[0] === $seen[1], $seen );
	$out[ "all is as before after both ($language)" ]                 = array( $state() === $plain, array( $plain, $state() ) );
}

// A template that throws. WooCommerce catches it and goes on.
$level = ob_get_level();
$tidy  = static function () use ( $level ): void {
	// The template was being collected in a buffer.
	while ( ob_get_level() > $level ) {
		ob_end_clean();
	}
};
$throw = static function (): void {
	throw new Exception( 'test' );
};
set_error_handler( static fn() => true, E_USER_WARNING );
add_action( 'woocommerce_email_before_order_table', $throw );
foreach ( array( 'fr' => $fr, 'de' => $de ) as $language => $broken ) {
	$broken->update_status( 'processing' );
	$tidy();
	$out[ "all is as before after a broken $language email" ] = array( $state() === $plain, array( $plain, $state() ) );
}
// The same inside a French text, whose language has to survive.
$again = $order( 'it' );
list( $before, $after ) = linguacart_run_in_language(
	'fr',
	static function () use ( $words, $again, $tidy ): array {
		$before = $words();
		$again->update_status( 'processing' );
		$tidy();
		return array( $before, $words() );
	}
);
$out['a broken email leaves the text around it French'] = array( 'janvier' === $before[1] && $before === $after, array( $before, $after ) );
// Not caught by WooCommerce but by the queue that runs the job.
$job = $order( 'fr' );
$id  = as_enqueue_async_action( 'linguacart_test_invoice', array( $job->get_id() ) );
ActionScheduler::runner()->process_action( $id );
$tidy();
$out['all is as before after a job with a broken email'] = array( $state() === $plain, array( $plain, $state() ) );
remove_action( 'woocommerce_email_before_order_table', $throw );
restore_error_handler();

echo wp_json_encode( $out );
