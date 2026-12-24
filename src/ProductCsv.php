<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * The product export and import of WooCommerce carries the fields of LinguaCart as "Meta: …" columns.
 * They are cleaned here the way the edit screen does it, WooCommerce itself treats all of them as HTML.
 */
final class ProductCsv {
	public static function register(): void {
		add_filter( 'woocommerce_product_export_meta_value', array( self::class, 'value' ), 10, 2 );
		add_filter( 'woocommerce_product_importer_formatting_callbacks', array( self::class, 'callbacks' ), 10, 2 );
	}

	/** WooCommerce looks at the first character only. */
	public static function value( $value, $meta ) {
		return is_string( $value ) && str_starts_with( (string) ( $meta->key ?? '' ), '_linguacart_' ) ? TranslationFile::escape( $value ) : $value;
	}

	public static function callbacks( $callbacks, $importer ) {
		foreach ( $importer->get_mapped_keys() as $index => $heading ) {
			if ( is_string( $heading ) && str_starts_with( $heading, 'meta:_linguacart_' ) ) {
				$kind                = Translations::kind( substr( $heading, strlen( 'meta:' ) ) );
				$callbacks[ $index ] = static fn( $value ): string => Translations::clean( TranslationFile::unescape( (string) $value ), $kind );
			}
		}
		return $callbacks;
	}
}
