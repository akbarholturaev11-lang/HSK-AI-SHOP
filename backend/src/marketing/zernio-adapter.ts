// Panel plan, task 4.3: Concrete Zernio REST V2 publishing adapter.
//
// Pinned strictly to https://api.zernio.com/v2/posts (no configurable host),
// passes the Shop delivery operation_key as Idempotency-Key, and maps
// uncertain outcomes (5xx, timeouts, network errors, unusable 2xx) to
// `unknown` so outbox/dispatch.ts never blind-retries a possibly-posted item.
import type { ZernioSettings } from "../env";
import type {
  ZernioLookupResult,
  ZernioPublishAdapter,
  ZernioPublishRequest,
  ZernioPublishResult,
} from "./publish";

export const ZERNIO_POSTS_ENDPOINT = "https://api.zernio.com/v2/posts";
export const ZERNIO_TIMEZONE = "Asia/Dushanbe";

const MEDIA_ID_RE = /^med_[A-Za-z0-9_-]{5,60}$/;
const POST_ID_RE = /^[A-Za-z0-9_.:-]{1,100}$/;

interface ParsedZernioPost {
  readonly id: string | null;
  readonly status: string | null;
  readonly platformPostId: string | null;
  readonly platformPostUrl: string | undefined;
}

function asObject(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function validId(value: unknown): string | null {
  return typeof value === "string" && POST_ID_RE.test(value) ? value : null;
}

function validHttpsUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > 256) return undefined;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function extractZernioPost(data: unknown, channel: "instagram" | "telegram"): ParsedZernioPost {
  const root = asObject(data);
  const post = asObject(root?.post) ?? root;
  const id = validId(post?.id) ?? validId(post?._id);
  const status = typeof post?.status === "string" ? post.status.toLowerCase() : null;

  let platformPostId: string | null = null;
  let platformPostUrl: string | undefined;
  if (Array.isArray(post?.platforms)) {
    const entry = post.platforms
      .map(asObject)
      .find((item) => item !== null && item.platform === channel);
    if (entry) {
      platformPostId = validId(entry.platformPostId);
      platformPostUrl = validHttpsUrl(entry.platformPostUrl);
    }
  }
  return { id, status, platformPostId, platformPostUrl };
}

export function createZernioPublishAdapter(
  settings: ZernioSettings,
  origin: string,
  transport: typeof fetch = fetch,
  nowProvider: () => Date = () => new Date(),
): ZernioPublishAdapter {
  const cleanOrigin = origin.replace(/\/+$/, "");

  return {
    isLiveNetwork: true,

    async publish(req: ZernioPublishRequest, signal: AbortSignal): Promise<ZernioPublishResult> {
      const headline = req.headline.trim();
      const bodyCopy = req.bodyCopy.trim();
      const content = headline.length > 0 ? `${headline}\n\n${bodyCopy}` : bodyCopy;
      const mediaItems = req.mediaRefs
        .filter((id) => MEDIA_ID_RE.test(id))
        .map((id) => ({ type: "image" as const, url: `${cleanOrigin}/api/v1/catalog/media/${id}.webp` }));

      const scheduledMs = req.scheduledFor !== null ? Date.parse(req.scheduledFor) : Number.NaN;
      const scheduleLater = Number.isFinite(scheduledMs) && scheduledMs > nowProvider().getTime();

      const payload: Record<string, unknown> = {
        content,
        ...(mediaItems.length > 0 ? { mediaItems } : {}),
        platforms: [{ platform: req.channel, accountId: req.externalAccountRef }],
        ...(scheduleLater
          ? { scheduledFor: req.scheduledFor, timezone: ZERNIO_TIMEZONE }
          : { publishNow: true }),
      };

      let response: Response;
      try {
        response = await transport(ZERNIO_POSTS_ENDPOINT, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${settings.apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
            "Idempotency-Key": req.operationKey,
          },
          body: JSON.stringify(payload),
          signal,
        });
      } catch {
        return { status: "unknown", code: "network_error" };
      }

      let data: unknown;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      const parsed = extractZernioPost(data, req.channel);

      if (response.status === 200 || response.status === 201 || response.status === 202) {
        if (parsed.status === "failed" || parsed.status === "cancelled") {
          return { status: "rejected", code: "zernio_failed" };
        }
        if (parsed.id !== null) {
          return {
            status: "confirmed",
            receiptRef: `zernio:${parsed.id}`,
            externalPostId: parsed.platformPostId ?? parsed.id,
            ...(parsed.platformPostUrl ? { externalPostUrl: parsed.platformPostUrl } : {}),
          };
        }
        return { status: "unknown", code: "bad_response" };
      }

      if (response.status === 429) {
        return { status: "retryable", code: "rate_limited" };
      }

      if (response.status === 409) {
        if (parsed.id !== null) {
          return {
            status: "confirmed",
            receiptRef: `zernio:${parsed.id}`,
            externalPostId: parsed.platformPostId ?? parsed.id,
            ...(parsed.platformPostUrl ? { externalPostUrl: parsed.platformPostUrl } : {}),
          };
        }
        return { status: "unknown", code: "duplicate_conflict" };
      }

      if (response.status >= 400 && response.status < 500) {
        return { status: "rejected", code: `http_${response.status}` };
      }

      return { status: "unknown", code: `http_${response.status}` };
    },

    async lookupByOperationKey(): Promise<ZernioLookupResult> {
      // Zernio's GET /v2/posts endpoint does not index by Idempotency-Key.
      // Return unknown so outbox/dispatch.ts never resends blindly; the owner
      // settles uncertain posts via continuePublicationByOwner.
      return { status: "unknown" };
    },
  };
}
