<?php

namespace LinguaCart;

use Automattic\WooCommerce\Internal\DownloadPermissionsAdjuster;
use Automattic\WooCommerce\StoreApi\Exceptions\RouteException;

defined( 'ABSPATH' ) || exit;

/**
 * Turns a simple product into a variable one with its first edition, and back. Product ID, address,
 * texts, images and categories stay. What is sold (price, SKU, ISBN, stock, files, shipping data)
 * moves to the edition.
 *
 * What the product had is saved before the first change and removed with the last one. Until a
 * conversion or a way back is complete, the book cannot be bought, and both can be started again.
 */
final class Conversion {
	/** Product meta: what the product had before, for the way back. */
	public const BACKUP = '_linguacart_before_editions';

	/** Properties that move to the edition, with the value that empties them on the product. */
	private const PROPERTIES = array(
		'sku'               => '',
		'global_unique_id'  => '',
		'regular_price'     => '',
		'sale_price'        => '',
		'date_on_sale_from' => '',
		'date_on_sale_to'   => '',
		'virtual'           => false,
		'downloadable'      => false,
		'download_limit'    => -1,
		'download_expiry'   => -1,
		'manage_stock'      => false,
		'stock_quantity'    => null,
		'stock_status'      => 'instock',
		'backorders'        => 'no',
		'low_stock_amount'  => '',
		'weight'            => '',
		'length'            => '',
		'width'             => '',
		'height'            => '',
		'shipping_class_id' => 0,
	);

	/** Meta key of the files. Copied as it is: WooCommerce drops files whose type it does not allow. */
	private const FILES = '_downloadable_files';

	/** Statuses of orders that wait for their payment. */
	private const UNPAID = array( 'pending', 'on-hold' );

	/** Statuses of orders given up, for which WooCommerce still accepts a payment. */
	private const GIVEN_UP = array( 'failed', 'cancelled' );

	/** Days in which a payment for an order given up can still arrive. */
	private const LATE_PAYMENT = 30;

	/** Whether this class is writing the saved state. Nothing else may. */
	private static bool $saving = false;

	/** @var array<string, bool> By place(). Whether an order holds a file that has moved. One answer per request, see payable(). */
	private static array $moved = array();

	/** @var array<string, true> By place(). Products that are being deleted, with all they have. */
	private static array $deleting = array();

	public static function register(): void {
		add_filter( 'add_post_metadata', static fn( $done, $id, $key ) => self::guard( $done, $key ), 1, 3 );
		add_filter( 'update_post_metadata', static fn( $done, $id, $key ) => self::guard( $done, $key ), 1, 3 );
		add_filter( 'delete_post_metadata', static fn( $done, $id, $key ) => self::guard( $done, $key, (int) $id ), 1, 3 );
		add_filter( 'update_post_metadata_by_mid', static fn( $done, $meta_id, $value, $key ) => self::guard( self::guard_row( $done, (int) $meta_id ), $key ), 1, 4 );
		add_filter( 'delete_post_metadata_by_mid', static fn( $done, $meta_id ) => self::guard_row( $done, (int) $meta_id ), 1, 2 );
		add_action(
			'before_delete_post',
			static function ( $id ): void {
				self::$deleting[ self::place( (int) $id ) ] = true;
			}
		);
		add_filter( 'woocommerce_is_purchasable', array( self::class, 'purchasable' ), 100, 2 );
		add_filter( 'woocommerce_variation_is_purchasable', array( self::class, 'purchasable' ), 100, 2 );
		add_filter( 'woocommerce_order_needs_payment', array( self::class, 'payable' ), 100, 2 );
		add_filter( 'woocommerce_order_item_product', array( self::class, 'stock_product' ), 10, 2 );
		// An order that needs no payment counts as paid. So one that is refused must not get that far.
		add_action( 'woocommerce_checkout_order_processed', static fn( $id = 0, $posted = array(), $order = null ) => self::refuse( $order ?? $id ), 1, 3 );
		add_action( 'woocommerce_store_api_checkout_order_processed', static fn( $order = null ) => self::refuse( $order, true ), 1 );
		// Around WooCommerce's own step, at priority 10.
		add_action( 'adjust_download_permissions', array( self::class, 'keep_rights' ), 9 );
		add_action( 'adjust_download_permissions', array( self::class, 'copy_rights_again' ), 11 );
	}

	/** Whether WooCommerce's step is taken off the hook for the product at hand. */
	private static bool $held = false;

	/**
	 * Where a product still offers its file after it became variable, WooCommerce copies the download
	 * rights of its buyers to the edition with the same file, in a scheduled action. For a product
	 * converted here that is wrong: whoever has such a right is looked after by the plugin that allowed
	 * the conversion, a second right would show the book twice, and the edition would count as ordered.
	 * So the step is left out for these products. Who buys an edition gets the right with the order.
	 */
	public static function keep_rights( $product_id = 0 ): void {
		if ( self::holds_editions( (int) $product_id ) && class_exists( DownloadPermissionsAdjuster::class ) ) {
			self::$held = remove_action( 'adjust_download_permissions', self::adjuster() );
		}
	}

	/**
	 * Whether a conversion of this class still stands. A saved state can be left over where somebody made
	 * the product simple by hand, which deletes the edition: WooCommerce's step is needed again then.
	 */
	private static function holds_editions( int $product_id ): bool {
		$backup = self::backup( $product_id );
		if ( ! $backup || empty( $backup['complete'] ) ) {
			return (bool) $backup;
		}
		$edition = get_post( (int) $backup['edition'] );
		return $edition && (int) $edition->post_parent === $product_id && 'trash' !== $edition->post_status;
	}

	/** Puts the step back for the next product. */
	public static function copy_rights_again(): void {
		if ( self::$held ) {
			self::$held = false;
			add_action( 'adjust_download_permissions', self::adjuster() );
		}
	}

	private static function adjuster(): array {
		return array( wc_get_container()->get( DownloadPermissionsAdjuster::class ), 'adjust_download_permissions' );
	}

	/** The saved state decides on prices, files and whether a book is sold, so only a conversion writes it. */
	private static function guard( $done, $key, int $post_id = 0 ) {
		return ! self::$saving && ! isset( self::$deleting[ self::place( $post_id ) ] ) && Translations::same_key( $key, self::BACKUP ) ? false : $done;
	}

	private static function guard_row( $done, int $meta_id ) {
		$row = self::$saving ? null : get_metadata_by_mid( 'post', $meta_id );
		return $row ? self::guard( $done, $row->meta_key, (int) $row->post_id ) : $done;
	}

	/** The sites of a network number their products and orders each on their own. */
	private static function place( int $id ): string {
		return get_current_blog_id() . ':' . $id;
	}

	/** Runs a change of the saved state. */
	private static function saving( callable $change ) {
		self::$saving = true;
		self::$moved  = array();
		try {
			return $change();
		} finally {
			self::$saving = false;
		}
	}

	/** Nobody buys a book that is being changed, or whose change was interrupted. */
	public static function purchasable( $purchasable, $product = null ) {
		if ( ! $purchasable || ! $product instanceof \WC_Product ) {
			return $purchasable;
		}
		return ! self::interrupted( $product->get_parent_id() ? $product->get_parent_id() : $product->get_id() );
	}

	/** The stock moved, but the old line and its download rights still belong to the book itself. */
	public static function stock_product( $product, $item ) {
		if ( ! $product instanceof \WC_Product_Variable || ! $item instanceof \WC_Order_Item_Product
			|| self::variation_id( $item ) || $product->get_id() !== $item->get_product_id() ) {
			return $product;
		}
		$edition = self::stock_edition( $item->get_product_id() );
		if ( ! $edition ) {
			return $product;
		}
		// All stock paths use these methods, including refunds, status changes and admin line edits.
		// Leave WooCommerce's _reduced_stock and _restock_refunded_items to count each change once.
		return new class( $product, $edition ) extends \WC_Product_Variable {
			public function __construct( $product, private \WC_Product_Variation $edition ) {
				parent::__construct( $product );
			}

			public function get_manage_stock( $context = 'view' ) {
				return $this->edition->get_manage_stock( $context );
			}

			public function get_stock_quantity( $context = 'view' ) {
				return $this->edition->get_stock_quantity( $context );
			}

			public function get_backorders( $context = 'view' ) {
				return $this->edition->get_backorders( $context );
			}

			public function get_stock_status( $context = 'view' ) {
				return $this->edition->get_stock_status( $context );
			}

			public function get_low_stock_amount( $context = 'view' ) {
				return $this->edition->get_low_stock_amount( $context );
			}

			public function get_stock_managed_by_id() {
				return $this->edition->get_id();
			}
		};
	}

	/** WooCommerce drops deleted edition IDs when it reads a line; the stored line still names it. */
	private static function variation_id( \WC_Order_Item_Product $item ): int {
		return $item->get_id() ? (int) wc_get_order_item_meta( $item->get_id(), '_variation_id', true ) : $item->get_variation_id();
	}

	/** The first edition owns the stock only while it still belongs to this conversion. */
	private static function stock_edition( int $product_id ): ?\WC_Product_Variation {
		$backup  = self::backup( $product_id );
		$edition = empty( $backup['edition'] ) ? null : wc_get_product( (int) $backup['edition'] );
		return $edition instanceof \WC_Product_Variation && $edition->get_parent_id() === $product_id
			&& 'trash' !== $edition->get_status( 'edit' ) && true === $edition->get_manage_stock( 'edit' ) ? $edition : null;
	}

	/**
	 * Nobody pays for an old order whose file has moved to an edition: WooCommerce would release none.
	 * Such an order was given up before the conversion, or comes back from the trash.
	 *
	 * WooCommerce asks twice while an order is paid: first whether it can be, then whether money is
	 * due. A conversion that begins in between must not turn the second answer into "nothing to pay".
	 */
	public static function payable( $payable, $order = null ) {
		return $payable && $order instanceof \WC_Order && self::file_moved( $order ) ? false : $payable;
	}

	/**
	 * Stops a checkout whose book is converted at this moment, before it is taken for a free one.
	 *
	 * @param mixed $order The order, or only its ID: other plugins fire these hooks too, not always with all arguments.
	 * @param bool  $store_api Whether the checkout block asks. It needs a class of its own to answer with a conflict.
	 * @throws \Exception With a message for the customer.
	 */
	public static function refuse( $order, bool $store_api = false ): void {
		$order = is_numeric( $order ) ? wc_get_order( (int) $order ) : $order;
		if ( ! $order instanceof \WC_Order ) {
			return;
		}
		// The conversion may have begun after this request read the product, so the database is asked again.
		// The order is saved by now: a conversion that begins later finds it and stops itself.
		unset( self::$moved[ self::place( $order->get_id() ) ] );
		$changed = false;
		foreach ( $order->get_items() as $item ) {
			if ( $item instanceof \WC_Order_Item_Product ) {
				wp_cache_delete( $item->get_product_id(), 'post_meta' );
				$changed      = $changed || self::interrupted( $item->get_product_id() );
				$variation_id = self::variation_id( $item );
				if ( $variation_id ) {
					wp_cache_delete( $variation_id, 'posts' );
					$edition = get_post( $variation_id );
					$changed = $changed || ! $edition || 'product_variation' !== $edition->post_type
						|| (int) $edition->post_parent !== $item->get_product_id() || 'trash' === $edition->post_status;
				}
			}
		}
		if ( ! $changed && ! self::file_moved( $order ) ) {
			return;
		}
		$message = __( 'A book in this order is being changed. Please add it to your cart again.', 'linguacart-for-woocommerce' );
		if ( $store_api && class_exists( RouteException::class ) ) {
			throw new RouteException( 'linguacart_book_changed', esc_html( $message ), 409 );
		}
		throw new \Exception( esc_html( $message ) );
	}

	private static function file_moved( \WC_Order $order ): bool {
		return self::$moved[ self::place( $order->get_id() ) ] ??= (bool) array_filter(
			$order->get_items(),
			static fn( $item ): bool => $item instanceof \WC_Order_Item_Product && ! $item->get_variation_id() && ! empty( self::backup( $item->get_product_id() )['properties']['downloadable'] )
		);
	}

	/** Whether a conversion or a way back has begun and not ended. */
	public static function interrupted( int $product_id ): bool {
		$backup = self::backup( $product_id );
		return $backup && empty( $backup['complete'] );
	}

	/** @return int[] Books whose conversion or way back has begun and not ended. */
	public static function interrupted_books(): array {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- products of any status, and it must be current.
		$ids = $wpdb->get_col( $wpdb->prepare( "SELECT post_id FROM {$wpdb->postmeta} WHERE meta_key = %s AND meta_value LIKE %s", self::BACKUP, '%' . $wpdb->esc_like( '"complete";b:0;' ) . '%' ) );
		return array_values( array_filter( array_map( 'intval', $ids ), array( self::class, 'interrupted' ) ) );
	}

	/** @return array<string, mixed> Empty where the product was not converted. */
	private static function backup( int $product_id ): array {
		$backup = get_post_meta( $product_id, self::BACKUP, true );
		return is_array( $backup ) ? $backup : array();
	}

	/**
	 * Why the product cannot be converted, or an empty string.
	 *
	 * @param array<string, string> $attributes Term slug per attribute taxonomy.
	 * @param bool                  $old_orders Whether old orders given up may stay behind.
	 */
	public static function obstacle( int $product_id, array $attributes, bool $old_orders = false ): string {
		$product = wc_get_product( $product_id );
		if ( ! $product ) {
			return 'no such product';
		}
		if ( self::interrupted( $product_id ) ) {
			$reason = self::restore_obstacle( $product_id );
			if ( '' !== $reason ) {
				return $reason;
			}
		} elseif ( self::backup( $product_id ) ) {
			return 'it was converted before, turn it back first, under Products > Book editions or with "wp linguacart editions restore"';
		} elseif ( 'simple' !== $product->get_type() ) {
			return 'not a simple product';
		}
		if ( '' === Editions::taxonomy() || empty( $attributes[ Editions::taxonomy() ] ) ) {
			return 'no book language, choose the attribute under WooCommerce > Settings > Products > Book editions';
		}
		foreach ( $attributes as $taxonomy => $slug ) {
			if ( ! taxonomy_exists( $taxonomy ) || ! taxonomy_is_product_attribute( $taxonomy ) || ! get_term_by( 'slug', $slug, $taxonomy ) ) {
				return "no value \"$slug\" of the attribute $taxonomy";
			}
		}
		$backup = self::backup( $product_id );
		$files  = $backup ? $backup['files'] : get_post_meta( $product_id, self::FILES, true );
		foreach ( is_array( $files ) ? $files : array() as $file ) {
			$download = new \WC_Product_Download();
			$download->set_file( (string) ( $file['file'] ?? '' ) );
			if ( ! $download->is_allowed_filetype() ) {
				return 'WooCommerce does not allow the type of the file ' . basename( $download->get_file() ) . ', allow it with the filter woocommerce_downloadable_file_allowed_mime_types';
			}
		}
		$unpaid = self::open_order( $product, $old_orders );
		if ( '' !== $unpaid ) {
			return $unpaid;
		}
		// Customers would lose their files: the rights belong to the product they bought.
		if ( ! self::download_rights( $product_id ) ) {
			return '';
		}
		/**
		 * Lets a plugin that looks after the downloads of customers itself allow the conversion of a
		 * product they have download rights for. Only true allows it, and every other check remains.
		 *
		 * @param bool $keeps      Whether customers keep their downloads.
		 * @param int  $product_id
		 */
		return true === apply_filters( 'linguacart_keeps_download_rights', false, $product_id ) ? '' : 'customers have download rights for it';
	}

	/**
	 * What a conversion would do, for a dry run.
	 *
	 * @param array<string, string> $attributes Term slug per attribute taxonomy.
	 */
	public static function plan( int $product_id, array $attributes ): string {
		$orders = self::orders( $product_id );
		$old    = self::old_orders( $product_id );
		return ( self::interrupted( $product_id ) ? 'was interrupted, starts again from what was saved: ' : '' ) . 'becomes variable, first edition ' . wp_json_encode( $attributes ) . ( $orders ? ", $orders order lines keep pointing to the product itself" : '' ) . ( $old ? ', these old orders cannot be paid any more: ' . implode( ', ', $old ) : '' );
	}

	/** What a way back would do, for a dry run. */
	public static function restore_plan( int $product_id ): string {
		return 'becomes simple again, deletes the editions ' . implode( ', ', self::editions( $product_id ) );
	}

	/**
	 * Runs a change of a product unless another request is changing it: a second one would take it for
	 * interrupted and undo what the first is writing. The database frees the lock of a request that dies.
	 *
	 * @throws \RuntimeException Where another request holds the lock.
	 */
	private static function locked( int $product_id, callable $change ) {
		global $wpdb;
		$name = 'linguacart_' . md5( DB_NAME . $wpdb->prefix . $product_id );
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- a lock, not data.
		$lock = $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK( %s, 0 )', $name ) );
		// No answer means a database without such locks.
		if ( '0' === (string) $lock ) {
			throw new \RuntimeException( 'it is being changed by another request right now' );
		}
		try {
			// This request may have read the product while another one was changing it, which now is done.
			clean_post_cache( $product_id );
			\WC_Cache_Helper::invalidate_cache_group( 'product_' . $product_id );
			return $change();
		} finally {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- as above.
			$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK( %s )', $name ) );
		}
	}

	/**
	 * Starts again from the saved state where an earlier attempt was interrupted.
	 *
	 * @param array<string, string> $attributes Term slug per attribute taxonomy.
	 * @param bool                  $old_orders Whether old orders given up may stay behind.
	 * @return int ID of the edition.
	 * @throws \RuntimeException Where it is not possible. The message says so if the product is not as before.
	 */
	public static function convert( int $product_id, array $attributes, bool $old_orders = false ): int {
		return self::locked( $product_id, static fn(): int => self::convert_locked( $product_id, $attributes, $old_orders ) );
	}

	private static function convert_locked( int $product_id, array $attributes, bool $old_orders ): int {
		$obstacle = self::obstacle( $product_id, $attributes, $old_orders );
		if ( '' !== $obstacle ) {
			throw new \RuntimeException( esc_html( $obstacle ) );
		}
		if ( self::interrupted( $product_id ) ) {
			self::put_back( $product_id );
		}
		$product = wc_get_product( $product_id );
		$backup  = array(
			'complete'   => false,
			'properties' => self::read( $product ),
			'files'      => get_post_meta( $product_id, self::FILES, true ),
			'attributes' => get_post_meta( $product_id, '_product_attributes', true ),
			'defaults'   => $product->get_default_attributes( 'edit' ),
			'terms'      => array(),
			'meta'       => array(),
			'edition'    => 0,
		);
		foreach ( array_keys( $attributes ) as $taxonomy ) {
			$backup['terms'][ $taxonomy ] = wp_get_object_terms( $product_id, $taxonomy, array( 'fields' => 'ids' ) );
		}
		/**
		 * Meta keys of other plugins that belong to what is sold, a release date for example. They
		 * move to the edition and come back with it.
		 *
		 * @param string[] $keys
		 * @param int      $product_id
		 */
		foreach ( (array) apply_filters( 'linguacart_edition_meta_keys', array(), $product_id ) as $key ) {
			$values = get_post_meta( $product_id, (string) $key );
			if ( $values ) {
				$backup['meta'][ (string) $key ] = $values;
			}
		}
		// Unique: a saved state is never replaced by another.
		if ( ! self::saving( static fn() => add_post_meta( $product_id, self::BACKUP, wp_slash( $backup ), true ) ) ) {
			throw new \RuntimeException( 'what the product has could not be saved' );
		}
		// From here on it cannot be bought. Somebody may have ordered it since the first look.
		$unpaid = self::open_order( $product, $old_orders );
		if ( '' !== $unpaid ) {
			self::saving( static fn() => delete_post_meta( $product_id, self::BACKUP ) );
			throw new \RuntimeException( esc_html( $unpaid ) );
		}
		try {
			$book = self::change_type( $product_id, 'variable' );
			$list = $product->get_attributes( 'edit' );
			foreach ( $attributes as $taxonomy => $slug ) {
				$term      = get_term_by( 'slug', $slug, $taxonomy );
				$attribute = $list[ $taxonomy ] ?? new \WC_Product_Attribute();
				$attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) );
				$attribute->set_name( $taxonomy );
				$attribute->set_options( array_values( array_unique( array_merge( $attribute->get_options(), array( $term->term_id ) ) ) ) );
				$attribute->set_visible( true );
				$attribute->set_variation( true );
				$list[ $taxonomy ] = $attribute;
			}
			$book->set_attributes( $list );
			// SKU and ISBN have to be free before the edition can have them.
			self::write( $book, self::PROPERTIES );
			$book->save();
			delete_post_meta( $product_id, self::FILES );
			foreach ( array_keys( $backup['meta'] ) as $key ) {
				delete_post_meta( $product_id, $key );
			}

			$edition = new \WC_Product_Variation();
			$edition->set_parent_id( $product_id );
			$edition->set_status( 'publish' );
			$edition->set_attributes( $attributes );
			self::write( $edition, $backup['properties'] );
			$backup['edition'] = $edition->save();
			if ( $backup['files'] ) {
				update_post_meta( $backup['edition'], self::FILES, wp_slash( $backup['files'] ) );
			}
			foreach ( $backup['meta'] as $key => $values ) {
				foreach ( $values as $value ) {
					add_post_meta( $backup['edition'], $key, wp_slash( $value ) );
				}
			}
			clean_post_cache( $backup['edition'] );
			\WC_Product_Variable::sync( $product_id );
			$backup['complete'] = true;
			self::saving( static fn() => update_post_meta( $product_id, self::BACKUP, wp_slash( $backup ) ) );
			wc_delete_product_transients( $product_id );
		} catch ( \Throwable $error ) {
			$message = $error->getMessage();
			try {
				self::put_back( $product_id );
			} catch ( \Throwable $second ) {
				$message .= '. It is not as before and cannot be bought until it is turned back, under Products > Book editions or with "wp linguacart editions restore": ' . $second->getMessage();
			}
			throw new \RuntimeException( esc_html( $message ) );
		}
		/** Fires after a simple product became a variable one with a first edition. */
		do_action( 'linguacart_converted_to_editions', $product_id, $backup['edition'] );
		return $backup['edition'];
	}

	/** Why the product cannot be put back, or an empty string. */
	public static function restore_obstacle( int $product_id ): string {
		if ( ! self::backup( $product_id ) ) {
			return 'it was not converted by LinguaCart';
		}
		foreach ( self::editions( $product_id ) as $edition ) {
			if ( self::orders( $edition ) || self::download_rights( $edition ) ) {
				return "edition $edition is part of an order";
			}
		}
		return '';
	}

	/**
	 * Deletes all editions and gives the product what it had before the conversion.
	 *
	 * @throws \RuntimeException Where it is not possible. Nothing is changed then.
	 * @throws \Throwable What another plugin throws meanwhile. The way back can then be started again.
	 */
	public static function restore( int $product_id ): void {
		self::locked( $product_id, static fn() => self::restore_locked( $product_id ) );
	}

	private static function restore_locked( int $product_id ): void {
		$obstacle = self::restore_obstacle( $product_id );
		if ( '' !== $obstacle ) {
			throw new \RuntimeException( esc_html( $obstacle ) );
		}
		$backup = self::backup( $product_id );
		if ( ! empty( $backup['complete'] ) ) {
			// Stop the sale, then look again: somebody may have ordered an edition meanwhile.
			self::saving( static fn() => update_post_meta( $product_id, self::BACKUP, wp_slash( array( 'complete' => false ) + $backup ) ) );
			$obstacle = self::restore_obstacle( $product_id );
			if ( '' !== $obstacle ) {
				self::saving( static fn() => update_post_meta( $product_id, self::BACKUP, wp_slash( $backup ) ) );
				throw new \RuntimeException( esc_html( $obstacle ) );
			}
		}
		self::put_back( $product_id );
		/** Fires after a product with editions became the simple product again that it was. */
		do_action( 'linguacart_restored_from_editions', $product_id );
	}

	/** @return int[] */
	public static function editions( int $product_id ): array {
		return array_map(
			'intval',
			get_posts(
				array(
					'post_type'   => 'product_variation',
					'post_parent' => $product_id,
					'post_status' => 'any',
					'numberposts' => -1,
					'fields'      => 'ids',
				)
			)
		);
	}

	/** Number of order lines with a product or an edition. */
	public static function orders( int $id ): int {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- WooCommerce has no function for it, and it must be current.
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->prefix}woocommerce_order_itemmeta WHERE meta_key IN ( '_product_id', '_variation_id' ) AND meta_value = %s", (string) $id ) );
	}

	/** @return \WC_Order[] Orders of the product itself, the latest first. */
	private static function orders_of( int $product_id ): iterable {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- as above.
		$ids = $wpdb->get_col( $wpdb->prepare( "SELECT DISTINCT i.order_id FROM {$wpdb->prefix}woocommerce_order_items i JOIN {$wpdb->prefix}woocommerce_order_itemmeta m USING ( order_item_id ) WHERE m.meta_key = '_product_id' AND m.meta_value = %s ORDER BY i.order_id DESC", (string) $product_id ) );
		foreach ( $ids as $id ) {
			$order = wc_get_order( $id );
			if ( $order instanceof \WC_Order ) {
				yield $order;
			}
		}
	}

	/** Whether customers get a file with the product. An interrupted conversion has moved this away already. */
	private static function has_file( \WC_Product $product ): bool {
		$backup = self::backup( $product->get_id() );
		return $backup ? ! empty( $backup['properties']['downloadable'] ) : $product->is_downloadable();
	}

	/** When an order given up is too old for a late payment. */
	private static function late_until( \WC_Order $order ): int {
		$changed = $order->get_date_modified() ?? $order->get_date_created();
		return ( $changed ? $changed->getTimestamp() : time() ) + self::LATE_PAYMENT * DAY_IN_SECONDS;
	}

	/** @return int[] Old failed or cancelled orders with a file of the product. They cannot be paid after a conversion. */
	public static function old_orders( int $product_id ): array {
		$product = wc_get_product( $product_id );
		$old     = array();
		if ( $product && self::has_file( $product ) ) {
			foreach ( self::orders_of( $product_id ) as $order ) {
				if ( $order->has_status( self::GIVEN_UP ) && self::late_until( $order ) <= time() ) {
					$old[] = $order->get_id();
				}
			}
		}
		return $old;
	}

	/**
	 * Why orders of the product are in the way, or an empty string. Files are released for the product
	 * that was ordered. After a conversion it has none, and the customer would pay for nothing.
	 */
	private static function open_order( \WC_Product $product, bool $old_orders ): string {
		$downloadable = self::has_file( $product );
		$old          = array();
		foreach ( self::orders_of( $product->get_id() ) as $order ) {
			$id = $order->get_id();
			if ( $order->has_status( self::UNPAID ) ) {
				return "order $id with it is not paid (" . $order->get_status() . '), wait for the payment or cancel the order';
			}
			// Without a file nothing can be missing.
			if ( ! $downloadable || $order->has_status( array( 'refunded', 'trash', 'checkout-draft' ) ) ) {
				continue;
			}
			if ( $order->has_status( self::GIVEN_UP ) ) {
				$until = self::late_until( $order );
				if ( $until > time() ) {
					return "order $id with its file is not paid (" . $order->get_status() . '), but a payment may still arrive. Try again after ' . wp_date( 'Y-m-d', $until );
				}
				$old[] = $id;
			} elseif ( ! $order->get_download_permissions_granted() ) {
				return "the files of order $id are not released yet, complete the order first";
			}
		}
		return $old && ! $old_orders ? 'old orders with its file were never paid (' . implode( ', ', $old ) . '). Allow old orders (--old-orders) to convert it anyway, they cannot be paid afterwards' : '';
	}

	private static function download_rights( int $id ): int {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- as above.
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->prefix}woocommerce_downloadable_product_permissions WHERE product_id = %d", $id ) );
	}

	private static function put_back( int $product_id ): void {
		$backup             = self::backup( $product_id );
		$backup['complete'] = false;
		$editions           = self::editions( $product_id );
		$edition            = self::stock_edition( $product_id );
		$product            = wc_get_product( $product_id );
		// With editions still present the book has not been emptied by an earlier way back.
		$stock = $edition ?? ( $editions && $product && true === $product->get_manage_stock( 'edit' ) ? $product : null );
		if ( $stock && ! empty( $backup['properties']['manage_stock'] ) ) {
			// Save the current stock before deleting its owner, also for an interrupted way back.
			$backup['properties']['stock_quantity'] = $stock->get_stock_quantity( 'edit' );
			$backup['properties']['stock_status']   = $stock->get_stock_status( 'edit' );
		}
		self::saving( static fn() => update_post_meta( $product_id, self::BACKUP, wp_slash( $backup ) ) );
		foreach ( $editions as $edition ) {
			$variation = wc_get_product( $edition );
			if ( $variation ) {
				$variation->delete( true );
			}
		}
		foreach ( $backup['terms'] as $taxonomy => $terms ) {
			wp_set_object_terms( $product_id, array_map( 'intval', $terms ), $taxonomy );
		}
		if ( $backup['attributes'] ) {
			update_post_meta( $product_id, '_product_attributes', wp_slash( $backup['attributes'] ) );
		} else {
			delete_post_meta( $product_id, '_product_attributes' );
		}
		$product = self::change_type( $product_id, 'simple' );
		// Emptied first: WooCommerce writes the price and its lookup table only where something
		// changes, and an interrupted attempt may have written a part of it already.
		self::write( $product, self::PROPERTIES );
		$product->set_default_attributes( $backup['defaults'] );
		$product->save();
		if ( is_array( $backup['files'] ) ) {
			update_post_meta( $product_id, self::FILES, wp_slash( $backup['files'] ) );
		} else {
			delete_post_meta( $product_id, self::FILES );
		}
		// A variable product keeps the prices of its editions in several rows.
		delete_post_meta( $product_id, '_price' );
		$product = self::change_type( $product_id, 'simple' );
		self::write( $product, $backup['properties'] );
		$product->save();
		$price = $product->is_on_sale( 'edit' ) ? $product->get_sale_price( 'edit' ) : $product->get_regular_price( 'edit' );
		update_post_meta( $product_id, '_price', $price );
		// WooCommerce hides sold out books by this term, and also sets it only on a change.
		if ( 'outofstock' === $product->get_stock_status( 'edit' ) ) {
			wp_set_object_terms( $product_id, 'outofstock', 'product_visibility', true );
		} else {
			wp_remove_object_terms( $product_id, 'outofstock', 'product_visibility' );
		}
		foreach ( $backup['meta'] as $key => $values ) {
			delete_post_meta( $product_id, $key );
			foreach ( $values as $value ) {
				add_post_meta( $product_id, $key, wp_slash( $value ) );
			}
		}
		wc_delete_product_transients( $product_id );
		// Last: from here on the book can be bought again.
		self::saving( static fn() => delete_post_meta( $product_id, self::BACKUP ) );
	}

	private static function change_type( int $product_id, string $type ): \WC_Product {
		wp_set_object_terms( $product_id, $type, 'product_type' );
		clean_post_cache( $product_id );
		wc_delete_product_transients( $product_id );
		\WC_Cache_Helper::invalidate_cache_group( 'product_' . $product_id );
		$class = \WC_Product_Factory::get_classname_from_product_type( $type );
		return new $class( $product_id );
	}

	/** @return array<string, mixed> Plain values, so that the copy does not depend on classes. */
	private static function read( \WC_Product $product ): array {
		$values = array();
		foreach ( array_keys( self::PROPERTIES ) as $property ) {
			$value = $product->{"get_$property"}( 'edit' );
			if ( $value instanceof \WC_DateTime ) {
				$value = $value->getTimestamp();
			}
			$values[ $property ] = $value;
		}
		return $values;
	}

	/** @param array<string, mixed> $values */
	private static function write( \WC_Product $product, array $values ): void {
		$result = $product->set_props( $values );
		if ( is_wp_error( $result ) ) {
			throw new \RuntimeException( esc_html( $result->get_error_message() ) );
		}
	}
}
