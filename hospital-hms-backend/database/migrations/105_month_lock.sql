-- 105: File & Month Status (owner, 2026-12-16).
-- A file's month = the business month of its admission (08:00 → 08:00 PKT,
-- as every Clinic report counts days). Discharge and Refund (Cash) and
-- Distribution (Panel) work only on files of the module's open month. With no
-- month set, the open month is the current one — so when the calendar month
-- turns, last month's unclosed files stop there. Only the Super Admin sets a
-- module's month (Cash and Panel apart), or lets one file through
-- (ClinicMonthLockFileOpen — the old software's "File Number → Open").
-- Provisional Bill is never locked. New tables only, no data change. Safe to
-- run again.

CREATE TABLE IF NOT EXISTS "ClinicMonthLock" (
  "module"    TEXT PRIMARY KEY,          -- 'cash' | 'panel'
  "month"     TEXT,                      -- 'YYYY-MM'; NULL = the current month
  "setByName" TEXT,
  "setAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "ClinicMonthLockFileOpen" (
  "id"           SERIAL PRIMARY KEY,
  "admissionId"  INTEGER NOT NULL REFERENCES "ClinicAdmission"(id) ON UPDATE CASCADE ON DELETE CASCADE,
  "module"       TEXT NOT NULL,
  "fileMonth"    TEXT NOT NULL,
  "note"         TEXT,
  "openedByName" TEXT,
  "openedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "ClinicMonthLockFileOpen_admissionId_key" ON "ClinicMonthLockFileOpen"("admissionId");

CREATE TABLE IF NOT EXISTS "ClinicMonthLockLog" (
  "id"          SERIAL PRIMARY KEY,
  "module"      TEXT NOT NULL,
  "action"      TEXT NOT NULL,           -- set-month | auto | open-file | remove-open
  "fromMonth"   TEXT,
  "toMonth"     TEXT,
  "admissionNo" TEXT,
  "note"        TEXT,
  "byName"      TEXT,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "ClinicMonthLockLog_createdAt_idx" ON "ClinicMonthLockLog"("createdAt");
