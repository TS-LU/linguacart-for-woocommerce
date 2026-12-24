<?php
update_option( 'woocommerce_coming_soon', 'no' );
update_option( 'woocommerce_currency', 'EUR' );
update_option( 'woocommerce_default_country', 'LU' );
update_option( 'woocommerce_permalinks', array( 'product_base' => '/produkt', 'category_base' => 'kategorie', 'tag_base' => 'schlagwort' ) );
update_option( 'woocommerce_bacs_settings', array( 'enabled' => 'yes', 'title' => 'Testzahlung' ) );
WC_Install::create_pages();

// One translated page per language for cart, checkout, account and terms.
$terms = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'AGB', 'post_name' => 'agb', 'post_content' => 'Testtext.' ) );
update_option( 'woocommerce_terms_page_id', $terms );
foreach ( array( 'shop', 'cart', 'checkout', 'myaccount', 'terms' ) as $key ) {
	$id = wc_get_page_id( $key );
	pll_set_post_language( $id, 'de' );
	$translations = array( 'de' => $id );
	foreach ( array( 'en', 'fr', 'it' ) as $language ) {
		$source = get_post( $id );
		$copy   = wp_insert_post(
			array(
				'post_type'    => 'page',
				'post_status'  => 'publish',
				// The shop page title is what the product list shows as its heading.
				'post_title'   => 'shop' === $key ? array( 'en' => 'Store', 'fr' => 'Boutique', 'it' => 'Negozio' )[ $language ] : $source->post_title . ' ' . strtoupper( $language ),
				'post_name'    => $key . '-' . $language,
				'post_content' => wp_slash( $source->post_content ),
			)
		);
		pll_set_post_language( $copy, $language );
		$translations[ $language ] = $copy;
	}
	pll_save_post_translations( $translations );
}

$category = wp_insert_term( 'Testromane', 'product_cat', array( 'slug' => 'testromane' ) );

$tag = wp_insert_term( 'Testreihe', 'product_tag', array( 'slug' => 'testreihe' ) );

$simple = new WC_Product_Simple();
$simple->set_props( array( 'name' => 'Testheft', 'slug' => 'testheft', 'regular_price' => '5', 'virtual' => true, 'category_ids' => array( $category['term_id'] ) ) );
$simple->save();

$attributes = array();
foreach ( array( 'Buchsprache' => array( 'Deutsch', 'English' ), 'Format' => array( 'E-Book', 'Gedruckt' ) ) as $name => $options ) {
	$attribute = new WC_Product_Attribute();
	$attribute->set_name( $name );
	$attribute->set_options( $options );
	$attribute->set_visible( true );
	$attribute->set_variation( true );
	$attributes[] = $attribute;
}
$book = new WC_Product_Variable();
$book->set_props( array( 'name' => 'Testbuch', 'slug' => 'testbuch', 'category_ids' => array( $category['term_id'] ) ) );
$book->set_tag_ids( array( $tag['term_id'] ) );
$book->set_attributes( $attributes );
$book->save();

$variations = array();
foreach ( array( array( 'Deutsch', 'E-Book', '10' ), array( 'English', 'E-Book', '11' ), array( 'Deutsch', 'Gedruckt', '20' ), array( 'English', 'Gedruckt', '21' ) ) as list( $language, $format, $price ) ) {
	$variation = new WC_Product_Variation();
	$variation->set_parent_id( $book->get_id() );
	$variation->set_attributes( array( 'buchsprache' => $language, 'format' => $format ) );
	$variation->set_regular_price( $price );
	$variation->set_virtual( 'E-Book' === $format );
	$variation->save();
	$variations[ $language . ' ' . $format ] = $variation->get_id();
}
WC_Product_Variable::sync( $book->get_id() );

// The English e-book is a pre-order, set up the way YITH Pre-Order (free) stores it.
$preorder = wc_get_product( $variations['English E-Book'] );
$preorder->update_meta_data( '_ywpo_preorder', 'yes' );
$preorder->update_meta_data( '_ywpo_for_sale_date', time() + 30 * DAY_IN_SECONDS );
$preorder->save();

// Content translations, stored the way the plugin reads them. Italian stays empty on purpose.
$book->set_props( array( 'short_description' => 'Kurztext zum Testbuch.', 'description' => 'Langtext zum Testbuch.' ) );
$book->save();
foreach ( array(
	'title_en' => 'Test book',
	'short_en' => 'Short text of the test book.',
	'long_en'  => 'Long text of the <strong>test book</strong>.',
	'title_fr' => 'Livre d’essai',
	'attribute_buchsprache_en' => 'Book language',
) as $key => $value ) {
	update_post_meta( $book->get_id(), '_linguacart_' . $key, $value );
}
update_term_meta( $category['term_id'], '_linguacart_name_en', 'Test novels' );
update_term_meta( $category['term_id'], '_linguacart_description_en', 'Novels made up for tests.' );
wp_update_term( $category['term_id'], 'product_cat', array( 'description' => 'Erfundene Romane.' ) );
update_term_meta( $tag['term_id'], '_linguacart_name_en', 'Test series' );

// A cover image with an alternative text.
$upload = wp_upload_bits( 'cover.png', null, base64_decode( 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' ) );
$image  = wp_insert_attachment( array( 'post_mime_type' => 'image/png', 'post_title' => 'cover', 'post_status' => 'inherit' ), $upload['file'], $book->get_id() );
wp_update_attachment_metadata( $image, array( 'width' => 1, 'height' => 1, 'file' => _wp_relative_upload_path( $upload['file'] ) ) );
update_post_meta( $image, '_wp_attachment_image_alt', 'Titelbild des Testbuchs' );
update_post_meta( $image, '_linguacart_alt_en', 'Cover of the test book' );
$book->set_image_id( $image );
$book->save();

// A global attribute with one term, on the simple product.
$binding_id = wc_create_attribute( array( 'name' => 'Einband', 'slug' => 'einband' ) );
register_taxonomy( 'pa_einband', array( 'product' ) );
$hardcover = wp_insert_term( 'Festeinband', 'pa_einband' );
$binding   = new WC_Product_Attribute();
$binding->set_id( $binding_id );
$binding->set_name( 'pa_einband' );
$binding->set_options( array( $hardcover['term_id'] ) );
$binding->set_visible( true );
$size = new WC_Product_Attribute();
$size->set_name( 'Größe' );
$size->set_options( array( 'Klein' ) );
$size->set_visible( true );
$simple->set_attributes( array( $binding, $size ) );
$simple->save();
update_option( 'linguacart_attribute_labels', array( $binding_id => array( 'en' => 'Binding' ) ) );
update_term_meta( $hardcover['term_id'], '_linguacart_name_en', 'Hardcover' );

// A variation named after a value of the global attribute.
$bound = new WC_Product_Variable();
$bound->set_props( array( 'name' => 'Varbuch', 'slug' => 'varbuch' ) );
$choice = new WC_Product_Attribute();
$choice->set_id( $binding_id );
$choice->set_name( 'pa_einband' );
$choice->set_options( array( $hardcover['term_id'] ) );
$choice->set_visible( true );
$choice->set_variation( true );
$bound->set_attributes( array( $choice ) );
$bound->save();
$hard = new WC_Product_Variation();
$hard->set_parent_id( $bound->get_id() );
$hard->set_attributes( array( 'pa_einband' => 'festeinband' ) );
$hard->set_props( array( 'regular_price' => '12', 'manage_stock' => true, 'stock_quantity' => 10 ) );
$hard->save();
update_post_meta( $bound->get_id(), '_linguacart_title_en', 'Var book' );

// A category whose name WordPress stores encoded.
$crime = wp_insert_term( 'Romane & Krimis', 'product_cat', array( 'slug' => 'krimis' ) );
update_term_meta( $crime['term_id'], '_linguacart_name_en', 'Novels & "Crime"' );

// A brand of WooCommerce. Italian stays empty on purpose.
$brand = wp_insert_term( 'Testmarke', 'product_brand', array( 'slug' => 'testmarke', 'description' => 'Erfundene Marke.' ) );
wp_set_object_terms( $book->get_id(), array( $brand['term_id'] ), 'product_brand' );
update_term_meta( $brand['term_id'], '_linguacart_name_en', 'Test brand' );
update_term_meta( $brand['term_id'], '_linguacart_description_en', 'A brand made up for tests.' );
update_term_meta( $brand['term_id'], '_linguacart_name_fr', 'Marque d’essai' );

// Printed editions need a shipping method.
$zone = new WC_Shipping_Zone();
$zone->set_zone_name( 'Testzone' );
$zone->add_location( 'LU', 'country' );
$zone->save();
$zone->add_shipping_method( 'flat_rate' );

// Read by the checks.
file_put_contents( '/tmp/seed.json', wp_json_encode( array( 'simple' => $simple->get_id(), 'book' => $book->get_id(), 'variations' => $variations, 'category' => $category['term_id'], 'crime' => $crime['term_id'], 'brand' => $brand['term_id'], 'bound' => $hard->get_id() ) ) );
