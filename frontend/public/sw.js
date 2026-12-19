/* global self, caches, fetch, URL */
// Step 7.13. Scoped Service Worker for HSK AI Shop safe public shell (C14.6).
// Private, authenticated, and API routes are NEVER cached.
const CACHE_NAME = "hsk-shop-public-shell-v1";
const PUBLIC_SHELL_ASSETS = ["/", "/index.html", "/manifest.webmanifest", "/icons/shop-icon.svg"];

const PRIVATE_PREFIXES = [
  "/api/",
  "/api",
  "/profile",
  "/orders",
  "/inbox",
  "/checkout",
  "/payments",
  "/admin",
  "/owner",
  "/auth",
  "/account",
  "/settings",
];

function isPrivatePath(pathname) {
  for (const prefix of PRIVATE_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : prefix + "/")) {
      return true;
    }
  }
  return false;
}

function isCacheablePublicGet(request) {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  if (isPrivatePath(url.pathname)) return false;
  if (request.headers.has("Authorization")) return false;
  return (
    PUBLIC_SHELL_ASSETS.includes(url.pathname) ||
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PUBLIC_SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!isCacheablePublicGet(request)) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        const cacheControl = response.headers.get("Cache-Control") || "";
        const isPrivateResponse =
          cacheControl.includes("no-store") || cacheControl.includes("private");
        if (response.ok && response.type === "basic" && !isPrivateResponse) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      });
    }),
  );
});
