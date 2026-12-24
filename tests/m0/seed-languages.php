<?php
$languages = array(
	array( 'Deutsch', 'de', 'de_DE' ),
	array( 'English', 'en', 'en_US' ),
	array( 'Français', 'fr', 'fr_FR' ),
	array( 'Italiano', 'it', 'it_IT' ),
);
foreach ( $languages as $position => list( $name, $slug, $locale ) ) {
	$result = PLL()->model->languages->add(
		array(
			'name'       => $name,
			'slug'       => $slug,
			'locale'     => $locale,
			'rtl'        => false,
			'term_group' => $position,
			'flag'       => '',
		)
	);
	if ( is_wp_error( $result ) ) {
		WP_CLI::error( $result );
	}
}
foreach ( array( 'force_lang' => 1, 'hide_default' => true, 'rewrite' => true, 'browser' => false, 'default_lang' => 'de', 'redirect_lang' => true ) as $key => $value ) {
	PLL()->options[ $key ] = $value;
}
PLL()->options->save();
