// Checks the translated content (stage M1) against the shop started by serve.sh.
import { chromium } from 'playwright';
import { execFileSync, spawnSync } from 'node:child_process';

const base = `http://127.0.0.1:${ process.env.PORT || 8377 }`;
const results = [];
const check = ( name, ok, detail = '' ) => {
	results.push( ok );
	console.log( `${ ok ? 'PASS' : 'FAIL' } ${ name }${ ok || ! detail ? '' : ' -> ' + detail }` );
};
const inContainer = ! spawnSync( 'docker', [ '--version' ] ).error;
const shell = ( command ) => {
	const [ program, ...args ] = inContainer ? [ 'docker', 'exec', 'linguacart-m0', ...command ] : command;
	return execFileSync( program, args, { stdio: [ 'ignore', 'pipe', 'ignore' ] } ).toString();
};
const wp = ( code ) => shell( [ 'wp', '--allow-root', '--path=/var/www/html', 'eval', code ] );
const seed = JSON.parse( shell( [ 'cat', '/tmp/seed.json' ] ) );

const browser = await chromium.launch( process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {} );
const page = await browser.newPage();
const text = async ( selector ) => ( await page.locator( selector ).allTextContents() ).join( ' | ' ).replace( /\s+/g, ' ' ).trim();
const see = async ( label, selector, expected ) => {
	const actual = await text( selector );
	check( label, actual.includes( expected ), `"${ actual }"` );
};

// What the product page of the book shows per language. Italian has no translation at all,
// French only a title: both fall back to German.
const german = {
	title: 'Testbuch',
	short: 'Kurztext zum Testbuch.',
	long: 'Langtext zum Testbuch.',
	category: 'Testromane',
	tag: 'Testreihe',
	attribute: 'Buchsprache',
	alt: 'Titelbild des Testbuchs',
};
const expected = {
	'': german,
	'/en': {
		title: 'Test book',
		short: 'Short text of the test book.',
		long: 'Long text of the test book.',
		category: 'Test novels',
		tag: 'Test series',
		attribute: 'Book language',
		alt: 'Cover of the test book',
	},
	'/fr': { ...german, title: 'Livre d’essai' },
	'/it': german,
};
for ( const [ prefix, want ] of Object.entries( expected ) ) {
	const where = `${ prefix }/produkt/testbuch/`;
	await page.goto( base + where );
	await see( `${ where } heading`, 'h1', want.title );
	check( `${ where } document title`, ( await page.title() ).startsWith( want.title ), await page.title() );
	await see( `${ where } short description`, '.summary, .wp-block-woocommerce-product-summary, .wp-block-post-excerpt', want.short );
	await see( `${ where } long description`, '.woocommerce-Tabs-panel--description, .wp-block-woocommerce-product-details', want.long );
	await see( `${ where } category`, 'a[href*="/kategorie/testromane/"]', want.category );
	await see( `${ where } tag`, 'a[href*="/schlagwort/testreihe/"]', want.tag );
	await see( `${ where } attribute name`, 'label[for="buchsprache"]', want.attribute );
	const alts = await page.locator( '.woocommerce-product-gallery img, .wc-block-product-gallery img, .wp-block-woocommerce-product-image-gallery img' ).evaluateAll( ( images ) => images.map( ( i ) => i.alt ) );
	check( `${ where } image alternative text`, alts.includes( want.alt ), JSON.stringify( alts ) );
}

await page.goto( `${ base }/en/shop/` );
await see( '/en/shop/ lists the translated title', 'main', 'Test book' );
await page.goto( `${ base }/en/kategorie/testromane/` );
await see( '/en/kategorie/testromane/ heading', 'h1', 'Test novels' );
await see( '/en/kategorie/testromane/ description', 'main', 'Novels made up for tests.' );
await page.goto( `${ base }/kategorie/testromane/` );
await see( '/kategorie/testromane/ description stays German', 'main', 'Erfundene Romane.' );

await page.goto( `${ base }/en/produkt/testheft/` );
await see( 'global attribute label', '.woocommerce-product-attributes, .wp-block-woocommerce-product-details', 'Binding' );
await see( 'global attribute term', '.woocommerce-product-attributes, .wp-block-woocommerce-product-details', 'Hardcover' );
await page.goto( `${ base }/produkt/testheft/` );
await see( 'global attribute stays German', '.woocommerce-product-attributes, .wp-block-woocommerce-product-details', 'Einband' );

// Store API: what cart and checkout blocks show.
const api = `${ base }/wp-json/wc/store/v1`;
const listed = async ( lang ) => ( await ( await fetch( `${ api }/products?slug=testbuch&lang=${ lang }` ) ).json() )[ 0 ];
const en = await listed( 'en' );
check( 'Store API: name', en.name === 'Test book', en.name );
check( 'Store API: short description', en.short_description.includes( 'Short text of the test book.' ), en.short_description );
check( 'Store API: description', en.description.includes( 'Long text of the' ), en.description );
check( 'Store API: image alternative text', en.images[ 0 ]?.alt === 'Cover of the test book', en.images[ 0 ]?.alt );
check( 'Store API: category', en.categories[ 0 ]?.name === 'Test novels', en.categories[ 0 ]?.name );
check( 'Store API: German stays', ( await listed( 'de' ) ).name === 'Testbuch' );
const cart = await fetch( `${ api }/cart?lang=en` );
const headers = { Nonce: cart.headers.get( 'nonce' ), 'Cart-Token': cart.headers.get( 'cart-token' ), 'Content-Type': 'application/json' };
const added = await ( await fetch( `${ api }/cart/add-item?lang=en`, { method: 'POST', headers, body: JSON.stringify( { id: seed.variations[ 'Deutsch E-Book' ], quantity: 1 } ) } ) ).json();
const item = added.items?.[ 0 ];
check( 'Store API: cart line name', item?.name.startsWith( 'Test book' ), item?.name ?? JSON.stringify( added ) );
check( 'Store API: cart line attribute name', item?.variation.some( ( v ) => v.attribute === 'Book language' ), JSON.stringify( item?.variation ) );

// Other REST requests keep the original, so that editing never picks up a translation.
const core = await ( await fetch( `${ base }/wp-json/wp/v2/product_cat/${ seed.category }?lang=en` ) ).json();
check( 'wp/v2 keeps the original category name', core.name === 'Testromane', core.name );

// Saving a term while another language is active must not store the translation.
const stored = wp( `PLL()->curlang = PLL()->model->get_language('en'); wp_update_term(${ seed.category }, 'product_cat', array()); global $wpdb; echo $wpdb->get_var("SELECT name FROM $wpdb->terms WHERE term_id = ${ seed.category }");` );
check( 'saving a term in another language keeps the original name', stored === 'Testromane', stored );

// Translated values never end up in the original data.
const english = `PLL()->curlang = PLL()->model->get_language('en'); global $wpdb;`;
const row = ( id ) => wp( `global $wpdb; echo json_encode($wpdb->get_row("SELECT post_title, post_excerpt FROM $wpdb->posts WHERE ID = ${ id }"));` );
const originals = [
	[ 'global attribute variation', seed.bound, 'varbuch', 'Varbuch - Festeinband', 'Einband: Festeinband' ],
	[ 'book variation', seed.variations[ 'Deutsch E-Book' ], 'testbuch', 'Testbuch - Deutsch, E-Book', 'Buchsprache: Deutsch, Format: E-Book' ],
];
for ( const [ label, id, path, title, summary ] of originals ) {
	const before = JSON.stringify( { post_title: title, post_excerpt: summary } );
	await page.goto( `${ base }/en/produkt/${ path }/` );
	check( `${ label }: stored texts stay German after English page views`, row( id ) === before, row( id ) );
	wp( `${ english } $v = wc_get_product(${ id }); wc_update_product_stock($v, 7, 'set'); $v = wc_get_product(${ id }); $v->set_menu_order(3); $v->save();` );
	check( `${ label }: stored texts unchanged by a stock change and a save in English`, row( id ) === before, `${ before } / ${ row( id ) }` );
}
const variationName = wp( `${ english } echo wc_get_product(${ seed.bound })->get_name();` );
check( 'a variation is still named in the language of the page', variationName === 'Var book - Hardcover', variationName );

const storedName = ( id ) => wp( `global $wpdb; echo $wpdb->get_var("SELECT name FROM $wpdb->terms WHERE term_id = ${ id }");` );
wp( `${ english } wp_update_term(${ seed.crime }, 'product_cat', array('description' => 'x'));` );
check( 'saving a category with & in another language keeps the original name', storedName( seed.crime ) === 'Romane &amp; Krimis', storedName( seed.crime ) );

const cached = wp( `${ english } $a = array('fields' => 'names'); $en = wc_get_product_terms(${ seed.book }, 'product_cat', $a); PLL()->curlang = PLL()->model->get_language('de'); echo json_encode(array($en, wc_get_product_terms(${ seed.book }, 'product_cat', $a)));` );
check( 'cached term lists do not carry a language over', cached === '[["Test novels"],["Testromane"]]', cached );

const created = wp( `${ english } $GLOBALS['post'] = get_post(${ seed.book }); $p = new WC_Product_Simple(); $p->set_name('Testbuch'); $p->save(); $s = get_post($p->get_id()); echo json_encode(array($s->post_title, $s->post_content, $s->post_excerpt)); wp_delete_post($p->get_id(), true);` );
check( 'a new product takes nothing from the current one', created === '["Testbuch","",""]', created );

const foreign = wp( `${ english } $GLOBALS['post'] = get_post(${ seed.book }); update_post_meta(${ seed.simple }, '_linguacart_short_en', 'Only here'); $GLOBALS['post'] = get_post(${ seed.simple }); echo json_encode(apply_filters('woocommerce_short_description', '')); delete_post_meta(${ seed.simple }, '_linguacart_short_en');` );
check( 'an empty foreign text gets no translation', foreign === '""', foreign );

// The fields in the admin: save French texts and see them in the shop.
await page.goto( `${ base }/wp-login.php` );
await page.fill( '#user_login', 'admin' );
await page.fill( '#user_pass', 'admin-local-only' );
await Promise.all( [ page.waitForURL( /wp-admin/ ), page.click( '#wp-submit' ) ] );

const save = async ( selector ) => {
	await Promise.all( [ page.waitForEvent( 'load' ), page.click( selector ) ] );
};
const fill = async ( name, value ) => {
	const field = page.locator( `[name="${ name }"]` );
	if ( await field.count() ) {
		await field.fill( value );
	} else {
		check( `admin field ${ name } exists`, false );
	}
};

await page.goto( `${ base }/wp-admin/post.php?post=${ seed.simple }&action=edit` );
check( 'admin product title is not translated', ( await page.inputValue( '#title' ) ) === 'Testheft' );
const tab = page.locator( '.linguacart_tab a' );
check( 'product has a Translations tab', ( await tab.count() ) === 1 );
if ( await tab.count() ) {
	await tab.click();
	await fill( 'linguacart[title][fr]', 'Cahier d’essai "A" \\ B' );
	await fill( 'linguacart[short][fr]', 'Texte court <script>alert(1)</script><em>du cahier</em>.' );
	await fill( 'linguacart[long][fr]', 'Texte long du cahier.' );
	await save( '#publish' );
}
await page.goto( `${ base }/wp-admin/post.php?post=${ seed.simple }&action=edit` );
const kept = page.locator( '[name="linguacart[title][fr]"]' );
check( 'the saved title is shown again, quotes and backslash intact', ( await kept.count() ) === 1 && ( await kept.inputValue() ) === 'Cahier d’essai "A" \\ B' );
const storedShort = await page.locator( '[name="linguacart[short][fr]"]' ).inputValue().catch( () => '' );
check( 'scripts are removed from translations, other markup stays', storedShort.includes( '<em>du cahier</em>' ) && ! storedShort.includes( '<script' ), storedShort );
await page.goto( `${ base }/fr/produkt/testheft/` );
await see( 'French title from the admin', 'h1', 'Cahier d’essai' );
await see( 'French long description from the admin', '.woocommerce-Tabs-panel--description, .wp-block-woocommerce-product-details', 'Texte long du cahier.' );
await see( 'French short description from the admin', '.wp-block-post-excerpt, .woocommerce-product-details__short-description', 'du cahier.' );

await page.goto( `${ base }/wp-admin/post.php?post=${ seed.book }&action=edit` );
if ( await tab.count() ) {
	await tab.click();
	const alt = page.locator( 'input[name^="linguacart[alt]"][name$="[fr]"]' );
	check( 'the product tab offers the image alternative text', ( await alt.count() ) === 1 );
	if ( await alt.count() ) {
		await alt.fill( 'Couverture du livre d’essai' );
	}
	await fill( 'linguacart[attribute][buchsprache][fr]', 'Langue du livre' );
	await save( '#publish' );
}
await page.goto( `${ base }/fr/produkt/testbuch/` );
await see( 'French attribute name from the admin', 'label[for="buchsprache"]', 'Langue du livre' );
const alts = await page.locator( 'img' ).evaluateAll( ( images ) => images.map( ( i ) => i.alt ) );
check( 'French alternative text from the admin', alts.includes( 'Couverture du livre d’essai' ), JSON.stringify( alts ) );

await page.goto( `${ base }/wp-admin/term.php?taxonomy=product_cat&tag_ID=${ seed.category }` );
check( 'admin category name is not translated', ( await page.inputValue( '#name' ) ) === 'Testromane' );
await fill( 'linguacart[name][it]', 'Romanzi di prova' );
await fill( 'linguacart[description][it]', 'Romanzi inventati.' );
await save( '.edit-tag-actions input[type="submit"]' );
await page.goto( `${ base }/it/kategorie/testromane/` );
await see( 'Italian category name from the admin', 'h1', 'Romanzi di prova' );
await see( 'Italian category description from the admin', 'main', 'Romanzi inventati.' );

const attributeId = wp( `echo wc_attribute_taxonomy_id_by_name('einband');` );
await page.goto( `${ base }/wp-admin/edit.php?post_type=product&page=product_attributes&edit=${ attributeId }` );
await fill( 'linguacart[label][fr]', 'Reliure' );
await save( '#submit, button[name="save_attribute"]' );
await page.goto( `${ base }/fr/produkt/testheft/` );
await see( 'French global attribute name from the admin', '.woocommerce-product-attributes, .wp-block-woocommerce-product-details', 'Reliure' );

// An attribute name with an umlaut: entered in the German admin, shown in French.
await page.goto( `${ base }/wp-admin/post.php?post=${ seed.simple }&action=edit` );
await tab.click();
const size = page.locator( 'input[aria-label="Attribute “Größe”"][name$="[fr]"]' );
check( 'the product tab offers the attribute with an umlaut', ( await size.count() ) === 1 );
if ( await size.count() ) {
	await size.fill( 'Taille' );
	await save( '#publish' );
}
await page.goto( `${ base }/fr/produkt/testheft/` );
await see( 'French name of the attribute with an umlaut', '.woocommerce-product-attributes, .wp-block-woocommerce-product-details', 'Taille' );

// Without the language plugin the shop answers with the original texts.
const plugin = ( action ) => shell( [ 'wp', '--allow-root', '--path=/var/www/html', 'plugin', action, 'polylang' ] );
plugin( 'deactivate' );
try {
	const alone = await fetch( `${ base }/produkt/testbuch/` );
	const html = await alone.text();
	check( 'without Polylang the product page works', alone.status === 200 && html.includes( 'Testbuch' ), String( alone.status ) );
} finally {
	plugin( 'activate' );
}

await browser.close();

const log = wp( `echo file_exists('/tmp/debug.log') ? file_get_contents('/tmp/debug.log') : '';` );
const ours = log.split( '\n' ).filter( ( line ) => /linguacart/i.test( line ) );
check( 'no PHP messages from the plugin', ours.length === 0, ours.slice( 0, 3 ).join( ' ' ) );

const failed = results.filter( ( ok ) => ! ok ).length;
console.log( `${ results.length - failed } passed, ${ failed } failed` );
process.exit( failed ? 1 : 0 );
