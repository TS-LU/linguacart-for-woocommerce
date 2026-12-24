<h1 align="center">
  <img src=".wordpress-org/banner-1544x500.png" width="772" alt="LinguaCart for WooCommerce: one product, every language, each edition of the book">
</h1>

<p align="center">
  <a href="https://github.com/TS-LU/linguacart-for-woocommerce/actions/workflows/ci.yml"><img src="https://github.com/TS-LU/linguacart-for-woocommerce/actions/workflows/ci.yml/badge.svg" alt="Checks"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--2.0--or--later-blue" alt="License: GPL-2.0-or-later"></a>
  <img src="https://img.shields.io/badge/PHP-8.1%2B-777bb4?logo=php&logoColor=white" alt="PHP 8.1 or newer">
</p>

<p align="center">
  <strong>One product, a storefront in several languages, and book editions by language and format.</strong>
</p>

LinguaCart works with [Polylang](https://wordpress.org/plugins/polylang/). It is for shops that sell in several languages without keeping a copy of each product per language. Stock,
price and orders stay with one product. Only its texts are translated.

![A product page in English with the English e-book preselected](.wordpress-org/screenshot-1.png)

## What it does

**Translated storefront**

- an address per language for products, categories, tags, brands and the shop, with language switcher, `hreflang`,
  canonical addresses and sitemap entries
- translations are entered next to the original. A missing one shows the default language, and search engines are
  kept away from pages that are not translated
- cart, checkout and account in the language of the page, customer emails in the language of the order
- the search finds translated titles and descriptions
- a list of missing translations, export and import of all of them as one CSV file

**Book editions**

- editions by language and format are variations of one product, each with its own price, SKU, ISBN, stock and file
- the edition in the language of the page is preselected, and customers can buy several in one order
- if you switch it on, a book lists all its editions with a quantity each and one button for all of them
- delivery time, manufacturer, responsible person and safety information for printed books

It sends no data to other services, sets no cookies and does not track. Nothing is translated automatically.

| The shop in French | Translations next to the original |
| --- | --- |
| ![The shop page in French](.wordpress-org/screenshot-2.png) | ![The tab Translations of a product](.wordpress-org/screenshot-3.png) |
| **Missing translations, export and import** | **Settings for book editions** |
| ![The list of missing translations](.wordpress-org/screenshot-4.png) | ![The settings for book editions](.wordpress-org/screenshot-5.png) |

## Requirements

- WordPress 7.1, PHP 8.1 and WooCommerce
- Polylang for translated pages. The free version is enough. Book editions work without it
- in Polylang: the language as a directory in the address, and none for the default language
- a network of several sites works with sites in subdirectories

Do not use it together with Polylang for WooCommerce, which keeps a product per language.

## Quick start

1. Download `linguacart-for-woocommerce.zip` from the
   [latest release](https://github.com/TS-LU/linguacart-for-woocommerce/releases/latest) and install it under
   Plugins > Add New > Upload Plugin. It is not in the WordPress plugin directory yet, so there are no automatic updates.
2. Add your languages in Polylang and translate the shop, cart, checkout and account pages.
3. Turn off Polylang's browser language detection (Languages > Settings > URL modifications). With it on, `/`
   redirects by browser language, which a page cache does not expect.
4. Enter translations in the "Translations" tab of a product, and on the edit screens of categories, tags, brands and
   global attributes. Texts you wrote yourself, such as payment methods, are under WooCommerce > Shop texts.
5. For book editions, open WooCommerce > Settings > Products > Book editions.

For no language cookie, add `define( 'PLL_COOKIE', false );` to `wp-config.php`.

Deleting the plugin keeps your translations, unless "Delete data" is ticked in its settings.

## Documentation

- [Addresses, language switcher and search engines](docs/addresses.md)
- [Translated content](docs/content.md)
- [Cart, checkout, emails and account](docs/checkout.md)
- [Book editions](docs/editions.md) and [printed editions](docs/printed.md)
- [Import and export of translations](docs/import-export.md)
- [Known limits](docs/later.md)
- [Development and checks](docs/development.md)
- [Changelog](CHANGELOG.md)

## Contributing

Bug reports, ideas and pull requests are welcome. Please read [CONTRIBUTING.md](.github/CONTRIBUTING.md) first. Use
only invented products and data in issues and tests.

## Security

Please report problems as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Author

LinguaCart is written and maintained by [Tom Schockmel](https://www.schockmel.eu).

## License

[GPL-2.0-or-later](LICENSE). LinguaCart is an independent plugin. It is not affiliated with, endorsed or sponsored by
Automattic, WooCommerce or Polylang. WooCommerce® is a registered trademark of Automattic Inc.
