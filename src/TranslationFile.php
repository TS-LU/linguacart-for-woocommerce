<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * All translations as one CSV file: a row per text, a column per language. An import changes
 * translations only, never an original, and an empty cell changes nothing.
 */
final class TranslationFile {
	private const COLUMNS    = array( 'type', 'id', 'field', 'reference', 'original' );
	/** Before the language, because "id" is one too. */
	private const LANGUAGE = 'text_';
	/** The last column, the same in each row. Where it is missing, cells have moved or the row is cut off. */
	private const END        = 'end';
	private const SEPARATORS = array( ',', ';', "\t" );

	public function __construct( private Catalog $catalog ) {}

	/** @param resource $stream */
	public function export( $stream, bool $missing = false, string $separator = ',' ): int {
		$languages = array_keys( $this->catalog->targets() );
		$rows      = 0;
		// Spreadsheets take a file without this mark for one in an old encoding.
		fwrite( $stream, "\xEF\xBB\xBF" ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fwrite -- a stream, not a file.
		self::write( $stream, array_merge( self::COLUMNS, array_map( static fn( $language ): string => self::LANGUAGE . $language, $languages ), array( self::END ) ), $separator );
		foreach ( $this->catalog->entries( $missing ) as $entry ) {
			$row = array_merge( array( $entry['type'], (string) $entry['id'], $entry['field'], $entry['reference'], $entry['original'] ), array_values( $entry['translations'] ), array( self::END ) );
			self::write( $stream, array_map( array( self::class, 'escape' ), $row ), $separator );
			++$rows;
		}
		return $rows;
	}

	/**
	 * Reads the whole file before the first change, so a broken file changes nothing.
	 *
	 * @param callable(array):bool|null $may Whether an entry may be changed.
	 * @return array{changed: string[], unchanged: int, problems: string[], notes: string[]}
	 * @throws \RuntimeException Where the file cannot be used at all.
	 */
	public function import( string $path, bool $apply, ?callable $may = null, bool $drafts = false ): array {
		$result  = array(
			'changed'   => array(),
			'unchanged' => 0,
			'problems'  => array(),
			'notes'     => array(),
		);
		$changes = array();
		$rows    = $this->rows( $path );
		$targets = $this->catalog->targets();
		foreach ( array_diff( array_keys( $rows[0]['cells'] ?? array() ), self::COLUMNS, array_map( static fn( $language ): string => self::LANGUAGE . $language, array_keys( $targets ) ), array( self::END ) ) as $column ) {
			/* translators: %s: column name */
			$result['notes'][] = sprintf( __( 'Column "%s" is ignored, it is not a language to translate into.', 'linguacart-for-woocommerce' ), $column );
		}
		$text   = static fn( array $cells ): string => wp_json_encode( array( $cells['type'], $cells['id'], $cells['field'], $cells['reference'] ) );
		$counts = array_count_values( array_map( static fn( array $row ): string => $text( $row['cells'] ), $rows ) );
		foreach ( $rows as $row ) {
			$cells = $row['cells'];
			$where = $row['number'] . ' (' . $cells['type'] . ' ' . $cells['id'] . ', ' . $cells['field'] . ')';
			$entry = ctype_digit( $cells['id'] ) ? $this->catalog->find( $cells['type'], (int) $cells['id'], $cells['field'] ) : null;
			if ( ! $entry ) {
				/* translators: %s: row number and content */
				$result['problems'][] = sprintf( __( 'Row %s: there is no such text in this shop.', 'linguacart-for-woocommerce' ), $where );
				continue;
			}
			if ( $entry['reference'] !== $cells['reference'] ) {
				/* translators: 1: row number and content, 2: name in the file, 3: name in the shop */
				$result['problems'][] = sprintf( __( 'Row %1$s: the file means "%2$s", but in this shop this is "%3$s".', 'linguacart-for-woocommerce' ), $where, $cells['reference'], $entry['reference'] );
				continue;
			}
			if ( $may && ! $may( $entry ) ) {
				/* translators: %s: row number and content */
				$result['problems'][] = sprintf( __( 'Row %s: you are not allowed to change this.', 'linguacart-for-woocommerce' ), $where );
				continue;
			}
			if ( $counts[ $text( $cells ) ] > 1 ) {
				/* translators: %s: row number and content */
				$result['problems'][] = sprintf( __( 'Row %s: this text is in the file more than once, none of these rows is used.', 'linguacart-for-woocommerce' ), $where );
				continue;
			}
			$found = count( $changes );
			foreach ( array_keys( $targets ) as $language ) {
				if ( '' === trim( $cells[ self::LANGUAGE . $language ] ?? '' ) ) {
					continue;
				}
				if ( $drafts && '' !== $entry['translations'][ $language ] ) {
					++$result['unchanged'];
					/* translators: %s: row number, text and language */
					$result['notes'][] = sprintf( __( 'Row %s: a translation already exists and is kept. No draft is made.', 'linguacart-for-woocommerce' ), "$where: $language" );
					continue;
				}
				$value = Translations::clean( $cells[ self::LANGUAGE . $language ], $entry['kind'] );
				if ( '' === $value ) {
					/* translators: 1: row number and content, 2: language */
					$result['problems'][] = sprintf( __( 'Row %1$s: nothing is left of the text in "%2$s" without the markup that is not allowed.', 'linguacart-for-woocommerce' ), $where, $language );
				} elseif ( $drafts && ( ! isset( $cells['original'] ) || self::words( $cells['original'] ) !== self::words( $entry['original'] ) ) ) {
					/* translators: %s: row number, text and language */
					$result['problems'][] = sprintf( __( 'Row %s: the original is missing or has changed. Export it again before importing a draft.', 'linguacart-for-woocommerce' ), "$where: $language" );
				} elseif ( self::lines( $value ) === self::lines( $entry['translations'][ $language ] ) ) {
					++$result['unchanged'];
				} else {
					$changes[] = array( $entry, $language, $value, "$where: $language" );
				}
			}
			if ( count( $changes ) > $found && isset( $cells['original'] ) && self::words( $cells['original'] ) !== self::words( $entry['original'] ) ) {
				/* translators: %s: row number and content */
				$result['notes'][] = sprintf( __( 'Row %s: the original has changed since the file was made. Please check the translation.', 'linguacart-for-woocommerce' ), $where );
			}
		}
		if ( $drafts ) {
			$queued             = DraftsPage::import( $changes, $apply );
			$result['changed']  = $queued['changed'];
			$result['problems'] = array_merge( $result['problems'], $queued['problems'] );
			return $result;
		}
		foreach ( $changes as list( $entry, $language, $value, $label ) ) {
			if ( $apply ) {
				$this->catalog->save( $entry, $language, $value );
			}
			$result['changed'][] = $label;
		}
		return $result;
	}

	/** Every cell in quotes, so that a separator in a text never ends it. */
	private static function write( $stream, array $cells, string $separator ): void {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fwrite -- a stream, not a file.
		fwrite( $stream, implode( $separator, array_map( static fn( string $cell ): string => '"' . str_replace( '"', '""', $cell ) . '"', $cells ) ) . "\n" );
	}

	/**
	 * Keeps a spreadsheet from running a text as a formula. WooCommerce puts an apostrophe before the
	 * first character. Here also after separators and line ends, where a cell begins if the file is
	 * opened with another separator.
	 */
	public static function escape( string $value ): string {
		return (string) preg_replace( "/((?:^|(?<=[;,\\t\\r\\n]))[ \"]*'*)(?=[=+\\-@])|(^'*)(?=[\\t\\r])/D", "$1$2'", $value );
	}

	/** Takes off exactly what escape() has put in. */
	public static function unescape( string $value ): string {
		return (string) preg_replace( "/((?:^|(?<=[;,\\t\\r\\n]))[ \"]*'*)'(?=[=+\\-@])|(^'*)'(?=[\\t\\r])/D", '$1$2', $value );
	}

	/** @return array<int, array{number: int, cells: array<string, string>}> */
	private function rows( string $path ): array {
		$content = is_readable( $path ) && is_file( $path ) ? (string) file_get_contents( $path ) : ''; // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- a local file.
		if ( str_starts_with( $content, "\xEF\xBB\xBF" ) ) {
			$content = substr( $content, 3 );
		}
		if ( '' === trim( $content ) ) {
			throw new \RuntimeException( esc_html__( 'The file is empty or cannot be read.', 'linguacart-for-woocommerce' ) );
		}
		if ( ! preg_match( '//u', $content ) || str_contains( $content, "\0" ) ) {
			throw new \RuntimeException( esc_html__( 'The file is not in UTF-8. Save it as "CSV UTF-8".', 'linguacart-for-woocommerce' ) );
		}
		$first     = (string) strtok( $content, "\r\n" );
		$counts    = array_map( static fn( string $separator ): int => substr_count( $first, $separator ), self::SEPARATORS );
		$separator = self::SEPARATORS[ (int) array_search( max( $counts ), $counts, true ) ];
		$records   = self::records( $content, $separator );
		$header    = array_map( 'trim', array_shift( $records ) );
		// Some spreadsheets add empty columns.
		while ( '' === end( $header ) ) {
			array_pop( $header );
		}
		$needed    = array( 'type', 'id', 'field', 'reference', self::END );
		if ( array_diff( $needed, $header ) || count( $header ) !== count( array_unique( $header ) ) ) {
			/* translators: %s: column names */
			throw new \RuntimeException( esc_html( sprintf( __( 'This is not a file with translations. Each of these columns is needed once: %s.', 'linguacart-for-woocommerce' ), implode( ', ', $needed ) ) ) );
		}
		$rows  = array();
		$width = count( $header );
		foreach ( $records as $index => $cells ) {
			if ( '' === trim( implode( '', $cells ) ) ) {
				continue;
			}
			// Empty cells behind the last column do no harm. Everything else is a cell that has moved.
			$cells = count( $cells ) > $width && '' === trim( implode( '', array_slice( $cells, $width ) ) ) ? array_slice( $cells, 0, $width ) : $cells;
			$named = count( $cells ) === $width ? array_combine( $header, $cells ) : array();
			if ( self::END !== trim( $named[ self::END ] ?? '' ) ) {
				self::damaged( $index + 2 );
			}
			$rows[] = array(
				'number' => $index + 2,
				'cells'  => array_map( array( self::class, 'unescape' ), $named ),
			);
		}
		return $rows;
	}

	/**
	 * Splits a file into rows and cells. Stricter than fgetcsv(), which takes the rest of the file for
	 * one text where a quotation mark is missing.
	 *
	 * @return array<int, string[]>
	 */
	private static function records( string $content, string $separator ): array {
		$cell    = '/\G(?:"([^"]*+(?:""[^"]*+)*+)"|([^"\r\n' . $separator . ']*+))(' . $separator . '|\r\n|\n|\r|\z)/';
		$records = array( array() );
		$offset  = 0;
		$length  = strlen( $content );
		do {
			if ( 1 !== preg_match( $cell, $content, $found, 0, $offset ) ) {
				self::damaged( count( $records ) );
			}
			$records[ count( $records ) - 1 ][] = '' === $found[1] ? $found[2] : str_replace( '""', '"', $found[1] );
			$offset += strlen( $found[0] );
			if ( $separator !== $found[3] && $offset < $length ) {
				$records[] = array();
			}
		} while ( $offset < $length || $separator === $found[3] );
		return $records;
	}

	private static function damaged( int $row ): never {
		/* translators: %d: number of the row in the file */
		throw new \RuntimeException( esc_html( sprintf( __( 'The file is damaged at row %d: a quotation mark is missing, cells have moved, or the end is cut off. Nothing was changed. Please export it again or correct this row.', 'linguacart-for-woocommerce' ), $row ) ) );
	}

	/** Spreadsheets change the line ends. */
	private static function lines( string $value ): string {
		return str_replace( array( "\r\n", "\r" ), "\n", $value );
	}

	private static function words( string $value ): string {
		return trim( (string) preg_replace( '/\s+/u', ' ', $value ) );
	}
}
