<?php
/**
 * Plugin Name: LinguaCart for WooCommerce
 * Description: One product, translated storefront, several book editions. Works with Polylang.
 * Version: 0.7.0
 * Requires at least: 7.1
 * Requires PHP: 8.1
 * Requires Plugins: woocommerce
 * License: GPL-2.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Author: tslu
 * Author URI: https://profiles.wordpress.org/tslu/
 * Text Domain: linguacart-for-woocommerce
 * Domain Path: /languages
 */

defined( 'ABSPATH' ) || exit;

require __DIR__ . '/src/LanguageProvider.php';
require __DIR__ . '/src/PolylangProvider.php';
require __DIR__ . '/src/SiteProvider.php';
require __DIR__ . '/src/Language.php';
require __DIR__ . '/src/ShopTexts.php';
require __DIR__ . '/src/Pickup.php';
require __DIR__ . '/src/Emails.php';
require __DIR__ . '/src/OrderLanguage.php';
require __DIR__ . '/src/TextsPage.php';
require __DIR__ . '/src/Plugin.php';
require __DIR__ . '/src/Series.php';
require __DIR__ . '/src/BookData.php';
require __DIR__ . '/src/Routing.php';
require __DIR__ . '/src/SearchEngines.php';
require __DIR__ . '/src/Search.php';
require __DIR__ . '/src/Checkout.php';
require __DIR__ . '/src/Translations.php';
require __DIR__ . '/src/Slugs.php';
require __DIR__ . '/src/Content.php';
require __DIR__ . '/src/Caches.php';
require __DIR__ . '/src/Admin.php';
require __DIR__ . '/src/Editions.php';
require __DIR__ . '/src/EditionPrices.php';
require __DIR__ . '/src/EditionSetup.php';
require __DIR__ . '/src/EditionsAdmin.php';
require __DIR__ . '/src/EditionList.php';
require __DIR__ . '/src/Conversion.php';
require __DIR__ . '/src/ConversionPage.php';
require __DIR__ . '/src/PreOrders.php';
require __DIR__ . '/src/Wishes.php';
require __DIR__ . '/src/ReportPage.php';
require __DIR__ . '/src/Details.php';
require __DIR__ . '/src/DetailsAdmin.php';
require __DIR__ . '/src/Catalog.php';
require __DIR__ . '/src/TranslationFile.php';
require __DIR__ . '/src/TranslationsPage.php';
require __DIR__ . '/src/Deepl.php';
require __DIR__ . '/src/DraftsPage.php';
require __DIR__ . '/src/ProductCsv.php';
require __DIR__ . '/src/Feed.php';
require __DIR__ . '/src/Bundle.php';
require __DIR__ . '/src/editions-api.php';

add_action(
	'before_woocommerce_init',
	static function (): void {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__ );
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks', __FILE__ );
		}
	}
);

add_action(
	'plugins_loaded',
	static function (): void {
		if ( ! class_exists( 'WooCommerce' ) ) {
			return;
		}
		$provider = function_exists( 'pll_current_language' ) ? new \LinguaCart\PolylangProvider() : new \LinguaCart\SiteProvider();
		$editions = new \LinguaCart\Editions( $provider );
		$editions->register();
		$list = new \LinguaCart\EditionList( $editions, $provider );
		$list->register();
		( new \LinguaCart\Series( $list, $provider ) )->register();
		( new \LinguaCart\BookData() )->register();
		( new \LinguaCart\Bundle( $list, $provider ) )->register();
		( new \LinguaCart\Wishes( $provider ) )->register();
		( new \LinguaCart\ReportPage( $provider ) )->register();
		( new \LinguaCart\EditionPrices( $provider ) )->register();
		\LinguaCart\Translations::register();
		\LinguaCart\Slugs::register();
		\LinguaCart\Conversion::register();
		\LinguaCart\ProductCsv::register();
		( new \LinguaCart\EditionsAdmin( $provider ) )->register();
		( new \LinguaCart\ConversionPage( __FILE__ ) )->register();
		\LinguaCart\Plugin::$details = new \LinguaCart\Details( $provider );
		\LinguaCart\Plugin::$details->register();
		( new \LinguaCart\DetailsAdmin( $provider ) )->register();
		if ( defined( 'WP_CLI' ) && WP_CLI ) {
			require __DIR__ . '/src/Cli.php';
			\WP_CLI::add_command( 'linguacart editions', new \LinguaCart\Cli( $provider ) );
		}
		// Without a language plugin there is nothing to route or to translate.
		if ( ! $provider instanceof \LinguaCart\PolylangProvider ) {
			( new \LinguaCart\Feed( $provider ) )->register();
			return;
		}
		// Extends a WooCommerce class, so it is loaded only now.
		require __DIR__ . '/src/VariationDataStore.php';
		$routing = new \LinguaCart\Routing( $provider );
		$routing->register();
		$engines = new \LinguaCart\SearchEngines( $provider, $routing );
		$engines->register();
		( new \LinguaCart\Feed( $provider, $routing ) )->register();
		( new \LinguaCart\Search( $provider ) )->register();
		add_action( 'pre_get_posts', array( $provider, 'keep_products' ), 100 );
		add_action(
			'init',
			static function () use ( $provider, $routing, $engines ): void {
				// The base class is part of WordPress, but loaded only here.
				if ( function_exists( 'wp_register_sitemap_provider' ) && class_exists( 'WP_Sitemaps_Provider' ) ) {
					require_once __DIR__ . '/src/Sitemap.php';
					$sitemap = new \LinguaCart\Sitemap( $provider, $routing, $engines );
					// Polylang wraps every provider and lists none of an unknown kind, so ours is put back.
					add_filter( 'wp_sitemaps_add_provider', static fn( $added, $name ) => 'linguacart' === $name ? $sitemap : $added, PHP_INT_MAX, 2 );
					wp_register_sitemap_provider( 'linguacart', $sitemap );
				}
			}
		);
		( new \LinguaCart\Checkout( $provider, __FILE__ ) )->register();
		( new \LinguaCart\Content( $provider ) )->register();
		( new \LinguaCart\Caches( $provider ) )->register();
		( new \LinguaCart\Admin( $provider ) )->register();
		$texts  = new \LinguaCart\ShopTexts( $provider );
		$pickup = new \LinguaCart\Pickup( $provider );
		$emails = new \LinguaCart\Emails( $provider, $texts, $pickup );
		$texts->register();
		$pickup->register();
		( new \LinguaCart\OrderLanguage( $provider ) )->register();
		$emails->register();
		$page = new \LinguaCart\TextsPage( $provider, $texts );
		$page->register();
		$catalog = new \LinguaCart\Catalog( $provider, $page );
		( new \LinguaCart\TranslationsPage( $catalog ) )->register();
		( new \LinguaCart\DraftsPage( $catalog, $provider ) )->register();
		if ( defined( 'WP_CLI' ) && WP_CLI ) {
			require __DIR__ . '/src/TranslationsCli.php';
			\WP_CLI::add_command( 'linguacart translations', new \LinguaCart\TranslationsCli( $catalog ) );
		}
		\LinguaCart\Plugin::$provider = $provider;
		\LinguaCart\Plugin::$texts    = $texts;
		\LinguaCart\Plugin::$emails   = $emails;
		require __DIR__ . '/src/api.php';
	},
	20
);

/**
 * Address rules depend on the language list, so they are rebuilt on the next request. For a whole
 * network WordPress reports a change once, on the site it was made on.
 */
function linguacart_reset_rules( bool $network ): void {
	if ( ! $network || ! is_multisite() ) {
		delete_option( 'rewrite_rules' );
		return;
	}
	$sites = get_sites(
		array(
			'fields'     => 'ids',
			'network_id' => get_current_network_id(),
			'number'     => 0,
		)
	);
	foreach ( $sites as $site ) {
		delete_blog_option( $site, 'rewrite_rules' );
	}
}

// Switching Polylang off would leave its languages in the rules, answered in the default language.
add_action(
	'deactivated_plugin',
	static function ( $plugin, $network = false ): void {
		if ( str_starts_with( (string) $plugin, 'polylang' ) ) {
			linguacart_reset_rules( (bool) $network );
		}
	},
	10,
	2
);

register_activation_hook( __FILE__, static fn( $network = false ) => linguacart_reset_rules( (bool) $network ) );
register_deactivation_hook( __FILE__, static fn( $network = false ) => linguacart_reset_rules( (bool) $network ) );
// A feed that nobody keeps up to date must not stay online.
register_deactivation_hook( __FILE__, array( \LinguaCart\Feed::class, 'delete_files' ) );
