import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReturnHistory } from "../src/account/return-history/ReturnHistory";
const noop = () => {};
describe("C10 Returns branch", () => {
  it.each([["tj", "Баргардонӣ", "Фаъол", "Таърих"], ["ru", "Возвраты", "Активные", "История"]] as const)(
    "keeps one %s header, two tabs and one measured loading block without an unverified empty state", (lang, title, active, history) => {
      const html = renderToStaticMarkup(<ReturnHistory lang={lang} onBack={noop} onSupport={noop} />);
      expect(html.match(/<h1/g)).toHaveLength(1);
      expect(html).toContain(title);
      expect(html).toContain(active);
      expect(html).toContain(history);
      expect(html.match(/role="status"/g)).toHaveLength(1);
      expect(html).not.toContain("0 TJS");
    },
  );
});
