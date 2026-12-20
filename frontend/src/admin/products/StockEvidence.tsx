import { StockIntake } from "./StockIntake";
import { useState } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import type { Lang } from "../access/copy";

const quantity = z.number().int().nonnegative();
const kind = z.enum(["intake", "reserve", "release_reserve", "consume", "return_restore", "freeze"]);
const location = z.enum(["dushanbe_warehouse", "china_warehouse", "in_transit", "laklak_warehouse"]);
const ledger = z.object({ counts: z.object({
  lots: quantity, unsupported_lots: quantity, sellable: quantity.nullable(),
  reserved: quantity.nullable(), inbound: quantity.nullable(), damaged: quantity.nullable(),
}), movements: z.array(z.object({ kind, qty: quantity, source_path: z.enum(["automatic", "manual_owner", "a02_4"]),
  occurred_at: z.string(), location })).max(20), more: z.boolean() });
const movement = {
  intake: "Кирим", reserve: "Банд қилинди", release_reserve: "Банддан чиқарилди", consume: "Чиқим",
  return_restore: "Қолдиққа қайтарилди", freeze: "Музлатилди",
} as const;
const place = { dushanbe_warehouse: "Душанбе омбори", china_warehouse: "Хитой омбори", in_transit: "Йўлда", laklak_warehouse: "LakLak омбори" } as const;

export function StockEvidence({ lang, sku }: { lang: Lang; sku: string }) {
  const [open, setOpen] = useState(false);
  return <section className="mt-4 space-y-2">
    <Button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>Қолдиқ ҳаракати</Button>
    {open && <ExactStockEvidence lang={lang} sku={sku} />}
  </section>;
}

function ExactStockEvidence({ lang, sku }: { lang: Lang; sku: string }) {
  const state = useOwnerRead(`/api/v1/owner/skus/${encodeURIComponent(sku)}/stock-ledger`, ledger, 8_000);
  if (state.status !== "ready") return <OwnerReadMessage state={state} lang={lang} rows={2} uzbek />;
  const { counts, movements, more } = state.data;
  const countsShown = [["Сотишга яроқли", counts.sellable], ["Банд қилинган", counts.reserved],
    ["Йўлда", counts.inbound], ["Шикастланган", counts.damaged]] as const;
  return <div className="space-y-3 rounded-xl border border-divider p-4" data-testid="exact-sku-stock-ledger" data-private-evidence>
    <StockIntake sku={sku} changed={state.retry}/>
    {counts.lots === 0 ? <p role="status">Бу товар турига омбор партияси қайд этилмаган.</p> : <dl className="grid grid-cols-2 gap-2 text-sm">
      {countsShown.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{counts.unsupported_lots === counts.lots ? "—" : value ?? "—"}</dd></div>)}
    </dl>}
    {counts.unsupported_lots > 0 && <p className="text-sm">Ҳужжати тасдиқланмаган партиялар қолдиқ жамига киритилмади.</p>}
    <ol className="divide-y divide-divider text-sm">
      {movements.map((entry, index) => <li key={index} className="flex flex-wrap justify-between gap-2 py-2">
        <span>{movement[entry.kind]} · {place[entry.location]}</span>
        <strong>{entry.qty} дона</strong>
      </li>)}
    </ol>
    {more && <p className="text-sm">Энг сўнгги 20 та ҳаракат кўрсатилди.</p>}
  </div>;
}
