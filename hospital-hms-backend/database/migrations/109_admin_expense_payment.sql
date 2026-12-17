-- 109: Administrative Expense paid once per slip (owner, 2026-12-17).
-- The admin charge (Doctor Parameters → Administrative Expense, e.g. 150) is
-- folded into an OPD slip's total and was stored nowhere on its own, so
-- nothing could mark it paid: the same slips came back in the list every day.
-- Voucher Expense (Cash GL) pays it through the doctor-master payee
-- "ADMINSTRATIVE EXP": clicking it lists every unpaid admin charge.
--   ClinicOpdVisit.adminExpenseAmount  — the charge on this slip (a copy, so a
--     later rate change or switching the doctor's toggle off keeps old slips).
--   ClinicOpdVisit.adminExpensePaidAt / adminExpenseEntryId — when and by which
--     voucher line it was paid (NULL = unpaid). Voucher delete clears them.
--   ClinicDoctor.adminExpensePayee — the doctor-master row that is that payee.
-- Old slips get their amount from the same rule the Patient List uses:
-- total − CC charge − (doctor fees − discount), only on slips that carry an
-- admin-expense doctor and only when it comes to 1 or more. Nothing is marked
-- paid. Safe to re-run (fills only rows still NULL).
--
-- PREVIEW — run first and keep the output:
--   SELECT id, code, name, status FROM "ClinicDoctor"
--    WHERE upper(regexp_replace(btrim(name), '\s+', ' ', 'g'))
--          IN ('ADMINSTRATIVE EXP','ADMINISTRATIVE EXP','ADMINSTRATIVE EXPENSE','ADMINISTRATIVE EXPENSE')
--      AND NOT "administrativeExpenseEnabled";
--   WITH d AS (
--     SELECT "visitId", sum(coalesce(amount, 0)) AS gross,
--            bool_or(c."administrativeExpenseEnabled") AS has_admin
--       FROM "ClinicOpdVisitDoctor" x JOIN "ClinicDoctor" c ON c.id = x."doctorId"
--      GROUP BY 1),
--   s AS (
--     SELECT ov.*, round((ov."totalAmount" - coalesce(ov."ccCharge", 0)
--              - greatest(0, d.gross - coalesce(ov.discount, 0)))::numeric, 2) AS adm
--       FROM "ClinicOpdVisit" ov JOIN d ON d."visitId" = ov.id
--      WHERE d.has_admin AND ov."totalAmount" > 0)
--   SELECT (status = 'active' AND lower(coalesce("paymentType", '')) <> 'panel'
--           AND "refundedAt" IS NULL) AS in_list,
--          status, lower("paymentType") AS type, ("refundedAt" IS NOT NULL) AS refunded,
--          count(*), sum(adm), min(adm), max(adm),
--          min("createdAt")::date, max("createdAt")::date
--     FROM s WHERE adm >= 1 GROUP BY 1, 2, 3, 4 ORDER BY 1 DESC, 5 DESC;

ALTER TABLE "ClinicOpdVisit" ADD COLUMN IF NOT EXISTS "adminExpenseAmount" DOUBLE PRECISION;
ALTER TABLE "ClinicOpdVisit" ADD COLUMN IF NOT EXISTS "adminExpensePaidAt" TIMESTAMP(3);
ALTER TABLE "ClinicOpdVisit" ADD COLUMN IF NOT EXISTS "adminExpenseEntryId" INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ClinicOpdVisit_adminExpenseEntryId_fkey') THEN
    ALTER TABLE "ClinicOpdVisit"
      ADD CONSTRAINT "ClinicOpdVisit_adminExpenseEntryId_fkey"
      FOREIGN KEY ("adminExpenseEntryId") REFERENCES "AccVoucherExpenseEntry"(id)
      ON UPDATE CASCADE ON DELETE SET NULL;
  END IF;
END $$;

-- The payable list: unpaid admin charges, newest dates filtered by createdAt.
CREATE INDEX IF NOT EXISTS "ClinicOpdVisit_adminExpense_unpaid_idx"
  ON "ClinicOpdVisit" ("createdAt")
  WHERE "adminExpenseAmount" >= 1 AND "adminExpensePaidAt" IS NULL;

ALTER TABLE "ClinicDoctor" ADD COLUMN IF NOT EXISTS "adminExpensePayee" BOOLEAN NOT NULL DEFAULT false;

UPDATE "ClinicDoctor"
   SET "adminExpensePayee" = true
 WHERE NOT "adminExpensePayee"
   AND NOT "administrativeExpenseEnabled"
   AND upper(regexp_replace(btrim(name), '\s+', ' ', 'g'))
       IN ('ADMINSTRATIVE EXP', 'ADMINISTRATIVE EXP', 'ADMINSTRATIVE EXPENSE', 'ADMINISTRATIVE EXPENSE');

UPDATE "ClinicOpdVisit" v
   SET "adminExpenseAmount" = s.adm
  FROM (
    SELECT ov.id,
           round((ov."totalAmount" - coalesce(ov."ccCharge", 0)
                  - greatest(0, d.gross - coalesce(ov.discount, 0)))::numeric, 2)::double precision AS adm
      FROM "ClinicOpdVisit" ov
      JOIN (
        SELECT "visitId", sum(coalesce(amount, 0)) AS gross,
               bool_or(c."administrativeExpenseEnabled") AS has_admin
          FROM "ClinicOpdVisitDoctor" x
          JOIN "ClinicDoctor" c ON c.id = x."doctorId"
         GROUP BY 1
      ) d ON d."visitId" = ov.id
     WHERE d.has_admin AND ov."totalAmount" > 0
  ) s
 WHERE v.id = s.id
   AND v."adminExpenseAmount" IS NULL
   AND s.adm >= 1;
