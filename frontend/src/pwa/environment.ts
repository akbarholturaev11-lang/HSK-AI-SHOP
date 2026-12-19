// Step 7.13: C14.6 PWA environment detection, install guidance, and channel
// readiness boundary (PLAN §3A, S05.03a, ID-07).
//
// - Android supported browsers can proceed with Web Push WITHOUT installing.
// - iPhone/iPad Safari requires Add to Home Screen before Web Push is available.
// - Restricted WebViews (Instagram, Facebook, TikTok, Telegram in-app, etc.)
//   and unsupported browsers expose external browser or Telegram recovery.
// - Installing the PWA alone NEVER passes the server channel readiness guard.

export interface PwaEnvironmentSignals {
  userAgent: string;
  isStandalone: boolean;
  isSecureContext: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotificationApi: boolean;
  hasBeforeInstallPrompt: boolean;
}

export type PwaSupportKind =
  | "android_direct_push"
  | "ios_home_screen_required"
  | "ios_home_screen_installed"
  | "desktop_direct_push"
  | "restricted_webview"
  | "unsupported_browser";

export interface PwaEnvironmentAssessment {
  kind: PwaSupportKind;
  canProceedWithoutInstall: boolean;
  installPromptAvailable: boolean;
  requiresHomeScreenInstall: boolean;
  openInBrowserRecovery: boolean;
  telegramFallback: boolean;
  isInstalled: boolean;
}

const RESTRICTED_WEBVIEW_RE =
  /(Instagram|FBAN|FBAV|FB_IAB|TikTok|BytedanceWebview|musical_ly|Line\/|MicroMessenger|Telegram|WebView|; wv\))/i;
const IOS_RE = /(iPhone|iPad|iPod)/i;
const ANDROID_RE = /Android/i;

export function detectPwaEnvironment(signals: PwaEnvironmentSignals): PwaEnvironmentAssessment {
  const ua = signals.userAgent;
  const hasPushStack =
    signals.isSecureContext &&
    signals.hasServiceWorker &&
    signals.hasPushManager &&
    signals.hasNotificationApi;

  if (RESTRICTED_WEBVIEW_RE.test(ua)) {
    return {
      kind: "restricted_webview",
      canProceedWithoutInstall: false,
      installPromptAvailable: false,
      requiresHomeScreenInstall: false,
      openInBrowserRecovery: true,
      telegramFallback: true,
      isInstalled: false,
    };
  }

  const isIos = IOS_RE.test(ua);
  if (isIos) {
    if (signals.isStandalone && hasPushStack) {
      return {
        kind: "ios_home_screen_installed",
        canProceedWithoutInstall: true,
        installPromptAvailable: false,
        requiresHomeScreenInstall: false,
        openInBrowserRecovery: false,
        telegramFallback: true,
        isInstalled: true,
      };
    }
    return {
      kind: "ios_home_screen_required",
      canProceedWithoutInstall: false,
      installPromptAvailable: false,
      requiresHomeScreenInstall: true,
      openInBrowserRecovery: false,
      telegramFallback: true,
      isInstalled: signals.isStandalone,
    };
  }

  const isAndroid = ANDROID_RE.test(ua);
  if (isAndroid && hasPushStack) {
    return {
      kind: "android_direct_push",
      canProceedWithoutInstall: true,
      installPromptAvailable: signals.hasBeforeInstallPrompt && !signals.isStandalone,
      requiresHomeScreenInstall: false,
      openInBrowserRecovery: false,
      telegramFallback: true,
      isInstalled: signals.isStandalone,
    };
  }

  if (hasPushStack) {
    return {
      kind: "desktop_direct_push",
      canProceedWithoutInstall: true,
      installPromptAvailable: signals.hasBeforeInstallPrompt && !signals.isStandalone,
      requiresHomeScreenInstall: false,
      openInBrowserRecovery: false,
      telegramFallback: true,
      isInstalled: signals.isStandalone,
    };
  }

  return {
    kind: "unsupported_browser",
    canProceedWithoutInstall: false,
    installPromptAvailable: false,
    requiresHomeScreenInstall: false,
    openInBrowserRecovery: true,
    telegramFallback: true,
    isInstalled: signals.isStandalone,
  };
}

export interface PwaChannelGuardCheck {
  installed: boolean;
  serviceWorkerRegistered: boolean;
  browserPermissionGranted: boolean;
  /** True ONLY when 7.11 server guard confirmed a verified active destination. */
  serverChannelVerified: boolean;
}

/**
 * Enforces the 7.13/7.11 boundary: installing the PWA, registering the service
 * worker, or granting browser permission alone NEVER passes the channel guard.
 */
export function evaluatePwaChannelReadiness(check: PwaChannelGuardCheck): {
  channelReady: boolean;
  reason: "verified" | "server_verification_required";
} {
  if (check.serverChannelVerified) {
    return { channelReady: true, reason: "verified" };
  }
  return { channelReady: false, reason: "server_verification_required" };
}
