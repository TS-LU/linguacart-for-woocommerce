# Known limits, for later versions

None of these loses data. They are candidates for 1.x, in no order.

**Search and lists**

- search finds original texts only, not translations
- category descriptions returned by the Store API are the originals. The category page is translated
- product lists link to the book, they do not name the edition

**Content**

- slugs are the same in all languages
- values of attributes that belong to one product are not translated. Use global attributes

**Checkout and orders**

- names, details and addresses of pickup locations in the checkout block. The method "Local pickup" of a shipping
  zone can be translated
- payment plugins with their own block data beyond name and description
- a language cannot be chosen for an order created in the admin, it uses the default language
- order notes written during a checkout are in the customer's language

**Editions**

- the block "Add to cart with options" shows no delivery time next to the button. Tab, cart and checkout do
- pre-orders are known from YITH Pre-Order. Other plugins can use the filter `linguacart_preorder_date`

**Not checked**

- the block editor for emails of WooCommerce, the texts YITH Pre-Order writes itself, and emails of WooCommerce
  features that are off by default
- Polylang with subdomains, separate domains or a prefix for the default language, which is not supported
- networks of several sites with subdomains, cache plugins other than WP Super Cache, shops without HPOS
- real payments and real email delivery
