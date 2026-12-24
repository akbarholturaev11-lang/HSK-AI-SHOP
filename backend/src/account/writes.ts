// S04.01l/m, S15.03a. The buyer's own writes: addresses, settings and the
// account deletion request. Each one goes through the guarded write, so a
// repeated tap or two open tabs never lose or double a change.
import type { customerAddressCreateSchema, CustomerSettingsUpdate } from "@hsk-ai-shop/shared";
import type { z } from "zod";
import { payloadHash } from "../auth/operator";
import { actorLabel, authorize, type Action, type Principal } from "../auth/policy";
import { runCreate, runUpdate } from "../operations";
import { ensurePreferencesRow, getProfilePreferences } from "../profile/addresses";
import { reconcileAccountDeletion } from "./deletion";

export type AccountWriteOutcome =
  | "applied" | "replayed" | "unauthorized" | "forbidden" | "not_found" | "invalid_request" | "conflict" | "key_reused" | "limit";
type AddressInput = z.infer<typeof customerAddressCreateSchema>;
// The address page shows 50; a longer list would hide what the buyer saved.
const MAX_ADDRESSES = 50;

function allowed(p: Principal, action: Action, key: string, fields: readonly string[], expectedRevision: number | undefined, now: Date) {
  const creating = expectedRevision === undefined;
  return authorize(p, { action, resource: creating ? { type: "account" } : { type: "account", ownerRef: p.ref }, operationKey: key, fields,
    ...(creating ? {} : { expectedRevision }) }, now);
}
const outcomeOf = (outcome: "applied" | "replayed" | "revoked" | "paused" | "key_reused" | "conflict" | "step_up_required"): AccountWriteOutcome =>
  outcome === "revoked" ? "unauthorized" : outcome === "paused" || outcome === "step_up_required" ? "forbidden" : outcome;

const activeLocality = (db: D1Database, id: string) =>
  db.prepare("SELECT 1 FROM delivery_localities WHERE id = ? AND status = 'ACTIVE'").bind(id).first();

const addressColumns = (input: AddressInput, at: string) => ({
  label: input.label, recipient_name: input.recipient_name, contact_phone: input.contact_phone, locality_id: input.locality_id,
  street_details: input.street, delivery_note: input.delivery_note, updated_at: at,
});

// S04.01l: a nonempty list always has exactly one default. These two change
// nothing while one is set, so they are safe to repeat.
function settleDefault(db: D1Database, customerId: string, at: string): D1PreparedStatement[] {
  const current = (column: string) => `(SELECT ${column} FROM customer_addresses WHERE customer_id = ?1 AND is_default = 1)`;
  return [
    db.prepare(`UPDATE customer_addresses SET is_default = 1 WHERE NOT EXISTS ${current("1")} AND id = (
      SELECT id FROM customer_addresses WHERE customer_id = ?1 ORDER BY created_at DESC, id LIMIT 1)`).bind(customerId),
    db.prepare(`UPDATE customer_profile_preferences SET default_address_id = ${current("id")},
      default_locality_id = COALESCE(${current("locality_id")}, default_locality_id), default_revision = default_revision + 1, updated_at = ?2
      WHERE customer_id = ?1 AND default_address_id IS NOT ${current("id")}`).bind(customerId, at),
  ];
}

export async function saveAddress(db: D1Database, p: Principal, input: { key: string; body: AddressInput }, now = new Date()):
Promise<{ outcome: AccountWriteOutcome; id?: string }> {
  const decision = allowed(p, "account.save_address", input.key, Object.keys(input.body), undefined, now);
  if (!decision.allow) return { outcome: decision.code === "unauthorized" ? "unauthorized" : "forbidden" };
  if ((await activeLocality(db, input.body.locality_id)) === null) return { outcome: "invalid_request" };
  const count = await db.prepare("SELECT COUNT(*) AS n FROM customer_addresses WHERE customer_id = ? AND last_operation_key IS NOT ?")
    .bind(p.ref, input.key).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_ADDRESSES) return { outcome: "limit" };
  const at = now.toISOString();
  const result = await runCreate(db, {
    table: "customer_addresses", id: `adr_${crypto.randomUUID().replace(/-/g, "")}`, credentialId: p.credentialId, resourceType: "account",
    operation: { key: input.key, actor: actorLabel(p), action: "account.save_address",
      payloadHash: await payloadHash("account.save_address", p.ref, input.body) },
    values: { customer_id: p.ref, ...addressColumns(input.body, at), is_default: 0, created_at: at },
  });
  if (result.outcome !== "applied" && result.outcome !== "replayed") return { outcome: outcomeOf(result.outcome) };
  await ensurePreferencesRow(db, p.ref, at);
  await db.batch(settleDefault(db, p.ref, at));
  return { outcome: result.outcome, id: result.id };
}

const ownAddress = (db: D1Database, p: Principal, id: string) =>
  db.prepare("SELECT id, locality_id, is_default FROM customer_addresses WHERE id = ? AND customer_id = ?").bind(id, p.ref)
    .first<{ id: string; locality_id: string; is_default: number }>();

export async function editAddress(db: D1Database, p: Principal, input: { key: string; id: string; expectedRevision: number; body: AddressInput },
  now = new Date()): Promise<{ outcome: AccountWriteOutcome }> {
  const decision = allowed(p, "account.edit_address", input.key, Object.keys(input.body), input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code === "unauthorized" ? "unauthorized" : "forbidden" };
  if ((await ownAddress(db, p, input.id)) === null) return { outcome: "not_found" };
  if ((await activeLocality(db, input.body.locality_id)) === null) return { outcome: "invalid_request" };
  const at = now.toISOString();
  const result = await runUpdate(db, {
    table: "customer_addresses", id: input.id, expectedRevision: input.expectedRevision, credentialId: p.credentialId, resourceType: "account",
    operation: { key: input.key, actor: actorLabel(p), action: "account.edit_address",
      payloadHash: await payloadHash("account.edit_address", input.id, input.body) },
    conditions: [{ column: "customer_id", op: "=", value: p.ref }], set: addressColumns(input.body, at),
    // The saved default city follows its address.
    updates: [{ table: "customer_profile_preferences", set: { default_locality_id: input.body.locality_id, updated_at: at },
      where: [{ column: "customer_id", op: "=", value: p.ref }, { column: "default_address_id", op: "=", value: input.id }] }],
  });
  return { outcome: outcomeOf(result.outcome) };
}

export async function makeDefaultAddress(db: D1Database, p: Principal, input: { key: string; id: string; expectedRevision: number },
  now = new Date()): Promise<{ outcome: AccountWriteOutcome }> {
  const decision = allowed(p, "account.default_address", input.key, [], input.expectedRevision, now);
  if (!decision.allow) return { outcome: decision.code === "unauthorized" ? "unauthorized" : "forbidden" };
  const own = await ownAddress(db, p, input.id);
  if (own === null) return { outcome: "not_found" };
  const at = now.toISOString();
  await ensurePreferencesRow(db, p.ref, at);
  const { defaultRevision } = await getProfilePreferences(db, p.ref);
  const mine = { column: "customer_id", op: "=", value: p.ref } as const;
  const result = await runUpdate(db, {
    table: "customer_addresses", id: input.id, expectedRevision: input.expectedRevision, credentialId: p.credentialId, resourceType: "account",
    operation: { key: input.key, actor: actorLabel(p), action: "account.default_address",
      payloadHash: await payloadHash("account.default_address", input.id, {}) },
    conditions: [mine], set: { updated_at: at },
    // One batch in this order: only one address may be the default at a time.
    updates: [
      { table: "customer_addresses", set: { is_default: 0 }, where: [mine, { column: "is_default", op: "=", value: 1 }] },
      { table: "customer_addresses", set: { is_default: 1 }, where: [mine, { column: "id", op: "=", value: input.id }] },
      { table: "customer_profile_preferences", set: { default_address_id: input.id, default_locality_id: own.locality_id,
        default_revision: defaultRevision + 1, updated_at: at }, where: [mine] },
    ],
  });
  return { outcome: outcomeOf(result.outcome) };
}

/** Repeating a finished removal is a success, so a lost response is harmless.
 *  Accepted orders keep their own copy of the address (S04.01l). */
export async function removeAddress(db: D1Database, p: Principal, input: { id: string; expectedRevision: number }, now = new Date()):
Promise<{ outcome: "applied" | "conflict"; removed: boolean }> {
  const at = now.toISOString();
  const target = "SELECT id FROM customer_addresses WHERE id = ?1 AND customer_id = ?2 AND revision = ?3";
  const [, gone] = await db.batch([
    db.prepare(`UPDATE customer_profile_preferences SET default_address_id = NULL, default_revision = default_revision + 1, updated_at = ?4
      WHERE customer_id = ?2 AND default_address_id IN (${target})`).bind(input.id, p.ref, input.expectedRevision, at),
    db.prepare("DELETE FROM customer_addresses WHERE id = ?1 AND customer_id = ?2 AND revision = ?3").bind(input.id, p.ref, input.expectedRevision),
    ...settleDefault(db, p.ref, at),
  ]);
  if ((gone?.meta.changes ?? 0) > 0) return { outcome: "applied", removed: true };
  return (await ownAddress(db, p, input.id)) === null ? { outcome: "applied", removed: false } : { outcome: "conflict", removed: false };
}

export async function saveSettings(db: D1Database, p: Principal, input: { key: string; body: CustomerSettingsUpdate }, now = new Date()):
Promise<{ outcome: AccountWriteOutcome; revision?: number }> {
  const { expected_revision, ...fields } = input.body;
  const decision = allowed(p, "account.edit_settings", input.key, Object.keys(fields), expected_revision, now);
  if (!decision.allow) return { outcome: decision.code === "unauthorized" ? "unauthorized" : "forbidden" };
  const at = now.toISOString();
  // Accounts from before the first saved setting start from the defaults.
  await db.prepare(`INSERT OR IGNORE INTO customer_settings (customer_id, id, locale, promotional_notifications_enabled,
    order_notifications_enabled, updated_at) SELECT id, id, 'tj', 0, 1, ?2 FROM customers WHERE id = ?1 AND status = 'active'`).bind(p.ref, at).run();
  const result = await runUpdate(db, {
    table: "customer_settings", id: p.ref, expectedRevision: expected_revision, credentialId: p.credentialId, resourceType: "account",
    operation: { key: input.key, actor: actorLabel(p), action: "account.edit_settings",
      payloadHash: await payloadHash("account.edit_settings", p.ref, input.body) },
    set: { updated_at: at, ...(fields.locale === undefined ? {} : { locale: fields.locale }),
      ...(fields.promotional_notifications_enabled === undefined ? {} : { promotional_notifications_enabled: fields.promotional_notifications_enabled ? 1 : 0 }) },
    audit: { changed: Object.keys(fields).length },
  });
  return "revision" in result ? { outcome: result.outcome, revision: result.revision } : { outcome: outcomeOf(result.outcome) };
}

/** S15.03a A11: one confirmed request. It is stored and the account restricted
 *  first; then it finishes at once, or waits for the open obligations. */
export async function requestDeletion(db: D1Database, p: Principal, input: { key: string }, now = new Date()):
Promise<{ outcome: AccountWriteOutcome; status?: "pending" | "completed" }> {
  const decision = allowed(p, "account.request_deletion", input.key, ["confirmed"], undefined, now);
  if (!decision.allow) return { outcome: decision.code === "unauthorized" ? "unauthorized" : "forbidden" };
  const existing = await db.prepare("SELECT 1 FROM account_deletion_requests WHERE customer_id = ?").bind(p.ref).first();
  if (existing === null) {
    const at = now.toISOString();
    const created = await runCreate(db, {
      table: "account_deletion_requests", id: `delreq_${crypto.randomUUID().replace(/-/g, "")}`, credentialId: p.credentialId, resourceType: "account",
      operation: { key: input.key, actor: actorLabel(p), action: "account.request_deletion",
        payloadHash: await payloadHash("account.request_deletion", p.ref, { confirmed: true }) },
      values: { customer_id: p.ref, status: "pending_obligations", requested_at: at, last_checked_at: at },
    });
    if (created.outcome !== "applied" && created.outcome !== "replayed") return { outcome: outcomeOf(created.outcome) };
  }
  return { outcome: "applied", status: await reconcileAccountDeletion(db, p.ref, now) };
}
