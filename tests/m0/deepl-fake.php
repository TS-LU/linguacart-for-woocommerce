<?php
/**
 * Stands in for DeepL: drafts.mjs puts it into mu-plugins and takes it out again. It writes down every
 * request and answers each text with the target language in front and without its new lines, which DeepL
 * does not promise to keep. /tmp/deepl-status makes it fail,
 * /tmp/deepl-refuse names a target language it does not have.
 */

add_filter(
	'pre_http_request',
	static function ( $answer, $args, $url ) {
		if ( ! str_contains( $url, 'deepl.com' ) ) {
			return $answer;
		}
		$body = json_decode( $args['body'], true );
		file_put_contents( '/tmp/deepl.jsonl', wp_json_encode( array( 'bytes' => strlen( $args['body'] ), 'agent' => $args['user-agent'], 'url' => $url, 'auth' => $args['headers']['Authorization'], 'redirection' => $args['redirection'], 'body' => $body ) ) . "\n", FILE_APPEND );
		$status = (int) ( is_file( '/tmp/deepl-status' ) ? file_get_contents( '/tmp/deepl-status' ) : 200 );
		if ( is_file( '/tmp/deepl-refuse' ) && trim( file_get_contents( '/tmp/deepl-refuse' ) ) === $body['target_lang'] ) {
			$status = 400;
		}
		$texts  = array_map( static fn( $text ) => array( 'text' => '[' . $body['target_lang'] . '] ' . str_replace( "\n", ' ', $text ) ), $body['text'] );
		return array(
			'response' => array( 'code' => $status ),
			'body'     => wp_json_encode( 200 === $status ? array( 'translations' => $texts ) : array( 'message' => 'Fake failure' ) ),
			'headers'  => array(),
			'cookies'  => array(),
		);
	},
	10,
	3
);
