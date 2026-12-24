// Checks the five M0 proofs against the shop started by serve.sh.
import { chromium } from 'playwright';
import { execFileSync, spawnSync } from 'node:child_process';

const base = `http://127.0.0.1:${ process.env.PORT || 8377 }`;
const results = [];
const check = ( proof, name, ok, detail = '' ) => {
	results.push( ok );
	console.log( `${ ok ? 'PASS' : 'FAIL' } [${ proof }] ${ name }${ ok || ! detail ? '' : ' -> ' + detail }` );
};
const probe = ( html ) => ( html.match( /<!-- probe ([^>]*?) -->/ ) || [ '', '' ] )[ 1 ];
const htmlLang = ( html ) => ( html.match( /<html[^>]*\blang="([^"]+)"/ ) || [ '', '' ] )[ 1 ];
// The shop runs in the container of serve.sh, or right here where there is no Docker.
const inContainer = ! spawnSync( 'docker', [ '--version' ] ).error;
const wp = ( code ) => {
	const command = [ 'wp', '--allow-root', '--path=/var/www/html', 'eval', code ];
	const [ program, ...args ] = inContainer ? [ 'docker', 'exec', process.env.SHOP || 'linguacart-m0', ...command ] : command;
	return execFileSync( program, args, { stdio: [ 'ignore', 'pipe', 'ignore' ] } ).toString();
};

const prefixes = { de: '', en: '/en', fr: '/fr', it: '/it' };
const locales = { de: 'de-DE', en: 'en-US', fr: 'fr-FR', it: 'it-IT' };

// Proof 3: addresses, and proof 5: one address always means one language.
for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
	for ( const path of [ '/produkt/testbuch/', '/shop/', '/kategorie/testromane/' ] ) {
		const response = await fetch( base + prefix + path, { redirect: 'manual' } );
		const html = await response.text();
		check( 3, `${ prefix + path } answers in ${ lang }`, response.status === 200 && htmlLang( html ) === locales[ lang ], `${ response.status } ${ htmlLang( html ) }` );

		const other = await fetch( base + prefix + path, { headers: { 'Accept-Language': lang === 'fr' ? 'it' : 'fr', Cookie: 'pll_language=it' } } );
		const otherHtml = await other.text();
		const cookies = response.headers.getSetCookie().join( ';' );
		check( 5, `${ prefix + path } ignores browser language and cookie`, htmlLang( otherHtml ) === locales[ lang ], htmlLang( otherHtml ) );
		check( 2, `${ prefix + path } sets no language cookie`, ! cookies.includes( 'pll_language' ), cookies );
	}
}

// Proof 3: the pages also list the product, link to it in the same language and announce the languages they are translated into.
for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
	for ( const path of [ '/shop/', '/kategorie/testromane/', '/schlagwort/testreihe/', '/produkt/testbuch/' ] ) {
		const response = await fetch( base + prefix + path, { redirect: 'manual' } );
		const html = await response.text();
		check( 3, `${ prefix + path } shows the book and links to it in ${ lang }`, response.status === 200 && html.includes( `href="${ base }${ prefix }/produkt/testbuch/"` ) || ( path === '/produkt/testbuch/' && html.includes( `action="${ base }${ prefix }/produkt/testbuch/"` ) ), String( response.status ) );
		// Texts of the seed are translated into English only. routing.mjs checks the rule itself.
		const announced = path === '/shop/' ? Object.keys( prefixes ) : [ 'de', 'en' ].includes( lang ) ? [ 'de', 'en' ] : [];
		const wrong = Object.entries( prefixes ).filter( ( [ other, otherPrefix ] ) => html.includes( `href="${ base }${ otherPrefix }${ path }" hreflang="${ other }"` ) !== announced.includes( other ) );
		check( 3, `${ prefix + path } announces the languages it is translated into`, wrong.length === 0, wrong.map( ( [ other ] ) => other ).join() );
	}
	const suffix = lang === 'de' ? '' : `-${ lang }`;
	const account = await ( await fetch( `${ base }${ prefix }/${ lang === 'de' ? 'my-account' : 'myaccount' + suffix }/` ) ).text();
	check( 4, `${ lang }: account page is recognised`, probe( account ).includes( 'account=1' ), probe( account ) );
}

// Proof 1: the Store API answers in the language only when lang is sent.
const apiError = async ( lang ) => {
	const response = await fetch( `${ base }/wp-json/wc/store/v1/cart/remove-item?key=missing${ lang ? '&lang=' + lang : '' }`, {
		method: 'POST',
		headers: { Nonce: nonce, 'Cart-Token': token },
	} );
	return ( await response.json() ).message;
};
const first = await fetch( `${ base }/wp-json/wc/store/v1/cart` );
const nonce = first.headers.get( 'nonce' );
const token = first.headers.get( 'cart-token' );
const messages = {};
for ( const lang of [ '', 'de', 'en', 'fr', 'it' ] ) {
	messages[ lang || 'none' ] = await apiError( lang );
}
console.log( '     Store API messages:', JSON.stringify( messages ) );
check( 1, 'Store API messages differ per lang parameter', new Set( [ messages.de, messages.en, messages.fr, messages.it ] ).size === 4 );

// Browser run: guest buys two editions, one of them a pre-order.
const browser = await chromium.launch( process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {} );
for ( const lang of [ 'en', 'fr', 'de', 'it' ] ) {
	const prefix = prefixes[ lang ];
	const suffix = lang === 'de' ? '' : `-${ lang }`;
	const context = await browser.newContext( { locale: 'es-ES' } );
	const page = await context.newPage();
	const storeRequests = [];
	page.on( 'request', ( request ) => {
		const url = request.url();
		if ( url.includes( '/wc/store/' ) ) {
			storeRequests.push( url );
		}
	} );

	for ( const [ language, format ] of [ [ 'English', 'E-Book' ], [ 'Deutsch', 'Gedruckt' ] ] ) {
		await page.goto( `${ base }${ prefix }/produkt/testbuch/`, { waitUntil: 'networkidle' } );
		await page.selectOption( 'select[name="attribute_buchsprache"]', language );
		await page.selectOption( 'select[name="attribute_format"]', format );
		await page.waitForFunction( () => Number( document.querySelector( 'input[name="variation_id"]' ).value ) > 0 );
		await page.waitForTimeout( 800 );
		if ( format === 'E-Book' ) {
			const label = await page.locator( '.single_add_to_cart_button' ).innerText();
			check( 'M0', `${ lang }: the English e-book is offered as a pre-order`, /pre-?order/i.test( label ), label );
		}
		// The classic form posts to the product page itself.
		await Promise.all( [
			page.waitForEvent( 'load' ),
			page.click( '.single_add_to_cart_button' ),
		] );
		await page.waitForLoadState( 'networkidle' );
	}

	await page.goto( `${ base }${ prefix }/cart${ suffix }/` );
	await page.locator( '.wc-block-cart-items__row' ).first().waitFor();
	const rows = await page.locator( '.wc-block-cart-items__row' ).count();
	check( 'M0', `${ lang }: two editions are two cart lines`, rows === 2, String( rows ) );
	// Changing the quantity makes the block talk to the Store API.
	await page.locator( '.wc-block-components-quantity-selector__button--plus' ).first().click();
	await page.waitForLoadState( 'networkidle' );
	await page.waitForTimeout( 1500 );
	check( 4, `${ lang }: cart page is recognised`, probe( await page.content() ).includes( 'cart=1' ), probe( await page.content() ) );

	await page.goto( `${ base }${ prefix }/checkout${ suffix }/` );
	await page.locator( '#email' ).waitFor();
	const seen = probe( await page.content() );
	check( 4, `${ lang }: checkout page is recognised in ${ lang }`, seen.includes( 'checkout=1' ) && seen.includes( `lang=${ lang }` ), seen );
	await page.fill( '#email', 'kunde@example.com' );
	const address = page.locator( '#shipping-first_name, #billing-first_name' ).first();
	await address.waitFor();
	const group = ( await address.getAttribute( 'id' ) ).split( '-' )[ 0 ];
	await page.fill( `#${ group }-first_name`, 'Test' );
	await page.fill( `#${ group }-last_name`, 'Kunde' );
	await page.fill( `#${ group }-address_1`, '1 rue du Test' );
	await page.fill( `#${ group }-postcode`, '1111' );
	await page.fill( `#${ group }-city`, 'Testville' );
	await page.waitForLoadState( 'networkidle' );
	await page.waitForTimeout( 2500 );
	const termsHref = `${ base }${ prefix }/${ lang === 'de' ? 'agb' : 'terms-' + lang }/`;
	const linked = await page.locator( `.wc-block-checkout__terms a[href="${ termsHref }"]` ).count();
	check( 4, `${ lang }: checkout links the terms page in ${ lang }`, linked > 0, await page.locator( '.wc-block-checkout__terms' ).innerHTML().catch( () => 'no terms block' ) );
	const button = page.locator( '.wc-block-components-checkout-place-order-button' );
	console.log( `     ${ lang }: order button says "${ ( await button.innerText() ).trim() }"` );
	await button.click();
	await page.waitForURL( /order-received/, { timeout: 30000 } ).catch( () => {} );
	const url = new URL( page.url() );
	check( 1, `${ lang }: order confirmation keeps the address`, url.pathname.startsWith( `${ prefix }/checkout${ suffix }/order-received/` ), url.pathname );
	const done = probe( await page.content() );
	check( 4, `${ lang }: confirmation page is recognised`, done.includes( 'checkout=1' ) && done.includes( `lang=${ lang }` ), done );

	const without = storeRequests.filter( ( u ) => new URL( u ).searchParams.get( 'lang' ) !== lang );
	check( 1, `${ lang }: all ${ storeRequests.length } Store API requests carry lang`, storeRequests.length > 0 && without.length === 0, without.slice( 0, 3 ).join( ' ' ) );
	const languageCookie = ( await context.cookies() ).some( ( c ) => c.name === 'pll_language' );
	check( 2, `${ lang }: whole purchase without language cookie`, ! languageCookie );

	const id = ( url.pathname.match( /order-received\/(\d+)/ ) || [] )[ 1 ];
	if ( id ) {
		const order = JSON.parse( wp( `$o=wc_get_order(${ id }); $i=[]; foreach($o->get_items() as $item){$i[]=$item->get_variation_id();} echo json_encode(["lang"=>$o->get_meta("_linguacart_language"),"items"=>$i,"preorder"=>$o->get_meta("_ywpo_has_pre_order"),"meta"=>array_values(array_map(fn($m)=>$m->key,$o->get_meta_data()))]);` ) );
		check( 1, `${ lang }: order remembers the language`, order.lang === lang, JSON.stringify( order ) );
		check( 'M0', `${ lang }: order is marked as a pre-order`, order.meta.includes( '_order_has_preorder' ), JSON.stringify( order.meta ) );
		check( 'M0', `${ lang }: order holds both editions`, order.items.length === 2, JSON.stringify( order.items ) );
	}
	await context.close();
}
await browser.close();

const failed = results.filter( ( ok ) => ! ok ).length;
console.log( `${ results.length - failed } passed, ${ failed } failed` );
process.exit( failed ? 1 : 0 );
