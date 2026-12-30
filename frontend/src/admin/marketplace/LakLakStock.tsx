import { useState } from "react";
import { ownerLakLakSnapshotSchema } from "@hsk-ai-shop/shared";
import type { Lang } from "../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";
import { LakLakManualManager } from "./LakLakManualManager";

const copy = {
  tj: { crumb: "Маҳсулот / Захира", title: "Захира ва интиқол ба LakLak", batch: "Рамзи силсила", products: "Маҳсулот", tabs: ["Ҳаракати мол", "Қабули LakLak", "Пуркунии захира"], metrics: ["Моликият", "Дар LakLak", "Бандшуда", "Барои фурӯш"], snapshot: "Охирин сабти LakLak", units: "дона", none: "Барои LakLak ҳанӯз сабти захира нест.", held: "Манбаи тасдиқшуда дастрас нест.", details: ["SKU", "Манбаъ", "Миқдор", "Санаи сабт"], disclaimer: "Як SKU аз охирин сабт. Ин бақияи зинда ё ҷамъи захира нест." },
  ru: { crumb: "Товары / Остатки", title: "Остатки и передача в LakLak", batch: "Код партии", products: "Товары", tabs: ["Движение товара", "Приёмка LakLak", "Пополнение"], metrics: ["В собственности", "В LakLak", "Зарезервировано", "Для продажи"], snapshot: "Последняя запись LakLak", units: "шт.", none: "Записей об остатках LakLak пока нет.", held: "Подтверждённый источник недоступен.", details: ["SKU", "Источник", "Количество", "Дата записи"], disclaimer: "Один SKU из последней записи. Это не текущий остаток и не общий запас." },
} as const;
export function LakLakStock({ lang, navigate, uzbek = false }: { lang: Lang; navigate?: ((path: string) => void) | undefined; uzbek?: boolean }) {
  const t = copy[lang];
  const [tab, setTab] = useState(0);
  const state = useOwnerRead("/api/v1/owner/marketplace/laklak/summary", ownerLakLakSnapshotSchema, 12_000);
  const stock = state.status === "ready" ? state.data.latest_stock : null;
  const quantity = stock?.quantity == null ? "—" : `${stock.quantity} ${t.units}`;
  if (uzbek) {
    const observed = stock && Number.isFinite(Date.parse(stock.observed_at)) ? stock : null;
    return <section data-testid="laklak-stock">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[29px] font-bold leading-[42px]">LakLak қолдиғи</h1>
        <a className="inline-flex min-h-11 items-center text-sm font-semibold text-cinnabar-dark" href="/admin/products" onClick={(event) => {
          if (!navigate || event.button || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
          event.preventDefault(); navigate("/admin/products");
        }}>Товарлар</a>
      </header>
      <section data-testid="laklak-stock-details" className="rounded-2xl bg-paper-raised p-5">
        <h2 className="text-xl font-bold">Охирги ёзув</h2>
        {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={2} uzbek />
          : !observed ? <p className="mt-3 text-sm" role="status">Тасдиқланган қолдиқ ёзуви йўқ.</p>
            : <dl className="mt-3 divide-y divide-divider text-sm">
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2"><dt>SKU</dt><dd className="break-all font-semibold">{observed.sku}</dd></div>
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2"><dt>Қайд этилган миқдор</dt><dd className="font-semibold">{observed.quantity === null ? "Номаълум" : `${observed.quantity} дона`}</dd></div>
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2"><dt>Қайд вақти</dt>
                <dd><time dateTime={observed.observed_at}>{new Date(observed.observed_at).toLocaleString("uz-Cyrl-UZ",{timeZone:"Asia/Dushanbe"})}</time></dd></div>
            </dl>}
        <p className="mt-3 text-sm text-ink-secondary">Бу битта SKU’нинг охирги ёзуви. Жонли қолдиқ ёки жами захира эмас.</p>
      </section>
      <LakLakManualManager onSummaryRefresh={state.retry} />
    </section>;
  }
  return <section data-testid="laklak-stock">
    <p className="min-h-5 text-sm leading-5 text-ink-secondary"><a href="/admin/products" onClick={(e) => {
      if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
      e.preventDefault(); navigate("/admin/products");
    }}>{t.products}</a>{t.crumb.slice(t.products.length)}</p>
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      <button type="button" disabled title={t.held} className="min-h-12 w-full rounded-xl bg-cinnabar-soft px-4 font-semibold text-cinnabar-dark opacity-70 sm:w-[272px]">{t.batch} · —</button>
    </header>
    <div className="mt-[32px] flex flex-wrap gap-2.5">
      {t.tabs.map((label, index) => <button type="button" key={label} aria-pressed={tab === index} onClick={() => setTab(index)}
        className={`min-h-10 rounded-[10px] px-3 text-sm font-medium sm:px-5 ${tab === index ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink-secondary"}`}>{label}</button>)}
    </div>
    <div className="mt-[26px] grid grid-cols-2 gap-3.5 lg:grid-cols-4" aria-busy={state.status === "loading" || undefined}>
      {t.metrics.map((label, index) => <section key={label} className="min-h-[114px] min-w-0 rounded-2xl bg-paper-raised p-[18px]">
        <h2 className="min-h-5 text-sm font-medium text-ink-secondary">{label}</h2>
        {index === 1 && state.status === "loading"
          ? <span aria-hidden="true" className="mt-3.5 block h-9 w-20 animate-pulse rounded-md bg-card-surface motion-reduce:animate-none" />
          : <p className="mt-3.5 break-words text-[25px] font-bold leading-9" title={index === 1 ? t.disclaimer : t.held}>{index === 1 ? quantity : "—"}</p>}
      </section>)}
    </div>
    <section data-testid="laklak-stock-details" className="mt-6 min-w-0 rounded-2xl bg-paper-raised px-4 pb-5 pt-5 lg:min-h-[526px]">
      <h2 className="px-2 text-[19px] font-bold leading-[27px]">{tab === 1 ? t.snapshot : t.tabs[tab]}</h2>
      {tab !== 1 ? <p className="mt-4 px-2 text-sm text-ink-secondary">{t.held}</p> : null}
      {tab !== 1 && <h3 className="mt-4 px-2 font-semibold">{t.snapshot}</h3>}
      <div role="region" aria-label={t.snapshot} tabIndex={0} className="mt-[15px] overflow-x-auto">
        <table className="w-full min-w-[400px] text-left">
          <thead><tr>{t.details.map((label) => <th key={label} scope="col" className="h-[42px] bg-card-surface px-2.5 text-[13px] first:rounded-l-lg last:rounded-r-lg">{label}</th>)}</tr></thead>
          <tbody>{stock && <tr className="border-b border-divider text-sm">
            <td className="h-20 break-all px-2.5 font-semibold">{stock.sku}</td><td className="px-2.5">LakLak</td><td className="px-2.5">{quantity}</td>
            <td className="px-2.5"><time dateTime={stock.observed_at}>{new Date(stock.observed_at).toLocaleString(lang === "ru" ? "ru-RU" : "tg-TJ")}</time></td>
          </tr>}</tbody>
        </table>
      </div>
      {state.status !== "ready" ? <OwnerReadMessage lang={lang} state={state} rows={1} />
        : <p className="mt-4 px-2 text-sm text-ink-secondary">{stock ? t.disclaimer : t.none}</p>}
    </section>
  </section>;
}
