<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * The shop's own texts, which no language pack knows: consent texts, the order button, names of
 * payment and shipping methods, email subjects and the legal pages. One field per language, in an
 * option of its own. The settings of WooCommerce stay as they are and are the default language.
 */
final class ShopTexts {
	public const OPTION = 'linguacart_texts';

	/** Legal pages that can be chosen per language. */
	public const PAGES = array( 'terms', 'privacy' );

	/** @var array<string, string> Instructions of the gateways as configured, per gateway ID. */
	private array $instructions = array();

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'woocommerce_get_terms_and_conditions_checkbox_text', array( $this, 'terms_text' ) );
		add_filter( 'woocommerce_get_privacy_policy_text', array( $this, 'privacy_text' ), 10, 2 );
		add_filter( 'woocommerce_order_button_text', array( $this, 'order_button' ), 20 );
		add_filter( 'render_block_woocommerce/checkout-terms-block', array( $this, 'terms_block' ), 20, 2 );
		add_filter( 'render_block_woocommerce/checkout-actions-block', array( $this, 'actions_block' ), 20, 2 );

		add_filter( 'woocommerce_gateway_title', array( $this, 'gateway_title' ), 20, 2 );
		add_filter( 'woocommerce_gateway_description', array( $this, 'gateway_description' ), 20, 2 );
		// Before WooCommerce adds the data of the payment methods, which it reads from the settings.
		add_action( 'woocommerce_blocks_checkout_enqueue_data', array( $this, 'payment_method_data' ), 5 );
		add_action( 'woocommerce_blocks_cart_enqueue_data', array( $this, 'payment_method_data' ), 5 );
		add_action( 'wp', array( $this, 'gateway_instructions' ) );
		add_action( 'linguacart_language_forced', array( $this, 'gateway_instructions' ) );

		add_filter( 'woocommerce_shipping_rate_label', array( $this, 'shipping_label' ), 20, 2 );

		add_filter( 'woocommerce_get_terms_page_id', array( $this, 'terms_page' ), 20 );
		add_filter( 'woocommerce_privacy_policy_page_id', array( $this, 'privacy_page' ), 20 );
		add_filter( 'privacy_policy_url', array( $this, 'privacy_url' ), 20 );
	}

	/** The stored translation of a text, or an empty string. */
	public static function translation( string $key, string $language ): string {
		$texts = (array) get_option( self::OPTION, array() );
		return (string) ( $texts[ $key ][ $language ] ?? '' );
	}

	/** An empty value removes the translation, so the default language shows again. */
	public static function save( string $key, string $language, string $value ): void {
		$texts = (array) get_option( self::OPTION, array() );
		if ( '' === $value ) {
			unset( $texts[ $key ][ $language ] );
			if ( empty( $texts[ $key ] ) ) {
				unset( $texts[ $key ] );
			}
		} else {
			$texts[ $key ][ $language ] = $value;
		}
		update_option( self::OPTION, $texts );
	}

	/** The text in the language of the request, or what was given where there is no translation. */
	public function get( string $key, string $original ): string {
		$language = Language::display( $this->provider );
		if ( '' === $language ) {
			return $original;
		}
		$translation = self::translation( $key, $language );
		return '' === $translation ? $original : $translation;
	}

	public function terms_text( $text ) {
		return $this->get( 'checkout_terms', (string) $text );
	}

	public function privacy_text( $text, $type = '' ) {
		return $this->get( 'registration' === $type ? 'registration_privacy' : 'checkout_privacy', (string) $text );
	}

	public function order_button( $text ) {
		return $this->get( 'order_button', (string) $text );
	}

	public function terms_block( $html, $block ) {
		$text = $this->block_text( 'block_terms', (array) ( $block['attrs'] ?? array() ), 'woocommerce/checkout-terms-block', 'text' );
		if ( '' === $text ) {
			return $html;
		}
		// The block knows no placeholders, the classic checkout does. Both work in a translation.
		return $this->with_attribute( (string) $html, 'data-text', wc_replace_policy_page_link_placeholders( $text ) );
	}

	/** The actions block holds the order button and, since WooCommerce moved them there, the terms. */
	public function actions_block( $html, $block ) {
		$attributes = (array) ( $block['attrs'] ?? array() );
		$button     = $this->block_text( 'order_button', $attributes, 'woocommerce/checkout-actions-block', 'placeOrderButtonLabel' );
		if ( '' !== $button ) {
			$html = $this->with_attribute( (string) $html, 'data-place-order-button-label', $button );
		}
		$terms = $this->block_text( 'block_terms', $attributes, 'woocommerce/checkout-actions-block', 'termsText' );
		return '' === $terms ? $html : $this->with_attribute( (string) $html, 'data-terms-text', wc_replace_policy_page_link_placeholders( $terms ) );
	}

	/** The consent text set in the checkout block of the default language, or an empty string. */
	public function block_terms_original(): string {
		$text = $this->block_original( 'woocommerce/checkout-actions-block', 'termsText' );
		return '' === $text ? $this->block_original( 'woocommerce/checkout-terms-block', 'text' ) : $text;
	}

	/**
	 * A text set in the checkout block of the default language, or an empty string where
	 * WooCommerce's own, translated text is used.
	 */
	public function block_original( string $block, string $attribute ): string {
		$page = (int) get_option( 'woocommerce_checkout_page_id' );
		if ( $page <= 0 ) {
			return '';
		}
		return $this->find_attribute( parse_blocks( (string) get_post_field( 'post_content', $page ) ), $block, $attribute );
	}

	/**
	 * Name or description of a payment method in the default language. Not every plugin stores them
	 * under these keys. Where the gateway has no such setting, what it shows itself is the original.
	 */
	public static function gateway_original( \WC_Payment_Gateway $gateway, string $field ): string {
		if ( isset( $gateway->form_fields[ $field ] ) ) {
			$settings = (array) get_option( $gateway->get_option_key(), array() );
			return (string) ( $settings[ $field ] ?? '' );
		}
		return (string) $gateway->$field;
	}

	/** Whether the shop has written this text, not the code of the payment plugin, which translates it itself. */
	public static function gateway_own( \WC_Payment_Gateway $gateway, string $field ): bool {
		// Some plugins store it under a key of their own.
		return isset( $gateway->form_fields[ $field ] )
			|| in_array( (string) $gateway->$field, (array) get_option( $gateway->get_option_key(), array() ), true );
	}

	public function gateway_title( $title, $id = '' ) {
		return $this->get( "gateway:$id:title", (string) $title );
	}

	public function gateway_description( $description, $id = '' ) {
		return $this->get( "gateway:$id:description", (string) $description );
	}

	/** The block checkout gets name and description from the settings, past the filters above. */
	public function payment_method_data(): void {
		if ( '' === Language::display( $this->provider ) ) {
			return;
		}
		try {
			$container = \Automattic\WooCommerce\Blocks\Package::container();
			$assets    = $container->get( \Automattic\WooCommerce\Blocks\Assets\AssetDataRegistry::class );
			if ( $assets->exists( 'paymentMethodData' ) ) {
				return;
			}
			$data = $container->get( \Automattic\WooCommerce\Blocks\Payments\PaymentMethodRegistry::class )->get_all_registered_script_data();
			foreach ( $data['paymentMethodData'] ?? array() as $id => $method ) {
				foreach ( array( 'title', 'description' ) as $field ) {
					if ( isset( $method[ $field ] ) ) {
						$data['paymentMethodData'][ $id ][ $field ] = $this->get( "gateway:$id:$field", (string) $method[ $field ] );
					}
				}
			}
			$assets->add( 'paymentMethodData', $data['paymentMethodData'] ?? array() );
		} catch ( \Exception $e ) {
			wc_get_logger()->warning( 'Payment method names stay untranslated: ' . $e->getMessage(), array( 'source' => 'linguacart' ) );
		}
	}

	/**
	 * Payment instructions have no filter, the gateways print their property. It is changed in
	 * memory only and put back with the language.
	 */
	public function gateway_instructions(): void {
		if ( ! function_exists( 'WC' ) || ! did_action( 'woocommerce_init' ) ) {
			return;
		}
		$language = Language::display( $this->provider );
		foreach ( WC()->payment_gateways()->payment_gateways() as $gateway ) {
			if ( ! isset( $gateway->instructions ) ) {
				continue;
			}
			$this->instructions[ $gateway->id ] ??= (string) $gateway->instructions;
			$translation                          = '' === $language ? '' : self::translation( "gateway:{$gateway->id}:instructions", $language );
			$gateway->instructions                = '' === $translation ? $this->instructions[ $gateway->id ] : $translation;
		}
	}

	public function shipping_label( $label, $rate ) {
		return $this->get( "shipping:{$rate->get_method_id()}:{$rate->get_instance_id()}:title", (string) $label );
	}

	public function terms_page( $page_id ) {
		return $this->chosen_page( 'terms', $page_id );
	}

	public function privacy_page( $page_id ) {
		$chosen = $this->chosen_page( 'privacy', $page_id );
		if ( $chosen !== $page_id ) {
			return $chosen;
		}
		$language = Language::display( $this->provider );
		if ( '' === $language || (int) $page_id <= 0 ) {
			return $page_id;
		}
		$translation = $this->provider->page_translation( (int) $page_id, $language );
		return $translation ? $translation : $page_id;
	}

	public function privacy_url( $url ) {
		$default = (int) get_option( 'wp_page_for_privacy_policy' );
		$page    = (int) $this->privacy_page( $default );
		return $page > 0 && $page !== $default && '' !== (string) $url ? (string) get_permalink( $page ) : $url;
	}

	/** The page chosen for this language. Without one the translation in the language plugin counts. */
	private function chosen_page( string $key, $page_id ) {
		$language = Language::display( $this->provider );
		if ( '' === $language ) {
			return $page_id;
		}
		$chosen = (int) self::translation( "page:$key", $language );
		return $chosen && 'publish' === get_post_status( $chosen ) ? $chosen : $page_id;
	}

	/**
	 * The translation, else the text of the default language where the translated checkout page
	 * has none of its own, else an empty string.
	 */
	private function block_text( string $key, array $attributes, string $block, string $attribute ): string {
		$language = Language::display( $this->provider );
		if ( '' === $language ) {
			return '';
		}
		$translation = self::translation( $key, $language );
		if ( '' !== $translation ) {
			return $translation;
		}
		return isset( $attributes[ $attribute ] ) && '' !== $attributes[ $attribute ] ? '' : $this->block_original( $block, $attribute );
	}

	private function with_attribute( string $html, string $name, string $value ): string {
		$processor = new \WP_HTML_Tag_Processor( $html );
		if ( ! $processor->next_tag() ) {
			return $html;
		}
		$processor->set_attribute( $name, $value );
		return $processor->get_updated_html();
	}

	/** @param array<int, array<string, mixed>> $blocks */
	private function find_attribute( array $blocks, string $name, string $attribute ): string {
		foreach ( $blocks as $block ) {
			if ( $block['blockName'] === $name ) {
				return (string) ( $block['attrs'][ $attribute ] ?? '' );
			}
			$found = $this->find_attribute( $block['innerBlocks'], $name, $attribute );
			if ( '' !== $found ) {
				return $found;
			}
		}
		return '';
	}
}
