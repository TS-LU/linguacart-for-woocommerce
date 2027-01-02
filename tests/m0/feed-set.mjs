// The product feed per language and two languages bought together. Works on its own books and removes them again.
import { base, prefixes, wp, php, get, check, done, launch, signIn } from './lib.mjs';
import { devices } from './editions-lib.mjs';

// Only what is on the screen, with the given part at the top.
const shot = async ( page, name, selector ) => {
	if ( process.env.SHOTS ) {
		await page.locator( selector ).first().evaluate( ( element ) => window.scrollTo( 0, element.getBoundingClientRect().top + window.scrollY - 90 ) );
		await page.waitForTimeout( 600 );
		await page.screenshot( { path: `${ process.env.SHOTS }/${ name }.png` } );
	}
};

const savedOptions = php( `$before = array(); foreach ( array( 'linguacart_product_feed', 'linguacart_feed_downloads', 'linguacart_bundle', 'linguacart_bundle_discount', 'woocommerce_coming_soon' ) as $key ) { $before[$key] = get_option( $key, null ); } echo base64_encode( wp_json_encode( $before ) );` ).trim();
const savedFiles = php( `$u = wp_upload_dir( null, false ); $files = array(); foreach ( (array) glob( $u['basedir'] . '/linguacart-feed/*.xml*' ) as $file ) { $files[basename( $file )] = array( base64_encode( file_get_contents( $file ) ), filemtime( $file ) ); } echo base64_encode( wp_json_encode( $files ) );` ).trim();
wp( 'linguacart', 'editions', 'setup' );
const data = JSON.parse( php( `
	$attribute_of = static function ( $taxonomy, $values ) {
		$attribute = new WC_Product_Attribute();
		$attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) );
		$attribute->set_name( $taxonomy );
		$attribute->set_options( array_map( static fn( $value ) => get_term_by( 'slug', $value, $taxonomy )->term_id, $values ) );
		$attribute->set_visible( true );
		$attribute->set_variation( true );
		return $attribute;
	};
	$book = new WC_Product_Variable();
	$book->set_props( array( 'name' => 'Feedbuch', 'slug' => 'feedbuch', 'short_description' => 'Ein <b>Buch</b> & mehr.' ) );
	$book->set_attributes( array( $attribute_of( 'pa_book-language', array( 'de', 'en', 'fr', 'it' ) ), $attribute_of( 'pa_format', array( 'e-book' ) ) ) );
	$book->save();
	$ids = array();
	foreach ( array( 'de' => '10', 'en' => '8', 'fr' => '10', 'it' => '10' ) as $language => $price ) {
		$edition = new WC_Product_Variation();
		$edition->set_parent_id( $book->get_id() );
		$edition->set_attributes( array( 'pa_book-language' => $language, 'pa_format' => 'e-book' ) );
		$edition->set_regular_price( $price );
		$edition->set_virtual( true );
		if ( 'de' === $language ) {
			$edition->set_global_unique_id( '3-16-148410-X' );
			$edition->set_sku( 'FEED-DE' );
		}
		if ( 'fr' === $language ) {
			$edition->set_stock_status( 'outofstock' );
		}
		if ( 'it' === $language ) {
			$edition->set_sale_price( '7' );
		}
		$edition->save();
		$ids[ $language ] = $edition->get_id();
	}
	update_post_meta( $book->get_id(), '_linguacart_title_fr', 'Livre du flux' );
	$quiet = new WC_Product_Simple();
	$quiet->set_props( array( 'name' => 'Versteckt', 'regular_price' => '5', 'catalog_visibility' => 'hidden' ) );
	$quiet->save();
	$free = new WC_Product_Simple();
	$free->set_props( array( 'name' => 'Geschenkt', 'regular_price' => '0' ) );
	$free->save();
	$locked = new WC_Product_Simple();
	$locked->set_props( array( 'name' => 'Verschlossen', 'regular_price' => '5' ) );
	$locked->save();
	wp_update_post( array( 'ID' => $locked->get_id(), 'post_password' => 'geheim' ) );
	echo wp_json_encode( array( 'book' => $book->get_id(), 'editions' => $ids, 'quiet' => $quiet->get_id(), 'free' => $free->get_id(), 'locked' => $locked->get_id() ) );` ) );

const options = ( values ) => Object.entries( values ).forEach( ( [ name, value ] ) => wp( 'option', 'update', name, value ) );
const address = ( lang ) => `/?linguacart_feed=${ lang }`;
const feed = async ( lang ) => {
	const { status, html } = await get( address( lang ) );
	const items = Object.fromEntries( [ ...html.matchAll( /<item>(.*?)<\/item>/gs ) ].map( ( [ , item ] ) => {
		const fields = Object.fromEntries( [ ...item.matchAll( /<g:(\w+)>(.*?)<\/g:\1>/gs ) ].map( ( [ , name, value ] ) => [ name, value ] ) );
		return [ fields.id, fields ];
	} ) );
	return { status, xml: html, items };
};
const fresh = () => php( '\\LinguaCart\\Feed::delete_files();' );
const browser = await launch();
const page1 = `${ base }${ prefixes.de }/produkt/feedbuch/`;

try {
	options( { linguacart_product_feed: 'no', linguacart_bundle: 'no', linguacart_bundle_discount: '' } );
	const off = await get( address( 'de' ) );
	check( 'feed switched off: the address shows the shop', ! off.html.includes( '<rss' ) );
	let context = await browser.newContext( { ...devices.pc, javaScriptEnabled: false } );
	let page = await context.newPage();
	await page.goto( page1 );
	check( 'set switched off: no offer', await page.locator( '.linguacart-set' ).count() === 0 );

	options( { linguacart_product_feed: 'yes' } );
	php( `delete_option( 'linguacart_feed_downloads' );` );
	fresh();
	check( 'e-books are not listed from the start', Object.keys( ( await feed( 'de' ) ).items ).every( ( key ) => key !== 'FEED-DE' && ! Object.values( data.editions ).some( ( edition ) => key === `wc-${ edition }` ) ) );
	options( { linguacart_feed_downloads: 'yes' } );
	const de = await feed( 'de' );
	check( 'feed is well formed', 'ok' === php( `$x = simplexml_load_string( file_get_contents( 'http://127.0.0.1:${ new URL( base ).port }/?linguacart_feed=de' ) ); echo $x ? 'ok' : 'no';` ), de.xml.slice( 0, 200 ) );
	const id = ( lang ) => ( lang === 'de' ? 'FEED-DE' : `wc-${ data.editions[ lang ] }` );
	const german = de.items[ id( 'de' ) ] || {};
	check( 'an item per edition, with group and price', german.item_group_id === `wc-${ data.book }` && /^10\.00 [A-Z]{3}$/.test( german.price ) && german.condition === 'new', JSON.stringify( german ) );
	check( 'ISBN-10 given as ISBN-13', german.gtin === '9783161484100', german.gtin );
	const missing = de.items[ id( 'en' ) ] || {};
	check( 'ISBN only missing: nothing claimed', missing.id !== undefined && missing.gtin === undefined && missing.identifier_exists === undefined, JSON.stringify( missing ) );
	check( 'title and description as plain text', german.title.startsWith( 'Feedbuch – ' ) && german.description === 'Ein Buch &amp; mehr.', `${ german.title } | ${ german.description }` );
	check( 'in stock and out of stock', german.availability === 'in_stock' && de.items[ id( 'fr' ) ].availability === 'out_of_stock' );
	check( 'sale price beside the regular one', /^10\.00/.test( de.items[ id( 'it' ) ].price ) && /^7\.00/.test( de.items[ id( 'it' ) ].sale_price ) );
	check( 'hidden, free and password-protected products left out', ! de.items[ `wc-${ data.locked }` ] && ! de.items[ `wc-${ data.quiet }` ] && ! de.items[ `wc-${ data.free }` ] );
	const fr = await feed( 'fr' );
	const french = fr.items[ id( 'de' ) ] || {};
	check( 'the French feed has French titles and addresses', french.title.startsWith( 'Livre du flux' ) && french.link.startsWith( `${ base }${ prefixes.fr }/` ), `${ french.title } ${ french.link }` );
	const linked = await get( ( french.link || base ).replace( base, '' ).replaceAll( '&amp;', '&' ) );
	check( 'the address of an item answers', linked.status === 200, `${ linked.status } ${ french.link }` );

	// Not purchasable, and pre-orders within and beyond a year.
	php( `update_post_meta( ${ data.editions.en }, '_price', '' ); update_post_meta( ${ data.editions.en }, '_regular_price', '' ); wc_delete_product_transients( ${ data.book } );` );
	check( 'a price change waits for the next build', ( await feed( 'de' ) ).items[ id( 'en' ) ] !== undefined );
	fresh();
	check( 'without a price: not listed', ( await feed( 'de' ) ).items[ id( 'en' ) ] === undefined );
	php( `update_post_meta( ${ data.editions.en }, '_price', '8' ); update_post_meta( ${ data.editions.en }, '_regular_price', '8' ); wc_delete_product_transients( ${ data.book } );
		update_option( 'linguacart_feed_test', array( ${ data.editions.de } => time() + MONTH_IN_SECONDS, ${ data.editions.en } => time() + 2 * YEAR_IN_SECONDS ) );
		@mkdir( WPMU_PLUGIN_DIR );
		file_put_contents( WPMU_PLUGIN_DIR . '/linguacart-test-preorder.php', "<?php add_filter( 'linguacart_preorder_date', fn( \\$date, \\$product ) => get_option( 'linguacart_feed_test', array() )[ \\$product->get_id() ] ?? \\$date, 10, 2 );" );` );
	fresh();
	const early = await feed( 'de' );
	check( 'pre-order with its date', early.items[ id( 'de' ) ].availability === 'preorder' && /^\d{4}-\d\d-\d\dT\d\d:\d\d[+-]\d{4}$/.test( early.items[ id( 'de' ) ].availability_date ), JSON.stringify( early.items[ id( 'de' ) ] ) );
	check( 'more than a year ahead: not announced', early.items[ id( 'en' ) ].availability === 'out_of_stock' );
	php( `unlink( WPMU_PLUGIN_DIR . '/linguacart-test-preorder.php' ); delete_option( 'linguacart_feed_test' );` );
	// The box as the form of an edition sends it.
	php( `wp_set_current_user( 1 );
		$_POST = array( 'linguacart_no_gtin' => array( 0 => 'yes' ) );
		$edition = wc_get_product( ${ data.editions.en } );
		( new \\LinguaCart\\EditionsAdmin( new \\LinguaCart\\PolylangProvider() ) )->save_variation( $edition, 0 );
		$edition->save();` );
	fresh();
	check( 'declared to have no number: said so', ( await feed( 'de' ) ).items[ id( 'en' ) ].identifier_exists === 'no' );
	options( { linguacart_feed_downloads: 'no' } );
	check( 'downloads can be left out again', ( await feed( 'de' ) ).items[ id( 'de' ) ] === undefined );
	options( { linguacart_feed_downloads: 'yes' } );
	check( 'unknown language: no feed', ( await get( address( 'xx' ) ) ).status === 404 );

	const files = () => JSON.parse( php( `$upload = wp_upload_dir( null, false ); $files = array();
		foreach ( (array) glob( $upload['basedir'] . '/linguacart-feed/*.xml*' ) as $file ) { $files[] = str_replace( $upload['basedir'], $upload['baseurl'], $file ); } echo wp_json_encode( $files );` ) );
	const reachable = async ( urls ) => Promise.all( urls.map( ( url ) => get( url.replace( base, '' ) ) ) );
	await feed( 'de' ); await feed( 'fr' );
	const publicFiles = files();
	check( 'built feeds can also be read at their upload addresses', publicFiles.length >= 2 && ( await reachable( publicFiles ) ).every( ( response ) => response.status === 200 && response.html.includes( '<rss' ) ) );
	// The initial add and a later update both have to revoke static files, including unfinished builds.
	for ( const mode of [ 'add', 'update' ] ) {
		if ( mode === 'add' ) { php( `delete_option( 'woocommerce_coming_soon' );` ); }
		php( `$upload = wp_upload_dir( null, false ); file_put_contents( $upload['basedir'] . '/linguacart-feed/de-old.xml.test.part', 'unfinished' ); update_option( 'woocommerce_coming_soon', 'yes' );` );
		check( `${ mode } Coming soon: no completed or partial feed files remain`, files().length === 0 );
		check( `${ mode } Coming soon: old upload addresses are unreachable`, ( await reachable( publicFiles ) ).every( ( response ) => response.status !== 200 ) );
		check( `${ mode } Coming soon: feed endpoint returns no feed`, ( await feed( 'de' ) ).status === 404 );
		options( { woocommerce_coming_soon: 'no' } );
		check( 'reopening builds each requested language again', ( await feed( 'de' ) ).status === 200 && ( await feed( 'fr' ) ).status === 200 && files().length === 2 );
	}
	fresh();
	const interrupted = php( `add_filter( 'linguacart_feed_item', static function ( $data ) { update_option( 'woocommerce_coming_soon', 'yes' ); return $data; } );
		$method = new ReflectionMethod( LinguaCart\\Feed::class, 'file' ); echo $method->invoke( new LinguaCart\\Feed( new LinguaCart\\PolylangProvider() ), 'de' );` );
	check( 'Coming soon during a build cannot republish its removed partial file', interrupted === '' && files().length === 0 );
	options( { woocommerce_coming_soon: 'no' } );
	await feed( 'de' ); await feed( 'fr' );

	wp( 'plugin', 'deactivate', 'linguacart-for-woocommerce' );
	try {
		check( 'deactivation removes all feed files and their public addresses', files().length === 0 && ( await reachable( publicFiles ) ).every( ( response ) => response.status !== 200 ) );
		check( 'deactivated feed endpoint publishes nothing', ! ( await get( address( 'de' ) ) ).html.includes( '<rss' ) );
	} finally {
		wp( 'plugin', 'activate', 'linguacart-for-woocommerce' );
	}
	check( 'reactivation keeps the setting and rebuilds on demand', ( await feed( 'de' ) ).status === 200 && ( await feed( 'fr' ) ).status === 200 );

	check( 'every German text also for shops that say "Sie"', 'same|Bitte wählen Sie zwei verschiedene Sprachen.' === php( `$read = static fn( $locale ) => include WP_PLUGIN_DIR . "/linguacart-for-woocommerce/languages/linguacart-for-woocommerce-$locale.l10n.php";
		echo array_keys( $read( 'de_DE' )['messages'] ) === array_keys( $read( 'de_DE_formal' )['messages'] ) ? 'same' : 'differ', '|';
		unload_textdomain( 'linguacart-for-woocommerce' );
		load_textdomain( 'linguacart-for-woocommerce', WP_PLUGIN_DIR . '/linguacart-for-woocommerce/languages/linguacart-for-woocommerce-de_DE_formal.mo', 'de_DE_formal' );
		echo translate( 'Please choose two different languages.', 'linguacart-for-woocommerce' );` ) );

	// Two languages together.
	options( { linguacart_bundle: 'yes' } );
	await page.goto( page1 );
	check( 'the offer without a discount names none', await page.locator( '.linguacart-set' ).count() === 1 && await page.locator( '.linguacart-set-offer' ).count() === 0 );
	options( { linguacart_bundle_discount: '10' } );
	await page.goto( page1 );
	check( 'the offer names the discount', ( await page.locator( '.linguacart-set-offer' ).innerText() ).includes( '10' ) );
	check( 'two languages preselected, none that is sold out', await page.locator( '.linguacart-set select' ).first().inputValue() === String( data.editions.de )
		&& await page.locator( '.linguacart-set select' ).nth( 1 ).inputValue() !== String( data.editions.de )
		&& await page.locator( `.linguacart-set option[value="${ data.editions.fr }"]` ).count() === 0 );
	await shot( page, 'set-pc', '.variations_form' );
	const phone = await browser.newContext( { ...devices.phone, javaScriptEnabled: false } );
	const small = await phone.newPage();
	await small.goto( page1 );
	await shot( small, 'set-phone', '.linguacart-set' );
	await phone.close();

	await page.locator( '.linguacart-set select' ).nth( 1 ).selectOption( String( data.editions.de ) );
	await page.click( '.linguacart-set button' );
	check( 'twice the same language is refused', await page.locator( '.woocommerce-error, .wc-block-components-notice-banner.is-error' ).count() > 0 );
	await page.locator( '.linguacart-set select' ).nth( 1 ).selectOption( String( data.editions.en ) );
	const cart = async () => page.evaluate( async () => ( await fetch( '/?rest_route=/wc/store/v1/cart' ) ).json() );
	// The same again with scripts on, for the calls to the cart.
	await context.close();
	context = await browser.newContext( devices.pc );
	page = await context.newPage();
	await page.goto( page1 );
	await page.locator( '.linguacart-set select' ).nth( 1 ).selectOption( String( data.editions.en ) );
	await page.click( '.linguacart-set button' );
	let now = await cart();
	const total = () => Number( now.totals.total_items ) + Number( now.totals.total_items_tax );
	check( 'both in the cart, 10 % off both', now.items.length === 2 && total() === 1620, JSON.stringify( now.totals ) );
	check( 'each line says why', now.items.every( ( item ) => item.item_data.some( ( line ) => String( line.value ).includes( '10' ) ) ) );
	const mini = async () => page.evaluate( async () => ( await ( await fetch( '/?wc-ajax=get_refreshed_fragments', { method: 'POST' } ) ).json() ).fragments[ 'div.widget_shopping_cart_content' ] );
	const fragment = await mini();
	check( 'the classic mini cart shows the reduced prices', /9[.,]00/.test( fragment ) && /7[.,]20/.test( fragment ), fragment.replace( /<[^>]*>|\s+/g, ' ' ) );
	const change = async ( path, body ) => page.evaluate( async ( [ path, body ] ) => {
		const first = await fetch( '/?rest_route=/wc/store/v1/cart' );
		return ( await fetch( '/?rest_route=/wc/store/v1/cart/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Nonce: first.headers.get( 'Nonce' ) }, body: JSON.stringify( body ) } ) ).json();
	}, [ path, body ] );
	const de_key = now.items.find( ( item ) => item.id === data.editions.de ).key;
	now = await change( 'update-item', { key: de_key, quantity: 3 } );
	check( 'one pair only: three German, one English', total() === 3000 + 800 - 180, String( total() ) );
	now = await change( 'remove-item', { key: de_key } );
	check( 'without a partner the discount goes', total() === 800 && now.items[ 0 ].item_data.length === 0, String( total() ) );
	now = await change( 'add-item', { id: data.editions.de, quantity: 1 } );
	check( 'added on their own they count as well', total() === 1620, String( total() ) );

	// The order, the report and a refund.
	const sale = JSON.parse( php( `
		wc_load_cart();
		WC()->cart->empty_cart();
		WC()->cart->add_to_cart( ${ data.book }, 1, ${ data.editions.de } );
		WC()->cart->add_to_cart( ${ data.book }, 1, ${ data.editions.en } );
		WC()->cart->calculate_totals();
		$order = wc_get_order( WC()->checkout()->create_order( array( 'payment_method' => 'bacs' ) ) );
		$lines = array();
		foreach ( $order->get_items() as $item ) {
			$lines[] = array( (float) $item->get_total() + (float) $item->get_total_tax(), (string) $item->get_meta( 'linguacart_set_discount' ) );
		}
		$order->set_date_created( '2019-05-01 12:00:00' );
		$order->set_status( 'completed' );
		$order->save();
		echo wp_json_encode( array( 'order' => $order->get_id(), 'total' => (float) $order->get_total(), 'lines' => $lines ) );
		WC()->cart->empty_cart();` ) );
	check( 'the order keeps prices and the reason', sale.total === 16.2 && sale.lines.every( ( line ) => line[ 1 ] === '10' ), JSON.stringify( sale ) );
	check( 'many copies are paired quickly', '5000,5000' === php( `echo implode( ',', \\LinguaCart\\Bundle::pairs( array( 'a' => array( 'book' => 1, 'language' => 'de', 'price' => 2, 'quantity' => 100000 ), 'b' => array( 'book' => 1, 'language' => 'en', 'price' => 2, 'quantity' => 5000 ) ) ) );` ) );
	check( 'three languages: as many pairs as possible, per book', '4' === php( `echo array_sum( \\LinguaCart\\Bundle::pairs( array( 'a' => array( 'book' => 1, 'language' => 'de', 'price' => 2, 'quantity' => 1 ), 'b' => array( 'book' => 1, 'language' => 'en', 'price' => 2, 'quantity' => 2 ), 'c' => array( 'book' => 1, 'language' => 'fr', 'price' => 2, 'quantity' => 2 ), 'd' => array( 'book' => 2, 'language' => 'de', 'price' => 2, 'quantity' => 4 ) ) ) );` ) );
	const three = php( `
		$line = static fn( $language, $price ) => array( 'book' => 1, 'language' => $language, 'price' => $price, 'quantity' => 1 );
		$lines = array( 'a' => $line( 'de', 4.99 ), 'b' => $line( 'en', 3.33 ), 'c' => $line( 'fr', 9.99 ) );
		$seen = array();
		foreach ( array( 'abc', 'acb', 'bac', 'bca', 'cab', 'cba' ) as $order ) {
			$cart = array();
			foreach ( str_split( $order ) as $key ) {
				$cart[ $key ] = $lines[ $key ];
			}
			$found = \\LinguaCart\\Bundle::pairs( $cart );
			ksort( $found );
			$seen[ implode( ',', array_keys( $found ) ) ] = true;
		}
		echo implode( '|', array_keys( $seen ) );` );
	check( 'three languages: the dearer two, in any order of the cart', three === 'a,c', three );
	options( { linguacart_bundle: 'no' } );
	const meta = php( `foreach ( wc_get_order( ${ sale.order } )->get_items() as $item ) { echo wp_strip_all_tags( wc_display_item_meta( $item, array( 'echo' => false ) ) ); }` );
	check( 'offer switched off: old orders still name it', meta.includes( '10' ) && ! meta.includes( 'linguacart_set_discount' ), meta );
	php( `wc_get_order( ${ sale.order } )->delete( true );` );
	await context.close();
	if ( process.env.SHOTS ) {
		const admin = await browser.newContext( devices.pc );
		const settings = await admin.newPage();
		await signIn( settings );
		await settings.goto( `${ base }/wp-admin/admin.php?page=wc-settings&tab=products&section=linguacart_editions` );
		await shot( settings, 'settings', '#linguacart_bundle' );
		await admin.close();
	}
} finally {
	options( { linguacart_product_feed: 'no', linguacart_bundle: 'no', linguacart_bundle_discount: '' } );
	php( `
		delete_option( 'linguacart_feed_downloads' );
		@unlink( WPMU_PLUGIN_DIR . '/linguacart-test-preorder.php' );
		delete_option( 'linguacart_feed_test' );
		\\LinguaCart\\Feed::delete_files();
		foreach ( array( ${ data.book }, ${ data.quiet }, ${ data.free }, ${ data.locked } ) as $id ) {
			$product = wc_get_product( $id );
			foreach ( $product->get_children() as $child ) {
				wc_get_product( $child )->delete( true );
			}
			$product->delete( true );
		}` );
	php( `foreach ( json_decode( base64_decode( '${ savedOptions }' ), true ) as $key => $value ) { if ( null === $value ) { delete_option( $key ); } else { update_option( $key, $value ); } }` );
	php( `$u = wp_upload_dir( null, false ); $directory = $u['basedir'] . '/linguacart-feed/'; LinguaCart\\Feed::delete_files();
		foreach ( json_decode( base64_decode( '${ savedFiles }' ), true ) as $name => list( $content, $time ) ) { wp_mkdir_p( $directory ); file_put_contents( $directory . $name, base64_decode( $content ) ); touch( $directory . $name, $time ); }` );
	await browser.close();
}
done();
