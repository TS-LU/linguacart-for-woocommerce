<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** WooCommerce > Shop texts: the fields of ShopTexts, with what is still missing. */
final class TextsPage {
	private const SLUG   = 'linguacart-texts';
	private const ACTION = 'linguacart_save_texts';

	public function __construct( private LanguageProvider $provider, private ShopTexts $texts ) {}

	public function register(): void {
		add_action( 'admin_menu', array( $this, 'menu' ), 60 );
		add_action( 'admin_post_' . self::ACTION, array( $this, 'save' ) );
		add_action( 'admin_notices', array( $this, 'notice' ) );
	}

	public function menu(): void {
		add_submenu_page( 'woocommerce', __( 'Shop texts', 'linguacart-for-woocommerce' ), __( 'Shop texts', 'linguacart-for-woocommerce' ), 'manage_woocommerce', self::SLUG, array( $this, 'render' ) );
	}

	/**
	 * Every text the shop can translate. An empty original means that WooCommerce's own text is
	 * shown, which comes translated with its language packs.
	 *
	 * @return array<string, array{group: string, label: string, original: string, type: string}>
	 */
	public function fields(): array {
		$fields = array();
		$add    = static function ( string $key, string $group, string $label, $original, string $type = 'text' ) use ( &$fields ): void {
			$fields[ $key ] = array(
				'group'    => $group,
				'label'    => $label,
				'original' => (string) $original,
				'type'     => $type,
			);
		};
		$checkout = __( 'Checkout and account', 'linguacart-for-woocommerce' );
		$add( 'block_terms', $checkout, __( 'Consent text, checkout block', 'linguacart-for-woocommerce' ), $this->texts->block_terms_original(), 'html' );
		$add( 'checkout_terms', $checkout, __( 'Consent text, classic checkout', 'linguacart-for-woocommerce' ), get_option( 'woocommerce_checkout_terms_and_conditions_checkbox_text', '' ), 'html' );
		$add( 'order_button', $checkout, __( 'Order button', 'linguacart-for-woocommerce' ), $this->texts->block_original( 'woocommerce/checkout-actions-block', 'placeOrderButtonLabel' ) );
		$add( 'checkout_privacy', $checkout, __( 'Privacy text, classic checkout', 'linguacart-for-woocommerce' ), get_option( 'woocommerce_checkout_privacy_policy_text', '' ), 'html' );
		$add( 'registration_privacy', $checkout, __( 'Privacy text, registration', 'linguacart-for-woocommerce' ), get_option( 'woocommerce_registration_privacy_policy_text', '' ), 'html' );

		$editions = __( 'Book editions', 'linguacart-for-woocommerce' );
		$add( 'edition_preselected', $editions, __( 'No edition in the language of the page, another one is preselected ({edition} is its language)', 'linguacart-for-woocommerce' ), '' );
		$add( 'edition_missing', $editions, __( 'No edition in the language of the page, nothing is preselected', 'linguacart-for-woocommerce' ), '' );

		foreach ( WC()->payment_gateways()->payment_gateways() as $id => $gateway ) {
			if ( 'yes' !== $gateway->enabled ) {
				continue;
			}
			$settings = (array) get_option( $gateway->get_option_key(), array() );
			$name     = $gateway->get_method_title();
			/* translators: %s: payment method */
			$add( "gateway:$id:title", __( 'Payment methods', 'linguacart-for-woocommerce' ), sprintf( __( '%s: name', 'linguacart-for-woocommerce' ), $name ), ShopTexts::gateway_original( $gateway, 'title' ) );
			/* translators: %s: payment method */
			$add( "gateway:$id:description", __( 'Payment methods', 'linguacart-for-woocommerce' ), sprintf( __( '%s: description', 'linguacart-for-woocommerce' ), $name ), ShopTexts::gateway_original( $gateway, 'description' ), 'html' );
			foreach ( array( 'title', 'description' ) as $field ) {
				if ( ! ShopTexts::gateway_own( $gateway, $field ) ) {
					$fields[ "gateway:$id:$field" ]['external'] = true;
				}
			}
			if ( isset( $gateway->form_fields['instructions'] ) ) {
				/* translators: %s: payment method */
				$add( "gateway:$id:instructions", __( 'Payment methods', 'linguacart-for-woocommerce' ), sprintf( __( '%s: instructions', 'linguacart-for-woocommerce' ), $name ), $settings['instructions'] ?? '', 'html' );
			}
		}

		$zones   = array_column( \WC_Shipping_Zones::get_zones(), 'zone_id' );
		$zones[] = 0;
		foreach ( $zones as $zone_id ) {
			$zone = new \WC_Shipping_Zone( $zone_id );
			foreach ( $zone->get_shipping_methods( true ) as $method ) {
				$settings = (array) get_option( $method->get_instance_option_key(), array() );
				$add(
					"shipping:{$method->id}:{$method->get_instance_id()}:title",
					__( 'Shipping methods', 'linguacart-for-woocommerce' ),
					$zone->get_zone_name() . ': ' . $method->get_method_title(),
					$settings['title'] ?? ''
				);
			}
		}

		$labels = array(
			'title'   => __( 'Pickup: name', 'linguacart-for-woocommerce' ),
			'name'    => __( 'Pickup: name of a location', 'linguacart-for-woocommerce' ),
			'details' => __( 'Pickup: details of a location', 'linguacart-for-woocommerce' ),
		);
		foreach ( Pickup::texts() as $key => $text ) {
			$add( $key, __( 'Shipping methods', 'linguacart-for-woocommerce' ), $labels[ $text['field'] ], $text['original'], 'details' === $text['field'] ? 'html' : 'text' );
		}

		$emails = __( 'Customer emails', 'linguacart-for-woocommerce' );
		$add( 'email_footer', $emails, __( 'Footer text', 'linguacart-for-woocommerce' ), get_option( 'woocommerce_email_footer_text', '' ), 'html' );
		foreach ( WC()->mailer()->get_emails() as $email ) {
			if ( ! $email->is_customer_email() || ! $email->is_enabled() ) {
				continue;
			}
			$settings = (array) get_option( $email->get_option_key(), array() );
			foreach ( $email->get_form_fields() as $key => $form_field ) {
				if ( preg_match( '/^(subject|heading)(_[a-z]+)?$|^additional_content$/', (string) $key ) ) {
					$add( "email:{$email->id}:$key", $emails, $email->get_title() . ': ' . wp_strip_all_tags( (string) ( $form_field['title'] ?? $key ) ), $settings[ $key ] ?? '', 'additional_content' === $key ? 'html' : 'text' );
				}
			}
		}

		/**
		 * Texts of other plugins. Each entry: key => array( group, label, original, type ).
		 * The type is text, html or lines (several lines without markup).
		 * Read a translation with linguacart_text( $key, $original ).
		 *
		 * @param array<string, array<string, string>> $fields
		 */
		return (array) apply_filters( 'linguacart_shop_texts', $fields );
	}

	/**
	 * Languages without a translation, per text the shop has written itself, and per legal page.
	 *
	 * @return array<string, string[]>
	 */
	public function missing(): array {
		$missing = array();
		foreach ( $this->fields() as $key => $field ) {
			if ( '' === trim( $field['original'] ) || ! empty( $field['external'] ) ) {
				continue;
			}
			foreach ( array_keys( $this->targets() ) as $language ) {
				if ( '' === ShopTexts::translation( $key, $language ) ) {
					$missing[ $key ][] = $language;
				}
			}
		}
		foreach ( ShopTexts::PAGES as $page ) {
			foreach ( array_keys( $this->targets() ) as $language ) {
				if ( $this->default_page( $page ) && ! $this->page_for( $page, $language ) ) {
					$missing[ "page:$page" ][] = $language;
				}
			}
		}
		return $missing;
	}

	public function notice(): void {
		$screen = get_current_screen();
		if ( ! current_user_can( 'manage_woocommerce' ) || ! $screen || ! str_contains( $screen->id, 'woocommerce' ) ) {
			return;
		}
		$count = array_sum( array_map( 'count', $this->missing() ) );
		if ( ! $count ) {
			return;
		}
		echo '<div class="notice notice-warning" id="linguacart-missing"><p>';
		echo esc_html(
			sprintf(
				/* translators: %d: number of missing translations */
				_n( 'LinguaCart: %d translation of your shop texts is missing. Customers see the default language there.', 'LinguaCart: %d translations of your shop texts are missing. Customers see the default language there.', $count, 'linguacart-for-woocommerce' ),
				$count
			)
		);
		echo ' <a href="' . esc_url( admin_url( 'admin.php?page=' . self::SLUG ) ) . '">' . esc_html__( 'Shop texts', 'linguacart-for-woocommerce' ) . '</a>';
		echo '</p></div>';
	}

	public function render(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		$targets = $this->targets();
		$missing = $this->missing();
		echo '<div class="wrap"><h1>' . esc_html__( 'Shop texts', 'linguacart-for-woocommerce' ) . '</h1>';
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only shows a message.
		if ( isset( $_GET['saved'] ) ) {
			echo '<div class="notice notice-success"><p>' . esc_html__( 'Saved.', 'linguacart-for-woocommerce' ) . '</p></div>';
		}
		echo '<p>' . esc_html__( 'Texts you have written yourself. The default language is edited in WooCommerce. An empty field shows the default language. Check legal texts in every language before you sell: LinguaCart only provides the fields.', 'linguacart-for-woocommerce' ) . '</p>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		echo '<input type="hidden" name="action" value="' . esc_attr( self::ACTION ) . '" />';
		wp_nonce_field( self::ACTION );

		echo '<h2>' . esc_html__( 'Legal pages', 'linguacart-for-woocommerce' ) . '</h2><table class="form-table">';
		$labels = array(
			'terms'   => __( 'Terms and conditions', 'linguacart-for-woocommerce' ),
			'privacy' => __( 'Privacy policy', 'linguacart-for-woocommerce' ),
		);
		$pages  = get_posts(
			array(
				'post_type'   => 'page',
				'post_status' => 'publish',
				'numberposts' => -1,
				'orderby'     => 'title',
				'order'       => 'ASC',
				'lang'        => '',
			)
		);
		foreach ( ShopTexts::PAGES as $page ) {
			foreach ( $targets as $language => $name ) {
				$label = $labels[ $page ] . ' (' . $name . ')';
				echo '<tr><th scope="row">' . esc_html( $label ) . '</th><td>';
				printf( '<select name="linguacart_text[page:%s][%s]" aria-label="%s">', esc_attr( $page ), esc_attr( $language ), esc_attr( $label ) );
				$automatic = $this->translated_page( $page, $language );
				echo '<option value="">' . esc_html(
					$automatic
						/* translators: %s: page title */
						? sprintf( __( 'Translation of the page: %s', 'linguacart-for-woocommerce' ), get_post_field( 'post_title', $automatic ) )
						: __( 'No page', 'linguacart-for-woocommerce' )
				) . '</option>';
				$chosen = (int) ShopTexts::translation( "page:$page", $language );
				foreach ( $pages as $option ) {
					printf( '<option value="%d"%s>%s</option>', (int) $option->ID, selected( $chosen, $option->ID, false ), esc_html( $option->post_title ) );
				}
				echo '</select>';
				$this->flag( in_array( $language, $missing[ "page:$page" ] ?? array(), true ) );
				echo '</td></tr>';
			}
		}
		echo '</table>';

		$group = '';
		foreach ( $this->fields() as $key => $field ) {
			if ( $field['group'] !== $group ) {
				echo '' === $group ? '' : '</table>';
				$group = $field['group'];
				echo '<h2>' . esc_html( $group ) . '</h2><table class="form-table">';
			}
			echo '<tr><th scope="row">' . esc_html( $field['label'] ) . '</th><td>';
			echo '<p class="description">' . ( '' === trim( $field['original'] )
				? esc_html__( 'The own text of WooCommerce or LinguaCart, translated by language packs.', 'linguacart-for-woocommerce' )
				: esc_html( $field['original'] ) ) . '</p>';
			if ( ! empty( $field['external'] ) && '' !== trim( $field['original'] ) ) {
				echo '<p class="description">' . esc_html__( 'Comes from the payment plugin, which may translate it itself. Fill in only to replace it.', 'linguacart-for-woocommerce' ) . '</p>';
			}
			foreach ( $targets as $language => $name ) {
				$label = $field['label'] . ' (' . $name . ')';
				$input = "linguacart_text[$key][$language]";
				echo '<p><label><span style="display:inline-block;min-width:6em">' . esc_html( $name ) . '</span> ';
				if ( in_array( $field['type'], array( 'html', 'lines' ), true ) ) {
					printf( '<textarea name="%s" aria-label="%s" rows="2" style="width:100%%;max-width:40em;vertical-align:top">%s</textarea>', esc_attr( $input ), esc_attr( $label ), esc_textarea( ShopTexts::translation( $key, $language ) ) );
				} else {
					printf( '<input type="text" name="%s" aria-label="%s" value="%s" style="width:100%%;max-width:40em" />', esc_attr( $input ), esc_attr( $label ), esc_attr( ShopTexts::translation( $key, $language ) ) );
				}
				echo '</label>';
				$this->flag( in_array( $language, $missing[ $key ] ?? array(), true ) );
				echo '</p>';
			}
			echo '</td></tr>';
		}
		echo '' === $group ? '' : '</table>';
		submit_button();
		echo '</form></div>';
	}

	public function save(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'linguacart-for-woocommerce' ), 403 );
		}
		check_admin_referer( self::ACTION );
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- every value is cleaned below.
		$values = isset( $_POST['linguacart_text'] ) ? (array) wp_unslash( $_POST['linguacart_text'] ) : array();
		$fields = $this->fields();
		foreach ( ShopTexts::PAGES as $page ) {
			$fields[ "page:$page" ] = array( 'type' => 'page' );
		}
		foreach ( $fields as $key => $field ) {
			foreach ( array_keys( $this->targets() ) as $language ) {
				$value = $values[ $key ][ $language ] ?? null;
				if ( ! is_string( $value ) ) {
					continue;
				}
				if ( 'page' === $field['type'] ) {
					$value = absint( $value ) ? (string) absint( $value ) : '';
				} else {
					$value = Translations::clean( $value, $field['type'] );
				}
				ShopTexts::save( $key, $language, $value );
			}
		}
		wp_safe_redirect( admin_url( 'admin.php?page=' . self::SLUG . '&saved=1' ) );
		exit;
	}

	private function flag( bool $missing ): void {
		if ( $missing ) {
			echo ' <strong class="linguacart-missing" style="color:#b32d2e">' . esc_html__( 'Missing', 'linguacart-for-woocommerce' ) . '</strong>';
		}
	}

	private function default_page( string $page ): int {
		return (int) get_option( 'terms' === $page ? 'woocommerce_terms_page_id' : 'wp_page_for_privacy_policy' );
	}

	private function translated_page( string $page, string $language ): int {
		$default = $this->default_page( $page );
		return $default ? $this->provider->page_translation( $default, $language ) : 0;
	}

	private function page_for( string $page, string $language ): int {
		$chosen = (int) ShopTexts::translation( "page:$page", $language );
		return $chosen && 'publish' === get_post_status( $chosen ) ? $chosen : $this->translated_page( $page, $language );
	}

	/** @return array<string, string> Name per language to translate into. */
	private function targets(): array {
		$names = $this->provider->names();
		unset( $names[ $this->provider->default_language() ] );
		return $names;
	}
}
