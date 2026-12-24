# Addresses

Each language has its own address, so the language never depends on a cookie or on the browser, and a
page cache can store every address on its own.

| Page | Default language | Other language |
| --- | --- | --- |
| Product | `/produkt/book/` | `/en/produkt/book/` |
| Shop | `/shop/` | `/en/shop/` |
| Category, tag, brand, attribute archive | `/kategorie/novels/` | `/en/kategorie/novels/` |

Slugs are the same in every language. The default language has no prefix.

## What follows the language

- links to products, product lists and the shop page, breadcrumbs included
- the language switcher of Polylang, which leads to the same page in the other language
- `hreflang`, printed by Polylang with its W3C language codes
- the canonical address: WordPress prints it for products, the plugin for the shop and product archives,
  including following pages. It prints none while Yoast SEO, Rank Math or All in One SEO is active.
  The filter `linguacart_archive_canonical_url` changes or removes it.
- the WordPress sitemap: the addresses of the other languages are in `wp-sitemap-linguacart-*`, for the
  types WordPress itself lists

hreflang and the sitemap name translated pages only, see below.

## Untranslated pages and search engines

A product has an address in every language, translated or not. Customers can use all of them, and the language switcher
leads to them. For search engines an untranslated one is the same text under a second address. So it

- is marked `noindex, follow`, in the page and in the header `X-Robots-Tag`
- announces no other language, and no page announces it by `hreflang`
- is not in the sitemap of the language

The default language and translated pages stay open. The canonical address of each page stays its own.

The main text decides whether something is translated:

| | Decides | Where the original has none | Else |
| --- | --- | --- | --- |
| Product | long description | short description | title |
| Category, tag, brand, attribute archive | description | | name |

A translated title alone is not enough while the description is still in the default language. A title that is the
same in all languages can stay empty. For a product without any text enter the title, even if it is the same.
**Products > Translations** lists what is missing.

The product list of the shop is not touched: its texts come from WooCommerce and the translated shop page.

To let search engines list untranslated pages too, tick **Untranslated pages** under WooCommerce > Settings >
Products > Book editions.

**SEO plugins:** Yoast SEO, Rank Math and All in One SEO print the robots tag themselves and get the same value. Their
own sitemaps list the addresses of the default language only, so translated addresses are found by `hreflang` and links.
Other SEO plugins are not checked, the header works with all of them.

A page cache may keep a page as it was before its translation. Empty it after translating many books at once.

## The shop page

Translate the shop page in Polylang as you do cart and checkout. Only its title is used: it heads the
product list. The address of a translated shop page redirects to `/en/shop/`, and menu entries that
point to it lead there.

Where the shop page is the front page, each language has its product list at its own front page
(`/`, `/en/`), without a redirect.

## Themes without WooCommerce support

A classic theme that does not declare WooCommerce support gets no product archive from WooCommerce. The
shop is then the shop page itself: each language keeps the address of its translated page
(`/en/shop-en/`), and WooCommerce lists the products there. Product, category, tag and search pages work
as with other themes.

## Search and reviews

The classic product search of WooCommerce searches in the language of the page, and a review leads back
to the product page it was written on. Both use the address of the page, not a cookie.

## Without Polylang

Switching Polylang off rebuilds the address rules, so the language addresses end at once.

## Page cache

Checked with WP Super Cache 3.1.7 in simple mode: every language comes from the cache in its own
language, and cart pages are not cached. Other cache plugins are not checked. A cache must not treat
`/` and `/en/` as the same page, and Polylang's browser language detection has to be off.

## Brands

WooCommerce translates the address base of brands (`/brand/`, `/Marke/`) by the language of each request. LinguaCart
keeps the one of the default language for all languages, in the option `linguacart_brand_base`. A base set under
Settings > Permalinks wins.

## Not yet

- translated slugs
- search finds original texts only

All limits: [later.md](later.md).
