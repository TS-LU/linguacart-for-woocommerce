// Download rights of earlier buyers after a conversion. A plugin that keeps their downloads lets the product
// offer its file further, and WooCommerce then copies their rights to the edition in a scheduled action.
// Creates the attributes of editions and its own books, and removes them.
import { wp, php, shell, check, done } from './lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
// Stands for that plugin.
const keeper = '/var/www/html/wp-content/mu-plugins/conversion-rights.php';
shell( [ 'sh', '-c', `cat > ${ keeper } <<'PHP'
<?php
add_filter( 'linguacart_keeps_download_rights', '__return_true' );
add_filter( 'woocommerce_product_get_downloads', function ( $downloads, $product ) {
	$kept = get_post_meta( $product->get_id(), '_test_kept', true );
	if ( ! $downloads && $kept ) {
		$download = new WC_Product_Download();
		$download->set_id( $kept[0] );
		$download->set_name( 'PDF' );
		$download->set_file( $kept[1] );
		$downloads = array( $kept[0] => $download );
	}
	return $downloads;
}, 10, 2 );
add_filter( 'woocommerce_is_downloadable', fn( $is, $product ) => $is || (bool) get_post_meta( $product->get_id(), '_test_kept', true ), 10, 2 );
PHP` ] );

const make = `
	$book = static function ( string $name, int $expiry ): array {
		$folder = wp_upload_dir()['basedir'] . '/woocommerce_uploads';
		wp_mkdir_p( $folder );
		file_put_contents( "$folder/rights-$name.txt", 'x' );
		$download = new WC_Product_Download();
		$download->set_id( wp_generate_uuid4() );
		$download->set_name( 'PDF' );
		$download->set_file( wp_upload_dir()['baseurl'] . "/woocommerce_uploads/rights-$name.txt" );
		$product = new WC_Product_Simple();
		$product->set_props( array( 'name' => "Rechte $name", 'regular_price' => '5', 'virtual' => true, 'downloadable' => true, 'download_expiry' => $expiry ) );
		$product->set_downloads( array( $download ) );
		$id = $product->save();
		update_post_meta( $id, '_test_kept', array( $download->get_id(), $download->get_file() ) );
		$order = wc_create_order();
		$order->add_product( wc_get_product( $id ) );
		$order->set_billing_email( 'rechte@example.com' );
		$order->calculate_totals();
		$order->set_status( 'completed' );
		$order->save();
		return array( 'id' => $id, 'order' => $order->get_id() );
	};
	echo wp_json_encode( array( 'timed' => $book( 'befristet', 365 ), 'forever' => $book( 'unbefristet', -1 ), 'other' => $book( 'fremd', 365 ) ) );`;
const books = JSON.parse( php( make ) );
const rights = ( order ) => php( `global $wpdb; echo wp_json_encode( $wpdb->get_results( "SELECT product_id, access_expires FROM {$wpdb->prefix}woocommerce_downloadable_product_permissions WHERE order_id = ${ order } ORDER BY permission_id" ) );` );
const listed = ( order ) => php( `echo count( wc_get_order( ${ order } )->get_downloadable_items() );` );
const before = { timed: rights( books.timed.order ), forever: rights( books.forever.order ) };
check( 'each buyer starts with one right', Object.values( before ).every( ( r ) => JSON.parse( r ).length === 1 ), JSON.stringify( before ) );

// One on the command line, one as the admin page does it.
wp( 'linguacart', 'editions', 'convert', String( books.timed.id ), '--language=de', '--apply' );
php( `\\LinguaCart\\Conversion::convert( ${ books.forever.id }, array( 'pa_book-language' => 'de' ) );` );
// A variable product somebody else made: here WooCommerce goes on as before.
php( `$id = ${ books.other.id }; $file = get_post_meta( $id, '_downloadable_files', true ); wp_set_object_terms( $id, 'variable', 'product_type' ); clean_post_cache( $id ); wc_delete_product_transients( $id ); $v = new WC_Product_Variation(); $v->set_parent_id( $id ); $v->set_regular_price( '5' ); $v->set_downloadable( true ); $v->save(); update_post_meta( $v->get_id(), '_downloadable_files', wp_slash( $file ) );` );

// Somebody saves the products and WooCommerce asks for its step. When it would run it depends on the machine, so
// nothing is stored for later: what is asked for is noted and run here, for all three in one go.
const ids = [ books.timed.id, books.other.id, books.forever.id ];
const now = `$asked = array(); add_filter( 'pre_as_schedule_single_action', function ( $pre, $time, $hook, $args ) use ( &$asked ) { if ( 'adjust_download_permissions' !== $hook ) { return $pre; } $asked[] = (int) $args[0]; return 1; }, 10, 4 );
	for ( $i = 0; $i < 300 && as_get_scheduled_actions( array( 'hook' => 'adjust_download_permissions', 'status' => 'in-progress' ), 'ids' ); $i++ ) { usleep( 100000 ); }
	as_unschedule_all_actions( 'adjust_download_permissions' );`;
const asked = JSON.parse( php( `${ now }
	global $wpdb; foreach ( wc_get_product( ${ books.other.id } )->get_children() as $child ) { $wpdb->delete( $wpdb->prefix . 'woocommerce_downloadable_product_permissions', array( 'product_id' => $child ) ); }
	foreach ( array( ${ ids.join( ',' ) } ) as $id ) { wc_get_product( $id )->save(); }
	foreach ( array( ${ ids.join( ',' ) } ) as $id ) { do_action( 'adjust_download_permissions', $id ); }
	echo wp_json_encode( array_values( array_unique( $asked ) ) );` ) );
check( 'WooCommerce asks for its step for all three', ids.every( ( id ) => asked.includes( id ) ), JSON.stringify( asked ) );

check( 'another variable product gets the copy as before', JSON.parse( rights( books.other.order ) ).length === 2, rights( books.other.order ) );
for ( const [ key, name ] of [ [ 'timed', 'with an expiry' ], [ 'forever', 'without an expiry' ] ] ) {
	const { id, order } = books[ key ];
	check( `${ name }: the buyer keeps exactly the one right`, rights( order ) === before[ key ] && listed( order ) === '1', `${ before[ key ] } ${ rights( order ) } ${ listed( order ) }` );
	let back;
	try {
		back = wp( 'linguacart', 'editions', 'restore', String( id ), '--apply' );
	} catch ( error ) {
		back = 'refused';
	}
	check( `${ name }: the way back works`, back.includes( 'simple again' ) && rights( order ) === before[ key ] && listed( order ) === '1', back );
}

// Who buys an edition keeps the right.
wp( 'linguacart', 'editions', 'convert', String( books.timed.id ), '--language=de', '--apply' );
const bought = JSON.parse( php( `$v = wc_get_product( ${ books.timed.id } )->get_children()[0]; $o = wc_create_order(); $o->add_product( wc_get_product( $v ) ); $o->set_billing_email( 'neu@example.com' ); $o->calculate_totals(); $o->set_status( 'completed' ); $o->save(); do_action( 'adjust_download_permissions', ${ books.timed.id } ); echo wp_json_encode( array( 'order' => $o->get_id(), 'edition' => $v ) );` ) );
const held = JSON.parse( rights( bought.order ) );
check( 'a purchase of the edition has its right', held.length === 1 && Number( held[ 0 ].product_id ) === bought.edition && listed( bought.order ) === '1', JSON.stringify( held ) );

// Made simple by hand, which deletes the edition, sold like that and made variable again: what was saved by the
// conversion is still there, but WooCommerce's step is needed.
const hand = books.forever.id;
wp( 'linguacart', 'editions', 'convert', String( hand ), '--language=de', '--apply' );
const later = Number( php( `${ now }
	$id = ${ hand }; $p = wc_get_product( $id ); foreach ( $p->get_children() as $child ) { wp_delete_post( $child, true ); } wp_set_object_terms( $id, 'simple', 'product_type' ); clean_post_cache( $id ); wc_delete_product_transients( $id );
	$kept = get_post_meta( $id, '_test_kept', true ); $p = new WC_Product_Simple( $id ); $d = new WC_Product_Download(); $d->set_id( $kept[0] ); $d->set_name( 'PDF' ); $d->set_file( $kept[1] ); $p->set_props( array( 'regular_price' => '5', 'virtual' => true, 'downloadable' => true ) ); $p->set_downloads( array( $d ) ); $p->save();
	$o = wc_create_order(); $o->add_product( wc_get_product( $id ) ); $o->set_billing_email( 'rechte@example.com' ); $o->calculate_totals(); $o->set_status( 'completed' ); $o->save();
	wp_set_object_terms( $id, 'variable', 'product_type' ); clean_post_cache( $id ); wc_delete_product_transients( $id ); $v = new WC_Product_Variation(); $v->set_parent_id( $id ); $v->set_regular_price( '5' ); $v->set_downloadable( true ); $v->set_downloads( array( $d ) ); $v->save();
	do_action( 'adjust_download_permissions', $id ); echo $o->get_id();` ) );
check( 'made variable again by hand: WooCommerce copies the right of a buyer since', JSON.parse( rights( later ) ).length === 2, rights( later ) );

const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
shell( [ 'rm', keeper ] );
php( `foreach ( array( 'rechte@example.com', 'neu@example.com' ) as $email ) { foreach ( wc_get_orders( array( 'billing_email' => $email, 'limit' => -1 ) ) as $order ) { $order->delete( true ); } } foreach ( array( ${ ids.join( ',' ) } ) as $id ) { foreach ( \\LinguaCart\\Conversion::editions( $id ) as $edition ) { wp_delete_post( $edition, true ); } wp_delete_post( $id, true ); }` );
done();
