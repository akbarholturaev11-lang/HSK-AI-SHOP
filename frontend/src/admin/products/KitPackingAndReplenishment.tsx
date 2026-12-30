// Admin UI for kit composition, potential-vs-physical packing (S06.01c),
// and pure advisory stock replenishment (S09.05a / S09.05b). Uzbek Cyrillic operator UI.
import { useRef, useState, type FormEvent } from "react";
import { OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../access/api";
import type { Lang } from "../access/copy";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

export const bundleReadSchema = z.object({
  sku_id: z.string(),
  sku_revision: z.number().int().positive(),
  composition: z.object({
    bundleSkuId: z.string(),
    version: z.number().int().positive(),
    components: z.array(z.object({ skuId: z.string(), quantity: z.number().int().positive() })),
  }).nullable(),
  potential: z.object({
    potentialAssemblyKits: z.number().int().nonnegative(),
    isPhysicalStock: z.literal(false),
    sellableAsMarketplaceKit: z.literal(false),
    componentFreeUnits: z.record(z.string(), z.number().int().nonnegative()),
  }).nullable(),
  pack_history: z.array(z.object({
    id: z.string(),
    qty_initial: z.number().int().positive(),
    qty_available: z.number().int().nonnegative(),
    unit_cost_minor: z.number().int().nonnegative(),
    currency: z.string(),
    location: z.string(),
    intake_at: z.string(),
    evidence_ref: z.string(),
  })),
});
export type BundleRead = z.infer<typeof bundleReadSchema>;

export const replenishmentReadSchema = z.object({
  sku_id: z.string(),
  observed_window_days: z.number().int().positive(),
  suggestion: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ok"),
      sku: z.string(),
      dailyDemand: z.number(),
      leadDays: z.number().int().nonnegative(),
      safetyDays: z.number().int().nonnegative(),
      reviewDays: z.number().int().nonnegative(),
      ropUnits: z.number().int().nonnegative(),
      targetUnits: z.number().int().nonnegative(),
      positionUnits: z.number().int(),
      rawSuggestionQty: z.number().int().nonnegative(),
      boundedSuggestionQty: z.number().int().nonnegative(),
      belowRop: z.boolean(),
      constraintNotes: z.array(z.string()),
      principalGoodsExcluded: z.literal(true),
      autoBuyTriggered: z.literal(false),
    }),
    z.object({
      status: z.literal("unknown"),
      sku: z.string(),
      reason: z.string(),
      rawSuggestionQty: z.null(),
      boundedSuggestionQty: z.null(),
      principalGoodsExcluded: z.literal(true),
      autoBuyTriggered: z.literal(false),
    }),
  ]),
});
export type ReplenishmentRead = z.infer<typeof replenishmentReadSchema>;

const CONSTRAINT_LABELS: Readonly<Record<string, string>> = {
  blocked_margin_below_floor: "Маржа меъёридан паст — харид тўхтатилди",
  raised_to_moq: "Таъминкунанда MOQ меъёрига кўтарилди",
  capped_by_owner_capacity: "Эганинг бўш маблағи билан чекланди",
  below_moq_after_capacity_cap: "Бўш маблағ MOQ дан кам",
  initial_kit_optional: "Бошланғич тўплам ихтиёрий",
};

export function KitPackingCard({ data, onPacked }: { readonly data: BundleRead; readonly onPacked: () => void }) {
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState("1");
  const [location, setLocation] = useState<"dushanbe_warehouse" | "china_warehouse">("dushanbe_warehouse");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const opKey = useRef(newOperationKey());
  const packKey = useRef(`pk_${newOperationKey().slice(0, 12)}`);
  const lock = useRef(false);

  if (data.composition === null) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const kitQty = Number(qty);
    if (!Number.isSafeInteger(kitQty) || kitQty < 1 || kitQty > 1000) {
      setError("Миқдорни тўғри киритинг.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch(`/api/v1/owner/skus/${encodeURIComponent(data.sku_id)}/stock-ledger/pack`, {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          [OPERATION_KEY_HEADER]: opKey.current,
        },
        body: JSON.stringify({
          pack_key: packKey.current,
          kit_qty: kitQty,
          location,
          occurred_at: new Date().toISOString(),
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { missing_sku?: string; required_qty?: number; available_qty?: number } | null;
        if (body?.missing_sku) {
          setError(`Компонент етишмайди (${body.missing_sku}): керак ${String(body.required_qty ?? 0)}, мавжуд ${String(body.available_qty ?? 0)} дона.`);
        } else {
          setError("Комплектлаш бажарилмади. Қолдиқ ва ҳолатни текширинг.");
        }
        return;
      }
      opKey.current = newOperationKey();
      packKey.current = `pk_${newOperationKey().slice(0, 12)}`;
      setOpen(false);
      setSaved(true);
      onPacked();
    } catch {
      setError("Тармоқ хатоси. Ўша маълумот билан қайта урининг.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 border-t border-divider pt-3 text-sm" data-testid="kit-packing-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Тўплам таркиби (v{data.composition.version})</h3>
        {data.potential && (
          <span className="text-ink-secondary" data-testid="potential-kits-count">
            Потенциал йиғиш: <strong>{data.potential.potentialAssemblyKits} дона</strong>
          </span>
        )}
      </div>
      <p className="text-xs text-ink-secondary">
        Потенциал йиғиш жисмоний омбор қолдиғи эмас ва алоҳида сотувга чиқарилмайди.
      </p>
      <ul className="divide-y divide-divider">
        {data.composition.components.map((comp) => (
          <li key={comp.skuId} className="flex flex-wrap justify-between gap-2 py-1.5">
            <span className="break-all">{comp.skuId}</span>
            <span>
              {comp.quantity} дона / тўплам
              {data.potential ? ` · бўш: ${String(data.potential.componentFreeUnits[comp.skuId] ?? 0)}` : ""}
            </span>
          </li>
        ))}
      </ul>

      {saved && <p role="status">Жисмоний тўплам омбор киримига ёзилди.</p>}
      {error && <p role="alert" className="text-cinnabar-dark">{error}</p>}

      {open ? (
        <form className="space-y-2 rounded-lg border border-divider p-3" onSubmit={(e) => void submit(e)}>
          <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
            <label>
              Йиғиладиган тўплам сони
              <input
                type="number"
                required
                min={1}
                max={1000}
                className={field}
                value={qty}
                onChange={(e) => {
                  opKey.current = newOperationKey();
                  packKey.current = `pk_${newOperationKey().slice(0, 12)}`;
                  setQty(e.target.value);
                }}
              />
            </label>
            <label>
              Омбор
              <select
                className={field}
                value={location}
                onChange={(e) => setLocation(e.target.value as "dushanbe_warehouse" | "china_warehouse")}
              >
                <option value="dushanbe_warehouse">Душанбе омбори</option>
                <option value="china_warehouse">Хитой омбори</option>
              </select>
            </label>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" pending={busy}>Жисмоний комплектлаш</Button>
            <Button type="button" disabled={busy} onClick={() => setOpen(false)}>Бекор қилиш</Button>
          </div>
        </form>
      ) : (
        <Button type="button" onClick={() => { setSaved(false); setOpen(true); }}>
          Тўплам комплектлаш
        </Button>
      )}

      {data.pack_history.length > 0 && (
        <ul className="divide-y divide-divider text-xs text-ink-secondary">
          {data.pack_history.map((lot) => (
            <li key={lot.id} className="flex flex-wrap justify-between gap-2 py-1">
              <span>{lot.evidence_ref}</span>
              <span>{lot.qty_available}/{lot.qty_initial} дона</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ReplenishmentCard({ data }: { readonly data: ReplenishmentRead }) {
  const s = data.suggestion;
  return (
    <section className="space-y-2 border-t border-divider pt-3 text-sm" data-testid="replenishment-advisory">
      <h3 className="font-semibold">Захирани тўлдириш тавсияси</h3>
      {s.status === "unknown" ? (
        <p className="text-ink-secondary">
          Тасдиқланган сотув ва омбор кунлари етарли эмас — тавсия ҳисобланмади. Автоматик харид йўқ.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2">
            <div><dt className="text-ink-secondary">Қайта буюртма нуқтаси (ROP)</dt><dd className="font-semibold">{s.ropUnits} дона</dd></div>
            <div><dt className="text-ink-secondary">Мақсадли захира</dt><dd className="font-semibold">{s.targetUnits} дона</dd></div>
            <div><dt className="text-ink-secondary">Жорий позиция</dt><dd className="font-semibold">{s.positionUnits} дона</dd></div>
            <div><dt className="text-ink-secondary">Тавсия миқдори</dt><dd className="font-semibold">{s.boundedSuggestionQty} дона</dd></div>
          </dl>
          {s.constraintNotes.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-ink-secondary">
              {s.constraintNotes.map((note) => (
                <li key={note}>{CONSTRAINT_LABELS[note] ?? note}</li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-secondary">
            Фақат Shop мулки асосидаги тавсия. Автоматик харид амалга оширилмайди.
          </p>
        </>
      )}
    </section>
  );
}

export function KitPackingAndReplenishment({ lang, sku, onChanged }: { readonly lang: Lang; readonly sku: string; readonly onChanged: () => void }) {
  const bundle = useOwnerRead(`/api/v1/owner/skus/${encodeURIComponent(sku)}/bundle`, bundleReadSchema, 8_000);
  const replenish = useOwnerRead(`/api/v1/owner/skus/${encodeURIComponent(sku)}/replenishment`, replenishmentReadSchema, 8_000);

  return (
    <div className="space-y-3">
      {bundle.status === "ready" ? (
        <KitPackingCard
          data={bundle.data}
          onPacked={() => {
            bundle.retry();
            replenish.retry();
            onChanged();
          }}
        />
      ) : bundle.status === "failed" ? (
        <OwnerReadMessage state={bundle} lang={lang} rows={1} uzbek />
      ) : null}

      {replenish.status === "ready" ? (
        <ReplenishmentCard data={replenish.data} />
      ) : replenish.status === "failed" ? (
        <OwnerReadMessage state={replenish} lang={lang} rows={1} uzbek />
      ) : null}
    </div>
  );
}
