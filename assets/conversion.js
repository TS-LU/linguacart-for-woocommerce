/*
 * Products > Book editions: sends the chosen products in small parts, first as a dry run, then to
 * change those that can be changed.
 */
( function () {
	const settings = window.linguacartConversion;
	const form = document.getElementById( 'linguacart-form' );
	if ( ! settings || ! form ) {
		return;
	}
	const texts = settings.texts;
	const progress = document.getElementById( 'linguacart-progress' );
	const results = document.getElementById( 'linguacart-results' );
	const confirmation = document.getElementById( 'linguacart-confirm' );
	const backup = document.getElementById( 'linguacart-backup' );
	const apply = document.getElementById( 'linguacart-apply' );
	const boxes = () => Array.from( form.querySelectorAll( 'input[name="ids[]"]' ) );
	const all = document.getElementById( 'linguacart-all' );

	// What the last dry run was asked, so that exactly this is done.
	let checked = null;
	let running = false;

	const fill = ( text, first, second ) => text.replace( '%1$s', first ).replace( '%2$s', second );

	const forget = () => {
		checked = null;
		confirmation.hidden = true;
		results.hidden = true;
		progress.textContent = '';
		backup.checked = false;
		apply.disabled = true;
	};

	const lock = ( on ) => {
		running = on;
		form.querySelectorAll( 'input, select, button' ).forEach( ( element ) => {
			element.disabled = on;
		} );
		backup.disabled = on;
		apply.disabled = on || ! backup.checked;
	};

	const show = ( result, asked ) => {
		const row = results.tBodies[ 0 ].insertRow();
		row.dataset.id = result.id;
		row.dataset.ok = result.ok ? '1' : '0';
		const state = asked ? ( result.ok ? texts.changedOk : texts.failed ) : result.ok ? texts.can : texts.blocked;
		[ `${ result.name } (ID ${ result.id })`, state, result.message ].forEach( ( text ) => {
			row.insertCell().textContent = text;
		} );
	};

	const send = async ( ids, request, change ) => {
		const body = new URLSearchParams( { action: settings.action, nonce: settings.nonce, way: form.dataset.way } );
		ids.forEach( ( id ) => body.append( 'ids[]', id ) );
		Object.entries( request.attributes ).forEach( ( [ name, value ] ) => body.append( `attributes[${ name }]`, value ) );
		body.append( 'old_orders', request.oldOrders ? '1' : '0' );
		if ( change ) {
			body.append( 'apply', '1' );
			body.append( 'backup', '1' );
		}
		let answer;
		try {
			const response = await fetch( settings.url, { method: 'POST', credentials: 'same-origin', body } );
			answer = await response.json();
		} catch ( error ) {
			throw new Error( texts.lost );
		}
		if ( ! answer || ! answer.success ) {
			throw new Error( answer && typeof answer.data === 'string' ? answer.data : texts.lost );
		}
		return answer.data;
	};

	// Returns how many went well and how many did not, or null where the server stopped answering.
	const run = async ( ids, request, change ) => {
		const size = Number( change ? settings.changed : settings.checked ); // Localized values are strings.
		const count = [ 0, 0 ];
		results.tBodies[ 0 ].textContent = '';
		results.hidden = false;
		for ( let start = 0; start < ids.length; start += size ) {
			progress.textContent = fill( change ? texts.changing : texts.checking, start, ids.length );
			try {
				( await send( ids.slice( start, start + size ), request, change ) ).forEach( ( result ) => {
					count[ result.ok ? 0 : 1 ]++;
					show( result, change );
				} );
			} catch ( error ) {
				progress.textContent = error.message;
				return null;
			}
		}
		progress.textContent = fill( change ? texts.done : texts.ready, count[ 0 ], count[ 1 ] );
		return count;
	};

	window.addEventListener( 'beforeunload', ( event ) => {
		if ( running ) {
			event.preventDefault();
			event.returnValue = '';
		}
	} );

	form.addEventListener( 'change', ( event ) => {
		if ( all && event.target === all ) {
			boxes().forEach( ( box ) => {
				box.checked = all.checked;
			} );
		}
		forget();
	} );

	form.addEventListener( 'submit', async ( event ) => {
		event.preventDefault();
		forget();
		const ids = boxes().filter( ( box ) => box.checked ).map( ( box ) => box.value );
		if ( ! ids.length ) {
			progress.textContent = texts.none;
			return;
		}
		const request = { attributes: {}, oldOrders: Boolean( form.querySelector( '#linguacart-old-orders' )?.checked ) };
		form.querySelectorAll( 'select[data-attribute]' ).forEach( ( select ) => {
			if ( select.value ) {
				request.attributes[ select.dataset.attribute ] = select.value;
			}
		} );
		lock( true );
		const count = await run( ids, request, false );
		lock( false );
		if ( count && count[ 0 ] ) {
			checked = { ...request, ids: Array.from( results.querySelectorAll( 'tr[data-ok="1"]' ), ( row ) => row.dataset.id ) };
			confirmation.hidden = false;
		}
	} );

	backup.addEventListener( 'change', () => {
		apply.disabled = ! backup.checked;
	} );

	apply.addEventListener( 'click', async () => {
		if ( ! checked || ! backup.checked ) {
			return;
		}
		const request = checked;
		lock( true );
		await run( request.ids, request, true );
		lock( false );
		// The list is out of date now: a reload shows what is left.
		checked = null;
		confirmation.hidden = true;
	} );
} )();
