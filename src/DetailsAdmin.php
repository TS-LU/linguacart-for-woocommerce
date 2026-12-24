<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Fields for the details of printed books: for the shop, on the product and on each edition. */
final class DetailsAdmin {
	private const SECTION = 'linguacart_details';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'woocommerce_get_settings_products', array( $this, 'settings' ), 20, 2 );
		foreach ( Details::FIELDS as $field ) {
			add_filter( 'woocommerce_admin_settings_sanitize_option_' . Details::key( $field ), array( $this, 'sanitize' ), 10, 3 );
		}
		add_filter( 'linguacart_shop_texts', array( $this, 'shop_texts' ), 5 );
		add_action( 'woocommerce_product_options_shipping', array( $this, 'product_fields' ) );
		add_action( 'woocommerce_product_after_variable_attributes', array( $this, 'variation_fields' ), 20, 3 );
		add_action( 'woocommerce_admin_process_product_object', array( $this, 'save_product' ) );
		add_action( 'woocommerce_admin_process_variation_object', array( $this, 'save_variation' ), 10, 2 );
	}

	/** Below the settings of the editions. */
	public function settings( $settings, $section ) {
		if ( 'linguacart_editions' !== $section ) {
			return $settings;
		}
		$settings[] = array(
			'id'    => self::SECTION,
			'type'  => 'title',
			'title' => __( 'Details of printed books', 'linguacart-for-woocommerce' ),
			'desc'  => __( 'For everything that is shipped, unless a product or an edition has its own text. Empty fields are not shown. Translations are under WooCommerce > Shop texts. Which details you have to give, and whether they are correct, is for you to check.', 'linguacart-for-woocommerce' ),
		);
		foreach ( Details::FIELDS as $field ) {
			$settings[] = array(
				'id'       => Details::key( $field ),
				'type'     => 'textarea',
				'title'    => $this->label( $field ),
				'desc_tip' => $this->hint( $field ),
				'default'  => '',
				'css'      => 'min-width:300px;height:' . ( 'delivery' === $field ? 3 : 6 ) . 'em',
			);
		}
		$settings[] = array(
			'id'   => self::SECTION,
			'type' => 'sectionend',
		);
		return $settings;
	}

	public function sanitize( $value, $option, $raw ): string {
		return is_string( $raw ) ? Details::clean( $raw ) : '';
	}

	/** Their translations have several lines, but no markup. */
	public function shop_texts( $fields ) {
		foreach ( Details::FIELDS as $field ) {
			// Nothing is shown without a text in the default language.
			if ( '' === (string) get_option( Details::key( $field ), '' ) ) {
				continue;
			}
			$fields[ Details::key( $field ) ] = array(
				'group'    => __( 'Details of printed books', 'linguacart-for-woocommerce' ),
				'label'    => $this->label( $field ),
				'original' => (string) get_option( Details::key( $field ), '' ),
				'type'     => 'lines',
			);
		}
		return $fields;
	}

	public function product_fields(): void {
		global $product_object;
		if ( ! $product_object instanceof \WC_Product ) {
			return;
		}
		echo '</div><div class="options_group"><p><strong>' . esc_html__( 'Details of printed books', 'linguacart-for-woocommerce' ) . '</strong><br />'
			. esc_html__( 'Empty fields show the text of the shop. Editions can have their own.', 'linguacart-for-woocommerce' ) . '</p>';
		$this->fields( $product_object->get_id(), 'product', 'form-field' );
	}

	public function variation_fields( $loop, $data, $post ): void {
		echo '<div class="hide_if_variation_virtual"><p class="form-row form-row-full"><strong>' . esc_html__( 'Details of printed books', 'linguacart-for-woocommerce' ) . '</strong><br />'
			. esc_html__( 'Empty fields show the text of the product, or else of the shop.', 'linguacart-for-woocommerce' ) . '</p>';
		$this->fields( (int) $post->ID, (string) $loop, 'form-field form-row form-row-full' );
		echo '</div>';
	}

	public function save_product( \WC_Product $product ): void {
		if ( current_user_can( 'edit_product', $product->get_id() ) ) {
			$this->save( $product->get_id(), 'product' );
		}
	}

	public function save_variation( \WC_Product_Variation $variation, $loop ): void {
		if ( current_user_can( 'edit_product', $variation->get_parent_id() ) ) {
			$this->save( $variation->get_id(), (string) $loop );
		}
	}

	private function save( int $id, string $form ): void {
		foreach ( Details::FIELDS as $field ) {
			foreach ( array_merge( array( 'original' ), array_keys( $this->targets() ) ) as $language ) {
				// phpcs:ignore WordPress.Security.NonceVerification.Missing -- WooCommerce has checked its nonce before both actions.
				if ( isset( $_POST['linguacart_detail'][ $form ][ $field ][ $language ] ) && is_string( $_POST['linguacart_detail'][ $form ][ $field ][ $language ] ) ) {
					// phpcs:ignore WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- as above, and clean() sanitizes it.
					Details::save( $id, $field, 'original' === $language ? '' : $language, Details::clean( wp_unslash( $_POST['linguacart_detail'][ $form ][ $field ][ $language ] ) ) );
				}
			}
		}
	}

	/** The default language in the open, the others folded: there are many of them. */
	private function fields( int $id, string $form, string $css ): void {
		foreach ( Details::FIELDS as $field ) {
			$this->field( $id, $form, $field, '', $this->label( $field ), $css );
		}
		if ( ! $this->targets() ) {
			return;
		}
		echo '<details class="linguacart-details-translations"><summary style="cursor:pointer;padding:5px 12px">' . esc_html__( 'Translations of these details', 'linguacart-for-woocommerce' ) . '</summary>';
		foreach ( $this->targets() as $language => $name ) {
			foreach ( Details::FIELDS as $field ) {
				$this->field( $id, $form, $field, $language, $this->label( $field ) . ' (' . $name . ')', $css );
			}
		}
		echo '</details>';
	}

	private function field( int $id, string $form, string $field, string $language, string $label, string $css ): void {
		$key = '' === $language ? 'original' : $language;
		printf(
			'<p class="%1$s"><label for="%2$s">%3$s</label><textarea id="%2$s" name="linguacart_detail[%4$s][%5$s][%6$s]" rows="2">%7$s</textarea></p>',
			esc_attr( $css ),
			esc_attr( "linguacart_detail_{$form}_{$field}_{$key}" ),
			esc_html( $label ),
			esc_attr( $form ),
			esc_attr( $field ),
			esc_attr( $key ),
			esc_textarea( Details::stored( $id, $field, $language ) )
		);
	}

	private function label( string $field ): string {
		return Details::label( $field );
	}

	private function hint( string $field ): string {
		return array(
			'delivery'     => __( 'For example: 3 to 5 working days.', 'linguacart-for-woocommerce' ),
			'manufacturer' => __( 'Name, postal address and email address or website.', 'linguacart-for-woocommerce' ),
			'responsible'  => __( 'If the manufacturer is outside the EU. Name, postal address and email address or website.', 'linguacart-for-woocommerce' ),
			'safety'       => __( 'Warnings and safety information, if there are any.', 'linguacart-for-woocommerce' ),
		)[ $field ];
	}

	/** @return array<string, string> Name per language to translate into. */
	private function targets(): array {
		$names = $this->provider->names();
		unset( $names[ $this->provider->default_language() ] );
		return $names;
	}
}
