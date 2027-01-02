<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * Products > Translation drafts: missing texts come from CSV, or from DeepL with the key of the shop. A
 * draft waits in an option of its own, which the shop never reads, until somebody approves it. An
 * approval fills an empty translation only.
 */
final class DraftsPage {
	public const OPTION = 'linguacart_drafts';

	private const SLUG     = 'linguacart-drafts';
	private const KEY_FORM = 'linguacart_deepl_key';
	private const MAKE     = 'linguacart_make_drafts';
	private const REVIEW   = 'linguacart_review_drafts';
	private const RESULT   = 'linguacart_drafts_result_';
	/** Languages DeepL has refused, left out for a day so that they take no places in the runs. */
	private const REFUSED = 'linguacart_deepl_refused';

	/** Drafts per run, so that a request ends in time. */
	private const RUN = 50;
	/** Bound the option that holds waiting texts. Imports refuse and name the excess. */
	private const WAITING = 200;
	/** CSV imports must not grow the single queue option beyond a workable size. */
	private const IMPORT_BYTES = MB_IN_BYTES;
	/** Bytes of text per request. DeepL takes 128 KiB, with everything around the texts. */
	private const REQUEST = 60000;

	/** @var string[] Names of the texts next() has left out as too long for one request. */
	private array $too_long = array();

	public function __construct( private Catalog $catalog, private LanguageProvider $provider ) {}

	public function register(): void {
		add_action( 'admin_menu', array( $this, 'menu' ), 61 );
		add_action( 'admin_post_' . self::KEY_FORM, array( $this, 'save_key' ) );
		add_action( 'admin_post_' . self::MAKE, array( $this, 'make' ) );
		add_action( 'admin_post_' . self::REVIEW, array( $this, 'review' ) );
	}

	public function menu(): void {
		add_submenu_page( 'edit.php?post_type=product', __( 'Translation drafts', 'linguacart-for-woocommerce' ), __( 'Translation drafts', 'linguacart-for-woocommerce' ), 'manage_woocommerce', self::SLUG, array( $this, 'render' ) );
	}

	/** Queue cleaned CSV texts in the same waiting place as DeepL, without replacing a draft. */
	public static function import( array $changes, bool $apply ): array {
		if ( ! self::lock() ) {
			throw new \RuntimeException( self::busy() ); // phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- busy() returns escaped text.
		}
		try {
			$drafts = self::drafts();
			$bytes  = array_sum( array_map( static fn( array $draft ): int => strlen( $draft['draft'] ), $drafts ) );
			$result = array(
				'changed'  => array(),
				'problems' => array(),
			);
			foreach ( $changes as list( $entry, $language, $value, $label ) ) {
				$id = self::id( $entry, $language );
				if ( isset( $drafts[ $id ] ) ) {
					/* translators: %s: row number, text and language */
					$result['problems'][] = sprintf( __( 'Row %s: a draft is already waiting and is kept. Review it before importing again.', 'linguacart-for-woocommerce' ), $label );
				} elseif ( count( $drafts ) >= self::WAITING ) {
					/* translators: 1: row number, text and language, 2: waiting draft limit */
					$result['problems'][] = sprintf( __( 'Row %1$s: the limit of %2$d waiting drafts is reached. Approve or discard drafts, then import this file again.', 'linguacart-for-woocommerce' ), $label, self::WAITING );
				} elseif ( strlen( rawurlencode( $value ) ) > self::form_bytes() ) {
					/* translators: %s: row number, text and language */
					$result['problems'][] = sprintf( __( 'Row %s: this text is too large for the review form. Translate it by hand or import it directly.', 'linguacart-for-woocommerce' ), $label );
				} elseif ( $bytes + strlen( $value ) > self::IMPORT_BYTES ) {
					/* translators: %s: row number, text and language */
					$result['problems'][] = sprintf( __( 'Row %s: this text would exceed the waiting draft storage limit. Approve or discard drafts, then import this file again.', 'linguacart-for-woocommerce' ), $label );
				} else {
					$drafts[ $id ]       = self::draft( $entry, $language, $value );
					$result['changed'][] = $label;
					$bytes             += strlen( $value );
				}
			}
			if ( $apply && $result['changed'] && ! update_option( self::OPTION, $drafts, false ) ) {
				throw new \RuntimeException( esc_html__( 'The drafts could not be saved. Nothing from this import was queued.', 'linguacart-for-woocommerce' ) );
			}
			return $result;
		} finally {
			global $wpdb;
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- release the shared queue lock, also for a command that keeps running.
			$wpdb->get_var( $wpdb->prepare( 'SELECT RELEASE_LOCK( %s )', 'linguacart_' . md5( DB_NAME . $wpdb->prefix . 'drafts' ) ) );
		}
	}

	public function save_key(): void {
		$this->authorize( self::KEY_FORM );
		// phpcs:disable WordPress.Security.NonceVerification.Missing -- checked in authorize().
		$key = isset( $_POST['key'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['key'] ) ) ) : '';
		if ( isset( $_POST['remove'] ) ) {
			delete_option( Deepl::KEY );
		} elseif ( '' !== $key ) {
			update_option( Deepl::KEY, $key, false );
		}
		// phpcs:enable
		delete_transient( self::REFUSED );
		$this->back( array() );
	}

	/** Translates the next missing texts into drafts. */
	public function make(): void {
		$this->authorize( self::MAKE );
		wc_set_time_limit( 0 );
		if ( ! self::lock() ) {
			$this->back( array( self::busy() ) );
		}
		$problems = array();
		$made     = 0;
		$drafts   = self::drafts();
		if ( '' !== Deepl::key() ) {
			$groups = array();
			foreach ( $this->next( $drafts ) as list( $entry, $language ) ) {
				$groups[ $language ][ Deepl::mode( $entry['original'], $entry['kind'] ) ][] = $entry;
			}
			$from = $this->provider->locale( $this->provider->default_language() );
			foreach ( $groups as $language => $modes ) {
				try {
					foreach ( $modes as $mode => $entries ) {
						foreach ( self::requests( $entries, $mode ) as $request ) {
							$translated = Deepl::translate( array_column( $request, 'original' ), $mode, $from, $this->provider->locale( $language ) );
							foreach ( $request as $index => $entry ) {
								// An empty draft is kept too: it can be written by hand, and is not asked for again.
								$draft = Translations::clean( $translated[ $index ], $entry['kind'] );
								$drafts[ self::id( $entry, $language ) ] = self::draft( $entry, $language, $draft );
								++$made;
							}
							// Kept after each request, so that a later failure loses nothing.
							update_option( self::OPTION, $drafts, false );
						}
					}
				} catch ( DeeplError $error ) {
					$problems[] = $language . ': ' . $error->getMessage();
					if ( ! $error->this_language_only ) {
						break;
					}
					set_transient( self::REFUSED, array_unique( array_merge( self::refused(), array( $language ) ) ), DAY_IN_SECONDS );
				}
			}
		}
		/* translators: %d: number of drafts */
		$this->back( array_merge( array( esc_html( sprintf( __( 'New drafts: %d.', 'linguacart-for-woocommerce' ), $made ) ) ), $problems ) );
	}

	/** Saves or throws away the drafts that are ticked. */
	public function review(): void {
		$this->authorize( self::REVIEW );
		// phpcs:disable WordPress.Security.NonceVerification.Missing, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- nonce checked in authorize(), every text is cleaned below.
		$ticked  = isset( $_POST['take'] ) ? array_filter( (array) wp_unslash( $_POST['take'] ), 'is_string' ) : array();
		$texts   = isset( $_POST['text'] ) ? (array) wp_unslash( $_POST['text'] ) : array();
		$discard = isset( $_POST['discard'] );
		// phpcs:enable
		if ( ! self::lock() ) {
			$this->back( array( self::busy() ) );
		}
		$drafts = self::drafts();
		$saved  = 0;
		$lines  = array();
		foreach ( $ticked as $id ) {
			$draft = $drafts[ $id ] ?? null;
			if ( ! $draft ) {
				continue;
			}
			if ( $discard ) {
				unset( $drafts[ $id ] );
				continue;
			}
			$entry    = $this->catalog->find( $draft['type'], $draft['id'], $draft['field'] );
			$language = $draft['language'];
			if ( ! $entry || ! array_key_exists( $language, $entry['translations'] ) || md5( $entry['original'] ) !== $draft['original'] ) {
				/* translators: %s: name of a text */
				$lines[] = esc_html( sprintf( __( '%s: the original or the language is gone or has changed. The draft is discarded.', 'linguacart-for-woocommerce' ), $draft['type'] . ' ' . $draft['id'] . ', ' . $draft['field'] . ', ' . $language ) );
				unset( $drafts[ $id ] );
				continue;
			}
			if ( '' !== $entry['translations'][ $language ] ) {
				/* translators: %s: name of a text */
				$lines[] = esc_html( sprintf( __( '%s has a translation by now, which stays. The draft is discarded.', 'linguacart-for-woocommerce' ), $this->name( $entry, $language ) ) );
				unset( $drafts[ $id ] );
				continue;
			}
			$value = Translations::clean( is_string( $texts[ $id ] ?? null ) ? $texts[ $id ] : '', $entry['kind'] );
			$may   = $this->catalog->may_edit( $entry );
			if ( $may && is_string( $texts[ $id ] ?? null ) ) {
				$drafts[ $id ]['draft'] = $value;
			}
			if ( '' === $value || ! $may ) {
				/* translators: %s: name of a text */
				$lines[] = esc_html( sprintf( __( '%s is not saved: the text is empty, or you are not allowed to change it.', 'linguacart-for-woocommerce' ), $this->name( $entry, $language ) ) );
				continue;
			}
			if ( 'slug' !== $entry['kind'] && self::placeholders( $entry['original'] ) !== self::placeholders( $value ) ) {
				/* translators: %s: name of a text */
				$lines[] = esc_html( sprintf( __( '%s is not saved: the placeholders differ from the original. Your edited draft is kept for correction.', 'linguacart-for-woocommerce' ), $this->name( $entry, $language ) ) );
				continue;
			}
			$this->catalog->save( $entry, $language, $value );
			unset( $drafts[ $id ] );
			++$saved;
		}
		update_option( self::OPTION, $drafts, false );
		/* translators: %d: number of saved translations */
		$this->back( $discard ? $lines : array_merge( array( esc_html( sprintf( __( 'Saved translations: %d.', 'linguacart-for-woocommerce' ), $saved ) ) ), $lines ) );
	}

	public function render(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		echo '<div class="wrap"><h1>' . esc_html__( 'Translation drafts', 'linguacart-for-woocommerce' ) . '</h1>';
		$result = get_transient( self::RESULT . get_current_user_id() );
		if ( is_array( $result ) && $result ) {
			delete_transient( self::RESULT . get_current_user_id() );
			echo '<div class="notice notice-info" id="linguacart-drafts-result"><p>' . wp_kses_post( implode( '<br />', $result ) ) . '</p></div>';
		}
		echo '<p>' . esc_html__( 'Drafts from CSV imports or DeepL do not show in the shop until you approve them, and never replace a translation that is already there. CSV drafts need no DeepL key.', 'linguacart-for-woocommerce' ) . '</p>';
		echo '<p>' . esc_html__( 'Manufacturer contact and responsible person are not sent to DeepL. Translate them by hand or by CSV. Safety information is sent when you create drafts.', 'linguacart-for-woocommerce' ) . '</p>';
		$this->print_key();
		$drafts = self::drafts();
		if ( '' !== Deepl::key() ) {
			$this->print_next( $drafts );
		}
		if ( $drafts ) {
			$this->print_drafts( $drafts );
		}
		echo '</div>';
	}

	private function print_key(): void {
		echo '<h2>' . esc_html__( 'DeepL access', 'linguacart-for-woocommerce' ) . '</h2>';
		if ( defined( 'LINGUACART_DEEPL_KEY' ) ) {
			echo '<p>' . esc_html__( 'The key is set in wp-config.php.', 'linguacart-for-woocommerce' ) . '</p>';
			return;
		}
		echo '<p>' . ( '' === Deepl::key()
			? esc_html__( 'Nothing is sent anywhere until you enter the API key of your own DeepL account.', 'linguacart-for-woocommerce' )
			: esc_html__( 'A key is saved. It is not shown again.', 'linguacart-for-woocommerce' ) )
			. ' <a href="https://www.deepl.com/pro-license" target="_blank" rel="noopener noreferrer">' . esc_html__( 'Terms of DeepL', 'linguacart-for-woocommerce' ) . '</a>, '
			. '<a href="https://www.deepl.com/privacy" target="_blank" rel="noopener noreferrer">' . esc_html__( 'privacy policy', 'linguacart-for-woocommerce' ) . '</a></p>';
		$this->open_form( self::KEY_FORM );
		echo '<p><input type="password" name="key" class="regular-text" autocomplete="off" aria-label="' . esc_attr__( 'DeepL API key', 'linguacart-for-woocommerce' ) . '" /> ';
		submit_button( __( 'Save the key', 'linguacart-for-woocommerce' ), 'secondary', 'save', false );
		if ( '' !== Deepl::key() ) {
			echo ' ';
			submit_button( __( 'Remove the key', 'linguacart-for-woocommerce' ), 'delete', 'remove', false );
		}
		echo '</p></form>';
	}

	private function print_next( array $drafts ): void {
		echo '<h2>' . esc_html__( 'New drafts', 'linguacart-for-woocommerce' ) . '</h2>';
		$next = $this->next( $drafts );
		if ( self::refused() ) {
			/* translators: %s: language codes */
			echo '<p id="linguacart-refused">' . esc_html( sprintf( __( 'DeepL has refused these languages: %s. They are left out until tomorrow, or until you save the key again.', 'linguacart-for-woocommerce' ), implode( ', ', self::refused() ) ) ) . '</p>';
		}
		if ( $this->too_long ) {
			/* translators: %s: names of texts */
			echo '<p id="linguacart-too-long">' . esc_html( sprintf( __( 'Too long for one request, please translate by hand: %s', 'linguacart-for-woocommerce' ), implode( '; ', array_slice( $this->too_long, 0, 10 ) ) ) ) . '</p>';
		}
		if ( ! $next ) {
			echo '<p id="linguacart-nothing-to-draft">' . esc_html( count( $drafts ) >= self::WAITING
				? __( 'Please approve or discard drafts first.', 'linguacart-for-woocommerce' )
				: __( 'There is no missing text without a draft.', 'linguacart-for-woocommerce' ) ) . '</p>';
			return;
		}
		$characters = array_sum( array_map( static fn( array $item ): int => mb_strlen( $item[0]['original'] ), $next ) );
		/* translators: 1: number of texts, 2: number of characters */
		echo '<p>' . esc_html( sprintf( __( 'The next run sends %1$d texts with %2$d characters to DeepL, which counts them against your plan.', 'linguacart-for-woocommerce' ), count( $next ), $characters ) ) . ' '
			. esc_html__( 'This includes texts of products that are not published yet. What DeepL may keep depends on your plan.', 'linguacart-for-woocommerce' ) . '</p>';
		$this->open_form( self::MAKE );
		submit_button( __( 'Create drafts', 'linguacart-for-woocommerce' ), 'primary', 'linguacart-make' );
		echo '</form>';
	}

	private function print_drafts( array $drafts ): void {
		$names = $this->catalog->targets();
		/* translators: %d: number of drafts */
		echo '<h2>' . esc_html( sprintf( __( 'Waiting for review: %d', 'linguacart-for-woocommerce' ), count( $drafts ) ) ) . '</h2>';
		echo '<p>' . esc_html__( 'Read each text, correct it where needed, tick it and save. Legal texts need a check by someone who knows the language.', 'linguacart-for-woocommerce' ) . '</p>';
		// Bound both the field count and encoded POST size, even with many long CSV texts.
		$variables = (int) ini_get( 'max_input_vars' );
		$limit     = $variables > 0 ? max( 1, min( 20, (int) ( ( $variables - 10 ) / 2 ) ) ) : 20;
		$pages     = array( array() );
		$bytes     = 0;
		foreach ( $drafts as $id => $draft ) {
			$size = strlen( rawurlencode( $draft['draft'] ) ) + 200;
			$last = count( $pages ) - 1;
			if ( $pages[ $last ] && ( count( $pages[ $last ] ) >= $limit || $bytes + $size > self::form_bytes() ) ) {
				$pages[] = array();
				++$last;
				$bytes = 0;
			}
			$pages[ $last ][ $id ] = $draft;
			$bytes               += $size;
		}
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only chooses the page to display.
		$page = min( count( $pages ), max( 1, isset( $_GET['draft_page'] ) ? absint( $_GET['draft_page'] ) : 1 ) );
		echo '<p class="linguacart-draft-pages">' . wp_kses_post(
			paginate_links(
				array(
					'base'    => add_query_arg( 'draft_page', '%#%', admin_url( 'edit.php?post_type=product&page=' . self::SLUG ) ),
					'format'  => '',
					'current' => $page,
					'total'   => count( $pages ),
				)
			)
		) . '</p>';
		$this->open_form( self::REVIEW );
		echo '<table class="widefat striped" id="linguacart-drafts"><thead><tr><td class="check-column"></td><th>' . esc_html__( 'Original', 'linguacart-for-woocommerce' ) . '</th><th>' . esc_html__( 'Draft', 'linguacart-for-woocommerce' ) . '</th></tr></thead><tbody>';
		foreach ( $pages[ $page - 1 ] as $id => $draft ) {
			$entry = $this->catalog->find( $draft['type'], $draft['id'], $draft['field'] );
			$label = $entry ? $this->name( $entry, $draft['language'] ) : $draft['type'] . ' ' . $draft['id'] . ', ' . $draft['field'] . ', ' . $draft['language'];
			$label .= isset( $names[ $draft['language'] ] ) ? ' (' . $names[ $draft['language'] ] . ')' : '';
			echo '<tr><th class="check-column" scope="row"><input type="checkbox" name="take[]" value="' . esc_attr( $id ) . '" aria-label="' . esc_attr( $label ) . '" /></th>';
			echo '<td style="width:45%"><strong>' . esc_html( $label ) . '</strong><br />' . nl2br( esc_html( $entry['original'] ?? '' ) ) . '</td><td>';
			printf( '<textarea name="text[%s]" rows="%d" style="width:100%%" lang="%s" aria-label="%s">%s</textarea>', esc_attr( $id ), (int) min( 12, 2 + strlen( $draft['draft'] ) / 80 ), esc_attr( $draft['language'] ), esc_attr( $label ), esc_textarea( $draft['draft'] ) );
			if ( $entry && 'slug' !== $entry['kind'] && self::placeholders( $entry['original'] ) !== self::placeholders( $draft['draft'] ) ) {
				echo '<p style="color:#b32d2e">' . esc_html__( 'The placeholders differ from the original. This draft cannot be approved.', 'linguacart-for-woocommerce' ) . '</p>';
			}
			echo '</td></tr>';
		}
		echo '</tbody></table><p>';
		submit_button( __( 'Save the ticked translations', 'linguacart-for-woocommerce' ), 'primary', 'approve', false );
		echo ' ';
		submit_button( __( 'Discard the ticked drafts', 'linguacart-for-woocommerce' ), 'delete', 'discard', false );
		echo '</p></form>';
	}

	/**
	 * The texts of the next run: missing, without a draft, and the user may change them.
	 *
	 * @return array<int, array{0: array, 1: string}> Entry and language.
	 */
	private function next( array $drafts ): array {
		$room = min( self::RUN, self::WAITING - count( $drafts ) );
		$next = array();
		if ( $room <= 0 ) {
			return $next;
		}
		$refused        = self::refused();
		$this->too_long = array();
		foreach ( $this->catalog->entries( true ) as $entry ) {
			if ( in_array( $entry['field'], array( 'detail_manufacturer', 'detail_responsible', 'linguacart_detail_manufacturer', 'linguacart_detail_responsible' ), true ) ) {
				continue;
			}
			foreach ( array_diff( $this->catalog->missing( $entry ), $refused ) as $language ) {
				if ( isset( $drafts[ self::id( $entry, $language ) ] ) || ! $this->catalog->may_edit( $entry ) ) {
					continue;
				}
				if ( Deepl::size( $entry['original'], Deepl::mode( $entry['original'], $entry['kind'] ) ) > self::REQUEST ) {
					$this->too_long[] = $this->name( $entry, $language );
					continue;
				}
				$next[] = array( $entry, $language );
				if ( count( $next ) >= $room ) {
					return $next;
				}
			}
		}
		return $next;
	}

	/** Splits texts so that each request stays within the size DeepL takes. */
	private static function requests( array $entries, string $mode ): array {
		$requests = array();
		$size     = 0;
		foreach ( $entries as $entry ) {
			$length = Deepl::size( $entry['original'], $mode );
			if ( ! $requests || $size + $length > self::REQUEST ) {
				$requests[] = array();
				$size       = 0;
			}
			$requests[ count( $requests ) - 1 ][] = $entry;
			$size                                += $length;
		}
		return $requests;
	}

	/** One run or review at a time, or one would overwrite the drafts of the other. The database frees it. */
	private static function lock(): bool {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- a lock, not data.
		$lock = $wpdb->get_var( $wpdb->prepare( 'SELECT GET_LOCK( %s, 0 )', 'linguacart_' . md5( DB_NAME . $wpdb->prefix . 'drafts' ) ) );
		// No answer means a database without such locks.
		return '0' !== (string) $lock;
	}

	private static function busy(): string {
		return esc_html__( 'Drafts are being made or saved right now. Please try again in a moment.', 'linguacart-for-woocommerce' );
	}

	/** @return string[] */
	private static function refused(): array {
		return (array) ( get_transient( self::REFUSED ) ?: array() );
	}

	/** @return array<string, array{type: string, id: int, field: string, language: string, original: string, draft: string}> */
	private static function drafts(): array {
		return (array) get_option( self::OPTION, array() );
	}

	private static function id( array $entry, string $language ): string {
		return md5( $entry['type'] . ':' . $entry['id'] . ':' . $entry['field'] . ':' . $language );
	}

	private static function draft( array $entry, string $language, string $value ): array {
		return array(
			'type'     => $entry['type'],
			'id'       => $entry['id'],
			'field'    => $entry['field'],
			'language' => $language,
			'original' => md5( $entry['original'] ),
			'draft'    => $value,
		);
	}

	/** Leave room for nonces, selected IDs, field names and edits. Zero means no PHP size limit. */
	private static function form_bytes(): int {
		$maximum = wp_convert_hr_to_bytes( ini_get( 'post_max_size' ) );
		return (int) min( 256 * KB_IN_BYTES, $maximum > 0 ? $maximum / 2 : 256 * KB_IN_BYTES );
	}

	/** @return string[] */
	private static function placeholders( string $text ): array {
		// DeepL keeps its broader bracket protection. Prose such as [Neu!] or [siehe oben] may change;
		// registered tags, paired tags, named attributes and self-closing tags stay literal.
		preg_match_all( '/\{[a-z0-9_]+\}|%(?:\d+\$)?[sd]/i', $text, $found );
		preg_match_all( '/\[(\/?)([a-z_][a-z0-9_-]*)(?=\s|\/?\])((?:"[^"]*"|\'[^\']*\'|[^\[\]<>"\'])*)\]/i', $text, $brackets, PREG_SET_ORDER );
		$opening = array_column( array_filter( $brackets, static fn( $bracket ) => '' === $bracket[1] && ! str_ends_with( $bracket[0], '/]' ) ), 2 );
		$closing = array_column( array_filter( $brackets, static fn( $bracket ) => '/' === $bracket[1] && '' === trim( $bracket[3] ) ), 2 );
		$paired  = array_intersect( $opening, $closing );
		foreach ( $brackets as $bracket ) {
			$attributes = preg_match( '/(?:^|\s)[a-z_][a-z0-9_-]*\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s\[\]<>"\'=]+)/i', $bracket[3] );
			if ( shortcode_exists( $bracket[2] ) || in_array( $bracket[2], $paired, true ) || $attributes || str_ends_with( $bracket[0], '/]' ) ) {
				$found[0][] = $bracket[0];
			}
		}
		// Saved HTML may encode angle brackets and ampersands inside shortcode attributes.
		$found[0] = array_map( static fn( string $token ): string => htmlspecialchars_decode( $token, ENT_NOQUOTES ), $found[0] );
		sort( $found[0] );
		return $found[0];
	}

	private function name( array $entry, string $language ): string {
		return ( '' === $entry['reference'] ? $entry['type'] . ' ' . $entry['id'] : $entry['reference'] ) . ', ' . $entry['field'] . ', ' . $language;
	}

	/** @param string[] $lines Escaped. */
	private function back( array $lines ): never {
		set_transient( self::RESULT . get_current_user_id(), $lines, 10 * MINUTE_IN_SECONDS );
		wp_safe_redirect( admin_url( 'edit.php?post_type=product&page=' . self::SLUG ) );
		exit;
	}

	private function open_form( string $action ): void {
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '"><input type="hidden" name="action" value="' . esc_attr( $action ) . '" />';
		wp_nonce_field( $action );
	}

	private function authorize( string $action ): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html_x( 'You are not allowed to do this.', 'translation pages', 'linguacart-for-woocommerce' ), 403 );
		}
		check_admin_referer( $action );
	}
}
