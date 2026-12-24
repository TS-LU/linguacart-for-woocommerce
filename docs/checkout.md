# Cart, checkout, emails and account

## Which language

| Where | Language |
| --- | --- |
| Cart, checkout, order confirmation, account | of the page address |
| Order | the one of the checkout it was placed in, stored with the order |
| Emails to the customer about an order | of the order, also when sent from the admin or by a job |
| Account emails | of the page the customer asks from, else the one stored with the account |
| Emails to the shop, stock warnings included | default language |

The language of an email depends on the order alone, not on who or what sends it: a page of the shop, a
payment webhook, the admin and its profile language, REST, WP-Cron, Action Scheduler or WP-CLI. Polylang
loads the translation files of the request's language in every `admin-ajax.php` request, background
queues included; LinguaCart switches that off while it builds an email.

Orders without a stored language (created in the admin, or older than the plugin) use the default
language.

Order lines keep the names of the order's language. In emails to the shop, product and shipping names are
shown in the default language. A name that is not the one of the order's language, for example one changed
by hand in the admin, stays as stored. The order screen in the admin shows what is stored.

A payment name is the one of the page the order was paid on. In an email it is shown in the language of
the email if it is the name of the default language or one of your translations.

## Your own texts

WooCommerce's own texts come translated with its language packs. Texts you wrote yourself do not. Enter
their translations under **WooCommerce > Shop texts**:

- consent text of the checkout block and of the classic checkout, privacy texts, order button
- name, description and instructions of each enabled payment method
- name of each shipping method
- subject, heading and additional content of each enabled customer email, and the email footer. Partial and
  full refunds have their own subject and heading. Additional content may have several lines and links.
- terms and privacy page per language. Without a choice the translation of the page in Polylang is used.

The default language stays where it is, in the WooCommerce settings. An empty field shows the default
language. Texts you have written that lack a translation are marked "Missing", and the WooCommerce
screens show how many there are. Nothing is written back into the settings.

In a consent text `[terms]` and `[privacy_policy]` become links to the pages of the language.

LinguaCart only provides the fields. Whether a consent text, an order button or a legal page is correct in
a language is for you to check.

## For other plugins

```php
linguacart_order_language( $order );                       // for example "fr"
linguacart_run_in_language( 'fr', function () { /* … */ } ); // locale, texts and links in French
linguacart_text( 'my_key', $original );                    // a text added with the filter below
```

The filter `linguacart_shop_texts` adds fields to the Shop texts page:
`$fields['my_key'] = array( 'group' => 'My plugin', 'label' => 'Checkbox', 'original' => $text, 'type' => 'text' );`
(`type` is `text`, `html` or `lines`, several lines without markup). The functions exist only while Polylang is active. Emails of other plugins
that are built on `WC_Email` and call `setup_locale()` get the language and the fields as well.

## Classic cart and checkout

Their requests go to the front page of the language (`/en/?wc-ajax=checkout`).

## Checked

`tests/m0/checkout.mjs`: guest purchases with the printed test book and bank transfer in DE, EN, FR and IT
on phone, tablet and PC sizes with the block checkout and a block theme, further purchases with the classic
checkout, with Storefront and with a theme without WooCommerce support, emails sent from the admin, by
cron and for a new account. Emails are caught in the test shop, none is sent.

`tests/m0/emails.mjs`: every customer email of WooCommerce that exists with default features, in all four
languages, one per process and many in one process, with WooCommerce's own texts and with the shop's:
subject, heading, additional content and language of the body.

`tests/m0/paths.mjs`: a payment or status change over every way it can reach the shop, each a real request
or run, by an administrator with an English profile and without a user. The emails to the customer and to
the shop are compared as a whole with the ones WP-CLI sends. It also sends emails while another text is being
built and emails whose template throws an exception: afterwards the language is the one from before.

## Not yet

- order notes written during a checkout are in the customer's language
- names of pickup locations in the checkout block
- payment plugins with their own block data beyond name and description
- not checked: the block editor for emails of WooCommerce, emails of YITH Pre-Order, and emails of
  WooCommerce features that are off by default (stock notifications, review requests, fulfilment, withdrawal)
- a language cannot be chosen for an order created in the admin

All limits: [later.md](later.md).
