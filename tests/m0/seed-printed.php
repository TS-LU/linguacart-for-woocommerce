<?php
/**
 * Printed books for printed.mjs, after editions.mjs has created the attributes. All data is invented.
 */
$german = static fn( int $id, string $field, array $texts ) => array_walk( $texts, static fn( $text, $language ) => LinguaCart\Details::save( $id, $field, 'de' === $language ? '' : $language, $text ) );

// Books of an earlier run, so that the checks can be repeated in the same shop.
foreach ( array( 'druckbuch', 'notizbuch' ) as $slug ) {
	$old = get_page_by_path( $slug, OBJECT, 'product' );
	if ( $old ) {
		wc_get_product( $old->ID )->delete( true );
	}
}
$class = term_exists( 'buchsendung', 'product_shipping_class' );
$class = ( $class ? $class : wp_insert_term( 'Buchsendung', 'product_shipping_class', array( 'slug' => 'buchsendung' ) ) )['term_id'];
$zone  = array_values( array_filter( WC_Shipping_Zones::get_zones(), static fn( $z ) => 'Testzone' === $z['zone_name'] ) )[0];
$rate  = array_values( $zone['shipping_methods'] )[0];
update_option( $rate->get_instance_option_key(), array( 'title' => 'Postversand', 'tax_status' => 'none', 'cost' => '1', "class_cost_$class" => '3', 'type' => 'class' ) );
LinguaCart\ShopTexts::save( "shipping:flat_rate:{$rate->get_instance_id()}:title", 'en', 'By post' );
LinguaCart\ShopTexts::save( "shipping:flat_rate:{$rate->get_instance_id()}:title", 'fr', 'Par la poste' );
LinguaCart\ShopTexts::save( "shipping:flat_rate:{$rate->get_instance_id()}:title", 'it', 'Per posta' );

$folder = wp_upload_dir()['basedir'] . '/woocommerce_uploads';
wp_mkdir_p( $folder );
$editions = array();
$list     = array();
foreach ( array( 'pa_book-language' => array( 'de', 'en', 'fr', 'it' ), 'pa_format' => array( 'printed', 'e-book' ) ) as $taxonomy => $slugs ) {
	$attribute = new WC_Product_Attribute();
	$attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) );
	$attribute->set_name( $taxonomy );
	$attribute->set_options( array_map( static fn( $slug ) => get_term_by( 'slug', $slug, $taxonomy )->term_id, $slugs ) );
	$attribute->set_visible( true );
	$attribute->set_variation( true );
	$list[] = $attribute;
}
$book = new WC_Product_Variable();
$book->set_props( array( 'name' => 'Druckbuch', 'slug' => 'druckbuch' ) );
$book->set_attributes( $list );
$book->set_default_attributes( array( 'pa_format' => 'printed' ) );
$book->save();
$number = 0;
foreach ( array( 'printed' => '20', 'e-book' => '10' ) as $format => $price ) {
	foreach ( array( 'de', 'en', 'fr', 'it' ) as $language ) {
		$edition = new WC_Product_Variation();
		$edition->set_parent_id( $book->get_id() );
		$edition->set_attributes( array( 'pa_book-language' => $language, 'pa_format' => $format ) );
		$edition->set_props( array( 'regular_price' => 'de' === $language ? $price : '', 'global_unique_id' => (string) ( 9791000000000 + ++$number ) ) );
		if ( 'printed' === $format ) {
			$edition->set_props( array( 'manage_stock' => true, 'stock_quantity' => 50, 'weight' => '0.4', 'shipping_class_id' => $class ) );
		} else {
			file_put_contents( "$folder/druckbuch-$language.txt", "FILE druckbuch-$language" );
			chmod( "$folder/druckbuch-$language.txt", 0644 );
			$file = new WC_Product_Download();
			$file->set_id( wp_generate_uuid4() );
			$file->set_name( 'EPUB' );
			$file->set_file( wp_upload_dir()['baseurl'] . "/woocommerce_uploads/druckbuch-$language.txt" );
			$edition->set_props( array( 'virtual' => true, 'downloadable' => true, 'downloads' => array( $file ) ) );
		}
		$editions[ "$language $format" ] = $edition->save();
	}
}
update_post_meta( $book->get_id(), '_linguacart_title_en', 'Printed test book' );
update_post_meta( $book->get_id(), '_linguacart_title_fr', 'Livre papier' );
$german( $book->get_id(), 'safety', array( 'de' => 'Kein Spielzeug.', 'en' => 'Not a toy.', 'fr' => 'Pas un jouet.' ) );

// A printed book without editions.
$plain = new WC_Product_Simple();
$plain->set_props( array( 'name' => 'Notizbuch', 'slug' => 'notizbuch', 'regular_price' => '6', 'manage_stock' => true, 'stock_quantity' => 1, 'backorders' => 'notify', 'global_unique_id' => '4006381333931' ) );
$plain->save();
echo wp_json_encode( array( 'id' => $book->get_id(), 'plain' => $plain->get_id(), 'zone' => $rate->get_instance_id() ) + $editions );
