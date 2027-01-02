=== LinguaCart for WooCommerce ===
Contributors: tslu
Tags: woocommerce, multilingual, books, translation, ebooks
Requires at least: 7.1
Tested up to: 7.2
Requires PHP: 8.1
Stable tag: 0.9.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

One product, a storefront in several languages, and book editions by language and format. Works with Polylang.

== Description ==

LinguaCart is for shops that sell in several languages without keeping a copy of each product per language. Stock, price and orders stay with one product. Only its texts are translated.

**Translated storefront**

* An address per language for products, categories, tags, brands and the shop, with a matching language switcher, hreflang, canonical addresses and sitemap entries.
* A translated slug per language for products, categories, tags, brands and attribute values. Replaced addresses redirect.
* Translations are entered on the product, category, tag, brand or attribute. A missing one shows the default language. Search engines are kept away from pages that are not translated.
* Cart, checkout and account stay in the language of the page. Customer emails are in the language of the order.
* All translations can be exported to one CSV file and imported directly or as drafts for approval. Draft imports need no DeepL key. A list shows which texts lack a translation.
* If you enter the key of your DeepL account, missing texts can be drafted by DeepL, to be reviewed and approved.

**Book editions**

* Editions by language and format are variations of one product, each with its own price, SKU, ISBN, stock and file.
* The edition in the language of the page is preselected. Customers can buy several in one order.
* If you switch it on, a book lists all its editions with a quantity each, and one button adds them to the cart.
* Books can form a series with volume numbers. One button puts the whole series into the cart in one edition.
* If you switch it on, book pages carry schema.org data with every edition.
* If you switch it on, a book can be bought in two languages at once, with a discount if you set one.
* If you switch it on, a product feed per language for Google Merchant Center and similar services.
* A report shows what was sold in which book language and edition, and in which language of the shop customers bought.
* If you switch it on, customers can wish for a language a book does not have yet. Only a number is stored, nothing about the customer.
* Printed editions can show delivery time, manufacturer, responsible person and safety information, per shop, product or edition. Which of them your shop needs is for you to check.

**What you need**

WooCommerce, and Polylang for translated pages. Book editions work without Polylang. In Polylang, choose the language as a directory in the address and hide it for the default language.

LinguaCart sets no cookies and does not track. As installed it sends no data to other services; the one exception is described under "External services" and needs your own key. A product feed, if you switch it on, is a public address that a service reads. Nothing is translated automatically. If you wish, DeepL prepares drafts of missing translations, and none shows in the shop before you have approved it.

LinguaCart is an independent plugin. It is not affiliated with, endorsed or sponsored by Automattic, WooCommerce or Polylang. WooCommerce® is a registered trademark of Automattic Inc.

== Installation ==

1. Install and activate WooCommerce and Polylang.
2. Add your languages in Polylang and translate the shop, cart, checkout and account pages.
3. Activate LinguaCart.
4. Enter translations in the "Translations" tab of a product, on the edit screen of a category, tag or brand, and on the edit screen of a global attribute.
5. For book editions, open WooCommerce > Settings > Products > Book editions.

== Frequently Asked Questions ==

= Where is the sales report? =

Under WooCommerce > Book languages. It counts paid orders of the days you choose, without tax, with refunds taken off. Both the sales report and the language wishes have a CSV download for users who can view WooCommerce reports. The sales CSV uses the selected dates and separates currencies, including quantities and order counts. No customer data is included.

= What is stored when a customer wishes for a language? =

One number per book and language. No name, address, IP address or cookie. One person can therefore count more than once, and a shop counts at most 100 wishes an hour.

= Do I need Polylang Pro or Polylang for WooCommerce? =

No. The free Polylang is enough. Polylang for WooCommerce keeps a product per language, which is another approach. Do not use both.

= Can I use it without selling books? =

Yes. The translated storefront works for all products. Leave the settings for book editions as they are.

= Can I turn existing products into books with editions? =

Yes, under Products > Book editions, or with WP-CLI: `wp linguacart editions convert`. A dry run shows what would happen before anything changes, and a product can be turned back as long as no edition was ordered. Make a backup of the database first.

= Can I review CSV translations before publishing them? =

Yes. Under Products > Translations, tick "Import as drafts for review" and "Save the translations", or use `wp linguacart translations import translations.csv --drafts --apply`. Without the save option the file is only checked. Approve them under Products > Translation drafts, without needing a DeepL key. Existing translations and waiting drafts stay; conflicts and refused texts are reported. Up to 200 drafts can wait. CSV imports also refuse additions that would put the waiting texts over 1 MiB. Approve a batch, then import the same file again to take the remaining texts. Review is paged to keep forms small. Texts too large for review are refused and named; import them directly or translate by hand.

Approval checks edit rights and cleans the text again. A changed original or a translation entered meanwhile discards the draft. Different placeholders prevent approval: the edited draft stays waiting with an explanation, while other valid ticked drafts save.

Address drafts can use non-Latin scripts and are exempt from the placeholder comparison. Bracketed prose such as [Neu], [Neu!], [Band 1], [siehe oben] or [See above] can be translated and approved. Registered shortcodes must stay unchanged, including unnamed attributes. Unregistered tags are protected only with a matching closing tag in the same text, an explicit name=value attribute or a self-closing /].

= Which addresses does Polylang have to use? =

The language as a directory, for example /en/, and none for the default language. Subdomains and separate domains are not supported.

= Does it work in a network of several sites? =

Yes, with sites in subdirectories. Each shop has its own languages, translations and settings. A site must not have the name of a language, for example /en/. Networks with subdomains are not checked.

= Polylang sets a language cookie. Can I switch it off? =

Yes, add `define( 'PLL_COOKIE', false );` to wp-config.php.

= What happens to my translations when I delete the plugin? =

They stay, unless you tick "Delete data" under WooCommerce > Settings > Products > Book editions.

= What are the known limits? =

Address bases such as /product/ are the same in all languages, and values of attributes that belong to a single product are not translated. Use global attributes instead.

= Is there a product feed? =

Yes, one per language, switched off until you turn it on under WooCommerce > Settings > Products > Book editions, where its addresses are shown. It lists what a visitor sees: titles, prices, availability and ISBN. E-books and other downloads are listed only if you tick a second box, because Google does not allow e-books in Shopping ads, only in free listings. Switching the shop to WooCommerce Coming soon or deactivating LinguaCart removes the feed files and their direct upload addresses, including every site on network deactivation. Feeds are rebuilt on the next request after reopening or reactivation, if still enabled. Whether a service such as Google Merchant Center accepts your goods is its decision.

= Is there a discount for buying two languages? =

Only if you enter one. It applies while two languages of one book are in the cart. Where book prices are fixed by law, as in Germany, only the publisher may set such a price.

== External services ==

LinguaCart can ask DeepL, a translation service of DeepL SE in Germany, for drafts of missing translations. This is switched off as installed: nothing is sent until you have entered the API key of your own DeepL account under Products > Translation drafts.

**What is sent, and when:** only when you press "Create drafts". The original texts of up to 50 missing translations go to DeepL with the codes of the two languages and your key. A key ending in ":fx" uses api-free.deepl.com; every other key uses api.deepl.com. These are texts of your shop: names, descriptions, image, category and attribute texts and your shop texts, including delivery time and safety information, also those of products that are not published yet. Manufacturer contact and responsible person are excluded because they can contain people's names and addresses; translate them by hand or by CSV, including as drafts. No customer, order or visitor data and not the address of your shop is sent; DeepL sees the IP address of your server. CSV imports, review and approval send nothing to DeepL. DeepL counts the characters against your plan and may charge for them. Its free plan for new customers is called Developer.

[Terms of DeepL](https://www.deepl.com/pro-license), [privacy policy of DeepL](https://www.deepl.com/privacy). What DeepL may do with the texts depends on your plan; please read the terms for it.

== Screenshots ==

1. One product page in the language of the visitor, with the matching edition preselected.
2. The shop page in French. A book without a translation keeps its original name.
3. Translations are entered on the product, next to the original.
4. The list of missing translations, with export and import.
5. Settings for book editions.
6. The book on a phone.

== Changelog ==

= 0.9.0 =
* Plugin Check includes runtime checks against the installed release files and restores the shared test shop on success or failure.
* Coming soon and deactivation remove public feed files, also on all sites during network deactivation. Reopening or reactivation rebuilds feeds on demand.
* Translation fields have accessible names that include their language.
* Sales and language wishes can be downloaded as CSV, with report permissions, nonces and spreadsheet formula protection. Sales use the selected dates and keep currencies apart.
* Bracketed words and sentences can be translated and approved. Registered shortcodes, including unnamed attributes, and tags with a matching closing tag, an explicit name=value attribute or a self-closing /] remain protected.
* The test shop now targets WooCommerce 11.4.2.

= 0.8.0 =
* CSV import as drafts in the admin and with --drafts on the command line, without a DeepL key. Existing translations and drafts stay, limits and conflicts are reported, and review forms are paged.
* Placeholder mismatches prevent approval and keep the edited draft; other valid selected drafts save.
* Non-Latin address drafts and translated bracketed prose can be approved. Shortcode tags and attributes remain protected.
* Translation and draft pages, including CSV and DeepL messages, are translated into German (informal and formal), French and Italian.
* Manufacturer contact and responsible person are excluded from DeepL. Hand and CSV translation remain available; safety information still goes to DeepL.
* Failed printed-book orders retain edition backorder rules after conversion. Restoring keeps stock currently managed on the book. Stock warnings and stock returns during conversion remain known limits; see docs/later.md.

= 0.7.1 =
* Orders placed before a book was converted into editions return stock to the edition when refunded with restocking or cancelled, also for books converted with an earlier version.
* Stock stays right when a book is turned back into a simple product.
* Clearing the default language's price also clears editions set to use the same price.
* While a book is being changed, the final checkout check also refuses free orders and editions that no longer exist.

= 0.7.0 =
* Drafts of missing translations by DeepL, with your own API key. Off until a key is entered; nothing shows in the shop before you approve it, and no translation is replaced.

= 0.6.0 =
* Product feed per language for Google Merchant Center and similar services, if switched on.
* A book can be bought in two languages at once, with a discount if set.
* German texts for shops that address customers with "Sie".

= 0.5.1 =
* The wish for a missing language is a compact box with a flag per language.
* Several languages can be wished for at once.
* The German texts for customers now say "du".

= 0.5.0 =
* Sales report by book language, edition and shop language.
* Customers can wish for a missing language, if switched on.
* Fixes for themes that wrap the quantity field or mark the focus with a shadow.

= 0.4.1 =
* The list of editions has lower lines, and minus and plus buttons beside each quantity.

= 0.4.0 =
* The list of editions is compact: one line per edition with a flag, the other languages can be opened.

= 0.3.0 =
* Series with volume numbers, and one button for the whole series in one edition.
* Optional book data for search engines.
* Fixes for long edition names in narrow columns and for payment method names in Shop texts.

= 0.2.0 =
* A translated slug per language for products, categories, tags, brands and attribute values. Replaced addresses redirect.
* Convert simple products into books with editions and back under Products > Book editions, with a dry run first.
* Payment method names of further plugins can be translated, and the list of editions fits narrow columns.

= 0.1.0 =
* First release: translated storefront, checkout and emails in the language of the customer, book editions by language and format, printed editions, import and export of translations.
