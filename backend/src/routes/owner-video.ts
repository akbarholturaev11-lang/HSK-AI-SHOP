// PLAN S12.04g. Owner routes for the product video. Reached only through the
// owner group guard in index.ts; writes come only from the Shop's own admin.
import { Hono } from "hono";
import {
  CONTENT_DIGEST_HEADER,
  OPERATION_KEY_HEADER,
  operationKeySchema,
  retireProductVideoRequestSchema,
  reviewProductVideoRequestSchema,
} from "@hsk-ai-shop/shared";
import { fail, jsonBody, type AppContext, type AppEnv } from "../http";
import { MAX_VIDEO_BYTES } from "../media/mp4";
import {
  ownerVideoFile, readProductVideo, retireProductVideo, reviewProductVideo, uploadProductVideo, VIDEO_TYPE, videoResponse,
  type VideoWriteResult,
} from "../media/video";
import { mediaError } from "./errors";

export const ownerVideo = new Hono<AppEnv>();

const operationKey = (c: AppContext) => operationKeySchema.safeParse(c.req.header(OPERATION_KEY_HEADER));

// Content-Digest: sha-256=:<base64>: as lowercase hex.
function digestHex(header: string | undefined): string | null {
  const match = /^sha-256=:([A-Za-z0-9+/]{43}=):$/.exec(header ?? "");
  if (match?.[1] === undefined) return null;
  return [...atob(match[1])].map((ch) => ch.charCodeAt(0).toString(16).padStart(2, "0")).join("");
}

function answer(c: AppContext, r: VideoWriteResult) {
  return r.outcome === "applied" || r.outcome === "replayed" ? c.json({ video: r.video }, 200) : mediaError(c, r.outcome);
}

ownerVideo.get("/products/:id/video", async (c) => {
  const r = await readProductVideo(c.env.SHOP_DB, c.get("principal"), c.req.param("id"));
  return r.outcome === "ok" ? c.json(r.state, 200) : mediaError(c, r.outcome);
});

// The body goes to storage as it arrives, so it needs a length up front.
ownerVideo.post("/products/:id/video", async (c) => {
  const principal = c.get("principal");
  if (principal.via === "bridge") return fail(c, "forbidden");
  const key = operationKey(c);
  const sha256 = digestHex(c.req.header(CONTENT_DIGEST_HEADER));
  const length = c.req.header("Content-Length") ?? "";
  if (!key.success || sha256 === null || !/^[1-9]\d{0,11}$/.test(length)) return fail(c, "invalid_request");
  if (Number(length) > MAX_VIDEO_BYTES) return fail(c, "payload_too_large");
  const declared = (c.req.header("Content-Type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (declared !== VIDEO_TYPE) return fail(c, "unsupported_media_type");
  const body = c.req.raw.body;
  if (body === null) return fail(c, "invalid_request");
  const r = await uploadProductVideo(c.env.SHOP_DB, c.env.SHOP_MEDIA, principal, {
    key: key.data, productId: c.req.param("id"), byteSize: Number(length), sha256, body,
  });
  if (r.outcome === "applied") return c.json({ video: r.video }, 201);
  if (r.outcome === "replayed") return c.json({ video: r.video }, 200);
  // A readable answer, not an error: the owner fixes the file and tries again.
  if (r.outcome === "rejected") return c.json({ rejected: r.reason }, 200);
  return mediaError(c, r.outcome);
});

ownerVideo.post("/videos/:id/review", async (c) => {
  const principal = c.get("principal");
  if (principal.via === "bridge") return fail(c, "forbidden");
  const key = operationKey(c);
  const body = reviewProductVideoRequestSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  return answer(c, await reviewProductVideo(c.env.SHOP_DB, principal, {
    key: key.data, videoId: c.req.param("id"), expectedRevision: body.data.expected_revision,
    expectedProductRevision: body.data.expected_product_revision, rightsState: body.data.rights_state,
    languages: body.data.languages, learningTags: body.data.learning_tags,
  }));
});

ownerVideo.post("/videos/:id/retire", async (c) => {
  const principal = c.get("principal");
  if (principal.via === "bridge") return fail(c, "forbidden");
  const key = operationKey(c);
  const body = retireProductVideoRequestSchema.safeParse(await jsonBody(c));
  if (!key.success || !body.success) return fail(c, "invalid_request");
  return answer(c, await retireProductVideo(c.env.SHOP_DB, principal, {
    key: key.data, videoId: c.req.param("id"), expectedRevision: body.data.expected_revision,
  }));
});

// The owner watches any current video, approved or not.
ownerVideo.get("/videos/:id/file", async (c) => {
  const file = await ownerVideoFile(c.env.SHOP_DB, c.get("principal"), c.req.param("id"));
  const response = file === null ? null : await videoResponse(c.env.SHOP_MEDIA, file, c.req.raw, {
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  return response ?? fail(c, "not_found");
});
