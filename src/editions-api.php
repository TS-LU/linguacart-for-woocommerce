<?php
/**
 * Functions about editions for other plugins and themes. They work without a language plugin too.
 */

defined( 'ABSPATH' ) || exit;

/**
 * The edition of a book in a language that customers can see, or null.
 *
 * @param WC_Product|int        $product    The book.
 * @param array<string, string> $attributes Further attributes, for example array( 'pa_format' => 'e-book' ).
 */
function linguacart_get_edition( $product, string $language, array $attributes = array() ): ?WC_Product_Variation {
	$product = $product instanceof WC_Product ? $product : wc_get_product( $product );
	return $product ? LinguaCart\Editions::find( $product, $language, $attributes ) : null;
}

/** Language of an edition, for example "fr", or an empty string. */
function linguacart_edition_language( WC_Product_Variation $edition ): string {
	return LinguaCart\Editions::language_of( $edition );
}

/**
 * Delivery time, manufacturer, responsible person and safety information of a product or an
 * edition in the language of the page, for themes without product tabs. Empty for what is not
 * shipped. Plain text, to be escaped.
 *
 * @return array<string, array{label: string, value: string}>
 */
function linguacart_product_details( WC_Product $product ): array {
	return LinguaCart\Plugin::$details->details( $product );
}
