-- 095: Bill Head print order (owner, 2026-12-05).
-- The printed Medical Bill (Provisional Bill) and Discharge Bill list their
-- rows in this order — set with the up/down arrows on Clinic → Parameters →
-- Bill Heads → "Print Order" (e.g. Package 01 first, then Consultant Visit
-- Normal). Empty (NULL, the default) = no place set: such rows keep their
-- old order after the arranged ones. Only the print uses it; amounts and
-- the bill screens are unchanged. Panel Billing keeps its own panelSortOrder.
-- Safe to run again.

ALTER TABLE "ClinicBillHead"
  ADD COLUMN IF NOT EXISTS "billPrintOrder" INTEGER;
