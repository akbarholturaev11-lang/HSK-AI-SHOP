// Step 7.9: Shared web & Telegram Mini App host adapter tests (S05.04a).
import { describe, expect, it } from "vitest";
import {
  applyMiniAppLaunchResult,
  detectHostSurface,
  handleHostBack,
  resolveHostViewport,
} from "../src/hosts";
import { createInitialSessionState, pushRoute } from "../src/ui";

describe("7.9 shared host adapter (browser & Telegram Mini App)", () => {
  it("detects surface, adapts safe-area/keyboard, and coordinates Back navigation", () => {
    expect(detectHostSurface({ hasTelegramWebApp: false })).toBe("browser");
    expect(detectHostSurface({ hasTelegramWebApp: true })).toBe("telegram_miniapp");

    const metrics = resolveHostViewport(
      {
        hasTelegramWebApp: true,
        viewportHeightPx: 460,
        viewportStableHeightPx: 800,
        safeAreaTopPx: 44,
        safeAreaBottomPx: 34,
      },
      2,
    );
    expect(metrics.keyboardOpen).toBe(true);
    expect(metrics.safeAreaTopPx).toBe(44);
    expect(metrics.safeAreaBottomPx).toBe(34);
    expect(metrics.showNativeBackButton).toBe(true);

    // Push a product route, then press Back -> returns to "/" without closing Mini App.
    let state = createInitialSessionState("cust_1");
    state = pushRoute(state, "/p/hsk-writing-set", 240);
    const back1 = handleHostBack(state, "telegram_miniapp");
    expect(back1.shouldCloseMiniApp).toBe(false);
    expect(back1.entry.route).toBe("/");
    expect(back1.restoreScrollY).toBe(240);

    // At root history entry, Mini App Back signals shouldCloseMiniApp: true, browser stays false.
    const backRootMiniApp = handleHostBack(back1.state, "telegram_miniapp");
    expect(backRootMiniApp.shouldCloseMiniApp).toBe(true);
    const backRootBrowser = handleHostBack(back1.state, "browser");
    expect(backRootBrowser.shouldCloseMiniApp).toBe(false);
  });

  it("clears private state and activates browser fallback on failed/replayed launch, and respects signed-out state", () => {
    const base = createInitialSessionState("cust_prev");
    const withPrivate = {
      ...base,
      privateState: {
        ...base.privateState,
        favorites: ["prod_1"],
        searchHistory: ["hsk"],
      },
    };

    // Failed/replayed launch -> clears private state, enables browser fallback, preserves public destination.
    const failed = applyMiniAppLaunchResult({
      session: withPrivate,
      launchOk: false,
      authenticated: false,
      verifiedCustomerId: null,
      approvedDestination: "/p/hsk-writing-set",
      signedOut: false,
      errorCode: "launch_replayed",
    });
    expect(failed.authenticated).toBe(false);
    expect(failed.fallbackToBrowser).toBe(true);
    expect(failed.exposedPrivateFields).toBe(false);
    expect(failed.session.privateState.ownerId).toBeNull();
    expect(failed.session.privateState.favorites).toEqual([]);
    expect(failed.destination).toBe("/p/hsk-writing-set");

    // Explicit signed-out state -> clears private state and suppresses silent auto-reentry.
    const signedOut = applyMiniAppLaunchResult({
      session: withPrivate,
      launchOk: true,
      authenticated: false,
      verifiedCustomerId: null,
      approvedDestination: "/order",
      signedOut: true,
      errorCode: null,
    });
    expect(signedOut.authenticated).toBe(false);
    expect(signedOut.signedOutSuppressed).toBe(true);
    expect(signedOut.session.privateState.ownerId).toBeNull();
    expect(signedOut.session.privateState.favorites).toEqual([]);

    // Valid verified launch for same owner restores owner and approved destination.
    const ok = applyMiniAppLaunchResult({
      session: withPrivate,
      launchOk: true,
      authenticated: true,
      verifiedCustomerId: "cust_prev",
      approvedDestination: "/profile/orders",
      signedOut: false,
      errorCode: null,
    });
    expect(ok.authenticated).toBe(true);
    expect(ok.fallbackToBrowser).toBe(false);
    expect(ok.session.privateState.ownerId).toBe("cust_prev");
    expect(ok.destination).toBe("/profile/orders");
  });
});
