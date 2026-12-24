<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Gives products, product categories, tags, attribute archives and the shop one address per
 * language. Products stay a single, untranslated post type, so the language is in the address only.
 */
final class Routing {
	/** Option: address base of brands, for all languages. */
	private const BRAND_BASE = 'linguacart_brand_base';

	/** True while the address of the default language is being built. */
	private bool $plain = false;

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'register_taxonomy_product_brand', array( $this, 'brand_base' ) );
		add_filter( 'rewrite_rules_array', array( $this, 'rewrite_rules' ), 20 );
		add_filter( 'post_type_link', array( $this, 'product_link' ), 20, 2 );
		add_filter( 'term_link', array( $this, 'term_link' ), 20, 3 );
		add_filter( 'post_type_archive_link', array( $this, 'archive_link' ), 20, 2 );
		add_filter( 'page_link', array( $this, 'page_link' ), 20, 3 );
		add_filter( 'woocommerce_breadcrumb_home_url', array( $this, 'breadcrumb_home' ) );
		// Language switcher and hreflang of the language plugin, which only knows translated content.
		add_filter( 'pll_translation_url', array( $this, 'translation_url' ), 10, 2 );
		add_action( 'wp_head', array( $this, 'archive_canonical' ) );
		// Two places WooCommerce and WordPress lead out of the language.
		add_filter( 'get_product_search_form', array( $this, 'search_form' ) );
		add_filter( 'comment_post_redirect', array( $this, 'review_redirect' ), 10, 2 );
		// Where the shop is a real page: the front page, or a theme without a product archive.
		add_filter( 'woocommerce_get_shop_page_id', array( $this, 'shop_page_id' ) );
		add_action( 'wp', array( $this, 'reload_shop_page' ) );
		// Before the canonical redirects of Polylang and WordPress.
		add_action( 'template_redirect', array( $this, 'redirect_shop_page' ), 3 );
	}

	/**
	 * @param array<string, string> $rules
	 * @return array<string, string>
	 */
	public function rewrite_rules( array $rules ): array {
		$prefixed = array();
		foreach ( $this->provider->languages() as $language ) {
			if ( $language === $this->provider->default_language() ) {
				continue;
			}
			foreach ( $rules as $pattern => $query ) {
				if ( preg_match( '/[?&](product|product_cat|product_tag|product_brand|pa_[^=&]+)=|[?&]post_type=product(&|$)/', $query ) ) {
					// A literal prefix adds no capture group, so the match numbers stay valid.
					// No lang query var: Polylang reads the language from the address, and on a
					// category archive the var would hide all products, which have no language.
					$prefixed[ $language . '/' . ltrim( $pattern, '^' ) ] = $query;
				}
			}
		}
		return $prefixed + $rules;
	}

	/**
	 * Without a setting of the shop, WooCommerce translates the address base of brands by the
	 * language of the request, so rules and links would not match. The one of the default language
	 * is kept.
	 */
	public function brand_base( $args ) {
		if ( ! is_array( $args ) || ! isset( $args['rewrite']['slug'] ) || '' !== (string) get_option( 'woocommerce_brand_permalink', '' ) ) {
			return $args;
		}
		$base = (string) get_option( self::BRAND_BASE, '' );
		if ( '' === $base ) {
			// phpcs:ignore WordPress.WP.I18n.TextDomainMismatch -- the text WooCommerce makes the address of.
			$base = Language::run( $this->provider, $this->provider->default_language(), static fn(): string => __( 'brand', 'woocommerce' ) );
			update_option( self::BRAND_BASE, $base );
			delete_option( 'rewrite_rules' );
		}
		$args['rewrite']['slug'] = $base;
		return $args;
	}

	public function product_link( string $url, \WP_Post $post ): string {
		return 'product' === $post->post_type ? $this->localize( $url ) : $url;
	}

	public function term_link( string $url, \WP_Term $term, string $taxonomy ): string {
		return Translations::is_shop_taxonomy( $taxonomy ) ? $this->localize( $url ) : $url;
	}

	public function archive_link( string $url, string $post_type ): string {
		return 'product' === $post_type ? $this->localize( $url ) : $url;
	}

	/**
	 * The shop page and its translations stand for the product list, so menus and buttons that
	 * point to one of them lead there.
	 */
	public function page_link( $link, $page_id, $sample = false ) {
		$shop = $this->shop_page();
		if ( $this->plain || $sample || ! $shop ) {
			return $link;
		}
		if ( (int) $page_id === $shop ) {
			$language = $this->provider->current();
		} else {
			$language = $this->provider->page_language( (int) $page_id );
			if ( '' === $language || $this->provider->page_translation( $shop, $language ) !== (int) $page_id ) {
				return $link;
			}
		}
		$archive = $this->shop_address();
		return '' === $archive ? $link : $this->provider->localize_url( $archive, $language );
	}

	/**
	 * WooCommerce recognises the shop page by its ID. Where the page itself is shown, as the front
	 * page or with a theme that gets no product archive, each language needs its own page. Only
	 * once the request is parsed: before that, WooCommerce builds the archive address from the ID.
	 */
	public function shop_page_id( $page_id ) {
		$language = $this->provider->current();
		$page     = (int) $page_id;
		if ( $page <= 0 || '' === $language || $language === $this->provider->default_language() || ! did_action( 'parse_request' ) ) {
			return $page_id;
		}
		$translation = $this->provider->page_translation( $page, $language );
		if ( ! $translation ) {
			return $page_id;
		}
		$front = (int) get_option( 'page_on_front' ) === $translation && 'page' === get_option( 'show_on_front' );
		return $front || ! $this->has_product_archive() ? $translation : $page_id;
	}

	/** WooCommerce reads the shop page for themes without support before the language is settled. */
	public function reload_shop_page(): void {
		if ( ! $this->has_product_archive() && class_exists( 'WC_Template_Loader' ) ) {
			\WC_Template_Loader::init();
		}
	}

	public function search_form( $form ) {
		$language = $this->provider->current();
		if ( '' === $language || $language === $this->provider->default_language() ) {
			return $form;
		}
		return str_replace(
			'action="' . esc_url( home_url( '/' ) ) . '"',
			'action="' . esc_url( $this->provider->home_url( $language ) ) . '"',
			(string) $form
		);
	}

	/** wp-comments-post.php has no language in its address, the page the review came from has. */
	public function review_redirect( $location, $comment ) {
		if ( 'product' !== get_post_type( (int) $comment->comment_post_ID ) ) {
			return $location;
		}
		$referer = (string) wp_get_raw_referer();
		foreach ( $this->provider->languages() as $language ) {
			$home = trailingslashit( $this->provider->home_url( $language ) );
			if ( $language !== $this->provider->default_language() && str_starts_with( $referer, $home ) ) {
				return $this->provider->localize_url( (string) $location, $language );
			}
		}
		return $location;
	}

	public function redirect_shop_page(): void {
		$shop = $this->shop_page();
		if ( ! $shop || is_preview() || ! is_page() ) {
			return;
		}
		$page_id  = get_queried_object_id();
		$language = $this->provider->page_language( $page_id );
		if ( $page_id === $shop || '' === $language || $this->provider->page_translation( $shop, $language ) !== $page_id ) {
			return;
		}
		// Without a product archive the translated page is the shop.
		$archive = $this->shop_address();
		if ( '' === $archive ) {
			return;
		}
		$target = $this->provider->localize_url( $archive, $language );
		// wp_safe_redirect() cleans the whole address. esc_url_raw() would read the query as a host name.
		$query  = isset( $_SERVER['QUERY_STRING'] ) ? wp_sanitize_redirect( wp_unslash( $_SERVER['QUERY_STRING'] ) ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
		if ( '' !== $query ) {
			$target .= ( str_contains( $target, '?' ) ? '&' : '?' ) . $query;
		}
		wp_safe_redirect( $target, 301 );
		exit;
	}

	public function breadcrumb_home( $url ) {
		$language = $this->provider->current();
		return '' === $language ? $url : $this->provider->home_url( $language );
	}

	public function translation_url( $url, $language ) {
		if ( $url ) {
			return $url;
		}
		$address = $this->queried_address();
		return '' === $address ? $url : $this->provider->localize_url( $address, (string) $language );
	}

	/** WordPress prints a canonical address for single products, but none for archives. */
	public function archive_canonical(): void {
		// SEO plugins print their own.
		if ( is_search() || is_singular() || defined( 'WPSEO_VERSION' ) || defined( 'RANK_MATH_VERSION' ) || defined( 'AIOSEO_VERSION' ) ) {
			return;
		}
		$address = $this->queried_address();
		if ( '' === $address ) {
			return;
		}
		$url  = $this->localize( $address );
		$page = (int) get_query_var( 'paged' );
		if ( $page > 1 ) {
			global $wp_rewrite;
			$url = $wp_rewrite->using_permalinks()
				? user_trailingslashit( trailingslashit( $url ) . $wp_rewrite->pagination_base . '/' . $page, 'paged' )
				: add_query_arg( 'paged', $page, $url );
		}
		/**
		 * Filters the canonical address of the shop and of product archives. An empty value prints none.
		 *
		 * @param string $url Address of the current page.
		 */
		$url = (string) apply_filters( 'linguacart_archive_canonical_url', $url );
		if ( '' !== $url ) {
			echo '<link rel="canonical" href="' . esc_url( $url ) . '" />' . "\n";
		}
	}

	/**
	 * Runs the callback without the language prefix.
	 *
	 * @param callable():mixed $link
	 */
	public function default_address( callable $link ): string {
		$this->plain = true;
		try {
			$url = $link();
		} finally {
			$this->plain = false;
		}
		return is_string( $url ) ? $url : '';
	}

	/** Address of the current product or product list in the default language, or an empty string. */
	private function queried_address(): string {
		if ( is_product() ) {
			return $this->default_address( fn() => get_permalink( get_queried_object_id() ) );
		}
		if ( is_shop() && ! is_page() ) {
			return $this->shop_address();
		}
		$term = get_queried_object();
		if ( $term instanceof \WP_Term && Translations::is_shop_taxonomy( $term->taxonomy ) ) {
			return $this->default_address( fn() => get_term_link( $term ) );
		}
		return '';
	}

	private function shop_address(): string {
		return $this->default_address( fn() => get_post_type_archive_link( 'product' ) );
	}

	/**
	 * ID of the shop page in the default language, or 0 where it is the front page, which the
	 * language plugin handles.
	 */
	private function shop_page(): int {
		$shop = (int) get_option( 'woocommerce_shop_page_id' );
		if ( $shop <= 0 ) {
			return 0;
		}
		// The language plugin answers with the front page of the request's language.
		$front = 'page' === get_option( 'show_on_front' ) ? (int) get_option( 'page_on_front' ) : 0;
		if ( $front && ( $front === $shop || $this->provider->page_translation( $shop, $this->provider->page_language( $front ) ) === $front ) ) {
			return 0;
		}
		return $shop;
	}

	/** False where WooCommerce leaves out the archive, for classic themes without its support. */
	private function has_product_archive(): bool {
		return ! function_exists( 'wc_current_theme_supports_woocommerce_or_fse' ) || wc_current_theme_supports_woocommerce_or_fse();
	}

	private function localize( string $url ): string {
		return $this->plain ? $url : $this->provider->localize_url( $url, $this->provider->current() );
	}
}
