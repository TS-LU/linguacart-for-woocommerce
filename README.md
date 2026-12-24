# LinguaCart for WooCommerce

One product, translated storefront, several book editions. Works with Polylang.

State: 0.1.0, not released. Everything planned for the first release is in. Addresses: [docs/addresses.md](docs/addresses.md),
translated content: [docs/content.md](docs/content.md),
cart, checkout and emails: [docs/checkout.md](docs/checkout.md),
book editions: [docs/editions.md](docs/editions.md), printed ones: [docs/printed.md](docs/printed.md),
import and export: [docs/import-export.md](docs/import-export.md), known limits: [docs/later.md](docs/later.md),
results of the first spike: [docs/M0.md](docs/M0.md), changes: [CHANGELOG.md](CHANGELOG.md).

Polylang setup the spike expects: language as a directory in the address, default language without one.
For no language cookie, add `define( 'PLL_COOKIE', false );` to `wp-config.php`.
Turn Polylang's browser language detection off (Languages > Settings > URL modifications). With it on, `/`
redirects by browser language, which a page cache does not expect. The checks run with it off.

## Checks

The test shop is one throwaway container with invented data, reachable on 127.0.0.1 only.

```sh
tests/m0/serve.sh                      # terminal 1; RUNNER can name a wrapper for "docker run"
cd tests/m0 && npm ci && npm run check        # terminal 2
docker stop linguacart-m0
```

`npm run check` runs `check.mjs` (checkout), `routing.mjs` (addresses), `themes.mjs` (a theme without WooCommerce support), `devices.mjs` (phone, tablet, PC),
`content.mjs` (translations), `checkout.mjs` (purchases and emails), `emails.mjs` (every customer email in
every language), `paths.mjs` (the same email whatever sends it), `editions.mjs` (book editions), `editions-buy.mjs` (several
editions in one order, with downloads), `printed.mjs` (printed and digital editions in one order), `preorders.mjs` (printed
pre-orders and external products), `exchange.mjs` (import and export), `hardening.mjs` (texts, saved states and files
that come in another way), `cached-texts.mjs` (object cache, mini cart, shipping names) and `cache.mjs` (page cache).
They share one shop, so run them one after the other.
`content.mjs`, `checkout.mjs` and `editions.mjs` change the shop, so run them once per fresh shop. `SHOTS=/some/directory` makes `devices.mjs` keep screenshots.

`SHOP=name PORT=8411` before `tests/m0/serve.sh` and the checks runs a second shop next to the first.
`OBJECT_CACHE=1` before `serve.sh` gives the shop a persistent object cache, for any of the checks.

`CHROMIUM=/path/to/chrome` uses an installed browser instead of the one Playwright downloads.

With the test shop running, `scripts/plugin-check.sh` runs WordPress Plugin Check on the shipped files.
`scripts/build-zip.sh` builds the installable ZIP and its checksum in `build/`. The same commit gives the same ZIP.

`WITHOUT_PLUGIN=1 tests/m0/serve.sh` starts the shop without the plugin. `scripts/check-lifecycle.sh` then checks the
ZIP in it: update from an earlier state, deactivation, deletion with and without its data, first installation.

Each CI run keeps the ZIP with its checksum for 30 days under "Artifacts". Only install or pass on the one from a
run on `main`: a run on a pull request builds a preliminary merge, whose ZIP has another checksum. Check it with
`sha256sum -c linguacart-for-woocommerce.zip.sha256` and install it under Plugins > Add New > Upload Plugin.

CI (`.github/workflows/ci.yml`) runs the same steps on a runner of GitHub.

### Coming from an earlier test version

Test versions before the rename are in the folder `linguacart`. For WordPress that is another plugin, and both active
at once end in a fatal error. The data are the same for both, nothing has to be converted.

1. Back up the database.
2. In WooCommerce > Settings > Products > Book editions, make sure that **Delete data** is not ticked, and save.
   Otherwise step 5 deletes all translations and settings, also those the new version uses.
3. Deactivate the old version. Translations, editions and settings stay. Until step 4 the shop shows its default
   language only, and a book whose conversion is not complete could be sold: finish or restore it before.
4. Install the new ZIP and activate it.
5. Check the shop, then delete the old version under Plugins.

## Working on it

One package per branch and pull request, with code, tests, docs and CHANGELOG. No stacked branches.
Plugin Check must pass without errors. Nothing specific to a single shop goes into the plugin.

Pictures for the plugin directory are in `.wordpress-org/`. They belong into the `assets` folder of its Subversion
repository, not into the ZIP. `tests/m0/screenshots.mjs` makes them in a fresh test shop.

Report security problems as described in [SECURITY.md](SECURITY.md).
