-- Step 4.4. LakLak link-out destination for the public offer projection
-- (PLAN S01.03, S11.02a; offers row "destination_ref?" of the S13.01 data
-- dictionary). LakLak owns checkout, so the Shop only links out to the
-- verified listing. A China offer has no outside destination: its action is
-- the Shop's own preorder checkout.
ALTER TABLE offers ADD COLUMN destination_ref TEXT CHECK (
  destination_ref IS NULL
  OR (channel = 'laklak' AND destination_ref GLOB 'https://?*' AND length(destination_ref) <= 2048)
);
