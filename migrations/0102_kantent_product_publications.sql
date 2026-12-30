-- Durable public product publication sequence for Kantent's lightweight poll.
-- Backfill currently published educational products; no changes to catalog rows.
CREATE TABLE kantent_product_publications (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision >= 1),
  UNIQUE(product_id, revision)
);
INSERT INTO kantent_product_publications(product_id, revision)
SELECT id, revision FROM products
WHERE status = 'PUBLISHED' AND scope = 'educational' ORDER BY id;

-- All publication paths, including owner and agent saves, write atomically.
CREATE TRIGGER kantent_product_published_insert AFTER INSERT ON products
WHEN NEW.status = 'PUBLISHED' AND NEW.scope = 'educational'
BEGIN
  INSERT OR IGNORE INTO kantent_product_publications(product_id, revision) VALUES(NEW.id, NEW.revision);
END;
CREATE TRIGGER kantent_product_published_update AFTER UPDATE OF status ON products
WHEN OLD.status <> 'PUBLISHED' AND NEW.status = 'PUBLISHED' AND NEW.scope = 'educational'
BEGIN
  INSERT OR IGNORE INTO kantent_product_publications(product_id, revision) VALUES(NEW.id, NEW.revision);
END;
