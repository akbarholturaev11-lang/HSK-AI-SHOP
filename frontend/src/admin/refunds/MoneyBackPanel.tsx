import { useCallback, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../../ui/Button";
import { ApiError, newOperationKey, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const owedSchema = z
  .object({
    id: z.string(),
    kind: z.enum(["extra_payment", "unused_principal"]),
    order_ref: z.string(),
    amount_minor: z.number().int().positive(),
    since: z.string(),
  })
  .strict();

const cancelledSchema = z
  .object({
    case_ref: z.string(),
    order_ref: z.string(),
    since: z.string(),
    amount_minor: z.number().int().nonnegative().nullable(),
    step: z.enum(["account", "check", "approve", "transfer"]),
  })
  .strict();

const moneyBackSchema = z
  .object({
    owed: z.array(owedSchema),
    cancelled: z.array(cancelledSchema),
    accounts_ready: z.boolean(),
  })
  .strict();

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

const STEP_LABELS: Record<"account" | "check" | "approve" | "transfer", string> = {
  account: "Мижоз ҳисобини кутяпти",
  check: "Ҳисобни текшириш керак",
  approve: "Қайтаришни тасдиқлаш керак",
  transfer: "Ўтказмани қайд этиш керак",
};

function moneyTjs(minor: number | null | undefined): string {
  if (minor == null) return "—";
  return `${(minor / 100).toFixed(2)} TJS`;
}

function formatDate(raw: string): string {
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return "—";
  return new Intl.DateTimeFormat("uz-Cyrl-UZ", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Dushanbe",
  }).format(ms);
}

export function MoneyBackPanel({
  client,
  navigate,
}: {
  client?: AccessClient | undefined;
  navigate?: ((path: string) => void) | undefined;
}) {
  const read = useOwnerRead("/api/v1/owner/custom-commerce/money-back", moneyBackSchema, 10_000);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [suffix, setSuffix] = useState("");
  const [bankRef, setBankRef] = useState("");
  const [paidTime, setPaidTime] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const doc = useRef<{ file: File; key: string; ref: string | null } | null>(null);

  const dirty = Boolean(selectedId && (suffix || bankRef || paidTime || file || confirmed));
  const allowLeave = useCallback(
    () => !lock.current && (!dirty || window.confirm("Пул қайтариш ёзувини сақламасдан чиқасизми?")),
    [dirty],
  );
  useAdminLeaveGuard(dirty || busy, allowLeave);

  const data = read.status === "ready" ? read.data : null;
  const activeDebt = data?.owed.find((d) => d.id === selectedId) ?? null;

  function openForm(id: string) {
    setSelectedId(id);
    setSuffix("");
    setBankRef("");
    setPaidTime("");
    setFile(null);
    setConfirmed(false);
    setError(null);
    setStatus(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current || !client || !activeDebt) return;
    const rawTime = paidTime.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/)?.[0];
    const paidDate = rawTime ? new Date(`${rawTime}:00`.slice(0, 19) + "+05:00") : null;
    const cleanSuffix = suffix.trim();
    const cleanRef = bankRef.trim();
    if (
      !/^[A-Za-z0-9]{4}$/.test(cleanSuffix) ||
      !/^[A-Za-z0-9._ /:-]{4,120}$/.test(cleanRef) ||
      !paidDate ||
      !Number.isFinite(paidDate.getTime()) ||
      !file ||
      !DOC_TYPES.includes(file.type) ||
      file.size > MAX_BYTES ||
      !confirmed
    ) {
      setError("Ҳисобнинг охирги 4 белгиси, банк амали рақами, ўтказма вақти ва чекни текширинг.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      if (doc.current?.file !== file) doc.current = { file, key: newOperationKey(), ref: null };
      if (!doc.current.ref) {
        const res = await fetch("/api/v1/owner/evidence?kind=payment_receipt", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          body: file,
          headers: { "Content-Type": file.type, [OPERATION_KEY_HEADER]: doc.current.key },
        });
        if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if (res.status >= 500) throw new ApiError("network", res.status);
        if (!res.ok) {
          setError("Ўтказма чекини юклаб бўлмади.");
          return;
        }
        doc.current.ref = evidenceRecordSchema.parse(await res.json()).id;
      }
      await client.recordPayback(activeDebt.id, {
        amount_minor: activeDebt.amount_minor,
        account_suffix: cleanSuffix,
        bank_reference: cleanRef,
        paid_at: paidDate.toISOString(),
        evidence_ref: doc.current.ref,
        confirmed_actual_outgoing_bank_transfer: true,
      });
      setSelectedId(null);
      setStatus("Пул қайтарилгани passkey орқали тасдиқланиб ёзилди.");
      read.retry();
    } catch (err) {
      if (err instanceof ApiError && (err.code === "ceremony_cancelled" || err.code === "step_up_required")) {
        setError("Қурилмада passkey тасдиғи бекор қилинди.");
      } else if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setError("Сумма, вақт ёки ҳисоб мос келмади ёки аллақачон қайд этилган.");
      } else {
        setError("Натижа аниқ эмас. Ўша маълумот билан қайта урининг.");
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section
      data-testid="owner-money-back-panel"
      data-admin-no-snapshot
      className="mt-6 rounded-2xl bg-paper-raised p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[19px] font-bold leading-[27px]">Мижозларга қайтариладиган маблағлар</h2>
        <a
          href="/admin/returns"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark"
          onClick={(e) => {
            if (!navigate || e.button || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
            e.preventDefault();
            navigate("/admin/returns");
          }}
        >
          Қайтариш ишларини очиш
        </a>
      </div>
      <p className="mt-1 text-sm text-ink-secondary">
        Ортиқча тўловлар, хариддан қолган ишлатилмаган фарқ ва хариддан олдин бекор қилинган буюртмалар.
      </p>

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
        <div className="mt-4 space-y-5">
          {!data?.accounts_ready && (
            <p role="alert" className="rounded-xl bg-gold-soft p-3 text-sm font-semibold text-gold-ink">
              Мижоз ҳисобини қабул қилиш калити (SHOP_REFUND_DESTINATION_HMAC_KEY) ўрнатилмаган. Усиз бекор қилинган буюртма пули қайтарилмайди.
            </p>
          )}

          <div>
            <h3 className="text-sm font-semibold text-ink-secondary">Ортиқча тўлов ва хариддан қолган фарқ</h3>
            {data && data.owed.length > 0 ? (
              <ul className="mt-2 divide-y divide-divider">
                {data.owed.map((debt) => (
                  <li key={debt.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div>
                      <strong>{debt.order_ref}</strong> ·{" "}
                      <span className="font-semibold text-cinnabar-dark">{moneyTjs(debt.amount_minor)}</span>
                      <span className="block text-xs text-ink-secondary">
                        {debt.kind === "extra_payment" ? "Ортиқча тўланган" : "Хариддан қолган фарқ"} · {formatDate(debt.since)}
                      </span>
                    </div>
                    {client && selectedId !== debt.id && (
                      <Button type="button" onClick={() => openForm(debt.id)}>
                        Ўтказмани ёзиш
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-secondary">Қайтариладиган ортиқча ёки қолдиқ маблағ йўқ.</p>
            )}
          </div>

          {client && activeDebt && (
            <form className="space-y-3 rounded-xl bg-card-surface p-4" onSubmit={(e) => void submit(e)}>
              <p className="text-sm font-semibold">
                {activeDebt.order_ref} учун қайтариш: {moneyTjs(activeDebt.amount_minor)} (банкда ўтказилгандан сўнг ёзинг)
              </p>
              <fieldset className="grid gap-2 sm:grid-cols-2" disabled={busy}>
                <label className="text-sm">
                  Мижоз ҳисобининг охирги 4 белгиси
                  <input
                    required
                    minLength={4}
                    maxLength={4}
                    autoComplete="off"
                    className={field}
                    value={suffix}
                    onChange={(e) => setSuffix(e.target.value)}
                  />
                </label>
                <label className="text-sm">
                  Банк амали рақами
                  <input
                    required
                    minLength={4}
                    maxLength={120}
                    autoComplete="off"
                    className={field}
                    value={bankRef}
                    onChange={(e) => setBankRef(e.target.value)}
                  />
                </label>
                <label className="text-sm">
                  Ўтказилган вақт (Душанбе, UTC+05)
                  <input
                    required
                    type="datetime-local"
                    step={1}
                    className={field}
                    value={paidTime}
                    onChange={(e) => setPaidTime(e.target.value)}
                  />
                </label>
                <label className="text-sm">
                  Ўтказма чеки (PDF/расм)
                  <input
                    required
                    type="file"
                    accept={DOC_TYPES.join(",")}
                    className={field}
                    onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input
                    type="checkbox"
                    required
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Пулни мижоз ҳисобига банкда ўзим ўтказдим
                </label>
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="primary" pending={busy} disabled={!confirmed || !file}>
                  Қурилмада тасдиқлаш ва сақлаш
                </Button>
                <Button type="button" disabled={busy} onClick={() => setSelectedId(null)}>
                  Бекор қилиш
                </Button>
              </div>
            </form>
          )}

          <div>
            <h3 className="text-sm font-semibold text-ink-secondary">Хариддан олдин бекор қилинган буюртмалар</h3>
            {data && data.cancelled.length > 0 ? (
              <ul className="mt-2 divide-y divide-divider">
                {data.cancelled.map((item) => (
                  <li key={item.case_ref} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div>
                      <strong>{item.order_ref}</strong> · {moneyTjs(item.amount_minor)}
                      <span className="block text-xs text-ink-secondary">{formatDate(item.since)}</span>
                    </div>
                    <span className="rounded-sm bg-gold-soft px-2 py-0.5 text-xs font-semibold text-gold-ink">
                      {STEP_LABELS[item.step]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-secondary">Бекор қилинган очиқ тўлов қайтаришлари йўқ.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
