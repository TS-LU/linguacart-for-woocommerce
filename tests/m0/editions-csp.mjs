// Choosing an edition under a Content-Security-Policy without unsafe-eval, which some shops send. Runs after editions.mjs.
import { base, prefixes, wp, php, shell, check, done, launch } from './lib.mjs';

const { all } = JSON.parse( shell( [ 'cat', '/tmp/editions.json' ] ) );
const theme = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();
const path = php( `echo wp_parse_url( get_permalink( wp_get_post_parent_id( ${ all[ 'de e-book' ] } ) ), PHP_URL_PATH );` ).trim();
wp( 'theme', 'activate', 'storefront' );
const browser = await launch();
try {
	for ( const lang of [ 'de', 'en', 'fr' ] ) {
		const context = await browser.newContext( { baseURL: base } );
		const page = await context.newPage();
		const errors = [];
		page.on( 'pageerror', ( error ) => errors.push( error.message ) );
		await page.route( '**/produkt/**', async ( route ) => {
			const response = await route.fetch();
			await route.fulfill( { response, headers: { ...response.headers(), 'content-security-policy': "script-src 'self' 'unsafe-inline'" } } );
		} );
		await page.goto( prefixes[ lang ] + path );
		await page.locator( 'select[name="attribute_pa_book-language"]' ).selectOption( { index: 1 } );
		await page.locator( 'select[name="attribute_pa_format"]' ).selectOption( { index: 1 } );
		const id = await page.waitForFunction( () => Number( document.querySelector( 'input.variation_id' )?.value ), null, { timeout: 10000 } ).then( ( h ) => h.jsonValue() ).catch( () => 0 );
		const shown = await page.locator( '.woocommerce-variation-price' ).innerText().catch( () => '' );
		check( `${ lang }: an edition is taken over under the policy`, id > 0 && /\d/.test( shown ) && ! shown.includes( '{{' ) && ! errors.length, `${ id } "${ shown }" ${ errors.join() }` );
		await context.close();
	}
} finally {
	await browser.close();
	wp( 'theme', 'activate', theme );
}
done();
