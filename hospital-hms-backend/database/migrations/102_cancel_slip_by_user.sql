-- 102: Cancel Slip — who cancelled, by login id (owner, 2026-12-16).
-- A cancelled cash slip comes off the handover of the cashier who CANCELLED
-- it (they paid the money back), at the time it was cancelled — not off the
-- maker's window only. Until now a cancel after the maker's handover, or a
-- cancel by another cashier, came off nobody's handover (or the wrong one).
-- cancelledBy keeps the name as before; this adds the user id. Old cancelled
-- slips stay NULL and keep the old handover rule (left out of the maker's
-- cash). New column only, no data change. Safe to run again.

ALTER TABLE "ClinicOpdVisit"
  ADD COLUMN IF NOT EXISTS "cancelledByUserId" TEXT;

ALTER TABLE "ClinicAntenatal"
  ADD COLUMN IF NOT EXISTS "cancelledByUserId" TEXT;
