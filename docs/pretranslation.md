# Translation drafts by DeepL

Under Products > Translation drafts, DeepL can prepare missing translations. You need your own DeepL account with API
access; its plan sets how many characters you may translate and what that costs.

## Switching it on

As installed nothing is sent anywhere. Enter the API key on the page and save it, or set it in `wp-config.php`:

```php
define( 'LINGUACART_DEEPL_KEY', 'your-key' );
```

A key entered in the admin is stored in the database, is not shown again and can be removed on the page. A key of the
free plan ends in `:fx` and is used with `api-free.deepl.com`, every other key with `api.deepl.com`.

## Drafts and approval

"Create drafts" translates the next missing texts, up to 50 at a time, from the default language of the shop. The page
says beforehand how many characters that is. Drafts wait in a place of their own that the shop never reads. Read each
one, correct it where needed, tick it and save. A draft can also be discarded; it is then made again in a later run.
Up to 200 drafts can wait.

A translation that exists is never replaced. If somebody has entered one in the meantime, or the original has changed,
the draft is discarded.

## What is sent

The original texts and the codes of the two languages: names, descriptions, image, category and attribute texts and
shop texts, also of products that are not published yet. No customer, order or visitor data, and not the address of
the shop; DeepL sees the IP address of your server. Slugs are not translated.
Short codes such as `[gallery]` and placeholders such as `{edition}` are marked so that DeepL leaves them as they are;
the page points out a draft in which they differ.

## Limits

- German drafts address the reader with "du", or with "Sie" if the shop language is a formal German
  (`de_DE_formal`, `de_AT_formal`, or `de_CH`; `de_CH_informal` gets "du").
- DeepL offers many languages, Luxembourgish among them. A language it refuses gets an error message and is left out
  for a day, or until the key is saved again. The other languages go on.
- A text of more than about 60,000 bytes is left to be translated by hand; the page names it.
- Drafts can be wrong. Legal texts such as terms need a check by somebody who knows the language.

Deleting the plugin removes a stored key and waiting drafts.
