import { useState } from "react";
import { z } from "zod";
import type { Lang } from "../../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../../OwnerReadSections";
import { BlockMessage } from "../../../ui/Card";
import type { AccessClient } from "../../access/api";
import { ExchangeRatesPanel } from "./ExchangeRatesPanel";
import { FinanceSettingsForm } from "./FinanceSettingsForm";

const nonnegative = z.number().int().nonnegative();
const schema = z.object({ settings: z.object({
  version: nonnegative.positive(),
  budget_tjs_minor: nonnegative.nullable(), protected_reserve_tjs_minor: nonnegative.nullable(),
  min_margin_bps: nonnegative.max(10_000), target_margin_bps: nonnegative.max(10_000),
  effective_at: z.string().nullable(),
}).strict().nullable(), liquidity_shortage: z.boolean().nullable().optional() }).strict();

const copy = {
  tj: { finance: "Молия", version: "Нусха", owner: "Танҳо соҳиб", title: "Танзимоти молия", history: "Таърихи огоҳиҳо", main: "Усулҳои қабул ва маҳдудиятҳо", oversight: "Назорат ва тасдиқ", tabs: ["Қабули маблағ", "Қурб", "Буҷет", "Тарифҳо", "Маҳдудиятҳо"], fields: ["Усули пардохт", "Рақами қабул", "Тасдиқи қабули маблағ", "Қурби ҳисоб", "Буҷети сабтшуда", "Захираи муҳофизатшуда", "Ҳадди маржа / Ҳадаф"], side: ["Ҳаққи LakLak", "Нигоҳдорӣ", "Иқтидори харид", "Санаи эътибор"], held: "Маълумот дастрас нест", unset: "Ҳанӯз тасдиқ ё сабт нашудааст.", readOnly: "Танҳо дидани танзимоти сабтшуда. Тағйирот ва фаъолкунӣ аз ин экран иҷро намешаванд.", carriers: "Шартҳои карго", gap: "Аз буҷети сабтшуда бақия ё имкони харид ҳисоб карда намешавад." },
  ru: { finance: "Финансы", version: "Версия", owner: "Только владелец", title: "Настройки финансов", history: "История уведомлений", main: "Приём средств и ограничения", oversight: "Контроль и подтверждение", tabs: ["Приём средств", "Курс", "Бюджет", "Тарифы", "Ограничения"], fields: ["Способ оплаты", "Платёжные реквизиты", "Подтверждение приёма", "Курс расчёта", "Сохранённый бюджет", "Защищённый резерв", "Минимальная / целевая маржа"], side: ["Комиссия LakLak", "Хранение", "Доступно для закупок", "Дата вступления в силу"], held: "Данные недоступны", unset: "Сохранённых настроек пока нет.", readOnly: "Только просмотр сохранённых настроек. Здесь нельзя изменить или активировать правила.", carriers: "Условия перевозчиков", gap: "Сохранённый бюджет не показывает остаток средств или доступный лимит закупок." },
} as const;

export function FinanceSettingsEvidence({ lang, navigate, uzbek = false, client }: { lang: Lang; navigate?: ((path: string) => void) | undefined; uzbek?: boolean; client?: AccessClient | undefined }) {
  const t = copy[lang];
  const [view, setView] = useState(0);
  const [result, setResult] = useState<"saved" | "changed" | null>(null);
  const state = useOwnerRead(uzbek ? "/api/v1/owner/finance/settings?include=capacity" : "/api/v1/owner/finance/settings", schema, 12_000);
  const settings = state.status === "ready" ? state.data.settings : null;
  const shortage = state.status === "ready" ? state.data.liquidity_shortage ?? null : null;
  const locale = uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : "tg-TJ";
  const monetary = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat(locale, { currency: "TJS", style: "currency", currencyDisplay: "code" }).format(value / 100);
  const rate = (value: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(value / 10_000);
  const nav = (path: string, label: string, className?: string) => <a className={className} href={path} onClick={(e) => {
    if (!navigate || e.button || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); navigate(path);
  }}>{label}</a>;
  const values = ["—", "—", "—", "—", monetary(settings?.budget_tjs_minor), monetary(settings?.protected_reserve_tjs_minor),
    settings ? `${rate(settings.min_margin_bps)} / ${rate(settings.target_margin_bps)}` : "—"];
  if (uzbek) return <section data-testid="finance-settings-evidence">
    <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px]">Молия созламалари</h1>
      {nav("/admin/finance", "Молия", "inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-cinnabar-dark hover:bg-cinnabar-soft")}
    </header>
    <div className="grid gap-4 lg:grid-cols-2">
      <section data-testid="finance-settings-panel" className="min-w-0 rounded-2xl bg-paper-raised p-6">
        <h2 className="text-xl font-bold">Бюджет ва маржа</h2>
        {shortage === true && <div className="mt-3"><BlockMessage text="Ҳисоб дафтаридаги тасдиқланган маблағ ҳимояланган захира ва мавжуд мажбуриятларга етмайди. Шу маблағга боғлиқ янги мажбуриятлар тўхтатилган." /></div>}
        {settings !== null && shortage === null && <p className="mt-3 text-sm text-ink-secondary" role="status">Захира учун маблағ етарлилиги ҳозирча тасдиқланмаган.</p>}
        {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} uzbek />
          : !settings ? <p className="mt-3 text-sm text-ink-secondary" role="status">Ҳали молия созламалари сақланмаган.</p>
            : <dl className="mt-3 divide-y divide-divider">{[
              ["Сақланган бюджет", monetary(settings.budget_tjs_minor)], ["Ҳимояланган захира", monetary(settings.protected_reserve_tjs_minor)],
              ["Энг кам маржа", rate(settings.min_margin_bps)], ["Мақсадли маржа", rate(settings.target_margin_bps)],
            ].map(([label, value]) => <div key={label} className="flex min-h-11 flex-wrap items-center justify-between gap-3 py-2 text-sm">
              <dt>{label}</dt><dd className="font-semibold">{value}</dd>
            </div>)}</dl>}
        <p className="mt-3 text-sm text-ink-secondary">Бюджет жорий пул қолдиғи ёки харид лимити эмас.</p>
        {settings?.effective_at && Number.isFinite(Date.parse(settings.effective_at)) && <p className="mt-2 text-xs text-ink-secondary">
          Амал қилиш санаси: <time dateTime={settings.effective_at}>{new Date(settings.effective_at).toLocaleString(locale, { timeZone: "Asia/Dushanbe" })}</time>
        </p>}
      </section>
      <aside className="min-w-0 rounded-2xl bg-paper-raised p-6">
        <h2 className="text-xl font-bold">Ўзгартириш</h2>
        {result && <p role="status" className="mt-3 rounded-xl bg-card-surface p-3 text-sm font-semibold">{result === "saved" ? "Созламалар сақланди." : "Созламалар бошқа ойнада ўзгарган. Янги қийматларни текширинг."}</p>}
        {client && state.status === "ready"
          ? <FinanceSettingsForm key={settings?.version ?? 0} saved={settings} client={client}
            onSaved={(next) => { setResult(next); state.retry(); }} />
          : <p className="mt-3 text-sm text-ink-secondary">{client ? "Аввал сақланган созламалар юкланиши керак." : "Ҳозир фақат кўриш мумкин."}</p>}
        <div className="mt-2 flex flex-col items-start">
          {nav("/admin/receiving", "Банк реквизитлари", "inline-flex min-h-11 items-center font-semibold text-cinnabar-dark")}
          {nav("/admin/carriers", "Карго тарифлари", "inline-flex min-h-11 items-center font-semibold text-cinnabar-dark")}
        </div>
      </aside>
    </div>
    <ExchangeRatesPanel editable={Boolean(client)} />
  </section>;
  const rows = view === 2 ? [4, 5] : view === 4 ? [5, 6] : [0, 1, 2, 3, 4, 5, 6];
  return <section data-testid="finance-settings-evidence">
    <p className="min-h-5 text-sm leading-5 text-ink-secondary">{nav("/admin/finance", t.finance)}{settings ? ` / ${t.version} ${settings.version}` : ""}{` / ${t.owner}`}</p>
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      {nav("/admin/alerts", t.history, "inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]")}
    </header>
    <div className="mt-[32px] flex min-w-0 gap-2.5 overflow-x-auto">
      {t.tabs.map((label, index) => <button key={label} type="button" disabled={index === 1 || index === 3} title={index === 1 || index === 3 ? t.held : undefined}
        aria-pressed={view === index} onClick={() => setView(index)}
        className={`min-h-10 min-w-[99px] shrink-0 whitespace-nowrap rounded-[10px] px-4 text-sm font-medium disabled:opacity-55 ${view === index ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"} ${index === 0 ? "sm:min-w-[146px]" : ""}`}>{label}</button>)}
    </div>
    <div className="mt-[26px] grid gap-5 lg:grid-cols-[674fr_380fr]">
      <section data-testid="finance-settings-panel" aria-busy={state.status === "loading" || undefined} className="min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 lg:min-h-[664px]">
        <h2 className="text-[19px] font-bold leading-[27px]">{view === 0 ? t.main : t.tabs[view]}</h2>
        {state.status === "ready" && !settings && <p className="mt-3 text-sm text-ink-secondary">{t.unset}</p>}
        {state.status === "failed" ? <div className="mt-4"><OwnerReadMessage lang={lang} state={state} /></div> :
          <dl className="mt-[21px] divide-y divide-divider">{rows.map((index) => <div key={index} className="grid min-h-[81px] items-center gap-2 py-3 sm:grid-cols-[220px_1fr]">
            <dt className="text-sm text-ink-secondary">{t.fields[index]}</dt>
            <dd className="flex min-h-12 min-w-0 items-center break-words rounded-[10px] bg-paper px-3.5 font-semibold" title={values[index] === "—" ? t.held : undefined}>
              {state.status === "loading" && index >= 4 ? <span className="h-5 w-24 animate-pulse rounded bg-card-surface motion-reduce:animate-none" aria-hidden="true" /> : values[index]}
            </dd>
          </div>)}</dl>}
      </section>
      <aside className="min-w-0 rounded-2xl bg-paper-raised px-6 pb-5 pt-5 lg:min-h-[664px]">
        <h2 className="text-[19px] font-bold leading-[27px]">{t.oversight}</h2>
        <dl className="mt-3 divide-y divide-divider">{t.side.map((label, index) => <div key={label} className="min-h-[84px] py-3">
          <dt className="text-sm text-ink-secondary">{label}</dt>
          <dd className="mt-2 font-semibold">
            {index === 1 ? nav("/admin/carriers", t.carriers, "text-cinnabar-dark") :
              index === 3 && settings?.effective_at && Number.isFinite(Date.parse(settings.effective_at)) ? <time dateTime={settings.effective_at}>{new Date(settings.effective_at).toLocaleString(locale)}</time> : "—"}
          </dd>
        </div>)}</dl>
        <p className="mt-4 rounded-xl bg-card-surface p-4 text-sm text-ink-secondary">{t.readOnly}</p>
        <p className="mt-3 text-sm text-ink-secondary">{t.gap}</p>
      </aside>
    </div>
  </section>;
}
