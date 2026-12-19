// Step 10.2. A06.5 Owner-only finance settings & live capacity view (PLAN S08.05a).
import { useState, type FormEvent } from "react";
import { Button } from "../../../ui/Button";
import { BlockMessage } from "../../../ui/Card";
import { FINANCE_SETTINGS_COPY, type FinanceLang } from "./copy";

export interface FinanceSettingsSnapshot {
  version: number;
  budget_tjs_minor: number | null;
  protected_reserve_tjs_minor: number | null;
  min_margin_bps: number;
  target_margin_bps: number;
  verified_discretionary_liquidity_minor: number;
  outstanding_commitments_minor: number;
  available_tjs_minor: number;
  funding_ready: boolean;
  shortage_alert: boolean;
  owed_refunds_minor: number;
}

export interface SaveFinanceSettingsPayload {
  expectedVersion: number;
  budgetTjsMinor: number | null;
  protectedReserveTjsMinor: number | null;
  minMarginBps: number;
  targetMarginBps: number;
  note?: string;
}

export interface A065FinanceSettingsProps {
  lang: FinanceLang;
  snapshot: FinanceSettingsSnapshot;
  onSave: (payload: SaveFinanceSettingsPayload) => Promise<void>;
}

function formatTjs(minor: number | null, unset: string): string {
  if (minor === null) return unset;
  return `${(minor / 100).toFixed(2)} TJS`;
}

function minorToInput(minor: number | null): string {
  if (minor === null) return "";
  return (minor / 100).toFixed(2);
}

function parseTjsInput(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return "invalid";
  return Math.round(parsed * 100);
}

function parsePercentToBps(raw: string): number | "invalid" {
  const trimmed = raw.trim();
  if (trimmed === "") return "invalid";
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed >= 100) return "invalid";
  return Math.round(parsed * 100);
}

export type FormValidationResult =
  | { ok: true; payload: SaveFinanceSettingsPayload }
  | { ok: false; code: "invalid_amount" | "invalid_margin" };

export function validateFinanceSettingsForm(params: {
  expectedVersion: number;
  budgetInput: string;
  reserveInput: string;
  minMarginInput: string;
  targetMarginInput: string;
  noteInput?: string;
}): FormValidationResult {
  const budgetMinor = parseTjsInput(params.budgetInput);
  const reserveMinor = parseTjsInput(params.reserveInput);
  if (budgetMinor === "invalid" || reserveMinor === "invalid") {
    return { ok: false, code: "invalid_amount" };
  }
  const minBps = parsePercentToBps(params.minMarginInput);
  const targetBps = parsePercentToBps(params.targetMarginInput);
  if (minBps === "invalid" || targetBps === "invalid" || minBps > targetBps) {
    return { ok: false, code: "invalid_margin" };
  }
  const note = params.noteInput?.trim();
  return {
    ok: true,
    payload: {
      expectedVersion: params.expectedVersion,
      budgetTjsMinor: budgetMinor,
      protectedReserveTjsMinor: reserveMinor,
      minMarginBps: minBps,
      targetMarginBps: targetBps,
      ...(note ? { note } : {}),
    },
  };
}

export function A065FinanceSettings({ lang, snapshot, onSave }: A065FinanceSettingsProps) {
  const t = FINANCE_SETTINGS_COPY[lang];
  const [budgetInput, setBudgetInput] = useState(() => minorToInput(snapshot.budget_tjs_minor));
  const [reserveInput, setReserveInput] = useState(() => minorToInput(snapshot.protected_reserve_tjs_minor));
  const [minMarginInput, setMinMarginInput] = useState(() => String(snapshot.min_margin_bps / 100));
  const [targetMarginInput, setTargetMarginInput] = useState(() => String(snapshot.target_margin_bps / 100));
  const [noteInput, setNoteInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);

    const validated = validateFinanceSettingsForm({
      expectedVersion: snapshot.version,
      budgetInput,
      reserveInput,
      minMarginInput,
      targetMarginInput,
      noteInput,
    });
    if (!validated.ok) {
      setError(validated.code === "invalid_amount" ? t.invalidAmountError : t.invalidMarginError);
      return;
    }

    setSaving(true);
    try {
      await onSave(validated.payload);
      setSaved(true);
    } catch {
      setError(t.saveError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label={t.title} className="space-y-4">
      <header className="flex items-baseline justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold text-ink">{t.title}</h1>
          <p className="text-sm text-muted">{t.subtitle}</p>
        </div>
        <span className="text-xs font-medium text-muted" data-testid="finance-settings-version">
          {`${t.versionLabel}: v${snapshot.version}`}
        </span>
      </header>

      {!snapshot.funding_ready && <BlockMessage text={t.holdNotice} />}

      {snapshot.shortage_alert && <BlockMessage text={t.shortageNotice} />}

      <div className="rounded-xl border border-line bg-surface p-4 space-y-2" data-testid="capacity-summary">
        <h2 className="text-sm font-semibold text-ink">{t.capacityHeading}</h2>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-muted">{t.liquidityLabel}</dt>
          <dd className="text-right font-medium" data-testid="cap-b">
            {formatTjs(snapshot.verified_discretionary_liquidity_minor, t.unsetLabel)}
          </dd>
          <dt className="text-muted">{t.reserveRowLabel}</dt>
          <dd className="text-right font-medium" data-testid="cap-r">
            {formatTjs(snapshot.protected_reserve_tjs_minor, t.unsetLabel)}
          </dd>
          <dt className="text-muted">{t.commitmentsLabel}</dt>
          <dd className="text-right font-medium" data-testid="cap-c">
            {formatTjs(snapshot.outstanding_commitments_minor, t.unsetLabel)}
          </dd>
          <dt className="font-semibold text-ink">{t.availableLabel}</dt>
          <dd className="text-right font-semibold text-ink" data-testid="cap-a">
            {formatTjs(snapshot.available_tjs_minor, t.unsetLabel)}
          </dd>
          <dt className="text-muted">{t.owedRefundsLabel}</dt>
          <dd className="text-right" data-testid="cap-refunds">
            {formatTjs(snapshot.owed_refunds_minor, t.unsetLabel)}
          </dd>
        </dl>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-line bg-surface p-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-muted">{t.budgetLabel}</span>
            <input
              type="text"
              inputMode="decimal"
              value={budgetInput}
              onChange={(e) => setBudgetInput(e.target.value)}
              placeholder={t.unsetLabel}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm">
            <span className="text-muted">{t.reserveLabel}</span>
            <input
              type="text"
              inputMode="decimal"
              value={reserveInput}
              onChange={(e) => setReserveInput(e.target.value)}
              placeholder={t.unsetLabel}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm">
            <span className="text-muted">{t.minMarginLabel}</span>
            <input
              type="text"
              inputMode="decimal"
              value={minMarginInput}
              onChange={(e) => setMinMarginInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm">
            <span className="text-muted">{t.targetMarginLabel}</span>
            <input
              type="text"
              inputMode="decimal"
              value={targetMarginInput}
              onChange={(e) => setTargetMarginInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
        </div>

        <label className="block text-sm">
          <span className="text-muted">{t.noteLabel}</span>
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            maxLength={240}
            className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
          />
        </label>

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="text-sm text-success">
            {t.savedNotice}
          </p>
        )}

        <Button type="submit" disabled={saving}>
          {saving ? t.savingLabel : t.saveLabel}
        </Button>
      </form>
    </section>
  );
}
