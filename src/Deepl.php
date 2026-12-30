<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/**
 * The DeepL API with the key of the shop. Without a key nothing is sent. Only texts and the codes of
 * their languages go there.
 */
final class Deepl {
	public const KEY = 'linguacart_deepl_key';

	/** Short codes, placeholders and printf marks, which stay as they are. */
	public const PLACEHOLDERS = '/\[[^\[\]<>]*\]|\{[a-z0-9_]+\}|%(?:\d+\$)?[sd]/i';

	/** A key in wp-config.php wins over the one entered in the admin. */
	public static function key(): string {
		return trim( (string) ( defined( 'LINGUACART_DEEPL_KEY' ) ? LINGUACART_DEEPL_KEY : get_option( self::KEY, '' ) ) );
	}

	/** Code of the language a text is written in, from a WordPress locale such as "de_DE_formal". */
	public static function source( string $locale ): string {
		return strtoupper( (string) strtok( $locale, '_-' ) );
	}

	/** Code of the language to translate into. Some languages need the country or the script. */
	public static function target( string $locale ): string {
		$code    = self::source( $locale );
		$country = strtoupper( explode( '_', $locale . '_' )[1] );
		return match ( $code ) {
			'DE'    => 'CH' === $country ? 'DE-CH' : 'DE',
			'FR'    => 'CA' === $country ? 'FR-CA' : 'FR',
			// Every other country of a Spanish locale is in Latin America.
			'ES'    => in_array( $country, array( '', 'ES' ), true ) ? 'ES' : 'ES-419',
			'EN'    => 'US' === $country ? 'EN-US' : 'EN-GB',
			'PT'    => 'BR' === $country ? 'PT-BR' : 'PT-PT',
			'ZH'    => in_array( $country, array( 'TW', 'HK', 'MO' ), true ) ? 'ZH-HANT' : 'ZH-HANS',
			default => $code,
		};
	}

	/**
	 * How a text goes to DeepL: "html" as it is, "marked" for a plain text with placeholders or several
	 * lines, which goes as HTML so that they can be marked, and "plain" for every other text.
	 */
	public static function mode( string $text, string $kind ): string {
		if ( 'html' === $kind ) {
			return 'html';
		}
		return str_contains( $text, "\n" ) || preg_match( self::PLACEHOLDERS, $text ) ? 'marked' : 'plain';
	}

	/** Bytes a text takes in a request. */
	public static function size( string $text, string $mode ): int {
		return strlen( (string) wp_json_encode( self::prepare( $text, $mode ), JSON_UNESCAPED_UNICODE ) );
	}

	/**
	 * Translates several texts into one language, in the order given.
	 *
	 * @param string[] $texts
	 * @param string   $mode  The mode() all of them have.
	 * @return string[]
	 * @throws DeeplError
	 */
	public static function translate( array $texts, string $mode, string $from, string $to ): array {
		$body = array(
			'text'        => array_map( static fn( string $text ): string => self::prepare( $text, $mode ), array_values( $texts ) ),
			'source_lang' => self::source( $from ),
			'target_lang' => self::target( $to ),
		);
		if ( 'plain' !== $mode ) {
			$body['tag_handling'] = 'html';
			// A new line ends a sentence too, so that a heading does not run into the paragraph below.
			$body['split_sentences'] = '1';
		}
		// The way of address follows the language of the shop, as its language packs do.
		if ( str_starts_with( $body['target_lang'], 'DE' ) ) {
			// "de_CH" is the formal Swiss German, the informal one is "de_CH_informal".
			$formal            = 'de_CH' === $to || str_ends_with( $to, '_formal' );
			$body['formality'] = $formal ? 'prefer_more' : 'prefer_less';
		}
		$key      = self::key();
		$response = wp_remote_post(
			( str_ends_with( $key, ':fx' ) ? 'https://api-free.deepl.com' : 'https://api.deepl.com' ) . '/v2/translate',
			array(
				'timeout'     => 30,
				// WordPress would name the address of the shop here.
				'user-agent'  => 'LinguaCart for WooCommerce',
				// The key goes to DeepL only, not to wherever an answer points.
				'redirection' => 0,
				'headers'     => array(
					'Authorization' => 'DeepL-Auth-Key ' . $key,
					'Content-Type'  => 'application/json',
				),
				// Unescaped, as size() counts: a Cyrillic letter would take six bytes instead of two.
				'body'        => wp_json_encode( $body, JSON_UNESCAPED_UNICODE ),
			)
		);
		if ( is_wp_error( $response ) ) {
			throw new DeeplError( esc_html__( 'DeepL cannot be reached.', 'linguacart-for-woocommerce' ) . ' ' . esc_html( $response->get_error_message() ) );
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		$answer = json_decode( wp_remote_retrieve_body( $response ), true );
		if ( 200 !== $status ) {
			$message = match ( $status ) {
				403     => __( 'DeepL does not accept the key.', 'linguacart-for-woocommerce' ),
				413     => __( 'The texts are too long for one request.', 'linguacart-for-woocommerce' ),
				429, 529 => __( 'DeepL gets too many requests. Please try again in a moment.', 'linguacart-for-woocommerce' ),
				456     => __( 'The character limit of your DeepL plan is used up.', 'linguacart-for-woocommerce' ),
				/* translators: %d: HTTP status */
				default => sprintf( __( 'DeepL answered with error %d.', 'linguacart-for-woocommerce' ), $status ),
			};
			$detail = is_array( $answer ) && is_string( $answer['message'] ?? null ) ? ' ' . $answer['message'] : '';
			// Status 400 is about this request, such as a language DeepL does not have.
			$error                     = new DeeplError( esc_html( $message . $detail ) );
			$error->this_language_only = 400 === $status;
			throw $error;
		}
		$translated = array_column( (array) ( $answer['translations'] ?? array() ), 'text' );
		if ( count( $translated ) !== count( $texts ) ) {
			throw new DeeplError( esc_html__( 'The answer of DeepL cannot be read.', 'linguacart-for-woocommerce' ) );
		}
		return array_map( static fn( $text ): string => self::release( (string) $text, $mode ), $translated );
	}

	private static function prepare( string $text, string $mode ): string {
		if ( 'plain' === $mode ) {
			return $text;
		}
		$text = str_replace( "\r", '', $text );
		if ( 'marked' === $mode ) {
			$text = htmlspecialchars( $text, ENT_NOQUOTES );
		}
		return self::mark_lines( self::protect( $text ) );
	}

	/**
	 * DeepL does not promise to keep new lines, but it keeps elements. So each line break goes as an
	 * element that says which spaces stood there: n for a new line, s for a space, t for a tab.
	 */
	private static function mark_lines( string $text ): string {
		return (string) preg_replace_callback(
			// Not inside a tag or a comment.
			'/(?:<!--.*?-->|<[^<>]*>)(*SKIP)(*FAIL)|[ \t]*\n[ \t\n]*/s',
			static fn( array $found ): string => '<br data-linguacart-space="' . strtr( $found[0], "\n \t", 'nst' ) . '">',
			$text
		);
	}

	/** DeepL leaves an element with translate="no" as it is. */
	private static function protect( string $text ): string {
		return (string) preg_replace_callback(
			// Not inside a tag, where an element would break the markup.
			'/<!--.*?-->(*SKIP)(*FAIL)|<[^<>]*>(*SKIP)(*FAIL)|' . substr( self::PLACEHOLDERS, 1, -2 ) . '/is',
			static fn( array $found ): string => '<span translate="no" data-linguacart="">' . $found[0] . '</span>',
			$text
		);
	}

	private static function release( string $text, string $mode ): string {
		if ( 'plain' === $mode ) {
			return $text;
		}
		$text = (string) preg_replace( '/<span\b[^>]*\bdata-linguacart\b[^>]*>(.*?)<\/span>/s', '$1', $text );
		// Whatever DeepL put around the element gives way to the spaces that stood there.
		$text = (string) preg_replace_callback(
			'/\s*<br\b[^>]*\bdata-linguacart-space="([nst]+)"[^>]*>\s*/i',
			static fn( array $found ): string => strtr( $found[1], 'nst', "\n \t" ),
			$text
		);
		return 'marked' === $mode ? html_entity_decode( $text, ENT_QUOTES | ENT_HTML5, 'UTF-8' ) : $text;
	}
}

/** A request that brought no translation. The message is escaped. */
final class DeeplError extends \RuntimeException {
	public bool $this_language_only = false;
}
