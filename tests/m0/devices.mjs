// Shop and product page in four languages on a phone, a tablet and a PC.
import { base, prefixes, wp, check, done, launch } from './lib.mjs';

const devices = {
	phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
	tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
	pc: { viewport: { width: 1366, height: 900 } },
};
const shop = { de: 'Shop', en: 'Store', fr: 'Boutique', it: 'Negozio' };
const product = { de: 'Testbuch', en: 'Test book', fr: 'Livre d’essai', it: 'Testbuch' };

const browser = await launch();
for ( const [ device, settings ] of Object.entries( devices ) ) {
	const context = await browser.newContext( settings );
	const page = await context.newPage();
	const width = () => page.evaluate( () => document.documentElement.scrollWidth );
	// The theme and WooCommerce may be wider than the screen on their own: measured without the plugin.
	const limit = {};
	wp( 'plugin', 'deactivate', 'linguacart-for-woocommerce' );
	try {
		for ( const [ kind, path ] of Object.entries( { shop: '/shop/', product: '/produkt/testbuch/' } ) ) {
			await page.goto( base + path );
			const own = await width();
			limit[ kind ] = Math.max( settings.viewport.width, own );
			if ( own > settings.viewport.width ) {
				console.log( `     ${ device }: the ${ kind } page is ${ own } wide on ${ settings.viewport.width } without the plugin` );
			}
		}
	} finally {
		wp( 'plugin', 'activate', 'linguacart-for-woocommerce' );
	}
	for ( const [ lang, prefix ] of Object.entries( prefixes ) ) {
		const where = `${ device } ${ lang }`;
		await page.goto( `${ base }${ prefix }/shop/` );
		const heading = ( await page.locator( 'h1' ).first().innerText() ).trim();
		check( `${ where }: shop is headed ${ shop[ lang ] }`, heading === shop[ lang ], heading );
		const link = page.locator( `main a[href="${ base }${ prefix }/produkt/testbuch/"]` ).filter( { hasText: product[ lang ] } ).first();
		check( `${ where }: shop shows the book in the language`, await link.isVisible() );
		check( `${ where }: shop is no wider than without the plugin`, await width() <= limit.shop, String( await width() ) );
		if ( process.env.SHOTS ) {
			await page.waitForTimeout( 600 ); // The theme cross-fades between pages.
			await page.screenshot( { path: `${ process.env.SHOTS }/${ device }-${ lang }-shop.png` } );
		}

		if ( await link.isVisible() ) {
			await link.click();
			await page.waitForLoadState( 'load' );
		}
		const name = ( await page.locator( 'h1' ).first().innerText() ).trim();
		check( `${ where }: the book opens in the language`, page.url() === `${ base }${ prefix }/produkt/testbuch/` && name === product[ lang ], `${ page.url() } ${ name }` );
		check( `${ where }: the editions can be chosen`, await page.locator( 'select[name="attribute_buchsprache"]' ).isVisible() && await page.locator( '.single_add_to_cart_button' ).isVisible() );
		check( `${ where }: product page is no wider than without the plugin`, await width() <= limit.product, String( await width() ) );
		if ( process.env.SHOTS ) {
			await page.waitForTimeout( 600 ); // The theme cross-fades between pages.
			await page.screenshot( { path: `${ process.env.SHOTS }/${ device }-${ lang }-product.png` } );
		}
	}
	await context.close();
}
await browser.close();
done();
