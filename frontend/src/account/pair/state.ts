// Step 7.12: B01.3 private Shop bot chat pairing UI state and validation
// (PLAN §3A, S05.01a, S05.02a, S05.03b, ID-06).
export type BotPairMode = "same_telegram_owner" | "google_only_return_code";

export type BotPairStep =
  | "idle"
  | "awaiting_bot"
  | "awaiting_return_code"
  | "confirmed"
  | "error";

export type BotPairUiError =
  | "plain_start_rejected"
  | "signin_code_not_allowed"
  | "chat_occupied"
  | "challenge_replayed"
  | "owner_mismatch"
  | "explicit_consent_required"
  | "invalid_return_code"
  | "invalid_or_expired_challenge"
  | "revision_conflict"
  | "unknown_error";

export interface BotPairState {
  step: BotPairStep;
  mode: BotPairMode;
  botHandle: string;
  startPayload: string | null;
  expiresAt: string | null;
  returnCodeInput: string;
  bindingRevision: number | null;
  errorCode: BotPairUiError | null;
}

const BOT_HANDLE_RE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
const PAIR_PAYLOAD_RE = /^pair_[a-f0-9]{16,64}$/;
const SIGNIN_PREFIX_RE = /^(signin|login|oauth|auth|hsk_login|tg_login)[_:-]/i;
const PAIR_CODE_RE = /^BPC-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function createInitialBotPairState(input: {
  botHandle: string;
  mode?: BotPairMode;
}): BotPairState {
  return {
    step: "idle",
    mode: input.mode ?? "same_telegram_owner",
    botHandle: input.botHandle,
    startPayload: null,
    expiresAt: null,
    returnCodeInput: "",
    bindingRevision: null,
    errorCode: null,
  };
}

/**
 * Builds the B01.3 Telegram deep link ONLY for a validated pair_ payload.
 * Returns null for missing, plain-start, or sign-in payloads.
 */
export function buildBotPairDeepLink(botHandle: string, startPayload: string | null): string | null {
  if (!BOT_HANDLE_RE.test(botHandle)) return null;
  if (!startPayload || !PAIR_PAYLOAD_RE.test(startPayload)) return null;
  return `tg://resolve?domain=${encodeURIComponent(botHandle)}&start=${encodeURIComponent(startPayload)}`;
}

export function startBotPairFlow(
  state: BotPairState,
  challenge: {
    mode: BotPairMode;
    startPayload: string;
    expiresAt: string;
  },
): BotPairState {
  if (!PAIR_PAYLOAD_RE.test(challenge.startPayload)) {
    return { ...state, step: "error", errorCode: "plain_start_rejected" };
  }
  return {
    ...state,
    step: challenge.mode === "google_only_return_code" ? "awaiting_return_code" : "awaiting_bot",
    mode: challenge.mode,
    startPayload: challenge.startPayload,
    expiresAt: challenge.expiresAt,
    returnCodeInput: "",
    errorCode: null,
  };
}

export function updatePairReturnCodeInput(state: BotPairState, rawValue: string): BotPairState {
  const normalized = rawValue.trim().toUpperCase();
  if (SIGNIN_PREFIX_RE.test(rawValue.trim())) {
    return {
      ...state,
      returnCodeInput: rawValue,
      errorCode: "signin_code_not_allowed",
    };
  }
  return {
    ...state,
    returnCodeInput: normalized,
    errorCode: null,
  };
}

export function isValidPairReturnCode(value: string): boolean {
  return PAIR_CODE_RE.test(value.trim().toUpperCase());
}

export function markBotPairConfirmed(state: BotPairState, bindingRevision: number): BotPairState {
  return {
    ...state,
    step: "confirmed",
    bindingRevision,
    errorCode: null,
  };
}

export function markBotPairError(state: BotPairState, errorCode: BotPairUiError): BotPairState {
  return {
    ...state,
    step: "error",
    errorCode,
  };
}
