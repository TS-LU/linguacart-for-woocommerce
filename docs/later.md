# Known limits, for later versions

Candidates for later work, in no order. The stock handoff below can lose a stock return.

**Search and lists**

- with thousands of products and long texts a search with several words takes some seconds: up to 6 with 5000 products
  whose texts of 5 KB all contain the words, 1.5 with one word
- the classic rating filter counts only products whose original text has the words. WooCommerce offers no way to change it
- category descriptions returned by the Store API are the originals. The category page is translated
- product lists link to the book, they do not name the edition

**Content**

- address bases such as `/produkt/` and `/kategorie/` are the same in all languages
- values of attributes that belong to one product are not translated. Use global attributes
- the sitemap checks for every product whether it is translated, at each request. With 5000 products and long texts in
  three more languages the index takes about 1.5 seconds. Keeping the result would make it faster
- with Yoast SEO, Rank Math or All in One SEO, their sitemaps list the addresses of the default language only

**Checkout and orders**

- addresses of pickup locations are the same in all languages. An email to the shop shows a location as the customer
  read it where two locations have the same translation
- payment plugins with their own block data beyond name and description
- an order entered in the admin does not take over the language of the customer's account, it has to be chosen
- order notes written during a checkout are in the customer's language

**Report and wishes**

- the report reads the orders each time it is opened, which takes a while for long times in a shop with very many
  orders. It has no export. With an object cache that cannot empty its own memory only, a very long time can also use up
  the PHP memory
- products without a book language are not in the tables by book language
- wishes are numbers without an address, so customers are not told when the language appears, and one person can count
  more than once. A program can use up the 100 wishes of an hour

**Editions**

- Stock warnings for orders placed before conversion still reload the book ID in WooCommerce, so warnings name the
  book and use its low-stock threshold instead of the edition's. Returning the edition as the order product would
  change product identity used for files and existing order integrations. Replacing the notification flow without
  duplicate warnings needs a separate change; 0.8.0 only forwards the stock properties on the existing order product.
- A return of stock during an interrupted or running conversion can be lost before the first edition ID is saved.
  Reproduction: sell four of twelve, convert, model `complete=false, edition=0`, cancel the original order, then
  restore: eight remain instead of twelve. Saving the edition ID earlier alone leaves windows before its creation
  and while stock ownership changes; guessing an edition or replaying returns risks booking stock twice. This needs
  a coordinated handoff with WooCommerce's stock writes and order markers, rather than a local retry. Avoid cancelling
  or restocking old orders during conversion; recover an interrupted conversion before changing those orders.
  `KNOWN_STOCK_LIMITS=1 node tests/m0/conversion-stock.mjs` includes failing reproductions of both deferred findings
  against the test shop. The normal run covers the fixes and leaves these reproductions off.
- the block "Add to cart with options" shows no delivery time next to the button. Tab, cart and checkout do
- pre-orders are known from YITH Pre-Order. Other plugins can use the filter `linguacart_preorder_date`

**Feed and set of two languages**

- the feed names no shipping costs, taxes or Google product category. The filter `linguacart_feed_item` can add them
- the feed is built by the visit that asks for it. With a very large catalog a service may wait long for the first one
- pre-orders are listed with their date only up to a year ahead, back orders as out of stock
- the offer of two languages is on the page of the book only, not in lists, and takes two languages, not more

**Series and book data**

- a book belongs to one series, and series have no page or address of their own
- no set price or discount for a whole series
- book data names no author, and no format for values that schema.org has no term for

**Not checked**

- the block editor for emails of WooCommerce, the texts YITH Pre-Order writes itself, and emails of WooCommerce
  features that are off by default
- Polylang with subdomains, separate domains or a prefix for the default language, which is not supported
- networks whose sites have subdomains or domains of their own, page cache plugins other than WP Super Cache, object caches other than
  Redis, shops without HPOS
- real payments and real email delivery
- Safari and Firefox. The checks run in Chromium, in phone, tablet and PC sizes
