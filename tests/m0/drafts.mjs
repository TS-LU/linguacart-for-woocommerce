// Drafts from DeepL, against a stand-in: nothing without a key, nothing in the shop before approval,
// no translation replaced. Leaves the shop as it found it.
import { base, wp, php, shell, check, done, launch, signIn, get, h1 } from './lib.mjs';

shell( [ 'sh', '-c', 'cp /plugin/tests/m0/deepl-fake.php /var/www/html/wp-content/mu-plugins/ && rm -f /tmp/deepl.jsonl /tmp/deepl-status' ] );
const id = Number( php( `$p = new WC_Product_Simple(); $p->set_name( 'Entwurfsbuch' ); $p->set_slug( 'entwurfsbuch' ); $p->set_regular_price( '5' );
	$p->set_short_description( 'Kurz <strong>und</strong> gut [gallery] für {name}.' ); $p->save(); echo $p->get_id();` ) );
php( `LinguaCart\\Translations::save_post( ${ id }, 'title', 'fr', 'Livre à la main' );` );
const requests = () => shell( [ 'sh', '-c', 'cat /tmp/deepl.jsonl 2>/dev/null || true' ] ).split( '\n' ).filter( Boolean ).map( JSON.parse );
const meta = ( field ) => php( `echo get_post_meta( ${ id }, '_linguacart_${ field }', true );` );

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
const sent = requests();
check( 'the free key goes to the free host, in a header, without redirects', sent.every( ( r ) => r.url === 'https://api-free.deepl.com/v2/translate' && r.auth === 'DeepL-Auth-Key test-key:fx' && 0 === r.redirection ) );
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
// Somebody translates by hand while the draft waits.
php( `LinguaCart\\Translations::save_post( ${ id }, 'title', 'it', 'Libro a mano' );` );
await click( '#approve' );
check( 'the approved text is saved as corrected', 'Draft book, checked' === meta( 'title_en' ) );
check( 'a translation that is there stays', 'Libro a mano' === meta( 'title_it' ) && 'Livre à la main' === meta( 'title_fr' ) );
check( 'drafts that were not ticked wait and are not saved', 1 === await row( 'short', 'en' ).count() && '' === meta( 'short_en' ) && 0 === await row( 'title', 'en' ).count() );

// A plain field with a placeholder, Cyrillic texts of more than 128 KiB together, one text too long on its own, and a
// language DeepL refuses. In CI the shop holds the texts of the scripts before this one: they are filled for the time
// being, so that the runs reach the products below.
const catalog = `$p = new \\LinguaCart\\PolylangProvider(); $c = new \\LinguaCart\\Catalog( $p, new \\LinguaCart\\TextsPage( $p, new \\LinguaCart\\ShopTexts( $p ) ) );`;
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

await click( '#remove' );
check( 'the key can be removed', '' === php( `echo get_option( 'linguacart_deepl_key', '' );` ) );

await browser.close();
php( `wp_delete_post( ${ id }, true ); delete_option( 'linguacart_drafts' );` );
shell( [ 'sh', '-c', 'rm -f /var/www/html/wp-content/mu-plugins/deepl-fake.php /tmp/deepl.jsonl /tmp/deepl-refuse' ] );
done();
