// Own addresses per language: links, redirects, switcher, hreflang, canonical, sitemap, CSV and uniqueness.
import { base, php, check, done, get, matches, canonical, hreflang } from './lib.mjs';

const ids = JSON.parse( php( `
	$top = wp_insert_term( 'Kochen', 'product_cat', array( 'slug' => 'kochen' ) )['term_id'];
	$sub = wp_insert_term( 'Backen', 'product_cat', array( 'slug' => 'backen', 'parent' => $top ) )['term_id'];
	$tag = wp_insert_term( 'Neuheit', 'product_tag', array( 'slug' => 'neuheit' ) )['term_id'];
	$ids = array( 'top' => $top, 'sub' => $sub, 'tag' => $tag );
	foreach ( array( 'book' => 'brotbuch', 'other' => 'kuchenbuch' ) as $name => $slug ) {
		$p = new WC_Product_Simple();
		$p->set_props( array( 'name' => ucfirst( $slug ), 'slug' => $slug, 'regular_price' => '5' ) );
		$p->set_category_ids( array( $sub ) );
		$p->set_tag_ids( array( $tag ) );
		$p->save();
		$ids[ $name ] = $p->get_id();
	}
	$b = $ids['book'];
	foreach ( array( 'en' => 'bread-book', 'fr' => 'Livre de pâtisserie' ) as $lang => $slug ) {
		update_post_meta( $b, "_linguacart_title_$lang", "Title $lang" );
		update_post_meta( $b, "_linguacart_slug_$lang", $slug );
	}
	foreach ( array( $top => 'cooking', $sub => 'baking', $tag => 'new-in' ) as $id => $slug ) {
		update_term_meta( $id, '_linguacart_name_en', ucfirst( $slug ) );
		update_term_meta( $id, '_linguacart_slug_en', $slug );
	}
	echo wp_json_encode( $ids );
` ) );
const slug = ( id, lang, type = 'post' ) => php( `echo get_metadata( '${ type }', ${ id }, '_linguacart_slug_${ lang }', true );` );
const moved = async ( path, to ) => {
	const response = await get( path );
	check( `${ path } moves to ${ to }`, response.status === 301 && response.location === base + to, `${ response.status } ${ response.location }` );
};

try {
	check( 'a slug is cleaned before it is stored', slug( ids.book, 'fr' ) === 'livre-de-patisserie', slug( ids.book, 'fr' ) );
	const pages = {
		product: { de: '/produkt/brotbuch/', en: '/en/produkt/bread-book/', fr: '/fr/produkt/livre-de-patisserie/', it: '/it/produkt/brotbuch/' },
		category: { de: '/kategorie/kochen/backen/', en: '/en/kategorie/cooking/baking/', fr: '/fr/kategorie/kochen/backen/', it: '/it/kategorie/kochen/backen/' },
		tag: { de: '/schlagwort/neuheit/', en: '/en/schlagwort/new-in/', fr: '/fr/schlagwort/neuheit/', it: '/it/schlagwort/neuheit/' },
	};
	for ( const [ kind, addresses ] of Object.entries( pages ) ) {
		for ( const [ lang, path ] of Object.entries( addresses ) ) {
			const { status, html } = await get( path );
			check( `${ path } answers`, status === 200, String( status ) );
			check( `${ path } is its own canonical address`, JSON.stringify( canonical( html ) ) === JSON.stringify( [ base + path ] ), JSON.stringify( canonical( html ) ) );
			const announced = hreflang( html );
			// Only translated languages are announced.
			if ( announced[ lang ] ) {
				check( `${ path } announces the address of each language`, Object.entries( announced ).every( ( [ l, url ] ) => url === base + addresses[ l ] ) && announced.en === base + addresses.en, JSON.stringify( announced ) );
			}
			const switcher = ( html.match( /<ul id="probe-switcher">([\s\S]*?)<\/ul>/ ) || [ '', '' ] )[ 1 ];
			const targets = matches( switcher, /href="([^"]+)"/g ).sort();
			check( `${ path } language switcher uses these addresses (${ kind })`, JSON.stringify( targets ) === JSON.stringify( Object.values( addresses ).map( ( p ) => base + p ).sort() ), targets.join( ' ' ) );
		}
	}

	// The former address of a language leads to the translated one, with the query.
	await moved( '/en/produkt/brotbuch/?utm=1', '/en/produkt/bread-book/?utm=1' );
	await moved( '/en/kategorie/kochen/backen/', '/en/kategorie/cooking/baking/' );
	await moved( '/en/schlagwort/neuheit/', '/en/schlagwort/new-in/' );
	await moved( '/en/kategorie/kochen/backen/feed/', '/en/kategorie/cooking/baking/feed/' );
	// A slug of another language leads to the one of this language.
	await moved( '/produkt/bread-book/', '/produkt/brotbuch/' );
	await moved( '/fr/produkt/bread-book/', '/fr/produkt/livre-de-patisserie/' );
	check( 'an unknown address stays unknown', ( await get( '/en/produkt/no-such-book/' ) ).status === 404 );
	const filtered = await get( '/en/shop/?product_cat=backen' );
	check( 'a category filter in the query is not redirected', filtered.status !== 301, String( filtered.status ) );

	// Links in the shop and the search use the translated address.
	const list = ( await get( '/en/kategorie/cooking/baking/' ) ).html;
	check( 'product lists link to the translated address', list.includes( `href="${ base }/en/produkt/bread-book/"` ) && ! list.includes( `${ base }/en/produkt/brotbuch/` ) );
	const found = await get( '/en/?s=Title&post_type=product' );
	check( 'the search leads to the translated address', `${ found.location } ${ found.html }`.includes( `${ base }/en/produkt/bread-book/` ), `${ found.status } ${ found.location }` );

	// Sitemap.
	const urls = [];
	for ( const url of matches( ( await get( '/wp-sitemap.xml' ) ).html, /<loc>([^<]+)<\/loc>/g ) ) {
		urls.push( ...matches( ( await get( url.slice( base.length ) ) ).html, /<loc>([^<]+)<\/loc>/g ) );
	}
	for ( const path of [ pages.product.de, pages.product.en, pages.product.fr, pages.category.en, pages.tag.en ] ) {
		check( `sitemap lists ${ path } once`, urls.filter( ( url ) => url === base + path ).length === 1 );
	}
	check( 'sitemap has no address that only redirects', ! urls.includes( `${ base }/en/produkt/brotbuch/` ) );

	// A replaced or removed slug keeps leading to the product.
	php( `\\LinguaCart\\Translations::save_post( ${ ids.book }, 'slug', 'en', 'loaf-book' );` );
	await moved( '/en/produkt/bread-book/', '/en/produkt/loaf-book/' );
	php( `\\LinguaCart\\Translations::save_post( ${ ids.book }, 'slug', 'en', '' );` );
	await moved( '/en/produkt/loaf-book/', '/en/produkt/brotbuch/' );
	await moved( '/en/produkt/bread-book/', '/en/produkt/brotbuch/' );
	php( `\\LinguaCart\\Translations::save_post( ${ ids.book }, 'slug', 'en', 'bread-book' );` );
	check( 'a former slug can be used again', ( await get( '/en/produkt/bread-book/' ) ).status === 200 );

	// No address twice: against slugs and originals of others, for translations and new originals.
	php( `update_post_meta( ${ ids.other }, '_linguacart_slug_en', 'bread-book' );` );
	check( 'a translated slug of another product gets a number', slug( ids.other, 'en' ) === 'bread-book-2', slug( ids.other, 'en' ) );
	php( `update_post_meta( ${ ids.other }, '_linguacart_slug_it', 'brotbuch' );` );
	check( 'an original slug of another product gets a number', slug( ids.other, 'it' ) === 'brotbuch-2', slug( ids.other, 'it' ) );
	php( `update_term_meta( ${ ids.top }, '_linguacart_slug_en', 'baking' );` );
	check( 'terms of one taxonomy do not share a slug', slug( ids.top, 'en', 'term' ) === 'baking-2', slug( ids.top, 'en', 'term' ) );
	php( `update_term_meta( ${ ids.top }, '_linguacart_slug_en', 'cooking' );` );
	const fresh = php( `$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Neu', 'slug' => 'bread-book' ) ); $p->save(); echo get_post( $p->get_id() )->post_name; wp_delete_post( $p->get_id(), true );` );
	check( 'a new product does not take a translated slug', fresh === 'bread-book-3', fresh ); // -2 belongs to the other product
	const copy = php( `$copy = ( new WC_Admin_Duplicate_Product() )->product_duplicate( wc_get_product( ${ ids.book } ) ); echo '[' . $copy->get_meta( '_linguacart_slug_en' ) . $copy->get_meta( '_linguacart_oldslug_en' ) . ']'; $copy->delete( true );` );
	check( 'a copy gets addresses of its own', copy.endsWith( '[]' ), copy );

	// Renaming an original slug in the admin: no translated slug of another is taken over.
	php( `wp_update_post( array( 'ID' => ${ ids.other }, 'post_name' => 'bread-book' ) );` );
	const renamed = php( `echo get_post( ${ ids.other } )->post_name;` );
	check( 'a renamed product does not take a translated slug', renamed !== 'bread-book', renamed );
	for ( const taxonomy of [ 'product_cat', 'product_tag', 'product_brand', 'pa_probe' ] ) {
		const names = php( `
			if ( ! taxonomy_exists( '${ taxonomy }' ) ) { register_taxonomy( '${ taxonomy }', 'product' ); }
			$a = wp_insert_term( 'Alpha', '${ taxonomy }', array( 'slug' => 'alpha' ) )['term_id'];
			$b = wp_insert_term( 'Beta', '${ taxonomy }', array( 'slug' => 'beta' ) )['term_id'];
			update_term_meta( $a, '_linguacart_slug_en', 'first' );
			wp_update_term( $b, '${ taxonomy }', array( 'slug' => 'first' ) );
			echo get_term( $b )->slug;
			wp_delete_term( $a, '${ taxonomy }' ); wp_delete_term( $b, '${ taxonomy }' );` );
		check( `a renamed term of ${ taxonomy } does not take a translated slug`, names === 'first-2', names );
	}

	// A draft without a slug of its own has no address yet, also not by its translated one.
	const draft = php( `$p = new WC_Product_Simple(); $p->set_props( array( 'name' => 'Entwurf', 'status' => 'draft' ) ); $p->save(); update_post_meta( $p->get_id(), '_linguacart_slug_en', 'draft-en' ); echo $p->get_id();` );
	for ( const path of [ '/en/produkt/draft-en/', '/produkt/draft-en/' ] ) {
		const { status, location } = await get( path );
		check( `${ path } of a draft is unknown`, status === 404, `${ status } ${ location }` );
	}
	php( `wp_delete_post( ${ draft }, true );` );

	// A slug removed past the plugin keeps leading to the product or term.
	php( `$p = wc_get_product( ${ ids.book } ); $p->delete_meta_data( '_linguacart_slug_fr' ); $p->save();` );
	await moved( '/fr/produkt/livre-de-patisserie/', '/fr/produkt/brotbuch/' );
	php( `update_post_meta( ${ ids.book }, '_linguacart_slug_en', 'api-book' ); delete_post_meta( ${ ids.book }, '_linguacart_slug_en' );` );
	await moved( '/en/produkt/api-book/', '/en/produkt/brotbuch/' );
	php( `delete_term_meta( ${ ids.tag }, '_linguacart_slug_en' );` );
	await moved( '/en/schlagwort/new-in/', '/en/schlagwort/neuheit/' );
	const left = php( `global $wpdb; $p = new WC_Product_Simple(); $p->set_name( 'Weg' ); $p->save(); $id = $p->get_id(); update_post_meta( $id, '_linguacart_slug_en', 'gone' ); $p->delete( true ); echo $wpdb->get_var( "SELECT COUNT(*) FROM $wpdb->postmeta WHERE post_id = $id" );` );
	check( 'a deleted product leaves no former slug behind', left === '0', left );
	php( `foreach ( array( 'en' => 'bread-book', 'fr' => 'livre-de-patisserie' ) as $lang => $slug ) { update_post_meta( ${ ids.book }, "_linguacart_slug_$lang", $slug ); }` );

	// Other scripts keep their encoded form.
	php( `\\LinguaCart\\Translations::save_post( ${ ids.book }, 'slug', 'it', 'Хлеб' );` );
	const encoded = slug( ids.book, 'it' );
	check( 'a slug in another script is stored encoded and answers', /^(%[0-9a-f]{2})+$/.test( encoded ) && ( await get( `/it/produkt/${ encoded }/` ) ).status === 200, encoded );

	// Category in the product address.
	php( `update_option( 'woocommerce_permalinks', array( 'product_base' => '/kauf/%product_cat%', 'category_base' => 'kategorie', 'tag_base' => 'schlagwort' ) ); delete_option( 'rewrite_rules' );` );
	try {
		php( `flush_rewrite_rules();` );
		await get( '/' );
		const nested = await get( '/en/kauf/cooking/baking/bread-book/' );
		check( 'categories in a product address are translated', nested.status === 200 && canonical( nested.html )[ 0 ] === `${ base }/en/kauf/cooking/baking/bread-book/`, `${ nested.status } ${ canonical( nested.html ) }` );
		await moved( '/en/kauf/kochen/backen/brotbuch/', '/en/kauf/cooking/baking/bread-book/' );
	} finally {
		php( `update_option( 'woocommerce_permalinks', array( 'product_base' => '/produkt', 'category_base' => 'kategorie', 'tag_base' => 'schlagwort' ) ); delete_option( 'rewrite_rules' );` );
		await get( '/' );
	}

	// CSV: the address travels with the other texts, and a missing one is not a missing translation.
	const row = JSON.parse( php( `
		$provider = new \\LinguaCart\\PolylangProvider(); $catalog = new \\LinguaCart\\Catalog( $provider, new \\LinguaCart\\TextsPage( $provider, \\LinguaCart\\Plugin::$texts ) );
		$e = $catalog->find( 'product', ${ ids.book }, 'slug' );
		echo wp_json_encode( array( $e['original'], $e['translations']['en'], $catalog->missing( $e ) ) );` ) );
	check( 'the list of texts has the address, optional', row[ 0 ] === 'brotbuch' && row[ 1 ] === 'bread-book' && row[ 2 ].length === 0, JSON.stringify( row ) );
} finally {
	php( `foreach ( array( ${ ids.book }, ${ ids.other } ) as $id ) { wp_delete_post( $id, true ); }
		foreach ( array( ${ ids.sub }, ${ ids.top } ) as $id ) { wp_delete_term( $id, 'product_cat' ); }
		wp_delete_term( ${ ids.tag }, 'product_tag' );` );
}
done();
