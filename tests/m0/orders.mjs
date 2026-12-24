// Pickup locations in every language, from the settings to the emails, and orders the shop enters in the admin.
import { base, wp, php, shell, check, done, get, send, launch, signIn } from './lib.mjs';

const store = ( list ) => php( `update_option( 'pickup_location_pickup_locations', json_decode( '${ JSON.stringify( list ) }', true ) );` );
const place = ( name, details ) => ( { name, details, enabled: true, address: { address_1: 'Marktplatz 1', city: 'Testville', state: '', postcode: '1111', country: 'LU' } } );
const [ city, barn ] = [ place( 'Buchladen Mitte', 'Montag bis Freitag' ), place( 'Lagerhaus', 'Nur nach Anruf' ) ];
const before = php( `echo wp_json_encode( array( get_option( 'woocommerce_pickup_location_settings', null ), get_option( 'pickup_location_pickup_locations', null ), get_option( 'linguacart_texts', null ) ) );` );
const book = Number( php( `$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Abholbuch', 'slug' => 'abholbuch', 'regular_price' => '9' ) ); $p->save();
	update_post_meta( $p->get_id(), '_linguacart_title_en', 'Pickup book' ); update_post_meta( $p->get_id(), '_linguacart_title_fr', 'Livre a retirer' ); echo $p->get_id();` ) );
php( `update_option( 'woocommerce_pickup_location_settings', array( 'enabled' => 'yes', 'title' => 'Selbst abholen', 'tax_status' => 'none', 'cost' => '' ) );` );
store( [ city, barn ] );
const mails = () => shell( [ 'cat', '/tmp/mail.jsonl' ] ).split( '\n' ).filter( Boolean ).map( JSON.parse );
const clear = () => shell( [ 'truncate', '-s', '0', '/tmp/mail.jsonl' ] );
const plain = ( html ) => html.replace( /<style[\s\S]*?<\/style>/g, '' ).replace( /<[^>]+>/g, ' ' ).replace( /&nbsp;|\s+/g, ' ' );
const orders = [];
const browser = await launch();
try {
	const page = await ( await browser.newContext( { baseURL: base } ) ).newPage();
	await signIn( page );
	const field = ( original, lang ) => page.locator( 'tr', { has: page.locator( 'p.description', { hasText: new RegExp( `^${ original }$` ) } ) } ).locator( `[name$="[${ lang }]"]` );
	const fill = async ( texts ) => {
		await page.goto( '/wp-admin/admin.php?page=linguacart-texts' );
		for ( const [ original, translation ] of Object.entries( texts ) ) {
			await field( original, 'en' ).fill( translation );
		}
		await Promise.all( [ page.waitForURL( /saved=1/ ), page.click( '#submit' ) ] );
	};
	await fill( { 'Selbst abholen': 'Collect yourself', 'Buchladen Mitte': 'City bookshop', 'Montag bis Freitag': 'Monday to Friday', Lagerhaus: 'Warehouse' } );
	check( 'admin: the texts are saved', ( await field( 'Buchladen Mitte', 'en' ).inputValue() ) === 'City bookshop' );
	const settings = php( `echo wp_json_encode( get_option( 'pickup_location_pickup_locations' ) );` );
	check( 'the settings of WooCommerce keep the originals', settings.includes( 'Buchladen Mitte' ) && ! settings.includes( 'City bookshop' ), settings );

	const headers = { 'Content-Type': 'application/json', 'Cart-Token': ( await send( '/wp-json/wc/store/v1/cart' ) ).headers.get( 'cart-token' ) };
	const ask = async ( path, lang, body ) => ( await send( `/wp-json/wc/store/v1${ path }?lang=${ lang }`, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify( body ) } ) ).json();
	await ask( '/cart/add-item', 'en', { id: book, quantity: 1 } );
	const address = { first_name: 'Test', last_name: 'Kunde', address_1: '1 rue du Test', postcode: '1111', city: 'Testville', country: 'LU' };
	await ask( '/cart/update-customer', 'en', { shipping_address: address } );
	const rates = async ( lang ) => ( ( await ask( '/cart', lang ) ).shipping_rates?.[ 0 ]?.shipping_rates || [] ).filter( ( rate ) => rate.method_id === 'pickup_location' )
		.map( ( rate ) => [ rate.name, ...[ 'pickup_location', 'pickup_details' ].map( ( key ) => rate.meta_data.find( ( meta ) => meta.key === key )?.value ) ].join( ' / ' ) ).join( ' | ' );
	const german = 'Selbst abholen (Buchladen Mitte) / Buchladen Mitte / Montag bis Freitag | Selbst abholen (Lagerhaus) / Lagerhaus / Nur nach Anruf';
	const english = 'Collect yourself (City bookshop) / City bookshop / Monday to Friday | Collect yourself (Warehouse) / Warehouse / Nur nach Anruf';
	for ( const [ lang, wanted ] of [ [ 'en', english ], [ 'de', german ], [ 'fr', german ], [ 'en', english ] ] ) {
		const found = await rates( lang );
		check( `checkout, ${ lang }: names and details of the locations`, found === wanted, found );
	}
	const buyer = await ( await browser.newContext( { baseURL: base } ) ).newPage();
	await buyer.goto( `/en/?add-to-cart=${ book }` );
	await buyer.goto( php( `echo get_permalink( pll_get_post( wc_get_page_id( 'checkout' ), 'en' ) );` ) );
	await buyer.locator( '.wc-block-checkout__shipping-method-option' ).last().click();
	const options = buyer.locator( '.wp-block-woocommerce-checkout-pickup-options-block' );
	await options.getByText( 'City bookshop' ).first().waitFor( { timeout: 15000 } ).catch( () => {} );
	const offered = await options.innerText();
	check( 'checkout block, en: the customer reads the translations', offered.includes( 'City bookshop' ) && offered.includes( 'Warehouse' ) && ! offered.includes( 'Lagerhaus' ), offered );
	await buyer.context().close();
	await fill( { Lagerhaus: 'Depot' } );
	check( 'checkout, en: a changed translation shows in a cart that is already open', ( await rates( 'en' ) ).includes( '(Depot)' ), await rates( 'en' ) );
	store( [ barn, city ] );
	const turned = await rates( 'en' );
	check( 'another order of the list: translations stay with their location', turned.startsWith( 'Collect yourself (Depot) / Depot / Nur nach Anruf | Collect yourself (City bookshop)' ), turned );
	store( [ city, barn ] );

	clear();
	await ask( '/cart/select-shipping-rate', 'en', { package_id: 0, rate_id: 'pickup_location:0' } );
	const bought = await ask( '/checkout', 'en', { billing_address: { ...address, email: 'kunde@example.com' }, shipping_address: address, payment_method: 'bacs' } );
	check( 'an order with pickup is placed', bought.order_id > 0, JSON.stringify( bought ).slice( 0, 300 ) );
	orders.push( bought.order_id );
	const mailTo = ( address, subject = '' ) => plain( mails().find( ( mail ) => [ mail.to ].flat().join() === address && mail.subject.includes( subject ) )?.message || '' );
	const customer = mailTo( 'kunde@example.com' );
	const shop = mailTo( 'admin@example.com', String( bought.order_id ) );
	check( 'email to the customer: location and details in English', customer.includes( 'City bookshop' ) && customer.includes( 'Monday to Friday' ) && ! customer.includes( 'Buchladen Mitte' ), customer.slice( 0, 900 ) );
	check( 'email to the shop: the originals', shop.includes( 'Buchladen Mitte' ) && shop.includes( 'Montag bis Freitag' ) && ! shop.includes( 'City bookshop' ), shop.slice( 0, 900 ) );

	// Two locations with the same translation: it is not clear which one an English order means.
	await fill( { Lagerhaus: 'City bookshop' } );
	clear();
	php( `add_filter( 'woocommerce_new_order_email_allows_resend', '__return_true' ); WC()->mailer()->emails['WC_Email_New_Order']->trigger( ${ bought.order_id } );` );
	const unclear = mailTo( 'admin@example.com' );
	check( 'email to the shop: a name that fits two locations stays as stored', unclear.includes( 'City bookshop' ) && ! unclear.includes( 'Lagerhaus' ), unclear.slice( 0, 900 ) );

	// An order entered in the admin.
	await page.goto( '/wp-admin/admin.php?page=wc-orders&action=new' );
	const select = page.locator( '#linguacart_order_language' );
	check( 'new order: no language is chosen, the default one is named', ( await select.inputValue() ) === '' && ( await select.locator( 'option' ).first().textContent() ).includes( 'Deutsch' ) );
	await select.selectOption( 'en' );
	await page.fill( '#_billing_email', 'bestellung@example.com' ).catch( () => page.evaluate( () => { document.getElementById( '_billing_email' ).value = 'bestellung@example.com'; } ) );
	await Promise.all( [ page.waitForURL( /action=edit/ ), page.click( 'button.save_order' ) ] );
	const id = Number( new URL( page.url() ).searchParams.get( 'id' ) );
	orders.push( id );
	check( 'new order: the language is saved and shown', php( `echo wc_get_order( ${ id } )->get_meta( '_linguacart_language' );` ) === 'en' && ( await select.inputValue() ) === 'en' );
	const url = php( `$o = wc_get_order( ${ id } ); $o->add_product( wc_get_product( ${ book } ), 1 ); $i = new WC_Order_Item_Product(); $i->set_props( array( 'name' => 'Von Hand', 'product_id' => ${ book }, 'quantity' => 1, 'subtotal' => 1, 'total' => 1 ) ); $o->add_item( $i ); $o->calculate_totals(); $o->save(); echo $o->get_created_via(), ' ', $o->get_order_key();` );
	check( 'test data: the order has the original name', url.startsWith( 'admin ' ) && php( `foreach ( wc_get_order( ${ id } )->get_items() as $i ) { echo $i->get_name(), ','; }` ) === 'Abholbuch,Von Hand,', url );
	const sendDetails = async () => {
		clear();
		await page.goto( `/wp-admin/admin.php?page=wc-orders&action=edit&id=${ id }` );
		await page.selectOption( 'select[name="wc_order_action"]', 'send_order_details' );
	};
	const save = () => Promise.all( [ page.waitForNavigation(), page.click( 'button.save_order' ) ] );
	await sendDetails();
	await save();
	const raw = mails().find( ( mail ) => [ mail.to ].flat().join() === 'bestellung@example.com' );
	const invoice = plain( raw?.message || '' );
	check( 'email about it: in English, with the translated name', raw?.locale === 'en_US' && invoice.includes( 'Pickup book' ) && ! invoice.includes( 'Abholbuch' ), `${ raw?.locale } ${ invoice.slice( 0, 600 ) }` );
	check( 'email about it: a name entered by hand stays', invoice.includes( 'Von Hand' ) );
	const pay = ( raw?.message.match( /href="([^"]*order-pay[^"]*)"/ ) || [ '', '' ] )[ 1 ].replace( /&#038;|&amp;/g, '&' );
	check( 'email about it: the link to pay is the English one', pay.startsWith( `${ base }/en/` ), pay );
	const paying = await get( pay.replace( base, '' ) );
	check( 'page to pay: the translated name, the one entered by hand stays', paying.status === 200 && paying.html.includes( 'Pickup book' ) && ! paying.html.includes( 'Abholbuch' ) && paying.html.includes( 'Von Hand' ), `${ paying.status } ${ plain( paying.html ).slice( 0, 400 ) }` );

	// Changed together with the email: the new language counts.
	await sendDetails();
	await select.selectOption( 'fr' );
	await save();
	const french = mails().find( ( mail ) => [ mail.to ].flat().join() === 'bestellung@example.com' );
	check( 'language changed and email sent in one step: the new one counts', french?.locale === 'fr_FR' && french.message.includes( 'Livre a retirer' ), french?.locale );
	const names = php( `foreach ( wc_get_order( ${ id } )->get_items() as $i ) { echo $i->get_name(), ','; }` );
	check( 'the order itself keeps the names', names === 'Abholbuch,Von Hand,', names );
	const log = shell( [ 'sh', '-c', 'grep -iE "linguacart|Fatal" /tmp/debug.log || true' ] );
	check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
} finally {
	await browser.close();
	php( `list( $a, $b, $c ) = json_decode( ${ JSON.stringify( before ).replaceAll( '$', '\\$' ) }, true );
		foreach ( array( 'woocommerce_pickup_location_settings' => $a, 'pickup_location_pickup_locations' => $b, 'linguacart_texts' => $c ) as $k => $v ) { null === $v ? delete_option( $k ) : update_option( $k, $v ); }
		foreach ( array( ${ orders.filter( Boolean ).join() } ) as $id ) { wc_get_order( $id )->delete( true ); } wp_delete_post( ${ book }, true );` );
}
done();
