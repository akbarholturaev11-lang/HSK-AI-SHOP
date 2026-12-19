// Step 14.2. A06.1 Finance dashboard view (PLAN S11.04a, S08.04b, S08.04c).
import { Button } from "../../ui/Button";
import { BlockMessage } from "../../ui/Card";
import { FINANCE_DASH_COPY, type FinanceDashLang } from "./copy";

export interface A061DashboardViewModel {
  period: "today" | "week" | "month";
  channel: "all" | "laklak" | "china_aggregate" | "china_catalog" | "custom_agency";
  currency: string;
  partial: boolean;
  recognizedRevenueMinor: number;
  netProfitMinor: number | null;
  economicProfitMinor: number | null;
  cashBalanceMinor: number;
  liabilitiesMinor: number;
  receivablesMinor: number;
  cacMinor: number | null;
  roiBps: number | null;
}

export interface A061FinanceDashboardProps {
  lang: FinanceDashLang;
  report: A061DashboardViewModel;
  onChangePeriod: (p: A061DashboardViewModel["period"]) => void;
  onChangeChannel: (c: A061DashboardViewModel["channel"]) => void;
  onExport: () => Promise<void>;
}

function fmtMoney(minor: number | null, currency: string, unavailable: string): string {
  if (minor === null) return unavailable;
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

export function A061FinanceDashboard({
  lang,
  report,
  onChangePeriod,
  onChangeChannel,
  onExport,
}: A061FinanceDashboardProps) {
  const c = FINANCE_DASH_COPY[lang];

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-ink">{c.title}</h2>
          <p className="text-sm text-muted">{c.subtitle}</p>
        </div>
        <Button type="button" onClick={onExport}>
          {c.btnExport}
        </Button>
      </header>

      <div className="flex flex-wrap gap-2">
        <select
          aria-label="period"
          value={report.period}
          onChange={(e) => onChangePeriod(e.target.value as A061DashboardViewModel["period"])}
          className="rounded border border-border bg-bg px-3 py-1.5 text-sm text-ink"
        >
          <option value="today">today</option>
          <option value="week">week</option>
          <option value="month">month</option>
        </select>
        <select
          aria-label="channel"
          value={report.channel}
          onChange={(e) => onChangeChannel(e.target.value as A061DashboardViewModel["channel"])}
          className="rounded border border-border bg-bg px-3 py-1.5 text-sm text-ink"
        >
          <option value="all">all</option>
          <option value="laklak">laklak</option>
          <option value="china_aggregate">china_aggregate</option>
          <option value="china_catalog">china_catalog</option>
          <option value="custom_agency">custom_agency</option>
        </select>
      </div>

      {report.partial ? <BlockMessage text={c.partialWarning} /> : null}

      <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-surface p-4 text-sm text-ink">
        <div>
          <span className="text-xs text-muted">{c.revenueLabel}:</span>{" "}
          <strong>{fmtMoney(report.recognizedRevenueMinor, report.currency, c.unavailableLabel)}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.netProfitLabel}:</span>{" "}
          <strong>{fmtMoney(report.netProfitMinor, report.currency, c.unavailableLabel)}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.economicProfitLabel}:</span>{" "}
          <strong>{fmtMoney(report.economicProfitMinor, report.currency, c.unavailableLabel)}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.cashLabel}:</span>{" "}
          <strong>{fmtMoney(report.cashBalanceMinor, report.currency, c.unavailableLabel)}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.liabilitiesLabel}:</span>{" "}
          <strong>{fmtMoney(report.liabilitiesMinor, report.currency, c.unavailableLabel)}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.receivablesLabel}:</span>{" "}
          <strong>{fmtMoney(report.receivablesMinor, report.currency, c.unavailableLabel)}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.cacLabel}:</span>{" "}
          <strong>{fmtMoney(report.cacMinor, report.currency, c.unavailableLabel)}</strong>
        </div>
        <div>
          <span className="text-xs text-muted">{c.roiLabel}:</span>{" "}
          <strong>
            {report.roiBps === null ? c.unavailableLabel : `${(report.roiBps / 100).toFixed(2)}%`}
          </strong>
        </div>
      </div>
    </section>
  );
}
