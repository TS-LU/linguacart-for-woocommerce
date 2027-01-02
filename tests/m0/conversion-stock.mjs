// Stock of earlier orders after conversion, inherited prices, and the last checkout check.
// All books, orders and attributes belong to this check and are removed even after a failure.
import { php, check, done } from './lib.mjs';

// Opt-in reproductions for the two deferred findings documented in docs/later.md. These still fail.
const pendingStock = process.env.KNOWN_STOCK_LIMITS === '1';
const results = JSON.parse( php( String.raw`
use LinguaCart\Conversion;
use LinguaCart\EditionPrices;
use LinguaCart\Editions;
use LinguaCart\Plugin;
use Automattic\WooCommerce\StoreApi\Exceptions\RouteException;

// WP-CLI loads the core stock/refund helpers, but not the admin line-edit helper.
require_once WC()->plugin_path() . '/includes/admin/wc-admin-functions.php';

global $wpdb, $wc_product_attributes;
$out = $products = $orders = $attributes = array();
$options = array(
	Editions::ATTRIBUTE => get_option( Editions::ATTRIBUTE, null ),
	'woocommerce_manage_stock' => get_option( 'woocommerce_manage_stock', null ),
);
$report = static function ( string $name, bool $ok, $detail = array() ) use ( &$out ): void {
	$out[] = array( $name, $ok, $detail );
};
$fresh = static function ( int $id ) {
	clean_post_cache( $id );
	WC_Cache_Helper::invalidate_cache_group( 'product_' . $id );
	return wc_get_product( $id );
};
$stock = static function ( int $id ) use ( $fresh ): array {
	$p = $fresh( $id );
	return array( $p->get_type(), $p->get_manage_stock( 'edit' ), $p->get_stock_quantity( 'edit' ) );
};
$line = static function ( int $id ): array {
	$item = new WC_Order_Item_Product( $id );
	return array( $item->get_product_id(), $item->get_variation_id(), (int) $item->get_meta( '_reduced_stock' ), (int) $item->get_meta( '_restock_refunded_items' ) );
};
$book = static function ( string $name, string $price = '6', bool $downloadable = false ) use ( &$products ): int {
	$p = new WC_Product_Simple();
	$p->set_props( array( 'name' => $name, 'status' => 'publish', 'regular_price' => $price, 'tax_status' => 'none', 'downloadable' => $downloadable, 'manage_stock' => true, 'stock_quantity' => 12 ) );
	$products[] = $p->save();
	return $p->get_id();
};
$refund = static function ( int $order, int $item, int $quantity ) use ( &$orders ): void {
	$r = wc_create_refund( array(
		'order_id' => $order,
		'amount' => 6 * $quantity,
		'line_items' => array( $item => array( 'qty' => $quantity, 'refund_total' => 6 * $quantity, 'refund_tax' => array() ) ),
		'restock_items' => true,
		'refund_payment' => false,
	) );
	if ( is_wp_error( $r ) ) {
		throw new RuntimeException( $r->get_error_message() );
	}
	$orders[] = $r->get_id();
};

try {
	// Separate attributes let this run before or after the other edition checks.
	$suffix = substr( str_replace( '-', '', wp_generate_uuid4() ), 0, 8 );
	$taxonomies = array();
	foreach ( array( 'language', 'format' ) as $kind ) {
		$slug = 'lc-stock-' . $kind . '-' . $suffix;
		$id = wc_create_attribute( array( 'name' => 'Stock ' . $kind, 'slug' => $slug ) );
		if ( is_wp_error( $id ) ) {
			throw new RuntimeException( $id->get_error_message() );
		}
		$attributes[] = (int) $id;
		$taxonomies[ $kind ] = wc_attribute_taxonomy_name( $slug );
		register_taxonomy( $taxonomies[ $kind ], array( 'product' ), array( 'hierarchical' => false ) );
		$wc_product_attributes[ $taxonomies[ $kind ] ] = wc_get_attribute_taxonomies()[ 'id:' . $id ];
	}
	$taxonomy = $taxonomies['language'];
	$format = $taxonomies['format'];
	$default = Plugin::$provider->default_language();
	$others = array_values( array_diff( array( 'de', 'en', 'fr', 'it' ), array( $default ) ) );
	$languages = array_merge( array( $default ), $others );
	foreach ( array( $taxonomy => $languages, $format => array( 'paper', 'bound' ) ) as $tax => $slugs ) {
		foreach ( $slugs as $slug ) {
			$term = wp_insert_term( 'Stock ' . $slug, $tax, array( 'slug' => $slug ) );
			if ( is_wp_error( $term ) ) {
				throw new RuntimeException( $term->get_error_message() );
			}
			if ( $tax === $taxonomy ) {
				update_term_meta( $term['term_id'], Editions::LANGUAGE, $slug );
			}
		}
	}
	update_option( Editions::ATTRIBUTE, $attributes[0] );
	update_option( 'woocommerce_manage_stock', 'yes' );
	$terms = array( $taxonomy => $default );
	$product_attributes = static function ( array $values ): array {
		$list = array();
		foreach ( $values as $tax => $slugs ) {
			$a = new WC_Product_Attribute();
			$a->set_id( wc_attribute_taxonomy_id_by_name( $tax ) );
			$a->set_name( $tax );
			$a->set_options( array_map( static fn( $slug ) => get_term_by( 'slug', $slug, $tax )->term_id, $slugs ) );
			$a->set_visible( true );
			$a->set_variation( true );
			$list[] = $a;
		}
		return $list;
	};

	// The exact properties and saved-state shape of 0.7.0. This fixture must not call convert():
	// a later conversion may write a new marker, but already converted books have none.
	$empty = array(
		'sku' => '', 'global_unique_id' => '', 'regular_price' => '', 'sale_price' => '',
		'date_on_sale_from' => '', 'date_on_sale_to' => '', 'virtual' => false, 'downloadable' => false,
		'download_limit' => -1, 'download_expiry' => -1, 'manage_stock' => false, 'stock_quantity' => null,
		'stock_status' => 'instock', 'backorders' => 'no', 'low_stock_amount' => '',
		'weight' => '', 'length' => '', 'width' => '', 'height' => '', 'shipping_class_id' => 0,
	);
	$backup_for = static function ( WC_Product $p ) use ( $empty, $taxonomy ): array {
		$properties = array();
		foreach ( array_keys( $empty ) as $key ) {
			$value = $p->{ 'get_' . $key }( 'edit' );
			$properties[ $key ] = $value instanceof WC_DateTime ? $value->getTimestamp() : $value;
		}
		return array(
			'complete' => false, 'properties' => $properties,
			'files' => get_post_meta( $p->get_id(), '_downloadable_files', true ),
			'attributes' => get_post_meta( $p->get_id(), '_product_attributes', true ),
			'defaults' => $p->get_default_attributes( 'edit' ),
			'terms' => array( $taxonomy => wp_get_object_terms( $p->get_id(), $taxonomy, array( 'fields' => 'ids' ) ) ),
			'meta' => array(), 'edition' => 0,
		);
	};
	$legacy = static function ( int $id, int $item_id ) use ( $wpdb, $fresh, $empty, $terms, $product_attributes, $backup_for ): int {
		$backup = $backup_for( $fresh( $id ) );
		wp_set_object_terms( $id, 'variable', 'product_type' );
		$fresh( $id );
		$p = new WC_Product_Variable( $id );
		$p->set_props( $empty );
		$p->set_attributes( $product_attributes( array_map( static fn( $slug ) => array( $slug ), $terms ) ) );
		$p->save();
		$v = new WC_Product_Variation();
		$v->set_parent_id( $id );
		$v->set_status( 'publish' );
		$v->set_attributes( $terms );
		$v->set_props( $backup['properties'] );
		$backup['edition'] = $v->save();
		$backup['complete'] = true;
		// A stored fixture bypasses the protection that permits only Conversion to write this meta.
		$wpdb->insert( $wpdb->postmeta, array( 'post_id' => $id, 'meta_key' => Conversion::BACKUP, 'meta_value' => serialize( $backup ) ) );
		$item = new WC_Order_Item_Product( $item_id );
		foreach ( $item->get_meta_data() as $meta ) {
			if ( str_starts_with( $meta->key, '_linguacart_' ) ) {
				$item->delete_meta_data( $meta->key );
			}
		}
		$item->save();
		$fresh( $id );
		WC_Product_Variable::sync( $id );
		wc_delete_product_transients( $id );
		return $v->get_id();
	};

	// WooCommerce 11.4.x uses wc_restock_refunded_items() for refunds and
	// wc_maybe_increase_stock_levels() -> wc_increase_stock_levels() for cancellation.
	foreach ( array( false, true ) as $old ) {
		foreach ( array( 'refund', 'cancel', 'partial refunds then cancel', 'partial refund then restore' ) as $way ) {
			$name = ( $old ? '0.7.0' : 'new conversion' ) . ': ' . $way;
			try {
				$id = $book( 'Stock book ' . $name );
				$o = wc_create_order();
				$orders[] = $o->get_id();
				$item = $o->add_product( $fresh( $id ), 4 );
				$o->set_billing_email( 'stock@example.com' );
				$o->calculate_totals( false );
				$o->set_status( 'completed' );
				$o->save();
				$order = $o->get_id();
				$report( "$name: the simple sale reduces stock by four", $stock( $id ) === array( 'simple', true, 8 ) && $line( $item ) === array( $id, 0, 4, 0 ), array( $stock( $id ), $line( $item ) ) );
				$edition = $old ? $legacy( $id, $item ) : Conversion::convert( $id, $terms );
				$report( "$name: stock moves to the edition and the old line keeps its product", $stock( $edition ) === array( 'variation', true, 8 ) && false === $stock( $id )[1] && $line( $item ) === array( $id, 0, 4, 0 ), array( $stock( $id ), $stock( $edition ), $line( $item ) ) );
				if ( $old ) {
					$markers = array_filter( ( new WC_Order_Item_Product( $item ) )->get_meta_data(), static fn( $meta ) => str_starts_with( $meta->key, '_linguacart_' ) );
					$report( "$name: the old order item has no conversion marker", ! $markers, $markers );
				}
				if ( 'partial refunds then cancel' === $way ) {
					foreach ( array( 1, 2 ) as $returned ) {
						$refund( $order, $item, 1 );
						$report( "$name: partial refund $returned returns one", 8 + $returned === $stock( $edition )[2] && $line( $item ) === array( $id, 0, 4 - $returned, $returned ), array( $stock( $edition ), $line( $item ) ) );
					}
				}
				$remaining = 'partial refund then restore' === $way ? 3 : 0;
				$expected = 12 - $remaining;
				if ( $remaining ) {
					$refund( $order, $item, 1 );
				} elseif ( 'refund' === $way ) {
					$refund( $order, $item, 4 );
				} else {
					wc_get_order( $order )->update_status( 'cancelled' );
				}
				$report( "$name: the edition has exactly $expected units", $stock( $edition ) === array( 'variation', true, $expected ) && $remaining === $line( $item )[2], array( $stock( $edition ), $line( $item ) ) );
				if ( ! $remaining ) {
					// Fresh order objects exercise both WooCommerce guards, after refunds as well as cancellation.
					wc_maybe_increase_stock_levels( $order );
					wc_increase_stock_levels( $order );
					$report( "$name: another restock attempt adds nothing", $expected === $stock( $edition )[2] && 0 === $line( $item )[2], array( $stock( $edition ), $line( $item ) ) );
				}
				Conversion::restore( $id );
				$report( "$name: the simple product keeps the returned stock", $stock( $id ) === array( 'simple', true, $expected ) && ! Conversion::editions( $id ), $stock( $id ) );
				if ( $remaining ) {
					wc_get_order( $order )->update_status( 'cancelled' );
					$report( "$name: cancellation after restore returns only the remaining three", $stock( $id ) === array( 'simple', true, 12 ) && 0 === $line( $item )[2], array( $stock( $id ), $line( $item ) ) );
				}
				wc_increase_stock_levels( $order );
				$report( "$name: restocking again after restore adds nothing", $stock( $id ) === array( 'simple', true, 12 ) && 0 === $line( $item )[2], array( $stock( $id ), $line( $item ) ) );
			} catch ( Throwable $e ) {
				$report( "$name: operations finish", false, get_class( $e ) . ': ' . $e->getMessage() );
			}
		}
		$name = ( $old ? '0.7.0' : 'new conversion' ) . ': stock changes across conversions';
		try {
			$id = $book( $name );
			$o = wc_create_order();
			$orders[] = $o->get_id();
			$item = $o->add_product( $fresh( $id ), 4 );
			$o->calculate_totals( false );
			$o->update_status( 'completed' );
			$order = $o->get_id();
			$edition = $old ? $legacy( $id, $item ) : Conversion::convert( $id, $terms );
			$product = ( new WC_Order_Item_Product( $item ) )->get_product();
			$report( "$name: the old product keeps its identity and routes only its stock", $product->get_id() === $id && $product instanceof WC_Product_Variable && $product->get_stock_managed_by_id() === $edition && ! $product->is_downloadable(), $product->get_id() );
			wc_get_order( $order )->update_status( 'cancelled' );
			$report( "$name: cancellation returns four", 12 === $stock( $edition )[2] && 0 === $line( $item )[2], array( $stock( $edition ), $line( $item ) ) );
			wc_get_order( $order )->update_status( 'processing' );
			wc_maybe_reduce_stock_levels( $order );
			wc_reduce_stock_levels( $order );
			$report( "$name: reopening reduces four exactly once", 8 === $stock( $edition )[2] && 4 === $line( $item )[2], array( $stock( $edition ), $line( $item ) ) );
			foreach ( array( 6, 2 ) as $quantity ) {
				$i = new WC_Order_Item_Product( $item );
				$i->set_quantity( $quantity );
				wc_maybe_adjust_line_item_product_stock( $i );
				$i->save();
				$report( "$name: an admin quantity edit to $quantity adjusts the edition", 12 - $quantity === $stock( $edition )[2] && $quantity === $line( $item )[2], array( $stock( $edition ), $line( $item ) ) );
			}
			Conversion::restore( $id );
			$report( "$name: restore keeps the edited stock", $stock( $id ) === array( 'simple', true, 10 ), $stock( $id ) );

			// A later simple sale has no connection to the first conversion or its deleted edition.
			$o = wc_create_order();
			$orders[] = $o->get_id();
			$later_item = $o->add_product( $fresh( $id ), 3 );
			$o->calculate_totals( false );
			$o->update_status( 'completed' );
			$later_order = $o->get_id();
			$second = Conversion::convert( $id, $terms );
			$report( "$name: the second conversion takes the current simple stock", $second !== $edition && ! get_post( $edition ) && $stock( $second ) === array( 'variation', true, 7 ), $stock( $second ) );
			wc_get_order( $order )->update_status( 'cancelled' );
			$report( "$name: the earlier order now returns two to the current edition", 9 === $stock( $second )[2] && 0 === $line( $item )[2], array( $stock( $second ), $line( $item ) ) );
			$refund( $later_order, $later_item, 1 );
			$report( "$name: the sale after restore refunds to the current edition", 10 === $stock( $second )[2] && $line( $later_item ) === array( $id, 0, 2, 1 ), array( $stock( $second ), $line( $later_item ) ) );
			// The admin removal path adjusts to zero before deleting the item.
			$i = new WC_Order_Item_Product( $later_item );
			wc_maybe_adjust_line_item_product_stock( $i, 0 );
			$i->delete();
			wc_increase_stock_levels( $later_order );
			$report( "$name: admin removal returns only the two still reduced", 12 === $stock( $second )[2], $stock( $second ) );
			Conversion::restore( $id );
			wc_get_order( $order )->update_status( 'processing' );
			$report( "$name: reopening after restore reduces the simple stock", $stock( $id ) === array( 'simple', true, 10 ) && 2 === $line( $item )[2], array( $stock( $id ), $line( $item ) ) );
			$refund( $order, $item, 1 );
			$report( "$name: a refund after restore returns one to the simple product", 11 === $stock( $id )[2] && 1 === $line( $item )[2], array( $stock( $id ), $line( $item ) ) );
			wc_get_order( $order )->update_status( 'cancelled' );
			wc_increase_stock_levels( $order );
			$report( "$name: cancellation after that refund returns only the last one", $stock( $id ) === array( 'simple', true, 12 ) && 0 === $line( $item )[2], array( $stock( $id ), $line( $item ) ) );
		} catch ( Throwable $e ) {
			$report( "$name: operations finish", false, get_class( $e ) . ': ' . $e->getMessage() );
		}
	}

	try {
		$id = $book( 'Failed printed order with backorders' );
		$p = $fresh( $id );
		$p->set_stock_quantity( 1 );
		$p->set_backorders( 'yes' );
		$p->set_low_stock_amount( 7 );
		$p->save();
		$o = wc_create_order();
		$orders[] = $o->get_id();
		$item = $o->add_product( $fresh( $id ), 2 );
		$o->calculate_totals( false );
		$o->set_status( 'failed' );
		$o->set_date_created( time() - 60 * DAY_IN_SECONDS );
		$o->set_date_modified( time() - 40 * DAY_IN_SECONDS );
		$o->save();
		$edition = Conversion::convert( $id, $terms, true );
		$product = ( new WC_Order_Item_Product( $item ) )->get_product();
		$controller = new Automattic\WooCommerce\StoreApi\Utilities\OrderController();
		$error = $controller->get_failed_order_stock_error( $o->get_id() );
		$report( 'failed printed order: Store API accepts two with stock one and edition backorders', null === $error && wc_get_order( $o->get_id() )->needs_payment(), $error );
		$report( 'failed printed order: classic pay-for-order stock checks accept edition backorders', $product->is_in_stock() && $product->backorders_allowed() && $product->has_enough_stock( 2 ), array( $product->get_stock_quantity(), $product->get_backorders() ) );
		$report( 'failed printed order: stock status and low-stock threshold come from the edition', $product->get_stock_status() === $fresh( $edition )->get_stock_status() && 7 === (int) $product->get_low_stock_amount(), array( $product->get_stock_status(), $product->get_low_stock_amount() ) );
		$v = $fresh( $edition );
		$v->set_backorders( 'no' );
		$v->set_stock_quantity( 0 );
		$v->save();
		$product = ( new WC_Order_Item_Product( $item ) )->get_product();
		$report( 'failed printed order: later edition stock status also reaches the old line', ! $product->is_in_stock() && 'outofstock' === $product->get_stock_status() && 'no' === $product->get_backorders(), array( $product->get_stock_status(), $product->get_backorders() ) );
	} catch ( Throwable $e ) {
		$report( 'failed printed order: operations finish', false, get_class( $e ) . ': ' . $e->getMessage() );
	}

	try {
		$id = $book( 'Stock management moved back to the book' );
		$edition = Conversion::convert( $id, $terms );
		$v = $fresh( $edition );
		$v->set_manage_stock( false );
		$v->save();
		$p = $fresh( $id );
		$p->set_manage_stock( true );
		$p->set_stock_quantity( 3 );
		$p->save();
		Conversion::restore( $id );
		$report( 'restore: stock moved to the book stays three instead of reverting to twelve', $stock( $id ) === array( 'simple', true, 3 ), $stock( $id ) );
	} catch ( Throwable $e ) {
		$report( 'restore after stock owner change: operations finish', false, get_class( $e ) . ': ' . $e->getMessage() );
	}

	if ( ${ pendingStock ? 'true' : 'false' } ) {
		// b: WooCommerce reloads by book ID for both the threshold and the warning product.
		$id = $book( 'Deferred edition stock warnings' );
		$o = wc_create_order();
		$orders[] = $o->get_id();
		$item = $o->add_product( $fresh( $id ), 4 );
		$o->calculate_totals( false );
		$o->update_status( 'failed' );
		$edition = Conversion::convert( $id, $terms, true );
		$v = $fresh( $edition ); $v->set_low_stock_amount( 9 ); $v->save();
		$warnings = array();
		$warn = static function ( $p ) use ( &$warnings ): void { $warnings[] = $p->get_id(); };
		add_action( 'woocommerce_low_stock', $warn );
		add_action( 'woocommerce_no_stock', $warn );
		try {
			$o->update_status( 'processing' );
			$report( 'DEFERRED b: the edition threshold triggers an edition low-stock warning', in_array( $edition, $warnings, true ), $warnings );
			$warnings = array();
			$i = new WC_Order_Item_Product( $item ); $i->set_quantity( 12 ); wc_maybe_adjust_line_item_product_stock( $i ); $i->save();
			$report( 'DEFERRED b: the out-of-stock warning identifies the edition', in_array( $edition, $warnings, true ) && ! in_array( $id, $warnings, true ), $warnings );
		} finally {
			remove_action( 'woocommerce_low_stock', $warn );
			remove_action( 'woocommerce_no_stock', $warn );
		}
		// c: a legacy interrupted state has an edition, but has not stored its ID yet.
		$id = $book( 'Deferred interrupted stock return' );
		$o = wc_create_order(); $orders[] = $o->get_id();
		$item = $o->add_product( $fresh( $id ), 4 ); $o->calculate_totals( false ); $o->update_status( 'completed' );
		$edition = Conversion::convert( $id, $terms );
		$backup = get_post_meta( $id, Conversion::BACKUP, true );
		$backup['complete'] = false; $backup['edition'] = 0;
		$wpdb->update( $wpdb->postmeta, array( 'meta_value' => serialize( $backup ) ), array( 'post_id' => $id, 'meta_key' => Conversion::BACKUP ) );
		$fresh( $id );
		$o->update_status( 'cancelled' );
		Conversion::restore( $id );
		$report( 'DEFERRED c: cancellation during an interrupted conversion returns all twelve', $stock( $id ) === array( 'simple', true, 12 ), array( $stock( $id ), $line( $item ) ) );
	}

	try {
		$id = $book( 'Stock of a deleted edition' );
		$edition = Conversion::convert( $id, $terms );
		$v = new WC_Product_Variation();
		$v->set_parent_id( $id );
		$v->set_regular_price( '6' );
		$deleted = $v->save();
		$o = wc_create_order();
		$orders[] = $o->get_id();
		$item = $o->add_product( $fresh( $deleted ), 2 );
		$o->calculate_totals( false );
		$o->save();
		wp_delete_post( $deleted, true );
		$i = new WC_Order_Item_Product( $item );
		$report( 'deleted edition: WooCommerce drops the ID on read but the stored line keeps it', 0 === $i->get_variation_id() && $deleted === (int) wc_get_order_item_meta( $item, '_variation_id', true ), array( $i->get_variation_id(), wc_get_order_item_meta( $item, '_variation_id', true ) ) );
		$product = $i->get_product();
		$report( 'deleted edition: its line is not routed to the converted book stock', $product instanceof WC_Product_Variable && false === $product->get_manage_stock( 'edit' ) && $id === $product->get_stock_managed_by_id(), $product ? $product->get_stock_managed_by_id() : false );
		wc_reduce_stock_levels( new WC_Order( $o->get_id() ) );
		$report( 'deleted edition: reducing its order leaves the first edition stock alone', $stock( $edition ) === array( 'variation', true, 12 ) && 0 === $line( $item )[2], array( $stock( $edition ), $line( $item ) ) );
	} catch ( Throwable $e ) {
		$report( 'deleted edition stock: operations finish', false, get_class( $e ) . ': ' . $e->getMessage() );
	}

	try {
		$p = new WC_Product_Variable();
		$p->set_name( 'Price clearing book' );
		$p->set_attributes( $product_attributes( array( $taxonomy => $languages, $format => array( 'paper', 'bound' ) ) ) );
		$products[] = $p->save();
		$editions = array();
		foreach ( array(
			array( 'source', $default, 'paper', '6', 'no' ),
			array( 'follower', $others[0], 'paper', '', 'yes' ),
			array( 'second follower', $others[1], 'paper', '', 'yes' ),
			array( 'own', $others[2], 'paper', '11', 'no' ),
			array( 'other source', $default, 'bound', '18', 'no' ),
			array( 'other follower', $others[0], 'bound', '', 'yes' ),
		) as list( $key, $language, $binding, $price, $follow ) ) {
			$v = new WC_Product_Variation();
			$v->set_parent_id( $p->get_id() );
			$v->set_attributes( array( $taxonomy => $language, $format => $binding ) );
			$v->set_regular_price( $price );
			$v->update_meta_data( EditionPrices::META, $follow );
			$editions[ $key ] = $v->save();
		}
		$price_of = static function ( string $key ) use ( $fresh, &$editions ): array {
			$v = $fresh( $editions[ $key ] );
			return array( $v->get_regular_price( 'edit' ), $v->get_sale_price( 'edit' ), $v->get_price( 'edit' ), $v->is_purchasable() );
		};
		$report( 'price: both followers start with the source price', $price_of( 'follower' ) === array( '6', '', '6', true ) && $price_of( 'second follower' ) === array( '6', '', '6', true ), array( $price_of( 'follower' ), $price_of( 'second follower' ) ) );
		$v = $fresh( $editions['source'] );
		$v->set_regular_price( '' );
		$v->save();
		$report( 'price: clearing the default-language price makes both followers priceless', $price_of( 'follower' ) === array( '', '', '', false ) && $price_of( 'second follower' ) === array( '', '', '', false ), array( $price_of( 'follower' ), $price_of( 'second follower' ) ) );
		// An editor still holding the old price saves a follower after the source was cleared.
		// This exercises follow() even if pass_on() already cleared every stored follower.
		$v = $fresh( $editions['follower'] );
		$v->set_regular_price( '6' );
		$v->save();
		$report( 'price: saving a stale follower of a priceless source clears its price', $price_of( 'follower' ) === array( '', '', '', false ), $price_of( 'follower' ) );
		$report( 'price: an own price and another format keep their prices', $price_of( 'own' ) === array( '11', '', '11', true ) && $price_of( 'other follower' ) === array( '18', '', '18', true ), array( $price_of( 'own' ), $price_of( 'other follower' ) ) );
	} catch ( Throwable $e ) {
		$report( 'price: operations finish', false, get_class( $e ) . ': ' . $e->getMessage() );
	}

	try {
		$p = new WC_Product_Variable();
		$p->set_name( 'Book without prices yet' );
		$p->set_attributes( $product_attributes( array( $taxonomy => array( $default, $others[0] ) ) ) );
		$products[] = $p->save();
		foreach ( array( $default, $others[0] ) as $language ) {
			$v = new WC_Product_Variation();
			$v->set_parent_id( $p->get_id() );
			$v->set_attributes( array( $taxonomy => $language ) );
			$v->save();
		}
		$v = $fresh( $v->get_id() );
		$report( 'price: saving an edition before any price exists leaves the choice undecided', '' === $v->get_regular_price( 'edit' ) && ! $v->meta_exists( EditionPrices::META ) && EditionPrices::follows( $v ), array( $v->get_regular_price( 'edit' ), $v->get_meta( EditionPrices::META, true, 'edit' ) ) );
		$user = get_current_user_id();
		$post = $_POST;
		try {
			wp_set_current_user( 1 );
			// The editor sets the entered price before this action; the box stays ticked as shown.
			$_POST = array( 'linguacart_price' => array( 0 => 'same' ), 'linguacart_price_shown' => array( 0 => 'same' ) );
			$v->set_regular_price( '14' );
			do_action( 'woocommerce_admin_process_variation_object', $v, 0 );
			$v->save();
		} finally {
			$_POST = $post;
			wp_set_current_user( $user );
		}
		$v = $fresh( $v->get_id() );
		$report( 'price: the first own price entered in the editor is kept with the box still ticked', '14' === $v->get_regular_price( 'edit' ) && '14' === $v->get_price( 'edit' ) && 'no' === $v->get_meta( EditionPrices::META, true, 'edit' ), array( $v->get_regular_price( 'edit' ), $v->get_price( 'edit' ), $v->get_meta( EditionPrices::META, true, 'edit' ) ) );
	} catch ( Throwable $e ) {
		$report( 'price before any price exists: operations finish', false, get_class( $e ) . ': ' . $e->getMessage() );
	}

	$checkout = static function ( WC_Order $order, bool $store ): array {
		try {
			if ( $store ) {
				do_action( 'woocommerce_store_api_checkout_order_processed', $order );
			} else {
				do_action( 'woocommerce_checkout_order_processed', $order->get_id(), array(), $order );
			}
			return array( false, '', 0, '' );
		} catch ( Exception $e ) {
			return array( true, $e instanceof RouteException ? $e->getErrorCode() : get_class( $e ), $e->getCode(), $e->getMessage() );
		}
	};
	$checkout_order = static function ( WC_Product|WC_Order_Item_Product $product ) use ( &$orders ): WC_Order {
		$o = wc_create_order();
		$orders[] = $o->get_id();
		if ( $product instanceof WC_Order_Item_Product ) {
			$o->add_item( $product );
		} else {
			$o->add_product( $product );
		}
		$o->set_billing_email( 'checkout-stock@example.com' );
		$o->calculate_totals( false );
		$o->save();
		$o->get_items();
		return $o;
	};
	foreach ( array( 'download', 'printed', 'deleted edition', 'restored edition' ) as $kind ) {
		foreach ( array( '0', '6' ) as $total ) {
			$name = "checkout: $kind, total $total";
			try {
				$id = $book( $name, $total, 'download' === $kind );
				$edition = str_contains( $kind, 'edition' ) ? Conversion::convert( $id, $terms ) : 0;
				$product = $fresh( $edition ?: $id );
				$o = $checkout_order( $product );
				$report( "$name: fixture has the intended total", (float) $total === (float) $o->get_total(), $o->get_total() );
				foreach ( array( false, true ) as $store ) {
					$before = $checkout( $o, $store );
					$report( "$name: normal " . ( $store ? 'Store API' : 'classic' ) . ' checkout passes', ! $before[0], $before );
				}
				// Prime the old answer, then model another request beginning a conversion or restore.
				// Direct writes deliberately leave the metadata cached in this checkout request.
				Conversion::interrupted( $id );
				if ( 'restored edition' === $kind ) {
					// Checkout builds its line while the edition exists, then saves it after the restore.
					$stale = new WC_Order_Item_Product();
					$stale->set_product( $product );
					$stale->set_subtotal( $total );
					$stale->set_total( $total );
					$o->delete( true );
					Conversion::restore( $id );
					$o = $checkout_order( $stale );
					$o = new WC_Order( $o->get_id() );
					$report( "$name: restore has finished and the old edition is gone", ! get_post( $edition ) && ! get_post_meta( $id, Conversion::BACKUP, true ) && (float) $total === (float) $o->get_total() );
					$items = array_values( $o->get_items() );
					$report( "$name: the reloaded line keeps the deleted edition only in stored metadata", 0 === $items[0]->get_variation_id() && $edition === (int) wc_get_order_item_meta( $items[0]->get_id(), '_variation_id', true ), array( $items[0]->get_variation_id(), wc_get_order_item_meta( $items[0]->get_id(), '_variation_id', true ) ) );
				} elseif ( $edition ) {
					$backup = get_post_meta( $id, Conversion::BACKUP, true );
					$backup['complete'] = false;
					$wpdb->update( $wpdb->postmeta, array( 'meta_value' => serialize( $backup ) ), array( 'post_id' => $id, 'meta_key' => Conversion::BACKUP ) );
					wp_delete_post( $edition, true );
					$items = array_values( $o->get_items() );
					$report( "$name: the previously read edition is now deleted", $product instanceof WC_Product_Variation && false === $items[0]->get_product() );
				} else {
					$wpdb->insert( $wpdb->postmeta, array( 'post_id' => $id, 'meta_key' => Conversion::BACKUP, 'meta_value' => serialize( $backup_for( $product ) ) ) );
				}
				if ( 'restored edition' !== $kind ) {
					$stored = maybe_unserialize( $wpdb->get_var( $wpdb->prepare( "SELECT meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = %s", $id, Conversion::BACKUP ) ) );
					$report( "$name: the other request has stored an incomplete change", is_array( $stored ) && false === $stored['complete'] );
				}
				foreach ( array( false, true ) as $store ) {
					$after = $checkout( $o, $store );
					$ok = $after[0] && strlen( $after[3] ) > 20 && ( ! $store || ( 'linguacart_book_changed' === $after[1] && 409 === $after[2] ) );
					$report( "$name: final " . ( $store ? 'Store API' : 'classic' ) . ' check rejects it', $ok, $after );
				}
				$saved = wc_get_order( $o->get_id() );
				$report( "$name: the order remains unpaid", $saved->has_status( 'pending' ) && null === $saved->get_date_paid(), array( $saved->get_status(), $saved->get_date_paid() ) );
			} catch ( Throwable $e ) {
				$report( "$name: operations finish", false, get_class( $e ) . ': ' . $e->getMessage() );
			}
		}
	}
} catch ( Throwable $e ) {
	$report( 'conversion stock: fixtures are created', false, get_class( $e ) . ': ' . $e->getMessage() );
} finally {
	foreach ( array_reverse( $orders ) as $id ) {
		$order = wc_get_order( $id );
		if ( $order ) {
			$order->delete( true );
		}
	}
	foreach ( array_reverse( $products ) as $id ) {
		foreach ( Conversion::editions( $id ) as $edition ) {
			wp_delete_post( $edition, true );
		}
		wp_delete_post( $id, true );
	}
	foreach ( $options as $key => $value ) {
		if ( null === $value ) {
			delete_option( $key );
		} else {
			update_option( $key, $value );
		}
	}
	foreach ( $attributes as $id ) {
		wc_delete_attribute( $id );
	}
}
echo wp_json_encode( $out );
` ) );
for ( const [ name, ok, detail ] of results ) {
	check( name, ok, JSON.stringify( detail ) );
}
done();
