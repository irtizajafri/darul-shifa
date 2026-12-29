-- 113: Panel Slip medicine follows the slip onto the admission (owner,
-- 2026-12-28: "move") — Al Shifa Pharmacy (Pharmacy*) and the Hospital Store
-- / FAIR PRICE (Inventory GD / GIN / MRN, whose Sales Invoice lines move from
-- 'panel_opd' to 'admission').
-- When a Panel Slip is linked to an admission — Admit # + Adjust Payment on
-- the slip, the same rule that puts its tests on the Provisional Bill — the
-- slip's GD / GIN / MRN rows are moved onto that Admission # (their GIN lines
-- go onto the Provisional Bill like an admission GIN's). movedFromSlipNo
-- keeps the slip they came from, so they can follow the slip again (another
-- admission, or back to the slip when the link is removed) and the screens
-- can show "from Slip #".
-- New columns only, no data change. Safe to run again. Rows already on a
-- linked slip are moved by 114 (dry run first).

ALTER TABLE "PharmacyGD"  ADD COLUMN IF NOT EXISTS "movedFromSlipNo" TEXT;
ALTER TABLE "PharmacyGIN" ADD COLUMN IF NOT EXISTS "movedFromSlipNo" TEXT;
ALTER TABLE "PharmacyMRN" ADD COLUMN IF NOT EXISTS "movedFromSlipNo" TEXT;

CREATE INDEX IF NOT EXISTS "PharmacyGD_movedFromSlipNo_idx"  ON "PharmacyGD"("movedFromSlipNo");
CREATE INDEX IF NOT EXISTS "PharmacyGIN_movedFromSlipNo_idx" ON "PharmacyGIN"("movedFromSlipNo");
CREATE INDEX IF NOT EXISTS "PharmacyMRN_movedFromSlipNo_idx" ON "PharmacyMRN"("movedFromSlipNo");

-- Inventory (Hospital Store / FAIR PRICE), the same way.
ALTER TABLE "InventoryGDHeader" ADD COLUMN IF NOT EXISTS "movedFromSlipNo" TEXT;
ALTER TABLE "InventoryGIN"      ADD COLUMN IF NOT EXISTS "movedFromSlipNo" TEXT;
ALTER TABLE "InventoryMRN"      ADD COLUMN IF NOT EXISTS "movedFromSlipNo" TEXT;

CREATE INDEX IF NOT EXISTS "InventoryGDHeader_movedFromSlipNo_idx" ON "InventoryGDHeader"("movedFromSlipNo");
CREATE INDEX IF NOT EXISTS "InventoryGIN_movedFromSlipNo_idx"      ON "InventoryGIN"("movedFromSlipNo");
CREATE INDEX IF NOT EXISTS "InventoryMRN_movedFromSlipNo_idx"      ON "InventoryMRN"("movedFromSlipNo");
