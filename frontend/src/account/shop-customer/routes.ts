export const SHOP_ACCOUNT_PATHS = [
  "/profile", "/auth", "/favorites", "/returns", "/payments", "/addresses",
  "/addresses/new", "/settings", "/settings/account", "/settings/about",
  "/settings/delete", "/settings/notifications", "/settings/install", "/notifications", "/support",
  "/legal/terms", "/legal/privacy",
] as const;

export type ShopAccountPath = typeof SHOP_ACCOUNT_PATHS[number];
export type AccountReturnPath = Exclude<ShopAccountPath, "/auth"> | "/rewards" | "/orders" | "/orders/catalog/checkout" | "/order" | `/orders/HSK-${string}`;
export type AccountNavigation = (path: ShopAccountPath | AccountReturnPath | "/", resume?: AccountReturnPath) => void;

export function parseShopAccountPath(raw: string): ShopAccountPath | null {
  const clean = (raw.split(/[?#]/)[0] ?? "").replace(/^\/ru(?=\/)/, "").replace(/\/+$/, "");
  return SHOP_ACCOUNT_PATHS.find((path) => path === clean) ?? null;
}
