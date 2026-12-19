// Step 16.1 (Q01.2): Owner QR management & two-sided print asset export studio.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getQrCopy } from "./i18n";
import type {
  PrintExportBundle,
  PublicLinkItem,
  PublicLinkTargetKind,
  QrLocale,
} from "./types";

export interface QrPrintStudioProps {
  readonly locale: QrLocale;
}

function triggerDownload(filename: string, content: string | Blob, mime: string): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function base64ToBlob(base64: string, mime: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export function QrPrintStudio({ locale }: QrPrintStudioProps) {
  const t = getQrCopy(locale);
  const [links, setLinks] = useState<PublicLinkItem[]>([]);
  const [selectedExport, setSelectedExport] = useState<PrintExportBundle | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [slug, setSlug] = useState("");
  const [destination, setDestination] = useState("/catalog");
  const [targetKind, setTargetKind] = useState<PublicLinkTargetKind>("product");
  const [printGroupRef, setPrintGroupRef] = useState("");
  const [stockLotId, setStockLotId] = useState("");
  const [source, setSource] = useState("qr_insert");
  const [rightsVerified, setRightsVerified] = useState(false);

  const loadLinks = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/owner/links", { credentials: "include" });
      if (!res.ok) return;
      const data = (await res.json()) as { links: PublicLinkItem[] };
      setLinks(data.links);
    } catch {
      setStatusError(t.errorBody);
    }
  }, [t.errorBody]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusError(null);
    try {
      const res = await fetch("/api/v1/owner/links", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: slug.trim().toLowerCase(),
          target_kind: targetKind,
          destination: destination.trim(),
          print_group_ref: printGroupRef.trim() || null,
          stock_lot_id: stockLotId.trim() || null,
          source: source.trim() || null,
          medium: "print_card",
          packaging_rights_verified: rightsVerified,
        }),
      });
      if (!res.ok) {
        setStatusError(t.errorBody);
      } else {
        setSlug("");
        await loadLinks();
      }
    } catch {
      setStatusError(t.errorBody);
    } finally {
      setBusy(false);
    }
  };

  const toggleState = async (item: PublicLinkItem) => {
    setBusy(true);
    setStatusError(null);
    try {
      const res = await fetch(`/api/v1/owner/links/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expected_revision: item.revision,
          state: item.state === "ACTIVE" ? "PAUSED" : "ACTIVE",
        }),
      });
      if (res.ok) await loadLinks();
      else setStatusError(t.errorBody);
    } finally {
      setBusy(false);
    }
  };

  const loadExport = async (item: PublicLinkItem) => {
    setBusy(true);
    setStatusError(null);
    try {
      const res = await fetch(`/api/v1/owner/links/${encodeURIComponent(item.id)}/export`, {
        credentials: "include",
      });
      if (!res.ok) {
        setStatusError(t.rightsBlockedHint);
        return;
      }
      const bundle = (await res.json()) as PrintExportBundle;
      setSelectedExport(bundle);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto max-w-5xl space-y-6 p-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-slate-900">{t.studioTitle}</h1>
        <p className="text-sm text-slate-600">{t.studioSubtitle}</p>
      </header>

      {statusError && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {statusError}
        </div>
      )}

      <form onSubmit={(e) => void onCreate(e)} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-2">
        <h2 className="text-base font-semibold text-slate-900 md:col-span-2">{t.createLinkTitle}</h2>

        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t.slugLabel}</span>
          <input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            required
            minLength={3}
            maxLength={48}
            placeholder="hsk3-pack-01"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t.destinationLabel}</span>
          <input
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            required
            placeholder="/p/hsk-3-kitob"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t.targetKindLabel}</span>
          <select
            value={targetKind}
            onChange={(e) => setTargetKind(e.target.value as PublicLinkTargetKind)}
            className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="product">product</option>
            <option value="batch">batch</option>
            <option value="catalog">catalog</option>
            <option value="hsk_level">hsk_level</option>
            <option value="order_entry">order_entry</option>
          </select>
        </label>

        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t.sourceLabel}</span>
          <input
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="qr_insert"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t.printGroupLabel}</span>
          <input
            value={printGroupRef}
            onChange={(e) => setPrintGroupRef(e.target.value)}
            placeholder="print-2026-q4"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
          />
        </label>

        <label className="space-y-1 text-sm">
          <span className="font-medium text-slate-700">{t.stockLotLabel}</span>
          <input
            value={stockLotId}
            onChange={(e) => setStockLotId(e.target.value)}
            placeholder="lot-01"
            className="min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm"
          />
        </label>

        <label className="flex items-center gap-2 text-sm text-slate-700 md:col-span-2">
          <input
            type="checkbox"
            checked={rightsVerified}
            onChange={(e) => setRightsVerified(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          <span>{t.rightsCheckboxLabel}</span>
        </label>

        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="min-h-11 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            {t.createCta}
          </button>
        </div>
      </form>

      <div className="space-y-3">
        {links.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            {t.emptyList}
          </p>
        ) : (
          links.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <code className="font-mono text-sm font-semibold text-slate-900">/q/{item.slug}</code>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      item.state === "ACTIVE" ? "bg-teal-50 text-teal-800" : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {item.state === "ACTIVE" ? t.activeState : t.pausedState}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  → <code>{item.destination}</code> (rev {item.revision})
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void toggleState(item)}
                  className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {item.state === "ACTIVE" ? t.togglePauseCta : t.toggleResumeCta}
                </button>
                <button
                  type="button"
                  disabled={busy || item.state !== "ACTIVE" || !item.packagingRightsVerified}
                  onClick={() => void loadExport(item)}
                  className="min-h-10 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  {t.exportCta}
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {selectedExport && (
        <div className="space-y-4 rounded-2xl border border-teal-200 bg-teal-50/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">{t.checksTitle}</h3>
              <p className="text-xs text-slate-600">{selectedExport.qr_url}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => triggerDownload(`qr-${selectedExport.link.slug}.svg`, selectedExport.svg, "image/svg+xml")}
                className="min-h-10 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {t.downloadSvg}
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    `qr-${selectedExport.link.slug}.png`,
                    base64ToBlob(selectedExport.png_base64, "image/png"),
                    "image/png",
                  )
                }
                className="min-h-10 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {t.downloadPng}
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    `card-front-${selectedExport.link.slug}.svg`,
                    selectedExport.front_card_svg,
                    "image/svg+xml",
                  )
                }
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
              >
                {t.downloadFrontCard}
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    `card-back-${selectedExport.link.slug}.svg`,
                    selectedExport.back_card_svg,
                    "image/svg+xml",
                  )
                }
                className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800"
              >
                {t.downloadBackCard}
              </button>
            </div>
          </div>

          <dl className="grid grid-cols-3 gap-3 rounded-xl bg-white p-3 text-xs">
            <div>
              <dt className="text-slate-500">{t.quietZoneLabel}</dt>
              <dd className="font-semibold text-slate-900">{selectedExport.verification.quietZoneModules} modules</dd>
            </div>
            <div>
              <dt className="text-slate-500">{t.contrastLabel}</dt>
              <dd className="font-semibold text-slate-900">{selectedExport.verification.contrastRatio}:1</dd>
            </div>
            <div>
              <dt className="text-slate-500">{t.cardSizeLabel}</dt>
              <dd className="font-semibold text-slate-900">
                {selectedExport.verification.physicalWidthMm}×{selectedExport.verification.physicalHeightMm} mm
              </dd>
            </div>
          </dl>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-700">{t.frontCardTitle}</p>
              <img
                src={`data:image/svg+xml;utf8,${encodeURIComponent(selectedExport.front_card_svg)}`}
                alt={t.frontCardTitle}
                className="w-full rounded-xl border border-slate-200 bg-white"
              />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-700">{t.backCardTitle}</p>
              <img
                src={`data:image/svg+xml;utf8,${encodeURIComponent(selectedExport.back_card_svg)}`}
                alt={t.backCardTitle}
                className="w-full rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
