<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Adds the product, category and tag addresses of the other languages to the WordPress sitemap.
 * The entries are those of WordPress itself, with the language in the address.
 */
final class Sitemap extends \WP_Sitemaps_Provider {
	private const TYPES = array( 'product', 'product_cat', 'product_tag', 'product_brand' );

	public function __construct( private LanguageProvider $provider, private Routing $routing ) {
		$this->name        = 'linguacart';
		$this->object_type = 'linguacart';
	}

	/** @return array<string, object> */
	public function get_object_subtypes() {
		$subtypes = array();
		foreach ( $this->provider->languages() as $language ) {
			if ( $language === $this->provider->default_language() ) {
				continue;
			}
			foreach ( $this->listed_types() as $type ) {
				$subtypes[ "$language-$type" ] = (object) array( 'name' => "$language-$type" );
			}
		}
		return $subtypes;
	}

	public function get_url_list( $page_num, $object_subtype = '' ) {
		list( $language, $type, $core ) = $this->source( $object_subtype );
		$entries                        = array();
		$this->routing->default_address(
			static function () use ( &$entries, $core, $page_num, $type ): void {
				$entries = $core->get_url_list( $page_num, $type );
			}
		);
		foreach ( $entries as &$entry ) {
			$entry['loc'] = $this->provider->localize_url( $entry['loc'], $language );
		}
		return $entries;
	}

	public function get_max_num_pages( $object_subtype = '' ) {
		list( , $type, $core ) = $this->source( $object_subtype );
		return $core->get_max_num_pages( $type );
	}

	/**
	 * The shop types WordPress itself lists: a shop may have taken some out of its sitemap.
	 *
	 * @return string[]
	 */
	private function listed_types(): array {
		$listed = ( new \WP_Sitemaps_Posts() )->get_object_subtypes() + ( new \WP_Sitemaps_Taxonomies() )->get_object_subtypes();
		return array_values( array_intersect( self::TYPES, array_keys( $listed ) ) );
	}

	/** @return array{0: string, 1: string, 2: \WP_Sitemaps_Provider} */
	private function source( string $subtype ): array {
		// Language slugs may contain a hyphen, the types do not.
		$cut  = (int) strrpos( $subtype, '-' );
		$type = substr( $subtype, $cut + 1 );
		return array(
			substr( $subtype, 0, $cut ),
			$type,
			'product' === $type ? new \WP_Sitemaps_Posts() : new \WP_Sitemaps_Taxonomies(),
		);
	}
}
