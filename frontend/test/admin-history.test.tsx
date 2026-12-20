import { expect, it } from "vitest";
import { parseStorefrontRoute } from "../src/App";
import { adminBackThreshold, adminNativeEdge } from "../src/admin/navigation/gesture";
import { supportsAdminBack } from "../src/admin/navigation/history";
import { ownerCommerceRecordPath } from "../src/admin/queue-record";

it("retains only validated record references in the existing admin read-only deep links", () => {
  for (const area of ["quotes", "purchase", "payments"] as const) {
    const url = ownerCommerceRecordPath(area, "HSK-ORDER-QA-42");
    expect(url).toBe(`/admin/${area}?record=HSK-ORDER-QA-42`);
    expect(parseStorefrontRoute(url ?? "")).toMatchObject({ kind: "admin", path: url });
    expect(ownerCommerceRecordPath(area, "https://different-origin.invalid/")).toBeUndefined();
    expect(parseStorefrontRoute(`/admin/${area}?record=A&record=B&other=YES`)).toMatchObject({ path: `/admin/${area}` });
  }
});

it("does not set up swipe snapshots on catalog editors, settings or sensitive routes", () => {
  expect(supportsAdminBack("/admin/queue")).toBe(true);
  expect(supportsAdminBack("/admin/payments?record=HSK-ORDER-QA-42")).toBe(true);
  for (const p of ["/admin/products", "/admin/settings", "/admin/intake", "/admin/receiving", "/admin/enroll", "/ru"]) {
    expect(supportsAdminBack(p)).toBe(false);
  }
});

it("keeps native iPhone history edge only in the browser and lowers the distance near the right", () => {
  expect(adminNativeEdge("iPhone", 5, false)).toBe(24);
  expect(adminNativeEdge("Macintosh", 5, false)).toBe(24);
  expect(adminNativeEdge("iPhone", 5, true)).toBe(0);
  expect(adminNativeEdge("Macintosh", 0, false)).toBe(0);
  expect(adminBackThreshold(390, 150)).toBe(56);
  expect(adminBackThreshold(390, 340)).toBe(43);
});
