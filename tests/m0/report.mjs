// Wished languages and the sales report. Works on its own book and orders and removes them again.
import { base, prefixes, wp, php, shell, check, done, launch, signIn } from './lib.mjs';
import { devices, shot } from './editions-lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const data = JSON.parse( php( `
	$attributes = array();
	foreach ( array( 'pa_book-language' => array( 'de', 'en' ), 'pa_format' => array( 'e-book' ) ) as $taxonomy => $values ) {
		$attribute = new WC_Product_Attribute();
		$attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) );
		$attribute->set_name( $taxonomy );
		$attribute->set_options( array_map( static fn( $value ) => get_term_by( 'slug', $value, $taxonomy )->term_id, $values ) );
		$attribute->set_visible( true );
		$attribute->set_variation( true );
		$attributes[] = $attribute;
	}
	$book = new WC_Product_Variable();
	$book->set_props( array( 'name' => 'Wunschbuch', 'slug' => 'wunschbuch' ) );
	$book->set_attributes( $attributes );
	$book->save();
	$editions = array();
	foreach ( array( 'de', 'en' ) as $language ) {
		$edition = new WC_Product_Variation();
		$edition->set_parent_id( $book->get_id() );
		$edition->set_attributes( array( 'pa_book-language' => $language, 'pa_format' => 'e-book' ) );
		$edition->set_regular_price( '10' );
		$edition->set_virtual( true );
		$edition->save();
		$editions[ $language ] = $edition;
	}
	// Two paid orders, one of them partly refunded, and one that is not paid. Far in the past, apart from other checks.
	$orders = array();
	foreach ( array( array( 'completed', 'fr', array( 'de' => 3, 'en' => 1 ) ), array( 'processing', 'de', array( 'de' => 1 ) ), array( 'pending', 'de', array( 'en' => 7 ) ) ) as list( $status, $shop, $lines ) ) {
		$order = wc_create_order();
		$items = array();
		foreach ( $lines as $language => $quantity ) {
			$items[ $language ] = $order->add_product( $editions[ $language ], $quantity );
		}
		$order->update_meta_data( '_linguacart_language', $shop );
		if ( 'processing' === $status ) {
			$shipping = new WC_Order_Item_Shipping();
			$shipping->set_total( '5' );
			$order->add_item( $shipping );
		}
		$order->set_date_created( '2020-03-15 12:00:00' );
		$order->calculate_totals( false );
		$order->set_status( $status );
		$order->save();
		if ( 'completed' === $status ) {
			wc_create_refund( array( 'order_id' => $order->get_id(), 'amount' => '10', 'line_items' => array( $items['de'] => array( 'qty' => 1, 'refund_total' => 10 ) ) ) );
		}
		// An amount alone, without order lines: 6 of 15, so every part of the order keeps three fifths.
		if ( 'processing' === $status ) {
			wc_create_refund( array( 'order_id' => $order->get_id(), 'amount' => '6' ) );
		}
		$orders[] = $order->get_id();
	}
	$terms = array();
	foreach ( array( 'de', 'en', 'fr', 'it' ) as $language ) {
		$terms[ $language ] = get_term_by( 'slug', $language, 'pa_book-language' )->term_id;
	}
	echo wp_json_encode( array( 'book' => $book->get_id(), 'terms' => $terms, 'orders' => $orders ) );` ) );

const wishes = () => JSON.parse( php( `global $wpdb; echo wp_json_encode( (object) wp_list_pluck( $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE 'linguacart\\\\_wish\\\\_%'" ), 'option_value', 'option_name' ) );` ) );
const key = ( lang ) => `linguacart_wish_${ data.book }_${ data.terms[ lang ] }`;
const browser = await launch();
const address = `${ base }${ prefixes.de }/produkt/wunschbuch/`;

try {
	wp( 'option', 'update', 'linguacart_language_wishes', 'no' );
	let context = await browser.newContext( { ...devices.phone, javaScriptEnabled: false } );
	let page = await context.newPage();
	await page.goto( address );
	check( 'switched off: no form', await page.locator( '.linguacart-wish' ).count() === 0 );
	wp( 'option', 'update', 'linguacart_language_wishes', 'yes' );

	await page.goto( address );
	const below = await page.evaluate( () => document.querySelector( 'form.cart' ).compareDocumentPosition( document.querySelector( '.linguacart-wish' ) ) === Node.DOCUMENT_POSITION_FOLLOWING );
	check( 'after the form that adds to the cart', below );
	await page.click( '.linguacart-wish summary' );
	const offered = await page.locator( '.linguacart-wish input[type=checkbox]' ).evaluateAll( ( inputs ) => inputs.map( ( o ) => o.value ).map( Number ).sort() );
	check( 'the languages the book lacks are offered', JSON.stringify( offered ) === JSON.stringify( [ data.terms.fr, data.terms.it ].sort() ), JSON.stringify( offered ) );
	const width = await page.evaluate( () => document.documentElement.scrollWidth );
	check( 'the form fits a phone', width <= 390, String( width ) );
	const choices = await page.locator( '.linguacart-wish label' ).evaluateAll( ( labels ) => labels.map( ( l ) => ( { height: l.getBoundingClientRect().height, flag: !! l.querySelector( 'img' ), name: l.innerText.trim() } ) ) );
	check( 'each language with its flag and name, large enough to tap', choices.every( ( row ) => row.height >= 44 && row.flag && row.name ), JSON.stringify( choices ) );
	await Promise.all( [ page.waitForURL( /linguacart_wished=none/ ), page.click( '.linguacart-wish button' ) ] );
	check( 'without a choice: a hint, the list open, nothing counted', await page.locator( '.linguacart-wish [role=alert]' ).isVisible() && await page.locator( '.linguacart-wish input[type=checkbox]' ).first().isVisible() && Object.keys( wishes() ).length === 0 );
	await page.goto( address );
	await page.click( '.linguacart-wish summary' );
	await page.check( `.linguacart-wish input[value="${ data.terms.fr }"]` );
	await shot( page, 'wish form' );
	await Promise.all( [ page.waitForURL( /linguacart_wished=1/ ), page.click( '.linguacart-wish button' ) ] );
	check( 'the answer has the focus, for screen readers', await page.evaluate( () => document.activeElement.id ) === 'linguacart-wish' );
	check( 'a wish is thanked for, without a script', ( await page.locator( '.linguacart-wish' ).innerText() ).includes( 'notiert' ) );
	await page.reload();
	check( 'and counted once, also after a reload', wishes()[ key( 'fr' ) ] === '1', JSON.stringify( wishes() ) );
	check( 'without a cookie', ( await context.cookies() ).length === 0, JSON.stringify( await context.cookies() ) );

	const post = ( form, headers = {} ) => context.request.post( address, { form: { linguacart_wish_book: String( data.book ), ...form }, headers, maxRedirects: 0 } );
	await post( { linguacart_wish_language: String( data.terms.fr ) } );
	check( 'a second wish raises the number', wishes()[ key( 'fr' ) ] === '2', JSON.stringify( wishes() ) );
	await post( { linguacart_wish_language: String( data.terms.de ) } );
	await post( { linguacart_wish_language: '999999' } );
	await post( { linguacart_wish_language: String( data.terms.it ), linguacart_wish_website: 'x' } );
	await post( { linguacart_wish_language: String( data.terms.it ) }, { 'Sec-Fetch-Site': 'cross-site' } );
	check( 'no count for a language the book has, an unknown one, a filled trap or another website', JSON.stringify( wishes() ) === JSON.stringify( { [ key( 'fr' ) ]: '2' } ), JSON.stringify( wishes() ) );
	const many = ( ...values ) => context.request.post( address, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: new URLSearchParams( [ [ 'linguacart_wish_book', String( data.book ) ], ...values.map( ( v ) => [ 'linguacart_wish_language[]', String( v ) ] ) ] ).toString(), maxRedirects: 0 } );
	const before = wishes();
	const both = ( await many( data.terms.fr, data.terms.it, data.terms.it, data.terms.de, 999999 ) ).headers().location || '';
	check( 'several at once: one each, doubles and unknown ones dropped', wishes()[ key( 'fr' ) ] === String( Number( before[ key( 'fr' ) ] ) + 1 ) && wishes()[ key( 'it' ) ] === '1' && Object.keys( wishes() ).length === 2, JSON.stringify( wishes() ) );
	await page.goto( both );
	const thanks = await page.locator( '.linguacart-wish' ).innerText();
	check( 'the answer names the wished languages', /: .+ und .+\./.test( thanks ), thanks );
	php( `global $wpdb; delete_option( '${ key( 'it' ) }' ); delete_option( '${ key( 'fr' ) }' ); add_option( '${ key( 'fr' ) }', '2', '', 'off' );` );
	const limit = '/var/www/html/wp-content/mu-plugins/linguacart-test-wishes.php';
	shell( [ 'sh', '-c', 'printf %s "$1" > "$2"', 'sh', `<?php add_filter( 'linguacart_wishes_per_hour', '__return_zero' );`, limit ] );
	try {
		const reply = await post( { linguacart_wish_language: String( data.terms.it ) } );
		check( 'over the limit of an hour: not counted, and said', ( reply.headers().location || '' ).includes( 'linguacart_wished=0' ) && ! wishes()[ key( 'it' ) ] );
	} finally {
		shell( [ 'rm', limit ] );
	}
	// The limit counts each language: with room for one, one of two is counted and the answer says so.
	php( `global $wpdb; $wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE 'linguacart\\_wishes\\_hour\\_%'" );` );
	shell( [ 'sh', '-c', 'printf %s "$1" > "$2"', 'sh', `<?php add_filter( 'linguacart_wishes_per_hour', static fn() => 1 );`, limit ] );
	try {
		const half = ( await many( data.terms.fr, data.terms.it ) ).headers().location || '';
		check( 'room for one of two: one counted, and said', half.includes( 'linguacart_wished=2' ) && Number( wishes()[ key( 'fr' ) ] ) + Number( wishes()[ key( 'it' ) ] || 0 ) === 3, `${ half } ${ JSON.stringify( wishes() ) }` );
	} finally {
		shell( [ 'rm', limit ] );
		php( `global $wpdb; delete_option( '${ key( 'it' ) }' ); delete_option( '${ key( 'fr' ) }' ); add_option( '${ key( 'fr' ) }', '2', '', 'off' );` );
	}
	// Many at the same moment must not pass the limit of an hour together.
	const hours = `global $wpdb; $wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE 'linguacart\\_wishes\\_hour\\_%'" );`;
	php( hours );
	shell( [ 'sh', '-c', 'printf %s "$1" > "$2"', 'sh', `<?php add_filter( 'linguacart_wishes_per_hour', static fn() => 5 );`, limit ] );
	try {
		await Promise.all( Array.from( { length: 20 }, () => post( { linguacart_wish_language: String( data.terms.it ) } ) ) );
		check( '20 wishes at once, 5 an hour: 5 are counted', wishes()[ key( 'it' ) ] === '5', JSON.stringify( wishes() ) );
	} finally {
		shell( [ 'rm', limit ] );
		php( `${ hours } delete_option( '${ key( 'it' ) }' );` );
	}
	await context.close();

	context = await browser.newContext( devices.pc );
	page = await context.newPage();
	await signIn( page );
	const report = `${ base }/wp-admin/admin.php?page=linguacart-languages`;
	await page.goto( `${ report }&from=2020-03-01&to=2020-03-31` );
	const table = async ( id ) => ( await page.locator( `#${ id } tbody tr` ).evaluateAll( ( rows ) => rows.map( ( row ) => [ ...row.cells ].map( ( cell ) => cell.innerText.trim().replace( /\s+/g, ' ' ) ) ) ) );
	const languages = await table( 'linguacart-by-language' );
	check( 'by book language: paid orders only, refunds of lines and of an amount alone taken off', languages.length === 2 && languages[ 0 ][ 1 ] === '3' && /^\D*26[.,]00/.test( languages[ 0 ][ 2 ] ) && languages[ 1 ][ 1 ] === '1' && /^\D*10[.,]00/.test( languages[ 1 ][ 2 ] ), JSON.stringify( languages ) );
	const editions = await table( 'linguacart-by-edition' );
	check( 'by edition: the book and its edition', editions.length === 2 && editions.every( ( row ) => row[ 0 ] === 'Wunschbuch' && row[ 1 ] ) , JSON.stringify( editions ) );
	const shop = await table( 'linguacart-by-shop' );
	check( 'by language of the shop: one order each, with what is left of it', shop.length === 2 && shop.every( ( row ) => row[ 1 ] === '1' ) && shop.some( ( row ) => /^\D*9[.,]00/.test( row[ 2 ] ) ), JSON.stringify( shop ) );
	await shot( page, 'report sales' );
	await page.goto( `${ report }&from=2019-01-01&to=2019-01-31` );
	check( 'a time without sales says so', ( await page.locator( '.wrap' ).innerText() ).includes( 'No editions were sold' ) );
	await page.goto( `${ report }&tab=wishes` );
	const rows = await table( 'linguacart-wishes' );
	check( 'the wishes with their number', rows.length === 1 && rows[ 0 ][ 0 ] === 'Wunschbuch' && rows[ 0 ][ 2 ] === '2' && rows[ 0 ][ 3 ] === 'Missing', JSON.stringify( rows ) );
	await shot( page, 'report wishes' );
	check( 'the delete link names book and language', ( await page.locator( '#linguacart-wishes a' ).getAttribute( 'aria-label' ) ).includes( 'Wunschbuch' ) );
	await page.click( '#linguacart-wishes a' );
	check( 'a line can be deleted', await page.locator( '#linguacart-wishes' ).count() === 0 && ! wishes()[ key( 'fr' ) ] );
	await context.close();

	php( `update_option( '${ key( 'fr' ) }', 3 ); wc_get_product( ${ data.book } )->delete( true );` );
	check( 'a book deleted for good takes its wishes along', ! wishes()[ key( 'fr' ) ], JSON.stringify( wishes() ) );

	const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
	check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
} finally {
	// The checks after this one count products and orders.
	php( `global $wpdb; delete_option( 'linguacart_language_wishes' );
		$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE 'linguacart\\\\_wish\\\\_%'" );
		foreach ( array( ${ data.orders } ) as $id ) { wc_get_order( $id )->delete( true ); }
		$book = wc_get_product( ${ data.book } ); if ( $book ) { $book->delete( true ); }` );
	await browser.close();
}
done();
