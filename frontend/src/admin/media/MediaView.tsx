// Step 5.2. Admin SKU media provenance, rights and square WebP review view.
import { useState } from "react";
import type {
  MediaAccuracyBlocker,
  MediaRightsState,
  SkuMedia,
} from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import type { Lang } from "../access/copy";
import type { MediaClient } from "./api";
import { MEDIA_COPY } from "./copy";

export interface MediaViewProps {
  locale: Lang;
  items: SkuMedia[];
  client?: MediaClient | undefined;
  onUpdated?: ((item: SkuMedia) => void) | undefined;
}

const RIGHTS_OPTIONS: readonly MediaRightsState[] = [
  "UNKNOWN",
  "VERIFIED_OWNED",
  "VERIFIED_SUPPLIER_LICENSE",
  "DENIED",
];

const BLOCKER_OPTIONS: readonly MediaAccuracyBlocker[] = [
  "color_mismatch",
  "accessory_added",
  "qty_mismatch",
  "spec_mismatch",
  "ai_altered_content",
];

function MediaCard({
  item,
  locale,
  client,
  onUpdated,
}: {
  item: SkuMedia;
  locale: Lang;
  client?: MediaClient | undefined;
  onUpdated?: ((updated: SkuMedia) => void) | undefined;
}) {
  const t = MEDIA_COPY[locale];
  const [rights, setRights] = useState<MediaRightsState>(item.rights_state);
  const [blocker, setBlocker] = useState<MediaAccuracyBlocker>(item.accuracy_blocker ?? "color_mismatch");
  const [altTj, setAltTj] = useState<string>(item.alt_tj ?? "");
  const [altRu, setAltRu] = useState<string>(item.alt_ru ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const hasExplicitRights = rights === "VERIFIED_OWNED" || rights === "VERIFIED_SUPPLIER_LICENSE";
  async function submitReview(approve: boolean) {
    if (!client || (approve && !hasExplicitRights)) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await client.review(
        item.id,
        approve
          ? {
              expected_revision: item.revision,
              rights_state: rights,
              accuracy_state: "APPROVED",
              accuracy_blocker: null,
              alt_tj: altTj.trim() || null,
              alt_ru: altRu.trim() || null,
            }
          : {
              expected_revision: item.revision,
              rights_state: rights,
              accuracy_state: "MISMATCHED",
              accuracy_blocker: blocker,
            },
        client.newKey(),
      );
      onUpdated?.(updated);
      setNotice(t.saved);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article
      className="space-y-3 rounded-lg border border-divider bg-card-surface p-4"
      data-media-id={item.id}
      data-media-status={item.status}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-sm font-medium text-ink">
            {t.evidenceLabel}: <span className="font-mono text-xs">{item.evidence_id}</span>
          </p>
          {item.source_id !== null && item.source_material_revision !== null && (
            <p className="text-xs text-muted">
              {t.sourceRevisionLabel}: <span className="font-mono">{item.source_id}</span> r{item.source_material_revision}
            </p>
          )}
        </div>
        <span
          className={`rounded-md border px-2 py-0.5 text-xs font-medium ${
            item.status === "BLOCKED"
              ? "border-cinnabar-dark text-cinnabar-dark"
              : "border-divider bg-paper text-ink"
          }`}
        >
          {t.statusLabels[item.status]}
        </span>
      </div>

      {item.public_renderable && item.webp_width !== null && item.webp_height !== null ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-divider bg-paper px-3 py-2 text-xs text-ink">
          <span className="font-medium">
            {t.squareWebpReady} ({item.webp_width}×{item.webp_height})
          </span>
          {item.preserved_rgb !== null && (
            <span className="inline-flex items-center gap-1.5 text-muted">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 rounded-sm border border-divider"
                style={{ backgroundColor: item.preserved_rgb }}
              />
              {t.preservedColorLabel}: <span className="font-mono">{item.preserved_rgb}</span>
            </span>
          )}
        </div>
      ) : (
        <div className="rounded-md border border-cinnabar-dark/40 bg-paper px-3 py-2 text-xs">
          <p className="font-medium text-cinnabar-dark">
            {t.publicBlockedNote}
            {item.accuracy_blocker !== null ? ` — ${t.blockerLabels[item.accuracy_blocker]}` : ""}
          </p>
          <p className="mt-0.5 text-muted">{t.evidencePreservedNote}</p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs text-muted">
          <span className="block font-medium text-ink">{t.rightsLabel}</span>
          <select
            className="w-full rounded-md border border-divider bg-paper px-2.5 py-1.5 text-sm text-ink"
            value={rights}
            onChange={(e) => setRights(e.target.value as MediaRightsState)}
          >
            {RIGHTS_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {t.rightsLabels[r]}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs text-muted">
          <span className="block font-medium text-ink">{t.blockerLabel}</span>
          <select
            className="w-full rounded-md border border-divider bg-paper px-2.5 py-1.5 text-sm text-ink"
            value={blocker}
            onChange={(e) => setBlocker(e.target.value as MediaAccuracyBlocker)}
          >
            {BLOCKER_OPTIONS.map((b) => (
              <option key={b} value={b}>
                {t.blockerLabels[b]}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs text-muted">
          <span className="block font-medium text-ink">{t.altTjLabel}</span>
          <input
            type="text"
            className="w-full rounded-md border border-divider bg-paper px-2.5 py-1.5 text-sm text-ink"
            value={altTj}
            onChange={(e) => setAltTj(e.target.value)}
          />
        </label>

        <label className="space-y-1 text-xs text-muted">
          <span className="block font-medium text-ink">{t.altRuLabel}</span>
          <input
            type="text"
            className="w-full rounded-md border border-divider bg-paper px-2.5 py-1.5 text-sm text-ink"
            value={altRu}
            onChange={(e) => setAltRu(e.target.value)}
          />
        </label>
      </div>

      {item.exact_color !== null && (
        <p className="text-xs text-muted">
          {t.colorLabel}: <span className="font-medium text-ink">{item.exact_color}</span>
        </p>
      )}

      {notice !== null && <p className="text-xs text-ink">{notice}</p>}

      {client && (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy || !hasExplicitRights} onClick={() => void submitReview(true)}>
            {busy ? t.saving : t.approveButton}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void submitReview(false)}>
            {t.blockButton}
          </Button>
        </div>
      )}
    </article>
  );
}

export function MediaView({ locale, items, client, onUpdated }: MediaViewProps) {
  const t = MEDIA_COPY[locale];

  return (
    <section aria-labelledby="media-review-heading" className="space-y-4">
      <header className="space-y-1">
        <h2 id="media-review-heading" className="text-lg font-semibold text-ink">
          {t.title}
        </h2>
        <p className="text-sm text-muted">{t.subtitle}</p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-lg border border-divider bg-card-surface p-4 text-sm text-muted">
          {t.empty}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <MediaCard key={item.id} item={item} locale={locale} client={client} onUpdated={onUpdated} />
          ))}
        </div>
      )}
    </section>
  );
}
