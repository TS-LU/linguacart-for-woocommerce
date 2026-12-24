// Finished texts that WooCommerce keeps: in an object cache, an option, the session and the browser.
// Whoever comes first, in whatever language, must not decide what the others read.
import { prefixes, shell, wp, php, check, debug, done, get, launch, base } from './lib.mjs';

// Data of its own: the checks before this one change the shop. The names sort first and are the newest.
const data = JSON.parse( php( `
	$c = wp_insert_term( 'Aaromane', 'product_cat', array( 'slug' => 'aaromane' ) )['term_id'];
	update_term_meta( $c, '_linguacart_name_en', 'Aa novels' );
	$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Aabuch', 'slug' => 'aabuch', 'regular_price' => '5', 'category_ids' => array( $c ) ) ); $p->save();
	update_post_meta( $p->get_id(), '_linguacart_title_en', 'Aa book' ); update_post_meta( $p->get_id(), '_linguacart_title_fr', 'Aa livre' );
	// A zone without a place, left by an earlier check, covers every country. The own one has to come first.
	$GLOBALS['wpdb']->query( "UPDATE {$GLOBALS['wpdb']->prefix}woocommerce_shipping_zones SET zone_order = zone_order + 1000" );
	$z = new WC_Shipping_Zone(); $z->set_zone_name( 'Aazone' ); $z->add_location( 'BE', 'country' ); $z->save(); $z->add_shipping_method( 'flat_rate' );
	echo wp_json_encode( array( 'book' => $p->get_id(), 'category' => $c, 'zone' => $z->get_id() ) );` ) );
const { book, category, zone } = data;
const novels = { de: 'Aaromane', en: 'Aa novels', fr: 'Aaromane', it: 'Aaromane' };
const shopPath = ( lang ) => `${ prefixes[ lang ] }/shop/`;
const theme = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();
const display = php( "echo get_option( 'woocommerce_shop_page_display', '' );" ).trim();
const own = () => shell( [ 'chown', '-R', 'www-data:www-data', '/var/www/html/wp-content', '/var/www/html/wp-config.php' ] );
const cacheWasOn = php( 'echo (int) wp_using_ext_object_cache();' ).trim() === '1';
const widgets = [];
const widget = ( ...args ) => {
	wp( 'widget', 'add', args[ 0 ], 'sidebar-1', '1', ...args.slice( 1 ) );
	widgets.push( wp( 'widget', 'list', 'sidebar-1', '--format=ids' ).trim().split( ' ' )[ 0 ] );
};
const part = ( html, start, end ) => {
	const from = html.indexOf( start );
	return from < 0 ? '' : html.slice( from, html.indexOf( end, from ) );
};

wp( 'theme', 'activate', 'storefront' );
wp( 'option', 'update', 'woocommerce_shop_page_display', 'both' );
// WooCommerce keeps the tree of the category filter only outside of debug mode, like a real shop.
debug( false );
widget( 'woocommerce_products', '--title=Buecher', '--number=10' );
widget( 'block', `--content=<!-- wp:woocommerce/product-filters --><div class="wp-block-woocommerce-product-filters"><!-- wp:woocommerce/product-filter-taxonomy {"taxonomy":"product_cat","hideEmpty":false} --><div class="wp-block-woocommerce-product-filter-taxonomy"><!-- wp:woocommerce/product-filter-checkbox-list /--></div><!-- /wp:woocommerce/product-filter-taxonomy --></div><!-- /wp:woocommerce/product-filters -->` );
if ( ! cacheWasOn ) {
	shell( [ 'redis-server', '--daemonize', 'yes', '--save', '' ] );
	wp( 'plugin', 'install', 'redis-cache', '--version=3.1.2', '--activate' );
	wp( 'redis', 'enable' );
}
own();
const browser = await launch();
try {
	check( 'the shop is not in debug mode', php( 'echo (int) WP_DEBUG;' ).trim() === '0' );
	check( 'the shop uses a persistent object cache', php( 'echo (int) wp_using_ext_object_cache();' ).trim() === '1' );

	const read = async ( lang ) => {
		const { status, html } = await get( shopPath( lang ) );
		return {
			status,
			tiles: html.split( 'class="product-category' ).slice( 1 ).map( ( tile ) => tile.split( '</li>' )[ 0 ] ).join(),
			widget: part( html, 'class="product_list_widget', '</ul>' ),
			filter: part( html, 'data-wp-context---woocommerce/product-filters', '</aside>' ) || part( html, 'wp-block-woocommerce-product-filter-taxonomy', '</aside>' ),
		};
	};
	const other = { de: 'Aa novels', en: 'Aaromane', fr: 'Aa novels', it: 'Aa novels' };
	const judge = ( label, lang, page, names = novels ) => {
		for ( const place of [ 'tiles', 'filter' ] ) {
			check( `${ label }, ${ lang }: category name in the ${ place }`, page[ place ].includes( names[ lang ] ) && ! page[ place ].includes( other[ lang ] ), page[ place ].replace( /\s+/g, ' ' ).slice( 0, 300 ) || `nothing found, status ${ page.status }` );
		}
		const title = { en: 'Aa book', fr: 'Aa livre' }[ lang ] || 'Aabuch';
		const text = page.widget;
		check( `${ label }, ${ lang }: product names and links in the widget`, text.includes( title ) && text.includes( `${ base }${ prefixes[ lang ] }/produkt/aabuch/` ), text.replace( /\s+/g, ' ' ).slice( 0, 300 ) );
	};
	// Once with each language as the first visitor after everything was emptied.
	for ( const first of [ 'en', 'de' ] ) {
		php( `delete_option( 'wc_taxonomy_hierarchy_product_cat' ); wp_cache_flush();` );
		for ( const round of [ 'fresh', 'kept' ] ) {
			for ( const lang of [ first, ...Object.keys( prefixes ).filter( ( l ) => l !== first ) ] ) {
				judge( `${ first } first, ${ round }`, lang, await read( lang ) );
			}
		}
	}
	const stored = () => php( `$map = get_option( 'wc_taxonomy_hierarchy_product_cat' ); global $wpdb; echo $wpdb->get_var( "SELECT option_value FROM {$wpdb->options} WHERE option_name = 'wc_taxonomy_hierarchy_product_cat'" );` );
	check( 'the tree WooCommerce stores has the original names', stored().includes( 'Aaromane' ) && ! stored().includes( 'Aa novels' ), stored().slice( 0, 300 ) || 'nothing stored' );

	// A tree stored in English, by a version before this one.
	php( `global $wpdb; $wpdb->query( "UPDATE {$wpdb->options} SET option_value = REPLACE( option_value, 's:8:\\"Aaromane\\"', 's:9:\\"Aa novels\\"' ) WHERE option_name = 'wc_taxonomy_hierarchy_product_cat'" ); wp_cache_flush();` );
	check( 'test data: an English tree is stored', stored().includes( 'Aa novels' ) );
	judge( 'after an earlier version', 'de', await read( 'de' ) );

	// A changed translation shows at once.
	php( `update_term_meta( ${ category }, '_linguacart_name_en', 'Renamed novels' );` );
	judge( 'after a changed translation', 'en', await read( 'en' ), { en: 'Renamed novels' } );
	php( `update_term_meta( ${ category }, '_linguacart_name_en', 'Aa novels' );` );

	// Copies without an expiry must not pile up in the object cache with every change.
	const copies = () => shell( [ 'redis-cli', '--scan', '--pattern', '*' ] ).split( '\n' ).filter( ( key ) => /:(widget|product_cat):/.test( key ) ).sort();
	const visit = async () => {
		for ( const lang of [ 'de', 'en' ] ) {
			await read( lang );
		}
	};
	await visit();
	const before = copies();
	check( 'test data: the object cache holds widgets and categories', before.some( ( key ) => key.includes( ':widget:' ) ) && before.some( ( key ) => key.includes( ':product_cat:' ) ), before.join( ' ' ).slice( 0, 500 ) );
	for ( const price of [ 6, 7, 8 ] ) {
		php( `$p = wc_get_product( ${ book } ); $p->set_regular_price( '${ price }' ); $p->save(); wp_update_term( ${ category }, 'product_cat', array( 'description' => '${ price }' ) );` );
		await visit();
	}
	const after = copies();
	check( 'three changes leave no old copies', after.length === before.length && after.join() !== before.join(), `${ before.length } before, ${ after.length } after: ${ after.join( ' ' ) }`.slice( 0, 900 ) );
	judge( 'after three changes', 'en', await read( 'en' ) );

	// The classic mini cart, kept in the browser. German, English and back, with a change in between.
	const context = await browser.newContext( { baseURL: base } );
	const page = await context.newPage();
	const cart = async ( lang ) => {
		await page.goto( shopPath( lang ) );
		await page.waitForFunction( () => Object.keys( sessionStorage ).some( ( key ) => key.startsWith( 'wc_fragments_' ) ) && ! window.jQuery?.active );
		return ( await page.locator( '.site-header-cart .widget_shopping_cart_content' ).textContent() ).replace( /\s+/g, ' ' );
	};
	const words = { de: /Kasse/, en: /Checkout/, fr: /Commander|Validation/ };
	const holds = ( label, lang, text, count ) => {
		const wrong = Object.keys( words ).filter( ( l ) => l !== lang && words[ l ].test( text ) );
		check( `mini cart, ${ label }: ${ lang }`, words[ lang ].test( text ) && ! wrong.length && text.includes( `${ count } ×` ), text );
	};
	await page.goto( `/shop/?add-to-cart=${ book }` );
	holds( 'first page', 'de', await cart( 'de' ), 1 );
	holds( 'language changed', 'en', await cart( 'en' ), 1 );
	holds( 'changed again', 'fr', await cart( 'fr' ), 1 );
	await page.goto( `/en/shop/?add-to-cart=${ book }` );
	holds( 'one more book', 'en', await cart( 'en' ), 2 );
	holds( 'back, with the new number', 'de', await cart( 'de' ), 2 );
	await context.close();

	// Shipping names, kept in the session. The method has its default name, no translation is entered.
	const buyer = await browser.newContext( { baseURL: base } );
	const nonce = ( await buyer.request.get( '/wp-json/wc/store/v1/cart' ) ).headers().nonce;
	await buyer.request.post( '/wp-json/wc/store/v1/cart/add-item', { headers: { nonce }, data: { id: book, quantity: 1 } } );
	await buyer.request.post( '/wp-json/wc/store/v1/cart/update-customer', { headers: { nonce }, data: { shipping_address: { country: 'BE', city: 'Testdorf', postcode: '1111', address_1: 'Testweg 1', first_name: 'Test', last_name: 'Test' } } } );
	const rate = async ( lang ) => {
		const answer = await ( await buyer.request.get( `/wp-json/wc/store/v1/cart?lang=${ lang }` ) ).json();
		return answer.shipping_rates?.[ 0 ]?.shipping_rates?.[ 0 ]?.name || JSON.stringify( answer ).slice( 0, 200 );
	};
	const names = {};
	for ( const lang of [ 'de', 'en', 'fr', 'it', 'de' ] ) {
		const name = await rate( lang );
		const expected = php( `switch_to_locale( '${ { de: 'de_DE', en: 'en_US', fr: 'fr_FR', it: 'it_IT' }[ lang ] }' ); echo __( 'Flat rate', 'woocommerce' );` ).trim();
		names[ lang ] = name;
		check( `shipping name after a change of language: ${ lang }`, name === expected, `"${ name }" instead of "${ expected }"` );
	}
	check( 'test data: the shipping names differ', new Set( Object.values( names ) ).size > 2, JSON.stringify( names ) );
	await buyer.close();
} finally {
	await browser.close();
	for ( const id of widgets ) {
		wp( 'widget', 'delete', id );
	}
	if ( ! cacheWasOn ) {
		wp( 'redis', 'disable' );
		wp( 'plugin', 'deactivate', 'redis-cache' );
		wp( 'plugin', 'delete', 'redis-cache' );
		shell( [ 'sh', '-c', 'redis-cli shutdown nosave || true' ] );
	}
	php( `wp_delete_post( ${ book }, true ); wp_delete_term( ${ category }, 'product_cat' ); WC_Shipping_Zones::delete_zone( ${ zone } ); $GLOBALS['wpdb']->query( "UPDATE {$GLOBALS['wpdb']->prefix}woocommerce_shipping_zones SET zone_order = zone_order - 1000" );` );
	debug( true );
	wp( 'option', 'update', 'woocommerce_shop_page_display', display );
	wp( 'theme', 'activate', theme );
	own();
}
check( 'shop answers without the object cache', ( await get( '/en/shop/' ) ).status === 200 );
done();
