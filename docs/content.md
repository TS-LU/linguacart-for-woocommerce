# Translated content

One product keeps its original fields. They are the default language. Translations are stored next to
them, and a language without one shows the original.

## Where to enter translations

| Text | Where |
| --- | --- |
| Product name, short description, description | product, tab "Translations" |
| Names of attributes that belong to one product | product, tab "Translations" (save new attributes first) |
| Alternative text of the product image, gallery and variation images | product, tab "Translations" (save new images first) |
| Description of a variation | product, tab "Variations", on the variation |
| Name and description of categories, tags and brands | edit screen of the category, tag or brand |
| Values of a global attribute | edit screen of the value |
| Name of a global attribute | Products > Attributes, edit the attribute |

Name, attribute names and alternative texts are plain text. Descriptions accept the HTML that posts
accept.

## Where translations show

In the shop and in the Store API (cart and checkout blocks). The admin, `wp/v2` and `wc/v3` REST
requests keep the original, so editing never picks up a translation. So do cron jobs and background
AJAX requests, except for emails: those have the language of the order, see [checkout.md](checkout.md). Cart lines and new order lines take the name of the page language.

## Keeping the original data

WooCommerce and WordPress sometimes store what they have just read. Three places need care:

- **Variations:** title and attribute summary are built from term names and attribute labels and stored,
  the title even while reading. The plugin replaces the data store `product-variation` to build both from
  the original values. It only replaces WooCommerce's own store. Where another plugin has put its store
  there, that one stays and the admin shows a notice. The texts are then still built from the originals
  as long as that store uses WooCommerce's methods to build them.
- **Term names:** `wp_update_term()` starts from the name it has read. The original is put back.
- **Term lists of a product:** WooCommerce caches them without a language. They are read again, so a
  persistent object cache cannot carry names from one language to another. Measured with 100 products and eight
  values each, two lists per product: no database query more than without the plugin, about half a millisecond per
  list once WordPress has cached the terms.

## Texts WooCommerce keeps

Some finished texts are kept without a language, so the first visitor would decide what the others read:

| What | Where it is kept | What LinguaCart does |
| --- | --- | --- |
| category tree of the filter blocks | an option, in every shop out of debug mode | stores the original names, shows the ones of the language when it is read |
| categories on a classic shop page, product and review widgets | object cache | one copy per language, renewed with the next change of a product, category or translation |
| classic mini cart | browser | one copy per language |
| names of shipping methods | session | read again after a change of language |

Checked by `tests/m0/cached-texts.mjs` with Redis and Storefront.

Code of other plugins that reads a name while a shop page is shown and saves it under the original
field is not covered. `LinguaCart\Content::original()` runs a callback without translations.

The product list is headed with the title of the translated shop page. See [addresses.md](addresses.md).

## Storage

- `_linguacart_{title,short,long}_{language}` and `_linguacart_attribute_{name}_{language}`: product meta
- `_linguacart_long_{language}` also on variations: their description
- `_linguacart_alt_{language}`: attachment meta
- `_linguacart_{name,description}_{language}`: term meta
- `linguacart_attribute_labels`: option with the names of global attributes

Texts are cleaned whichever way they are written, also through the product API of WooCommerce, and again when they are
read: names lose all markup, descriptions keep the HTML that posts accept.

Deactivating or deleting the plugin leaves them in place. To delete them with the plugin, tick **Delete data** under
WooCommerce > Settings > Products > Book editions first. That removes all translations, details of printed books and
settings of LinguaCart. Products, prices, files and orders stay, orders with their language and delivery time. So
does what is saved of a book whose conversion is not complete.

All translations as one file: [import-export.md](import-export.md).

## Not yet

- values of attributes that belong to one product. Use global attributes, as [editions](editions.md) do
- slugs: all languages use the same
- category descriptions returned by the Store API (the category page is translated)
- search compares texts, not names of categories, brands or attributes, like WooCommerce itself

All limits: [later.md](later.md).
