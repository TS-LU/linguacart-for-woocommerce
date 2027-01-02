# Translation drafts

Products > Translation drafts holds both [CSV imports as drafts](import-export.md#importing-as-drafts) and drafts
prepared by DeepL. The page and CSV approval work without a DeepL key. Only "Create drafts" needs your own DeepL
account with API access; its plan sets how many characters you may translate and what that costs. The free plan for
new customers is called Developer.

## Switching it on

As installed nothing is sent anywhere. Enter the API key on the page and save it, or set it in `wp-config.php`:

```php
define( 'LINGUACART_DEEPL_KEY', 'your-key' );
```

A key entered in the admin is stored in the database, is not shown again and can be removed on the page. A
key ending in `:fx` is used with `api-free.deepl.com`, every other key with `api.deepl.com`.

## Drafts and approval

"Create drafts" translates the next missing texts, up to 50 at a time, from the default language of the shop. The page
says beforehand how many characters that is. Drafts wait in a place of their own that the shop never reads. Read each
one, correct it where needed, tick it and save. A draft can also be discarded; it is then made again in a later run.
Up to 200 drafts can wait, shared by CSV and DeepL. Review is paged, with at most 20 texts per form and fewer for long
texts or a smaller server field limit. Only the ticked texts on the current page are saved or discarded.
CSV imports also refuse additions that would put the waiting texts over 1 MiB. Review a batch and import again;
the report names every refused text on the command line, and counts all results in the admin.

A translation that exists is never replaced. If somebody has entered one in the meantime, or the original has changed,
the draft is discarded.

A draft whose short codes, placeholders or printf marks differ from the original cannot be approved. The edited
draft stays waiting with an explanation, while other valid ticked drafts in the same save are approved. Correct the
marks and try again. Cleaning and the right to edit each text are checked again at approval.

Registered shortcodes must remain unchanged, with or without attributes (including unnamed attributes such as
`[flag en]` when `flag` is registered). Unregistered tags are protected only when they have a matching closing tag
in the same text, an explicit `name=value` attribute or a self-closing `/]`. Other bracketed text, such as `[Neu]`,
`[Neu!]`, `[Band 1]`, `[siehe oben]` or `[See above]`, is prose and may be translated and approved.

## What is sent

The original texts and the codes of the two languages: names, descriptions, image, category and attribute texts and
shop texts, including delivery time and safety information, also of products that are not published yet.
Manufacturer contact and responsible person on products, editions and in shop texts are excluded from DeepL because
they can contain people's names and addresses. They remain translatable by hand and by CSV, including as drafts.
No customer, order or visitor data, and not the address of
the shop; DeepL sees the IP address of your server. Slugs are not translated.
Short codes such as `[gallery]` and placeholders such as `{edition}` are marked so that DeepL leaves them as they are;
the page refuses approval of a draft in which they differ.

## Limits

- German drafts address the reader with "du", or with "Sie" if the shop language is a formal German
  (`de_DE_formal`, `de_AT_formal`, or `de_CH`; `de_CH_informal` gets "du").
- DeepL offers many languages, Luxembourgish among them. A language it refuses gets an error message and is left out
  for a day, or until the key is saved again. The other languages go on.
- A text of more than about 60,000 bytes is left to be translated by hand; the page names it.
- Drafts can be wrong. Legal texts such as terms need a check by somebody who knows the language.

Deleting the plugin removes a stored key and waiting drafts.
