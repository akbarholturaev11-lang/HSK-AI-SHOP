import { z } from "zod";
// Step 4.6. Owner catalog API client for A02.1 product list and A02.2 offer
// editor. Talks to /api/v1/owner/products and /api/v1/owner/offers using the
// same session cookie + Idempotency-Key contract as access/api.ts.
import {
  adminOfferSchema,
  adminProductDetailSchema,
  adminProductSummarySchema,
  errorEnvelopeSchema,
  OPERATION_KEY_HEADER,
  ownerCreateProductDraftResponseSchema,
  ownerResolveVariantResponseSchema,
  publicationBlockerSchema,
  type PublicationBlocker,
  type OwnerResolveVariantRequest,
  type OwnerResolveVariantResponse,
  type OwnerCreateProductDraftRequest,
  type OwnerEditProductTextRequest,
  type AdminOffer,
  type AdminProductDetail,
  type AdminProductSummary,
  type CatalogChannel,
  type EditOfferRequest,
} from "@hsk-ai-shop/shared";
import { withCustomerReadDeadline } from "../../account/customerRead";
import { ApiError, newOperationKey, OWNER_SESSION_INVALID_EVENT, type FailureCode } from "../access/api";

export type ReviewedPublicationProduct = Pick<AdminProductDetail, "id" | "slug" | "revision" | "status">;

export function websitePublishedProductRevision(product: ReviewedPublicationProduct): number {
  return product.status === "PUBLISHED" ? product.revision : product.revision + 1;
}

export interface ProductsClient {
  listProducts(): Promise<AdminProductSummary[]>;
  getProduct(id: string, signal?: AbortSignal): Promise<AdminProductDetail>;
  resolveVariant(productId: string, body: OwnerResolveVariantRequest, key: string): Promise<OwnerResolveVariantResponse>;
  createDraft(body: OwnerCreateProductDraftRequest, key: string): Promise<string>;
  editText(id: string, body: OwnerEditProductTextRequest, key: string): Promise<void>;
  createOffer(skuId: string, channel: CatalogChannel, key?: string): Promise<string>;
  editOffer(offerId: string, body: EditOfferRequest, key?: string): Promise<AdminOffer>;
  publishLaklak(offerId: string, revision: number, key: string,
    product: ReviewedPublicationProduct, skuRevision: number, signal?: AbortSignal): Promise<void>;
  checkPublication(offer: AdminOffer, productRevision: number, skuRevision: number): Promise<{ eligible: boolean; blockers: PublicationBlocker[] }>;
  newKey(): string;
}

export interface ProductsClientDeps {
  fetch?: typeof fetch;
  newKey?: () => string;
}

async function readErrorCode(res: Response): Promise<FailureCode> {
  try {
    const parsed = errorEnvelopeSchema.safeParse(await res.json());
    if (parsed.success) return parsed.data.error.code;
  } catch {
    // Non-JSON error response.
  }
  return res.status === 401 ? "unauthorized" : res.status === 403 ? "forbidden" : "bad_response";
}

export function createProductsClient(deps: ProductsClientDeps = {}): ProductsClient {
  const doFetch = deps.fetch ?? fetch;
  const nextKey = deps.newKey ?? newOperationKey;

  async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(path, { credentials: "same-origin", ...init });
    } catch {
      throw new ApiError("network", 0);
    }
    if (!res.ok) throw new ApiError(await readErrorCode(res), res.status);
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError("bad_response", res.status);
    }
  }

  return {
    async listProducts() {
      const data = await req<{ products: unknown[] }>("/api/v1/owner/products");
      const parsed = data.products.map((p) => adminProductSummarySchema.safeParse(p));
      if (parsed.some((r) => !r.success)) throw new ApiError("bad_response", 200);
      return parsed.map((r) => r.data as AdminProductSummary);
    },
    async getProduct(id, signal = new AbortController().signal) {
      try {
        return await withCustomerReadDeadline(signal, async (boundedSignal) => {
          const data = await req<{ product: unknown }>(`/api/v1/owner/products/${encodeURIComponent(id)}`,
            { cache: "no-store", signal: boundedSignal });
          const parsed = adminProductDetailSchema.safeParse(data?.product);
          if (!parsed.success || parsed.data.id !== id) throw new ApiError("bad_response", 200);
          return parsed.data;
        }, 12_000);
      } catch (error) {
        if (!signal.aborted && error instanceof ApiError && error.status === 401 && typeof window !== "undefined") {
          window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        }
        throw error;
      }
    },
    async createDraft(body, key) {
      const request = new AbortController();
      const timeout = setTimeout(() => request.abort(), 20_000);
      try {
        const data = await req<unknown>("/api/v1/owner/products", {
          method: "POST", signal: request.signal,
          headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
          body: JSON.stringify(body),
        });
        const parsed = ownerCreateProductDraftResponseSchema.safeParse(data);
        if (!parsed.success) throw new ApiError("bad_response", 200);
        return parsed.data.product_id;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401 && typeof window !== "undefined") {
          window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        }
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    },
    async editText(id, body, key) {
      try {
        const data = await req<{ product_id?: unknown; revision?: unknown }>(`/api/v1/owner/products/${encodeURIComponent(id)}`, {
          method: "POST", signal: AbortSignal.timeout(20_000),
          headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
          body: JSON.stringify(body),
        });
        if (data?.product_id !== id || data.revision !== body.expected_revision + 1) throw new ApiError("bad_response", 200);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401 && typeof window !== "undefined") {
          window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        }
        throw error;
      }
    },
    async resolveVariant(productId, body, key) {
      const request = new AbortController();
      const timeout = setTimeout(() => request.abort(), 20_000);
      try {
        const data = await req<unknown>(`/api/v1/owner/products/${encodeURIComponent(productId)}/variants`, {
          method: "POST", signal: request.signal,
          headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
          body: JSON.stringify(body),
        });
        const parsed = ownerResolveVariantResponseSchema.safeParse(data);
        if (!parsed.success) throw new ApiError("bad_response", 200);
        return parsed.data;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401 && typeof window !== "undefined") {
          window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        }
        throw error;
      } finally { clearTimeout(timeout); }
    },
    async createOffer(skuId, channel, key = nextKey()) {
      const data = await req<{ offer_id: string }>("/api/v1/owner/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
        body: JSON.stringify({ sku_id: skuId, channel }),
      });
      if (typeof data.offer_id !== "string") throw new ApiError("bad_response", 200);
      return data.offer_id;
    },
    async editOffer(offerId, body, key = nextKey()) {
      const data = await req<{ offer: unknown }>(`/api/v1/owner/offers/${encodeURIComponent(offerId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
        body: JSON.stringify(body),
      });
      const parsed = adminOfferSchema.safeParse(data.offer);
      if (!parsed.success) throw new ApiError("bad_response", 200);
      return parsed.data;
    },
    async checkPublication(offer, productRevision, skuRevision) {
      const data = await req<unknown>(`/api/v1/owner/offers/${encodeURIComponent(offer.id)}/publish`, {
        method: "POST", headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: nextKey() },
        body: JSON.stringify({ expected_revision: offer.revision, expected_product_revision: productRevision,
          expected_sku_revision: skuRevision, dry_run: true, dispatch_social: false }),
      });
      const checked = z.object({ evaluation: z.object({
        offerId: z.literal(offer.id), skuId: z.literal(offer.sku_id), channel: z.literal(offer.channel),
        eligible: z.boolean(), blockers: z.array(publicationBlockerSchema),
      }) }).safeParse(data);
      if (!checked.success || checked.data.evaluation.eligible !== (checked.data.evaluation.blockers.length === 0)) {
        throw new ApiError("bad_response", 200);
      }
      return checked.data.evaluation;
    },
    async publishLaklak(offerId, revision, key, product, skuRevision, signal = new AbortController().signal) {
      try {
        await withCustomerReadDeadline(signal, async (boundedSignal) => {
          const data = await req<unknown>(`/api/v1/owner/offers/${encodeURIComponent(offerId)}/publish`, {
            method: "POST", cache: "no-store", signal: boundedSignal,
            headers: { "Content-Type": "application/json", [OPERATION_KEY_HEADER]: key },
            body: JSON.stringify({ expected_revision: revision, expected_product_revision: product.revision,
              expected_sku_revision: skuRevision, dispatch_social: false }),
          });
          const receipt = z.object({ receipt: z.object({
            offer_id: z.literal(offerId), product_id: z.literal(product.id), channel: z.literal("laklak"),
            canonical_url: z.literal(`/p/${product.slug}`), offer_revision: z.literal(revision + 1),
            product_revision: z.literal(websitePublishedProductRevision(product)), website_published: z.literal(true),
            policy_revision: z.number().int().positive(), contribution_margin_bps: z.number().int().nullable(),
            social_status: z.literal("not_dispatched"), social_job_id: z.null(),
          }) }).safeParse(data);
          if (!receipt.success) throw new ApiError("bad_response", 200);
        }, 16_000);
      } catch (error) {
        if (!signal.aborted && error instanceof ApiError && error.status === 401 && typeof window !== "undefined") {
          window.dispatchEvent(new Event(OWNER_SESSION_INVALID_EVENT));
        }
        throw error;
      }
    },
    newKey: nextKey,
  };
}
