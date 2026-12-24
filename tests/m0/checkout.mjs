// M2: a guest buys in four languages on phone, tablet and PC, with the shop's own texts, and gets
// emails in the language of the order, also when they are sent later.
import { base, prefixes, wp, php, seed, shell, check, done, launch } from './lib.mjs';

const { variations, simple } = seed();
const languages = Object.keys( prefixes );
const suffix = ( lang ) => ( lang === 'de' ? '' : `-${ lang }` );
const locales = { de: 'de_DE', en: 'en_US', fr: 'fr_FR', it: 'it_IT' };
const product = { de: 'Testbuch', en: 'Test book', fr: 'Livre d’essai', it: 'Testbuch' };
const devices = {
	phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
	tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
	pc: { viewport: { width: 1366, height: 900 } },
};

// Italian stays without translations on purpose: it has to show the texts of the default language.
const texts = {
	de: { pay: 'Vorkasse', payText: 'Bitte überweisen Sie den Betrag.', howto: 'Konto folgt per Test.', ship: 'Postversand', terms: 'Ich akzeptiere die Bedingungen', button: 'Jetzt kostenpflichtig kaufen', subject: 'Danke für Bestellung {order_number}', heading: 'Ihre Bestellung liegt vor', extra: 'Bis bald im Testladen.', footer: 'Testladen Fusszeile' },
	en: { pay: 'Bank transfer (test)', payText: 'Please transfer the amount.', howto: 'Account follows as a test.', ship: 'Postal delivery', terms: 'I accept the conditions', button: 'Buy now and pay', subject: 'Thanks for order {order_number}', heading: 'We have your order', extra: 'See you in the test shop.', footer: 'Test shop footer' },
	fr: { pay: 'Virement (essai)', payText: 'Veuillez virer le montant.', howto: 'Le compte suit pour essai.', ship: 'Envoi postal', terms: 'J’accepte les conditions', button: 'Acheter et payer', subject: 'Merci pour la commande {order_number}', heading: 'Nous avons votre commande', extra: 'À bientôt dans la boutique d’essai.', footer: 'Pied de page d’essai' },
};
const shown = ( lang ) => texts[ lang ] || texts.de;

// Settings of the default language, the way the shop owner would save them.
const settings = () => php( `
	$out = array();
	foreach ( array( 'woocommerce_bacs_settings', 'woocommerce_customer_on_hold_order_settings', 'woocommerce_email_footer_text', 'woocommerce_checkout_terms_and_conditions_checkbox_text', 'woocommerce_checkout_privacy_policy_text' ) as $name ) { $out[ $name ] = get_option( $name ); }
	foreach ( WC_Shipping_Zones::get_zones() as $zone ) { foreach ( $zone['shipping_methods'] as $m ) { $out[ $m->get_instance_option_key() ] = get_option( $m->get_instance_option_key() ); } }
	$out['checkout'] = get_post_field( 'post_content', get_option( 'woocommerce_checkout_page_id' ) );
	echo wp_json_encode( $out );
` );

const instance = php( `
	$de = json_decode( '${ JSON.stringify( texts.de ) }', true );
	update_option( 'woocommerce_bacs_settings', array( 'enabled' => 'yes', 'title' => $de['pay'], 'description' => $de['payText'], 'instructions' => $de['howto'] ) );
	update_option( 'woocommerce_customer_on_hold_order_settings', array( 'enabled' => 'yes', 'subject' => $de['subject'], 'heading' => $de['heading'], 'additional_content' => $de['extra'] ) );
	update_option( 'woocommerce_email_footer_text', $de['footer'] );
	update_option( 'woocommerce_checkout_terms_and_conditions_checkbox_text', $de['terms'] . ' [terms]' );
	update_option( 'woocommerce_checkout_privacy_policy_text', 'Datenschutz im Testladen.' );
	update_option( 'woocommerce_enable_myaccount_registration', 'yes' );
	update_option( 'woocommerce_registration_generate_password', 'yes' );
	$zones = array_values( WC_Shipping_Zones::get_zones() );
	$methods = array_values( $zones[0]['shipping_methods'] );
	$key = $methods[0]->get_instance_option_key();
	update_option( $key, array( 'title' => $de['ship'], 'tax_status' => 'none', 'cost' => '3' ) );
	// Terms text and order button of the checkout block, set in the default language only.
	$page = get_post( get_option( 'woocommerce_checkout_page_id' ) );
	$content = str_replace(
		'<!-- wp:woocommerce/checkout-actions-block {"showTerms":true} -->',
		'<!-- wp:woocommerce/checkout-actions-block {"showTerms":true,"termsText":"' . $de['terms'] . '","placeOrderButtonLabel":"' . $de['button'] . '"} -->',
		$page->post_content
	);
	wp_update_post( array( 'ID' => $page->ID, 'post_content' => wp_slash( $content ) ) );
	echo $methods[0]->get_instance_id();
` ).trim();

const browser = await launch();

// The admin page names what is missing and saves translations without touching the settings.
const admin = await browser.newContext( { viewport: devices.pc.viewport } );
const office = await admin.newPage();
await office.goto( `${ base }/wp-login.php` );
await office.fill( '#user_login', 'admin' );
await office.fill( '#user_pass', 'admin-local-only' );
await Promise.all( [ office.waitForURL( /wp-admin/ ), office.click( '#wp-submit' ) ] );
const textsUrl = `${ base }/wp-admin/admin.php?page=linguacart-texts`;
await office.goto( textsUrl );
const before = settings();
const missingBefore = await office.locator( '.linguacart-missing' ).count();
check( 'admin: untranslated shop texts are marked as missing', missingBefore > 20, String( missingBefore ) );
const keys = {
	pay: 'gateway:bacs:title', payText: 'gateway:bacs:description', howto: 'gateway:bacs:instructions',
	ship: `shipping:flat_rate:${ instance }:title`, button: 'order_button', subject: 'email:customer_on_hold_order:subject',
	heading: 'email:customer_on_hold_order:heading', extra: 'email:customer_on_hold_order:additional_content', footer: 'email_footer',
};
for ( const lang of [ 'en', 'fr' ] ) {
	for ( const [ name, key ] of Object.entries( keys ) ) {
		await office.fill( `[name="linguacart_text[${ key }][${ lang }]"]`, texts[ lang ][ name ] );
	}
	await office.fill( `[name="linguacart_text[block_terms][${ lang }]"]`, `${ texts[ lang ].terms } [terms]` );
	await office.fill( `[name="linguacart_text[checkout_terms][${ lang }]"]`, `${ texts[ lang ].terms } [terms]` );
}
check( 'admin: the additional content of an email takes several lines and links', 'TEXTAREA' === await office.locator( `[name="linguacart_text[${ keys.extra }][en]"]` ).evaluate( ( field ) => field.tagName ) );
await Promise.all( [ office.waitForURL( /saved=1/ ), office.click( '#submit' ) ] );
const saved = await office.locator( `[name="linguacart_text[gateway:bacs:title][fr]"]` ).inputValue();
check( 'admin: translations are saved', saved === texts.fr.pay, saved );
const missingAfter = await office.locator( '.linguacart-missing' ).count();
check( 'admin: fewer texts are missing afterwards', missingAfter > 0 && missingAfter < missingBefore, `${ missingBefore } ${ missingAfter }` );
await office.goto( `${ base }/wp-admin/admin.php?page=wc-settings` );
check( 'admin: WooCommerce screens say that translations are missing', await office.locator( '#linguacart-missing' ).isVisible() );
check( 'admin: settings of the default language are unchanged', settings() === before );
const phoneAdmin = await browser.newContext( { ...devices.phone, storageState: await admin.storageState() } );
const small = await phoneAdmin.newPage();
await small.goto( textsUrl );
const wide = await small.evaluate( () => document.documentElement.scrollWidth );
check( 'admin: the texts page fits a phone', wide <= 390, String( wide ) );
await phoneAdmin.close();

const mails = () => shell( [ 'cat', '/tmp/mail.jsonl' ] ).split( '\n' ).filter( Boolean ).map( JSON.parse );
const clearMails = () => shell( [ 'truncate', '-s', '0', '/tmp/mail.jsonl' ] );
const plain = ( html ) => html.replace( /<style[\s\S]*?<\/style>/g, '' ).replace( /<[^>]+>/g, ' ' ).replace( /&#8217;|&rsquo;/g, '’' ).replace( /&nbsp;|\s+/g, ' ' );
const to = ( list, address ) => list.filter( ( mail ) => [ mail.to ].flat().join() === address );

const fill = async ( page ) => {
	const address = page.locator( '#shipping-first_name, #billing-first_name' ).first();
	await address.waitFor();
	const group = ( await address.getAttribute( 'id' ) ).split( '-' )[ 0 ];
	for ( const [ field, value ] of Object.entries( { first_name: 'Test', last_name: 'Kunde', address_1: '1 rue du Test', postcode: '1111', city: 'Testville' } ) ) {
		await page.fill( `#${ group }-${ field }`, value );
	}
};

// The order confirmation and the emails of one order, in the language it was placed in.
const checkOrder = async ( where, lang, page ) => {
	const id = ( new URL( page.url() ).pathname.match( /order-received\/(\d+)/ ) || [] )[ 1 ];
	check( `${ where }: the order is placed`, !! id, page.url() );
	if ( ! id ) {
		return 0;
	}
	const t = shown( lang );
	const confirmation = await page.locator( '.woocommerce-order, main' ).first().innerText();
	check( `${ where }: confirmation names payment and instructions`, confirmation.includes( t.pay ) && confirmation.includes( t.howto ), confirmation.slice( 0, 600 ) );
	const stored = php( `echo wc_get_order( ${ id } )->get_meta( '_linguacart_language' );` );
	check( `${ where }: the order keeps the language`, stored === lang, stored );

	const sent = mails();
	const customer = to( sent, 'kunde@example.com' )[ 0 ];
	const shop = to( sent, 'admin@example.com' ).find( ( mail ) => mail.subject.includes( id ) );
	check( `${ where }: customer and shop get an email`, !! customer && !! shop, JSON.stringify( sent.map( ( m ) => [ m.to, m.subject ] ) ) );
	if ( ! customer || ! shop ) {
		return id;
	}
	const body = plain( customer.message );
	check( `${ where }: customer subject in the language`, customer.subject === t.subject.replace( '{order_number}', id ), customer.subject );
	for ( const [ part, value ] of Object.entries( { heading: t.heading, 'additional content': t.extra, footer: t.footer, payment: t.pay, shipping: t.ship, instructions: t.howto, product: product[ lang ] } ) ) {
		check( `${ where }: customer email has the ${ part }`, body.includes( value ), body.slice( 0, 700 ) );
	}
	check( `${ where }: customer email is built in ${ locales[ lang ] }`, customer.message.includes( `lang="${ locales[ lang ].replace( '_', '-' ) }"` ), ( customer.message.match( /<html[^>]*>/ ) || [ '' ] )[ 0 ] );

	const owner = plain( shop.message );
	check( `${ where }: shop email is in German`, /Bestellung/.test( shop.subject ) && shop.message.includes( 'lang="de-DE"' ), shop.subject );
	check( `${ where }: shop email names product, shipping and payment in German`, owner.includes( 'Testbuch' ) && owner.includes( texts.de.ship ) && owner.includes( texts.de.pay )
		&& ( lang === 'de' || lang === 'it' || ( ! owner.includes( t.ship ) && ! owner.includes( t.pay ) ) ) && ( product[ lang ] === 'Testbuch' || ! owner.includes( product[ lang ] ) ), owner.slice( 0, 900 ) );
	return id;
};

// A guest buys the printed book with the block checkout.
const buy = async ( where, lang, emulation ) => {
	const prefix = prefixes[ lang ];
	const t = shown( lang );
	const context = await browser.newContext( { ...emulation, locale: 'es-ES' } );
	const page = await context.newPage();
	clearMails();
	await page.goto( `${ base }${ prefix }/produkt/testbuch/?add-to-cart=${ variations[ 'Deutsch Gedruckt' ] }` );
	await page.goto( `${ base }${ prefix }/cart${ suffix( lang ) }/` );
	await page.locator( '.wc-block-cart-items__row' ).first().waitFor();
	const name = page.locator( '.wc-block-cart-items__row .wc-block-components-product-name' ).first();
	await name.waitFor();
	const cart = await name.innerText();
	check( `${ where }: cart names the book in the language`, cart.includes( product[ lang ] ), cart );

	await page.goto( `${ base }${ prefix }/checkout${ suffix( lang ) }/` );
	await page.locator( '#email' ).waitFor();
	await page.fill( '#email', 'kunde@example.com' );
	await fill( page );
	await page.waitForLoadState( 'networkidle' );
	await page.waitForTimeout( 2500 );
	const form = await page.locator( '.wp-block-woocommerce-checkout' ).innerText();
	for ( const [ part, value ] of Object.entries( { payment: t.pay, description: t.payText, shipping: t.ship, terms: t.terms } ) ) {
		check( `${ where }: checkout shows the ${ part }`, form.includes( value ), form.slice( 0, 900 ) );
	}
	const terms = `${ base }${ prefix }/${ lang === 'de' ? 'agb' : 'terms-' + lang }/`;
	if ( t !== texts.de ) {
		check( `${ where }: consent text links the terms page`, await page.locator( `.wc-block-checkout__terms a[href="${ terms }"]` ).count() > 0 );
	}
	const button = page.locator( '.wc-block-components-checkout-place-order-button' );
	const label = ( await button.innerText() ).trim();
	check( `${ where }: order button has the shop's label`, label === t.button, label );
	const scroll = await page.evaluate( () => document.documentElement.scrollWidth );
	check( `${ where }: checkout fits the screen`, scroll <= emulation.viewport.width, String( scroll ) );
	if ( process.env.SHOTS ) {
		await page.screenshot( { path: `${ process.env.SHOTS }/${ where.replaceAll( ' ', '-' ) }-checkout.png`, fullPage: true } );
	}
	await button.click();
	await page.waitForURL( /order-received/, { timeout: 45000 } ).catch( () => {} );
	await page.waitForLoadState( 'networkidle' );
	const id = await checkOrder( where, lang, page );
	if ( process.env.SHOTS ) {
		await page.screenshot( { path: `${ process.env.SHOTS }/${ where.replaceAll( ' ', '-' ) }-received.png`, fullPage: true } );
	}
	await context.close();
	return id;
};

const orders = {};
for ( const [ device, emulation ] of Object.entries( devices ) ) {
	for ( const lang of languages ) {
		orders[ lang ] = await buy( `${ device } ${ lang }`, lang, emulation );
	}
}

// Emails sent later: from the admin and from cron.
for ( const lang of languages ) {
	const id = orders[ lang ];
	clearMails();
	await office.goto( `${ base }/wp-admin/admin.php?page=wc-orders&action=edit&id=${ id }` );
	await office.selectOption( '#order_status', 'wc-completed' );
	await Promise.all( [ office.waitForLoadState( 'load' ), office.click( 'button.save_order' ) ] );
	await office.waitForLoadState( 'networkidle' );
	wp( 'action-scheduler', 'run' );
	const completed = to( mails(), 'kunde@example.com' )[ 0 ];
	check( `${ lang }: completed from the admin, the email is in ${ locales[ lang ] }`, !! completed && completed.message.includes( `lang="${ locales[ lang ].replace( '_', '-' ) }"` ) && plain( completed.message ).includes( product[ lang ] ), completed ? completed.subject : 'no email' );
	// Unpaid again, so that the invoice carries the link to pay.
	php( `wc_get_order( ${ id } )->update_status( 'pending' );` );
	clearMails();
	php( `wp_schedule_single_event( time() + 3600, 'linguacart_test_invoice', array( ${ id } ) );` );
	wp( 'cron', 'event', 'run', 'linguacart_test_invoice' );
	const invoice = to( mails(), 'kunde@example.com' )[ 0 ];
	check( `${ lang }: sent by cron, the invoice is in ${ locales[ lang ] }`, !! invoice && invoice.message.includes( `lang="${ locales[ lang ].replace( '_', '-' ) }"` ) && plain( invoice.message ).includes( shown( lang ).pay ) && plain( invoice.message ).includes( product[ lang ] ), invoice ? invoice.subject : 'no email' );
	const pay = `${ base }${ prefixes[ lang ] }/checkout${ suffix( lang ) }/order-pay/${ id }/`;
	check( `${ lang }: its payment link stays in the language`, !! invoice && invoice.message.includes( pay ), pay );
}
check( 'admin: the order screen still loads with the stored names', ( await office.locator( '#woocommerce-order-items' ).innerText() ).includes( 'Testbuch' ) );

// A registration and a new password, asked for in French.
clearMails();
const visitor = await browser.newContext( devices.phone );
const account = await visitor.newPage();
await account.goto( `${ base }/fr/myaccount-fr/` );
await account.fill( '#reg_email', 'neu@example.com' );
await Promise.all( [ account.waitForLoadState( 'load' ), account.click( 'button[name="register"]' ) ] );
await account.waitForLoadState( 'networkidle' );
wp( 'action-scheduler', 'run' );
const welcome = to( mails(), 'neu@example.com' )[ 0 ];
check( 'fr: the email for a new account is French', !! welcome && welcome.message.includes( 'lang="fr-FR"' ) && welcome.message.includes( `${ base }/fr/` ), welcome ? welcome.subject : 'no email' );
check( 'fr: the account remembers the language', php( `echo get_user_meta( get_user_by( 'email', 'neu@example.com' )->ID, '_linguacart_language', true );` ) === 'fr' );
clearMails();
wp( 'eval', `$u = get_user_by( 'email', 'neu@example.com' ); WC()->mailer(); do_action( 'woocommerce_reset_password_notification', $u->user_login, 'testkey' );` );
const reset = to( mails(), 'neu@example.com' )[ 0 ];
check( 'fr: a password email sent without a request uses the account language', !! reset && reset.message.includes( 'lang="fr-FR"' ), reset ? reset.subject : 'no email' );
// The same visitor is signed in now and reads an order placed in Italian.
const theirs = php( `$o = wc_get_order( ${ orders.it } ); $o->set_customer_id( get_user_by( 'email', 'neu@example.com' )->ID ); $o->save(); echo $o->get_id();` );
await account.goto( `${ base }/fr/myaccount-fr/orders/` );
check( 'fr: the account lists the orders in French', ( await account.locator( 'html' ).getAttribute( 'lang' ) ) === 'fr-FR' && await account.locator( `a[href="${ base }/fr/myaccount-fr/view-order/${ theirs }/"]` ).count() > 0 );
await account.goto( `${ base }/fr/myaccount-fr/view-order/${ theirs }/` );
const view = await account.locator( 'main' ).innerText();
check( 'fr: an order shows its stored names', view.includes( 'Testbuch' ) && view.includes( texts.de.ship ), view.slice( 0, 500 ) );
await visitor.close();

// Other extensions may call the Store API with a Request that has a body, or with a broken address.
const script = await browser.newContext();
const front = await script.newPage();
await front.goto( `${ base }/fr/shop/` );
const answers = await front.evaluate( async () => {
	const nonce = ( await fetch( '/wp-json/wc/store/v1/cart' ) ).headers.get( 'nonce' );
	const request = new Request( '/wp-json/wc/store/v1/cart/remove-item', { method: 'POST', headers: { Nonce: nonce, 'Content-Type': 'application/json' }, body: JSON.stringify( { key: 'missing' } ) } );
	const posted = await fetch( request ).then( ( r ) => r.json() ).then( ( j ) => j.code, ( e ) => 'failed: ' + e.message );
	let broken = 'threw';
	try {
		broken = await fetch( 'http://[' ).then( () => 'resolved', () => 'rejected' );
	} catch ( error ) {}
	return { posted, broken };
} );
check( 'a Store API Request with a body arrives', answers.posted.startsWith( 'woocommerce_rest_cart' ), answers.posted );
check( 'an invalid address is a rejected promise', answers.broken === 'rejected', answers.broken );
await script.close();

// The classic checkout, which some themes and shops still use.
const useShortcode = () => php( `
	$old = array();
	foreach ( pll_get_post_translations( get_option( 'woocommerce_checkout_page_id' ) ) as $id ) { $old[ $id ] = get_post_field( 'post_content', $id ); wp_update_post( array( 'ID' => $id, 'post_content' => '[woocommerce_checkout]' ) ); }
	update_option( 'linguacart_test_pages', $old );
` );
const useBlocks = () => php( `foreach ( get_option( 'linguacart_test_pages' ) as $id => $content ) { wp_update_post( array( 'ID' => $id, 'post_content' => wp_slash( $content ) ) ); }` );

const buyClassic = async ( where, lang ) => {
	const context = await browser.newContext( { ...devices.phone, locale: 'es-ES' } );
	const page = await context.newPage();
	clearMails();
	await page.goto( `${ base }${ prefixes[ lang ] }/produkt/testbuch/?add-to-cart=${ variations[ 'Deutsch Gedruckt' ] }` );
	await page.goto( `${ base }${ prefixes[ lang ] }/checkout${ suffix( lang ) }/` );
	for ( const [ field, value ] of Object.entries( { first_name: 'Test', last_name: 'Kunde', address_1: '1 rue du Test', postcode: '1111', city: 'Testville', phone: '123456', email: 'kunde@example.com' } ) ) {
		if ( await page.locator( `#billing_${ field }` ).isVisible() ) {
			await page.fill( `#billing_${ field }`, value );
		}
	}
	await page.waitForLoadState( 'networkidle' );
	await page.waitForTimeout( 2500 );
	const t = shown( lang );
	const form = await page.locator( 'form.checkout' ).innerText();
	for ( const [ part, value ] of Object.entries( { payment: t.pay, shipping: t.ship, terms: t.terms } ) ) {
		check( `${ where }: checkout shows the ${ part } after its update request`, form.includes( value ), form.slice( 0, 900 ) );
	}
	await page.check( '#terms' ).catch( () => {} );
	await page.click( '#place_order' );
	await page.waitForURL( /order-received/, { timeout: 45000 } ).catch( () => {} );
	await page.waitForLoadState( 'networkidle' );
	await checkOrder( where, lang, page );
	await context.close();
};

useShortcode();
for ( const lang of [ 'fr', 'it' ] ) {
	await buyClassic( `classic ${ lang }`, lang );
}
useBlocks();

// The same with a classic theme and with a theme that does not declare WooCommerce support.
const theme = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();
shell( [ 'rm', '-rf', '/var/www/html/wp-content/themes/linguacart-plain' ] );
shell( [ 'cp', '-r', '/var/www/html/wp-content/plugins/linguacart-for-woocommerce/tests/m0/theme-plain', '/var/www/html/wp-content/themes/linguacart-plain' ] );
try {
	for ( const name of [ 'storefront', 'linguacart-plain' ] ) {
		wp( 'theme', 'activate', name );
		php( `delete_option('rewrite_rules');` );
		await buy( `${ name } fr`, 'fr', devices.tablet );
		useShortcode();
		await buyClassic( `${ name } classic en`, 'en' );
		useBlocks();
	}
} finally {
	wp( 'theme', 'activate', theme );
	php( `delete_option('rewrite_rules');` );
}

// Shops set up before WooCommerce moved the consent text into the actions block.
const older = php( `echo linguacart_run_in_language( 'fr', fn() => do_blocks( '<!-- wp:woocommerce/checkout-terms-block --><div class="wp-block-woocommerce-checkout-terms-block"></div><!-- /wp:woocommerce/checkout-terms-block -->' ) );` );
check( 'fr: the older terms block gets the translated text', older.includes( 'data-text="J' ) && older.includes( '/fr/terms-fr/' ), older );
// A stock warning raised while a French customer checks out.
clearMails();
php( `linguacart_run_in_language( 'fr', function () { do_action( 'woocommerce_low_stock', wc_get_product( ${ simple } ) ); } );` );
const stock = mails()[ 0 ];
check( 'the stock warning to the shop is German', !! stock && stock.locale === 'de_DE', stock ? `${ stock.locale } ${ stock.subject }` : 'no email' );
const read = php( `echo linguacart_order_language( wc_get_order( ${ orders.fr } ) );` );
check( 'other plugins can read the language of an order', read === 'fr', read );

check( 'no translation was written into the settings of the default language', settings() === before );
const items = php( `global $wpdb; echo (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type IN ('product','product_variation') AND post_title LIKE 'Test book%'" );` );
check( 'no translated product name was written into the products', items === '0', items );
const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 500 ) );
await browser.close();
done();
