// First-party same-tab acquisition slug memory (zero cookies, zero PII).
// Captures an allowlisted active /q/:slug link when resolved in the Shop and
// forwards it optionally on authenticated order creation for server verification.
const STORAGE_KEY = "hsk_shop_acq_link_v1";
const SLUG_RE = /^[a-z0-9-]{3,48}$/;
const MAX_AGE_MS = 7 * 86_400_000;

interface StoredAcquisition {
  slug: string;
  at: number;
}

export function rememberAcquisitionSlug(slug: string, now = Date.now()): void {
  const clean = slug.trim().toLowerCase();
  if (!SLUG_RE.test(clean) || typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ slug: clean, at: now } satisfies StoredAcquisition));
  } catch {
    // Storage may be unavailable in restricted WebViews.
  }
}

export function readAcquisitionSlug(now = Date.now()): string | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAcquisition>;
    if (
      typeof parsed.slug !== "string" ||
      !SLUG_RE.test(parsed.slug) ||
      typeof parsed.at !== "number" ||
      !Number.isFinite(parsed.at) ||
      now - parsed.at > MAX_AGE_MS ||
      parsed.at > now + 60_000
    ) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed.slug;
  } catch {
    return null;
  }
}

export function clearAcquisitionSlug(): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore restricted storage errors.
  }
}
