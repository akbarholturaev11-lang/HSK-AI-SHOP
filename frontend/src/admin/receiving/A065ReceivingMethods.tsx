// Step 10.6. A06.5 Owner-only receiving methods panel under Finance settings (PLAN S08.01b).
import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../access/api";
import { useAdminLeaveGuard } from "../navigation/leave";
import { Button } from "../../ui/Button";
import { BlockMessage } from "../../ui/Card";
import { RECEIVING_COPY, type ReceivingLang } from "./copy";

export interface ReceivingMethodItem {
  id: string;
  bank_name: string;
  recipient_name: string;
  account_or_card: string;
  qr_evidence_ref: string | null;
  active: boolean;
  verified: boolean;
  version: number;
  revision: number;
}

export interface ReceivingFormDraft {
  bankName: string;
  recipientName: string;
  accountOrCard: string;
  qrEvidenceRef?: string;
  active: boolean;
}

export interface A065ReceivingMethodsProps {
  lang: ReceivingLang;
  methods: readonly ReceivingMethodItem[];
  onCreate: (draft: ReceivingFormDraft) => Promise<void>;
  onToggleActive?: (id: string, expectedRevision: number, nextActive: boolean) => Promise<void>;
  draftOnly?: boolean;
  rowControls?: (method: ReceivingMethodItem) => ReactNode;
}

const FORBIDDEN_SECRET_RE = /\b(pin|cvv|cvc|password|passcode|otp|secret)\b/i;

export function validateReceivingForm(draft: ReceivingFormDraft, lang: ReceivingLang): string | null {
  const c = RECEIVING_COPY[lang];
  if (
    draft.bankName.trim().length < 2 ||
    draft.recipientName.trim().length < 2 ||
    draft.accountOrCard.trim().length < 4
  ) {
    return c.errRequired;
  }
  const fields = [draft.bankName, draft.recipientName, draft.accountOrCard, draft.qrEvidenceRef ?? ""];
  if (fields.some((f) => FORBIDDEN_SECRET_RE.test(f))) {
    return c.errForbiddenSecret;
  }
  return null;
}

export function A065ReceivingMethods({
  lang,
  methods,
  onCreate,
  onToggleActive,
  draftOnly = false,
  rowControls,
}: A065ReceivingMethodsProps) {
  const c = RECEIVING_COPY[lang];
  const [bankName, setBankName] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [accountOrCard, setAccountOrCard] = useState("");
  const [qrEvidenceRef, setQrEvidenceRef] = useState("");
  const [active, setActive] = useState(!draftOnly);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const inFlight = useRef(false);
  const dirty = Boolean(bankName || recipientName || accountOrCard || qrEvidenceRef);
  const allowLeave = useCallback(() => !inFlight.current && (!dirty || window.confirm("Реквизитни сақламасдан чиқасизми?")), [dirty]);
  useAdminLeaveGuard(draftOnly && (dirty || saving), allowLeave);

  const hasActiveVerified = methods.some((m) => m.active && m.verified);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    const draft: ReceivingFormDraft = {
      bankName: bankName.trim(),
      recipientName: recipientName.trim(),
      accountOrCard: accountOrCard.trim(),
      ...(qrEvidenceRef.trim().length > 0 ? { qrEvidenceRef: qrEvidenceRef.trim() } : {}),
      active: !draftOnly && active,
    };
    const err = draftOnly && draft.accountOrCard.length < 8 ? c.errRequired : validateReceivingForm(draft, lang);
    if (err !== null) {
      setError(err);
      return;
    }
    setError(null);
    inFlight.current = true;
    setSaving(true);
    setSaved(false);
    try {
      await onCreate(draft);
      setBankName("");
      setRecipientName("");
      setAccountOrCard("");
      setQrEvidenceRef("");
      setSaved(true);
      setUncertain(false);
    } catch (error) {
      const lost = error instanceof ApiError && (["network", "bad_response"].includes(error.code) || error.status >= 500);
      setUncertain(draftOnly && lost);
      setError(draftOnly ? lost ? "Натижа тасдиқланмади. Шу реквизит билан қайта урининг."
        : "Сақлаш тасдиқланмади. Қурилмадаги кириш тасдиғини текширинг." : c.errRequired);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4" aria-label={c.title} data-private-evidence>
      <header className="space-y-1">
        <h2 className="text-lg font-semibold">{c.title}</h2>
        <p className="text-sm text-muted">{c.subtitle}</p>
        <p className="text-xs text-muted">{c.securityNote}</p>
      </header>

      {!hasActiveVerified && <BlockMessage text={c.noActiveWarning} />}

      <ul className="space-y-2">
        {methods.map((m) => (
          <li key={m.id} className="rounded border p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-sm">
              <div className="font-medium">
                {m.bank_name}{m.recipient_name ? ` · ${m.recipient_name}` : ""}
              </div>
              <div className="font-mono text-xs">{m.account_or_card}</div>
              <div className="text-xs text-muted">
                {`${c.versionPrefix} v${m.version} · ${m.active ? c.statusActive : c.statusInactive}`}
              </div>
            </div>
            {rowControls?.(m)}
            {onToggleActive && !draftOnly && <Button
              type="button"
              onClick={() => {
                void onToggleActive(m.id, m.revision, !m.active);
              }}
            >
              {m.active ? c.deactivateButton : c.activateButton}
            </Button>}
          </li>
        ))}
      </ul>

      {saved && <p role="status">Қоралама сақланди. Тўлов очилмади.</p>}
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 rounded border p-4" autoComplete="off" data-admin-no-snapshot>
        <fieldset disabled={saving || uncertain} className="space-y-3">
        {error !== null && <BlockMessage text={error} />}
        <label className="block text-sm">
          <span>{c.bankNameLabel}</span>
          <input
            type="text"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base"
          />
        </label>
        <label className="block text-sm">
          <span>{c.recipientNameLabel}</span>
          <input
            type="text"
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base"
          />
        </label>
        <label className="block text-sm">
          <span>{c.accountOrCardLabel}</span>
          <input
            type="text"
            value={accountOrCard}
            onChange={(e) => setAccountOrCard(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base"
          />
        </label>
        {!draftOnly && <><label className="block text-sm">
          <span>{c.qrRefLabel}</span>
          <input
            type="text"
            value={qrEvidenceRef}
            onChange={(e) => setQrEvidenceRef(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border border-divider bg-paper px-3 text-base"
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>{c.activeLabel}</span>
        </label></>}
        </fieldset>
        <Button type="submit" disabled={saving}>
          {c.saveButton}
        </Button>
      </form>
    </section>
  );
}
