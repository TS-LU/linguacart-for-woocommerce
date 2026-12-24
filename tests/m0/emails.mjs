// Every customer email of WooCommerce in every language: one per request and several in one
// request, with WooCommerce's own texts and with the shop's.
import { wp, check, done } from './lib.mjs';

const script = '/plugin/tests/m0/send-mails.php';
const send = ( ...args ) => JSON.parse( wp( 'eval-file', script, ...args ) );
const sent = send( 'setup' );

const kinds = sent.flatMap( ( id ) => ( {
	customer_invoice: [ 'customer_invoice_unpaid', 'customer_invoice_paid' ],
	customer_refunded_order: [ 'customer_refunded_order_partial', 'customer_refunded_order_full' ],
}[ id ] || [ id ] ) );
// A language first that is not the default, so that a text kept from the first email shows.
const languages = [ 'fr', 'en', 'de', 'it' ];

const normal = ( text ) => String( text ).replace( /<style[\s\S]*?<\/style>/g, '' ).replace( /<[^>]+>/g, ' ' )
	.replace( /&#8217;|&#039;|&rsquo;|[’‘]/g, '\'' ).replace( /&#8211;|&ndash;|–/g, '-' ).replace( /&amp;|&#038;/g, '&' )
	.replace( /&nbsp;|\s+/g, ' ' ).replace( / ([.,!])/g, '$1' ).trim();

const judge = ( how, result ) => {
	const where = `${ how }, ${ result.kind } ${ result.language }`;
	if ( ! result.message ) {
		check( `${ where }: is sent`, false, 'no email' );
		return;
	}
	const body = normal( result.message );
	const problems = [];
	if ( normal( result.subject ) !== normal( result.expected.subject ) ) {
		problems.push( `subject "${ result.subject }" instead of "${ result.expected.subject }"` );
	}
	for ( const part of [ 'heading', 'additional_content' ] ) {
		if ( ! body.includes( normal( result.expected[ part ] ) ) ) {
			problems.push( `${ part } "${ result.expected[ part ] }" missing` );
		}
	}
	if ( ! result.message.includes( `lang="${ result.locale.replace( '_', '-' ) }"` ) ) {
		problems.push( 'body in another locale' );
	}
	const links = [ ...result.message.matchAll( /href="([^"]+action=newaccount[^"]*)"/g ) ].map( ( m ) => m[ 1 ] );
	if ( 'customer_new_account' === result.kind && ( ! links.length || links.some( ( link ) => ( 'de' !== result.language ) !== /\/(en|fr|it)\//.test( link ) || ( 'de' !== result.language && ! link.includes( `/${ result.language }/` ) ) ) ) ) {
		problems.push( `password link ${ links.join( ' ' ) || 'missing' }` );
	}
	if ( /order|invoice|note/.test( result.kind ) && ! body.includes( result.product ) ) {
		problems.push( 'product missing' );
	}
	check( `${ where }: subject, heading and content`, ! problems.length, problems.join( '; ' ) );
};

for ( const mode of [ 'default', 'custom' ] ) {
	const results = send( mode, ...kinds.flatMap( ( kind ) => languages.map( ( language ) => `${ kind }:${ language }` ) ) );
	results.forEach( ( result ) => judge( `${ mode }, together`, result ) );
	const left = [ ...new Set( results.map( ( r ) => r.left ) ) ].join();
	check( `${ mode }: the locale of the request is restored after each email`, left === 'de_DE', left );
	for ( const kind of kinds ) {
		for ( const language of languages ) {
			judge( `${ mode }, alone`, send( mode, `${ kind }:${ language }` )[ 0 ] );
		}
	}
}
const names = JSON.parse( wp( 'eval-file', '/plugin/tests/m0/send-names.php' ) );
const shop = normal( names.shop );
const customer = normal( names.customer );
check( 'a payment name from another language is in the language of the customer', customer.includes( 'Virement à la boutique' ) && ! customer.includes( 'Wire to the shop' ) );
check( 'a shipping method without a saved title gets its own name in the shop\'s email', shop.includes( names.shipping ) && ! shop.includes( 'Forfait maison' ), names.shipping );
check( 'a product name changed by hand stays', shop.includes( 'Namensheft mit Widmung' ) && customer.includes( 'Namensheft mit Widmung' ) );

done();
