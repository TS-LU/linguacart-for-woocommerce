<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Exports and imports all translations as one CSV file. */
final class TranslationsCli {
	public function __construct( private Catalog $catalog ) {}

	/**
	 * Writes all translations to a CSV file, a row per text and a column per language.
	 *
	 * ## OPTIONS
	 *
	 * [<file>]
	 * : File to write. Without it the rows are printed.
	 *
	 * [--missing]
	 * : Only texts that lack a translation.
	 *
	 * [--separator=<separator>]
	 * : "comma" or "semicolon".
	 * ---
	 * default: comma
	 * options:
	 *   - comma
	 *   - semicolon
	 * ---
	 */
	public function export( array $files, array $options ): void {
		$stream = @fopen( $files[0] ?? 'php://stdout', 'w' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors.Discouraged, WordPress.WP.AlternativeFunctions.file_system_operations_fopen -- on the command line, answered below.
		if ( ! $stream ) {
			\WP_CLI::error( "Cannot write {$files[0]}." );
		}
		$rows = ( new TranslationFile( $this->catalog ) )->export( $stream, isset( $options['missing'] ), 'semicolon' === ( $options['separator'] ?? '' ) ? ';' : ',' );
		if ( isset( $files[0] ) ) {
			\WP_CLI::success( "$rows texts written." );
		}
	}

	/**
	 * Reads translations from a CSV file made by "export" in this shop or a copy of it. Only shows
	 * what it would do unless --apply is given. Originals are never changed, empty cells are skipped.
	 *
	 * ## OPTIONS
	 *
	 * <file>
	 * : The file.
	 *
	 * [--apply]
	 * : Save the translations.
	 */
	public function import( array $files, array $options ): void {
		$apply = isset( $options['apply'] );
		try {
			$result = ( new TranslationFile( $this->catalog ) )->import( $files[0], $apply );
		} catch ( \RuntimeException $error ) {
			\WP_CLI::error( wp_specialchars_decode( $error->getMessage(), ENT_QUOTES ) );
		}
		foreach ( $result['changed'] as $line ) {
			\WP_CLI::log( ( $apply ? 'Saved: row ' : 'New or changed: row ' ) . $line );
		}
		foreach ( array_merge( $result['problems'], $result['notes'] ) as $line ) {
			\WP_CLI::warning( $line );
		}
		$summary = count( $result['changed'] ) . ( $apply ? ' saved, ' : ' new or changed, ' ) . $result['unchanged'] . ' already there, ' . count( $result['problems'] ) . ' rows not used.';
		if ( $result['problems'] ) {
			\WP_CLI::error( $summary );
		}
		\WP_CLI::success( $summary . ( $apply ? '' : ' Nothing is saved. Repeat with --apply to do it.' ) );
	}
}
