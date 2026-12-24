// Step 10.2. A06.5 Finance Settings UI & form validation tests (TJ/RU, B/R/C/A).
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError, createClient, type Ceremonies } from "../src/admin/access/api";
import { FinanceSettingsForm } from "../src/admin/finance/settings/FinanceSettingsForm";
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

describe("saving the owner's limits", () => {
  const body = { expected_version: 0, budget_tjs_minor: null, protected_reserve_tjs_minor: null, min_margin_bps: 2000, target_margin_bps: 3000 };
  const assertion = { id: "c", rawId: "c", type: "public-key", clientExtensionResults: {}, response: { clientDataJSON: "x", authenticatorData: "y", signature: "z" } };
  function client(replies: (number | [number, unknown])[]) {
    const calls: { url: string; headers: Record<string, string>; body: unknown }[] = [];
    let keys = 0, passkeys = 0;
    const ceremonies = { authenticate: async () => { passkeys++; return assertion; }, register: async () => assertion } as unknown as Ceremonies;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
      if (url.endsWith("/step-up/options")) return Response.json({ public_key: { challenge: "abc" } });
      if (url.endsWith("/step-up/verify")) return Response.json({ receipt_id: `receipt-${passkeys}`, expires_at: "2026-12-24T10:00:00.000Z" });
      const reply = replies.shift();
      if (reply === undefined || reply === 0) throw new TypeError("network");
      const [status, json] = Array.isArray(reply) ? reply : [reply, {}];
      return Response.json(json, { status });
    }) as unknown as typeof fetch;
    return { api: createClient({ fetch: fetchImpl, ceremonies, newKey: () => `finance-key-0000000${++keys}` }), calls, passkeys: () => passkeys };
  }

  it("binds the passkey to the exact limits and repeats a lost answer without asking again", async () => {
    const c = client([0, [200, { version: 1 }]]);
    await expect(c.api.saveFinanceSettings(body)).rejects.toBeInstanceOf(ApiError);
    await c.api.saveFinanceSettings(body);
    expect(c.passkeys()).toBe(1);
    expect(c.calls[0]?.body).toEqual({ action: "finance.settings_update", resource_id: "shop-finance-settings",
      body: { purpose: "guarded_create", operation_key: "finance-key-00000001", body } });
    const saves = c.calls.filter((call) => call.url === "/api/v1/owner/finance/settings");
    expect(saves).toHaveLength(2);
    expect(saves[1]).toEqual(saves[0]);
    expect(saves[0]?.headers).toMatchObject({ "Idempotency-Key": "finance-key-00000001", "X-Step-Up-Receipt": "receipt-1" });
  });

  it("asks again after a refusal or changed limits", async () => {
    const c = client([[409, { error: { code: "revision_conflict", request_id: "r" } }], 0]);
    await expect(c.api.saveFinanceSettings(body)).rejects.toBeInstanceOf(ApiError);
    await expect(c.api.saveFinanceSettings(body)).rejects.toBeInstanceOf(ApiError);
    await expect(c.api.saveFinanceSettings({ ...body, min_margin_bps: 2100 })).rejects.toBeInstanceOf(ApiError);
    expect(c.passkeys()).toBe(3);
  });

  it("suggests the plan's 20% and 30% margins and leaves the money limits empty", () => {
    const html = renderToString(<FinanceSettingsForm saved={null} client={{ saveFinanceSettings: noopSave }} onSaved={() => undefined} />);
    expect(html).toContain('value="20"');
    expect(html).toContain('value="30"');
    expect(html.match(/value=""/g)).toHaveLength(2);
  });
});
