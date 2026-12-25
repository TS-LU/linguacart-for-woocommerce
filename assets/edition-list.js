// The part stays open while it holds a quantity: nothing is bought out of sight.
const keepOpen = ( more ) => {
	if ( [ ...more.querySelectorAll( 'input[type="number"]' ) ].some( ( input ) => Number( input.value ) > 0 ) ) {
		more.open = true;
	}
};
document.addEventListener( 'toggle', ( event ) => {
	if ( event.target.matches( '.linguacart-more' ) ) {
		keepOpen( event.target );
	}
}, true );
// Back in the history, a browser can fill the fields of a closed part again.
window.addEventListener( 'pageshow', () => setTimeout( () => document.querySelectorAll( '.linguacart-more' ).forEach( keepOpen ) ) );

// A browser cannot point at a refused quantity in a closed part of the list, and then sends nothing.
document.addEventListener( 'invalid', ( event ) => {
	const more = event.target.closest( '.linguacart-more' );
	if ( more ) {
		more.open = true;
	}
}, true );
