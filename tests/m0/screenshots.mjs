// Makes the pictures for the plugin directory in ../../.wordpress-org: icon, banner and screenshots.
// Needs a fresh test shop, and changes it. All books are invented.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { base, wp, shell, launch } from './lib.mjs';

const out = new URL( '../../.wordpress-org/', import.meta.url ).pathname;
mkdirSync( out, { recursive: true } );
// The browser names its own buttons in the language of the system.
Object.assign( process.env, { LC_ALL: 'C.UTF-8', LANGUAGE: 'en' } );
const browser = await launch();

const draw = async ( path, width, height, scale, html ) => {
	const context = await browser.newContext( { viewport: { width, height }, deviceScaleFactor: scale } );
	const page = await context.newPage();
	await page.setContent( `<style>*{box-sizing:border-box;margin:0}body{width:${ width }px;height:${ height }px;overflow:hidden;font-family:"DejaVu Sans",sans-serif}</style>${ html }` );
	await page.screenshot( { path, omitBackground: true } );
	await context.close();
};

// An open book whose pages are two speech bubbles.
const mark = ( size ) => `<svg width="${ size }" height="${ size }" viewBox="0 0 128 128"><path d="M60 40C49 31 35 29 22 31a4 4 0 0 0-4 4v45a4 4 0 0 0 4 4h5v13l14-12c7 1 13 3 19 7z" fill="#fff"/><path d="M68 40c11-9 25-11 38-9a4 4 0 0 1 4 4v45a4 4 0 0 1-4 4h-5v13L87 85c-7 1-13 3-19 7z" fill="#ffc857"/><path d="M28 47c8-1 15 0 22 4M28 60c8-1 15 0 22 4" stroke="#12505b" stroke-width="5" stroke-linecap="round" fill="none"/><path d="M100 47c-8-1-15 0-22 4M100 60c-8-1-15 0-22 4" stroke="#12505b" stroke-width="5" stroke-linecap="round" fill="none"/></svg>`;
for ( const scale of [ 1, 2 ] ) {
	await draw( `${ out }icon-${ 128 * scale }x${ 128 * scale }.png`, 128, 128, scale, `<div style="width:128px;height:128px;background:#12505b">${ mark( 128 ) }</div>` );
	await draw( `${ out }banner-${ 772 * scale }x${ 250 * scale }.png`, 772, 250, scale, `<div style="width:772px;height:250px;background:#12505b;color:#fff;display:flex;align-items:center;gap:28px;padding:0 48px">${ mark( 170 ) }<div><div style="font-size:46px;font-weight:700">LinguaCart</div><div style="font-size:19px;margin-top:12px;line-height:1.5">One product. Every language.<br>Each edition of the book.</div></div></div>` );
}
if ( process.argv.includes( '--graphics' ) ) {
	await browser.close();
	process.exit();
}

const covers = mkdtempSync( `${ tmpdir() }/covers-` );
const cover = ( file, title, paper, ink, shape ) => draw( `${ covers }/${ file }.png`, 600, 840, 1, `<div style="position:relative;width:600px;height:840px;background:${ paper };color:${ ink }"><svg style="position:absolute;inset:0" width="600" height="840">${ shape }</svg><div style="position:absolute;left:48px;right:48px;top:64px;font:700 58px/1.15 'DejaVu Serif',serif">${ title }</div><div style="position:absolute;left:48px;bottom:44px;font-size:24px">M. Sample</div></div>` );
await cover( 'lighthouse', 'The Lighthouse Letters', '#f4e9d8', '#16324f', '<path d="M330 760l22-330h76l22 330z" fill="#c8443a"/><rect x="345" y="380" width="90" height="50" fill="#16324f"/><path d="M345 405L0 330v130z" fill="#ffc857" opacity=".7"/><path d="M0 740q150-50 300 0t300 0v100H0z" fill="#16324f" opacity=".25"/>' );
await cover( 'orchard', 'The Quiet Orchard', '#dfe8d5', '#2c4a2e', '<circle cx="300" cy="510" r="170" fill="#5f8f55"/><rect x="284" y="620" width="32" height="150" fill="#6b4a2f"/><g fill="#c8443a"><circle cx="230" cy="470" r="20"/><circle cx="350" cy="430" r="20"/><circle cx="320" cy="560" r="20"/><circle cx="400" cy="530" r="20"/></g>' );
await cover( 'night', 'Night Train North', '#1c2541', '#f4e9d8', '<circle cx="470" cy="370" r="60" fill="#ffc857"/><rect x="0" y="560" width="520" height="130" rx="24" fill="#5bc0be"/><g fill="#ffe9a8"><rect x="40" y="590" width="80" height="46"/><rect x="150" y="590" width="80" height="46"/><rect x="260" y="590" width="80" height="46"/><rect x="370" y="590" width="80" height="46"/></g><rect y="706" width="600" height="8" fill="#f4e9d8"/>' );
await cover( 'paper', 'The Paper City', '#f2c6b4', '#4a2545', '<path d="M60 760V520l80-60 80 60v240z" fill="#fff"/><path d="M220 760V430l90-70 90 70v330z" fill="#ffe9dd"/><path d="M400 760V560l70-50 70 50v200z" fill="#fff"/><path d="M310 360v400M140 460v300M470 510v250" stroke="#4a2545" stroke-opacity=".25" stroke-width="3"/>' );
shell( [ 'rm', '-rf', '/tmp/demo' ] );
execFileSync( 'docker', [ 'cp', '-q', covers, `${ process.env.SHOP || 'linguacart-m0' }:/tmp/demo` ] );
shell( [ 'chmod', '-R', 'a+rX', '/tmp/demo' ] );
wp( 'linguacart', 'editions', 'setup' );
wp( 'theme', 'activate', 'storefront' );
const books = JSON.parse( wp( 'eval-file', '/plugin/tests/m0/seed-demo.php', '--user=admin' ) );
shell( [ 'chown', '-R', 'www-data:www-data', '/var/www/html/wp-content/uploads' ] );

const shot = async ( page, number, clip ) => {
	await page.waitForLoadState( 'networkidle' );
	await page.screenshot( { path: `${ out }screenshot-${ number }.png`, ...( clip ? { clip } : {} ) } );
};
// The page list of the theme shows every page of the test shop, which is not what this is about.
const tidy = ( page ) => page.addStyleTag( { content: '.storefront-primary-navigation,.site-footer,#wpfooter,.storefront-sticky-add-to-cart,.storefront-product-pagination,#wp-admin-bar-updates,#toplevel_page_yith_plugin_panel,.nav-tab-wrapper a[href*="tab=ai"],.update-nag,.wrap>.notice,.woocommerce-layout__notice-list-hide,.woocommerce-layout__header{display:none!important}' } );
const visitor = await browser.newContext( { viewport: { width: 1280, height: 860 } } );
const front = await visitor.newPage();
await front.goto( `${ base }/en${ books.lighthouse.path }` );
await tidy( front );
await shot( front, 1 );
// High enough for the names under the covers.
await front.setViewportSize( { width: 1280, height: 1080 } );
await front.goto( `${ base }/fr/shop/` );
await tidy( front );
await shot( front, 2 );

const admin = await browser.newContext( { viewport: { width: 1280, height: 860 } } );
await admin.request.get( `${ base }/wp-login.php` );
await admin.request.post( `${ base }/wp-login.php`, { form: { log: 'admin', pwd: 'admin-local-only', testcookie: '1' } } );
const office = await admin.newPage();
await office.goto( `${ base }/wp-admin/post.php?post=${ books.lighthouse.id }&action=edit` );
await tidy( office );
await office.locator( '.product_data_tabs a', { hasText: 'Translations' } ).click();
await office.locator( '#woocommerce-product-data' ).evaluate( ( box ) => window.scrollTo( 0, box.getBoundingClientRect().top + window.scrollY - 60 ) );
await shot( office, 3 );
await office.goto( `${ base }/wp-admin/edit.php?post_type=product&page=linguacart-translations` );
await tidy( office );
await shot( office, 4 );
await office.goto( `${ base }/wp-admin/admin.php?page=wc-settings&tab=products&section=linguacart_editions` );
await tidy( office );
await shot( office, 5 );

const phone = await ( await browser.newContext( { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } ) ).newPage();
await phone.goto( `${ base }/en${ books.lighthouse.path }` );
await tidy( phone );
await phone.locator( '.product_title' ).evaluate( ( title ) => window.scrollTo( 0, title.getBoundingClientRect().top + window.scrollY - 330 ) );
await shot( phone, 6 );
await browser.close();
