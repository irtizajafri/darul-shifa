-- 099: Cashier Handover — Temporary Slips (owner, 2026-12-10).
-- Under Petty Cash the cashier can write the amount of the temporary slips
-- handed over with it (one amount, optional). It is printed on the handover
-- slip under Petty Cash and is not part of the note count. New column only;
-- no existing row changes (old handovers stay NULL). Safe to run again.

ALTER TABLE "ClinicHandover"
  ADD COLUMN IF NOT EXISTS "temporarySlips" DECIMAL(12,2);
