// A payment method of another plugin that keeps its name under a setting of its own can be translated too.
import { base, wp, php, shell, seed, check, done, launch, signIn } from './lib.mjs';

const { simple } = seed();
const path = '/var/www/html/wp-content/mu-plugins/test-gateway.php';
const code = `<?php
add_action( 'plugins_loaded', function () {
	class Test_Own_Name_Gateway extends WC_Payment_Gateway {
		public function __construct() {
			$this->id = 'ownname';
			$this->method_title = 'Own name';
			$this->form_fields = array( 'title_text' => array( 'type' => 'text', 'default' => 'Karte' ) );
			$this->init_settings();
			$this->enabled = 'yes';
			$this->title = $this->get_option( 'title_text' );
		}
	}
	// Its name is part of its code, translated by its own language pack.
	class Test_Packed_Gateway extends WC_Payment_Gateway {
		public function __construct() {
			$this->id = 'packed';
			$this->method_title = 'Packed';
			$this->enabled = 'yes';
			$this->title = 'Packed name';
		}
	}
	add_filter( 'woocommerce_payment_gateways', function ( $gateways ) { $gateways[] = 'Test_Own_Name_Gateway'; $gateways[] = 'Test_Packed_Gateway'; return $gateways; } );
} );`;
const before = php( `echo wp_json_encode( get_option( 'linguacart_texts', array() ) );` ).trim();
shell( [ 'sh', '-c', 'mkdir -p "$(dirname "$2")" && printf %s "$1" > "$2"', 'sh', code, path ] );

const browser = await launch();
let order = 0;
try {
	wp( 'option', 'update', 'woocommerce_ownname_settings', '{"title_text":"Kredit-/Debitkarten"}', '--format=json' );
	const context = await browser.newContext();
	const page = await context.newPage();
	await signIn( page );
	await page.goto( `${ base }/wp-admin/admin.php?page=linguacart-texts` );
	const field = page.locator( '[name="linguacart_text[gateway:ownname:title][fr]"]' );
	const row = page.locator( 'tr' ).filter( { has: field } ).first();
	check( 'the name appears as original', ( await row.innerText() ).includes( 'Kredit-/Debitkarten' ), await row.innerText() );
	const missing = ( id ) => page.locator( 'p' ).filter( { has: page.locator( `[name="linguacart_text[gateway:${ id }:title][fr]"]` ) } ).locator( '.linguacart-missing' ).count();
	check( 'a name the shop wrote is reported as missing', await missing( 'ownname' ) === 1 );
	check( 'a name from the payment plugin is not', await missing( 'packed' ) === 0 );
	const columns = ( ...args ) => wp( 'linguacart', 'translations', 'export', ...args ).split( '\n' ).filter( ( line ) => /gateway:(packed|ownname):title/.test( line ) ).join();
	const all = columns();
	const open = columns( '--missing' );
	check( 'both names are in the file, only the shop\'s own one among the missing', all.includes( 'gateway:packed:title' ) && all.includes( 'gateway:ownname:title' ) && open.includes( 'gateway:ownname:title' ) && ! open.includes( 'gateway:packed:title' ), `${ all } / ${ open }` );
	await field.fill( 'Carte bancaire' );
	await Promise.all( [ page.waitForURL( /saved=1/ ), page.click( '#submit' ) ] );
	shell( [ 'truncate', '-s', '0', '/tmp/mail.jsonl' ] );
	order = Number( php( `$order = wc_create_order(); $order->add_product( wc_get_product( ${ simple } ) ); $order->set_billing_email( 'karte@example.com' ); $order->set_payment_method( 'ownname' ); $order->set_payment_method_title( 'Kredit-/Debitkarten' ); $order->update_meta_data( '_linguacart_language', 'fr' ); $order->calculate_totals(); $order->save(); echo $order->get_id();` ) );
	wp( 'eval', `WC()->mailer()->get_emails()['WC_Email_Customer_On_Hold_Order']->trigger( ${ order } );` );
	const mail = shell( [ 'cat', '/tmp/mail.jsonl' ] ).split( '\n' ).filter( Boolean ).map( JSON.parse ).find( ( m ) => [ m.to ].flat().join() === 'karte@example.com' );
	check( 'the email of a French order names it in French', !! mail && mail.message.includes( 'Carte bancaire' ) && ! mail.message.includes( 'Kredit-/Debitkarten' ), mail ? mail.message.slice( -900 ) : 'no email' );
} finally {
	await browser.close();
	shell( [ 'rm', '-f', path ] );
	wp( 'option', 'delete', 'woocommerce_ownname_settings' );
	php( `update_option( 'linguacart_texts', json_decode( '${ before.replaceAll( "\\", '\\\\' ).replaceAll( "'", "\\'" ) }', true ) );${ order ? ` wc_get_order( ${ order } )->delete( true );` : '' }` );
}
done();
