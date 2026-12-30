const svc = require('./accounts.service');
const cashFlowSvc = require('./cashFlow.service');
const reconSvc = require('./bankRecon.service');
const incomeExpenseSvc = require('./incomeExpense.service');
const refundStatementSvc = require('./refundStatement.service');
const { success, fail } = require('../../utils/response');

const et = (req) => req.query.entityType || 'non-corporate';

async function getMainGLs(req, res, next) { try { success(res, await svc.getMainGLs(et(req))); } catch (e) { next(e); } }
async function createMainGL(req, res, next) { try { success(res, await svc.createMainGL(req.body), 'created'); } catch (e) { next(e); } }
// Account Allocation edit/delete refusals (voucher on it, blank name) carry
// a status — send their message back instead of a generic 500.
const allocFail = (res, next, e) => (e.status ? fail(res, e.status, e.message) : next(e));
async function getAllocationUsage(req, res, next) { try { success(res, await svc.getAllocationUsage(req.query.level, req.query.id)); } catch (e) { allocFail(res, next, e); } }
async function updateMainGL(req, res, next) { try { success(res, await svc.updateMainGL(req.params.id, req.body), 'updated'); } catch (e) { allocFail(res, next, e); } }
async function deleteMainGL(req, res, next) { try { await svc.deleteMainGL(req.params.id); success(res, null, 'deleted'); } catch (e) { allocFail(res, next, e); } }

async function getSubGLs(req, res, next) { try { success(res, await svc.getSubGLs(et(req), req.query.mainGlId)); } catch (e) { next(e); } }
async function createSubGL(req, res, next) { try { success(res, await svc.createSubGL(req.body), 'created'); } catch (e) { next(e); } }
async function updateSubGL(req, res, next) { try { success(res, await svc.updateSubGL(req.params.id, req.body), 'updated'); } catch (e) { allocFail(res, next, e); } }
async function deleteSubGL(req, res, next) { try { await svc.deleteSubGL(req.params.id); success(res, null, 'deleted'); } catch (e) { allocFail(res, next, e); } }

async function getMainAccounts(req, res, next) { try { success(res, await svc.getMainAccounts(et(req), req.query.subGlId)); } catch (e) { next(e); } }
async function createMainAccount(req, res, next) { try { success(res, await svc.createMainAccount(req.body), 'created'); } catch (e) { next(e); } }
async function updateMainAccount(req, res, next) { try { success(res, await svc.updateMainAccount(req.params.id, req.body), 'updated'); } catch (e) { allocFail(res, next, e); } }
async function deleteMainAccount(req, res, next) { try { await svc.deleteMainAccount(req.params.id); success(res, null, 'deleted'); } catch (e) { allocFail(res, next, e); } }

async function getSubAccounts(req, res, next) { try { success(res, await svc.getSubAccounts(et(req), req.query.mainAccountId)); } catch (e) { next(e); } }
async function createSubAccount(req, res, next) { try { success(res, await svc.createSubAccount(req.body), 'created'); } catch (e) { next(e); } }
async function updateSubAccount(req, res, next) { try { success(res, await svc.updateSubAccount(req.params.id, req.body), 'updated'); } catch (e) { allocFail(res, next, e); } }
async function deleteSubAccount(req, res, next) { try { await svc.deleteSubAccount(req.params.id); success(res, null, 'deleted'); } catch (e) { allocFail(res, next, e); } }
async function copyChartToCorporate(req, res, next) { try { success(res, await svc.copyChartToCorporate(), 'copied'); } catch (e) { next(e); } }
async function getPendingGrnQueue(req, res, next) { try { success(res, await svc.getPendingGrnQueue(et(req))); } catch (e) { next(e); } }
async function getEmployeesDueForSalary(req, res, next) { try { success(res, await svc.getEmployeesDueForSalary(req.query.month, req.query.year)); } catch (e) { next(e); } }
async function getSalaryLockStatus(req, res, next) {
  try {
    const [ceiling, setting] = await Promise.all([svc.getSalaryCeilingMonth(), svc.getSalaryLockSetting()]);
    success(res, { ...ceiling, isOverrideActive: setting.isOverrideActive, updatedByName: setting.updatedByName, updatedAt: setting.updatedAt });
  } catch (e) { next(e); }
}
async function setSalaryLockOverride(req, res, next) {
  try {
    const { active } = req.body || {};
    const userId = req.body?.userId;
    const userName = req.body?.userName;
    await svc.setSalaryLockOverride(active, userId, userName);
    success(res, await svc.getSalaryCeilingMonth(), active ? 'Salary lock override turned ON' : 'Salary lock override turned OFF');
  } catch (e) { next(e); }
}

async function getPayeeHeads(req, res, next) { try { success(res, await svc.getPayeeHeads(et(req))); } catch (e) { next(e); } }
async function createPayeeHead(req, res, next) { try { success(res, await svc.createPayeeHead(req.body), 'created'); } catch (e) { next(e); } }
async function updatePayeeHead(req, res, next) { try { success(res, await svc.updatePayeeHead(req.params.id, req.body), 'updated'); } catch (e) { next(e); } }
async function deletePayeeHead(req, res, next) { try { await svc.deletePayeeHead(req.params.id); success(res, null, 'deleted'); } catch (e) { next(e); } }

async function getPayeeEntries(req, res, next) { try { success(res, await svc.getPayeeEntries(req.query.headId, req.query.subAccountId)); } catch (e) { next(e); } }
async function createPayeeEntry(req, res, next) { try { success(res, await svc.createPayeeEntry(req.body), 'created'); } catch (e) { next(e); } }
async function deletePayeeEntry(req, res, next) { try { await svc.deletePayeeEntry(req.params.id); success(res, null, 'deleted'); } catch (e) { next(e); } }
async function bulkSavePayeeEntries(req, res, next) { try { success(res, await svc.bulkSavePayeeEntries(req.body), 'saved'); } catch (e) { next(e); } }
async function getEmployeeList(req, res, next) { try { success(res, await svc.getEmployeeList()); } catch (e) { next(e); } }
async function getSupplierList(req, res, next) { try { success(res, await svc.getSupplierList()); } catch (e) { next(e); } }
async function getDoctorList(req, res, next) { try { success(res, await svc.getDoctorList()); } catch (e) { next(e); } }
async function getInventorySubcategories(req, res, next) { try { success(res, await svc.getInventorySubcategories()); } catch (e) { next(e); } }
async function getInventoryItemsBySubcategory(req, res, next) { try { success(res, await svc.getInventoryItemsBySubcategory(req.query.subcategoryId)); } catch (e) { next(e); } }
async function getInventoryItemsForHead(req, res, next) { try { success(res, await svc.getInventoryItemsForHead(req.query.headId)); } catch (e) { next(e); } }
async function linkCustomHeadToInventoryHead(req, res, next) { try { success(res, await svc.linkCustomHeadToInventoryHead(req.body.headId, req.body.customHeadId), 'Linked'); } catch (e) { next(e); } }
async function unlinkCustomHeadFromInventoryHead(req, res, next) { try { await svc.unlinkCustomHeadFromInventoryHead(req.params.headId, req.params.customHeadId); success(res, null, 'Unlinked'); } catch (e) { next(e); } }
async function getInventoryHeadForMainAccount(req, res, next) { try { success(res, await svc.getInventoryHeadForMainAccount(req.query.mainAccountId)); } catch (e) { next(e); } }

async function getBankAccounts(req, res, next) { try { success(res, await svc.getBankAccounts(et(req))); } catch (e) { next(e); } }
async function createBankAccount(req, res, next) { try { success(res, await svc.createBankAccount(req.body), 'created'); } catch (e) { next(e); } }
async function updateBankAccount(req, res, next) { try { success(res, await svc.updateBankAccount(req.params.id, req.body), 'updated'); } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); } }
async function deleteBankAccount(req, res, next) { try { await svc.deleteBankAccount(req.params.id); success(res, null, 'deleted'); } catch (e) { next(e); } }
// Bank Accounts "Set as Default" — body { on: true | false } (migration 111).
async function setDefaultBankAccount(req, res, next) { try { const on = req.body?.on !== false; success(res, await svc.setDefaultBankAccount(req.params.id, on), on ? 'Default bank set' : 'Default removed'); } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); } }

async function getChequeSerials(req, res, next) { try { success(res, await svc.getChequeSerials(et(req), req.query.bankAccountId)); } catch (e) { next(e); } }
async function createChequeSerial(req, res, next) { try { success(res, await svc.createChequeSerial(req.body), 'created'); } catch (e) { next(e); } }
async function deleteChequeSerial(req, res, next) { try { await svc.deleteChequeSerial(req.params.id); success(res, null, 'deleted'); } catch (e) { next(e); } }
async function getNextChequeSerial(req, res, next) { try { success(res, { nextSerial: await svc.getNextChequeSerial(req.query.bankAccountId) }); } catch (e) { next(e); } }
async function getNextCashSerial(req, res, next) { try { success(res, { nextSerial: await svc.getNextCashSerial(et(req)) }); } catch (e) { next(e); } }

async function getAllPayeeEntries(req, res, next) { try { success(res, await svc.getAllPayeeEntries(et(req))); } catch (e) { next(e); } }
async function getPayeeEntriesBySubAccount(req, res, next) { try { success(res, await svc.getPayeeEntriesBySubAccount(req.query.subAccountId, et(req))); } catch (e) { next(e); } }
// Voucher Expense / Clinic General Payment form: every new line names the
// person paid — the slip's Received By and Particulars come from it (owner,
// 2026-12-30). Here, not in the service: Advance, Refund and Bank Recon make
// their own vouchers through the service, and saved lines / drafts stay as
// they are.
function payeeMissing(lines) {
  return (Array.isArray(lines) ? lines : []).some((e) => e && !String(e.payeeName || '').trim());
}
const PAYEE_REQUIRED = 'Payee is required — select the Payee of every line';

async function createVoucherExpense(req, res, next) {
  if (payeeMissing(req.body?.entries)) return fail(res, 400, PAYEE_REQUIRED);
  try { success(res, await svc.createVoucherExpense(req.body), 'created'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
// Confirm on an open voucher → add one line / remove one line (before Print)
async function appendVoucherExpenseEntry(req, res, next) {
  if (payeeMissing([req.body?.entry || req.body])) return fail(res, 400, PAYEE_REQUIRED);
  try { success(res, await svc.appendVoucherExpenseEntry(req.params.id, req.body?.entry || req.body), 'entry added'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function removeVoucherExpenseEntry(req, res, next) {
  try { success(res, await svc.removeVoucherExpenseEntry(req.params.id, req.params.entryId), 'entry removed'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function getVoucherExpenses(req, res, next) { try { success(res, await svc.getVoucherExpenses(et(req))); } catch (e) { next(e); } }
async function listVoucherExpenseNumbers(req, res, next) { try { success(res, await svc.listVoucherExpenseNumbers(et(req))); } catch (e) { next(e); } }
async function updateVoucherExpense(req, res, next) {
  // Only lines added in this edit — a saved line keeps its id.
  if (payeeMissing((req.body?.entries || []).filter((e) => e && e.id == null))) return fail(res, 400, PAYEE_REQUIRED);
  try { success(res, await svc.updateVoucherExpense(req.params.id, req.body), 'updated'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function deleteVoucherExpense(req, res, next) {
  try { success(res, await svc.deleteVoucherExpense(req.params.id), 'deleted'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}

async function getIncomeCategories(req, res, next) { try { success(res, await svc.getIncomeCategories(et(req))); } catch (e) { next(e); } }
async function createIncomeCategory(req, res, next) { try { success(res, await svc.createIncomeCategory(req.body), 'created'); } catch (e) { next(e); } }
async function updateIncomeCategory(req, res, next) { try { success(res, await svc.updateIncomeCategory(req.params.id, req.body), 'updated'); } catch (e) { next(e); } }
async function deleteIncomeCategory(req, res, next) { try { await svc.deleteIncomeCategory(req.params.id); success(res, null, 'deleted'); } catch (e) { next(e); } }

async function getSupplierGRNs(req, res, next) { try { success(res, await svc.getSupplierGRNs(req.query.supplierId, et(req))); } catch (e) { next(e); } }
async function getSupplierMaintenance(req, res, next) { try { success(res, await svc.getSupplierMaintenance(req.query.supplierId, et(req))); } catch (e) { next(e); } }
async function getConsultantVisits(req, res, next) { try { const { doctorName, dateFrom, dateTo } = req.query; success(res, await svc.getConsultantVisits(doctorName, dateFrom, dateTo, et(req))); } catch (e) { next(e); } }

async function createBankDeposit(req, res, next) {
  try { success(res, await svc.createBankDeposit({ ...req.body, entityType: et(req) }), 'saved'); } catch (e) { next(e); }
}
async function getBankDeposits(req, res, next) {
  try { success(res, await svc.getBankDeposits(et(req))); } catch (e) { next(e); }
}
async function getBankDepositForDate(req, res, next) {
  try {
    const { bankAccountId, depositOf } = req.query;
    success(res, await svc.getBankDepositForDate({ entityType: et(req), bankAccountId, depositOf }));
  } catch (e) { next(e); }
}
async function createBankDepositAdj(req, res, next) {
  try { success(res, await svc.createBankDepositAdj({ ...req.body, entityType: et(req) }), 'saved'); } catch (e) { next(e); }
}
async function getBankDepositAdjs(req, res, next) {
  try { success(res, await svc.getBankDepositAdjs(et(req))); } catch (e) { next(e); }
}

async function bulkImportBankStatement(req, res, next) {
  try {
    const { bankAccountId, rows } = req.body;
    success(res, await svc.bulkImportBankStatement({ bankAccountId, entityType: et(req), rows }), 'imported');
  } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function getBankStatementLines(req, res, next) {
  try {
    const { bankAccountId, dateFrom, dateTo } = req.query;
    success(res, await svc.getBankStatementLines({ bankAccountId, entityType: et(req), dateFrom, dateTo }));
  } catch (e) { next(e); }
}

async function getUnpresentedChequeList(req, res, next) {
  try {
    const { voucherFrom, voucherTo, chequeFrom, chequeTo } = req.query;
    success(res, await svc.getUnpresentedChequeList({ entityType: et(req), voucherFrom, voucherTo, chequeFrom, chequeTo }));
  } catch (e) { next(e); }
}
async function confirmChequeMatch(req, res, next) {
  try {
    const { voucherExpenseEntryId, statementLineId } = req.body;
    success(res, await svc.confirmChequeMatch({ voucherExpenseEntryId, statementLineId }), 'matched');
  } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}

async function getChequeWiseVoucherSummary(req, res, next) {
  try {
    const { entityType, dateFrom, dateTo } = req.query;
    const modes = req.query.modes ? String(req.query.modes).split(',').filter(Boolean) : undefined;
    success(res, await svc.getChequeWiseVoucherSummary({ entityType, modes, dateFrom, dateTo }));
  } catch (e) { next(e); }
}

async function addHeadAccount(req, res, next) {
  try {
    const { headId, subAccountId } = req.body;
    success(res, await svc.addHeadAccount(headId, subAccountId), 'linked');
  } catch (e) { next(e); }
}

async function removeHeadAccount(req, res, next) {
  try {
    const { headId, subAccountId } = req.params;
    await svc.removeHeadAccount(headId, subAccountId);
    success(res, null, 'unlinked');
  } catch (e) { next(e); }
}

async function addInventoryHeadMainAccount(req, res, next) {
  try {
    const { headId, mainAccountId } = req.body;
    success(res, await svc.addInventoryHeadMainAccount(headId, mainAccountId), 'linked');
  } catch (e) { next(e); }
}

async function removeInventoryHeadMainAccount(req, res, next) {
  try {
    const { headId, mainAccountId } = req.params;
    await svc.removeInventoryHeadMainAccount(headId, mainAccountId);
    success(res, null, 'unlinked');
  } catch (e) { next(e); }
}

async function getSurgeryHeadForMainAccount(req, res, next) { try { success(res, await svc.getSurgeryHeadForMainAccount(req.query.mainAccountId)); } catch (e) { next(e); } }
async function getSurgeryPayeesForHead(req, res, next) { try { success(res, await svc.getSurgeryPayeesForHead(req.query.headId, req.query.staffCategoryId)); } catch (e) { next(e); } }
async function getIpdConsultantHeadForMainAccount(req, res, next) { try { success(res, await svc.getIpdConsultantHeadForMainAccount(req.query.mainAccountId)); } catch (e) { next(e); } }
async function getPendingConsultantFees(req, res, next) {
  try {
    const { doctorId, fromDate, toDate, entityType, admFrom, admTo } = req.query;
    success(res, await svc.getPendingConsultantFees(doctorId, fromDate, toDate, entityType, { admFrom, admTo }));
  } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function addPayeeHeadStaffCategory(req, res, next) {
  try {
    const { headId, staffCategoryId } = req.body;
    success(res, await svc.addPayeeHeadStaffCategory(headId, staffCategoryId), 'linked');
  } catch (e) { next(e); }
}
async function removePayeeHeadStaffCategory(req, res, next) {
  try {
    const { headId, staffCategoryId } = req.params;
    await svc.removePayeeHeadStaffCategory(headId, staffCategoryId);
    success(res, null, 'unlinked');
  } catch (e) { next(e); }
}

async function saveDraftExpenseEntry(req, res, next) { if (payeeMissing([req.body])) return fail(res, 400, PAYEE_REQUIRED); try { success(res, await svc.saveDraftExpenseEntry({ ...req.body, entityType: et(req) }), 'Draft saved'); } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); } }
async function getDraftExpenses(req, res, next) { try { success(res, await svc.getDraftExpenses(et(req), req.query.userId)); } catch (e) { next(e); } }
async function deleteDraftExpense(req, res, next) { try { await svc.deleteDraftExpense(req.params.id); success(res, null, 'Draft deleted'); } catch (e) { next(e); } }
// Pending Draft "Panel" / "Cash" button — body { entityType } is the book to move it TO.
async function moveDraftExpense(req, res, next) { try { success(res, await svc.moveDraftExpense(req.params.id, req.body?.entityType), 'Draft moved'); } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); } }
// Pending Drafts "Bank" / "Back to Cash" (migration 111).
async function setDraftBank(req, res, next) {
  try { success(res, await svc.setDraftBank(req.params.id, req.body || {}), 'Draft put on the bank'); }
  catch (e) { if (e.code === 'CHEQUE_USED') return res.status(409).json({ ok: false, code: e.code, message: e.message }); if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function setDraftCash(req, res, next) { try { success(res, await svc.setDraftCash(req.params.id), 'Draft is Cash again'); } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); } }
// Ticked drafts: body { mode, bankId, lines: [{ id, chequeNo }], confirmDuplicate } / { ids }.
async function setDraftsBank(req, res, next) {
  try { const list = await svc.setDraftsBank({ ...(req.body || {}), entityType: et(req) }); success(res, list, `${list.length} draft(s) put on the bank`); }
  catch (e) { if (e.code === 'CHEQUE_USED') return res.status(409).json({ ok: false, code: e.code, message: e.message }); if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function setDraftsCash(req, res, next) { try { const list = await svc.setDraftsCash({ ids: req.body?.ids, entityType: et(req) }); success(res, list, 'Drafts are Cash again'); } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); } }
// Post Now — the only way expense drafts post (the 8 AM Day Close no longer
// posts them, owner 2026-12-23).
async function flashDraftsNow(req, res, next) {
  try {
    const { date } = req.query; // optional — default today's business date
    // Local business day (8 AM to 7:59 AM). It was cut from the UTC time, so
    // between midnight and 5 AM it gave the day before yesterday.
    const d = date || svc.getBusinessDate();
    const vouchers = await svc.flashDraftsToVouchers(d, et(req));
    success(res, { date: d, vouchersCreated: vouchers.length, vouchers }, vouchers.length ? `${vouchers.length} voucher(s) created` : 'No pending drafts');
  } catch (e) { next(e); }
}

// Reports → Cash Flow Statement
async function getCashFlowStatement(req, res, next) {
  try { success(res, await cashFlowSvc.getCashFlowStatement({ entityType: et(req), year: req.query.year, month: req.query.month })); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
// Reports → Cash In Hand Statement
async function getCashInHandStatement(req, res, next) {
  try { success(res, await cashFlowSvc.getCashInHandStatement({ entityType: et(req), year: req.query.year, month: req.query.month })); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}

// Transactions → Presented / Unpresented Cheques
async function getChequePresentation(req, res, next) { try { success(res, await svc.getChequePresentation({ entityType: et(req), q: req.query.q })); } catch (e) { next(e); } }
async function presentCheque(req, res, next) {
  try { success(res, await svc.markChequePresented(req.params.id, req.body || {}), 'Cheque presented'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function unpresentCheque(req, res, next) {
  try { success(res, await svc.unmarkChequePresented(req.params.id), 'Cheque unpresented'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}

// Pending Income Drafts — Day Close's income voucher, edited and posted by hand.
async function getIncomeDrafts(req, res, next) { try { success(res, await svc.getPendingIncomeDrafts(et(req))); } catch (e) { next(e); } }
async function updateIncomeDraft(req, res, next) {
  try { success(res, await svc.updatePendingIncomeDraft(req.params.id, req.body || {}), 'Draft saved'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function refreshIncomeDraft(req, res, next) {
  try { success(res, await svc.refreshPendingIncomeDraft(req.params.id), 'Refreshed from Clinic'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}
async function postIncomeDraft(req, res, next) {
  try { success(res, await svc.postPendingIncomeDraft(req.params.id, req.body || {}), 'Voucher posted'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}

async function createVoucherIncome(req, res, next) { try { success(res, await svc.createVoucherIncome(req.body), 'Voucher saved'); } catch (e) { next(e); } }
async function getVoucherIncomes(req, res, next) { try { success(res, await svc.getVoucherIncomes(et(req))); } catch (e) { next(e); } }
async function updateVoucherIncome(req, res, next) {
  try { success(res, await svc.updateVoucherIncome(req.params.id, req.body), 'updated'); }
  catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}

async function getVouchersForReprint(req, res, next) {
  try {
    const { type, entityType, voucherFrom, voucherTo, dateFrom, dateTo } = req.query;
    success(res, await svc.getVouchersForReprint({ type, entityType, voucherFrom, voucherTo, dateFrom, dateTo }));
  } catch (e) { next(e); }
}

async function getVoucherSummaryMatrix(req, res, next) {
  try {
    const { entityType, mainGlFrom, mainGlTo, dateFrom, dateTo } = req.query;
    success(res, await svc.getVoucherSummaryMatrix({ entityType, mainGlFrom, mainGlTo, dateFrom, dateTo }));
  } catch (e) { next(e); }
}

async function getIncomeSummaryMatrix(req, res, next) {
  try {
    const { entityType, categoryFrom, categoryTo, dateFrom, dateTo } = req.query;
    success(res, await svc.getIncomeSummaryMatrix({ entityType, categoryFrom, categoryTo, dateFrom, dateTo }));
  } catch (e) { next(e); }
}

async function getConsultantPaymentHistory(req, res, next) {
  try {
    const { entityType, consultantFrom, consultantTo, dateFrom, dateTo, voucherFrom, voucherTo, reportType, opdIndoor, paymentType } = req.query;
    success(res, await svc.getConsultantPaymentHistory({
      entityType, consultantFrom, consultantTo, dateFrom, dateTo, voucherFrom, voucherTo, reportType, opdIndoor, paymentType,
    }));
  } catch (e) { next(e); }
}

async function getSupplierPaymentHistory(req, res, next) {
  try {
    const { entityType, supplierFrom, supplierTo, dateFrom, dateTo, voucherFrom, voucherTo, reportType, paymentType } = req.query;
    success(res, await svc.getSupplierPaymentHistory({
      entityType, supplierFrom, supplierTo, dateFrom, dateTo, voucherFrom, voucherTo, reportType, paymentType,
    }));
  } catch (e) { next(e); }
}

async function getGLBalanceReport(req, res, next) {
  try {
    const { entityType, mainGlId, subGlId, mainAccountId, subAccountId, payeeName, dateFrom, dateTo, reportType } = req.query;
    success(res, await svc.getGLBalanceReport({ entityType, mainGlId, subGlId, mainAccountId, subAccountId, payeeName, dateFrom, dateTo, reportType }));
  } catch (e) { next(e); }
}

async function getDistinctPayeeNames(req, res, next) {
  try { success(res, await svc.getDistinctPayeeNames(et(req))); } catch (e) { next(e); }
}

async function bulkImportIncomeSummary(req, res, next) {
  try {
    const { entityType, rows } = req.body;
    success(res, await svc.bulkImportIncomeSummary({ entityType, rows }), 'imported');
  } catch (e) { if (e.status) return fail(res, e.status, e.message); next(e); }
}

async function getVoucherSummary(req, res, next) {
  try {
    const { entityType, voucherFrom, voucherTo, supplierId, mainAccountId, dateFrom, dateTo } = req.query;
    success(res, await svc.getVoucherSummary({ entityType, voucherFrom, voucherTo, supplierId, mainAccountId, dateFrom, dateTo }));
  } catch (e) { next(e); }
}

async function getNextVoucherNo(req, res, next) {
  try {
    const { type, entityType, date } = req.query;
    const voucherNo = await svc.getNextVoucherNo(type, entityType, date || new Date().toISOString());
    success(res, { voucherNo });
  } catch (e) { next(e); }
}

async function getAccountsInquiryDashboard(req, res, next) {
  try {
    const { entityType, period, year, month } = req.query;
    success(res, await svc.getAccountsInquiryDashboard({ entityType, period, year, month }));
  } catch (e) { next(e); }
}

async function getClinicRevenueForDate(req, res, next) {
  try {
    success(res, await svc.getClinicRevenueForDate(req.query.date));
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    next(e);
  }
}

async function getPanelChequeRevenueForDate(req, res, next) {
  try {
    success(res, await svc.getPanelChequeRevenueForDate(req.query.date));
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    next(e);
  }
}

async function getDailyIncomeExpenseDiff(req, res, next) {
  try {
    success(res, await svc.getDailyIncomeExpenseDiff(req.query.date, req.query.entityType));
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    next(e);
  }
}

// ─── Bank Reconciliation (Bank Book, matching, BRS, sign-off) ───────────────
const reconFail = (res, next, e) => (e.status ? fail(res, e.status, e.message) : next(e));
const rq = (fn) => async (req, res, next) => { try { success(res, await fn(req)); } catch (e) { reconFail(res, next, e); } };
const getBankBook = rq((req) => reconSvc.getBankBook(req.query));
const getBankBalances = rq((req) => reconSvc.getBankBalances({ entityType: et(req), asOf: req.query.asOf }));
const getBankMonthStatement = rq((req) => reconSvc.getBankMonthStatement(req.query));
// Reports → Income & Expense Summary (and its typed figures)
const getIncomeExpenseSummary = rq((req) => incomeExpenseSvc.getIncomeExpenseSummary({ entityType: et(req), year: req.query.year, month: req.query.month }));
const saveIncomeExpenseInputs = rq((req) => incomeExpenseSvc.saveIncomeExpenseInputs({ ...(req.body || {}), userName: req.user?.name || req.user?.email || null }));
// Reports → Slip & Admission Refund Statement
const getRefundStatement = rq((req) => refundStatementSvc.getRefundStatement({ entityType: et(req), from: req.query.from, to: req.query.to }));
const getStatementBatches = rq((req) => reconSvc.listBatches(req.query));
const deleteStatementBatch = rq((req) => reconSvc.deleteBatch(req.query));
const getReconItems = rq((req) => reconSvc.getReconItems(req.query));
const reconAutoMatch = rq((req) => reconSvc.autoMatch(req.body || {}));
const reconMatch = rq((req) => reconSvc.manualMatch(req.body || {}));
const reconUnmatch = rq((req) => reconSvc.unmatchLine(req.body || {}));
const reconAddToBooks = rq((req) => reconSvc.addToBooks(req.body || {}, svc));
const reconExpenseAccounts = rq((req) => reconSvc.listExpenseAccounts(et(req)));
const getReconStatement = rq((req) => reconSvc.getStatement(req.query));
const reconSignOff = rq((req) => reconSvc.signOff(req.body || {}));
const reconReopen = rq((req) => reconSvc.reopenSignOff(req.params.id, req.body || {}));

module.exports = {
  getAllocationUsage,
  getMainGLs, createMainGL, updateMainGL, deleteMainGL,
  getSubGLs, createSubGL, updateSubGL, deleteSubGL,
  getMainAccounts, createMainAccount, updateMainAccount, deleteMainAccount,
  getSubAccounts, createSubAccount, updateSubAccount, deleteSubAccount,
  copyChartToCorporate, getPendingGrnQueue, getEmployeesDueForSalary,
  getSalaryLockStatus, setSalaryLockOverride,
  getPayeeHeads, createPayeeHead, updatePayeeHead, deletePayeeHead,
  getPayeeEntries, createPayeeEntry, deletePayeeEntry, bulkSavePayeeEntries, getEmployeeList, getSupplierList, getDoctorList, getInventorySubcategories, getInventoryItemsBySubcategory, getInventoryItemsForHead, linkCustomHeadToInventoryHead, unlinkCustomHeadFromInventoryHead, getInventoryHeadForMainAccount,
  getSurgeryHeadForMainAccount, getSurgeryPayeesForHead, addPayeeHeadStaffCategory, removePayeeHeadStaffCategory,
  getIpdConsultantHeadForMainAccount, getPendingConsultantFees,
  getBankAccounts, createBankAccount, updateBankAccount, deleteBankAccount, setDefaultBankAccount,
  getChequeSerials, createChequeSerial, deleteChequeSerial, getNextChequeSerial, getNextCashSerial,
  getIncomeCategories, createIncomeCategory, updateIncomeCategory, deleteIncomeCategory,
  getAllPayeeEntries, createVoucherExpense, appendVoucherExpenseEntry, removeVoucherExpenseEntry, getVoucherExpenses, listVoucherExpenseNumbers, updateVoucherExpense, deleteVoucherExpense,
  getPayeeEntriesBySubAccount, getSupplierGRNs, getSupplierMaintenance, getConsultantVisits,
  createVoucherIncome, getVoucherIncomes, updateVoucherIncome,
  getIncomeDrafts, updateIncomeDraft, postIncomeDraft, refreshIncomeDraft,
  getChequePresentation, presentCheque, unpresentCheque,
  getBankBook, getBankBalances, getBankMonthStatement, getIncomeExpenseSummary, saveIncomeExpenseInputs, getRefundStatement, getStatementBatches, deleteStatementBatch, getReconItems,
  reconAutoMatch, reconMatch, reconUnmatch, reconAddToBooks, reconExpenseAccounts,
  getReconStatement, reconSignOff, reconReopen,
  getCashFlowStatement, getCashInHandStatement,
  getNextVoucherNo,
  getVouchersForReprint, getVoucherSummary, getVoucherSummaryMatrix, getIncomeSummaryMatrix, bulkImportIncomeSummary, getDistinctPayeeNames, getGLBalanceReport, getConsultantPaymentHistory, getSupplierPaymentHistory,
  saveDraftExpenseEntry, getDraftExpenses, deleteDraftExpense, moveDraftExpense, setDraftBank, setDraftCash, setDraftsBank, setDraftsCash, flashDraftsNow,
  addHeadAccount, removeHeadAccount, addInventoryHeadMainAccount, removeInventoryHeadMainAccount,
  createBankDeposit, getBankDeposits, getBankDepositForDate,
  bulkImportBankStatement, getBankStatementLines,
  getUnpresentedChequeList, confirmChequeMatch, getChequeWiseVoucherSummary,
  createBankDepositAdj, getBankDepositAdjs,
  getAccountsInquiryDashboard,
  getClinicRevenueForDate,
  getPanelChequeRevenueForDate,
  getDailyIncomeExpenseDiff,
};
