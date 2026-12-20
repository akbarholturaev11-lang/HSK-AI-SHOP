# First external LakLak sale: isolated browser evidence

Base: Shop main `1002a73a413b4de607b5ac153b026e906135aefb`. The opt-in fixture uses the built Shop, its actual Worker with isolated D1/R2 and a disposable owner credential, and a deliberately nonexistent item path on the LakLak HTTPS host. It seeds an approved educational product/SKU, an owned synthetic square photo, and a saved synthetic finance policy; that is not evidence these exist in production.

The owner uses the existing product detail's LakLak tab to create a draft, record the exact observed listing URL, price, stock and observation time window, save and publish through the mounted owner endpoints. Publishing applies existing review checks and explicitly does not dispatch social work. Changing a recorded fact without a new observation clears its dates rather than reusing evidence. A guest opens the built Home card and sees the exact external purchase link without starting Shop sign-in, checkout, or an order. The browser intercepts the intended external click before any network call. Stale, unknown and unpublished offers cannot produce that CTA. No LakLak request, real data, money, receipt, or production write is involved.

To reproduce, run `npm ci` and `npm run build -w frontend` from the repository root. Supply an existing Playwright module with local Chrome and a disposable directory containing a self-signed loopback `cert.pem` / `key.pem` and an 800×800 synthetic `card.webp`. Bundle the fixture into the same directory as the source so its test helper resolves the migrations, then run it:
```sh
node_modules/.bin/esbuild backend/test/laklak-first-sale.browser.ts --platform=node --format=esm --bundle --packages=external --alias:@hsk-ai-shop/shared=./shared/src/index.ts --outfile=backend/test/.laklak-first-sale.local.mjs
PLAYWRIGHT_MODULE=/absolute/path/to/playwright SHOP_LAKLAK_BROWSER_ASSETS=/absolute/path/to/disposable-assets node backend/test/.laklak-first-sale.local.mjs
rm backend/test/.laklak-first-sale.local.mjs
```

Production release flags and manifests stay unchanged. Only explicitly configured loopback `SHOP_ENV=test` can set `catalog.laklak` true; ordinary local and production bindings still reject it, and no other true flag is accepted. On production the current default suppresses public LakLak cards even if a record has a published status. Do not treat this fixture or the admin status as a live launch.

First real listing inputs: the exact active public LakLak item/variant URL, exact pack/SKU, current payable TJS price and accepted available stock, the time observed and an approved recheck deadline; localized TJ/RU title and description, active educational category and an approved square photo with usage rights. Canonical publish also requires a saved reviewed Shop finance policy. Production channel approval and the actual seller listing/stock remain separate; Shop must not collect checkout data for the external route.
