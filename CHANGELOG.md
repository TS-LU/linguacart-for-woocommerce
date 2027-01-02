# Changelog

## 0.9.0 (2027-01-02)

Plugin Check 2.2.0 includes runtime checks on the installed release files. Its script restores the shared test
shop's database and files after success or failure. The test shop now targets WooCommerce 11.4.2.

Switching to WooCommerce Coming soon removes all feed files, including unfinished builds. Deactivation removes
them on the current site or every site of a network. When the shop reopens or the plugin is activated again,
enabled feeds are rebuilt when requested. Translation fields include their language in their accessible names.

Sales reports and language wishes have CSV downloads with the same permissions as the page and a nonce.
The sales export shares the report's calculation and selected dates. Amounts, quantities and order counts stay
separate by currency. Text cells are protected against spreadsheet formulas; signed amounts remain numbers.
No customer data is exported.

Bracketed prose such as [Neu], [Neu!], [siehe oben] and [See above] can be translated and approved. Registered
shortcodes remain protected, including unnamed attributes. Unregistered tags are protected only with a matching
closing tag in the same text, an explicit name=value attribute or a self-closing /].

## 0.8.0 (2027-01-02)

CSV translations can be imported as drafts in the admin or with `wp linguacart translations import --drafts --apply`.
They share the DeepL review page and need no key. Existing translations and waiting drafts stay; refused texts and
the 200-draft queue limit are reported. Review forms are paged by field count and text size.

Drafts with different placeholders cannot be approved. Edited text stays waiting for correction while other valid
selected drafts save. Manufacturer contact and responsible person are excluded from DeepL, but remain translatable
by hand and CSV. Safety information still goes to DeepL when drafts are requested.

CSV address drafts in non-Latin scripts can be approved. Bracketed prose can be translated while shortcode tags and
attributes remain protected. The translation and draft pages, including CSV and DeepL messages, are available in
German (informal and formal), French and Italian.

Old failed printed-book orders keep the edition's backorder rules and can still be paid after conversion. Restoring
a book whose stock management was moved back to the book keeps that current stock. Warning attribution and stock
returns during conversion remain deferred, with reproductions and reasons in [docs/later.md](docs/later.md).

## 0.7.1 (2027-01-02)

Orders placed before a book was converted into editions return stock to the edition when refunded with restocking
or cancelled, also for books converted with an earlier version. Stock stays right when the book is turned back
into a simple product.

Clearing the default language's price also clears editions set to use the same price.

While a book is being changed, the final checkout check also refuses free orders and editions that no longer exist.

## 0.7.0 (2026-12-30)

Drafts of missing translations by DeepL under Products > Translation drafts, with the API key of the shop's own DeepL
account. Off until a key is entered. A draft shows in the shop only after somebody has approved it, and never replaces a
translation that is there. See [docs/pretranslation.md](docs/pretranslation.md).

## 0.6.0 (2026-12-26)

Product feed per language for Google Merchant Center and similar services, with the addresses under
WooCommerce > Settings > Products > Book editions. Off unless switched on. E-books and other downloads are listed
only with a second switch, as Google does not allow e-books in Shopping ads. A product or edition can be marked as having
no ISBN at all; without that mark a missing ISBN is simply left out. See [docs/feed.md](docs/feed.md).

A book can be bought in two languages at once from its page, with a discount if the shop sets one. Off unless
switched on. See [docs/set.md](docs/set.md).

German texts that address customers with "Sie", for shops set to "Deutsch (Sie)", which showed English texts before.

A wish for a language that the book has got in the meantime is answered instead of being ignored. The box of the
wish no longer takes a background of the theme.

## 0.5.1 (2026-12-26)

The wish for a missing language is a compact box in the style of the list of editions: a few flags while it is
closed, one line per language with its flag and a box to tick, and an answer with a check mark that names the
languages and that screen readers read out. It still needs no script.

Several languages can be wished for at once. Each counts as one wish, also against the limit of an hour.

The German texts for customers now address them as "du".

Themes: the languages are checkboxes named `linguacart_wish_language[]` now instead of a select. A single value is
still accepted, so that cached pages keep working.

## 0.5.0 (2026-12-26)

WooCommerce > Book languages shows what was sold in which book language and edition, and in which language of the
shop customers bought. Customers can wish for a language a book does not have yet, where that is switched on under
WooCommerce > Settings > Products > Book editions; only a number per book and language is stored. See
[docs/languages.md](docs/languages.md).

In the list of editions, the quantity field no longer disappears where a theme puts it into an element of its own, and
the minus and plus buttons show where the keyboard is also in themes that mark the focus with a shadow.

## 0.4.1 (2026-12-25)

The lines of the list of editions are lower, also where a theme gives quantity fields a large box. Each quantity
has a minus and a plus button that keep to minimum, maximum and step; the field can still be typed into, and
without JavaScript it is the plain number field as before.

Themes: the quantity now has the class `linguacart-stepper` and contains two buttons `linguacart-step`.

## 0.4.0 (2026-12-25)

The list of editions takes much less room: one line per edition with a small flag, the language and, where the
book comes in several, the format. Only the language of the page is in sight, the others are behind "3 more
languages", which needs no script. The price stands in a line only where the editions cost differently. While
nothing of a book can be bought, its editions say "Not yet available" instead of "Out of stock".

Themes: the markup of the list has changed, see [docs/editions.md](docs/editions.md).

## 0.3.0 (2026-12-25)

Books can form a series with volume numbers. The page of a book links the next and the other volumes, and one button
puts the whole series into the cart in one edition. See [docs/series.md](docs/series.md).

Book data for search engines (schema.org `Book` with every edition), switched on under
WooCommerce > Settings > Products > Book editions, off as installed.

Long edition names with hyphens no longer reach out of narrow columns. Shop texts no longer reports a missing
translation for the name of a payment method that comes from the payment plugin itself; such names are now
also part of the CSV export and can be imported.

## 0.2.0 (2026-12-25)

A translated slug per language for products, categories, tags, brands and attribute values, entered in the field
"Address" or imported with the other texts. Replaced addresses redirect. See [docs/addresses.md](docs/addresses.md).

Products > Book editions converts simple products into books with editions and back, with a dry run first. The filter
`linguacart_keeps_download_rights` lets a plugin that looks after downloads itself allow the conversion of a product
with download rights.

The name of a payment method can be translated also where its plugin stores it under a setting of its own. In a narrow
column the quantity in the list of editions moves below the name, and words are no longer broken.

## 0.1.0 (2026-12-24)

First release.

All editions of a book in one list, each with its own quantity and one button for all of them. Switched on under
WooCommerce > Settings > Products > Book editions, off as installed. See [docs/editions.md](docs/editions.md).

Texts that WooCommerce keeps no longer show in the language of whoever came first:

- category names in the category and brand filter blocks. This happened in any shop out of debug mode. A list that
  is already stored in the wrong language is corrected when it is read
- with a persistent object cache, category names on a classic shop page and the classic product and review widgets
- the classic mini cart after a change of language, kept in the browser
- shipping methods with their default name after a change of language, kept in the session

A persistent object cache no longer collects old copies of the classic widgets and category lists with every change.

Networks of several sites, in subdirectories:

- switching the plugin or Polylang on or off for the whole network renews the address rules of every site
- saved states of products and orders with the same number in two shops are kept apart within a request
- a site without Polylang gets no language addresses from a request that switched to it, and a translation saved from
  another site renews the filter numbers of its own shop
- the first language of a shop can be added with WP-CLI while the plugin is active; before, this ran out of memory

Book editions can be chosen under a Content-Security-Policy without `unsafe-eval`. Before, WooCommerce's script stopped
and the edition was not taken over.

Pickup and orders entered in the admin:

- Name, locations and details of the pickup in the checkout block can be translated under WooCommerce > Shop texts.
- An order has the field "Language of the customer" in the admin. Emails follow it. The email with the link to pay and the
  page to pay show translated names for orders entered in the admin.

Preparing the submission to the plugin directory:

- Folder, main file, text domain and ZIP are named `linguacart-for-woocommerce`, like the address in the directory.
  Settings, functions, filters and `wp linguacart` have the short name `linguacart`.
- Failed and cancelled orders no longer block the conversion of books without a file. With a file they block for
  30 days, older ones can be allowed with `--old-orders`. Customers cannot pay for a file that has moved to an edition.
- A checkout whose book is converted at that moment stops with a message, also when it read the product just before. The
  checkout block gets status 409.
- What a conversion has saved is also protected from keys that only the database takes for the same one.
- `SECURITY.md`, pictures for the directory, and a readme with questions and answers.

Search finds translations:

- A search finds the translated title and descriptions in the language of the page, next to the original ones. This also
  holds for the numbers in the classic filters and the Store API.
- The filter blocks of a product list with fixed search words show the numbers of the language of the page.
- The search field of most themes finds products again. With Polylang it found none, in no language.

Search engines see translated pages only:

- Products, categories, tags and brands that are not translated into a language are marked `noindex` there, and left
  out of hreflang and the sitemap. The main text decides, a translated title alone is not enough. Customers can still
  use these pages. The setting "Untranslated pages" opens them. Works with Yoast SEO, Rank Math and All in One SEO.

Import, export and cleaning:

- Products > Translations lists the texts that lack a translation, and exports and imports all translations as one
  CSV file. `wp linguacart translations export` and `import` do the same. An import never changes an original,
  and a damaged file changes nothing.
- The product export and import of WooCommerce carry the fields of LinguaCart, cleaned like on the edit screen.
- Brands of WooCommerce have an address per language, translated names and descriptions, and sitemap entries.
- A printed pre-order of YITH Pre-Order shows the date it is available from instead of the usual delivery time.
  Filter `linguacart_preorder_date` for other plugins.
- External products no longer show delivery time and manufacturer of this shop.
- Deleting the plugin keeps all data, unless "Delete data" is ticked in the settings.
- Translations are cleaned whichever way they are saved, and again when they are read.
- A book in an unpaid order is not converted, so nobody pays for a book without its file. What a conversion has
  saved cannot be changed from outside.
- CI installs, updates, deactivates and deletes the ZIP it built in a fresh shop. The same commit gives the same ZIP.
- Docs: tax on shipping with different tax rates, known limits.

Printed editions:

- Delivery time, manufacturer, responsible person in the EU and safety information of what is shipped: for the
  shop, a product or an edition, each with translations. Nothing is shown until a text is entered.
- The delivery time is shown next to the button, in cart and checkout, and is kept with the order for the
  confirmation and emails. Not for sold out books and backorders.
- A tab "Product details" with these texts and the ISBN of each edition.
- The admin warns while the conversion of a book is interrupted, and names the book.
- Functions for other plugins: `linguacart_product_details`, filter `linguacart_delivery_time`. The filter
  `linguacart_shop_texts` knows the type `lines`.
- Checks: guests buy a printed and a digital edition in one order on phone, tablet and PC sizes.

Book editions:

- Editions of a book are variations with the global attributes book language and format. A button in the
  settings, or WP-CLI, creates both with a value per language.
- The edition in the language of the page is preselected. Without one it is the default language of the shop,
  or nothing, as set, and a notice says so in the language of the page.
- Same price for all languages of a book per format, unless an edition has its own.
- Downloads on the order confirmation, in emails and in the account name the edition.
- Descriptions and image alternative texts of variations can be translated.
- `wp linguacart editions convert` turns simple products into books with editions, `restore` turns them back.
  An interrupted run can be started again, and the book cannot be bought until it is complete.
- Editions work without Polylang too.
- Functions for other plugins: `linguacart_get_edition`, `linguacart_edition_language`.
- An email sent while another email or `linguacart_run_in_language()` is running no longer changes the
  language of the rest of that text.
- An email that fails with an exception no longer leaves its language to the rest of the request.
- Checks: emails to the shop and German emails are checked for German text, and a missing one is a failure.

Checkout and emails:

- Emails to customers are in the language of the order, also when sent from the admin or by a job. Emails
  to the shop, stock warnings included, are in the default language.
- Default subjects and headings follow the language of each email when several are sent in one request,
  and the email about a partial refund uses the language and translations of the order.
- Emails sent by a background queue or another `admin-ajax.php` request have the texts of the order's
  language, and emails to the shop those of the default language, whatever page or profile sends them.
- WooCommerce > Shop texts: translations for consent and privacy texts, order button, payment and
  shipping methods, customer emails, email footer, terms and privacy page. Missing ones are marked.
- The classic cart and checkout keep the language in their background requests.
- A Store API request made with a `Request` object and a body no longer fails over HTTP/1.1.
- With the shop page as front page, block themes and Storefront list the products again.
- Functions for other plugins: `linguacart_order_language`, `linguacart_run_in_language`,
  `linguacart_text`, filter `linguacart_shop_texts`.

Addresses:

- The language switcher leads to the same product, category, tag or shop page in the other language.
- `hreflang` comes from Polylang, with its W3C codes instead of codes made from the locale.
- Canonical addresses for the shop and product archives.
- The WordPress sitemap lists the addresses of all languages.
- The translated shop page gives the product list its title, and its own address redirects there.
- Attribute archives have an address per language. The breadcrumb home link stays in the language.
- Another plugin's data store for variations is left in place, and the admin is told.
- Themes without WooCommerce support keep the translated shop page as the shop.
- The shop page as front page lists the products in every language.
- The classic product search and the return after a review stay in the language.
- Switching Polylang off removes the language addresses at once.
- Checks on phone, tablet and PC sizes and with a page cache plugin.

Translated content:

- Translated product names, short descriptions, descriptions, image alternative texts and attribute names.
- Translated names and descriptions of product categories, product tags and values of global attributes.
- Missing translations show the text of the default language.
- Fields for translations on the product ("Translations" tab), on terms and on global attributes.
- Stored variation titles, attribute summaries and term names keep the default language.

Basis:

- Product, product category, tag and shop addresses per language, with `hreflang`.
- Cart, checkout, account and terms pages are recognised in every language.
- Store API requests carry the page language, and answers use its locale.
- Only published page translations are used.
- Orders remember the language they were placed in.
- Throwaway test shop with browser checks.
- CI workflow: lint, Plugin Check, checks, ZIP with checksum. Actions pinned to commits, npm lockfile.
