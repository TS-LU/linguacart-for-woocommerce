// Wished languages and the sales report. Works on its own book and orders and removes them again.
import { readFileSync } from 'node:fs';
import { base, prefixes, wp, php, shell, check, done, launch, signIn, get, englishAdmin, parseCsv } from './lib.mjs';
import { devices, shot } from './editions-lib.mjs';

const restoreLocale = englishAdmin();
const pageMessages = [ ...new Set( [ 'ReportPage', 'Wishes' ].flatMap( ( name ) =>
	[ ...readFileSync( new URL( `../../src/${ name }.php`, import.meta.url ), 'utf8' ).matchAll( /(?:__|esc_html__|esc_attr__|_x|esc_html_x|esc_attr_x)\(\s*'((?:\\.|[^'\\])*)'\s*,\s*(?:'((?:\\.|[^'\\])*)'\s*,\s*)?'linguacart-for-woocommerce'/g ) ].map( ( [ , text, context ] ) => ( context ? `${ context }\x04${ text }` : text ).replaceAll( "\\'", "'" ) )
) ) ];
const packs = JSON.parse( php( `$out = array(); foreach ( glob( '/plugin/languages/*.l10n.php' ) as $file ) {
	$pack = require $file; $out[ $pack['language'] ] = $pack['messages'];
} echo wp_json_encode( $out );` ) );
for ( const [ locale, messages ] of Object.entries( packs ) ) {
	const missing = pageMessages.filter( ( text ) => ! messages[ text ] );
	check( `${ locale }: all report, CSV and wish messages are translated`, missing.length === 0, missing.join( '\n' ) );
}
const before = php( `echo base64_encode( wp_json_encode( get_option( 'linguacart_language_wishes', null ) ) );` ).trim();
const savedWishes = php( `global $wpdb; echo base64_encode( wp_json_encode( $wpdb->get_results( $wpdb->prepare( \"SELECT option_name, option_value, autoload FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s\", $wpdb->esc_like( 'linguacart_wish_' ) . '%', $wpdb->esc_like( 'linguacart_wishes_hour_' ) . '%' ), ARRAY_A ) ) );` ).trim();
const extraOrders = [];
let termNames = '';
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
			wc_create_refund( array( 'order_id' => $order->get_id(), 'amount' => '10', 'line_items' => array( $items[ 'de' ] => array( 'qty' => 1, 'refund_total' => 10 ) ) ) );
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
	const download = async () => {
		const url = await page.locator( '#linguacart-report-csv' ).getAttribute( 'href' );
		const response = await context.request.get( url );
		const text = await response.text();
		check( 'CSV is a UTF-8 download', response.status() === 200 && response.headers()['content-type'].includes( 'text/csv' ) && response.headers()['content-disposition'].includes( '.csv' ) && text.startsWith( '\uFEFF' ) );
		return { url, text, rows: parseCsv( text ) };
	};
	const salesCsv = await download();
	check( 'sales CSV keeps the selected days', new URL( salesCsv.url ).searchParams.get( 'from' ) === '2020-03-01' && new URL( salesCsv.url ).searchParams.get( 'to' ) === '2020-03-31' );
	const by = ( csv, group ) => csv.rows.filter( ( row ) => row.Group === group );
	check( 'sales CSV has the same refunded quantities and amounts as the three tables',
		JSON.stringify( by( salesCsv, 'By book language' ).map( ( row ) => [ row[ 'Books sold' ], row[ 'Net sales' ] ] ) ) === JSON.stringify( [ [ '3', '26.00' ], [ '1', '10.00' ] ] )
		&& by( salesCsv, 'By edition' ).length === editions.length && by( salesCsv, 'By edition' ).every( ( row ) => row.Book === 'Wunschbuch' )
		&& by( salesCsv, 'By language of the shop' ).length === shop.length && by( salesCsv, 'By language of the shop' ).some( ( row ) => row[ 'Orders' ] === '1' && row[ 'Order totals' ] === '9.00' ), salesCsv.text );
	const checkTitles = async ( tab ) => {
		for ( const [ encoded, decoded ] of [ [ 'Tom&#8217;s Buch &#8211; Band 1 &#038; 2', 'Tom’s Buch – Band 1 & 2' ], [ 'Tom&apos;s Buch &#45; Band 1 &amp; 2', "Tom's Buch - Band 1 & 2" ] ] ) {
			php( `wp_update_post( array( 'ID' => ${ data.book }, 'post_title' => base64_decode( '${ Buffer.from( encoded ).toString( 'base64' ) }' ) ) );` );
			const csv = await download();
			const rows = tab === 'sales' ? by( csv, 'By edition' ) : csv.rows;
			check( `${ tab } CSV decodes apostrophes, dashes and ampersands: ${ encoded }`, rows.length > 0 && rows.every( ( row ) => row.Book === decoded ), csv.text );
		}
		php( `wp_update_post( array( 'ID' => ${ data.book }, 'post_title' => 'Wunschbuch' ) );` );
	};
	await checkTitles( 'sales' );
	const salesHeader = [ 'Group', 'Book', 'Edition', 'Language', 'Books sold', 'Orders', 'Currency', 'Net sales', 'Order totals' ];
	for ( const [ locale, messages ] of Object.entries( packs ) ) {
		php( `update_user_meta( 1, 'locale', '${ locale }' );` );
		await page.reload();
		const csv = await download();
		check( `${ locale }: every sales CSV heading is translated`, JSON.stringify( Object.keys( csv.rows[ 0 ] ) ) === JSON.stringify( salesHeader.map( ( text ) => messages[ text ] ) ), csv.text );
		check( `${ locale }: the report and its table headings use the admin language`, await page.locator( '.wrap > h1' ).innerText() === messages[ 'Book languages' ]
			&& JSON.stringify( await page.locator( '#linguacart-by-edition th' ).allTextContents() ) === JSON.stringify( [ 'Book', 'Edition', 'Books sold', 'Net sales' ].map( ( text ) => messages[ text ] ) ) );
	}
	php( `update_user_meta( 1, 'locale', 'en_US' );` );
	await page.reload();
	for ( const tab of [ 'sales', 'wishes' ] ) {
		const url = new URL( salesCsv.url );
		url.searchParams.set( 'tab', tab );
		for ( const nonce of [ '', 'wrong' ] ) {
			url.searchParams.set( '_wpnonce', nonce );
			check( `${ tab } CSV requires a valid nonce`, ( await context.request.get( url.href ) ).status() === 403 );
		}
	}
	// An account with exactly the page's capability can export; taking it away blocks the same nonce.
	const viewer = Number( php( `$id = wp_insert_user( array( 'user_login' => 'lc-report-viewer', 'user_pass' => 'report-local-only', 'role' => 'subscriber' ) ); ( new WP_User( $id ) )->add_cap( 'view_woocommerce_reports' ); echo $id;` ) );
	try {
		const limited = await browser.newContext();
		await limited.request.get( `${ base }/wp-login.php` );
		await limited.request.post( `${ base }/wp-login.php`, { form: { log: 'lc-report-viewer', pwd: 'report-local-only', testcookie: '1' } } );
		const nonce = await ( await limited.request.get( `${ base }/wp-admin/admin-ajax.php?action=linguacart_test_nonce&for=linguacart_export_report` ) ).text();
		for ( const tab of [ 'sales', 'wishes' ] ) {
			const url = new URL( salesCsv.url );
			url.searchParams.set( 'tab', tab ); url.searchParams.set( '_wpnonce', nonce );
			check( `${ tab } CSV allows the page capability alone`, ( await limited.request.get( url.href ) ).headers()['content-type'].includes( 'text/csv' ) );
		}
		php( `( new WP_User( ${ viewer } ) )->remove_cap( 'view_woocommerce_reports' );` );
		for ( const tab of [ 'sales', 'wishes' ] ) {
			const url = new URL( salesCsv.url );
			url.searchParams.set( 'tab', tab ); url.searchParams.set( '_wpnonce', nonce );
			check( `${ tab } CSV refuses a user without the page capability, with a valid nonce`, ( await limited.request.get( url.href ) ).status() === 403 );
			const anonymous = await get( url.pathname + url.search );
			check( `${ tab } CSV refuses visitors`, ! anonymous.html.startsWith( '\uFEFF' ) && ! anonymous.html.includes( 'csv-private@example.com' ) );
		}
		await limited.close();
	} finally {
		php( `require_once ABSPATH . 'wp-admin/includes/user.php'; wp_delete_user( ${ viewer } );` );
	}
	// Different currencies and signed amounts in another month, without merging their counts or totals.
	extraOrders.push( ...JSON.parse( php( `$book = wc_get_product( ${ data.book } ); $edition = wc_get_product( $book->get_children()[ 0 ] ); $ids = array();
		foreach ( array( 'EUR' => -5, 'USD' => 12 ) as $currency => $amount ) {
			$order = wc_create_order(); $order->add_product( $edition, 1, array( 'subtotal' => $amount, 'total' => $amount ) );
			$order->set_currency( $currency ); $order->set_total( $amount ); $order->set_status( 'completed' );
			$order->set_billing_first_name( 'CSV Private Name' ); $order->set_billing_email( 'csv-private@example.com' );
			$order->set_date_created( '2020-04-15 12:00:00' ); $order->save(); $ids[] = $order->get_id();
		} echo wp_json_encode( $ids );` ) ) );
	await page.goto( `${ report }&from=2020-04-01&to=2020-04-30` );
	const currencyCsv = await download();
	check( 'each currency has its own amounts and counts; negative amounts stay numeric', [ 'By book language', 'By edition', 'By language of the shop' ].every( ( group ) => {
		const rows = by( currencyCsv, group );
		const amount = group === 'By language of the shop' ? 'Order totals' : 'Net sales';
		const count = group === 'By language of the shop' ? 'Orders' : 'Books sold';
		return rows.length === 2 && rows.some( ( row ) => row.Currency === 'EUR' && row[ amount ] === '-5.00' && row[ count ] === '1' ) && rows.some( ( row ) => row.Currency === 'USD' && row[ amount ] === '12.00' && row[ count ] === '1' );
	} ), currencyCsv.text );
	check( 'sales CSV contains no customer details or order identifiers', ! /CSV Private Name|csv-private@example.com|billing|customer|order_id/i.test( currencyCsv.text ) );
	const formula = '&#61;SUM(1,2);&#64;book';
	termNames = php( `$names = array(); foreach ( array( ${ data.terms.de }, ${ data.terms.en } ) as $id ) { $names[$id] = get_term( $id )->name; wp_update_term( $id, 'pa_book-language', array( 'name' => 'Sprache &#038; Ausgabe-' . $id ) ); } echo base64_encode( wp_json_encode( $names ) );` ).trim();
	const decodedNames = await download();
	check( 'sales CSV also decodes language and edition names', by( decodedNames, 'By book language' ).every( ( row ) => row.Language.startsWith( 'Sprache & Ausgabe-' ) ) && by( decodedNames, 'By edition' ).every( ( row ) => row.Edition.startsWith( 'Sprache & Ausgabe-' ) ), decodedNames.text );
	php( `foreach ( array( ${ data.terms.de }, ${ data.terms.en } ) as $id ) { wp_update_term( $id, 'pa_book-language', array( 'name' => '&#43;language-' . $id ) ); }` );
	php( `wp_update_post( array( 'ID' => ${ data.book }, 'post_title' => '${ formula }' ) );` );
	await page.reload();
	const escaped = await download();
	check( 'sales CSV decodes before protecting language and edition text cells', by( escaped, 'By book language' ).every( ( row ) => row.Language.startsWith( "'+language-" ) ) && by( escaped, 'By edition' ).every( ( row ) => row.Edition.startsWith( "'+language-" ) ), escaped.text );
	php( `foreach ( json_decode( base64_decode( '${ termNames }' ), true ) as $id => $name ) { wp_update_term( $id, 'pa_book-language', array( 'name' => $name ) ); }` );
	termNames = '';
	check( 'sales CSV decodes before protecting book names including formulas after separators', by( escaped, 'By edition' ).every( ( row ) => row.Book === "'=SUM(1,2);'@book" ), escaped.text );
	php( `wp_update_post( array( 'ID' => ${ data.book }, 'post_title' => 'Wunschbuch' ) );` );

	await page.goto( `${ report }&from=2019-01-01&to=2019-01-31` );
	check( 'empty period also has an empty CSV', ( await download() ).rows.length === 0 );
	check( 'a time without sales says so', ( await page.locator( '.wrap' ).innerText() ).includes( 'No editions were sold' ) );
	await page.goto( `${ report }&tab=wishes` );
	const rows = await table( 'linguacart-wishes' );
	const wishesCsv = await download();
	check( 'wishes CSV has exactly the displayed names, counts and states', JSON.stringify( wishesCsv.rows.map( ( row ) => Object.values( row ) ) ) === JSON.stringify( rows.map( ( row ) => row.slice( 0, 4 ) ) ), wishesCsv.text );
	await checkTitles( 'wishes' );
	termNames = php( `$id = ${ data.terms.fr }; echo base64_encode( wp_json_encode( array( $id => get_term( $id )->name ) ) );` ).trim();
	for ( const [ encoded, decoded ] of [ [ 'Fran&#231;ais &#038; autre', 'Français & autre' ], [ '&#43;wish &#038; language', "'+wish & language" ] ] ) {
		php( `wp_update_term( ${ data.terms.fr }, 'pa_book-language', array( 'name' => '${ encoded }' ) );` );
		const csv = await download();
		check( `wishes CSV decodes language names before formula protection: ${ encoded }`, csv.rows[ 0 ].Language === decoded, csv.text );
	}
	php( `foreach ( json_decode( base64_decode( '${ termNames }' ), true ) as $id => $name ) { wp_update_term( $id, 'pa_book-language', array( 'name' => $name ) ); }` );
	termNames = '';
	for ( const [ locale, messages ] of Object.entries( packs ) ) {
		php( `update_user_meta( 1, 'locale', '${ locale }' );` );
		await page.reload();
		const csv = await download();
		check( `${ locale }: wish headings and states use the admin language`, JSON.stringify( Object.keys( csv.rows[ 0 ] ) ) === JSON.stringify( [ 'Book', 'Language', 'Wishes', 'State' ].map( ( text ) => messages[ text ] ) )
			&& csv.rows[ 0 ][ messages.State ] === messages[ 'book reports\x04Missing' ] && ( await table( 'linguacart-wishes' ) )[ 0 ][ 3 ] === messages[ 'book reports\x04Missing' ], csv.text );
	}
	php( `update_user_meta( 1, 'locale', 'en_US' );` );
	php( `wp_update_post( array( 'ID' => ${ data.book }, 'post_title' => '${ formula }' ) );` );
	await page.reload();
	check( 'wishes CSV decodes before applying the same formula protection', ( await download() ).rows[ 0 ].Book === "'=SUM(1,2);'@book" );
	php( `wp_update_post( array( 'ID' => ${ data.book }, 'post_title' => 'Wunschbuch' ) );` );
	await page.reload();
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
	if ( termNames ) { php( `foreach ( json_decode( base64_decode( '${ termNames }' ), true ) as $id => $name ) { wp_update_term( $id, 'pa_book-language', array( 'name' => $name ) ); }` ); }
	// The checks after this one count products and orders.
	php( `global $wpdb; $before = json_decode( base64_decode( '${ before }' ), true ); if ( null === $before ) { delete_option( 'linguacart_language_wishes' ); } else { update_option( 'linguacart_language_wishes', $before ); }
		$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE 'linguacart\\\\_wish\\\\_%'" );
		foreach ( array( ${ [ ...data.orders, ...extraOrders ] } ) as $id ) { wc_get_order( $id )->delete( true ); }
		$book = wc_get_product( ${ data.book } ); if ( $book ) { $book->delete( true ); }` );
	php( `global $wpdb; $wpdb->query( $wpdb->prepare( \"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s\", $wpdb->esc_like( 'linguacart_wish_' ) . '%', $wpdb->esc_like( 'linguacart_wishes_hour_' ) . '%' ) );
		foreach ( json_decode( base64_decode( '${ savedWishes }' ), true ) as $row ) { $wpdb->insert( $wpdb->options, $row ); wp_cache_delete( $row['option_name'], 'options' ); }` );
	await browser.close();
	restoreLocale();
}
done();
