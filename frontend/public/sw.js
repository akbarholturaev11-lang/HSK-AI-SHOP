/* global self, caches, fetch, URL, Response */
// Shop PWA, public shell only. Never fetch or store a private/customer response.
const CACHE_PREFIX = "hsk-shop-public-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v2`;
const NAVIGATION_PATHS = ["/", "/ru", "/index.html"];
const STATIC_PATHS = ["/manifest.webmanifest", "/icons/shop-icon.svg"];
const PRIVATE_PREFIXES = [
  "/api", "/profile", "/orders", "/inbox", "/notifications", "/favorites",
  "/returns", "/addresses", "/checkout", "/payments", "/admin", "/owner", "/auth", "/account", "/settings",
];

function isCacheablePublicGet(request) {
  if (request.method !== "GET" || request.headers.has("Authorization")) return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search) return false;
  const path = url.pathname.replace(/^\/ru(?=\/)/, "");
  if (PRIVATE_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"))) return false;
  return NAVIGATION_PATHS.includes(url.pathname) || STATIC_PATHS.includes(url.pathname) ||
    url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/");
}

// Register without any initial URL prefetch. Browsing once warms only the data
// actually used. Upgrade cleanup must not delete another app's baseline caches.
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter(
    (name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME,
  ).map((name) => caches.delete(name)))).then(() => self.clients.claim()),
));

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (!isCacheablePublicGet(request)) return;
  const navigation = NAVIGATION_PATHS.includes(new URL(request.url).pathname);
  const storage = caches.open(CACHE_NAME);
  const network = async (cache) => {
    const response = await fetch(request);
    const cc = response.headers.get("Cache-Control") || "";
    if (response.ok && response.type === "basic" && !/(?:no-store|private)/i.test(cc)) {
      const save = cache.put(request, response.clone()).catch(() => undefined);
      event.waitUntil(save);
    }
    return response;
  };
  event.respondWith(storage.then(async (cache) => {
    // HTML must receive the latest reviewed bundle after a deploy; cache only
    // supplies offline transport fallback. Content-hashed assets can be reused.
    if (!navigation) {
      const saved = await cache.match(request);
      if (saved) return saved;
    }
    try {
      return await network(cache);
    } catch {
      const saved = await cache.match(request);
      if (saved) return saved;
      const ru = new URL(request.url).pathname === "/ru";
      const text = ru ? "Нет подключения к интернету. Подключитесь и повторите." : "Пайвастшавӣ ба интернет нест. Пайваст шуда, боз кӯшиш кунед.";
      return new Response(text, { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
    }
  }).catch(() => fetch(request)));
});
