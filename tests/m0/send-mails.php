<?php
/**
 * Test helper for emails.mjs: sends customer emails in one request and prints, for each, what was
 * sent next to what was expected.
 *
 *   wp eval-file send-mails.php setup
 *   wp eval-file send-mails.php default|custom kind:language …
 */

$languages = array(
	'de' => 'de_DE',
	'en' => 'en_US',
	'fr' => 'fr_FR',
	'it' => 'it_IT',
);
$mode      = array_shift( $args );
$mailer    = WC()->mailer();
$customers = array();
foreach ( $mailer->get_emails() as $class => $email ) {
	if ( $email->is_customer_email() && str_starts_with( $class, 'WC_' ) ) {
		$customers[ $email->id ] = $email;
	}
}

// Saved settings of the default language, translations for English and French, none for Italian.
$own = static function ( string $language, string $id, string $field ): string {
	return "Own $id $field " . ( 'it' === $language ? 'de' : $language ) . ( 'additional_content' === $field ? '' : ' {order_number}' );
};

if ( 'setup' === $mode ) {
	$data = array();
	foreach ( $languages as $language => $locale ) {
		$product = new WC_Product_Simple();
		$product->set_props( array( 'name' => "Mailheft $language", 'regular_price' => '10' ) );
		$product->save();
		$order = wc_create_order();
		$order->add_product( $product, 3 );
		$order->set_billing_email( "mail-$language@example.com" );
		$order->set_billing_first_name( 'Test' );
		$order->set_billing_last_name( 'Kunde' );
		$order->set_payment_method( 'bacs' );
		$order->update_meta_data( '_linguacart_language', $language );
		$order->calculate_totals();
		$order->set_status( 'processing' );
		$order->save();
		$user = username_exists( "mail$language" );
		$user = $user ? $user : wp_create_user( "mail$language", wp_generate_password(), "user-$language@example.com" );
		update_user_meta( $user, '_linguacart_language', $language );
		$data[ $language ] = array(
			'order'   => $order->get_id(),
			'user'    => $user,
			'product' => $product->get_name(),
		);
	}
	update_option( 'linguacart_test_mails', $data );
	echo wp_json_encode( array_keys( $customers ) );
	return;
}

// The fields of each email that hold a text.
$fields = static fn( WC_Email $email ) => preg_grep( '/^(subject|heading)(_[a-z]+)?$|^additional_content$/', array_keys( $email->get_form_fields() ) );

$texts = (array) get_option( 'linguacart_texts', array() );
foreach ( $customers as $id => $email ) {
	$settings = array( 'enabled' => 'yes' );
	foreach ( $fields( $email ) as $field ) {
		unset( $texts[ "email:$id:$field" ] );
		if ( 'custom' === $mode ) {
			$settings[ $field ]              = $own( 'de', $id, $field );
			$texts[ "email:$id:$field" ]     = array(
				'en' => $own( 'en', $id, $field ),
				'fr' => $own( 'fr', $id, $field ),
			);
		}
	}
	update_option( $email->get_option_key(), $settings );
	$email->init_settings();
	$email->enabled = 'yes';
}
update_option( 'linguacart_texts', $texts );

$data    = get_option( 'linguacart_test_mails' );
$results = array();
foreach ( $args as $token ) {
	list( $kind, $language ) = explode( ':', $token );
	$order                   = wc_get_order( $data[ $language ]['order'] );
	$user                    = get_userdata( $data[ $language ]['user'] );
	$id                      = preg_replace( '/_(full|partial|paid|unpaid)$/', '', $kind );
	$email                   = $customers[ $id ];
	$status                  = 'invoice_unpaid' === substr( $kind, -14 ) ? 'pending' : 'processing';
	if ( $order->get_status() !== $status ) {
		// Without the emails of the status change.
		remove_all_actions( 'woocommerce_order_status_processing_to_pending_notification' );
		remove_all_actions( 'woocommerce_order_status_pending_to_processing_notification' );
		$order->set_status( $status );
		$order->save();
	}
	$refund = null;
	if ( str_contains( $kind, 'refunded' ) ) {
		$refund = wc_create_refund(
			array(
				'order_id' => $order->get_id(),
				'amount'   => '1',
				'reason'   => 'test',
			)
		);
		// wc_create_refund() sends the partial refund email itself.
		file_put_contents( '/tmp/mail.jsonl', '' );
	}
	file_put_contents( '/tmp/mail.jsonl', '' );
	switch ( $kind ) {
		case 'customer_note':
			$email->trigger(
				array(
					'order_id'      => $order->get_id(),
					'customer_note' => 'Test note',
				)
			);
			break;
		case 'customer_refunded_order_full':
			$email->trigger( $order->get_id(), false, $refund->get_id() );
			break;
		case 'customer_refunded_order_partial':
			$email->trigger( $order->get_id(), true, $refund->get_id() );
			break;
		case 'customer_new_account':
			$email->trigger( $user->ID, '', true );
			break;
		case 'customer_reset_password':
			$email->trigger( $user->user_login, 'testkey' );
			break;
		case 'customer_verify_email':
			$email->trigger( $user->ID, home_url( '/verify/' ) );
			break;
		case 'customer_pos_completed_order':
			$email->trigger( $order->get_id(), $id );
			break;
		case 'customer_pos_refunded_order':
			$email->trigger( $order->get_id(), $id, $refund->get_id() );
			break;
		default:
			$email->trigger( $order->get_id() );
	}
	$sent = json_decode( (string) strtok( file_get_contents( '/tmp/mail.jsonl' ), "\n" ), true );

	// What WooCommerce itself would write in this language.
	$switched = switch_to_locale( $languages[ $language ] );
	WC()->load_plugin_textdomain();
	if ( isset( $email->placeholders['{order_date}'] ) ) {
		$email->placeholders['{order_date}'] = wc_format_datetime( $order->get_date_created() );
	}
	$suffix   = preg_match( '/_(full|partial)$/', $kind, $match ) ? "_{$match[1]}" : ( str_ends_with( $kind, '_paid' ) ? '_paid' : '' );
	// The POS email has one kind only here: the order keeps most of its amount, so the refund is partial.
	$suffix   = 'customer_pos_refunded_order' === $id ? '_partial' : $suffix;
	$expected = array();
	foreach ( array( 'subject', 'heading', 'additional_content' ) as $field ) {
		$name = 'additional_content' === $field ? $field : $field . $suffix;
		if ( 'custom' === $mode && in_array( $name, $fields( $email ), true ) ) {
			$value = $own( $language, $id, $name );
		} elseif ( 'additional_content' === $field ) {
			$value = $email->get_default_additional_content();
		} else {
			$method = "get_default_$field";
			$value  = $email->$method( in_array( $suffix, array( '_partial', '_paid' ), true ) );
		}
		$expected[ $field ] = wp_strip_all_tags( $email->format_string( $value ) );
	}
	if ( $switched ) {
		restore_previous_locale();
		WC()->load_plugin_textdomain();
	}
	$results[] = array(
		'kind'     => $kind,
		'language' => $language,
		'locale'   => $languages[ $language ],
		'product'  => $data[ $language ]['product'],
		'expected' => $expected,
		'subject'  => $sent['subject'] ?? null,
		'message'  => $sent['message'] ?? null,
		'left'     => determine_locale(),
	);
}
echo wp_json_encode( $results );
