// Step 4.6. A02.1 product list and A02.2 independent channel offer editor.
// Preserves pending supplier sources and open jobs; sends expected_revision
// and Idempotency-Key on every offer save so stale edits surface a conflict.
import { useEffect, useState } from "react";
import type {
  AdminOffer,
  AdminProductDetail,
  AvailabilityState,
  CatalogStatus,
  EditOfferRequest,
} from "@hsk-ai-shop/shared";
import { z } from "zod";
import { adminProductSummarySchema, adminProductDetailSchema } from "@hsk-ai-shop/shared";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { Button } from "../../ui/Button";
import { ApiError } from "../access/api";
import type { Lang } from "../access/copy";
import type { ProductsClient } from "./api";
import { PRODUCTS_COPY, type ProductsCopy } from "./copy";

export interface OfferEditorProps {
  offer: AdminOffer;
  copy: ProductsCopy;
  onSave: (offerId: string, body: EditOfferRequest) => Promise<void>;
  busy: boolean;
  notice: "saved" | "conflict" | "error" | null;
}

export function OfferEditorCard({ offer, copy, onSave, busy, notice }: OfferEditorProps) {
  const [status, setStatus] = useState<CatalogStatus>(offer.status);
  const [price, setPrice] = useState<string>(offer.price_tjs_minor === null ? "" : String(offer.price_tjs_minor));
  const [availability, setAvailability] = useState<AvailabilityState>(offer.availability_state);
  const [qty, setQty] = useState<string>(offer.available_qty === null ? "" : String(offer.available_qty));
  const [etaMin, setEtaMin] = useState<string>(offer.eta_min_days === null ? "" : String(offer.eta_min_days));
  const [etaMax, setEtaMax] = useState<string>(offer.eta_max_days === null ? "" : String(offer.eta_max_days));
  const [dest, setDest] = useState<string>(offer.destination_ref ?? "");

  useEffect(() => {
    setStatus(offer.status);
    setPrice(offer.price_tjs_minor === null ? "" : String(offer.price_tjs_minor));
    setAvailability(offer.availability_state);
    setQty(offer.available_qty === null ? "" : String(offer.available_qty));
    setEtaMin(offer.eta_min_days === null ? "" : String(offer.eta_min_days));
    setEtaMax(offer.eta_max_days === null ? "" : String(offer.eta_max_days));
    setDest(offer.destination_ref ?? "");
  }, [offer]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPrice = price.trim() === "" ? null : Number(price.trim());
    const parsedQty = availability === "unknown" || qty.trim() === "" ? null : Number(qty.trim());
    const body: EditOfferRequest = {
      expected_revision: offer.revision,
      status,
      price_tjs_minor: parsedPrice,
      availability_state: availability,
      available_qty: parsedQty,
      ...(offer.channel === "china"
        ? {
            eta_min_days: etaMin.trim() === "" ? null : Number(etaMin.trim()),
            eta_max_days: etaMax.trim() === "" ? null : Number(etaMax.trim()),
          }
        : {
            destination_ref: dest.trim() === "" ? null : dest.trim(),
          }),
    };
    void onSave(offer.id, body);
  };

  return (
    <form
      onSubmit={submit}
      data-testid={`offer-editor-${offer.channel}`}
      className="rounded-lg border border-divider bg-card-surface p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold text-ink">
          {offer.channel === "laklak" ? copy.channelLaklak : copy.channelChina}
        </h4>
        <span className="text-xs text-muted">rev {offer.revision}</span>
      </div>

      {offer.channel === "laklak" && <p className="text-xs text-muted">{copy.laklakReadOnlyNote}</p>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-muted">{copy.status}</span>
          <select
            className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
            value={status}
            onChange={(e) => setStatus(e.target.value as CatalogStatus)}
          >
            <option value="DRAFT">DRAFT</option>
            <option value="PUBLISHED">PUBLISHED</option>
            <option value="UNPUBLISHED">UNPUBLISHED</option>
          </select>
        </label>

        <label className="block text-sm">
          <span className="text-muted">{copy.priceMinor}</span>
          <input
            type="number"
            min={1}
            className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
        </label>

        <label className="block text-sm">
          <span className="text-muted">{copy.availability}</span>
          <select
            className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
            value={availability}
            onChange={(e) => setAvailability(e.target.value as AvailabilityState)}
          >
            <option value="unknown">unknown</option>
            <option value="in_stock">in_stock</option>
            <option value="out_of_stock">out_of_stock</option>
          </select>
        </label>

        {availability !== "unknown" && (
          <label className="block text-sm">
            <span className="text-muted">{copy.availableQty}</span>
            <input
              type="number"
              min={0}
              className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </label>
        )}

        {offer.channel === "china" ? (
          <>
            <label className="block text-sm">
              <span className="text-muted">{copy.etaMin}</span>
              <input
                type="number"
                min={0}
                max={365}
                className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
                value={etaMin}
                onChange={(e) => setEtaMin(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="text-muted">{copy.etaMax}</span>
              <input
                type="number"
                min={0}
                max={365}
                className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
                value={etaMax}
                onChange={(e) => setEtaMax(e.target.value)}
              />
            </label>
          </>
        ) : (
          <label className="block text-sm sm:col-span-2">
            <span className="text-muted">{copy.destinationUrl}</span>
            <input
              type="url"
              className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
              value={dest}
              onChange={(e) => setDest(e.target.value)}
            />
          </label>
        )}
      </div>

      {notice === "saved" && <p className="text-sm text-ink">{copy.saved}</p>}
      {notice === "conflict" && (
        <p role="alert" className="text-sm text-cinnabar-dark">
          {copy.conflict}
        </p>
      )}
      {notice === "error" && (
        <p role="alert" className="text-sm text-cinnabar-dark">
          {copy.error}
        </p>
      )}

      <Button type="submit" variant="primary" pending={busy}>
        {busy ? copy.saving : copy.saveOffer}
      </Button>
    </form>
  );
}

export interface ProductDetailViewProps {
  product: AdminProductDetail;
  lang: Lang;
  busyOffer: string | null;
  notices: Record<string, "saved" | "conflict" | "error">;
  onBack: () => void;
  onReload: () => void;
  onSaveOffer: (offerId: string, body: EditOfferRequest) => Promise<void>;
}

export function ProductDetailView({
  product,
  lang,
  busyOffer,
  notices,
  onBack,
  onReload,
  onSaveOffer,
}: ProductDetailViewProps) {
  const copy = PRODUCTS_COPY[lang];
  return (
    <section className="space-y-6" data-testid="admin-product-detail">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Button variant="secondary" onClick={onBack}>
            {copy.backToList}
          </Button>
          <h2 className="mt-2 text-xl font-semibold text-ink">
            {lang === "tj" ? product.title_tj : product.title_ru}
          </h2>
        </div>
        <Button variant="secondary" onClick={onReload}>
          {copy.reload}
        </Button>
      </div>

      {product.pending_jobs.length > 0 && (
        <div className="rounded-lg border border-divider bg-card-surface p-4" data-testid="pending-jobs">
          <h3 className="text-sm font-semibold text-ink">{copy.pendingJobsHeading}</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {product.pending_jobs.map((j) => (
              <li key={j.id}>
                {j.kind} · {j.state}
                {j.blocker_code ? ` (${j.blocker_code})` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {product.skus.map((sku) => (
        <div key={sku.id} className="space-y-4 rounded-lg border border-divider p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold text-ink">{sku.variant_key}</h3>
            <span className="text-xs text-muted">{sku.status}</span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {sku.offers.map((offer) => (
              <OfferEditorCard
                key={offer.id}
                offer={offer}
                copy={copy}
                busy={busyOffer === offer.id}
                notice={notices[offer.id] ?? null}
                onSave={onSaveOffer}
              />
            ))}
          </div>

          {sku.sources.length > 0 && (
            <div className="border-t border-divider pt-3" data-testid={`sku-sources-${sku.id}`}>
              <h4 className="text-sm font-semibold text-ink">{copy.sourcesHeading}</h4>
              <ul className="mt-2 space-y-1 text-xs text-muted">
                {sku.sources.map((src) => (
                  <li key={src.id}>
                    {`${src.provider}:${src.listing_ref} · ${src.usable ? copy.verified : copy.unverified}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

const listSchema = z.object({ products: z.array(adminProductSummarySchema) });
const detailSchema = z.object({ product: adminProductDetailSchema });
const labels = {
  tj: { crumb: "Мағоза / Феҳристи маҳсулот", title: "Маҳсулот", add: "+ Маҳсулоти нав", all: "Ҳама", search: "Ҷустуҷӯи ном ё SKU", status: "Ҳолат", source: "Манбаъ", stock: "Захира", jobs: "Вазифаҳо", media: "Медиа", heading: "Феҳристи мол", categories: "Категория", anyCategory: "Ҳамаи категорияҳо", price: "Нарх", availability: "Мавҷудият", action: "Амал", view: "Кушодан", held: "Дар тафсилоти SKU", stale: "Санҷиш лозим", noMatch: "Маҳсулот ёфт нашуд.", drafts: "Лоиҳа", published: "Нашршуда", unpublished: "Нашр нашудааст" },
  ru: { crumb: "Магазин / Каталог", title: "Товары", add: "+ Новый товар", all: "Все", search: "Поиск названия или SKU", status: "Статус", source: "Источник", stock: "Остатки", jobs: "Задачи", media: "Медиа", heading: "Каталог товаров", categories: "Категория", anyCategory: "Все категории", price: "Цена", availability: "Наличие", action: "Действие", view: "Открыть", held: "В деталях SKU", stale: "Требуется проверка", noMatch: "Товар не найден.", drafts: "Черновик", published: "Опубликовано", unpublished: "Снято с публикации" },
} as const;

function ProductNav({ go, path, name, className }: { go?: ((path: string) => void) | undefined; path: string; name: string; className: string }) {
  return <a className={className} href={path} onClick={(e) => {
    if (!go || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault(); go(path);
  }}>{name}</a>;
}

function ProductReview({ id, client, lang, back }: { id: string; client: ProductsClient; lang: Lang; back: () => void }) {
  const copy = PRODUCTS_COPY[lang];
  const initial = useOwnerRead(`/api/v1/owner/products/${encodeURIComponent(id)}`, detailSchema, 12_000);
  const [edited, setEdited] = useState<Record<string, AdminOffer>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notices, setNotices] = useState<Record<string, "saved" | "conflict" | "error">>({});
  const reload = () => { setEdited({}); initial.retry(); };
  const save = async (offerId: string, body: EditOfferRequest) => {
    if (busy !== null) return;
    setBusy(offerId);
    try {
      const updated = await client.editOffer(offerId, body, client.newKey());
      setEdited((prev) => ({ ...prev, [offerId]: updated }));
      setNotices((prev) => ({ ...prev, [offerId]: "saved" }));
    } catch (e) {
      const conflict = e instanceof ApiError && e.code === "revision_conflict";
      setNotices((prev) => ({ ...prev, [offerId]: conflict ? "conflict" : "error" }));
      if (conflict) reload();
    } finally { setBusy(null); }
  };
  if (initial.status !== "ready") return <section className="rounded-2xl bg-paper-raised p-4">
    <Button variant="secondary" onClick={back}>{copy.backToList}</Button>
    <OwnerReadMessage lang={lang} state={initial} rows={4} />
  </section>;
  const product = initial.data.product;
  return <ProductDetailView product={{ ...product, skus: product.skus.map((sku) => ({ ...sku,
    offers: sku.offers.map((offer) => edited[offer.id] ?? offer),
  })) }} lang={lang} busyOffer={busy} notices={notices} onBack={back} onReload={reload} onSaveOffer={save} />;
}

export interface ProductsViewProps { client: ProductsClient; lang: Lang; navigate?: ((path: string) => void) | undefined }
export function ProductsView({ client, lang, navigate }: ProductsViewProps) {
  const t = labels[lang];
  const copy = PRODUCTS_COPY[lang];
  const state = useOwnerRead("/api/v1/owner/products", listSchema, 12_000);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const products = state.status === "ready" ? state.data.products : [];
  const categories = [...new Set(products.flatMap((p) => p.categories))].sort();
  const term = query.trim().toLowerCase();
  const shown = products.filter((p) => (!category || p.categories.includes(category)) &&
    (!status || status === p.status) && (!term ||
    [p.title_ru, p.title_tj, ...(p.variant_keys ?? [])].some((value) => value.toLowerCase().includes(term))));
  if (selected !== null) return <ProductReview key={selected} id={selected} client={client} lang={lang} back={() => setSelected(null)} />;
  const chip = "inline-flex min-h-10 min-w-[99px] items-center justify-center rounded-[10px] bg-paper-raised px-3 text-sm font-medium text-ink";
  return <section data-testid="admin-product-list">
    <p className="min-h-5 text-sm leading-5 text-ink-secondary">{t.crumb}</p>
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      <ProductNav go={navigate} path="/admin/intake" name={t.add} className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]" />
    </header>
    <div className="mt-[32px] flex flex-wrap items-center gap-2.5">
      <button type="button" className={`${chip} ${!term && !category && !status ? "!bg-ink !text-paper-raised" : ""}`} onClick={() => { setQuery(""); setCategory(""); setStatus(""); }}>{t.all}</button>
      <input type="search" aria-label={t.search} placeholder={t.search} value={query} onChange={(e) => setQuery(e.target.value)}
        className="min-h-10 min-w-0 grow rounded-[10px] bg-paper-raised px-3 text-base sm:w-[189px] sm:grow-0 sm:text-sm" />
      <select aria-label={t.status} value={status} onChange={(e) => setStatus(e.target.value)} className={chip}>
        <option value="">{t.status}</option><option value="DRAFT">{t.drafts}</option><option value="PUBLISHED">{t.published}</option><option value="UNPUBLISHED">{t.unpublished}</option>
      </select>
      <span aria-disabled="true" title={t.held} className={`${chip} text-ink-secondary`}>{t.source} · —</span>
      <ProductNav go={navigate} path="/admin/marketplace" name={t.stock} className={chip} />
      <ProductNav go={navigate} path="/admin/catalog-jobs" name={t.jobs} className={chip} />
    </div>
    <section data-testid="admin-product-list-panel" aria-busy={state.status === "loading" || undefined} className="mt-[26px] min-w-0 rounded-2xl bg-paper-raised px-4 pb-5 pt-5 lg:min-h-[664px]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2">
        <h2 className="text-[19px] font-bold leading-[27px]">{t.heading}</h2>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3">
          <select aria-label={t.categories} value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-9 max-w-full rounded-lg bg-paper-raised px-2 text-sm lg:-my-2 lg:min-h-8">
            <option value="">{t.anyCategory}</option>{categories.map((item) => <option value={item} key={item}>{item}</option>)}
          </select>
          <ProductNav go={navigate} path="/admin/media" name={t.media} className="inline-flex min-h-9 items-center text-sm font-medium text-cinnabar-dark lg:-my-2 lg:min-h-8" />
        </div>
      </div>
      <div role="region" aria-label={t.heading} tabIndex={0} className="mt-[15px] overflow-x-auto">
        <table className="w-full min-w-[670px] table-fixed text-left">
          <thead><tr>{[t.title, `SKU / ${t.source}`, t.price, t.availability, t.action].map((label, index) => <th key={label} scope="col"
            style={{ width: ["28%", "20.5%", "17.5%", "17.5%", "16.5%"][index] }}
            className="h-[42px] bg-card-surface px-2.5 text-[13px] font-semibold first:rounded-l-lg last:rounded-r-lg">{label}</th>)}</tr></thead>
          <tbody>{shown.map((p) => <tr key={p.id} className="border-b border-divider text-sm" onClick={() => setSelected(p.id)}>
            <td className="h-[86px] px-2.5 break-words"><button type="button" className="min-h-11 text-left font-semibold" onClick={(e) => { e.stopPropagation(); setSelected(p.id); }}>{lang === "ru" ? p.title_ru : p.title_tj}</button></td>
            <td className="px-2.5 break-words">{p.variant_keys?.length ? <>{p.variant_keys.slice(0, 2).join(" · ")}{p.variant_keys.length > 2 ? ` +${p.variant_keys.length - 2}` : ""}</> : "—"}</td>
            <td className="px-2.5 text-ink-secondary" title={t.held}>—</td>
            <td className="px-2.5 text-xs text-ink-secondary">{p.stale_offer_count || p.pending_evidence_count ? t.stale : t.held}</td>
            <td className="px-2.5 font-semibold text-cinnabar-dark">{t.view}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={4} />
        : shown.length === 0 && <p className="px-2 py-5 text-sm text-ink-secondary">{products.length ? t.noMatch : copy.empty}</p>}
    </section>
  </section>;
}
