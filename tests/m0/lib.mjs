// Shared by the checks that run against the shop started by serve.sh.
import { execFileSync, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

export const base = `http://127.0.0.1:${ process.env.PORT || 8377 }`;
export const prefixes = { de: '', en: '/en', fr: '/fr', it: '/it' };

// The shop runs in the container of serve.sh, or right here where there is no Docker.
const inContainer = ! spawnSync( 'docker', [ '--version' ] ).error;
export const shell = ( command ) => {
	const [ program, ...args ] = inContainer ? [ 'docker', 'exec', process.env.SHOP || 'linguacart-m0', ...command ] : command;
	return execFileSync( program, args, { stdio: [ 'ignore', 'pipe', 'ignore' ], maxBuffer: 64 * 1024 * 1024 } ).toString();
};
export const wp = ( ...args ) => shell( [ 'wp', '--allow-root', '--path=/var/www/html', ...args ] );
export const php = ( code ) => wp( 'eval', code );
// Import/review messages have language packs too. Keep report assertions in English and restore both settings.
export const englishAdmin = () => {
	// An anonymous WP-CLI process rejects en_US as an installed site language. The empty option means English.
	const before = php( `echo base64_encode( wp_json_encode( array( get_option( 'WPLANG', '' ), get_user_meta( 1, 'locale', true ) ) ) ); update_option( 'WPLANG', '' ); update_user_meta( 1, 'locale', 'en_US' );` ).trim();
	const restore = () => {
		php( `list( $site, $user ) = json_decode( base64_decode( '${ before }' ), true ); update_option( 'WPLANG', $site ); if ( '' === $user ) { delete_user_meta( 1, 'locale' ); } else { update_user_meta( 1, 'locale', $user ); }` );
		process.removeListener( 'exit', restore );
	};
	process.once( 'exit', restore );
	return restore;
};
// wp-config.php defines the constant twice, and "wp config set" changes only the second place, which has no effect.
export const debug = ( on ) => shell( [ 'sed', '-i', `s/define( 'WP_DEBUG', ${ ! on } );/define( 'WP_DEBUG', ${ on } );/`, '/var/www/html/wp-config.php' ] );
export const seed = () => JSON.parse( shell( [ 'cat', '/tmp/seed.json' ] ) );

export const launch = () => chromium.launch( process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {} );

const results = [];
export const check = ( name, ok, detail = '' ) => {
	results.push( ok );
	console.log( `${ ok ? 'PASS' : 'FAIL' } ${ name }${ ok || ! detail ? '' : ' -> ' + detail }` );
};
export const done = () => {
	const failed = results.filter( ( ok ) => ! ok ).length;
	console.log( `${ results.length - failed } passed, ${ failed } failed` );
	process.exit( failed ? 1 : 0 );
};

// The server drops idle connections while WP-CLI blocks this process, so a failed send is repeated once.
export const send = ( path, options = {} ) => {
	const request = () => fetch( base + path, { redirect: 'manual', ...options } );
	return request().catch( request );
};
export const get = async ( path, options = {} ) => {
	const response = await send( path, options );
	return { status: response.status, location: response.headers.get( 'location' ), html: await response.text() };
};
export const matches = ( html, pattern ) => [ ...html.matchAll( pattern ) ].map( ( m ) => m[ 1 ] );
export const canonical = ( html ) => matches( html, /<link rel="canonical" href="([^"]+)"/g );
export const hreflang = ( html ) => Object.fromEntries( [ ...html.matchAll( /<link rel="alternate" href="([^"]+)" hreflang="([^"]+)"/g ) ].map( ( m ) => [ m[ 2 ], m[ 1 ] ] ) );
export const h1 = ( html ) => ( html.match( /<h1[^>]*>([\s\S]*?)<\/h1>/ ) || [ '', '' ] )[ 1 ].replace( /<[^>]+>/g, '' ).trim();
export const title = ( html ) => ( html.match( /<title>([^<]*)/ ) || [ '', '' ] )[ 1 ];

/**
 * WordPress moves the focus into the name field shortly after its login page has loaded. Typed input can end up in
 * the wrong field then, and the browser does not send the form. So both fields are set at once.
 */
export const signIn = async ( page ) => {
	await page.goto( `${ base }/wp-login.php` );
	await page.evaluate( () => {
		document.getElementById( 'user_login' ).value = 'admin';
		document.getElementById( 'user_pass' ).value = 'admin-local-only';
	} );
	await Promise.all( [ page.waitForURL( /wp-admin/ ), page.click( '#wp-submit' ) ] );
};

// A reader independent of the plugin, for checking CSV downloads.
export const parseCsv = ( csv, separator = ',' ) => {
	const rows = [ [ '' ] ];
	let quoted = false;
	for ( let i = csv.charCodeAt( 0 ) === 0xfeff ? 1 : 0; i < csv.length; i++ ) {
		const row = rows.at( -1 );
		if ( quoted ? csv[ i ] !== '"' : ! [ '"', separator, '\n' ].includes( csv[ i ] ) ) {
			row[ row.length - 1 ] += csv[ i ];
		} else if ( quoted && csv[ i + 1 ] === '"' ) {
			row[ row.length - 1 ] += csv[ ++i ];
		} else if ( csv[ i ] === '"' ) {
			quoted = ! quoted;
		} else if ( csv[ i ] === separator ) {
			row.push( '' );
		} else {
			rows.push( [ '' ] );
		}
	}
	const [ header, ...body ] = rows.filter( ( row ) => row.join( '' ) );
	return body.map( ( row ) => Object.fromEntries( header.map( ( name, i ) => [ name, row[ i ] ] ) ) );
};
