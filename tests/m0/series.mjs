// Series and book data: the volumes on a book's page, the whole series in one edition, schema.org. Works on its own books.
import { base, prefixes, wp, php, shell, check, done, launch, get, signIn } from './lib.mjs';
import { devices, shot } from './editions-lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const books = JSON.parse( php( `
	$book = static function ( string $slug, array $editions ): array {
		$attributes = array();
		foreach ( array( 'pa_book-language', 'pa_format' ) as $position => $taxonomy ) {
			$attribute = new WC_Product_Attribute();
			$attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) );
			$attribute->set_name( $taxonomy );
			$attribute->set_options( array_map( static fn( $value ) => get_term_by( 'slug', $value, $taxonomy )->term_id, array_values( array_unique( array_column( $editions, $position ) ) ) ) );
			$attribute->set_visible( true );
			$attribute->set_variation( true );
			$attributes[] = $attribute;
		}
		$product = new WC_Product_Variable();
		$product->set_props( array( 'name' => ucfirst( $slug ), 'slug' => $slug ) );
		$product->set_attributes( $attributes );
		$product->save();
		$ids = array( 'id' => $product->get_id() );
		foreach ( $editions as list( $language, $format, $price, $stock ) ) {
			$edition = new WC_Product_Variation();
			$edition->set_parent_id( $product->get_id() );
			$edition->set_attributes( array( 'pa_book-language' => $language, 'pa_format' => $format ) );
			$edition->set_regular_price( $price );
			$edition->set_virtual( 'e-book' === $format );
			$edition->set_stock_status( $stock );
			if ( 'e-book' === $format && 'de' === $language ) {
				$edition->set_global_unique_id( '978-3-16-' . str_pad( (string) ( $product->get_id() % 1000000 ), 6, '0', STR_PAD_LEFT ) . '0' );
			}
			$ids[ "$language $format" ] = $edition->save();
		}
		return $ids;
	};
	$books = array(
		'one'   => $book( 'bandeins', array( array( 'de', 'e-book', '9', 'instock' ), array( 'fr', 'e-book', '9', 'instock' ), array( 'de', 'printed', '19', 'instock' ) ) ),
		'two'   => $book( 'bandzwei', array( array( 'de', 'e-book', '9', 'instock' ) ) ),
		'three' => $book( 'banddrei', array( array( 'de', 'e-book', '9', 'instock' ), array( 'fr', 'e-book', '9', 'outofstock' ) ) ),
		'alone' => $book( 'ohnereihe', array( array( 'de', 'e-book', '5', 'instock' ) ) ),
	);
	foreach ( array( 'one' => 1, 'two' => 2, 'three' => 3 ) as $key => $volume ) {
		wp_set_object_terms( $books[ $key ]['id'], array( 'Sternenreise' ), 'linguacart_series' );
		update_post_meta( $books[ $key ]['id'], '_linguacart_volume', (string) $volume );
	}
	update_term_meta( get_term_by( 'name', 'Sternenreise', 'linguacart_series' )->term_id, '_linguacart_name_fr', 'Voyage des étoiles' );
	update_post_meta( $books['two']['id'], '_linguacart_title_fr', 'Tome deux' );
	echo wp_json_encode( $books );` ) );
const { one, two, three, alone } = books;

// The scripts after this one find the shop as it was before.
const found = php( `echo wp_json_encode( array( get_option( 'linguacart_edition_list', null ), get_term_by( 'slug', 'printed', 'pa_format' )->name ) );` ).trim();

const browser = await launch();
// Without JavaScript: the series is links and a plain form.
const open = async ( lang, slug, device = 'pc' ) => {
	const context = await browser.newContext( { ...devices[ device ], javaScriptEnabled: false } );
	const page = await context.newPage();
	await page.goto( `${ base }${ prefixes[ lang ] }/produkt/${ slug }/` );
	return page;
};
const cart = async ( page ) => Object.fromEntries( ( await ( await page.context().request.get( `${ base }/wp-json/wc/store/v1/cart` ) ).json() ).items.map( ( item ) => [ item.id, item.quantity ] ) );
const same = ( a, b ) => JSON.stringify( Object.entries( a ).sort() ) === JSON.stringify( Object.entries( b ).sort() );
const notices = async ( page ) => ( await page.locator( '.woocommerce-message, .woocommerce-info, .woocommerce-error, .wc-block-components-notice-banner' ).allInnerTexts() ).join( ' ' );
const add = ( page ) => Promise.all( [ page.waitForEvent( 'load' ), page.click( '.linguacart-series-form button' ) ] );
const data = async ( path ) => [ ...( await get( path ) ).html.matchAll( /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g ) ].map( ( m ) => JSON.parse( m[ 1 ] ) ).filter( ( d ) => d[ '@type' ] === 'Book' );

// Stands in for another plugin, without an argument takes it away. A new file each time: PHP caches them.
let plugins = 0;
const mu = ( code ) => shell( [ 'sh', '-c', 'mkdir -p /var/www/html/wp-content/mu-plugins && cd /var/www/html/wp-content/mu-plugins && rm -f test-series-*.php && if [ -n "$1" ]; then printf %s "$1" > "$2"; fi', 'sh', code ? `<?php ${ code }` : '', `test-series-${ ++plugins }.php` ] );

try {
	let page = await open( 'de', 'ohnereihe' );
	check( 'a book without a series shows none', await page.locator( '.linguacart-series' ).count() === 0 );
	await page.context().close();

	page = await open( 'de', 'bandeins' );
	let series = await page.locator( '.linguacart-series' ).innerText();
	check( 'the series with its volumes in their order', series.includes( 'Reihe: Sternenreise' ) && /Band 1: Bandeins[\s\S]*Band 2: Bandzwei[\s\S]*Band 3: Banddrei/.test( series ), series );
	check( 'the next volume is linked', await page.locator( '.linguacart-next-volume a' ).getAttribute( 'href' ) === `${ base }/produkt/bandzwei/` );
	const chosen = await page.locator( '.linguacart-series-form option:checked' ).innerText();
	check( 'the language of the page is preselected', chosen.includes( 'Deutsch' ), chosen );
	await shot( page, 'series pc' );
	await page.locator( '.linguacart-series-form select' ).selectOption( { label: chosen } );
	await add( page );
	let held = await cart( page );
	check( 'the whole series in one language', same( held, { [ one[ 'de e-book' ] ]: 1, [ two[ 'de e-book' ] ]: 1, [ three[ 'de e-book' ] ]: 1 } ), JSON.stringify( held ) );
	await page.reload();
	check( 'reloading adds nothing again', same( await cart( page ), held ) );
	await page.context().close();

	page = await open( 'fr', 'bandeins', 'phone' );
	series = await page.locator( '.linguacart-series' ).innerText();
	check( 'French: series name and titles are translated', series.includes( 'Série : Voyage des étoiles' ) && series.includes( 'Tome 2 : Tome deux' ), series );
	const french = await page.locator( '.linguacart-series-form option:checked' ).innerText();
	check( 'French is preselected', french.includes( 'Français' ), french );
	const width = await page.evaluate( () => document.documentElement.scrollWidth );
	check( 'phone: the series fits the screen', width <= devices.phone.viewport.width, String( width ) );
	await shot( page, 'series phone' );
	await add( page );
	held = await cart( page );
	const said = await notices( page );
	check( 'only the volumes that can be bought are added', same( held, { [ one[ 'fr e-book' ] ]: 1 } ), JSON.stringify( held ) );
	check( 'the missing and the sold out volume are named', /Tome 2 : Tome deux/.test( said ) && /Tome 3 : Banddrei/.test( said ), said );
	await page.context().close();

	page = await open( 'de', 'banddrei' );
	check( 'the last volume has no next one', await page.locator( '.linguacart-next-volume' ).count() === 0 );
	const printed = await page.locator( '.linguacart-series-form option' ).filter( { hasText: /Gedruckt/ } ).getAttribute( 'value' );
	await page.locator( '.linguacart-series-form select' ).selectOption( printed );
	await add( page );
	check( 'a format only one volume has: that one, the others named', same( await cart( page ), { [ one[ 'de printed' ] ]: 1 } ) && /Band 2[\s\S]*Band 3/.test( await notices( page ) ), await notices( page ) );
	await page.context().close();

	const context = await browser.newContext( devices.pc );
	page = await context.newPage();
	await signIn( page );
	await page.goto( `${ base }/wp-admin/post.php?post=${ alone.id }&action=edit` );
	await page.fill( '#linguacart_series_name', 'Sternenreise' );
	await page.fill( '#linguacart_volume', '4' );
	await Promise.all( [ page.waitForURL( /message=/ ), page.click( '#publish' ) ] );
	const saved = php( `echo implode( ',', wp_get_object_terms( ${ alone.id }, 'linguacart_series', array( 'fields' => 'names' ) ) ), '|', get_post_meta( ${ alone.id }, '_linguacart_volume', true );` ).trim();
	check( 'series and volume are saved on the product', saved === 'Sternenreise|4', saved );
	const renamed = Number( php( `$t = wp_insert_term( 'Altname', 'linguacart_series' ); wp_update_term( $t['term_id'], 'linguacart_series', array( 'name' => 'Neuname' ) ); echo $t['term_id'];` ) );
	await page.fill( '#linguacart_series_name', 'Altname' );
	await Promise.all( [ page.waitForURL( /message=/ ), page.click( '#publish' ) ] );
	const series_of = php( `$t = wp_get_object_terms( ${ alone.id }, 'linguacart_series' ); echo count( $t ), '|', $t[0]->name, '|', $t[0]->term_id === ${ renamed } ? 'old' : 'own';` ).trim();
	check( 'the old name of a renamed series starts its own', series_of === '1|Altname|own', series_of );
	php( `foreach ( array( 'Altname', 'Neuname' ) as $name ) { wp_delete_term( get_term_by( 'name', $name, 'linguacart_series' )->term_id, 'linguacart_series' ); }` );
	await context.close();

	check( 'book data is off until it is switched on', ( await data( '/produkt/bandeins/' ) ).length === 0 );
	wp( 'option', 'update', 'linguacart_book_data', 'yes' );
	const [ book ] = await data( '/produkt/bandeins/' );
	const editions = book?.workExample || [];
	const german = editions.find( ( e ) => e.inLanguage === 'de' && e.bookFormat );
	const paper = editions.find( ( e ) => e.inLanguage === 'de' && ! e.bookFormat );
	check( 'book data: the book, its series and every edition', book?.name === 'Bandeins' && book.isPartOf?.name === 'Sternenreise' && book.position === 1 && editions.length === 3, JSON.stringify( book ) );
	check( 'book data: language, format, ISBN, price and availability', german?.bookFormat === 'https://schema.org/EBook' && german.isbn?.startsWith( '978-3-16-' ) && german.offers.price === '9.00' && german.offers.priceCurrency === 'EUR' && german.offers.availability === 'https://schema.org/InStock', JSON.stringify( german ) );
	check( 'book data: what is unknown is left out', paper && ! ( 'isbn' in paper ), JSON.stringify( paper ) );
	const [ sold ] = await data( '/fr/produkt/banddrei/' );
	check( 'book data: a sold out edition', sold?.workExample.some( ( e ) => e.inLanguage === 'fr' && e.offers.availability === 'https://schema.org/OutOfStock' ), JSON.stringify( sold ) );
	// Another plugin has closed the sale of one edition.
	mu( `foreach ( array( 'woocommerce_is_purchasable', 'woocommerce_variation_is_purchasable' ) as $filter ) {
		add_filter( $filter, fn( $can, $product ) => $product->get_id() === ${ one[ 'de e-book' ] } ? false : $can, 10, 2 );
	}` );
	const [ closed ] = await data( '/produkt/bandeins/' );
	check( 'book data: no offer for what cannot be bought', closed?.workExample.filter( ( e ) => ! e.offers ).length === 1 && closed.workExample.length === 3, JSON.stringify( closed ) );
	mu();
	php( `update_option( 'linguacart_book_data', 'no' );` );

	// A plugin stops one volume after WooCommerce has put it into the cart.
	page = await open( 'de', 'bandeins' );
	await add( page );
	mu( `add_action( 'woocommerce_add_to_cart', function ( $key, $product ) { if ( ${ two.id } === $product ) { throw new Exception( 'Band gesperrt' ); } }, 10, 2 );` );
	await page.goto( `${ base }/produkt/bandeins/` );
	await add( page );
	held = await cart( page );
	check( 'a volume another plugin stops is taken out again, the others stay', same( held, { [ one[ 'de e-book' ] ]: 2, [ two[ 'de e-book' ] ]: 1, [ three[ 'de e-book' ] ]: 2 } ), JSON.stringify( held ) );
	mu();
	await page.context().close();

	// A plugin that only shows editions on a page, which is not known while the form is checked.
	mu( `add_filter( 'woocommerce_available_variation', fn( $data ) => did_action( 'template_redirect' ) ? $data : array_merge( $data, array( 'variation_is_visible' => false ) ) );` );
	page = await open( 'de', 'bandeins' );
	await add( page );
	check( 'after nothing was added the form is still there', await page.locator( '.linguacart-series-form' ).count() === 1 );
	mu();

	// A value that is no text is ignored.
	await page.goto( `${ base }/produkt/bandeins/` );
	await page.locator( '.linguacart-series-form select' ).evaluate( ( select ) => {
		select.options[ select.selectedIndex ].value = 'attribute_pa_book-language=de&attribute_pa_format[]=e-book';
	} );
	await add( page );
	held = await cart( page );
	check( 'a value that is no text is ignored', same( held, { [ two[ 'de e-book' ] ]: 1, [ three[ 'de e-book' ] ]: 1 } ) && ! /Array to string/.test( await page.content() ), JSON.stringify( held ) );
	await page.context().close();

	// A book hidden from the catalog.
	php( `$p = wc_get_product( ${ three.id } ); $p->set_catalog_visibility( 'hidden' ); $p->save();` );
	page = await open( 'de', 'bandeins' );
	const listed = await page.locator( '.linguacart-volumes li' ).count();
	await add( page );
	held = await cart( page );
	check( 'a hidden book is neither listed nor added', listed === 2 && same( held, { [ one[ 'de e-book' ] ]: 1, [ two[ 'de e-book' ] ]: 1 } ), `${ listed } ${ JSON.stringify( held ) }` );
	await page.goto( `${ base }/produkt/banddrei/` );
	check( 'on its own page it is', await page.locator( '.linguacart-volumes [aria-current]' ).count() === 1 );
	await page.context().close();

	// A long name with hyphens stays inside a narrow column.
	wp( 'option', 'update', 'linguacart_edition_list', 'yes' );
	php( `$t = get_term_by( 'slug', 'printed', 'pa_format' ); wp_update_term( $t->term_id, 'pa_format', array( 'name' => 'Hardcover-Sonderausgabe-Großdruck' ) );` );
	page = await open( 'de', 'bandeins', 'phone' );
	const over = await page.evaluate( () => {
		const list = document.querySelector( '.linguacart-edition-list' );
		list.style.width = '190px';
		return [ ...list.querySelectorAll( '.linguacart-word' ) ].map( ( word ) => word.getBoundingClientRect().right - word.closest( '.linguacart-edition-text' ).getBoundingClientRect().right ).reduce( ( a, b ) => Math.max( a, b ), 0 );
	} );
	check( 'a long hyphenated name wraps', over <= 1, String( over ) );
	const lines = await page.locator( '.linguacart-edition-list .linguacart-word' ).filter( { hasText: /^E-/ } ).first().evaluate( ( word ) => word.getClientRects().length );
	check( 'a short one stays whole', lines === 1, String( lines ) );
	await page.context().close();
} finally {
	await browser.close();
	mu();
	php( `list( $list, $name ) = json_decode( base64_decode( '${ Buffer.from( found ).toString( 'base64' ) }' ), true );
		null === $list ? delete_option( 'linguacart_edition_list' ) : update_option( 'linguacart_edition_list', $list );
		delete_option( 'linguacart_book_data' );
		wp_update_term( get_term_by( 'slug', 'printed', 'pa_format' )->term_id, 'pa_format', array( 'name' => $name ) );
		foreach ( array( ${ Object.values( books ).map( ( book ) => book.id ).join() } ) as $id ) {
			wc_get_product( $id )->delete( true );
		}
		wp_delete_term( get_term_by( 'name', 'Sternenreise', 'linguacart_series' )->term_id, 'linguacart_series' );` );
}
done();
