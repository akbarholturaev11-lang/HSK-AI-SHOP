import type { AccessClient } from "./access/api";
import { ReceivingDraftWorkspace } from "./receiving/ReceivingDraftWorkspace";
// Operator section registry, navigation bar, and panel host for /admin/* routes.
// Customer-facing catalog data keeps established TJ/RU locales; the admin shell is Uzbek Cyrillic.
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { IntakeDraft, IntakeSearchProduct, SkuMedia } from "@hsk-ai-shop/shared";
import type { Lang } from "./access/copy";
import { Logo } from "../ui/Logo";
import { OperationsHistory } from "./alerts/OperationsHistory";
import { DemandOverview, RecommendationRules } from "./demand/DemandOverview";
import type { DemandPeriod } from "./demand/demandRead";
import { FinanceSettingsEvidence } from "./finance/settings/FinanceSettingsEvidence";
import { createIntakeClient } from "./intake/api";
import { IntakeView } from "./intake/IntakeView";
import { IntakeEvidence } from "./intake/IntakeEvidence";
import { MarketingMaterialsPanel } from "./marketing/MarketingMaterialsPanel";
import { FinanceOverview } from "./finance/FinanceOverview";
import { createMediaClient } from "./media/api";
import { MediaEvidence } from "./media/MediaEvidence";
import { MediaView } from "./media/MediaView";
import { createProductsClient } from "./products/api";
import { LakLakStock } from "./marketplace/LakLakStock";
import { ProductCodesView } from "./qr/ProductCodesView";
import { ProductsView } from "./products/ProductsView";
import { ReturnCases } from "./refunds/ReturnCases";
import { OrderEvidence } from "./OrderEvidence";
import { CustomCommerceEvidence } from "./CustomCommerceEvidence";
import { AdminOrdersWorkspace, type AdminOrderView } from "./AdminOrdersWorkspace";
import { LogisticsEvidence } from "./batches/LogisticsEvidence";
import { CarrierDirectory } from "./carriers/CarrierDirectory";
import { CatalogJobs } from "./jobs/CatalogJobs";
import { CustomerMessages } from "./support/CustomerMessages";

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
  | "alerts"
  | "support";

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
  { id: "support", path: "/admin/support", label: { tj: "Паёмҳои мизоҷон", ru: "Сообщения клиентов" } },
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

export const ADMIN_LABEL: Readonly<Record<AdminSectionId, string>> = {
  overview: "Асосий", settings: "Созламалар", queue: "Буюртмалар", products: "Товарлар",
  "product-codes": "Товар кодлари", intake: "Товар қабул қилиш", "catalog-jobs": "Агент вазифалари",
  media: "Товар расмлари", quotes: "Нарх таклифлари", payments: "Тўловни текшириш",
  purchase: "Харид", carriers: "Карго маълумотномаси", batches: "Жўнатмалар", returns: "Қайтаришлар",
  refunds: "Пул қайтариш", finance: "Молия", "finance-settings": "Молия созламалари", receiving: "Банк реквизитлари",
  marketplace: "LakLak", marketing: "Маркетинг", "recommendation-rules": "Тавсия қоидалари",
  demand: "Таҳлил", alerts: "Хабарлар", support: "Мижоз хатлари",
};

const GROUPS = [
  { id: "products", children: ["product-codes", "intake", "catalog-jobs", "media", "marketplace"] },
  { id: "queue", children: ["quotes", "purchase", "support"] },
  { id: "carriers", children: ["batches"] },
  { id: "returns", children: [] },
  { id: "finance", children: ["payments", "refunds", "finance-settings", "receiving"] },
  { id: "demand", children: ["recommendation-rules"] },
  { id: "marketing", children: [] },
] as const;
type PrimaryId = (typeof GROUPS)[number]["id"] | "overview" | "alerts" | "settings" | "down";
const ICONS: Record<PrimaryId, string> = {
  overview: "M3 10 12 3l9 7v11H3z M9 21v-7h6v7",
  products: "M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 5 9-5 M12 12v9",
  queue: "M7 4h10l3 4v13H4V8z M4 8h16 M9 13h6 M9 17h4",
  finance: "M3 6h18v12H3z M3 10h18 M6 15h4",
  demand: "M4 20V4 M4 20h16 M8 15l4-5 4 2 4-6",
  alerts: "M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4",
  settings: "M9 4h6l1 3 3 1v7l-3 1-1 4H9l-1-4-3-1V8l3-1z M14 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0",
  carriers: "M2 5h13v12H2z M15 9h4l3 4v4h-7 M8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0 M20 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  returns: "M9 5 4 10l5 5 M4 10h10a5 5 0 0 1 0 10h-2",
  marketing: "M3 10l15-5v14L3 14z M8 15l1 4h4",
  down: "m6 9 6 6 6-6",
};

function SectionIcon({ id, small = false }: { id: PrimaryId; small?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={small ? "size-4 shrink-0" : "size-[22px] shrink-0"}><path d={ICONS[id]} /></svg>;
}

function navigationLink(event: MouseEvent<HTMLAnchorElement>, path: string, navigate: (path: string) => void) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  navigate(path);
}

export function ShopAdminHeader({ activeId, navigate }: { activeId?: AdminSectionId; navigate?: (path: string) => void }) {
  const picker = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dismiss = (ev: PointerEvent) => {
      if (ev.target instanceof Node && picker.current?.open && !picker.current.contains(ev.target)) picker.current.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  return <header className="shop-admin-top" data-testid="shop-admin-top" lang="uz-Cyrl">
    {navigate ? (
      <details ref={picker} className="shop-admin-picker" onKeyDown={(ev) => {
        if (ev.key === "Escape" && picker.current?.open) {
          picker.current.open = false;
          picker.current.querySelector("summary")?.focus();
        }
      }}>
        <summary className="shop-admin-brand" aria-label="Панелни танлаш"><Logo size={32} />HSK AI SHOP <SectionIcon id="down" small /></summary>
        <div className="shop-admin-picker-options" aria-label="Панеллар">
          <button type="button" className="shop-admin-picker-current" onClick={() => { if (picker.current) picker.current.open = false; }}>
            HSK AI SHOP <span className="text-xs">Жорий панел</span>
          </button>
          <a href="https://hskai.app/admin/" className="shop-admin-picker-other">HSK AI <span className="text-xs">Панелга ўтиш</span></a>
        </div>
      </details>
      ) : <div className="shop-admin-brand"><Logo size={32} />HSK AI SHOP</div>}
    {navigate && <div className="shop-admin-top-actions">
      {(["settings", "alerts"] as const).map((id) => {
        const path = id === "settings" ? "/admin/settings" : "/admin/alerts";
        return <a key={id} href={path} className="shop-admin-top-icon"
          aria-label={ADMIN_LABEL[id]} title={ADMIN_LABEL[id]} aria-current={activeId === id ? "page" : undefined}
          onClick={(event) => navigationLink(event, path, navigate)}>
          <SectionIcon id={id} />
        </a>;
      })}
    </div>}
  </header>;
}

export { AdminBackButton } from "./navigation/BackButton";

export function AdminSectionNav({ activeId, navigate }: { activeId: AdminSectionId; navigate: (path: string) => void }) {
  const menu = useRef<HTMLDialogElement>(null);
  const activeGroup = GROUPS.find((group) => group.id === activeId || (group.children as readonly AdminSectionId[]).includes(activeId));
  const primary = (id: PrimaryId, label: string, view: "rail" | "dock" | "menu" = "rail") => {
    const section = ADMIN_SECTIONS.find((item) => item.id === id);
    if (!section) return null;
    const active = id === activeId || id === activeGroup?.id;
    return (
      <a key={id} href={section.path} aria-current={id === activeId ? "page" : undefined}
        data-admin-section={id} data-admin-primary={view === "rail" ? true : undefined}
        onClick={(event) => navigationLink(event, section.path, (path) => {
          if (view === "menu") menu.current?.close();
          navigate(path);
        })}
        className={view === "dock"
          ? `flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-0.5 text-center text-[11px] font-semibold leading-tight ${active ? "bg-cinnabar-soft text-cinnabar-dark" : "text-ink-secondary"}`
          : `flex min-h-11 shrink-0 items-center gap-3 rounded-xl px-3 text-[15px] focus-visible:outline-2 focus-visible:outline-cinnabar-dark ${active ? "bg-cinnabar-soft font-semibold text-ink" : "font-medium text-ink-secondary hover:bg-card-surface hover:text-ink"}`}
      >
        <SectionIcon id={id} />{label}
      </a>
    );
  };
  return (
    <aside className="shop-admin-rail lg:sticky lg:top-[var(--admin-top-height)] lg:flex lg:flex-col lg:overflow-y-auto" lang="uz-Cyrl">
      <nav aria-label="Бўлимлар" data-testid="admin-section-nav"
        className="hidden gap-1.5 overflow-y-auto px-3 py-5 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
        {primary("overview", ADMIN_LABEL.overview)}
        {GROUPS.map((group) => primary(group.id, group.id === "carriers" ? "Етказиш" : ADMIN_LABEL[group.id]))}
      </nav>
      <nav aria-label="Асосий бўлимлар" data-testid="admin-mobile-nav" className="shop-admin-dock fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-divider lg:hidden">
        {primary("overview", ADMIN_LABEL.overview, "dock")}
        {primary("products", ADMIN_LABEL.products, "dock")}
        {primary("queue", ADMIN_LABEL.queue, "dock")}
        {primary("finance", ADMIN_LABEL.finance, "dock")}
        <button type="button" onClick={() => menu.current?.showModal()} aria-haspopup="dialog"
          className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-semibold ${activeGroup && ["carriers","returns","demand","marketing"].includes(activeGroup.id) ? "bg-cinnabar-soft text-cinnabar-dark" : "text-ink-secondary"}`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-[22px]"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></svg>
          Яна
        </button>
      </nav>
      <dialog ref={menu} aria-label="Яна" className="shop-admin-menu fixed inset-x-0 bottom-0 top-auto w-full max-w-none overflow-auto rounded-t-2xl border-t border-divider px-4 pt-3 text-ink">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">Бошқа бўлимлар</h2>
          <button type="button" onClick={() => menu.current?.close()} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-cinnabar-dark">Ёпиш</button>
        </div>
        {primary("carriers", "Етказиш", "menu")}
        {primary("returns", ADMIN_LABEL.returns, "menu")}
        {primary("demand", ADMIN_LABEL.demand, "menu")}
        {primary("marketing", ADMIN_LABEL.marketing, "menu")}
      </dialog>
    </aside>
  );
}

export function AdminSectionSubNav({ activeId, navigate }: {
  activeId: AdminSectionId;
  navigate: (path: string) => void;
}) {
  const group = GROUPS.find((item) => item.id === activeId || (item.children as readonly AdminSectionId[]).includes(activeId));
  if (!group?.children.length) return null;
  const ids: readonly AdminSectionId[] = [group.id, ...group.children];
  return (
    <nav aria-label="Ички бўлимлар" className="flex gap-2 overflow-x-auto px-4 pb-1 pt-3 sm:px-8" lang="uz-Cyrl">
      {ids.map((id) => {
        const section = ADMIN_SECTIONS.find((entry) => entry.id === id);
        if (!section) return null;
        const active = id === activeId;
        return <a key={id} href={section.path} aria-current={active ? "page" : undefined}
          onClick={(event) => navigationLink(event, section.path, navigate)}
          className={`inline-flex min-h-11 shrink-0 items-center rounded-xl px-3 text-sm ${active ? "bg-cinnabar-soft font-semibold text-cinnabar-dark" : "bg-paper-raised text-ink"}`}>{ADMIN_LABEL[id]}</a>;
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
  showAgentDetails,
  orderView,
  onOrderView,
  demandPeriod,
  onDemandPeriod,
  hasContextBack = false,
  accessClient,
}: {
  showAgentDetails?: boolean;
  orderView?: AdminOrderView;
  onOrderView?: (view: AdminOrderView) => void;
  demandPeriod?: DemandPeriod | undefined;
  onDemandPeriod?: ((view: DemandPeriod) => void) | undefined;
  hasContextBack?: boolean;
  accessClient?: AccessClient;
  recordRef?: string | undefined;
  sectionId: Exclude<AdminSectionId, "settings">;
  lang: Lang;
  navigate?: ((path: string) => void) | undefined;
}) {
  const productsClient = useMemo(() => createProductsClient(), []);
  const shopLocale = lang === "tj" ? "tg" : "ru";

  return (
    <main className={`mx-auto max-w-[1360px] px-4 sm:px-8 ${["carriers", "catalog-jobs", "marketplace", "products", "batches", "finance", "quotes", "purchase", "returns", "alerts", "finance-settings", "payments", "refunds"].includes(sectionId) ? "pb-9 pt-7" : "py-6"}`} data-testid={`admin-panel-${sectionId}`}>
      {sectionId === "queue" && <AdminOrdersWorkspace lang={lang} uzbek={orderView !== undefined} {...(orderView !== undefined ? { view: orderView } : {})} {...(onOrderView ? { onView: onOrderView } : {})} {...(navigate ? { navigate } : {})} />}
      {sectionId === "product-codes" && <ProductCodesView key={recordRef ?? "registry"} lang={lang} navigate={navigate} uzbek={orderView !== undefined} recordRef={recordRef} hasContextBack={hasContextBack} />}
      {sectionId === "products" && <ProductsView key={recordRef ? `record:${recordRef}` : "list"} client={productsClient} lang={lang} uzbek={orderView !== undefined} navigate={navigate} recordRef={recordRef} />}
      {sectionId === "catalog-jobs" && <CatalogJobs lang={lang} navigate={navigate} uzbek={orderView !== undefined} {...(showAgentDetails === undefined ? {} : { showDetails: showAgentDetails })} />}
      {sectionId === "intake" && (orderView !== undefined ? <IntakeEvidence lang={lang} navigate={navigate} /> : <LiveIntakeSection lang={lang} />)}
      {sectionId === "media" && (orderView !== undefined ? <MediaEvidence lang={lang} recordRef={recordRef} navigate={navigate} /> : <LiveMediaSection lang={lang} />)}
      {sectionId === "payments" && <CustomCommerceEvidence key={recordRef ?? "payments"} lang={lang} area="payments" client={accessClient} navigate={navigate} recordRef={recordRef} uzbek={orderView !== undefined} hasContextBack={hasContextBack} />}
      {(sectionId === "quotes" || sectionId === "purchase") && <OrderEvidence key={sectionId} area={sectionId} lang={lang} client={accessClient} navigate={navigate} recordRef={recordRef} uzbek={orderView !== undefined} hasContextBack={hasContextBack} />}
      {sectionId === "carriers" && <CarrierDirectory lang={lang} navigate={navigate} uzbek={orderView !== undefined} />}
      {sectionId === "batches" && <LogisticsEvidence lang={lang} navigate={navigate} uzbek={orderView !== undefined} />}
      {sectionId === "returns" && <ReturnCases lang={lang} navigate={navigate} uzbek={orderView !== undefined} client={accessClient} />}
      {sectionId === "refunds" && <CustomCommerceEvidence key={recordRef ? `record:${recordRef}` : "list"} lang={lang} area="refunds" client={accessClient} navigate={navigate} recordRef={recordRef} uzbek={orderView !== undefined} hasContextBack={hasContextBack} />}
      {sectionId === "finance" && <FinanceOverview lang={lang} navigate={navigate} uzbek={orderView !== undefined} />}
      {sectionId === "finance-settings" && (
        <FinanceSettingsEvidence lang={lang} navigate={navigate} uzbek={orderView !== undefined} client={accessClient} />
      )}
      {sectionId === "receiving" && accessClient && orderView !== undefined && <ReceivingDraftWorkspace client={accessClient} />}
      {sectionId === "receiving" && (!accessClient || orderView === undefined) && <section data-testid="receiving-unavailable" className="mx-auto max-w-[720px] rounded-2xl bg-paper-raised p-6">
        <h1 className="text-[23px] font-bold">{orderView !== undefined ? "Банк реквизитлари" : lang === "ru" ? "Реквизиты приёма" : "Усулҳои қабули маблағ"}</h1>
        <p className="mt-3 text-sm text-ink-secondary">{orderView !== undefined ? "Бу ердан банк реквизитларини кўриб, ўзгартириб ёки фаоллаштириб бўлмайди." : lang === "ru"
          ? "Просмотр и изменение платёжных реквизитов в этом кабинете недоступны."
          : "Дидан ва иваз кардани реквизитҳои пардохт дар ин кабинет дастрас нест."}</p>
        <a href="/admin/finance" className="mt-3 inline-flex min-h-11 items-center font-semibold text-cinnabar-dark" onClick={(e) => {
          if (!navigate || e.button || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
          e.preventDefault(); navigate("/admin/finance");
        }}>{orderView !== undefined ? "Молияга қайтиш" : lang === "ru" ? "Назад к финансам" : "Бозгашт ба молия"}</a>
      </section>}
      {sectionId === "marketplace" && <LakLakStock lang={lang} navigate={navigate} uzbek={orderView !== undefined} />}
      {sectionId === "marketing" && <MarketingMaterialsPanel locale={shopLocale} uzbek={orderView !== undefined} />}
      {sectionId === "demand" && <DemandOverview lang={lang} navigate={navigate} uzbek={orderView !== undefined} period={demandPeriod} onPeriod={onDemandPeriod} />}
      {sectionId === "recommendation-rules" && <RecommendationRules lang={lang} navigate={navigate} uzbek={orderView !== undefined} hasContextBack={hasContextBack} />}
      {sectionId === "support" && (orderView !== undefined ? <CustomerMessages /> : <h1 className="text-[23px] font-bold">{lang === "ru" ? "Сообщения клиентов" : "Паёмҳои мизоҷон"}</h1>)}
      {sectionId === "alerts" && (
        <OperationsHistory lang={lang} navigate={navigate} uzbek={orderView !== undefined} />
      )}
    </main>
  );
}
