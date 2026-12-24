<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Keeps the language through cart, checkout and account. */
final class Checkout {
	/**
	 * The shop page is left out on purpose: WooCommerce builds the product archive address from it,
	 * which must not change with the language of the request.
	 */
	private const PAGES = array( 'cart', 'checkout', 'myaccount', 'terms' );

	public function __construct( private LanguageProvider $provider, private string $plugin_file ) {}

	public function register(): void {
		foreach ( self::PAGES as $page ) {
			add_filter( "woocommerce_get_{$page}_page_id", array( $this, 'page_id' ) );
		}
		// After Polylang has read the lang parameter.
		add_filter( 'rest_pre_dispatch', array( $this, 'switch_locale' ), 20, 3 );
		add_action( 'wp_enqueue_scripts', array( $this, 'enqueue' ), 1 );
		add_action( 'woocommerce_checkout_create_order', array( $this, 'remember_language' ) );
		add_action( 'woocommerce_store_api_checkout_update_order_meta', array( $this, 'remember_language' ) );
		add_filter( 'woocommerce_ajax_get_endpoint', array( $this, 'ajax_endpoint' ), 20 );
	}

	/** is_cart(), is_checkout() and is_account_page() compare against these IDs. */
	public function page_id( $page_id ) {
		$language = $this->provider->current();
		if ( '' === $language || $language === $this->provider->default_language() || (int) $page_id <= 0 ) {
			return $page_id;
		}
		$translation = $this->provider->page_translation( (int) $page_id, $language );
		return $translation ? $translation : $page_id;
	}

	/**
	 * Polylang (free) picks the language of a REST request but leaves the site locale in place,
	 * so WooCommerce would answer the Store API in the default language.
	 */
	public function switch_locale( $result, \WP_REST_Server $server, \WP_REST_Request $request ) {
		$locale = $this->provider->current_locale();
		if ( wp_is_serving_rest_request() && '' !== $locale && $request->get_param( 'lang' )
			&& str_starts_with( $request->get_route(), '/wc/store/' ) ) {
			switch_to_locale( $locale );
		}
		return $result;
	}

	/** Polylang reads the language of a REST request from the lang parameter only. */
	public function enqueue(): void {
		$language = $this->provider->current();
		if ( '' === $language ) {
			return;
		}
		wp_enqueue_script(
			'linguacart-store-api',
			plugins_url( 'assets/store-api-lang.js', $this->plugin_file ),
			array(),
			(string) filemtime( dirname( $this->plugin_file ) . '/assets/store-api-lang.js' ),
			false
		);
		wp_add_inline_script( 'linguacart-store-api', 'window.linguacartLang=' . wp_json_encode( $language ) . ';', 'before' );
	}

	/**
	 * The classic cart and checkout send their requests to the front page, whose address has no
	 * language. Without one they would answer, and store the order, in the default language.
	 */
	public function ajax_endpoint( $url ) {
		$language = $this->provider->current();
		if ( '' === $language || $language === $this->provider->default_language() ) {
			return $url;
		}
		$home = (string) wp_parse_url( (string) get_option( 'home' ), PHP_URL_PATH );
		$home = trailingslashit( $home );
		if ( ! str_starts_with( (string) $url, $home ) || str_starts_with( (string) $url, $home . $language . '/' ) ) {
			return $url;
		}
		return $home . $language . '/' . substr( (string) $url, strlen( $home ) );
	}

	public function remember_language( \WC_Order $order ): void {
		$language = $this->provider->current();
		if ( '' !== $language ) {
			$order->update_meta_data( Emails::META, $language );
			if ( $order->get_customer_id() ) {
				update_user_meta( $order->get_customer_id(), Emails::META, $language );
			}
			// The Store API hook fires after the order was saved.
			if ( $order->get_id() ) {
				$order->save_meta_data();
			}
		}
	}
}
