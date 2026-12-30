// Step 16.1: Uzbek Cyrillic admin controls for creating, updating, pausing,
// inspecting attribution summary, and exporting SVG/PNG print files for public QR links.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

export interface ManagedPublicLink {
  readonly id: string;
  readonly slug: string;
  readonly targetKind: "product" | "batch" | "catalog" | "hsk_level" | "order_entry";
  readonly printGroupRef: string | null;
  readonly productId: string | null;
  readonly destination: string;
  readonly source: string | null;
  readonly medium?: string | null | undefined;
  readonly campaignRef?: string | null | undefined;
  readonly packagingRightsVerified: boolean;
  readonly rightsEvidenceRef?: string | null | undefined;
  readonly state: "ACTIVE" | "PAUSED";
  readonly revision: number;
}

export const linkSummaryReadSchema = z.object({
  summary: z.object({
    qrScans: z.number().int().min(0),
    shortVisits: z.number().int().min(0),
    pausedVisits: z.number().int().min(0),
    purchasesInferredFromScans: z.literal(0),
    entitlementsGrantedFromScans: z.literal(0),
  }),
  revisions: z.array(
    z.object({
      id: z.string(),
      revision: z.number().int().positive(),
      next_destination: z.string(),
      next_state: z.enum(["ACTIVE", "PAUSED"]),
      reason: z.string().nullable(),
      changed_at: z.string(),
    }),
  ),
});

export type LinkSummaryData = z.infer<typeof linkSummaryReadSchema>;

const TARGET_LABELS = {
  product: "Товар саҳифаси",
  batch: "Партия",
  catalog: "Каталог",
  hsk_level: "HSK даражаси",
  order_entry: "Буюртма сўрови",
} as const;

function linkErrorMessage(code: string | null): string {
  switch (code) {
    case "state_conflict":
      return "Бу slug аллақачон банд ёки чоп этиш шартлари бажарилмаган.";
    case "revision_conflict":
      return "Код бошқа амал билан янгиланган. Саҳифани янгилаб қайта урининг.";
    case "not_found":
      return "Товар ёки код топилмади.";
    case "invalid_request":
      return "Slug (камида 3 белги) ва рухсат этилган ички саҳифа йўлини текширинг.";
    default:
      return "Амал бажарилмади. Қайта урининг.";
  }
}

export function CreatePublicLinkCard({
  defaultProductId,
  onCreated,
}: {
  readonly defaultProductId?: string | undefined;
  readonly onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [slug, setSlug] = useState("");
  const [targetKind, setTargetKind] = useState<ManagedPublicLink["targetKind"]>(
    defaultProductId ? "product" : "product",
  );
  const [destination, setDestination] = useState("/p/");
  const [productId, setProductId] = useState(defaultProductId ?? "");
  const [printGroupRef, setPrintGroupRef] = useState("");
  const [source, setSource] = useState("qr_insert");
  const [campaignRef, setCampaignRef] = useState("");
  const [rightsVerified, setRightsVerified] = useState(false);
  const [rightsEvidenceRef, setRightsEvidenceRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/links", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          slug: slug.trim(),
          target_kind: targetKind,
          destination: destination.trim(),
          product_id: productId.trim() || null,
          print_group_ref: printGroupRef.trim() || null,
          source: source.trim() || null,
          campaign_ref: campaignRef.trim() || null,
          packaging_rights_verified: rightsVerified,
          rights_evidence_ref: rightsEvidenceRef.trim() || null,
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      const payload = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      if (!res.ok) {
        setError(linkErrorMessage(payload?.error?.code ?? null));
        return;
      }
      setNotice("Янги QR / қисқа ҳавола яратилди.");
      setSlug("");
      setPrintGroupRef("");
      setCampaignRef("");
      setRightsEvidenceRef("");
      setOpen(false);
      onCreated();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <section data-testid="qr-create-section" className="mt-4 rounded-2xl bg-paper-raised p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">Янги QR ёки қисқа ҳавола</h2>
        {!open && (
          <Button type="button" onClick={() => { setOpen(true); setError(null); setNotice(null); }}>
            Янги код яратиш
          </Button>
        )}
      </div>
      {notice && <p role="status" className="mt-2 text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm font-medium text-cinnabar-dark">{error}</p>}
      {open && (
        <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3 rounded-xl border border-divider bg-paper p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Slug (/q/...)
              <input type="text" required minLength={3} maxLength={48} value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="hsk3-pack-01" className={field} />
            </label>
            <label className="block text-sm font-medium">
              Тури
              <select className={field} value={targetKind} onChange={(e) => setTargetKind(e.target.value as ManagedPublicLink["targetKind"])}>
                {(Object.keys(TARGET_LABELS) as ManagedPublicLink["targetKind"][]).map((k) => (
                  <option key={k} value={k}>{TARGET_LABELS[k]}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium sm:col-span-2">
              Ички саҳифа йўли (фақат Shop)
              <input type="text" required value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="/p/hsk-3-kitob" className={field} />
            </label>
            <label className="block text-sm font-medium">
              Товар ID (ихтиёрий)
              <input type="text" value={productId} onChange={(e) => setProductId(e.target.value)} placeholder="prd_..." className={field} />
            </label>
            <label className="block text-sm font-medium">
              Партия / чоп гуруҳи (ихтиёрий)
              <input type="text" value={printGroupRef} onChange={(e) => setPrintGroupRef(e.target.value)} placeholder="lot-01" className={field} />
            </label>
            <label className="block text-sm font-medium">
              Манба (ихтиёрий)
              <input type="text" value={source} onChange={(e) => setSource(e.target.value)} placeholder="qr_insert" className={field} />
            </label>
            <label className="block text-sm font-medium">
              Кампания белгиси (ихтиёрий)
              <input type="text" value={campaignRef} onChange={(e) => setCampaignRef(e.target.value)} placeholder="print-2027-q1" className={field} />
            </label>
            <label className="block text-sm font-medium sm:col-span-2">
              Қадоқ рухсати далили (ихтиёрий)
              <input type="text" value={rightsEvidenceRef} onChange={(e) => setRightsEvidenceRef(e.target.value)} placeholder="ev_..." className={field} />
            </label>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={rightsVerified} onChange={(e) => setRightsVerified(e.target.checked)} />
            Қадоққа қўйиш рухсати тасдиқланган
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Яратилмоқда..." : "Кодни сақлаш"}
            </Button>
            <Button type="button" disabled={busy} onClick={() => setOpen(false)}>
              Бекор қилиш
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

export function SelectedLinkControlsView({
  item,
  summaryData,
  onChanged,
}: {
  readonly item: ManagedPublicLink;
  readonly summaryData: LinkSummaryData | null;
  readonly onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [destination, setDestination] = useState(item.destination);
  const [rightsVerified, setRightsVerified] = useState(item.packagingRightsVerified);
  const [rightsEvidenceRef, setRightsEvidenceRef] = useState(item.rightsEvidenceRef ?? "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lock = useRef(false);
  const downloadAbort = useRef<AbortController | null>(null);

  useEffect(() => () => downloadAbort.current?.abort(), []);

  async function patchLink(body: Record<string, unknown>, label: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/owner/links/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ expected_revision: item.revision, ...body }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      const payload = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      if (!res.ok) {
        setError(linkErrorMessage(payload?.error?.code ?? null));
        return;
      }
      setNotice("Код ҳолати янгиланди.");
      setEditing(false);
      onChanged();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(null);
      lock.current = false;
    }
  }

  async function downloadFormat(format: "svg" | "png") {
    if (downloadAbort.current) return;
    const controller = new AbortController();
    downloadAbort.current = controller;
    setBusy(format);
    setError(null);
    setNotice(null);
    try {
      const accept = format === "svg" ? "image/svg+xml" : "image/png";
      const res = await fetch(`/api/v1/owner/links/${encodeURIComponent(item.id)}/export?format=${format}`, {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
        headers: { Accept: accept },
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Чоп файлини юклаб бўлмади (код фаол ва рухсат тасдиқланган бўлиши керак).");
        return;
      }
      const blob = await res.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `qr-${item.slug}.${format}`;
      document.body.append(a);
      try { a.click(); } finally { a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
      setNotice(`QR ${format.toUpperCase()} юклаб олинди.`);
    } catch {
      if (!controller.signal.aborted) setError("Юклаб олишда хато юз берди.");
    } finally {
      if (downloadAbort.current === controller) downloadAbort.current = null;
      setBusy(null);
    }
  }

  const canExport = item.state === "ACTIVE" && item.packagingRightsVerified;

  return (
    <div data-testid="qr-selected-controls" className="mt-4 space-y-3 border-t border-divider pt-4">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy !== null}
          onClick={() =>
            void patchLink(
              {
                state: item.state === "ACTIVE" ? "PAUSED" : "ACTIVE",
                reason: item.state === "ACTIVE" ? "owner_paused" : "owner_resumed",
              },
              "state",
            )
          }
        >
          {item.state === "ACTIVE" ? "Кодни тўхтатиш" : "Кодни фаоллаштириш"}
        </Button>
        {!editing && (
          <Button type="button" disabled={busy !== null} onClick={() => setEditing(true)}>
            Йўналиш ва рухсатни таҳрирлаш
          </Button>
        )}
        {canExport && (
          <>
            <Button type="button" disabled={busy !== null} onClick={() => void downloadFormat("svg")}>
              QR SVG юклаш
            </Button>
            <Button type="button" disabled={busy !== null} onClick={() => void downloadFormat("png")}>
              QR PNG юклаш
            </Button>
          </>
        )}
      </div>

      {!canExport && (
        <p className="text-xs text-ink-secondary">
          SVG/PNG экспорт учун код фаол ва қадоқ рухсати тасдиқланган бўлиши керак.
        </p>
      )}

      {notice && <p role="status" className="text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="text-sm font-medium text-cinnabar-dark">{error}</p>}

      {editing && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void patchLink(
              {
                destination: destination.trim(),
                packaging_rights_verified: rightsVerified,
                rights_evidence_ref: rightsEvidenceRef.trim() || null,
                reason: reason.trim() || null,
              },
              "edit",
            );
          }}
          className="space-y-3 rounded-xl border border-divider bg-paper p-3 text-sm"
        >
          <label className="block font-medium">
            Ички саҳифа йўли
            <input type="text" required value={destination} onChange={(e) => setDestination(e.target.value)} className={field} />
          </label>
          <label className="block font-medium">
            Қадоқ рухсати далили
            <input type="text" value={rightsEvidenceRef} onChange={(e) => setRightsEvidenceRef(e.target.value)} className={field} />
          </label>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={rightsVerified} onChange={(e) => setRightsVerified(e.target.checked)} />
            Қадоққа қўйиш рухсати тасдиқланган
          </label>
          <label className="block font-medium">
            Ўзгартириш сабаби (ихтиёрий)
            <input type="text" maxLength={240} value={reason} onChange={(e) => setReason(e.target.value)} className={field} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy !== null}>Сақлаш</Button>
            <Button type="button" disabled={busy !== null} onClick={() => setEditing(false)}>Бекор қилиш</Button>
          </div>
        </form>
      )}

      {summaryData && (
        <div data-testid="qr-attribution-summary" className="rounded-xl bg-card-surface p-3 text-sm">
          <h3 className="font-semibold">Киришлар статистикаси</h3>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
            <div>
              <dt className="text-ink-secondary">QR сканлар</dt>
              <dd className="text-base font-bold tabular-nums">{summaryData.summary.qrScans}</dd>
            </div>
            <div>
              <dt className="text-ink-secondary">Қисқа ҳавола</dt>
              <dd className="text-base font-bold tabular-nums">{summaryData.summary.shortVisits}</dd>
            </div>
            <div>
              <dt className="text-ink-secondary">Тўхтатилганда</dt>
              <dd className="text-base font-bold tabular-nums">{summaryData.summary.pausedVisits}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-ink-secondary">
            Скан қилиш харид ёки имтиёз бермайди. Версиялар сони: {summaryData.revisions.length}.
          </p>
        </div>
      )}
    </div>
  );
}

export function SelectedLinkControls({
  item,
  onChanged,
}: {
  readonly item: ManagedPublicLink;
  readonly onChanged: () => void;
}) {
  const summary = useOwnerRead(
    `/api/v1/owner/links/${encodeURIComponent(item.id)}/summary`,
    linkSummaryReadSchema,
    8_000,
  );
  return (
    <>
      <SelectedLinkControlsView
        key={`${item.id}:${item.revision}`}
        item={item}
        summaryData={summary.status === "ready" ? summary.data : null}
        onChanged={() => {
          summary.retry();
          onChanged();
        }}
      />
      {summary.status === "failed" && <OwnerReadMessage lang="tj" uzbek state={summary} rows={1} />}
    </>
  );
}
