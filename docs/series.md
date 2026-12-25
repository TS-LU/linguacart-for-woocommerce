# Series and book data

## Series

A series groups books that are read in an order. On each book, in the tab **General** of the product data, enter the
name of the series and the **volume number**. A new name creates the series, an existing one is offered while typing.
A book belongs to one series. Series are renamed and deleted under Products > Series, and their names are translated
there, in the CSV export and in the list of missing translations like any other text.

The page of a book in a series then shows, in the language of the page:

- the name of the series
- a link to the next volume
- all volumes in their order, with the current one marked
- with at least two books, a selector for one edition (language and format) and the button **Add the whole series to
  cart**. The language of the page is preselected. It is a plain form and needs no script

One of each volume is added, in the chosen edition. A volume that has no such edition, has more than one that fits, is
sold out, has no price, or cannot be bought for another reason is not added, and the customer reads which one and why.
The other volumes are added. There is no set price and no discount: every volume keeps its own price.

A volume is a product. A simple product belongs to the series like any book, but has no editions to choose from, so
the button names it as not added.

Only published products are listed. A product with the catalog visibility "Hidden" is left out, except on its own page. A shop without series shows nothing new. Filter
`linguacart_series_html` ( `$html`, `$product`, `$volumes` ) replaces the section.

## Book data for search engines

Tick **Book data for search engines** under WooCommerce > Settings > Products > Book editions. It is off as installed,
because some themes and SEO plugins already describe books. Switch it on only if yours does not.

The page of a book then carries a schema.org `Book` as JSON-LD: name, address, series and volume number, and one
`workExample` per edition with language, format, ISBN, price, currency and availability. It is added next to the
product data of WooCommerce, which stays as it is. What is not known is left out: an edition without an ISBN has none,
and a format is named only where schema.org has a term for it (e-book, paperback, hardcover, audiobook, by the slug of
the value). No author is named, because the plugin does not store one.

A product is described as a book if it has an ISBN, or is a variable product with the attribute "Book language". Filter
`linguacart_book_data` ( `$data`, `$product` ) changes the data, an empty array leaves it out.
