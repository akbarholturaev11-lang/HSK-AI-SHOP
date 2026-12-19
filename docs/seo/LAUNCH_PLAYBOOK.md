# HSK AI Shop — SEO, GEO & Launch Playbook

Canonical domain: `shop.hskai.app` (parent: `hskai.app`)
Languages: Tajik (`tg`, primary) · Russian (`ru`, secondary) · Currency: `TJS` · Delivery: Tajikistan (`TJ`)
Branch: `feat/shop-seo`

---

## 1. Post-Merge Integration Checklist (After P3 & P4 Land)

Run these steps once `p1/shop-skeleton` and `p4/finance-carriers` merge:

1. **Rebase `feat/shop-seo`** onto the merged base (only `backend/src/index.ts` has a 2-line mount: `seoRoutes` import + `app.route("/", seoRoutes)`).
2. **Mount customer routes in `frontend/src/App.tsx`** (`/`, `/ru`, `/catalog`, `/catalog/:category`, `/hsk/:level`, `/p/:slug`, `/order`, `/support`) and call `useSeoHead(...)` inside each view (`buildHomeSeo`, `buildCategorySeo`, `buildHskLevelSeo`, `buildProductSeo`, `buildPrivateRouteSeo`).
3. **Connect Vite HTML shell to Edge SEO**: pass the built `dist/index.html` into `injectSeoIntoHtml(shellHtml, resolved.head, resolved.noscriptHtml)` inside `backend/src/seo/routes.ts` so crawlers and humans receive the same SSR-enriched `<head>` + JS bundle.
4. **Upgrade `ProductCard` navigation to `<a href="/p/<slug>">`** (replacing `<button onClick>` in `frontend/src/ui/ProductCard.tsx`) so Googlebot and Yandexbot pass internal PageRank from Home, Categories, and HSK 1-6 pages into every product page.
5. **Add `<h1>` & HSK 1-6 entry links on `HomeView.tsx`**: include a compact semantic `<h1>` and quick links to `/hsk/1`..`/hsk/6` (and `/ru/hsk/1`..`/ru/hsk/6`).
6. **Wire `ProductDetailView` Share button**: share the canonical `/p/<slug>` (or `/ru/p/<slug>`) URL so Telegram, WhatsApp, and Instagram DM render the product photo (or `/og-shop.png` `1200x630` fallback) + TJS price.

---

## 2. Search Engine & AI Indexation Setup (Day-1 Launch)

Configure non-secret public verification vars on the production Shop Worker (never commit live production keys into git):

- `SEO_GOOGLE_VERIFY` -> renders `<meta name="google-site-verification" ... />`
- `SEO_YANDEX_VERIFY` -> renders `<meta name="yandex-verification" ... />`
- `SEO_BING_VERIFY` -> renders Bing Webmaster verification meta tag (feeds **Bing** and **ChatGPT Search**)

### Submission Order
1. **Google Search Console**: verify `shop.hskai.app` -> submit `sitemap.xml` -> inspect `/`, `/ru`, `/hsk/1`, `/hsk/3`, `/order`, and 2 published `/p/<slug>` URLs in Rich Results Test (`Product`, `CollectionPage`, `FAQPage`, `HowTo`).
2. **Yandex Webmaster** (high share in Tajikistan): verify `shop.hskai.app` -> set region to **Tajikistan** -> submit `sitemap.xml` -> verify Cyrillic/Tajik rendering.
3. **Bing Webmaster Tools** (powers ChatGPT Search): import from Google Search Console -> submit `sitemap.xml`.
4. **AI / GEO Check**: confirm `/llms.txt` returns `200`, `Content-Type: text/plain; charset=utf-8`, and `CDN-Cache-Control: public, max-age=300, s-maxage=3600, stale-while-revalidate=86400`.
5. **Telegram / Social Share Cache Refresh**: test `/`, `/ru`, `/hsk/1`, and a product link via Telegram `@WebpageBot` to confirm the `1200x630` PNG card (`/og-shop.png`) or product WebP photo renders cleanly.

---

## 3. Edge Verification Checklist

After deploying `shop.hskai.app`:

- `GET /robots.txt` -> `200`, allows `/`, `/catalog`, `/hsk/`, `/p/`, `/order`, `/support`, `/ru`, `/llms.txt`; disallows `/admin`, `/orders`, `/profile`, `/api/`.
- `GET /sitemap.xml` -> `200`, valid XML with `hreflang="tg"`, `hreflang="ru"`, `hreflang="x-default"`, HSK 1-6 URLs, and only `PUBLISHED` + `educational` products (0 drafts, 0 custom items).
- `GET /p/<draft-or-missing>` -> `404`, `X-Robots-Tag: noindex, nofollow, noarchive`, `CDN-Cache-Control: no-store`.
- `GET /p/<published-slug>` -> truthful `Offer.availability` (`InStock` only for verified fresh LakLak stock; `PreOrder` only for eligible China preorder; `OutOfStock` otherwise; zero fabricated `AggregateRating`).

---

## 4. Social SEO Templates (`@hskai.shop` & `@hskaishop`)

### Instagram Bio (`@hskai.shop`)
**TJ:**
> Китоб ва молҳои HSK 1–6 дар Тоҷикистон 🇹🇯
> Дар фурӯш дар LakLak · Пешфармоиш аз Чин (TJS)
> Дӯкони расмии HSK AI 👇
> shop.hskai.app

**RU:**
> Учебники и товары для HSK 1–6 в Таджикистане 🇹🇯
> В наличии на LakLak · Предзаказ из Китая (TJS)
> Официальный магазин HSK AI 👇
> shop.hskai.app/ru

### Telegram Channel Description (`@hskaishop`)
> HSK AI Shop — китобҳои HSK 1–6, дафтарҳои хат ва кортҳои луғат бо нархи шаффоф дар сомонӣ (TJS).
> • Хариди фаврӣ дар LakLak
> • Пешфармоиш ва фармоиши инфиродӣ аз Чин ба Тоҷикистон
> Каталог: shop.hskai.app

### Product Post Template (Minimalist, Zero Hype, Truthful)
**TJ:**
> **[Номи мол — HSK X]**
> Нарх: **[XX] TJS**
> Дастрасӣ: **Дар фурӯш дар LakLak** *(ё: Пешфармоиш аз Чин, ~25–35 рӯз)*
> Расонидан: Тоҷикистон
> Муфассал: shop.hskai.app/p/[slug]

**RU:**
> **[Название товара — HSK X]**
> Цена: **[XX] TJS**
> Доступность: **В наличии на LakLak** *(или: Предзаказ из Китая, ~25–35 дней)*
> Доставка: по Таджикистану
> Подробнее: shop.hskai.app/ru/p/[slug]
