// Step 4.6. A02.1 product list and A02.2 independent channel offer editor.
// Preserves pending supplier sources and open jobs; sends expected_revision
// and Idempotency-Key on every offer save so stale edits surface a conflict.
import { useCallback, useEffect, useState } from "react";
import type {
  AdminOffer,
  AdminProductDetail,
  AdminProductSummary,
  AvailabilityState,
  CatalogStatus,
  EditOfferRequest,
} from "@hsk-ai-shop/shared";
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

export interface ProductsViewProps {
  client: ProductsClient;
  lang: Lang;
}

export function ProductsView({ client, lang }: ProductsViewProps) {
  const copy = PRODUCTS_COPY[lang];
  const [products, setProducts] = useState<AdminProductSummary[] | null>(null);
  const [selected, setSelected] = useState<AdminProductDetail | null>(null);
  const [busyOffer, setBusyOffer] = useState<string | null>(null);
  const [notices, setNotices] = useState<Record<string, "saved" | "conflict" | "error">>({});

  const loadList = useCallback(async () => {
    setProducts(await client.listProducts());
  }, [client]);

  const openProduct = useCallback(
    async (id: string) => {
      setNotices({});
      setSelected(await client.getProduct(id));
    },
    [client],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const saveOffer = async (offerId: string, body: EditOfferRequest) => {
    setBusyOffer(offerId);
    try {
      const updated = await client.editOffer(offerId, body, client.newKey());
      setSelected((prev) =>
        prev === null
          ? null
          : {
              ...prev,
              skus: prev.skus.map((s) => ({
                ...s,
                offers: s.offers.map((o) => (o.id === updated.id ? updated : o)),
              })),
            },
      );
      setNotices((prev) => ({ ...prev, [offerId]: "saved" }));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "bad_response";
      setNotices((prev) => ({ ...prev, [offerId]: code === "revision_conflict" ? "conflict" : "error" }));
      if (code === "revision_conflict" && selected !== null) {
        await openProduct(selected.id);
      }
    } finally {
      setBusyOffer(null);
    }
  };

  if (selected !== null) {
    return (
      <ProductDetailView
        product={selected}
        lang={lang}
        busyOffer={busyOffer}
        notices={notices}
        onBack={() => setSelected(null)}
        onReload={() => void openProduct(selected.id)}
        onSaveOffer={saveOffer}
      />
    );
  }

  return (
    <section className="space-y-4" data-testid="admin-product-list">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-semibold text-ink">{copy.title}</h2>
        <Button variant="secondary" onClick={() => void loadList()}>
          {copy.reload}
        </Button>
      </div>
      {products === null ? (
        <p className="text-sm text-muted">{copy.loading}</p>
      ) : products.length === 0 ? (
        <p className="text-sm text-muted">{copy.empty}</p>
      ) : (
        <ul className="divide-y divide-divider rounded-lg border border-divider bg-card-surface">
          {products.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <button
                  type="button"
                  className="text-left font-semibold text-ink hover:underline"
                  onClick={() => void openProduct(p.id)}
                >
                  {lang === "tj" ? p.title_tj : p.title_ru}
                </button>
                <p className="text-xs text-muted">
                  {p.slug} · {p.status} · {copy.skus}: {p.sku_count} · {copy.offers}: {p.offer_count}
                  {p.stale_offer_count > 0 ? ` · ${copy.stale}: ${p.stale_offer_count}` : ""}
                  {p.pending_evidence_count > 0 ? ` · ${copy.pendingEvidence}: ${p.pending_evidence_count}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
