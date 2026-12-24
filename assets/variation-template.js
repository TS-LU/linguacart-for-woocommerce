/**
 * WooCommerce writes the text of the chosen variation with wp.template(), which builds code from a
 * string. A Content-Security-Policy without unsafe-eval forbids that: the script stops and the
 * variation is never taken over. Its two templates only hold plain fields, so they are filled in
 * here. A template with anything else goes the old way.
 */
( function () {
	if ( ! window.wp || ! window.wp.template ) {
		return;
	}
	var original = window.wp.template;
	var field = /\{\{(\{?)\s*data\.variation\.([\w-]+)\s*\}\}\}?/g;
	window.wp.template = function ( id ) {
		var element = /^(unavailable-)?variation-template$/.test( id ) && document.getElementById( 'tmpl-' + id );
		if ( ! element || /<#|\{\{/.test( element.textContent.replace( field, '' ) ) ) {
			return original( id );
		}
		return function ( data ) {
			var variation = ( data && data.variation ) || {};
			return element.textContent.replace( field, function ( all, raw, key ) {
				var value = variation[ key ] === undefined || variation[ key ] === null ? '' : String( variation[ key ] );
				return raw ? value : window._.escape( value );
			} );
		};
	};
} )();
