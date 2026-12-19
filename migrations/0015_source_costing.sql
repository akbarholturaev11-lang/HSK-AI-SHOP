-- Step 5.3. Source price basis, temporary coupon separation and 12/24h
-- periodic verification scheduling (PLAN S06.04a, S01.04).
--
-- Rules enforced at schema level:
--   - price_basis distinguishes normally payable non-discounted exact-SKU
--     prices ('normal_payable') from listing minimums ('listing_minimum'),
--     temporary-discount-only prices ('discounted_only') and unverified
--     reference prices ('reference_unverified').
--   - temporary_coupon_price_minor stores an observed temporary coupon or
--     promo price separately so prospective costing always uses the durable
--     normally payable source_price_minor, and temporary coupon changes alone
--     do not create a material source revision.
--   - monitor_interval_hours allows owner-configurable 12h or 24h periodic
--     checks (NULL = monitoring disabled).
ALTER TABLE supplier_sources
  ADD COLUMN price_basis TEXT NOT NULL DEFAULT 'normal_payable'
  CHECK (price_basis IN ('normal_payable', 'listing_minimum', 'discounted_only', 'reference_unverified'));

ALTER TABLE supplier_sources
  ADD COLUMN temporary_coupon_price_minor INTEGER
  CHECK (temporary_coupon_price_minor IS NULL OR temporary_coupon_price_minor > 0);

ALTER TABLE supplier_sources
  ADD COLUMN monitor_interval_hours INTEGER
  CHECK (monitor_interval_hours IS NULL OR monitor_interval_hours IN (12, 24));
