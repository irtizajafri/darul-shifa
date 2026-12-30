-- 115: Contractor employees (owner, 2026-12-30).
-- A contractor's salary is not paid through Voucher Expense, so a ticked
-- employee is left out of:
--   * Voucher Expense -> Employee (salary) payee list,
--   * Missing Salary report (unpaid rows),
--   * the global salary-month lock (Accounts -> Parameters -> List Attachments).
-- Attendance, payroll, payslips and advances are unchanged.
-- Existing employees stay "not contractor". Safe to re-run.

ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "isContractor" BOOLEAN NOT NULL DEFAULT FALSE;
