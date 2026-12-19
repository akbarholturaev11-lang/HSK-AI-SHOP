// Step 10.3. A04.1 Cargo/Carriers configuration list & validation (PLAN S09.03a).
// Displays only free_storage_days and paid_storage_days — never invents a
// storage tariff, payee or calculator.
import { CARRIERS_COPY, type CarriersLang } from "./copy";

export interface CarrierAdminItem {
  id: string;
  provider_code: string;
  provider_name: string;
  service_mode: "ordinary" | "air";
  status: "draft" | "active" | "disabled" | "archived";
  priority: number;
  tariff_rate_minor: number;
  tariff_currency: "TJS" | "CNY" | "USD";
  eta_min_days: number;
  eta_max_days: number;
  pickup_warehouse_address: string;
  free_storage_days: number | null;
  paid_storage_days: number | null;
  version: number;
}

export interface CarrierFormInput {
  providerName: string;
  tariffRateInput: string;
  etaMinInput: string;
  etaMaxInput: string;
  freeStorageDaysInput: string;
  paidStorageDaysInput: string;
}

export type CarrierFormValidation =
  | {
      ok: true;
      tariffRateMinor: number;
      etaMinDays: number;
      etaMaxDays: number;
      freeStorageDays: number | null;
      paidStorageDays: number | null;
    }
  | { ok: false; code: "invalid_name" | "invalid_tariff" | "invalid_eta" | "invalid_storage_days" };

function parseOptionalDays(raw: string): number | null | "invalid" {
  const s = raw.trim();
  if (s === "") return null;
  if (!/^\d+$/.test(s)) return "invalid";
  const n = Number(s);
  return Number.isSafeInteger(n) && n >= 0 ? n : "invalid";
}

export function validateCarrierForm(input: CarrierFormInput): CarrierFormValidation {
  if (input.providerName.trim().length < 2) return { ok: false, code: "invalid_name" };
  const tariff = Number(input.tariffRateInput.trim());
  if (!Number.isFinite(tariff) || tariff <= 0) return { ok: false, code: "invalid_tariff" };
  const etaMin = Number(input.etaMinInput.trim());
  const etaMax = Number(input.etaMaxInput.trim());
  if (!Number.isInteger(etaMin) || !Number.isInteger(etaMax) || etaMin < 1 || etaMax < etaMin) {
    return { ok: false, code: "invalid_eta" };
  }
  const freeDays = parseOptionalDays(input.freeStorageDaysInput);
  const paidDays = parseOptionalDays(input.paidStorageDaysInput);
  if (freeDays === "invalid" || paidDays === "invalid") {
    return { ok: false, code: "invalid_storage_days" };
  }
  return {
    ok: true,
    tariffRateMinor: Math.round(tariff * 100),
    etaMinDays: etaMin,
    etaMaxDays: etaMax,
    freeStorageDays: freeDays,
    paidStorageDays: paidDays,
  };
}

export interface A041CarriersAdminProps {
  lang: CarriersLang;
  carriers: readonly CarrierAdminItem[];
}

export function A041CarriersAdmin({ lang, carriers }: A041CarriersAdminProps) {
  const t = CARRIERS_COPY[lang];

  function statusLabel(s: CarrierAdminItem["status"]): string {
    if (s === "active") return t.statusActive;
    if (s === "disabled") return t.statusDisabled;
    if (s === "archived") return t.statusArchived;
    return t.statusDraft;
  }

  function formatDays(d: number | null): string {
    return d === null ? t.unsetDays : `${d} ${t.daysUnit}`;
  }

  return (
    <section aria-label={t.title} className="space-y-4">
      <header>
        <h1 className="text-lg font-semibold text-ink">{t.title}</h1>
        <p className="text-sm text-muted">{t.subtitle}</p>
        <p className="mt-1 text-xs text-muted">{t.storageNotice}</p>
      </header>

      {carriers.length === 0 ? (
        <p className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">{t.emptyState}</p>
      ) : (
        <ul className="space-y-3">
          {carriers.map((c) => (
            <li key={c.id} className="rounded-xl border border-line bg-surface p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-ink">
                  {c.provider_name} · {c.service_mode === "air" ? t.modeAir : t.modeOrdinary}
                </div>
                <span className="text-xs font-medium text-muted">
                  {`${statusLabel(c.status)} · v${c.version}`}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="text-muted">{t.tariffLabel}</dt>
                <dd className="text-right font-medium">{`${(c.tariff_rate_minor / 100).toFixed(2)} ${c.tariff_currency}`}</dd>
                <dt className="text-muted">{t.etaLabel}</dt>
                <dd className="text-right">{`${c.eta_min_days}–${c.eta_max_days} ${t.daysUnit}`}</dd>
                <dt className="text-muted">{t.freeStorageLabel}</dt>
                <dd className="text-right">{formatDays(c.free_storage_days)}</dd>
                <dt className="text-muted">{t.paidStorageLabel}</dt>
                <dd className="text-right">{formatDays(c.paid_storage_days)}</dd>
                <dt className="text-muted">{t.priorityLabel}</dt>
                <dd className="text-right">{String(c.priority)}</dd>
              </dl>
              <p className="text-xs text-muted">{c.pickup_warehouse_address}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
