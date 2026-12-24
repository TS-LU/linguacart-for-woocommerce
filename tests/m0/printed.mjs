// M4: printed editions: details of printed books, stock, shipping, and guests who buy printed and
// digital editions in one order. Two themes, three sizes, block and classic checkout. Also the
// warning about an interrupted conversion.
// ONLY=storefront limits the purchases to one theme, ONLY=none skips them. Can be repeated in one shop.
import { base, prefixes, wp, php, shell, check, done, launch, send } from './lib.mjs';
import { languages, suffix, spoken, devices, mails, clearMails, decode, shot, stored, selected } from './editions-lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const books = JSON.parse( wp( 'eval-file', '/plugin/tests/m0/seed-printed.php' ) );
const names = { de: 'Druckbuch', en: 'Printed test book', fr: 'Livre papier', it: 'Druckbuch' };
const labels = {
	de: { delivery: 'Lieferzeit', manufacturer: 'Hersteller', responsible: 'Verantwortliche Person', safety: 'Sicherheitshinweise', tab: 'Produktangaben' },
	en: { delivery: 'Delivery time', manufacturer: 'Manufacturer', responsible: 'Responsible person', safety: 'Safety information', tab: 'Product details' },
	fr: { delivery: 'Délai de livraison', manufacturer: 'Fabricant', responsible: 'Personne responsable', safety: 'Informations de sécurité', tab: 'Informations sur le produit' },
	it: { delivery: 'Tempi di consegna', manufacturer: 'Fabbricante', responsible: 'Persona responsabile', safety: 'Informazioni sulla sicurezza', tab: 'Dettagli del prodotto' },
};
// The last one has no translation and shows the default language.
const delivery = { de: '3–5 Werktage & Abholung', en: '3–5 working days & pick-up', fr: '3 à 5 jours ouvrés & retrait', it: '3–5 Werktage & Abholung' };
const safety = { de: 'Kein Spielzeug.', en: 'Not a toy.', fr: 'Pas un jouet.', it: 'Kein Spielzeug.' };
const shipping = { de: 'Postversand', en: 'By post', fr: 'Par la poste', it: 'Per posta' };
const maker = 'Testverlag\n1 rue du Test\nverlag@example.com';

const browser = await launch();
const admin = await browser.newContext( { viewport: devices.pc.viewport } );
const office = await admin.newPage();
await admin.request.get( `${ base }/wp-login.php` );
await admin.request.post( `${ base }/wp-login.php`, { form: { log: 'admin', pwd: 'admin-local-only', testcookie: '1' } } );

// The texts of the shop are entered in the settings, their translations under Shop texts.
const visit = await browser.newPage();
await visit.goto( `${ base }/produkt/notizbuch/` );
check( 'nothing entered: no delivery time, and only the number of the product', await visit.locator( '.linguacart-delivery-time' ).count() === 0 && ( await visit.content() ).includes( '4006381333931' ) && ! ( await visit.content() ).includes( 'linguacart-detail-' ) );
await office.goto( `${ base }/wp-admin/admin.php?page=wc-settings&tab=products&section=linguacart_editions` );
await office.fill( '#linguacart_detail_delivery', delivery.de );
await office.fill( '#linguacart_detail_manufacturer', `${ maker }<script>x</script>` );
await shot( office, 'admin settings' );
await Promise.all( [ office.waitForEvent( 'load' ), office.click( 'button.woocommerce-save-button' ) ] );
check( 'admin: the settings keep lines and drop markup', await office.locator( '#linguacart_detail_manufacturer' ).inputValue() === maker, await office.locator( '#linguacart_detail_manufacturer' ).inputValue() );
await office.goto( `${ base }/wp-admin/admin.php?page=linguacart-texts` );
for ( const lang of [ 'en', 'fr' ] ) {
	await office.fill( `[name="linguacart_text[linguacart_detail_delivery][${ lang }]"]`, delivery[ lang ] );
}
check( 'admin: a missing translation is marked', await office.locator( 'p:has([name="linguacart_text[linguacart_detail_delivery][it]"]) .linguacart-missing' ).count() === 1 );
await Promise.all( [ office.waitForEvent( 'load' ), office.click( '#submit' ) ] );

// Own texts of a product and of an edition.
await office.goto( `${ base }/wp-admin/post.php?post=${ books.id }&action=edit` );
await office.click( '.shipping_tab a' );
check( 'admin: the product shows its own text and translation', await office.locator( '#linguacart_detail_product_safety_original' ).inputValue() === safety.de && await office.locator( '#linguacart_detail_product_safety_fr' ).inputValue() === safety.fr );
await office.fill( '#linguacart_detail_product_responsible_original', 'Testperson\nresponsible@example.com' );
await shot( office, 'admin product' );
await Promise.all( [ office.waitForEvent( 'load' ), office.click( '#publish' ) ] );
await office.click( '.variations_tab a' );
await office.locator( '.woocommerce_variation' ).first().waitFor();
await office.click( '#variable_product_options .expand_all' );
const row = ( id ) => office.locator( `.woocommerce_variation:has(input.variable_post_id[value="${ id }"])` );
check( 'admin: only editions that are shipped have the fields', await row( books[ 'it printed' ] ).locator( '[name$="[manufacturer][original]"]' ).isVisible() && ! await row( books[ 'it e-book' ] ).locator( '[name$="[manufacturer][original]"]' ).isVisible() );
await row( books[ 'it printed' ] ).locator( '[name$="[manufacturer][original]"]' ).fill( 'Druckerei <b>Sud</b>\nNapoli' );
await row( books[ 'it printed' ] ).locator( '.linguacart-details-translations summary' ).click();
await row( books[ 'it printed' ] ).locator( '[name$="[manufacturer][en]"]' ).fill( 'Printer South\nNaples' );
await shot( office, 'admin edition' );
await Promise.all( [ office.waitForResponse( ( r ) => /load_variations/.test( r.request().postData() || '' ) ), office.click( 'button.save-variation-changes' ) ] );
const own = JSON.parse( php( `echo wp_json_encode( array( get_post_meta( ${ books[ 'it printed' ] }, '_linguacart_detail_manufacturer', true ), get_post_meta( ${ books[ 'it printed' ] }, '_linguacart_detail_manufacturer_en', true ), get_post_meta( ${ books.id }, '_linguacart_detail_responsible', true ), get_post_meta( ${ books[ 'de printed' ] }, '_linguacart_detail_manufacturer', true ) ) );` ) );
check( 'admin: texts of a product and of an edition are saved without markup', JSON.stringify( own ) === JSON.stringify( [ 'Druckerei Sud\nNapoli', 'Printer South\nNaples', 'Testperson\nresponsible@example.com', '' ] ), JSON.stringify( own ) );

const before = stored();
const stock = ( key ) => Number( php( `wp_cache_flush(); echo wc_get_product( ${ books[ key ] } )->get_stock_quantity( 'edit' );` ) );

// What the product page says, in every language.
const phone = await ( await browser.newContext( devices.phone ) ).newPage();
const choose = async ( page, language, format ) => {
	await page.selectOption( 'select[name="attribute_pa_format"]', format );
	await page.selectOption( 'select[name="attribute_pa_book-language"]', language );
	await page.waitForFunction( ( id ) => document.querySelector( 'input[name="variation_id"]' )?.value === String( id ), books[ `${ language } ${ format }` ] );
	await page.waitForTimeout( 400 );
};
const told = async ( page ) => {
	await page.locator( '.linguacart-delivery-time' ).first().waitFor( { timeout: 10000 } ).catch( () => {} );
	return ( await page.locator( '.linguacart-delivery-time' ).allInnerTexts() ).join();
};
const tables = ( page ) => page.locator( '.linguacart-details table' ).evaluateAll( ( list ) => list.map( ( table ) => table.textContent.replace( /\s+/g, ' ' ) ) );
for ( const lang of languages ) {
	await phone.goto( `${ base }${ prefixes[ lang ] }/produkt/druckbuch/` );
	check( `${ lang }: the printed edition is preselected`, await selected( phone ) === `${ lang } printed`, await selected( phone ) );
	await phone.locator( '.single_variation .linguacart-delivery-time' ).waitFor( { timeout: 10000 } ).catch( () => {} );
	const said = await phone.locator( '.single_variation .linguacart-delivery-time' ).allInnerTexts();
	check( `${ lang }: the delivery time is next to the button`, said.join() === `${ labels[ lang ].delivery }: ${ delivery[ lang ] }`, said.join() );
	await choose( phone, lang, 'e-book' );
	check( `${ lang }: an e-book has none`, await phone.locator( '.single_variation .linguacart-delivery-time' ).count() === 0 );
	const groups = await tables( phone );
	const [ common, italian, digital ] = [ groups.find( ( g ) => g.includes( 'Testverlag' ) ) || '', groups.find( ( g ) => /South|Sud/.test( g ) ) || '', groups.find( ( g ) => g.includes( '9791000000005' ) ) || '' ];
	check( `${ lang }: editions with the same details are listed together, others apart`, groups.length === 3 && [ 1, 2, 3 ].every( ( n ) => common.includes( `ISBN 979100000000${ n }` ) ) && italian.includes( 'ISBN 9791000000004' ) && ! common.includes( '9791000000004' ), JSON.stringify( groups ) );
	check( `${ lang }: labels and texts are in the language, with the default as fallback`, [ 'delivery', 'manufacturer', 'responsible', 'safety' ].every( ( f ) => common.includes( labels[ lang ][ f ] ) ) && common.includes( delivery[ lang ] ) && common.includes( safety[ lang ] ) && italian.includes( lang === 'en' ? 'Printer South' : 'Druckerei Sud' ), common + italian );
	check( `${ lang }: e-books show their ISBN only`, [ 5, 6, 7, 8 ].every( ( n ) => digital.includes( `ISBN 979100000000${ n }` ) ) && ! digital.includes( labels[ lang ].manufacturer ), digital );
	check( `${ lang }: the section has its title`, ( await phone.content() ).includes( labels[ lang ].tab ) );
}
await phone.goto( `${ base }/en/produkt/notizbuch/` );
check( 'en: a printed product without editions has them too', ( await told( phone ) ).includes( delivery.en ) && ( await tables( phone ) ).join().includes( 'Testverlag' ) && ( await tables( phone ) ).join().includes( 'GTIN' ), ( await tables( phone ) ).join() );
const found = JSON.parse( php( `echo wp_json_encode( array( linguacart_product_details( wc_get_product( ${ books[ 'de printed' ] } ) ), linguacart_product_details( wc_get_product( ${ books[ 'de e-book' ] } ) ) ) );` ) );
check( 'other plugins can read the details', found[ 0 ].manufacturer?.value === maker && Object.keys( found[ 0 ] ).length === 4 && Object.keys( found[ 1 ] ).length === 0, JSON.stringify( found ) );
php( `$p = wc_get_product( ${ books.plain } ); $p->set_stock_quantity( 0 ); $p->set_stock_status( 'onbackorder' ); $p->save();` );
await phone.goto( `${ base }/produkt/notizbuch/` );
check( 'on backorder the usual delivery time is not promised', await phone.locator( '.linguacart-delivery-time' ).count() === 0 && ! ( await phone.content() ).includes( 'linguacart-detail-delivery' ) );
php( `$p = wc_get_product( ${ books.plain } ); $p->set_stock_quantity( 1 ); $p->set_stock_status( 'instock' ); $p->save();` );

// Cart over the Store API: shipping only for what is shipped, stock per edition.
const session = { token: '' };
const api = async ( path, body ) => {
	const response = await send( `/wp-json/wc/store/v1${ path }?lang=fr`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...( session.token ? { 'Cart-Token': session.token } : {} ) }, body: body && JSON.stringify( body ) } );
	session.token = response.headers.get( 'cart-token' ) || session.token;
	return response.json();
};
await api( '/cart' );
const digitalCart = await api( '/cart/add-item', { id: books[ 'fr e-book' ], quantity: 1 } );
check( 'Store API: e-books alone need no shipping', digitalCart.needs_shipping === false && digitalCart.items?.[ 0 ].item_data.length === 0, JSON.stringify( digitalCart ).slice( 0, 500 ) );
const mixedCart = await api( '/cart/add-item', { id: books[ 'fr printed' ], quantity: 1 } );
check( 'Store API: a printed edition does, and has its delivery time', mixedCart.needs_shipping === true && decode( JSON.stringify( mixedCart.items?.find( ( i ) => i.id === books[ 'fr printed' ] )?.item_data ) || '' ).includes( delivery.fr ), JSON.stringify( mixedCart ).slice( 0, 500 ) );
const tooMany = await api( '/cart/add-item', { id: books[ 'fr printed' ], quantity: 50 } );
check( 'Store API: no more than the stock of the edition', !! tooMany.code && tooMany.items === undefined, JSON.stringify( tooMany ).slice( 0, 300 ) );

// A guest buys the printed edition in the language of the page and an e-book in another language.
const values = { first_name: 'Test', last_name: 'Kunde', address_1: '1 rue du Test', postcode: '1111', city: 'Testville', phone: '123456', email: 'kunde@example.com' };
const buy = async ( where, lang, device, classic ) => {
	const context = await browser.newContext( { ...devices[ device ], locale: 'es-ES' } );
	const page = await context.newPage();
	const other = lang === 'de' ? 'en' : 'de';
	const path = `${ base }${ prefixes[ lang ] }`;
	// Measured again without what the plugin adds, since some themes are too wide on their own.
	const fits = async ( what ) => {
		const [ width, without ] = await page.evaluate( () => {
			const wide = document.documentElement.scrollWidth;
			document.querySelectorAll( '.linguacart-details, .linguacart-delivery-time' ).forEach( ( element ) => element.remove() );
			return [ wide, document.documentElement.scrollWidth ];
		} );
		check( `${ where }: ${ what } fits the screen`, width <= devices[ device ].viewport.width || width === without, `${ width } ${ without }` );
	};
	const stocks = [ stock( `${ lang } printed` ), stock( `${ other } printed` ) ];
	for ( const [ language, format ] of [ [ lang, 'printed' ], [ other, 'e-book' ] ] ) {
		await page.goto( `${ path }/produkt/druckbuch/` );
		await choose( page, language, format );
		if ( format === 'printed' ) {
			await shot( page, `${ where } choice` );
		}
		await Promise.all( [ page.waitForEvent( 'load' ), page.click( '.single_add_to_cart_button:not(.disabled)' ) ] );
	}
	await page.goto( `${ path }/produkt/druckbuch/` );
	await page.waitForTimeout( 500 );
	await page.click( '#tab-title-linguacart_details a' );
	check( `${ where }: the details open in their tab`, await page.locator( '.linguacart-details table' ).first().isVisible() );
	await shot( page, `${ where } details` );
	await fits( 'the product page with the details' );

	await page.goto( `${ path }/cart${ suffix( lang ) }/` );
	const lines = page.locator( '.wc-block-cart-items__row, .woocommerce-cart-form__cart-item' );
	await lines.filter( { hasText: spoken[ lang ][ other ] } ).first().waitFor().catch( () => {} );
	const cart = await lines.allInnerTexts();
	check( `${ where }: the cart has both, the delivery time only at the printed one`, cart.length === 2 && cart.filter( ( line ) => line.includes( delivery[ lang ] ) ).length === 1 && cart.find( ( line ) => line.includes( delivery[ lang ] ) ).includes( spoken[ lang ][ lang ] ), JSON.stringify( cart ) );
	await shot( page, `${ where } cart` );
	await fits( 'the cart' );

	clearMails();
	await page.goto( `${ path }/checkout${ suffix( lang ) }/` );
	if ( classic ) {
		for ( const [ name, value ] of Object.entries( values ) ) {
			if ( await page.locator( `#billing_${ name }` ).isVisible() ) {
				await page.fill( `#billing_${ name }`, value );
			}
		}
	} else {
		await page.locator( '#shipping-first_name' ).waitFor();
		await page.fill( '#email', values.email );
		for ( const name of [ 'first_name', 'last_name', 'address_1', 'postcode', 'city' ] ) {
			await page.fill( `#shipping-${ name }`, values[ name ] );
		}
	}
	await page.waitForLoadState( 'networkidle' );
	await page.waitForTimeout( 2500 );
	const summary = page.locator( '.wc-block-components-checkout-order-summary__title-open-close' ).first();
	if ( await summary.isVisible() && ! await page.locator( '.wc-block-components-order-summary-item' ).first().isVisible() ) {
		await summary.click();
	}
	const form = await page.locator( '.wp-block-woocommerce-checkout, form.checkout' ).first().innerText();
	check( `${ where }: the checkout names both editions, delivery time and shipping method`, [ names[ lang ], spoken[ lang ][ lang ], spoken[ lang ][ other ], delivery[ lang ], shipping[ lang ] ].every( ( t ) => form.includes( t ) ), form.slice( 0, 2000 ) );
	await shot( page, `${ where } checkout` );
	await fits( 'the checkout' );
	if ( classic ) {
		await page.check( '#terms' ).catch( () => {} );
		await page.click( '#place_order' );
	} else {
		await page.click( '.wc-block-components-checkout-place-order-button' );
	}
	await page.waitForURL( /order-received/, { timeout: 45000 } ).catch( () => {} );
	const id = ( new URL( page.url() ).pathname.match( /order-received\/(\d+)/ ) || [] )[ 1 ];
	check( `${ where }: the order is placed`, !! id, page.url() );
	if ( ! id ) {
		await shot( page, `${ where } failed` );
		await context.close();
		return;
	}
	const shown = await page.locator( 'main, #main, body' ).first().innerText();
	check( `${ where }: the confirmation says the delivery time`, shown.includes( labels[ lang ].delivery ) && shown.includes( delivery[ lang ] ), shown.slice( 0, 1500 ) );
	await shot( page, `${ where } received` );
	await fits( 'the confirmation' );
	const order = JSON.parse( php( `$o = wc_get_order( ${ id } ); $l = array(); foreach ( $o->get_items() as $i ) { $l[] = array( $i->get_variation_id(), (float) $i->get_total(), $i->get_meta( 'linguacart_delivery_time' ) ); } echo wp_json_encode( array( $l, (float) $o->get_shipping_total(), (float) $o->get_total() ) );` ) );
	check( `${ where }: prices, shipping and what the customer was told are in the order`, JSON.stringify( order ) === JSON.stringify( [ [ [ books[ `${ lang } printed` ], 20, delivery[ lang ] ], [ books[ `${ other } e-book` ], 10, '' ] ], 4, 34 ] ), JSON.stringify( order ) );
	check( `${ where }: only the stock of the printed edition bought goes down`, stock( `${ lang } printed` ) === stocks[ 0 ] - 1 && stock( `${ other } printed` ) === stocks[ 1 ] );
	const text = ( mail ) => decode( ( mail?.message || '' ).replace( /<style[\s\S]*?<\/style>/g, '' ).replace( /<[^>]+>/g, ' ' ) ).replace( /\s+/g, ' ' );
	const toShop = text( mails().find( ( m ) => [ m.to ].flat().join() === 'admin@example.com' ) );
	check( `${ where }: the email to the shop is in the default language`, toShop.includes( labels.de.delivery ) && toShop.includes( delivery.de ) && ( delivery[ lang ] === delivery.de || ! toShop.includes( delivery[ lang ] ) ), toShop.slice( 0, 1500 ) );

	// Paid, not shipped yet: the e-book is there already.
	clearMails();
	php( `wc_get_order( ${ id } )->payment_complete();` );
	const mail = mails().find( ( m ) => [ m.to ].flat().join() === 'kunde@example.com' );
	check( `${ where }: a paid mixed order waits for shipping`, php( `echo wc_get_order( ${ id } )->get_status();` ) === 'processing' );
	const links = [ ...new Set( [ ...decode( mail?.message || '' ).matchAll( /href="([^"]*download_file=[^"]*)"/g ) ].map( ( m ) => m[ 1 ] ) ) ];
	const file = links.length === 1 ? await ( await context.request.get( links[ 0 ] ) ).text() : '';
	check( `${ where }: the email has the file of the e-book bought, and no other`, file === `FILE druckbuch-${ other }`, `${ links.join( ' ' ) } ${ file }` );
	check( `${ where }: and the delivery time in the language of the order`, text( mail ).includes( labels[ lang ].delivery ) && text( mail ).includes( delivery[ lang ] ), text( mail ).slice( 0, 1500 ) );
	php( `wc_get_order( ${ id } )->update_status( 'cancelled' );` );
	check( `${ where }: a cancelled order gives the copy back`, stock( `${ lang } printed` ) === stocks[ 0 ] );
	await context.close();
};
const useShortcodes = ( on ) => php( on ? `
	$old = array();
	foreach ( array( 'cart', 'checkout' ) as $kind ) { foreach ( pll_get_post_translations( get_option( "woocommerce_{$kind}_page_id" ) ) as $id ) { $old[ $id ] = get_post_field( 'post_content', $id ); wp_update_post( array( 'ID' => $id, 'post_content' => "[woocommerce_$kind]" ) ); } }
	update_option( 'linguacart_test_pages', $old );` : `
	foreach ( get_option( 'linguacart_test_pages' ) as $id => $content ) { wp_update_post( array( 'ID' => $id, 'post_content' => wp_slash( $content ) ) ); }` );
const active = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();
const themes = '/var/www/html/wp-content/themes';
const plan = {
	[ active ]: [ [ 'phone', 'de' ], [ 'tablet', 'en' ], [ 'pc', 'it' ] ],
	storefront: [ [ 'phone', 'fr' ], [ 'tablet', 'it' ], [ 'pc', 'de' ] ],
};
try {
	for ( const [ theme, runs ] of Object.entries( plan ).filter( ( [ name ] ) => ! process.env.ONLY || name === process.env.ONLY ) ) {
		wp( 'theme', 'activate', theme );
		php( `delete_option('rewrite_rules');` );
		for ( const [ device, lang ] of runs ) {
			const classic = device === 'tablet';
			if ( classic ) {
				useShortcodes( true );
			}
			try {
				await buy( `${ theme } ${ device } ${ lang }${ classic ? ' classic' : '' }`, lang, device, classic );
			} finally {
				if ( classic ) {
					useShortcodes( false );
				}
			}
		}
	}
	shell( [ 'rm', '-rf', `${ themes }/linguacart-plain` ] );
	shell( [ 'cp', '-r', '/plugin/tests/m0/theme-plain', `${ themes }/linguacart-plain` ] );
	wp( 'theme', 'activate', 'linguacart-plain' );
	php( `delete_option('rewrite_rules');` );
	await phone.goto( `${ base }/fr/produkt/druckbuch/` );
	check( 'theme without WooCommerce support: details and delivery time are shown', ( await tables( phone ) ).length === 3 && ( await told( phone ) ).includes( delivery.fr ), JSON.stringify( await tables( phone ) ) );
	await shot( phone, 'plain details' );
} finally {
	wp( 'theme', 'activate', active );
	php( `delete_option('rewrite_rules');` );
	shell( [ 'rm', '-rf', `${ themes }/linguacart-plain` ] );
}
// Cancelled orders have given everything back.
check( 'views and purchases changed no product and no term', stored() === before );

// A book left half converted: the admin says so on every screen until it is finished.
const warning = office.locator( '#linguacart-interrupted' );
await office.goto( `${ base }/wp-admin/plugins.php` );
check( 'admin: no warning while no book is interrupted', await warning.count() === 0 );
wp( 'linguacart', 'editions', 'convert', String( books.plain ), '--language=de', '--attributes=pa_format=printed', '--apply' );
await office.reload();
check( 'admin: nor after a complete conversion', await warning.count() === 0 );
const kept = JSON.parse( php( `$v = wc_get_product( wc_get_product( ${ books.plain } )->get_children()[0] ); echo wp_json_encode( array( $v->get_stock_quantity(), $v->get_manage_stock(), $v->get_backorders(), $v->needs_shipping() ) );` ) );
check( 'convert: a printed book keeps its stock', JSON.stringify( kept ) === JSON.stringify( [ 1, true, 'notify', true ] ), JSON.stringify( kept ) );
php( `$b = get_post_meta( ${ books.plain }, '_linguacart_before_editions', true ); $b['complete'] = false; $GLOBALS['wpdb']->update( $GLOBALS['wpdb']->postmeta, array( 'meta_value' => serialize( $b ) ), array( 'post_id' => ${ books.plain }, 'meta_key' => '_linguacart_before_editions' ) );` );
await office.reload();
check( 'admin: an interrupted book is named where plugins are deactivated', await warning.isVisible() && ( await warning.innerText() ).includes( 'Notizbuch' ) );
await shot( office, 'admin interrupted' );
wp( 'linguacart', 'editions', 'restore', String( books.plain ), '--apply' );
await office.reload();
check( 'admin: the warning ends with the way back', await warning.count() === 0 );

// Without Polylang the shop's own texts are shown.
wp( 'plugin', 'deactivate', 'polylang' );
try {
	await phone.goto( `${ base }/produkt/druckbuch/` );
	check( 'without Polylang details and delivery time are shown', ( await tables( phone ) ).length === 3 && ( await told( phone ) ).includes( delivery.de ) );
} finally {
	wp( 'plugin', 'activate', 'polylang' );
	php( `delete_option('rewrite_rules');` );
}
php( `foreach ( array( 'delivery', 'manufacturer' ) as $f ) { delete_option( "linguacart_detail_$f" ); }` );
const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
await browser.close();
done();
