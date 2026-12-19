// Step 10.3. A04.1 Cargo/Carriers admin UI & form validation tests.
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { A041CarriersAdmin, validateCarrierForm, type CarrierAdminItem } from "../src/admin/carriers";

const sample: CarrierAdminItem[] = [
  {
    id: "csv_1",
    provider_code: "silk_cargo",
    provider_name: "Silk Cargo",
    service_mode: "ordinary",
    status: "active",
    priority: 10,
    tariff_rate_minor: 3500,
    tariff_currency: "TJS",
    eta_min_days: 14,
    eta_max_days: 21,
    pickup_warehouse_address: "Душанбе, кӯч. Рӯдакӣ 10",
    free_storage_days: 5,
    paid_storage_days: 10,
    version: 2,
  },
];

describe("A041CarriersAdmin", () => {
  it("renders carrier list in TJ with storage-days-only fields and no storage fee", () => {
    const html = renderToString(<A041CarriersAdmin lang="tj" carriers={sample} />);
    expect(html).toContain("Карго ва интиқолдиҳандагон (A04.1)");
    expect(html).toContain("Silk Cargo");
    expect(html).toContain("35.00 TJS");
    expect(html).toContain("5 рӯз");
    expect(html).toContain("10 рӯз");
    expect(html).toContain("ҳаққи нигоҳдорӣ ҳисоб карда намешавад");
  });

  it("renders empty state in RU and validates form inputs", () => {
    const html = renderToString(<A041CarriersAdmin lang="ru" carriers={[]} />);
    expect(html).toContain("Перевозчики ещё не добавлены.");

    expect(
      validateCarrierForm({
        providerName: "Silk Cargo",
        tariffRateInput: "35",
        etaMinInput: "14",
        etaMaxInput: "21",
        freeStorageDaysInput: "5",
        paidStorageDaysInput: "",
      }),
    ).toEqual({
      ok: true,
      tariffRateMinor: 3500,
      etaMinDays: 14,
      etaMaxDays: 21,
      freeStorageDays: 5,
      paidStorageDays: null,
    });

    expect(
      validateCarrierForm({
        providerName: "Silk Cargo",
        tariffRateInput: "35",
        etaMinInput: "25",
        etaMaxInput: "10",
        freeStorageDaysInput: "5",
        paidStorageDaysInput: "10",
      }),
    ).toEqual({ ok: false, code: "invalid_eta" });

    expect(
      validateCarrierForm({
        providerName: "Silk Cargo",
        tariffRateInput: "35",
        etaMinInput: "14",
        etaMaxInput: "21",
        freeStorageDaysInput: "-1",
        paidStorageDaysInput: "10",
      }),
    ).toEqual({ ok: false, code: "invalid_storage_days" });
  });
});
