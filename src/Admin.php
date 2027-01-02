<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Fields for the translations: on the product, on terms and on global attributes. */
final class Admin {
	private const NONCE = 'linguacart_nonce';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'woocommerce_product_data_tabs', array( $this, 'product_tab' ) );
		add_action( 'woocommerce_product_data_panels', array( $this, 'product_panel' ) );
		add_action( 'woocommerce_admin_process_product_object', array( $this, 'save_product' ) );
		add_action( 'admin_init', array( $this, 'register_terms' ) );
		add_action( 'woocommerce_after_edit_attribute_fields', array( $this, 'attribute_fields' ) );
		add_action( 'woocommerce_attribute_updated', array( $this, 'save_attribute' ) );
		add_action( 'admin_notices', array( $this, 'store_notice' ) );
	}

	public function store_notice(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		$store = (string) \WC_Data_Store::load( 'product-variation' )->get_current_class_name();
		if ( VariationDataStore::class === $store ) {
			return;
		}
		echo '<div class="notice notice-warning"><p>';
		printf(
			/* translators: %s: PHP class name */
			esc_html__( 'LinguaCart: another plugin replaces the data store for product variations (%s), so LinguaCart leaves it in place. Please check that variation names are still stored in the default language.', 'linguacart-for-woocommerce' ),
			'<code>' . esc_html( $store ) . '</code>'
		);
		echo '</p></div>';
	}

	/** @param array<string, array<string, mixed>> $tabs */
	public function product_tab( array $tabs ): array {
		$tabs['linguacart'] = array(
			'label'    => __( 'Translations', 'linguacart-for-woocommerce' ),
			'target'   => 'linguacart_product_data',
			'class'    => array(),
			'priority' => 80,
		);
		return $tabs;
	}

	public function product_panel(): void {
		global $product_object;
		if ( ! $product_object instanceof \WC_Product ) {
			return;
		}
		$id = $product_object->get_id();
		echo '<div id="linguacart_product_data" class="panel woocommerce_options_panel hidden">';
		wp_nonce_field( 'linguacart_product', self::NONCE );
		echo '<p>' . esc_html__( 'Empty fields show the text of the default language.', 'linguacart-for-woocommerce' ) . '</p>';
		foreach ( $this->targets() as $language => $label ) {
			echo '<div class="options_group"><p><strong>' . esc_html( $label ) . '</strong></p>';
			$this->paragraph( "linguacart[title][$language]", __( 'Name', 'linguacart-for-woocommerce' ), $label, Translations::post( $id, 'title', $language ) );
			// Shown readable, stored encoded.
			$this->paragraph( "linguacart[slug][$language]", __( 'Address', 'linguacart-for-woocommerce' ), $label, urldecode( Translations::post( $id, 'slug', $language ) ), 0, urldecode( $product_object->get_slug() ) );
			$this->paragraph( "linguacart[short][$language]", __( 'Short description', 'linguacart-for-woocommerce' ), $label, Translations::post( $id, 'short', $language ), 3 );
			$this->paragraph( "linguacart[long][$language]", __( 'Description', 'linguacart-for-woocommerce' ), $label, Translations::post( $id, 'long', $language ), 8 );
			foreach ( $product_object->get_attributes() as $attribute ) {
				// Global attributes are translated once, under Products > Attributes.
				if ( ! $attribute instanceof \WC_Product_Attribute || $attribute->is_taxonomy() ) {
					continue;
				}
				$key = Translations::attribute_key( $attribute->get_name() );
				$this->paragraph(
					"linguacart[attribute][$key][$language]",
					/* translators: %s: attribute name */
					sprintf( __( 'Attribute “%s”', 'linguacart-for-woocommerce' ), $attribute->get_name() ),
					$label,
					Translations::post( $id, Translations::attribute_field( $attribute->get_name() ), $language )
				);
			}
			foreach ( $this->images( $product_object ) as $position => $image ) {
				$this->paragraph(
					"linguacart[alt][$image][$language]",
					/* translators: %d: number of the product image */
					sprintf( __( 'Alternative text, image %d', 'linguacart-for-woocommerce' ), $position + 1 ),
					$label,
					Translations::post( $image, 'alt', $language ),
					0,
					(string) get_post_meta( $image, '_wp_attachment_image_alt', true )
				);
			}
			echo '</div>';
		}
		echo '</div>';
	}

	public function save_product( \WC_Product $product ): void {
		$id     = $product->get_id();
		$values = $this->submitted( 'linguacart_product' );
		if ( ! $values || ! current_user_can( 'edit_post', $id ) ) {
			return;
		}
		foreach ( array_keys( $this->targets() ) as $language ) {
			foreach ( array( 'title', 'short', 'long' ) as $field ) {
				if ( isset( $values[ $field ][ $language ] ) ) {
					Translations::save_post( $id, $field, $language, $this->clean( $values[ $field ][ $language ], 'title' !== $field ) );
				}
			}
			if ( isset( $values['slug'][ $language ] ) && is_string( $values['slug'][ $language ] ) ) {
				Translations::save_post( $id, 'slug', $language, Translations::clean( $values['slug'][ $language ], 'slug' ) );
			}
			foreach ( $product->get_attributes() as $attribute ) {
				if ( ! $attribute instanceof \WC_Product_Attribute ) {
					continue;
				}
				$key = Translations::attribute_key( $attribute->get_name() );
				if ( isset( $values['attribute'][ $key ][ $language ] ) ) {
					Translations::save_post( $id, Translations::attribute_field( $attribute->get_name() ), $language, $this->clean( $values['attribute'][ $key ][ $language ] ) );
				}
			}
			foreach ( $this->images( $product ) as $image ) {
				if ( isset( $values['alt'][ $image ][ $language ] ) && current_user_can( 'edit_post', $image ) ) {
					Translations::save_post( $image, 'alt', $language, $this->clean( $values['alt'][ $image ][ $language ] ) );
				}
			}
		}
	}

	public function register_terms(): void {
		foreach ( Translations::taxonomies() as $taxonomy ) {
			add_action( "{$taxonomy}_edit_form_fields", array( $this, 'term_fields' ) );
			add_action( "edited_{$taxonomy}", array( $this, 'save_term' ) );
		}
	}

	public function term_fields( \WP_Term $term ): void {
		foreach ( $this->targets() as $language => $label ) {
			/* translators: %s: language name */
			$this->row( "linguacart[name][$language]", sprintf( __( 'Name (%s)', 'linguacart-for-woocommerce' ), $label ), Translations::term( $term->term_id, 'name', $language ) );
			// A series has no page of its own: only its name is shown.
			if ( Series::TAXONOMY === $term->taxonomy ) {
				continue;
			}
			/* translators: %s: language name */
			$this->row( "linguacart[slug][$language]", sprintf( __( 'Address (%s)', 'linguacart-for-woocommerce' ), $label ), urldecode( Translations::term( $term->term_id, 'slug', $language ) ) );
			/* translators: %s: language name */
			$this->row( "linguacart[description][$language]", sprintf( __( 'Description (%s)', 'linguacart-for-woocommerce' ), $label ), Translations::term( $term->term_id, 'description', $language ), 4 );
		}
		echo '<tr hidden><td>';
		wp_nonce_field( 'linguacart_term', self::NONCE );
		echo '</td></tr>';
	}

	public function save_term( int $term_id ): void {
		$values = $this->submitted( 'linguacart_term' );
		if ( ! $values || ! current_user_can( 'edit_term', $term_id ) ) {
			return;
		}
		foreach ( array_keys( $this->targets() ) as $language ) {
			foreach ( array( 'name', 'description' ) as $field ) {
				if ( isset( $values[ $field ][ $language ] ) ) {
					Translations::save_term( $term_id, $field, $language, $this->clean( $values[ $field ][ $language ], 'description' === $field ) );
				}
			}
			if ( isset( $values['slug'][ $language ] ) && is_string( $values['slug'][ $language ] ) ) {
				Translations::save_term( $term_id, 'slug', $language, Translations::clean( $values['slug'][ $language ], 'slug' ) );
			}
		}
	}

	public function attribute_fields(): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only selects what is shown.
		$id = isset( $_GET['edit'] ) ? absint( $_GET['edit'] ) : 0;
		foreach ( $this->targets() as $language => $label ) {
			/* translators: %s: language name */
			$this->row( "linguacart[label][$language]", sprintf( __( 'Name (%s)', 'linguacart-for-woocommerce' ), $label ), Translations::label( $id, $language ) );
		}
		echo '<tr hidden><td>';
		wp_nonce_field( 'linguacart_attribute', self::NONCE );
		echo '</td></tr>';
	}

	public function save_attribute( int $attribute_id ): void {
		$values = $this->submitted( 'linguacart_attribute' );
		if ( ! $values || ! current_user_can( 'manage_product_terms' ) ) {
			return;
		}
		foreach ( array_keys( $this->targets() ) as $language ) {
			if ( isset( $values['label'][ $language ] ) ) {
				Translations::save_label( $attribute_id, $language, $this->clean( $values['label'][ $language ] ) );
			}
		}
	}

	/** @return array<string, string> Name per language to translate into. */
	private function targets(): array {
		$names = $this->provider->names();
		unset( $names[ $this->provider->default_language() ] );
		return $names;
	}

	/** @return int[] The product image, followed by the gallery and the images of the variations. */
	private function images( \WC_Product $product ): array {
		$images = array_merge( array( $product->get_image_id( 'edit' ) ), $product->get_gallery_image_ids( 'edit' ) );
		foreach ( $product instanceof \WC_Product_Variable ? $product->get_children() : array() as $variation ) {
			$images[] = get_post_meta( $variation, '_thumbnail_id', true );
		}
		return array_values( array_unique( array_filter( array_map( 'intval', $images ) ) ) );
	}

	/** The submitted fields, or nothing without a valid nonce. */
	private function submitted( string $action ): array {
		if ( ! isset( $_POST[ self::NONCE ] ) || ! wp_verify_nonce( sanitize_key( wp_unslash( $_POST[ self::NONCE ] ) ), $action ) ) {
			return array();
		}
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- every value passes clean().
		return isset( $_POST['linguacart'] ) ? (array) wp_unslash( $_POST['linguacart'] ) : array();
	}

	private function clean( mixed $value, bool $html = false ): string {
		return is_string( $value ) ? Translations::clean( $value, $html ? 'html' : 'text' ) : '';
	}

	private function paragraph( string $name, string $label, string $language, string $value, int $rows = 0, string $placeholder = '' ): void {
		echo '<p class="form-field"><label>' . esc_html( $label ) . '</label>';
		$this->control( $name, $label . ' (' . $language . ')', $value, $rows, $placeholder );
		echo '</p>';
	}

	private function row( string $name, string $label, string $value, int $rows = 0 ): void {
		echo '<tr class="form-field"><th scope="row">' . esc_html( $label ) . '</th><td>';
		$this->control( $name, $label, $value, $rows );
		echo '</td></tr>';
	}

	private function control( string $name, string $label, string $value, int $rows, string $placeholder = '' ): void {
		if ( $rows ) {
			printf( '<textarea name="%s" aria-label="%s" rows="%d" style="width:95%%">%s</textarea>', esc_attr( $name ), esc_attr( $label ), (int) $rows, esc_textarea( $value ) );
		} else {
			printf( '<input type="text" name="%s" aria-label="%s" value="%s" placeholder="%s" />', esc_attr( $name ), esc_attr( $label ), esc_attr( $value ), esc_attr( $placeholder ) );
		}
	}
}
