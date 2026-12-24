<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Pickup locations of the checkout block. WooCommerce keeps them in two options and builds the
 * shipping rates from these. So the options answer in the language of the page, and stay as they
 * are where a shop edits them. The address is not a text and is never changed.
 */
final class Pickup {
	private const SETTINGS  = 'woocommerce_pickup_location_settings';
	private const LOCATIONS = 'pickup_location_pickup_locations';

	public function __construct( private LanguageProvider $provider ) {}

	public function register(): void {
		add_filter( 'option_' . self::SETTINGS, array( $this, 'settings' ), 20 );
		add_filter( 'option_' . self::LOCATIONS, array( $this, 'locations' ), 20 );
		// Rates are kept in the session of each customer.
		add_action( 'update_option_' . ShopTexts::OPTION, array( $this, 'texts_changed' ), 10, 2 );
	}

	/**
	 * Locations have no ID, only a place in the list. The text itself is the key, so that a
	 * translation never moves to another location when the list changes.
	 */
	private static function key( string $field, string $original ): string {
		return "pickup:$field:" . md5( $original );
	}

	/** @return array<string, array{field: string, original: string}> The texts of the shop, by key. */
	public static function texts(): array {
		$settings = (array) get_option( self::SETTINGS, array() );
		if ( ! wc_string_to_bool( $settings['enabled'] ?? 'no' ) ) {
			return array();
		}
		$texts = array(
			self::key( 'title', (string) ( $settings['title'] ?? '' ) ) => array(
				'field'    => 'title',
				'original' => (string) ( $settings['title'] ?? '' ),
			),
		);
		foreach ( (array) get_option( self::LOCATIONS, array() ) as $location ) {
			foreach ( array( 'name', 'details' ) as $field ) {
				$original = (string) ( $location[ $field ] ?? '' );
				if ( '' !== trim( $original ) ) {
					$texts[ self::key( $field, $original ) ] = compact( 'field', 'original' );
				}
			}
		}
		return $texts;
	}

	public function settings( $settings ) {
		$language = Language::display( $this->provider );
		return '' === $language || ! is_array( $settings ) ? $settings : self::translate( $settings, array( 'title' ), $language );
	}

	public function locations( $locations ) {
		$language = Language::display( $this->provider );
		if ( '' === $language || ! is_array( $locations ) ) {
			return $locations;
		}
		return array_map( static fn( $location ) => is_array( $location ) ? self::translate( $location, array( 'name', 'details' ), $language ) : $location, $locations );
	}

	/** @param string[] $fields */
	private static function translate( array $texts, array $fields, string $language ): array {
		foreach ( $fields as $field ) {
			$translation = is_string( $texts[ $field ] ?? null ) ? ShopTexts::translation( self::key( $field, $texts[ $field ] ), $language ) : '';
			if ( '' !== $translation ) {
				$texts[ $field ] = $translation;
			}
		}
		return $texts;
	}

	public function texts_changed( $before, $after ): void {
		$own = static fn( $texts ) => array_filter( (array) $texts, static fn( $key ) => str_starts_with( (string) $key, 'pickup:' ), ARRAY_FILTER_USE_KEY );
		if ( $own( $before ) !== $own( $after ) ) {
			\WC_Cache_Helper::get_transient_version( 'shipping', true );
		}
	}

	/**
	 * A text stored with an order, in the language of the moment. It stays as it is where it is not
	 * the text of one location in one of the languages, or where that is not clear.
	 *
	 * @param string $field "label", the name of the shipping method, or "name" or "details".
	 */
	public function retranslate( string $stored, string $field ): string {
		$wanted = $this->stored_texts( $field );
		$found  = array();
		foreach ( $this->provider->languages() as $language ) {
			$texts  = Language::run( $this->provider, $language, fn() => $this->stored_texts( $field ) );
			$found += array_intersect_key( $wanted, array_intersect( $texts, array( $stored ) ) );
		}
		$found = array_unique( $found );
		return 1 === count( $found ) ? (string) reset( $found ) : $stored;
	}

	/** @return array<int|string, string> Per location, the way WooCommerce writes it into an order. */
	private function stored_texts( string $field ): array {
		$settings = (array) get_option( self::SETTINGS, array() );
		$title    = (string) ( $settings['title'] ?? '' );
		// phpcs:ignore WordPress.WP.I18n.TextDomainMismatch -- the name WooCommerce gives it.
		$title = '' === $title ? __( 'Pickup', 'woocommerce' ) : $title;
		return array_map(
			static fn( $location ) => wp_kses_post( 'label' === $field ? $title . ' (' . ( $location['name'] ?? '' ) . ')' : (string) ( $location[ $field ] ?? '' ) ),
			(array) get_option( self::LOCATIONS, array() )
		);
	}
}
