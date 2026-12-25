// Two requests at the same book, one after the other's first look, and what a failed conversion says.
// Creates the attributes of editions and its own books, and removes them.
import { wp, php, shell, check, done } from './lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const make = ( name ) => Number( php( `$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Wettlauf ${ name }', 'regular_price' => '6', 'sku' => 'RACE-${ name }' ) ); echo $p->save();` ) );
const state = ( id ) => php( `$p = wc_get_product( ${ id } ); echo wp_json_encode( array( $p->get_type(), $p->get_sku(), $p->get_price(), \\LinguaCart\\Conversion::editions( ${ id } ), $p->is_purchasable() || 'variable' === $p->get_type() ) );` );
const race = ( way, id ) => {
	const run = ( who ) => `wp --allow-root --path=/var/www/html eval-file /plugin/tests/m0/conversion-race.php ${ way } ${ who } ${ id } > /tmp/race-${ who }.log 2>&1`;
	shell( [ 'sh', '-c', `rm -f /tmp/race-*; ${ run( 'first' ) } & ${ run( 'second' ) }; wait` ] );
	return [ 'first', 'second' ].map( ( who ) => shell( [ 'cat', `/tmp/race-${ who }.log` ] ).trim().split( '\n' ).pop() );
};

const id = make( 'a' );
let [ first, second ] = race( 'convert', id );
check( 'convert: the second request is told that it is done', second.includes( 'converted before' ), second );
check( 'convert: the edition of the first stays, with the price', state( id ) === `["variable","","6",[${ first }],true]`, `${ first } ${ state( id ) }` );

[ first, second ] = race( 'restore', id );
check( 'way back: the second request is told that it is done', second.includes( 'was not converted' ), second );
check( 'way back: the book is as before', state( id ) === '["simple","RACE-a","6",[],true]', state( id ) );

// Another plugin fails on every save: neither the conversion nor the way out of it works.
const other = make( 'b' );
const message = php( `add_action( 'woocommerce_after_product_object_save', static function () { throw new Error( 'other plugin' ); } ); try { \\LinguaCart\\Conversion::convert( ${ other }, array( 'pa_book-language' => 'de' ) ); } catch ( RuntimeException $e ) { echo $e->getMessage(); }` );
check( 'a failed conversion names both ways back', message.includes( 'Products &gt; Book editions' ) && message.includes( 'wp linguacart editions restore' ), message );
wp( 'linguacart', 'editions', 'restore', String( other ), '--apply' );

php( `foreach ( array( ${ id }, ${ other } ) as $id ) { wp_delete_post( $id, true ); }` );
shell( [ 'sh', '-c', 'rm -f /tmp/race-*' ] );
done();
