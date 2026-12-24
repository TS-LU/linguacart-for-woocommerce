// Shared by editions.mjs and editions-buy.mjs.
import { php, prefixes, shell } from './lib.mjs';

export const languages = Object.keys( prefixes );
export const suffix = ( lang ) => ( lang === 'de' ? '' : `-${ lang }` );
export const names = { de: 'Mehrsprachbuch', en: 'Multilingual book', fr: 'Livre multilingue', it: 'Mehrsprachbuch' };
// Names of the four editions per page language, as the setup writes them.
export const spoken = {
	de: { de: 'Deutsch', en: 'Englisch', fr: 'Französisch', it: 'Italienisch' },
	en: { de: 'German', en: 'English', fr: 'French', it: 'Italian' },
	fr: { de: 'Allemand', en: 'Anglais', fr: 'Français', it: 'Italien' },
	it: { de: 'Tedesco', en: 'Inglese', fr: 'Francese', it: 'Italiano' },
};
export const label = { de: 'Buchsprache', en: 'Book language', fr: 'Langue du livre', it: 'Lingua del libro' };
export const notices = { de: 'Diesen Titel gibt es nicht', en: 'This title is not available', fr: 'Ce titre n’est pas disponible', it: 'Questo titolo non è disponibile' };
export const choose = { de: 'Bitte wählen', en: 'Please choose', fr: 'Veuillez choisir', it: 'Scegli un’edizione' };
export const devices = {
	phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
	tablet: { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
	pc: { viewport: { width: 1366, height: 900 } },
};
export const mails = () => shell( [ 'cat', '/tmp/mail.jsonl' ] ).split( '\n' ).filter( Boolean ).map( JSON.parse );
export const clearMails = () => shell( [ 'truncate', '-s', '0', '/tmp/mail.jsonl' ] );
export const decode = ( html ) => html.replaceAll( '&amp;', '&' ).replaceAll( '&#038;', '&' );
export const shot = async ( page, name ) => {
	if ( process.env.SHOTS ) {
		await page.waitForTimeout( 600 );
		await page.screenshot( { path: `${ process.env.SHOTS }/${ name.replaceAll( ' ', '-' ) }.png`, fullPage: true } );
	}
};

// A digest of everything a translation must never be written into.
export const stored = () => php( `global $wpdb; echo md5( wp_json_encode( $wpdb->get_results( "SELECT p.ID, p.post_title, p.post_excerpt, p.post_content, m.meta_key, m.meta_value FROM {$wpdb->posts} p JOIN {$wpdb->postmeta} m ON m.post_id = p.ID WHERE p.post_type IN ('product','product_variation') AND m.meta_key NOT IN ('total_sales','_edit_lock') ORDER BY m.meta_id" ) ) . wp_json_encode( $wpdb->get_results( "SELECT term_id, name, slug FROM {$wpdb->terms} ORDER BY term_id" ) ) );` );
export const selected = async ( page ) => [ await page.locator( 'select[name="attribute_pa_book-language"]' ).inputValue(), await page.locator( 'select[name="attribute_pa_format"]' ).inputValue() ].join( ' ' );
