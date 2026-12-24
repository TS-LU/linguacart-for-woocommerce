<?php

namespace LinguaCart;

defined( 'ABSPATH' ) || exit;

/** The objects behind the functions of api.php and editions-api.php. */
final class Plugin {
	public static LanguageProvider $provider;
	public static ShopTexts $texts;
	public static Emails $emails;
	public static Details $details;
}
