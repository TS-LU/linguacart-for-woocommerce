/**
 * Adds the page language to every Store API request. Covers apiFetch as well as the direct
 * fetch() calls of the interactivity blocks.
 */
( function () {
	const lang = window.linguacartLang;
	const nativeFetch = window.fetch;
	if ( ! lang || ! nativeFetch ) {
		return;
	}

	window.fetch = function ( input, init ) {
		const isRequest = typeof Request !== 'undefined' && input instanceof Request;
		let url;
		try {
			url = new URL( isRequest ? input.url : String( input ), window.location.href );
		} catch ( error ) {
			// fetch() answers an invalid address with a rejected promise, so it does that itself.
			return nativeFetch.call( this, input, init );
		}
		const route = url.pathname + ( url.searchParams.get( 'rest_route' ) || '' );

		if ( url.origin !== window.location.origin || ! route.includes( '/wc/store/' ) ) {
			return nativeFetch.call( this, input, init );
		}
		url.searchParams.set( 'lang', lang );
		if ( ! isRequest ) {
			return nativeFetch.call( this, url.href, init );
		}
		if ( ! input.body && ( input.method === 'GET' || input.method === 'HEAD' ) ) {
			return nativeFetch.call( this, new Request( url.href, input ), init );
		}
		// A Request passed on to another address streams its body, which needs HTTP/2. So it is read.
		return input.arrayBuffer().then( ( body ) => {
			const options = {
				method: input.method,
				headers: input.headers,
				body: body.byteLength ? body : undefined,
				mode: input.mode === 'navigate' ? 'same-origin' : input.mode,
				credentials: input.credentials,
				cache: input.cache,
				redirect: input.redirect,
				referrer: input.referrer,
				referrerPolicy: input.referrerPolicy,
				integrity: input.integrity,
				keepalive: input.keepalive,
				signal: input.signal,
			};
			return nativeFetch.call( this, new Request( url.href, options ), init );
		} );
	};
} )();
