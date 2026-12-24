// Every kind of page with a theme that does not declare WooCommerce support, which therefore has no
// product archive: the shop is the translated shop page itself. routing.mjs covers a block theme.
import { base, prefixes, shell, wp, php, check, done, get, matches, canonical, hreflang } from './lib.mjs';

const books = { de: 'Testbuch', en: 'Test book', fr: 'Livre d’essai', it: 'Testbuch' };
const shopPath = ( lang ) => ( lang === 'de' ? '/shop/' : `/${ lang }/shop-${ lang }/` );
const decode = ( html ) => html.replaceAll( '&#8217;', '’' );
const all = ( path ) => Object.fromEntries( Object.entries( prefixes ).map( ( [ lang, prefix ] ) => [ lang, base + ( typeof path === 'function' ? path( lang ) : prefix + path ) ] ) );
const sorted = ( object ) => JSON.stringify( Object.entries( object ).sort() );
const theme = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();

shell( [ 'rm', '-rf', '/var/www/html/wp-content/themes/linguacart-plain' ] );
shell( [ 'cp', '-r', '/var/www/html/wp-content/plugins/linguacart-for-woocommerce/tests/m0/theme-plain', '/var/www/html/wp-content/themes/linguacart-plain' ] );
wp( 'theme', 'activate', 'linguacart-plain' );
php( `delete_option('rewrite_rules');` );
try {
	for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
		const pages = {
			shop: [ shopPath( lang ), shopPath ],
			product: [ `${ prefix }/produkt/testbuch/`, '/produkt/testbuch/' ],
			category: [ `${ prefix }/kategorie/testromane/`, '/kategorie/testromane/' ],
			tag: [ `${ prefix }/schlagwort/testreihe/`, '/schlagwort/testreihe/' ],
			search: [ `${ prefix }/?s=Testbuch&post_type=product`, null ],
		};
		for ( const [ kind, [ where, path ] ] of Object.entries( pages ) ) {
			const response = await get( where );
			const html = decode( response.html );
			const label = `plain theme, ${ lang } ${ kind }`;
			check( `${ label }: answers and shows the book in the language`, response.status === 200 && html.includes( books[ lang ] ), `${ response.status } ${ html.length } bytes` );
			check( `${ label }: the shop link is the shop page of the language`, html.includes( `id="to-shop" href="${ base + shopPath( lang ) }"` ), matches( html, /id="to-shop" href="([^"]*)"/g ).join() );
			check( `${ label }: the classic product search stays in the language`, html.includes( `class="woocommerce-product-search" action="${ base }${ prefix }/"` ), matches( html, /woocommerce-product-search" action="([^"]*)"/g ).join() );
			const links = matches( html, /href="([^"]+)"/g ).filter( ( url ) => /\/(produkt|kategorie|schlagwort)\//.test( url ) && ! /hreflang|feed/.test( url ) );
			const wrong = links.filter( ( url ) => ! url.startsWith( `${ base }${ prefix }/` ) || ( lang === 'de' && /:\d+\/(en|fr|it)\//.test( url ) ) );
			check( `${ label }: product links stay in the language`, path === '/produkt/testbuch/' || kind === 'shop' ? wrong.filter( ( url ) => ! Object.values( all( path ) ).includes( url ) ).length === 0 : links.length > 0 && wrong.filter( ( url ) => ! ( path && Object.values( all( path ) ).includes( url ) ) ).length === 0, wrong.join( ' ' ) );
			if ( kind === 'shop' || kind === 'product' ) {
				check( `${ label }: canonical address is its own`, JSON.stringify( canonical( html ) ) === JSON.stringify( [ base + where ] ), JSON.stringify( canonical( html ) ) );
			}
			if ( path ) {
				// Texts of the seed are translated into English only.
				const announced = Object.entries( all( path ) ).filter( ( [ other ] ) => kind === 'shop' || ( [ 'de', 'en' ].includes( lang ) && [ 'de', 'en' ].includes( other ) ) );
				check( `${ label }: announces each translated language with its address`, sorted( hreflang( html ) ) === sorted( Object.fromEntries( announced ) ), sorted( hreflang( html ) ) );
			}
		}
	}
} finally {
	wp( 'theme', 'activate', theme );
	shell( [ 'rm', '-r', '/var/www/html/wp-content/themes/linguacart-plain' ] );
	php( `delete_option('rewrite_rules');` );
}
done();
