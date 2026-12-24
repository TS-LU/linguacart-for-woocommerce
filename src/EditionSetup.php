<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Creates the attributes of editions: book language, with a value per language, and format. */
final class EditionSetup {
	public function __construct( private LanguageProvider $provider ) {}

	/**
	 * Existing attributes and values with the same slug are used as they are.
	 *
	 * @throws \RuntimeException Where WooCommerce refuses an attribute or a value.
	 */
	public function run(): void {
		$languages = array();
		foreach ( $this->provider->names() as $language => $name ) {
			$languages[ $language ] = fn( string $in ): string => Editions::language_name( $language, $this->provider->locale( $in ) );
		}
		$attribute = $this->attribute( 'book-language', 'Book language' );
		foreach ( $this->provider->names() as $language => $name ) {
			$term = $this->term( $attribute, $language, $languages[ $language ], $name );
			if ( '' === Editions::term_language( $term ) ) {
				update_term_meta( $term, Editions::LANGUAGE, $language );
			}
		}
		$format = $this->attribute( 'format', 'Format' );
		foreach ( array(
			'e-book'  => 'E-book',
			'printed' => 'Printed book',
		) as $slug => $name ) {
			$this->term( $format, $slug, fn( string $in ): string => $this->translated( $name, $in ), $name );
		}
		update_option( Editions::ATTRIBUTE, wc_attribute_taxonomy_id_by_name( $attribute ) );
	}

	/** Taxonomy of the attribute, created where it is missing. */
	private function attribute( string $slug, string $name ): string {
		$taxonomy = wc_attribute_taxonomy_name( $slug );
		if ( wc_attribute_taxonomy_id_by_name( $slug ) ) {
			return $taxonomy;
		}
		$own = $this->translated( $name, $this->provider->default_language() );
		$id  = wc_create_attribute(
			array(
				'name' => '' === $own ? $name : $own,
				'slug' => $slug,
			)
		);
		if ( is_wp_error( $id ) ) {
			throw new \RuntimeException( esc_html( $id->get_error_message() ) );
		}
		// WooCommerce registers it with the next request.
		register_taxonomy( $taxonomy, array( 'product' ), array( 'hierarchical' => false ) );
		foreach ( $this->others() as $language ) {
			Translations::save_label( (int) $id, $language, $this->translated( $name, $language ) );
		}
		return $taxonomy;
	}

	/** @param callable(string):string $name Name in a language, or an empty string. */
	private function term( string $taxonomy, string $slug, callable $name, string $otherwise ): int {
		$term = get_term_by( 'slug', $slug, $taxonomy );
		if ( $term instanceof \WP_Term ) {
			return $term->term_id;
		}
		$own     = $name( $this->provider->default_language() );
		$created = wp_insert_term( '' === $own ? $otherwise : $own, $taxonomy, array( 'slug' => $slug ) );
		if ( is_wp_error( $created ) ) {
			throw new \RuntimeException( esc_html( $created->get_error_message() ) );
		}
		foreach ( $this->others() as $language ) {
			Translations::save_term( (int) $created['term_id'], 'name', $language, $name( $language ) );
		}
		return (int) $created['term_id'];
	}

	/** One of the names below in a language, or an empty string where the plugin has no translation. */
	private function translated( string $name, string $language ): string {
		$text = Language::run(
			$this->provider,
			$language,
			static fn(): string => array(
				'Book language' => __( 'Book language', 'linguacart-for-woocommerce' ),
				'Format'        => __( 'Format', 'linguacart-for-woocommerce' ),
				'E-book'        => __( 'E-book', 'linguacart-for-woocommerce' ),
				'Printed book'  => __( 'Printed book', 'linguacart-for-woocommerce' ),
			)[ $name ]
		);
		return $text === $name && ! str_starts_with( $this->provider->locale( $language ), 'en' ) ? '' : $text;
	}

	/** @return string[] */
	private function others(): array {
		return array_diff( $this->provider->languages(), array( $this->provider->default_language() ) );
	}
}
