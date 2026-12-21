import { useState, type ReactNode } from "react";
import { ownerCatalogJobsSchema, type CatalogJobsView, type OwnerCatalogJobs } from "@hsk-ai-shop/shared";
import type { Lang } from "../access/copy";
import { OwnerReadMessage, useOwnerRead } from "../OwnerReadSections";

const COPY = {
  tj: {
    crumb: "Маҳсулот / Воридоти мол", title: "Вазифаҳои агент", list: "Лоиҳаҳои сабтшуда",
    intake: "Кушодани қабули мол", products: "Маҳсулот", media: "Медиа", readOnly: "Танҳо барои дидан.",
    filter: ["Дар интизорӣ", "Бо хато", "Анҷомёфта"], labels: ["Мол / Вазифа", "Марҳила", "Навсозии охир", "Ҳолат", "Қадами баъдӣ"],
    empty: "Дар ин марҳила ягон вазифаи сабтшуда нест.", prev: "Пеш", next: "Баъд",
    state: { QUEUED: "Дар навбат", RUNNING: "Иҷро мешавад", RETRY_WAIT: "Интизори такрор", BLOCKED: "Баста шуд", SUCCEEDED: "Анҷом ёфт", FAILED: "Хато", CANCELLED: "Бекор шуд" },
    external: "Натиҷаи беруна номаълум", holding: "Дар дасти соҳиб",
    target: { product: "Маҳсулот", sku: "SKU", offer: "Пешниҳод", source: "Манбаъ", bundle: "Маҷмуа", category: "Категория", intake: "Қабули мол" },
    kind: { verify_source: "Санҷиши манбаъ", check_price: "Санҷиши нарх", review_media: "Санҷиши акс", publish_offer: "Нашри пешниҳод" },
  },
  ru: {
    crumb: "Товары / Приёмка", title: "Задачи агента", list: "Сохранённые задачи",
    intake: "Открыть приёмку", products: "Товары", media: "Медиа", readOnly: "Только просмотр.",
    filter: ["В ожидании", "С ошибкой", "Завершённые"], labels: ["Товар / задача", "Этап", "Обновлено", "Статус", "Следующий шаг"],
    empty: "На этом этапе нет сохранённых задач.", prev: "Назад", next: "Далее",
    state: { QUEUED: "В очереди", RUNNING: "В работе", RETRY_WAIT: "Ждёт повтора", BLOCKED: "Заблокирована", SUCCEEDED: "Выполнена", FAILED: "Ошибка", CANCELLED: "Отменена" },
    external: "Внешний результат неизвестен", holding: "У владельца",
    target: { product: "Товар", sku: "SKU", offer: "Предложение", source: "Источник", bundle: "Набор", category: "Категория", intake: "Приёмка" },
    kind: { verify_source: "Проверка источника", check_price: "Проверка цены", review_media: "Проверка изображений", publish_offer: "Публикация предложения" },
  },
} as const;

const UZ = {
  crumb: "Товарлар", title: "Агент вазифалари", list: "Сақланган вазифалар",
  intake: "Товар қабул қилиш", products: "Товарлар", media: "Товар расмлари", readOnly: "Фақат кўриш.",
  filter: ["Кутилмоқда", "Хатолар", "Якунланган"], labels: ["Товар / Вазифа", "Босқич", "Охирги ўзгариш", "Ҳолат", "Кейинги амал"],
  empty: "Бу босқичда сақланган вазифа йўқ.", prev: "Олдинги", next: "Кейинги",
  state: { QUEUED: "Навбатда", RUNNING: "Бажариляпти", RETRY_WAIT: "Қайта уриниш кутилмоқда", BLOCKED: "Тўхтатилган", SUCCEEDED: "Бажарилган", FAILED: "Хато", CANCELLED: "Бекор қилинган" },
  external: "Ташқи натижа номаълум", holding: "Эгасида",
  target: { product: "Товар", sku: "SKU", offer: "Таклиф", source: "Манба", bundle: "Тўплам", category: "Тоифа", intake: "Товар қабул қилиш" },
  kind: { verify_source: "Манбани текшириш", check_price: "Нархни текшириш", review_media: "Расмни текшириш", publish_offer: "Таклифни нашр қилиш" },
} as const;

const views = ["waiting", "attention", "finished"] as const;
const widths = ["28%", "20.5%", "17.5%", "17.5%", "16.5%"];
type Item = OwnerCatalogJobs["items"][number];

function Nav({ path, navigate, children, className }: {
  path: string; navigate?: ((path: string) => void) | undefined; children: ReactNode; className: string;
}) {
  return <a href={path} className={className} onClick={(e) => {
    if (!navigate || e.button !== 0 || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
    e.preventDefault(); navigate(path);
  }}>{children}</a>;
}

function when(value: string, lang: Lang, uzbek = false) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(uzbek ? "uz-Cyrl-UZ" : lang === "ru" ? "ru-RU" : "tg-TJ", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(date) : "—";
}

function JobRow({ item, lang, navigate, showDetails, uzbek }: { item: Item; lang: Lang; showDetails: boolean; uzbek: boolean; navigate?: ((path: string) => void) | undefined }) {
  const t = uzbek ? UZ : COPY[lang];
  const title = lang === "ru" ? item.title_ru : item.title_tj;
  const inspect = item.target_kind === "intake" ? ["/admin/intake", t.intake] : item.kind === "review_media" ? ["/admin/media", t.media] : ["/admin/products", t.products];
  const alert = item.external_effect_state === "UNKNOWN" || item.state === "FAILED" || item.state === "BLOCKED";
  const appearance = alert ? "bg-cinnabar-soft text-cinnabar-dark" : item.state === "SUCCEEDED" ? "bg-jade-soft text-jade-ink" : "bg-gold-soft text-gold-ink";
  const kind = (t.kind as Readonly<Record<string, string>>)[item.kind] ?? t.target[item.target_kind];
  return <tr className="text-sm" data-testid="catalog-agent-job">
    <td className="h-[86px] border-b border-divider px-2.5 py-2.5 break-words"><strong>{title ?? item.target_ref}</strong>{title && showDetails && <span className="mt-1 block text-xs text-ink-secondary">{item.target_ref}</span>}</td>
    <td className="border-b border-divider px-2.5 py-2.5 break-words">{kind}</td>
    <td className="border-b border-divider px-2.5"><time dateTime={item.updated_at}>{when(item.updated_at, lang, uzbek)}</time></td>
    <td className="border-b border-divider px-2.5 py-2.5">
      <span className={`inline-block break-words rounded-full px-3 py-1.5 text-xs font-semibold ${appearance}`}>{t.state[item.state]}</span>
      {item.external_effect_state === "UNKNOWN" && <p className="mt-1 text-xs text-cinnabar-dark">{t.external}</p>}
      {item.owner_holding && <p className="mt-1 text-xs text-ink-secondary">{t.holding}</p>}
    </td>
    <td className="border-b border-divider px-2.5">
      <Nav path={inspect[0] ?? "/admin/products"} navigate={navigate} className="inline-flex min-h-11 items-center font-semibold text-cinnabar-dark">{inspect[1]}</Nav>
    </td>
  </tr>;
}

export function CatalogJobs({ lang, navigate, showDetails = true, uzbek = false }: { lang: Lang; showDetails?: boolean; uzbek?: boolean; navigate?: ((path: string) => void) | undefined }) {
  const t = uzbek ? UZ : COPY[lang];
  const [view, setView] = useState<CatalogJobsView>("waiting");
  const [offset, setOffset] = useState(0);
  const result = useOwnerRead(`/api/v1/owner/catalog/jobs?view=${view}&offset=${offset}`, ownerCatalogJobsSchema, 12_000);
  const page = result.status === "ready" ? result.data : undefined;
  return <div data-testid="catalog-jobs">
    {!uzbek && <p className="min-h-5 text-sm leading-5 text-ink-secondary">{t.crumb}</p>}
    <header className="mt-[6px] flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-[29px] font-bold leading-[42px] lg:translate-y-[9px]">{t.title}</h1>
      <Nav path="/admin/intake" navigate={navigate} className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-cinnabar-dark px-4 font-semibold text-paper-raised sm:w-[272px]">{t.intake}</Nav>
    </header>
    <div className="mt-[32px] flex flex-wrap items-center gap-2.5">
      {views.map((value, index) => <button key={value} type="button" aria-pressed={view === value} onClick={() => { setView(value); setOffset(0); }}
        className={`min-h-10 min-w-[99px] rounded-[10px] px-3 text-sm font-medium ${index === 0 ? "sm:min-w-[137px]" : index === 2 ? "sm:min-w-[111px]" : ""} ${view === value ? "bg-ink text-paper-raised" : "bg-paper-raised text-ink"}`}>{t.filter[index]}</button>)}
      <span className="text-xs text-ink-secondary">{t.readOnly}</span>
    </div>
    <section data-testid="catalog-jobs-panel" aria-busy={result.status === "loading" || undefined} className="mt-[26px] min-w-0 rounded-2xl bg-paper-raised px-4 pb-5 pt-5 lg:min-h-[664px]">
      <h2 className="px-2 text-[19px] font-bold leading-[27px]">{t.list}</h2>
      <div role="region" aria-label={t.list} tabIndex={0} className="mt-[15px] overflow-x-auto">
        <table className="w-full min-w-[690px] table-fixed text-left">
          <thead><tr>{t.labels.map((label, index) => <th key={label} scope="col" style={{ width: widths[index] }} className="h-[42px] bg-card-surface px-2.5 text-[13px] font-semibold first:rounded-l-lg last:rounded-r-lg">{label}</th>)}</tr></thead>
          <tbody>{page?.items.map((item) => <JobRow key={item.id} item={item} lang={lang} navigate={navigate} showDetails={showDetails} uzbek={uzbek} />)}</tbody>
        </table>
      </div>
      {result.status === "ready" ? (page && !page.items.length ? <p className="px-2 py-5 text-sm text-ink-secondary">{t.empty}</p> : null) : <OwnerReadMessage lang={lang} state={result} rows={4} uzbek={uzbek} />}
      {(offset > 0 || page?.next_offset != null) && <div className="mt-4 flex justify-between gap-2">
        <button type="button" disabled={offset === 0 || result.status === "loading"} className="min-h-11 rounded-xl border border-divider px-4 disabled:opacity-50" onClick={() => setOffset((n) => Math.max(0, n - 20))}>{t.prev}</button>
        <button type="button" disabled={page?.next_offset == null} className="min-h-11 rounded-xl border border-divider px-4 disabled:opacity-50" onClick={() => { if (page?.next_offset != null) setOffset(page.next_offset); }}>{t.next}</button>
      </div>}
    </section>
  </div>;
}
