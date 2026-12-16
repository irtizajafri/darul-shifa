-- 106: Al Shifa Hospital Pharmacy → Provisional Bill (owner, 2026-12-16).
-- A GIN issued against an Admission # now makes, in the same save, the same
-- Outside Store line on the Provisional Bill that staff type by hand today
-- (store "AL SHIFA HOSPITAL PHARMACY"). From there the hand-typed flow is
-- unchanged: Bill Amount, Panel Billing, the Discharge Bill's store row,
-- the Medicine Bill Report, delete. Typing by hand still works as before.
-- An accepted MRN adds a minus "Return:" line for each returned GIN line
-- that is still on the bill (GINs from before this were never billed, so
-- their returns add nothing).
--   sourceGinItemId / sourceMrnItemId — the GIN / MRN line a Provisional
--     line was made from (both NULL = typed by hand). Unique, so one GIN /
--     MRN line never makes two. If the GIN / MRN line is ever deleted the
--     bill line stays (SET NULL).
--   PharmacyGIN.billedAt — when the GIN's lines went onto the Provisional
--     Bill (at save; older GINs by migration 107). Set = never again, so a
--     line staff deleted doesn't come back.
-- Columns only; safe to re-run.

ALTER TABLE "ClinicProvisionalPharmacyItem" ADD COLUMN IF NOT EXISTS "sourceGinItemId" INTEGER;
ALTER TABLE "ClinicProvisionalPharmacyItem" ADD COLUMN IF NOT EXISTS "sourceMrnItemId" INTEGER;
ALTER TABLE "PharmacyGIN" ADD COLUMN IF NOT EXISTS "billedAt" TIMESTAMP(3);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClinicProvisionalPharmacyItem_sourceGinItemId_fkey') THEN
    ALTER TABLE "ClinicProvisionalPharmacyItem"
      ADD CONSTRAINT "ClinicProvisionalPharmacyItem_sourceGinItemId_fkey"
      FOREIGN KEY ("sourceGinItemId") REFERENCES "PharmacyGINItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClinicProvisionalPharmacyItem_sourceMrnItemId_fkey') THEN
    ALTER TABLE "ClinicProvisionalPharmacyItem"
      ADD CONSTRAINT "ClinicProvisionalPharmacyItem_sourceMrnItemId_fkey"
      FOREIGN KEY ("sourceMrnItemId") REFERENCES "PharmacyMRNItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "ClinicProvisionalPharmacyItem_sourceGinItemId_key" ON "ClinicProvisionalPharmacyItem"("sourceGinItemId");
CREATE UNIQUE INDEX IF NOT EXISTS "ClinicProvisionalPharmacyItem_sourceMrnItemId_key" ON "ClinicProvisionalPharmacyItem"("sourceMrnItemId");
