// Step 11.3. C09.1 Private customer pickup & genuine carrier identification UI tests (TJ + RU).
import React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  C091PickupInstructions,
  PICKUP_RELEASE_COPY,
  type PickupInstructionView,
} from "../src/orders/pickup";

const UZBEK_RE = /[oO][ʻ'’`‘]|[gG][ʻ'’`‘]|ў|Ў/;

const READY_PICKUP: PickupInstructionView = {
  orderRef: "ORD-REL-1",
  authorized: true,
  status: "ready_for_pickup",
  warehouseName: "Yiwu Express Dushanbe",
  warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
  warehouseContact: "+992000000001",
  requiredIdMode: "carrier_qr",
  carrierQrRef: "YIWU-CARRIER-QR-88421",
  salamFreightPaidBySeller: true,
  optionalLastMileFeeMinor: 25_00,
  optionalLastMileCurrency: "TJS",
};

describe("Step 11.3 C09.1 Customer Pickup Instructions UI", () => {
  it("renders TJ and RU copy cleanly with zero Uzbek characters, genuine carrier QR, Salam seller-paid freight, and separate optional last-mile fee", () => {
    const htmlTj = renderToString(<C091PickupInstructions locale="tj" pickup={READY_PICKUP} />);
    const htmlRu = renderToString(<C091PickupInstructions locale="ru" pickup={READY_PICKUP} />);

    expect(htmlTj).not.toMatch(UZBEK_RE);
    expect(htmlRu).not.toMatch(UZBEK_RE);

    expect(htmlTj).toContain("YIWU-CARRIER-QR-88421");
    expect(htmlTj).toContain(PICKUP_RELEASE_COPY.tj.salamFreightSellerPaidNote);
    expect(htmlTj).toContain("25.00 TJS");

    expect(htmlRu).toContain("YIWU-CARRIER-QR-88421");
    expect(htmlRu).toContain(PICKUP_RELEASE_COPY.ru.salamFreightSellerPaidNote);
    expect(htmlRu).toContain(PICKUP_RELEASE_COPY.ru.warehouseEmployeeHandoverNote);
  });

  it("holds release when carrier QR is missing without generating any substitute Shop code", () => {
    const html = renderToString(
      <C091PickupInstructions
        locale="ru"
        pickup={{
          orderRef: "ORD-QR-2",
          authorized: true,
          status: "held_missing_carrier_id",
          warehouseAddress: "Душанбе, кӯч. Рӯдакӣ 10",
        }}
      />,
    );
    expect(html).toContain('data-status="held_missing_carrier_id"');
    expect(html).toContain('data-shop-substitute-qr="false"');
    expect(html).toContain(PICKUP_RELEASE_COPY.ru.heldMissingCarrierQrNotice);
    expect(html).not.toContain("Душанбе, кӯч. Рӯдакӣ 10");
  });

  it("shows zero pickup details to an unauthorized customer", () => {
    const html = renderToString(
      <C091PickupInstructions
        locale="tj"
        pickup={{ ...READY_PICKUP, authorized: false }}
      />,
    );
    expect(html).toContain('data-access="forbidden"');
    expect(html).toContain(PICKUP_RELEASE_COPY.tj.unauthorizedNotice);
    expect(html).not.toContain("YIWU-CARRIER-QR-88421");
    expect(html).not.toContain("Yiwu Express Dushanbe");
  });
});
