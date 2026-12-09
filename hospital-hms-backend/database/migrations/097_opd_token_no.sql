-- 097: OPD slip Token # saved on the slip (owner, 2026-12-09).
-- The token used to be worked out at PRINT time ("this doctor's slips today
-- so far"), so two slips saved together got the same token and a reprint
-- showed a bigger, different one. Now it is given in the save itself, under
-- a lock per doctor per business day (08:00 PKT → 07:59:59 next morning),
-- and kept here; print and reprint show it as saved.
-- tokenDoctorId = the doctor the token counts on (the slip's first doctor).
-- Old slips stay NULL — their reprint shows their own place in that day.
-- New columns only; no existing row changes. Safe to run again.

ALTER TABLE "ClinicOpdVisit"
  ADD COLUMN IF NOT EXISTS "tokenNo"       INTEGER,
  ADD COLUMN IF NOT EXISTS "tokenDoctorId" INTEGER;

CREATE INDEX IF NOT EXISTS "ClinicOpdVisit_tokenDoctorId_createdAt_idx"
  ON "ClinicOpdVisit" ("tokenDoctorId", "createdAt");
