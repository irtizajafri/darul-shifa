-- 098: Cashier Handover — Opening Balance + non-cash (owner, 2026-12-09).
-- At the start of a shift the cashier saves an Opening Balance: the cash and
-- the "parchiyan" (expense chits the previous shift paid from the drawer)
-- they took over. A handover can't be saved without one. At handover the
-- cashier enters the parchiyan still held; the drawer should then have
--   opening cash + opening parchiyan − parchiyan now + Net Cash
-- (a chit settled = its amount back in cash), and the note count is checked
-- against that. CC / JazzCash / Online taken are shown and kept too, never
-- added to cash. New table + new columns only; no existing row changes.
-- Safe to run again.

CREATE TABLE IF NOT EXISTS "ClinicShiftOpening" (
  "id"               SERIAL        PRIMARY KEY,
  "userId"           TEXT          NOT NULL,
  "userName"         TEXT,
  "openingCash"      DECIMAL(12,2) NOT NULL DEFAULT 0,
  "openingParchiyan" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "handoverId"       INTEGER,       -- the handover that closed this shift
  "createdAt"        TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ClinicShiftOpening_userId_createdAt_idx"
  ON "ClinicShiftOpening" ("userId", "createdAt");

ALTER TABLE "ClinicHandover"
  ADD COLUMN IF NOT EXISTS "openingCash"      DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "openingParchiyan" DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "closingParchiyan" DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "expectedCash"     DECIMAL(12,2),
  ADD COLUMN IF NOT EXISTS "nonCashJson"      JSONB;
