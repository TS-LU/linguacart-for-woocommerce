<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Adds the product, category and tag addresses of the other languages to the WordPress sitemap.
 * The entries are those of WordPress itself, with the language in the address, without what is not
 * translated.
 */
final class Sitemap extends \WP_Sitemaps_Provider {
	private const TYPES = array( 'product', 'product_cat', 'product_tag', 'product_brand' );

	public function __construct( private LanguageProvider $provider, private Routing $routing, private SearchEngines $engines ) {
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
		$this->routing->in_language(
			$language,
			function () use ( &$entries, $core, $page_num, $type, $language ): void {
				$entries = $this->translated_only( $type, $language, static fn() => $core->get_url_list( $page_num, $type ) );
			}
		);
		foreach ( $entries as &$entry ) {
			$entry['loc'] = $this->provider->localize_url( $entry['loc'], $language );
		}
		return $entries;
	}

	public function get_max_num_pages( $object_subtype = '' ) {
		list( $language, $type, $core ) = $this->source( $object_subtype );
		return $this->translated_only( $type, $language, static fn() => $core->get_max_num_pages( $type ) );
	}

	/** Runs the callback while WordPress lists only what is translated, so that pages are counted right too. */
	private function translated_only( string $type, string $language, callable $callback ) {
		if ( ! $this->engines->limits() ) {
			return $callback();
		}
		// The condition is added to the query of WordPress, so whatever the shop has chosen or left out itself stays so.
		$args = static fn( $args ) => array_merge( (array) $args, array( 'linguacart_translated' => $language, 'suppress_filters' => false ) );
		$post = fn( $where, $query ) => $query->get( 'linguacart_translated' ) === $language ? "$where AND {$this->engines->condition( $type, $language )}" : $where;
		$term = function ( $clauses, $taxonomies, $args ) use ( $type, $language ) {
			if ( ( $args['linguacart_translated'] ?? '' ) === $language ) {
				$clauses['where'] .= " AND {$this->engines->condition( $type, $language )}";
			}
			return $clauses;
		};
		add_filter( 'wp_sitemaps_posts_query_args', $args, PHP_INT_MAX );
		add_filter( 'wp_sitemaps_taxonomies_query_args', $args, PHP_INT_MAX );
		add_filter( 'posts_where', $post, 20, 2 );
		add_filter( 'terms_clauses', $term, 20, 3 );
		try {
			return $callback();
		} finally {
			remove_filter( 'wp_sitemaps_posts_query_args', $args, PHP_INT_MAX );
			remove_filter( 'wp_sitemaps_taxonomies_query_args', $args, PHP_INT_MAX );
			remove_filter( 'posts_where', $post, 20 );
			remove_filter( 'terms_clauses', $term, 20 );
		}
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
