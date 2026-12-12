-- 101: OT Register — Anaesthesia Type (owner, 2026-12-12).
-- Once an Anaesthesiologist is picked on Clinic → Transactions → OT Register,
-- the type is asked too: General, Spinal or Local. The OT Register Report
-- shows it and can filter by it (Surgery / Procedure Information already
-- keeps its own anesthesiaType). New column only; existing and imported
-- entries stay NULL (shown as "—"). Safe to run again.

ALTER TABLE "ClinicOtRegister"
  ADD COLUMN IF NOT EXISTS "anaesthesiaType" TEXT;
