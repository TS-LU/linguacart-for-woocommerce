<?php
/**
 * Runs when the plugin is deleted. Everything stays unless the shop has chosen to delete it under
 * WooCommerce > Settings > Products > Book editions.
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

( static function (): void {
	global $wpdb;
	$sites = is_multisite() ? get_sites(
		array(
			'fields' => 'ids',
			'number' => 0,
		)
	) : array( 0 );
	foreach ( $sites as $site ) {
		if ( $site ) {
			switch_to_blog( $site );
		}
		// Cached product feeds, which are no data of the shop.
		array_map( 'wp_delete_file', (array) glob( trailingslashit( (string) wp_upload_dir( null, false )['basedir'] ) . 'linguacart-feed/*.xml*' ) );
		// The key of an outside service and drafts nobody has approved are not kept either.
		delete_option( 'linguacart_deepl_key' );
		delete_option( 'linguacart_drafts' );
		delete_transient( 'linguacart_deepl_refused' );
		if ( 'yes' === get_option( 'linguacart_delete_data' ) ) {
			$own = $wpdb->esc_like( '_linguacart_' ) . '%';
			// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- all rows at once, the cache is emptied below.
			// Kept: the language of orders, which belongs to the order, and what a book had before a conversion that is not complete.
			$wpdb->query(
				$wpdb->prepare(
					"DELETE FROM {$wpdb->postmeta} WHERE meta_key LIKE %s AND meta_key <> '_linguacart_language' AND NOT ( meta_key = '_linguacart_before_editions' AND meta_value LIKE %s )",
					$own,
					'%' . $wpdb->esc_like( '"complete";b:0;' ) . '%'
				)
			);
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->termmeta} WHERE meta_key LIKE %s", $own ) );
			// The series. Their taxonomy is not registered while the plugin is removed.
			register_taxonomy( 'linguacart_series', array( 'product' ) );
			$all = array(
				'taxonomy'   => 'linguacart_series',
				'hide_empty' => false,
				'fields'     => 'ids',
			);
			foreach ( (array) get_terms( $all ) as $series ) {
				wp_delete_term( (int) $series, 'linguacart_series' );
			}
			if ( ! is_multisite() ) {
				$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->usermeta} WHERE meta_key LIKE %s", $own ) );
			}
			$options = $wpdb->get_col( $wpdb->prepare( "SELECT option_name FROM {$wpdb->options} WHERE option_name LIKE %s", $wpdb->esc_like( 'linguacart_' ) . '%' ) );
			// phpcs:enable
			array_map( 'delete_option', $options );
			wp_cache_flush();
		}
		if ( $site ) {
			restore_current_blog();
		}
	}
} )();
