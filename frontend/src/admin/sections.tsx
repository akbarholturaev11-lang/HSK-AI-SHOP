// Operator section registry, navigation bar, and panel host for /admin/* routes.
// Uses only approved design-system tokens and TJ/RU copy.
import { useEffect, useMemo, useRef, useState } from "react";
import type { IntakeDraft, IntakeSearchProduct, SkuMedia } from "@hsk-ai-shop/shared";
import type { Lang } from "./access/copy";
import { OperationsHistory } from "./alerts/OperationsHistory";
import { DemandOverview, RecommendationRules } from "./demand/DemandOverview";
import { FinanceSettingsEvidence } from "./finance/settings/FinanceSettingsEvidence";
import { createIntakeClient } from "./intake/api";
import { IntakeView } from "./intake/IntakeView";
import { MarketingMaterialsPanel } from "./marketing/MarketingMaterialsPanel";
import { FinanceOverview } from "./finance/FinanceOverview";
import { createMediaClient } from "./media/api";
import { MediaView } from "./media/MediaView";
import { createProductsClient } from "./products/api";
import { LakLakStock } from "./marketplace/LakLakStock";
import { ProductCodesView } from "./qr/ProductCodesView";
import { ProductsView } from "./products/ProductsView";
import { ReturnCases } from "./refunds/ReturnCases";
import { OrderEvidence } from "./OrderEvidence";
import { CustomCommerceEvidence } from "./CustomCommerceEvidence";
import { AdminOrdersWorkspace } from "./AdminOrdersWorkspace";
import { LogisticsEvidence } from "./batches/LogisticsEvidence";
import { CarrierDirectory } from "./carriers/CarrierDirectory";
import { CatalogJobs } from "./jobs/CatalogJobs";

export type AdminSectionId =
  | "overview"
  | "settings"
  | "queue"
  | "products"
  | "product-codes"
  | "intake"
  | "catalog-jobs"
  | "media"
  | "quotes"
  | "payments"
  | "purchase"
  | "carriers"
  | "batches"
  | "returns"
  | "refunds"
  | "finance"
  | "finance-settings"
  | "receiving"
  | "marketplace"
  | "marketing"
  | "recommendation-rules"
  | "demand"
  | "alerts";

export interface AdminSectionMeta {
  readonly id: AdminSectionId;
  readonly path: string;
  readonly label: Readonly<Record<Lang, string>>;
}

const DEFAULT_ADMIN_SECTION: AdminSectionMeta = {
  id: "settings",
  path: "/admin/settings",
  label: { tj: "Танзимот ва дастрасӣ", ru: "Настройки и доступ" },
};

export const OVERVIEW_PATH = "/admin/overview";
const OVERVIEW_SECTION = { id: "overview", path: OVERVIEW_PATH, label: { tj: "Шарҳи умумӣ", ru: "Обзор" } } as const;

export const ADMIN_SECTIONS: readonly AdminSectionMeta[] = [
  OVERVIEW_SECTION,
  DEFAULT_ADMIN_SECTION,
  { id: "queue", path: "/admin/queue", label: { tj: "Навбати амалҳо", ru: "Очередь действий" } },
  { id: "products", path: "/admin/products", label: { tj: "Молҳо ва пешниҳодҳо", ru: "Товары и предложения" } },
  { id: "product-codes", path: "/admin/product-codes", label: { tj: "Рамзҳои оммавӣ", ru: "Публичные коды" } },
  { id: "catalog-jobs", path: "/admin/catalog-jobs", label: { tj: "Вазифаҳои агент", ru: "Задачи агента" } },
  { id: "intake", path: "/admin/intake", label: { tj: "Қабули мол", ru: "Приёмка товара" } },
  { id: "media", path: "/admin/media", label: { tj: "Медиаи SKU", ru: "Медиа SKU" } },
  { id: "quotes", path: "/admin/quotes", label: { tj: "Нархгузорӣ", ru: "Предложения" } },
  { id: "payments", path: "/admin/payments", label: { tj: "Пардохтҳо", ru: "Сверка оплат" } },
  { id: "purchase", path: "/admin/purchase", label: { tj: "Харид", ru: "Закупка" } },
  { id: "carriers", path: "/admin/carriers", label: { tj: "Интиқолдиҳандагон", ru: "Перевозчики" } },
  { id: "batches", path: "/admin/batches", label: { tj: "Партияҳо", ru: "Партии и посылки" } },
  { id: "returns", path: "/admin/returns", label: { tj: "Парвандаҳои баргардонӣ", ru: "Дела по возвратам" } },
  { id: "refunds", path: "/admin/refunds", label: { tj: "Баргардонидан", ru: "Возвраты" } },
  { id: "finance", path: "/admin/finance", label: { tj: "Молия", ru: "Финансы" } },
  { id: "finance-settings", path: "/admin/finance-settings", label: { tj: "Меъёрҳои молиявӣ", ru: "Настройки финансов" } },
  { id: "receiving", path: "/admin/receiving", label: { tj: "Усулҳои қабули маблағ", ru: "Реквизиты приёма" } },
  { id: "marketplace", path: "/admin/marketplace", label: { tj: "LakLak", ru: "LakLak" } },
  { id: "marketing", path: "/admin/marketing", label: { tj: "Маркетинг", ru: "Маркетинг" } },
  { id: "demand", path: "/admin/demand", label: { tj: "Талабот", ru: "Спрос" } },
  { id: "recommendation-rules", path: "/admin/demand/rules", label: { tj: "Қоидаҳои тавсия", ru: "Правила рекомендаций" } },
  { id: "alerts", path: "/admin/alerts", label: { tj: "Ҳисобот ва огоҳиҳо", ru: "Отчёты и сигналы" } },
] as const;

const SECTION_BY_PATH = new Map<string, AdminSectionMeta>(
  ADMIN_SECTIONS.map((section) => [section.path, section]),
);

function normalizeAdminPath(path: string): string {
  const clean = path.split(/[?#]/, 1)[0] ?? path;
  return clean.length > 1 && clean.endsWith("/") ? clean.slice(0, -1) : clean;
}

export function isKnownAdminSectionPath(path: string): boolean {
  const normalized = normalizeAdminPath(path);
  return normalized === "/admin" || SECTION_BY_PATH.has(normalized);
}

export function resolveAdminSection(path: string): AdminSectionMeta {
  const normalized = normalizeAdminPath(path);
  return normalized === "/admin" ? OVERVIEW_SECTION : (SECTION_BY_PATH.get(normalized) ?? DEFAULT_ADMIN_SECTION);
}

const NAV_ARIA_LABEL: Readonly<Record<Lang, string>> = {
  tj: "Бахшҳои оператор",
  ru: "Разделы оператора",
};

const GROUPS = [
  { id: "products", label: { tj: "Маҳсулот", ru: "Товары" }, children: ["product-codes", "intake", "catalog-jobs", "media", "marketplace"] },
  { id: "queue", label: { tj: "Фармоишҳо", ru: "Заказы" }, children: ["quotes", "purchase", "carriers", "batches", "returns"] },
  { id: "finance", label: { tj: "Молия", ru: "Финансы" }, children: ["payments", "refunds", "finance-settings", "receiving"] },
  { id: "demand", label: { tj: "Таҳлил", ru: "Аналитика" }, children: ["recommendation-rules", "marketing"] },
] as const;
const sidebarTitles = {
  tj: { management: "ИДОРАКУНӢ", alerts: "Огоҳиномаҳо", settings: "Танзимот", owner: "Соҳиб", nested: "Зербахшҳо", more: "Бештар", close: "Пӯшидан", orders: "Фармоиш", mobile: "Бахшҳои асосии оператор" },
  ru: { management: "УПРАВЛЕНИЕ", alerts: "Уведомления", settings: "Настройки", owner: "Владелец", nested: "Подразделы", more: "Ещё", close: "Закрыть", orders: "Заказы", mobile: "Главные разделы оператора" },
} as const;
type PrimaryId = (typeof GROUPS)[number]["id"] | "overview" | "alerts" | "settings" | "owner";
const ICONS: Record<PrimaryId, string> = {
  overview: "M3 10 12 3l9 7v11H3z M9 21v-7h6v7",
  products: "M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 5 9-5 M12 12v9",
  queue: "M7 4h10l3 4v13H4V8z M4 8h16 M9 13h6 M9 17h4",
  finance: "M3 6h18v12H3z M3 10h18 M6 15h4",
  demand: "M4 20V4 M4 20h16 M8 15l4-5 4 2 4-6",
  alerts: "M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4",
  settings: "M9 4h6l1 3 3 1v7l-3 1-1 4H9l-1-4-3-1V8l3-1z M14 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0",
  owner: "M5 21a7 7 0 0 1 14 0 M16 8a4 4 0 1 0-8 0 4 4 0 0 0 8 0",
};
function SectionIcon({ id }: { id: PrimaryId }) {
  return <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="size-[22px] shrink-0"><path d={ICONS[id]} /></svg>;
}
export function AdminSectionNav({
  lang,
  activeId,
  navigate,
  displayName = null,
  onLang,
}: {
  lang: Lang;
  activeId: AdminSectionId;
  navigate: (path: string) => void;
  displayName?: string | null;
  onLang?: (lang: Lang) => void;
}) {
  const t = sidebarTitles[lang];
  const menu = useRef<HTMLDialogElement>(null);
  const activeGroup = GROUPS.find((group) => group.id === activeId || (group.children as readonly string[]).includes(activeId));
  const primary = (id: PrimaryId, label: string, view: "rail" | "dock" | "menu" = "rail") => {
    const section = ADMIN_SECTIONS.find((item) => item.id === id);
    if (!section) return null;
    const active = id === activeId || id === activeGroup?.id;
    return (
      <a
        key={id}
        href={section.path}
        aria-current={id === activeId ? "page" : undefined}
        data-admin-section={id}
        data-admin-primary={view === "rail" ? true : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          if (view === "menu") menu.current?.close();
          navigate(section.path);
        }}
        className={view === "dock"
          ? `flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-center text-[11px] font-semibold leading-tight ${active ? "text-cinnabar-dark" : "text-ink-secondary"}`
          : `flex min-h-12 shrink-0 items-center gap-3 rounded-xl px-[14px] text-[15px] focus-visible:outline-2 focus-visible:outline-cinnabar-dark ${active ? "bg-cinnabar-soft font-bold text-cinnabar-dark" : "font-medium text-ink hover:bg-card-surface"}`}
      >
        <SectionIcon id={id} />{label}
      </a>
    );
  };
  return (
    <aside className="shop-admin-rail border-b border-divider lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto lg:border-b-0">
      <div className="flex justify-between gap-2 px-4 pb-2 pt-5 lg:px-6 lg:pb-[15px] lg:pt-7">
        <span className="text-[23px] font-extrabold leading-[33px]">HSK AI <span className="text-cinnabar-dark">SHOP</span></span>
        {onLang && <button className="min-h-11 min-w-11 rounded-xl border border-divider text-sm font-semibold lg:hidden" type="button" onClick={() => onLang(lang === "tj" ? "ru" : "tj")}>{lang.toUpperCase()}</button>}
      </div>
      <nav
        aria-label={NAV_ARIA_LABEL[lang]}
        data-testid="admin-section-nav"
        className="hidden items-center gap-1 overflow-x-auto px-3 pb-2 [scrollbar-width:none] lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:items-stretch lg:gap-0 lg:overflow-x-hidden lg:overflow-y-auto lg:pb-3"
      >
        <p className="hidden px-3 text-xs font-semibold leading-[18px] text-ink-secondary lg:mb-6 lg:block">{t.management}</p>
        {primary("overview", OVERVIEW_SECTION.label[lang])}
        <div className="hidden lg:mx-3 lg:mb-[21px] lg:mt-5 lg:block lg:h-px lg:shrink-0 lg:bg-divider" />
        <div className="flex gap-1 lg:flex-col lg:gap-2.5">
          {GROUPS.map((group) => primary(group.id, group.label[lang]))}
        </div>
        <div className="flex gap-1 lg:mt-auto lg:flex-col lg:gap-2.5 lg:pt-8">
          {primary("alerts", t.alerts)}
          {primary("settings", t.settings)}
        </div>
      </nav>
      <nav aria-label={t.mobile} data-testid="admin-mobile-nav" className="shop-admin-dock fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-divider lg:hidden">
        {primary("overview", OVERVIEW_SECTION.label[lang], "dock")}
        {primary("products", GROUPS[0].label[lang], "dock")}
        {primary("queue", t.orders, "dock")}
        {primary("finance", GROUPS[2].label[lang], "dock")}
        <button type="button" onClick={() => menu.current?.showModal()} aria-haspopup="dialog"
          className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-semibold ${activeGroup?.id === "demand" || activeId === "settings" || activeId === "alerts" ? "text-cinnabar-dark" : "text-ink-secondary"}`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-[22px]"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
          {t.more}
        </button>
      </nav>
      <dialog ref={menu} aria-label={t.more} className="shop-admin-menu fixed inset-x-0 bottom-0 top-auto w-full max-w-none overflow-auto rounded-t-2xl border-t border-divider px-4 pt-3 text-ink">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">{t.more}</h2>
          <button type="button" onClick={() => menu.current?.close()} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-cinnabar-dark">{t.close}</button>
        </div>
        {primary("demand", GROUPS[3].label[lang], "menu")}
        {primary("alerts", t.alerts, "menu")}
        {primary("settings", t.settings, "menu")}
      </dialog>
      <div className="hidden lg:mx-6 lg:mt-6 lg:flex lg:min-h-[139px] lg:shrink-0 lg:items-start lg:gap-3 lg:border-t lg:border-divider lg:pt-9">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-card-surface"><SectionIcon id="owner" /></span>
        <div className="min-w-0">
          <div className="break-words text-base font-semibold">{displayName || t.owner}</div>
          {onLang && <button className="min-h-11 rounded-md px-1 text-sm font-medium text-ink-secondary" type="button" onClick={() => onLang(lang === "tj" ? "ru" : "tj")}>{lang.toUpperCase()}</button>}
        </div>
      </div>
    </aside>
  );
}

export function AdminSectionSubNav({ lang, activeId, navigate }: {
  lang: Lang;
  activeId: AdminSectionId;
  navigate: (path: string) => void;
}) {
  const group = GROUPS.find((item) => item.id === activeId || (item.children as readonly string[]).includes(activeId));
  if (!group) return null;
  const ids: readonly AdminSectionId[] = [group.id, ...group.children];
  return (
    <nav aria-label={sidebarTitles[lang].nested} className="flex gap-2 overflow-x-auto px-4 pb-1 pt-3 sm:px-8">
      {ids.map((id) => {
        const section = ADMIN_SECTIONS.find((entry) => entry.id === id);
        if (!section) return null;
        const active = id === activeId;
        return <a key={id} href={section.path} aria-current={active ? "page" : undefined} onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          navigate(section.path);
        }} className={`inline-flex min-h-11 shrink-0 items-center rounded-xl px-3 text-sm ${active ? "bg-cinnabar-soft font-semibold text-cinnabar-dark" : "bg-paper-raised text-ink"}`}>{section.label[lang]}</a>;
      })}
    </nav>
  );
}

function LiveIntakeSection({ lang }: { lang: Lang }) {
  const intakeClient = useMemo(() => createIntakeClient(), []);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<IntakeSearchProduct[]>([]);
  const [drafts, setDrafts] = useState<IntakeDraft[]>([]);

  useEffect(() => {
    let alive = true;
    void intakeClient
      .listDrafts()
      .then((list) => {
        if (alive) setDrafts(list);
      })
      .catch(() => {
        // Keep empty list when API is unreachable.
      });
    return () => {
      alive = false;
    };
  }, [intakeClient]);

  const runSearch = () => {
    void intakeClient
      .searchProducts(searchQuery)
      .then((items) => setSearchResults(items))
      .catch(() => setSearchResults([]));
  };

  return (
    <IntakeView
      lang={lang}
      searchQuery={searchQuery}
      searchResults={searchResults}
      drafts={drafts}
      onSearchChange={setSearchQuery}
      onSearchSubmit={runSearch}
    />
  );
}

function LiveMediaSection({ lang }: { lang: Lang }) {
  const mediaClient = useMemo(() => createMediaClient(), []);
  const [items, setItems] = useState<SkuMedia[]>([]);

  return (
    <MediaView
      locale={lang}
      items={items}
      client={mediaClient}
      onUpdated={(updated) =>
        setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      }
    />
  );
}

export function AdminSectionWorkspace({
  sectionId,
  lang,
  navigate,
  recordRef,
}: {
  recordRef?: string | undefined;
  sectionId: Exclude<AdminSectionId, "settings">;
  lang: Lang;
  navigate?: ((path: string) => void) | undefined;
}) {
  const productsClient = useMemo(() => createProductsClient(), []);
  const shopLocale = lang === "tj" ? "tg" : "ru";

  return (
    <main className={`mx-auto max-w-[1360px] px-4 sm:px-8 ${["carriers", "catalog-jobs", "marketplace", "products", "batches", "finance", "quotes", "purchase", "returns", "alerts", "finance-settings", "payments", "refunds"].includes(sectionId) ? "pb-9 pt-7" : "py-6"}`} data-testid={`admin-panel-${sectionId}`}>
      {sectionId === "queue" && <AdminOrdersWorkspace lang={lang} {...(navigate ? { navigate } : {})} />}
      {sectionId === "product-codes" && <ProductCodesView lang={lang} navigate={navigate} />}
      {sectionId === "products" && <ProductsView key={recordRef ? `record:${recordRef}` : "list"} client={productsClient} lang={lang} navigate={navigate} recordRef={recordRef} />}
      {sectionId === "catalog-jobs" && <CatalogJobs lang={lang} navigate={navigate} />}
      {sectionId === "intake" && <LiveIntakeSection lang={lang} />}
      {sectionId === "media" && <LiveMediaSection lang={lang} />}
      {sectionId === "payments" && <CustomCommerceEvidence lang={lang} area="payments" navigate={navigate} />}
      {(sectionId === "quotes" || sectionId === "purchase") && <OrderEvidence key={sectionId} area={sectionId} lang={lang} navigate={navigate} />}
      {sectionId === "carriers" && <CarrierDirectory lang={lang} navigate={navigate} />}
      {sectionId === "batches" && <LogisticsEvidence lang={lang} />}
      {sectionId === "returns" && <ReturnCases lang={lang} navigate={navigate} />}
      {sectionId === "refunds" && <CustomCommerceEvidence key={recordRef ? `record:${recordRef}` : "list"} lang={lang} area="refunds" navigate={navigate} recordRef={recordRef} />}
      {sectionId === "finance" && <FinanceOverview lang={lang} navigate={navigate} />}
      {sectionId === "finance-settings" && (
        <FinanceSettingsEvidence lang={lang} navigate={navigate} />
      )}
      {sectionId === "receiving" && <section data-testid="receiving-unavailable" className="mx-auto max-w-[720px] rounded-2xl bg-paper-raised p-6">
        <h1 className="text-[23px] font-bold">{lang === "ru" ? "Реквизиты приёма" : "Усулҳои қабули маблағ"}</h1>
        <p className="mt-3 text-sm text-ink-secondary">{lang === "ru"
          ? "Просмотр и изменение платёжных реквизитов в этом кабинете недоступны."
          : "Дидан ва иваз кардани реквизитҳои пардохт дар ин кабинет дастрас нест."}</p>
        <a href="/admin/finance" className="mt-3 inline-flex min-h-11 items-center font-semibold text-cinnabar-dark" onClick={(e) => {
          if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
          e.preventDefault(); navigate("/admin/finance");
        }}>{lang === "ru" ? "Назад к финансам" : "Бозгашт ба молия"}</a>
      </section>}
      {sectionId === "marketplace" && <LakLakStock lang={lang} navigate={navigate} />}
      {sectionId === "marketing" && <MarketingMaterialsPanel locale={shopLocale} />}
      {sectionId === "demand" && <DemandOverview lang={lang} navigate={navigate} />}
      {sectionId === "recommendation-rules" && <RecommendationRules lang={lang} navigate={navigate} />}
      {sectionId === "alerts" && (
        <OperationsHistory lang={lang} navigate={navigate} />
      )}
    </main>
  );
}
