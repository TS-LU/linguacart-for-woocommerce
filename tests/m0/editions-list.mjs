// The list of editions: several editions of a book, each with its quantity, one button. Works on its own books.
import { base, prefixes, wp, php, shell, check, done, launch } from './lib.mjs';
import { devices, shot } from './editions-lib.mjs';

wp( 'linguacart', 'editions', 'setup' );
const books = JSON.parse( php( `
	$book = static function ( string $slug, array $editions, bool $single_only = false ): array {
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
		$product->set_props( array( 'name' => ucfirst( $slug ), 'slug' => $slug, 'sold_individually' => $single_only ) );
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
			$ids[ "$language $format" ] = $edition->save();
		}
		return $ids;
	};
	echo wp_json_encode( array(
		'list'   => $book( 'listenbuch', array( array( 'de', 'e-book', '9', 'instock' ), array( 'en', 'e-book', '9', 'instock' ), array( 'fr', 'e-book', '9', 'instock' ), array( 'de', 'printed', '19', 'outofstock' ) ) ),
		// Created out of order.
		'mixed'  => $book( 'wirrbuch', array( array( 'fr', 'printed', '9', 'instock' ), array( 'de', 'printed', '9', 'instock' ), array( 'en', 'e-book', '9', 'instock' ), array( 'de', 'e-book', '9', 'instock' ), array( 'fr', 'e-book', '9', 'instock' ), array( 'en', 'printed', '9', 'instock' ) ) ),
		'once'   => $book( 'einzelbuch', array( array( 'de', 'e-book', '5', 'instock' ), array( 'fr', 'e-book', '5', 'instock' ) ), true ),
		'single' => $book( 'allein', array( array( 'de', 'e-book', '5', 'instock' ) ) ),
	) );` ) );
const { list, once } = books;
const setting = ( value ) => wp( 'option', 'update', 'linguacart_edition_list', value );
const browser = await launch();
// A must-use plugin for one check, written without the shell reading its text.
const mu = ( path, code ) => shell( [ 'sh', '-c', 'printf %s "$1" > "$2"', 'sh', code, path ] );

// Without JavaScript throughout: the list is a plain form.
const open = async ( lang, slug, device = 'pc' ) => {
	const context = await browser.newContext( { ...devices[ device ], javaScriptEnabled: false } );
	const page = await context.newPage();
	await page.goto( `${ base }${ prefixes[ lang ] }/produkt/${ slug }/` );
	return page;
};
const field = ( page, id ) => page.locator( `#linguacart-quantity-${ id }` );
const submit = ( page ) => Promise.all( [ page.waitForEvent( 'load' ), page.click( '.linguacart-edition-list button[type="submit"]' ) ] );
// What the shop holds for this visitor, as variation => quantity.
const cart = async ( page ) => Object.fromEntries( ( await ( await page.context().request.get( `${ base }/wp-json/wc/store/v1/cart` ) ).json() ).items.map( ( item ) => [ item.id, item.quantity ] ) );
const same = ( a, b ) => JSON.stringify( Object.entries( a ).sort() ) === JSON.stringify( Object.entries( b ).sort() );
const errors = async ( page ) => ( await page.locator( '.woocommerce-error, .wc-block-components-notice-banner.is-error' ).allInnerTexts() ).join( ' ' );
// The other languages are closed: the summary opens them, without a script.
const expand = async ( page ) => {
	if ( await page.locator( '.linguacart-more:not([open])' ).count() ) {
		await page.click( '.linguacart-more summary' );
	}
};
const fill = async ( page, quantities ) => {
	await expand( page );
	for ( const [ id, quantity ] of quantities ) {
		await field( page, id ).fill( String( quantity ) );
	}
};

try {
	setting( 'no' );
	let page = await open( 'de', 'listenbuch' );
	check( 'switched off: WooCommerce’s own form', await page.locator( '.linguacart-edition-list' ).count() === 0 && await page.locator( 'form.variations_form' ).count() === 1 );
	await page.context().close();
	setting( 'yes' );

	page = await open( 'de', 'allein' );
	check( 'a single edition keeps the usual view', await page.locator( '.linguacart-edition-list' ).count() === 0 && await page.locator( 'form.variations_form' ).count() === 1 );
	await page.context().close();

	const words = { de: [ 'Menge:', 'Zurzeit nicht verfügbar|Nicht vorrätig' ], en: [ 'Quantity:', 'Out of stock' ], fr: [ 'Quantité :', 'Rupture de stock' ], it: [ 'Quantità:', 'Esaurito' ] };
	for ( const [ lang, [ quantity, unavailable ] ] of Object.entries( words ) ) {
		page = await open( lang, 'listenbuch' );
		const rows = page.locator( '.linguacart-edition-list li' );
		const inSight = await page.locator( '.linguacart-edition-list li:visible' ).count();
		if ( lang === 'it' ) {
			check( 'it: without an edition in the language all are in sight', inSight === 4 && await page.locator( '.linguacart-more' ).count() === 0, String( inSight ) );
		} else {
			const summary = { de: '2 weitere Sprachen', en: '2 more languages', fr: '2 autres langues' }[ lang ];
			check( `${ lang }: only the language of the page is in sight, the others are counted`, inSight === ( lang === 'de' ? 2 : 1 ) && ( await page.locator( '.linguacart-more summary' ).innerText() ).trim() === summary, `${ inSight }` );
		}
		const flag = page.locator( `.linguacart-edition-list li:has(#linguacart-quantity-${ list[ 'en e-book' ] }) img.linguacart-flag` );
		check( `${ lang }: the flag is decoration beside the name`, ( await flag.getAttribute( 'src' ) ).endsWith( '/assets/flags/en.svg' ) && await flag.getAttribute( 'alt' ) === '' );
		const amounts = await Promise.all( [ 'de e-book', 'en e-book', 'fr e-book', 'de printed' ].map( ( e ) => page.locator( `#linguacart-quantity-${ list[ e ] }-price` ).count().then( async ( found ) => ( found ? ( await page.locator( `#linguacart-quantity-${ list[ e ] }-price` ).textContent() ).match( /\d+/ )?.[ 0 ] : '' ) ) ) );
		const sold = ( await page.locator( `.linguacart-unavailable .linguacart-edition-price` ).textContent() ).match( /\d+/ )?.[ 0 ];
		check( `${ lang }: each row has its own price where the editions cost differently`, await page.locator( '.linguacart-edition-list .price' ).count() === 4 && amounts.slice( 0, 3 ).join() === '9,9,9' && sold === '19', `${ amounts } ${ sold }` );
		await expand( page );
		const text = await page.locator( '.linguacart-edition-list' ).innerText();
		const values = await Promise.all( [ 'de e-book', 'en e-book', 'fr e-book' ].map( ( e ) => field( page, list[ e ] ).inputValue() ) );
		const expected = [ 'de', 'en', 'fr' ].map( ( l ) => ( l === ( lang === 'it' ? 'de' : lang ) ? '1' : '0' ) );
		check( `${ lang }: every edition is listed, the preselected one first`, await rows.count() === 4 && await rows.first().locator( `#linguacart-quantity-${ list[ `${ lang === 'it' ? 'de' : lang } e-book` ] }` ).count() === 1, text );
		check( `${ lang }: one piece of the edition in the language of the page`, values.join() === expected.join(), values.join() );
		check( `${ lang }: the sold out edition is shown without a quantity`, await field( page, list[ 'de printed' ] ).count() === 0 && new RegExp( unavailable, 'i' ).test( text ), text );
		check( `${ lang }: the quantity fields are labelled`, ( await page.getByLabel( quantity ).and( page.locator( 'input' ) ).count() ) === 3, String( await page.getByLabel( quantity ).and( page.locator( 'input' ) ).count() ) );
		check( `${ lang }: the notice appears only without an edition in the language`, await page.locator( '.linguacart-edition-notice' ).count() === ( lang === 'it' ? 1 : 0 ) );
		await page.context().close();
	}

	// The values of an attribute have their order on the book, here the one they were given.
	const mixed = books.mixed;
	const order = JSON.parse( php( `echo wp_json_encode( array( wc_get_product_terms( ${ mixed.id }, 'pa_book-language', array( 'fields' => 'slugs' ) ), wc_get_product_terms( ${ mixed.id }, 'pa_format', array( 'fields' => 'slugs' ) ) ) );` ) );
	page = await open( 'fr', 'wirrbuch' );
	const shown = await page.locator( '.linguacart-edition-list input.qty' ).evaluateAll( ( inputs ) => inputs.map( ( input ) => Number( input.id.split( '-' ).pop() ) ) );
	const sorted = order[ 0 ].flatMap( ( l ) => order[ 1 ].map( ( f ) => `${ l } ${ f }` ) );
	const first = sorted.find( ( e ) => shown[ 0 ] === mixed[ e ] );
	const expected = [ first, ...sorted.filter( ( e ) => e !== first && e.startsWith( 'fr ' ) ), ...sorted.filter( ( e ) => ! e.startsWith( 'fr ' ) ) ].map( ( e ) => mixed[ e ] );
	check( 'sorted by the page language, then by language and format', first?.startsWith( 'fr ' ) && shown.join() === expected.join(), `${ shown } / ${ expected }` );
	await page.context().close();

	for ( const [ device, lang ] of [ [ 'phone', 'de' ], [ 'pc', 'fr' ] ] ) {
		page = await open( lang, 'listenbuch', device );
		await fill( page, [ [ list[ 'de e-book' ], 3 ], [ list[ 'fr e-book' ], 2 ], [ list[ 'en e-book' ], 1 ] ] );
		const width = await page.evaluate( () => document.documentElement.scrollWidth );
		check( `${ device }: the list fits the screen`, width <= devices[ device ].viewport.width, String( width ) );
		await shot( page, `edition-list ${ device }` );
		await submit( page );
		const held = await cart( page );
		const message = ( await page.locator( '.woocommerce-message, .wc-block-components-notice-banner.is-success' ).allInnerTexts() ).join( ' ' );
		const named = lang === 'de' ? [ 'Deutsch', 'Französisch', 'Englisch' ] : [ 'Allemand', 'Français', 'Anglais' ];
		check( `${ device }: the message names the editions`, named.every( ( word ) => message.includes( word ) ), message );
		check( `${ device }: one button adds 3 German, 2 French and 1 English`, same( held, { [ list[ 'de e-book' ] ]: 3, [ list[ 'fr e-book' ] ]: 2, [ list[ 'en e-book' ] ]: 1 } ), JSON.stringify( held ) );
		await page.reload();
		check( `${ device }: reloading adds nothing again`, same( await cart( page ), held ) );
		await page.context().close();
	}

	page = await open( 'en', 'listenbuch' );
	await fill( page, [ [ list[ 'en e-book' ], 2 ] ] );
	await field( page, list[ 'en e-book' ] ).focus();
	await Promise.all( [ page.waitForEvent( 'load' ), page.keyboard.press( 'Enter' ) ] );
	check( 'the Enter key sends the list', same( await cart( page ), { [ list[ 'en e-book' ] ]: 2 } ), JSON.stringify( await cart( page ) ) );
	await page.context().close();

	page = await open( 'de', 'listenbuch' );
	await fill( page, [ [ list[ 'de e-book' ], 0 ] ] );
	await submit( page );
	check( 'no quantity: a message, nothing added', ( await errors( page ) ).includes( 'mindestens eine Ausgabe' ) && same( await cart( page ), {} ), await errors( page ) );
	await page.context().close();

	// Both editions take from one stock of the book: each passes alone, WooCommerce refuses the second.
	php( `$p = wc_get_product( ${ list.id } ); $p->set_manage_stock( true ); $p->set_stock_quantity( 3 ); $p->save();` );
	page = await open( 'de', 'listenbuch' );
	await fill( page, [ [ list[ 'de e-book' ], 2 ], [ list[ 'fr e-book' ], 2 ] ] );
	await submit( page );
	check( 'not enough stock for all: nothing is added, the edition is named', same( await cart( page ), {} ) && ( await errors( page ) ).includes( 'Französisch' ) && ( await errors( page ) ).includes( 'nichts in den Warenkorb' ), `${ JSON.stringify( await cart( page ) ) } ${ await errors( page ) }` );
	check( 'a quantity in another language keeps the list open after a refusal', await page.locator( '.linguacart-more[open]' ).count() === 1 );
	check( 'the quantities stay as entered', await field( page, list[ 'fr e-book' ] ).inputValue() === '2' );
	// What was in the cart before stays.
	await fill( page, [ [ list[ 'de e-book' ], 1 ], [ list[ 'fr e-book' ], 0 ] ] );
	await submit( page );
	await page.goto( `${ base }/produkt/listenbuch/` );
	await fill( page, [ [ list[ 'de e-book' ], 1 ], [ list[ 'fr e-book' ], 2 ] ] );
	await submit( page );
	check( 'a refused list leaves the cart as it was', same( await cart( page ), { [ list[ 'de e-book' ] ]: 1 } ), JSON.stringify( await cart( page ) ) );
	await page.context().close();
	php( `$p = wc_get_product( ${ list.id } ); $p->set_manage_stock( false ); $p->save();` );

	// Signed in, the cart is also kept with the account: taking back has to reach it.
	php( `wp_insert_user( array( 'user_login' => 'listkunde', 'user_pass' => 'listkunde-local-only', 'user_email' => 'listkunde@example.com', 'role' => 'customer' ) ); $p = wc_get_product( ${ list.id } ); $p->set_manage_stock( true ); $p->set_stock_quantity( 3 ); $p->save();` );
	page = await open( 'de', 'listenbuch' );
	await page.goto( `${ base }/wp-login.php` );
	await page.fill( '#user_login', 'listkunde' );
	await page.fill( '#user_pass', 'listkunde-local-only' );
	await Promise.all( [ page.waitForEvent( 'load' ), page.click( '#wp-submit' ) ] );
	await page.goto( `${ base }/produkt/listenbuch/` );
	await fill( page, [ [ list[ 'de e-book' ], 2 ], [ list[ 'fr e-book' ], 2 ] ] );
	await submit( page );
	const refused = await errors( page );
	await page.goto( `${ base }/produkt/listenbuch/` );
	const kept = async () => {
		// The Store API wants a nonce for a signed-in customer, the cart page shows the same.
		await page.goto( `${ base }/produkt/listenbuch/` );
		return JSON.parse( php( `$u = get_user_by( 'login', 'listkunde' ); $saved = get_user_meta( $u->ID, '_woocommerce_persistent_cart_' . get_current_blog_id(), true ); $out = array(); foreach ( (array) ( $saved['cart'] ?? array() ) as $item ) { $out[ $item['variation_id'] ] = $item['quantity']; } echo wp_json_encode( (object) $out );` ) );
	};
	check( 'signed in: a refused list leaves no part in the kept cart', refused.includes( 'nichts in den Warenkorb' ) && same( await kept(), {} ), JSON.stringify( await kept() ) );
	await page.goto( `${ base }/cart/` );
	await page.waitForLoadState( 'networkidle' );
	const lines = async () => page.evaluate( async () => ( await ( await fetch( '/wp-json/wc/store/v1/cart' ) ).json() ).items?.length );
	check( 'signed in: the cart is empty', ( await page.locator( 'body' ).innerHTML() ).includes( 'listenbuch/?attribute' ) === false, String( await lines().catch( () => '' ) ) );
	// What was there before stays, in the kept cart too.
	await page.goto( `${ base }/produkt/listenbuch/` );
	await fill( page, [ [ list[ 'de e-book' ], 1 ] ] );
	await submit( page );
	await page.goto( `${ base }/produkt/listenbuch/` );
	await fill( page, [ [ list[ 'de e-book' ], 1 ], [ list[ 'fr e-book' ], 2 ] ] );
	await submit( page );
	check( 'signed in: a refused list leaves the kept cart as it was', same( await kept(), { [ list[ 'de e-book' ] ]: 1 } ), JSON.stringify( await kept() ) );
	await page.context().close();
	php( `$p = wc_get_product( ${ list.id } ); $p->set_manage_stock( false ); $p->save(); require_once ABSPATH . 'wp-admin/includes/user.php'; wp_delete_user( get_user_by( 'login', 'listkunde' )->ID );` );

	// Texts another plugin adds for WooCommerce's variation form, a pre-order hint for example.
	const texts = '/var/www/html/wp-content/mu-plugins/linguacart-test-texts.php';
	const paged = '/var/www/html/wp-content/mu-plugins/linguacart-test-texts-paged.php';
	mu( texts, `<?php add_filter( 'woocommerce_available_variation', static function ( $d ) { $d['variation_description'] .= '<p class="test-hint">Added hint <strong>bold</strong></p><script>window.bad=1</script>'; $d['availability_html'] .= '<p class="test-availability">Added availability</p>'; return $d; } );` );
	try {
		page = await open( 'en', 'listenbuch' );
		const html = await page.locator( '.linguacart-edition-list' ).innerHTML();
		check( 'other plugins: their description and availability texts show', await page.locator( '.linguacart-edition-list .test-hint strong' ).count() === 4 && await page.locator( '.linguacart-edition-list .test-availability' ).count() === 4, html );
		check( 'other plugins: scripts in those texts are taken out', ! html.includes( '<script' ) );
		// Some ask which page it is, which nobody knows yet while a sent form is checked.
		// A file of its own: PHP looks at a changed file only every two seconds.
		shell( [ 'rm', texts ] );
		mu( paged, `<?php add_filter( 'woocommerce_available_variation', static function ( $d ) { if ( is_product() ) { $d['variation_description'] .= '<p class="test-hint">Added hint</p>'; } return $d; } );` );
		const refused = await ( await page.context().request.post( `${ base }/en/produkt/listenbuch/`, { form: { linguacart_add_editions: String( list.id ), [ `linguacart_quantity[${ once[ 'fr e-book' ] }]` ]: '1' } } ) ).text();
		check( 'other plugins: their texts are there after a refused form', refused.includes( 'no longer available' ) && refused.split( 'class="test-hint"' ).length === 5, String( refused.split( 'class="test-hint"' ).length - 1 ) );
		await page.context().close();
	} finally {
		shell( [ 'rm', '-f', texts, paged ] );
	}

	page = await open( 'de', 'listenbuch' );
	await page.goto( `${ base }/produkt/listenbuch/?attribute_pa_book-language=fr&attribute_pa_format=e-book` );
	check( 'an address naming another language opens the list', await field( page, list[ 'fr e-book' ] ).isVisible() );
	await page.context().close();

	// A theme that centers the buying area.
	page = await open( 'de', 'listenbuch' );
	const align = await page.evaluate( () => {
		document.querySelector( '.linguacart-edition-list' ).parentElement.style.textAlign = 'center';
		return getComputedStyle( document.querySelector( '.linguacart-edition-name' ) ).textAlign;
	} );
	check( 'the rows set their own alignment', align === 'start', align );
	await page.context().close();

	// With JavaScript, the part cannot be closed over a chosen quantity.
	const scripted = await browser.newContext( devices.pc );
	page = await scripted.newPage();
	await page.goto( `${ base }/produkt/listenbuch/` );
	const summary = page.locator( '.linguacart-more summary' );
	const isOpen = () => page.locator( '.linguacart-more' ).evaluate( ( more ) => new Promise( ( resolve ) => setTimeout( () => resolve( more.open ), 100 ) ) );
	await fill( page, [ [ list[ 'fr e-book' ], 2 ] ] );
	await summary.click();
	check( 'the list stays open over a chosen quantity', await isOpen() && await field( page, list[ 'fr e-book' ] ).isVisible() );
	await field( page, list[ 'fr e-book' ] ).fill( '0' );
	await summary.click();
	check( 'without a quantity it closes', ! ( await isOpen() ) );
	await scripted.close();

	// Minus and plus, with a theme that gives quantity fields a large box and brings its own buttons.
	const roomy = await browser.newContext( devices.phone );
	page = await roomy.newPage();
	await page.goto( `${ base }/produkt/listenbuch/` );
	await page.addStyleTag( { content: '.quantity input.qty, input[type=number] { padding: 30px; height: 74px; margin: 10px 0; } button { padding: 20px 40px; min-width: 120px; }' } );
	await page.evaluate( () => document.querySelector( '.linguacart-stepper' ).insertAdjacentHTML( 'beforeend', '<button type="button" class="plus">+</button>' ) );
	const step = ( id, direction ) => page.locator( `button[aria-controls="linguacart-quantity-${ id }"][data-direction="${ direction }"]` );
	const locked = async ( id, direction ) => ( await step( id, direction ).getAttribute( 'aria-disabled' ) ) === 'true';
	const own = list[ 'de e-book' ];
	const boxes = await Promise.all( [ step( own, -1 ), field( page, own ), step( own, 1 ) ].map( ( part ) => part.boundingBox() ) );
	check( 'minus, field and plus in one line, 44 px to tap', boxes[ 0 ].x < boxes[ 1 ].x && boxes[ 1 ].x < boxes[ 2 ].x && boxes.every( ( box ) => box.y === boxes[ 1 ].y && Math.round( box.height ) === 44 ) && Math.round( boxes[ 0 ].width ) === 44, JSON.stringify( boxes ) );
	check( 'a theme’s own buttons are not shown twice', ! ( await page.locator( 'button.plus' ).isVisible() ) );
	check( 'the buttons name the language', ( await step( own, 1 ).getAttribute( 'aria-label' ) ) === 'Menge erhöhen: Deutsch, E-Book' || ( await step( own, 1 ).getAttribute( 'aria-label' ) ) === 'Menge erhöhen: Deutsch' );
	await step( own, -1 ).click();
	check( 'minus goes down to 0 and is locked there', await field( page, own ).inputValue() === '0' && await locked( own, -1 ) );
	await step( own, 1 ).click();
	await step( own, 1 ).click();
	check( 'plus counts up', await field( page, own ).inputValue() === '2' && ! ( await locked( own, -1 ) ) );
	await expand( page );
	await step( list[ 'fr e-book' ], 1 ).click();
	await page.locator( '.linguacart-more summary' ).click();
	await page.waitForTimeout( 100 );
	check( 'a quantity set with plus keeps the part open', await page.locator( '.linguacart-more[open]' ).count() === 1 );
	await shot( page, 'edition-list stepper' );
	await submit( page );
	check( 'the quantities set with the buttons are added', same( await cart( page ), { [ own ]: 2, [ list[ 'fr e-book' ] ]: 1 } ), JSON.stringify( await cart( page ) ) );
	// One format and one price: nothing but the language in a line.
	await page.goto( `${ base }/produkt/einzelbuch/` );
	await page.addStyleTag( { content: '.quantity input.qty, input[type=number] { padding: 30px; height: 74px; margin: 10px 0; } button { padding: 20px 40px; min-width: 120px; }' } );
	const heights = await page.locator( '.linguacart-edition-list li:visible, .linguacart-more summary' ).evaluateAll( ( lines ) => lines.map( ( line ) => Math.round( line.getBoundingClientRect().height ) ) );
	check( 'lines stay low in such a theme', heights.length === 2 && heights.every( ( height ) => height >= 44 && height <= 48 ), heights.join() );
	await shot( page, 'edition-list compact' );
	// A theme that puts the field into an element of its own, and marks the focus with a shadow only.
	await page.goto( `${ base }/produkt/listenbuch/` );
	await page.addStyleTag( { content: 'button:focus, button:focus-visible { outline: none; box-shadow: 0 0 0 3px red; }' } );
	await field( page, own ).evaluate( ( input ) => {
		const wrap = document.createElement( 'span' );
		wrap.className = 'theme-wrap';
		input.replaceWith( wrap );
		wrap.append( input );
		wrap.insertAdjacentHTML( 'beforeend', '<button type="button" class="plus">+</button>' );
	} );
	check( 'a field the theme wraps stays in sight, without that theme’s buttons', await field( page, own ).isVisible() && ! ( await page.locator( '.theme-wrap button.plus' ).isVisible() ) );
	await field( page, own ).focus();
	await page.keyboard.press( 'Tab' );
	const ring = await step( own, 1 ).evaluate( ( button ) => [ button === document.activeElement, getComputedStyle( button ).outlineStyle, getComputedStyle( button ).outlineWidth ] );
	check( 'the keyboard focus on a button can be seen', ring[ 0 ] && ring[ 1 ] === 'solid' && ring[ 2 ] === '2px', JSON.stringify( ring ) );
	await roomy.close();

	const bare = await browser.newContext( { ...devices.phone, javaScriptEnabled: false } );
	page = await bare.newPage();
	await page.goto( `${ base }/produkt/listenbuch/` );
	check( 'without a script: the number field and no buttons', await field( page, own ).isVisible() && await page.locator( '.linguacart-step:visible' ).count() === 0 );
	await bare.close();

	const bounded = '/var/www/html/wp-content/mu-plugins/linguacart-test-bounds.php';
	mu( bounded, `<?php add_filter( 'woocommerce_quantity_input_args', static fn( $a ) => array_merge( $a, array( 'min_value' => 4, 'max_value' => 8, 'step' => 2 ) ) );` );
	try {
		const context = await browser.newContext( devices.pc );
		page = await context.newPage();
		await page.goto( `${ base }/produkt/listenbuch/` );
		const id = list[ 'de e-book' ];
		const plus = page.locator( `button[aria-controls="linguacart-quantity-${ id }"][data-direction="1"]` );
		const minus = page.locator( `button[aria-controls="linguacart-quantity-${ id }"][data-direction="-1"]` );
		const seen = [];
		for ( const button of [ minus, plus, plus, plus, minus ] ) {
			await button.click( { force: true } );
			seen.push( await field( page, id ).inputValue() );
		}
		await plus.click();
		check( 'minimum, maximum and step hold for the buttons', seen.join() === '0,4,6,8,6' && await field( page, id ).inputValue() === '8' && await plus.getAttribute( 'aria-disabled' ) === 'true', seen.join() );
		await page.context().close();
	} finally {
		shell( [ 'rm', bounded ] );
	}

	// The same entered price in two tax classes: the prices shown differ, so each row has one.
	const before = JSON.parse( php( `$keys = array( 'woocommerce_calc_taxes', 'woocommerce_tax_display_shop', 'woocommerce_prices_include_tax', 'woocommerce_default_customer_address' );
		echo wp_json_encode( array_combine( $keys, array_map( 'get_option', $keys ) ) );` ) );
	const rates = JSON.parse( php( `update_option( 'woocommerce_calc_taxes', 'yes' ); update_option( 'woocommerce_tax_display_shop', 'incl' ); update_option( 'woocommerce_prices_include_tax', 'no' ); update_option( 'woocommerce_default_customer_address', 'base' );
		$e = wc_get_product( ${ once[ 'fr e-book' ] } ); $e->set_tax_class( 'reduced-rate' ); $e->save();
		$ids = array();
		foreach ( array( '' => '17', 'reduced-rate' => '3' ) as $class => $rate ) {
			$ids[] = WC_Tax::_insert_tax_rate( array( 'tax_rate' => $rate, 'tax_rate_name' => 'Test', 'tax_rate_class' => $class, 'tax_rate_priority' => 1 ) );
		}
		wc_delete_product_transients( ${ once.id } ); echo wp_json_encode( $ids );` ) );
	try {
		page = await open( 'de', 'einzelbuch' );
		await expand( page );
		const prices = await page.locator( '.linguacart-edition-list .price' ).allInnerTexts();
		check( 'tax classes apart: each row has its price', prices.length === 2 && prices[ 0 ] !== prices[ 1 ], prices.join( ' / ' ) );
		await page.context().close();
	} finally {
		php( `foreach ( array( ${ rates } ) as $id ) { WC_Tax::_delete_tax_rate( $id ); }
			foreach ( json_decode( '${ JSON.stringify( before ) }', true ) as $key => $value ) { false === $value ? delete_option( $key ) : update_option( $key, $value ); }
			$e = wc_get_product( ${ once[ 'fr e-book' ] } ); $e->set_tax_class( '' ); $e->save(); wc_delete_product_transients( ${ once.id } );` );
	}

	const stock = ( status ) => php( `foreach ( wc_get_product( ${ once.id } )->get_children() as $id ) { $e = wc_get_product( $id ); $e->set_stock_status( '${ status }' ); $e->save(); }` );
	stock( 'outofstock' );
	try {
		page = await open( 'de', 'einzelbuch' );
		await expand( page );
		const text = await page.locator( '.linguacart-edition-list' ).innerText();
		check( 'nothing to buy: not yet available, no button, one price above', text.split( 'Noch nicht erhältlich' ).length === 3 && ! text.includes( 'Nicht vorrätig' ) && await page.locator( '.linguacart-edition-list button, .linguacart-edition-list .price' ).count() === 0, text );
		await page.context().close();
	} finally {
		stock( 'instock' );
	}

	page = await open( 'fr', 'einzelbuch' );
	await expand( page );
	check( 'sold individually: the field allows one', await field( page, once[ 'fr e-book' ] ).getAttribute( 'max' ) === '1' );
	// A form that was not filled in by the page.
	const send = async ( quantities ) => ( await page.context().request.post( `${ base }/fr/produkt/einzelbuch/`, { form: { linguacart_add_editions: String( once.id ), ...Object.fromEntries( quantities.map( ( [ id, n ] ) => [ `linguacart_quantity[${ id }]`, String( n ) ] ) ) } } ) ).text();
	let html = await send( [ [ once[ 'fr e-book' ], 1 ], [ once[ 'de e-book' ], 2 ] ] );
	check( 'sold individually: two are refused, and the other edition with them', html.includes( 'un seul exemplaire' ) && same( await cart( page ), {} ), JSON.stringify( await cart( page ) ) );
	await send( [ [ once[ 'fr e-book' ], 1 ], [ once[ 'de e-book' ], 1 ] ] );
	check( 'sold individually: one of each edition', same( await cart( page ), { [ once[ 'fr e-book' ] ]: 1, [ once[ 'de e-book' ] ]: 1 } ), JSON.stringify( await cart( page ) ) );
	html = await send( [ [ once[ 'fr e-book' ], 1 ] ] );
	check( 'sold individually: not a second time', html.includes( 'un seul exemplaire' ) && ( await cart( page ) )[ once[ 'fr e-book' ] ] === 1 );
	html = await send( [ [ list[ 'de e-book' ], 1 ] ] );
	check( 'an edition of another book is not added', html.includes( 'n’est plus disponible' ) && ! ( await cart( page ) )[ list[ 'de e-book' ] ] );
	await page.context().close();

	// Limits of other plugins, as on WooCommerce's quantity field.
	const limits = '/var/www/html/wp-content/mu-plugins/linguacart-test-limits.php';
	mu( limits, `<?php add_filter( 'woocommerce_quantity_input_args', static fn( $a ) => array_merge( $a, array( 'min_value' => 2, 'max_value' => 4 ) ) );` );
	try {
		page = await open( 'en', 'listenbuch' );
		check( 'limits: the preselected edition starts with the minimum', await field( page, list[ 'en e-book' ] ).inputValue() === '2' );
		for ( const [ quantity, word ] of [ [ 1, 'minimum quantity' ], [ 5, 'maximum quantity' ] ] ) {
			const reply = await ( await page.context().request.post( `${ base }/en/produkt/listenbuch/`, { form: { linguacart_add_editions: String( list.id ), [ `linguacart_quantity[${ list[ 'en e-book' ] }]` ]: String( quantity ) } } ) ).text();
			check( `limits: ${ quantity } is refused`, reply.includes( word ) && same( await cart( page ), {} ) );
		}
		await page.context().close();
	} finally {
		shell( [ 'rm', limits ] );
	}

	// A minimum between two steps: the preselected quantity has to pass the browser's own check.
	// A file of its own: PHP looks at a changed file only every two seconds.
	const steps = '/var/www/html/wp-content/mu-plugins/linguacart-test-steps.php';
	mu( steps, `<?php add_filter( 'woocommerce_quantity_input_args', static fn( $a ) => array_merge( $a, array( 'min_value' => 3, 'step' => 2 ) ) );` );
	try {
		page = await open( 'en', 'listenbuch' );
		check( 'steps: the browser accepts the preselected quantity', await field( page, list[ 'en e-book' ] ).inputValue() === '4' && await page.locator( '.linguacart-edition-list' ).evaluate( ( form ) => form.checkValidity() ) );
		await fill( page, [ [ list[ 'en e-book' ], 5 ] ] );
		await page.locator( '.linguacart-edition-list' ).evaluate( ( form ) => ( form.noValidate = true ) );
		await submit( page );
		check( 'steps: a quantity between two steps is refused', ( await errors( page ) ).includes( 'multiple of 2' ) && same( await cart( page ), {} ), await errors( page ) );
		await fill( page, [ [ list[ 'en e-book' ], 6 ] ] );
		await submit( page );
		check( 'steps: a multiple of the step is added', same( await cart( page ), { [ list[ 'en e-book' ] ]: 6 } ), JSON.stringify( await cart( page ) ) );
		await page.context().close();
	} finally {
		shell( [ 'rm', steps ] );
	}

	// A step that whole quantities cannot have counts as 1.
	const fraction = '/var/www/html/wp-content/mu-plugins/linguacart-test-fraction.php';
	mu( fraction, `<?php add_filter( 'woocommerce_quantity_input_args', static fn( $a ) => array_merge( $a, array( 'step' => 0.5 ) ) );` );
	try {
		page = await open( 'en', 'listenbuch' );
		await submit( page );
		check( 'steps: a step below 1 counts as 1', ( await cart( page ) )[ list[ 'en e-book' ] ] === 1, JSON.stringify( await cart( page ) ) );
		await page.context().close();
	} finally {
		shell( [ 'rm', fraction ] );
	}

	// The newer block "Add to cart with options".
	const block = php( `
		$id = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => 'Liste', 'post_name' => 'liste-block', 'post_content' => '<!-- wp:woocommerce/single-product {"productId":${ list.id }} --><div class="wp-block-woocommerce-single-product"><!-- wp:woocommerce/add-to-cart-with-options /--></div><!-- /wp:woocommerce/single-product -->' ) );
		pll_set_post_language( $id, 'en' ); echo get_permalink( $id );` );
	page = await ( await browser.newContext( devices.phone ) ).newPage();
	await page.goto( block );
	check( 'options block: the list in place of the selectors', await page.locator( '.linguacart-edition-list' ).count() === 1 && await page.locator( 'input[name="attribute_pa_book-language"]' ).count() === 0 );
	await submit( page );
	check( 'options block: the list adds to the cart', ( await cart( page ) )[ list[ 'en e-book' ] ] === 1, JSON.stringify( await cart( page ) ) );
	await page.context().close();

	// A narrow column, as beside a large cover: the quantity goes below the text, and no word is broken.
	page = await open( 'de', 'listenbuch', 'pc' );
	const narrow = await page.evaluate( () => {
		document.querySelector( '.linguacart-edition-list' ).style.width = '154px';
		return [ ...document.querySelectorAll( '.linguacart-edition-list li' ) ].filter( ( row ) => row.querySelector( 'input.qty' ) ).map( ( row ) => {
			const broken = [];
			const walker = document.createTreeWalker( row.querySelector( '.linguacart-edition-name' ), NodeFilter.SHOW_TEXT );
			for ( let text = walker.nextNode(); text; text = walker.nextNode() ) {
				if ( text.parentElement.classList.contains( 'screen-reader-text' ) ) {
					continue;
				}
				for ( const word of text.textContent.matchAll( /[^\s,]+/g ) ) {
					const range = document.createRange();
					range.setStart( text, word.index );
					range.setEnd( text, word.index + word[ 0 ].length );
					if ( range.getClientRects().length > 1 ) {
						broken.push( word[ 0 ] );
					}
				}
			}
			const quantity = row.querySelector( 'div.quantity' ).getBoundingClientRect();
			return { broken, below: ! row.getClientRects().length || quantity.top >= row.querySelector( '.linguacart-edition-text' ).getBoundingClientRect().bottom };
		} );
	} );
	check( 'narrow column: quantity below the name, no word broken', narrow.length > 0 && narrow.every( ( row ) => row.below && ! row.broken.length ), JSON.stringify( narrow ) );
	await page.context().close();

	const theme = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();
	wp( 'theme', 'activate', 'storefront' );
	try {
		page = await open( 'de', 'listenbuch', 'phone' );
		const width = await page.evaluate( () => document.documentElement.scrollWidth );
		check( 'classic theme: the list is there once and fits a phone', await page.locator( '.linguacart-edition-list' ).count() === 1 && await page.locator( 'form.variations_form' ).count() === 0 && width <= 390, String( width ) );
		await shot( page, 'edition-list storefront' );
		await submit( page );
		check( 'classic theme: the list adds to the cart', ( await cart( page ) )[ list[ 'de e-book' ] ] === 1 );
		await page.context().close();
	} finally {
		wp( 'theme', 'activate', theme );
	}

	const log = shell( [ 'sh', '-c', 'grep -i "linguacart" /tmp/debug.log || true' ] );
	check( 'no PHP messages of the plugin', ! log.trim(), log.slice( 0, 800 ) );
} finally {
	setting( 'no' );
	// The checks after this one count products and texts.
	php( `$page = get_posts( array( 'post_type' => 'page', 'name' => 'liste-block', 'lang' => '' ) );
		foreach ( array( ${ Object.values( books ).map( ( b ) => b.id ) } ) as $id ) { wc_get_product( $id )->delete( true ); }
		foreach ( $page as $p ) { wp_delete_post( $p->ID, true ); }` );
	await browser.close();
}
done();
