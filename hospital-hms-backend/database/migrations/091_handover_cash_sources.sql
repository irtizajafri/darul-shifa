-- 091: Cashier Handover counts every cash a cashier takes (owner, 2026-12-03),
-- not only OPD cash slips: admission advance, Admission Receiving (incl.
-- Cash Pending), Antenatal and Receive Balance Slip too. For that each
-- receipt must record WHO took it. ClinicAdmission already has
-- createdByUserId / createdByName; these three did not.
--
-- All new columns are nullable; old rows are NOT backfilled (who took them
-- was never recorded) — the Handover screen shows such cash on its own
-- "no name" line instead of putting it on any cashier.
-- cashBreakdownJson keeps a handover's five parts; totalCash stays the grand
-- total so History and old reprints are unchanged.
-- Safe to run again.

ALTER TABLE "ClinicAdmissionPayment"
  ADD COLUMN IF NOT EXISTS "createdByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "createdByName"   TEXT;

ALTER TABLE "ClinicAntenatal"
  ADD COLUMN IF NOT EXISTS "createdByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "createdByName"   TEXT;

ALTER TABLE "ClinicOpdBalancePayment"
  ADD COLUMN IF NOT EXISTS "createdByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "createdByName"   TEXT;

ALTER TABLE "ClinicHandover"
  ADD COLUMN IF NOT EXISTS "cashBreakdownJson" JSONB;
