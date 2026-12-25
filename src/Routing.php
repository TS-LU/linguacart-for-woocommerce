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

	/** Language of the addresses being built, or null for the language of the request. */
	private ?string $target = null;

	/** True where the requested address has been replaced by another one. */
	private bool $moved = false;

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'register_taxonomy_product_brand', array( $this, 'brand_base' ) );
		add_filter( 'rewrite_rules_array', array( $this, 'rewrite_rules' ), 20 );
		add_filter( 'post_type_link', array( $this, 'product_link' ), 20, 3 );
		// Translated slugs in the requested address.
		add_filter( 'request', array( $this, 'request' ), 20 );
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
		add_action( 'template_redirect', array( $this, 'redirect_moved' ), 3 );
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

	public function product_link( string $url, \WP_Post $post, $leavename = false ): string {
		if ( 'product' !== $post->post_type ) {
			return $url;
		}
		// A sample address keeps the placeholder for the slug.
		return $this->localize( $leavename || ! $this->translating() ? $url : $this->translate_path( $url, $this->product_chain( $url, $post ) ) );
	}

	public function term_link( string $url, \WP_Term $term, string $taxonomy ): string {
		if ( ! Translations::is_shop_taxonomy( $taxonomy ) ) {
			return $url;
		}
		return $this->localize( $this->translating() ? $this->translate_path( $url, $this->term_chain( $term ) ) : $url );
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
		if ( null !== $this->target || $sample || ! $shop ) {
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
				$link  = static fn() => get_permalink( (int) $comment->comment_post_ID );
				$plain = untrailingslashit( $this->in_language( $this->provider->default_language(), $link ) );
				if ( '' !== $plain && str_starts_with( (string) $location, $plain ) ) {
					return untrailingslashit( $this->in_language( $language, $link ) ) . substr( (string) $location, strlen( $plain ) );
				}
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
		$this->redirect( $target );
	}

	/** Moves for good, with the query of the request. */
	private function redirect( string $target ): void {
		// wp_safe_redirect() cleans the whole address. esc_url_raw() would read the query as a host name.
		$query = isset( $_SERVER['QUERY_STRING'] ) ? wp_sanitize_redirect( wp_unslash( $_SERVER['QUERY_STRING'] ) ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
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
		$address = $this->queried_address( (string) $language );
		return '' === $address ? $url : $address;
	}

	/** WordPress prints a canonical address for single products, but none for archives. */
	public function archive_canonical(): void {
		// SEO plugins print their own.
		if ( is_search() || is_singular() || defined( 'WPSEO_VERSION' ) || defined( 'RANK_MATH_VERSION' ) || defined( 'AIOSEO_VERSION' ) ) {
			return;
		}
		$url = $this->queried_address( $this->provider->current() );
		if ( '' === $url ) {
			return;
		}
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
	 * Maps translated, former and foreign slugs back to the ones WordPress knows.
	 *
	 * @param array<string, mixed> $vars
	 * @return array<string, mixed>
	 */
	public function request( $vars ) {
		global $wp;
		if ( is_admin() || ! is_array( $vars ) ) {
			return $vars;
		}
		$language = $this->provider->current() ?: $this->provider->default_language();
		// Only what comes from the path can move: filters in the query string stay as they are.
		parse_str( (string) ( $wp->matched_query ?? '' ), $matched );
		$names = array( 'product' => '' );
		foreach ( Translations::taxonomies() as $taxonomy ) {
			$object = get_taxonomy( $taxonomy );
			if ( $object && $object->query_var ) {
				$names[ $object->query_var ] = $taxonomy;
			}
		}
		foreach ( $names as $name => $taxonomy ) {
			$value = $vars[ $name ] ?? null;
			// Several terms at once are a filter, not an address.
			if ( ! is_string( $value ) || '' === $value || preg_match( '/[,+ ]/', $value ) ) {
				continue;
			}
			$parts = explode( '/', trim( $value, '/' ) );
			foreach ( $parts as &$part ) {
				$found = Slugs::resolve( $taxonomy, sanitize_title( $part ), $language );
				if ( $found ) {
					$part        = $found[0];
					$this->moved = $this->moved || ( $found[1] && isset( $matched[ $name ] ) );
				}
			}
			unset( $part );
			$vars[ $name ] = implode( '/', $parts );
			if ( '' === $taxonomy && isset( $vars['name'] ) ) {
				$vars['name'] = $vars[ $name ];
			}
		}
		return $vars;
	}

	/** Sends a replaced address on to the one of today. */
	public function redirect_moved(): void {
		$method = isset( $_SERVER['REQUEST_METHOD'] ) ? sanitize_key( $_SERVER['REQUEST_METHOD'] ) : '';
		if ( ! $this->moved || is_preview() || ! in_array( $method, array( 'get', 'head' ), true ) ) {
			return;
		}
		$target = $this->queried_address( $this->provider->current() );
		if ( '' === $target ) {
			return;
		}
		global $wp_rewrite;
		$tail = '';
		if ( is_feed() ) {
			$feed = (string) get_query_var( 'feed' );
			$tail = in_array( $feed, array( '', 'feed' ), true ) ? 'feed' : "feed/$feed";
		} elseif ( (int) get_query_var( 'paged' ) > 1 ) {
			$tail = $wp_rewrite->pagination_base . '/' . (int) get_query_var( 'paged' );
		} elseif ( (int) get_query_var( 'cpage' ) > 0 ) {
			$tail = $wp_rewrite->comments_pagination_base . '-' . (int) get_query_var( 'cpage' );
		} elseif ( (int) get_query_var( 'page' ) > 1 ) {
			$tail = (string) (int) get_query_var( 'page' );
		}
		if ( '' !== $tail ) {
			$target = user_trailingslashit( trailingslashit( $target ) . $tail );
		}
		// Never to the address that was asked for.
		$asked = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_parse_url( wp_unslash( $_SERVER['REQUEST_URI'] ), PHP_URL_PATH ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- compared only.
		if ( strtolower( $asked ) !== strtolower( (string) wp_parse_url( $target, PHP_URL_PATH ) ) ) {
			$this->redirect( $target );
		}
	}

	/**
	 * Runs the callback while links are built for a language, whatever the request has.
	 *
	 * @param callable():mixed $link
	 */
	public function in_language( string $language, callable $link ): string {
		$before       = $this->target;
		$this->target = $language;
		try {
			$url = $link();
		} finally {
			$this->target = $before;
		}
		return is_string( $url ) ? $url : '';
	}

	/** Address of the current product or product list in a language, or an empty string. */
	public function queried_address( string $language ): string {
		if ( '' === $language ) {
			$language = $this->provider->default_language();
		}
		if ( is_product() ) {
			return $this->in_language( $language, fn() => get_permalink( get_queried_object_id() ) );
		}
		if ( is_shop() && ! is_page() ) {
			return $this->provider->localize_url( $this->shop_address(), $language );
		}
		$term = get_queried_object();
		if ( $term instanceof \WP_Term && Translations::is_shop_taxonomy( $term->taxonomy ) ) {
			return $this->in_language( $language, fn() => get_term_link( $term ) );
		}
		return '';
	}

	/** @return array<int, array{0: string, 1: string}> Original and translated slug, from the end of the path on. */
	private function product_chain( string $url, \WP_Post $post ): array {
		$chain = array( array( $post->post_name, Slugs::of( 'post', $post->ID, $this->language() ) ) );
		$base  = (string) ( ( (array) get_option( 'woocommerce_permalinks', array() ) )['product_base'] ?? '' );
		if ( str_contains( $base, '%product_cat%' ) ) {
			// The categories stand before the product in the path.
			$parts = explode( '/', untrailingslashit( $url ) );
			$term  = count( $parts ) > 1 ? get_term_by( 'slug', $parts[ count( $parts ) - 2 ], 'product_cat' ) : false;
			if ( $term instanceof \WP_Term ) {
				$chain = array_merge( $chain, $this->term_chain( $term ) );
			}
		}
		return $chain;
	}

	/** @return array<int, array{0: string, 1: string}> The term, followed by its parents. */
	private function term_chain( \WP_Term $term ): array {
		$chain = array();
		while ( $term instanceof \WP_Term && count( $chain ) < 20 ) {
			$chain[] = array( $term->slug, Slugs::of( 'term', $term->term_id, $this->language() ) );
			$term    = $term->parent ? get_term( $term->parent, $term->taxonomy ) : null;
		}
		return $chain;
	}

	/** @param array<int, array{0: string, 1: string}> $chain */
	private function translate_path( string $url, array $chain ): string {
		if ( str_contains( $url, '?' ) ) {
			return $url;
		}
		$parts = explode( '/', $url );
		$at    = count( $parts ) - 1;
		while ( $at >= 0 && $parts[ $at ] !== $chain[0][0] ) {
			--$at;
		}
		foreach ( $chain as list( $original, $translated ) ) {
			if ( $at < 0 || $parts[ $at ] !== $original ) {
				break;
			}
			if ( '' !== $translated ) {
				$parts[ $at ] = $translated;
			}
			--$at;
		}
		return implode( '/', $parts );
	}

	private function shop_address(): string {
		return $this->in_language( $this->provider->default_language(), fn() => get_post_type_archive_link( 'product' ) );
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
		return $this->provider->localize_url( $url, $this->language() );
	}

	private function language(): string {
		return $this->target ?? $this->provider->current();
	}

	private function translating(): bool {
		return ! in_array( $this->language(), array( '', $this->provider->default_language() ), true );
	}
}
