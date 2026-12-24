-- 111: Default bank per book + Pending Draft "Bank" (owner, 2026-12-23).
-- Accounts -> Parameters -> Bank Accounts gets a "Set as Default" button: one
-- default bank per book (Cash GL / Corporate). Accounts -> Pending Drafts gets
-- a "Bank" button per draft: the draft is paid by Cheque / Online from a bank
-- (the default bank and its next Cheque # come filled in) and posts as a BANK
-- voucher. Expense drafts are no longer posted at 8 AM; only "Post Now" posts
-- them (code change, nothing here).
--   AccBankAccount.isDefault -- the book's default bank (at most one per book).
--   AccVoucherExpenseDraft.cashChequeNo -- the Cash Serial a cash draft had
--     before it was put on a bank, so "Back to Cash" gives it back.
-- Columns and one index only; no data is changed. Safe to re-run.

ALTER TABLE "AccBankAccount" ADD COLUMN IF NOT EXISTS "isDefault" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS "AccBankAccount_one_default_per_book"
    ON "AccBankAccount" ("entityType") WHERE "isDefault";
ALTER TABLE "AccVoucherExpenseDraft" ADD COLUMN IF NOT EXISTS "cashChequeNo" TEXT;
