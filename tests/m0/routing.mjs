// Addresses of shop, products and categories: links, language switcher, hreflang, canonical, sitemap.
import { base, prefixes, php, wp, seed, check, done, send, get, matches, canonical, hreflang, h1, title } from './lib.mjs';

const shopTitles = { de: 'Shop', en: 'Store', fr: 'Boutique', it: 'Negozio' };
// WooCommerce translates "brand" in the address, here by the default language for all.
const brandPath = php( `echo wp_parse_url(get_term_link('testmarke', 'product_brand'), PHP_URL_PATH);` ).trim();
const pages = [ '/shop/', '/produkt/testbuch/', '/kategorie/testromane/', '/schlagwort/testreihe/', brandPath ];
const alternates = ( path ) => Object.fromEntries( Object.entries( prefixes ).map( ( [ lang, prefix ] ) => [ lang, base + prefix + path ] ) );
const sorted = ( object ) => JSON.stringify( Object.entries( object ).sort() );
// Files and endpoints that have no language of their own.
const neutral = /^\/(wp-content|wp-includes|wp-json|wp-admin|wp-login\.php|wp-comments-post\.php|xmlrpc\.php)|\/feed\/$/;

for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
	for ( const path of pages ) {
		const where = prefix + path;
		const { status, html } = await get( where );
		check( `${ where } answers`, status === 200, String( status ) );
		check( `${ where } has one canonical address, its own`, JSON.stringify( canonical( html ) ) === JSON.stringify( [ base + where ] ), JSON.stringify( canonical( html ) ) );
		check( `${ where } announces each language once, with its own address`, sorted( hreflang( html ) ) === sorted( alternates( path ) ) && matches( html, /hreflang="([^"]+)"/g ).length === 4, JSON.stringify( matches( html, /<link[^>]*hreflang=[^>]*>/g ) || hreflang( html ) ) + sorted( hreflang( html ) ) );

		// The switcher of Polylang, printed by probe.php.
		const switcher = ( html.match( /<ul id="probe-switcher">([\s\S]*?)<\/ul>/ ) || [ '', '' ] )[ 1 ];
		const targets = matches( switcher, /href="([^"]+)"/g );
		check( `${ where } language switcher leads to this page in each language`, sorted( targets ) === sorted( Object.values( alternates( path ) ) ), targets.join( ' ' ) );

		const wrong = matches( html.replace( switcher, '' ), /<(?:a|form)\b[^>]*?\b(?:href|action)="([^"]+)"/g )
			.filter( ( url ) => url === base || url.startsWith( base + '/' ) )
			.map( ( url ) => new URL( url ).pathname )
			.filter( ( target ) => ! neutral.test( target ) )
			.filter( ( target ) => ( target.match( /^\/(en|fr|it)(\/|$)/ )?.[ 1 ] ?? 'de' ) !== lang || /\/shop-(en|fr|it)\//.test( target ) );
		check( `${ where } links stay in the language`, wrong.length === 0, [ ...new Set( wrong ) ].join( ' ' ) );
	}

	const shop = ( await get( `${ prefix }/shop/` ) ).html;
	check( `${ prefix }/shop/ is titled ${ shopTitles[ lang ] }`, h1( shop ) === shopTitles[ lang ] && title( shop ).startsWith( shopTitles[ lang ] ), `${ h1( shop ) } | ${ title( shop ) }` );
}

// The translated shop page is only the place for the title: its own address leads to the product list.
for ( const lang of [ 'en', 'fr', 'it' ] ) {
	const response = await get( `/${ lang }/shop-${ lang }/?orderby=price` );
	check( `/${ lang }/shop-${ lang }/ redirects to /${ lang }/shop/`, response.status === 301 && response.location === `${ base }/${ lang }/shop/?orderby=price`, `${ response.status } ${ response.location }` );
}

// Following pages keep their own canonical address and announce no other language.
php( `update_option('woocommerce_catalog_columns', 1); update_option('woocommerce_catalog_rows', 2);` );
try {
	for ( const path of [ '/en/shop/page/2/', '/shop/page/2/' ] ) {
		const { status, html } = await get( path );
		check( `${ path } is its own canonical address`, status === 200 && canonical( html )[ 0 ] === base + path && canonical( html ).length === 1, `${ status } ${ canonical( html ) }` );
		check( `${ path } announces no other language`, Object.keys( hreflang( html ) ).length === 0 );
	}
} finally {
	php( `delete_option('woocommerce_catalog_columns'); delete_option('woocommerce_catalog_rows');` );
}

// Sitemap: every product, category and tag address of every language.
const index = ( await get( '/wp-sitemap.xml' ) ).html;
let listed = [];
for ( const url of matches( index, /<loc>([^<]+)<\/loc>/g ) ) {
	listed = listed.concat( matches( ( await get( url.slice( base.length ) ) ).html, /<loc>([^<]+)<\/loc>/g ) );
}
for ( const prefix of Object.values( prefixes ) ) {
	for ( const path of pages ) {
		const count = listed.filter( ( url ) => url === base + prefix + path ).length;
		check( `sitemap lists ${ prefix + path } once`, count === 1, String( count ) );
	}
}
check( 'sitemap lists no translated shop page', ! listed.some( ( url ) => /\/shop-(en|fr|it)\//.test( url ) ), listed.filter( ( url ) => url.includes( 'shop-' ) ).join( ' ' ) );

// Brands: name and description in the language, the same address base whoever builds the rules.
for ( const [ lang, [ name, text ] ] of Object.entries( { de: [ 'Testmarke', 'Erfundene Marke.' ], en: [ 'Test brand', 'A brand made up for tests.' ], fr: [ 'Marque d’essai', 'Erfundene Marke.' ], it: [ 'Testmarke', 'Erfundene Marke.' ] } ) ) {
	const { html } = await get( prefixes[ lang ] + brandPath );
	const plain = html.replaceAll( '&#8217;', '’' );
	check( `${ lang } brand page has name and description in the language`, h1( plain ).includes( name ) && plain.includes( text ), h1( plain ) );
	check( `${ lang } brand page lists the book`, html.includes( `${ base }${ prefixes[ lang ] }/produkt/testbuch/` ) );
	const product = ( await get( `${ prefixes[ lang ] }/produkt/testbuch/` ) ).html;
	check( `${ lang } product links its brand in the language`, product.includes( `href="${ base }${ prefixes[ lang ] }${ brandPath }"` ), matches( product, /href="([^"]*testmarke[^"]*)"/g ).join( ' ' ) );
}
php( `delete_option('rewrite_rules');` );
await get( '/fr/shop/' );
check( 'rules built by a French page know the brand address', ( await get( brandPath ) ).status === 200 && ( await get( '/en' + brandPath ) ).status === 200 );

// Attribute archives, where a shop has switched them on.
php( `$id = wc_attribute_taxonomy_id_by_name('einband'); wc_update_attribute($id, array('name' => 'Einband', 'slug' => 'einband', 'has_archives' => true)); delete_option('rewrite_rules');` );
try {
	const link = php( `echo wp_parse_url(get_term_link('festeinband', 'pa_einband'), PHP_URL_PATH);` );
	const { status, html } = await get( '/en' + link );
	check( `attribute archive /en${ link } answers in English with its canonical address`, status === 200 && html.includes( 'Hardcover' ) && canonical( html )[ 0 ] === `${ base }/en${ link }`, `${ status } ${ canonical( html ) }` );
} finally {
	php( `$id = wc_attribute_taxonomy_id_by_name('einband'); wc_update_attribute($id, array('name' => 'Einband', 'slug' => 'einband', 'has_archives' => false)); delete_option('rewrite_rules');` );
}

// Another plugin that replaces the variation data store is left in place, and the admin is told.
const bound = seed().bound;
const foreign = `add_filter('woocommerce_data_stores', function($s) { if (!class_exists('Foreign_Store')) { class Foreign_Store extends WC_Product_Variation_Data_Store_CPT {} } $s['product-variation'] = 'Foreign_Store'; return $s; });`;
const store = `echo WC_Data_Store::load('product-variation')->get_current_class_name();`;
check( 'the variation data store is ours by default', php( store ) === 'LinguaCart\\VariationDataStore', php( store ) );
check( 'a data store of another plugin stays', php( foreign + store ) === 'Foreign_Store', php( foreign + store ) );
const notice = `ob_start(); do_action('admin_notices'); echo ob_get_clean();`;
check( 'the admin is told about it', php( `wp_set_current_user(1); ${ foreign } ${ notice }` ).includes( 'LinguaCart: another plugin replaces' ) );
check( 'no notice without another plugin', ! php( `wp_set_current_user(1); ${ notice }` ).includes( 'LinguaCart' ) );
const row = () => php( `global $wpdb; echo json_encode($wpdb->get_row("SELECT post_title, post_excerpt FROM $wpdb->posts WHERE ID = ${ bound }"));` );
const before = row();
php( `${ foreign } PLL()->curlang = PLL()->model->get_language('en'); wp_update_post(array('ID' => ${ bound }, 'post_title' => 'stale')); $v = wc_get_product(${ bound }); $v->set_menu_order(5); $v->save(); $v = wc_get_product(${ bound });` );
check( 'with that store, variation texts are still built from the originals', row() === before, `${ before } / ${ row() }` );

// Search for products, in the block theme.
for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
	const several = await get( `${ prefix }/?s=Test&post_type=product` );
	check( `${ lang } search links the books in the language`, several.status === 200 && several.html.includes( `href="${ base }${ prefix }/produkt/testbuch/"` ), String( several.status ) );
	// WooCommerce opens a single result right away.
	const one = await get( `${ prefix }/?s=Testbuch&post_type=product` );
	check( `${ lang } search with one result opens the book in the language`, one.location === `${ base }${ prefix }/produkt/testbuch/`, `${ one.status } ${ one.location }` );
}

// A review leaves the customer in the language of the product page.
const review = await send( '/wp-comments-post.php', {
	method: 'POST',
	headers: { Referer: `${ base }/en/produkt/testbuch/`, 'Content-Type': 'application/x-www-form-urlencoded' },
	body: new URLSearchParams( { comment_post_ID: String( seed().book ), author: 'Test', email: 'kunde@example.com', comment: `Invented review ${ Date.now() }`, rating: '5' } ),
} );
const after = review.headers.get( 'location' ) || '';
check( 'after a review the customer stays in the language', after.startsWith( `${ base }/en/produkt/testbuch/` ), `${ review.status } ${ after }` );

// A shop that leaves a type out of the sitemap gets no empty sitemaps for it.
php( `wp_mkdir_p(WPMU_PLUGIN_DIR); file_put_contents(WPMU_PLUGIN_DIR . '/no-categories.php', '<?php add_filter("wp_sitemaps_taxonomies", function($t) { unset($t["product_cat"]); return $t; });');` );
try {
	const parts = matches( ( await get( '/wp-sitemap.xml' ) ).html, /<loc>([^<]+)<\/loc>/g );
	check( 'no sitemap of another language for a type that is left out', ! parts.some( ( url ) => url.includes( 'linguacart' ) && url.includes( 'product_cat' ) ) && parts.some( ( url ) => url.includes( 'linguacart-en-product_tag' ) ), parts.join( ' ' ) );
} finally {
	php( `unlink(WPMU_PLUGIN_DIR . '/no-categories.php');` );
}

// The shop page as front page: each language shows the product list at its front page.
php( `update_option('show_on_front', 'page'); update_option('page_on_front', wc_get_page_id('shop')); delete_option('rewrite_rules');` );
try {
	const fronts = Object.fromEntries( Object.entries( prefixes ).map( ( [ lang, prefix ] ) => [ lang, `${ base }${ prefix }/` ] ) );
	for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
		const { status, location, html } = await get( `${ prefix }/` );
		check( `${ lang } front page lists the book`, html.includes( `href="${ base }${ prefix }/produkt/testbuch/"` ) );
		check( `${ lang } front page is the product list of the language, without a redirect`, status === 200 && html.includes( `probe lang=${ lang } cart=0 checkout=0 account=0 shop=1` ) && h1( html ) === shopTitles[ lang ], `${ status } ${ location } ${ h1( html ) }` );
		check( `${ lang } front page announces the front pages`, sorted( hreflang( html ) ) === sorted( fronts ) || sorted( hreflang( html ) ) === sorted( { ...fronts, 'x-default': fronts.de } ), sorted( hreflang( html ) ) );
	}
} finally {
	php( `update_option('show_on_front', 'posts'); update_option('page_on_front', 0); delete_option('rewrite_rules');` );
}

// With the language plugin switched off, its addresses are gone at once.
wp( 'plugin', 'deactivate', 'polylang' );
try {
	for ( const path of [ '/en/shop/', '/en/produkt/testbuch/' ] ) {
		const { status } = await get( path );
		check( `without Polylang ${ path } shows no page`, status !== 200, String( status ) );
	}
} finally {
	wp( 'plugin', 'activate', 'polylang' );
}

done();
