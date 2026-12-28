import { afterEach, expect, it, vi } from "vitest";
import { consumeRequestDraftResume, markRequestDraftResume, readRequestDraft, saveRequestDraft } from "../src/inquiry/request-draft-storage";
import { operationKeySchema } from "@hsk-ai-shop/shared";
import { sendCustomerRequest, sendCustomReferencePhoto } from "../src/inquiry/requests-api";

afterEach(() => vi.unstubAllGlobals());
const draft = { query: "Synthetic writing tablet", notes: "blue", quantity: 2, sourceUrl: "https://supplier.example/tablet", updatedAt: 1000 };

it("keeps only a time-limited content-less marker separate from the tab's draft", () => {
  const raw = new Map<string, string>();
  const storage = {
    getItem: (key: string) => raw.get(key) ?? null,
    setItem: (key: string, value: string) => { raw.set(key, value); },
    removeItem: (key: string) => { raw.delete(key); },
    get length() { return raw.size; },
    clear: () => { raw.clear(); },
    key: (index: number) => [...raw.keys()][index] ?? null,
  } satisfies Storage;
  saveRequestDraft(draft, null, storage);
  markRequestDraftResume(storage, 1000);
  expect(raw.get("hsk_shop_custom_resume_v1")).toBe("1801000");
  expect(consumeRequestDraftResume(storage, 1001)).toBe(true);
  expect(consumeRequestDraftResume(storage, 1001)).toBe(false);
  expect(readRequestDraft(storage)?.draft).toEqual(draft);
  markRequestDraftResume(storage, 1000);
  expect(consumeRequestDraftResume(storage, 1801001)).toBe(false);
});

it("sends only the authoritative single intent and validates a real acknowledgement", async () => {
  const result = { public_ref: "HSK-FIXTURE-C051", order_status: "inquiry_submitted", revision: 1, request_text: draft.query, request_quantity: 2 };
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(result), { status: 201 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ reference: "not a receipt" }), { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  expect(await sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer")).toEqual(result);
  const [path, opts] = fetcher.mock.calls[0] as [string, RequestInit];
  expect(path).toBe("/api/v1/customer/orders/custom-requests");
  expect(opts.credentials).toBe("same-origin");
  expect(opts.method).toBe("POST");
  expect(new Headers(opts.headers).get("Idempotency-Key")).toBe("explicit-fixture-intent");
  expect(new Headers(opts.headers).get("X-Shop-Expected-Customer")).toBe("fixture_customer");
  expect(JSON.parse(String(opts.body))).toEqual({
    intent_key: "explicit-fixture-intent", request_text: draft.query, request_quantity: 2,
    request_preferences: "blue", request_source_url: draft.sourceUrl,
  });
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer")).rejects.toThrow("receipt_unconfirmed");
  expect(fetcher).toHaveBeenCalledTimes(2); // Only two separate explicit calls.
});

it("never posts an inquiry if its expected owner is unavailable", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "")).rejects.toThrow("state_conflict");
  expect(fetcher).not.toHaveBeenCalled();
});

it("surfaces timeout for reconciliation without an implicit retry", async () => {
  const fetcher = vi.fn((_url: string, options: RequestInit) => new Promise<Response>((_resolve, reject) => {
    options.signal?.addEventListener("abort", () => reject(new Error("AbortError")));
  }));
  vi.stubGlobal("fetch", fetcher);
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer", 5)).rejects.toThrow("submission_timeout");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([{request_text:"Different fixture"},{request_quantity:3}])("does not confirm a well-shaped receipt for a different draft: %o",async (mismatch)=>{
  const receipt={ public_ref:"HSK-FIXTURE-C051",order_status:"inquiry_submitted",revision:1,request_text:draft.query,request_quantity:draft.quantity };
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json({...receipt,...mismatch},{status:201}))
    .mockResolvedValueOnce(Response.json(receipt,{status:200}));
  vi.stubGlobal("fetch",fetcher);
  await expect(sendCustomerRequest({...draft,query:` ${draft.query} `},"explicit-fixture-intent","fixture_customer")).rejects.toThrow("receipt_unconfirmed");
  expect(fetcher).toHaveBeenCalledTimes(1);
  await expect(sendCustomerRequest({...draft,query:` ${draft.query} `},"explicit-fixture-intent","fixture_customer")).resolves.toEqual(receipt);
  expect(fetcher.mock.calls[0]?.[1]?.body).toBe(fetcher.mock.calls[1]?.[1]?.body);
});

it.each([408,500,503])("treats HTTP %d after posting as unconfirmed, not as a definite refusal", async (status)=>{
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json({error:{code:"temporarily_unavailable"}},{status}));
  vi.stubGlobal("fetch",fetcher);
  await expect(sendCustomerRequest(draft,"explicit-fixture-intent","fixture_customer")).rejects.toThrow("receipt_unconfirmed");
  expect(fetcher).toHaveBeenCalledTimes(1);
});


it("leaves an interrupted send or unreadable success unconfirmed without posting again", async () => {
  const fetcher = vi.fn()
    .mockRejectedValueOnce(new TypeError("Connection closed before the result arrived"))
    .mockResolvedValueOnce(new Response('{"public_ref":', { status: 201 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer")).rejects.toThrow("receipt_unconfirmed");
  expect(fetcher).toHaveBeenCalledTimes(1);
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer")).rejects.toThrow("receipt_unconfirmed");
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("preserves real domain denials instead of reporting them as an unconfirmed receipt", async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ error_code: "reachability_required" }, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ error: { code: "operation_key_reused" } }, { status: 409 }))
    .mockResolvedValueOnce(new Response("Forbidden", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer")).rejects.toThrow("reachability_required");
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer")).rejects.toThrow("operation_key_reused");
  await expect(sendCustomerRequest(draft, "explicit-fixture-intent", "fixture_customer")).rejects.toThrow("request_unavailable");
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("sends a reference photo under a key the server accepts", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    id: `ev_${"a".repeat(22)}`, kind: "custom_reference_photo", content_type: "image/jpeg", byte_size: 3, sha256: "b".repeat(64), created_at: "2026-12-28T08:00:00.000Z",
  }, { status: 201 }));
  vi.stubGlobal("fetch", request);
  const file = new File([new Uint8Array([1, 2, 3])], "photo.jpg", { type: "image/jpeg" });
  await sendCustomReferencePhoto(file, crypto.randomUUID(), crypto.randomUUID(), "buyer-1");
  const headers = new Headers(request.mock.calls[0]?.[1]?.headers);
  expect(operationKeySchema.safeParse(headers.get("Idempotency-Key")).success).toBe(true);
  vi.unstubAllGlobals();
});
