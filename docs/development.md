# Development

The checks expect Polylang with the language as a directory in the address and none for the default language, and its
browser language detection off (Languages > Settings > URL modifications). The test shop is set up that way.

## Checks

The test shop is one throwaway container with invented data, reachable on 127.0.0.1 only. Its default WooCommerce
version is 11.4.2 (`WC_VERSION` can override it).

```sh
tests/m0/serve.sh                      # terminal 1; RUNNER can name a wrapper for "docker run"
cd tests/m0 && npm ci && npm run check        # terminal 2
docker stop linguacart-m0
```

`npm run check` runs `plugin-check.mjs` (runtime checks and shop restoration), `check.mjs` (checkout), `routing.mjs` (addresses), `slugs.mjs` (translated slugs), `search.mjs` (search), `themes.mjs` (a theme without WooCommerce support), `devices.mjs` (phone, tablet, PC),
`content.mjs` (translations), `checkout.mjs` (purchases and emails), `gateway-names.mjs` (payment methods of other plugins), `emails.mjs` (every customer email in
every language), `paths.mjs` (the same email whatever sends it), `editions.mjs` (book editions), `editions-buy.mjs` (several
editions in one order, with downloads), `editions-list.mjs` (the list of editions with quantities), `series.mjs` (series, book data), `editions-csp.mjs` (editions under a Content-Security-Policy), `conversion-page.mjs`, `conversion-rights.mjs` and
`conversion-stock.mjs` (stock of old orders, backorders and restore), `conversion-races.mjs` (conversion in the admin), `printed.mjs` (printed and digital editions in one order), `preorders.mjs` (printed
pre-orders and external products), `orders.mjs` (pickup locations, orders entered in the admin), `exchange.mjs` (import and export), `admin-names.mjs` (accessible language names on translation controls), `drafts.mjs` (translation drafts, against a stand-in for DeepL), `hardening.mjs` (texts, saved states and files
that come in another way), `cached-texts.mjs` (object cache, mini cart, shipping names) and `cache.mjs` (page cache), `report.mjs` (sales report and language wishes).
They share one shop, so run them one after the other.
`content.mjs`, `checkout.mjs` and `editions.mjs` change the shop, so run them once per fresh shop. `SHOTS=/some/directory` makes `devices.mjs` keep screenshots.

`SHOP=name PORT=8411` before `tests/m0/serve.sh` and the checks runs a second shop next to the first.
`OBJECT_CACHE=1` before `serve.sh` gives the shop a persistent object cache, for any of the checks.

`CHROMIUM=/path/to/chrome` uses an installed browser instead of the one Playwright downloads.

With the test shop running, `scripts/plugin-check.sh` runs WordPress Plugin Check 2.2.0, including runtime checks,
on the shipped files. It temporarily installs and activates the release copy in `wp-content/plugins`, loads
`plugin-check/cli.php` with `--require`, and temporarily removes an existing object cache drop-in so runtime checks
can start. It snapshots and restores the test database, `wp-content` (including symlinks),
`.htaccess` and the test mail/debug logs, including after a failed check. Run it only on the throwaway test shop,
with no other checks running at the same time.
CSV errors and PHP diagnostics from the plugin directory fail the check; diagnostics from other paths are printed without failing it.
`plugin-check.mjs` checks a clean run, a deliberate runtime error and a broken invocation, including restoration.
`scripts/build-zip.sh` builds the installable ZIP and its checksum in `build/`. The same commit gives the same ZIP.

`WITHOUT_PLUGIN=1 tests/m0/serve.sh` starts the shop without the plugin. `scripts/check-lifecycle.sh` then checks the
ZIP in it: update from an earlier state, deactivation, deletion with and without its data, first installation. At the end
it turns the shop into a network of three sites and checks the ZIP there (`network.mjs`).

Each CI run keeps the ZIP with its checksum for 30 days under "Artifacts". Only install or pass on the one from a
run on `main`: a run on a pull request builds a preliminary merge, whose ZIP has another checksum. Check it with
`sha256sum -c linguacart-for-woocommerce.zip.sha256` and install it under Plugins > Add New > Upload Plugin.

CI (`.github/workflows/ci.yml`) runs the same steps on a runner of GitHub.

## Working on it

One change per branch and pull request, with code, tests, docs and CHANGELOG.
Plugin Check must pass without errors. Nothing specific to a single shop goes into the plugin.

Pictures for the plugin directory are in `.wordpress-org/`. They belong into the `assets` folder of its Subversion
repository, not into the ZIP. `tests/m0/screenshots.mjs` makes them in a fresh test shop.
