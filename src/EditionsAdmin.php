<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Settings of the editions, the language of each attribute value and the fields of a variation. */
final class EditionsAdmin {
	public const SECTION = 'linguacart_editions';
	private const NONCE   = 'linguacart_edition_nonce';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'woocommerce_get_sections_products', array( $this, 'section' ) );
		add_filter( 'woocommerce_get_settings_products', array( $this, 'settings' ), 10, 2 );
		add_filter( 'woocommerce_get_settings_products', array( $this, 'deletion_setting' ), 30, 2 );
		add_action( 'admin_post_' . self::SECTION, array( $this, 'create_attributes' ) );
		add_action( 'admin_init', array( $this, 'register_terms' ) );
		add_action( 'admin_notices', array( $this, 'interrupted_notice' ) );
		add_action( 'woocommerce_variation_options_pricing', array( $this, 'price_field' ), 10, 3 );
		add_action( 'woocommerce_product_after_variable_attributes', array( $this, 'description_fields' ), 10, 3 );
		add_action( 'woocommerce_admin_process_variation_object', array( $this, 'save_variation' ), 10, 2 );
	}

	public function section( $sections ) {
		$sections[ self::SECTION ] = __( 'Book editions', 'linguacart-for-woocommerce' );
		return $sections;
	}

	public function settings( $settings, $section ) {
		if ( self::SECTION !== $section ) {
			return $settings;
		}
		$choices = array( '' => __( 'None, no preselection', 'linguacart-for-woocommerce' ) );
		foreach ( wc_get_attribute_taxonomies() as $attribute ) {
			$choices[ (string) $attribute->attribute_id ] = $attribute->attribute_label;
		}
		return array(
			array(
				'id'    => self::SECTION,
				'type'  => 'title',
				'title' => __( 'Book editions', 'linguacart-for-woocommerce' ),
				'desc'  => $this->introduction(),
			),
			array(
				'id'      => Editions::ATTRIBUTE,
				'type'    => 'select',
				'title'   => __( 'Attribute with the book language', 'linguacart-for-woocommerce' ),
				'desc'    => __( 'Each of its values needs a language. Set it on the edit screen of the value.', 'linguacart-for-woocommerce' ),
				'options' => $choices,
				'default' => '',
			),
			array(
				'id'      => Editions::FALLBACK,
				'type'    => 'select',
				'title'   => __( 'No edition in the language of the page', 'linguacart-for-woocommerce' ),
				'desc'    => __( 'Customers see a notice in both cases.', 'linguacart-for-woocommerce' ),
				'options' => array(
					'default' => __( 'Preselect the default language of the shop', 'linguacart-for-woocommerce' ),
					'none'    => __( 'Preselect nothing', 'linguacart-for-woocommerce' ),
				),
				'default' => 'default',
			),
			array(
				'id'      => EditionList::OPTION,
				'type'    => 'checkbox',
				'title'   => __( 'List of editions', 'linguacart-for-woocommerce' ),
				'desc'    => __( 'Show all editions of a book in one list, each with its own quantity, and add them to the cart with one button. Books with a single edition keep the usual view.', 'linguacart-for-woocommerce' ),
				'default' => 'no',
			),
			array(
				'id'      => BookData::OPTION,
				'type'    => 'checkbox',
				'title'   => __( 'Book data for search engines', 'linguacart-for-woocommerce' ),
				'desc'    => __( 'Publish structured data (schema.org Book) on the page of a book, with every edition. Leave off where your theme or SEO plugin already publishes it.', 'linguacart-for-woocommerce' ),
				'default' => 'no',
			),
			array(
				'id'      => Wishes::OPTION,
				'type'    => 'checkbox',
				'title'   => __( 'Language wishes', 'linguacart-for-woocommerce' ),
				'desc'    => __( 'On the page of a book, customers can wish for a language it does not have yet', 'linguacart-for-woocommerce' ),
				'desc_tip' => __( 'The languages offered are the values of the book language attribute. Only a number per book and language is stored. See WooCommerce > Book languages.', 'linguacart-for-woocommerce' ),
				'default' => 'no',
			),
			array(
				'id'   => self::SECTION,
				'type' => 'sectionend',
			),
		);
	}

	/** Last on the page. Read by uninstall.php. */
	public function deletion_setting( $settings, $section ) {
		return self::SECTION !== $section ? $settings : array_merge(
			$settings,
			array(
				array(
					'id'    => 'linguacart_deletion',
					'type'  => 'title',
					'title' => __( 'When LinguaCart is deleted', 'linguacart-for-woocommerce' ),
				),
				array(
					'id'      => 'linguacart_delete_data',
					'type'    => 'checkbox',
					'title'   => __( 'Delete data', 'linguacart-for-woocommerce' ),
					'desc'    => __( 'Delete all translations, details of printed books and settings of LinguaCart together with the plugin. This cannot be undone. Products, prices, files and orders stay in any case.', 'linguacart-for-woocommerce' ),
					'default' => 'no',
				),
				array(
					'id'   => 'linguacart_deletion',
					'type' => 'sectionend',
				),
			)
		);
	}

	public function create_attributes(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) || ! current_user_can( 'manage_product_terms' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'linguacart-for-woocommerce' ), 403 );
		}
		check_admin_referer( self::SECTION );
		try {
			( new EditionSetup( $this->provider ) )->run();
		} catch ( \RuntimeException $error ) {
			wp_die( esc_html( $error->getMessage() ) );
		}
		wp_safe_redirect( admin_url( 'admin.php?page=wc-settings&tab=products&section=' . self::SECTION ) );
		exit;
	}

	/** On every screen, the list of plugins included: the lock on these books ends with the plugin. */
	public function interrupted_notice(): void {
		$books = current_user_can( 'manage_woocommerce' ) ? Conversion::interrupted_books() : array();
		if ( ! $books ) {
			return;
		}
		echo '<div class="notice notice-error" id="linguacart-interrupted"><p>';
		esc_html_e( 'LinguaCart: the conversion of these books, or their way back, is not complete. They cannot be bought until it is. Unless it is running right now, finish it under Products > Book editions or with "wp linguacart editions convert" or "restore". Do not deactivate LinguaCart before: without it, these books can be sold at a wrong price or without their files.', 'linguacart-for-woocommerce' );
		echo ' <a href="' . esc_url( ConversionPage::url() ) . '">' . esc_html__( 'Book editions', 'linguacart-for-woocommerce' ) . '</a></p><ul class="ul-disc">';
		foreach ( $books as $id ) {
			printf( '<li><a href="%s">%s</a> (ID %d)</li>', esc_url( admin_url( "post.php?post=$id&action=edit" ) ), esc_html( (string) get_post_field( 'post_title', $id ) ), (int) $id );
		}
		echo '</ul></div>';
	}

	public function register_terms(): void {
		$taxonomy = Editions::taxonomy();
		if ( '' === $taxonomy ) {
			return;
		}
		add_action( "{$taxonomy}_add_form_fields", array( $this, 'new_term_field' ) );
		add_action( "{$taxonomy}_edit_form_fields", array( $this, 'term_field' ), 5 );
		add_action( "created_{$taxonomy}", array( $this, 'save_term' ) );
		add_action( "edited_{$taxonomy}", array( $this, 'save_term' ) );
	}

	public function new_term_field(): void {
		echo '<div class="form-field"><label for="linguacart_edition_language">' . esc_html__( 'Language of the edition', 'linguacart-for-woocommerce' ) . '</label>';
		$this->language_select( '' );
		echo '</div>';
	}

	public function term_field( \WP_Term $term ): void {
		echo '<tr class="form-field"><th scope="row"><label for="linguacart_edition_language">' . esc_html__( 'Language of the edition', 'linguacart-for-woocommerce' ) . '</label></th><td>';
		$this->language_select( Editions::term_language( $term->term_id ) );
		echo '</td></tr>';
	}

	public function save_term( int $term_id ): void {
		if ( ! isset( $_POST[ self::NONCE ], $_POST['linguacart_edition_language'] )
			|| ! wp_verify_nonce( sanitize_key( wp_unslash( $_POST[ self::NONCE ] ) ), 'linguacart_edition' )
			|| ! current_user_can( 'edit_term', $term_id ) ) {
			return;
		}
		$language = sanitize_key( wp_unslash( $_POST['linguacart_edition_language'] ) );
		if ( '' === $language ) {
			delete_term_meta( $term_id, Editions::LANGUAGE );
		} elseif ( isset( $this->provider->names()[ $language ] ) ) {
			update_term_meta( $term_id, Editions::LANGUAGE, $language );
		}
	}

	public function price_field( $loop, $data, $post ): void {
		$variation = wc_get_product( $post );
		if ( '' === Editions::taxonomy() || ! $variation instanceof \WC_Product_Variation
			|| Editions::language_of( $variation ) === $this->provider->default_language() ) {
			return;
		}
		$id      = "linguacart_same_price_$loop";
		$follows = EditionPrices::follows( $variation );
		echo '<p class="form-row form-row-full options"><input type="hidden" name="linguacart_price[' . esc_attr( $loop ) . ']" value="own" /><input type="hidden" name="linguacart_price_shown[' . esc_attr( $loop ) . ']" value="' . ( $follows ? 'same' : 'own' ) . '" />';
		printf(
			'<label for="%1$s"><input type="checkbox" class="checkbox" id="%1$s" name="linguacart_price[%2$s]" value="same"%3$s /> %4$s</label></p>',
			esc_attr( $id ),
			esc_attr( $loop ),
			checked( $follows, true, false ),
			esc_html(
				sprintf(
					/* translators: %s: name of the default language */
					__( 'Same price as the edition in the default language (%s). The price fields above are then ignored.', 'linguacart-for-woocommerce' ),
					$this->provider->names()[ $this->provider->default_language() ] ?? ''
				)
			)
		);
	}

	public function description_fields( $loop, $data, $post ): void {
		foreach ( $this->targets() as $language => $name ) {
			$id = "linguacart_description_{$loop}_{$language}";
			printf(
				'<p class="form-field form-row form-row-full"><label for="%1$s">%2$s</label><textarea id="%1$s" name="linguacart_description[%3$s][%4$s]" rows="2">%5$s</textarea></p>',
				esc_attr( $id ),
				/* translators: %s: language name */
				esc_html( sprintf( __( 'Description (%s)', 'linguacart-for-woocommerce' ), $name ) ),
				esc_attr( $loop ),
				esc_attr( $language ),
				esc_textarea( Translations::post( $post->ID, 'long', $language ) )
			);
		}
	}

	public function save_variation( \WC_Product_Variation $variation, $loop ): void {
		if ( ! current_user_can( 'edit_product', $variation->get_parent_id() ) ) {
			return;
		}
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- WooCommerce has checked its nonce before this action.
		if ( isset( $_POST['linguacart_price'][ $loop ] ) ) {
			$same    = 'same' === sanitize_key( wp_unslash( $_POST['linguacart_price'][ $loop ] ) );
			$clicked = 'own' === sanitize_key( wp_unslash( $_POST['linguacart_price_shown'][ $loop ] ?? '' ) );
			// The box of a new edition is ticked from the start. A price entered nevertheless is meant.
			if ( ! $clicked && '' === (string) $variation->get_meta( EditionPrices::META, true, 'edit' ) && '' !== (string) $variation->get_regular_price( 'edit' ) ) {
				$same = false;
			}
			$variation->update_meta_data( EditionPrices::META, $same ? 'yes' : 'no' );
		}
		foreach ( array_keys( $this->targets() ) as $language ) {
			if ( isset( $_POST['linguacart_description'][ $loop ][ $language ] ) && is_string( $_POST['linguacart_description'][ $loop ][ $language ] ) ) {
				Translations::save_post( $variation->get_id(), 'long', $language, trim( wp_kses_post( wp_unslash( $_POST['linguacart_description'][ $loop ][ $language ] ) ) ) );
			}
		}
		// phpcs:enable
	}

	/** HTML above the settings: what to do first, and which values lack a language. */
	private function introduction(): string {
		$text     = esc_html__( 'Editions of a book are variations of one product. The edition in the language of the page is preselected.', 'linguacart-for-woocommerce' );
		$taxonomy = Editions::taxonomy();
		if ( '' === $taxonomy ) {
			return $text . ' <a class="button" id="linguacart-create-attributes" href="' . esc_url( wp_nonce_url( admin_url( 'admin-post.php?action=' . self::SECTION ), self::SECTION ) ) . '">'
				. esc_html__( 'Create the attributes “Book language” and “Format”', 'linguacart-for-woocommerce' ) . '</a>';
		}
		$open  = array();
		$terms = get_terms(
			array(
				'taxonomy'   => $taxonomy,
				'hide_empty' => false,
			)
		);
		foreach ( is_array( $terms ) ? $terms : array() as $term ) {
			if ( '' === Editions::term_language( $term->term_id ) ) {
				$open[] = '<a href="' . esc_url( (string) get_edit_term_link( $term, $taxonomy, 'product' ) ) . '">' . esc_html( $term->name ) . '</a>';
			}
		}
		/* translators: %s: list of attribute values */
		return $open ? $text . '<br /><strong>' . sprintf( esc_html__( 'Values without a language: %s', 'linguacart-for-woocommerce' ), implode( ', ', $open ) ) . '</strong>' : $text;
	}

	private function language_select( string $selected ): void {
		$names = $this->provider->names();
		// Stays as it is while its language is switched off.
		if ( '' !== $selected && ! isset( $names[ $selected ] ) ) {
			$names[ $selected ] = $selected;
		}
		wp_nonce_field( 'linguacart_edition', self::NONCE );
		echo '<select name="linguacart_edition_language" id="linguacart_edition_language"><option value="">' . esc_html__( 'Not a language of this shop', 'linguacart-for-woocommerce' ) . '</option>';
		foreach ( $names as $language => $name ) {
			printf( '<option value="%s"%s>%s</option>', esc_attr( $language ), selected( $selected, $language, false ), esc_html( $name ) );
		}
		echo '</select><p class="description">' . esc_html__( 'On pages in this language, the edition with this value is preselected.', 'linguacart-for-woocommerce' ) . '</p>';
	}

	/** @return array<string, string> Name per language to translate into. */
	private function targets(): array {
		$names = $this->provider->names();
		unset( $names[ $this->provider->default_language() ] );
		return $names;
	}
}
