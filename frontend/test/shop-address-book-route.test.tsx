import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { firstAddressProblem } from "../src/account/address-book/AddressForm";
import { ShopAddressBookRoute } from "../src/account/address-book/ShopAddressBookRoute";
const noop = () => {};

describe("C13 shop address route", () => {
  it("renders one skeleton in authenticated initial read and does not leak the owner key", () => {
    const html = renderToStaticMarkup(<ShopAddressBookRoute
      lang="tj" session={{ status: "signed-in", ownerKey: "opaque-private-owner" }}
      onBack={noop} onOpenAddress={noop}
    />);
    expect(html.match(/data-testid="address-book-skeleton"/g)).toHaveLength(1);
    expect(html).not.toContain("opaque-private-owner");
    expect(html).not.toContain("Ҳанӯз суроғаи сабтшуда нест");
  });

  it("exposes distinct guest and unavailable states and no dead sign-in action", () => {
    const guest = renderToStaticMarkup(<ShopAddressBookRoute lang="ru" session={{ status: "guest" }} onBack={noop} onOpenAddress={noop} />);
    const error = renderToStaticMarkup(<ShopAddressBookRoute lang="ru" session={{ status: "error" }} onBack={noop} onOpenAddress={noop} onRetrySession={noop} />);
    expect(guest).toContain("Войдите в аккаунт");
    expect(guest).not.toContain(">Войти<");
    expect(error).toContain('role="alert"');
    expect(error).toContain("Повторить");
  });

  it("keeps the preview distinct from list recommendations/navigation", () => {
    const markup = renderToStaticMarkup(<ShopAddressBookRoute
      lang="ru" editId="adr_example" session={{ status: "loading" }} onBack={noop} onOpenAddress={noop}
      recommendations={<span>list recommendations</span>} navigation={<nav>list navigation</nav>}
    />);
    expect(markup).toContain(">Адрес<");
    expect(markup).not.toContain("list recommendations");
    expect(markup).not.toContain("list navigation");
  });

  it("opens an empty form at /addresses/new and names the first field to correct", () => {
    expect(renderToStaticMarkup(<ShopAddressBookRoute lang="tj" editId="new" session={{ status: "loading" }} onBack={noop} onOpenAddress={noop} />))
      .toContain(">Илова кардани суроға<");
    const good = { label: "Хона", recipient_name: "Фарид", contact_phone: "+992 90 123 45 67", locality_id: "loc_dushanbe", street: "", delivery_note: "" };
    expect(firstAddressProblem(good)).toBeNull();
    expect(firstAddressProblem({ ...good, label: " " })).toBe("label");
    // The prefilled country code alone is not a phone number.
    expect(firstAddressProblem({ ...good, contact_phone: "+992 " })).toBe("contact_phone");
    expect(firstAddressProblem({ ...good, locality_id: "" })).toBe("locality_id");
  });
});
