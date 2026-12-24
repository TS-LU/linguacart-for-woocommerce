<?php
/**
 * Books for editions.mjs, after the attributes were created in the admin. All data is invented.
 * Every edition has its own small file, whose text names it.
 */
require_once ABSPATH . 'wp-admin/includes/file.php';

$file = static function ( string $name ): array {
	$folder = wp_upload_dir()['basedir'] . '/woocommerce_uploads';
	wp_mkdir_p( $folder );
	file_put_contents( "$folder/$name.txt", "FILE $name" );
	chmod( "$folder/$name.txt", 0644 );
	$download = new WC_Product_Download();
	$download->set_id( wp_generate_uuid4() );
	$download->set_name( 'EPUB' );
	$download->set_file( wp_upload_dir()['baseurl'] . "/woocommerce_uploads/$name.txt" );
	return array( $download );
};

/** @param array<int, array{0: string, 1: string, 2: string}> $editions Language, format, price. */
$book = static function ( string $name, string $slug, array $editions, array $defaults = array() ) use ( $file ): array {
	$attributes = array();
	foreach ( array( 'pa_book-language', 'pa_format' ) as $position => $taxonomy ) {
		$attribute = new WC_Product_Attribute();
		$attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) );
		$attribute->set_name( $taxonomy );
		$attribute->set_options( array_map( static fn( $value ) => get_term_by( 'slug', $value, $taxonomy )->term_id, array_values( array_unique( array_column( $editions, $position ) ) ) ) );
		$attribute->set_visible( true );
		$attribute->set_variation( true );
		$attributes[] = $attribute;
	}
	$product = new WC_Product_Variable();
	$product->set_props( array( 'name' => $name, 'slug' => $slug ) );
	$product->set_attributes( $attributes );
	$product->set_default_attributes( $defaults );
	$product->save();
	$ids = array( 'id' => $product->get_id() );
	foreach ( $editions as list( $language, $format, $price ) ) {
		$variation = new WC_Product_Variation();
		$variation->set_parent_id( $product->get_id() );
		$variation->set_attributes( array( 'pa_book-language' => $language, 'pa_format' => $format ) );
		$variation->set_regular_price( $price );
		if ( 'e-book' === $format ) {
			$variation->set_virtual( true );
			$variation->set_downloadable( true );
			$variation->set_downloads( $file( "$slug-$language" ) );
		}
		$ids[ "$language $format" ] = $variation->save();
	}
	return $ids;
};

$out = array(
	// The other languages have no price of their own.
	'all'     => $book( 'Mehrsprachbuch', 'mehrsprachbuch', array( array( 'de', 'e-book', '9' ), array( 'en', 'e-book', '' ), array( 'fr', 'e-book', '' ), array( 'it', 'e-book', '' ) ) ),
	'german'  => $book( 'Nurdeutsch', 'nurdeutsch', array( array( 'de', 'e-book', '8' ), array( 'de', 'printed', '18' ) ), array( 'pa_format' => 'printed' ) ),
	'french'  => $book( 'Nurfranz', 'nurfranz', array( array( 'fr', 'e-book', '7' ) ) ),
	// Printed is the default format, and there is no printed English edition.
	'formats' => $book( 'Formatbuch', 'formatbuch', array( array( 'de', 'printed', '20' ), array( 'de', 'e-book', '10' ), array( 'en', 'e-book', '' ), array( 'fr', 'printed', '' ), array( 'fr', 'e-book', '' ) ), array( 'pa_book-language' => 'fr', 'pa_format' => 'printed' ) ),
);
update_post_meta( $out['all']['id'], '_linguacart_title_en', 'Multilingual book' );
update_post_meta( $out['all']['id'], '_linguacart_title_fr', 'Livre multilingue' );
$described = wc_get_product( $out['all']['en e-book'] );
$described->set_description( 'Text der englischen Ausgabe.' );
$described->save();
update_post_meta( $described->get_id(), '_linguacart_long_en', 'Text of the English edition.' );

// A simple e-book, to be converted and put back.
$simple = new WC_Product_Simple();
$simple->set_props( array( 'name' => 'Altbuch', 'slug' => 'altbuch', 'regular_price' => '12', 'sale_price' => '11', 'sku' => 'ALT-1', 'global_unique_id' => '9780000000002', 'virtual' => true, 'downloadable' => true, 'download_limit' => 3, 'manage_stock' => true, 'stock_quantity' => 5, 'description' => 'Text "mit" \\ Zeichen.' ) );
$simple->set_downloads( $file( 'altbuch' ) );
$out['simple'] = $simple->save();
update_post_meta( $out['simple'], '_test_release', wp_slash( array( 'date' => '2027-01-01', 'note' => 'a "b" \\ c' ) ) );
echo wp_json_encode( $out );
