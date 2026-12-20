// Step 7.13: C14.6 PWA manifest, safe public shell cache policy, Android/iOS/
// WebView environment detection, and channel-guard boundary tests.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  C146InstallGuide,
  detectPwaEnvironment,
  evaluatePwaChannelReadiness,
  isCacheablePublicRequest,
  isPrivateRoutePath,
} from "../src/pwa";

const here = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(here, "../public");
const SHOP_ORIGIN = "https://shop.example.test";

describe("7.13 C14.6 PWA manifest, safe public shell and install guidance", () => {
  it("ships a valid manifest with approved G0-07 light paper colors and scoped worker", () => {
    const manifest = JSON.parse(
      readFileSync(join(PUBLIC_DIR, "manifest.webmanifest"), "utf8"),
    ) as {
      name: string;
      start_url: string;
      scope: string;
      display: string;
      background_color: string;
      theme_color: string;
      icons: Array<{ src: string; type: string }>;
    };

    expect(manifest.name).toBe("HSK AI Shop");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.background_color).toBe("#fdf9f0");
    expect(manifest.theme_color).toBe("#fdf9f0");
    expect(manifest.icons.length).toBeGreaterThanOrEqual(1);

    const swSource = readFileSync(join(PUBLIC_DIR, "sw.js"), "utf8");
    expect(swSource).toContain("PRIVATE_PREFIXES");
    expect(swSource).toContain('"/api"');
    expect(swSource).toContain('"/notifications"');
    expect(swSource).toContain("/profile");
    expect(swSource).toContain("/orders");
    expect(swSource).toContain("/inbox");
    expect(swSource).toContain("/checkout");
    expect(swSource).toContain("/admin");
  });

  it("starts without precaching, keeps foreign caches, and uses cached public HTML only after network failure", async () => {
    type WorkerEvent = {
      request?: { method: string; url: string; headers: { has: (key: string) => boolean } };
      waitUntil?: (work: Promise<unknown>) => void;
      respondWith?: (response: Promise<Response>) => void;
    };
    const handlers = new Map<string, (event: WorkerEvent) => void>();
    const makeResponse = (body: string, control = "public") => {
      const response = new Response(body, { headers: { "Cache-Control": control } });
      Object.defineProperty(response, "type", { value: "basic" });
      return response;
    };
    const fetcher = vi.fn().mockResolvedValue(makeResponse("new home"));
    const cache = { match: vi.fn(async () => makeResponse("cached home")), put: vi.fn(async () => undefined) };
    const caches = {
      open: vi.fn(async () => cache), keys: vi.fn(async () => ["other-app", "hsk-shop-public-shell-v1", "hsk-shop-public-shell-v2"]),
      delete: vi.fn(async () => true),
    };
    runInNewContext(readFileSync(join(PUBLIC_DIR, "sw.js"), "utf8"), {
      self: { location: { origin: SHOP_ORIGIN }, clients: { claim: () => Promise.resolve() }, skipWaiting: () => Promise.resolve(),
        addEventListener: (name: string, fn: (event: WorkerEvent) => void) => handlers.set(name, fn) },
      caches, URL, Response, fetch: fetcher,
    });
    const deferred: Promise<unknown>[] = [];
    const waitUntil = (work: Promise<unknown>) => { deferred.push(work); };
    handlers.get("install")?.({ waitUntil });
    await Promise.all(deferred);
    expect(fetcher).not.toHaveBeenCalled();
    expect(caches.open).not.toHaveBeenCalled();
    handlers.get("activate")?.({ waitUntil });
    await Promise.all(deferred);
    expect(caches.delete).toHaveBeenCalledExactlyOnceWith("hsk-shop-public-shell-v1");
    const req = (path: string) => ({ method: "GET", url: SHOP_ORIGIN + path, headers: { has: () => false } });
    const response = vi.fn<(result: Promise<Response>) => void>();
    handlers.get("fetch")?.({ request: req("/ru/notifications"), respondWith: response, waitUntil });
    handlers.get("fetch")?.({ request: req("/api/v1/auth/session"), respondWith: response, waitUntil });
    handlers.get("fetch")?.({ request: req("/?secret=retired"), respondWith: response, waitUntil });
    expect(response).not.toHaveBeenCalled();
    handlers.get("fetch")?.({ request: req("/"), respondWith: response, waitUntil });
    const fresh = response.mock.calls[0]?.[0];
    expect(fresh).toBeDefined();
    expect(await (await fresh)?.text()).toBe("new home");
    expect(cache.match).not.toHaveBeenCalled();
    fetcher.mockRejectedValueOnce(new Error("offline"));
    handlers.get("fetch")?.({ request: req("/"), respondWith: response, waitUntil });
    const fallback = response.mock.calls[1]?.[0];
    expect(fallback).toBeDefined();
    expect(await (await fallback)?.text()).toBe("cached home");
  });

  it("keeps all private, authenticated, and API routes strictly out of caches", () => {
    // Public shell assets are cacheable on same-origin GET.
    expect(
      isCacheablePublicRequest({
        url: `${SHOP_ORIGIN}/`,
        method: "GET",
        origin: SHOP_ORIGIN,
      }),
    ).toBe(true);
    expect(
      isCacheablePublicRequest({
        url: `${SHOP_ORIGIN}/manifest.webmanifest`,
        method: "GET",
        origin: SHOP_ORIGIN,
      }),
    ).toBe(true);
    expect(
      isCacheablePublicRequest({
        url: `${SHOP_ORIGIN}/assets/index-abc.js`,
        method: "GET",
        origin: SHOP_ORIGIN,
      }),
    ).toBe(true);

    // Private routes and API paths are NEVER cached.
    const privatePaths = [
      "/api/v1/catalog/home",
      "/api/v1/customer/orders",
      "/api/v1/auth/session",
      "/profile",
      "/profile/orders",
      "/orders/ord_123",
      "/inbox",
      "/ru/orders/HSK-20261220-AB1234",
      "/ru/notifications",
      "/ru/addresses",
      "/checkout",
      "/payments/rcpt_1",
      "/admin",
      "/owner",
      "/auth/callback",
      "/account/pair",
      "/settings",
    ];
    for (const path of privatePaths) {
      expect(isPrivateRoutePath(path), path).toBe(true);
      expect(
        isCacheablePublicRequest({
          url: `${SHOP_ORIGIN}${path}`,
          method: "GET",
          origin: SHOP_ORIGIN,
        }),
        path,
      ).toBe(false);
    }

    // Authenticated requests or non-GET or cross-origin requests are never cached.
    expect(
      isCacheablePublicRequest({
        url: `${SHOP_ORIGIN}/`,
        method: "GET",
        origin: SHOP_ORIGIN,
        hasAuthorizationHeader: true,
      }),
    ).toBe(false);
    expect(
      isCacheablePublicRequest({
        url: `${SHOP_ORIGIN}/`,
        method: "POST",
        origin: SHOP_ORIGIN,
      }),
    ).toBe(false);
  });

  it("lets supported Android proceed without install, guides iPhone to Home Screen, and exposes browser/Telegram recovery on restricted WebViews", () => {
    const android = detectPwaEnvironment({
      userAgent:
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36",
      isStandalone: false,
      isSecureContext: true,
      hasServiceWorker: true,
      hasPushManager: true,
      hasNotificationApi: true,
      hasBeforeInstallPrompt: true,
    });
    expect(android.kind).toBe("android_direct_push");
    expect(android.canProceedWithoutInstall).toBe(true);
    expect(android.installPromptAvailable).toBe(true);

    const androidTj = renderToString(<C146InstallGuide locale="tj" assessment={android} />);
    expect(androidTj).toContain('data-c146-action="proceed_without_install"');
    expect(androidTj).toContain("Бе насб кардан идома додан");
    expect(androidTj).not.toMatch(/[ўЎʻʼ]/);

    const iosSafari = detectPwaEnvironment({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
      isStandalone: false,
      isSecureContext: true,
      hasServiceWorker: true,
      hasPushManager: false,
      hasNotificationApi: false,
      hasBeforeInstallPrompt: false,
    });
    expect(iosSafari.kind).toBe("ios_home_screen_required");
    expect(iosSafari.canProceedWithoutInstall).toBe(false);
    expect(iosSafari.requiresHomeScreenInstall).toBe(true);
    expect(iosSafari.telegramFallback).toBe(true);

    const iosRu = renderToString(<C146InstallGuide locale="ru" assessment={iosSafari} />);
    expect(iosRu).toContain('data-c146-ios-steps="true"');
    expect(iosRu).toContain('data-c146-action="telegram_fallback"');
    expect(iosRu).not.toMatch(/[ўЎʻʼ]/);

    const igWebView = detectPwaEnvironment({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0.0",
      isStandalone: false,
      isSecureContext: true,
      hasServiceWorker: false,
      hasPushManager: false,
      hasNotificationApi: false,
      hasBeforeInstallPrompt: false,
    });
    expect(igWebView.kind).toBe("restricted_webview");
    expect(igWebView.openInBrowserRecovery).toBe(true);
    expect(igWebView.telegramFallback).toBe(true);

    const igHtml = renderToString(
      <C146InstallGuide locale="tj" assessment={igWebView} browserRecoveryHref={`${SHOP_ORIGIN}/`} />,
    );
    expect(igHtml).toContain('data-c146-action="open_in_browser"');
    expect(igHtml).toContain('data-c146-action="telegram_fallback"');
    expect(igHtml).not.toMatch(/[ўЎʻʼ]/);
  });

  it("never passes the channel readiness guard by installing alone", () => {
    const installedOnly = evaluatePwaChannelReadiness({
      installed: true,
      serviceWorkerRegistered: true,
      browserPermissionGranted: true,
      serverChannelVerified: false,
    });
    expect(installedOnly.channelReady).toBe(false);
    expect(installedOnly.reason).toBe("server_verification_required");

    const verified = evaluatePwaChannelReadiness({
      installed: false,
      serviceWorkerRegistered: true,
      browserPermissionGranted: true,
      serverChannelVerified: true,
    });
    expect(verified.channelReady).toBe(true);
    expect(verified.reason).toBe("verified");
  });
});
