-- 094: Administrative Expense only in chosen departments (owner, 2026-12-04).
-- A doctor who is a Consultant and also a Sonologist pays the admin charge on
-- Consultant OPD slips but not on Ultrasound slips. Empty list (the default)
-- = every department, exactly as before; otherwise only the listed
-- department names (as the slips store them, e.g. "Consultant OPD").
-- Safe to run again.

ALTER TABLE "ClinicDoctor"
  ADD COLUMN IF NOT EXISTS "adminExpenseDepartments" TEXT[] NOT NULL DEFAULT '{}';
