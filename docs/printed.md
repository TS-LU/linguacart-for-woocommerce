# Printed editions

A printed edition is a variation like any other ([editions.md](editions.md)). What makes it a printed one is that
"Virtual" is not ticked. E-books need "Virtual" ticked, otherwise the checkout asks for shipping.

LinguaCart puts nothing on sale by itself. An edition can be bought once it is published and has a price.

## Stock and shipping

These are WooCommerce's own fields on the variation, nothing is added:

- stock per edition. An order takes a copy from the edition bought only, a cancelled one gives it back.
- weight, size and shipping class per edition, shipping zones and prices in the WooCommerce settings
- names of shipping methods per language under WooCommerce > Shop texts

**Tax on shipping:** if your printed and digital books have different tax rates, set WooCommerce > Settings > Tax >
"Shipping tax class" to a fixed class. With "Shipping tax class based on cart items" the checkout block of WooCommerce
11.4.1 stores another shipping tax in the order than the cart has shown (35.39 € shown, 35.81 € ordered in a test).
This happens without LinguaCart too. Which class is right is a question for your tax adviser.

An order with printed and digital editions is charged shipping for the printed ones. Once it is paid it is
"Processing" until you have shipped it. The files are there from the payment on, as long as WooCommerce > Settings >
Products > Downloadable products > "Grant access to downloadable products after payment" is on (as installed).

## Details of printed books

| Field | Shown |
| --- | --- |
| Delivery time | next to the button, in the tab, cart, checkout, order confirmation and emails |
| Manufacturer | in the tab |
| Responsible person in the EU | in the tab |
| Safety information | in the tab |

They are texts of your own, several lines each, without markup. All are empty at first and then not shown.
**Which of them you have to give, and whether they are correct, is for you to check.** LinguaCart provides the
fields only. The same goes for taxes, shipping prices and legal texts.

Where to enter them, the closest text counts:

1. edition: at the end of the variation
2. product: "Shipping" tab. For printed products without editions too
3. shop: WooCommerce > Settings > Products > Book editions, translations under WooCommerce > Shop texts

Translations of 1 and 2 are folded below the fields. A missing translation shows the default language. If an
edition or a product has a text only in the language of the page, that one counts there.

They are for everything that is shipped, never for virtual products, nor for external ones, which another website
sells. The delivery time is left out for sold out products and backorders, where it would be wrong.

A pre-order of YITH Pre-Order shows the date it is available from instead of the usual delivery time, in the tab, the
cart, the order and the emails of WooCommerce. Without a date it shows none.

The tab "Product details" lists the ISBN of each edition, digital ones too. Editions with the same details are one
table. The number comes from the GTIN field of WooCommerce, and is called GTIN if it is no ISBN.

## In the order

The order line keeps the delivery time the customer was told, in the language of the order (meta
`linguacart_delivery_time`). A later change of the text does not alter it. Emails to the shop show it in the
default language, as long as the text has not been changed since.

## For other plugins

```php
linguacart_product_details( $product ); // field => array( 'label' => …, 'value' => … ), plain text to be escaped
```

For themes without product tabs. The filter `linguacart_delivery_time` ( `$text`, `$product` ) changes the delivery
time, and an empty text hides it. The filter `linguacart_preorder_date` ( `$date`, `$product` ) gives the date of a
pre-order from another plugin: a Unix time, 0 without a date, null for what is no pre-order.

## Storage

- options `linguacart_detail_{field}`, translations with the other shop texts in `linguacart_texts`
- product and variation meta `_linguacart_detail_{field}` and `_linguacart_detail_{field}_{language}`
- fields: `delivery`, `manufacturer`, `responsible`, `safety`

## Checked

`tests/m0/printed.mjs`: fields in the admin, details in four languages, stock and shipping over the Store API, and
guests who buy a printed edition in the language of the page and an e-book in another language in one order: phone,
tablet and PC sizes, a block theme and Storefront, block checkout and classic one. Prices, shipping, stock, the
emails to customer and shop, and the file. The details are also checked with a theme without WooCommerce support
and without Polylang. `tests/m0/preorders.mjs`: printed pre-orders and external products.

Import and export of these fields: [import-export.md](import-export.md).

## Not yet

- the block "Add to cart with options" shows no delivery time next to the button: its stock text takes no
  additions. Tab, cart and checkout show it there too
