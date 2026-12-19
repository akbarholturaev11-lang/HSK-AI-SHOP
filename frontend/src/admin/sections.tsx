// Operator section registry, navigation bar, and panel host for /admin/* routes.
// Uses only approved design-system tokens and TJ/RU copy.
import { useEffect, useMemo, useState } from "react";
import type { IntakeDraft, IntakeSearchProduct, SkuMedia } from "@hsk-ai-shop/shared";
import type { Lang } from "./access/copy";
import { ReportsAndAlertsPanel } from "./alerts/ReportsAndAlertsPanel";
import { A042BatchesParcels } from "./batches/A042BatchesParcels";
import { A041CarriersAdmin } from "./carriers/A041CarriersAdmin";
import { DemandAndRecommendationsPanel } from "./demand/DemandAndRecommendationsPanel";
import type { DemandDashboardViewModel, RecommendationPreviewModel } from "./demand/types";
import { A061FinanceDashboard, type A061DashboardViewModel } from "./finance/A061FinanceDashboard";
import {
  A065FinanceSettings,
  type FinanceSettingsSnapshot,
} from "./finance/settings/A065FinanceSettings";
import { createIntakeClient } from "./intake/api";
import { IntakeView } from "./intake/IntakeView";
import { MarketingMaterialsPanel } from "./marketing/MarketingMaterialsPanel";
import { LakLakEvidencePanel, type LakLakSummaryView } from "./marketplace/LakLakEvidencePanel";
import { createMediaClient } from "./media/api";
import { MediaView } from "./media/MediaView";
import { A062PaymentReconciliation } from "./payments/A062PaymentReconciliation";
import { createProductsClient } from "./products/api";
import { ProductsView } from "./products/ProductsView";
import { A033ManualPurchase } from "./purchase/A033ManualPurchase";
import { A031ActionQueue } from "./queue/A031ActionQueue";
import { A032QuoteBuilder } from "./quotes/A032QuoteBuilder";
import { A065ReceivingMethods } from "./receiving/A065ReceivingMethods";
import { A063RefundPayouts } from "./refunds/A063RefundPayouts";

export type AdminSectionId =
  | "settings"
  | "queue"
  | "products"
  | "intake"
  | "media"
  | "quotes"
  | "payments"
  | "purchase"
  | "carriers"
  | "batches"
  | "refunds"
  | "finance"
  | "finance-settings"
  | "receiving"
  | "marketplace"
  | "marketing"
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

export const ADMIN_SECTIONS: readonly AdminSectionMeta[] = [
  DEFAULT_ADMIN_SECTION,
  { id: "queue", path: "/admin/queue", label: { tj: "Навбати амалҳо", ru: "Очередь действий" } },
  { id: "products", path: "/admin/products", label: { tj: "Молҳо ва пешниҳодҳо", ru: "Товары и предложения" } },
  { id: "intake", path: "/admin/intake", label: { tj: "Қабули мол", ru: "Приёмка товара" } },
  { id: "media", path: "/admin/media", label: { tj: "Медиаи SKU", ru: "Медиа SKU" } },
  { id: "quotes", path: "/admin/quotes", label: { tj: "Нархгузорӣ", ru: "Предложения" } },
  { id: "payments", path: "/admin/payments", label: { tj: "Пардохтҳо", ru: "Сверка оплат" } },
  { id: "purchase", path: "/admin/purchase", label: { tj: "Харид", ru: "Закупка" } },
  { id: "carriers", path: "/admin/carriers", label: { tj: "Интиқолдиҳандагон", ru: "Перевозчики" } },
  { id: "batches", path: "/admin/batches", label: { tj: "Партияҳо", ru: "Партии и посылки" } },
  { id: "refunds", path: "/admin/refunds", label: { tj: "Баргардонидан", ru: "Возвраты" } },
  { id: "finance", path: "/admin/finance", label: { tj: "Молия", ru: "Финансы" } },
  { id: "finance-settings", path: "/admin/finance-settings", label: { tj: "Меъёрҳои молиявӣ", ru: "Настройки финансов" } },
  { id: "receiving", path: "/admin/receiving", label: { tj: "Усулҳои қабули маблағ", ru: "Реквизиты приёма" } },
  { id: "marketplace", path: "/admin/marketplace", label: { tj: "LakLak", ru: "LakLak" } },
  { id: "marketing", path: "/admin/marketing", label: { tj: "Маркетинг", ru: "Маркетинг" } },
  { id: "demand", path: "/admin/demand", label: { tj: "Талабот", ru: "Спрос" } },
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
  return SECTION_BY_PATH.has(normalizeAdminPath(path));
}

export function resolveAdminSection(path: string): AdminSectionMeta {
  return SECTION_BY_PATH.get(normalizeAdminPath(path)) ?? DEFAULT_ADMIN_SECTION;
}

const NAV_ARIA_LABEL: Readonly<Record<Lang, string>> = {
  tj: "Бахшҳои оператор",
  ru: "Разделы оператора",
};

export function AdminSectionNav({
  lang,
  activeId,
  navigate,
}: {
  lang: Lang;
  activeId: AdminSectionId;
  navigate: (path: string) => void;
}) {
  return (
    <nav
      aria-label={NAV_ARIA_LABEL[lang]}
      data-testid="admin-section-nav"
      className="border-b border-divider bg-paper-raised"
    >
      <div className="mx-auto flex max-w-[1360px] flex-wrap gap-1.5 px-4 py-2.5 sm:px-8">
        {ADMIN_SECTIONS.map((section) => {
          const active = section.id === activeId;
          return (
            <a
              key={section.id}
              href={section.path}
              aria-current={active ? "page" : undefined}
              data-admin-section={section.id}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                navigate(section.path);
              }}
              className={
                active
                  ? "rounded-md bg-cinnabar-dark px-2.5 py-1 text-xs font-medium text-paper-raised"
                  : "rounded-md border border-divider bg-card-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper"
              }
            >
              {section.label[lang]}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

const EMPTY_DEMAND_EVIDENCE: DemandDashboardViewModel = {
  periodStart: "",
  periodEnd: "",
  sourceRef: null,
  funnel: {
    visits: 0,
    productViews: 0,
    qrScans: 0,
    externalClicks: 0,
    requestsCreated: 0,
    quotesIssued: 0,
    checkoutStarted: 0,
    fundsReceived: 0,
    verifiedSales: 0,
    fulfilled: 0,
    refunded: 0,
  },
  unmetDemand: {
    status: "unknown",
    stockoutRequestsCount: null,
    note: "",
  },
  abandonmentReasons: {
    reportedVoluntary: {},
    verifiedOperational: {},
  },
  customerInsights: {
    observedBehaviorCount: 0,
    voluntaryMotivationCount: 0,
    hypothesisCount: 0,
    smallSampleCount: 0,
  },
  products: [],
  secondaryPersonalizationControl: "not_applicable",
};

const EMPTY_RECOMMENDATIONS: RecommendationPreviewModel = {
  decision: "NO_SHOW",
  reason: "no_verified_items",
  items: [],
  secondaryPersonalizationControl: "not_applicable",
};

const EMPTY_FINANCE_REPORT: A061DashboardViewModel = {
  period: "month",
  channel: "all",
  currency: "TJS",
  partial: true,
  recognizedRevenueMinor: 0,
  netProfitMinor: null,
  economicProfitMinor: null,
  cashBalanceMinor: 0,
  liabilitiesMinor: 0,
  receivablesMinor: 0,
  cacMinor: null,
  roiBps: null,
};

const EMPTY_FINANCE_SETTINGS: FinanceSettingsSnapshot = {
  version: 0,
  budget_tjs_minor: null,
  protected_reserve_tjs_minor: null,
  min_margin_bps: 0,
  target_margin_bps: 0,
  verified_discretionary_liquidity_minor: 0,
  outstanding_commitments_minor: 0,
  available_tjs_minor: 0,
  funding_ready: false,
  shortage_alert: false,
  owed_refunds_minor: 0,
};

const EMPTY_LAKLAK_SUMMARY: LakLakSummaryView = {
  saleCount: 0,
  totalGrossSalesMinor: 0,
  totalSettlementsMinor: 0,
  receivableOutstandingMinor: null,
  hasUnknownFee: false,
  latestStockQty: null,
  currency: "TJS",
};

const NOOP_ASYNC = async () => {};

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

function LiveFinanceSection({ lang }: { lang: Lang }) {
  const [report, setReport] = useState<A061DashboardViewModel>(EMPTY_FINANCE_REPORT);
  return (
    <A061FinanceDashboard
      lang={lang}
      report={report}
      onChangePeriod={(period) => setReport((prev) => ({ ...prev, period }))}
      onChangeChannel={(channel) => setReport((prev) => ({ ...prev, channel }))}
      onExport={NOOP_ASYNC}
    />
  );
}

export function AdminSectionWorkspace({
  sectionId,
  lang,
}: {
  sectionId: Exclude<AdminSectionId, "settings">;
  lang: Lang;
}) {
  const productsClient = useMemo(() => createProductsClient(), []);
  const shopLocale = lang === "tj" ? "tg" : "ru";

  return (
    <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-8" data-testid={`admin-panel-${sectionId}`}>
      {sectionId === "queue" && <A031ActionQueue lang={lang} items={[]} onExecute={NOOP_ASYNC} />}
      {sectionId === "products" && <ProductsView client={productsClient} lang={lang} />}
      {sectionId === "intake" && <LiveIntakeSection lang={lang} />}
      {sectionId === "media" && <LiveMediaSection lang={lang} />}
      {sectionId === "quotes" && (
        <A032QuoteBuilder
          locale={lang}
          orderRef="—"
          channel="china_catalog"
          contractModel="salam_forward"
          itemLabel={lang === "tj" ? "Фармоиш интихоб нашудааст" : "Заказ не выбран"}
          quantity={1}
          activeQuoteRevision={0}
        />
      )}
      {sectionId === "payments" && (
        <A062PaymentReconciliation locale={lang} isOwner items={[]} />
      )}
      {sectionId === "purchase" && (
        <A033ManualPurchase locale={lang} actorRole="owner" tasks={[]} />
      )}
      {sectionId === "carriers" && <A041CarriersAdmin lang={lang} carriers={[]} />}
      {sectionId === "batches" && <A042BatchesParcels locale={lang} kits={[]} />}
      {sectionId === "refunds" && (
        <A063RefundPayouts
          lang={lang}
          items={[]}
          onApproveDestination={NOOP_ASYNC}
          onInitiateTransfer={NOOP_ASYNC}
          onConfirmTransfer={NOOP_ASYNC}
        />
      )}
      {sectionId === "finance" && <LiveFinanceSection lang={lang} />}
      {sectionId === "finance-settings" && (
        <A065FinanceSettings lang={lang} snapshot={EMPTY_FINANCE_SETTINGS} onSave={NOOP_ASYNC} />
      )}
      {sectionId === "receiving" && (
        <A065ReceivingMethods
          lang={lang}
          methods={[]}
          onCreate={NOOP_ASYNC}
          onToggleActive={NOOP_ASYNC}
        />
      )}
      {sectionId === "marketplace" && (
        <LakLakEvidencePanel lang={lang} summary={EMPTY_LAKLAK_SUMMARY} onIngestFact={NOOP_ASYNC} />
      )}
      {sectionId === "marketing" && <MarketingMaterialsPanel locale={shopLocale} />}
      {sectionId === "demand" && (
        <DemandAndRecommendationsPanel
          locale={shopLocale}
          evidence={EMPTY_DEMAND_EVIDENCE}
          recommendations={EMPTY_RECOMMENDATIONS}
        />
      )}
      {sectionId === "alerts" && (
        <ReportsAndAlertsPanel locale={shopLocale} reports={[]} quotas={[]} alerts={[]} />
      )}
    </main>
  );
}
