export const tabs = ["active", "requests", "history"] as const;
export type ShopOrdersTab = typeof tabs[number];
export type ShopOrdersSession =
  | { status: "loading" | "guest" | "error" }
  | { status: "signed-in"; ownerKey: string };

export function parseOrdersTab(raw: string | null): ShopOrdersTab {
  return raw === "requests" || raw === "history" ? raw : "active";
}
