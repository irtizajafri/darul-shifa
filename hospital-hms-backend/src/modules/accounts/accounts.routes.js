const express = require('express');
const ctrl = require('./accounts.controller');
const { requireAdminPower } = require('../../middleware/adminPower');

// Super Admin options an Admin can be given (owner, 2026-12-23; keys in the
// website's src/utils/permissions.js ADMIN_POWERS).
const lineActions = requireAdminPower('voucher-line-actions', 'Voucher Expense — line Edit / Print Slip / Remove');
const incomeEdit = requireAdminPower('income-voucher-edit', 'Income Voucher — Edit');
const router = express.Router();

router.get('/allocation-usage', ctrl.getAllocationUsage);
router.get('/main-gl', ctrl.getMainGLs);
router.post('/main-gl', ctrl.createMainGL);
router.put('/main-gl/:id', ctrl.updateMainGL);
router.delete('/main-gl/:id', ctrl.deleteMainGL);

router.get('/sub-gl', ctrl.getSubGLs);
router.post('/sub-gl', ctrl.createSubGL);
router.put('/sub-gl/:id', ctrl.updateSubGL);
router.delete('/sub-gl/:id', ctrl.deleteSubGL);

router.get('/main-account', ctrl.getMainAccounts);
router.post('/main-account', ctrl.createMainAccount);
router.put('/main-account/:id', ctrl.updateMainAccount);
router.delete('/main-account/:id', ctrl.deleteMainAccount);

router.get('/sub-account', ctrl.getSubAccounts);
router.post('/sub-account', ctrl.createSubAccount);
router.put('/sub-account/:id', ctrl.updateSubAccount);
router.delete('/sub-account/:id', ctrl.deleteSubAccount);

router.post('/copy-chart-to-corporate', ctrl.copyChartToCorporate);
router.get('/pending-grn-queue', ctrl.getPendingGrnQueue);
router.get('/employees-due-for-salary', ctrl.getEmployeesDueForSalary);
router.get('/salary-lock-status', ctrl.getSalaryLockStatus);
router.post('/salary-lock-override', ctrl.setSalaryLockOverride);

router.get('/payee-heads', ctrl.getPayeeHeads);
router.post('/payee-heads', ctrl.createPayeeHead);
router.put('/payee-heads/:id', ctrl.updatePayeeHead);
router.delete('/payee-heads/:id', ctrl.deletePayeeHead);

router.get('/payee-entries', ctrl.getPayeeEntries);
router.post('/payee-entries', ctrl.createPayeeEntry);
router.post('/payee-entries/bulk-save', ctrl.bulkSavePayeeEntries);
router.delete('/payee-entries/:id', ctrl.deletePayeeEntry);
router.get('/linked/employees', ctrl.getEmployeeList);
router.get('/linked/suppliers', ctrl.getSupplierList);
router.get('/linked/doctors', ctrl.getDoctorList);
router.get('/linked/inventory-subcategories', ctrl.getInventorySubcategories);
router.get('/linked/inventory-items', ctrl.getInventoryItemsBySubcategory);
router.get('/linked/inventory-items-for-head', ctrl.getInventoryItemsForHead);
router.post('/payee-head-linked-custom-heads', ctrl.linkCustomHeadToInventoryHead);
router.delete('/payee-head-linked-custom-heads/:headId/:customHeadId', ctrl.unlinkCustomHeadFromInventoryHead);
router.get('/linked/inventory-head-for-main-account', ctrl.getInventoryHeadForMainAccount);
router.get('/linked/surgery-head-for-main-account', ctrl.getSurgeryHeadForMainAccount);
router.get('/linked/surgery-payees', ctrl.getSurgeryPayeesForHead);
router.get('/linked/ipd-consultant-head-for-main-account', ctrl.getIpdConsultantHeadForMainAccount);
router.get('/linked/pending-consultant-fees', ctrl.getPendingConsultantFees);
router.post('/payee-head-staff-categories', ctrl.addPayeeHeadStaffCategory);
router.delete('/payee-head-staff-categories/:headId/:staffCategoryId', ctrl.removePayeeHeadStaffCategory);

router.get('/bank-accounts', ctrl.getBankAccounts);
router.post('/bank-accounts', ctrl.createBankAccount);
router.put('/bank-accounts/:id', ctrl.updateBankAccount);
router.delete('/bank-accounts/:id', ctrl.deleteBankAccount);
router.put('/bank-accounts/:id/default', ctrl.setDefaultBankAccount);

router.get('/cheque-serials', ctrl.getChequeSerials);
router.get('/cheque-serials/next', ctrl.getNextChequeSerial);
router.get('/cash-serial/next', ctrl.getNextCashSerial);
router.post('/cheque-serials', ctrl.createChequeSerial);
router.delete('/cheque-serials/:id', ctrl.deleteChequeSerial);

router.get('/payee-entries/all', ctrl.getAllPayeeEntries);
router.get('/supplier-grns', ctrl.getSupplierGRNs);
router.get('/supplier-maintenance', ctrl.getSupplierMaintenance);
router.get('/consultant-visits', ctrl.getConsultantVisits);
router.get('/payee-entries/by-sub-account', ctrl.getPayeeEntriesBySubAccount);
router.get('/voucher-expense', ctrl.getVoucherExpenses);
router.get('/voucher-expense/numbers', ctrl.listVoucherExpenseNumbers);
router.post('/voucher-expense', ctrl.createVoucherExpense);
router.post('/voucher-expense/:id/entries', ctrl.appendVoucherExpenseEntry);
router.delete('/voucher-expense/:id/entries/:entryId', lineActions, ctrl.removeVoucherExpenseEntry);
router.put('/voucher-expense/:id', ctrl.updateVoucherExpense);
router.delete('/voucher-expense/:id', ctrl.deleteVoucherExpense);

router.get('/income-categories', ctrl.getIncomeCategories);
router.post('/income-categories', ctrl.createIncomeCategory);
router.put('/income-categories/:id', ctrl.updateIncomeCategory);
router.delete('/income-categories/:id', ctrl.deleteIncomeCategory);

router.get('/next-voucher-no', ctrl.getNextVoucherNo);
router.get('/voucher-reprint', ctrl.getVouchersForReprint);
router.get('/voucher-summary', ctrl.getVoucherSummary);
router.get('/voucher-summary-matrix', ctrl.getVoucherSummaryMatrix);
router.get('/income-summary-matrix', ctrl.getIncomeSummaryMatrix);
router.post('/income-summary-matrix/bulk-import', ctrl.bulkImportIncomeSummary);
router.get('/payee-names', ctrl.getDistinctPayeeNames);
router.get('/gl-balance-report', ctrl.getGLBalanceReport);
router.get('/consultant-payment-history', ctrl.getConsultantPaymentHistory);
router.get('/supplier-payment-history', ctrl.getSupplierPaymentHistory);

router.get('/voucher-income', ctrl.getVoucherIncomes);
router.post('/voucher-income', ctrl.createVoucherIncome);
router.put('/voucher-income/:id', incomeEdit, ctrl.updateVoucherIncome);

// Pending Income Drafts (Day Close's voucher, posted by hand)
router.get('/income-drafts', ctrl.getIncomeDrafts);
router.put('/income-drafts/:id', incomeEdit, ctrl.updateIncomeDraft);
router.post('/income-drafts/:id/post', ctrl.postIncomeDraft);
router.post('/income-drafts/:id/refresh', ctrl.refreshIncomeDraft);

router.post('/payee-head-accounts', ctrl.addHeadAccount);
router.delete('/payee-head-accounts/:headId/:subAccountId', ctrl.removeHeadAccount);
router.get('/expense-drafts', ctrl.getDraftExpenses);
router.post('/expense-drafts', ctrl.saveDraftExpenseEntry);
router.delete('/expense-drafts/:id', ctrl.deleteDraftExpense);
router.post('/expense-drafts/:id/move', ctrl.moveDraftExpense);
router.post('/expense-drafts/bank', ctrl.setDraftsBank);
router.post('/expense-drafts/cash', ctrl.setDraftsCash);
router.post('/expense-drafts/:id/bank', ctrl.setDraftBank);
router.post('/expense-drafts/:id/cash', ctrl.setDraftCash);
router.post('/expense-drafts/flash-now', ctrl.flashDraftsNow);

router.post('/payee-head-main-accounts', ctrl.addInventoryHeadMainAccount);
router.delete('/payee-head-main-accounts/:headId/:mainAccountId', ctrl.removeInventoryHeadMainAccount);

router.get('/bank-deposits', ctrl.getBankDeposits);
router.get('/bank-deposits/for-date', ctrl.getBankDepositForDate);
router.post('/bank-deposits', ctrl.createBankDeposit);

router.get('/bank-deposit-adjs', ctrl.getBankDepositAdjs);
router.post('/bank-deposit-adjs', ctrl.createBankDepositAdj);

router.get('/bank-statement', ctrl.getBankStatementLines);
router.post('/bank-statement/bulk-import', ctrl.bulkImportBankStatement);
router.get('/bank-statement/batches', ctrl.getStatementBatches);
router.delete('/bank-statement/batches', ctrl.deleteStatementBatch);

// Bank Reconciliation
router.get('/bank-book', ctrl.getBankBook);
router.get('/bank-balances', ctrl.getBankBalances);
router.get('/bank-month-statement', ctrl.getBankMonthStatement);
router.get('/income-expense-summary', ctrl.getIncomeExpenseSummary);
router.put('/income-expense-summary/inputs', ctrl.saveIncomeExpenseInputs);
router.get('/refund-statement', ctrl.getRefundStatement);
router.get('/bank-recon', ctrl.getReconItems);
router.get('/bank-recon/expense-accounts', ctrl.reconExpenseAccounts);
router.post('/bank-recon/auto-match', ctrl.reconAutoMatch);
router.post('/bank-recon/match', ctrl.reconMatch);
router.post('/bank-recon/unmatch', ctrl.reconUnmatch);
router.post('/bank-recon/add-to-books', ctrl.reconAddToBooks);
router.get('/bank-recon/statement', ctrl.getReconStatement);
router.post('/bank-recon/signoff', ctrl.reconSignOff);
router.post('/bank-recon/signoff/:id/reopen', ctrl.reconReopen);

router.get('/un-presented-cheques', ctrl.getUnpresentedChequeList);
router.get('/cash-flow-statement', ctrl.getCashFlowStatement);
router.get('/cash-in-hand-statement', ctrl.getCashInHandStatement);
// Transactions → Presented / Unpresented Cheques
router.get('/cheques', ctrl.getChequePresentation);
router.post('/cheques/:id/present', ctrl.presentCheque);
router.post('/cheques/:id/unpresent', ctrl.unpresentCheque);
router.post('/un-presented-cheques/confirm-match', ctrl.confirmChequeMatch);
router.get('/cheque-wise-voucher-summary', ctrl.getChequeWiseVoucherSummary);

router.get('/inquiry/dashboard', ctrl.getAccountsInquiryDashboard);
router.get('/inquiry/clinic-revenue', ctrl.getClinicRevenueForDate);
router.get('/inquiry/panel-cheque-revenue', ctrl.getPanelChequeRevenueForDate);
router.get('/inquiry/daily-diff', ctrl.getDailyIncomeExpenseDiff);

// Bank statement PDFs by month (migration 085) — kept to look at later.
router.use('/statement-pdfs', require('./statementPdf.routes'));
// Bank Deposit by day — like Presented / Unpresented Cheques (2026-11-24).
router.use('/bank-deposit-days', require('./depositDays.routes'));

module.exports = router;
