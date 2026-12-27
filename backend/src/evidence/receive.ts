// How evidence bytes reach the Shop: a request body, or a file the owner put
// into a ChatGPT conversation. Both are capped while reading and still have to
// pass inspectEvidence (sniff.ts).
import type { ErrorCode, EvidenceKind, EvidenceRecord } from "@hsk-ai-shop/shared";
import { digestToken } from "../auth/credentials";
import { authorize, type Principal } from "../auth/policy";
import { detectType, inspectEvidence, MAX_EVIDENCE_BYTES } from "./sniff";
import { uploadEvidence } from "./store";

const FETCH_TIMEOUT_MS = 20_000;
// OpenAI's own domain for conversation files. The address comes from the
// caller, so nothing else is ever fetched and redirects are not followed.
const CHATGPT_FILES = ".oaiusercontent.com";

// Stops as soon as the limit is passed, so an oversized upload is never held
// in memory whole.
export async function readCapped(from: Request | Response, max: number): Promise<Uint8Array | "too_large"> {
  const declared = Number(from.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(declared) && declared > max) return "too_large";
  if (from.body === null) return new Uint8Array();
  const reader = (from.body as ReadableStream<Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return "too_large";
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export function isChatGptFile(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  return url.protocol === "https:" && url.port === "" && url.username === "" && url.password === "" && url.hostname.endsWith(CHATGPT_FILES);
}

async function fetchChatGptFile(address: string, max: number): Promise<Uint8Array | "too_large" | "unavailable"> {
  if (!isChatGptFile(address)) return "unavailable";
  try {
    const res = await fetch(address, { redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (res.status !== 200) {
      await res.body?.cancel();
      return "unavailable";
    }
    return await readCapped(res, max);
  } catch {
    return "unavailable";
  }
}

// A repeat with the same conversation file answers the first result, while
// its address still works.
export async function uploadChatGptFile(db: D1Database, media: R2Bucket, p: Principal, kind: EvidenceKind, file: { download_url: string; file_id: string }):
Promise<{ ok: true; record: EvidenceRecord } | { ok: false; code: ErrorCode; fields?: string[]; reason?: string }> {
  const operationKey = "chatgpt-" + await digestToken(JSON.stringify([p.ref, kind, file.file_id]));
  const decision = authorize(p, { action: "evidence.upload", resource: { type: "evidence" }, operationKey });
  if (!decision.allow) return { ok: false, code: decision.code };
  const bytes = await fetchChatGptFile(file.download_url, MAX_EVIDENCE_BYTES);
  if (bytes === "too_large") return { ok: false, code: "payload_too_large" };
  if (bytes === "unavailable") return { ok: false, code: "invalid_request", fields: ["file"], reason: "file_unavailable" };
  const checked = inspectEvidence(bytes, detectType(bytes) ?? "");
  if (!checked.ok) return { ok: false, code: "unsupported_media_type" };
  const result = await uploadEvidence(db, media, p, { kind, type: checked.type, bytes: checked.bytes, operationKey });
  switch (result.outcome) {
    case "applied":
    case "replayed":
      return { ok: true, record: result.record };
    case "key_reused":
      return { ok: false, code: "operation_key_reused" };
    case "revoked":
      return { ok: false, code: "unauthorized" };
    case "paused":
      return { ok: false, code: "paused" };
    case "reference_unavailable":
      return { ok: false, code: "state_conflict" };
  }
}
