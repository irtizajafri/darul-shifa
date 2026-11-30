-- 089: IPD Consultant Fee paid records written as 0 (server report, 2026-11-30).
-- A voucher that pays a consultant's Final Bill rows records, per row, how
-- much of the payment was for that patient (AccVoucherExpenseEntryConsultantFee
-- .amount). That record read only doctorFee, which is set only on rows with a
-- doctor + sub-department split, so most rows were saved as 0 — the voucher
-- total was right (the picker used doctorFee, else the row's amount), but
-- Consultant Payment History showed 0.00 against every patient.
-- The code is fixed (ipdConsultantFeeOf); this fills the old records with the
-- same amount the picker used, COALESCE(doctorFee, amount).
-- Only where it is certain: a voucher line is filled only when its bill rows
-- add up to exactly that voucher line's amount. Lines where they don't
-- (VE-20261031-004, NICU CONTRECTOR, 4 lines) are left as they are, to be
-- checked by hand. Only records still at 0 are touched; safe to re-run.

WITH per_line AS (
  SELECT l."voucherExpenseEntryId" AS entry_id,
         ROUND(SUM(COALESCE(b."doctorFee", b."amount"))::numeric, 2) AS bill_total
  FROM "AccVoucherExpenseEntryConsultantFee" l
  JOIN "ClinicDischargeBillItem" b ON b."id" = l."dischargeBillItemId"
  GROUP BY l."voucherExpenseEntryId"
),
exact AS (
  SELECT p.entry_id
  FROM per_line p
  JOIN "AccVoucherExpenseEntry" e ON e."id" = p.entry_id
  WHERE p.bill_total = ROUND(e."amount"::numeric, 2)
)
UPDATE "AccVoucherExpenseEntryConsultantFee" l
SET "amount" = COALESCE(b."doctorFee", b."amount")
FROM "ClinicDischargeBillItem" b
WHERE b."id" = l."dischargeBillItemId"
  AND l."voucherExpenseEntryId" IN (SELECT entry_id FROM exact)
  AND COALESCE(l."amount", 0) = 0
  AND COALESCE(b."doctorFee", b."amount", 0) <> 0;
