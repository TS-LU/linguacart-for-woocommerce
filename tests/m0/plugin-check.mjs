// Plugin Check must execute runtime checks and restore the shared shop, including on failure.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { wp, php, shell, check, done } from './lib.mjs';

const root = fileURLToPath( new URL( '../../', import.meta.url ) );
const run = ( source ) => {
	try {
		return { status: 0, output: execFileSync( 'bash', [ 'scripts/plugin-check.sh' ], { cwd: root, env: { ...process.env, CHECK_PATH: source || '' }, stdio: [ 'ignore', 'pipe', 'pipe' ], maxBuffer: 64 * 1024 * 1024 } ).toString() };
	} catch ( error ) {
		return { status: error.status, output: String( error.stdout ) + String( error.stderr ) };
	}
};
const fixture = '/tmp/linguacart-plugin-check-fixture';
const cache = '/var/www/html/wp-content/object-cache.php';
const checker = '/var/www/html/wp-content/plugins/plugin-check';
const before = JSON.parse( php( `echo wp_json_encode( array( 'cache' => file_exists( '${ cache }' ) || is_link( '${ cache }' ), 'checker' => is_dir( '${ checker }' ) ) );` ) );
const fingerprint = () => {
	const files = shell( [ 'php', '-r', `
		$paths = array( '/var/www/html/.htaccess', '/tmp/debug.log', '/tmp/mail.jsonl' );
		foreach ( new RecursiveIteratorIterator( new RecursiveDirectoryIterator( '/var/www/html/wp-content', FilesystemIterator::SKIP_DOTS ), RecursiveIteratorIterator::SELF_FIRST ) as $file ) { $paths[] = $file->getPathname(); }
		sort( $paths ); foreach ( $paths as $path ) { clearstatcache(); echo $path, '|', is_link( $path ) ? readlink( $path ) : ( is_file( $path ) ? hash_file( 'sha256', $path ) : 'directory' ), '|', file_exists( $path ) ? fileperms( $path ) : 0, "\\n"; }` ] );
	const database = wp( 'db', 'export', '-', '--skip-comments', '--order-by-primary' );
	return createHash( 'sha256' ).update( files ).update( database ).digest( 'hex' );
};

try {
	check( 'the test shop uses the selected WooCommerce version', php( 'echo WC_VERSION;' ) === ( process.env.WC_VERSION || '11.4.2' ) );
	// An existing cache drop-in and an existing Plugin Check directory must survive replacement.
	if ( ! before.cache ) { shell( [ 'sh', '-c', 'printf %s "$1" > "$2"', 'sh', '<?php // Preserved test cache.\n', cache ] ); }
	shell( [ 'mkdir', '-p', checker ] );
	shell( [ 'sh', '-c', 'printf %s "$1" > "$2"', 'sh', 'preserve me', `${ checker }/linguacart-preserved` ] );
	let saved = fingerprint();
	let result = run();
	check( 'Plugin Check passes on the shipped files', result.status === 0 && result.output.includes( 'Plugin Check: no errors' ), result.output.slice( -4000 ) );
	check( 'successful Plugin Check restores the database, files, plugin copy and cache drop-in', fingerprint() === saved );

	shell( [ 'cp', '-a', '/plugin/build/linguacart-for-woocommerce', fixture ] );
	const code = `
// phpcs:disable WordPress.PHP.DevelopmentFunctions.error_log_trigger_error
add_action( 'init', static function (): void {
	if ( defined( 'WP_PLUGIN_CHECK_OBJECT_CACHE_DROPIN_VERSION' ) ) {
		trigger_error( 'LinguaCart runtime check sentinel', E_USER_WARNING );
	}
} );
`;
	shell( [ 'sh', '-c', 'printf %s "$1" >> "$2"', 'sh', code, `${ fixture }/linguacart-for-woocommerce.php` ] );
	saved = fingerprint();
	result = run( fixture );
	check( 'a runtime PHP warning fails Plugin Check and is reported', result.status !== 0 && /PHP|php/.test( result.output ) && result.output.includes( 'LinguaCart runtime check sentinel' ), result.output.slice( -4000 ) );
	check( 'a failed runtime check restores the whole shared shop', fingerprint() === saved );

	saved = fingerprint();
	result = run( `${ fixture }/missing` );
	check( 'a broken invocation fails and restores the whole shared shop', result.status !== 0 && fingerprint() === saved, result.output.slice( -1000 ) );
} finally {
	shell( [ 'rm', '-rf', fixture ] );
	shell( [ 'rm', '-f', `${ checker }/linguacart-preserved` ] );
	if ( ! before.checker ) { shell( [ 'rmdir', checker ] ); }
	if ( ! before.cache ) { shell( [ 'rm', '-f', cache ] ); }
}
done();
