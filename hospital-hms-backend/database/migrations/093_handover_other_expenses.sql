-- 093: Cashier Handover — Other Expense as a list (owner, 2026-12-04).
-- Each other expense has its own name and amount (e.g. 10 separate ones),
-- kept here as [{ "name": "...", "amount": 120 }, …]; "otherExpense" stays
-- their total, so History and old handovers are unchanged (null list = the
-- single amount they were saved with).
-- Safe to run again.

ALTER TABLE "ClinicHandover"
  ADD COLUMN IF NOT EXISTS "otherExpensesJson" JSONB;
