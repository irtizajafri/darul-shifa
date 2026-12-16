-- 108: Panel rate + doctor's panel share (owner, 2026-12-16).
-- Doctor Parameters → Sub Dept Info gets a "Panel" part: Rate and
-- Percentage. A panel slip's line is priced at the Panel Rate (0 = Normal
-- Charges, as before) and the doctor gets the Panel Percentage of it, the
-- hospital the rest (300 at 60% → doctor 180, hospital 120). Every other
-- slip is unchanged.
--   ClinicDoctorSubDept.panelRate / panelPercent — the parameter (0 = not set).
--   ClinicOpdVisitDoctor.panelPercent — the % a panel slip's line was saved
--     with (NULL = not a panel line, or one from before this), so a later
--     change of the parameter doesn't rewrite older slips.
-- Panel admission files' Distribution and Distribution OPD use the Panel
-- Percentage for a doctor row when it is set (read at add time).
-- Columns only; safe to re-run.

ALTER TABLE "ClinicDoctorSubDept" ADD COLUMN IF NOT EXISTS "panelRate" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "ClinicDoctorSubDept" ADD COLUMN IF NOT EXISTS "panelPercent" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "ClinicOpdVisitDoctor" ADD COLUMN IF NOT EXISTS "panelPercent" DOUBLE PRECISION;
