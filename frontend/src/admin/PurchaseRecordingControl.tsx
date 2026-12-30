import { useCallback, useRef, useState, type FormEvent } from "react";
import { evidenceRecordSchema, OPERATION_KEY_HEADER } from "@hsk-ai-shop/shared";
import { Button } from "../ui/Button";
import { ApiError, newOperationKey, OWNER_SESSION_INVALID_EVENT, type AccessClient } from "./access/api";
import { useAdminLeaveGuard } from "./navigation/leave";

export interface PurchaseRecordTarget {
  order_ref: string;
  source_url?: string | null | undefined;
  order_revision?: number | null | undefined;
  agreed_minor?: number | null | undefined;
  agreed_currency?: string | null | undefined;
  can_record?: number | null | undefined;
  cancel_asked?: number | null | undefined;
  price_discrepancy_minor?: number | null | undefined;
  unused_principal_owed_minor?: number | null | undefined;
  attempt_status: string | null;
}

const field = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-divider bg-paper px-3 text-base";
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

function todayLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function moneyLabel(minor: number | null | undefined, currency: string | null | undefined): string {
  if (minor == null || !currency) return "—";
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function PurchaseRecordingControl({
  item,
  client,
  onChanged,
}: {
  item: PurchaseRecordTarget;
  client: AccessClient;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [supplierOrder, setSupplierOrder] = useState("");
  const [paidMajor, setPaidMajor] = useState("");
  const [boughtDay, setBoughtDay] = useState(todayLocal);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const doc = useRef<{ file: File; key: string; ref: string | null } | null>(null);
  const timestampByDay = useRef<Record<string, string>>({});

  const dirty = open && Boolean(supplierOrder || paidMajor || file);
  const allowLeave = useCallback(
    () => !lock.current && (!dirty || window.confirm("Харид ёзувини сақламасдан чиқасизми?")),
    [dirty],
  );
  useAdminLeaveGuard(dirty || busy, allowLeave);

  const canRecord = item.can_record === 1 && typeof item.order_revision === "number" && item.order_revision > 0;
  const isHeldUnknown = item.attempt_status === "outcome_unknown";
  const isConfirmed = item.attempt_status === "confirmed_purchased";
  const safeUrl = typeof item.source_url === "string" && /^https:\/\//.test(item.source_url) ? item.source_url : null;

  async function submitPurchased(e: FormEvent) {
    e.preventDefault();
    if (lock.current || !canRecord || typeof item.order_revision !== "number") return;
    const clean = paidMajor.trim().replace(",", ".").replace(/\s+/g, "");
    const paidMinor = /^\d{1,6}(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
    const orderNo = supplierOrder.trim();
    if (!paidMinor || paidMinor < 1 || orderNo.length < 2 || !file || !PHOTO_TYPES.includes(file.type) || file.size > MAX_BYTES || !boughtDay) {
      setError("Буюртма рақами, тўланган сумма ва харид расмини текширинг.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      if (doc.current?.file !== file) doc.current = { file, key: newOperationKey(), ref: null };
      if (!doc.current.ref) {
        const res = await fetch("/api/v1/owner/evidence?kind=supplier_document", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          body: file,
          headers: { "Content-Type": file.type, [OPERATION_KEY_HEADER]: doc.current.key },
        });
        if (res.status === 401) window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        if (res.status >= 500) throw new ApiError("network", res.status);
        if (!res.ok) {
          setError("Харид расмини юклаб бўлмади.");
          return;
        }
        doc.current.ref = evidenceRecordSchema.parse(await res.json()).id;
      }
      const purchasedAt =
        timestampByDay.current[boughtDay] ??
        (timestampByDay.current[boughtDay] =
          boughtDay === todayLocal()
            ? new Date(Date.now() - 60_000).toISOString()
            : new Date(`${boughtDay}T12:00:00Z`).toISOString());
      await client.recordPurchase(item.order_ref, {
        result: "purchased",
        expected_order_revision: item.order_revision,
        supplier_order: orderNo,
        paid_minor: paidMinor,
        purchased_at: purchasedAt,
        evidence_ref: doc.current.ref,
      });
      setOpen(false);
      setSupplierOrder("");
      setPaidMajor("");
      setFile(null);
      setStatus("Харид passkey орқали тасдиқланиб ёзилди.");
      onChanged();
    } catch (err) {
      if (err instanceof ApiError && (err.code === "ceremony_cancelled" || err.code === "step_up_required")) {
        setError("Қурилмада passkey тасдиғи бекор қилинди.");
      } else if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setError("Буюртма ҳолати ўзгарган ёки маълумот мос келмади. Янгилаб текширинг.");
      } else {
        setError("Натижа аниқ эмас. Ўша маълумот билан қайта урининг — харид икки марта ёзилмайди.");
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function submitSimple(result: "unknown" | "not_purchased") {
    if (lock.current || !canRecord || typeof item.order_revision !== "number") return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      await client.recordPurchase(item.order_ref, {
        result,
        expected_order_revision: item.order_revision,
      });
      setOpen(false);
      setStatus(
        result === "unknown"
          ? "Харид натижаси номаълум деб белгиланди — қайта сотиб олиш ёпиқ."
          : "Харид амалга ошмагани қайд этилди — сотиб олиш яна очиқ.",
      );
      onChanged();
    } catch {
      setError("Харид ҳолатини янгилаб бўлмади.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 space-y-3 border-t border-divider pt-4" data-testid="owner-purchase-recording" data-admin-no-snapshot>
      <h3 className="text-base font-bold">Харид амаллари</h3>
      {item.cancel_asked === 1 && !isConfirmed && (
        <p role="alert" className="rounded-xl bg-cinnabar-soft p-3 text-sm font-semibold text-cinnabar-dark">
          Мижоз бекор қилишни сўради. Сотиб олманг.
        </p>
      )}
      {isConfirmed && typeof item.price_discrepancy_minor === "number" && item.price_discrepancy_minor > 0 && (
        <p className="text-sm text-ink-secondary">
          Келишилгандан қиммат фарқ: {moneyLabel(item.price_discrepancy_minor, item.agreed_currency ?? "CNY")}
        </p>
      )}
      {isConfirmed && typeof item.unused_principal_owed_minor === "number" && item.unused_principal_owed_minor > 0 && (
        <p className="text-sm font-semibold text-ink">
          Мижозга қайтариладиган ишлатилмаган фарқ: {moneyLabel(item.unused_principal_owed_minor, "TJS")}
        </p>
      )}
      {safeUrl && !isHeldUnknown && item.cancel_asked !== 1 && (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center rounded-xl bg-card-surface px-4 text-sm font-semibold text-cinnabar-dark"
        >
          Сотувчи саҳифасини очиш
        </a>
      )}
      {status && (
        <p role="status" className="rounded-xl bg-jade-soft p-3 text-sm font-semibold text-jade-ink">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-cinnabar-soft p-3 text-sm font-semibold text-cinnabar-dark">
          {error}
        </p>
      )}
      {canRecord && !open && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="primary" disabled={busy} onClick={() => setOpen(true)}>
            Харидни ёзиш
          </Button>
          {isHeldUnknown ? (
            <Button type="button" pending={busy} onClick={() => void submitSimple("not_purchased")}>
              Сотиб олинмади
            </Button>
          ) : (
            <Button type="button" pending={busy} onClick={() => void submitSimple("unknown")}>
              Харид ўтгани аниқ эмас
            </Button>
          )}
        </div>
      )}
      {canRecord && open && (
        <form className="space-y-3" onSubmit={(e) => void submitPurchased(e)}>
          <p className="text-sm text-ink-secondary">
            Келишилган чегара: {moneyLabel(item.agreed_minor, item.agreed_currency)}. Харидни ёзиш қурилма passkey тасдиғини сўрайди.
          </p>
          <fieldset className="grid gap-2" disabled={busy}>
            <label className="text-sm">
              Сотувчидаги буюртма рақами
              <input
                required
                minLength={2}
                maxLength={120}
                autoComplete="off"
                className={field}
                value={supplierOrder}
                onChange={(e) => setSupplierOrder(e.target.value)}
              />
            </label>
            <label className="text-sm">
              Жами тўланган ({item.agreed_currency ?? "CNY"})
              <input
                required
                inputMode="decimal"
                autoComplete="off"
                placeholder="120.50"
                className={field}
                value={paidMajor}
                onChange={(e) => setPaidMajor(e.target.value)}
              />
            </label>
            <label className="text-sm">
              Сотиб олинган кун
              <input
                required
                type="date"
                max={todayLocal()}
                className={field}
                value={boughtDay}
                onChange={(e) => setBoughtDay(e.target.value)}
              />
            </label>
            <label className="text-sm">
              Харид расми ёки чеки (JPG/PNG/WebP)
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
            <Button type="submit" variant="primary" pending={busy} disabled={!file || !supplierOrder.trim() || !paidMajor.trim()}>
              Қурилмада тасдиқлаш ва сақлаш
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
