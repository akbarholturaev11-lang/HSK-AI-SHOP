// Step 7.13: Safe public shell cache policy mirrored with frontend/public/sw.js.
// Keeps all private, authenticated, and API routes strictly out of caches.
export const PUBLIC_SHELL_PATHS = [
  "/",
  "/ru",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/shop-icon.svg",
] as const;

export const PRIVATE_ROUTE_PREFIXES = [
  "/api",
  "/profile",
  "/orders",
  "/inbox",
  "/notifications",
  "/favorites",
  "/returns",
  "/addresses",
  "/checkout",
  "/payments",
  "/admin",
  "/owner",
  "/auth",
  "/account",
  "/settings",
] as const;

export function isPrivateRoutePath(pathname: string): boolean {
  const localPath = pathname.replace(/^\/ru(?=\/)/, "");
  for (const prefix of PRIVATE_ROUTE_PREFIXES) {
    if (localPath === prefix || localPath.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

export function isCacheablePublicRequest(input: {
  url: string;
  method: string;
  origin: string;
  hasAuthorizationHeader?: boolean;
}): boolean {
  if (input.method.toUpperCase() !== "GET") return false;
  if (input.hasAuthorizationHeader) return false;
  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return false;
  }
  if (parsed.origin !== input.origin || parsed.search) return false;
  if (isPrivateRoutePath(parsed.pathname)) return false;

  return (
    (PUBLIC_SHELL_PATHS as readonly string[]).includes(parsed.pathname) ||
    parsed.pathname.startsWith("/assets/") ||
    parsed.pathname.startsWith("/icons/")
  );
}
