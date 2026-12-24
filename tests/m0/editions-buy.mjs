// M3: a guest buys two languages of a book in one order and gets the right file for each. Three
// themes, three sizes, four block and classic checkout. Runs after editions.mjs.
// ONLY=storefront limits the purchases to one theme.
import { base, prefixes, wp, php, shell, check, done, launch } from './lib.mjs';
import { suffix, names, spoken, devices, mails, clearMails, decode, shot, stored, selected } from './editions-lib.mjs';

const books = JSON.parse( shell( [ 'cat', '/tmp/editions.json' ] ) );
const { all } = books;
const before = stored();
const browser = await launch();

// A guest takes two languages of the same book, pays, and gets both files.
const buy = async ( where, lang, device, classic ) => {
	const context = await browser.newContext( { ...devices[ device ], locale: 'es-ES' } );
	const page = await context.newPage();
	const other = lang === 'de' ? 'en' : 'de';
	const path = `${ base }${ prefixes[ lang ] }`;
	// Some themes are wider than the screen on their own: then it is measured without what the
	// plugin adds, or without the table WooCommerce lists downloads in.
	const fits = async ( what, own = '.linguacart-edition-notice' ) => {
		const [ width, without ] = await page.evaluate( ( selector ) => {
			const wide = document.documentElement.scrollWidth;
			document.querySelectorAll( selector ).forEach( ( element ) => element.remove() );
			return [ wide, document.documentElement.scrollWidth ];
		}, own );
		const screen = devices[ device ].viewport.width;
		const theme = own.includes( 'download' ) ? without <= screen : width === without;
		check( `${ where }: ${ what } fits the screen`, width <= screen || theme, `${ width } ${ without }` );
	};
	await page.goto( `${ path }/produkt/nurdeutsch/` );
	check( `${ where }: the notice is ${ lang === 'de' ? 'not needed' : 'visible' }`, lang === 'de' ? await page.locator( '.linguacart-edition-notice' ).count() === 0 : await page.locator( '.linguacart-edition-notice' ).isVisible() );
	await shot( page, `${ where } notice` );
	await fits( 'the page with the notice' );

	await page.goto( `${ path }/produkt/mehrsprachbuch/` );
	check( `${ where }: the page language is preselected`, await selected( page ) === `${ lang } e-book`, await selected( page ) );
	await shot( page, `${ where } choice` );
	await fits( 'the choice of editions' );
	// WooCommerce's script looks up the variation shortly after the page has loaded. A click before
	// that sends none, and WooCommerce asks to choose the options.
	const add = async ( edition ) => {
		await page.waitForFunction( ( id ) => document.querySelector( 'input[name="variation_id"]' )?.value === String( id ), all[ `${ edition } e-book` ] );
		await Promise.all( [ page.waitForEvent( 'load' ), page.click( '.single_add_to_cart_button:not(.disabled)' ) ] );
	};
	await add( lang );
	await page.goto( `${ path }/produkt/mehrsprachbuch/` );
	await page.selectOption( 'select[name="attribute_pa_book-language"]', other );
	await add( other );

	await page.goto( `${ path }/cart${ suffix( lang ) }/` );
	const lines = page.locator( '.wc-block-cart-items__row, .woocommerce-cart-form__cart-item' );
	// The block shows empty rows first.
	await lines.nth( 1 ).filter( { hasText: spoken[ lang ][ other ] } ).or( lines.nth( 0 ).filter( { hasText: spoken[ lang ][ other ] } ) ).waitFor().catch( () => {} );
	const cart = ( await lines.allInnerTexts() ).join( ' | ' );
	check( `${ where }: the cart has a line per edition, each with its language`, await lines.count() === 2 && [ names[ lang ], spoken[ lang ][ lang ], spoken[ lang ][ other ] ].every( ( t ) => cart.includes( t ) ), cart );
	await shot( page, `${ where } cart` );
	await fits( 'the cart' );

	clearMails();
	await page.goto( `${ path }/checkout${ suffix( lang ) }/` );
	const values = { first_name: 'Test', last_name: 'Kunde', address_1: '1 rue du Test', postcode: '1111', city: 'Testville', phone: '123456', email: 'kunde@example.com' };
	if ( classic ) {
		for ( const [ name, value ] of Object.entries( values ) ) {
			if ( await page.locator( `#billing_${ name }` ).isVisible() ) {
				await page.fill( `#billing_${ name }`, value );
			}
		}
		await page.waitForLoadState( 'networkidle' );
		await page.waitForTimeout( 2000 );
	} else {
		await page.locator( '#email' ).waitFor();
		await page.fill( '#email', values.email );
		await page.locator( '#billing-first_name' ).waitFor();
		for ( const name of [ 'first_name', 'last_name', 'address_1', 'postcode', 'city' ] ) {
			await page.fill( `#billing-${ name }`, values[ name ] );
		}
		await page.waitForLoadState( 'networkidle' );
		await page.waitForTimeout( 2000 );
		// On small screens the summary is folded.
		const summary = page.locator( '.wc-block-components-checkout-order-summary__title[aria-expanded="false"], .wc-block-components-checkout-order-summary__title-open-close' ).first();
		if ( await summary.isVisible() && ! await page.locator( '.wc-block-components-order-summary-item' ).first().isVisible() ) {
			await summary.click();
		}
	}
	const form = await page.locator( '.wp-block-woocommerce-checkout, form.checkout' ).first().innerText();
	check( `${ where }: the checkout names both editions`, [ names[ lang ], spoken[ lang ][ lang ], spoken[ lang ][ other ] ].every( ( t ) => form.includes( t ) ), form.slice( 0, 1500 ) );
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
		return 0;
	}
	clearMails();
	php( `wc_get_order( ${ id } )->update_status( 'completed' );` );
	const mail = mails().find( ( m ) => [ m.to ].flat().join() === 'kunde@example.com' );
	const files = async ( html ) => {
		const links = [ ...new Set( [ ...decode( html ).matchAll( /href="([^"]*download_file=[^"]*)"/g ) ].map( ( m ) => m[ 1 ] ) ) ];
		const texts = [];
		for ( const link of links ) {
			texts.push( [ Number( new URL( link ).searchParams.get( 'download_file' ) ), await ( await context.request.get( link ) ).text() ] );
		}
		return texts;
	};
	const right = ( list ) => list.length === 2 && [ lang, other ].every( ( l ) => list.some( ( [ product, text ] ) => product === all[ `${ l } e-book` ] && text === `FILE mehrsprachbuch-${ l }` ) );
	const mailed = await files( mail?.message || '' );
	check( `${ where }: the email links the right file for each edition`, right( mailed ), JSON.stringify( mailed ) );
	check( `${ where }: the email names both editions in the language`, [ names[ lang ], spoken[ lang ][ lang ], spoken[ lang ][ other ] ].every( ( t ) => ( mail?.message || '' ).includes( t ) ), mail?.message.replace( /<style[\s\S]*?<\/style>/g, '' ).replace( /<[^>]+>/g, ' ' ).replace( /\s+/g, ' ' ).slice( 0, 1200 ) );
	await page.reload();
	const shown = await files( await page.content() );
	const rows = await page.locator( 'tr:has(a[href*="download_file="])' ).evaluateAll( ( list ) => list.map( ( tr ) => [ tr.querySelector( 'a[href*="download_file="]' )?.href || '', tr.innerText ] ) );
	const named = ( list ) => list.length === 2 && [ lang, other ].every( ( l ) => list.some( ( [ href, text ] ) => href.includes( `download_file=${ all[ `${ l } e-book` ] }&` ) && text.includes( spoken[ lang ][ l ] ) ) );
	check( `${ where }: each file on the confirmation says its language`, named( rows ), JSON.stringify( rows ) );
	const mailRows = [ ...decode( mail?.message || '' ).matchAll( /<tr[^>]*>(?:(?!<tr)[\s\S])*?<\/tr>/g ) ].map( ( m ) => m[ 0 ] ).filter( ( r ) => r.includes( 'download_file=' ) ).map( ( r ) => [ r.match( /href="([^"]*download_file=[^"]*)"/ )[ 1 ], r ] );
	check( `${ where }: each file in the email says its language`, named( mailRows ), JSON.stringify( mailRows ).slice( 0, 800 ) );
	check( `${ where }: the confirmation links the right files`, right( shown ), JSON.stringify( shown ) );
	await shot( page, `${ where } received` );
	await fits( 'the confirmation', 'table:has(a[href*="download_file="])' );
	await context.close();
	return id;
};

const useShortcodes = ( on ) => php( on ? `
	$old = array();
	foreach ( array( 'cart', 'checkout' ) as $kind ) { foreach ( pll_get_post_translations( get_option( "woocommerce_{$kind}_page_id" ) ) as $id ) { $old[ $id ] = get_post_field( 'post_content', $id ); wp_update_post( array( 'ID' => $id, 'post_content' => "[woocommerce_$kind]" ) ); } }
	update_option( 'linguacart_test_pages', $old );` : `
	foreach ( get_option( 'linguacart_test_pages' ) as $id => $content ) { wp_update_post( array( 'ID' => $id, 'post_content' => wp_slash( $content ) ) ); }` );
const active = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();
shell( [ 'rm', '-rf', '/var/www/html/wp-content/themes/linguacart-plain' ] );
shell( [ 'cp', '-r', '/plugin/tests/m0/theme-plain', '/var/www/html/wp-content/themes/linguacart-plain' ] );
const plan = {
	[ active ]: [ [ 'phone', 'fr' ], [ 'tablet', 'it' ], [ 'pc', 'en' ] ],
	storefront: [ [ 'phone', 'en' ], [ 'tablet', 'de' ], [ 'pc', 'fr' ] ],
	'linguacart-plain': [ [ 'phone', 'it' ], [ 'tablet', 'fr' ], [ 'pc', 'de' ] ],
};
let order = 0;
try {
	for ( const [ theme, runs ] of Object.entries( plan ).filter( ( [ theme ] ) => ! process.env.ONLY || theme === process.env.ONLY ) ) {
		wp( 'theme', 'activate', theme );
		php( `delete_option('rewrite_rules');` );
		for ( const [ device, lang ] of runs ) {
			// The classic cart and checkout once per theme.
			const classic = device === 'tablet';
			if ( classic ) {
				useShortcodes( true );
			}
			try {
				order = await buy( `${ theme } ${ device } ${ lang }${ classic ? ' classic' : '' }`, lang, device, classic ) || order;
			} finally {
				if ( classic ) {
					useShortcodes( false );
				}
			}
		}
	}
} finally {
	wp( 'theme', 'activate', active );
	php( `delete_option('rewrite_rules');` );
	shell( [ 'rm', '-r', '/var/www/html/wp-content/themes/linguacart-plain' ] );
}

// The newer block "Add to cart with options", which has its own selector.
const single = php( `
	$id = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Block', 'post_name' => 'block-en', 'post_content' => '<!-- wp:woocommerce/single-product {"productId":${ books.german.id }} --><div class="wp-block-woocommerce-single-product"><!-- wp:woocommerce/add-to-cart-with-options /--></div><!-- /wp:woocommerce/single-product -->' ) );
	pll_set_post_language( $id, 'en' ); echo get_permalink( $id );` );
for ( const [ device, emulation ] of Object.entries( devices ) ) {
	const page = await ( await browser.newContext( emulation ) ).newPage();
	await page.goto( single );
	const value = await page.locator( 'input[name="attribute_pa_book-language"]' ).inputValue( { timeout: 10000 } ).catch( () => 'no selector' );
	check( `options block, ${ device }: the German edition is preselected, with one notice`, value === 'de' && await page.locator( '.linguacart-edition-notice' ).count() === 1 && await page.locator( '.linguacart-edition-notice' ).isVisible(), value );
	const width = await page.evaluate( () => document.documentElement.scrollWidth );
	check( `options block, ${ device }: fits the screen`, width <= emulation.viewport.width, String( width ) );
	await shot( page, `options-block ${ device }` );
	await page.context().close();
}

// The account lists the files of each edition.
php( `$u = wc_create_new_customer( 'leser@example.com', 'leser', 'leser-local-only' ); $o = wc_get_order( ${ order } ); $o->set_customer_id( $u ); $o->save(); wc_downloadable_product_permissions( ${ order }, true );` );
const reader = await ( await browser.newContext( devices.phone ) ).newPage();
await reader.goto( `${ base }/fr/myaccount-fr/` );
await reader.fill( '#username', 'leser' );
await reader.fill( '#password', 'leser-local-only' );
await Promise.all( [ reader.waitForEvent( 'load' ), reader.click( 'button[name="login"]' ) ] );
await reader.goto( `${ base }/fr/myaccount-fr/downloads/` );
const account = await reader.locator( 'main' ).innerText();
check( 'fr: the account names the edition of each file', [ names.fr, spoken.fr.de, spoken.fr.en ].every( ( t ) => account.includes( t ) ), account.slice( 0, 800 ) );
await reader.context().close();

check( 'purchases in all languages changed no product and no term', stored() === before );
const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
await browser.close();
done();
