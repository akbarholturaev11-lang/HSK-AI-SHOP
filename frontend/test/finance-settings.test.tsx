// Step 10.2. A06.5 Finance Settings UI & form validation tests (TJ/RU, B/R/C/A).
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  A065FinanceSettings,
  validateFinanceSettingsForm,
  type FinanceSettingsSnapshot,
} from "../src/admin/finance/settings";

const noopSave = async () => undefined;

const baseSnapshot: FinanceSettingsSnapshot = {
  version: 2,
  budget_tjs_minor: 1000_00,
  protected_reserve_tjs_minor: 200_00,
  min_margin_bps: 2000,
  target_margin_bps: 3000,
  verified_discretionary_liquidity_minor: 1000_00,
  outstanding_commitments_minor: 300_00,
  available_tjs_minor: 500_00,
  funding_ready: true,
  shortage_alert: false,
  owed_refunds_minor: 0,
};

describe("A065FinanceSettings", () => {
  it("renders B=1000, R=200, C=300 => A=500 in TJ with version badge", () => {
    const html = renderToString(<A065FinanceSettings lang="tj" snapshot={baseSnapshot} onSave={noopSave} />);
    expect(html).toContain("Танзимоти молия (A06.5)");
    expect(html).toContain("v2");
    expect(html).toContain("1000.00 TJS");
    expect(html).toContain("200.00 TJS");
    expect(html).toContain("300.00 TJS");
    expect(html).toContain("500.00 TJS");
  });

  it("renders unset funding hold notice and shortage alert in RU", () => {
    const unsetHtml = renderToString(
      <A065FinanceSettings
        lang="ru"
        snapshot={{
          ...baseSnapshot,
          budget_tjs_minor: null,
          protected_reserve_tjs_minor: null,
          available_tjs_minor: 0,
          funding_ready: false,
        }}
        onSave={noopSave}
      />,
    );
    expect(unsetHtml).toContain("Бюджет или резерв не заданы");

    const shortageHtml = renderToString(
      <A065FinanceSettings
        lang="ru"
        snapshot={{
          ...baseSnapshot,
          protected_reserve_tjs_minor: 800_00,
          available_tjs_minor: 0,
          shortage_alert: true,
        }}
        onSave={noopSave}
      />,
    );
    expect(shortageHtml).toContain("защищённый резерв превышает свободную ликвидность");
  });

  it("validates amounts and margin bounds 0 <= min <= target < 100%", () => {
    const valid = validateFinanceSettingsForm({
      expectedVersion: 2,
      budgetInput: "1000",
      reserveInput: "400",
      minMarginInput: "20",
      targetMarginInput: "30",
      noteInput: "Raised reserve",
    });
    expect(valid).toEqual({
      ok: true,
      payload: {
        expectedVersion: 2,
        budgetTjsMinor: 1000_00,
        protectedReserveTjsMinor: 400_00,
        minMarginBps: 2000,
        targetMarginBps: 3000,
        note: "Raised reserve",
      },
    });

    expect(
      validateFinanceSettingsForm({
        expectedVersion: 2,
        budgetInput: "1000",
        reserveInput: "400",
        minMarginInput: "40",
        targetMarginInput: "30",
      }),
    ).toEqual({ ok: false, code: "invalid_margin" });

    expect(
      validateFinanceSettingsForm({
        expectedVersion: 2,
        budgetInput: "-10",
        reserveInput: "200",
        minMarginInput: "20",
        targetMarginInput: "30",
      }),
    ).toEqual({ ok: false, code: "invalid_amount" });
  });
});
