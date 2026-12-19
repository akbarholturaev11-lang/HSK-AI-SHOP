import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShopFavoritesRoute, type ShopFavoritesRouteProps } from "../src/account/favorites/ShopFavoritesRoute";
const noop = () => {};
const render = (overrides: Partial<ShopFavoritesRouteProps> = {}) => renderToStaticMarkup(
  <ShopFavoritesRoute
    lang="tj" session={{ status: "signed-in", ownerKey: "opaque-fixture-private" }}
    onBack={noop} onOpenProduct={noop} {...overrides}
  />,
);
describe("C12 Favorites route", () => {
  it("renders the three localized filters and a single matched grid skeleton without false empty state", () => {
    const html = render();
    for (const label of ["Писандидаҳо", "Ҳама", "LakLak", "Аз Чин"]) expect(html).toContain(label);
    expect(html.match(/data-testid="favorites-skeleton"/g)).toHaveLength(1);
    expect(html).not.toContain("opaque-fixture-private");
    expect(html).not.toContain("Ҳоло моли писандида нест");
  });
  it("does not invent unauthorized or empty rows on guest or failed authentication", () => {
    const guest = render({ lang: "ru", session: { status: "guest" } });
    const error = render({ lang: "ru", session: { status: "error" }, onRetrySession: noop });
    expect(guest).toContain("Войдите в аккаунт");
    expect(guest).not.toContain(">Войти<");
    expect(error).toContain('role="alert"');
    expect(error).not.toContain("В избранном пока ничего нет");
  });
});
