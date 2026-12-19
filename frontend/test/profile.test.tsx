// Step 8.1: C11.1, C12.1, C13.1, C13.2 UI tests (renderToString).
// Verifies six shortcuts, no wallet, TJ/RU copy with zero Uzbek characters,
// favorites filters & empty states, and structured locality / masked phone views.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import {
  C111Profile,
  C121Favorites,
  C131Addresses,
  C132AddressForm,
  PROFILE_SHORTCUTS,
  resolveShortcutNavigation,
} from "../src/profile";

const UZBEK_FORBIDDEN_RE = /[ўЎʻʼ]/;

const SAMPLE_LOCALITIES = [
  { id: "loc_dushanbe", labelTj: "Душанбе", labelRu: "Душанбе" },
  { id: "loc_khujand", labelTj: "Хуҷанд", labelRu: "Худжанд" },
] as const;

describe("8.1 C11.1 Profile", () => {
  it("preserves exact six shortcuts with no wallet and routes guests cleanly", () => {
    expect(PROFILE_SHORTCUTS.map((s) => s.id)).toEqual([
      "orders",
      "favorites",
      "returns",
      "payments",
      "support",
      "addresses",
    ]);

    expect(resolveShortcutNavigation("orders", false)).toEqual({
      shortcutId: "orders",
      targetPath: "/signin?returnTo=%2Faccount%2Forders",
      redirectToSignIn: true,
      resumePath: "/account/orders",
    });
    expect(resolveShortcutNavigation("support", false)).toEqual({
      shortcutId: "support",
      targetPath: "/support",
      redirectToSignIn: false,
      resumePath: null,
    });
    expect(resolveShortcutNavigation("addresses", true)).toEqual({
      shortcutId: "addresses",
      targetPath: "/account/addresses",
      redirectToSignIn: false,
      resumePath: null,
    });
  });

  it("renders guest and authenticated states in TJ and RU with zero Uzbek characters", () => {
    const guestTj = renderToString(
      <C111Profile locale="tj" account={{ isAuthenticated: false }} />,
    );
    expect(guestTj).toContain('data-c111-shortcuts="6"');
    expect(guestTj).toContain('data-c111-action="signin"');
    expect(guestTj).toContain('data-c111-telegram-fallback="true"');
    expect(guestTj).toContain('data-c111-recommendations="true"');
    expect(guestTj).not.toMatch(/Google|Apple|Кошелёк|Ҳамён/i);
    expect(guestTj).not.toMatch(UZBEK_FORBIDDEN_RE);

    const authRu = renderToString(
      <C111Profile
        locale="ru"
        account={{ isAuthenticated: true, displayName: "Алишер", verified: true }}
        badges={{ orders: 2, favorites: 4 }}
      />,
    );
    expect(authRu).toContain('data-c111-verified="true"');
    expect(authRu).toContain('data-c111-badge="favorites"');
    expect(authRu).toContain('data-c111-read-only="true"');
    expect(authRu).not.toMatch(UZBEK_FORBIDDEN_RE);
  });
});

describe("8.1 C12.1 Favorites", () => {
  it("renders truthful total count, filters, out-of-stock retention, and empty states", () => {
    const htmlTj = renderToString(
      <C121Favorites
        locale="tj"
        totalCount={2}
        activeFilter="all"
        items={[
          {
            id: "fav_1",
            productId: "prd_hsk1_book",
            titleTj: "Китоби HSK 1",
            titleRu: "Учебник HSK 1",
            availability: "in_stock",
            minPriceTjsMinor: 12000,
          },
          {
            id: "fav_2",
            productId: "prd_flashcards_oos",
            titleTj: "Кортҳои HSK 3",
            titleRu: "Карточки HSK 3",
            availability: "out_of_stock",
            minPriceTjsMinor: 9500,
          },
        ]}
      />,
    );
    expect(htmlTj).toContain('data-c121-total-count="2"');
    expect(htmlTj).toContain('data-c121-filters="all,in_stock,china"');
    expect(htmlTj).toContain('data-c121-badge="out_of_stock"');
    expect(htmlTj).not.toMatch(UZBEK_FORBIDDEN_RE);

    const filterEmptyRu = renderToString(
      <C121Favorites
        locale="ru"
        totalCount={3}
        activeFilter="china"
        items={[]}
      />,
    );
    expect(filterEmptyRu).toContain('data-c121-state="empty_filtered"');
    expect(filterEmptyRu).not.toMatch(UZBEK_FORBIDDEN_RE);

    const trulyEmptyTj = renderToString(
      <C121Favorites locale="tj" totalCount={0} activeFilter="all" items={[]} />,
    );
    expect(trulyEmptyTj).toContain('data-c121-state="empty_all"');
    expect(trulyEmptyTj).not.toMatch(UZBEK_FORBIDDEN_RE);
  });
});

describe("8.1 C13.1 & C13.2 Saved Addresses and Form", () => {
  it("renders masked phone, single default badge, structured locality, and optional street hint", () => {
    const listHtml = renderToString(
      <C131Addresses
        locale="tj"
        localities={SAMPLE_LOCALITIES}
        defaultLocalityId="loc_dushanbe"
        addresses={[
          {
            id: "adr_1",
            label: "Хона",
            recipientName: "Фарҳод",
            maskedPhone: "+99293 **** 33",
            localityId: "loc_dushanbe",
            localityLabelTj: "Душанбе",
            localityLabelRu: "Душанбе",
            streetDetails: "к. Айнӣ 48",
            deliveryNote: null,
            isDefault: true,
          },
        ]}
      />,
    );
    expect(listHtml).toContain("+99293 **** 33");
    expect(listHtml).toContain('data-c131-default-badge="true"');
    expect(listHtml).toContain('data-c131-immutable-note="true"');
    expect(listHtml).not.toMatch(UZBEK_FORBIDDEN_RE);

    const formHtmlRu = renderToString(
      <C132AddressForm
        locale="ru"
        mode="create"
        localities={SAMPLE_LOCALITIES}
        values={{
          label: "",
          localityId: "loc_khujand",
          recipientName: "",
          contactPhone: "",
          streetDetails: "",
          deliveryNote: "",
          setAsDefault: false,
        }}
      />,
    );
    expect(formHtmlRu).toContain('data-c132-select="locality"');
    expect(formHtmlRu).toContain("Худжанд");
    expect(formHtmlRu).not.toMatch(UZBEK_FORBIDDEN_RE);
  });
});
