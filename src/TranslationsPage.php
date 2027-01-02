<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** Products > Translations: which texts lack a translation, export and import. */
final class TranslationsPage {
	private const SLUG   = 'linguacart-translations';
	private const EXPORT = 'linguacart_export';
	private const IMPORT = 'linguacart_import';
	private const RESULT = 'linguacart_import_result_';

	/** Entries on the page. The export has all of them. */
	private const LIMIT = 200;

	public function __construct( private Catalog $catalog ) {}

	public function register(): void {
		add_action( 'admin_menu', array( $this, 'menu' ), 60 );
		add_action( 'admin_post_' . self::EXPORT, array( $this, 'export' ) );
		add_action( 'admin_post_' . self::IMPORT, array( $this, 'import' ) );
	}

	public function menu(): void {
		add_submenu_page( 'edit.php?post_type=product', _x( 'Translations', 'translation pages', 'linguacart-for-woocommerce' ), _x( 'Translations', 'translation pages', 'linguacart-for-woocommerce' ), 'manage_woocommerce', self::SLUG, array( $this, 'render' ) );
	}

	public function export(): void {
		$this->authorize( self::EXPORT );
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- checked in authorize().
		$missing   = isset( $_POST['missing'] );
		$separator = isset( $_POST['separator'] ) && 'semicolon' === $_POST['separator'] ? ';' : ',';
		// phpcs:enable
		wc_set_time_limit( 0 );
		nocache_headers();
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename="linguacart-' . ( $missing ? 'missing' : 'translations' ) . '-' . wp_date( 'Y-m-d' ) . '.csv"' );
		( new TranslationFile( $this->catalog ) )->export( fopen( 'php://output', 'w' ), $missing, $separator ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_fopen -- the answer itself.
		exit;
	}

	public function import(): void {
		$this->authorize( self::IMPORT );
		// phpcs:disable WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput -- nonce checked in authorize(). The path comes from PHP, every text is cleaned while it is read.
		$file   = isset( $_FILES['file']['tmp_name'], $_FILES['file']['error'] ) && UPLOAD_ERR_OK === $_FILES['file']['error'] ? (string) $_FILES['file']['tmp_name'] : '';
		$apply  = isset( $_POST['apply'] );
		$drafts = isset( $_POST['drafts'] );
		// phpcs:enable
		wc_set_time_limit( 0 );
		try {
			if ( '' === $file || ! is_uploaded_file( $file ) ) {
				throw new \RuntimeException( esc_html__( 'No file has arrived. It may be larger than this server accepts.', 'linguacart-for-woocommerce' ) );
			}
			$result = ( new TranslationFile( $this->catalog ) )->import( $file, $apply, array( $this->catalog, 'may_edit' ), $drafts );
		} catch ( \RuntimeException $error ) {
			$result = array( 'error' => $error->getMessage() );
		}
		// A file with thousands of rows must not fill the database with messages.
		foreach ( array( 'problems', 'notes', 'changed' ) as $list ) {
			$result[ "count_$list" ] = count( $result[ $list ] ?? array() );
			$result[ $list ]         = array_slice( $result[ $list ] ?? array(), 0, self::LIMIT );
		}
		set_transient(
			self::RESULT . get_current_user_id(),
			$result + array(
				'applied' => $apply,
				'drafts'  => $drafts,
			),
			10 * MINUTE_IN_SECONDS
		);
		wp_safe_redirect( admin_url( 'edit.php?post_type=product&page=' . self::SLUG ) );
		exit;
	}

	public function render(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		echo '<div class="wrap"><h1>' . esc_html_x( 'Translations', 'translation pages', 'linguacart-for-woocommerce' ) . '</h1>';
		$this->print_result();

		echo '<h2>' . esc_html__( 'Export', 'linguacart-for-woocommerce' ) . '</h2>';
		echo '<p>' . esc_html__( 'One CSV file with a row per text and a column per language: products, editions, image texts, categories, tags, brands, attributes and shop texts.', 'linguacart-for-woocommerce' ) . '</p>';
		$this->open_form( self::EXPORT );
		echo '<p><label><input type="checkbox" name="missing" value="1" /> ' . esc_html__( 'Only texts that lack a translation', 'linguacart-for-woocommerce' ) . '</label></p>';
		echo '<p><label>' . esc_html__( 'Separator', 'linguacart-for-woocommerce' ) . ' <select name="separator"><option value="comma">' . esc_html__( 'Comma', 'linguacart-for-woocommerce' ) . '</option><option value="semicolon">' . esc_html__( 'Semicolon (Excel in German, French or Italian)', 'linguacart-for-woocommerce' ) . '</option></select></label></p>';
		submit_button( __( 'Download the file', 'linguacart-for-woocommerce' ), 'secondary', 'linguacart-export' );
		echo '</form>';

		echo '<h2>' . esc_html__( 'Import', 'linguacart-for-woocommerce' ) . '</h2>';
		echo '<p>' . esc_html__( 'Only the language columns are read. Originals are never changed, and an empty cell leaves a translation as it is. The file has to come from this shop or a copy of it.', 'linguacart-for-woocommerce' ) . '</p>';
		$this->open_form( self::IMPORT );
		echo '<p><input type="file" name="file" accept=".csv,text/csv" required aria-label="' . esc_attr__( 'CSV file', 'linguacart-for-woocommerce' ) . '" /></p>';
		echo '<p><label><input type="checkbox" name="apply" value="1" /> ' . esc_html__( 'Save the translations. Without this the file is only checked.', 'linguacart-for-woocommerce' ) . '</label></p>';
		echo '<p><label><input type="checkbox" name="drafts" value="1" /> ' . esc_html__( 'Import as drafts for review. Existing translations and waiting drafts are kept.', 'linguacart-for-woocommerce' ) . '</label> '
			. '<a href="' . esc_url( admin_url( 'edit.php?post_type=product&page=linguacart-drafts' ) ) . '">' . esc_html__( 'Translation drafts', 'linguacart-for-woocommerce' ) . '</a></p>';
		submit_button( __( 'Read the file', 'linguacart-for-woocommerce' ), 'secondary', 'linguacart-import' );
		echo '</form>';

		$this->print_missing();
		echo '</div>';
	}

	private function print_missing(): void {
		$names = $this->catalog->targets();
		$rows  = array();
		$more  = false;
		foreach ( $this->catalog->entries( true ) as $entry ) {
			if ( count( $rows ) >= self::LIMIT ) {
				$more = true;
				break;
			}
			$rows[] = $entry;
		}
		echo '<h2>' . esc_html__( 'Missing translations', 'linguacart-for-woocommerce' ) . '</h2>';
		if ( ! $rows ) {
			echo '<p id="linguacart-none-missing">' . esc_html__( 'Every text has a translation in every language.', 'linguacart-for-woocommerce' ) . '</p>';
			return;
		}
		echo '<p>' . esc_html__( 'Customers see the default language there.', 'linguacart-for-woocommerce' );
		if ( $more ) {
			/* translators: %d: number of texts */
			echo ' ' . esc_html( sprintf( __( 'The first %d texts are listed, the export has all of them.', 'linguacart-for-woocommerce' ), self::LIMIT ) );
		}
		echo '</p><table class="widefat striped" id="linguacart-missing-texts"><thead><tr><th>' . esc_html__( 'Where', 'linguacart-for-woocommerce' ) . '</th><th>' . esc_html__( 'Field', 'linguacart-for-woocommerce' ) . '</th><th>' . esc_html__( 'Original', 'linguacart-for-woocommerce' ) . '</th><th>' . esc_html_x( 'Missing', 'translation pages', 'linguacart-for-woocommerce' ) . '</th></tr></thead><tbody>';
		foreach ( $rows as $entry ) {
			$link = $this->link( $entry );
			echo '<tr><td>' . ( '' === $link ? esc_html( $entry['reference'] ) : '<a href="' . esc_url( $link ) . '">' . esc_html( '' === $entry['reference'] ? '#' . $entry['id'] : $entry['reference'] ) . '</a>' )
				. '</td><td><code>' . esc_html( $entry['field'] ) . '</code></td><td>' . esc_html( wp_trim_words( $entry['original'], 12 ) ) . '</td><td>'
				. esc_html( implode( ', ', array_intersect_key( $names, array_flip( $this->catalog->missing( $entry ) ) ) ) ) . '</td></tr>';
		}
		echo '</tbody></table>';
	}

	/** Where the text is edited. */
	private function link( array $entry ): string {
		return match ( $entry['type'] ) {
			'product', 'image' => (string) get_edit_post_link( $entry['id'], 'raw' ),
			'variation'        => (string) get_edit_post_link( (int) wp_get_post_parent_id( $entry['id'] ), 'raw' ),
			'term'             => (string) get_edit_term_link( $entry['id'], '', 'product' ),
			'attribute'        => admin_url( 'edit.php?post_type=product&page=product_attributes&edit=' . $entry['id'] ),
			default            => admin_url( 'admin.php?page=linguacart-texts' ),
		};
	}

	private function print_result(): void {
		$key    = self::RESULT . get_current_user_id();
		$result = get_transient( $key );
		if ( ! is_array( $result ) ) {
			return;
		}
		delete_transient( $key );
		if ( isset( $result['error'] ) ) {
			// Escaped where it was thrown.
			echo '<div class="notice notice-error" id="linguacart-import-result"><p>' . wp_kses_post( $result['error'] ) . '</p></div>';
			return;
		}
		echo '<div class="notice notice-' . ( $result['count_problems'] ? 'warning' : 'success' ) . '" id="linguacart-import-result"><p>';
		if ( ! empty( $result['drafts'] ) ) {
			$summary = $result['applied']
				/* translators: 1: number of drafts, 2: number of existing translations, 3: number of refused rows or texts */
				? __( 'Drafts saved: %1$d. Translations kept: %2$d. Rows or texts not used: %3$d.', 'linguacart-for-woocommerce' )
				/* translators: 1: number of drafts, 2: number of existing translations, 3: number of refused rows or texts */
				: __( 'Checked, nothing is saved yet. New drafts: %1$d. Translations kept: %2$d. Rows or texts that cannot be used: %3$d.', 'linguacart-for-woocommerce' );
		} else {
			$summary = $result['applied']
				/* translators: 1: number of new or changed translations, 2: number of equal ones, 3: number of rows */
				? __( 'Saved: %1$d. Already there: %2$d. Rows not used: %3$d.', 'linguacart-for-woocommerce' )
				/* translators: 1: number of new or changed translations, 2: number of equal ones, 3: number of rows */
				: __( 'Checked, nothing is saved yet. New or changed: %1$d. Already there: %2$d. Rows that cannot be used: %3$d.', 'linguacart-for-woocommerce' );
		}
		echo esc_html( sprintf( $summary, $result['count_changed'], $result['unchanged'], $result['count_problems'] ) ) . '</p>';
		if ( $result['count_problems'] > self::LIMIT || $result['count_notes'] > self::LIMIT || ( ! $result['applied'] && $result['count_changed'] > self::LIMIT ) ) {
			/* translators: %d: maximum messages of each kind displayed */
			echo '<p>' . esc_html( sprintf( __( 'Only the first %d messages of each kind are shown. Use the command line for the complete report.', 'linguacart-for-woocommerce' ), self::LIMIT ) ) . '</p>';
		}
		$lines = array_merge( $result['problems'], $result['notes'] );
		if ( $lines ) {
			echo '<ul class="ul-disc"><li>' . implode( '</li><li>', array_map( 'esc_html', $lines ) ) . '</li></ul>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- every line is escaped.
		}
		if ( ! $result['applied'] && $result['changed'] ) {
			echo '<details><summary>' . ( ! empty( $result['drafts'] ) ? esc_html__( 'New drafts', 'linguacart-for-woocommerce' ) : esc_html__( 'New or changed', 'linguacart-for-woocommerce' ) ) . '</summary><ul class="ul-disc"><li>' . implode( '</li><li>', array_map( 'esc_html', $result['changed'] ) ) . '</li></ul></details>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- as above.
		}
		echo '</div>';
	}

	private function open_form( string $action ): void {
		echo '<form method="post" enctype="multipart/form-data" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="' . esc_attr( $action ) . '" />';
		wp_nonce_field( $action );
	}

	private function authorize( string $action ): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html_x( 'You are not allowed to do this.', 'translation pages', 'linguacart-for-woocommerce' ), 403 );
		}
		check_admin_referer( $action );
	}
}
