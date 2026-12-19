// Step 5.1. Typed API client for A02.3 verified owner intake.
import {
  errorEnvelopeSchema,
  evidenceRecordSchema,
  intakeDraftSchema,
  intakeSearchProductSchema,
  OPERATION_KEY_HEADER,
  type EvidenceKind,
  type EvidenceRecord,
  type IntakeDraft,
  type IntakeSearchProduct,
  type ResumeIntakeRequest,
  type SubmitIntakeRequest,
} from "@hsk-ai-shop/shared";
import { ApiError } from "../access/api";

export interface IntakeClient {
  searchProducts(query?: string): Promise<IntakeSearchProduct[]>;
  listDrafts(): Promise<IntakeDraft[]>;
  getDraft(jobId: string): Promise<IntakeDraft>;
  uploadPhoto(bytes: Uint8Array, contentType: string, kind: EvidenceKind, key: string): Promise<EvidenceRecord>;
  submit(body: SubmitIntakeRequest, key: string): Promise<IntakeDraft>;
  resume(jobId: string, body: ResumeIntakeRequest, key: string): Promise<IntakeDraft>;
  newKey(): string;
}

function randomKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return `in_${btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export function createIntakeClient(fetchImpl: typeof fetch = fetch): IntakeClient {
  async function request<T>(path: string, init: RequestInit, parse: (raw: unknown) => T): Promise<T> {
    const res = await fetchImpl(path, { credentials: "same-origin", ...init });
    const raw: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = errorEnvelopeSchema.safeParse(raw);
      throw new ApiError(err.success ? err.data.error.code : "network", res.status);
    }
    return parse(raw);
  }

  return {
    newKey: randomKey,

    searchProducts(query?: string) {
      const qs = query && query.trim().length > 0 ? `?q=${encodeURIComponent(query.trim())}` : "";
      return request(`/api/v1/owner/intake/search${qs}`, { method: "GET" }, (raw) => {
        const list = (raw as { products?: unknown }).products;
        if (!Array.isArray(list)) throw new ApiError("invalid_request", 200);
        return list.map((item) => intakeSearchProductSchema.parse(item));
      });
    },

    listDrafts() {
      return request("/api/v1/owner/intake", { method: "GET" }, (raw) => {
        const list = (raw as { drafts?: unknown }).drafts;
        if (!Array.isArray(list)) throw new ApiError("invalid_request", 200);
        return list.map((item) => intakeDraftSchema.parse(item));
      });
    },

    getDraft(jobId: string) {
      return request(`/api/v1/owner/intake/${encodeURIComponent(jobId)}`, { method: "GET" }, (raw) =>
        intakeDraftSchema.parse((raw as { draft?: unknown }).draft),
      );
    },

    uploadPhoto(bytes: Uint8Array, contentType: string, kind: EvidenceKind, key: string) {
      return request(
        `/api/v1/owner/evidence?kind=${encodeURIComponent(kind)}`,
        {
          method: "POST",
          headers: { "Content-Type": contentType, [OPERATION_KEY_HEADER]: key },
          body: bytes as BodyInit,
        },
        (raw) => evidenceRecordSchema.parse(raw),
      );
    },

    submit(body: SubmitIntakeRequest, key: string) {
      return request(
        "/api/v1/owner/intake",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
          body: JSON.stringify(body),
        },
        (raw) => intakeDraftSchema.parse((raw as { draft?: unknown }).draft),
      );
    },

    resume(jobId: string, body: ResumeIntakeRequest, key: string) {
      return request(
        `/api/v1/owner/intake/${encodeURIComponent(jobId)}/resume`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
          body: JSON.stringify(body),
        },
        (raw) => intakeDraftSchema.parse((raw as { draft?: unknown }).draft),
      );
    },
  };
}
