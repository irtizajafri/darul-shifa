-- 103: Credit Pending — card money on admissions too (owner, 2026-12-16).
-- Credit Pending listed only CC OPD slips, and a bank settlement
-- (ClinicCcSettlement) could only point at an OPD slip (visitId NOT NULL).
-- Card money also sits in three other places, never listed and never
-- settleable:
--   * ClinicAdmission.advancePayment         (patientCategory 'cc')
--   * ClinicAdmissionPayment                  (paymentType 'cc' — Receiving against Admission)
--   * ClinicOpdBalancePayment                 (paymentType 'cc' — Receive Balance against a slip)
-- A settlement now points at exactly ONE of the four. Existing settlements
-- (all OPD slips) stay as they are; Bank Reconciliation and I&E keep reading
-- the same table. No data change. Safe to run again.

ALTER TABLE "ClinicCcSettlement" ALTER COLUMN "visitId" DROP NOT NULL;

ALTER TABLE "ClinicCcSettlement"
  ADD COLUMN IF NOT EXISTS "admissionId" INTEGER,
  ADD COLUMN IF NOT EXISTS "admissionPaymentId" INTEGER,
  ADD COLUMN IF NOT EXISTS "opdBalancePaymentId" INTEGER;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClinicCcSettlement_admissionId_fkey') THEN
    ALTER TABLE "ClinicCcSettlement" ADD CONSTRAINT "ClinicCcSettlement_admissionId_fkey"
      FOREIGN KEY ("admissionId") REFERENCES "ClinicAdmission"(id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClinicCcSettlement_admissionPaymentId_fkey') THEN
    ALTER TABLE "ClinicCcSettlement" ADD CONSTRAINT "ClinicCcSettlement_admissionPaymentId_fkey"
      FOREIGN KEY ("admissionPaymentId") REFERENCES "ClinicAdmissionPayment"(id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClinicCcSettlement_opdBalancePaymentId_fkey') THEN
    ALTER TABLE "ClinicCcSettlement" ADD CONSTRAINT "ClinicCcSettlement_opdBalancePaymentId_fkey"
      FOREIGN KEY ("opdBalancePaymentId") REFERENCES "ClinicOpdBalancePayment"(id) ON UPDATE CASCADE ON DELETE CASCADE;
  END IF;
  -- Exactly one of the four.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClinicCcSettlement_one_source') THEN
    ALTER TABLE "ClinicCcSettlement" ADD CONSTRAINT "ClinicCcSettlement_one_source"
      CHECK (num_nonnulls("visitId", "admissionId", "admissionPaymentId", "opdBalancePaymentId") = 1);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "ClinicCcSettlement_admissionId_idx" ON "ClinicCcSettlement"("admissionId");
CREATE INDEX IF NOT EXISTS "ClinicCcSettlement_admissionPaymentId_idx" ON "ClinicCcSettlement"("admissionPaymentId");
CREATE INDEX IF NOT EXISTS "ClinicCcSettlement_opdBalancePaymentId_idx" ON "ClinicCcSettlement"("opdBalancePaymentId");
