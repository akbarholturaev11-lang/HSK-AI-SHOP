import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { AdminSectionWorkspace } from "../src/admin/sections";

const orderView = { tab: "queue", query: "" } as const;
it("shows Cyrillic Shop cargo and logistics routes without wiring a write control", () => {
  const carrier = renderToString(<AdminSectionWorkspace sectionId="carriers" lang="ru" orderView={orderView} />);
  const batches = renderToString(<AdminSectionWorkspace sectionId="batches" lang="tj" orderView={orderView} />);
  expect(carrier).toContain("Карго маълумотномаси");
  expect(carrier).toContain("Фақат кўриш");
  expect(carrier).toContain('href="/admin/batches"');
  expect(carrier).not.toContain("Справочник карго");
  expect(carrier).not.toContain('type="submit"');
  expect(batches).toContain("Жўнатмалар");
  expect(batches).toContain('href="/admin/carriers"');
  expect(batches).not.toContain("Борҳои сабтшуда");
  expect(batches).not.toContain('type="submit"');
});

it("keeps the existing read-only return case list separate from accepting or paying a refund", () => {
  const returns = renderToString(<AdminSectionWorkspace sectionId="returns" lang="ru" orderView={orderView} />);
  expect(returns).toContain("Қайтаришлар");
  expect(returns).toContain("Қайтариш рўйхати");
  expect(returns).toContain("LakLak харидлари бўйича қайтаришни LakLak кўриб чиқади.");
  expect(returns).not.toContain("Дела по возвратам");
  expect(returns).not.toContain('type="submit"');
});
