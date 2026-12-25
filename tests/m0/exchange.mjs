// Export and import of all translations: command line, admin page, and the product CSV of WooCommerce.
import { writeFileSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { base, wp, php, shell, seed, check, done, launch } from './lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const books = JSON.parse( wp( 'eval-file', '/plugin/tests/m0/seed-printed.php' ) );
const { book, category, brand, simple } = seed();
php( `update_option( 'woocommerce_checkout_privacy_policy_text', 'Datenschutz-Testtext.' );
	LinguaCart\\Translations::save_post( ${ books[ 'fr e-book' ] }, 'long', 'fr', 'Édition numérique' ); update_post_meta( ${ books[ 'fr e-book' ] }, '_variation_description', 'Digitale Ausgabe' );
	LinguaCart\\Details::save( ${ books.id }, 'manufacturer', '', "Testverlag & Co\\n1 rue du Test" ); LinguaCart\\Details::save( ${ books.id }, 'manufacturer', 'en', "Test & Co\\n1 Test Street" );` );

// A small reader and writer of its own, so that the format is checked from outside.
const parse = ( csv, separator = ',' ) => {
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
	const [ names, ...body ] = rows.filter( ( row ) => row.join( '' ) );
	// Short names in here: en for text_en.
	const header = names.map( ( name ) => name.replace( /^text_/, '' ) );
	return body.map( ( row ) => Object.fromEntries( header.map( ( name, i ) => [ name, row[ i ] ] ) ) );
};
const header = [ 'type', 'id', 'field', 'reference', 'original', 'en', 'fr', 'it', 'end' ];
const write = ( rows, { separator = ',', columns = header, end = '\n' } = {} ) => [ columns.map( ( name ) => /^[a-z]{2}$/.test( name ) && name !== 'id' ? `text_${ name }` : name ), ...rows.map( ( row ) => columns.map( ( name ) => row[ name ] ?? '' ) ) ]
	.map( ( cells ) => cells.map( ( cell ) => `"${ String( cell ).replaceAll( '"', '""' ) }"` ).join( separator ) ).join( end ) + end;

const file = '/tmp/linguacart-import.csv';
const local = `${ tmpdir() }/linguacart-import.csv`;
const inContainer = ! spawnSync( 'docker', [ '--version' ] ).error;
const place = ( content ) => {
	writeFileSync( local, content );
	inContainer ? execFileSync( 'docker', [ 'cp', local, `${ process.env.SHOP || 'linguacart-m0' }:${ file }` ], { stdio: 'ignore' } ) : writeFileSync( file, content );
};
// Answers with what is printed, also where the command fails.
const run = ( ...args ) => {
	const command = [ 'wp', '--allow-root', '--path=/var/www/html', 'linguacart', 'translations', ...args ];
	const [ program, ...rest ] = inContainer ? [ 'docker', 'exec', process.env.SHOP || 'linguacart-m0', ...command ] : command;
	const { status, stdout, stderr } = spawnSync( program, rest, { encoding: 'utf8' } );
	return { ok: status === 0, out: stdout + stderr };
};
const load = ( content, ...options ) => {
	place( content );
	return run( 'import', file, ...options );
};
const originals = () => php( `global $wpdb; echo md5( wp_json_encode( array(
	$wpdb->get_results( "SELECT ID, post_title, post_excerpt, post_content, post_name, post_status FROM {$wpdb->posts} WHERE post_type IN ('product','product_variation','attachment','page') ORDER BY ID" ),
	$wpdb->get_results( "SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_key NOT REGEXP '^_linguacart_.*_(en|fr|it)$' AND meta_key <> '_edit_lock' ORDER BY meta_id" ),
	$wpdb->get_results( "SELECT t.name, t.slug, x.description FROM {$wpdb->terms} t JOIN {$wpdb->term_taxonomy} x USING ( term_id ) ORDER BY term_id" ),
	$wpdb->get_results( "SELECT * FROM {$wpdb->prefix}woocommerce_attribute_taxonomies" ) ) ) );` );
const translations = () => php( `global $wpdb; echo md5( wp_json_encode( array( $wpdb->get_results( "SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE meta_key LIKE '\\\\_linguacart%' ORDER BY post_id, meta_key" ), $wpdb->get_results( "SELECT term_id, meta_key, meta_value FROM {$wpdb->termmeta} WHERE meta_key LIKE '\\\\_linguacart%' ORDER BY term_id, meta_key" ), get_option( 'linguacart_texts' ), get_option( 'linguacart_attribute_labels' ) ) ) );` );
const meta = ( id, key ) => php( `echo get_post_meta( ${ id }, '_linguacart_${ key }', true );` );

const exported = wp( 'linguacart', 'translations', 'export' );
const all = parse( exported );
const row = ( type, id, field ) => all.find( ( r ) => r.type === type && r.id === String( id ) && r.field === field );
check( 'export: starts with the mark spreadsheets need', exported.charCodeAt( 0 ) === 0xfeff );
check( 'export: product texts', row( 'product', book, 'title' )?.en === 'Test book' && row( 'product', book, 'title' ).original === 'Testbuch' && row( 'product', book, 'title' ).it === '' && row( 'product', book, 'long' )?.en.includes( '<strong>' ) && row( 'product', book, 'attribute_buchsprache' )?.en === 'Book language', JSON.stringify( row( 'product', book, 'title' ) ) );
check( 'export: editions, with the book and the values in the reference', row( 'variation', books[ 'fr e-book' ], 'long' )?.fr === 'Édition numérique' && /^druckbuch: .*fr/.test( row( 'variation', books[ 'fr e-book' ], 'long' ).reference ), JSON.stringify( row( 'variation', books[ 'fr e-book' ], 'long' ) ) );
check( 'export: details of printed books keep their lines', row( 'product', books.id, 'detail_manufacturer' )?.en === 'Test & Co\n1 Test Street' );
check( 'export: images, categories, brands, values and names of attributes, shop texts', [ [ 'image', 'alt', 'Cover of the test book' ], [ 'term', 'name', 'Test novels' ], [ 'term', 'name', 'Test brand' ], [ 'term', 'name', 'Hardcover' ], [ 'attribute', 'label', 'Binding' ] ].every( ( [ type, field, en ] ) => all.some( ( r ) => r.type === type && r.field === field && r.en === en ) ) && all.some( ( r ) => r.type === 'shop' && r.field === 'checkout_privacy' ) );
check( 'export: each text once', new Set( all.map( ( r ) => [ r.type, r.id, r.field ].join() ) ).size === all.length );
const open = parse( wp( 'linguacart', 'translations', 'export', '--missing' ) );
check( 'export --missing: only texts that lack a language', open.length > 0 && open.length < all.length + 1 && open.every( ( r ) => r.original && [ r.en, r.fr, r.it ].includes( '' ) ) && open.length === all.filter( ( r ) => r.field !== 'slug' && r.original.trim() && [ r.en, r.fr, r.it ].includes( '' ) ).length, `${ open.length } of ${ all.length }` );

const [ start, untouched ] = [ translations(), originals() ];
const same = load( exported, '--apply' );
check( 'import of the export changes nothing', same.ok && same.out.includes( '0 saved' ) && translations() === start, same.out );
const semicolons = wp( 'linguacart', 'translations', 'export', '--separator=semicolon' );
check( 'the same with semicolons', JSON.stringify( parse( semicolons, ';' ) ) === JSON.stringify( all ) && load( semicolons ).out.includes( '0 new or changed' ) );

const changed = [
	{ ...row( 'product', book, 'title' ), it: 'Libro di prova <b>x</b>', en: '' },
	{ ...row( 'product', book, 'long' ), fr: 'Texte <em>long</em>; "cité"\nligne 2<script>alert(1)</script>' },
	{ ...row( 'product', books.id, 'detail_manufacturer' ), fr: 'Essai & Cie\r\n1 rue du Test' },
	{ ...row( 'term', brand, 'name' ), it: "'=1+1" },
	{ ...row( 'term', category, 'name' ), fr: 'Romans d’essai' },
	{ ...all.find( ( r ) => r.type === 'shop' && r.field === 'checkout_privacy' ), en: 'Privacy <a href="https://example.com/">test</a>' },
	{ ...all.find( ( r ) => r.type === 'attribute' && r.en === 'Binding' ), fr: 'Type de reliure' },
];
const content = write( changed, { separator: ';', end: '\r\n' } );
const trial = load( content );
check( 'import: without --apply it only tells', trial.ok && trial.out.includes( '7 new or changed' ) && translations() === start, trial.out );
const applied = load( content, '--apply' );
check( 'import: --apply saves', applied.ok && applied.out.includes( '7 saved' ), applied.out );
check( 'import: names are plain text, an empty cell keeps the translation', meta( book, 'title_it' ) === 'Libro di prova x' && meta( book, 'title_en' ) === 'Test book', meta( book, 'title_it' ) );
check( 'import: descriptions keep allowed markup and lose scripts', meta( book, 'long_fr' ).startsWith( 'Texte <em>long</em>; "cité"\nligne 2' ) && ! meta( book, 'long_fr' ).includes( '<script' ), meta( book, 'long_fr' ) );
check( 'import: details keep their lines and "&"', meta( books.id, 'detail_manufacturer_fr' ) === 'Essai & Cie\n1 rue du Test' );
check( 'import: terms, attributes and shop texts', php( `echo get_term_meta( ${ category }, '_linguacart_name_fr', true ), '|', LinguaCart\\ShopTexts::translation( 'checkout_privacy', 'en' ), '|', implode( ',', array_column( get_option( 'linguacart_attribute_labels' ), 'fr' ) );` ).startsWith( 'Romans d’essai|Privacy <a href="https://example.com/">test</a>|' ) && php( `echo implode( ',', array_column( get_option( 'linguacart_attribute_labels' ), 'fr' ) );` ).includes( 'Type de reliure' ) );
const formula = parse( wp( 'linguacart', 'translations', 'export' ) ).find( ( r ) => r.type === 'term' && r.id === String( brand ) && r.field === 'name' );
check( 'a text that looks like a formula is stored as it is and exported with an apostrophe', php( `echo get_term_meta( ${ brand }, '_linguacart_name_it', true );` ) === '=1+1' && formula.it === "'=1+1", formula.it );

// Files that are wrong.
const state = translations();
const title = row( 'product', book, 'title' );
const bad = load( write( [ { ...title, reference: 'another-book', en: 'Wrong' }, { ...title, id: '999999', en: 'Wrong' }, { ...title, field: 'price', en: 'Wrong' }, { ...title, type: 'option', en: 'Wrong' }, { ...title, id: '1 OR 1', en: 'Wrong' }, { ...title, type: 'image', en: 'Wrong' } ] ), '--apply' );
check( 'import: rows of another shop or without a text are refused and named', ! bad.ok && bad.out.includes( 'another-book' ) && bad.out.includes( '6 rows not used' ) && translations() === state, bad.out );
const older = load( write( [ { ...title, original: 'Alter Titel', fr: 'Livre d’essai 2' } ] ) );
check( 'import: tells when the original has changed since', older.ok && older.out.includes( 'original has changed' ), older.out );
const foreign = load( write( [ { ...title, es: 'Libro' } ], { columns: [ ...header, 'es' ] } ), '--apply' );
check( 'import: a column of an unknown language is ignored and named', foreign.ok && foreign.out.includes( '"text_es"' ) && translations() === state, foreign.out );
for ( const [ what, broken ] of Object.entries( { 'an old encoding': Buffer.from( write( [ { ...title, fr: 'Édition' } ] ), 'latin1' ), 'an empty file': '', 'other columns': 'name,price\nTestbuch,1\n', 'a column twice': write( [ title ], { columns: [ ...header, 'en' ] } ) } ) ) {
	const answer = load( broken, '--apply' );
	check( `import: ${ what } is refused as a whole`, ! answer.ok && /Error:/.test( answer.out ) && ! /Fatal/i.test( answer.out ) && translations() === state, answer.out );
}
// Damaged files, each with a good row before the damage.
const good = { ...row( 'product', simple, 'title' ), en: 'Good text' };
const long = { ...row( 'product', book, 'long' ), en: 'A long text that goes on' };
const [ whole, plainRow ] = [ write( [ good, long, title ] ), ( row ) => header.map( ( name ) => ( row[ name ] ?? '' ).replace( /[",]/g, '' ) ).join() ];
const bare = ( ...rows ) => `${ write( [] ) }${ rows.join( '\n' ) }\n`;
for ( const [ what, damaged, at ] of [
	[ 'cut off within a text', whole.slice( 0, whole.indexOf( 'that goes' ) ), 3 ],
	[ 'cut off after a text', whole.slice( 0, whole.indexOf( 'goes on"' ) + 8 ), 3 ],
	[ 'cut off within a text without quotation marks', bare( plainRow( good ), 'product,1,title,x,x,Hel' ).trimEnd(), 3 ],
	[ 'without a closing quotation mark', whole.replace( 'goes on"', 'goes on' ), 3 ],
	[ 'without an opening quotation mark', whole.replace( '"A long', 'A long' ), 3 ],
	[ 'without two quotation marks', whole.replace( 'goes on"', 'goes on' ).replace( `"${ title.fr }"`, `"${ title.fr }` ), 3 ],
	[ 'with a comma that moves the cells', bare( plainRow( good ), plainRow( { ...title, en: 'Hello world' } ).replace( 'Hello world', 'Hello, world' ) ), 3 ],
	[ 'with a comma too few', bare( plainRow( good ), plainRow( { ...title, en: 'Hello', fr: 'Bonjour' } ).replace( 'Hello,', 'Hello ' ) ), 3 ],
] ) {
	const answer = load( damaged, '--apply' );
	check( `import: a file ${ what } changes nothing and names the row`, ! answer.ok && answer.out.includes( `damaged at row ${ at }:` ) && ! /Fatal/i.test( answer.out ) && translations() === state, answer.out );
}
const calm = load( whole.replace( /\n/g, '\r\n' ).replace( /"end"/g, '"end","",""' ).replace( /\r\n$/, '' ) );
check( 'import: empty cells at the end, other line ends and no last line end do no harm', calm.ok && calm.out.includes( '2 new or changed' ), calm.out );
const twice = load( write( [ { ...title, fr: 'Un' }, good, { ...title, fr: 'Deux' } ] ), '--apply' );
check( 'import: a text that is there twice is named and not used', ! twice.ok && twice.out.includes( '1 saved' ) && twice.out.includes( '2 rows not used' ) && twice.out.includes( 'more than once' ) && meta( book, 'title_fr' ) === title.fr && meta( simple, 'title_en' ) === 'Good text', twice.out );
php( `delete_post_meta( ${ simple }, '_linguacart_title_en' );` );
// Indonesian has the code "id", like the column with the number.
const indonesian = JSON.parse( php( `
	class LinguaCart_Test_Provider implements LinguaCart\\LanguageProvider { public function __construct( private $real ) {} ${ [ ...readFileSync( new URL( '../../src/LanguageProvider.php', import.meta.url ), 'utf8' ).matchAll( /public function (\w+)\(([^)]*)\)(: *[\w?|]+)?;/g ) ].map( ( [ , name, args, type ] ) => `public function ${ name }(${ args })${ type || '' } { ${ name === 'names' ? "return $this->real->names() + array( 'id' => 'Bahasa Indonesia' );" : `${ /void/.test( type || '' ) ? '' : 'return ' }$this->real->${ name }( ...func_get_args() );` } }` ).join( ' ' ) } }
	$provider = new LinguaCart_Test_Provider( LinguaCart\\Plugin::$provider );
	$file = new LinguaCart\\TranslationFile( new LinguaCart\\Catalog( $provider, new LinguaCart\\TextsPage( $provider, LinguaCart\\Plugin::$texts ) ) );
	LinguaCart\\Translations::save_post( ${ book }, 'title', 'id', 'Buku uji' );
	$stream = fopen( '/tmp/id.csv', 'w' ); $file->export( $stream ); fclose( $stream );
	LinguaCart\\Translations::save_post( ${ book }, 'title', 'id', '' );
	$result = $file->import( '/tmp/id.csv', true );
	echo wp_json_encode( array( count( $result['changed'] ), $result['problems'], $result['notes'], LinguaCart\\Translations::post( ${ book }, 'title', 'id' ) ) );
	LinguaCart\\Translations::save_post( ${ book }, 'title', 'id', '' );` ) );
check( 'Indonesian, with the code "id", goes out and in again', JSON.stringify( indonesian ) === '[1,[],[],"Buku uji"]', JSON.stringify( indonesian ) );
// An image of a category only, and one that is used elsewhere.
const pictures = JSON.parse( php( `$ids = array(); foreach ( array( 'kategorie', 'anderswo' ) as $name ) { $ids[] = $id = wp_insert_attachment( array( 'post_title' => $name, 'post_mime_type' => 'image/png' ), "$name.png" ); update_post_meta( $id, '_wp_attachment_image_alt', "Bild $name" ); }
	update_term_meta( ${ category }, 'thumbnail_id', $ids[0] ); LinguaCart\\Translations::save_post( $ids[1], 'alt', 'en', 'Picture elsewhere' ); echo wp_json_encode( $ids );` ) );
const shown = parse( wp( 'linguacart', 'translations', 'export' ) );
check( 'export: images of categories, and others that have a translation', pictures.every( ( id ) => shown.filter( ( r ) => r.type === 'image' && r.id === String( id ) ).length === 1 ) );
php( `delete_term_meta( ${ category }, 'thumbnail_id' ); foreach ( array( ${ pictures.join() } ) as $id ) { wp_delete_attachment( $id, true ); }` );
check( 'originals, prices and settings are untouched', originals() === untouched );

// The admin page.
const browser = await launch();
const context = await browser.newContext( { viewport: { width: 1366, height: 900 } } );
const page = await context.newPage();
await context.request.get( `${ base }/wp-login.php` );
await context.request.post( `${ base }/wp-login.php`, { form: { log: 'admin', pwd: 'admin-local-only', testcookie: '1' } } );
const address = `${ base }/wp-admin/edit.php?post_type=product&page=linguacart-translations`;
await page.goto( address );
const list = page.locator( '#linguacart-missing-texts tbody tr' );
const heft = list.filter( { hasText: 'testheft' } ).first();
check( 'admin: missing texts are listed with their languages and a link', await heft.count() === 1 && [ 'English', 'Français', 'Italiano' ].every( async ( name ) => ( await heft.innerText() ).includes( name ) ) && ( await heft.locator( 'a' ).getAttribute( 'href' ) ).includes( `post=${ simple }` ) );
if ( process.env.SHOTS ) {
	await page.screenshot( { path: `${ process.env.SHOTS }/translations.png` } );
}
const [ download ] = await Promise.all( [ page.waitForEvent( 'download' ), page.click( '[name="linguacart-export"]' ) ] );
check( 'admin: the download is the export of the command line', readFileSync( await download.path(), 'utf8' ) === wp( 'linguacart', 'translations', 'export' ) && /^linguacart-translations-.*\.csv$/.test( download.suggestedFilename() ), download.suggestedFilename() );
const upload = async ( body, apply ) => {
	await page.goto( address );
	await page.setInputFiles( '[name="file"]', { name: 'translations.csv', mimeType: 'text/csv', buffer: Buffer.from( body ) } );
	if ( apply ) {
		await page.check( '[name="apply"]' );
	}
	await Promise.all( [ page.waitForEvent( 'load' ), page.click( '[name="linguacart-import"]' ) ] );
	return page.locator( '#linguacart-import-result' ).innerText();
};
const heftRow = { ...row( 'product', simple, 'title' ), en: 'Test booklet', fr: '<img src=x onerror=alert(1)>Cahier' };
const looked = await upload( write( [ heftRow, { ...heftRow, reference: '<b>x</b>' } ] ), false );
check( 'admin: a file is only checked at first, and what is wrong is shown as text', looked.includes( 'nothing is saved' ) && looked.includes( '<b>x</b>' ) && meta( simple, 'title_en' ) === '', looked );
const saved = await upload( write( [ heftRow ] ), true );
check( 'admin: then saved', saved.includes( 'Saved: 2' ) && meta( simple, 'title_en' ) === 'Test booklet' && meta( simple, 'title_fr' ) === 'Cahier', saved );
check( 'admin: the shop shows it', ( await ( await fetch( `${ base }/en/produkt/testheft/` ) ).text() ).includes( 'Test booklet' ) );
check( 'admin: a wrong file is refused', ( await upload( 'a,b\n1,2\n', true ) ).includes( 'not a file with translations' ) );
const post = ( request, form ) => request.post( `${ base }/wp-admin/admin-post.php`, { form, maxRedirects: 0 } );
for ( const action of [ 'linguacart_export', 'linguacart_import' ] ) {
	check( `admin: ${ action } needs a nonce`, ( await post( context.request, { action, _wpnonce: 'x' } ) ).status() === 403 );
}
php( `wp_insert_user( array( 'user_login' => 'autorin', 'user_pass' => 'author-local-only', 'user_email' => 'author@example.com', 'role' => 'author' ) );` );
const author = await browser.newContext();
await author.request.get( `${ base }/wp-login.php` );
await author.request.post( `${ base }/wp-login.php`, { form: { log: 'autorin', pwd: 'author-local-only', testcookie: '1' } } );
for ( const action of [ 'linguacart_export', 'linguacart_import' ] ) {
	const nonce = await ( await author.request.get( `${ base }/wp-admin/admin-ajax.php?action=linguacart_test_nonce&for=${ action }` ) ).text();
	check( `an author may not use ${ action }, even with a nonce`, ( await post( author.request, { action, _wpnonce: nonce } ) ).status() === 403 );
}
check( 'an author does not see the page', ( await author.request.get( address ) ).status() === 403 );
check( 'visitors get no export', ( await ( await fetch( `${ base }/wp-admin/admin-post.php`, { method: 'POST', body: new URLSearchParams( { action: 'linguacart_export' } ) } ) ).text() ).includes( 'type,id' ) === false );
php( `wp_delete_user( get_user_by( 'login', 'autorin' )->ID );` );
await browser.close();

// The product CSV of WooCommerce carries the fields as meta columns, with "Export custom meta" ticked.
const round = JSON.parse( php( `
	require_once WC_ABSPATH . 'includes/export/class-wc-product-csv-exporter.php';
	require_once WC_ABSPATH . 'includes/import/class-wc-product-csv-importer.php';
	wp_set_current_user( 1 );
	$own = wc_get_product( ${ books[ 'it printed' ] } ); $own->update_meta_data( '_linguacart_same_price', 'no' ); $own->set_regular_price( '23' ); $own->save();
	LinguaCart\\Details::save( ${ books[ 'it printed' ] }, 'delivery', '', "3–5 Werktage & Abholung\\nZeile 2" ); LinguaCart\\Details::save( ${ books[ 'it printed' ] }, 'delivery', 'en', '-5 days' );
	$ids = array_merge( array( ${ books.id } ), wc_get_product( ${ books.id } )->get_children() );
	$read = function() use ( $ids ) { global $wpdb; return $wpdb->get_results( "SELECT post_id, meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id IN (" . implode( ',', $ids ) . ") AND ( meta_key LIKE '\\\\_linguacart%' OR meta_key = '_regular_price' ) AND meta_value <> '' ORDER BY post_id, meta_key" ); };
	$before = $read();
	class LinguaCart_Test_Exporter extends WC_Product_CSV_Exporter { public function csv() { $this->enable_meta_export( true ); $this->set_limit( 1000 ); $this->prepare_data_to_export(); return $this->export_column_headers() . $this->get_csv_data(); } }
	$csv = ( new LinguaCart_Test_Exporter() )->csv();
	file_put_contents( '/tmp/products.csv', $csv );
	foreach ( $ids as $id ) { foreach ( array_keys( get_post_meta( $id ) ) as $key ) { if ( str_starts_with( $key, '_linguacart' ) ) { delete_post_meta( $id, $key ); } } }
	wp_cache_flush();
	$head = str_getcsv( strtok( $csv, "\\n" ), ',', '"', '' );
	$map = array(); foreach ( $head as $i => $name ) { $name = trim( $name, "\\xEF\\xBB\\xBF" ); if ( 0 === $i ) { $map[ $name ] = 'id'; } elseif ( str_starts_with( $name, 'Meta: ' ) ) { $map[ $name ] = 'meta:' . substr( $name, 6 ); } else { $map[ $name ] = ''; } }
	$importer = new WC_Product_CSV_Importer( '/tmp/products.csv', array( 'mapping' => array( 'from' => array_keys( $map ), 'to' => array_values( $map ) ), 'update_existing' => true, 'parse' => true, 'lines' => -1, 'prevent_timeouts' => false ) );
	$result = $importer->import();
	wp_cache_flush();
	echo wp_json_encode( array( 'before' => $before, 'after' => $read(), 'updated' => count( $result['updated'] ), 'failed' => count( $result['failed'] ) + count( $result['skipped'] ), 'columns' => $head ) );` ) );
check( 'WooCommerce export and import bring back every field of LinguaCart', round.updated > 0 && round.failed === 0 && round.before.length > 10 && JSON.stringify( round.before ) === JSON.stringify( round.after ), JSON.stringify( { updated: round.updated, failed: round.failed, lost: round.before.filter( ( r ) => ! round.after.some( ( o ) => JSON.stringify( o ) === JSON.stringify( r ) ) ), after: round.after.filter( ( r ) => ! round.before.some( ( o ) => JSON.stringify( o ) === JSON.stringify( r ) ) ) } ) );

php( `wc_get_product( ${ books.id } )->delete( true ); wc_get_product( ${ books.plain } )->delete( true );
	foreach ( array( 'title_en', 'title_fr' ) as $k ) { delete_post_meta( ${ simple }, "_linguacart_$k" ); } delete_post_meta( ${ book }, '_linguacart_title_it' ); delete_post_meta( ${ book }, '_linguacart_long_fr' );
	delete_term_meta( ${ brand }, '_linguacart_name_it' ); delete_term_meta( ${ category }, '_linguacart_name_fr' ); LinguaCart\\ShopTexts::save( 'checkout_privacy', 'en', '' ); LinguaCart\\Translations::save_label( wc_attribute_taxonomy_id_by_name( 'einband' ), 'fr', '' ); delete_option( 'woocommerce_checkout_privacy_policy_text' );` );
const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log | grep -v "Broken pipe" || true' ] );
check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
done();
