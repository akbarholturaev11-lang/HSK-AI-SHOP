import { useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../../../ui/Button";
import { newOperationKey, OWNER_SESSION_INVALID_EVENT } from "../../access/api";
import { OwnerReadMessage, useOwnerRead } from "../../OwnerReadSections";

const rateRowSchema = z
  .object({
    currency: z.enum(["CNY", "USD"]),
    rate_micros: z.number().int().positive(),
    observed_at: z.string(),
    expires_at: z.string(),
    bank: z.string().nullable().optional(),
  })
  .strict();

const envelopeSchema = z.object({ rates: z.array(rateRowSchema) }).strict();

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;
const BANK_NAMES: Record<string, string> = { alif: "Алиф", dc: "Душанбе Сити" };

function formatDate(raw: string): string {
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("uz-Cyrl-UZ", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Dushanbe",
  }).format(ms);
}

export function ExchangeRatesPanel({ editable = false }: { editable?: boolean }) {
  const read = useOwnerRead("/api/v1/owner/finance/rates", envelopeSchema, 10_000);
  const [open, setOpen] = useState(false);
  const [currency, setCurrency] = useState<"CNY" | "USD">("CNY");
  const [rateValue, setRateValue] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const doc = useRef<{ file: File; key: string; ref: string | null } | null>(null);

  const rates = read.status === "ready" ? read.data.rates : [];
  const bankFreshCny = rates.some(
    (item) =>
      item.currency === "CNY" &&
      Boolean(item.bank) &&
      Number.isFinite(Date.parse(item.observed_at)) &&
      Date.now() - Date.parse(item.observed_at) < 86_400_000,
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    const clean = rateValue.trim().replace(",", ".");
    const rateMicros = /^\d{1,3}(\.\d{1,6})?$/.test(clean) ? Math.round(Number(clean) * 1_000_000) : 0;
    if (rateMicros < 10_000 || !file || !PHOTO_TYPES.includes(file.type) || file.size > MAX_BYTES) {
      setError("Тўғри курс ва курс кўринган расмни (JPG/PNG/WebP) танланг.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      if (doc.current?.file !== file) doc.current = { file, key: newOperationKey(), ref: null };
      if (!doc.current.ref) {
        const up = await fetch("/api/v1/owner/evidence?kind=supplier_document", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          body: file,
          headers: { "Content-Type": file.type, [OPERATION_KEY_HEADER]: doc.current.key },
        });
        if (up.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if (!up.ok) {
          setError("Далил расмини юклаб бўлмади.");
          return;
        }
        doc.current.ref = evidenceRecordSchema.parse(await up.json()).id;
      }
      const res = await fetch("/api/v1/owner/finance/rates", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          [OPERATION_KEY_HEADER]: newOperationKey(),
        },
        body: JSON.stringify({
          currency,
          rate_micros: rateMicros,
          evidence_ref: doc.current.ref,
          observed_at: new Date(Date.now() - 60_000).toISOString(),
        }),
      });
      if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
      if (!res.ok) {
        setError("Курсни сақлаб бўлмади.");
        return;
      }
      setOpen(false);
      setRateValue("");
      setFile(null);
      setStatus("Валюта курси 3 кунга сақланди.");
      read.retry();
    } catch {
      setError("Курсни сақлашда тармоқ хатоси юз берди.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="owner-exchange-rates"
      data-admin-no-snapshot
      className="mt-4 rounded-2xl bg-paper-raised p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Валюта курси (TJS)</h2>
        {editable && !open && !bankFreshCny && read.status === "ready" && (
          <Button type="button" onClick={() => { setError(null); setStatus(null); setOpen(true); }}>
            Қўлда курс киритиш
          </Button>
        )}
      </div>

      {status && (
        <p role="status" className="mt-3 rounded-xl bg-jade-soft p-3 text-sm font-semibold text-jade-ink">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-cinnabar-soft p-3 text-sm font-semibold text-cinnabar-dark">
          {error}
        </p>
      )}

      {read.status !== "ready" ? (
        <div className="mt-3">
          <OwnerReadMessage lang="tj" state={read} rows={2} uzbek />
        </div>
      ) : (
        <>
          {rates.length === 0 ? (
            <p className="mt-3 text-sm text-ink-secondary">Ҳали валюта курси сақланмаган.</p>
          ) : (
            <dl className="mt-3 divide-y divide-divider text-sm">
              {rates.map((item) => {
                const expired = Date.parse(item.expires_at) <= Date.now();
                const bankLabel = item.bank ? BANK_NAMES[item.bank] ?? item.bank : null;
                return (
                  <div key={item.currency} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <dt>
                      <strong>{item.currency === "CNY" ? "1 юан (CNY)" : "1 доллар (USD)"}</strong>
                      <span className="block text-xs text-ink-secondary">
                        {bankLabel
                          ? `${bankLabel} · ${formatDate(item.observed_at)}`
                          : `${expired ? "Муддати ўтган" : "Амал қилади"}: ${formatDate(item.expires_at)}`}
                      </span>
                    </dt>
                    <dd className={`rounded-sm px-2.5 py-1 font-semibold tabular-nums ${expired ? "bg-gold-soft text-gold-ink" : "bg-jade-soft text-jade-ink"}`}>
                      {(item.rate_micros / 1_000_000).toFixed(4)} TJS
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}

          <p className="mt-3 text-xs text-ink-secondary">
            {bankFreshCny
              ? "Курс Алиф ёки Душанбе Сити банкларидан автоматик янгиланяпти."
              : "Банклар 24 соат давомида жавоб бермаса, курс расми билан 3 кунлик қўлда захира курсини киритишингиз мумкин."}
          </p>

          {editable && open && (
            <form className="mt-4 space-y-3 border-t border-divider pt-4" onSubmit={(e) => void submit(e)}>
              <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
                <label className="text-sm">
                  Валюта
                  <select className={field} value={currency} onChange={(e) => setCurrency(e.target.value as "CNY" | "USD")}>
                    <option value="CNY">1 юан (CNY)</option>
                    <option value="USD">1 доллар (USD)</option>
                  </select>
                </label>
                <label className="text-sm">
                  Нечи сомони (TJS)
                  <input
                    required
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="1.52"
                    className={field}
                    value={rateValue}
                    onChange={(e) => setRateValue(e.target.value)}
                  />
                </label>
                <label className="text-sm sm:col-span-2">
                  Курс кўринган расм (JPG/PNG/WebP)
                  <input
                    required
                    type="file"
                    accept={PHOTO_TYPES.join(",")}
                    className={field}
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="primary" pending={busy} disabled={!file || !rateValue.trim()}>
                  Курсни сақлаш
                </Button>
                <Button type="button" disabled={busy} onClick={() => setOpen(false)}>
                  Бекор қилиш
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
