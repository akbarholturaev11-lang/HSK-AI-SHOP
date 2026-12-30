// Step 14.2: Uzbek Cyrillic A06.1 Shop finance summary card and owner-only
// redacted CSV export control (PLAN S11.04a, S08.04b, S08.04c).
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

export const shopFinanceSummarySchema = z.object({
  from: z.string(),
  to: z.string(),
  unverified_proof_count: z.number().int().min(0),
  report: z.object({
    period: z.enum(["today", "week", "month"]),
    channel: z.enum(["all", "laklak", "china_aggregate", "china_catalog", "custom_agency"]),
    currency: z.string(),
    factCount: z.number().int().min(0),
    partial: z.boolean(),
    recognizedRevenueMinor: z.number().int(),
    recognizedCostMinor: z.number().int().nullable(),
    netProfitMinor: z.number().int().nullable(),
    ownerTimeCostMinor: z.number().int().nullable(),
    ownerTimeDeductedMinor: z.number().int(),
    economicProfitMinor: z.number().int().nullable(),
    cashBalanceMinor: z.number().int(),
    liabilitiesMinor: z.number().int(),
    receivablesMinor: z.number().int(),
    inventoryValueMinor: z.number().int(),
  }),
});

export type ShopFinanceSummaryData = z.infer<typeof shopFinanceSummarySchema>;

const CHANNELS = [
  { id: "all", label: "Барчаси" },
  { id: "custom_agency", label: "Буюртма (агент)" },
  { id: "china_catalog", label: "Хитой каталоги" },
  { id: "laklak", label: "LakLak" },
] as const;

type ChannelId = (typeof CHANNELS)[number]["id"];

function money(minor: number | null, currency: string): string {
  if (minor === null) return "Номаълум";
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function ShopFinanceSummaryCard({
  data,
  channel,
  onChannelChange,
  onExportCsv,
  exporting,
  exportError,
}: {
  readonly data: ShopFinanceSummaryData;
  readonly channel: ChannelId;
  readonly onChannelChange: (next: ChannelId) => void;
  readonly onExportCsv: () => void;
  readonly exporting: boolean;
  readonly exportError: string | null;
}) {
  const r = data.report;

  return (
    <section data-testid="shop-finance-summary" className="mt-4 rounded-2xl bg-paper-raised px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Shop молиявий хулосаси</h2>
        <Button type="button" disabled={exporting} onClick={onExportCsv}>
          {exporting ? "Тайёрланмоқда..." : "CSV юклаб олиш"}
        </Button>
      </div>

      <div role="group" aria-label="Йўналиш" className="mt-3 flex gap-2 overflow-x-auto" data-admin-no-swipe>
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-pressed={channel === c.id}
            onClick={() => onChannelChange(c.id)}
            className={`min-h-10 shrink-0 rounded-lg px-3 text-sm font-semibold ${
              channel === c.id ? "bg-ink text-paper-raised" : "bg-card-surface text-ink-secondary"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {exportError && (
        <p role="alert" className="mt-2 text-sm font-medium text-cinnabar-dark">
          {exportError}
        </p>
      )}

      {r.partial && (
        <p role="status" className="mt-3 rounded-lg bg-gold-soft px-3 py-2 text-xs text-gold-ink">
          Ҳисобот тўлиқ эмас: айрим ёзувларнинг далили текширилмоқда ({data.unverified_proof_count} та).
        </p>
      )}

      {r.factCount === 0 ? (
        <p className="mt-3 text-sm text-ink-secondary">Танланган давр ва йўналишда тасдиқланган Shop ёзуви йўқ.</p>
      ) : (
        <dl className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-sm">
          <div className="rounded-xl bg-card-surface p-3">
            <dt className="text-xs text-ink-secondary">Тан олинган тушум</dt>
            <dd className="mt-1 font-bold tabular-nums">{money(r.recognizedRevenueMinor, r.currency)}</dd>
          </div>
          <div className="rounded-xl bg-card-surface p-3">
            <dt className="text-xs text-ink-secondary">Тасдиқланган харажат</dt>
            <dd className="mt-1 font-bold tabular-nums">{money(r.recognizedCostMinor, r.currency)}</dd>
          </div>
          <div className="rounded-xl bg-card-surface p-3">
            <dt className="text-xs text-ink-secondary">Соф фойда</dt>
            <dd className="mt-1 font-bold tabular-nums">{money(r.netProfitMinor, r.currency)}</dd>
          </div>
          <div className="rounded-xl bg-card-surface p-3">
            <dt className="text-xs text-ink-secondary">Нақд пул ҳаракати</dt>
            <dd className="mt-1 font-bold tabular-nums">{money(r.cashBalanceMinor, r.currency)}</dd>
          </div>
          <div className="rounded-xl bg-card-surface p-3">
            <dt className="text-xs text-ink-secondary">Мижоз олдидаги мажбурият</dt>
            <dd className="mt-1 font-bold tabular-nums">{money(r.liabilitiesMinor, r.currency)}</dd>
          </div>
          <div className="rounded-xl bg-card-surface p-3">
            <dt className="text-xs text-ink-secondary">Олиниши керак / Омбор</dt>
            <dd className="mt-1 font-bold tabular-nums">
              {money(r.receivablesMinor, r.currency)} · {money(r.inventoryValueMinor, r.currency)}
            </dd>
          </div>
          {r.ownerTimeCostMinor !== null && (
            <div className="rounded-xl bg-card-surface p-3 sm:col-span-2 lg:col-span-3">
              <dt className="text-xs text-ink-secondary">Эганинг иш вақти инобатга олинган иқтисодий фойда</dt>
              <dd className="mt-1 font-bold tabular-nums">
                {money(r.economicProfitMinor, r.currency)}{" "}
                <span className="font-normal text-ink-secondary">
                  (иш вақти: {money(r.ownerTimeCostMinor, r.currency)})
                </span>
              </dd>
            </div>
          )}
        </dl>
      )}
      <p className="mt-3 text-xs text-ink-secondary">
        CSV файлида мижоз телефонлари, карта рақамлари ва шахсий манзиллар чиқарилмайди.
      </p>
    </section>
  );
}

export function ShopFinanceSummary({ period }: { readonly period: "today" | "week" | "month" }) {
  const [channel, setChannel] = useState<ChannelId>("all");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const activeExport = useRef<AbortController | null>(null);

  useEffect(() => () => activeExport.current?.abort(), []);

  const state = useOwnerRead(
    `/api/v1/owner/finance/shop-summary?period=${period}&channel=${channel}&currency=TJS`,
    shopFinanceSummarySchema,
    12_000,
  );

  async function downloadCsv() {
    if (activeExport.current) return;
    const controller = new AbortController();
    activeExport.current = controller;
    setExporting(true);
    setExportError(null);
    try {
      const res = await fetch(
        `/api/v1/owner/finance/export?period=${period}&channel=${channel}&currency=TJS`,
        {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
          headers: { Accept: "text/csv" },
        },
      );
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setExportError("CSV файлини юклаб бўлмади.");
        return;
      }
      const blob = await res.blob();
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `shop-finance-${period}-${channel}.csv`;
      document.body.append(a);
      try { a.click(); } finally { a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30_000); }
    } catch {
      if (!controller.signal.aborted) setExportError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      if (activeExport.current === controller) activeExport.current = null;
      setExporting(false);
    }
  }

  if (state.status === "ready") {
    return (
      <ShopFinanceSummaryCard
        data={state.data}
        channel={channel}
        onChannelChange={setChannel}
        onExportCsv={() => void downloadCsv()}
        exporting={exporting}
        exportError={exportError}
      />
    );
  }
  if (state.status === "failed") {
    return (
      <section className="mt-4 rounded-2xl bg-paper-raised px-6 py-5">
        <OwnerReadMessage lang="tj" uzbek state={state} rows={2} />
      </section>
    );
  }
  return null;
}
