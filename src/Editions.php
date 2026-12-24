<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Editions of a book are variations of one product. One global attribute holds the language of the
 * book, and each of its values is assigned to a language of the shop. The edition in the language
 * of the page is preselected.
 */
final class Editions {
	/** ID of the global attribute that holds the book language. */
	public const ATTRIBUTE = 'linguacart_edition_attribute';

	/** What to preselect where the language of the page has no edition: "default" or "none". */
	public const FALLBACK = 'linguacart_edition_fallback';

	/** Term meta: the language an attribute value stands for. */
	public const LANGUAGE = '_linguacart_edition_language';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'woocommerce_product_get_default_attributes', array( $this, 'default_attributes' ), 20, 2 );
		// Runs in the classic form and in the block "Add to cart with options".
		add_action( 'woocommerce_before_variations_form', array( $this, 'print_notice' ) );
		add_action( 'woocommerce_before_variations_form', array( $this, 'enqueue_template' ) );
		// Order confirmation and emails, then the account.
		add_filter( 'woocommerce_order_get_downloadable_items', array( $this, 'name_downloads' ) );
		add_filter( 'woocommerce_customer_get_downloadable_products', array( $this, 'name_downloads' ) );
	}

	/** See the script: without it no edition can be chosen under a Content-Security-Policy without unsafe-eval. */
	public function enqueue_template(): void {
		if ( '' === self::taxonomy() ) {
			return;
		}
		$file = dirname( __DIR__ ) . '/assets/variation-template.js';
		wp_enqueue_script( 'linguacart-variation-template', plugins_url( 'assets/variation-template.js', dirname( __DIR__ ) . '/linguacart-for-woocommerce.php' ), array( 'wp-util', 'underscore' ), (string) filemtime( $file ), true );
	}

	/**
	 * WooCommerce often leaves the attributes out of the name of a variation, so two editions of a
	 * book would be listed under the same name. Only what is shown changes.
	 */
	public function name_downloads( $downloads ) {
		$taxonomy = self::taxonomy();
		foreach ( '' === $taxonomy ? array() : (array) $downloads as $key => $download ) {
			$edition = isset( $download['product_id'], $download['product_name'] ) ? wc_get_product( $download['product_id'] ) : null;
			$slug    = $edition instanceof \WC_Product_Variation ? (string) ( $edition->get_attributes()[ $taxonomy ] ?? '' ) : '';
			$term    = '' === $slug ? null : get_term_by( 'slug', $slug, $taxonomy );
			if ( $term instanceof \WP_Term && ! str_contains( $download['product_name'], $term->name ) ) {
				$downloads[ $key ]['product_name'] .= ' - ' . wc_get_formatted_variation( $edition->get_attributes(), true, false );
			}
		}
		return $downloads;
	}

	/** Taxonomy of the book language, or an empty string while none is chosen. */
	public static function taxonomy(): string {
		$id = (int) get_option( self::ATTRIBUTE, 0 );
		return $id > 0 ? (string) wc_attribute_taxonomy_name_by_id( $id ) : '';
	}

	/** Language of a value of the book language attribute, or an empty string. */
	public static function term_language( int $term_id ): string {
		return (string) get_term_meta( $term_id, self::LANGUAGE, true );
	}

	/** Language of an edition, or an empty string where it has none or several. */
	public static function language_of( \WC_Product_Variation $variation ): string {
		$taxonomy = self::taxonomy();
		$slug     = '' === $taxonomy ? '' : (string) ( $variation->get_attributes( 'edit' )[ $taxonomy ] ?? '' );
		$term     = '' === $slug ? null : get_term_by( 'slug', $slug, $taxonomy );
		return $term instanceof \WP_Term ? self::term_language( $term->term_id ) : '';
	}

	/**
	 * The edition of a product in a language that customers can see, or null.
	 *
	 * @param array<string, string> $attributes Further attributes it must have, for example array( 'pa_format' => 'e-book' ).
	 */
	public static function find( \WC_Product $product, string $language, array $attributes = array() ): ?\WC_Product_Variation {
		$taxonomy = self::taxonomy();
		if ( '' === $taxonomy || ! $product instanceof \WC_Product_Variable ) {
			return null;
		}
		foreach ( self::terms( $product, $taxonomy, $language ) as $term ) {
			$found = self::matching( $product->get_available_variations( 'objects' ), array( $taxonomy => $term->slug ) + $attributes );
			if ( $found ) {
				return $found[0];
			}
		}
		return null;
	}

	/** Preselects the edition for shop pages only, never where a product is edited or exported. */
	public function default_attributes( $defaults, $product ) {
		$choice = Language::is_shop_request() ? $this->choice( $product, (array) $defaults ) : null;
		return $choice ? $choice['attributes'] : $defaults;
	}

	public function print_notice(): void {
		echo wp_kses_post( $this->notice( $GLOBALS['product'] ?? null ) );
	}

	/** Name of a language in the language of a locale, or an empty string without the PHP extension intl. */
	public static function language_name( string $language, string $locale ): string {
		$name = class_exists( \Locale::class ) ? (string) \Locale::getDisplayLanguage( $language, $locale ) : '';
		if ( '' === $name || $name === $language ) {
			return '';
		}
		return function_exists( 'mb_strtoupper' ) ? mb_strtoupper( mb_substr( $name, 0, 1 ) ) . mb_substr( $name, 1 ) : ucfirst( $name );
	}

	/** Says that there is no edition in the language of the page, and which one is selected instead. */
	private function notice( $product ): string {
		$choice = $this->choice( $product, $product instanceof \WC_Product ? $product->get_default_attributes( 'edit' ) : array() );
		if ( ! $choice || ! $choice['missing'] ) {
			return '';
		}
		$taxonomy = self::taxonomy();
		$slug     = $choice['attributes'][ $taxonomy ] ?? '';
		// An address can name the edition, the one of a cart line for example.
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- only selects what is shown.
		$key = 'attribute_' . sanitize_title( $taxonomy );
		if ( isset( $_REQUEST[ $key ] ) && is_string( $_REQUEST[ $key ] ) ) {
			$slug = sanitize_title( wp_unslash( $_REQUEST[ $key ] ) );
		}
		// phpcs:enable
		$term = '' === $slug ? null : get_term_by( 'slug', $slug, $taxonomy );
		if ( $term instanceof \WP_Term ) {
			$text = str_replace(
				'{edition}',
				$term->name,
				/* translators: {edition} is replaced with the language of the edition and has to stay as it is. */
				$this->text( 'edition_preselected', __( 'This title is not available in the language of this page. Preselected edition: {edition}.', 'linguacart-for-woocommerce' ) )
			);
		} else {
			$text = $this->text( 'edition_missing', __( 'This title is not available in the language of this page. Please choose an edition.', 'linguacart-for-woocommerce' ) );
		}
		/**
		 * The notice above the choice of editions. An empty text removes it.
		 *
		 * @param string      $text    Plain text.
		 * @param \WC_Product $product The book.
		 */
		$text = (string) apply_filters( 'linguacart_edition_notice', $text, $product );
		return '' === $text ? '' : '<div class="woocommerce-info linguacart-edition-notice" role="note">' . esc_html( $text ) . '</div>';
	}

	/** Shop texts exist only with a language plugin. */
	private function text( string $key, string $original ): string {
		return function_exists( 'linguacart_text' ) ? linguacart_text( $key, $original ) : $original;
	}

	/**
	 * What to preselect, or null where the product has no editions with a known language.
	 *
	 * @param array<string, string> $defaults Default attributes stored with the product.
	 * @return array{attributes: array<string, string>, missing: bool}|null
	 */
	private function choice( $product, array $defaults ): ?array {
		$taxonomy = self::taxonomy();
		$page     = $this->provider->current();
		if ( '' === $taxonomy || '' === $page || ! $product instanceof \WC_Product_Variable
			|| ! self::terms( $product, $taxonomy ) ) {
			return null;
		}
		$variations = $product->get_available_variations( 'objects' );
		$found      = $this->select( $product, $variations, $taxonomy, $page, $defaults );
		$missing    = null === $found;
		if ( $missing && 'none' !== get_option( self::FALLBACK, 'default' ) ) {
			$found = $this->select( $product, $variations, $taxonomy, $this->provider->default_language(), $defaults );
		}
		unset( $defaults[ $taxonomy ] );
		return array(
			'attributes' => $found ?? $defaults,
			// Without anything to buy there is nothing to choose either.
			'missing'    => $missing && $variations,
		);
	}

	/**
	 * The attributes of the edition in a language. The other defaults of the product stay if there
	 * is such an edition, a printed one for example. An only edition is selected completely.
	 *
	 * @param \WC_Product_Variation[] $variations
	 * @return array<string, string>|null
	 */
	private function select( \WC_Product_Variable $product, array $variations, string $taxonomy, string $language, array $defaults ): ?array {
		foreach ( self::terms( $product, $taxonomy, $language ) as $term ) {
			$edition    = array( $taxonomy => $term->slug );
			$candidates = self::matching( $variations, $edition );
			if ( ! $candidates ) {
				continue;
			}
			$selected = $edition + $defaults;
			$exact    = self::matching( $candidates, $edition + $defaults );
			if ( ! $exact ) {
				$selected = $edition;
				$exact    = $candidates;
			}
			return 1 === count( $exact ) ? $edition + array_filter( $exact[0]->get_attributes( 'edit' ), 'strlen' ) + $selected : $selected;
		}
		return null;
	}

	/**
	 * Values of the book language that a product offers, in its order: the ones of a language, or
	 * all that have one.
	 *
	 * @return \WP_Term[]
	 */
	private static function terms( \WC_Product $product, string $taxonomy, string $language = '' ): array {
		$attribute = $product->get_attributes( 'edit' )[ $taxonomy ] ?? null;
		if ( ! $attribute instanceof \WC_Product_Attribute || ! $attribute->get_variation() ) {
			return array();
		}
		return array_values(
			array_filter(
				(array) wc_get_product_terms( $product->get_id(), $taxonomy, array( 'fields' => 'all' ) ),
				static function ( $term ) use ( $language ): bool {
					$own = $term instanceof \WP_Term ? self::term_language( $term->term_id ) : '';
					return '' !== $own && ( '' === $language || $own === $language );
				}
			)
		);
	}

	/**
	 * @param \WC_Product_Variation[] $variations
	 * @param array<string, string>   $attributes
	 * @return \WC_Product_Variation[]
	 */
	private static function matching( array $variations, array $attributes ): array {
		return array_values(
			array_filter(
				$variations,
				static function ( $variation ) use ( $attributes ): bool {
					$own = $variation->get_attributes( 'edit' );
					foreach ( $attributes as $name => $value ) {
						// An empty value of a variation stands for any.
						if ( '' !== (string) ( $own[ $name ] ?? '' ) && $own[ $name ] !== $value ) {
							return false;
						}
					}
					return true;
				}
			)
		);
	}
}
