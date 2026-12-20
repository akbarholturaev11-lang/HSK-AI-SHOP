-- A07.2 real product compatibility control; not a new ranking algorithm
-- or a customer profile. Existing legacy links keep their historical shape.
ALTER TABLE complementary_product_links ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE complementary_product_links ADD COLUMN last_operation_key TEXT NOT NULL DEFAULT 'legacy-link';
CREATE TABLE owner_reviewed_complementary_links (
  id TEXT PRIMARY KEY,
  link_id TEXT NOT NULL REFERENCES complementary_product_links(id),
  link_revision INTEGER NOT NULL,
  relation_kind TEXT NOT NULL,
  evidence_ref TEXT NOT NULL REFERENCES evidence_objects(id),
  reviewed_by TEXT NOT NULL REFERENCES operators(id),
  UNIQUE(link_id,link_revision)
);
CREATE TRIGGER owner_complementary_link_gate BEFORE INSERT ON owner_reviewed_complementary_links
WHEN NOT EXISTS (
  SELECT 1 FROM complementary_product_links c JOIN products a ON a.id=c.source_product_id AND a.status='PUBLISHED'
  JOIN products b ON b.id=c.complementary_product_id AND b.status='PUBLISHED'
  JOIN evidence_objects e ON e.id=NEW.evidence_ref AND e.kind='supplier_document' AND e.owner_kind='owner' AND e.owner_ref=NEW.reviewed_by
  WHERE c.id=NEW.link_id AND c.active=1 AND c.revision=NEW.link_revision AND c.relation_kind=NEW.relation_kind
    AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state='OPEN' AND q.ref_type='evidence' AND q.ref_id=e.id)
) BEGIN SELECT RAISE(ABORT,'owner_complementary_link_gate'); END;
CREATE TRIGGER owner_complementary_link_no_update BEFORE UPDATE ON owner_reviewed_complementary_links
BEGIN SELECT RAISE(ABORT,'owner_reviewed_complementary_links is append-only'); END;
CREATE TRIGGER owner_complementary_link_no_delete BEFORE DELETE ON owner_reviewed_complementary_links
BEGIN SELECT RAISE(ABORT,'owner_reviewed_complementary_links is append-only'); END;
CREATE VIEW currently_reviewed_complementary_links AS
SELECT l.id FROM complementary_product_links l JOIN owner_reviewed_complementary_links r ON r.link_id=l.id
 AND r.link_revision=l.revision AND r.relation_kind=l.relation_kind
JOIN evidence_objects e ON e.id=r.evidence_ref AND e.kind='supplier_document' AND e.owner_kind='owner' AND e.owner_ref=r.reviewed_by
WHERE l.active=1 AND NOT EXISTS (SELECT 1 FROM recovery_quarantine q WHERE q.state='OPEN' AND q.ref_type='evidence' AND q.ref_id=e.id);
