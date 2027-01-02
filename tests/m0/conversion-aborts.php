<?php
/**
 * Stops a conversion and a way back before every single write to the database, as if the server had
 * died there: from that point on no write gets through. After each stop the book must not be sold
 * at a wrong price, and starting again must lead to the right end. Called by editions.mjs.
 */
use LinguaCart\Conversion;

require_once ABSPATH . 'wp-admin/includes/file.php';

final class Dead extends Error {}
$left  = null;
$write = 0;
add_filter(
	'query',
	static function ( $query ) use ( &$left, &$write ) {
		if ( preg_match( '/^\s*(insert|update|delete|replace)/i', $query ) ) {
			++$write;
			if ( null !== $left && $write > $left ) {
				throw new Dead( 'server died' );
			}
		}
		return $query;
	}
);
$epub = static fn( $types ) => $types + array( 'epub' => 'application/epub+zip' );
add_filter( 'woocommerce_downloadable_file_allowed_mime_types', $epub );
add_filter( 'linguacart_edition_meta_keys', static fn( $keys ) => array_merge( $keys, array( '_test_release' ) ) );

$folder = wp_upload_dir()['basedir'] . '/woocommerce_uploads';
file_put_contents( "$folder/abbruch.epub", 'FILE abbruch' );
$attributes = array( 'pa_book-language' => 'de', 'pa_format' => 'e-book' );
$count      = 0;
$book       = static function ( int $quantity = 5 ) use ( &$count ): int {
	++$count;
	$download = new WC_Product_Download();
	$download->set_id( wp_generate_uuid4() );
	$download->set_name( 'EPUB' );
	$download->set_file( wp_upload_dir()['baseurl'] . '/woocommerce_uploads/abbruch.epub' );
	$product = new WC_Product_Simple();
	$product->set_props( array( 'name' => "Abbruch $count", 'regular_price' => '12.90', 'sale_price' => '9.90', 'sku' => "ABBRUCH-$count", 'global_unique_id' => (string) ( 9790000000000 + $count ), 'virtual' => true, 'downloadable' => true, 'manage_stock' => true, 'stock_quantity' => $quantity ) );
	$product->set_downloads( array( $download ) );
	$id = $product->save();
	update_post_meta( $id, '_test_release', '2027-01-01' );
	return $id;
};
// Everything about the book, with the row WooCommerce filters and sorts by.
$state = static function ( int $id ): string {
	global $wpdb;
	wp_cache_flush();
	$meta = get_post_meta( $id );
	ksort( $meta );
	return wp_json_encode( array( wc_get_product( $id )->get_type(), $meta, wp_get_object_terms( $id, get_object_taxonomies( 'product' ), array( 'fields' => 'slugs' ) ), $wpdb->get_row( "SELECT * FROM {$wpdb->prefix}wc_product_meta_lookup WHERE product_id = $id", ARRAY_A ), Conversion::editions( $id ) ) );
};
// What a customer could buy now: price and files.
$offers = static function ( int $id ): array {
	wp_cache_flush();
	$list = array();
	foreach ( array_merge( array( $id ), Conversion::editions( $id ) ) as $one ) {
		$product = wc_get_product( $one );
		if ( $product && ! $product->is_type( 'variable' ) && $product->is_purchasable() ) {
			$list[] = $product->get_price() . '/' . count( $product->get_downloads() ) . '/' . $product->get_sku();
		}
	}
	return $list;
};
$converted = static function ( int $id, string $sku, int $quantity = 5 ) use ( $offers ): bool {
	global $wpdb;
	$editions = Conversion::editions( $id );
	$edition  = 1 === count( $editions ) ? wc_get_product( $editions[0] ) : null;
	return $edition && array( "9.90/1/$sku" ) === $offers( $id ) && 'variable' === wc_get_product( $id )->get_type() && '' === wc_get_product( $id )->get_sku()
		&& '2027-01-01' === get_post_meta( $edition->get_id(), '_test_release', true ) && ! get_post_meta( $id, '_test_release' ) && ! get_post_meta( $id, '_downloadable_files' )
		&& $quantity === $edition->get_stock_quantity() && ( $quantity ? 'instock' : 'outofstock' ) === $edition->get_stock_status()
		&& 9.9 === (float) $wpdb->get_var( "SELECT min_price FROM {$wpdb->prefix}wc_product_meta_lookup WHERE product_id = $id" );
};
$attempt = static function ( callable $action, ?int $writes = null ) use ( &$left, &$write ): string {
	$write = 0;
	$left  = $writes;
	try {
		$action();
		return '';
	} catch ( Throwable $error ) {
		return get_class( $error ) . ': ' . $error->getMessage();
	} finally {
		$left = null;
		wp_cache_flush();
	}
};
$out    = array();
$report = static function ( string $name, array $wrong, int $stops ) use ( &$out ): void {
	$out[] = array( "$name ($stops stops)", $stops > 20 && ! $wrong, array_slice( $wrong, 0, 5 ) );
};

// Four ways: stopped while converting or on the way back, then on in the same or the other direction.
foreach ( array( 'convert', 'restore' ) as $first ) {
	foreach ( array( 'convert', 'restore' ) as $then ) {
		$wrong = array();
		for ( $stop = 0; $stop < 400; $stop++ ) {
			$id     = $book();
			$sku    = "ABBRUCH-$count";
			$before = $state( $id );
			$do     = array(
				'convert' => static fn() => Conversion::convert( $id, $attributes ),
				'restore' => static fn() => Conversion::restore( $id ),
			);
			if ( 'restore' === $first ) {
				$do['convert']();
			}
			$error = $attempt( $do[ $first ], $stop );
			if ( array_diff( $offers( $id ), array( "9.90/1/$sku" ) ) ) {
				$wrong[] = "stop $stop: sells " . implode( ' ', $offers( $id ) );
			}
			// Starting again. Where the first attempt was complete, there is nothing left to do.
			$again = $attempt( $do[ $then ] );
			if ( '' !== $again && ! ( 'convert' === $then ? str_contains( $again, 'converted before' ) : str_contains( $again, 'was not converted' ) ) ) {
				$wrong[] = "stop $stop: again $again";
			}
			if ( 'convert' === $then ) {
				if ( ! $converted( $id, $sku ) ) {
					$wrong[] = "stop $stop: not converted " . $state( $id );
				}
				$again = $attempt( $do['restore'] );
			}
			if ( $state( $id ) !== $before || array( "9.90/1/$sku" ) !== $offers( $id ) ) {
				$wrong[] = "stop $stop: $again not as before " . $state( $id ) . ' instead of ' . $before;
			}
			wc_get_product( $id )->delete( true );
			if ( '' === $error ) {
				break;
			}
		}
		$report( "$first stopped, then $then", $wrong, $stop );
	}
}

// Stock management moved back to the book after conversion. Every stop must keep its newer stock,
// whether the next attempt finishes the way back or converts again, including a sold-out book.
foreach ( array( 3, 0 ) as $quantity ) {
	foreach ( array( 'convert', 'restore' ) as $then ) {
		$wrong = array();
		for ( $stop = 0; $stop < 400; $stop++ ) {
			$id      = $book( $quantity );
			$sku     = "ABBRUCH-$count";
			$before  = $state( $id );
			// Keep the expected final state above, but let conversion save five, not the later stock.
			$product = wc_get_product( $id );
			$product->set_stock_quantity( 5 );
			$product->save();
			$edition = wc_get_product( Conversion::convert( $id, $attributes ) );
			$edition->set_manage_stock( false );
			$edition->save();
			$product = wc_get_product( $id );
			$product->set_manage_stock( true );
			$product->set_stock_quantity( $quantity );
			$product->save();
			$untouched = $state( $id );
			$error     = $attempt( static fn() => Conversion::restore( $id ), $stop );
			if ( array_diff( $offers( $id ), array( "9.90/1/$sku" ) ) ) {
				$wrong[] = "stop $stop: sells " . implode( ' ', $offers( $id ) );
			}
			if ( 'convert' === $then ) {
				$again = $attempt( static fn() => Conversion::convert( $id, $attributes ) );
				if ( '' === $again ) {
					if ( ! $converted( $id, $sku, $quantity ) ) {
						$wrong[] = "stop $stop: not converted with stock $quantity " . $state( $id );
					}
				} elseif ( ! str_contains( $again, 'converted before' ) || $state( $id ) !== $untouched ) {
					// Before the first write, conversion must still refuse the untouched converted book.
					$wrong[] = "stop $stop: again $again " . $state( $id );
				}
			}
			$again = $attempt( static fn() => Conversion::restore( $id ) );
			if ( '' !== $again && ! str_contains( $again, 'was not converted' ) ) {
				$wrong[] = "stop $stop: restore $again";
			}
			if ( $state( $id ) !== $before || array( "9.90/1/$sku" ) !== $offers( $id ) ) {
				$wrong[] = "stop $stop: stock $quantity not kept " . $state( $id ) . ' instead of ' . $before;
			}
			wc_get_product( $id )->delete( true );
			if ( '' === $error ) {
				break;
			}
		}
		$report( "restore stopped with stock $quantity at the book, then $then", $wrong, $stop );
	}
}

// A type of file the shop does not allow (any more).
$id     = $book();
$before = $state( $id );
remove_filter( 'woocommerce_downloadable_file_allowed_mime_types', $epub );
$reason = Conversion::obstacle( $id, $attributes );
$error  = $attempt( static fn() => Conversion::convert( $id, $attributes ) );
$out[]  = array( 'a file type that is not allowed is refused before anything changes', str_contains( $reason, 'abbruch.epub' ) && str_contains( $error, 'abbruch.epub' ) && $state( $id ) === $before, array( $reason, $error ) );
add_filter( 'woocommerce_downloadable_file_allowed_mime_types', $epub );
Conversion::convert( $id, $attributes );
$again = Conversion::obstacle( $id, $attributes );
$out[] = array( 'a converted book is not converted again', str_contains( $again, 'converted before' ), array( $again ) );
remove_filter( 'woocommerce_downloadable_file_allowed_mime_types', $epub );
$error = $attempt( static fn() => Conversion::restore( $id ) );
$out[] = array( 'the way back works although the file type is no longer allowed', '' === $error && $state( $id ) === $before, array( $error, $state( $id ), $before ) );
add_filter( 'woocommerce_downloadable_file_allowed_mime_types', $epub );

// A book somebody made simple by hand keeps its saved state.
Conversion::convert( $id, $attributes );
$saved = get_post_meta( $id, Conversion::BACKUP, true );
wp_set_object_terms( $id, 'simple', 'product_type' );
wp_cache_flush();
$error = $attempt( static fn() => Conversion::convert( $id, $attributes ) );
$out[] = array( 'a saved state is never replaced', str_contains( $error, 'converted before' ) && get_post_meta( $id, Conversion::BACKUP, true ) === $saved, array( $error ) );
Conversion::restore( $id );
$out[] = array( 'and leads back', $state( $id ) === $before, array( $state( $id ), $before ) );

// Another plugin fails once in the middle, not with an Exception.
$fail = static function ( $product ) use ( &$fail ) {
	if ( $product instanceof WC_Product_Variation ) {
		remove_action( 'woocommerce_after_product_object_save', $fail );
		throw new TypeError( 'other plugin' );
	}
};
add_action( 'woocommerce_after_product_object_save', $fail );
$error = $attempt( static fn() => Conversion::convert( $id, $attributes ) );
$out[] = array( 'an error of another plugin leaves the book as it was', str_contains( $error, 'other plugin' ) && $state( $id ) === $before, array( $error, $state( $id ), $before ) );
wc_get_product( $id )->delete( true );
unlink( "$folder/abbruch.epub" );
echo wp_json_encode( $out );
