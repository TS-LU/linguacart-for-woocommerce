<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * WooCommerce builds the title and the attribute summary of a variation from term names and
 * attribute labels, and stores both, the title even while reading. Here they are built from
 * the original values.
 */
final class VariationDataStore extends \WC_Product_Variation_Data_Store_CPT {
	protected function generate_product_title( $product ) {
		return Content::original( fn() => parent::generate_product_title( $product ) );
	}

	protected function generate_attribute_summary( $product ) {
		return Content::original( fn() => parent::generate_attribute_summary( $product ) );
	}
}
