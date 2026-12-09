-- 096: Panel Billing → Laboratory popup → Result / Print (owner, 2026-12-08).
-- A lab report for the Laboratory items added on a panel bill (Admission # or
-- Slip #), one report per bill per date, printed in the department-wise lab
-- format. Serial # and results are typed by hand; test lines, units and
-- reference ranges are read from Laboratories → Setup.
-- Kept apart from everything else: Laboratories results, Lab Billing
-- (PanelLab* tables) and clinic slips are never read for results or written.
-- Bills are only read. New tables only — no existing table or row changes.
-- Safe to run again.

-- One per bill per date: the hand-typed Serial # and print count.
CREATE TABLE IF NOT EXISTS "PanelBillLabReport" (
  "id"            SERIAL       PRIMARY KEY,
  "sourceType"    TEXT         NOT NULL,           -- 'admission' | 'opd'
  "parentId"      INTEGER      NOT NULL,           -- ClinicAdmission.id | ClinicOpdVisit.id
  "reportDay"     TEXT         NOT NULL,           -- YYYY-MM-DD (PKT), the items' date
  "serialNo"      TEXT,
  "printCount"    INTEGER      NOT NULL DEFAULT 0,
  "createdByName" TEXT,
  "updatedByName" TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "PanelBillLabReport_sourceType_parentId_reportDay_key"
  ON "PanelBillLabReport" ("sourceType", "parentId", "reportDay");

-- One per bill item (ClinicPanelBillingItem / ClinicPanelOpdBillingItem id),
-- so a result follows its item when the item's date is moved. "values" is
-- the report rows as saved (name, unit, range, typed value, H/L), so a
-- reprint shows the report as it was saved.
CREATE TABLE IF NOT EXISTS "PanelBillLabResult" (
  "id"            SERIAL       PRIMARY KEY,
  "sourceType"    TEXT         NOT NULL,           -- 'admission' | 'opd'
  "itemId"        INTEGER      NOT NULL,
  "parentId"      INTEGER      NOT NULL,
  "subDeptId"     INTEGER,
  "testName"      TEXT         NOT NULL,
  "remarks"       TEXT,
  "values"        JSONB        NOT NULL DEFAULT '[]'::jsonb,
  "enteredByName" TEXT,
  "updatedByName" TEXT,
  "enteredAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "PanelBillLabResult_sourceType_itemId_key"
  ON "PanelBillLabResult" ("sourceType", "itemId");
CREATE INDEX IF NOT EXISTS "PanelBillLabResult_sourceType_parentId_idx"
  ON "PanelBillLabResult" ("sourceType", "parentId");
