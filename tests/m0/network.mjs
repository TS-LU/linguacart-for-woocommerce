// Several shops in one network, in subdirectories: each with its own languages, or without any.
// Turns the shop into a network for good, so it runs last. Started by scripts/check-lifecycle.sh with the ZIP.
import { base, wp, shell, seed, check, done, get, canonical, hreflang, h1 } from './lib.mjs';

const plugin = 'linguacart-for-woocommerce';
const { book, simple } = seed();
const at = ( site ) => `${ base }/${ site ? site + '/' : '' }`;
const on = ( site, ...args ) => wp( `--url=${ at( site ) }`, ...args );
const php = ( site, code ) => on( site, 'eval', code ).trim();
const host = base.replace( 'http://', '' );
const own = () => shell( [ 'chown', '-R', 'www-data:www-data', '/var/www/html/wp-content' ] );
// A mark in the stored rules is gone once a site builds them again. Asked without WordPress, which may do that itself.
const sites = { '': 'wp_', zwei: 'wp_2_', drei: 'wp_3_' };
const sql = ( query ) => shell( [ 'mysql', '-N', 'wp', '-e', query ] ).trim();
const mark = () => Object.values( sites ).forEach( ( prefix ) => sql( `UPDATE ${ prefix }options SET option_value = 'a:1:{s:4:"mark";s:4:"mark";}' WHERE option_name = 'rewrite_rules'` ) );
const marked = () => Object.entries( sites ).filter( ( [ , prefix ] ) => sql( `SELECT COUNT(*) FROM ${ prefix }options WHERE option_name = 'rewrite_rules' AND option_value LIKE '%"mark"%'` ) === '1' ).map( ( [ site ] ) => site || 'first' );

wp( 'plugin', 'deactivate', plugin );
wp( 'core', 'multisite-convert' );
// WordPress leaves the port of the test shop out of its addresses.
wp( 'config', 'set', 'DOMAIN_CURRENT_SITE', host );
shell( [ 'mysql', 'wp', '-e', `UPDATE wp_site SET domain = '${ host }'; UPDATE wp_blogs SET domain = '${ host }'; UPDATE wp_sitemeta SET meta_value = '${ base }/' WHERE meta_key = 'siteurl'` ] );
shell( [ 'sh', '-c', `cat > /var/www/html/.htaccess <<'RULES'
RewriteEngine On
RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
RewriteBase /
RewriteRule ^index\\.php$ - [L]
RewriteRule ^([_0-9a-zA-Z-]+/)?wp-admin$ $1wp-admin/ [R=301,L]
RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]
RewriteRule ^([_0-9a-zA-Z-]+/)?(wp-(content|admin|includes).*) $2 [L]
RewriteRule ^([_0-9a-zA-Z-]+/)?(.*\\.php)$ $2 [L]
RewriteRule . index.php [L]
RULES` ] );
on( '', 'plugin', 'deactivate', 'woocommerce' );
on( '', 'plugin', 'activate', 'woocommerce', '--network' );
on( '', 'theme', 'enable', 'storefront', '--network' );

// A French shop with German, and one without Polylang.
for ( const site of [ 'zwei', 'drei' ] ) {
	on( '', 'site', 'create', `--slug=${ site }`, `--title=Shop ${ site }` );
	on( site, 'option', 'update', 'WPLANG', 'fr_FR' );
	on( site, 'theme', 'activate', 'storefront' );
	php( site, 'WC_Install::install(); update_option( "woocommerce_coming_soon", "no" );' );
}
on( 'zwei', 'plugin', 'activate', 'polylang' );
php( 'zwei', `foreach ( array( array( 'Français', 'fr', 'fr_FR' ), array( 'Deutsch', 'de', 'de_DE' ) ) as $i => $l ) {
		PLL()->model->languages->add( array( 'name' => $l[0], 'slug' => $l[1], 'locale' => $l[2], 'rtl' => false, 'term_group' => $i, 'flag' => '' ) );
	}
	foreach ( array( 'force_lang' => 1, 'hide_default' => true, 'rewrite' => true, 'browser' => false, 'default_lang' => 'fr', 'redirect_lang' => true ) as $key => $value ) { PLL()->options[ $key ] = $value; }
	PLL()->options->save();` );
const create = ( site ) => Number( php( site, `$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Livre de ${ site }', 'slug' => 'livre', 'regular_price' => '7', 'description' => 'Texte du livre' ) ); echo $p->save();` ) );
const french = create( 'zwei' );
const lone = create( 'drei' );
for ( const site of [ '', 'zwei', 'drei' ] ) {
	on( site, 'rewrite', 'structure', '/%postname%/' );
	on( site, 'rewrite', 'flush' );
}
own();

// Switched on for the whole network. The rules of every site have to follow.
mark();
check( 'test data: every site has address rules', marked().length === 3, marked().join() );
on( '', 'plugin', 'activate', plugin, '--network' );
check( 'network activation: every site builds its address rules again', ! marked().length, `old rules: ${ marked().join() }` );

php( 'zwei', `foreach ( array( 'title' => 'Buch von zwei', 'long' => 'Text zum Buch' ) as $f => $v ) { LinguaCart\\Translations::save_post( ${ french }, $f, 'de', $v ); }` );
const path = ( site, id ) => php( site, `echo wp_parse_url( get_permalink( ${ id } ), PHP_URL_PATH );` );
const [ second, third ] = [ path( 'zwei', french ), path( 'drei', lone ) ];
check( 'addresses stay inside the site', second.startsWith( '/zwei/' ) && third.startsWith( '/drei/' ), `${ second } ${ third }` );

const german = second.replace( '/zwei/', '/zwei/de/' );
const [ fr, de, list, alone ] = await Promise.all( [ second, german, php( 'zwei', `echo wp_parse_url( get_post_type_archive_link( 'product' ), PHP_URL_PATH );` ).replace( '/zwei/', '/zwei/de/' ), third ].map( ( p ) => get( p ) ) );
check( 'second shop, French: the original', fr.status === 200 && h1( fr.html ) === 'Livre de zwei', `${ fr.status } ${ h1( fr.html ) }` );
check( 'second shop, German: the translation', de.status === 200 && h1( de.html ) === 'Buch von zwei' && de.html.includes( 'Text zum Buch' ), `${ de.status } ${ h1( de.html ) }` );
check( 'second shop, German: canonical', canonical( de.html ).join() === base + german, canonical( de.html ).join() );
const alternates = hreflang( de.html );
check( 'second shop: hreflang names its own languages', alternates.fr === base + second && alternates.de === base + german && ! alternates.en, JSON.stringify( alternates ) );
check( 'second shop, German: the list links to German products', list.status === 200 && list.html.includes( `href="${ base }${ german }"` ) && list.html.includes( 'Buch von zwei' ), String( list.status ) );
check( 'third shop, without Polylang: runs in its own language', alone.status === 200 && h1( alone.html ) === 'Livre de drei', `${ alone.status } ${ h1( alone.html ) }` );
check( 'third shop: no language addresses', ( await get( third.replace( '/drei/', '/drei/de/' ) ) ).status !== 200 );
const maps = await get( '/zwei/wp-sitemap.xml' );
const listed = [ ...maps.html.matchAll( /<loc>([^<]*linguacart[^<]*)<\/loc>/g ) ].map( ( m ) => m[ 1 ] );
check( 'second shop: the sitemap stays inside the site', listed.length > 0 && listed.every( ( url ) => url.startsWith( `${ base }/zwei/` ) ), listed.join() || String( maps.status ) );

const [ english, original ] = await Promise.all( [ get( '/en/produkt/testbuch/' ), get( '/produkt/testbuch/' ) ] );
check( 'first shop: still has its languages', english.status === 200 && original.status === 200 && ! hreflang( original.html ).de?.includes( '/zwei/' ), `${ english.status } ${ original.status }` );

// Code that goes through the sites. Numbers of products and orders repeat between them.
const crossed = JSON.parse( php( '', `
	$out = array( 'before' => get_permalink( ${ book } ) );
	switch_to_blog( get_id_from_blogname( 'zwei' ) );
	$out['inside'] = get_permalink( ${ french } );
	$out['translation'] = LinguaCart\\Translations::post( ${ french }, 'title', 'de' );
	restore_current_blog();
	$out['after'] = get_permalink( ${ book } );
	echo wp_json_encode( $out );` ) );
check( 'code for another site gets the addresses and texts of that one', crossed.inside === base + second && crossed.translation === 'Buch von zwei', JSON.stringify( crossed ) );
check( 'and those of its own afterwards', crossed.before === crossed.after, JSON.stringify( crossed ) );

// A page in English goes to the shop without Polylang.
const plainShop = php( '', `PLL()->curlang = PLL()->model->get_language( 'en' ); switch_to_blog( get_id_from_blogname( 'drei' ) ); echo get_permalink( ${ lone } );` );
check( 'a site without Polylang gets no language address', plainShop === base + third, plainShop );

// A translation saved from another site renews the filter numbers of its own shop.
const renewed = php( '', `$zwei = get_id_from_blogname( 'zwei' ); switch_to_blog( $zwei ); set_transient( 'filter_data-transient-version', 'old' );
	update_post_meta( ${ french }, '_linguacart_title_de', 'Neu' ); update_post_meta( ${ french }, '_linguacart_title_de', 'Buch von zwei' ); restore_current_blog();
	do_action( 'shutdown' ); switch_to_blog( $zwei ); echo get_transient( 'filter_data-transient-version' );` );
check( 'filter numbers are renewed in the shop of the translation', renewed !== 'old', renewed );

const guarded = JSON.parse( php( '', `
	$zwei = get_id_from_blogname( 'zwei' );
	$GLOBALS['wpdb']->insert( $GLOBALS['wpdb']->get_blog_prefix( $zwei ) . 'postmeta', array( 'post_id' => ${ french }, 'meta_key' => '_linguacart_before_editions', 'meta_value' => serialize( array( 'complete' => false ) ) ) );
	do_action( 'before_delete_post', ${ french }, get_post( ${ french } ) );
	switch_to_blog( $zwei ); wp_cache_flush();
	delete_post_meta( ${ french }, '_linguacart_before_editions' );
	$kept = (bool) get_post_meta( ${ french }, '_linguacart_before_editions', true );
	do_action( 'before_delete_post', ${ french }, get_post( ${ french } ) );
	delete_post_meta( ${ french }, '_linguacart_before_editions' );
	$gone = ! get_post_meta( ${ french }, '_linguacart_before_editions', true );
	restore_current_blog();
	echo wp_json_encode( array( 'kept' => $kept, 'gone' => $gone ) );` ) );
check( 'a deletion in one shop does not open the saved state of the same number in another', guarded.kept && guarded.gone, JSON.stringify( guarded ) );

// An account is shared by all sites. Its language may not exist in the shop that writes to it.
const language = php( 'zwei', `update_user_meta( 1, '_linguacart_language', 'it' );
	$m = new ReflectionMethod( LinguaCart\\Emails::class, 'known' ); echo $m->invoke( LinguaCart\\Plugin::$emails, (string) get_user_meta( 1, '_linguacart_language', true ) );` );
check( 'an account language this shop does not have: its default language', language === 'fr', language );

// Polylang switched off in one shop only.
on( 'zwei', 'plugin', 'deactivate', 'polylang' );
check( 'second shop without Polylang: no German address, the first shop keeps its own', ( await get( german ) ).status !== 200 && ( await get( '/en/produkt/testbuch/' ) ).status === 200 );
on( 'zwei', 'plugin', 'activate', 'polylang' );
on( 'zwei', 'rewrite', 'flush' );
check( 'second shop with Polylang again: the translation is back', h1( ( await get( german ) ).html ) === 'Buch von zwei' );

// The first language of a new shop, added while LinguaCart is active.
on( 'drei', 'plugin', 'activate', 'polylang' );
const added = php( 'drei', `$r = PLL()->model->languages->add( array( 'name' => 'Français', 'slug' => 'fr', 'locale' => 'fr_FR', 'rtl' => false, 'term_group' => 0, 'flag' => '' ) ); echo is_wp_error( $r ) ? $r->get_error_message() : 'added';` );
check( 'first language added by WP-CLI', added === 'added', added );
on( 'drei', 'plugin', 'deactivate', 'polylang' );

// Feeds are public files in each site's own upload directory, including sites without Polylang.
const feedOptions = {};
const feedFiles = {};
const feedLanguage = { '': 'de', zwei: 'fr', drei: 'fr' };
for ( const site of Object.keys( sites ) ) {
	feedOptions[ site ] = php( site, `echo base64_encode( wp_json_encode( get_option( 'linguacart_product_feed', null ) ) ); update_option( 'linguacart_product_feed', 'yes' );` );
	const response = await get( `/${ site ? site + '/' : '' }?linguacart_feed=${ feedLanguage[ site ] }` );
	check( `network feed of ${ site || 'first' } is built`, response.status === 200 && response.html.includes( '<rss' ) );
	feedFiles[ site ] = JSON.parse( php( site, `$u = wp_upload_dir( null, false ); echo wp_json_encode( array_map( static fn( $f ) => str_replace( $u[ 'basedir' ], $u[ 'baseurl' ], $f ), glob( $u[ 'basedir' ] . '/linguacart-feed/*.xml' ) ) );` ) );
	check( `network feed of ${ site || 'first' } has its own files`, feedFiles[ site ].length > 0 && ( await Promise.all( feedFiles[ site ].map( ( url ) => get( url.replace( base, '' ) ) ) ) ).every( ( response ) => response.status === 200 ) );
}

// Switched off for the whole network, then deleted. Each shop decides on its data.
mark();
on( '', 'plugin', 'deactivate', plugin, '--network' );
check( 'network deactivation: every site builds its address rules again', ! marked().length, `old rules: ${ marked().join() }` );
const answers = await Promise.all( [ get( '/en/produkt/testbuch/' ), get( german ), get( '/produkt/testbuch/' ), get( second ) ] );
check( 'network deactivation: no language addresses, the shops run', answers[ 0 ].status !== 200 && answers[ 1 ].status !== 200 && answers[ 2 ].status === 200 && answers[ 3 ].status === 200, answers.map( ( a ) => a.status ).join() );

for ( const [ site, files ] of Object.entries( feedFiles ) ) {
	check( `network deactivation removes static feeds of ${ site || 'first' }`, php( site, `$u = wp_upload_dir( null, false ); echo count( glob( $u[ 'basedir' ] . '/linguacart-feed/*.xml*' ) );` ) === '0'
		&& ( await Promise.all( files.map( ( url ) => get( url.replace( base, '' ) ) ) ) ).every( ( response ) => response.status !== 200 ) );
}
on( '', 'plugin', 'activate', plugin, '--network' );
for ( const site of Object.keys( sites ) ) {
	const response = await get( `/${ site ? site + '/' : '' }?linguacart_feed=${ feedLanguage[ site ] }` );
	check( `network reactivation rebuilds the feed of ${ site || 'first' }`, response.status === 200 && response.html.includes( '<rss' ) );
	php( site, `$value = json_decode( base64_decode( '${ feedOptions[ site ] }' ), true ); if ( null === $value ) { delete_option( 'linguacart_product_feed' ); } else { update_option( 'linguacart_product_feed', $value ); }` );
}
on( '', 'plugin', 'deactivate', plugin, '--network' );

const data = ( site ) => Number( php( site, `global $wpdb; echo $wpdb->get_var( "SELECT ( SELECT COUNT(*) FROM {$wpdb->postmeta} WHERE meta_key LIKE '\\\\_linguacart\\\\_title%' ) + ( SELECT COUNT(*) FROM {$wpdb->options} WHERE option_name = 'linguacart_brand_base' )" );` ) );
php( '', `add_post_meta( ${ simple }, '_linguacart_title_en', 'Kept' );` );
php( 'zwei', `update_option( 'linguacart_delete_data', 'yes' );` );
const held = data( '' );
check( 'test data: both shops have data', held > 0 && data( 'zwei' ) > 0, `${ held } ${ data( 'zwei' ) }` );
on( '', 'plugin', 'uninstall', plugin );
check( 'deleted: only the shop that chose so loses its data', data( '' ) === held && data( 'zwei' ) === 0, `${ data( '' ) } of ${ held }, ${ data( 'zwei' ) }` );
check( 'deleted: the language of accounts stays, all shops share it', php( '', `echo get_user_meta( 1, '_linguacart_language', true );` ) === 'it' );
const log = shell( [ 'sh', '-c', 'grep -iE "linguacart|Fatal" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
done();
