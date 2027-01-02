# Book editions

An edition is a variation of one product: a language and a format. Customers can put several into one order;
each is a line of its own with its own price, SKU, ISBN, stock and files. Works with and without Polylang.

## Setting it up

1. WooCommerce > Settings > Products > Book editions: **Create the attributes "Book language" and "Format"**.
   Book language gets a value per language of the shop, each assigned to that language. Names are entered in
   all languages the plugin knows (German, English, French, Italian; names of languages come from the PHP
   extension intl). Or choose a global attribute you already have, and set the language of each value on its
   edit screen.
2. On the book: product type variable, add both attributes, tick "Used for variations", create the variations.
3. On each variation: price, SKU, ISBN (GTIN field), cover image, downloadable file or stock.

`wp linguacart editions setup` does step 1 on the command line.

A new language of the shop needs a new value of the book language, with its language set. A value without a
language of the shop, Spanish for example, can be sold but is never preselected.

## What is preselected

| The book has | Preselected | Notice |
| --- | --- | --- |
| an edition in the language of the page | that one | no |
| none, setting "default language" (as installed) | the edition in the default language of the shop | names it |
| none, setting "nothing", or no edition in the default language either | nothing | asks to choose |

Other defaults of the product, the format for example, are kept if there is such an edition. If not, they are
dropped, and an only edition is selected completely. An edition counts if customers can see it: published, with
a price, and in stock where WooCommerce hides sold out products. An address that names an edition
(`?attribute_pa_book-language=fr`), such as the link of a cart line, wins.

The book language among the product's own default attributes has no effect. Everything else about the stored
defaults stays as it is, also in `wc/v3`.

The notice comes in German, English, French and Italian. Write your own under WooCommerce > Shop texts. For
another text in the default language use the filter `linguacart_edition_notice`.

## All editions in one list

Tick **List of editions** under WooCommerce > Settings > Products > Book editions to let customers take several
editions of a book at once, three German, two French and one English for example. It is off as installed.

In place of the two selectors the product page then lists one line per edition: a flag, the language, further
attributes such as the format where the editions differ in them, and on the right a quantity or, for one that cannot
be bought, its availability text. One button adds them all.

With JavaScript each quantity has a minus and a plus button that keep to minimum, maximum and step, down to 0;
the field can still be typed into. Without it the plain number field stays.

Only the editions in the language of the page are in sight. The others are behind "3 more languages" (`<details>`,
so it works without a script and with the keyboard). That part is open when it holds a quantity: preselected by an
address, or entered in a form that was refused. With JavaScript it cannot be closed over a chosen quantity;
without it the browser closes it, and the message after adding and the cart name the edition. A book without an edition in the language of the page shows all.

A line has a price only where the editions cost differently: as WooCommerce's own form, and also where only
the tax class makes the prices shown differ. The preselected
edition comes first among its group with a quantity of one, and each group is sorted by language and format.
Description and availability are the ones `woocommerce_available_variation` gives WooCommerce's own form, so what
other plugins add there shows too. While no edition of a book can be bought, "Out of stock" reads "Not yet
available"; texts of other plugins stay. It is a plain form that works under a strict Content-Security-Policy. A
small script runs minus and plus, keeps the closed part open while it holds a quantity, and opens it if the browser
refuses one.

The flags are pictures shipped with the plugin (German, English, French, Italian, Spanish, Dutch, Polish,
Luxembourgish), drawn for this plugin and under the same license, hidden from screen readers. Filter `linguacart_edition_flag` ( `$url`, `$language` ) changes one,
an empty text removes it.

- An edition that cannot be bought yet, a printed one before it appears for example, stays in the list without a
  quantity. It needs a price. Set it to out of stock, or use `woocommerce_variation_is_purchasable` and
  `woocommerce_get_availability`. Where WooCommerce hides sold out products, it is not listed.
- Nothing is added unless everything asked for can be: the customer reads which edition is the problem, and the cart
  stays as it was.
- "Limit purchases to 1 item per order" means one of each edition, as with WooCommerce's own form. Minimum and maximum
  quantities and steps (`woocommerce_quantity_input_args`, a step as the cart of WooCommerce reads it: quantities are
  multiples of it) and stock count together with what is already in the cart.
- A book with a single edition, or with a variation that leaves an attribute open, keeps the usual view.
- The list does not change the product image with the edition, and it shows no express payment buttons, which belong
  to WooCommerce's own form.
- With the block "Add to cart with options" the list replaces the whole block.

For themes: filter `linguacart_edition_list` ( `$show`, `$product` ) decides per book, filter
`linguacart_edition_list_html` ( `$html`, `$product`, `$editions` ) replaces the markup. The fields are
`linguacart_quantity[edition ID]` and `linguacart_add_editions` with the ID of the book.

The plugin brings only the layout; fonts, colors and the button are the theme's. Classes: `linguacart-edition-list`
(form), `linguacart-edition` and `linguacart-unavailable` (line), `linguacart-edition-text`,
`linguacart-edition-name`, `linguacart-flag`, `linguacart-edition-price`, `linguacart-edition-info`, `linguacart-edition-description`,
`linguacart-stepper` (quantity) with two `linguacart-step` buttons, `linguacart-minimum`, `linguacart-edition-status` (in place of the quantity), `linguacart-more` (closed part, with
its `summary`).

Books that belong together can form a [series](series.md).

## Prices

All languages of a book cost the same per format, unless an edition has its own price. Leave the price of an
edition empty and it takes regular price, sale price and sale dates from the edition in the default language
with the same other attributes. It follows later changes, because the price is copied whenever one of the two
is saved.

For a price of its own, untick "Same price as the edition in the default language" on the variation. An edition
that already has a price when the plugin is activated keeps it.

While the box is ticked, a price set through REST or an import is replaced. Set the variation meta
`_linguacart_same_price` to `no` first.

## Printed editions

Stock, shipping, delivery time and product details: [printed.md](printed.md).

## Downloads

Files belong to the variation, so each edition brings its own. Order confirmation, emails and account add the
attribute values to the product name where WooCommerce leaves them out.

## Converting existing books

Under **Products > Book editions** (right "manage WooCommerce"): tick the products, choose the language of the
existing books and the format, and run the **dry run**. It changes nothing and says for every product what would
happen or why it is blocked. Confirm that there is a backup of the database, then **Convert now** changes the
products that can be changed, one request each, so no time limit is reached. Keep the page open until it says it has
finished. The tab **Turn back into simple products** is the way back.

The same on the command line:

```sh
wp linguacart editions convert 12 34 --language=de --attributes=pa_format=e-book          # shows what would happen
wp linguacart editions convert 12 34 --language=de --attributes=pa_format=e-book --apply
wp linguacart editions convert 56 --language=de --old-orders                             # with old orders never paid, see below
wp linguacart editions restore 12 --apply
```

A simple product becomes a variable one with its first edition. Product ID, address, texts, images and categories
stay. Price, SKU, ISBN, stock, files, download limits, weight, size and shipping class move to the edition. The
tax class stays on the product, editions inherit it.

`restore` deletes all editions and gives the product back what it had, as it was before the conversion.

- Back up the database first.
- Convert while the shop sells nothing, in maintenance mode for example. An order that comes in at the same moment is
  stopped or stops the conversion, but the customer then has to start again.
- A converted book disappears from carts it is in, without a message: they hold the product, not an edition.
  Customers have to add it again, no wrong order results. Choose a quiet time. The command says so too.
- A book with a file whose type WooCommerce does not allow is refused before anything changes. EPUB is one, unless
  a plugin allows it with the filter `woocommerce_downloadable_file_allowed_mime_types`. `restore` brings such
  files back either way.
- What the product had is saved first and never replaced by a second conversion.
- Until a conversion or a way back is complete, the book cannot be bought. If one is interrupted, run `convert`
  or `restore` again: both start from what was saved. The admin shows a warning with the names of these books
  until then.
- LinguaCart itself keeps an interrupted book from being bought. Finish `convert` or `restore` before you
  deactivate the plugin, otherwise the book can be sold at a wrong price or without its files.
- A product with download rights of customers is refused: they belong to the product that was bought. A plugin that
  looks after these downloads itself can allow it, see below.
- A product that another request is converting or turning back at this moment is refused.
- A product in an order that waits for its payment (pending, on hold) is refused, however old the order is: files and
  stock belong to the product that was ordered. Wait for the payment or cancel the order.
- A book with a file in a failed or cancelled order is refused for 30 days after the last change of the order. A
  payment can still arrive that late, and the customer would get no file. The message names the day.
- Older failed and cancelled orders with a file are named and need `--old-orders`. After the conversion customers
  cannot pay them any more, also not through an old payment link. If you mark one as paid yourself, WooCommerce
  releases no file: create a new order with the edition instead. The same goes for an order restored from the trash.
  There is no need to delete orders.
- For books without a file, printed ones for example, failed and cancelled orders are no obstacle. If one is paid
  after all, take the copy from the stock of the edition by hand.
- A paid order whose files are not released yet is refused. Complete it first.
- This protection needs the plugin: without it, customers can pay such an old failed order again.
- Order lines of earlier orders keep pointing to the product. The dry run counts them.
- `restore` refuses once an edition is part of an order.

## For other plugins

```php
linguacart_get_edition( $product, 'fr', array( 'pa_format' => 'e-book' ) ); // WC_Product_Variation or null
linguacart_edition_language( $variation );                                 // for example "fr", or ""
```

- filter `linguacart_edition_meta_keys` ( `$keys`, `$product_id` ): meta that moves to the edition when a product
  is converted, and back
- actions `linguacart_converted_to_editions` ( `$product_id`, `$edition_id` ) and
  `linguacart_restored_from_editions` ( `$product_id` )
- filter `linguacart_keeps_download_rights` ( `false`, `$product_id` ): return `true` to convert a product although
  customers have download rights for it, because your plugin keeps their downloads working. Only `true` counts, and
  every other reason to refuse remains, unpaid orders and unreleased files included. WooCommerce would copy the rights
  of earlier buyers to the edition if the product still offered its file; for converted products LinguaCart leaves this
  step out, so your plugin stays the only one to look after them

## Storage

- options `linguacart_edition_attribute`, `linguacart_edition_fallback`, `linguacart_edition_list`
- term meta `_linguacart_edition_language`
- variation meta `_linguacart_same_price`, `_linguacart_long_{language}` (description)
- product meta `_linguacart_before_editions` (for `restore`). Only a conversion can write, change or remove it, not the product API or an import

## Checked

`tests/m0/editions.mjs`: setup, prices, preselection and notice in four languages, conversion and way back, a shop
without Polylang. It runs `conversion-aborts.php`, which stops both ways before every single write to the
database, checks that the book is not sold at a wrong price, and starts again in either direction. `tests/m0/editions-buy.mjs`: a guest buys two languages of a book in one order, on phone, tablet
and PC sizes with a block theme, Storefront and a theme without WooCommerce support, with the block checkout and
the classic one, and gets the right file for each edition by email and on the confirmation. `tests/m0/editions-list.mjs`: the list, with several quantities, limits and stock, in four languages, without
JavaScript, in a block theme, Storefront and the block "Add to cart with options". The selector of the
block "Add to cart with options" is checked for preselection and notice, not for a purchase.

`tests/m0/conversion-page.mjs`: the page in the admin, its rights and nonce, the dry run, conversion and way back,
a product that is being changed by another request, the filter for download rights and both events.
`tests/m0/conversion-rights.mjs`: earlier buyers of a converted product keep exactly one right, with and without an
expiry, after WooCommerce's scheduled actions, on both ways of converting. `tests/m0/conversion-races.mjs`: a
second request that has read the book while the first one was changing it does nothing.

## Not yet

- values of attributes that belong to one product are not translated, use global attributes
- product lists link to the book, they do not name the edition

## Report downloads

WooCommerce > Book languages offers **Download CSV** on Sales and Wished languages. Both require the same
`view_woocommerce_reports` capability as the page and a valid nonce. Sales use the selected From and To dates
and the same calculations as the tables, including refunds. Each group (book language, edition or shop language)
has a row per currency, with that currency's quantities or order counts and amounts. Do not add different groups
together: they describe the same sales in different ways. Wishes contain the current book, language, count and
availability shown on screen; they have no date filter because only an accumulated count is stored.

Files are UTF-8 CSV with a comma separator. Text cells are protected against spreadsheet formulas, while negative
amounts stay numeric. They contain no customer details or individual order identifiers.
