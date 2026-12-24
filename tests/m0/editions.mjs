// M3: editions of a book as variations: setup in the admin, prices, preselection with its notice,
// conversion of existing books, and a shop without a language plugin. Prepares editions-buy.mjs.
import { base, prefixes, wp, php, shell, check, done, launch, send } from './lib.mjs';
import { languages, spoken, label, notices, choose, devices, stored, selected } from './editions-lib.mjs';

const browser = await launch();
const admin = await browser.newContext( { viewport: devices.pc.viewport } );
const office = await admin.newPage();
// Without the login page, whose script moves the focus while a field is being filled.
await admin.request.get( `${ base }/wp-login.php` );
await admin.request.post( `${ base }/wp-login.php`, { form: { log: 'admin', pwd: 'admin-local-only', testcookie: '1' } } );

// Setup in the admin: one click creates the attributes, their values and all names.
const settings = `${ base }/wp-admin/admin.php?page=wc-settings&tab=products&section=linguacart_editions`;
await office.goto( settings );
const button = office.locator( '#linguacart-create-attributes' );
const target = await button.getAttribute( 'href' );
check( 'admin: the setup needs its nonce', ( await admin.request.get( target.replace( /_wpnonce=\w+/, '_wpnonce=wrong' ) ) ).status() === 403 );
await Promise.all( [ office.waitForURL( /section=linguacart_editions/ ), button.click() ] );
await office.waitForLoadState( 'load' );
check( 'admin: the setup chooses the attribute', ( await office.locator( '#linguacart_edition_attribute option:checked' ).innerText() ) === 'Buchsprache' );
const made = JSON.parse( php( `$out = array(); foreach ( get_terms( array( 'taxonomy' => 'pa_book-language', 'hide_empty' => false ) ) as $t ) { $out[ $t->slug ] = array( $t->name, get_term_meta( $t->term_id, '_linguacart_edition_language', true ), get_term_meta( $t->term_id, '_linguacart_name_fr', true ) ); } echo wp_json_encode( $out );` ) );
check( 'admin: a value per language, named in German and translated', languages.every( ( l ) => made[ l ]?.[ 0 ] === spoken.de[ l ] && made[ l ][ 1 ] === l && made[ l ][ 2 ] === spoken.fr[ l ] ), JSON.stringify( made ) );
wp( 'linguacart', 'editions', 'setup' );
check( 'the setup can run twice', php( `echo count( wc_get_attribute_taxonomies() ) . '-' . wp_count_terms( array( 'taxonomy' => 'pa_book-language', 'hide_empty' => false ) );` ).endsWith( '-4' ) );

const books = JSON.parse( wp( 'eval-file', '/plugin/tests/m0/seed-editions.php' ) );
php( `file_put_contents( '/tmp/editions.json', '${ JSON.stringify( books ) }' );` );
const priceOf = ( id ) => php( `$v = wc_get_product( ${ id } ); echo $v->get_regular_price( 'edit' ) . '|' . $v->get_sale_price( 'edit' ) . '|' . $v->get_price( 'edit' );` );

// Prices: the same as the German edition unless an edition has its own.
const { all } = books;
check( 'price: an edition without one takes the German', priceOf( all[ 'en e-book' ] ) === '9||9', priceOf( all[ 'en e-book' ] ) );
php( `$v = wc_get_product( ${ all[ 'de e-book' ] } ); $v->set_regular_price( '10' ); $v->set_sale_price( '8' ); $v->save();` );
check( 'price: a change of the German one is passed on', languages.every( ( l ) => priceOf( all[ `${ l } e-book` ] ) === '10|8|8' ), languages.map( ( l ) => priceOf( all[ `${ l } e-book` ] ) ).join( ' ' ) );
check( 'price: only editions of the same format follow', priceOf( books.formats[ 'fr printed' ] ) === '20||20' && priceOf( books.formats[ 'fr e-book' ] ) === '10||10', `${ priceOf( books.formats[ 'fr printed' ] ) } ${ priceOf( books.formats[ 'fr e-book' ] ) }` );
const openVariations = async () => {
	await office.goto( `${ base }/wp-admin/post.php?post=${ all.id }&action=edit` );
	await office.click( '.variations_tab a' );
	await office.locator( '.woocommerce_variation' ).first().waitFor();
	await office.click( '#variable_product_options .expand_all' );
};
const row = ( id ) => office.locator( `.woocommerce_variation:has(input.variable_post_id[value="${ id }"])` );
const saveVariations = async () => {
	await Promise.all( [ office.waitForResponse( ( r ) => /load_variations/.test( r.request().postData() || '' ) ), office.click( 'button.save-variation-changes' ) ] );
	await office.locator( '.woocommerce_variation' ).first().waitFor();
	await office.waitForTimeout( 500 );
};
await openVariations();
const same = ( id ) => row( id ).locator( 'input[type="checkbox"][name^="linguacart_price"]' );
check( 'admin: the German edition has no such box, the others are ticked', ( await same( all[ 'de e-book' ] ).count() ) === 0 && await same( all[ 'fr e-book' ] ).isChecked() );
check( 'admin: attribute values are not translated', ( await row( all[ 'en e-book' ] ).locator( 'select[name^="attribute_pa_book-language"] option:checked' ).innerText() ) === 'Englisch' );
await same( all[ 'it e-book' ] ).uncheck();
await row( all[ 'it e-book' ] ).locator( 'input[name^="variable_regular_price"]' ).fill( '15' );
await row( all[ 'it e-book' ] ).locator( 'input[name^="variable_sale_price["]' ).fill( '' );
await row( all[ 'de e-book' ] ).locator( 'input[name^="variable_regular_price"]' ).fill( '9' );
await row( all[ 'de e-book' ] ).locator( 'input[name^="variable_sale_price["]' ).fill( '' );
await row( all[ 'fr e-book' ] ).locator( 'textarea[name^="linguacart_description"][name$="[fr]"]' ).fill( 'Texte de l’édition <em>française</em>.<script>x</script>' );
await saveVariations();
check( 'admin: one edition has its own price, the others follow in the same save', priceOf( all[ 'it e-book' ] ) === '15||15' && [ 'de', 'en', 'fr' ].every( ( l ) => priceOf( all[ `${ l } e-book` ] ) === '9||9' ), languages.map( ( l ) => priceOf( all[ `${ l } e-book` ] ) ).join( ' ' ) );
const described = php( `echo get_post_meta( ${ all[ 'fr e-book' ] }, '_linguacart_long_fr', true );` );
check( 'admin: descriptions of an edition are translated there, without scripts', described.includes( '<em>française</em>' ) && ! described.includes( '<script' ), described );
await Promise.all( [ office.waitForEvent( 'load' ), office.click( '#publish' ) ] );
// A variation from before the plugin: it has a price and nobody has decided yet.
php( `$v = wc_get_product( ${ all[ 'en e-book' ] } ); $v->set_regular_price( '12' ); $v->update_meta_data( '_linguacart_same_price', 'no' ); $v->save(); delete_post_meta( $v->get_id(), '_linguacart_same_price' );` );
await openVariations();
const undecided = await same( all[ 'en e-book' ] ).isChecked();
await same( all[ 'en e-book' ] ).check();
await saveVariations();
check( 'admin: the first tick of "same price" counts for a variation that has a price', ! undecided && priceOf( all[ 'en e-book' ] ) === '9||9' && await same( all[ 'en e-book' ] ).isChecked(), `${ undecided } ${ priceOf( all[ 'en e-book' ] ) }` );
// A new edition: the box is ticked from the start, and a price entered nevertheless is meant.
php( `$v = wc_get_product( ${ all[ 'en e-book' ] } ); $v->set_regular_price( '' ); $v->update_meta_data( '_linguacart_same_price', 'no' ); $v->save(); delete_post_meta( $v->get_id(), '_linguacart_same_price' );` );
await openVariations();
await row( all[ 'en e-book' ] ).locator( 'input[name^="variable_regular_price"]' ).fill( '14' );
await saveVariations();
check( 'admin: a price entered for a new edition is kept', priceOf( all[ 'en e-book' ] ) === '14||14', priceOf( all[ 'en e-book' ] ) );
await openVariations();
await same( all[ 'en e-book' ] ).check();
await saveVariations();
check( 'admin: and can follow again', priceOf( all[ 'en e-book' ] ) === '9||9', priceOf( all[ 'en e-book' ] ) );
const term = php( `echo get_term_by( 'slug', 'it', 'pa_book-language' )->term_id;` );
await office.goto( `${ base }/wp-admin/term.php?taxonomy=pa_book-language&tag_ID=${ term }&post_type=product` );
const field = office.locator( '#linguacart_edition_language' );
check( 'admin: a value shows its language', ( await field.inputValue() ) === 'it' );
for ( const value of [ '', 'it' ] ) {
	await office.goto( `${ base }/wp-admin/term.php?taxonomy=pa_book-language&tag_ID=${ term }&post_type=product` );
	await field.selectOption( value );
	await Promise.all( [ office.waitForEvent( 'load' ), office.click( '.edit-tag-actions input[type="submit"]' ) ] );
	check( `admin: the language of a value is saved (${ value || 'none' })`, php( `echo get_term_meta( ${ term }, '_linguacart_edition_language', true );` ) === value );
}

const before = stored();

// Preselection and notice, per page language.
const view = await ( await browser.newContext( { ...devices.phone, locale: 'es-ES' } ) ).newPage();
const notice = async ( page = view ) => ( await page.locator( '.linguacart-edition-notice' ).allInnerTexts() ).join( ' ' ).trim();
const open = async ( lang, slug, query = '' ) => {
	await view.goto( `${ base }${ prefixes[ lang ] }/produkt/${ slug }/${ query }` );
};
for ( const lang of languages ) {
	await open( lang, 'mehrsprachbuch' );
	check( `${ lang }: the edition of the page language is preselected, without a notice`, await selected( view ) === `${ lang } e-book` && await notice() === '', `${ await selected( view ) } ${ await notice() }` );
	const text = await view.locator( 'form.variations_form' ).innerText();
	check( `${ lang }: attribute and values are in the language`, text.includes( label[ lang ] ) && ( await view.locator( 'select[name="attribute_pa_book-language"] option' ).allInnerTexts() ).includes( spoken[ lang ].fr ), text );

	await open( lang, 'nurdeutsch' );
	const said = await notice();
	check( `${ lang }: a German book preselects German and keeps the default format`, await selected( view ) === 'de printed', await selected( view ) );
	check( `${ lang }: ${ lang === 'de' ? 'no notice' : 'a notice names the German edition' }`, lang === 'de' ? said === '' : said.includes( notices[ lang ] ) && said.includes( spoken[ lang ].de ), said );

	await open( lang, 'nurfranz' );
	const none = await notice();
	check( `${ lang }: a French book ${ lang === 'fr' ? 'is preselected' : 'preselects nothing and says so' }`, lang === 'fr' ? await selected( view ) === 'fr e-book' && none === '' : ( await selected( view ) ).startsWith( ' ' ) && none.includes( choose[ lang ] ), `${ await selected( view ) } ${ none }` );
}
await open( 'en', 'mehrsprachbuch' );
await view.locator( '.woocommerce-variation-description' ).filter( { hasText: 'Text of the English edition.' } ).waitFor( { timeout: 10000 } ).catch( () => {} );
check( 'en: the description of the edition is translated', ( await view.locator( '.woocommerce-variation-description' ).innerText() ).includes( 'Text of the English edition.' ) );
await open( 'en', 'formatbuch' );
check( 'en: without a printed English edition the e-book is preselected', await selected( view ) === 'en e-book', await selected( view ) );
await open( 'fr', 'formatbuch' );
check( 'fr: the default format is kept', await selected( view ) === 'fr printed', await selected( view ) );
await open( 'it', 'nurdeutsch', '?attribute_pa_book-language=de&attribute_pa_format=e-book' );
check( 'it: an address that names the edition wins', await selected( view ) === 'de e-book' && ( await notice() ).includes( spoken.it.de ), `${ await selected( view ) } ${ await notice() }` );

wp( 'option', 'update', 'linguacart_edition_fallback', 'none' );
await open( 'en', 'nurdeutsch' );
check( 'setting: nothing is preselected, with a notice', await selected( view ) === ' printed' && ( await notice() ).includes( choose.en ), `${ await selected( view ) } ${ await notice() }` );
wp( 'option', 'delete', 'linguacart_edition_fallback' );
php( `LinguaCart\\ShopTexts::save( 'edition_preselected', 'en', 'Only in {edition} so far.' );` );
await open( 'en', 'nurdeutsch' );
check( 'the shop can write the notice itself', await notice() === 'Only in German so far.', await notice() );
php( `LinguaCart\\ShopTexts::save( 'edition_preselected', 'en', '' );` );

const api = async ( path, options ) => ( await send( path, options ) ).json();
const listed = ( await api( '/wp-json/wc/store/v1/products?slug=mehrsprachbuch&lang=fr' ) ).find( ( p ) => p.type === 'variable' );
check( 'Store API: the edition of the language is the default', listed.attributes.find( ( a ) => a.taxonomy === 'pa_book-language' ).terms.find( ( t ) => t.default )?.slug === 'fr', JSON.stringify( listed.attributes ) );
const nonce = await ( await admin.request.get( `${ base }/wp-admin/admin-ajax.php?action=linguacart_test_nonce&for=wp_rest` ) ).text();
const raw = await ( await admin.request.get( `${ base }/wp-json/wc/v3/products/${ books.formats.id }?lang=en`, { headers: { 'X-WP-Nonce': nonce } } ) ).json();
check( 'wc/v3 keeps the stored defaults', JSON.stringify( ( raw.default_attributes || [] ).map( ( a ) => a.option ).sort() ) === JSON.stringify( [ 'Französisch', 'Gedrucktes Buch' ] ) || JSON.stringify( ( raw.default_attributes || [] ).map( ( a ) => a.option ).sort() ) === JSON.stringify( [ 'fr', 'printed' ] ), JSON.stringify( raw.default_attributes ) );
const found = php( `$e = linguacart_get_edition( ${ books.formats.id }, 'fr', array( 'pa_format' => 'e-book' ) ); echo $e->get_id() . ' ' . linguacart_edition_language( $e ) . ' ' . var_export( linguacart_get_edition( ${ books.formats.id }, 'it' ), true );` );
check( 'other plugins find the edition of a language', found === `${ books.formats[ 'fr e-book' ] } fr NULL`, found );

check( 'views in all languages changed no product and no term', stored() === before );

// A simple book becomes one with editions, and back.
const snapshot = () => php( `
	wp_cache_flush(); $m = get_post_meta( ${ books.simple } ); ksort( $m ); $p = wc_get_product( ${ books.simple } );
	echo wp_json_encode( array( $p->get_type(), $m, wp_get_object_terms( ${ books.simple }, get_object_taxonomies( 'product' ), array( 'fields' => 'slugs' ) ), get_post_field( 'post_content', ${ books.simple } ) ) );` );
const cli = ( ...args ) => {
	try {
		return wp( 'linguacart', 'editions', ...args );
	} catch ( error ) {
		return `failed: ${ error.stdout }`;
	}
};
shell( [ 'sh', '-c', `echo '<?php add_filter( "linguacart_edition_meta_keys", fn( $k ) => array_merge( $k, array( "_test_release" ) ) );' > /var/www/html/wp-content/mu-plugins/release.php` ] );
const simple = snapshot();
const id = String( books.simple );
check( 'convert: without --apply nothing changes', cli( 'convert', id, '--language=de', '--attributes=pa_format=e-book' ).includes( 'disappear from carts' ) && snapshot() === simple );
check( 'convert: an unknown format is refused', cli( 'convert', id, '--language=de', '--attributes=pa_format=none', '--apply' ).startsWith( 'failed' ) && snapshot() === simple );
check( 'convert: works', cli( 'convert', id, '--language=de', '--attributes=pa_format=e-book', '--apply' ).includes( 'converted' ) );
const edition = JSON.parse( php( `$p = wc_get_product( ${ id } ); $v = wc_get_product( $p->get_children()[0] ); echo wp_json_encode( array( $p->get_type(), $p->get_sku(), $p->get_price(), $p->get_slug(), $v->get_sku(), $v->get_global_unique_id(), $v->get_regular_price(), $v->get_price(), $v->get_stock_quantity(), $v->get_download_limit(), count( $v->get_downloads() ), $v->is_virtual(), get_post_meta( $v->get_id(), '_test_release', true ), get_post_meta( ${ id }, '_test_release', true ) ) );` ) );
check( 'convert: the edition has what was sold, the product keeps its address', JSON.stringify( edition ) === JSON.stringify( [ 'variable', '', '11', 'altbuch', 'ALT-1', '9780000000002', '12', '11', 5, 3, 1, true, { date: '2027-01-01', note: 'a "b" \\ c' }, '' ] ), JSON.stringify( edition ) );
await open( 'de', 'altbuch' );
check( 'convert: the book can be chosen in the shop', await selected( view ) === 'de e-book', await selected( view ) );
check( 'restore: works', cli( 'restore', id ).includes( 'Nothing changed' ) && cli( 'restore', id, '--apply' ).includes( 'simple again' ) );
check( 'restore: everything is as before', snapshot() === simple, `${ snapshot() }\n${ simple }` );
check( 'restore: refuses other products', cli( 'restore', String( all.id ), '--apply' ).startsWith( 'failed' ) );
cli( 'convert', id, '--language=de', '--attributes=pa_format=e-book', '--apply' );
php( `$o = wc_create_order(); $o->add_product( wc_get_product( wc_get_product( ${ id } )->get_children()[0] ) ); $o->save();` );
check( 'restore: refuses once an edition is part of an order', cli( 'restore', id, '--apply' ).startsWith( 'failed' ) && php( `echo wc_get_product( ${ id } )->get_type();` ) === 'variable' );
shell( [ 'rm', '/var/www/html/wp-content/mu-plugins/release.php' ] );
for ( const [ name, ok, detail ] of JSON.parse( wp( 'eval-file', '/plugin/tests/m0/conversion-aborts.php' ).trim().split( '\n' ).pop() ) ) {
	check( `conversion: ${ name }`, ok, JSON.stringify( detail ).slice( 0, 3000 ) );
}

// Editions work without a language plugin: the language of the site is preselected.
wp( 'plugin', 'deactivate', 'polylang' );
try {
	await view.goto( `${ base }/produkt/mehrsprachbuch/` );
	check( 'without Polylang the language of the site is preselected', await selected( view ) === 'de e-book' && await notice() === '', await selected( view ) );
	await office.goto( settings );
	check( 'without Polylang the settings are there', ( await office.locator( '#linguacart_edition_attribute option:checked' ).innerText() ) === 'Buchsprache' );
} finally {
	wp( 'plugin', 'activate', 'polylang' );
	php( `delete_option('rewrite_rules');` );
}
const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
await browser.close();
done();
