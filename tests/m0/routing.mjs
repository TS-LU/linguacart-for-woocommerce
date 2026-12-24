// Addresses of shop, products and categories: links, language switcher, hreflang, canonical, sitemap.
import { base, prefixes, php, wp, seed, check, done, send, get, matches, canonical, hreflang, h1, title } from './lib.mjs';

const shopTitles = { de: 'Shop', en: 'Store', fr: 'Boutique', it: 'Negozio' };
// WooCommerce translates "brand" in the address, here by the default language for all.
const brandPath = php( `echo wp_parse_url(get_term_link('testmarke', 'product_brand'), PHP_URL_PATH);` ).trim();
const pages = [ '/shop/', '/produkt/testbuch/', '/kategorie/testromane/', '/schlagwort/testreihe/', brandPath ];
// The seed translates texts into English only: French has a title or a name at most, Italian nothing.
const translated = { de: '', en: '/en' };
const announced = ( path ) => ( path === '/shop/' ? alternates( path ) : Object.fromEntries( Object.entries( translated ).map( ( [ lang, prefix ] ) => [ lang, base + prefix + path ] ) ) );
const robots = ( html ) => matches( html, /<meta name=['"]robots['"] content=['"]([^'"]*)['"]/g ).join( ' | ' );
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
		const hidden = path !== '/shop/' && ! ( lang in translated );
		const expected = hidden ? {} : announced( path );
		check( `${ where } ${ hidden ? 'announces no language' : 'announces each translated language once, with its own address' }`, sorted( hreflang( html ) ) === sorted( expected ) && matches( html, /hreflang="([^"]+)"/g ).length === Object.keys( expected ).length, sorted( hreflang( html ) ) );
		const tag = ( await send( where ) ).headers.get( 'x-robots-tag' ) || '';
		check( `${ where } ${ hidden ? 'is kept out of' : 'is open to' } search engines`, /noindex/.test( robots( html ) ) === hidden && /noindex/.test( tag ) === hidden, `${ robots( html ) } / ${ tag }` );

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

// Sitemap: every product, category and tag address of every language it is translated into.
const sitemap = async ( start = '/wp-sitemap.xml' ) => {
	const urls = [];
	for ( const url of matches( ( await get( start ) ).html, /<loc>([^<]+)<\/loc>/g ) ) {
		const part = await get( url.slice( base.length ) );
		check( `sitemap ${ url.slice( base.length ) } answers and is not empty`, part.status === 200 && part.html.includes( '<loc>' ), String( part.status ) );
		urls.push( ...matches( part.html, /<loc>([^<]+)<\/loc>/g ) );
	}
	return urls;
};
const listed = await sitemap();
for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
	for ( const path of pages ) {
		const count = listed.filter( ( url ) => url === base + prefix + path ).length;
		const wanted = path === '/shop/' || lang in translated ? 1 : 0;
		check( `sitemap lists ${ prefix + path } ${ wanted ? 'once' : 'not' }`, count === wanted, String( count ) );
	}
}

// Which text decides. One product after another gets texts and translations, in French.
const sample = Number( php( `$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Musterheft', 'slug' => 'musterheft', 'regular_price' => '5' ) ); $p->save(); echo $p->get_id();` ) );
// A translated category with one below it, each with a product: empty ones are not listed.
const branch = Number( php( `$top = wp_insert_term( 'Musterzweig', 'product_cat', array( 'slug' => 'musterzweig' ) )['term_id'];
	$sub = wp_insert_term( 'Musterast', 'product_cat', array( 'slug' => 'musterast', 'parent' => $top ) )['term_id'];
	foreach ( array( $top, $sub ) as $id ) { update_term_meta( $id, '_linguacart_name_fr', 'Branche' ); }
	wp_set_object_terms( ${ sample }, array( $top, $sub ), 'product_cat' ); echo $top;` ) );
try {
	const cases = [
		[ 'no text at all and no translation', '', '', {}, false ],
		[ 'only a title, translated', '', '', { title: 'Cahier' }, true ],
		[ 'a short description, only the title translated', 'Kurz.', '', { title: 'Cahier' }, false ],
		[ 'a short description, translated, the title the same', 'Kurz.', '', { short: 'Court.' }, true ],
		[ 'a long description, only title and short description translated', 'Kurz.', 'Lang.', { title: 'Cahier', short: 'Court.' }, false ],
		[ 'a long description, translated', 'Kurz.', 'Lang.', { long: 'Long.' }, true ],
		[ 'a long description only in French', 'Kurz.', '', { long: 'Long.' }, true ],
	];
	for ( const [ name, short, long, texts, wanted ] of cases ) {
		php( `wp_update_post( array( 'ID' => ${ sample }, 'post_excerpt' => '${ short }', 'post_content' => '${ long }' ) );
			foreach ( array( 'title', 'short', 'long' ) as $f ) { delete_post_meta( ${ sample }, "_linguacart_{$f}_fr" ); }
			foreach ( json_decode( '${ JSON.stringify( texts ) }', true ) as $f => $v ) { update_post_meta( ${ sample }, "_linguacart_{$f}_fr", $v ); }` );
		const french = ( await get( '/fr/produkt/musterheft/' ) ).html;
		const german = ( await get( '/produkt/musterheft/' ) ).html;
		const list = matches( ( await get( '/wp-sitemap-linguacart-fr-product-1.xml' ) ).html, /<loc>([^<]+)<\/loc>/g );
		const result = [ ! /noindex/.test( robots( french ) ), 'fr' in hreflang( french ), 'fr' in hreflang( german ), list.includes( `${ base }/fr/produkt/musterheft/` ) ];
		check( `${ name }: ${ wanted ? 'listed' : 'not listed' } in French, everywhere the same`, result.every( ( value ) => value === wanted ), JSON.stringify( result ) );
		check( `${ name }: the original stays open`, ! /noindex/.test( robots( german ) ) );
	}
	const withBranch = matches( ( await get( '/wp-sitemap-linguacart-fr-product_cat-1.xml' ) ).html, /<loc>([^<]+)<\/loc>/g );
	check( 'test data: both sample categories are in the French sitemap', withBranch.filter( ( url ) => url.includes( '/muster' ) ).length === 2, withBranch.join( ' ' ) );
	// The French sitemap has exactly this product now. What the shop leaves out itself stays out.
	php( `wp_mkdir_p(WPMU_PLUGIN_DIR); file_put_contents(WPMU_PLUGIN_DIR . '/leave-out.php', '<?php add_filter("wp_sitemaps_posts_query_args", function($a) { $a["post__not_in"] = array(${ sample }); return $a; }); add_filter("wp_sitemaps_taxonomies_query_args", function($a) { $a["exclude_tree"] = array(${ branch }); return $a; });');` );
	const less = await sitemap();
	check( 'a category the shop leaves out with those below it is in none, others stay', ! less.some( ( url ) => url.includes( '/muster' ) ) && less.includes( `${ base }/en/kategorie/testromane/` ), less.filter( ( url ) => url.includes( '/muster' ) ).join( ' ' ) );
	check( 'a product the shop leaves out of its sitemap is in none', ! less.some( ( url ) => url.includes( 'musterheft' ) ) && less.includes( `${ base }/en/produkt/testbuch/` ), less.filter( ( url ) => url.includes( 'musterheft' ) ).join( ' ' ) );
} finally {
	php( `@unlink(WPMU_PLUGIN_DIR . '/leave-out.php'); wp_delete_post( ${ sample }, true ); foreach ( get_term_children( ${ branch }, 'product_cat' ) as $id ) { wp_delete_term( $id, 'product_cat' ); } wp_delete_term( ${ branch }, 'product_cat' );` );
}

// A large catalogue: long texts in all languages must not end up in memory. Written directly, that takes seconds.
const many = 4000;
try {
	php( `global $wpdb; $text = str_repeat( 'Lorem ipsum dolor ', 285 ); $wpdb->query( 'SET autocommit = 0' );
		for ( $i = 1; $i <= ${ many }; $i++ ) {
			$wpdb->insert( $wpdb->posts, array( 'post_type' => 'product', 'post_status' => 'publish', 'post_title' => "Grossbuch $i", 'post_name' => "grossbuch-$i", 'post_content' => $text, 'post_excerpt' => 'Kurz.', 'to_ping' => '', 'pinged' => '', 'post_content_filtered' => '' ) );
			$id = $wpdb->insert_id; $rows = array();
			foreach ( array( 'en', 'fr' ) as $l ) { foreach ( array( 'title' => 'T', 'short' => 'S', 'long' => $text ) as $f => $v ) { $rows[] = $wpdb->prepare( '(%d, %s, %s)', $id, "_linguacart_{$f}_$l", $v ); } }
			$wpdb->query( "INSERT INTO $wpdb->postmeta (post_id, meta_key, meta_value) VALUES " . implode( ',', $rows ) );
		}
		$wpdb->query( 'COMMIT' ); wp_cache_flush();` );
	const index = await get( '/wp-sitemap.xml' );
	const parts = matches( index.html, /<loc>([^<]+)<\/loc>/g ).filter( ( url ) => url.includes( 'linguacart-fr-product-' ) );
	check( 'large catalogue: the sitemap answers', index.status === 200 && parts.length === 2, `${ index.status } ${ parts.join( ' ' ) }` );
	const urls = [];
	for ( const url of parts ) {
		urls.push( ...matches( ( await get( url.slice( base.length ) ) ).html, /<loc>([^<]+)<\/loc>/g ) );
	}
	check( 'large catalogue: every translated product is listed once', new Set( urls.filter( ( url ) => url.includes( '/fr/produkt/grossbuch-' ) ) ).size === many && new Set( urls ).size === urls.length, String( urls.length ) );
	check( 'large catalogue: no page for a language without translations', ! index.html.includes( 'linguacart-it-product-2' ) );
} finally {
	php( `global $wpdb; $wpdb->query( "DELETE m FROM $wpdb->postmeta m JOIN $wpdb->posts p ON p.ID = m.post_id WHERE p.post_name LIKE 'grossbuch-%'" ); $wpdb->query( "DELETE FROM $wpdb->posts WHERE post_name LIKE 'grossbuch-%'" ); wp_cache_flush();` );
}

// SEO plugins print the tag themselves, and have a sitemap of their own.
const engines = [ [ 'wordpress-seo', '29.1', '/sitemap_index.xml', 'Yoast SEO' ], [ 'seo-by-rank-math', '1.0.285', '/sitemap_index.xml', 'Rank Math' ], [ 'all-in-one-seo-pack', '5.0.7', '/sitemap.xml', 'All in One SEO' ] ];
// Rank Math prints nothing before its setup is done or skipped.
php( `update_option( 'rank_math_registration_skip', 1 ); update_option( 'rank_math_is_configured', 1 );` );
for ( const [ plugin, version, map, mark ] of engines ) {
	wp( 'plugin', 'install', plugin, `--version=${ version }`, '--activate' );
	try {
		php( `delete_option('rewrite_rules');` );
		await get( '/' );
		for ( const path of [ '/produkt/testbuch/', '/kategorie/testromane/', brandPath ] ) {
			for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
				const { status, html } = await get( prefix + path );
				const hidden = ! ( lang in translated );
				check( `${ plugin }: ${ prefix + path } ${ hidden ? 'is kept out of' : 'is open to' } search engines, with its own tag`, status === 200 && html.includes( mark ) && matches( html, /<meta name=['"](robots)['"]/g ).length === 1 && /noindex/.test( robots( html ) ) === hidden && ! ( hidden && /(^|[ ,])index/.test( robots( html ) ) ), `${ status } ${ robots( html ) }` );
				check( `${ plugin }: ${ prefix + path } announces the translated languages`, sorted( hreflang( html ) ) === sorted( hidden ? {} : announced( path ) ), sorted( hreflang( html ) ) );
			}
		}
		const start = await get( map );
		const urls = [];
		for ( const url of matches( start.html, /<loc>(?:<!\[CDATA\[)?([^<\]]+)/g ) ) {
			urls.push( url, ...matches( ( await get( url.replace( base, '' ) ) ).html, /<loc>(?:<!\[CDATA\[)?([^<\]]+)/g ) );
		}
		check( `${ plugin }: its sitemap has the original and no untranslated address`, urls.includes( `${ base }/produkt/testbuch/` ) && ! urls.some( ( url ) => /\/(fr|it)\/(produkt|kategorie|schlagwort)\//.test( url ) ), `${ start.status } ${ urls.filter( ( url ) => /produkt|kategorie/.test( url ) ).join( ' ' ) }` );
	} finally {
		wp( 'plugin', 'deactivate', plugin );
		wp( 'plugin', 'delete', plugin );
		php( `delete_option('rewrite_rules');` );
	}
}

// The setting of the shop: everything is announced, as before.
wp( 'option', 'update', 'linguacart_index_untranslated', 'yes' );
try {
	for ( const path of [ '/produkt/testbuch/', '/kategorie/testromane/' ] ) {
		const { html } = await get( `/it${ path }` );
		check( `with untranslated pages allowed, /it${ path } is open and announces all languages`, ! /noindex/.test( robots( html ) ) && sorted( hreflang( html ) ) === sorted( alternates( path ) ), `${ robots( html ) } ${ sorted( hreflang( html ) ) }` );
	}
	check( 'with untranslated pages allowed, the sitemap lists them', ( await sitemap() ).includes( `${ base }/it/produkt/testbuch/` ) );
} finally {
	wp( 'option', 'delete', 'linguacart_index_untranslated' );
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
