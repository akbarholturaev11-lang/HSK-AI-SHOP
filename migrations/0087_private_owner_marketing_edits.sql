-- A07.3 canonical private material text, still no provider connection/schedule.
ALTER TABLE marketing_materials ADD COLUMN last_operation_key TEXT NOT NULL DEFAULT 'legacy-material';
ALTER TABLE marketing_materials ADD COLUMN shop_private_draft INTEGER NOT NULL DEFAULT 0 CHECK (shop_private_draft IN (0,1));
CREATE TRIGGER shop_private_material_must_remain_draft BEFORE UPDATE ON marketing_materials
WHEN OLD.shop_private_draft = 1 AND (NEW.shop_private_draft<>1 OR NEW.state<>'DRAFT' OR NEW.destination_id IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'shop_private_material_must_remain_draft'); END;
CREATE TRIGGER shop_private_material_product_is_published BEFORE INSERT ON material_products
WHEN EXISTS(SELECT 1 FROM marketing_materials m WHERE m.id=NEW.material_id AND m.shop_private_draft=1)
 AND NOT EXISTS(SELECT 1 FROM products p WHERE p.id=NEW.product_id AND p.scope='educational' AND p.status='PUBLISHED')
BEGIN SELECT RAISE(ABORT,'shop_private_material_product_not_eligible'); END;
