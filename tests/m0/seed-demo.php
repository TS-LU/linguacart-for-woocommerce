<?php
/** Invented books for screenshots.mjs. Deletes the products of the checks. */
require_once ABSPATH . 'wp-admin/includes/image.php';
foreach ( wc_get_products( array( 'limit' => -1 ) ) as $product ) {
	$product->delete( true );
}
foreach ( get_terms( array( 'taxonomy' => array( 'product_cat', 'product_tag', 'product_brand' ), 'hide_empty' => false, 'exclude' => array( (int) get_option( 'default_product_cat' ) ) ) ) as $term ) {
	wp_delete_term( $term->term_id, $term->taxonomy );
}
wc_delete_attribute( wc_attribute_taxonomy_id_by_name( 'pa_einband' ) );
update_option( 'woocommerce_thumbnail_cropping', 'uncropped' );
$cover = static function ( string $name, string $alt ): int {
	$upload = wp_upload_bits( "$name.png", null, file_get_contents( "/tmp/demo/$name.png" ) );
	$image  = wp_insert_attachment( array( 'post_mime_type' => 'image/png', 'post_title' => $name, 'post_status' => 'inherit' ), $upload['file'] );
	wp_update_attachment_metadata( $image, wp_generate_attachment_metadata( $image, $upload['file'] ) );
	update_post_meta( $image, '_wp_attachment_image_alt', $alt );
	return $image;
};
$category = wp_insert_term( 'Romane', 'product_cat', array( 'slug' => 'romane' ) )['term_id'];
update_term_meta( $category, '_linguacart_name_en', 'Novels' );
update_term_meta( $category, '_linguacart_name_fr', 'Romans' );
$books = array(
	'lighthouse' => array( 'Die Leuchtturmbriefe', 'The Lighthouse Letters', 'Les lettres du phare', 'Ein Sommer auf der Insel, und jeden Morgen ein Brief ohne Absender.', 'One summer on the island, and every morning a letter without a sender.', 'Un été sur l’île, et chaque matin une lettre sans expéditeur.', '9.99', array( 'de', 'en', 'fr' ) ),
	'orchard'    => array( 'Der stille Garten', 'The Quiet Orchard', 'Le verger silencieux', 'Drei Schwestern erben einen Obstgarten.', 'Three sisters inherit an orchard.', 'Trois sœurs héritent d’un verger.', '8.99', array( 'de', 'en' ) ),
	'night'      => array( 'Nachtzug nach Norden', 'Night Train North', 'Train de nuit vers le nord', 'Eine Reise, elf Abteile, ein Geheimnis.', 'One journey, eleven compartments, one secret.', 'Un voyage, onze compartiments, un secret.', '10.99', array( 'de', 'en', 'fr' ) ),
	'paper'      => array( 'Die Papierstadt', 'The Paper City', '', 'Eine Stadt, die jede Nacht neu gefaltet wird.', 'A city that is folded anew every night.', '', '7.99', array( 'de' ) ),
);
$out = array();
foreach ( $books as $key => list( $de, $en, $fr, $short_de, $short_en, $short_fr, $price, $languages ) ) {
	$attributes = array();
	foreach ( array( 'pa_book-language' => $languages, 'pa_format' => array( 'e-book', 'printed' ) ) as $taxonomy => $slugs ) {
		$attribute = new WC_Product_Attribute();
		$attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) );
		$attribute->set_name( $taxonomy );
		$attribute->set_options( array_map( static fn( $slug ) => get_term_by( 'slug', $slug, $taxonomy )->term_id, $slugs ) );
		$attribute->set_visible( true );
		$attribute->set_variation( true );
		$attributes[] = $attribute;
	}
	$book = new WC_Product_Variable();
	$book->set_props( array( 'name' => $de, 'slug' => sanitize_title( $en ), 'short_description' => $short_de, 'description' => $short_de, 'category_ids' => array( $category ), 'image_id' => $cover( $key, $de ) ) );
	$book->set_attributes( $attributes );
	$book->set_default_attributes( array( 'pa_format' => 'e-book' ) );
	$id = $book->save();
	foreach ( array_filter( array( 'title_en' => $en, 'short_en' => $short_en, 'long_en' => $short_en, 'title_fr' => $fr, 'short_fr' => $short_fr ) ) as $field => $text ) {
		update_post_meta( $id, "_linguacart_$field", $text );
	}
	foreach ( $languages as $language ) {
		foreach ( array( 'e-book' => $price, 'printed' => (string) ( $price + 8 ) ) as $format => $amount ) {
			$edition = new WC_Product_Variation();
			$edition->set_parent_id( $id );
			$edition->set_attributes( array( 'pa_book-language' => $language, 'pa_format' => $format ) );
			$edition->set_regular_price( 'de' === $language ? $amount : '' );
			$edition->set_virtual( 'e-book' === $format );
			$edition->save();
		}
	}
	WC_Product_Variable::sync( $id );
	$out[ $key ] = array( 'id' => $id, 'path' => wp_parse_url( get_permalink( $id ), PHP_URL_PATH ) );
}
update_option( 'blogname', 'Harbour Books' );
update_user_meta( 1, 'locale', 'en_US' );
echo wp_json_encode( $out );
