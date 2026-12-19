// S08.04a / S11.04a. An evidence-backed excerpt, not a period report.
// Finance period, accounting definitions and export are gated separately.
import type { OwnerLakLakSnapshot } from "@hsk-ai-shop/shared";
import type { FinanceDashLang } from "./copy";

const COPY = {
  tj: {
    title: "Молия",
    boundary: "Ҳисоботи умумӣ аз рӯи давра дастрас нест. Дар поён танҳо далелҳои сабтшудаи LakLak нишон дода шудаанд.",
    pending: "Пардохти LakLak дар интизор",
    received: "Пардохтҳои сабтшудаи LakLak",
    unavailable: "Номаълум",
    lastEvidence: "Санаи охирини далели молиявӣ",
    link: "Дидани далелҳои LakLak",
  },
  ru: {
    title: "Финансы",
    boundary: "Общий отчёт по периодам недоступен. Ниже только данные из сохранённых подтверждений LakLak.",
    pending: "К получению от LakLak по записям",
    received: "Зафиксированные выплаты LakLak",
    unavailable: "Неизвестно",
    lastEvidence: "Дата последнего финансового подтверждения",
    link: "Открыть подтверждения LakLak",
  },
} as const;

export function LakLakFinanceEvidence({
  lang,
  snapshot,
  state,
}: {
  lang: FinanceDashLang;
  snapshot: OwnerLakLakSnapshot | null;
  state: "loading" | "failed" | "ready";
}) {
  const c = COPY[lang];
  const evidenceAt = snapshot?.latest_financial_fact_at;
  // No sales/payout evidence means unknown, not a verified zero. Do not
  // calculate margin, bank cash, recognized income or pooled balances here.
  const pending = evidenceAt && snapshot.sale_count > 0 ? snapshot.receivable_minor : null;
  const received = evidenceAt && snapshot.settlement_count > 0 ? snapshot.settlements_minor : null;
  const format = (amount: number | null) => amount === null
    ? c.unavailable
    : `${(amount / 100).toFixed(2)} ${snapshot?.currency ?? "TJS"}`;
  return (
    <section className="space-y-4" data-testid="finance-laklak-evidence">
      <header>
        <h2 className="text-lg font-semibold text-ink">{c.title}</h2>
        <p className="text-sm text-muted">{c.boundary}</p>
      </header>
      {state === "loading" ? (
        <p role="status">{lang === "ru" ? "Загрузка…" : "Боргирӣ…"}</p>
      ) : state === "failed" ? (
        <p role="alert">{lang === "ru" ? "Не удалось загрузить подтверждения LakLak." : "Далелҳои LakLak бор нашуданд."}</p>
      ) : (
        <dl className="grid gap-3 rounded-lg border border-border bg-surface p-4 text-sm sm:grid-cols-2">
          <div><dt>{c.pending}</dt><dd data-testid="finance-laklak-pending">{format(pending)}</dd></div>
          <div><dt>{c.received}</dt><dd data-testid="finance-laklak-received">{format(received)}</dd></div>
          {evidenceAt && <div><dt>{c.lastEvidence}</dt><dd><time dateTime={evidenceAt}>{evidenceAt}</time></dd></div>}
        </dl>
      )}
      <a href="/admin/marketplace" className="inline-flex min-h-11 items-center text-sm font-medium text-cinnabar-dark underline">
        {c.link}
      </a>
    </section>
  );
}
