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
	 *
	 * [--drafts]
	 * : Queue missing translations for review instead of publishing them. Needs --apply to save.
	 */
	public function import( array $files, array $options ): void {
		$apply  = isset( $options['apply'] );
		$drafts = isset( $options['drafts'] );
		try {
			$result = ( new TranslationFile( $this->catalog ) )->import( $files[0], $apply, null, $drafts );
		} catch ( \RuntimeException $error ) {
			\WP_CLI::error( wp_specialchars_decode( $error->getMessage(), ENT_QUOTES ) );
		}
		foreach ( $result['changed'] as $line ) {
			if ( $drafts ) {
				/* translators: %s: row number, text and language */
				\WP_CLI::log( sprintf( $apply ? __( 'Draft saved: row %s', 'linguacart-for-woocommerce' ) : __( 'New draft: row %s', 'linguacart-for-woocommerce' ), $line ) );
			} else {
				\WP_CLI::log( ( $apply ? 'Saved: row ' : 'New or changed: row ' ) . $line );
			}
		}
		foreach ( array_merge( $result['problems'], $result['notes'] ) as $line ) {
			\WP_CLI::warning( $line );
		}
		$summary = $drafts
			/* translators: 1: number of drafts, 2: number of existing translations, 3: number of refused rows or texts */
			? sprintf( $apply ? __( '%1$d drafts saved, %2$d already there, %3$d rows or texts not used.', 'linguacart-for-woocommerce' ) : __( '%1$d new drafts, %2$d already there, %3$d rows or texts not used.', 'linguacart-for-woocommerce' ), count( $result['changed'] ), $result['unchanged'], count( $result['problems'] ) )
			: count( $result['changed'] ) . ( $apply ? ' saved, ' : ' new or changed, ' ) . $result['unchanged'] . ' already there, ' . count( $result['problems'] ) . ' rows not used.';
		if ( $result['problems'] ) {
			\WP_CLI::error( $summary );
		}
		\WP_CLI::success( $summary . ( $apply ? '' : ' Nothing is saved. Repeat with --apply to do it.' ) );
	}
}
