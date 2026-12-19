import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ADMIN_SECTIONS,
  isKnownAdminSectionPath,
  resolveAdminSection,
  SETTINGS_PATH,
} from "../src/admin/AdminApp";
import { AdminSectionNav, AdminSectionWorkspace } from "../src/admin/sections";

const UZBEK_FORBIDDEN_RE = /[ўЎʻʼ]/;

describe("admin operator routes and section registry", () => {
  it("registers all 18 operator sections with unique /admin/* paths and TJ/RU labels", () => {
    expect(ADMIN_SECTIONS).toHaveLength(18);
    const paths = new Set(ADMIN_SECTIONS.map((s) => s.path));
    expect(paths.size).toBe(18);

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
    expect(isKnownAdminSectionPath("/admin")).toBe(false);
    expect(isKnownAdminSectionPath("/admin/unknown")).toBe(false);
    expect(resolveAdminSection("/admin").path).toBe(SETTINGS_PATH);
    expect(resolveAdminSection("/admin/unknown").path).toBe(SETTINGS_PATH);
  });

  it("renders navigation bar with all 18 links and marks active section", () => {
    const html = renderToStaticMarkup(
      <AdminSectionNav lang="tj" activeId="products" navigate={() => {}} />,
    );
    expect(html).toContain('data-testid="admin-section-nav"');
    expect(html).toContain('href="/admin/products" aria-current="page"');
    for (const section of ADMIN_SECTIONS) {
      expect(html).toContain(`href="${section.path}"`);
    }
  });

  it("renders every wired operator panel cleanly in both tj and ru", () => {
    const panels = ADMIN_SECTIONS.filter((s) => s.id !== "settings");
    expect(panels).toHaveLength(17);

    for (const section of panels) {
      for (const lang of ["tj", "ru"] as const) {
        const html = renderToStaticMarkup(
          <AdminSectionWorkspace
            sectionId={section.id as Exclude<typeof section.id, "settings">}
            lang={lang}
          />,
        );
        expect(html).toContain(`data-testid="admin-panel-${section.id}"`);
        expect(UZBEK_FORBIDDEN_RE.test(html)).toBe(false);
      }
    }
  });
});
