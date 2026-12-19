// Step 16.1: Strict first-party destination allowlist, slug rules, and
// privacy-safe attribution normalization (S10.01a, S12.03a).

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,47}$/;
const TOKEN_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const CAMPAIGN_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const RESERVED_SLUGS = new Set([
  "api",
  "admin",
  "owner",
  "auth",
  "login",
  "logout",
  "webhook",
  "health",
  "assets",
  "static",
  "robots",
  "sitemap",
  "llms",
  "claim",
  "redeem",
  "checkout",
]);

// Query parameter keys that could carry secrets, PII, or unauthorized grants.
const FORBIDDEN_QUERY_KEYS = new Set([
  "token",
  "secret",
  "key",
  "api_key",
  "apikey",
  "auth",
  "authorization",
  "code",
  "claim",
  "redeem",
  "grant",
  "entitlement",
  "pro",
  "trial",
  "coupon",
  "phone",
  "email",
  "tg_id",
  "telegram_id",
  "user_id",
  "customer_id",
  "account_id",
  "session",
  "password",
]);

// Allowlisted first-party path patterns only.
const ALLOWED_PATH_PATTERNS: readonly RegExp[] = [
  /^\/$/,
  /^\/catalog$/,
  /^\/p\/[a-z0-9][a-z0-9-]{1,95}$/,
  /^\/hsk\/[1-6]$/,
  /^\/order$/,
  /^\/collections\/[a-z0-9][a-z0-9-]{1,63}$/,
  /^\/support$/,
];

const ALLOWED_QUERY_KEYS = new Set(["lang", "category", "hsk", "src", "utm_source", "utm_medium", "utm_campaign"]);

export interface DestinationValidationResult {
  readonly ok: boolean;
  readonly normalized?: string;
  readonly error?: string;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function validateSlug(slug: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = slug.trim().toLowerCase();
  if (!SLUG_RE.test(trimmed)) {
    return { ok: false, error: "slug must be 3-48 lowercase alphanumeric characters or hyphens" };
  }
  if (RESERVED_SLUGS.has(trimmed)) {
    return { ok: false, error: "slug is reserved" };
  }
  return { ok: true, value: trimmed };
}

export function validateFirstPartyDestination(
  raw: string,
  allowedOrigin?: string,
): DestinationValidationResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 256) {
    return { ok: false, error: "destination length must be 1..256" };
  }
  // Reject control chars, backslashes, and protocol-relative URLs.
  if (hasControlChar(trimmed) || trimmed.includes("\\")) {
    return { ok: false, error: "destination contains forbidden characters" };
  }
  if (trimmed.startsWith("//")) {
    return { ok: false, error: "protocol-relative destinations are forbidden" };
  }

  let relative = trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    // Only accept absolute URL if it matches exact allowedOrigin (http/https).
    if (!allowedOrigin) {
      return { ok: false, error: "external or scheme-prefixed destinations are forbidden" };
    }
    let parsed: URL;
    let originUrl: URL;
    try {
      parsed = new URL(trimmed);
      originUrl = new URL(allowedOrigin);
    } catch {
      return { ok: false, error: "malformed destination URL" };
    }
    if (parsed.origin !== originUrl.origin) {
      return { ok: false, error: "destination must stay on first-party shop origin" };
    }
    relative = `${parsed.pathname}${parsed.search}`;
  }

  if (!relative.startsWith("/")) {
    return { ok: false, error: "destination must be a relative first-party path starting with /" };
  }
  if (relative.includes("#")) {
    return { ok: false, error: "hash fragments are not allowed in managed destinations" };
  }
  if (relative.includes("..")) {
    return { ok: false, error: "path traversal is forbidden" };
  }

  const qIdx = relative.indexOf("?");
  const pathname = qIdx === -1 ? relative : relative.slice(0, qIdx);
  const search = qIdx === -1 ? "" : relative.slice(qIdx + 1);

  if (!ALLOWED_PATH_PATTERNS.some((re) => re.test(pathname))) {
    return { ok: false, error: `destination path "${pathname}" is not in the first-party allowlist` };
  }

  if (search.length === 0) {
    return { ok: true, normalized: pathname };
  }

  const params = new URLSearchParams(search);
  const cleanParams = new URLSearchParams();
  for (const [k, v] of params.entries()) {
    const lk = k.toLowerCase();
    if (FORBIDDEN_QUERY_KEYS.has(lk)) {
      return { ok: false, error: `query parameter "${k}" is forbidden in public links` };
    }
    if (!ALLOWED_QUERY_KEYS.has(lk)) {
      return { ok: false, error: `query parameter "${k}" is not allowlisted` };
    }
    if (lk === "lang" && v !== "tg" && v !== "ru") {
      return { ok: false, error: "lang query parameter must be tg or ru" };
    }
    if (v.length > 64 || hasControlChar(v)) {
      return { ok: false, error: `query parameter "${k}" value is invalid` };
    }
    cleanParams.set(lk, v);
  }

  const qs = cleanParams.toString();
  return { ok: true, normalized: qs.length > 0 ? `${pathname}?${qs}` : pathname };
}

export interface NormalizedAttribution {
  readonly source: string | null;
  readonly medium: string | null;
  readonly campaignRef: string | null;
}

export function normalizeAttribution(input: {
  source?: string | null;
  medium?: string | null;
  campaignRef?: string | null;
}): { ok: true; value: NormalizedAttribution } | { ok: false; error: string } {
  const norm = (val: string | null | undefined, re: RegExp, label: string): string | null | { err: string } => {
    if (val === undefined || val === null || val.trim() === "") return null;
    const cleaned = val.trim().toLowerCase();
    if (!re.test(cleaned)) return { err: `${label} must match ${re.source}` };
    return cleaned;
  };
  const s = norm(input.source, TOKEN_RE, "source");
  if (typeof s === "object" && s !== null) return { ok: false, error: s.err };
  const m = norm(input.medium, TOKEN_RE, "medium");
  if (typeof m === "object" && m !== null) return { ok: false, error: m.err };
  const c = norm(input.campaignRef, CAMPAIGN_RE, "campaignRef");
  if (typeof c === "object" && c !== null) return { ok: false, error: c.err };
  return { ok: true, value: { source: s, medium: m, campaignRef: c } };
}

export const SAFE_PAUSED_DESTINATION = "/catalog";
