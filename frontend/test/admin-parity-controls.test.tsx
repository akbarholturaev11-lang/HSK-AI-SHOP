import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AccessClient } from "../src/admin/access/api";
import { CheckoutTermsPanel } from "../src/admin/access/CheckoutTermsPanel";
import { ExchangeRatesPanel } from "../src/admin/finance/settings/ExchangeRatesPanel";
import { PurchaseRecordingControl } from "../src/admin/PurchaseRecordingControl";
import { MoneyBackPanel } from "../src/admin/refunds/MoneyBackPanel";
import { SourceMonitorControls } from "../src/admin/products/SourceMonitorControls";
import { AdminSectionWorkspace } from "../src/admin/sections";

const stubClient = {} as AccessClient;
const orderView = { tab: "queue", query: "" } as const;

describe("Admin panel parity controls (purchase, checkout terms, rates, money-back, source monitoring)", () => {
  it("renders PurchaseRecordingControl in Uzbek Cyrillic with cancel warning, seller link, and collapsed purchase button", () => {
    const html = renderToStaticMarkup(
      <PurchaseRecordingControl
        client={stubClient}
        onChanged={() => {}}
        item={{
          order_ref: "HSK-PUR-001",
          source_url: "https://item.taobao.com/item.htm?id=12345",
          order_revision: 3,
          agreed_minor: 12000,
          agreed_currency: "CNY",
          can_record: 1,
          cancel_asked: 0,
          price_discrepancy_minor: null,
          unused_principal_owed_minor: null,
          attempt_status: null,
        }}
      />,
    );
    expect(html).toContain("Харид амаллари");
    expect(html).toContain("Сотувчи саҳифасини очиш");
    expect(html).toContain("Харидни ёзиш");
    expect(html).toContain("Харид ўтгани аниқ эмас");
    expect(html).not.toContain("<form");

    const cancelHtml = renderToStaticMarkup(
      <PurchaseRecordingControl
        client={stubClient}
        onChanged={() => {}}
        item={{
          order_ref: "HSK-PUR-002",
          source_url: "https://item.taobao.com/item.htm?id=12345",
          order_revision: 4,
          agreed_minor: 12000,
          agreed_currency: "CNY",
          can_record: 1,
          cancel_asked: 1,
          attempt_status: "outcome_unknown",
        }}
      />,
    );
    expect(cancelHtml).toContain("Мижоз бекор қилишни сўради. Сотиб олманг.");
    expect(cancelHtml).toContain("Сотиб олинмади");
    expect(cancelHtml).not.toContain("Сотувчи саҳифасини очиш");
  });

  it("renders CheckoutTermsPanel, ExchangeRatesPanel, and MoneyBackPanel without SSR forms or premature mutations", () => {
    const html = renderToStaticMarkup(
      <>
        <CheckoutTermsPanel client={stubClient} />
        <ExchangeRatesPanel editable />
        <MoneyBackPanel client={stubClient} />
      </>,
    );
    expect(html).toContain("Хитой буюртмаси шартлари");
    expect(html).toContain("Валюта курси (TJS)");
    expect(html).toContain("Мижозларга қайтариладиган маблағлар");
    expect(html).not.toContain("<form");
    expect(html).not.toContain('type="submit"');
  });

  it("renders SourceMonitorControls with saved 12h/24h interval state and immediate check button", () => {
    const html = renderToStaticMarkup(
      <SourceMonitorControls
        skuId="sku_0123456789abcdefghijkl"
        onReload={() => {}}
        sources={[
          {
            id: "src_0123456789abcdefghijkl",
            provider: "taobao",
            listing_ref: "549038916673",
            exact_variant_ref: "blue-1",
            status: "ACTIVE",
            verification_state: "VERIFIED",
            price_minor: 1200,
            currency: "CNY",
            availability: "in_stock",
            qty: 50,
            observed_at: "2026-12-30T00:00:00.000Z",
            expires_at: "2027-01-02T00:00:00.000Z",
            usable: true,
            monitor_interval_hours: 12,
            revision: 2,
          },
        ]}
      />,
    );
    expect(html).toContain("taobao");
    expect(html).toContain("12.00 CNY");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("12 соат");
    expect(html).toContain("Ҳозир текширишга бериш");
  });

  it("keeps purchase, refunds, and finance-settings SSR shells free of stray forms", () => {
    const html = renderToStaticMarkup(
      <>
        <AdminSectionWorkspace sectionId="purchase" orderView={orderView} lang="ru" accessClient={stubClient} />
        <AdminSectionWorkspace sectionId="refunds" orderView={orderView} lang="ru" accessClient={stubClient} />
        <AdminSectionWorkspace sectionId="finance-settings" orderView={orderView} lang="ru" accessClient={stubClient} />
      </>,
    );
    expect(html).toContain("Товар хариди");
    expect(html).toContain("Пул қайтариш");
    expect(html).toContain("Валюта курси (TJS)");
    expect(html).not.toContain("<form");
  });
});
