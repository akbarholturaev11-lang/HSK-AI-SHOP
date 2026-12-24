// Step 8.1: Owner-scoped saved addresses, structured Tajikistan localities,
// single default locality/address CAS guard, and immutable accepted-order
// address snapshots (PLAN S04.01l, C13.1, C13.2).

export interface DeliveryLocality {
  id: string;
  labelTj: string;
  labelRu: string;
  regionTj: string;
  regionRu: string;
  sortOrder: number;
}

export interface SavedAddress {
  id: string;
  customerId: string;
  label: string;
  recipientName: string;
  contactPhone: string;
  maskedPhone: string;
  localityId: string;
  localityLabelTj: string;
  localityLabelRu: string;
  streetDetails: string | null;
  deliveryNote: string | null;
  isDefault: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProfilePreferences {
  customerId: string;
  defaultLocalityId: string | null;
  defaultAddressId: string | null;
  defaultRevision: number;
  updatedAt: string | null;
}

export interface SaveAddressInput {
  label: string;
  recipientName: string;
  contactPhone: string;
  localityId: string;
  streetDetails?: string | null;
  deliveryNote?: string | null;
}

export interface UpdateAddressInput {
  label?: string;
  recipientName?: string;
  contactPhone?: string;
  localityId?: string;
  streetDetails?: string | null;
  deliveryNote?: string | null;
}

export type DefaultEditOutcome =
  | {
      outcome: "applied";
      defaultRevision: number;
      defaultLocalityId: string;
      defaultAddressId: string | null;
    }
  | {
      outcome: "conflict";
      currentRevision: number;
      defaultLocalityId: string | null;
      defaultAddressId: string | null;
    };

export interface AcceptedOrderAddressSnapshot {
  orderId: string;
  customerId: string;
  sourceAddressId: string | null;
  label: string;
  recipientName: string;
  contactPhone: string;
  maskedPhone: string;
  localityId: string;
  localityLabelTj: string;
  localityLabelRu: string;
  streetDetails: string | null;
  deliveryNote: string | null;
  capturedAt: string;
}

function makeAddressId(): string {
  return `adr_${crypto.randomUUID().replace(/-/g, "")}`;
}

export function maskPhoneForPreview(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) {
    return "***";
  }
  const hasPlus = phone.trim().startsWith("+");
  const prefix = digits.length >= 9 ? digits.slice(0, 5) : digits.slice(0, 2);
  const suffix = digits.slice(-2);
  return `${hasPlus ? "+" : ""}${prefix} **** ${suffix}`;
}

export async function listLocalities(db: D1Database, limit = -1): Promise<DeliveryLocality[]> {
  const res = await db
    .prepare(
      `SELECT id, label_tj, label_ru, region_tj, region_ru, sort_order
       FROM delivery_localities
       WHERE status = 'ACTIVE'
       ORDER BY sort_order ASC, id ASC LIMIT ?`,
    )
    .bind(limit)
    .all<{
      id: string;
      label_tj: string;
      label_ru: string;
      region_tj: string;
      region_ru: string;
      sort_order: number;
    }>();

  return (res.results ?? []).map((row) => ({
    id: row.id,
    labelTj: row.label_tj,
    labelRu: row.label_ru,
    regionTj: row.region_tj,
    regionRu: row.region_ru,
    sortOrder: row.sort_order,
  }));
}

async function assertActiveLocality(
  db: D1Database,
  localityId: string,
): Promise<DeliveryLocality> {
  const row = await db
    .prepare(
      `SELECT id, label_tj, label_ru, region_tj, region_ru, sort_order
       FROM delivery_localities
       WHERE id = ? AND status = 'ACTIVE'`,
    )
    .bind(localityId.trim())
    .first<{
      id: string;
      label_tj: string;
      label_ru: string;
      region_tj: string;
      region_ru: string;
      sort_order: number;
    }>();

  if (!row) {
    throw new Error("invalid_locality_id");
  }

  return {
    id: row.id,
    labelTj: row.label_tj,
    labelRu: row.label_ru,
    regionTj: row.region_tj,
    regionRu: row.region_ru,
    sortOrder: row.sort_order,
  };
}

export async function ensurePreferencesRow(
  db: D1Database,
  customerId: string,
  now: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO customer_profile_preferences
         (customer_id, default_locality_id, default_address_id, default_revision, updated_at)
       VALUES (?, NULL, NULL, 0, ?)`,
    )
    .bind(customerId, now)
    .run();
}

export async function getProfilePreferences(
  db: D1Database,
  customerId: string,
): Promise<ProfilePreferences> {
  const trimmed = customerId.trim();
  const row = await db
    .prepare(
      `SELECT customer_id, default_locality_id, default_address_id, default_revision, updated_at
       FROM customer_profile_preferences
       WHERE customer_id = ?`,
    )
    .bind(trimmed)
    .first<{
      customer_id: string;
      default_locality_id: string | null;
      default_address_id: string | null;
      default_revision: number;
      updated_at: string;
    }>();

  if (!row) {
    return {
      customerId: trimmed,
      defaultLocalityId: null,
      defaultAddressId: null,
      defaultRevision: 0,
      updatedAt: null,
    };
  }

  return {
    customerId: row.customer_id,
    defaultLocalityId: row.default_locality_id,
    defaultAddressId: row.default_address_id,
    defaultRevision: row.default_revision,
    updatedAt: row.updated_at,
  };
}

interface RawAddressRow {
  id: string;
  customer_id: string;
  label: string;
  recipient_name: string;
  contact_phone: string;
  locality_id: string;
  locality_label_tj: string;
  locality_label_ru: string;
  street_details: string | null;
  delivery_note: string | null;
  is_default: number;
  revision: number;
  created_at: string;
  updated_at: string;
}

function mapAddressRow(row: RawAddressRow): SavedAddress {
  return {
    id: row.id,
    customerId: row.customer_id,
    label: row.label,
    recipientName: row.recipient_name,
    contactPhone: row.contact_phone,
    maskedPhone: maskPhoneForPreview(row.contact_phone),
    localityId: row.locality_id,
    localityLabelTj: row.locality_label_tj,
    localityLabelRu: row.locality_label_ru,
    streetDetails: row.street_details,
    deliveryNote: row.delivery_note,
    isDefault: row.is_default === 1,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listSavedAddresses(
  db: D1Database,
  customerId: string,
  pageLimit?: number,
): Promise<SavedAddress[]> {
  const cap = pageLimit === undefined ? -1 : Math.max(1, Math.min(Math.trunc(pageLimit), 100));
  const res = await db
    .prepare(
      `SELECT
         a.id,
         a.customer_id,
         a.label,
         a.recipient_name,
         a.contact_phone,
         a.locality_id,
         l.label_tj AS locality_label_tj,
         l.label_ru AS locality_label_ru,
         a.street_details,
         a.delivery_note,
         a.is_default,
         a.revision,
         a.created_at,
         a.updated_at
       FROM customer_addresses a
       JOIN delivery_localities l ON l.id = a.locality_id
       WHERE a.customer_id = ?
       ORDER BY a.is_default DESC, a.updated_at DESC, a.id ASC LIMIT ?`,
    )
    .bind(customerId.trim(), cap)
    .all<RawAddressRow>();

  return (res.results ?? []).map(mapAddressRow);
}

export async function getSavedAddress(
  db: D1Database,
  customerId: string,
  addressId: string,
): Promise<SavedAddress | null> {
  const row = await db
    .prepare(
      `SELECT
         a.id,
         a.customer_id,
         a.label,
         a.recipient_name,
         a.contact_phone,
         a.locality_id,
         l.label_tj AS locality_label_tj,
         l.label_ru AS locality_label_ru,
         a.street_details,
         a.delivery_note,
         a.is_default,
         a.revision,
         a.created_at,
         a.updated_at
       FROM customer_addresses a
       JOIN delivery_localities l ON l.id = a.locality_id
       WHERE a.customer_id = ? AND a.id = ?`,
    )
    .bind(customerId.trim(), addressId.trim())
    .first<RawAddressRow>();

  return row ? mapAddressRow(row) : null;
}

export async function createSavedAddress(
  db: D1Database,
  customerId: string,
  input: SaveAddressInput,
  now = new Date().toISOString(),
): Promise<SavedAddress> {
  const trimmedCustomer = customerId.trim();
  const label = input.label.trim();
  const recipientName = input.recipientName.trim();
  const contactPhone = input.contactPhone.trim();
  const streetDetails = input.streetDetails?.trim() || null;
  const deliveryNote = input.deliveryNote?.trim() || null;

  if (!label || !recipientName || contactPhone.length < 5) {
    throw new Error("invalid_address_fields");
  }

  const locality = await assertActiveLocality(db, input.localityId);
  const id = makeAddressId();

  await db
    .prepare(
      `INSERT INTO customer_addresses
         (id, customer_id, label, recipient_name, contact_phone, locality_id, street_details, delivery_note, is_default, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
    )
    .bind(
      id,
      trimmedCustomer,
      label,
      recipientName,
      contactPhone,
      locality.id,
      streetDetails,
      deliveryNote,
      now,
      now,
    )
    .run();

  return {
    id,
    customerId: trimmedCustomer,
    label,
    recipientName,
    contactPhone,
    maskedPhone: maskPhoneForPreview(contactPhone),
    localityId: locality.id,
    localityLabelTj: locality.labelTj,
    localityLabelRu: locality.labelRu,
    streetDetails,
    deliveryNote,
    isDefault: false,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateSavedAddress(
  db: D1Database,
  customerId: string,
  addressId: string,
  input: UpdateAddressInput,
  now = new Date().toISOString(),
): Promise<SavedAddress | null> {
  const existing = await getSavedAddress(db, customerId, addressId);
  if (!existing) {
    return null;
  }

  const nextLabel = input.label !== undefined ? input.label.trim() : existing.label;
  const nextRecipient =
    input.recipientName !== undefined ? input.recipientName.trim() : existing.recipientName;
  const nextPhone =
    input.contactPhone !== undefined ? input.contactPhone.trim() : existing.contactPhone;
  const nextLocalityId =
    input.localityId !== undefined ? input.localityId.trim() : existing.localityId;
  const nextStreet =
    input.streetDetails !== undefined
      ? input.streetDetails?.trim() || null
      : existing.streetDetails;
  const nextNote =
    input.deliveryNote !== undefined
      ? input.deliveryNote?.trim() || null
      : existing.deliveryNote;

  if (!nextLabel || !nextRecipient || nextPhone.length < 5) {
    throw new Error("invalid_address_fields");
  }

  const locality = await assertActiveLocality(db, nextLocalityId);

  const res = await db
    .prepare(
      `UPDATE customer_addresses
       SET label = ?,
           recipient_name = ?,
           contact_phone = ?,
           locality_id = ?,
           street_details = ?,
           delivery_note = ?,
           revision = revision + 1,
           updated_at = ?
       WHERE id = ? AND customer_id = ?`,
    )
    .bind(
      nextLabel,
      nextRecipient,
      nextPhone,
      locality.id,
      nextStreet,
      nextNote,
      now,
      existing.id,
      existing.customerId,
    )
    .run();

  if ((res.meta.changes ?? 0) === 0) {
    return null;
  }

  if (existing.isDefault) {
    await db
      .prepare(
        `UPDATE customer_profile_preferences
         SET default_locality_id = ?, updated_at = ?
         WHERE customer_id = ? AND default_address_id = ?`,
      )
      .bind(locality.id, now, existing.customerId, existing.id)
      .run();
  }

  return getSavedAddress(db, existing.customerId, existing.id);
}

export async function deleteSavedAddress(
  db: D1Database,
  customerId: string,
  addressId: string,
  now = new Date().toISOString(),
): Promise<{ deleted: boolean }> {
  const existing = await getSavedAddress(db, customerId, addressId);
  if (!existing) {
    return { deleted: false };
  }

  const statements: D1PreparedStatement[] = [];
  if (existing.isDefault) {
    statements.push(
      db
        .prepare(
          `UPDATE customer_profile_preferences
           SET default_address_id = NULL,
               default_revision = default_revision + 1,
               updated_at = ?
           WHERE customer_id = ? AND default_address_id = ?`,
        )
        .bind(now, existing.customerId, existing.id),
    );
  }
  statements.push(
    db
      .prepare("DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?")
      .bind(existing.id, existing.customerId),
  );

  const results = await db.batch(statements);
  const deleteResult = results[results.length - 1];
  return { deleted: (deleteResult?.meta.changes ?? 0) > 0 };
}

export async function setDefaultAddress(
  db: D1Database,
  customerId: string,
  addressId: string,
  expectedDefaultRevision: number,
  now = new Date().toISOString(),
): Promise<DefaultEditOutcome> {
  const trimmedCustomer = customerId.trim();
  const target = await getSavedAddress(db, trimmedCustomer, addressId);
  if (!target) {
    throw new Error("address_not_found");
  }

  await ensurePreferencesRow(db, trimmedCustomer, now);
  const nextRevision = expectedDefaultRevision + 1;

  // Atomic CAS batch: the preferences row advances only if default_revision
  // matches expectedDefaultRevision. Subsequent address flag updates are gated
  // on the exact winning revision and default_address_id so a losing race
  // commits zero changes.
  const results = await db.batch([
    db
      .prepare(
        `UPDATE customer_profile_preferences
         SET default_locality_id = ?,
             default_address_id = ?,
             default_revision = default_revision + 1,
             updated_at = ?
         WHERE customer_id = ? AND default_revision = ?`,
      )
      .bind(target.localityId, target.id, now, trimmedCustomer, expectedDefaultRevision),
    db
      .prepare(
        `UPDATE customer_addresses
         SET is_default = 0
         WHERE customer_id = ?
           AND is_default = 1
           AND id <> ?
           AND EXISTS (
             SELECT 1 FROM customer_profile_preferences
             WHERE customer_id = ?
               AND default_revision = ?
               AND default_address_id = ?
           )`,
      )
      .bind(trimmedCustomer, target.id, trimmedCustomer, nextRevision, target.id),
    db
      .prepare(
        `UPDATE customer_addresses
         SET is_default = 1, updated_at = ?
         WHERE customer_id = ?
           AND id = ?
           AND EXISTS (
             SELECT 1 FROM customer_profile_preferences
             WHERE customer_id = ?
               AND default_revision = ?
               AND default_address_id = ?
           )`,
      )
      .bind(now, trimmedCustomer, target.id, trimmedCustomer, nextRevision, target.id),
  ]);

  const casChanges = results[0]?.meta.changes ?? 0;
  if (casChanges === 1) {
    return {
      outcome: "applied",
      defaultRevision: nextRevision,
      defaultLocalityId: target.localityId,
      defaultAddressId: target.id,
    };
  }

  const current = await getProfilePreferences(db, trimmedCustomer);
  return {
    outcome: "conflict",
    currentRevision: current.defaultRevision,
    defaultLocalityId: current.defaultLocalityId,
    defaultAddressId: current.defaultAddressId,
  };
}

export async function setDefaultLocality(
  db: D1Database,
  customerId: string,
  localityId: string,
  expectedDefaultRevision: number,
  now = new Date().toISOString(),
): Promise<DefaultEditOutcome> {
  const trimmedCustomer = customerId.trim();
  const locality = await assertActiveLocality(db, localityId);

  await ensurePreferencesRow(db, trimmedCustomer, now);
  const nextRevision = expectedDefaultRevision + 1;

  // Allows saving a single default locality preference alone (without forcing a
  // residential street address, e.g., for warehouse pickup).
  const results = await db.batch([
    db
      .prepare(
        `UPDATE customer_profile_preferences
         SET default_locality_id = ?,
             default_address_id = NULL,
             default_revision = default_revision + 1,
             updated_at = ?
         WHERE customer_id = ? AND default_revision = ?`,
      )
      .bind(locality.id, now, trimmedCustomer, expectedDefaultRevision),
    db
      .prepare(
        `UPDATE customer_addresses
         SET is_default = 0
         WHERE customer_id = ?
           AND is_default = 1
           AND EXISTS (
             SELECT 1 FROM customer_profile_preferences
             WHERE customer_id = ?
               AND default_revision = ?
               AND default_address_id IS NULL
               AND default_locality_id = ?
           )`,
      )
      .bind(trimmedCustomer, trimmedCustomer, nextRevision, locality.id),
  ]);

  const casChanges = results[0]?.meta.changes ?? 0;
  if (casChanges === 1) {
    return {
      outcome: "applied",
      defaultRevision: nextRevision,
      defaultLocalityId: locality.id,
      defaultAddressId: null,
    };
  }

  const current = await getProfilePreferences(db, trimmedCustomer);
  return {
    outcome: "conflict",
    currentRevision: current.defaultRevision,
    defaultLocalityId: current.defaultLocalityId,
    defaultAddressId: current.defaultAddressId,
  };
}

export async function captureAcceptedOrderAddressSnapshot(
  db: D1Database,
  customerId: string,
  orderId: string,
  addressId: string,
  now = new Date().toISOString(),
): Promise<AcceptedOrderAddressSnapshot> {
  const address = await getSavedAddress(db, customerId, addressId);
  if (!address) {
    throw new Error("address_not_found");
  }

  await db
    .prepare(
      `INSERT INTO accepted_order_address_snapshots
         (order_id, customer_id, source_address_id, label, recipient_name, contact_phone, locality_id, locality_label_tj, locality_label_ru, street_details, delivery_note, captured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      orderId.trim(),
      address.customerId,
      address.id,
      address.label,
      address.recipientName,
      address.contactPhone,
      address.localityId,
      address.localityLabelTj,
      address.localityLabelRu,
      address.streetDetails,
      address.deliveryNote,
      now,
    )
    .run();

  return {
    orderId: orderId.trim(),
    customerId: address.customerId,
    sourceAddressId: address.id,
    label: address.label,
    recipientName: address.recipientName,
    contactPhone: address.contactPhone,
    maskedPhone: maskPhoneForPreview(address.contactPhone),
    localityId: address.localityId,
    localityLabelTj: address.localityLabelTj,
    localityLabelRu: address.localityLabelRu,
    streetDetails: address.streetDetails,
    deliveryNote: address.deliveryNote,
    capturedAt: now,
  };
}

export async function getAcceptedOrderAddressSnapshot(
  db: D1Database,
  customerId: string,
  orderId: string,
): Promise<AcceptedOrderAddressSnapshot | null> {
  const row = await db
    .prepare(
      `SELECT
         order_id,
         customer_id,
         source_address_id,
         label,
         recipient_name,
         contact_phone,
         locality_id,
         locality_label_tj,
         locality_label_ru,
         street_details,
         delivery_note,
         captured_at
       FROM accepted_order_address_snapshots
       WHERE customer_id = ? AND order_id = ?`,
    )
    .bind(customerId.trim(), orderId.trim())
    .first<{
      order_id: string;
      customer_id: string;
      source_address_id: string | null;
      label: string;
      recipient_name: string;
      contact_phone: string;
      locality_id: string;
      locality_label_tj: string;
      locality_label_ru: string;
      street_details: string | null;
      delivery_note: string | null;
      captured_at: string;
    }>();

  if (!row) {
    return null;
  }

  return {
    orderId: row.order_id,
    customerId: row.customer_id,
    sourceAddressId: row.source_address_id,
    label: row.label,
    recipientName: row.recipient_name,
    contactPhone: row.contact_phone,
    maskedPhone: maskPhoneForPreview(row.contact_phone),
    localityId: row.locality_id,
    localityLabelTj: row.locality_label_tj,
    localityLabelRu: row.locality_label_ru,
    streetDetails: row.street_details,
    deliveryNote: row.delivery_note,
    capturedAt: row.captured_at,
  };
}
