-- S04.01e: separate private inquiry purpose in the canonical evidence table.
-- Keep the legacy physical kind constraint and all dependent foreign keys.
-- A marked row is never a catalog listing capture in the evidence API.
ALTER TABLE evidence_objects ADD COLUMN custom_reference_intent_key TEXT;
ALTER TABLE evidence_objects ADD COLUMN custom_reference_expires_at TEXT CHECK (
  (custom_reference_expires_at IS NULL AND custom_reference_intent_key IS NULL)
  OR (custom_reference_intent_key IS NOT NULL AND kind = 'listing_capture' AND owner_kind = 'customer'
    AND length(custom_reference_intent_key) BETWEEN 8 AND 128
    AND custom_reference_intent_key NOT GLOB '*[^A-Za-z0-9_.:-]*'
    AND content_type IN ('image/jpeg', 'image/png', 'image/webp')
    AND julianday(custom_reference_expires_at) IS NOT NULL
    AND julianday(custom_reference_expires_at) > julianday(created_at))
);
CREATE INDEX evidence_custom_reference_expiry ON evidence_objects (custom_reference_expires_at, id)
  WHERE custom_reference_intent_key IS NOT NULL;

CREATE TRIGGER evidence_custom_reference_guard BEFORE INSERT ON evidence_objects
WHEN NEW.custom_reference_intent_key IS NOT NULL
  AND (NOT EXISTS (SELECT 1 FROM customers c
      WHERE c.id = NEW.owner_ref AND c.status = 'active' AND c.acknowledged_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM shop_pauses p WHERE p.id = 'new_orders' AND p.active = 1)
    OR EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = NEW.owner_ref AND o.intent_key = NEW.custom_reference_intent_key)
    OR (SELECT COUNT(*) FROM evidence_objects e
        WHERE e.owner_kind = 'customer' AND e.owner_ref = NEW.owner_ref
          AND e.custom_reference_intent_key = NEW.custom_reference_intent_key
          AND e.custom_reference_expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')) >= 8)
BEGIN
  SELECT RAISE(ABORT, 'custom_reference_not_open');
END;

CREATE TRIGGER evidence_custom_reference_immutable BEFORE UPDATE OF
  custom_reference_intent_key, custom_reference_expires_at ON evidence_objects
WHEN OLD.custom_reference_intent_key IS NOT NEW.custom_reference_intent_key
  OR OLD.custom_reference_expires_at IS NOT NEW.custom_reference_expires_at
BEGIN
  SELECT RAISE(ABORT, 'custom_reference_purpose_immutable');
END;
