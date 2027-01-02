// The plugin as a ZIP: update, deactivation, deletion with and without its data, first installation.
// Started by scripts/check-lifecycle.sh, in a fresh shop without the plugin.
import { base, wp, php, shell, seed, check, done, send, get } from './lib.mjs';

const { book, simple, bound, brand } = seed();
const install = ( zip ) => wp( 'plugin', 'install', `/tmp/zips/${ zip }.zip`, '--force', '--activate' );
const present = () => shell( [ 'sh', '-c', 'ls -d /var/www/html/wp-content/plugins/linguacart-for-woocommerce 2>/dev/null || true' ] ).trim() !== '';
// Everything that belongs to the shop and not to the plugin.
// Without the debug log source of an order: WooCommerce removes it in the background, minutes after the order.
// Without WordPress fallback menus (wp_navigation), created on the first navigation block render.
const shop = () => php( `global $wpdb; wp_cache_flush(); $own = "NOT LIKE '%linguacart%'"; $skip = "NOT IN ('_edit_lock','_edit_last','total_sales')"; $part = array();
	$part['posts'] = $wpdb->get_results( "SELECT ID, post_title, post_excerpt, post_content, post_name, post_status, post_parent, post_type FROM {$wpdb->posts} WHERE post_type NOT IN ('revision','customize_changeset','wp_navigation') ORDER BY ID" );
	$part['postmeta'] = $wpdb->get_results( "SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_key $own AND meta_key $skip ORDER BY meta_id" );
	$part['terms'] = $wpdb->get_results( "SELECT t.term_id, t.name, t.slug, x.taxonomy, x.description, x.count FROM {$wpdb->terms} t JOIN {$wpdb->term_taxonomy} x USING ( term_id ) ORDER BY t.term_id" );
	$part['relations'] = $wpdb->get_results( "SELECT object_id, term_taxonomy_id FROM {$wpdb->term_relationships} ORDER BY 1, 2" );
	$part['attributes'] = $wpdb->get_results( "SELECT * FROM {$wpdb->prefix}woocommerce_attribute_taxonomies" );
	$part['orders'] = $wpdb->get_results( "SELECT id, status, total_amount, billing_email FROM {$wpdb->prefix}wc_orders ORDER BY id" );
	$part['ordermeta'] = $wpdb->get_results( "SELECT order_id, meta_key, meta_value FROM {$wpdb->prefix}wc_orders_meta WHERE meta_key NOT LIKE '%debug_log_source%' ORDER BY id" );
	$part['lines'] = $wpdb->get_results( "SELECT i.order_id, i.order_item_name, m.meta_key, m.meta_value FROM {$wpdb->prefix}woocommerce_order_items i JOIN {$wpdb->prefix}woocommerce_order_itemmeta m USING ( order_item_id ) ORDER BY m.meta_id" );
	$part['settings'] = $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name REGEXP '^(woocommerce_(currency|default_country|permalinks|calc_taxes|.*_page_id|.*_settings)|page_on_front|show_on_front|permalink_structure|polylang)$' ORDER BY option_name" );
	echo wp_json_encode( array_map( fn( $rows ) => md5( wp_json_encode( $rows ) ) . ' ' . count( $rows ), $part ) );` );
const plugin = () => php( `global $wpdb; wp_cache_flush(); $rows = array();
	foreach ( array( 'postmeta' => 'post_id', 'termmeta' => 'term_id' ) as $table => $id ) { $rows[] = $wpdb->get_results( "SELECT $id, meta_key, meta_value FROM {$wpdb->$table} WHERE meta_key LIKE '\\\\_linguacart%' ORDER BY meta_id" ); }
	$rows[] = $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name LIKE 'linguacart\\\\_%' AND option_name <> 'linguacart_brand_base' ORDER BY option_name" );
	echo wp_json_encode( array( 'digest' => md5( wp_json_encode( $rows ) ), 'counts' => array_map( 'count', $rows ) ) );` );
const works = async ( when ) => {
	const english = await get( '/en/produkt/testbuch/' );
	check( `${ when }: the English product page is translated`, english.status === 200 && english.html.includes( 'Test book' ) && english.html.includes( 'Long text of the' ), String( english.status ) );
	const [ list, german, brandPage ] = await Promise.all( [ get( '/en/shop/' ), get( '/produkt/testbuch/' ), get( php( `echo wp_parse_url( get_term_link( ${ brand } ), PHP_URL_PATH );` ).trim() ) ] );
	check( `${ when }: shop, brand and German page answer`, list.status === 200 && list.html.includes( 'Test book' ) && german.status === 200 && german.html.includes( 'Langtext zum Testbuch' ) && brandPage.status === 200, [ list, german, brandPage ].map( ( r ) => r.status ).join() );
};
const plain = async ( when ) => {
	const [ english, german, cart ] = await Promise.all( [ get( '/en/produkt/testbuch/' ), get( '/produkt/testbuch/' ), get( '/cart/' ) ] );
	check( `${ when }: the shop runs in its default language, without the language addresses`, english.status !== 200 && german.status === 200 && german.html.includes( 'Testbuch' ) && cart.status === 200, [ english, german, cart ].map( ( r ) => r.status ).join() );
};
const buy = async ( id, lang ) => {
	const headers = { 'Content-Type': 'application/json', 'Cart-Token': ( await send( '/wp-json/wc/store/v1/cart' ) ).headers.get( 'cart-token' ) };
	const ask = async ( path, body ) => ( await send( `/wp-json/wc/store/v1${ path }?lang=${ lang }`, { method: 'POST', headers, body: JSON.stringify( body ) } ) ).json();
	await ask( '/cart/add-item', { id, quantity: 1 } );
	const address = { first_name: 'Test', last_name: 'Kunde', address_1: '1 rue du Test', postcode: '1111', city: 'Testville', country: 'LU' };
	return ( await ask( '/checkout', { billing_address: { ...address, email: 'kunde@example.com' }, shipping_address: address, payment_method: 'bacs' } ) ).order_id;
};

check( 'the shop starts without the plugin', ! present() );
const untouched = shop();

// An update from the state before, in a shop that has used it.
install( 'previous' );
wp( 'linguacart', 'editions', 'setup' );
wp( 'linguacart', 'editions', 'convert', String( simple ), '--language=de', '--attributes=pa_format=e-book', '--apply' );
php( `update_option( 'linguacart_detail_delivery', '3–5 Werktage' ); LinguaCart\\ShopTexts::save( 'linguacart_detail_delivery', 'en', '3–5 working days' ); LinguaCart\\Details::save( ${ bound }, 'manufacturer', '', "Testverlag\\nTestville" );` );
const order = await buy( bound, 'en' );
check( 'an order is placed with the state before', order > 0 );
const told = () => php( `$o = wc_get_order( ${ order } ); echo $o->get_meta( '_linguacart_language' ), ' ', implode( array_map( fn( $i ) => $i->get_meta( 'linguacart_delivery_time' ), $o->get_items() ) );` );
check( 'it has language and delivery time', told() === 'en 3–5 working days', told() );
const [ data, texts ] = [ shop(), plugin() ];
install( 'linguacart-for-woocommerce' );
await works( 'after the update' );
check( 'after the update: shop data are unchanged', shop() === data, `${ data } ${ shop() }` );
check( 'after the update: translations, editions and settings are unchanged', plugin() === texts, `${ texts } ${ plugin() }` );
check( 'after the update: the export knows them', wp( 'linguacart', 'translations', 'export' ).includes( 'Test book' ) );
const second = await buy( bound, 'fr' );
check( 'after the update: an order is placed', second > 0 );
const [ used, usedTexts ] = [ shop(), plugin() ];

// Deactivation and back.
wp( 'plugin', 'deactivate', 'linguacart-for-woocommerce' );
await plain( 'deactivated' );
check( 'deactivated: nothing is lost', shop() === used && plugin() === usedTexts );
wp( 'plugin', 'activate', 'linguacart-for-woocommerce' );
await works( 'activated again' );

// Deletion keeps everything unless the shop has chosen otherwise.
wp( 'plugin', 'uninstall', 'linguacart-for-woocommerce', '--deactivate' );
check( 'deleted: the files are gone', ! present() );
await plain( 'deleted' );
check( 'deleted: shop data and translations are still there', shop() === used && plugin() === usedTexts, `${ usedTexts } ${ plugin() }` );
install( 'linguacart-for-woocommerce' );
await works( 'installed again' );

// Deletion with its data. A conversion that is not complete keeps what the book had.
php( `update_option( 'linguacart_delete_data', 'yes' ); $GLOBALS['wpdb']->insert( $GLOBALS['wpdb']->postmeta, array( 'post_id' => ${ book }, 'meta_key' => '_linguacart_before_editions', 'meta_value' => serialize( array( 'complete' => false, 'files' => 'kept' ) ) ) );
	add_post_meta( ${ book }, '_linguacart_language', 'en' );` );
wp( 'plugin', 'uninstall', 'linguacart-for-woocommerce', '--deactivate' );
const left = JSON.parse( php( `global $wpdb; wp_cache_flush(); echo wp_json_encode( array( $wpdb->get_col( "SELECT meta_key FROM {$wpdb->postmeta} WHERE meta_key LIKE '\\\\_linguacart%' ORDER BY meta_key" ), (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$wpdb->termmeta} WHERE meta_key LIKE '\\\\_linguacart%'" ), $wpdb->get_col( "SELECT option_name FROM {$wpdb->options} WHERE option_name LIKE 'linguacart\\\\_%'" ) ) );` ) );
check( 'deleted with its data: only the language of orders and an unfinished conversion stay', JSON.stringify( left ) === JSON.stringify( [ [ '_linguacart_before_editions', '_linguacart_language' ], 0, [] ] ), JSON.stringify( left ) );
check( 'deleted with its data: products, prices, files, terms, orders and settings are unchanged', shop() === used, `${ used } ${ shop() }` );
check( 'deleted with its data: orders keep language and delivery time', told() === 'en 3–5 working days', told() );
await plain( 'deleted with its data' );
php( `delete_post_meta( ${ book }, '_linguacart_before_editions' ); delete_post_meta( ${ book }, '_linguacart_language' );` );

// A first installation: nothing is changed by itself.
install( 'linguacart-for-woocommerce' );
const first = await get( '/en/produkt/testbuch/' );
check( 'first installation: language addresses work, texts are the originals', first.status === 200 && first.html.includes( 'Langtext zum Testbuch' ), String( first.status ) );
check( 'first installation: shop data are unchanged', shop() === used, `${ used } ${ shop() }` );
check( 'the products are still those of the start', JSON.parse( untouched ).attributes !== undefined && php( `echo wc_get_product( ${ bound } )->get_price(), ' ', wc_get_product( ${ book } )->get_type();` ) === '12 variable' );
const log = shell( [ 'sh', '-c', 'grep -iE "linguacart|Fatal" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
done();
