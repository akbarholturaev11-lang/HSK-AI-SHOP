// Step 4.6. A02.1 product list and A02.2 independent channel offer editor.
// Preserves pending supplier sources and open jobs; sends expected_revision
// and Idempotency-Key on every offer save so stale edits surface a conflict.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type {
  AdminOffer,
  AdminProductDetail,
  AvailabilityState,
  CatalogStatus,
  EditOfferRequest,
  OwnerResolveVariantRequest,
  OwnerResolveVariantResponse,
} from "@hsk-ai-shop/shared";
import { z } from "zod";
import { adminProductSummarySchema, adminProductDetailSchema, ownerCreateProductDraftRequestSchema, ownerEditProductTextRequestSchema, publicCategorySchema } from "@hsk-ai-shop/shared";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { Button } from "../../ui/Button";
import { ApiError } from "../access/api";
import type { Lang } from "../access/copy";
import { websitePublishedProductRevision, type ProductsClient, type ReviewedPublicationProduct } from "./api";
import { PRODUCTS_COPY, UZ_PRODUCTS_COPY, type ProductsCopy } from "./copy";
import { reviewCopy, uzReviewCopy } from "./reviewCopy";
import { AdminBackButton } from "../navigation/BackButton";
import { requestAdminLeave, useAdminLeaveGuard } from "../navigation/leave";
import { productDraftSlug } from "./draftSlug";
import { ownerProductCodesPath, ownerSkuMediaPath } from "../queue-record";
import { StockEvidence } from "./StockEvidence";
import { ProductVideoBlock } from "./ProductVideo";
import { SourceMonitorControls } from "./SourceMonitorControls";
import { VariantEditor } from "./VariantEditor";

export interface OfferEditorProps {
  offer: AdminOffer;
  copy: ProductsCopy;
  onSave: (offerId: string, body: EditOfferRequest) => Promise<void>;
  busy: boolean;
  publishing?: boolean | undefined;
  publicationRecovery?: PublicationAttempt["phase"] | undefined;
  publicationScope?: string | undefined;
  notice: OfferNotice | null;
  onPublish?: ((offer: AdminOffer) => void) | undefined;
  onCheck?: ((offer: AdminOffer) => ReturnType<ProductsClient["checkPublication"]>) | undefined;
  uzbek?: boolean;
}

const publicationCopy: Record<string, string> = {
  custom_scope: "Бу товар тоифаси оммавий каталогга мос эмас.",
  no_active_category: "Фаол каталог тоифаси танланмаган.",
  prohibited_or_unlawful_goods: "Товар нашр талабларига мос эмас.",
  missing_localized_copy: "Тожикча ва русча номи ёки тавсифи етишмайди.",
  unsupported_claim: "Тасдиқланмаган даъвони олиб ташланг.",
  sku_retired: "Товар тури фаол эмас.",
  invalid_channel: "Савдо канали мос эмас.",
  missing_channel_destination: "Товарнинг LakLak ҳаволаси тасдиқланмаган.",
  not_available: "Товар қолдиғи тасдиқланмаган.",
  stale_availability: "Қолдиқни қайта текшириш керак.",
  missing_price: "Аниқ нарх киритилмаган.",
  missing_or_revoked_media_rights: "Расм ёки ундан фойдаланиш ҳуқуқи тасдиқланмаган.",
  missing_verified_source_cost: "Манба нархи тасдиқланмаган.",
  missing_source_cost: "Манба нархи тасдиқланмаган.",
  missing_margin_policy: "Нарх ва фойда қоидаси тасдиқланмаган.",
  below_min_margin: "Нарх тасдиқланган фойда меъёрига мос эмас.",
  invalid_price: "Нархни текширинг.",
  price_policy_unwired: "Нархни текшириш йўли ёпиқ.",
};
type OfferNotice = "saved" | "conflict" | "error" | "published" | "publishBlocked";
type PublicationAttempt = {
  revision: number; key: string; phase: "retry" | "recheck"; product: ReviewedPublicationProduct; skuRevision: number;
};

export function OfferEditorCard({ offer, copy, onSave, busy, publishing = false, publicationRecovery, publicationScope, notice, onPublish, onCheck, uzbek = false }: OfferEditorProps) {
  const [status, setStatus] = useState<CatalogStatus>(offer.status);
  const [price, setPrice] = useState<string>(offer.price_tjs_minor === null ? "" : String(offer.price_tjs_minor));
  const [availability, setAvailability] = useState<AvailabilityState>(offer.availability_state);
  const [qty, setQty] = useState<string>(offer.available_qty === null ? "" : String(offer.available_qty));
  const [etaMin, setEtaMin] = useState<string>(offer.eta_min_days === null ? "" : String(offer.eta_min_days));
  const [etaMax, setEtaMax] = useState<string>(offer.eta_max_days === null ? "" : String(offer.eta_max_days));
  const [dest, setDest] = useState<string>(offer.destination_ref ?? "");
  const [observed, setObserved] = useState("");
  const [expires, setExpires] = useState("");
  const [invalidWindow, setInvalidWindow] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<{
    revision: number;
    scope: string | undefined;
    result: Awaited<ReturnType<ProductsClient["checkPublication"]>> | null;
  }>();
  const checkPending = useRef(false);
  async function check() {
    if (!onCheck || checkPending.current || publishing || publicationRecovery === "recheck") return;
    checkPending.current = true;
    setChecking(true);
    setChecked(undefined);
    try { setChecked({ revision: offer.revision, scope: publicationScope, result: await onCheck(offer) }); }
    catch { setChecked({ revision: offer.revision, scope: publicationScope, result: null }); }
    finally { checkPending.current = false; setChecking(false); }
  }

  useEffect(() => {
    setStatus(offer.status);
    setPrice(offer.price_tjs_minor === null ? "" : String(offer.price_tjs_minor));
    setAvailability(offer.availability_state);
    setQty(offer.available_qty === null ? "" : String(offer.available_qty));
    setEtaMin(offer.eta_min_days === null ? "" : String(offer.eta_min_days));
    setEtaMax(offer.eta_max_days === null ? "" : String(offer.eta_max_days));
    setDest(offer.destination_ref ?? "");
    setObserved("");
    setExpires("");
    setInvalidWindow(false);
  }, [offer]);

  const isLaklak = offer.channel === "laklak";
  const parsedPrice = price.trim() === "" ? null : Number(price.trim());
  const parsedQty = availability === "unknown" || qty.trim() === "" ? null : Number(qty.trim());
  const listingUrl = dest.trim() === "" ? null : dest.trim();
  const observedFactsChanged = parsedPrice !== offer.price_tjs_minor || parsedQty !== offer.available_qty
    || availability !== offer.availability_state || listingUrl !== offer.destination_ref;
  const unchanged = status === offer.status && !observedFactsChanged && !observed && !expires
    && (etaMin.trim() === "" ? null : Number(etaMin)) === offer.eta_min_days
    && (etaMax.trim() === "" ? null : Number(etaMax)) === offer.eta_max_days;
  const verified = checked?.revision === offer.revision && checked.scope === publicationScope ? checked.result : undefined;
  const canPublish = isLaklak && offer.status !== "PUBLISHED" && status === offer.status && !observedFactsChanged
    && !observed && !expires && offer.fresh && offer.expires_at !== null && Date.parse(offer.expires_at) > Date.now()
    && offer.availability_state === "in_stock" && offer.available_qty !== 0
    && offer.price_tjs_minor !== null && offer.price_tjs_minor > 0 && offer.destination_ref !== null
    && (!onCheck || (unchanged && verified?.eligible === true));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const observedMs = Date.parse(observed), expiresMs = Date.parse(expires);
    if (isLaklak && (observed || expires) &&
        !(Number.isFinite(observedMs) && Number.isFinite(expiresMs) && observedMs <= Date.now() && expiresMs > observedMs)) {
      setInvalidWindow(true);
      return;
    }
    setInvalidWindow(false);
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
            destination_ref: listingUrl,
            ...(observed && expires
              ? { observed_at: new Date(observedMs).toISOString(), expires_at: new Date(expiresMs).toISOString() }
              : observedFactsChanged ? { observed_at: null, expires_at: null } : {}),
          }),
    };
    void onSave(offer.id, body);
  };

  // The existing generic writer may have legacy callers, but the new
  // operator card cannot change live pricing/availability/destination through
  // that shortcut while a canonical review path for live revisions is absent.
  if (uzbek && offer.status === "PUBLISHED") {
    return <section data-testid={`offer-editor-${offer.channel}`} className="rounded-lg border border-divider bg-card-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-semibold">{isLaklak ? copy.channelLaklak : copy.channelChina}</h4>
        <span className="text-xs text-muted">Версия {offer.revision}</span>
      </div>
      <p className="mt-2 text-sm text-ink-secondary">Нарх, қолдиқ ёки ҳаволани ўзгартириш учун таклифни сотувдан олинг. Кейин янги маълумотни сақлаб, қайта нашр қиласиз.</p>
      {!offer.fresh && isLaklak && <p role="status" className="mt-2 text-sm font-semibold text-cinnabar-dark">Текширув муддати тугаган. Мижозга нарх ва ҳавола кўринмаяпти.</p>}
      {notice === "published" && <p role="status" className="text-sm text-ink">{copy.publishedLaklak}</p>}
      {notice === "conflict" && <p role="alert" className="text-sm text-cinnabar-dark">{copy.conflict}</p>}
      <ProductFacts fields={[
        [copy.status, uzReviewCopy.state.PUBLISHED],
        [copy.priceMinor, offer.price_tjs_minor === null ? "—" : money(offer.price_tjs_minor, "TJS")],
        [copy.availableQty, offer.available_qty ?? "—"],
        ...(isLaklak ? [[copy.destinationUrl, offer.destination_ref ?? "—"]] as const : [
          [copy.etaMin, offer.eta_min_days ?? "—"], [copy.etaMax, offer.eta_max_days ?? "—"],
        ] as const),
      ]} />
      {notice === "error" && <p role="alert" className="text-sm text-cinnabar-dark">{copy.error}</p>}
      <Button className="mt-3" pending={busy} disabled={publishing} onClick={() => {
        if (window.confirm("Таклиф мижозларга кўринмай қолади. Сотувдан оласизми?")) void onSave(offer.id, { expected_revision: offer.revision, status: "UNPUBLISHED" });
      }}>Сотувдан олиб, ўзгартириш</Button>
    </section>;
  }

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
        <span className="text-xs text-muted">{uzbek ? "Версия" : "rev"} {offer.revision}</span>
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
            <option value="DRAFT">{uzbek ? uzReviewCopy.state.DRAFT : "DRAFT"}</option>
            {(offer.status === "PUBLISHED" || (!uzbek && !isLaklak)) && <option value="PUBLISHED">{uzbek ? uzReviewCopy.state.PUBLISHED : "PUBLISHED"}</option>}
            <option value="UNPUBLISHED">{uzbek ? uzReviewCopy.state.UNPUBLISHED : "UNPUBLISHED"}</option>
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
          {uzbek && parsedPrice !== null && Number.isSafeInteger(parsedPrice) && parsedPrice > 0 && <span className="mt-1 block font-semibold">= {money(parsedPrice, "TJS")}</span>}
        </label>

        <label className="block text-sm">
          <span className="text-muted">{copy.availability}</span>
          <select
            className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
            value={availability}
            onChange={(e) => setAvailability(e.target.value as AvailabilityState)}
          >
            <option value="unknown">{uzbek ? "Номаълум" : "unknown"}</option>
            <option value="in_stock">{uzbek ? "Бор" : "in_stock"}</option>
            <option value="out_of_stock">{uzbek ? "Йўқ" : "out_of_stock"}</option>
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
        ) : (<>
          <label className="block text-sm sm:col-span-2">
            <span className="text-muted">{copy.destinationUrl}</span>
            <input
              type="url"
              className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
              value={dest}
              onChange={(e) => setDest(e.target.value)}
            />
          </label>
          <label className="block text-sm">{copy.observedAt}
            <input className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
              type="datetime-local" value={observed} onChange={(e) => setObserved(e.target.value)} />
          </label>
          <label className="block text-sm">{copy.expiresAt}
            <input className="mt-1 w-full rounded border border-divider bg-paper px-2 py-1.5 text-ink"
              type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} />
          </label>
        </>)}
      </div>

      {invalidWindow && <p role="alert" className="text-sm text-cinnabar-dark">{copy.verifyWindow}</p>}
      {notice === "published" && <p role="status" className="text-sm text-ink">{copy.publishedLaklak}</p>}
      {notice === "publishBlocked" && <p role="alert" className="text-sm text-cinnabar-dark">{copy.publishBlocked}</p>}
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

      {publicationRecovery && <p role="status" className="text-sm text-ink-secondary">
        {publicationRecovery === "retry" ? copy.publishRetryReady : copy.publishUnconfirmed}
      </p>}
      <Button type="submit" variant="primary" pending={busy} disabled={publishing || publicationRecovery === "recheck"}>
        {busy ? copy.saving : copy.saveOffer}
      </Button>
      {onCheck && offer.status !== "PUBLISHED" && <>
        <Button type="button" className="ml-2" pending={checking} disabled={busy || publishing || publicationRecovery === "recheck" || !unchanged}
          onClick={() => void check()}>Нашрга тайёрлигини текшириш</Button>
        {!unchanged && <p className="mt-2 text-sm text-ink-secondary">Аввал ўзгаришларни сақланг.</p>}
        {unchanged && verified === null && <p role="alert" className="mt-2 text-sm">Нашрга тайёрликни текшириб бўлмади.</p>}
        {unchanged && verified?.eligible && <p role="status" className="mt-2 text-sm">Сақланган версия нашр текширувидан ўтди.</p>}
        {unchanged && verified && !verified.eligible && <div role="status" className="mt-2 text-sm">
          <p>Нашрга ҳали тайёр эмас:</p>
          <ul className="list-disc pl-5">{verified.blockers.map((code) => <li key={code}>{publicationCopy[code] ?? "Қўшимча текширув керак."}</li>)}</ul>
        </div>}
      </>}
      {isLaklak && onPublish && offer.status !== "PUBLISHED" && <Button type="button" className="ml-2"
        pending={publishing} disabled={busy || (publicationRecovery !== "recheck" && !canPublish)} onClick={() => onPublish(offer)}>
        {publishing ? copy.publishPending : publicationRecovery === "recheck" ? copy.publishRecheck
          : publicationRecovery === "retry" ? copy.publishRetry : copy.publishLaklak}</Button>}
    </form>
  );
}

export interface ProductDetailViewProps {
  onEditText?: () => void;
  product: AdminProductDetail;
  lang: Lang;
  busyOffer: string | null;
  notices: Record<string, OfferNotice>;
  onBack: () => void;
  onReload: () => void;
  onSaveOffer: (offerId: string, body: EditOfferRequest) => Promise<void>;
  checkPublication?: ProductsClient["checkPublication"] | undefined;
  onPublishLaklak?: ((offer: AdminOffer) => void) | undefined;
  publishingOffer?: string | null | undefined;
  publicationRecovery?: ((offer: AdminOffer) => PublicationAttempt["phase"] | undefined) | undefined;
  onCreateLaklak?: ((skuId: string) => void) | undefined;
  onCreateChina?: ((skuId: string) => void) | undefined;
  resolveVariant?: ((body: OwnerResolveVariantRequest, key: string) => Promise<OwnerResolveVariantResponse>) | undefined;
  onVariantSaved?: ((result: OwnerResolveVariantResponse) => void) | undefined;
  operationKey?: (() => string) | undefined;
  selectedVariant?: OwnerResolveVariantResponse | null | undefined;
  uzbek?: boolean;
  navigate?: ((path: string) => void) | undefined;
}

const reviewTabs = ["product", "sku", "laklak", "china", "draft"] as const;
type ReviewTab = typeof reviewTabs[number];
const reviewControl = "inline-flex min-h-11 items-center justify-center rounded-xl bg-paper-raised px-4 text-sm font-semibold text-ink";
const reviewPanel = "min-w-0 rounded-2xl bg-paper-raised p-6";

function ReviewHeader({ lang, product, onBack, preview, changePreview, creation = false, uzbek = false }: {
  lang: Lang; product?: AdminProductDetail; onBack: () => void; preview?: boolean; changePreview?: () => void; creation?: boolean; uzbek?: boolean;
}) {
  const t = uzbek ? uzReviewCopy : reviewCopy[lang];
  if (creation) return <>
    <AdminBackButton onBack={onBack} />
    <h1 tabIndex={-1} className="mt-2 text-[29px] font-bold leading-[42px]">{product ? "Матнни ўзгартириш" : "Янги товар"}</h1>
  </>;
  return <>
    {uzbek ? <AdminBackButton onBack={onBack} /> : <div className="min-h-5 text-sm leading-5 text-ink-secondary">
      <button type="button" aria-label={PRODUCTS_COPY[lang].backToList} className="relative -my-3 inline-flex min-h-11 items-center underline-offset-4 hover:underline" onClick={onBack}>{t.section}</button>
      {product && <span className="break-words"> / {product.slug} / {t.version} {product.revision}</span>}
    </div>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      {changePreview ? <Button className="min-h-12 w-full sm:w-[264px]" onClick={changePreview} aria-pressed={preview}>
        {preview ? t.closePreview : t.preview}
      </Button> : !uzbek && <span aria-hidden="true" className="h-12 w-full rounded-xl bg-paper-raised sm:w-[264px]" />}
    </header>
  </>;
}

const catalogCategories = z.object({ categories: z.array(publicCategorySchema) });
const uzCategoryLabels: Readonly<Record<string, string>> = { writing: "Ёзув", memorization: "Ёдлаш", books: "Китоблар", sets: "Тўпламлар" };

function ProductDraftEditor({ lang, client, back, saved, product }: {
  lang: Lang; client: ProductsClient; back: () => void; saved: (id: string) => void; product?: AdminProductDetail;
}) {
  const categories = useOwnerRead("/api/v1/catalog/home", catalogCategories);
  const [start] = useState({
    tj: product?.title_tj ?? "", ru: product?.title_ru ?? "", category: product?.categories[0] ?? "",
    descriptionTj: product?.description_tj ?? "", descriptionRu: product?.description_ru ?? "",
  });
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const inFlight = useRef(false);
  const retry = useRef<{ payload: string; key: string } | null>(null);
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => { heading.current?.querySelector("h1")?.focus({ preventScroll: true }); }, []);
  const dirty = (Object.keys(form) as (keyof typeof form)[]).some((name) => form[name] !== start[name]);
  const canLeave = useCallback(() => {
    if (inFlight.current) {
      setMessage("Сақлаш ҳали тугамади. Шу ерда кутинг.");
      return false;
    }
    if (!dirty) return true;
    return window.confirm(unconfirmed ? "Сақлаш натижаси ноаниқ. Қайта уринишни ташлаб чиқасизми?"
      : "Сақланмаган маълумотни қолдириб чиқасизми?");
  }, [dirty, unconfirmed]);
  useAdminLeaveGuard(dirty || busy || unconfirmed, canLeave);
  const close = () => { if (requestAdminLeave()) back(); };
  function change(key: keyof typeof form, value: string) {
    if (unconfirmed) return;
    setForm((old) => ({ ...old, [key]: value }));
    if (message) setMessage("");
  }
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (inFlight.current || categories.status !== "ready") return;
    const slug = product?.slug ?? (productDraftSlug(form.ru) || productDraftSlug(form.tj));
    const common = {
      title_tj: form.tj, title_ru: form.ru,
      // One category is edited here; any others the product has stay.
      categories: categories.data.categories.some(({ slug }) => slug === form.category)
        ? [form.category, ...(product?.categories.slice(1).filter((other) => other !== form.category) ?? [])] : [],
    };
    const parsed = product
      ? ownerEditProductTextRequestSchema.safeParse({ ...common, expected_revision: product.revision,
        description_tj: form.descriptionTj.trim() || null, description_ru: form.descriptionRu.trim() || null })
      : ownerCreateProductDraftRequestSchema.safeParse({ ...common, slug,
        ...(form.descriptionTj.trim() ? { description_tj: form.descriptionTj } : {}),
        ...(form.descriptionRu.trim() ? { description_ru: form.descriptionRu } : {}) });
    if (!parsed.success) {
      setMessage(slug.length >= 2 ? "Иккала номни киритиб, бўлимни танланг." : "Товар номини ҳарф ёки рақам билан аниқроқ ёзинг.");
      return;
    }
    const payload = JSON.stringify(parsed.data);
    if (unconfirmed && retry.current?.payload !== payload) {
      setMessage("Аввал шу маълумот билан қайта урининг.");
      return;
    }
    if (retry.current?.payload !== payload) retry.current = { payload, key: client.newKey() };
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      if (product) await client.editText(product.id, ownerEditProductTextRequestSchema.parse(parsed.data), retry.current.key);
      saved(product?.id ?? await client.createDraft(ownerCreateProductDraftRequestSchema.parse(parsed.data), retry.current.key));
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "network";
      const ambiguous = !(error instanceof ApiError) || error.status === 0 || error.status >= 500 || code === "bad_response";
      setUnconfirmed((prior) => code === "state_conflict" || code === "operation_key_reused" ? false : prior || ambiguous);
      setMessage(code === "revision_conflict" ? "Товар бошқа ойнада ўзгарган. Орқага қайтиб, янгиланг."
        : code === "state_conflict" ? product ? "Нашрдаги товар учун икки тилда ном ва тавсиф керак. Тақиқланган товар ёки асоссиз ваъда ҳам бўлмаслиги керак."
          : "Шу номга мос товар бор. Рўйхатдан текширинг."
        : code === "operation_key_reused" ? "Олдинги сақлаш натижаси ноаниқ. Рўйхатдан текширинг."
        : code === "forbidden" || code === "unauthorized" ? "Бу амалга рухсат йўқ."
        : code === "invalid_request" ? "Ном ва бўлимни текширинг." : "Сақлаш тасдиқланмади. Шу маълумот билан қайта урининг.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const styling = "min-h-11 w-full rounded-lg border border-divider bg-paper px-3 py-2 text-base";
  return <section data-testid="admin-product-detail">
    <div ref={heading}><ReviewHeader lang={lang} onBack={close} creation {...(product ? { product } : {})} /></div>
    <div className="mt-5 grid gap-4 lg:grid-cols-2">
      <form data-admin-no-snapshot data-admin-no-swipe className={reviewPanel} onSubmit={submit}>
        <h2 className="text-xl font-bold">Асосий маълумот</h2>
        <fieldset className="mt-4 space-y-3" disabled={busy || unconfirmed}>
          <label className="block text-sm font-semibold">Тожикча номи
            <input className={styling} lang="tg" value={form.tj} onChange={(e)=>change("tj",e.target.value)} required maxLength={160} />
          </label>
          <label className="block text-sm font-semibold">Русча номи
            <input className={styling} lang="ru" value={form.ru} onChange={(e)=>change("ru",e.target.value)} required maxLength={160} />
          </label>
          <label className="block text-sm font-semibold">Бўлим
            <select className={styling} aria-label="Бўлим" value={form.category} onChange={(e)=>change("category",e.target.value)} required disabled={categories.status !== "ready"}>
              <option value="">Танланг</option>
              {categories.status === "ready" && categories.data.categories.map((c)=><option key={c.slug} value={c.slug}>{uzCategoryLabels[c.slug] ?? (lang === "ru" ? c.label_ru : c.label_tj)}</option>)}
            </select>
          </label>
          {categories.status === "ready" ? !categories.data.categories.length && <p role="status" className="text-sm">Фаол бўлим топилмади.</p>
            : <OwnerReadMessage lang={lang} state={categories} rows={1} uzbek />}
          <label className="block text-sm font-semibold">Тожикча тавсиф
            <textarea className={styling} lang="tg" value={form.descriptionTj} onChange={(e)=>change("descriptionTj",e.target.value)} rows={2} maxLength={4000} />
          </label>
          <label className="block text-sm font-semibold">Русча тавсиф
            <textarea className={styling} lang="ru" value={form.descriptionRu} onChange={(e)=>change("descriptionRu",e.target.value)} rows={2} maxLength={4000} />
          </label>
        </fieldset>
        {message && <p role="alert" className="mt-4 text-sm font-semibold text-cinnabar-dark">{message}</p>}
        <Button type="submit" variant="primary" className="mt-4" pending={busy} disabled={categories.status !== "ready" || !categories.data.categories.length}>{product ? "Сақлаш" : "Қораламани сақлаш"}</Button>
      </form>
      <aside className={reviewPanel}>
        <h2 className="text-xl font-bold">{product ? "Нима ўзгаради" : "Қоралама"}</h2>
        <p className="mt-2 text-sm text-ink-secondary">{product?.status === "PUBLISHED" ? "Янги матн мижозларга дарҳол кўринади. Ҳавола, нарх ва қолдиқ ўзгармайди."
          : "Фақат админда кўринади. Нарх, қолдиқ ва сотув ҳозир ўзгармайди."}</p>
      </aside>
    </div>
  </section>;
}

function ProductFacts({ fields }: { fields: readonly (readonly [string, ReactNode])[] }) {
  return <dl className="mt-5 divide-y divide-divider">
    {fields.map(([label, value]) => <div key={label} className="grid min-h-[77px] content-center gap-2 py-3 md:grid-cols-[1fr_1.7fr] md:items-center">
      <dt className="text-sm font-medium text-ink-secondary">{label}</dt>
      <dd className="min-w-0 rounded-[10px] bg-paper px-3 py-3 text-sm font-semibold [overflow-wrap:anywhere]">{value}</dd>
    </div>)}
  </dl>;
}

function sourceProvider(provider: string, fallback: string) {
  const known = { "1688": "1688", taobao: "Taobao", tmall: "Tmall", alibaba: "Alibaba", laklak: "LakLak", pinduoduo: "Pinduoduo", jd: "JD" } as const;
  return known[provider.trim().toLowerCase() as keyof typeof known] ?? fallback;
}
function money(value: number, currency: string) {
  return `${(value / 100).toFixed(2)} ${currency}`;
}

export function ProductDetailView({ onEditText, product, lang, busyOffer, notices, onBack, onReload, onSaveOffer, checkPublication, onPublishLaklak, publishingOffer, publicationRecovery, onCreateLaklak, onCreateChina, resolveVariant, onVariantSaved, operationKey, selectedVariant, navigate, uzbek = false }: ProductDetailViewProps) {
  const copy = uzbek ? UZ_PRODUCTS_COPY : PRODUCTS_COPY[lang];
  const t = uzbek ? uzReviewCopy : reviewCopy[lang];
  const [tab, setTab] = useState<ReviewTab>(selectedVariant ? "sku" : "product");
  const [preview, setPreview] = useState(false);
  const [addingVariant, setAddingVariant] = useState(false);
  const [selected, setSelected] = useState(selectedVariant?.sku_id ?? product.skus[0]?.id ?? "");
  const sku = product.skus.find((variant) => variant.id === selected) ?? product.skus[0];
  const mediaPath = ownerSkuMediaPath(sku?.id);
  const title = lang === "tj" ? product.title_tj : product.title_ru;
  const description = (lang === "tj" ? product.description_tj : product.description_ru) || "—";
  const variant = sku ? `${sku.variant_key} · ${sku.pack_qty} ${t.units}` : "—";
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    if (!sku) return;
    const deadlines = [...sku.offers, ...sku.sources]
      .map((row) => row.expires_at ? Date.parse(row.expires_at) : NaN)
      .filter((value) => value > clock);
    const nearest = Math.min(...deadlines);
    const timer = Number.isFinite(nearest)
      ? setTimeout(() => setClock(Date.now()), Math.max(1, Math.min(2_147_483_647, nearest - Date.now()))) : undefined;
    const sync = () => setClock(Date.now());
    document.addEventListener("visibilitychange", sync);
    return () => { if (timer !== undefined) clearTimeout(timer); document.removeEventListener("visibilitychange", sync); };
  }, [clock, sku]);
  const now = Math.max(clock, Date.now());
  const valid = (date: string | null) => date !== null && Date.parse(date) > now;
  const source = sku?.sources.find((value) => value.usable && valid(value.expires_at));
  const candidateSource = source ?? sku?.sources[0];
  const sourcePrice = source && source.price_minor !== null && source.price_minor > 0 &&
    source.currency && ["TJS", "CNY", "USD"].includes(source.currency) ? money(source.price_minor, source.currency) : t.pending;
  const channelState = (name: "laklak" | "china") => {
    const offer = sku?.offers.find((value) => value.channel === name);
    if (!offer) return t.noOffer;
    const status = t.state[offer.status];
    const validPrice = offer.fresh && valid(offer.expires_at) && offer.price_tjs_minor !== null && offer.price_tjs_minor > 0;
    if (!validPrice || offer.price_tjs_minor === null) return `${status} · ${t.pending}`;
    const stock = offer.availability_state === "in_stock" && offer.available_qty !== null ? ` · ${offer.available_qty} ${t.units}` : "";
    return `${status} · ${money(offer.price_tjs_minor, "TJS")}${stock}`;
  };
  const panelTitle = t.tabs[reviewTabs.indexOf(tab)];
  return <section data-testid="admin-product-detail">
    <ReviewHeader lang={lang} product={product} onBack={() => { if (requestAdminLeave()) onBack(); }} uzbek={uzbek} preview={preview}
      changePreview={() => { if (requestAdminLeave()) { setAddingVariant(false); setPreview((value) => !value); } }} />
    {!preview && <nav aria-label={t.title} className="mt-8 flex flex-wrap items-center gap-2.5">
      {reviewTabs.map((id, index) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => { if (id !== tab && requestAdminLeave()) { setAddingVariant(false); setTab(id); } }}
        className={`${reviewControl} min-w-[99px] ${tab === id ? "!bg-ink !text-paper-raised" : ""}`}>{t.tabs[index]}</button>)}
    </nav>}
    <div className={uzbek ? "mt-5 grid gap-4 lg:grid-cols-2" : "mt-[26px] grid gap-4 lg:grid-cols-[1.8fr_1fr]"}>
      <section className={reviewPanel}>
        <h2 className="text-[19px] font-bold leading-[27px]">{preview ? t.preview : tab === "product" ? t.main : panelTitle}</h2>
        {!preview && tab === "sku" && resolveVariant && onVariantSaved && operationKey && (
          addingVariant ? <VariantEditor resolve={resolveVariant} operationKey={operationKey} done={onVariantSaved} cancel={() => setAddingVariant(false)} />
            : <Button className="mt-3" onClick={() => setAddingVariant(true)}>Янги тур</Button>
        )}
        {!preview && tab === "sku" && selectedVariant && !addingVariant && <p role="status" className="mt-3 text-sm">
          {selectedVariant.outcome === "matched" ? "Мавжуд аниқ тур очилди." : "Товар тури сақланди."}
        </p>}
        {preview || tab === "product" ? <>
          <div className="mt-5 flex min-h-20 items-center gap-4">
            <span aria-hidden="true" className="grid size-20 shrink-0 place-items-center rounded-xl bg-card-surface text-ink-secondary">
              <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth={1.5}><path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4m-9 4v10M7 5l9 4"/></svg>
            </span>
            <div className="min-w-0"><p className="break-words text-xl font-bold">{title}</p><p className="mt-2 break-words text-sm text-ink-secondary">{variant}</p></div>
          </div>
          {!preview && onEditText && <Button className="mt-4" onClick={() => { if (requestAdminLeave()) onEditText(); }}>Матнни ўзгартириш</Button>}
          {preview && <p className="mt-4 rounded-xl bg-card-surface p-3 text-sm text-ink-secondary">{t.editable}</p>}
          <ProductFacts fields={[
            [t.name, title], [t.description, description], [t.group, [...product.categories.map((cat) => uzbek ? uzCategoryLabels[cat] ?? cat : cat), ...product.tags.map((tag) => `#${tag}`)].join(" · ") || "—"], [t.variants, variant], [copy.status, t.state[product.status]],
            ...(!preview ? [
              [t.media, uzbek ? (mediaPath ? <ProductNav go={navigate} path={mediaPath} name={t.mediaLink} className="text-cinnabar-dark underline" /> : t.noSku)
                : <><span>{t.pending}</span> · <ProductNav go={navigate} path="/admin/media" name={t.mediaLink} className="text-cinnabar-dark underline" /></>],
              [t.qr, <ProductNav go={navigate} path={ownerProductCodesPath(product.id) ?? "/admin/product-codes"} name={t.codesLink} className="text-cinnabar-dark underline" />],
            ] as const : []),
          ]} />
        </> : tab === "draft" ? <div className="mt-5 space-y-3">
          <p className="text-sm text-ink-secondary">{t.draft}</p>
          <ProductNav go={navigate} path="/admin/intake" name={t.intake} className={`${reviewControl} border border-divider text-cinnabar-dark`} />
        </div> : !sku ? <p className="mt-5 text-sm text-ink-secondary">{t.noSku}</p> : <>
          {tab === "sku" ? <>
            <ProductFacts fields={[[t.variants, variant], [copy.status, sku.status === "ACTIVE" ? t.active : t.retired], [t.version, sku.revision],
              ...Object.entries(sku.attributes).map(([field, value]) => [field, value] as const),
            ]} />
            {uzbek && <StockEvidence key={sku.id} lang={lang} sku={sku.id} />}
            {uzbek && mediaPath && <ProductNav go={navigate} path={mediaPath} name={t.mediaLink} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark" />}
            {sku.sources.length > 0 && <div className="mt-4" data-testid={`sku-sources-${sku.id}`}><h3 className="font-semibold">{copy.sourcesHeading}</h3>
              {uzbek ? <SourceMonitorControls skuId={sku.id} sources={sku.sources} onReload={onReload} /> : (
                <ul className="mt-2 space-y-1 text-sm text-ink-secondary">{sku.sources.map((value) => <li key={value.id}>
                  {sourceProvider(value.provider, t.recorded)} · {value.usable && valid(value.expires_at) ? copy.verified : copy.unverified}
                </li>)}</ul>
              )}</div>}
          </> : sku.offers.some((offer) => offer.channel === tab) ? null : <>
            <p className="mt-5 text-sm text-ink-secondary">{t.noOffer}</p>
            {tab === "laklak" && sku.status === "ACTIVE" && onCreateLaklak && <Button className="mt-3" disabled={busyOffer !== null}
              onClick={() => onCreateLaklak(sku.id)}>{copy.addLaklak}</Button>}
            {tab === "china" && sku.status === "ACTIVE" && onCreateChina && <Button className="mt-3" disabled={busyOffer !== null}
              onClick={() => onCreateChina(sku.id)}>Хитой таклифи қораламаси</Button>}
            {notices[sku.id] === "error" && <p role="alert">{copy.error}</p>}
          </>}
        </>}
        {/* Existing authorized editors remain mounted for the selected SKU so
            a tab switch does not clear an unfinished form. Only one is visible. */}
        {sku?.offers.map((offer) => <div key={offer.id} hidden={preview || tab !== offer.channel} className="mt-5">
          <OfferEditorCard offer={offer} copy={copy} notice={notices[offer.id] ?? null}
            busy={busyOffer === offer.id} publishing={publishingOffer === offer.id} publicationRecovery={publicationRecovery?.(offer)}
            publicationScope={`${product.id}:${product.revision}:${sku.id}:${sku.revision}`} uzbek={uzbek}
            onSave={onSaveOffer} onPublish={onPublishLaklak}
            onCheck={checkPublication ? (row) => checkPublication(row, product.revision, sku.revision) : undefined} />
        </div>)}
        {!preview && tab !== "product" && tab !== "draft" && product.skus.length > 1 && <select
          aria-label={t.variants} value={sku?.id ?? ""} onChange={(e) => setSelected(e.target.value)}
          className="mt-5 min-h-11 w-full rounded-xl border border-divider px-3 text-base">
          {product.skus.map((value) => <option key={value.id} value={value.id}>{value.variant_key} · {value.pack_qty}</option>)}
        </select>}
        {product.pending_jobs.length > 0 && !preview && <div data-testid="pending-jobs" className="mt-6 border-t border-divider pt-3">
          <h3 className="font-semibold">{copy.pendingJobsHeading}</h3><ul className="mt-2 space-y-1 text-sm text-ink-secondary">
            {product.pending_jobs.map((job) => <li className="break-words" key={job.id}>{job.kind} · {job.state}{job.blocker_code && ` (${job.blocker_code})`}</li>)}
          </ul>
        </div>}
      </section>
      <aside className={`${reviewPanel} flex flex-col`} aria-label={t.facts} data-testid="admin-product-price-review">
        <h2 className="text-[19px] font-bold leading-[27px]">{t.facts}</h2>
        <dl className="mt-3 divide-y divide-divider">
          {([[t.source, candidateSource ? `${sourceProvider(candidateSource.provider, t.recorded)}${source ? "" : ` · ${t.pending}`}` : t.pending], [t.sourcePrice, sourcePrice], [t.basis, t.pending],
            ["LakLak", channelState("laklak")], [t.china, channelState("china")]] as const).map(([label, value]) => <div key={label} className="min-h-[72px] py-3">
            <dt className="text-sm text-ink-secondary">{label}</dt><dd className="mt-1 break-words font-semibold">{value}</dd>
          </div>)}
        </dl>
        <p className="mt-auto rounded-xl bg-card-surface p-4 text-sm text-ink-secondary">{t.guards}</p>
        <Button className="mt-3" onClick={() => { if (requestAdminLeave()) onReload(); }}>{copy.reload}</Button>
      </aside>
    </div>
    {uzbek && !preview && tab === "product" && product.scope === "educational" &&
      <ProductVideoBlock productId={product.id} published={product.status === "PUBLISHED"} onTagsChanged={onReload} />}
  </section>;
}

const listSchema = z.object({ products: z.array(adminProductSummarySchema) });
const detailSchema = z.object({ product: adminProductDetailSchema });
const labels = {
  tj: { crumb: "Мағоза / Феҳристи маҳсулот", title: "Маҳсулот", add: "+ Маҳсулоти нав", all: "Ҳама", search: "Ҷустуҷӯи ном ё SKU", status: "Ҳолат", source: "Манбаъ", stock: "Захира", jobs: "Вазифаҳо", media: "Медиа", heading: "Феҳристи мол", categories: "Категория", anyCategory: "Ҳамаи категорияҳо", price: "Нарх", availability: "Мавҷудият", action: "Амал", view: "Кушодан", held: "Дар тафсилоти SKU", stale: "Санҷиш лозим", noMatch: "Маҳсулот ёфт нашуд.", drafts: "Лоиҳа", published: "Нашршуда", unpublished: "Нашр нашудааст" },
  uz: { crumb: "", title: "Товарлар", add: "Янги товар", all: "Барчаси", search: "Ном ёки SKU", status: "Ҳолат", source: "Манба", stock: "Қолдиқ", jobs: "Вазифалар", media: "Расмлар", heading: "Товар рўйхати", categories: "Бўлим", anyCategory: "Барча бўлимлар", price: "Нарх", availability: "Мавжудлиги", action: "Амал", view: "Очиш", held: "Товар тафсилотида", stale: "Текшириш керак", noMatch: "Товар топилмади.", drafts: "Қоралама", published: "Нашр қилинган", unpublished: "Нашрдан олинган" },
  ru: { crumb: "Магазин / Каталог", title: "Товары", add: "+ Новый товар", all: "Все", search: "Поиск названия или SKU", status: "Статус", source: "Источник", stock: "Остатки", jobs: "Задачи", media: "Медиа", heading: "Каталог товаров", categories: "Категория", anyCategory: "Все категории", price: "Цена", availability: "Наличие", action: "Действие", view: "Открыть", held: "В деталях SKU", stale: "Требуется проверка", noMatch: "Товар не найден.", drafts: "Черновик", published: "Опубликовано", unpublished: "Снято с публикации" },
} as const;

function ProductNav({ go, path, name, className }: { go?: ((path: string) => void) | undefined; path: string; name: string; className: string }) {
  return <a className={className} href={path} onClick={(e) => {
    if (!go || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault(); go(path);
  }}>{name}</a>;
}

function ProductReview({ id, client, lang, back, navigate, uzbek = false }: { id: string; client: ProductsClient; lang: Lang; back: () => void; uzbek?: boolean | undefined; navigate?: ((path: string) => void) | undefined }) {
  const initial = useOwnerRead(`/api/v1/owner/products/${encodeURIComponent(id)}`, detailSchema, 5_000);
  const [edited, setEdited] = useState<Record<string, AdminOffer>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notices, setNotices] = useState<Record<string, OfferNotice>>({});
  const [selectedVariant, setSelectedVariant] = useState<OwnerResolveVariantResponse | null>(null);
  const [confirmedProduct, setConfirmedProduct] = useState<AdminProductDetail>();
  const [publicationAttempts, setPublicationAttempts] = useState<Record<string, PublicationAttempt>>({});
  const [publishingOffer, setPublishingOffer] = useState<string | null>(null);
  const [editingText, setEditingText] = useState(false);
  const publicationPending = useRef<AbortController | null>(null);
  useEffect(() => () => publicationPending.current?.abort(), []);
  const channelWrites = useRef(new Map<string, string>());
  const channelPending = useRef(false);
  const product = initial.status === "ready" ? confirmedProduct ?? initial.data.product : undefined;
  const publicationRecovery = (offer: AdminOffer) => publicationAttempts[offer.id]?.revision === offer.revision
    ? publicationAttempts[offer.id]?.phase : undefined;
  const reload = () => { setEdited({}); setConfirmedProduct(undefined); initial.retry(); };
  const save = async (offerId: string, body: EditOfferRequest) => {
    const offer = edited[offerId] ?? product?.skus.flatMap((sku) => sku.offers).find((row) => row.id === offerId);
    if (busy !== null || publishingOffer === offerId || (offer && publicationRecovery(offer) === "recheck")
        || (uzbek && offer?.status === "PUBLISHED" && (body.status !== "UNPUBLISHED" || Object.keys(body).length !== 2))) return;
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
  const publish = async (offer: AdminOffer) => {
    if (!product || busy === offer.id || publicationPending.current || offer.channel !== "laklak" || offer.status === "PUBLISHED") return;
    const sku = product.skus.find((entry) => entry.id === offer.sku_id);
    if (!sku || sku.status !== "ACTIVE") return;
    const pending = publicationAttempts[offer.id];
    const prior = pending?.revision === offer.revision ? pending : undefined;
    const key = prior?.key ?? client.newKey();
    const reviewProduct: ReviewedPublicationProduct = prior?.product ?? {
      id: product.id, slug: product.slug, revision: product.revision, status: product.status,
    };
    const reviewSkuRevision = prior?.skuRevision ?? sku.revision;
    const controller = new AbortController();
    const signal = controller.signal;
    publicationPending.current = controller;
    setPublishingOffer(offer.id);
    const remember = (phase?: PublicationAttempt["phase"]) => {
      if (signal.aborted) return;
      setPublicationAttempts((old) => phase
        ? { ...old, [offer.id]: { revision: offer.revision, key, phase, product: reviewProduct, skuRevision: reviewSkuRevision } }
        : Object.fromEntries(Object.entries(old).filter(([id]) => id !== offer.id)));
    };
    const notice = (result?: OfferNotice) => {
      if (signal.aborted) return;
      setNotices((old) => result ? { ...old, [offer.id]: result }
        : Object.fromEntries(Object.entries(old).filter(([id]) => id !== offer.id)));
    };
    notice();
    try {
      if (prior?.phase !== "recheck" && product.revision === reviewProduct.revision && sku.revision === reviewSkuRevision) {
        try {
          await client.publishLaklak(offer.id, offer.revision, key, reviewProduct, reviewSkuRevision, signal);
          if (signal.aborted) return;
          remember();
          notice("published");
          reload();
          return;
        } catch (error) {
          if (signal.aborted || (error instanceof ApiError && error.status === 401)) return;
          if (error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 409) {
            remember();
            notice("publishBlocked");
            return;
          }
        }
      }

      // No acknowledgement does not mean no write. Read the exact product,
      // SKU and offer before enabling any deliberate repeat of this operation.
      try {
        const current = await client.getProduct(id, signal);
        if (signal.aborted) return;
        const currentSku = current.skus.find((entry) => entry.id === offer.sku_id);
        const matches = currentSku?.offers.filter((row) => row.id === offer.id && row.channel === "laklak" && row.sku_id === currentSku.id);
        const row = matches?.length === 1 ? matches[0] : undefined;
        if (row && current.slug === reviewProduct.slug && current.scope === "educational"
            && (row.status !== "PUBLISHED" || current.status === "PUBLISHED")) {
          if (row.revision === offer.revision && row.status === offer.status && currentSku?.status === "ACTIVE"
              && current.revision === reviewProduct.revision && currentSku.revision === reviewSkuRevision) {
            remember("retry");
            return;
          }
          const recorded = row.status === "PUBLISHED" && current.status === "PUBLISHED" && row.revision === offer.revision + 1
            && current.revision === websitePublishedProductRevision(reviewProduct) && currentSku?.revision === reviewSkuRevision;
          remember();
          setConfirmedProduct(current);
          setEdited((old) => ({ ...old, [offer.id]: row }));
          notice(recorded ? "published" : "conflict");
          return;
        }
      } catch (error) {
        if (signal.aborted || (error instanceof ApiError && error.status === 401)) return;
      }
      remember("recheck");
    } finally {
      if (publicationPending.current === controller) publicationPending.current = null;
      if (!signal.aborted) setPublishingOffer(null);
    }
  };
  const createChannel = async (skuId: string, channel: AdminOffer["channel"]) => {
    if (busy !== null || channelPending.current) return;
    channelPending.current = true;
    setBusy(skuId);
    const scope = `${skuId}:${channel}`;
    const key = channelWrites.current.get(scope) ?? client.newKey();
    channelWrites.current.set(scope, key);
    try {
      await client.createOffer(skuId, channel, key);
      channelWrites.current.delete(scope);
      reload();
    } catch (error) {
      if (error instanceof ApiError && error.code === "state_conflict") {
        channelWrites.current.delete(scope);
        reload();
      }
      setNotices((prev) => ({ ...prev, [skuId]: "error" }));
    } finally { channelPending.current = false; setBusy(null); }
  };
  if (initial.status !== "ready") return <section data-testid="admin-product-detail">
    <ReviewHeader lang={lang} onBack={back} uzbek={uzbek} />
    <div className="mt-8 flex min-h-11 flex-wrap gap-2.5" aria-hidden="true">
      {reviewTabs.map((tab) => <span key={tab} className="h-11 w-[99px] rounded-xl bg-paper-raised" />)}
    </div>
    <div className={uzbek ? "mt-5 grid gap-4 lg:grid-cols-2" : "mt-[26px] grid gap-4 lg:grid-cols-[1.8fr_1fr]"}>
      <div className={reviewPanel}><OwnerReadMessage lang={lang} state={initial} rows={4} uzbek={uzbek} /></div>
      <div className={`${reviewPanel} hidden lg:block`} aria-hidden="true"><div className="h-5 w-1/2 rounded bg-card-surface" /></div>
    </div>
  </section>;
  if (!product) return null;
  if (editingText) return <ProductDraftEditor lang={lang} client={client} product={product} back={() => setEditingText(false)}
    saved={() => { setEditingText(false); reload(); }} />;
  return <ProductDetailView {...(uzbek && product.scope === "educational" ? { onEditText: () => setEditingText(true) } : {})} product={{ ...product, skus: product.skus.map((sku) => ({ ...sku,
    offers: sku.offers.map((offer) => edited[offer.id] ?? offer),
  })) }} lang={lang} uzbek={uzbek} busyOffer={busy} notices={notices} navigate={navigate} onBack={back} onReload={reload} onSaveOffer={save}
    checkPublication={uzbek ? client.checkPublication : undefined}
    onPublishLaklak={(offer) => { void publish(offer); }} publishingOffer={publishingOffer} publicationRecovery={publicationRecovery}
    onCreateLaklak={(skuId) => { void createChannel(skuId, "laklak"); }}
    onCreateChina={uzbek ? (skuId) => { void createChannel(skuId, "china"); } : undefined}
    resolveVariant={uzbek ? (body, key) => client.resolveVariant(id, body, key) : undefined}
    onVariantSaved={uzbek ? (result) => { setSelectedVariant(result); reload(); } : undefined}
    operationKey={uzbek ? client.newKey : undefined} selectedVariant={selectedVariant} />;
}

export interface ProductsViewProps { client: ProductsClient; lang: Lang; uzbek?: boolean; navigate?: ((path: string) => void) | undefined; recordRef?: string | undefined }
export function ProductsView(props: ProductsViewProps) {
  const { recordRef, navigate } = props;
  if (recordRef) return <ProductReview id={recordRef} client={props.client} lang={props.lang}
    back={() => navigate ? navigate("/admin/products") : window.location.assign("/admin/products")} navigate={navigate} uzbek={props.uzbek} />;
  return <ProductsList {...props} />;
}
function ProductsList({ client, lang, navigate, uzbek = false }: ProductsViewProps) {
  const t = labels[uzbek ? "uz" : lang];
  const copy = uzbek ? UZ_PRODUCTS_COPY : PRODUCTS_COPY[lang];
  const state = useOwnerRead("/api/v1/owner/products", listSchema, 12_000);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const listScroll = useRef(0);
  const selectedButton = useRef<HTMLButtonElement | null>(null);
  const open = (id: string, button?: HTMLButtonElement) => {
    listScroll.current = window.scrollY;
    selectedButton.current = button ?? null;
    setSelected(id);
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "instant" }));
  };
  const back = () => {
    setSelected(null);
    setCreating(false);
    requestAnimationFrame(() => {
      window.scrollTo({ top: listScroll.current, behavior: "instant" });
      selectedButton.current?.focus({ preventScroll: true });
    });
  };
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const products = state.status === "ready" ? state.data.products : [];
  const categories = [...new Set(products.flatMap((p) => p.categories))].sort();
  const term = query.trim().toLowerCase();
  const shown = products.filter((p) => (!category || p.categories.includes(category)) &&
    (!status || status === p.status) && (!term ||
    [p.title_ru, p.title_tj, ...(p.variant_keys ?? [])].some((value) => value.toLowerCase().includes(term))));
  const chip = "inline-flex min-h-10 min-w-[99px] items-center justify-center rounded-[10px] bg-paper-raised px-3 text-sm font-medium text-ink";
  return <>{creating && <ProductDraftEditor lang={lang} client={client} back={back} saved={(id) => {
      setCreating(false); setSelected(id); state.retry();
    }} />}
    {selected !== null && <ProductReview key={selected} id={selected} client={client} lang={lang} back={back} navigate={navigate} uzbek={uzbek} />}
    <section hidden={selected !== null || creating} data-testid="admin-product-list">
    {!uzbek && <p className="min-h-5 text-sm leading-5 text-ink-secondary">{t.crumb}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      {uzbek ? <Button variant="primary" className="min-h-11" onClick={(event) => {
        listScroll.current = window.scrollY;
        selectedButton.current = event.currentTarget;
        setCreating(true);
        requestAnimationFrame(() => window.scrollTo(0, 0));
      }}>Янги товар</Button> : <ProductNav go={navigate} path="/admin/intake" name={t.add} className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]" />}
    </header>
    {uzbek && <nav aria-label="Товар бўлимлари" className="mt-4 flex gap-2 overflow-x-auto">
      {([
        ["/admin/intake", "Қабул"], ["/admin/marketplace", t.stock], ["/admin/media", t.media],
        ["/admin/product-codes", "QR кодлар"], ["/admin/catalog-jobs", t.jobs],
      ] as const).map(([path, label]) => <ProductNav key={path} go={navigate} path={path} name={label} className={`${chip} shrink-0`} />)}
    </nav>}
    <div className={`flex flex-wrap items-center gap-2.5 ${uzbek ? "mt-4" : "mt-[32px]"}`}>
      <button type="button" className={`${chip} ${!term && !category && !status ? "!bg-ink !text-paper-raised" : ""}`} onClick={() => { setQuery(""); setCategory(""); setStatus(""); }}>{t.all}</button>
      <input type="search" aria-label={t.search} placeholder={t.search} value={query} onChange={(e) => setQuery(e.target.value)}
        className="min-h-10 min-w-0 grow rounded-[10px] bg-paper-raised px-3 text-base sm:w-[189px] sm:grow-0 sm:text-sm" />
      <select aria-label={t.status} value={status} onChange={(e) => setStatus(e.target.value)} className={chip}>
        <option value="">{t.status}</option><option value="DRAFT">{t.drafts}</option><option value="PUBLISHED">{t.published}</option><option value="UNPUBLISHED">{t.unpublished}</option>
      </select>
      {!uzbek && <>
        <span aria-disabled="true" title={t.held} className={`${chip} text-ink-secondary`}>{t.source} · —</span>
        <ProductNav go={navigate} path="/admin/marketplace" name={t.stock} className={chip} />
        <ProductNav go={navigate} path="/admin/catalog-jobs" name={t.jobs} className={chip} />
      </>}
    </div>
    <section data-testid="admin-product-list-panel" aria-busy={state.status === "loading" || undefined} className="mt-[26px] min-w-0 rounded-2xl bg-paper-raised px-4 pb-5 pt-5 lg:min-h-[664px]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2">
        <h2 className="text-[19px] font-bold leading-[27px]">{t.heading}</h2>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3">
          <select aria-label={t.categories} value={category} onChange={(e) => setCategory(e.target.value)} className="min-h-9 max-w-full rounded-lg bg-paper-raised px-2 text-sm lg:-my-2 lg:min-h-8">
            <option value="">{t.anyCategory}</option>{categories.map((item) => <option value={item} key={item}>{uzbek ? uzCategoryLabels[item] ?? item : item}</option>)}
          </select>
          {!uzbek && <ProductNav go={navigate} path="/admin/media" name={t.media} className="inline-flex min-h-9 items-center text-sm font-medium text-cinnabar-dark lg:-my-2 lg:min-h-8" />}
        </div>
      </div>
      <div role="region" aria-label={t.heading} tabIndex={0} className="mt-[15px] overflow-x-auto">
        <table className="w-full min-w-[670px] table-fixed text-left">
          <thead><tr>{[t.title, `SKU / ${t.source}`, t.price, t.availability, t.action].map((label, index) => <th key={label} scope="col"
            style={{ width: ["28%", "20.5%", "17.5%", "17.5%", "16.5%"][index] }}
            className="h-[42px] bg-card-surface px-2.5 text-[13px] font-semibold first:rounded-l-lg last:rounded-r-lg">{label}</th>)}</tr></thead>
          <tbody>{shown.map((p) => <tr key={p.id} className="border-b border-divider text-sm" onClick={() => open(p.id)}>
            <td className="h-[86px] px-2.5 break-words"><button type="button" className="min-h-11 text-left font-semibold" onClick={(e) => { e.stopPropagation(); open(p.id, e.currentTarget); }}>{lang === "ru" ? p.title_ru : p.title_tj}</button></td>
            <td className="px-2.5 break-words">{p.variant_keys?.length ? <>{p.variant_keys.slice(0, 2).join(" · ")}{p.variant_keys.length > 2 ? ` +${p.variant_keys.length - 2}` : ""}</> : "—"}</td>
            <td className="px-2.5 text-ink-secondary" title={p.price_tjs_minor == null ? t.held : undefined}>
              {p.price_tjs_minor != null && p.price_tjs_minor > 0 ? money(p.price_tjs_minor, "TJS") : "—"}
            </td>
            <td className="px-2.5 text-xs text-ink-secondary">
              {p.stale_offer_count || p.pending_evidence_count ? t.stale : p.published_offer_count > 0 ? (uzbek ? "Сотувда" : t.published) : t.held}
            </td>
            <td className="px-2.5 font-semibold text-cinnabar-dark">{t.view}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={4} uzbek={uzbek} />
        : shown.length === 0 && <p className="px-2 py-5 text-sm text-ink-secondary">{products.length ? t.noMatch : copy.empty}</p>}
    </section>
  </section></>;
}
