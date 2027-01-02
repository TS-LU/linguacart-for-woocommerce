// Accessible names of every translation control, using the actual form renderers and a browser's labels.
import { php, check, done, launch } from './lib.mjs';

const views = JSON.parse( php( `
	wp_set_current_user( 1 );
	$provider = new LinguaCart\\PolylangProvider();
	$admin = new LinguaCart\\Admin( $provider );
	$texts = new LinguaCart\\TextsPage( $provider, new LinguaCart\\ShopTexts( $provider ) );
	$catalog = new LinguaCart\\Catalog( $provider, $texts );
	$capture = static function ( $render ) { ob_start(); $render(); return ob_get_clean(); };
	global $product_object;
	$product_object = new WC_Product_Variable();
	$product_object->set_name( 'Accessible names' );
	$attribute = new WC_Product_Attribute(); $attribute->set_name( 'Material' ); $attribute->set_options( array( 'Paper' ) );
	$product_object->set_attributes( array( $attribute ) ); $product_object->save();
	$image = wp_insert_attachment( array( 'post_title' => 'Accessible image', 'post_mime_type' => 'image/png' ) );
	$product_object->set_image_id( $image ); $product_object->save();
	$edition = new WC_Product_Variation(); $edition->set_parent_id( $product_object->get_id() ); $edition->save();
	$term = wp_insert_term( 'Accessible category', 'product_cat' )['term_id'];
	try {
		$views = array();
		$views[ 'product translations' ] = $capture( array( $admin, 'product_panel' ) );
		$views[ 'category translations' ] = '<table>' . $capture( static fn() => $admin->term_fields( get_term( $term ) ) ) . '</table>';
		$views[ 'attribute translations' ] = '<table>' . $capture( array( $admin, 'attribute_fields' ) ) . '</table>';
		$views[ 'shop texts and legal pages' ] = $capture( array( $texts, 'render' ) );
		$details = new LinguaCart\\DetailsAdmin( $provider );
		$views[ 'product detail translations' ] = $capture( array( $details, 'product_fields' ) );
		$views[ 'edition detail translations' ] = $capture( static fn() => $details->variation_fields( 0, array(), get_post( $edition->get_id() ) ) );
		$editions = new LinguaCart\\EditionsAdmin( $provider );
		$views[ 'edition descriptions' ] = $capture( static fn() => $editions->description_fields( 0, array(), get_post( $edition->get_id() ) ) );
		$drafts = array();
		foreach ( array( 'en', 'fr' ) as $language ) {
			$drafts[$language] = array( 'type' => 'product', 'id' => $product_object->get_id(), 'field' => 'title', 'language' => $language, 'original' => md5( 'Accessible names' ), 'draft' => 'Translated' );
		}
		// A deleted source must still leave the language in the checkbox and textarea names.
		$drafts[ 'orphan' ] = array( 'type' => 'product', 'id' => 0, 'field' => 'title', 'language' => 'it', 'original' => '', 'draft' => 'Gone' );
		$method = new ReflectionMethod( LinguaCart\\DraftsPage::class, 'print_drafts' );
		$views[ 'draft review' ] = $capture( static fn() => $method->invoke( new LinguaCart\\DraftsPage( $catalog, $provider ), $drafts ) );
		echo wp_json_encode( array( 'names' => $provider->names(), 'views' => $views ) );
	} finally {
		$edition->delete( true ); $product_object->delete( true ); wp_delete_attachment( $image, true ); wp_delete_term( $term, 'product_cat' );
	}` ) );

const browser = await launch();
try {
	const page = await browser.newPage();
	for ( const [ view, html ] of Object.entries( views.views ) ) {
		await page.setContent( html );
		const fields = await page.locator( 'input:not([type=hidden]), textarea, select' ).evaluateAll( ( controls ) => controls.map( ( control ) => ( {
			field: control.name,
			language: control.name.match( /\[(en|fr|it)\]$/ )?.[ 1 ] || control.lang || ( control.name === 'take[]' ? control.closest( 'tr' ).querySelector( 'textarea' ).lang : '' ),
			label: control.getAttribute( 'aria-label' ) || [ ...control.labels || [] ].map( ( label ) => label.textContent ).join( ' ' ),
		} ) ).filter( ( control ) => control.language ) );
		check( `${ view }: translation fields exist`, fields.length > 0 );
		check( `${ view }: each field has a name including its language`, fields.every( ( field ) => field.label.includes( views.names[ field.language ] ) || new RegExp( `\\b${ field.language }\\b` ).test( field.label ) ), JSON.stringify( fields ) );
		if ( view === 'product translations' ) {
			check( 'product names, addresses, both descriptions, local attributes and image texts are covered', [ 'title', 'slug', 'short', 'long', 'attribute', 'alt' ].every( ( field ) => fields.some( ( control ) => control.field.startsWith( `linguacart[${ field }]` ) ) ) );
		}
	}
} finally {
	await browser.close();
}
done();
