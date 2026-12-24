// What comes in past the forms of LinguaCart is cleaned, what a conversion has saved is protected,
// a book somebody still has to pay is not converted, and no cell of a file runs as a formula.
import { wp, php, seed, check, done, get } from './lib.mjs';

const { book, category } = seed();
const evil = '<script>window.bad=1</script><img src=x onerror="window.bad=1">';
const run = ( code ) => JSON.parse( php( `$out = array(); $evil = ${ JSON.stringify( evil ).replaceAll( '$', '\\$' ) }; ${ code } echo wp_json_encode( $out );` ) );
const clean = ( value ) => ! /<script|onerror/i.test( value );
const keys = [ 'title_en', 'short_en', 'long_en', 'title_fr', 'attribute_test_en', 'detail_safety', 'detail_safety_en' ].map( ( key ) => `_linguacart_${ key }` );
const list = `array( '${ keys.join( "', '" ) }' )`;
const before = run( `foreach ( ${ list } as $key ) { $out[ $key ] = get_post_meta( ${ book }, $key, true ); }` );

try {
	// The product API of WooCommerce, as somebody who may not post scripts.
	const api = run( `
		$user = get_user_by( 'login', 'rest-manager' ); $user = $user ? $user->ID : wp_insert_user( array( 'user_login' => 'rest-manager', 'user_pass' => wp_generate_password(), 'user_email' => 'rest-manager@example.com', 'role' => 'shop_manager' ) );
		wp_set_current_user( $user );
		$send = function ( $evil ) { $request = new WP_REST_Request( 'PUT', '/wc/v3/products/${ book }' ); $request->set_param( 'meta_data', array_map( fn( $key ) => array( 'key' => $key, 'value' => 'Fine ' . $evil ), ${ list } ) ); return rest_do_request( $request )->get_status(); };
		$out['status'] = array( $send( $evil ), $send( $evil . ' again' ) ); wp_cache_flush();
		foreach ( ${ list } as $key ) { $out['stored'][] = implode( '|', get_post_meta( ${ book }, $key ) ); }` );
	check( 'API: the texts are saved', api.status.join() === '200,200' && api.stored.every( ( value ) => value.startsWith( 'Fine' ) ), JSON.stringify( api ) );
	check( 'API: without scripts, when added and when changed', api.stored.every( clean ), api.stored.find( ( value ) => ! clean( value ) ) );
	const more = run( `
		add_post_meta( ${ book }, '_linguacart_title_zz', wp_slash( "It's \\\\ fine <b>x</b>" ) ); $out[] = get_post_meta( ${ book }, '_linguacart_title_zz', true );
		update_post_meta( ${ book }, '_LINGUACART_title_zz', $evil ); wp_cache_flush(); $out[] = get_post_meta( ${ book }, '_linguacart_title_zz', true );
		update_term_meta( ${ category }, '_linguacart_description_zz', '<em>ok</em>' . $evil ); $out[] = get_term_meta( ${ category }, '_linguacart_description_zz', true );
		delete_post_meta( ${ book }, '_linguacart_title_zz' ); delete_term_meta( ${ category }, '_linguacart_description_zz' );` );
	check( 'other ways to write: cleaned, quotes and backslashes stay', more[ 0 ] === "It's \\ fine x" && more.every( clean ) && more[ 2 ].startsWith( '<em>ok</em>' ), JSON.stringify( more ) );

	// What an older version or another plugin has left in the database.
	const old = run( `global $wpdb;
		foreach ( ${ list } as $key ) { $wpdb->delete( $wpdb->postmeta, array( 'post_id' => ${ book }, 'meta_key' => $key ) ); $wpdb->insert( $wpdb->postmeta, array( 'post_id' => ${ book }, 'meta_key' => $key, 'meta_value' => 'Fine ' . $evil ) ); }
		$wpdb->insert( $wpdb->termmeta, array( 'term_id' => ${ category }, 'meta_key' => '_linguacart_description_zz', 'meta_value' => $evil ) ); wp_cache_flush();
		foreach ( array( 'title', 'short', 'long', 'attribute_test', 'detail_safety' ) as $field ) { $out[] = LinguaCart\\Translations::post( ${ book }, $field, 'en' ); }
		$out[] = LinguaCart\\Details::stored( ${ book }, 'safety', '' ); $out[] = LinguaCart\\Translations::term( ${ category }, 'description', 'zz' );
		$wpdb->delete( $wpdb->termmeta, array( 'meta_key' => '_linguacart_description_zz' ) );` );
	check( 'texts already stored are cleaned when read', old.every( clean ), old.find( ( value ) => ! clean( value ) ) );
	const page = await get( '/en/produkt/testbuch/' );
	check( 'the product page shows the text and no script of it', page.status === 200 && page.html.includes( 'Fine' ) && ! page.html.includes( 'window.bad' ) );
} finally {
	php( `foreach ( json_decode( ${ JSON.stringify( JSON.stringify( before ) ).replaceAll( '$', '\\$' ) }, true ) as $key => $value ) { delete_post_meta( ${ book }, $key ); if ( '' !== $value ) { update_post_meta( ${ book }, $key, wp_slash( $value ) ); } }` );
}

// The saved state of a conversion.
const state = run( `global $wpdb; $key = '_linguacart_before_editions'; $forged = array( 'complete' => false, 'files' => array(), 'properties' => array( 'regular_price' => '0' ) );
	$request = new WP_REST_Request( 'PUT', '/wc/v3/products/${ book }' ); $request->set_param( 'meta_data', array( array( 'key' => $key, 'value' => $forged ) ) ); wp_set_current_user( 1 ); rest_do_request( $request );
	update_post_meta( ${ book }, $key, $forged ); add_post_meta( ${ book }, $key, $forged );
	$other = add_post_meta( ${ book }, '_test_other', 'x' ); update_metadata_by_mid( 'post', $other, $forged, $key ); wp_cache_flush();
	$out['forged'] = metadata_exists( 'post', ${ book }, $key ); delete_post_meta( ${ book }, '_test_other' );
	$wpdb->delete( $wpdb->postmeta, array( 'post_id' => ${ book }, 'meta_key' => $key ) ); wp_cache_flush();
	$book = new WC_Product_Simple(); $book->set_name( 'Hartbuch' ); $book->set_regular_price( '5' ); $id = $book->save();
	LinguaCart\\Conversion::convert( $id, array( LinguaCart\\Editions::taxonomy() => get_terms( array( 'taxonomy' => LinguaCart\\Editions::taxonomy(), 'hide_empty' => false ) )[0]->slug ) );
	$saved = get_post_meta( $id, $key, true ); $mid = (int) $wpdb->get_var( "SELECT meta_id FROM {$wpdb->postmeta} WHERE post_id = $id AND meta_key = '$key'" );
	update_post_meta( $id, $key, $forged ); update_post_meta( $id, strtoupper( $key ), $forged ); update_metadata_by_mid( 'post', $mid, $forged ); update_metadata_by_mid( 'post', $mid, 'x', '_test_other' ); delete_post_meta( $id, $key ); delete_metadata_by_mid( 'post', $mid ); wp_cache_flush();
	$alike = array( 'invisible space' => "_lingua\u{200B}cart_before_editions", 'soft hyphen' => "_linguacart\u{AD}_before_editions", 'control character' => "_linguacart_before\x01_editions", 'joiner at the end' => $key . "\u{2060}", 'wide letter' => "_\u{FF4C}inguacart_before_editions", 'combining accent' => "_linguacart_be\u{301}fore_editions" );
	foreach ( $alike as $name => $other_key ) {
		$out['alike'][ $name ] = array( update_post_meta( $id, $other_key, $forged ), add_post_meta( $id, $other_key, $forged ), update_metadata_by_mid( 'post', $mid, $forged, $other_key ), delete_post_meta( $id, $other_key ) ); wp_cache_flush();
		$out['alike'][ $name ][] = get_post_meta( $id, $key, true ) !== $saved;
	}
	$out['foreign'] = (bool) add_post_meta( $id, "_test_\u{200B}\u{E9}\u{4E66}", 'x' );
	$out['kept'] = is_array( $saved ) && get_post_meta( $id, $key, true ) === $saved;
	if ( ! $out['kept'] ) { $wpdb->delete( $wpdb->postmeta, array( 'post_id' => $id, 'meta_key' => $key ) ); }
	wp_cache_flush(); wc_get_product( $id )->delete( true );
	$out['left'] = (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->postmeta} WHERE post_id = $id" );` );
check( 'only a conversion writes its saved state', ! state.forged );
check( 'and nothing else changes or removes it', state.kept );
check( 'nor under a key that the database takes for the same one', Object.values( state.alike ).every( ( tries ) => ! tries.some( Boolean ) ), JSON.stringify( state.alike ) );
check( 'other keys with special characters can still be saved', state.foreign );
check( 'it goes with its product', state.left === 0, String( state.left ) );

// Orders that are not paid, or paid without the files.
const orders = run( `$terms = array( LinguaCart\\Editions::taxonomy() => get_terms( array( 'taxonomy' => LinguaCart\\Editions::taxonomy(), 'hide_empty' => false ) )[0]->slug );
	wp_mkdir_p( wp_upload_dir()['basedir'] . '/woocommerce_uploads' ); file_put_contents( wp_upload_dir()['basedir'] . '/woocommerce_uploads/hartbuch.pdf', 'x' );
	foreach ( array( 'pending', 'on-hold', 'failed', 'cancelled', 'processing', 'refunded', 'completed' ) as $status ) {
		$download = new WC_Product_Download(); $download->set_id( 'a' ); $download->set_name( 'a' ); $download->set_file( wp_upload_dir()['baseurl'] . '/woocommerce_uploads/hartbuch.pdf' );
		$book = new WC_Product_Simple(); $book->set_name( 'Zahlbuch' ); $book->set_regular_price( '5' ); $book->set_virtual( true ); $book->set_downloadable( true ); $book->set_downloads( array( $download ) ); $id = $book->save();
		$order = wc_create_order(); $order->add_product( wc_get_product( $id ) ); $order->set_billing_email( 'kunde@example.com' ); $order->calculate_totals();
		update_option( 'woocommerce_downloads_grant_access_after_payment', 'no' ); $order->set_status( $status ); $order->save(); update_option( 'woocommerce_downloads_grant_access_after_payment', 'yes' );
		$out[ $status ] = LinguaCart\\Conversion::obstacle( $id, $terms );
		if ( 'pending' === $status ) { try { LinguaCart\\Conversion::convert( $id, $terms ); } catch ( RuntimeException $e ) { $out['refused'] = $e->getMessage(); } $order->payment_complete(); $out['files'] = count( wc_get_order( $order->get_id() )->get_downloadable_items() ); }
		$order->delete( true ); foreach ( LinguaCart\\Conversion::editions( $id ) as $edition ) { wp_delete_post( $edition, true ); } wp_delete_post( $id, true );
	}` );
check( 'a book in an unpaid order is not converted, the dry run says so', [ 'pending', 'on-hold', 'failed', 'cancelled' ].every( ( status ) => orders[ status ].includes( 'not paid' ) ) && [ 'failed', 'cancelled' ].every( ( status ) => orders[ status ].includes( 'Try again after' ) ) && ( orders.refused || '' ).includes( 'not paid' ), JSON.stringify( orders ) );
check( 'paid afterwards, the customer gets the file', orders.files === 1, String( orders.files ) );
check( 'nor one that is paid, but whose files are not released yet', orders.processing.includes( 'files' ), orders.processing );
check( 'a refunded order is no obstacle', orders.refused !== undefined && orders.refunded === '', orders.refunded );

// Orders given up long ago, and books without a file.
const old = run( `$terms = array( LinguaCart\\Editions::taxonomy() => get_terms( array( 'taxonomy' => LinguaCart\\Editions::taxonomy(), 'hide_empty' => false ) )[0]->slug );
	foreach ( array( 'file' => true, 'printed' => false ) as $kind => $file ) {
		foreach ( array( 'pending', 'on-hold', 'failed', 'cancelled' ) as $status ) {
			$book = new WC_Product_Simple(); $book->set_name( 'Altbestellt' ); $book->set_regular_price( '5' );
			if ( $file ) { $download = new WC_Product_Download(); $download->set_id( 'a' ); $download->set_name( 'a' ); $download->set_file( wp_upload_dir()['baseurl'] . '/woocommerce_uploads/hartbuch.pdf' ); $book->set_downloadable( true ); $book->set_downloads( array( $download ) ); }
			$id = $book->save();
			$order = wc_create_order(); $order->add_product( wc_get_product( $id ) ); $order->calculate_totals(); $order->set_status( $status ); $order->save();
			$row = array( 'recent' => LinguaCart\\Conversion::obstacle( $id, $terms ), 'recent allowed' => LinguaCart\\Conversion::obstacle( $id, $terms, true ) );
			$order->set_date_modified( time() - 31 * DAY_IN_SECONDS ); $order->save(); $order = wc_get_order( $order->get_id() );
			$row['old'] = LinguaCart\\Conversion::obstacle( $id, $terms ); $row['old allowed'] = LinguaCart\\Conversion::obstacle( $id, $terms, true );
			$row['named'] = LinguaCart\\Conversion::old_orders( $id ) === array( $order->get_id() );
			$row['payable'] = $order->needs_payment();
			if ( '' === $row['old allowed'] ) {
				$edition = LinguaCart\\Conversion::convert( $id, $terms, true ); $row['payable after'] = wc_get_order( $order->get_id() )->needs_payment();
				$new = wc_create_order(); $new->add_product( wc_get_product( $edition ) ); $new->calculate_totals(); $new->set_status( 'pending' ); $new->save(); $row['new payable'] = $new->needs_payment(); $new->delete( true );
				LinguaCart\\Conversion::restore( $id ); $row['payable restored'] = wc_get_order( $order->get_id() )->needs_payment();
			}
			$order->delete( true ); wp_delete_post( $id, true );
			$out[ $kind ][ $status ] = $row;
		}
	}` );
const { file: withFile, printed } = old;
check( 'an order that waits for its payment always blocks, however old', [ withFile, printed ].every( ( kind ) => [ 'pending', 'on-hold' ].every( ( status ) => [ 'recent', 'recent allowed', 'old', 'old allowed' ].every( ( when ) => kind[ status ][ when ].includes( 'not paid' ) ) ) ), JSON.stringify( old ) );
check( 'with a file: failed and cancelled orders block for 30 days, then until they are allowed', [ 'failed', 'cancelled' ].every( ( status ) => { const row = withFile[ status ]; return row.recent.includes( 'Try again after' ) && row[ 'recent allowed' ] === row.recent && row.old.includes( '--old-orders' ) && row[ 'old allowed' ] === '' && row.named; } ), JSON.stringify( withFile ) );
check( 'nobody can pay for them after the conversion, but again after the way back', withFile.failed.payable && ! withFile.failed[ 'payable after' ] && withFile.failed[ 'payable restored' ] && ! withFile.cancelled[ 'payable after' ], JSON.stringify( withFile ) );
check( 'orders of an edition can be paid', [ withFile, printed ].every( ( kind ) => kind.failed[ 'new payable' ] && kind.cancelled[ 'new payable' ] ), JSON.stringify( old ) );
check( 'without a file, failed and cancelled orders are no obstacle', [ 'failed', 'cancelled' ].every( ( status ) => printed[ status ].recent === '' && printed[ status ].old === '' && ! printed[ status ].named ) && printed.failed[ 'payable after' ], JSON.stringify( printed ) );

// WooCommerce takes an order that needs no payment for a paid one. A refused order must not end there.
const unpaid = run( `$terms = array( LinguaCart\\Editions::taxonomy() => get_terms( array( 'taxonomy' => LinguaCart\\Editions::taxonomy(), 'hide_empty' => false ) )[0]->slug );
	$download = new WC_Product_Download(); $download->set_id( 'a' ); $download->set_name( 'a' ); $download->set_file( wp_upload_dir()['baseurl'] . '/woocommerce_uploads/hartbuch.pdf' );
	$book = new WC_Product_Simple(); $book->set_name( 'Mischbuch' ); $book->set_regular_price( '5' ); $book->set_virtual( true ); $book->set_downloadable( true ); $book->set_downloads( array( $download ) ); $id = $book->save();
	$other = new WC_Product_Simple(); $other->set_name( 'Beilage' ); $other->set_regular_price( '7' ); $other->set_virtual( true ); $other->save();
	$make = function ( $status ) use ( $id, $other ) { $order = wc_create_order(); $order->add_product( wc_get_product( $id ) ); $order->add_product( $other ); $order->set_address( array( 'first_name' => 'Test', 'last_name' => 'Kunde', 'address_1' => '1 rue du Test', 'postcode' => '1111', 'city' => 'Testville', 'country' => 'LU', 'email' => 'kunde@example.com' ), 'billing' ); $order->calculate_totals(); $order->set_status( $status ); $order->save(); return $order; };
	$pay = function ( $order ) { $address = $order->get_address( 'billing' ); $request = new WP_REST_Request( 'POST', '/wc/store/v1/checkout/' . $order->get_id() ); $request->set_header( 'Nonce', wp_create_nonce( 'wc_store_api' ) );
		$request->set_body_params( array( 'key' => $order->get_order_key(), 'billing_email' => 'kunde@example.com', 'billing_address' => $address, 'shipping_address' => array_diff_key( $address, array( 'email' => 1 ) ), 'payment_method' => 'bacs' ) ); $answer = rest_do_request( $request ); return array( $answer->get_status(), wc_get_order( $order->get_id() )->get_status(), $answer->get_data()['code'] ?? '' ); };
	wp_set_current_user( 0 ); wc_load_cart();
	$old = $make( 'failed' ); $control = $make( 'failed' ); $out['before'] = $pay( $control ); $control->delete( true );
	$old->set_date_modified( time() - 31 * DAY_IN_SECONDS ); $old->save();
	$begun = $make( 'failed' ); $begun->set_date_modified( time() - 31 * DAY_IN_SECONDS ); $begun->save();
	LinguaCart\\Conversion::convert( $id, $terms, true );
	$out['after'] = $pay( $old );
	$late = $make( 'pending' ); $late->get_items();
	foreach ( array( 'woocommerce_checkout_order_processed' => array( $late->get_id(), array(), $late ), 'woocommerce_store_api_checkout_order_processed' => array( $late ) ) as $hook => $args ) { try { do_action( $hook, ...$args ); $out['refused'][] = false; } catch ( Exception $e ) { $out['refused'][] = true; } }
	// Hooks fired by another plugin with the ID only, or with nothing.
	foreach ( array( array( $late->get_id() ), array( 0 ), array() ) as $args ) { try { do_action( 'woocommerce_checkout_order_processed', ...$args ); $out['short'][] = 'passed'; } catch ( Throwable $e ) { $out['short'][] = get_class( $e ); } }
	$out['short'][] = apply_filters( 'woocommerce_order_needs_payment', true );
	// A conversion of another process that begins between the two questions.
	LinguaCart\\Conversion::restore( $id ); $begun = wc_get_order( $begun->get_id() ); $out['first'] = $begun->needs_payment();
	$GLOBALS['wpdb']->insert( $GLOBALS['wpdb']->postmeta, array( 'post_id' => $id, 'meta_key' => '_linguacart_before_editions', 'meta_value' => serialize( array( 'complete' => false, 'properties' => array( 'downloadable' => true ) ) ) ) ); wp_cache_flush();
	$out['second'] = $begun->needs_payment();
	$drop = fn() => $GLOBALS['wpdb']->delete( $GLOBALS['wpdb']->postmeta, array( 'post_id' => $id, 'meta_key' => '_linguacart_before_editions' ) );
	// A conversion of another process begins while a checkout runs. This process keeps what it has read before, so nothing is emptied here.
	$drop(); wp_cache_flush(); WC()->cart->empty_cart(); WC()->cart->add_to_cart( $id );
	$start = function () use ( $id ) { $GLOBALS['wpdb']->insert( $GLOBALS['wpdb']->postmeta, array( 'post_id' => $id, 'meta_key' => '_linguacart_before_editions', 'meta_value' => serialize( array( 'complete' => false, 'properties' => array( 'downloadable' => true ) ) ) ) ); };
	$during = $make( 'pending' ); $out['stale'][] = $during->needs_payment(); get_post_meta( $id, '_linguacart_before_editions', true ); $start(); $out['stale'][] = '' === get_post_meta( $id, '_linguacart_before_editions', true );
	try { do_action( 'woocommerce_checkout_order_processed', $during->get_id(), array(), $during ); $out['stale'][] = false; } catch ( Exception $e ) { $out['stale'][] = true; }
	$during->delete( true ); $drop(); wp_cache_flush();
	add_action( 'woocommerce_store_api_checkout_order_processed', $start, 0 );
	$address = $old->get_address( 'billing' ); $request = new WP_REST_Request( 'POST', '/wc/store/v1/checkout' ); $request->set_header( 'Nonce', wp_create_nonce( 'wc_store_api' ) );
	$request->set_body_params( array( 'billing_address' => $address, 'shipping_address' => array_diff_key( $address, array( 'email' => 1 ) ), 'payment_method' => 'bacs' ) ); $answer = rest_do_request( $request ); remove_action( 'woocommerce_store_api_checkout_order_processed', $start, 0 );
	$block = wc_get_orders( array( 'limit' => 1, 'orderby' => 'id', 'order' => 'DESC', 'status' => 'any' ) )[0];
	$out['block'] = array( $answer->get_status(), $answer->get_data()['code'] ?? '', $answer->get_data()['message'] ?? '', $block->get_status(), $block->get_id() > $begun->get_id() && null === $block->get_date_paid() );
	$drop(); wp_cache_flush(); if ( $block->get_id() > $begun->get_id() ) { $block->delete( true ); }
	foreach ( array( $old, $late, $begun ) as $order ) { $order->delete( true ); } wp_delete_post( $id, true ); $other->delete( true );` );
check( 'an old order can be paid through the Store API before the conversion', unpaid.before[ 0 ] === 200 && unpaid.before[ 1 ] === 'on-hold', JSON.stringify( unpaid ) );
check( 'afterwards it is refused and stays unpaid', unpaid.after[ 0 ] === 400 && unpaid.after[ 1 ] === 'failed', JSON.stringify( unpaid ) );
check( 'a checkout whose book is converted meanwhile stops, instead of being free', unpaid.refused.join() === 'true,true' && unpaid.first === true && unpaid.second === true, JSON.stringify( unpaid ) );

check( 'the classic checkout sees a conversion that began after the product was read', unpaid.stale.join() === 'true,true,true', JSON.stringify( unpaid.stale ) );
check( 'a hook fired with fewer arguments does no harm, and the ID is enough to stop', unpaid.short.join() === 'Exception,passed,passed,true', JSON.stringify( unpaid.short ) );
check( 'the checkout block answers with a conflict and a message, and the order stays unpaid', unpaid.block[ 0 ] === 409 && unpaid.block[ 1 ] === 'linguacart_book_changed' && unpaid.block[ 2 ].length > 20 && unpaid.block[ 3 ] === 'pending' && unpaid.block[ 4 ], JSON.stringify( unpaid.block ) );

// Files for spreadsheets, also where they are opened with another separator.
const samples = [ '=1+1', "'=1", "''-1", 'a;=1', 'a,+1', 'a\t@x', 'a\n=1', 'a\r\n-b\r\n\r\nc', 'a; "=1"', "a;'=1", 'a;  =1', '\t=1', '\r=1', ';;=1', 'plain, text; 5-6', 'Café "x"', "l'eau", 'a,\r\n=1' ];
const cells = run( `foreach ( json_decode( base64_decode( '${ Buffer.from( JSON.stringify( samples ) ).toString( 'base64' ) }' ) ) as $text ) { $cell = LinguaCart\\TranslationFile::escape( $text ); $out[] = array( $cell, LinguaCart\\TranslationFile::unescape( $cell ) ); }` );
const risky = cells.filter( ( [ cell ] ) => /(^|[;,\t\r\n])[ "]*[=+\-@]/.test( cell ) );
check( 'no part of a cell begins like a formula', ! risky.length, JSON.stringify( risky ) );
check( 'and the import gets every text back', cells.every( ( [ , back ], i ) => back === samples[ i ] ), JSON.stringify( cells.filter( ( [ , back ], i ) => back !== samples[ i ] ) ) );
const file = wp( 'linguacart', 'translations', 'export', '--separator=semicolon' ).replace( /^\ufeff/, '' );
check( 'every cell is quoted', /^("(?:[^"]|"")*"(;"(?:[^"]|"")*")*\r?\n)+$/.test( file ), file.slice( 0, 200 ) );
const log = php( `echo implode( "\\n", preg_grep( '/linguacart/i', file_exists( '/tmp/debug.log' ) ? file( '/tmp/debug.log' ) : array() ) );` );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
done();
