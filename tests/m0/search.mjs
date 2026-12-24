// Search: customers find products by translated texts, on search pages, in the numbers of the filters and in the Store API.
import { base, wp, php, shell, check, debug, done, get, matches } from './lib.mjs';

const theme = wp( 'theme', 'list', '--status=active', '--field=name' ).trim();
// Two books: one has the words in the title, the newer one only in the long description. Italian has no translation.
const data = JSON.parse( php( `
	$taxonomy = wc_attribute_taxonomy_name_by_id( wc_create_attribute( array( 'name' => 'Suchthema' ) ) ); register_taxonomy( $taxonomy, 'product' );
	$term = wp_insert_term( 'Vogel', $taxonomy )['term_id'];
	$make = function ( $slug, $name, $long, $price, $texts ) use ( $taxonomy, $term ) {
		$attribute = new WC_Product_Attribute(); $attribute->set_id( wc_attribute_taxonomy_id_by_name( $taxonomy ) ); $attribute->set_name( $taxonomy ); $attribute->set_options( array( $term ) ); $attribute->set_visible( true );
		$p = new WC_Product_Simple(); $p->set_props( array( 'name' => $name, 'slug' => $slug, 'description' => $long, 'regular_price' => $price, 'attributes' => array( $attribute ) ) ); $p->save();
		foreach ( $texts as $key => $text ) { update_post_meta( $p->get_id(), "_linguacart_$key", wp_slash( $text ) ); }
		return $p->get_id();
	};
	$ids = array(
		$make( 'suchfalke', 'Wanderfalke', 'Ein Vogelbuch.', '11', array( 'title_en' => 'Peregrine falcon', 'long_en' => 'A book on birds.', 'title_fr' => 'Faucon voyageur' ) ),
		$make( 'suchhorst', 'Horstbuch', 'Vom Nisten.', '33', array( 'title_en' => 'Eyrie book', 'long_en' => 'Where the peregrine nests, vogel.' ) ),
		$make( 'suchzeichen', 'Sonderheft', 'Vogelheft', '5', array( 'title_en' => "50% of O'Hara_s \\\\ booklet", 'short_en' => 'Not the suchseite.' ) ),
	);
	$GLOBALS['wpdb']->update( $GLOBALS['wpdb']->posts, array( 'post_date' => '2020-01-01 00:00:00' ), array( 'ID' => $ids[0] ) );
	$falcon = wc_get_product( $ids[0] ); $falcon->set_sku( 'SUCH-1' ); $falcon->save();
	// A product list with fixed words and filters. The same content in every language.
	$list = '<!-- wp:woocommerce/product-collection {"queryId":77,"query":{"perPage":9,"pages":0,"offset":0,"postType":"product","order":"asc","orderBy":"title","search":"peregrine","exclude":[],"inherit":false,"taxQuery":{},"isProductCollectionBlock":true,"woocommerceOnSale":false,"woocommerceStockStatus":["instock","outofstock","onbackorder"],"woocommerceAttributes":[],"woocommerceHandPickedProducts":[]}} --><div class="wp-block-woocommerce-product-collection"><!-- wp:woocommerce/product-filters --><div class="wp-block-woocommerce-product-filters"><!-- wp:woocommerce/product-filter-price --><div class="wp-block-woocommerce-product-filter-price"><!-- wp:woocommerce/product-filter-price-slider /--></div><!-- /wp:woocommerce/product-filter-price --></div><!-- /wp:woocommerce/product-filters --><!-- wp:woocommerce/product-template --><!-- wp:post-title {"isLink":true} /--><!-- /wp:woocommerce/product-template --></div><!-- /wp:woocommerce/product-collection -->';
	foreach ( array( 'en', 'fr', 'de' ) as $lang ) { $page = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => "Liste $lang", 'post_name' => "festeliste-$lang", 'post_content' => wp_slash( $list ) ) ); pll_set_post_language( $page, $lang ); $ids[] = $page; }
	foreach ( array( 'de' => 'suchseite', 'en' => 'suchseite-en' ) as $lang => $slug ) { $page = wp_insert_post( array( 'post_type' => 'page', 'post_status' => 'publish', 'post_title' => "Suchseite $lang", 'post_name' => $slug ) ); pll_set_post_language( $page, $lang ); $ids[] = $page; }
	echo wp_json_encode( array( 'ids' => $ids, 'taxonomy' => $taxonomy ) );` ) );
const widgets = [];
const widget = ( ...args ) => {
	wp( 'widget', 'add', args[ 0 ], 'sidebar-1', '1', ...args.slice( 1 ) );
	widgets.push( wp( 'widget', 'list', 'sidebar-1', '--format=ids' ).trim().split( ' ' )[ 0 ] );
};
wp( 'theme', 'activate', 'storefront' );
try {
	widget( 'woocommerce_layered_nav', '--title=Thema', '--attribute=suchthema', '--query_type=and' );
	widget( 'woocommerce_price_filter', '--title=Preis' );
	// The products of a result page in their order. A single result leads to the product.
	const search = async ( prefix, words, type = '&post_type=product' ) => {
		const answer = await get( `${ prefix }/?s=${ encodeURIComponent( words ) }${ type }` );
		if ( answer.status === 302 ) {
			return { found: [ answer.location ], html: '' };
		}
		const html = answer.html;
		return { html, found: [ ...new Set( matches( html.slice( html.indexOf( '<main' ), html.indexOf( '</main>' ) ), /href="([^"?#]*\/produkt\/such[^"?#]*)"/g ) ) ] };
	};
	const at = ( prefix, ...slugs ) => slugs.map( ( slug ) => `${ base }${ prefix }/produkt/${ slug }/` ).join();
	const expect = async ( name, prefix, words, wanted, type ) => {
		const { found } = await search( prefix, words, type );
		check( `${ name }: ${ prefix || '/' } "${ words }"`, found.join() === wanted, found.join( ' ' ) || 'nothing found' );
	};
	await expect( 'words of the translation, title before description', '/en', 'peregrine', at( '/en', 'suchfalke', 'suchhorst' ) );
	await expect( 'the same without a post type', '/en', 'peregrine', at( '/en', 'suchfalke', 'suchhorst' ), '' );
	await expect( 'the original without a post type', '', 'Wanderfalke', at( '', 'suchfalke' ), '' );
	const mixed = ( await get( '/en/?s=suchseite' ) ).html;
	check( 'pages stay limited to the language', mixed.includes( '/suchseite-en/' ) && ! mixed.includes( `"${ base }/suchseite/"` ) && mixed.includes( '/en/produkt/suchzeichen/' ), matches( mixed, /href="([^"]*such[^"]*)"/g ).join( ' ' ) );
	await expect( 'a single result leads to the product in the language', '/fr', 'faucon', at( '/fr', 'suchfalke' ) );
	await expect( 'two words', '/en', 'falcon peregrine', at( '/en', 'suchfalke' ) );
	await expect( 'the original text is still found', '/en', 'Wanderfalke', at( '/en', 'suchfalke' ) );
	await expect( 'one word of the original, one of the translation', '/en', 'Wanderfalke birds', at( '/en', 'suchfalke' ) );
	await expect( 'an excluded word of the translation', '/en', 'peregrine -falcon', at( '/en', 'suchhorst' ) );
	await expect( 'an excluded word of the original', '/en', 'peregrine -Wanderfalke', at( '/en', 'suchhorst' ) );
	for ( const words of [ '50% of', "O'Hara_s", '\\ booklet' ] ) {
		await expect( 'special characters', '/en', words, at( '/en', 'suchzeichen' ) );
	}
	for ( const [ prefix, words ] of [ [ '', 'peregrine' ], [ '/fr', 'peregrine' ], [ '/it', 'peregrine' ], [ '', 'faucon' ], [ '/en', 'faucon' ] ] ) {
		await expect( 'no text of another language', prefix, words, '' );
	}
	await expect( 'default language as before', '', 'Wanderfalke', at( '', 'suchfalke' ) );

	const { html } = await search( '/en', 'peregrine' );
	check( 'the attribute filter counts what was found', /Vogel<\/a>\s*<span class="count">\(2\)/.test( html ), html.slice( html.indexOf( 'widget_layered_nav' ) ).replace( /\s+/g, ' ' ).slice( 0, 500 ) );
	check( 'the price filter covers what was found', /data-min="10"/.test( html ) && /data-max="40"/.test( html ), matches( html, /(data-(?:min|max)="[^"]*")/g ).join( ' ' ) );

	const api = async ( words, lang ) => JSON.parse( ( await get( `/wp-json/wc/store/v1/products?search=${ encodeURIComponent( words ) }${ lang ? `&lang=${ lang }` : '' }` ) ).html ).map( ( product ) => product.name ).join();
	check( 'Store API finds the translated title', ( await api( 'peregrine', 'en' ) ) === 'Peregrine falcon', await api( 'peregrine', 'en' ) );
	check( 'Store API finds the original title', ( await api( 'Wanderfalke', 'en' ) ) === 'Peregrine falcon', await api( 'Wanderfalke', 'en' ) );
	check( 'Store API finds no other language', ( await api( 'peregrine', 'fr' ) ) + ( await api( 'peregrine' ) ) === '' );
	check( 'a search by the shop itself, outside of a page, stays as it was', php( `echo count( get_posts( array( 'post_type' => 'product', 's' => 'peregrine', 'suppress_filters' => false ) ) );` ).trim() === '0' );
	for ( const field of [ 'sku', 'slug' ] ) {
		const value = `wp_posts.post_title LIKE ,${ field === 'sku' ? 'SUCH-1' : 'suchfalke' }`;
		const answer = await get( `/wp-json/wc/store/v1/products?lang=en&search=peregrine&${ field }=${ encodeURIComponent( value ) }` );
		check( `a ${ field } that looks like a comparison stays a text`, answer.status === 200 && JSON.parse( answer.html ).map( ( product ) => product.name ).join() === 'Peregrine falcon', `${ answer.status } ${ answer.html.slice( 0, 200 ) }` );
	}

	// The numbers of the filter blocks. WooCommerce keeps them only outside of debug mode.
	debug( false );
	widget( 'block', '--content=<!-- wp:woocommerce/product-filters --><div class="wp-block-woocommerce-product-filters"><!-- wp:woocommerce/product-filter-price --><div class="wp-block-woocommerce-product-filter-price"><!-- wp:woocommerce/product-filter-price-slider /--></div><!-- /wp:woocommerce/product-filter-price --></div><!-- /wp:woocommerce/product-filters -->' );
	// The first range of a page is the one of the list in it, on a search page there is only the one beside it.
	const range = async ( path ) => matches( ( await get( path ) ).html.replaceAll( '&quot;', '"' ), /"(?:min|max)Range":(\d+)/g ).slice( 0, 2 ).join();
	const ranges = async ( name, wanted ) => {
		for ( const [ path, prices ] of wanted ) {
			const found = await range( path );
			check( `filter block, ${ name }: ${ path }`, found === prices, `${ found || 'nothing' } instead of ${ prices }` );
		}
	};
	await ranges( 'list with fixed words', [ [ '/en/festeliste-en/', '11,33' ], [ '/fr/festeliste-fr/', '0,0' ], [ '/festeliste-de/', '0,0' ], [ '/en/festeliste-en/', '11,33' ] ] );
	await ranges( 'search page', [ [ '/en/?s=vogel&post_type=product', '5,33' ], [ '/fr/?s=vogel&post_type=product', '5,11' ], [ '/?s=vogel&post_type=product', '5,11' ] ] );
	php( `update_post_meta( ${ data.ids[ 1 ] }, '_linguacart_long_en', 'Where the birds nest.' );` );
	await ranges( 'after a changed translation', [ [ '/en/festeliste-en/', '11,11' ] ] );
	const errors = shell( [ 'sh', '-c', 'grep -i "database error" /tmp/debug.log || true' ] );
	check( 'no database errors', errors === '', errors.slice( 0, 400 ) );
} finally {
	debug( true );
	for ( const id of widgets ) {
		wp( 'widget', 'delete', id );
	}
	wp( 'theme', 'activate', theme );
	php( `foreach ( array( ${ data.ids.join() } ) as $id ) { wp_delete_post( $id, true ); } wc_delete_attribute( wc_attribute_taxonomy_id_by_name( '${ data.taxonomy }' ) );` );
}
done();
