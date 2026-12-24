<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Every product and every list has an address in every language, translated or not. Customers can use
 * all of them, search engines are only told about the ones that are translated: the others show the
 * text of the default language once more. The default language is never touched.
 */
final class SearchEngines {
	/** Setting: "yes" announces untranslated pages as well. */
	private const ALL = 'linguacart_index_untranslated';

	/** The texts that decide, most important first. */
	private const PRODUCT = array( 'long', 'short', 'title' );
	private const TERM    = array( 'description', 'name' );

	public function __construct( private LanguageProvider $provider, private Routing $routing ) {}

	public function register(): void {
		// Before the one about deletion, which stays last.
		add_filter( 'woocommerce_get_settings_products', array( $this, 'setting' ), 20, 2 );
		if ( ! $this->limits() ) {
			return;
		}
		add_filter( 'pll_rel_hreflang_attributes', array( $this, 'alternates' ), 20 );
		// Whatever prints the head of the page, and for feeds, which have none.
		add_action( 'template_redirect', array( $this, 'header' ), 1 );
		add_filter( 'wp_robots', fn( $robots ) => $this->hides_page() ? wp_robots_no_robots( (array) $robots ) : $robots, 20 );
		// These plugins replace the tag of WordPress with their own.
		add_filter( 'wpseo_robots_array', array( $this, 'named_robots' ), 20 );
		add_filter( 'rank_math/frontend/robots', array( $this, 'named_robots' ), 20 );
		add_filter( 'aioseo_robots_meta', array( $this, 'aioseo_robots' ), 20 );
	}

	/** False where the shop wants all pages in search engines. */
	public function limits(): bool {
		return 'yes' !== get_option( self::ALL, 'no' );
	}

	/**
	 * The main text decides: the long description, without one the short description, without that
	 * the title. For a category, tag or brand it is the description, else the name. A title alone
	 * is not enough, a name that is the same in all languages is no obstacle.
	 *
	 * @param string $type "product" or a taxonomy.
	 */
	public function is_translated( string $type, int $id, string $language ): bool {
		if ( $language === $this->provider->default_language() ) {
			return true;
		}
		if ( 'product' === $type ) {
			$post      = get_post( $id );
			$originals = $post ? array(
				'long'  => $post->post_content,
				'short' => $post->post_excerpt,
			) : array();
			return self::decide( self::PRODUCT, $originals, static fn( $field ) => '' !== Translations::post( $id, $field, $language ) );
		}
		$term = get_term( $id, $type );
		return self::decide(
			self::TERM,
			array( 'description' => $term instanceof \WP_Term ? $term->description : '' ),
			static fn( $field ) => '' !== Translations::term( $id, $field, $language )
		);
	}

	/**
	 * The same rule as a condition for a database query on products, or on terms with their taxonomy.
	 * The database decides, so no text and no list of IDs is loaded, however large the shop is.
	 */
	public function condition( string $type, string $language ): string {
		global $wpdb;
		$keys = array_map( static fn( $field ) => "_linguacart_{$field}_{$language}", 'product' === $type ? self::PRODUCT : self::TERM );
		// A later text counts only where the originals of the earlier ones are empty. One subquery for all of them is much faster than one each.
		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQLPlaceholders -- names of tables only, the keys come as one array.
		return 'product' === $type
			? $wpdb->prepare( "EXISTS ( SELECT 1 FROM {$wpdb->postmeta} lc WHERE lc.post_id = {$wpdb->posts}.ID AND lc.meta_value <> '' AND ( lc.meta_key = %s OR ( {$wpdb->posts}.post_content = '' AND ( lc.meta_key = %s OR ( {$wpdb->posts}.post_excerpt = '' AND lc.meta_key = %s ) ) ) ) )", $keys )
			// WordPress calls the tables t and tt in its queries for terms.
			: $wpdb->prepare( "EXISTS ( SELECT 1 FROM {$wpdb->termmeta} lc WHERE lc.term_id = t.term_id AND lc.meta_value <> '' AND ( lc.meta_key = %s OR ( tt.description = '' AND lc.meta_key = %s ) ) )", $keys );
		// phpcs:enable
	}

	/**
	 * @param string[]              $fields
	 * @param array<string, string> $originals
	 * @param callable(string):bool $given Whether a field has a translation.
	 */
	private static function decide( array $fields, array $originals, callable $given ): bool {
		foreach ( $fields as $field ) {
			if ( $given( $field ) ) {
				return true;
			}
			if ( '' !== trim( (string) ( $originals[ $field ] ?? '' ), ' ' ) ) {
				return false;
			}
		}
		return false;
	}

	/** @param array<string, string> $alternates Address per language code. */
	public function alternates( $alternates ) {
		$object = $this->shown();
		if ( ! $object || ! is_array( $alternates ) ) {
			return $alternates;
		}
		if ( $this->hides_page() ) {
			return array();
		}
		$address = $this->routing->queried_address();
		foreach ( $this->provider->languages() as $language ) {
			if ( ! $this->is_translated( $object[0], $object[1], $language ) ) {
				$alternates = array_diff( $alternates, array( $this->provider->localize_url( $address, $language ) ) );
			}
		}
		// A page without another language announces nothing.
		return count( $alternates ) > 1 ? $alternates : array();
	}

	public function header(): void {
		if ( $this->hides_page() && ! headers_sent() ) {
			header( 'X-Robots-Tag: noindex, follow' );
		}
	}

	/** Yoast SEO and Rank Math: the value under the name of the directive. */
	public function named_robots( $robots ) {
		return $this->hides_page() ? array(
			'index'  => 'noindex',
			'follow' => is_array( $robots ) ? $robots['follow'] ?? 'follow' : 'follow',
		) : $robots;
	}

	/** All in One SEO: a directive is on where it is not empty. */
	public function aioseo_robots( $robots ) {
		return $this->hides_page() ? array_filter(
			array(
				'noindex'  => 'noindex',
				'nofollow' => is_array( $robots ) ? $robots['nofollow'] ?? '' : '',
			)
		) : $robots;
	}

	public function setting( $settings, $section ) {
		return EditionsAdmin::SECTION !== $section ? $settings : array_merge(
			$settings,
			array(
				array(
					'id'    => 'linguacart_search_engines',
					'type'  => 'title',
					'title' => __( 'Search engines', 'linguacart-for-woocommerce' ),
				),
				array(
					'id'      => self::ALL,
					'type'    => 'checkbox',
					'title'   => __( 'Untranslated pages', 'linguacart-for-woocommerce' ),
					'desc'    => __( 'Let search engines list products, categories, tags and brands in languages they are not translated into. Without this, such pages work for customers, but are marked "noindex" and left out of hreflang and the sitemap.', 'linguacart-for-woocommerce' ),
					'default' => 'no',
				),
				array(
					'id'   => 'linguacart_search_engines',
					'type' => 'sectionend',
				),
			)
		);
	}

	private function hides_page(): bool {
		$object   = $this->shown();
		$language = $this->provider->current();
		return $object && '' !== $language && ! $this->is_translated( $object[0], $object[1], $language );
	}

	/** @return array{0: string, 1: int}|null Type and ID of the product or list shown. */
	private function shown(): ?array {
		if ( ! did_action( 'wp' ) ) {
			return null;
		}
		if ( is_product() ) {
			return array( 'product', get_queried_object_id() );
		}
		$term = get_queried_object();
		return $term instanceof \WP_Term && Translations::is_shop_taxonomy( $term->taxonomy ) ? array( $term->taxonomy, $term->term_id ) : null;
	}
}
