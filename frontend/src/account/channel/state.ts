// Step 7.15: C14.5 channel selector state machine, draft preservation,
// denial/timeout/retry/replace/revoke handling, promotional consent boundary,
// and submission gate (PLAN §3A, S05.03a, S04.01m, ID-05, ID-06, ID-07).
import type { OrderDraft } from "../../ui";

export type NotificationRoute = "web_push" | "telegram_bot";

export type ChannelVerificationStatus =
  | "none"
  | "verifying"
  | "verified"
  | "denied"
  | "timed_out"
  | "failed"
  | "revoked";

export interface CustomInquiryDraft {
  description: string;
  quantity: number;
  sourceUrl?: string | null;
  preferences?: string | null;
}

export type PreservedSubmissionDraft =
  | { kind: "catalog_order"; draft: OrderDraft }
  | { kind: "custom_inquiry"; draft: CustomInquiryDraft };

export interface ChannelSelectorState {
  /** Currently active server-verified channel, if any. */
  activeChannel: NotificationRoute | null;
  activeBindingRevision: number | null;
  activeStatus: ChannelVerificationStatus;
  /** Route currently being set up or replacing the active channel. */
  pendingChannel: NotificationRoute | null;
  pendingStatus: ChannelVerificationStatus;
  isReplacing: boolean;
  /** Preserved draft across Back, denial, timeout, failure, replace, and revoke. */
  preservedDraft: PreservedSubmissionDraft | null;
  returnPath: string;
  /** Promotional consent is strictly OFF by default and never enabled by channel setup. */
  promotionalConsent: boolean;
  /** Prevents automatic browser permission prompt loops (ID-07). */
  pushPermissionDenied: boolean;
  pushPromptCount: number;
  lastErrorReason:
    | "permission_denied"
    | "verification_timeout"
    | "verification_failed"
    | "channel_revoked"
    | null;
  /** Web Inbox and existing orders always remain accessible even when external channel is revoked. */
  inboxAvailable: true;
  existingOrdersAccessible: true;
}

export interface SubmissionGateResult {
  allowed: boolean;
  reason: "verified_route_active" | "verified_channel_required";
  activeChannel: NotificationRoute | null;
  requiresC145: boolean;
  /** C14.5 NEVER auto-submits an order or triggers an automatic purchase. */
  autoSubmitted: false;
  requiresExplicitSubmit: true;
}

export interface ResumeDraftResult {
  allowed: boolean;
  reason: "ok" | "verified_channel_required";
  draft: PreservedSubmissionDraft | null;
  activeChannel: NotificationRoute | null;
  returnPath: string;
  autoSubmitted: false;
  requiresExplicitSubmit: true;
}

export function createChannelSelectorState(input: {
  activeChannel?: NotificationRoute | null;
  activeBindingRevision?: number | null;
  activeStatus?: ChannelVerificationStatus;
  preservedDraft?: PreservedSubmissionDraft | null;
  returnPath?: string;
}): ChannelSelectorState {
  const activeChannel = input.activeChannel ?? null;
  const activeStatus: ChannelVerificationStatus =
    input.activeStatus ?? (activeChannel ? "verified" : "none");

  return {
    activeChannel: activeStatus === "verified" ? activeChannel : null,
    activeBindingRevision: activeStatus === "verified" ? (input.activeBindingRevision ?? 1) : null,
    activeStatus,
    pendingChannel: null,
    pendingStatus: "none",
    isReplacing: false,
    preservedDraft: input.preservedDraft ?? null,
    returnPath: input.returnPath ?? "/checkout",
    // Mandatory: promotional consent starts OFF and is never bundled with transactional verification.
    promotionalConsent: false,
    pushPermissionDenied: activeStatus === "denied",
    pushPromptCount: 0,
    lastErrorReason:
      activeStatus === "denied"
        ? "permission_denied"
        : activeStatus === "timed_out"
          ? "verification_timeout"
          : activeStatus === "revoked"
            ? "channel_revoked"
            : null,
    inboxAvailable: true,
    existingOrdersAccessible: true,
  };
}

/**
 * Evaluates whether a NEW order or custom inquiry submission may proceed.
 * Requires either ONE verified route (Web Push OR Telegram bot).
 * With neither route verified, new submission is denied with no Later bypass.
 */
export function evaluateSubmissionGate(state: ChannelSelectorState): SubmissionGateResult {
  if (state.activeChannel !== null && state.activeStatus === "verified") {
    return {
      allowed: true,
      reason: "verified_route_active",
      activeChannel: state.activeChannel,
      requiresC145: false,
      autoSubmitted: false,
      requiresExplicitSubmit: true,
    };
  }
  return {
    allowed: false,
    reason: "verified_channel_required",
    activeChannel: null,
    requiresC145: true,
    autoSubmitted: false,
    requiresExplicitSubmit: true,
  };
}

/**
 * Begins verification for the selected route.
 * Enforces anti-prompt-loop: if Web Push permission was already denied,
 * refuses silent auto-reprompting unless explicit user retry is initiated.
 */
export function beginChannelVerification(
  state: ChannelSelectorState,
  route: NotificationRoute,
  options?: { userGesture?: boolean; explicitRetry?: boolean },
): ChannelSelectorState {
  const userGesture = options?.userGesture ?? true;
  const explicitRetry = options?.explicitRetry ?? false;

  if (route === "web_push") {
    if (!userGesture) {
      return {
        ...state,
        pendingChannel: "web_push",
        pendingStatus: "failed",
        lastErrorReason: "verification_failed",
      };
    }
    if (state.pushPermissionDenied && !explicitRetry) {
      // No prompt loop: keep denied state visible and guide user to retry or Telegram fallback.
      return {
        ...state,
        pendingChannel: "web_push",
        pendingStatus: "denied",
        lastErrorReason: "permission_denied",
      };
    }
  }

  return {
    ...state,
    pendingChannel: route,
    pendingStatus: "verifying",
    isReplacing: state.activeChannel !== null && state.activeStatus === "verified",
    pushPromptCount: route === "web_push" ? state.pushPromptCount + 1 : state.pushPromptCount,
    lastErrorReason: null,
    // Never toggle promotional consent during transactional verification.
    promotionalConsent: false,
  };
}

/**
 * Starts replacing the currently active verified channel with the alternate route.
 * Keeps the existing active channel intact until the successor verifies (ID-06).
 */
export function startReplaceChannel(
  state: ChannelSelectorState,
  nextRoute: NotificationRoute,
  options?: { userGesture?: boolean },
): ChannelSelectorState {
  return beginChannelVerification(
    {
      ...state,
      isReplacing: state.activeChannel !== null && state.activeStatus === "verified",
    },
    nextRoute,
    { userGesture: options?.userGesture ?? true, explicitRetry: true },
  );
}

/**
 * Marks the pending route as server-verified.
 * Promotes it to the active channel, preserves the draft, and keeps promo consent OFF.
 */
export function confirmChannelVerified(
  state: ChannelSelectorState,
  route: NotificationRoute,
  bindingRevision: number,
): ChannelSelectorState {
  return {
    ...state,
    activeChannel: route,
    activeBindingRevision: bindingRevision,
    activeStatus: "verified",
    pendingChannel: null,
    pendingStatus: "none",
    isReplacing: false,
    pushPermissionDenied: route === "web_push" ? false : state.pushPermissionDenied,
    lastErrorReason: null,
    // Keep promotional consent OFF unless explicitly opted in separately.
    promotionalConsent: false,
  };
}

/**
 * Surfaces browser permission denial without losing the draft or any prior active channel.
 */
export function markChannelDenied(
  state: ChannelSelectorState,
  route: NotificationRoute,
): ChannelSelectorState {
  return {
    ...state,
    pendingChannel: route,
    pendingStatus: "denied",
    isReplacing: false,
    pushPermissionDenied: route === "web_push" ? true : state.pushPermissionDenied,
    lastErrorReason: "permission_denied",
    // Prior active channel (if any) stays intact on failed replacement; draft preserved.
  };
}

/**
 * Surfaces verification timeout without losing the draft or any prior active channel.
 */
export function markChannelTimedOut(
  state: ChannelSelectorState,
  route: NotificationRoute,
): ChannelSelectorState {
  return {
    ...state,
    pendingChannel: route,
    pendingStatus: "timed_out",
    isReplacing: false,
    lastErrorReason: "verification_timeout",
  };
}

/**
 * Surfaces generic verification failure without losing the draft or any prior active channel.
 */
export function markChannelFailed(
  state: ChannelSelectorState,
  route: NotificationRoute,
): ChannelSelectorState {
  return {
    ...state,
    pendingChannel: route,
    pendingStatus: "failed",
    isReplacing: false,
    lastErrorReason: "verification_failed",
  };
}

/**
 * Explicit user-initiated retry of the failed/denied/timed-out route.
 */
export function retryPendingChannel(
  state: ChannelSelectorState,
  route?: NotificationRoute,
): ChannelSelectorState {
  const target = route ?? state.pendingChannel;
  if (!target) return state;
  return beginChannelVerification(state, target, {
    userGesture: true,
    explicitRetry: true,
  });
}

/**
 * Revokes the active external notification channel (ID-05 / S04.01m).
 * Keeps web Inbox, existing orders, and preserved draft intact, keeps promo consent OFF,
 * and blocks NEW submissions until a verified route is re-established.
 */
export function revokeActiveChannel(state: ChannelSelectorState): ChannelSelectorState {
  return {
    ...state,
    activeChannel: null,
    activeBindingRevision: null,
    activeStatus: "revoked",
    pendingChannel: null,
    pendingStatus: "none",
    isReplacing: false,
    promotionalConsent: false,
    lastErrorReason: "channel_revoked",
    inboxAvailable: true,
    existingOrdersAccessible: true,
  };
}

/**
 * Handles Back navigation from C14.5: clears transient pending state while
 * preserving the draft and any previously verified active channel.
 * Never acts as a "Later" bypass for new submissions.
 */
export function returnFromC145Back(state: ChannelSelectorState): {
  nextState: ChannelSelectorState;
  preservedDraft: PreservedSubmissionDraft | null;
  submissionAllowed: boolean;
  returnPath: string;
} {
  const nextState: ChannelSelectorState = {
    ...state,
    pendingChannel: null,
    pendingStatus: "none",
    isReplacing: false,
  };
  const gate = evaluateSubmissionGate(nextState);
  return {
    nextState,
    preservedDraft: nextState.preservedDraft,
    submissionAllowed: gate.allowed,
    returnPath: nextState.returnPath,
  };
}

/**
 * Resumes the preserved draft after either ONE route is verified.
 * NEVER auto-submits the order or triggers an automatic purchase.
 */
export function resumeDraftAfterChannelVerified(
  state: ChannelSelectorState,
): ResumeDraftResult {
  const gate = evaluateSubmissionGate(state);
  if (!gate.allowed) {
    return {
      allowed: false,
      reason: "verified_channel_required",
      draft: state.preservedDraft,
      activeChannel: null,
      returnPath: state.returnPath,
      autoSubmitted: false,
      requiresExplicitSubmit: true,
    };
  }
  return {
    allowed: true,
    reason: "ok",
    draft: state.preservedDraft,
    activeChannel: gate.activeChannel,
    returnPath: state.returnPath,
    autoSubmitted: false,
    requiresExplicitSubmit: true,
  };
}
