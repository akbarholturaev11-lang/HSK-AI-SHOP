// Step 7.9: Shared web & Telegram Mini App host adapter (PLAN §3A, S05.04a).
// One frontend codebase serves both surfaces, adapting only host viewport,
// safe-area, keyboard, Back navigation, browser fallback, and signed-out state.
import {
  clearPrivateState,
  goBack,
  pushRoute,
  type NavigationEntry,
  type ShopSessionState,
} from "../ui";

export type HostSurface = "browser" | "telegram_miniapp";

export interface HostViewportMetrics {
  surface: HostSurface;
  viewportHeightPx: number;
  safeAreaTopPx: number;
  safeAreaBottomPx: number;
  keyboardOpen: boolean;
  showNativeBackButton: boolean;
}

export interface HostEnvironmentSnapshot {
  hasTelegramWebApp: boolean;
  viewportHeightPx?: number;
  viewportStableHeightPx?: number;
  safeAreaTopPx?: number;
  safeAreaBottomPx?: number;
}

export function detectHostSurface(env: HostEnvironmentSnapshot): HostSurface {
  return env.hasTelegramWebApp ? "telegram_miniapp" : "browser";
}

export function resolveHostViewport(
  env: HostEnvironmentSnapshot,
  historyLength: number,
): HostViewportMetrics {
  const surface = detectHostSurface(env);
  const height = Math.max(320, Math.round(env.viewportHeightPx ?? 800));
  const stableHeight = Math.max(320, Math.round(env.viewportStableHeightPx ?? height));
  const keyboardOpen = stableHeight - height > 120;
  return {
    surface,
    viewportHeightPx: height,
    safeAreaTopPx: Math.max(0, Math.round(env.safeAreaTopPx ?? 0)),
    safeAreaBottomPx: Math.max(0, Math.round(env.safeAreaBottomPx ?? 0)),
    keyboardOpen,
    showNativeBackButton: surface === "telegram_miniapp" && historyLength > 1,
  };
}

export interface HostBackResult {
  state: ShopSessionState;
  entry: NavigationEntry;
  restoreScrollY: number;
  shouldCloseMiniApp: boolean;
}

/**
 * Coordinates Back across both browser history and Telegram Mini App BackButton
 * using the single shared navigation stack (preserving scroll and drafts).
 */
export function handleHostBack(
  state: ShopSessionState,
  surface: HostSurface,
): HostBackResult {
  if (state.history.length <= 1) {
    const { entry, restoreScrollY } = goBack(state);
    return {
      state,
      entry,
      restoreScrollY,
      shouldCloseMiniApp: surface === "telegram_miniapp",
    };
  }
  const back = goBack(state);
  return {
    ...back,
    shouldCloseMiniApp: false,
  };
}

export interface MiniAppLaunchResolutionInput {
  session: ShopSessionState;
  launchOk: boolean;
  authenticated: boolean;
  verifiedCustomerId: string | null;
  approvedDestination: string;
  signedOut: boolean;
  errorCode: string | null;
}

export interface MiniAppLaunchResolution {
  session: ShopSessionState;
  destination: string;
  authenticated: boolean;
  fallbackToBrowser: boolean;
  signedOutSuppressed: boolean;
  exposedPrivateFields: false;
  errorCode: string | null;
}

/**
 * Applies a server-verified Mini App launch result to the shared frontend
 * session. Failed/replayed/unverified launches or signed-out states ALWAYS
 * clear private state and preserve only safe public destination / retry.
 */
export function applyMiniAppLaunchResult(
  input: MiniAppLaunchResolutionInput,
): MiniAppLaunchResolution {
  const destination = input.approvedDestination.startsWith("/")
    ? input.approvedDestination
    : "/";

  // Explicit sign-out clears private state and suppresses silent auto-reentry.
  if (input.signedOut) {
    const cleared = clearPrivateState(input.session, null);
    const routed =
      destination !== "/" ? pushRoute(cleared, destination, 0) : cleared;
    return {
      session: routed,
      destination,
      authenticated: false,
      fallbackToBrowser: false,
      signedOutSuppressed: true,
      exposedPrivateFields: false,
      errorCode: null,
    };
  }

  // Failed, expired, wrong-bot, or replayed launch: deny private state and
  // offer safe browser fallback preserving only the approved public destination.
  if (!input.launchOk) {
    const cleared = clearPrivateState(input.session, null);
    const routed =
      destination !== "/" ? pushRoute(cleared, destination, 0) : cleared;
    return {
      session: routed,
      destination,
      authenticated: false,
      fallbackToBrowser: true,
      signedOutSuppressed: false,
      exposedPrivateFields: false,
      errorCode: input.errorCode,
    };
  }

  // Verified authenticated owner: attach verified ownerId and restore destination.
  if (input.authenticated && input.verifiedCustomerId !== null) {
    const ownerChanged =
      input.session.privateState.ownerId !== null &&
      input.session.privateState.ownerId !== input.verifiedCustomerId;
    const base = ownerChanged
      ? clearPrivateState(input.session, input.verifiedCustomerId)
      : {
          ...input.session,
          privateState: {
            ...input.session.privateState,
            ownerId: input.verifiedCustomerId,
          },
        };
    const routed = destination !== "/" ? pushRoute(base, destination, 0) : base;
    return {
      session: routed,
      destination,
      authenticated: true,
      fallbackToBrowser: false,
      signedOutSuppressed: false,
      exposedPrivateFields: false,
      errorCode: null,
    };
  }

  // Verified public launch (unknown user): guest mode, zero private fields.
  const guest = clearPrivateState(input.session, null);
  const routed = destination !== "/" ? pushRoute(guest, destination, 0) : guest;
  return {
    session: routed,
    destination,
    authenticated: false,
    fallbackToBrowser: false,
    signedOutSuppressed: false,
    exposedPrivateFields: false,
    errorCode: null,
  };
}
