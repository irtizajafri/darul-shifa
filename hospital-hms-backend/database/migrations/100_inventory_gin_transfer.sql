-- 100: Inventory → GIN Transfer (owner, 2026-12-12).
-- A GIN issued on the wrong Admission # is moved to the right one: the GIN
-- (and, ticked, the other GINs of its GD on the same patient), its bill
-- lines and any return (MRN) lines leave the wrong patient's bill and land on
-- the right one. Stock does not move. Every transfer is kept here — who, when,
-- from which admission to which, the amount and the reason. New table only;
-- no existing row changes. Safe to run again.

CREATE TABLE IF NOT EXISTS "InventoryGINTransfer" (
  "id"                  SERIAL        PRIMARY KEY,
  "ginId"               INTEGER       NOT NULL,
  "ginCode"             TEXT          NOT NULL,
  -- Every GIN moved in this transfer (the picked one + same-GD siblings):
  -- [{ id, code }]
  "ginsJson"            JSONB,
  "gdHeaderId"          INTEGER,
  "fromAdmissionNumber" TEXT          NOT NULL,
  "fromPatientName"     TEXT,
  "toAdmissionNumber"   TEXT          NOT NULL,
  "toPatientName"       TEXT,
  -- Net bill amount moved (sale lines minus return lines).
  "amount"              DECIMAL(12,2) NOT NULL DEFAULT 0,
  "reason"              TEXT          NOT NULL,
  "warningsJson"        JSONB,
  "createdByUserId"     TEXT,
  "createdByName"       TEXT,
  "createdAt"           TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "InventoryGINTransfer_ginId_idx" ON "InventoryGINTransfer" ("ginId");
CREATE INDEX IF NOT EXISTS "InventoryGINTransfer_createdAt_idx" ON "InventoryGINTransfer" ("createdAt");
