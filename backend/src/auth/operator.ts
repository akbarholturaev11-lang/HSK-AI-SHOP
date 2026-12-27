// Step 3.2. Independent operator sign-in by passkey, exact-operation step-up
// and one-time enrollment (PLAN S11.06a, A01.2).
//
// Decided by default 2026-12-18, following the parent HSK AI admin
// (app/admin_api/pwa_webauthn_*.py at d9ad361): discoverable passkeys with
// user verification, a single-use challenge per ceremony, an 8 hour session,
// and a step-up receipt that is valid for 60 seconds, bound to one session,
// action and payload hash, and consumed inside the write it authorizes.
// The Shop keeps its own operators, passkeys and sessions: nothing is shared
// with the parent and no customer sign-in can open admin.
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { decodeClientDataJSON, isoBase64URL } from "@simplewebauthn/server/helpers";
import { digestToken, issueCredential } from "./credentials";
import type { Principal } from "./policy";

export const CHALLENGE_TTL_MS = 2 * 60 * 1000;
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
export const RECEIPT_TTL_MS = 60 * 1000;
export const GRANT_TTL_MS = 3 * 60 * 1000;
const RP_NAME = "HSK AI SHOP";

export interface RelyingParty {
  origin: string;
  rpId: string;
}

const iso = (d: Date) => d.toISOString();
const later = (now: Date, ms: number) => new Date(now.getTime() + ms).toISOString();

function randomToken(prefix: string): string {
  return prefix + isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(32)));
}

// ---------------------------------------------------------------- operators

export async function createOperator(db: D1Database, displayName: string): Promise<string> {
  const id = crypto.randomUUID();
  await db.prepare("INSERT INTO operators (id, display_name) VALUES (?, ?)").bind(id, displayName).run();
  return id;
}

// Issued by a local command the owner runs (backend/scripts/operator-grant.ts).
// The token is printed once and only its digest is stored.
export async function createEnrollmentGrant(
  db: D1Database,
  operatorId: string,
  now: Date = new Date(),
): Promise<{ id: string; token: string; expiresAt: string }> {
  const id = crypto.randomUUID();
  const token = randomToken("hskg_");
  const expiresAt = later(now, GRANT_TTL_MS);
  await db
    .prepare("INSERT INTO operator_enrollment_grants (id, operator_id, token_digest, expires_at) VALUES (?, ?, ?, ?)")
    .bind(id, operatorId, await digestToken(token), expiresAt)
    .run();
  return { id, token, expiresAt };
}

interface GrantRow {
  id: string;
  operator_id: string;
  display_name: string;
}

async function liveGrant(db: D1Database, token: string, now: Date): Promise<GrantRow | null> {
  if (!/^hskg_[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return db
    .prepare(
      `SELECT g.id, g.operator_id, o.display_name FROM operator_enrollment_grants g
       JOIN operators o ON o.id = g.operator_id
       WHERE g.token_digest = ? AND g.consumed_at IS NULL AND g.expires_at > ? AND o.status = 'active'`,
    )
    .bind(await digestToken(token), iso(now))
    .first<GrantRow>();
}

// --------------------------------------------------------------- challenges

interface ChallengeRow {
  id: string;
  challenge: string;
  grant_id: string | null;
  session_credential_id: string | null;
  action: string | null;
  payload_hash: string | null;
}

// Marks the challenge used before any verification, so each challenge is
// tried at most once even when verification then fails.
async function takeChallenge(
  db: D1Database,
  purpose: "login" | "register" | "step_up",
  clientDataJSON: string,
  now: Date,
): Promise<ChallengeRow | null> {
  let challenge: string;
  try {
    challenge = decodeClientDataJSON(clientDataJSON).challenge;
  } catch {
    return null;
  }
  const row = await db
    .prepare(
      "SELECT id, challenge, grant_id, session_credential_id, action, payload_hash FROM auth_challenges WHERE challenge = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > ?",
    )
    .bind(challenge, purpose, iso(now))
    .first<ChallengeRow>();
  if (row === null) return null;
  const taken = await db
    .prepare("UPDATE auth_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL")
    .bind(iso(now), row.id)
    .run();
  return taken.meta.changes === 1 ? row : null;
}

async function storeChallenge(
  db: D1Database,
  purpose: "login" | "register" | "step_up",
  challenge: string,
  now: Date,
  bound: { grantId?: string; sessionCredentialId?: string; action?: string; payloadHash?: string } = {},
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO auth_challenges (id, purpose, challenge, grant_id, session_credential_id, action, payload_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      crypto.randomUUID(),
      purpose,
      challenge,
      bound.grantId ?? null,
      bound.sessionCredentialId ?? null,
      bound.action ?? null,
      bound.payloadHash ?? null,
      later(now, CHALLENGE_TTL_MS),
    )
    .run();
}

// ------------------------------------------------------------- registration

export async function beginRegistration(
  db: D1Database,
  rp: RelyingParty,
  grantToken: string,
  now: Date = new Date(),
): Promise<PublicKeyCredentialCreationOptionsJSON | null> {
  const grant = await liveGrant(db, grantToken, now);
  if (grant === null) return null;
  const existing = await db
    .prepare("SELECT id, transports FROM operator_passkeys WHERE operator_id = ? AND revoked_at IS NULL")
    .bind(grant.operator_id)
    .all<{ id: string; transports: string }>();
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.rpId,
    userName: grant.display_name,
    userDisplayName: grant.display_name,
    userID: new TextEncoder().encode(grant.operator_id),
    attestationType: "none",
    timeout: CHALLENGE_TTL_MS,
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: existing.results.map((p) => ({
      id: p.id,
      transports: JSON.parse(p.transports) as AuthenticatorTransport[],
    })),
  });
  await storeChallenge(db, "register", options.challenge, now, { grantId: grant.id });
  return options;
}

export async function finishRegistration(
  db: D1Database,
  rp: RelyingParty,
  grantToken: string,
  response: RegistrationResponseJSON,
  now: Date = new Date(),
): Promise<boolean> {
  const grant = await liveGrant(db, grantToken, now);
  if (grant === null) return false;
  const challenge = await takeChallenge(db, "register", response.response.clientDataJSON, now);
  if (challenge === null || challenge.grant_id !== grant.id) return false;
  let result;
  try {
    result = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpId,
      requireUserVerification: true,
    });
  } catch {
    return false;
  }
  if (!result.verified) return false;
  const { credential } = result.registrationInfo;
  // Consume and store in one transaction. Only this batch's successful
  // UPDATE can authorize the immediately following INSERT; a previous
  // consumption timestamp is not proof that this batch won.
  try {
    const [consumed, inserted] = await db.batch([
      db
        .prepare(
          `UPDATE operator_enrollment_grants
           SET consumed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ? AND operator_id = ? AND consumed_at IS NULL
             AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             AND EXISTS (SELECT 1 FROM operators WHERE id = ? AND status = 'active')
             AND EXISTS (SELECT 1 FROM auth_challenges WHERE id = ? AND grant_id = ?
               AND purpose = 'register' AND consumed_at IS NOT NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
        )
        .bind(grant.id, grant.operator_id, grant.operator_id, challenge.id, grant.id),
      db
        .prepare(
          `INSERT INTO operator_passkeys (id, operator_id, public_key, sign_count, transports)
           SELECT ?, ?, ?, ?, ? WHERE changes() = 1`,
        )
        .bind(
          credential.id,
          grant.operator_id,
          isoBase64URL.fromBuffer(credential.publicKey),
          credential.counter,
          JSON.stringify(credential.transports ?? []),
        ),
    ]);
    return consumed?.meta.changes === 1 && inserted?.meta.changes === 1;
  } catch (err) {
    // An existing passkey ID aborts and rolls the grant consumption back.
    if (isDuplicatePasskey(err)) return false;
    throw err;
  }
}

const DUPLICATE_PASSKEY = /(UNIQUE|PRIMARY KEY) constraint failed: operator_passkeys\.id/;

function isDuplicatePasskey(err: unknown): boolean {
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    if (DUPLICATE_PASSKEY.test(e.message)) return true;
  }
  return false;
}

// -------------------------------------------------------------------- login

export async function beginLogin(
  db: D1Database,
  rp: RelyingParty,
  now: Date = new Date(),
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  // Discoverable credential: no account identifier is asked for or accepted.
  const options = await generateAuthenticationOptions({
    rpID: rp.rpId,
    userVerification: "required",
    timeout: CHALLENGE_TTL_MS,
  });
  await storeChallenge(db, "login", options.challenge, now);
  return options;
}

interface PasskeyRow {
  id: string;
  operator_id: string;
  public_key: string;
  sign_count: number;
  transports: string;
}

async function verifyAssertion(
  db: D1Database,
  rp: RelyingParty,
  response: AuthenticationResponseJSON,
  challenge: string,
  operatorId: string | null,
  now: Date,
): Promise<PasskeyRow | null> {
  const passkey = await db
    .prepare(
      `SELECT p.id, p.operator_id, p.public_key, p.sign_count, p.transports FROM operator_passkeys p
       JOIN operators o ON o.id = p.operator_id
       WHERE p.id = ? AND p.revoked_at IS NULL AND o.status = 'active'`,
    )
    .bind(response.id)
    .first<PasskeyRow>();
  if (passkey === null) return null;
  if (operatorId !== null && passkey.operator_id !== operatorId) return null;
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpId,
      requireUserVerification: true,
      credential: {
        id: passkey.id,
        publicKey: isoBase64URL.toBuffer(passkey.public_key),
        counter: passkey.sign_count,
        transports: JSON.parse(passkey.transports) as AuthenticatorTransport[],
      },
    });
  } catch {
    return null;
  }
  if (!result.verified) return null;
  await db
    .prepare("UPDATE operator_passkeys SET sign_count = ?, last_used_at = ? WHERE id = ?")
    .bind(result.authenticationInfo.newCounter, iso(now), passkey.id)
    .run();
  return passkey;
}

export async function finishLogin(
  db: D1Database,
  rp: RelyingParty,
  response: AuthenticationResponseJSON,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: string; credentialId: string } | null> {
  const challenge = await takeChallenge(db, "login", response.response.clientDataJSON, now);
  if (challenge === null) return null;
  const passkey = await verifyAssertion(db, rp, response, challenge.challenge, null, now);
  if (passkey === null) return null;
  const issued = await issueCredential(db, {
    kind: "owner",
    ref: passkey.operator_id,
    ttlSeconds: SESSION_TTL_SECONDS,
    now,
  });
  return { token: issued.token, expiresAt: issued.expiresAt, credentialId: issued.id };
}

// ------------------------------------------------------------------ step-up

// Hash of one exact request: action, target and canonical body. The same
// value goes into the step-up challenge, the receipt and operation_journal.
export async function payloadHash(action: string, resourceId: string, body: unknown): Promise<string> {
  return digestToken(JSON.stringify([action, resourceId, canonical(body)]));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

export async function beginStepUp(
  db: D1Database,
  rp: RelyingParty,
  principal: Principal,
  action: string,
  hash: string,
  now: Date = new Date(),
): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  if (principal.kind !== "owner") return null;
  const keys = await db
    .prepare("SELECT id, transports FROM operator_passkeys WHERE operator_id = ? AND revoked_at IS NULL")
    .bind(principal.ref)
    .all<{ id: string; transports: string }>();
  if (keys.results.length === 0) return null;
  const options = await generateAuthenticationOptions({
    rpID: rp.rpId,
    userVerification: "required",
    timeout: CHALLENGE_TTL_MS,
    allowCredentials: keys.results.map((k) => ({
      id: k.id,
      transports: JSON.parse(k.transports) as AuthenticatorTransport[],
    })),
  });
  await storeChallenge(db, "step_up", options.challenge, now, {
    sessionCredentialId: principal.credentialId,
    action,
    payloadHash: hash,
  });
  return options;
}

export async function finishStepUp(
  db: D1Database,
  rp: RelyingParty,
  principal: Principal,
  response: AuthenticationResponseJSON,
  now: Date = new Date(),
): Promise<{ receiptId: string; expiresAt: string } | null> {
  if (principal.kind !== "owner") return null;
  const challenge = await takeChallenge(db, "step_up", response.response.clientDataJSON, now);
  if (challenge === null || challenge.session_credential_id !== principal.credentialId) return null;
  const passkey = await verifyAssertion(db, rp, response, challenge.challenge, principal.ref, now);
  if (passkey === null) return null;
  const receiptId = crypto.randomUUID();
  const expiresAt = later(now, RECEIPT_TTL_MS);
  await db
    .prepare(
      "INSERT INTO step_up_receipts (id, session_credential_id, action, payload_hash, expires_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(receiptId, principal.credentialId, challenge.action, challenge.payload_hash, expiresAt)
    .run();
  return { receiptId, expiresAt };
}

// ------------------------------------------------------------- revocation

// Revoking a passkey also ends every session of that operator, since a
// session does not record which passkey opened it.
export async function revokePasskey(db: D1Database, passkeyId: string, now: Date = new Date()): Promise<boolean> {
  const row = await db
    .prepare("SELECT operator_id FROM operator_passkeys WHERE id = ? AND revoked_at IS NULL")
    .bind(passkeyId)
    .first<{ operator_id: string }>();
  if (row === null) return false;
  await db.batch([
    db.prepare("UPDATE operator_passkeys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").bind(iso(now), passkeyId),
    db
      .prepare("UPDATE auth_credentials SET revoked_at = ? WHERE principal_kind = 'owner' AND principal_ref = ? AND revoked_at IS NULL")
      .bind(iso(now), row.operator_id),
  ]);
  return true;
}

// Disabling an operator and revoking all of its owner sessions happen in one
// batch. Even without the revocation, an owner credential of a disabled
// operator no longer resolves or passes a guarded write.
export async function disableOperator(db: D1Database, operatorId: string, now: Date = new Date()): Promise<boolean> {
  const [disabled] = await db.batch([
    db.prepare("UPDATE operators SET status = 'disabled' WHERE id = ? AND status = 'active'").bind(operatorId),
    db
      .prepare("UPDATE auth_credentials SET revoked_at = ? WHERE principal_kind = 'owner' AND principal_ref = ? AND revoked_at IS NULL")
      .bind(iso(now), operatorId),
  ]);
  // Triggers that end the operator's remote agents are counted here as well.
  return (disabled?.meta.changes ?? 0) >= 1;
}
