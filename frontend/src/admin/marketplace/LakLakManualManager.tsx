// Step 13.3: Uzbek Cyrillic operator controls for manual LakLak marketplace
// fact ingestion and effective-dated commission profiles (PLAN S07.04a).
import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "../../ui/Button";
import { OWNER_SESSION_INVALID_EVENT } from "../access/api";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";

const FACT_KIND_LABELS = {
  intake: "Қабул",
  listing: "Эълон",
  stock: "Қолдиқ ёзуви",
  sale: "Савдо",
  return: "Қайтариш",
  fee: "Комиссия",
  settlement: "Ҳисоб-китоб",
} as const;

const BASIS_LABELS = {
  gross_sale: "Ялпи савдодан",
  net_after_returns: "Қайтаришдан кейинги соф савдодан",
  fixed_per_unit: "Дона бошига қатъий",
} as const;

export const laklakFactsReadSchema = z.object({
  facts: z.array(
    z.object({
      id: z.string(),
      fact_kind: z.enum(["intake", "listing", "stock", "sale", "return", "fee", "settlement"]),
      external_key: z.string(),
      channel: z.string(),
      sku: z.string().nullable(),
      lot_id: z.string().nullable(),
      qty: z.number().int().nullable(),
      gross_amount_minor: z.number().int().nullable(),
      fee_amount_minor: z.number().int().nullable(),
      net_amount_minor: z.number().int().nullable(),
      currency: z.string(),
      listing_url: z.string().nullable(),
      event_at: z.string(),
      evidence_ref: z.string(),
    }),
  ),
});

export const laklakCommissionsReadSchema = z.object({
  profiles: z.array(
    z.object({
      id: z.string(),
      profile_code: z.string(),
      category_key: z.string(),
      rate_bps: z.number().int().nullable(),
      basis: z.enum(["gross_sale", "net_after_returns", "fixed_per_unit"]),
      effective_from: z.string(),
      effective_to: z.string().nullable(),
      evidence_ref: z.string(),
    }),
  ),
});

export type LakLakFactItem = z.infer<typeof laklakFactsReadSchema>["facts"][number];
export type LakLakCommissionItem = z.infer<typeof laklakCommissionsReadSchema>["profiles"][number];

function parseMinor(raw: string): number | null | "invalid" {
  const clean = raw.trim().replace(",", ".");
  if (!clean) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) return "invalid";
  const value = Math.round(Number(clean) * 100);
  return Number.isSafeInteger(value) && value >= 0 ? value : "invalid";
}

function formatMoney(minor: number | null, currency: string): string {
  if (minor === null) return "Номаълум";
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

function formatDate(raw: string): string {
  return Number.isFinite(Date.parse(raw))
    ? new Date(raw).toLocaleString("uz-Cyrl-UZ", { timeZone: "Asia/Dushanbe" })
    : raw;
}

function errorMessage(code: string | null): string {
  switch (code) {
    case "step_up_required":
      return "Бу амал учун дўконнинг ўзида passkey тасдиғи керак.";
    case "invalid_request":
      return "Киритилган майдонларни текширинг.";
    case "paused":
      return "Бу амал вақтинча тўхтатилган.";
    default:
      return "Сақлаб бўлмади. Қайта урининг.";
  }
}

export function LakLakFactsView({
  facts,
  onRecorded,
}: {
  readonly facts: readonly LakLakFactItem[];
  readonly onRecorded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [factKind, setFactKind] = useState<LakLakFactItem["fact_kind"]>("sale");
  const [externalKey, setExternalKey] = useState("");
  const [sku, setSku] = useState("");
  const [qtyRaw, setQtyRaw] = useState("");
  const [grossRaw, setGrossRaw] = useState("");
  const [feeRaw, setFeeRaw] = useState("");
  const [netRaw, setNetRaw] = useState("");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  async function submitFact(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const gross = parseMinor(grossRaw);
    const fee = parseMinor(feeRaw);
    const net = parseMinor(netRaw);
    const qtyTrim = qtyRaw.trim();
    const qty = qtyTrim === "" ? null : /^\d+$/.test(qtyTrim) ? Number.parseInt(qtyTrim, 10) : "invalid";
    if (gross === "invalid" || fee === "invalid" || net === "invalid" || qty === "invalid") {
      setError("Миқдор ва сумма майдонларини тўғри киритинг.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/marketplace/laklak/facts", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": `ll-fact-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          fact_kind: factKind,
          external_key: externalKey.trim(),
          sku: sku.trim() || null,
          qty,
          gross_amount_minor: gross,
          fee_amount_minor: fee,
          net_amount_minor: net,
          event_at: new Date().toISOString(),
          evidence_ref: evidenceRef.trim(),
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      const payload = (await res.json().catch(() => null)) as
        | { duplicate?: boolean; error?: { code?: string } }
        | null;
      if (!res.ok) {
        setError(errorMessage(payload?.error?.code ?? null));
        return;
      }
      setNotice(
        payload?.duplicate
          ? "Бу ташқи калит аввал сақланган — такрорий ёзув яратилмади."
          : "LakLak далили сақланди.",
      );
      setExternalKey("");
      setSku("");
      setQtyRaw("");
      setGrossRaw("");
      setFeeRaw("");
      setNetRaw("");
      setEvidenceRef("");
      setOpen(false);
      onRecorded();
    } catch {
      setError("Тармоқ хатоси. Қайта урининг.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  return (
    <section data-testid="laklak-facts-section" className="mt-4 rounded-2xl bg-paper-raised p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">LakLak тасдиқланган ёзувлари</h2>
        {!open && (
          <Button type="button" onClick={() => { setOpen(true); setError(null); setNotice(null); }}>
            Янги LakLak ёзуви қўшиш
          </Button>
        )}
      </div>
      <p className="mt-1 text-sm text-ink-secondary">
        Қўлда киритилган далиллар ташқи калит бўйича бир марта сақланади; комиссия номаълум бўлса бўш қолдиринг.
      </p>

      {notice && <p role="status" className="mt-3 text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-cinnabar-dark">{error}</p>}

      {open && (
        <form onSubmit={(e) => void submitFact(e)} className="mt-4 space-y-3 rounded-xl border border-divider bg-paper p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Ёзув тури
              <select
                className={field}
                value={factKind}
                onChange={(e) => setFactKind(e.target.value as LakLakFactItem["fact_kind"])}
              >
                {(Object.keys(FACT_KIND_LABELS) as LakLakFactItem["fact_kind"][]).map((k) => (
                  <option key={k} value={k}>{FACT_KIND_LABELS[k]}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Ташқи калит
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={externalKey}
                onChange={(e) => setExternalKey(e.target.value)}
                placeholder="ll-order-2026-001"
                className={field}
              />
            </label>
            <label className="block text-sm font-medium">
              SKU (ихтиёрий)
              <input
                type="text"
                maxLength={64}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="sku_..."
                className={field}
              />
            </label>
            <label className="block text-sm font-medium">
              Миқдор (дона, ихтиёрий)
              <input
                type="text"
                inputMode="numeric"
                value={qtyRaw}
                onChange={(e) => setQtyRaw(e.target.value)}
                placeholder="Номаълум бўлса бўш"
                className={field}
              />
            </label>
            <label className="block text-sm font-medium">
              Ялпи сумма (TJS, ихтиёрий)
              <input
                type="text"
                inputMode="decimal"
                value={grossRaw}
                onChange={(e) => setGrossRaw(e.target.value)}
                placeholder="100.00"
                className={field}
              />
            </label>
            <label className="block text-sm font-medium">
              Комиссия (TJS — номаълум бўлса бўш)
              <input
                type="text"
                inputMode="decimal"
                value={feeRaw}
                onChange={(e) => setFeeRaw(e.target.value)}
                placeholder="Номаълум"
                className={field}
              />
            </label>
            <label className="block text-sm font-medium">
              Соф ўтказма (TJS, ихтиёрий)
              <input
                type="text"
                inputMode="decimal"
                value={netRaw}
                onChange={(e) => setNetRaw(e.target.value)}
                placeholder="93.00"
                className={field}
              />
            </label>
            <label className="block text-sm font-medium">
              Далил ҳаволаси
              <input
                type="text"
                required
                minLength={3}
                maxLength={160}
                value={evidenceRef}
                onChange={(e) => setEvidenceRef(e.target.value)}
                placeholder="stmt-2026-12-30"
                className={field}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Сақланмоқда..." : "Ёзувни сақлаш"}
            </Button>
            <Button type="button" disabled={busy} onClick={() => setOpen(false)}>
              Бекор қилиш
            </Button>
          </div>
        </form>
      )}

      {facts.length === 0 ? (
        <p className="mt-3 text-sm text-ink-secondary">Ҳали қўлда киритилган LakLak ёзуви йўқ.</p>
      ) : (
        <ul className="mt-3 divide-y divide-divider text-sm">
          {facts.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <strong>{FACT_KIND_LABELS[item.fact_kind]}</strong>{" "}
                <span className="text-ink-secondary">· {item.external_key}</span>
                {item.sku && <span className="text-ink-secondary"> · {item.sku}</span>}
                <div className="text-xs text-ink-secondary">
                  {formatDate(item.event_at)} · Далил: {item.evidence_ref}
                </div>
              </div>
              <div className="text-right text-xs tabular-nums">
                {item.qty !== null && <div>Миқдор: {item.qty} дона</div>}
                {item.gross_amount_minor !== null && (
                  <div>Сумма: {formatMoney(item.gross_amount_minor, item.currency)}</div>
                )}
                {item.fact_kind === "sale" && (
                  <div className={item.fee_amount_minor === null ? "font-semibold text-cinnabar-dark" : "text-ink-secondary"}>
                    Комиссия: {item.fee_amount_minor === null ? "Номаълум" : formatMoney(item.fee_amount_minor, item.currency)}
                  </div>
                )}
                {item.fact_kind === "settlement" && item.net_amount_minor !== null && (
                  <div>Ўтказма: {formatMoney(item.net_amount_minor, item.currency)}</div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LakLakCommissionsView({
  profiles,
  onCreated,
}: {
  readonly profiles: readonly LakLakCommissionItem[];
  readonly onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [profileCode, setProfileCode] = useState("");
  const [categoryKey, setCategoryKey] = useState("books");
  const [ratePct, setRatePct] = useState("");
  const [basis, setBasis] = useState<LakLakCommissionItem["basis"]>("gross_sale");
  const [effectiveFrom, setEffectiveFrom] = useState("2027-07-01");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  async function submitProfile(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const rateTrim = ratePct.trim().replace(",", ".");
    let rateBps: number | null = null;
    if (rateTrim !== "") {
      if (!/^\d+(?:\.\d{1,2})?$/.test(rateTrim)) {
        setError("Комиссия фоизини тўғри киритинг (масалан, 5 ёки 7.5).");
        return;
      }
      rateBps = Math.round(Number(rateTrim) * 100);
      if (rateBps < 0 || rateBps > 10000) {
        setError("Комиссия 0% дан 100% гача бўлиши керак.");
        return;
      }
    }
    const isoDate = `${effectiveFrom}T00:00:00.000Z`;
    if (Number.isNaN(Date.parse(isoDate))) {
      setError("Амал қилиш санаси нотўғри.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/owner/marketplace/laklak/commission-profiles", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": `ll-cp-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          profile_code: profileCode.trim(),
          category_key: categoryKey.trim(),
          rate_bps: rateBps,
          basis,
          effective_from: isoDate,
          evidence_ref: evidenceRef.trim(),
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      const payload = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      if (!res.ok) {
        setError(errorMessage(payload?.error?.code ?? null));
        return;
      }
      setNotice("Комиссия профили сақланди.");
      setProfileCode("");
      setRatePct("");
      setEvidenceRef("");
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
    <section data-testid="laklak-commissions-section" className="mt-4 rounded-2xl bg-paper-raised p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Комиссия профиллари</h2>
        {!open && (
          <Button type="button" onClick={() => { setOpen(true); setError(null); setNotice(null); }}>
            Комиссия профили қўшиш
          </Button>
        )}
      </div>
      <p className="mt-1 text-sm text-ink-secondary">
        Ҳар бир тариф санаси билан алоҳида версия сифатида сақланади; ўтган савдоларни қайта ёзмайди.
      </p>

      {notice && <p role="status" className="mt-3 text-sm font-medium text-jade-ink">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-cinnabar-dark">{error}</p>}

      {open && (
        <form onSubmit={(e) => void submitProfile(e)} className="mt-4 space-y-3 rounded-xl border border-divider bg-paper p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">
              Профил коди
              <input type="text" required minLength={2} maxLength={64} value={profileCode} onChange={(e) => setProfileCode(e.target.value)} placeholder="LL-2027-BOOKS" className={field} />
            </label>
            <label className="block text-sm font-medium">
              Тоифа
              <input type="text" required minLength={2} maxLength={64} value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)} className={field} />
            </label>
            <label className="block text-sm font-medium">
              Ставка (% — номаълум бўлса бўш)
              <input type="text" inputMode="decimal" value={ratePct} onChange={(e) => setRatePct(e.target.value)} placeholder="0" className={field} />
            </label>
            <label className="block text-sm font-medium">
              Ҳисоблаш асоси
              <select className={field} value={basis} onChange={(e) => setBasis(e.target.value as LakLakCommissionItem["basis"])}>
                {(Object.keys(BASIS_LABELS) as LakLakCommissionItem["basis"][]).map((b) => (
                  <option key={b} value={b}>{BASIS_LABELS[b]}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              Кучга кириш санаси (UTC)
              <input type="date" required value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className={field} />
            </label>
            <label className="block text-sm font-medium">
              Далил ҳаволаси
              <input type="text" required minLength={3} maxLength={160} value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} placeholder="laklak-tariff-2027" className={field} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Сақланмоқда..." : "Профилни сақлаш"}
            </Button>
            <Button type="button" disabled={busy} onClick={() => setOpen(false)}>
              Бекор қилиш
            </Button>
          </div>
        </form>
      )}

      {profiles.length === 0 ? (
        <p className="mt-3 text-sm text-ink-secondary">Комиссия профили ҳали қўшилмаган.</p>
      ) : (
        <ul className="mt-3 divide-y divide-divider text-sm">
          {profiles.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <strong>{p.profile_code}</strong>{" "}
                <span className="text-ink-secondary">· {p.category_key} · {BASIS_LABELS[p.basis]}</span>
                <div className="text-xs text-ink-secondary">
                  Бошланиши: {formatDate(p.effective_from)} · Далил: {p.evidence_ref}
                </div>
              </div>
              <strong className="tabular-nums">
                {p.rate_bps === null ? "Номаълум" : `${(p.rate_bps / 100).toFixed(2)}%`}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LakLakManualManager({ onSummaryRefresh }: { readonly onSummaryRefresh: () => void }) {
  const facts = useOwnerRead("/api/v1/owner/marketplace/laklak/facts", laklakFactsReadSchema, 8_000);
  const profiles = useOwnerRead("/api/v1/owner/marketplace/laklak/commission-profiles", laklakCommissionsReadSchema, 8_000);

  return (
    <>
      {facts.status === "ready" ? (
        <LakLakFactsView
          facts={facts.data.facts}
          onRecorded={() => {
            facts.retry();
            onSummaryRefresh();
          }}
        />
      ) : facts.status === "failed" ? (
        <section className="mt-4 rounded-2xl bg-paper-raised p-5">
          <OwnerReadMessage lang="tj" uzbek state={facts} rows={2} />
        </section>
      ) : null}

      {profiles.status === "ready" ? (
        <LakLakCommissionsView profiles={profiles.data.profiles} onCreated={profiles.retry} />
      ) : profiles.status === "failed" ? (
        <section className="mt-4 rounded-2xl bg-paper-raised p-5">
          <OwnerReadMessage lang="tj" uzbek state={profiles} rows={1} />
        </section>
      ) : null}
    </>
  );
}
