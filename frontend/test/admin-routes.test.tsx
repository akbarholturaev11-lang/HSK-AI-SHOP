import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ADMIN_SECTIONS,
  isKnownAdminSectionPath,
  resolveAdminSection,
  SETTINGS_PATH,
} from "../src/admin/AdminApp";
import { AdminOverviewScreen, overviewCount } from "../src/admin/AdminOverview";
import { AdminSectionNav, AdminSectionSubNav, AdminSectionWorkspace } from "../src/admin/sections";

const UZBEK_FORBIDDEN_RE = /[ўЎʻʼ]/;

describe("admin operator routes and section registry", () => {
  it("registers all 19 operator sections with unique /admin/* paths and TJ/RU labels", () => {
    expect(ADMIN_SECTIONS).toHaveLength(19);
    const paths = new Set(ADMIN_SECTIONS.map((s) => s.path));
    expect(paths.size).toBe(19);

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

  it("renders only four primary business areas plus overview, alerts and settings", () => {
    const html = renderToStaticMarkup(
      <AdminSectionNav lang="tj" activeId="products" navigate={() => {}} />,
    );
    expect(html).toContain('data-testid="admin-section-nav"');
    expect(html).toContain('href="/admin/products" aria-current="page"');
    expect(html.match(/data-admin-primary/g)).toHaveLength(7);
    expect(html).not.toContain('href="/admin/intake"');
    const sub = renderToStaticMarkup(<AdminSectionSubNav lang="ru" activeId="intake" navigate={() => {}} />);
    expect(sub).toContain('href="/admin/intake" aria-current="page"');
    expect(sub).toContain('href="/admin/media"');
    expect(sub).not.toContain('href="/admin/batches"');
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
    expect(panels).toHaveLength(17);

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
