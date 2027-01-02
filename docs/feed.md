# Product feed

One feed per language, in the XML format of Google Merchant Center (RSS 2.0 with the `g:` fields), which other
services read too. Off unless switched on: WooCommerce > Settings > Products > Book editions, **Publish a product
feed per language**. The settings show the addresses, such as `https://example.com/?linguacart_feed=de`. Enter each
as a data source of its language at the service that should read it. LinguaCart sends nothing by itself.

**What is listed.** Every published edition or simple product that has a price. Hidden and password-protected
products are left out. E-books, other downloads and virtual products are listed only if **Downloads in the feed**
is ticked, which it is not from the start: Google [does not allow e-books and digital books in Shopping
ads](https://support.google.com/merchants/answer/6150006) (audiobooks excepted), only in free listings. Titles, descriptions and addresses are those of the language of the feed, where they are translated.

| Field | Value |
| --- | --- |
| `id` | SKU of the edition if it has its own and it is at most 50 characters, else `wc-` and the ID |
| `item_group_id` | `wc-` and the ID of the book, for editions |
| `price`, `sale_price` | as the shop shows them to a visitor who is not signed in |
| `availability` | `in_stock`, `preorder` with its date, or `out_of_stock` |
| `gtin` | the ISBN, ISBN-10 written as ISBN-13 |

Without an ISBN the field is left out. `identifier_exists` = `no` is sent only for a product or edition ticked as
having no ISBN or other number at all (beside the ISBN field of a simple product, or in the box of the edition), as
Google [allows it only where no number was ever given](https://support.google.com/merchants/answer/6324478). A
number that is only missing in the shop should be entered.

`out_of_stock` also stands for what cannot be bought at the moment, for back orders, which would need a date, and
for pre-orders that have no date or are more than a year away, which Google does not accept.

A feed is built when it is asked for and then kept for an hour (filter `linguacart_feed_max_age`, in seconds).
Products are read 100 at a time, so memory does not grow with the catalog. While the first build runs, other requests
get "try again later". The files are in `uploads/linguacart-feed/`. A shop in WooCommerce's "coming soon" mode has
no feed: switching to Coming soon deletes the completed and unfinished files as well as disabling the endpoint.
Deactivation deletes them too, on every site if deactivated network-wide. Old direct upload addresses then stop
serving feeds. When Coming soon ends or the plugin is activated again, enabled feeds are built on the next request;
there is no scheduled rebuild. The filter `linguacart_feed_item` changes the fields of one item or leaves it out, for example to add
shipping costs or a `google_product_category`.

Whether a service accepts your goods is its decision, and Google has rules of its own for books and digital goods.
Check the diagnostics of the service after the first import. Shipping costs and taxes are usually set up there.
