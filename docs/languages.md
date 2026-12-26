# Sales by language and wished languages

## Report

WooCommerce > Book languages, for users who may view WooCommerce reports. Choose the days, the last 30 are preset.

- **By book language** and **By edition**: books sold and net sales. The language of a line is what the order says was
  bought, so it stays when an edition is changed later.
- **By language of the shop**, where there are several: all orders by the language the customer bought in, with totals
  including tax and shipping. Orders from before the plugin show as "Not recorded".

Counted are orders in a paid status, by the day they were placed. Refunds are taken off. A refund that names order lines
is taken off those lines. A refund of an amount alone belongs to no book or language, so it is taken off all parts of its
order in proportion, tax and shipping included: an order refunded by a fifth counts each line with four fifths. The number
of books sold stays. Amounts in several currencies
stay apart.

## Wishes

Off as installed, switched on under WooCommerce > Settings > Products > Book editions. The page of a book with editions
then shows "Your language is missing?" below the form that adds to the cart, with the values of the book language attribute the book has
no edition in. Several can be ticked and sent at once. To offer a language that no book has yet, add it as a value under Products > Attributes.

Stored is one number per book and language, as an option `linguacart_wish_<book>_<value>`. Nothing about the customer:
no name, address, IP address or cookie. The price of that is that nobody can be told apart:

- one person can wish more than once
- each ticked language is one wish
- a shop counts at most 100 wishes an hour of the clock, filter `linguacart_wishes_per_hour`
- a hidden field and the browser header `Sec-Fetch-Site` keep out simple programs and other websites

WooCommerce > Book languages > Wished languages lists the numbers, says whether the book has the language by now, and
can delete a line. Deleting a book for good removes its wishes.

The form needs no script and works with cached pages. The filter `linguacart_wish_languages` changes the offered values.
It comes with WooCommerce's add to cart form of a book, or with the block "Add to cart with options"; a page builder that draws
its own buying area shows no form.
