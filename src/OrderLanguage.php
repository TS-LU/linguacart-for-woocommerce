<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** The language of an order on its screen in the admin. Emails to the customer follow it. */
final class OrderLanguage {
	private const FIELD = 'linguacart_order_language';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_action( 'woocommerce_admin_order_data_after_order_details', array( $this, 'render' ) );
		// Before WooCommerce saves the status, which can send an email.
		add_action( 'woocommerce_process_shop_order_meta', array( $this, 'save' ), 5 );
	}

	public function render( $order ): void {
		if ( ! $order instanceof \WC_Order ) {
			return;
		}
		$names  = $this->provider->names();
		$stored = (string) $order->get_meta( Emails::META );
		echo '<p class="form-field form-field-wide"><label for="' . esc_attr( self::FIELD ) . '">' . esc_html__( 'Language of the customer:', 'linguacart-for-woocommerce' ) . '</label>';
		echo '<select id="' . esc_attr( self::FIELD ) . '" name="' . esc_attr( self::FIELD ) . '">';
		if ( ! isset( $names[ $stored ] ) ) {
			/* translators: %s: name of a language */
			echo '<option value="">' . esc_html( sprintf( __( 'Not chosen (%s)', 'linguacart-for-woocommerce' ), $names[ $this->provider->default_language() ] ?? '' ) ) . '</option>';
		}
		foreach ( $names as $language => $name ) {
			printf( '<option value="%s"%s>%s</option>', esc_attr( $language ), selected( $stored, $language, false ), esc_html( $name ) );
		}
		echo '</select></p>';
	}

	/** WooCommerce has checked the nonce and the right to edit the order. */
	public function save( $order_id ): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- see above.
		$language = isset( $_POST[ self::FIELD ] ) && is_string( $_POST[ self::FIELD ] ) ? sanitize_key( wp_unslash( $_POST[ self::FIELD ] ) ) : '';
		$order    = in_array( $language, $this->provider->languages(), true ) ? wc_get_order( $order_id ) : null;
		if ( $order instanceof \WC_Order && $order->get_meta( Emails::META ) !== $language ) {
			$order->update_meta_data( Emails::META, $language );
			$order->save_meta_data();
		}
	}
}
