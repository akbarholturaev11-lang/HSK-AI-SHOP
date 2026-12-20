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

    async revokeCatalogAgent(id: string): Promise<void> {
      await call(`/owner/agent-access/catalog/${encodeURIComponent(id)}/revoke`,
        { method: "POST" }, z.object({ revoked: z.literal(true) }));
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
