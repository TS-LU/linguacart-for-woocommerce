// A page cache plugin in front of the shop: one address has to stay one language.
import { base, prefixes, php, wp, shell, check, done, get, launch, h1 } from './lib.mjs';

const version = process.env.CACHE_VERSION || '3.1.7';
const titles = { de: 'Testbuch', en: 'Test book', fr: 'Livre d’essai', it: 'Testbuch' };
const htmlLang = ( html ) => ( html.match( /<html[^>]*\blang="([^"]+)"/ ) || [ '', '' ] )[ 1 ];
const locales = { de: 'de-DE', en: 'en-US', fr: 'fr-FR', it: 'it-IT' };

// WP-CLI runs as root here, the web server has to be able to write what it creates.
const own = () => shell( [ 'chown', '-R', 'www-data:www-data', '/var/www/html/wp-content', '/var/www/html/wp-config.php' ] );
wp( 'plugin', 'install', 'wp-super-cache', `--version=${ version }`, '--activate' );
own();
const browser = await launch();
try {
	// The plugin writes its drop-in and configuration when its settings page is opened.
	const page = await browser.newPage();
	await page.goto( `${ base }/wp-login.php` );
	await page.fill( '#user_login', 'admin' );
	await page.fill( '#user_pass', 'admin-local-only' );
	await Promise.all( [ page.waitForURL( /wp-admin/ ), page.click( '#wp-submit' ) ] );
	await page.goto( `${ base }/wp-admin/options-general.php?page=wpsupercache` );
	php( 'wp_cache_enable(); wp_super_cache_enable();' );
	// Lets the plugin say in a response header when it serves a stored copy.
	shell( [ 'sed', '-i', 's/^$wpsc_served_header = false;/$wpsc_served_header = true;/', '/var/www/html/wp-content/wp-cache-config.php' ] );
	own();

	// Cached copies served, as the plugin reports in its response header.
	const fetchPage = async ( path, headers = {} ) => {
		const response = await fetch( base + path, { redirect: 'manual', headers } );
		return { served: response.headers.get( 'x-wp-super-cache' ) || '', html: await response.text(), status: response.status };
	};
	const paths = [ '/produkt/testbuch/', '/shop/', '/kategorie/testromane/' ];
	const first = {};
	// Fill the cache with all languages, then read it in the opposite order.
	for ( const [ , prefix ] of Object.entries( prefixes ) ) {
		for ( const path of paths ) {
			first[ prefix + path ] = await fetchPage( prefix + path );
		}
	}
	for ( const [ lang, prefix ] of Object.entries( prefixes ).reverse() ) {
		for ( const path of paths ) {
			const where = prefix + path;
			const second = await fetchPage( where, { 'Accept-Language': lang === 'fr' ? 'it' : 'fr', Cookie: 'pll_language=it' } );
			check( `${ where } comes from the cache`, second.status === 200 && second.served.startsWith( 'Served' ), `${ second.status } "${ second.served }"` );
			check( `${ where } from the cache is in ${ lang }`, htmlLang( second.html ) === locales[ lang ], htmlLang( second.html ) );
			if ( path === '/produkt/testbuch/' ) {
				check( `${ where } from the cache has the title of ${ lang }`, h1( second.html ).replace( '&#8217;', '’' ) === titles[ lang ], h1( second.html ) );
			}
		}
	}
	for ( const prefix of [ '/en', '/fr', '/it' ] ) {
		const cart = `${ prefix }/cart-${ prefix.slice( 1 ) }/`;
		await fetchPage( cart );
		const again = await fetchPage( cart );
		check( `${ cart } is not cached`, again.status === 200 && again.served === '', again.served );
	}
} finally {
	await browser.close();
	wp( 'plugin', 'deactivate', 'wp-super-cache' );
	wp( 'plugin', 'delete', 'wp-super-cache' );
}
check( 'shop answers without the cache plugin', ( await get( '/en/shop/' ) ).status === 200 );
done();
