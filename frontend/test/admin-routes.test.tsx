import { formatOverviewCheckedAt } from "../src/admin/AdminOverview";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ADMIN_SECTIONS,
  isKnownAdminSectionPath,
  resolveAdminSection,
  SETTINGS_PATH,
} from "../src/admin/AdminApp";
import { AdminOverviewScreen, overviewCount } from "../src/admin/AdminOverview";
import { AdminSectionNav, AdminSectionSubNav, AdminSectionWorkspace, ShopAdminHeader } from "../src/admin/sections";

const UZBEK_FORBIDDEN_RE = /[ўЎʻʼ]/;

describe("admin operator routes and section registry", () => {
  it("registers all 24 operator sections with unique /admin/* paths and TJ/RU labels", () => {
    expect(ADMIN_SECTIONS).toHaveLength(24);
    const paths = new Set(ADMIN_SECTIONS.map((s) => s.path));
    expect(paths.size).toBe(24);

    for (const section of ADMIN_SECTIONS) {
      expect(section.path.startsWith("/admin/")).toBe(true);
      expect(isKnownAdminSectionPath(section.path)).toBe(true);
      expect(isKnownAdminSectionPath(`${section.path}/`)).toBe(true);
      expect(resolveAdminSection(section.path).id).toBe(section.id);
      expect(section.label.tj.length).toBeGreaterThan(1);
      expect(section.label.ru.length).toBeGreaterThan(1);
      expect(UZBEK_FORBIDDEN_RE.test(section.label.tj)).toBe(false);
      expect(UZBEK_FORBIDDEN_RE.test(section.label.ru)).toBe(false);
    }
  });

  it("falls back unknown /admin paths to settings without misclassifying them as known", () => {
    expect(isKnownAdminSectionPath("/admin")).toBe(true);
    expect(isKnownAdminSectionPath("/admin/unknown")).toBe(false);
    expect(resolveAdminSection("/admin").id).toBe("overview");
    expect(resolveAdminSection("/admin/unknown").path).toBe(SETTINGS_PATH);
  });

  it("shows the owner-approved desktop destinations while utility routes stay in the header", () => {
    const html = renderToStaticMarkup(
      <AdminSectionNav activeId="products" navigate={() => {}} />,
    );
    expect(html).toContain('data-testid="admin-section-nav"');
    expect(html).toContain('href="/admin/products" aria-current="page"');
    expect(html.match(/data-admin-primary/g)).toHaveLength(8);
    expect(html).toContain("Буюртмалар");
    expect(html).toContain('href="/admin/carriers"');
    expect(html).not.toContain('href="/admin/settings"');
    expect(html).not.toContain('href="/admin/alerts"');
    const header = renderToStaticMarkup(<ShopAdminHeader navigate={() => {}} />);
    expect(header).toContain('aria-label="Созламалар"');
    expect(header).toContain('aria-label="Хабарлар"');
    expect(header).toContain('href="https://hskai.app/admin/"');
    expect(header).not.toContain("TJ / RU");
    expect(html).not.toContain('href="/admin/intake"');
    const sub = renderToStaticMarkup(<AdminSectionSubNav activeId="intake" navigate={() => {}} />);
    expect(sub).toContain('href="/admin/intake" aria-current="page"');
    expect(sub).toContain('href="/admin/media"');
    expect(sub).toContain('href="/admin/product-codes"');
    expect(html).not.toContain('href="/admin/product-codes"');
    expect(sub).not.toContain('href="/admin/batches"');
    const analytics = renderToStaticMarkup(<AdminSectionSubNav activeId="recommendation-rules" navigate={() => {}} />);
    expect(analytics).toContain('href="/admin/demand/rules" aria-current="page"');
    expect(analytics).not.toContain('href="/admin/marketing"');
    expect(analytics).not.toContain('href="/admin/batches"');

  });

  it("loads the read-only product code panel in its nested route without an export affordance", () => {
    expect(resolveAdminSection("/admin/product-codes").id).toBe("product-codes");
    const html = renderToStaticMarkup(<AdminSectionWorkspace lang="ru" sectionId="product-codes" />);
    expect(html).toContain('data-testid="product-codes"');
    expect(html).toContain('aria-label="Загрузка…"');
    expect(html).toContain("Печать и просмотр QR здесь недоступны.");
    expect(html).not.toContain("download=");
  });

  it("keeps logistics and customer cases distinct from Finance refunds", () => {
    const orderSubnav = renderToStaticMarkup(<AdminSectionSubNav activeId="returns" navigate={() => {}} />);
    expect(orderSubnav).toBe("");
    const deliverySubnav = renderToStaticMarkup(<AdminSectionSubNav activeId="batches" navigate={() => {}} />);
    expect(deliverySubnav).toContain('href="/admin/batches" aria-current="page"');
    expect(deliverySubnav).toContain('href="/admin/carriers"');
    expect(orderSubnav).not.toContain('href="/admin/refunds"');
    const financeSubnav = renderToStaticMarkup(<AdminSectionSubNav activeId="refunds" navigate={() => {}} />);
    expect(financeSubnav).toContain('href="/admin/refunds" aria-current="page"');
    expect(financeSubnav).not.toContain('href="/admin/returns"');
  });

  it("keeps the overview skeleton semantic and unknown distinct from a verified zero", () => {
    const html = renderToStaticMarkup(
      <AdminOverviewScreen lang="ru" client={{ overview: async () => { throw new Error("SSR must not dispatch"); } }} navigate={() => {}} onSessionEnded={() => {}} />,
    );
    expect(html).toContain('data-testid="admin-overview" aria-busy="true"');
    expect(html).toContain('Загрузка');
    expect(html).not.toContain('1 420');
    expect(html).toContain('disabled=""');
    const row = { section: "products", available: true, as_of: null, counts: { products_published: 0 } } as const;
    expect(overviewCount({ generated_at: "", sections: [row], queue: { items: [], total: 0 }, pauses: [] }, "products", "products_published")).toBe(0);
    expect(overviewCount({ generated_at: "", sections: [{ ...row, available: false }], queue: { items: [], total: 0 }, pauses: [] }, "products", "products_published")).toBeNull();
  });

  it("renders every wired operator panel cleanly in both tj and ru", () => {
    const panels = ADMIN_SECTIONS.filter((s) => s.id !== "settings" && s.id !== "overview");
    expect(panels).toHaveLength(22);

    for (const section of panels) {
      for (const lang of ["tj", "ru"] as const) {
        const html = renderToStaticMarkup(
          <AdminSectionWorkspace
            sectionId={section.id as Exclude<typeof section.id, "settings" | "overview">}
            lang={lang}
          />,
        );
        expect(html).toContain(`data-testid="admin-panel-${section.id}"`);
        expect(UZBEK_FORBIDDEN_RE.test(html)).toBe(false);
      }
    }
  });
});


it("formats the admin overview with the Dushanbe calendar day and no English locale fallback", () => {
  expect(formatOverviewCheckedAt("2026-12-20T20:15:00Z")).toBe("21.12.2026 · 01:15 (Душанбе)");
  expect(formatOverviewCheckedAt("invalid")).toBeNull();
  expect(formatOverviewCheckedAt(undefined)).toBeNull();
});
