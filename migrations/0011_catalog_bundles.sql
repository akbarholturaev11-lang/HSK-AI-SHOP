-- Step 4.3. Versioned bundle composition (PLAN S06.01c; catalog row
-- "bundle_components" of the S13.01 data dictionary).
--
-- A separately sellable kit is a canonical SKU whose composition lists
-- existing exact component SKUs with positive whole quantities. Each change
-- is a new composition version; older versions never change, so an accepted
-- order keeps the composition and cost it was accepted with.
--
-- skus.bundle_version names the current version (NULL for an ordinary SKU)
-- and moves under the SKU's revision guard.
--
-- Kits are one level deep: a component is never itself a kit, and a SKU that
-- has been a component never becomes a kit. That rules out self-reference and
-- every cycle without a graph search.
--
-- Nothing here is stock. Possible assembly is derived from free component
-- units (backend/src/catalog/bundles.ts); physically packed kits move
-- component units through the inventory journal in task 13.2.
ALTER TABLE skus ADD COLUMN bundle_version INTEGER CHECK (bundle_version IS NULL OR bundle_version >= 1);

CREATE TABLE bundle_components (
  bundle_sku_id TEXT NOT NULL REFERENCES skus (id),
  composition_version INTEGER NOT NULL CHECK (composition_version >= 1),
  component_sku_id TEXT NOT NULL REFERENCES skus (id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
  set_by TEXT NOT NULL CHECK (length(set_by) BETWEEN 1 AND 160),
  set_at TEXT NOT NULL,
  PRIMARY KEY (bundle_sku_id, composition_version, component_sku_id),
  CHECK (bundle_sku_id <> component_sku_id)
);

CREATE INDEX bundle_components_by_component ON bundle_components (component_sku_id);

CREATE TRIGGER bundle_components_one_level
BEFORE INSERT ON bundle_components
WHEN EXISTS (SELECT 1 FROM bundle_components WHERE bundle_sku_id = NEW.component_sku_id)
  OR EXISTS (SELECT 1 FROM bundle_components WHERE component_sku_id = NEW.bundle_sku_id)
BEGIN
  SELECT RAISE(ABORT, 'bundle_nesting');
END;

CREATE TRIGGER bundle_components_no_update
BEFORE UPDATE ON bundle_components
BEGIN
  SELECT RAISE(ABORT, 'bundle_components_append_only');
END;

CREATE TRIGGER bundle_components_no_delete
BEFORE DELETE ON bundle_components
BEGIN
  SELECT RAISE(ABORT, 'bundle_components_append_only');
END;
