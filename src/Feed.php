<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * One product feed per language, in the XML format of Google Merchant Center, which other services
 * read too. Off unless the shop switches it on. The file is built in parts and kept for an hour, so
 * a large catalog costs neither memory nor a new run for every visitor.
 */
final class Feed {
	public const OPTION    = 'linguacart_product_feed';
	public const DOWNLOADS = 'linguacart_feed_downloads';
	/** Set on a product or edition that has no ISBN or other number at all. */
	public const NO_GTIN = '_linguacart_no_gtin';

	/** Name in the address. The value is the language. */
	public const QUERY = 'linguacart_feed';

	/** Products read at once. */
	private const BATCH = 100;

	public function __construct( private LanguageProvider $provider, private ?Routing $routing = null ) {}

	public function register(): void {
		foreach ( array( self::OPTION, self::DOWNLOADS, 'woocommerce_coming_soon' ) as $option ) {
			// The first save of an option adds it.
			add_action( "add_option_$option", array( self::class, 'delete_files' ), 10, 0 );
			add_action( "update_option_$option", array( self::class, 'delete_files' ), 10, 0 );
		}
		if ( 'yes' === get_option( self::OPTION, 'no' ) ) {
			// Before anything that would redirect the address.
			add_action( 'template_redirect', array( $this, 'serve' ), 0 );
		}
	}

	/** The address of the feed of a language. */
	public static function address( string $language ): string {
		// The option as stored: home_url() answers by the language of the request.
		return add_query_arg( self::QUERY, $language, trailingslashit( (string) get_option( 'home' ) ) );
	}

	private static function directory(): string {
		return trailingslashit( (string) wp_upload_dir( null, false )['basedir'] ) . 'linguacart-feed';
	}

	public static function delete_files(): void {
		foreach ( (array) glob( self::directory() . '/*.xml*' ) as $file ) {
			wp_delete_file( (string) $file );
		}
	}

	/** WordPress calls a network deactivation only on the current site. */
	public static function deactivate( bool $network = false ): void {
		if ( ! $network || ! is_multisite() ) {
			self::delete_files();
			return;
		}
		foreach ( get_sites( array( 'fields' => 'ids', 'network_id' => get_current_network_id(), 'number' => 0 ) ) as $site ) {
			switch_to_blog( $site );
			try {
				self::delete_files();
			} finally {
				restore_current_blog();
			}
		}
	}

	public function serve(): void {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- a public address that only reads.
		$language = isset( $_GET[ self::QUERY ] ) ? sanitize_key( wp_unslash( $_GET[ self::QUERY ] ) ) : null;
		if ( null === $language ) {
			return;
		}
		$languages = $this->provider->languages();
		// A shop that is not open yet lists nothing.
		if ( ! in_array( $language, $languages, true ) || 'yes' === get_option( 'woocommerce_coming_soon' ) ) {
			status_header( 404 );
			nocache_headers();
			exit;
		}
		$file = $this->file( $language );
		if ( '' === $file ) {
			status_header( 503 );
			header( 'Retry-After: 120' );
			nocache_headers();
			exit;
		}
		if ( ! defined( 'DONOTCACHEPAGE' ) ) {
			define( 'DONOTCACHEPAGE', true );
		}
		status_header( 200 );
		header( 'Content-Type: application/rss+xml; charset=UTF-8' );
		header( 'X-Robots-Tag: noindex, follow' );
		header( 'Content-Length: ' . (int) filesize( $file ) );
		while ( ob_get_level() && ob_end_clean() ) {
			continue;
		}
		readfile( $file ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		exit;
	}

	/** The path of a current feed, built now where there is none. Empty while another request builds it. */
	private function file( string $language ): string {
		$file = self::directory() . '/' . $language . '-' . substr( wp_hash( 'linguacart-feed' ), 0, 8 ) . '.xml';
		/**
		 * How long a feed is used before it is built again, in seconds.
		 *
		 * @param int $seconds One hour.
		 */
		$age = (int) apply_filters( 'linguacart_feed_max_age', HOUR_IN_SECONDS );
		clearstatcache();
		$there = is_file( $file );
		if ( $there && time() - (int) filemtime( $file ) < $age ) {
			return $file;
		}
		$lock = 'linguacart_feed_lock_' . $language;
		// Only one request builds. A lock that was left behind ends after a quarter of an hour.
		$since = (int) get_option( $lock );
		if ( $since && $since < time() - 15 * MINUTE_IN_SECONDS ) {
			delete_option( $lock );
		}
		// Adding fails where another request holds the lock.
		if ( ! add_option( $lock, time(), '', false ) ) {
			return $there ? $file : '';
		}
		try {
			$built = $this->write( $file, $language );
		} finally {
			delete_option( $lock );
		}
		clearstatcache();
		return $built || is_file( $file ) ? $file : '';
	}

	private function write( string $file, string $language ): bool {
		if ( ! wp_mkdir_p( dirname( $file ) ) ) {
			return false;
		}
		$part = $file . '.' . wp_generate_password( 8, false ) . '.part';
		// phpcs:disable WordPress.WP.AlternativeFunctions -- written in parts, which the file system class cannot do.
		$out = fopen( $part, 'wb' );
		if ( ! $out ) {
			return false;
		}
		if ( function_exists( 'set_time_limit' ) ) {
			set_time_limit( 0 ); // phpcs:ignore Squiz.PHP.DiscouragedFunctions
		}
		// The feed is what a visitor sees, also when a shop manager opens it.
		$user = get_current_user_id();
		wp_set_current_user( 0 );
		// Prices and taxes must not depend on where the visitor who triggers the build lives, or
		// whether they are exempt from VAT: everyone is served the same file.
		$visitor       = WC()->customer;
		WC()->customer = new \WC_Customer( 0 );
		WC()->customer->set_billing_address_to_base();
		WC()->customer->set_shipping_address_to_base();
		WC()->customer->set_is_vat_exempt( false );
		try {
			$complete = Language::run(
				$this->provider,
				$language,
				function () use ( $out, $language ): bool {
					$written = false !== fwrite( $out, '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel>' . "\n" )
						&& false !== fwrite( $out, self::tag( 'title', (string) get_bloginfo( 'name' ) ) . self::tag( 'link', $this->provider->home_url( $language ) ) . self::tag( 'description', (string) get_bloginfo( 'description' ) ) . "\n" );
					$page    = 1;
					do {
						$ids = wc_get_products(
							array(
								'status'  => 'publish',
								'type'    => array( 'simple', 'variable' ),
								'limit'   => self::BATCH,
								'page'    => $page++,
								'orderby' => 'ID',
								'order'   => 'ASC',
								'return'  => 'ids',
							)
						);
						foreach ( $ids as $id ) {
							foreach ( $this->items( (int) $id, $language ) as $item ) {
								$written = $written && false !== fwrite( $out, $item );
							}
						}
						// WordPress keeps everything it has read. Without this a large catalog uses up the memory.
						if ( function_exists( 'wp_cache_supports' ) && wp_cache_supports( 'flush_runtime' ) ) {
							wp_cache_flush_runtime();
						}
					} while ( $written && count( $ids ) === self::BATCH );
					return $written && false !== fwrite( $out, "</channel></rss>\n" );
				}
			);
		} finally {
			wp_set_current_user( $user );
			WC()->customer = $visitor;
			fclose( $out );
		}
		// A settings change or deactivation also removes unfinished files. Do not publish that build.
		clearstatcache();
		if ( $complete && is_file( $part ) && rename( $part, $file ) ) {
			return true;
		}
		wp_delete_file( $part );
		return false;
		// phpcs:enable
	}

	/** @return string[] The XML of each thing for sale of a product. */
	private function items( int $id, string $language ): array {
		$product = wc_get_product( $id );
		if ( ! $product || 'hidden' === $product->get_catalog_visibility() || '' !== (string) get_post_field( 'post_password', $id, 'raw' ) ) {
			return array();
		}
		$goods = array( $product );
		if ( $product instanceof \WC_Product_Variable ) {
			$goods = array();
			foreach ( $product->get_children() as $child ) {
				$edition = wc_get_product( $child );
				if ( $edition instanceof \WC_Product_Variation && 'publish' === $edition->get_status() && $edition->variation_is_visible() ) {
					$goods[] = $edition;
				}
			}
		}
		$items = array();
		foreach ( $goods as $good ) {
			$data = $this->data( $product, $good, $language );
			/**
			 * The fields of one item of the product feed, named as Google names them. An empty array leaves it out.
			 *
			 * @param array<string, string> $data     Field and value. Empty where the item cannot be listed.
			 * @param \WC_Product           $good     The product or edition.
			 * @param string                $language Language of the feed.
			 */
			$data = (array) apply_filters( 'linguacart_feed_item', $data, $good, $language );
			if ( $data ) {
				$xml = '';
				foreach ( $data as $name => $value ) {
					$xml .= self::tag( 'g:' . $name, (string) $value );
				}
				$items[] = "<item>$xml</item>\n";
			}
		}
		return $items;
	}

	/** @return array<string, string> */
	private function data( \WC_Product $product, \WC_Product $good, string $language ): array {
		$download = $good->is_virtual() || $good->is_downloadable();
		if ( $download && 'yes' !== get_option( self::DOWNLOADS, 'no' ) ) {
			return array();
		}
		// Google takes no item without a price, and none that costs nothing.
		if ( (float) $good->get_price() <= 0 ) {
			return array();
		}
		$title = self::plain( $product->get_name(), 1000 );
		if ( $good instanceof \WC_Product_Variation ) {
			$choice = wp_strip_all_tags( wc_get_formatted_variation( $good->get_attributes(), true, false ) );
			$title .= '' === $choice ? '' : ' – ' . self::plain( $choice, 1000 );
		}
		$description = '';
		foreach ( array( $good->get_description(), $product->get_short_description(), $product->get_description() ) as $text ) {
			$description = self::plain( strip_shortcodes( (string) $text ), 5000 );
			if ( '' !== $description ) {
				break;
			}
		}
		$sku  = (string) $good->get_sku( 'edit' );
		$link = (string) ( $this->routing
			? $this->routing->in_language( $language, static fn() => $good->get_permalink() )
			: $good->get_permalink() );
		$data = array(
			// The same in every language. Without an own SKU, or one too long for Google, the ID.
			'id'          => '' !== $sku && mb_strlen( $sku ) <= 50 ? $sku : 'wc-' . $good->get_id(),
			'title'       => self::plain( $title, 150 ),
			'description' => '' === $description ? self::plain( $title, 5000 ) : $description,
			'link'        => $this->provider->localize_url( $link, $language ),
		);
		$image = (int) ( $good->get_image_id() ? $good->get_image_id() : $product->get_image_id() );
		$image = $image ? (string) wp_get_attachment_image_url( $image, 'full' ) : '';
		if ( '' !== $image ) {
			$data['image_link'] = $image;
		}
		$data += $this->availability( $good );
		$data += $this->price( $good );
		$gtin  = self::gtin( (string) $good->get_global_unique_id( 'edit' ) );
		if ( '' !== $gtin ) {
			$data['gtin'] = $gtin;
		} elseif ( 'yes' === $good->get_meta( self::NO_GTIN ) ) {
			// Google takes "no" only where no number was ever given. A number that is merely missing is left out.
			$data['identifier_exists'] = 'no';
		}
		if ( $good instanceof \WC_Product_Variation ) {
			$data['item_group_id'] = 'wc-' . $product->get_id();
		}
		$data['condition'] = 'new';
		$category          = $this->category( $product );
		if ( '' !== $category ) {
			$data['product_type'] = $category;
		}
		return $data;
	}

	/**
	 * What cannot be bought is out of stock for Google. A pre-order needs a date within a year.
	 * Google wants a date for a back order too, which WooCommerce does not know.
	 *
	 * @return array<string, string>
	 */
	private function availability( \WC_Product $good ): array {
		if ( ! $good->is_purchasable() || ! $good->is_in_stock() ) {
			return array( 'availability' => 'out_of_stock' );
		}
		$date = PreOrders::date( $good );
		if ( null !== $date ) {
			return $date > time() && $date <= time() + YEAR_IN_SECONDS
				? array(
					'availability'      => 'preorder',
					'availability_date' => wp_date( 'Y-m-d\TH:iO', $date ),
				)
				: array( 'availability' => 'out_of_stock' );
		}
		return array( 'availability' => $good->is_on_backorder( 1 ) ? 'out_of_stock' : 'in_stock' );
	}

	/** @return array<string, string> With tax, except for shops in the United States and Canada, as Google asks. */
	private function price( \WC_Product $good ): array {
		$without = in_array( wc_get_base_location()['country'], array( 'US', 'CA' ), true );
		$amount  = static fn( $price ): string => number_format(
			(float) ( $without ? wc_get_price_excluding_tax( $good, array( 'price' => $price ) ) : wc_get_price_including_tax( $good, array( 'price' => $price ) ) ),
			wc_get_price_decimals(),
			'.',
			''
		) . ' ' . get_woocommerce_currency();
		$regular = (float) $good->get_regular_price();
		if ( ! $good->is_on_sale() || $regular <= (float) $good->get_price() ) {
			return array( 'price' => $amount( $good->get_price() ) );
		}
		$data = array(
			'price'      => $amount( $regular ),
			'sale_price' => $amount( $good->get_price() ),
		);
		$from = $good->get_date_on_sale_from();
		$to   = $good->get_date_on_sale_to();
		if ( $from && $to ) {
			$data['sale_price_effective_date'] = $from->date( 'Y-m-d\TH:iO' ) . '/' . $to->date( 'Y-m-d\TH:iO' );
		}
		return $data;
	}

	/** An ISBN-13, also from an ISBN-10, or another number of a length Google takes. */
	private static function gtin( string $code ): string {
		$code = strtoupper( str_replace( array( '-', ' ' ), '', $code ) );
		if ( preg_match( '/^\d{9}[\dX]$/', $code ) ) {
			$code = '978' . substr( $code, 0, 9 );
			$sum  = 0;
			for ( $at = 0; $at < 12; $at++ ) {
				$sum += (int) $code[ $at ] * ( $at % 2 ? 3 : 1 );
			}
			return $code . ( ( 10 - $sum % 10 ) % 10 );
		}
		return preg_match( '/^(\d{8}|\d{12,14})$/', $code ) ? $code : '';
	}

	/** The first category with those above it. */
	private function category( \WC_Product $product ): string {
		$ids = $product->get_category_ids();
		if ( ! $ids ) {
			return '';
		}
		$names = array();
		foreach ( array_merge( array_reverse( get_ancestors( (int) $ids[0], 'product_cat' ) ), array( (int) $ids[0] ) ) as $id ) {
			$term = get_term( $id, 'product_cat' );
			if ( $term instanceof \WP_Term ) {
				$names[] = self::plain( $term->name, 200 );
			}
		}
		return mb_substr( implode( ' > ', $names ), 0, 750 );
	}

	/** Text without markup, in one line, cut to a length. */
	private static function plain( string $text, int $length ): string {
		$text = wp_strip_all_tags( str_replace( '<', ' <', $text ) );
		$text = html_entity_decode( $text, ENT_QUOTES | ENT_HTML5, 'UTF-8' );
		return mb_substr( trim( (string) preg_replace( '/[\s\x{00A0}]+/u', ' ', $text ) ), 0, $length );
	}

	private static function tag( string $name, string $value ): string {
		// Characters that XML does not allow would make the whole feed unreadable.
		$value = (string) preg_replace( '/[^\x09\x0A\x0D\x20-\x{D7FF}\x{E000}-\x{FFFD}\x{10000}-\x{10FFFF}]/u', '', $value );
		return "<$name>" . htmlspecialchars( $value, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' ) . "</$name>";
	}
}
