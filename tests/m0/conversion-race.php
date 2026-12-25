<?php
/**
 * One of two requests that change the same book, for conversion-races.mjs. The first stops in the
 * middle until the second has read the book. The second asks for its turn only after the first is done.
 */
use LinguaCart\Conversion;

list( $way, $who, $id ) = array( $args[0], $args[1], (int) $args[2] );
$attributes             = array( 'pa_book-language' => 'de' );
$signal                 = static fn( string $name ) => file_put_contents( "/tmp/race-$name", '1' );
$wait                   = static function ( string $name ): void {
	for ( $i = 0; ! file_exists( "/tmp/race-$name" ); $i++ ) {
		if ( $i > 600 ) {
			WP_CLI::error( "waited in vain for $name" );
		}
		usleep( 100000 );
		clearstatcache();
	}
};
$change = static fn() => 'convert' === $way ? (string) Conversion::convert( $id, $attributes ) : (string) Conversion::restore( $id );

if ( 'first' === $who ) {
	$pause = static function () use ( $signal, $wait ): void {
		static $done = false;
		if ( ! $done ) {
			$done = true;
			$signal( 'middle' );
			$wait( 'read' );
		}
	};
	add_action( 'convert' === $way ? 'woocommerce_new_product_variation' : 'woocommerce_before_delete_product_variation', $pause );
	$edition = $change();
	$signal( 'done' );
	echo $edition;
	return;
}

$wait( 'middle' );
// As the admin page and the command line do before they change a book.
$reason = 'convert' === $way ? Conversion::obstacle( $id, $attributes ) : Conversion::restore_obstacle( $id );
$signal( 'read' );
$wait( 'done' );
try {
	$change();
	echo "went through, first look: $reason";
} catch ( RuntimeException $error ) {
	echo $error->getMessage();
}
