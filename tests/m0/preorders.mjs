// Delivery time of printed pre-orders (YITH Pre-Order) and details of external products. Needs no browser.
import { base, prefixes, wp, php, shell, check, done, send, get } from './lib.mjs';
import { mails, clearMails, decode } from './editions-lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const books = JSON.parse( wp( 'eval-file', '/plugin/tests/m0/seed-printed.php' ) );
const usual = { de: '3–5 Werktage', en: '3–5 working days', fr: '3 à 5 jours', it: '3–5 Werktage' };
// 22 February of next year, at noon.
const year = new Date().getUTCFullYear() + 1;
const release = Date.UTC( year, 1, 22, 12 ) / 1000;
const dated = { de: `Vorbestellung, verfügbar ab 22. Februar ${ year }`, en: `Pre-order, available from February 22, ${ year }`, fr: `Précommande, disponible à partir du 22 février ${ year }`, it: `Preordine, disponibile dal 22 Febbraio ${ year }` };
const text = ( html ) => decode( html.replace( /<(style|script)[\s\S]*?<\/\1>/g, '' ).replace( /<[^>]+>/g, ' ' ) ).replace( /\s+/g, ' ' );
const tab = ( html ) => text( ( html.match( /<div class="linguacart-details">[\s\S]*?<\/table><\/div>/ ) || [ '' ] )[ 0 ] );
const api = ( lang ) => {
	let token = '';
	return async ( path, body ) => {
		const response = await send( `/wp-json/wc/store/v1${ path }?lang=${ lang }`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...( token ? { 'Cart-Token': token } : {} ) }, body: body && JSON.stringify( body ) } );
		token = response.headers.get( 'cart-token' ) || token;
		return response.json();
	};
};

php( `update_option( 'date_format', 'j. F Y' );
	update_option( 'linguacart_detail_delivery', '${ usual.de }' ); update_option( 'linguacart_detail_manufacturer', 'Testverlag' );
	foreach ( array( 'en' => '${ usual.en }', 'fr' => '${ usual.fr }' ) as $l => $t ) { LinguaCart\\ShopTexts::save( 'linguacart_detail_delivery', $l, $t ); }
	foreach ( array( ${ [ 'de', 'en', 'fr', 'it' ].map( ( l ) => books[ `${ l } printed` ] ) } ) as $id ) { $v = wc_get_product( $id ); $v->update_meta_data( '_ywpo_preorder', 'yes' ); $v->update_meta_data( '_ywpo_availability_date_mode', 'date' ); $v->update_meta_data( '_ywpo_for_sale_date', ${ release } ); $v->save(); }
	$p = new WC_Product_External(); $p->set_props( array( 'name' => 'Fremdbuch', 'slug' => 'fremdbuch', 'regular_price' => '9', 'product_url' => 'https://example.com/', 'global_unique_id' => '9791000000999' ) ); $p->save();` );
try {
	for ( const lang of Object.keys( prefixes ) ) {
		const page = tab( ( await get( `${ prefixes[ lang ] }/produkt/druckbuch/` ) ).html );
		check( `${ lang }: the tab gives the date of the pre-order, not the usual delivery time`, page.includes( dated[ lang ] ) && ! page.includes( usual[ lang ] ) && page.includes( 'Testverlag' ), page );
		const ask = api( lang );
		await ask( '/cart' );
		const cart = JSON.stringify( ( await ask( '/cart/add-item', { id: books[ `${ lang } printed` ], quantity: 1 } ) ).items?.[ 0 ].item_data );
		check( `${ lang }: so does the cart`, cart?.includes( dated[ lang ] ) && ! cart.includes( usual[ lang ] ), cart );
		clearMails();
		const address = { first_name: 'Test', last_name: 'Kunde', address_1: '1 rue du Test', postcode: '1111', city: 'Testville', country: 'LU', email: 'kunde@example.com' };
		const { email, ...shipTo } = address;
		const order = await ask( '/checkout', { billing_address: address, shipping_address: shipTo, payment_method: 'bacs' } );
		check( `${ lang }: and the order`, order.order_id > 0 && php( `foreach ( wc_get_order( ${ order.order_id } )->get_items() as $i ) { echo $i->get_meta( 'linguacart_delivery_time' ); }` ) === dated[ lang ], JSON.stringify( order ).slice( 0, 500 ) );
		// The emails of WooCommerce. YITH sends its own besides them.
		const sent = ( to ) => text( mails().find( ( m ) => [ m.to ].flat().join() === to && ! /Your pre-order is confirmed|New pre-order/.test( m.message ) )?.message || '' );
		check( `${ lang }: the customer reads the date in the own language`, sent( 'kunde@example.com' ).includes( dated[ lang ] ), sent( 'kunde@example.com' ).slice( 0, 800 ) );
		check( `${ lang }: the shop reads it in the default language`, sent( 'admin@example.com' ).includes( dated.de ), sent( 'admin@example.com' ).slice( 0, 800 ) );

		const foreign = tab( ( await get( `${ prefixes[ lang ] }/produkt/fremdbuch/` ) ).html );
		check( `${ lang }: an external product has its number, but no details of this shop`, foreign.includes( '9791000000999' ) && ! foreign.includes( usual[ lang ] ) && ! foreign.includes( 'Testverlag' ), foreign );
	}
	const told = ( change ) => php( `$v = wc_get_product( ${ books[ 'de printed' ] } ); ${ change } echo LinguaCart\\Plugin::$details->delivery( $v );` );
	check( 'without a date nothing is promised', told( `$v->update_meta_data( '_ywpo_availability_date_mode', 'no_date' ); $v->update_meta_data( '_ywpo_for_sale_date', '' ); $v->save();` ) === '' );
	check( 'no pre-order: the usual delivery time is back', told( `$v->update_meta_data( '_ywpo_preorder', 'no' ); $v->save();` ) === usual.de );
	check( 'another pre-order plugin can give the date', told( `add_filter( 'linguacart_preorder_date', fn() => ${ release } );` ) === dated.de );
} finally {
	php( `wc_get_product( get_page_by_path( 'fremdbuch', OBJECT, 'product' )->ID )->delete( true ); wc_get_product( ${ books.id } )->delete( true ); wc_get_product( ${ books.plain } )->delete( true ); delete_option( 'linguacart_detail_delivery' ); delete_option( 'linguacart_detail_manufacturer' );` );
}
const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
done();
