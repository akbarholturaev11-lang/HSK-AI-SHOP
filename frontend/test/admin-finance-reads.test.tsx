import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { AdminSectionWorkspace } from "../src/admin/sections";

const orderView = { tab: "queue", query: "" } as const;
it("shows established finance sources only, with no fake totals or disabled exports", () => {
  const html = renderToString(<AdminSectionWorkspace sectionId="finance" orderView={orderView} lang="ru" />);
  expect(html).toContain("Бу LakLak ёзувлари.");
  expect(html).toContain('href="/admin/payments"');
  expect(html).toContain('href="/admin/refunds"');
  expect(html).not.toMatch(/Excel|Признанная выручка|Чистая прибыль|Ҳисобни очиш|type="submit"/);
});

it("localizes current refund, finance settings and locked bank screens without constructing mutations", () => {
  const html = renderToString(<>{(["refunds", "finance-settings", "receiving"] as const).map((id)=>
    <AdminSectionWorkspace key={id} sectionId={id} orderView={orderView} lang="ru" />)}</>);
  expect(html).toContain("Пул қайтариш");
  expect(html).toContain("Бюджет ва маржа");
  expect(html).toContain("Бюджет жорий пул қолдиғи ёки харид лимити эмас.");
  expect(html).toContain("Бу ердан банк реквизитларини кўриб, ўзгартириб ёки фаоллаштириб бўлмайди.");
  expect(html).not.toMatch(/<form|type="submit"|Отдельный выкуп|Настройки финансов/);
});
