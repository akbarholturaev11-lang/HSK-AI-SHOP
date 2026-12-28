// The owner as the single admin panel sees the Shop: a Bearer credential from
// the parent origin and passkey approvals signed by the parent.
import { app } from "../src/index";
import { BRIDGE } from "../src/auth/bridge";
import { issueCredential } from "../src/auth/credentials";
import { payloadHash } from "../src/auth/operator";
import { panelApprovalBody } from "../src/auth/owner-guard";
import { testEnvBindings } from "./helpers";

export const PARENT = "https://hskai.app";
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");
const enc = (v: unknown) => b64(new TextEncoder().encode(JSON.stringify(v)));

export async function panelDoor(db: D1Database, operator: string, extraEnv: Record<string, unknown> = {}) {
  const subject = "admin:1001";
  const keys = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const publicKey = b64(new Uint8Array((await crypto.subtle.exportKey("raw", keys.publicKey)) as ArrayBuffer));
  await db.prepare("UPDATE operators SET parent_subject = ? WHERE id = ?").bind(subject, operator).run();
  const { token } = await issueCredential(db, { kind: "owner", ref: operator, ttlSeconds: BRIDGE.credentialTtlSeconds, via: "bridge" });
  const bindings = { PARENT_ADMIN_ORIGIN: PARENT, PARENT_BRIDGE_PUBLIC_KEY: publicKey };
  const env = testEnvBindings({ SHOP_DB: db, ...extraEnv, ...bindings });
  const headers = { Authorization: `Bearer ${token}`, Origin: PARENT };

  const send = (method: string, path: string, body?: unknown, extra: Record<string, string> = {}, e: Record<string, unknown> = env) =>
    app.request(path, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }, e);

  // One passkey for one exact action, as the parent signs it.
  async function receipt(action: string, target: string, body: unknown): Promise<string> {
    const iat = Math.floor(Date.now() / 1000);
    const input = `${enc({ alg: "EdDSA", typ: "JWT" })}.${enc({
      iss: BRIDGE.issuer, aud: BRIDGE.audience, scope: BRIDGE.stepUpScope, sub: subject, iat, exp: iat + 60,
      jti: crypto.randomUUID(), action, payload_hash: await payloadHash(action, target, body),
    })}`;
    const signature = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, keys.privateKey, new TextEncoder().encode(input)));
    const res = await send("POST", "/api/v1/owner/step-up/bridge", { assertion: `${input}.${b64(signature)}` });
    if (res.status !== 200) throw new Error(`no receipt for ${action}: ${res.status}`);
    return ((await res.json()) as { receipt_id: string }).receipt_id;
  }
  // The same for an action whose approval is bound to the operation key.
  const approval = (action: string, target: string, key: string, body: unknown) =>
    receipt(action, target, panelApprovalBody(key, body));
  return { token, bindings, env, headers, send, receipt, approval };
}
