// Drafts from DeepL, against a stand-in: nothing without a key, nothing in the shop before approval,
// no translation replaced. Leaves the shop as it found it.
import { base, wp, php, shell, check, done, launch, signIn, get, h1, englishAdmin } from './lib.mjs';

const restoreLocale = englishAdmin();
check( 'CLI and admin reports use English', php( `echo get_locale(), '|', get_user_locale( 1 );` ) === 'en_US|en_US' );
shell( [ 'sh', '-c', 'cp /plugin/tests/m0/deepl-fake.php /var/www/html/wp-content/mu-plugins/ && rm -f /tmp/deepl.jsonl /tmp/deepl-status' ] );
const catalog = `$p = new \\LinguaCart\\PolylangProvider(); $c = new \\LinguaCart\\Catalog( $p, new \\LinguaCart\\TextsPage( $p, new \\LinguaCart\\ShopTexts( $p ) ) );`;
// Keep the products of earlier scripts out of the paged queue and restore their missing texts at the end.
php( `${ catalog } $filled = array();
	foreach ( iterator_to_array( $c->entries( true ), false ) as $e ) { foreach ( $c->missing( $e ) as $l ) { $c->save( $e, $l, 'x' ); $filled[] = array( $e, $l ); } }
	update_option( 'drafts_test_initial', $filled, false );` );
php( `$before = array(); foreach ( array( 'manufacturer', 'responsible', 'safety' ) as $field ) {
	$key = LinguaCart\\Details::key( $field ); $before[ $key ] = array( get_option( $key, null ), array() );
	foreach ( array( 'en', 'fr', 'it' ) as $l ) { $before[ $key ][1][ $l ] = LinguaCart\\ShopTexts::translation( $key, $l ); LinguaCart\\ShopTexts::save( $key, $l, '' ); }
	update_option( $key, 'safety' === $field ? 'SAFETY-INFORMATION SHOP' : "PRIVATE-SHOP-$field" );
} update_option( 'drafts_test_contact_defaults', $before, false );` );
const id = Number( php( `$p = new WC_Product_Simple(); $p->set_name( 'Entwurfsbuch' ); $p->set_slug( 'entwurfsbuch' ); $p->set_regular_price( '5' );
	$p->set_short_description( 'Kurz <strong>und</strong> gut [gallery] für {name}. %1$s %d.' ); $p->save(); echo $p->get_id();` ) );
php( `LinguaCart\\Translations::save_post( ${ id }, 'title', 'fr', 'Livre à la main' );` );
const contactBook = JSON.parse( php( `$p = new WC_Product_Variable(); $p->set_name( 'Kontaktausgaben' ); $p->save();
	$v = new WC_Product_Variation(); $v->set_parent_id( $p->get_id() ); $v->set_regular_price( '5' ); $v->save();
	foreach ( array( ${ id }, $v->get_id() ) as $object ) {
		LinguaCart\\Details::save( $object, 'manufacturer', '', "PRIVATE-MANUFACTURER $object\\nPerson and address" );
		LinguaCart\\Details::save( $object, 'responsible', '', "PRIVATE-RESPONSIBLE $object\\nPerson and address" );
		LinguaCart\\Details::save( $object, 'safety', '', "SAFETY-INFORMATION $object" );
	}
	echo wp_json_encode( array( $p->get_id(), $v->get_id() ) );` ) );
const requests = () => shell( [ 'sh', '-c', 'cat /tmp/deepl.jsonl 2>/dev/null || true' ] ).split( '\n' ).filter( Boolean ).map( JSON.parse );
const meta = ( field ) => php( `echo get_post_meta( ${ id }, '_linguacart_${ field }', true );` );
const clean = ( value, kind ) => php( `echo LinguaCart\\Translations::clean( base64_decode( '${ Buffer.from( value ).toString( 'base64' ) }' ), '${ kind }' );` );

const browser = await launch();
const page = await browser.newPage();
await signIn( page );
const admin = `${ base }/wp-admin/edit.php?post_type=product&page=linguacart-drafts`;
const click = async ( selector ) => {
	await Promise.all( [ page.waitForNavigation(), page.click( selector ) ] );
};
const row = ( field, language ) => page.locator( '#linguacart-drafts tbody tr' ).filter( { hasText: `entwurfsbuch, ${ field }, ${ language }` } );

await page.goto( admin );
check( 'without a key there is no button to create drafts', 0 === await page.locator( '#linguacart-make' ).count() && 0 === requests().length );

// CSV addresses and bracketed prose can be approved; real shortcode tags and attributes must stay.
const flagPlugin = '/var/www/html/wp-content/mu-plugins/linguacart-test-flag.php';
shell( [ 'sh', '-c', 'printf %s "$1" > "$2"', 'sh', "<?php add_shortcode( 'flag', '__return_empty_string' ); add_shortcode( 'button', '__return_empty_string' );", flagPlugin ] );
const buttons = [ '[button label="Mehr >>"]', '[button title="[1]"]', '[button text="<b>Los</b>"]', "[button label='Mehr >>']", "[button title='[1]']", "[button text='<b>Los</b>']" ];
const buttonText = ` ${ buttons.join( ' ' ) }`;
const csvTitles = {
	de: 'CSV [Band 1] [Neu] [siehe oben] [See above] [Neu!] [noch ein Hinweis]',
	en: 'CSV [Volume 1] [New] [see above] [See below] [New!] [another note]',
	fr: 'CSV [tome 1] [Nouveau] [voir plus haut] [Voir ci-dessus] [Nouveau !] [encore une note]',
};
const csvBook = Number( php( `$p = new WC_Product_Simple(); $p->set_name( '${ csvTitles.de }' ); $p->set_slug( 'lc-csv-nonlatin' ); $p->set_regular_price( '5' );
	$p->set_short_description( '[gallery] [gallery ids="1,2"] [caption]Inhalt[/caption] [flag en] [flag 7] [lc_pair]Inhalt[/lc_pair] [lc_named lang="en"] [lc_empty /] {name} %1$s %d' . base64_decode( '${ Buffer.from( buttonText ).toString( 'base64' ) }' ) ); echo $p->save();` ) );
const addresses = { en: 'книга', fr: 'كتاب', it: 'ספר' };
const csvShort = '[gallery] [gallery ids="1,2"] [caption]Contenu[/caption] [flag en] [flag 7] [lc_pair]Contenu[/lc_pair] [lc_named lang="en"] [lc_empty /] {name} %1$s %d' + buttonText;
const csvValues = Buffer.from( JSON.stringify( { slug: addresses, title: { en: csvTitles.en, fr: csvTitles.fr }, short: { fr: csvShort } } ) ).toString( 'base64' );
const csvImport = JSON.parse( php( `${ catalog }
	$stream = fopen( '/tmp/drafts-regressions.csv', 'w' );
	fputcsv( $stream, array( 'type', 'id', 'field', 'reference', 'original', 'text_en', 'text_fr', 'text_it', 'end' ), ',', '"', '' );
	foreach ( json_decode( base64_decode( '${ csvValues }' ), true ) as $field => $values ) {
		$e = $c->find( 'product', ${ csvBook }, $field );
		fputcsv( $stream, array( 'product', ${ csvBook }, $field, $e['reference'], $e['original'], $values['en'] ?? '', $values['fr'] ?? '', $values['it'] ?? '', 'end' ), ',', '"', '' );
	}
	fclose( $stream );
	echo wp_json_encode( ( new LinguaCart\\TranslationFile( $c ) )->import( '/tmp/drafts-regressions.csv', true, null, true ) );
	unlink( '/tmp/drafts-regressions.csv' );` ) );
check( 'CSV imports queue non-Latin addresses and bracketed texts without publishing them', csvImport.changed.length === 6 && csvImport.problems.length === 0 && php( `echo LinguaCart\\Translations::post( ${ csvBook }, 'slug', 'en' );` ) === '', JSON.stringify( csvImport ) );
const csvRow = ( field, language ) => page.locator( '#linguacart-drafts tbody tr' ).filter( { hasText: `lc-csv-nonlatin, ${ field }, ${ language }` } );
await page.goto( admin );
for ( const [ language, address ] of Object.entries( addresses ) ) {
	const line = csvRow( 'slug', language );
	check( `CSV address ${ address } is encoded and has no placeholder warning`, await line.locator( 'textarea' ).inputValue() === encodeURIComponent( address ).toLowerCase() && await line.locator( 'p[style*="color"]' ).count() === 0 );
}
check( 'translated bracketed prose has no placeholder warning', await csvRow( 'title', 'fr' ).locator( 'p[style*="color"]' ).count() === 0 );
for ( const language of [ 'en', 'fr' ] ) {
	check( `translated bracket words, sentences and punctuation (${ language }) have no warning and their own accessible names`, await csvRow( 'title', language ).locator( 'p[style*="color"]' ).count() === 0 && ( await csvRow( 'title', language ).locator( 'textarea' ).getAttribute( 'aria-label' ) ).includes( language ) && ( await csvRow( 'title', language ).locator( 'input' ).getAttribute( 'aria-label' ) ).includes( language ) );
}
const shortcodeId = await csvRow( 'short', 'fr' ).locator( 'input' ).getAttribute( 'value' );
const shortcodeNonce = await page.locator( 'form:has([name="approve"]) [name="_wpnonce"]' ).inputValue();
check( 'quoted shortcode values containing angles, brackets and HTML have no warning when unchanged', await csvRow( 'short', 'fr' ).locator( 'p[style*="color"]' ).count() === 0 );
for ( const value of [ csvShort.replace( '[gallery] ', '' ), csvShort.replace( 'ids="1,2"', 'ids="2,3"' ), csvShort.replace( '[/caption]', '' ), csvShort.replace( '[flag en]', '[flag fr]' ), csvShort.replace( '[flag en]', '[other en]' ), csvShort.replace( '[flag en]', '' ), csvShort.replace( '[flag 7]', '[flag 8]' ), csvShort.replace( '[lc_pair]', '' ), csvShort.replace( '[/lc_pair]', '' ), csvShort.replace( 'lang="en"', 'lang="fr"' ), csvShort.replace( '[lc_empty /]', '' ), ...buttons.flatMap( ( button ) => [ csvShort.replace( button, '' ), csvShort.replace( button, button.replace( /Mehr|1|Los/, 'Changed' ) ) ] ) ] ) {
	await page.request.post( `${ base }/wp-admin/admin-post.php`, { form: { action: 'linguacart_review_drafts', _wpnonce: shortcodeNonce, 'take[]': shortcodeId, [ `text[${ shortcodeId }]` ]: value } } );
	const kept = JSON.parse( php( `echo wp_json_encode( get_option( 'linguacart_drafts' )['${ shortcodeId }'] );` ) );
	check( `CSV approval still refuses changed shortcode syntax: ${ value }`, kept.draft === clean( value, 'html' ) && php( `echo LinguaCart\\Translations::post( ${ csvBook }, 'short', 'fr' );` ) === '' );
	await page.goto( admin );
	check( 'a changed shortcode also shows the red warning', await csvRow( 'short', 'fr' ).locator( 'p[style*="color"]' ).count() === 1 );
}
await csvRow( 'short', 'fr' ).locator( 'textarea' ).fill( csvShort );
await page.locator( '#linguacart-drafts input[type="checkbox"]' ).evaluateAll( ( boxes ) => boxes.forEach( ( box ) => ( box.checked = true ) ) );
await click( '#approve' );
for ( const [ language, address ] of Object.entries( addresses ) ) {
	check( `CSV address ${ address } can be approved and is stored`, php( `echo LinguaCart\\Translations::post( ${ csvBook }, 'slug', '${ language }' );` ) === encodeURIComponent( address ).toLowerCase() && await csvRow( 'slug', language ).count() === 0 );
}
for ( const language of [ 'en', 'fr' ] ) {
	check( `translated bracket words, sentences and punctuation (${ language }) can be approved and are stored`, php( `echo LinguaCart\\Translations::post( ${ csvBook }, 'title', '${ language }' );` ) === clean( csvTitles[ language ], 'text' ) && await csvRow( 'title', language ).count() === 0 );
}
check( 'unchanged shortcodes can be approved', php( `echo LinguaCart\\Translations::post( ${ csvBook }, 'short', 'fr' );` ) === clean( csvShort, 'html' ) && await page.locator( '#linguacart-drafts tbody tr' ).count() === 0 );
php( `wp_delete_post( ${ csvBook }, true );` );
shell( [ 'rm', flagPlugin ] );

await page.fill( 'input[name="key"]', 'test-key:fx' );
await click( '#save' );
check( 'the key is saved and not shown again', 'test-key:fx' === php( `echo get_option( 'linguacart_deepl_key' );` ) && ! ( await page.content() ).includes( 'test-key' ) );
check( 'the key is not loaded with every page', 'no' === php( `global $wpdb; echo in_array( $wpdb->get_var( "SELECT autoload FROM {$wpdb->options} WHERE option_name = 'linguacart_deepl_key'" ), array( 'no', 'off' ), true ) ? 'no' : 'yes';` ) );

shell( [ 'sh', '-c', 'echo 456 > /tmp/deepl-status' ] );
await click( '#linguacart-make' );
check( 'a used-up plan is told, nothing is drafted, one request only', ( await page.locator( '#linguacart-drafts-result' ).textContent() ).includes( 'Fake failure' ) && 0 === await page.locator( '#linguacart-drafts' ).count() && 1 === requests().length );
shell( [ 'sh', '-c', 'rm /tmp/deepl-status /tmp/deepl.jsonl' ] );

// Runs until the new product has had its turn, older missing texts come first.
for ( let run = 0; run < 30 && ! await row( 'title', 'en' ).count(); run++ ) {
	if ( ! await page.locator( '#linguacart-make' ).count() ) {
		await page.locator( '#linguacart-drafts tbody input[type="checkbox"]' ).evaluateAll( ( boxes ) => boxes.forEach( ( box ) => ( box.checked = ! box.closest( 'tr' ).textContent.includes( 'entwurfsbuch' ) ) ) );
		await click( '#discard' );
	}
	await click( '#linguacart-make' );
}
// Finish this small catalog so that the edition's safety text is considered too.
while ( await page.locator( '#linguacart-make' ).count() ) {
	await click( '#linguacart-make' );
}
const sent = requests();
check( 'a key ending in :fx goes to api-free, in a header, without redirects', sent.every( ( r ) => r.url === 'https://api-free.deepl.com/v2/translate' && r.auth === 'DeepL-Auth-Key test-key:fx' && 0 === r.redirection ) );
const sentTexts = sent.flatMap( ( r ) => r.body.text ).join( '\n' );
check( 'product, edition and shop manufacturer and responsible person never go to DeepL', ! sentTexts.includes( 'PRIVATE-MANUFACTURER' ) && ! sentTexts.includes( 'PRIVATE-RESPONSIBLE' ) && ! sentTexts.includes( 'PRIVATE-SHOP-' ) );
check( 'product, edition and shop safety information still go to DeepL', sentTexts.includes( `SAFETY-INFORMATION ${ id }` ) && sentTexts.includes( `SAFETY-INFORMATION ${ contactBook[1] }` ) && sentTexts.includes( 'SAFETY-INFORMATION SHOP' ) );
check( 'the page explains which contact texts must be translated by hand or CSV', ( await page.locator( '.wrap' ).innerText() ).includes( 'Manufacturer contact and responsible person are not sent to DeepL' ) );
check( 'the address of the shop does not go along', sent.every( ( r ) => r.agent === 'LinguaCart for WooCommerce' ) );
check( 'from German into the languages of the shop', sent.every( ( r ) => r.body.source_lang === 'DE' && [ 'EN-GB', 'EN-US', 'FR', 'IT' ].includes( r.body.target_lang ) ) );
const html = sent.find( ( r ) => r.body.tag_handling === 'html' && r.body.text.some( ( t ) => t.includes( 'gut' ) ) );
check( 'short codes and placeholders are sent as not to translate', html?.body.text.some( ( t ) => t.includes( '>[gallery]</span>' ) && t.includes( '>{name}</span>' ) ) );
const short = await row( 'short', 'en' ).locator( 'textarea' ).inputValue();
check( 'the draft has them back as they were', short.includes( '[gallery] für {name}.' ) && ! short.includes( 'translate=' ), short );
check( 'no draft for the text that has a translation', 0 === await row( 'title', 'fr' ).count() );
check( 'nothing is in the shop before approval', '' === meta( 'title_en' ) && 'Entwurfsbuch' === h1( ( await get( '/en/produkt/entwurfsbuch/' ) ).html ) );

await row( 'title', 'en' ).locator( 'textarea' ).fill( 'Draft book, checked' );
await row( 'title', 'en' ).locator( 'input' ).check();
await row( 'title', 'it' ).locator( 'input' ).check();
await row( 'short', 'en' ).locator( 'textarea' ).fill( 'Edited {name}, missing the gallery %1$s %d' );
await row( 'short', 'en' ).locator( 'input' ).check();
// Somebody translates by hand while the draft waits.
php( `LinguaCart\\Translations::save_post( ${ id }, 'title', 'it', 'Libro a mano' );` );
await click( '#approve' );
check( 'the approved text is saved as corrected', clean( 'Draft book, checked', 'text' ) === meta( 'title_en' ) );
check( 'a translation that is there stays', clean( 'Libro a mano', 'text' ) === meta( 'title_it' ) && clean( 'Livre à la main', 'text' ) === meta( 'title_fr' ) );
check( 'a placeholder mismatch keeps the typed DeepL draft while the other ticked text is approved', ( await page.locator( '#linguacart-drafts-result' ).innerText() ).includes( 'placeholders differ' ) && await row( 'short', 'en' ).locator( 'textarea' ).inputValue() === clean( 'Edited {name}, missing the gallery %1$s %d', 'html' ) && '' === meta( 'short_en' ) && 0 === await row( 'title', 'en' ).count() );
check( 'drafts that were not ticked wait and are not saved', 1 === await row( 'short', 'fr' ).count() && '' === meta( 'short_fr' ) );
// Posting directly exercises the approval gate independently of the visible warning.
const badId = await row( 'short', 'en' ).locator( 'input' ).getAttribute( 'value' );
const reviewNonce = await page.locator( 'form:has([name="approve"]) [name="_wpnonce"]' ).inputValue();
for ( const value of [ 'Gallery [gallery], wrong {other} %1$s %d', 'Extra [gallery] {name} {name} %1$s %d', 'Printf [gallery] {name} %s %d' ] ) {
	await page.request.post( `${ base }/wp-admin/admin-post.php`, { form: { action: 'linguacart_review_drafts', _wpnonce: reviewNonce, 'take[]': badId, [ `text[${ badId }]` ]: value } } );
	const kept = JSON.parse( php( `echo wp_json_encode( get_option( 'linguacart_drafts' )['${ badId }'] );` ) );
	check( `approval refuses changed, repeated or added placeholders: ${ value }`, kept.draft === clean( value, 'html' ) && meta( 'short_en' ) === '' );
}
await page.goto( admin );
await row( 'short', 'en' ).locator( 'textarea' ).fill( 'Checked %d {name}, %1$s with [gallery].' );
await row( 'short', 'en' ).locator( 'input' ).check();
await click( '#approve' );
check( 'a corrected DeepL draft with reordered placeholders can be approved', meta( 'short_en' ) === clean( 'Checked %d {name}, %1$s with [gallery].', 'html' ) && await row( 'short', 'en' ).count() === 0 );

// A plain field with a placeholder, Cyrillic texts of more than 128 KiB together, one text too long on its own, and a
// language DeepL refuses. In CI the shop holds the texts of the scripts before this one: they are filled for the time
// being, so that the runs reach the products below.
php( `${ catalog }
	$filled = array();
	foreach ( iterator_to_array( $c->entries( true ), false ) as $e ) {
		foreach ( $c->missing( $e ) as $l ) { $c->save( $e, $l, 'x' ); $filled[] = array( $e, $l ); }
	}
	update_option( 'drafts_test_filled', $filled, false );` );
shell( [ 'sh', '-c', 'rm /tmp/deepl.jsonl && echo FR > /tmp/deepl-refuse' ] );
const more = JSON.parse( php( `delete_option( 'linguacart_drafts' );
	$ids = array();
	foreach ( array( 'Auf {edition} & neu', 'Lang eins', 'Lang zwei', 'Lang drei', 'Zu lang' ) as $i => $name ) {
		$p = new WC_Product_Simple(); $p->set_name( $name ); $p->set_regular_price( '5' );
		if ( $i ) { $p->set_description( str_repeat( 'Ж', 4 === $i ? 40000 : 25000 ) ); }
		$p->save(); $ids[] = $p->get_id();
	}
	echo wp_json_encode( $ids );` ) );
await page.goto( admin );
check( 'a text too long for one request is named', ( await page.locator( '#linguacart-too-long' ).textContent() ).includes( 'zu-lang' ) );
const marked = () => requests().flatMap( ( r ) => r.body.text ).find( ( t ) => t.startsWith( 'Auf <span' ) );
const long = () => requests().flatMap( ( r ) => r.body.text ).filter( ( t ) => t.includes( 'ЖЖЖ' ) ).length;
for ( let run = 0; run < 40 && await page.locator( '#linguacart-nothing-to-draft' ).count() === 0; run++ ) {
	await click( '#linguacart-make' );
}
check( 'a plain field goes as HTML with the placeholder marked', marked()?.includes( '>{edition}</span>' ) && marked().includes( '&amp; neu' ), marked() );
const text = await page.locator( '#linguacart-drafts tbody tr' ).filter( { hasText: 'Auf {edition}' } ).first().locator( 'textarea' ).inputValue();
check( 'and comes back as plain text', text.includes( '{edition} & neu' ) && ! text.includes( 'span' ), text );
check( 'long texts are split so that no request is over 128 KiB', long() >= 6 && requests().every( ( r ) => r.bytes <= 131072 ), String( long() ) );
check( 'a refused language is named and asked for once', ( await page.locator( '#linguacart-refused' ).textContent() ).includes( 'fr' ) && 1 === requests().filter( ( r ) => r.body.target_lang === 'FR' ).length );
php( `foreach ( array( ${ more.join( ',' ) } ) as $id ) { wp_delete_post( $id, true ); } delete_transient( 'linguacart_deepl_refused' );` );
php( `${ catalog }
	foreach ( get_option( 'drafts_test_filled' ) as list( $e, $l ) ) { $c->save( $e, $l, '' ); }
	delete_option( 'drafts_test_filled' );` );
await page.goto( admin );

// New lines come back where they were, though the stand-in drops them, and each Swiss German gets its way of address.
shell( [ 'sh', '-c', 'rm -f /tmp/deepl.jsonl /tmp/deepl-refuse' ] );
const lines = JSON.parse( php( `use LinguaCart\\Deepl;
	$texts = array( 'html' => "<h2>Titel</h2>\\n\\nErster Absatz\\nzweite Zeile\\n<ul>\\n\\t<li>a</li>\\n</ul>", 'plain' => "Erste & <Zeile>\\n\\nzweite" );
	$out = array();
	foreach ( $texts as $kind => $text ) {
		$out[ $kind ] = array( $text, Deepl::translate( array( $text ), Deepl::mode( $text, $kind ), 'de_DE', 'fr_FR' )[0] );
	}
	foreach ( array( 'de_CH', 'de_CH_informal' ) as $to ) { Deepl::translate( array( 'Hallo' ), 'plain', 'en_US', $to ); }
	echo wp_json_encode( $out );` ) );
for ( const [ kind, [ from, to ] ] of Object.entries( lines ) ) {
	check( `new lines of a ${ kind } text do not depend on DeepL`, to === `[FR] ${ from }`, JSON.stringify( to ) );
}
const forms = requests().filter( ( r ) => r.body.target_lang === 'DE-CH' ).map( ( r ) => r.body.formality ).join();
check( 'formal and informal Swiss German are told apart', 'prefer_more,prefer_less' === forms, forms );

// Approval's narrower bracket comparison does not change what DeepL is allowed to translate.
shell( [ 'rm', '-f', '/tmp/deepl.jsonl' ] );
const protectedText = '[Band 1] [gallery] [gallery ids="1,2"] [caption]Text[/caption] {name} %1$s %d';
const protectedBase64 = Buffer.from( protectedText ).toString( 'base64' );
const protectedOut = JSON.parse( php( `$text = base64_decode( '${ protectedBase64 }' ); $out = array();
	foreach ( array( 'text', 'html' ) as $kind ) { $out[] = LinguaCart\\Deepl::translate( array( $text ), LinguaCart\\Deepl::mode( $text, $kind ), 'de_DE', 'fr_FR' )[0]; }
	echo wp_json_encode( $out );` ) );
const protectedMarks = [ '[Band 1]', '[gallery]', '[gallery ids="1,2"]', '[caption]', '[/caption]', '{name}', '%1$s', '%d' ];
check( 'DeepL still protects all bracketed texts, shortcode attributes, closing tags and placeholders', requests().length === 2 && requests().every( ( r ) => protectedMarks.every( ( mark ) => r.body.text[0].includes( `<span translate="no" data-linguacart="">${ mark }</span>` ) ) ) );
check( 'DeepL releases protected syntax unchanged in plain and HTML fields', protectedOut.every( ( value ) => value === `[FR] ${ protectedText }` ), JSON.stringify( protectedOut ) );

await click( '#remove' );
check( 'the key can be removed', '' === php( `echo get_option( 'linguacart_deepl_key', '' );` ) );

await browser.close();
php( `${ catalog }
	foreach ( get_option( 'drafts_test_contact_defaults' ) as $key => list( $original, $translations ) ) {
		if ( null === $original ) { delete_option( $key ); } else { update_option( $key, $original ); }
		foreach ( $translations as $l => $text ) { LinguaCart\\ShopTexts::save( $key, $l, $text ); }
	}
	delete_option( 'drafts_test_contact_defaults' );
	foreach ( get_option( 'drafts_test_initial' ) as list( $e, $l ) ) { $c->save( $e, $l, '' ); }
	delete_option( 'drafts_test_initial' );
	foreach ( array( ${ [ id, ...contactBook ].join( ',' ) } ) as $id ) { wp_delete_post( $id, true ); }
	delete_option( 'linguacart_drafts' );` );
shell( [ 'sh', '-c', 'rm -f /var/www/html/wp-content/mu-plugins/deepl-fake.php /tmp/deepl.jsonl /tmp/deepl-refuse' ] );
restoreLocale();
done();
