// Step 3.2. Browser client for operator sign-in, enrollment, pause and
// step-up. Same-origin only: the session is an HttpOnly cookie the page never
// reads, and the server rejects writes from any other origin.
import {
  catalogAgentCredentialSchema,
  type CatalogAgentCredential,
  type CatalogAgentGrant,
  errorEnvelopeSchema,
  adminOverviewSchema,
  type AdminOverview,
  OPERATION_KEY_HEADER,
  ownerMeSchema,
  pauseStateSchema,
  type ErrorCode,
  type OwnerMe,
  type PauseScope,
  type PauseState,
} from "@hsk-ai-shop/shared";
import { z } from "zod";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser";

export const STEP_UP_HEADER = "X-Step-Up-Receipt";

export type FailureCode = ErrorCode | "network" | "bad_response" | "ceremony_cancelled";

export class ApiError extends Error {
  constructor(
    readonly code: FailureCode,
    readonly status: number,
  ) {
    super(code);
    this.name = "ApiError";
  }
}

// The passkey prompts, injected so tests can run without a browser.
export interface Ceremonies {
  authenticate(options: PublicKeyCredentialRequestOptionsJSON): Promise<AuthenticationResponseJSON>;
  register(options: PublicKeyCredentialCreationOptionsJSON): Promise<RegistrationResponseJSON>;
}

export interface ClientDeps {
  fetch: typeof fetch;
  ceremonies: Ceremonies;
  newKey: () => string;
}

const optionsEnvelope = z.object({ public_key: z.record(z.string(), z.unknown()) }).strict();
const pausesEnvelope = z.object({ pauses: z.array(pauseStateSchema) }).strict();
const receiptSchema = z.object({ receipt_id: z.string(), expires_at: z.string() }).strict();

// Operation keys: 24 random bytes (32 base64url chars), fits operationKeySchema.
export function newOperationKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function createClient(deps: ClientDeps) {
  let pendingReceiving: { signature: string; key: string; receipt: string } | undefined;
  let pendingReceivingChange: { signature: string; key: string; receipt?: string } | undefined;
  let pendingFinance: { signature: string; key: string; receipt: string } | undefined;
  let pendingRefundCheck: {signature:string;key:string;receipt:string}|undefined;
  let pendingBankCheck: { signature: string; key: string; receipt:string } | undefined;
  let pendingPurchase: { signature: string; key: string; receipt?: string } | undefined;
  let pendingCheckoutTerms: { signature: string; key: string; receipt: string } | undefined;
  let pendingPayback: { signature: string; key: string; receipt: string } | undefined;
  async function call<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal },
    schema: z.ZodType<T>,
  ): Promise<T> {
    let res: Response;
    try {
      res = await deps.fetch(`/api/v1${path}`, {
        method: init.method,
        credentials: "same-origin",
        ...(init.signal ? { signal: init.signal, cache: "no-store" } : {}),
        headers: {
          Accept: "application/json",
          ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
          ...init.headers,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    } catch {
      throw new ApiError("network", 0);
    }
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new ApiError("bad_response", res.status);
    }
    if (!res.ok) {
      const err = errorEnvelopeSchema.safeParse(json);
      throw new ApiError(err.success ? err.data.error.code : "bad_response", res.status);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ApiError("bad_response", res.status);
    return parsed.data;
  }

  async function ceremony<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch {
      throw new ApiError("ceremony_cancelled", 0);
    }
  }

  return {
    newKey: deps.newKey,

    overview(signal: AbortSignal): Promise<AdminOverview> {
      return call("/owner/overview", { method: "GET", signal }, adminOverviewSchema);
    },

    me(): Promise<OwnerMe> {
      return call("/owner/me", { method: "GET" }, ownerMeSchema);
    },

    async pauses(): Promise<PauseState[]> {
      return (await call("/owner/pauses", { method: "GET" }, pausesEnvelope)).pauses;
    },

    async signIn(): Promise<void> {
      const { public_key } = await call("/operator-auth/login/options", { method: "POST", body: {} }, optionsEnvelope);
      const response = await ceremony(() =>
        deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON),
      );
      await call("/operator-auth/login/verify", { method: "POST", body: { response } }, z.object({ expires_at: z.string() }));
    },

    async enroll(grant: string): Promise<void> {
      const { public_key } = await call("/operator-auth/enroll/options", { method: "POST", body: { grant } }, optionsEnvelope);
      const response = await ceremony(() =>
        deps.ceremonies.register(public_key as unknown as PublicKeyCredentialCreationOptionsJSON),
      );
      await call("/operator-auth/enroll/verify", { method: "POST", body: { grant, response } }, z.object({ enrolled: z.literal(true) }));
    },

    async signOut(): Promise<void> {
      pendingReceiving = undefined;
      pendingReceivingChange = undefined;
      pendingFinance = undefined;
      pendingBankCheck = undefined;
      pendingRefundCheck = undefined;
      pendingPurchase = undefined;
      pendingCheckoutTerms = undefined;
      pendingPayback = undefined;
      await call("/operator-auth/logout", { method: "POST" }, z.object({ signed_out: z.literal(true) }));
    },

    async catalogAgents(signal?: AbortSignal): Promise<CatalogAgentCredential[]> {
      return (await call("/owner/agent-access/catalog", { method: "GET", ...(signal ? { signal } : {}) },
        z.object({ credentials: z.array(catalogAgentCredentialSchema) }))).credentials;
    },

    async grantCatalogAgent(body: CatalogAgentGrant): Promise<CatalogAgentCredential> {
      const key = deps.newKey();
      const { public_key } = await call("/owner/step-up/options", {
        method: "POST", body: {
          action: "credential.grant_catalog", resource_id: body.name,
          body: { purpose: "guarded_create", operation_key: key, body },
        },
      }, optionsEnvelope);
      const response = await ceremony(() =>
        deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON));
      const receipt = await call("/owner/step-up/verify", { method: "POST", body: { response } }, receiptSchema);
      const init = { method: "POST" as const, body, headers: {
        [OPERATION_KEY_HEADER]: key, [STEP_UP_HEADER]: receipt.receipt_id,
      } };
      try {
        return await call("/owner/agent-access/catalog", init, catalogAgentCredentialSchema);
      } catch (error) {
        // Recover a dropped acknowledgement with the same approved operation.
        if (!(error instanceof ApiError) || (error.code !== "network" && error.code !== "bad_response")) throw error;
        return call("/owner/agent-access/catalog", init, catalogAgentCredentialSchema);
      }
    },

    async saveReceivingDraft(body: { bank_name: string; recipient_name: string; account_or_card: string }): Promise<void> {
      const bytes = new TextEncoder().encode(JSON.stringify(body));
      const signature = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (value) => value.toString(16).padStart(2, "0")).join("");
      if (!pendingReceiving || pendingReceiving.signature !== signature) {
        pendingReceiving = undefined;
        const key = deps.newKey();
        const { public_key } = await call("/owner/step-up/options", { method: "POST", body: {
          action: "receiving.prepare_draft", resource_id: "shop-receiving-draft",
          body: { purpose: "guarded_create", operation_key: key, body },
        } }, optionsEnvelope);
        const challenge = await ceremony(() =>
          deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON));
        const receipt = await call("/owner/step-up/verify", { method: "POST", body: { response: challenge } }, receiptSchema);
        pendingReceiving = { signature, key, receipt: receipt.receipt_id };
      }
      const init = { method: "POST" as const, body,
        headers: { [OPERATION_KEY_HEADER]: pendingReceiving.key, [STEP_UP_HEADER]: pendingReceiving.receipt } };
      const saved = z.object({ version: z.literal(1), inactive: z.literal(true) }).strict();
      try {
        await call("/owner/receiving-methods/drafts", init, saved);
        pendingReceiving = undefined;
      } catch (error) {
        if (error instanceof ApiError && !["network", "bad_response"].includes(error.code) && error.status < 500) pendingReceiving = undefined;
        throw error;
      }
    },

    async saveFinanceSettings(body: { expected_version: number; budget_tjs_minor: number | null;
      protected_reserve_tjs_minor: number | null; min_margin_bps: number; target_margin_bps: number }): Promise<void> {
      const signature = JSON.stringify(body);
      if (!pendingFinance || pendingFinance.signature !== signature) {
        pendingFinance = undefined;
        const key = deps.newKey();
        const { public_key } = await call("/owner/step-up/options", { method: "POST", body: {
          action: "finance.settings_update", resource_id: "shop-finance-settings",
          body: { purpose: "guarded_create", operation_key: key, body },
        } }, optionsEnvelope);
        const response = await ceremony(() =>
          deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON));
        const receipt = await call("/owner/step-up/verify", { method: "POST", body: { response } }, receiptSchema);
        pendingFinance = { signature, key, receipt: receipt.receipt_id };
      }
      try {
        await call("/owner/finance/settings", { method: "POST", body,
          headers: { [OPERATION_KEY_HEADER]: pendingFinance.key, [STEP_UP_HEADER]: pendingFinance.receipt } },
        z.object({ version: z.literal(body.expected_version + 1) }).strict());
        pendingFinance = undefined;
      } catch (error) {
        // Keep the approved operation only when its outcome is unknown.
        if (error instanceof ApiError && !["network", "bad_response"].includes(error.code) && error.status < 500) pendingFinance = undefined;
        throw error;
      }
    },

    async changeReceivingMethod(id: string, body: { state: "inactive"; expected_revision: number } |
      { state: "active"; expected_revision: number; policy_version: number; bank_authorization_ref: string;
        authorization_valid_until: string; checked_exact_bank_and_account: true; approved_for_commercial_receipts: true }): Promise<void> {
      const signature = JSON.stringify([id, body]);
      if (!pendingReceivingChange || pendingReceivingChange.signature !== signature) {
        const key = deps.newKey();
        let approval: string | undefined;
        if (body.state === "active") {
          const { public_key } = await call("/owner/step-up/options", { method: "POST", body: {
            action: "receiving.activate_method", resource_id: id, body,
          } }, optionsEnvelope);
          const response = await ceremony(() => deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON));
          approval = (await call("/owner/step-up/verify", { method: "POST", body: { response } }, receiptSchema)).receipt_id;
        }
        pendingReceivingChange = { signature, key, ...(approval ? { receipt: approval } : {}) };
      }
      const headers: Record<string, string> = { [OPERATION_KEY_HEADER]: pendingReceivingChange.key };
      if (pendingReceivingChange.receipt) headers[STEP_UP_HEADER] = pendingReceivingChange.receipt;
      try {
        await call(`/owner/receiving-methods/${encodeURIComponent(id)}/state`, { method: "POST", body, headers },
          z.object({ version: z.number().int().positive(), revision: z.literal(body.expected_revision + 1), active: z.literal(body.state === "active") }).strict());
        pendingReceivingChange = undefined;
      } catch (error) {
        if (error instanceof ApiError && !["network", "bad_response"].includes(error.code) && error.status < 500) pendingReceivingChange = undefined;
        throw error;
      }
    },

    async verifyActualShopBankReceipt(orderRef: string, instruction: string, body: {
      expected_revision:number; statement_evidence:string; bank_reference:string; amount_minor:number; received_at:string;
      receiving_version:number;account_suffix:string;actual_bank_entry_verified:true;
    }) {
      const signature = JSON.stringify([orderRef,instruction,body]);
      if (!pendingBankCheck || pendingBankCheck.signature !== signature) {
        const key = deps.newKey();
        const {public_key} = await call("/owner/step-up/options",{method:"POST",body:{action:"payment.reconcile_bank",resource_id:instruction,body}},optionsEnvelope);
        const assertion = await ceremony(() => deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON));
        const receipt = await call("/owner/step-up/verify",{method:"POST",body:{response:assertion}},receiptSchema);
        pendingBankCheck = {signature,key,receipt:receipt.receipt_id};
      }
      try {
        const res = await call(`/owner/custom-commerce/payments/${encodeURIComponent(orderRef)}/bank-review`,{method:"POST",body,
          headers:{[OPERATION_KEY_HEADER]:pendingBankCheck.key,[STEP_UP_HEADER]:pendingBankCheck.receipt}},z.object({
            status:z.enum(["exact","partial_shortfall","excess_overpaid","late_preserved"]),total_received_minor:z.number().int().nonnegative(),
            due_minor:z.number().int().positive(),shortfall_minor:z.number().int().nonnegative(),excess_minor:z.number().int().nonnegative(),
            paid_amount_verified:z.boolean(),ledger_recorded:z.boolean(),purchase_or_transfer_authorized:z.literal(false),
          }).strict());
        pendingBankCheck = undefined;
        return res;
      } catch(err) {
        if (err instanceof ApiError && !["network","bad_response"].includes(err.code) && err.status < 500) pendingBankCheck = undefined;
        throw err;
      }
    },

    async reviewShopRefund(caseRef:string, intent:string|null, body:Readonly<Record<string,unknown>>){
      const action = intent ? "refund.record_reviewed_transfer" : "refund.approve_reviewed_return";
      const signed=Object.fromEntries(Object.entries(body).filter(([k])=>k!=="bank_account"&&k!=="bank_name"));
      const signature=JSON.stringify([caseRef,intent,signed]);
      if(!pendingRefundCheck||pendingRefundCheck.signature!==signature){
        const key=deps.newKey();
        const {public_key}=await call("/owner/step-up/options",{method:"POST",body:{action,resource_id:intent??caseRef,body:signed}},optionsEnvelope);
        const assertion=await ceremony(()=>deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON));
        const receipt=await call("/owner/step-up/verify",{method:"POST",body:{response:assertion}},receiptSchema);
        pendingRefundCheck={signature,key,receipt:receipt.receipt_id};
      }
      const endpoint=`/owner/return-cases/${encodeURIComponent(caseRef)}${intent?"/refunds/"+encodeURIComponent(intent)+"/transfer":"/refund-approval"}`;
      try{
        const res=await call(endpoint,{method:"POST",body,headers:{[OPERATION_KEY_HEADER]:pendingRefundCheck.key,[STEP_UP_HEADER]:pendingRefundCheck.receipt}},
          z.object({id:z.string(),state:z.literal(intent?"verified_refund":"approved_pending"),paid:z.literal(Boolean(intent))}).strict());
        pendingRefundCheck=undefined;return res;
      }catch(error){
        if(error instanceof ApiError&& !["network","bad_response"].includes(error.code)&&error.status<500)pendingRefundCheck=undefined;
        throw error;
      }
    },

    async revokeCatalogAgent(id: string): Promise<void> {
      await call(`/owner/agent-access/catalog/${encodeURIComponent(id)}/revoke`,
        { method: "POST" }, z.object({ revoked: z.literal(true) }));
    },

    async recordPurchase(
      orderRef: string,
      body:
        | {
            result: "purchased";
            expected_order_revision: number;
            supplier_order: string;
            paid_minor: number;
            purchased_at: string;
            evidence_ref: string;
          }
        | { result: "unknown" | "not_purchased"; expected_order_revision: number },
    ) {
      const signature = JSON.stringify([orderRef, body]);
      if (!pendingPurchase || pendingPurchase.signature !== signature) {
        const key = deps.newKey();
        let receipt: string | undefined;
        if (body.result === "purchased") {
          const { public_key } = await call(
            "/owner/step-up/options",
            { method: "POST", body: { action: "order.record_purchase", resource_id: orderRef, body } },
            optionsEnvelope,
          );
          const assertion = await ceremony(() =>
            deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON),
          );
          receipt = (await call("/owner/step-up/verify", { method: "POST", body: { response: assertion } }, receiptSchema)).receipt_id;
        }
        pendingPurchase = { signature, key, ...(receipt ? { receipt } : {}) };
      }
      const headers: Record<string, string> = { [OPERATION_KEY_HEADER]: pendingPurchase.key };
      if (pendingPurchase.receipt) headers[STEP_UP_HEADER] = pendingPurchase.receipt;
      try {
        const res = await call(
          `/owner/custom-commerce/purchases/${encodeURIComponent(orderRef)}`,
          { method: "POST", body, headers },
          z
            .object({
              state: z.enum(["purchased", "unknown", "ready_to_purchase"]),
              order_revision: z.number().int().positive(),
              over_minor: z.number().int().nonnegative().optional(),
              unused_tjs_minor: z.number().int().nonnegative().optional(),
            })
            .strict(),
        );
        pendingPurchase = undefined;
        return res;
      } catch (err) {
        if (err instanceof ApiError && !["network", "bad_response"].includes(err.code) && err.status < 500) {
          pendingPurchase = undefined;
        }
        throw err;
      }
    },

    async recordCheckoutTerms(body: {
      expected_version: number;
      seller_legal_name: string;
      terms_tj: string;
      terms_ru: string;
      review_evidence_ref: string;
      seller_evidence_ref: string;
      payment_collection_approved: boolean;
      entrusted_freight_approved: boolean;
      valid_until: string;
      reviewed_by_scholar_and_lawyer: true;
    }): Promise<{ version: number }> {
      const signature = JSON.stringify(["record", body]);
      if (!pendingCheckoutTerms || pendingCheckoutTerms.signature !== signature) {
        const key = deps.newKey();
        const { public_key } = await call(
          "/owner/step-up/options",
          { method: "POST", body: { action: "checkout_terms.record", resource_id: "shop-checkout-terms", body } },
          optionsEnvelope,
        );
        const assertion = await ceremony(() =>
          deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON),
        );
        const receipt = await call("/owner/step-up/verify", { method: "POST", body: { response: assertion } }, receiptSchema);
        pendingCheckoutTerms = { signature, key, receipt: receipt.receipt_id };
      }
      try {
        const res = await call(
          "/owner/checkout-terms",
          {
            method: "POST",
            body,
            headers: {
              [OPERATION_KEY_HEADER]: pendingCheckoutTerms.key,
              [STEP_UP_HEADER]: pendingCheckoutTerms.receipt,
            },
          },
          z.object({ version: z.literal(body.expected_version + 1) }).strict(),
        );
        pendingCheckoutTerms = undefined;
        return res;
      } catch (err) {
        if (err instanceof ApiError && !["network", "bad_response"].includes(err.code) && err.status < 500) {
          pendingCheckoutTerms = undefined;
        }
        throw err;
      }
    },

    async endCheckoutTerms(expectedVersion: number): Promise<{ version: number }> {
      const body = { expected_version: expectedVersion };
      const signature = JSON.stringify(["end", body]);
      if (!pendingCheckoutTerms || pendingCheckoutTerms.signature !== signature) {
        const key = deps.newKey();
        const { public_key } = await call(
          "/owner/step-up/options",
          { method: "POST", body: { action: "checkout_terms.end", resource_id: "shop-checkout-terms", body } },
          optionsEnvelope,
        );
        const assertion = await ceremony(() =>
          deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON),
        );
        const receipt = await call("/owner/step-up/verify", { method: "POST", body: { response: assertion } }, receiptSchema);
        pendingCheckoutTerms = { signature, key, receipt: receipt.receipt_id };
      }
      try {
        const res = await call(
          "/owner/checkout-terms/end",
          {
            method: "POST",
            body,
            headers: {
              [OPERATION_KEY_HEADER]: pendingCheckoutTerms.key,
              [STEP_UP_HEADER]: pendingCheckoutTerms.receipt,
            },
          },
          z.object({ version: z.literal(expectedVersion) }).strict(),
        );
        pendingCheckoutTerms = undefined;
        return res;
      } catch (err) {
        if (err instanceof ApiError && !["network", "bad_response"].includes(err.code) && err.status < 500) {
          pendingCheckoutTerms = undefined;
        }
        throw err;
      }
    },

    async recordPayback(
      debtId: string,
      body: {
        amount_minor: number;
        account_suffix: string;
        bank_reference: string;
        paid_at: string;
        evidence_ref: string;
        confirmed_actual_outgoing_bank_transfer: true;
      },
    ): Promise<{ id: string; order_ref: string; amount_minor: number }> {
      const signature = JSON.stringify([debtId, body]);
      if (!pendingPayback || pendingPayback.signature !== signature) {
        const key = deps.newKey();
        const { public_key } = await call(
          "/owner/step-up/options",
          {
            method: "POST",
            body: {
              action: "refund.record_payback",
              resource_id: debtId,
              body: { purpose: "guarded_create", operation_key: key, body },
            },
          },
          optionsEnvelope,
        );
        const assertion = await ceremony(() =>
          deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON),
        );
        const receipt = await call("/owner/step-up/verify", { method: "POST", body: { response: assertion } }, receiptSchema);
        pendingPayback = { signature, key, receipt: receipt.receipt_id };
      }
      try {
        const res = await call(
          `/owner/custom-commerce/money-back/${encodeURIComponent(debtId)}`,
          {
            method: "POST",
            body,
            headers: {
              [OPERATION_KEY_HEADER]: pendingPayback.key,
              [STEP_UP_HEADER]: pendingPayback.receipt,
            },
          },
          z
            .object({
              id: z.string(),
              order_ref: z.string(),
              amount_minor: z.number().int().positive(),
            })
            .strict(),
        );
        pendingPayback = undefined;
        return res;
      } catch (err) {
        if (err instanceof ApiError && !["network", "bad_response"].includes(err.code) && err.status < 500) {
          pendingPayback = undefined;
        }
        throw err;
      }
    },

    // Pausing is immediate. Resuming first proves presence with the passkey;
    // the receipt is bound to this exact body and used once by the server.
    async setPause(scope: PauseScope, active: boolean, expectedRevision: number, key = deps.newKey()): Promise<PauseState> {
      const body = { active, expected_revision: expectedRevision };
      const headers: Record<string, string> = { [OPERATION_KEY_HEADER]: key };
      if (!active) {
        const { public_key } = await call(
          "/owner/step-up/options",
          { method: "POST", body: { action: "shop.set_pause", resource_id: scope, body } },
          optionsEnvelope,
        );
        const response = await ceremony(() =>
          deps.ceremonies.authenticate(public_key as unknown as PublicKeyCredentialRequestOptionsJSON),
        );
        const receipt = await call("/owner/step-up/verify", { method: "POST", body: { response } }, receiptSchema);
        headers[STEP_UP_HEADER] = receipt.receipt_id;
      }
      return call(`/owner/pauses/${scope}`, { method: "POST", body, headers }, pauseStateSchema);
    },
  };
}

export const OWNER_SESSION_INVALID_EVENT = "shop:owner-session-invalid";

export type AccessClient = ReturnType<typeof createClient>;
