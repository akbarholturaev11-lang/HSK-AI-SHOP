-- What buyers read in place of a variant's long attribute values: one short
-- name per attribute in Tajik and Russian, {"set":{"tj":"кабуд","ru":"голубой"}}.
-- variant_key and variant_attributes stay the identity that orders, supplier
-- sources and history point to; NULL shows the attribute values themselves.
-- PLAN S04.01c, S06.01e.
ALTER TABLE skus ADD COLUMN variant_names TEXT CHECK (variant_names IS NULL OR (json_valid(variant_names) AND json_type(variant_names) = 'object' AND length(variant_names) <= 2048));
