import { expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { AdminSectionWorkspace } from "../src/admin/sections";

const orderView = { tab: "queue", query: "" } as const;
it("shows real admin marketing and event reads in Uzbek, not campaign or publishing controls", () => {
  const html = renderToString(<>{(["marketing", "alerts"] as const).map(id =>
    <AdminSectionWorkspace key={id} sectionId={id} orderView={orderView} lang="ru" />)}</>);
  expect(html).toContain("Фақат кўриш. Бу ердан нашр юборилмайди.");
  expect(html).toContain("Қайд этилган хабарлар");
  expect(html).not.toMatch(/Кампании|Одобрить|Журнал изменений|type="submit"/);
});
it("keeps unknown attribution and the parent P7 recommendation bridge off", () => {
  const html = renderToString(<>{(["demand", "recommendation-rules"] as const).map(id =>
    <AdminSectionWorkspace key={id} sectionId={id} orderView={orderView} lang="ru" />)}</>);
  expect(html).toContain("P7 ўчирилган");
  expect(html).toContain("Ташқи ҳаволага ўтиш савдо ҳисобланмайди.");
  expect(html).not.toMatch(/Уникальные посетители|Конверсия|type="submit"/);
});
