// The language of an email to a customer depends on the order alone: not on who or what sends it.
// Every way here is a real request or run, and its email is compared with the one WP-CLI sends.
import { base, prefixes, shell, wp, php, check, done, launch, send, signIn } from './lib.mjs';

const locales = { de: 'de_DE', en: 'en_US', fr: 'fr_FR', it: 'it_IT' };

// Order numbers that no style or price can contain.
php( `global $wpdb; $wpdb->query( "ALTER TABLE {$wpdb->posts} AUTO_INCREMENT = 7340001" );` );
// Invented data: a product, a translated payment name and one own text in French.
const product = Number( php( `
	$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Wegheft', 'regular_price' => '10' ) ); $p->save();
	$t = (array) get_option( 'linguacart_texts', array() );
	$t['gateway:bacs:title'] = array( 'fr' => 'Virement de la boutique', 'en' => 'Shop transfer' );
	$t['email:customer_processing_order:additional_content'] = array( 'fr' => 'Merci de la boutique' );
	update_option( 'linguacart_texts', $t );
	echo $p->get_id();` ) );
// Saved in the default language, and stored on every order below, as if it was paid on a German page.
const title = php( `echo WC()->payment_gateways()->payment_gateways()['bacs']->title;` );

const orders = ( languages ) => JSON.parse( php( `
	$ids = array();
	foreach ( ${ `array( '${ languages.join( "','" ) }' )` } as $language ) {
		$o = wc_create_order(); $o->add_product( wc_get_product( ${ product } ), 2 );
		$o->set_billing_email( "path-$language@example.com" ); $o->set_billing_first_name( 'Test' );
		$o->set_payment_method( 'bacs' ); $o->set_payment_method_title( '${ title }' );
		$o->update_meta_data( '_linguacart_language', $language ); $o->calculate_totals(); $o->save();
		$ids[] = array( 'id' => $o->get_id(), 'key' => $o->get_order_key(), 'language' => $language );
	}
	echo wp_json_encode( $ids );` ) );

const clear = () => shell( [ 'sh', '-c', ': > /tmp/mail.jsonl' ] );
const mails = () => shell( [ 'cat', '/tmp/mail.jsonl' ] ).split( '\n' ).filter( Boolean ).map( ( line ) => JSON.parse( line ) );
const about = ( mail, order ) => `${ mail.subject } ${ mail.message }`.includes( String( order.id ) );
// Background queues may answer before the run is over.
const wait = async ( list, shopToo ) => {
	for ( let i = 0; i < 60; i++ ) {
		const found = mails();
		// A payment also brings an email to the shop, a completed order does not.
		const complete = ( order ) => found.some( ( m ) => [].concat( m.to ).join().includes( `path-${ order.language }@` ) && about( m, order ) )
			&& ( ! shopToo || found.some( ( m ) => isShop( m ) && about( m, order ) ) );
		if ( list.every( complete ) ) {
			break;
		}
		await new Promise( ( resolve ) => setTimeout( resolve, 500 ) );
	}
	return mails();
};
const isShop = ( mail ) => [].concat( mail.to ).join() === 'admin@example.com';

const normal = ( mail, order ) => `${ mail.subject }\n${ mail.message }`.replace( /<style[\s\S]*?<\/style>/g, '' ).replace( /datetime="[^"]*"/g, '' )
	.replaceAll( order.key, 'KEY' ).replace( new RegExp( `\\b${ order.id }\\b`, 'g' ), 'ORDER' ).replace( /\s+/g, ' ' );
const difference = ( a, b ) => {
	let at = 0;
	while ( at < a.length && a[ at ] === b[ at ] ) {
		at++;
	}
	return `"${ a.slice( Math.max( 0, at - 80 ), at + 80 ) }" instead of "${ b.slice( Math.max( 0, at - 80 ), at + 80 ) }"`;
};

const reference = {};
const judge = ( way, status, list, found ) => {
	for ( const order of list ) {
		const where = `${ way }, ${ order.language }`;
		const own = found.filter( ( m ) => about( m, order ) );
		const customer = own.find( ( m ) => [].concat( m.to ).join().includes( `path-${ order.language }@` ) );
		if ( ! customer ) {
			check( `${ where }: the customer gets an email`, false, 'none' );
			continue;
		}
		const text = normal( customer, order );
		check( `${ where }: the same email as from WP-CLI`, text === reference[ status ][ order.language ].customer, difference( text, reference[ status ][ order.language ].customer ) );
		check( `${ where }: sent in the locale of the order`, customer.locale === locales[ order.language ], customer.locale );
		const shop = own.find( isShop );
		if ( reference[ status ][ order.language ].shop ) {
			check( `${ where }: the shop gets an email`, !! shop, 'none' );
		}
		if ( shop && reference[ status ][ order.language ].shop ) {
			const copy = normal( shop, order );
			check( `${ where }: the email to the shop stays German`, copy === reference[ status ][ order.language ].shop, difference( copy, reference[ status ][ order.language ].shop ) );
		}
	}
};

// The reference: WP-CLI, one order per run.
for ( const [ status, code ] of [ [ 'processing', 'payment_complete()' ], [ 'completed', "update_status( 'completed' )" ] ] ) {
	reference[ status ] = {};
	for ( const language of Object.keys( locales ) ) {
		const [ order ] = orders( [ language ] );
		clear();
		php( `wc_get_order( ${ order.id } )->${ code };` );
		const found = mails();
		const customer = found.find( ( m ) => [].concat( m.to ).join().includes( `path-${ language }@` ) );
		const shop = found.find( isShop );
		reference[ status ][ language ] = { customer: normal( customer, order ), shop: shop && normal( shop, order ) };
	}
}
const fr = reference.processing.fr.customer;
check( 'reference: French text, own text and French links', fr.includes( 'Merci de la boutique' ) && /Bonjour/.test( fr ), fr.slice( 0, 300 ) );
check( 'reference: a payment name stored in the default language is French', fr.includes( 'Virement de la boutique' ) && ! fr.includes( title ), fr.slice( -600 ) );
check( 'reference: Italian and English text', /Ciao/.test( reference.processing.it.customer ) && /Hi Test/.test( reference.processing.en.customer ) );

const text = ( mail ) => ( mail || '' ).replace( /<[^>]+>/g, ' ' );
for ( const status of [ 'processing', 'completed' ] ) {
	const german = reference[ status ].de.customer;
	check( `reference: the ${ status } email of a German order is German`, german.includes( 'lang="de-DE"' ) && /Hallo Test/.test( text( german ) ) && /Zwischensumme/.test( text( german ) ) && ! /Subtotal|Hi Test/.test( text( german ) ), german.slice( 0, 400 ) );
}
for ( const language of Object.keys( locales ) ) {
	const shop = reference.processing[ language ].shop;
	check( `reference: the email to the shop about a ${ language } order is there and German`, !! shop && shop.includes( 'lang="de-DE"' ) && /Zwischensumme/.test( text( shop ) ) && ! /Subtotal|Sous-total|Subtotale/.test( text( shop ) ), text( shop ).slice( 0, 600 ) );
}

// Emails inside other texts, and emails that never finish.
const states = JSON.parse( wp( 'eval-file', '/plugin/tests/m0/nested-mails.php' ) );
for ( const [ name, [ ok, detail ] ] of Object.entries( states ) ) {
	check( `nested: ${ name }`, ok, JSON.stringify( detail ) );
}

const browser = await launch();
// An administrator whose own language is neither the shop's nor the order's.
wp( 'user', 'meta', 'update', 'admin', 'locale', 'en_US' );
const admin = await browser.newContext( { baseURL: base } );
const office = await admin.newPage();
await signIn( office );

const all = [ 'fr', 'it', 'en', 'de' ];
const query = ( list ) => list.map( ( o ) => o.id ).join();
const run = async ( way, languages, trigger, status = 'processing' ) => {
	// French as the only email of a request, and the others after one another in the same one.
	for ( const group of [ languages.slice( 0, 1 ), languages.slice( 1 ) ] ) {
		const list = orders( group );
		clear();
		await trigger( list );
		judge( `${ way }${ group.length > 1 ? ', several at once' : '' }`, status, list, await wait( list, !! reference[ status ][ list[ 0 ].language ].shop ) );
	}
};

for ( const page of [ 'de', 'en' ] ) {
	await run( `front page in ${ page }`, all, ( list ) => send( `${ prefixes[ page ] }/?lc_pay=${ query( list ) }` ) );
	await run( `payment webhook (wc-api) in ${ page }`, all, ( list ) => send( `${ prefixes[ page ] }/?wc-api=linguacart_test&lc_pay=${ query( list ) }`, { method: 'POST' } ) );
	await run( `wc-ajax in ${ page }`, all, ( list ) => send( `${ prefixes[ page ] }/?wc-ajax=linguacart_test&lc_pay=${ query( list ) }`, { method: 'POST' } ) );
}
await run( 'admin-ajax without a user', all, ( list ) => send( `/wp-admin/admin-ajax.php?action=linguacart_test&lc_pay=${ query( list ) }`, { method: 'POST' } ) );
await run( 'admin-ajax of the administrator', all, ( list ) => admin.request.post( `/wp-admin/admin-ajax.php?action=linguacart_test&lc_pay=${ query( list ) }` ) );

// WordPress also starts its cron itself, from any request with a job due, WP-CLI included. Such a run has
// read the list before the jobs below are added, and while it holds the lock wp-cron.php does nothing: in a
// shop the next visitor starts it again, here nobody does. So only the request below may start it.
wp( 'config', 'set', 'DISABLE_WP_CRON', 'true', '--raw' );
const running = () => php( `echo (int) ( (float) get_transient( 'doing_cron' ) + WP_CRON_LOCK_TIMEOUT > microtime( true ) );` ).trim() === '1';
await run( 'WP-Cron', all, async ( list ) => {
	for ( let i = 0; i < 70 && running(); i++ ) {
		await new Promise( ( resolve ) => setTimeout( resolve, 1000 ) );
	}
	for ( const order of list ) {
		php( `wp_schedule_single_event( time() - 1, 'linguacart_test_pay', array( ${ order.id } ) );` );
	}
	await send( `/wp-cron.php?doing_wp_cron` );
} );
wp( 'config', 'delete', 'DISABLE_WP_CRON' );

// The request WooCommerce sends itself to work off its queue while somebody is in the admin.
await run( 'Action Scheduler', all, async ( list ) => {
	for ( const order of list ) {
		php( `as_enqueue_async_action( 'linguacart_test_pay', array( ${ order.id } ) );` );
	}
	const nonce = await ( await admin.request.get( '/wp-admin/admin-ajax.php?action=linguacart_test_nonce&for=as_async_request_queue_runner' ) ).text();
	await admin.request.post( `/wp-admin/admin-ajax.php?action=as_async_request_queue_runner&nonce=${ nonce }` );
} );

await office.goto( '/wp-admin/admin.php?page=wc-orders' );
const rest = await office.evaluate( () => window.wpApiSettings?.nonce || '' ) || ( await ( await admin.request.get( '/wp-admin/admin-ajax.php?action=linguacart_test_nonce&for=wp_rest' ) ).text() );
await run( 'REST API', all, async ( list ) => {
	for ( const order of list.slice( 0, 1 ) ) {
		if ( list.length === 1 ) {
			await admin.request.put( `/wp-json/wc/v3/orders/${ order.id }`, { headers: { 'X-WP-Nonce': rest }, data: { set_paid: true } } );
			return;
		}
	}
	await admin.request.post( '/wp-json/wc/v3/orders/batch', { headers: { 'X-WP-Nonce': rest }, data: { update: list.map( ( o ) => ( { id: o.id, set_paid: true } ) ) } } );
} );

// The buttons of the order list: one order by AJAX, several by the bulk action.
await run( 'order list of the admin', all, async ( list ) => {
	await office.goto( '/wp-admin/admin.php?page=wc-orders' );
	if ( list.length === 1 ) {
		const button = office.locator( `a.wc-action-button-complete[href*="order_id=${ list[ 0 ].id }&"]` );
		// The column of the buttons can be hidden by the screen options.
		await office.goto( await button.getAttribute( 'href' ) );
		return;
	}
	for ( const order of list ) {
		await office.check( `input[name="id[]"][value="${ order.id }"]` );
	}
	await office.selectOption( '#bulk-action-selector-top', 'mark_completed' );
	await Promise.all( [ office.waitForURL( /bulk_action|changed|wc-orders/ ), office.click( '#doaction' ) ] );
}, 'completed' );

await browser.close();
wp( 'user', 'meta', 'delete', 'admin', 'locale' );
done();
