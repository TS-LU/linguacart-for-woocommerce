<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Sets up book editions and converts existing products. */
final class Cli {
	public function __construct( private LanguageProvider $provider ) {}

	/**
	 * Creates the attributes "Book language" and "Format" and chooses the first one for editions.
	 */
	public function setup(): void {
		try {
			( new EditionSetup( $this->provider ) )->run();
		} catch ( \RuntimeException $error ) {
			\WP_CLI::error( $error->getMessage() );
		}
		\WP_CLI::success( 'Attribute with the book language: ' . Editions::taxonomy() );
	}

	/**
	 * Turns simple products into variable ones with a first edition. Only shows what it would do
	 * unless --apply is given. A conversion that was interrupted starts again.
	 *
	 * The book disappears from carts it is in: those hold the product, not an edition.
	 *
	 * ## OPTIONS
	 *
	 * <id>...
	 * : Product IDs.
	 *
	 * --language=<language>
	 * : Language of the existing book, for example de.
	 *
	 * [--attributes=<attributes>]
	 * : Further attributes of the edition, for example pa_format=e-book,pa_binding=paperback.
	 *
	 * [--old-orders]
	 * : Also convert books with a file that are in failed or cancelled orders older than 30 days.
	 * Customers cannot pay these orders afterwards.
	 *
	 * [--apply]
	 * : Change the products. Make a backup of the database first.
	 */
	public function convert( array $ids, array $options ): void {
		$attributes = array();
		$taxonomy   = Editions::taxonomy();
		$terms      = '' === $taxonomy ? array() : get_terms(
			array(
				'taxonomy'   => $taxonomy,
				'hide_empty' => false,
				'meta_key'   => Editions::LANGUAGE, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key -- a few values, on the command line.
				'meta_value' => $options['language'], // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value -- as above.
			)
		);
		if ( ! is_array( $terms ) || ! $terms ) {
			\WP_CLI::error( "No value of the book language stands for \"{$options['language']}\"." );
		}
		$attributes[ $taxonomy ] = $terms[0]->slug;
		foreach ( array_filter( explode( ',', (string) ( $options['attributes'] ?? '' ) ) ) as $pair ) {
			list( $name, $value )       = array_pad( explode( '=', $pair, 2 ), 2, '' );
			$attributes[ trim( $name ) ] = trim( $value );
		}
		$old_orders = isset( $options['old-orders'] );
		\WP_CLI::log( 'Note: converted books disappear from carts they are in. Choose a quiet time.' );
		$this->each(
			$ids,
			isset( $options['apply'] ),
			static fn( int $id ): string => Conversion::obstacle( $id, $attributes, $old_orders ),
			static function ( int $id ) use ( $attributes ): string {
				$orders = Conversion::orders( $id );
				$old    = Conversion::old_orders( $id );
				return ( Conversion::interrupted( $id ) ? 'was interrupted, starts again from what was saved: ' : '' ) . 'becomes variable, first edition ' . wp_json_encode( $attributes ) . ( $orders ? ", $orders order lines keep pointing to the product itself" : '' ) . ( $old ? ', these old orders cannot be paid any more: ' . implode( ', ', $old ) : '' );
			},
			static fn( int $id ): string => 'converted, edition ' . Conversion::convert( $id, $attributes, $old_orders )
		);
	}

	/**
	 * Turns converted products back into simple ones and deletes all their editions. Only shows
	 * what it would do unless --apply is given.
	 *
	 * ## OPTIONS
	 *
	 * <id>...
	 * : Product IDs.
	 *
	 * [--apply]
	 * : Change the products.
	 */
	public function restore( array $ids, array $options ): void {
		$this->each(
			$ids,
			isset( $options['apply'] ),
			array( Conversion::class, 'restore_obstacle' ),
			static fn( int $id ): string => 'becomes simple again, deletes the editions ' . implode( ', ', Conversion::editions( $id ) ),
			static function ( int $id ): string {
				Conversion::restore( $id );
				return 'simple again';
			}
		);
	}

	/**
	 * @param string[]             $ids
	 * @param callable(int):string $obstacle
	 * @param callable(int):string $plan
	 * @param callable(int):string $action
	 */
	private function each( array $ids, bool $apply, callable $obstacle, callable $plan, callable $action ): void {
		$failed = 0;
		foreach ( array_map( 'absint', $ids ) as $id ) {
			$reason = $obstacle( $id );
			if ( '' === $reason ) {
				try {
					\WP_CLI::log( "$id: " . ( $apply ? $action( $id ) : $plan( $id ) ) );
					continue;
				} catch ( \Throwable $error ) {
					$reason = $error->getMessage();
				}
			}
			++$failed;
			\WP_CLI::warning( "$id: $reason" );
		}
		if ( $failed ) {
			\WP_CLI::error( "$failed of " . count( $ids ) . ' products not changed as asked, see above.' );
		}
		\WP_CLI::success( $apply ? 'Done.' : 'Nothing changed. Repeat with --apply to do it.' );
	}
}
