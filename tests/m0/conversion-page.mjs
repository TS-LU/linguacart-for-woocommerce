// Products > Book editions: the conversion of simple products and the way back in the admin, what it
// refuses, and the filter with which another plugin keeps the downloads of customers itself.
// Creates the attributes of editions and its own books.
import { base, wp, php, shell, check, done, launch } from './lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const books = JSON.parse( php( `
	$ids = array();
	foreach ( array( 'first', 'second', 'owned', 'unpaid' ) as $name ) {
		$folder = wp_upload_dir()['basedir'] . '/woocommerce_uploads';
		wp_mkdir_p( $folder );
		file_put_contents( "$folder/page-$name.txt", "FILE $name" );
		$download = new WC_Product_Download();
		$download->set_id( wp_generate_uuid4() );
		$download->set_name( 'EPUB' );
		$download->set_file( wp_upload_dir()['baseurl'] . "/woocommerce_uploads/page-$name.txt" );
		$book = new WC_Product_Simple();
		$book->set_props( array( 'name' => "Verwaltung $name", 'regular_price' => '7', 'sku' => "PAGE-$name", 'virtual' => true, 'downloadable' => true ) );
		$book->set_downloads( array( $download ) );
		$ids[ $name ] = $book->save();
	}
	// A customer has bought one and may download it, another order still waits for its payment.
	foreach ( array( 'owned' => 'completed', 'unpaid' => 'pending' ) as $name => $status ) {
		$order = wc_create_order();
		$order->add_product( wc_get_product( $ids[ $name ] ) );
		$order->set_billing_email( 'kundin@example.com' );
		$order->calculate_totals();
		$order->set_status( $status );
		$order->save();
		if ( 'completed' === $status ) {
			wc_downloadable_product_permissions( $order->get_id(), true );
		}
	}
	echo wp_json_encode( $ids );` ) );

// Stands for another plugin: says whether it keeps downloads, and notes the events. A header takes the
// right to manage the shop away, so that the request has a good nonce and nothing else.
const rules = '/var/www/html/wp-content/mu-plugins/conversion-page.php';
const other = ( keeps ) => shell( [ 'sh', '-c', `cat > ${ rules } <<'PHP'
<?php
add_filter( 'linguacart_keeps_download_rights', fn( $keep, $id ) => ${ keeps }, 10, 2 );
foreach ( array( 'linguacart_converted_to_editions', 'linguacart_restored_from_editions' ) as $event ) {
	add_action( $event, fn( ...$args ) => file_put_contents( '/tmp/events.log', current_action() . ' ' . implode( ' ', $args ) . "\\n", FILE_APPEND ), 10, 2 );
}
add_filter( 'user_has_cap', function ( $caps ) {
	if ( isset( $_SERVER['HTTP_X_WITHOUT_SHOP'] ) ) {
		unset( $caps['manage_woocommerce'] );
	}
	return $caps;
} );
PHP` ] );
other( '$keep' );
shell( [ 'sh', '-c', 'rm -f /tmp/events.log; touch /tmp/events.log; chmod 666 /tmp/events.log' ] );

const browser = await launch();
const admin = await browser.newContext( { viewport: { width: 1280, height: 900 } } );
await admin.request.get( `${ base }/wp-login.php` );
await admin.request.post( `${ base }/wp-login.php`, { form: { log: 'admin', pwd: 'admin-local-only', testcookie: '1' } } );
const office = await admin.newPage();
const errors = [];
office.on( 'pageerror', ( error ) => errors.push( error.message ) );
const page = `${ base }/wp-admin/edit.php?post_type=product&page=linguacart-conversion`;
const types = () => php( `wp_cache_flush(); echo implode( ' ', array_map( fn( $id ) => wc_get_product( $id )->get_type(), array( ${ Object.values( books ).join( ',' ) } ) ) );` );

await office.goto( page );
const nonce = await office.evaluate( () => window.linguacartConversion.nonce );
const post = async ( form, headers = {} ) => {
	const body = new URLSearchParams( [ [ 'action', 'linguacart_conversion' ], [ 'nonce', nonce ], [ 'ids[]', books.first ], [ 'attributes[pa_book-language]', 'de' ], ...form ] );
	const response = await admin.request.post( `${ base }/wp-admin/admin-ajax.php`, { data: body.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } } );
	return { status: response.status(), ...await response.json() };
};
check( 'the page refuses a wrong nonce', ( await post( [ [ 'nonce', 'wrong' ] ] ) ).status === 403 );
check( 'the page refuses who may not manage the shop', ( await post( [], { 'x-without-shop': '1' } ) ).status === 403 );
check( 'the page changes nothing without the word about the backup', ( await post( [ [ 'apply', '1' ] ] ) ).status === 400 );
check( 'the page changes one product per request', ( await post( [ [ 'apply', '1' ], [ 'backup', '1' ], [ 'ids[]', books.second ] ] ) ).status === 400 );
const foreign = await post( [ [ 'ids[]', php( `echo wc_get_page_id( 'shop' );` ) ] ] );
check( 'the page refuses what is no product', foreign.data[ 1 ].ok === false && foreign.data[ 1 ].message === 'no such product', JSON.stringify( foreign ) );
check( 'none of this changed a product', types() === 'simple simple simple simple', types() );

// Another request that is at the same product holds its lock.
const lock = php( `echo 'linguacart_' . md5( DB_NAME . $GLOBALS['wpdb']->prefix . ${ books.first } );` );
// Held until this check ends it, however long the request takes.
shell( [ 'sh', '-c', `mysql wp -e "SELECT GET_LOCK('${ lock }',0); SELECT SLEEP(300);" >/dev/null 2>&1 &` ] );
const holder = () => shell( [ 'mysql', '-N', 'wp', '-e', `SELECT IFNULL(IS_USED_LOCK('${ lock }'),0)` ] ).trim();
const until = async ( held ) => {
	for ( let i = 0; i < 600 && ( holder() !== '0' ) !== held; i++ ) {
		await office.waitForTimeout( 100 );
	}
};
await until( true );
const busy = await post( [ [ 'apply', '1' ], [ 'backup', '1' ] ] );
check( 'a product that is being changed is left alone', busy.data[ 0 ].ok === false && busy.data[ 0 ].message.includes( 'another request' ) && types() === 'simple simple simple simple', JSON.stringify( busy ) );
shell( [ 'mysql', 'wp', '-e', `KILL ${ holder() }` ] );
await until( false );

const row = ( id ) => office.locator( `#linguacart-results tr[data-id="${ id }"]` );
const progress = office.locator( '#linguacart-progress' );
const select = async () => {
	await office.goto( page );
	await office.fill( '#linguacart-search', 'Verwaltung' );
	await Promise.all( [ office.waitForURL( /s=Verwaltung/ ), office.press( '#linguacart-search', 'Enter' ) ] );
	await office.check( '#linguacart-all' );
};
const dryRun = async () => {
	await office.click( '#linguacart-check' );
	await progress.filter( { hasText: 'Dry run finished' } ).waitFor();
};
const execute = async () => {
	await office.check( '#linguacart-backup' );
	await office.click( '#linguacart-apply' );
	await progress.filter( { hasText: 'Finished:' } ).waitFor();
};

await select();
check( 'the list has the simple products', await office.locator( '#linguacart-products tbody tr' ).count() === 4 );
await office.click( '#linguacart-check' );
check( 'without a language the dry run does not start', await office.locator( '#linguacart-results' ).isHidden() );
await office.selectOption( '#linguacart-attribute-pa_book-language', 'de' );
await office.selectOption( '#linguacart-attribute-pa_format', 'e-book' );
await dryRun();
check( 'dry run: two can be changed', ( await progress.innerText() ).includes( '2 can be changed, 2 are blocked' ), await progress.innerText() );
check( 'dry run: says why the others cannot', ( await row( books.owned ).innerText() ).includes( 'download rights' ) && ( await row( books.unpaid ).innerText() ).includes( 'is not paid' ) );
check( 'dry run: nothing changed', types() === 'simple simple simple simple', types() );
check( 'the change waits for the word about the backup', await office.locator( '#linguacart-apply' ).isDisabled() );
await office.selectOption( '#linguacart-attribute-pa_format', '' );
check( 'another choice needs another dry run', await office.locator( '#linguacart-confirm' ).isHidden() );

// Only true counts, and only the download rights are lifted.
other( '1' );
await office.selectOption( '#linguacart-attribute-pa_format', 'e-book' );
await dryRun();
check( 'filter: only true allows it', ( await row( books.owned ).innerText() ).includes( 'download rights' ) );
other( `$id === ${ books.owned } || $id === ${ books.unpaid }` );
await dryRun();
check( 'filter: allows the product with download rights', await row( books.owned ).getAttribute( 'data-ok' ) === '1' );
check( 'filter: an unpaid order still stops it', ( await row( books.unpaid ).innerText() ).includes( 'is not paid' ) );
await execute();
check( 'convert: what can be changed is changed', types() === 'variable variable variable simple' && ( await progress.innerText() ).includes( '3 changed, 0 not changed' ), `${ types() } ${ await progress.innerText() }` );
const editions = JSON.parse( php( `echo wp_json_encode( array_map( fn( $id ) => array( $id, wc_get_product( $id )->get_children()[0] ), array( ${ books.first }, ${ books.second }, ${ books.owned } ) ) );` ) );
const events = () => shell( [ 'cat', '/tmp/events.log' ] ).trim().split( '\n' ).sort().join( ',' );
check( 'convert: each sends its event', events() === editions.map( ( [ id, edition ] ) => `linguacart_converted_to_editions ${ id } ${ edition }` ).sort().join( ',' ), events() );
const sold = php( `$v = wc_get_product( ${ editions[ 0 ][ 1 ] } ); echo $v->get_sku() . ' ' . $v->get_attribute( 'pa_book-language' ) . ' ' . $v->get_attribute( 'pa_format' );` );
check( 'convert: the edition has language and format', sold === 'PAGE-first Deutsch E-Book', sold );

await office.goto( `${ page }&way=restore` );
await office.check( '#linguacart-all' );
shell( [ 'sh', '-c', 'truncate -s 0 /tmp/events.log' ] );
await dryRun();
check( 'back: the dry run changes nothing', types() === 'variable variable variable simple' && ( await row( books.first ).innerText() ).includes( `deletes the editions ${ editions[ 0 ][ 1 ] }` ) );
await execute();
check( 'back: all are simple again', types() === 'simple simple simple simple', types() );
check( 'back: each sends its event', events() === editions.map( ( [ id ] ) => `linguacart_restored_from_editions ${ id }` ).sort().join( ',' ), events() );

// A conversion that was interrupted stands on top of both lists.
php( `global $wpdb; $wpdb->insert( $wpdb->postmeta, array( 'post_id' => ${ books.second }, 'meta_key' => '_linguacart_before_editions', 'meta_value' => serialize( array( 'complete' => false, 'properties' => array(), 'files' => '' ) ) ) );` );
await office.goto( page );
const top = await office.locator( '#linguacart-products tbody tr' ).first().innerText();
check( 'an interrupted book is listed first', top.includes( 'Verwaltung second' ) && top.includes( 'change not complete' ), top );
check( 'and the warning leads here', await office.locator( '#linguacart-interrupted a[href*="page=linguacart-conversion"]' ).count() === 1 );
php( `global $wpdb; $wpdb->delete( $wpdb->postmeta, array( 'post_id' => ${ books.second }, 'meta_key' => '_linguacart_before_editions' ) );` );

check( 'no script errors', ! errors.length, errors.join( ' ' ) );
const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
shell( [ 'rm', rules, '/tmp/events.log' ] );
// The checks that follow get the shop without these books and orders.
php( `foreach ( wc_get_orders( array( 'billing_email' => 'kundin@example.com', 'limit' => -1 ) ) as $order ) { $order->delete( true ); } foreach ( array( ${ Object.values( books ).join( ',' ) } ) as $id ) { wc_get_product( $id )->delete( true ); }` );
await browser.close();
done();
