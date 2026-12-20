// Step 3.4. One path for every business write (PLAN S13.01a, S15.01a).
//
// runUpdate and runCreate wrap the guarded write so that, in one batch:
//   - the business fact changes only if the revision guard, the live
//     credential, the pause check and any step-up receipt all hold;
//   - the operation key is bound to actor, action, payload hash, resource
//     and expected revision, and stores the result returned to retries;
//   - one audit row and the operation's outbox events commit only for the
//     winner. A losing, refused or failed operation leaves none of them.
// Routes use these, never guardedWrite or guardedCreate directly.
import { SHOP_CUSTOMER_NOTICE_SOURCE } from "../notifications/sources";
import { auditInsert } from "../audit";
import {
  guardedCreate,
  guardedStepUpCreate,
  guardedWrite,
  type CreateResult,
  type DependentInsert,
  type DependentUpdate,
  type GuardedCreate,
  type GuardedResult,
  type GuardedStepUpCreate,
  type StepUpCreateResult,
  type GuardedWrite,
} from "../db";

export type Detail = Record<string, string | number>;

// Allowed event payload keys per event type. Values are server-built enums,
// ids or integers; free text never enters an event.
const EVENT_FIELDS: Record<string, Record<string, "enum" | "int">> = {
  "shop.pause_changed": { scope: "enum", active: "int" },
  "customer_identity.reconcile_requested": { state: "enum", binding_revision: "int" },
  "customer_identity.reconciled": { state: "enum", binding_revision: "int" },
  // Step 10.8. Funds confirmation & procurement preparation outbox events.
  "payment.funds_confirmed": { status: "enum", amount_minor: "int", excess_minor: "int", is_late: "int" },
  "procurement.preparation_ready": { contract_kind: "enum", amount_minor: "int" },
  "marketing.publish_requested": { material_version: "int", destination_count: "int" },
  [SHOP_CUSTOMER_NOTICE_SOURCE]: { kind: "enum" },
};
const ENUM_VALUE = /^[a-z][a-z0-9_./-]{0,40}$/;
export const EVENT_TYPES: readonly string[] = Object.keys(EVENT_FIELDS);

export interface OutboxEvent {
  type: string;
  payload?: Detail;
}

export function eventPayload(type: string, payload: Detail = {}): string {
  const allowed = EVENT_FIELDS[type];
  if (allowed === undefined) throw new Error(`unknown event type ${type}`);
  const out: Detail = {};
  for (const [key, value] of Object.entries(payload)) {
    const shape = allowed[key];
    if (shape === "enum" && typeof value === "string" && ENUM_VALUE.test(value)) out[key] = value;
    else if (shape === "int" && typeof value === "number" && Number.isSafeInteger(value)) out[key] = value;
    else throw new Error(`event field ${key} not allowed for ${type}`);
  }
  return JSON.stringify(out);
}

interface Effects {
  // Resource type for the audit row and events, e.g. "pause" or "evidence".
  resourceType: string;
  audit?: Detail;
  events?: readonly OutboxEvent[];
  // Returned unchanged to every retry of this operation key.
  result?: unknown;
  // Step 3.6. Further rows that belong to the same fact, e.g. job outputs.
  rows?: readonly DependentInsert[];
}

function effects(key: string, actor: string, action: string, id: string, e: Effects): DependentInsert[] {
  return [
    auditInsert({ actor, action, resourceType: e.resourceType, resourceId: id, outcome: "applied", ...(e.audit ? { detail: e.audit } : {}) }),
    ...(e.events ?? []).map((ev) => ({
      table: "outbox_events",
      values: {
        operation_key: key,
        event_type: ev.type,
        resource_type: e.resourceType,
        resource_id: id,
        payload: eventPayload(ev.type, ev.payload),
      },
    })),
    ...(e.rows ?? []),
  ];
}

const stored = (result: unknown) => (result === undefined ? {} : { result: JSON.stringify(result) });

export type UpdateCommand = Omit<GuardedWrite, "dependents" | "dependentUpdates" | "result"> & Effects & {
  updates?: readonly DependentUpdate[];
};
export type CreateCommand = Omit<GuardedCreate, "dependents" | "result"> & Effects;

export function runUpdate(db: D1Database, cmd: UpdateCommand): Promise<GuardedResult> {
  const { resourceType, audit, events, result, rows, updates, ...write } = cmd;
  return guardedWrite(db, {
    ...write,
    ...stored(result),
    ...(updates ? { dependentUpdates: updates } : {}),
    dependents: effects(write.operation.key, write.operation.actor, write.operation.action, write.id, {
      resourceType,
      ...(audit ? { audit } : {}),
      ...(events ? { events } : {}),
      ...(rows ? { rows } : {}),
    }),
  });
}

function prepareCreate<T extends CreateCommand | StepUpCreateCommand>(cmd: T) {
  const { resourceType, audit, events, result, rows, ...create } = cmd;
  return {
    ...create,
    ...stored(result),
    dependents: effects(create.operation.key, create.operation.actor, create.operation.action, create.id, {
      resourceType,
      ...(audit ? { audit } : {}),
      ...(events ? { events } : {}),
      ...(rows ? { rows } : {}),
    }),
  };
}

export function runCreate(db: D1Database, cmd: CreateCommand): Promise<CreateResult> {
  return guardedCreate(db, prepareCreate(cmd));
}

// No route invokes this automatically. New owner flows must explicitly opt in
// after strict request normalization and the existing direct Passkey ceremony.
export type StepUpCreateCommand = Omit<GuardedStepUpCreate, "dependents" | "result"> & Effects;

export function runStepUpCreate(db: D1Database, cmd: StepUpCreateCommand): Promise<StepUpCreateResult> {
  return guardedStepUpCreate(db, {
    ...prepareCreate(cmd),
    credentialId: cmd.credentialId,
    stepUpReceiptId: cmd.stepUpReceiptId,
  });
}

// Reads a stored result back, or null when the operation stored none.
export function storedResult<T>(r: { result?: string }, parse: (v: unknown) => T): T | null {
  return r.result === undefined ? null : parse(JSON.parse(r.result) as unknown);
}
