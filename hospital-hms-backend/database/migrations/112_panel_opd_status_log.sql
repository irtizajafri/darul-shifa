-- 112: Panel OPD file — Reopen + Status History (owner, 2026-12-28).
-- The Panel OPD chain has three Close doors and, until now, no way back:
--   'opd-bill'      ClinicPanelOpdBill.closedAt / closedBy           (OPD Bill → Close File)
--   'distribution'  ClinicPanelOpdBill.distClosedAt / distClosedBy   (Distribution OPD → Close File)
--   'billing'       ClinicPanelOpdBillingHeader.closedAt / closedBy  (Billing, slip bill → Save → Yes)
-- Clinic → Panels → Transaction → OPD File Reopen opens one again (a reason is
-- required; the "OPD File Reopen" Admin option or the Super Admin). Every
-- close and every reopen from now on is written here and shown in Panels →
-- Reports → OPD Status History — same idea as ClinicAdmissionStatusLog for
-- IPD files. A reopen row keeps the close it undid (prevClosedAt / By).
-- New table only, no data change. Safe to run again.

CREATE TABLE IF NOT EXISTS "ClinicPanelOpdStatusLog" (
  "id"           SERIAL PRIMARY KEY,
  "stage"        TEXT NOT NULL,
  "opdBillId"    INTEGER,
  "opdVisitId"   INTEGER,
  "serialNo"     TEXT NOT NULL,
  "patientName"  TEXT NOT NULL DEFAULT '',
  "fromStatus"   TEXT NOT NULL,
  "toStatus"     TEXT NOT NULL,
  "reason"       TEXT,
  "prevClosedAt" TIMESTAMP(3),
  "prevClosedBy" TEXT,
  "changedBy"    TEXT,
  "changedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "ClinicPanelOpdStatusLog_changedAt_idx" ON "ClinicPanelOpdStatusLog"("changedAt");
CREATE INDEX IF NOT EXISTS "ClinicPanelOpdStatusLog_serialNo_idx" ON "ClinicPanelOpdStatusLog"("serialNo");
