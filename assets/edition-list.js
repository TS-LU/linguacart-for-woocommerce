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

// Minus and plus around a quantity. 0 means none, everything else keeps to the minimum, maximum and step.
const bounds = ( box ) => {
	const input = box.querySelector( 'input.qty' );
	return {
		input,
		value: Number( input.value ) || 0,
		min: Number( box.dataset.min ) || 1,
		max: '' === input.max ? Infinity : Number( input.max ),
		step: Number( input.step ) || 1,
	};
};
const lock = ( box ) => {
	const { value, max } = bounds( box );
	box.querySelectorAll( '.linguacart-step' ).forEach( ( button ) => {
		button.setAttribute( 'aria-disabled', String( Number( button.dataset.direction ) < 0 ? value <= 0 : value >= max ) );
	} );
};
const next = ( { value, min, max, step }, direction ) => {
	// Rounded: with fractional steps, 0.3 / 0.1 is not quite 3.
	const steps = Number( ( value / step ).toFixed( 6 ) );
	if ( direction > 0 ) {
		return value < min ? min : Math.min( max, Number( ( ( Math.floor( steps ) + 1 ) * step ).toFixed( 6 ) ) );
	}
	return value <= min ? 0 : Math.max( min, Math.min( max, Number( ( ( Math.ceil( steps ) - 1 ) * step ).toFixed( 6 ) ) ) );
};
document.addEventListener( 'click', ( event ) => {
	const button = event.target.closest( '.linguacart-step' );
	if ( ! button || 'true' === button.getAttribute( 'aria-disabled' ) ) {
		return;
	}
	const state = bounds( button.closest( '.linguacart-stepper' ) );
	state.input.value = next( state, Number( button.dataset.direction ) );
	// As if typed, for this script and for others.
	state.input.dispatchEvent( new Event( 'input', { bubbles: true } ) );
	state.input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
} );
document.addEventListener( 'input', ( event ) => {
	const box = event.target.closest( '.linguacart-stepper' );
	if ( box ) {
		lock( box );
	}
} );
document.querySelectorAll( '.linguacart-stepper' ).forEach( ( box ) => {
	// Lines and corners are those the theme gives the field.
	const style = getComputedStyle( box.querySelector( 'input.qty' ) );
	box.querySelectorAll( '.linguacart-step' ).forEach( ( button ) => {
		button.style.borderColor = style.borderTopColor;
		button.style.borderRadius = style.borderTopLeftRadius;
		button.hidden = false;
	} );
	box.classList.add( 'linguacart-stepped' );
	lock( box );
} );
// Back in the history, a browser can bring quantities back.
window.addEventListener( 'pageshow', () => setTimeout( () => document.querySelectorAll( '.linguacart-stepped' ).forEach( lock ) ) );
