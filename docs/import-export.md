# Import and export of translations

**Products > Translations** lists the texts that lack a translation, with a link to where they are edited, and
exports and imports all translations as one CSV file.

## The file

One row per text, one column per language:

| Column | Meaning |
| --- | --- |
| `type` | `product`, `variation` (an edition), `image`, `term` (category, tag, brand, value of an attribute), `attribute` (its name), `shop` (WooCommerce > Shop texts) |
| `id`, `field` | which text it is |
| `reference` | the same in words, for example the slug of the product. An import compares it |
| `original` | the text in the default language, for the translator |
| `text_en`, `text_fr`, … | the translation, empty where there is none |
| `end` | the word "end" in each row. Keep it, an import finds damaged rows by it |

Choose the semicolon for Excel in German, French or Italian. Save the file as "CSV UTF-8". An import finds out by
itself whether commas, semicolons or tabs are used.

All cells are in quotes. An apostrophe is put before `=`, `+`, `-` and `@` at the beginning of a text, a line or
after a comma, semicolon or tab, so that no spreadsheet runs a part of it as a formula. An import takes these
apostrophes off again. The columns of LinguaCart in the product CSV of WooCommerce are treated the same way.

The field `slug` is the translated slug of a product or term, see [addresses.md](addresses.md#translated-slugs). It is
optional and not listed as missing. An import cleans it and adds a number where another one has it.

Images are in it if a product, an edition, a category or a brand uses them, others once they have a translation.

Not in the file: the terms and privacy page per language, which are pages and no texts.

## Importing

- A file is only checked at first. Tick "Save the translations" to save them.
- Only the language columns are read. Originals, prices and settings are never changed.
- An empty cell leaves the translation as it is. To remove a translation, empty its field in the admin.
- A translation in the file replaces the one in the shop, also if that is newer.
- Texts are cleaned the way the edit screens do it: names lose all markup, descriptions keep the HTML that posts accept.
- A row is refused and named if its product or text does not exist, or if `reference` does not fit. The file has
  to come from this shop or from a copy of it with the same IDs.
- A note tells where the original has changed since the export.
- A text that is in the file more than once is named, and none of its rows is used.
- A file in an old encoding, without the columns above or with damage changes nothing at all. Damage is a missing
  quotation mark, cells that have moved, or an end that is cut off. The message names the row.

It needs the right to manage WooCommerce, and for each text the right to edit its product, image or term.

## On the command line

```sh
wp linguacart translations export translations.csv                  # --missing, --separator=semicolon
wp linguacart translations import translations.csv                  # shows what would change
wp linguacart translations import translations.csv --apply
```

Use it for large shops: the page in the admin has to finish within the time and upload limits of the server.

## The product CSV of WooCommerce

To move products to another shop, use WooCommerce's own export with "Export custom meta" ticked. It then has a
column "Meta: _linguacart_…" for each translation of a product or an edition, for delivery time, manufacturer,
responsible person and safety information, and for "same price as the edition in the default language". The import
of WooCommerce brings them back.

It leaves out texts of images, categories, tags, brands and attributes, and shop texts.
