<?php
/**
 * Names stored on an order that were not, or not only, written by the order's language. Run by
 * emails.mjs:
 *
 *   wp eval-file send-names.php
 */

$texts = (array) get_option( 'linguacart_texts', array() );

$zone = new WC_Shipping_Zone();
$zone->set_zone_name( 'Mailheft' );
$zone->save();
$instance = $zone->add_shipping_method( 'flat_rate' );
delete_option( "woocommerce_flat_rate_{$instance}_settings" );

$texts[ "shipping:flat_rate:$instance:title" ] = array( 'fr' => 'Forfait maison' );
$texts['gateway:bacs:title']                   = array(
	'en' => 'Wire to the shop',
	'fr' => 'Virement à la boutique',
);
update_option( 'linguacart_texts', $texts );

$product = new WC_Product_Simple();
$product->set_props( array( 'name' => 'Namensheft', 'regular_price' => '10' ) );
$product->save();

$order = wc_create_order();
$order->add_product( $product, 1 );
$line = current( $order->get_items() );
$line->set_name( 'Namensheft mit Widmung' );
$line->save();
$shipping = new WC_Order_Item_Shipping();
$shipping->set_props( array( 'method_title' => 'Forfait maison', 'method_id' => 'flat_rate', 'instance_id' => $instance, 'total' => '5' ) );
$order->add_item( $shipping );
$order->set_billing_email( 'names@example.com' );
$order->set_payment_method( 'bacs' );
// Paid on an English page, ordered in French.
$order->set_payment_method_title( 'Wire to the shop' );
$order->update_meta_data( '_linguacart_language', 'fr' );
$order->calculate_totals();
$order->set_status( 'processing' );
$order->save();

$send = static function ( string $class ) use ( $order ): string {
	$email          = WC()->mailer()->get_emails()[ $class ];
	$email->enabled = 'yes';
	file_put_contents( '/tmp/mail.jsonl', '' );
	$email->trigger( $order->get_id() );
	$sent = json_decode( (string) strtok( file_get_contents( '/tmp/mail.jsonl' ), "\n" ), true );
	return (string) ( $sent['message'] ?? '' );
};

// The status change above has sent it once already.
add_filter( 'woocommerce_new_order_email_allows_resend', '__return_true' );
$customer = $send( 'WC_Email_Customer_Processing_Order' );
$shop     = $send( 'WC_Email_New_Order' );

switch_to_locale( 'de_DE' );
WC()->load_plugin_textdomain();
$default = WC_Shipping_Zones::get_shipping_method( $instance )->title;
restore_previous_locale();

echo wp_json_encode( array( 'customer' => $customer, 'shop' => $shop, 'shipping' => $default ) );
