// Step 2.1 smoke test: the shell renders and imports the shared contract.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { App } from "../src/App";

describe("2.1 frontend shell", () => {
  it("renders the empty shell with the shared API version", () => {
    const html = renderToString(<App />);
    expect(html).toContain('data-testid="app-shell"');
    expect(html).toContain('data-api="v1"');
  });
});
