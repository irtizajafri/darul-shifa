// ============================================================
//  PERMISSIONS MAP — Single source of truth for all modules,
//  sub-modules, and tab-level permissions in the HMS.
// ============================================================

// Accounts' sub-modules and tabs — the same for both books (Cash GL =
// 'accounts', Corporate = 'accounts-corporate').
const ACCOUNTS_SUBMODULES = [
  { key: 'canvas', label: 'Module Canvas' },
  {
    key: 'parameters',
    label: 'Parameters',
    tabs: [
      { key: 'main-gl',          label: 'Main GL' },
      { key: 'sub-gl',           label: 'Sub GL' },
      { key: 'main-account',     label: 'Main Account' },
      { key: 'sub-account',      label: 'Sub Account' },
      { key: 'list-attachments', label: 'List Attachments' },
      { key: 'bank-accounts',    label: 'Bank Accounts' },
      { key: 'cheque-serial',    label: 'Cheque Serial' },
      { key: 'income-category',  label: 'Account Category for Income' },
    ],
  },
  {
    key: 'transactions',
    label: 'Transactions',
    tabs: [
      { key: 'voucher-income',     label: 'Voucher Entry — Income' },
      { key: 'voucher-expense',    label: 'Voucher Entry — Expense' },
      { key: 'cheque-printing',    label: 'Cheque Printing' },
      { key: 'bank-deposit',       label: 'Bank Deposit' },
      { key: 'bank-statement',     label: 'Upload Bank Statement' },
      { key: 'deposit-adjustment', label: 'Bank Deposit Adjustment' },
    ],
  },
  { key: 'inquiry', label: 'Inquiry' },
  { key: 'reports', label: 'Reports' },
];

export const PERMISSIONS_MAP = {
  employee: {
    label: 'Employee Management',
    dashboardRoute: '/employee-module',
    subModules: [
      { key: 'employee-database', label: 'Employee Database' },
      {
        key: 'attendance',
        label: 'Attendance',
        tabs: [
          { key: 'daily-view',       label: 'Daily View' },
          { key: 'all-records',      label: 'All Records' },
          { key: 'monthly-api-logs', label: 'Monthly API Logs' },
        ],
      },
      { key: 'gatepass',   label: 'Gate Pass' },
      { key: 'shortleave', label: 'Short Leave' },
      { key: 'advance',    label: 'Advance & Loan' },
      { key: 'leave-encashment', label: 'Leave Encashment' },
      {
        key: 'reports',
        label: 'Reports',
        tabs: [
          { key: 'payslip',              label: 'Payslip' },
          { key: 'payroll-detailed',     label: 'Payroll — Detailed' },
          { key: 'payroll-consolidated', label: 'Payroll — Consolidated' },
          { key: 'payroll-register',     label: 'Payroll — Salary Register' },
          { key: 'test-attendance-raw',  label: 'Test Attendance Raw' },
          { key: 'missing-salary',       label: 'Missing Salary' },
          { key: 'employee-cr',          label: 'Employee CR' },
        ],
      },
    ],
  },
  inventory: {
    label: 'Inventory Management',
    dashboardRoute: '/inventory-module',
    subModules: [
      {
        key: 'master-setup',
        label: 'Master Setup',
        tabs: [
          { key: 'items',         label: 'Items' },
          { key: 'categories',    label: 'Categories' },
          { key: 'subcategories', label: 'Subcategories' },
          { key: 'suppliers',     label: 'Suppliers' },
          { key: 'storages',      label: 'Storages' },
          { key: 'locations',     label: 'Locations' },
          { key: 'departments',   label: 'Departments' },
        ],
      },
      { key: 'po',            label: 'Purchase Orders' },
      {
        key: 'grn',
        label: 'Goods Receipt (GRN)',
        tabs: [
          { key: 'view', label: 'View' },
          { key: 'edit', label: 'Edit GRN' },
        ],
      },
      { key: 'gd',            label: 'Goods Demand (GD)' },
      {
        key: 'gin',
        label: 'Goods Issuance (GIN)',
        tabs: [
          { key: 'view', label: 'View' },
          { key: 'edit', label: 'Edit GIN' },
          // Move a GIN issued on the wrong Admission # (owner, 2026-12-12).
          { key: 'transfer', label: 'GIN Transfer' },
        ],
      },
      // Card on Inventory → GIN that opens Al Shifa Hospital Pharmacy's GD /
      // GIN directly (owner, 2026-11-18) — its own authorization, apart from
      // the Pharmacy module's.
      {
        key: 'pharmacy',
        label: 'Al Shifa Hospital Pharmacy (card on GIN)',
        tabs: [
          { key: 'gd',  label: 'Pharmacy GD' },
          { key: 'gin', label: 'Pharmacy GIN' },
        ],
      },
      { key: 'sales-invoice', label: 'Sales Invoice' },
      { key: 'gdn',           label: 'Goods Discard (GDN)' },
      { key: 'mrn',           label: 'Goods Return (MRN)' },
      { key: 'maintenance',     label: 'Maintenance' },
      { key: 'asset-shifting',  label: 'Asset Shifting' },
      { key: 'fuel',          label: 'Fuel Management' },
      { key: 'utilities-bill', label: 'Utilities Bill' },
      { key: 'low-stock-alerts',       label: 'Low Stock Alerts (Inventory)' },
      { key: 'fixed-asset-alerts',     label: 'Low Stock Alerts (Fixed Assets)' },
      { key: 'gd-notifications',       label: 'GD Request Notifications' },
      {
        key: 'inventory-reports',
        label: 'Inventory Reports',
        tabs: [
          { key: 'item-list',             label: 'Item List' },
          { key: 'stock-position',        label: 'Stock Position' },
          { key: 'item-ledger',           label: 'Item Ledger' },
          { key: 'reorder-report',        label: 'Reorder Report' },
          { key: 'receiving-report',      label: 'Receiving Report' },
          { key: 'issuance-report',       label: 'Issuance Report' },
          { key: 'discard-report',        label: 'Discard Report' },
          { key: 'repairing-report',      label: 'Repairing Report' },
          { key: 'short-expiry',          label: 'Short Expiry' },
          { key: 'expiry',                label: 'Expiry' },
          { key: 'daily-sales',           label: 'Daily Sales' },
          { key: 'supplier-ledger',       label: 'Supplier Ledger' },
          { key: 'purchase-order-report', label: 'Purchase Order Report' },
        ],
      },
    ],
  },
  // 7th module (owner, 2026-11-17): GD / GIN like Inventory's, separate from it.
  pharmacy: {
    label: 'Al Shifa Hospital Pharmacy',
    dashboardRoute: '/pharmacy-module',
    subModules: [
      { key: 'gd',      label: 'Goods Demand (GD)' },
      { key: 'gin',     label: 'Goods Issuance (GIN)' },
      // Medicine Return (owner, 2026-11-27): the ward asks, the pharmacy
      // verifies — "verify" users get the pop-up.
      { key: 'mrn',        label: 'Medicine Return (MRN) — request' },
      { key: 'mrn-verify', label: 'Medicine Return (MRN) — verify (pop-up)' },
      {
        key: 'reports',
        label: 'Pharmacy Reports',
        tabs: [
          { key: 'gd-report',  label: 'GD Report' },
          { key: 'gin-report', label: 'GIN Report' },
          { key: 'summary-report', label: 'Summary Report (date / item / department / panel …)' },
        ],
      },
    ],
  },
  lab: {
    label: 'Laboratories',
    dashboardRoute: '/lab-module',
    subModules: [
      { key: 'result-entry', label: 'Result Entry' },
      { key: 'categories',   label: 'Categories' },
      { key: 'tests',        label: 'Sub Category (Tests)' },
      { key: 'parameters',   label: 'Parameters' },
      {
        key: 'reports',
        label: 'Reports',
        tabs: [
          { key: 'test-wise',       label: 'Test-wise' },
          { key: 'panel-wise',      label: 'Panel / Mode of Payment' },
          { key: 'department-wise', label: 'Department-wise (Category)' },
        ],
      },
    ],
  },
  clinic: {
    label: 'Clinic',
    dashboardRoute: '/clinic-module',
    subModules: [
      // ── OPD ─────────────────────────────────────────────────────────────────
      { key: 'general-opd', label: 'General OPD (All Departments)' },
      { key: 'antenatal',   label: 'Antenatal' },
      { key: 'admission',   label: 'Admission' },

      // ── Transactions ─────────────────────────────────────────────────────────
      {
        key: 'transactions',
        label: 'Transactions',
        tabs: [
          { key: 'receive-balance-slip',        label: 'Receive Balance against Slip' },
          { key: 'cancel-slip',                 label: 'Cancel Slip' },
          { key: 'slip-refund',                 label: 'Slip Refund' },
          { key: 'slip-adjustment',             label: 'Slip Adjustment' },
          { key: 'slip-transfer',               label: 'Slip Transfer' },
          { key: 'receiving-against-admission', label: 'Receiving against Admission' },
          { key: 'discount-refund-admission',   label: 'Discount & Refund Against Admission' },
          { key: 'cash-pending',                label: 'Cash Pending Transaction' },
          { key: 'credit-pending',              label: 'Credit Pending Transaction' },
          // Authority, not a screen: may tick "Goes to Cash Pending" on Discharge and Refund.
          { key: 'discharge-cash-pending',      label: 'Allow "Goes to Cash Pending" (Discharge and Refund)' },
          // Reserved Numbers (owner, 2026-11-26) — keep aside the Slip # /
          // Admission # the old software skipped, and save a slip with one.
          { key: 'reserved-numbers',            label: 'Reserved Numbers — reserve a number' },
          { key: 'reserved-numbers-use',        label: 'Reserved Numbers — make a slip / admission with one' },
          { key: 'appointment',                 label: 'Appointment' },
          { key: 'ot-register',                 label: 'OT Register' },
          { key: 'birth-certificate',           label: 'Birth Certificate' },
          { key: 'admission-adjustment',        label: 'Admission Adjustment' },
          { key: 'admission-status-change',     label: 'Admission Status Change' },
          { key: 'pending-files',               label: 'Pending Files' },
          { key: 'bed-shifting',                label: 'Bed Shifting' },
          { key: 'bed-status',                  label: 'Bed Status' },
          { key: 'upload-patient-document',     label: 'Upload Patient Document' },
          { key: 'surgery-information',         label: 'Surgery / Procedure Information' },
          { key: 'handover',                    label: 'Handover' },
          { key: 'reception-assets',            label: 'Reception Assets' },
          // Shortcut to Accounts' Voucher Expense form (ClinicMenuBar's
          // "General Payment" link) — granting this does NOT grant the rest
          // of Accounts (dashboard, reports, etc.), see the route guard's
          // anyOf check in ProtectedRoutes.jsx.
          { key: 'general-payment',             label: 'General Payment' },
          // Panel file payments from General Payment (owner, 2026-12-04):
          // the Panel Payment button saves a draft into the Corporate book.
          // This tick allows only that (draft save + the Panel book's next
          // Cash Serial) — not the rest of Accounts — Corporate. Works with
          // "General Payment" ticked. See canPanelPayment below.
          { key: 'general-payment-panel',       label: 'General Payment — Panel' },
        ],
      },

      // ── Billing ──────────────────────────────────────────────────────────────
      {
        key: 'billing',
        label: 'Billing',
        tabs: [
          { key: 'provisional-bill', label: 'Provisional Bill' },
          { key: 'discharge-refund', label: 'Discharge & Refund' },
        ],
      },

      // ── Panels ───────────────────────────────────────────────────────────────
      {
        key: 'panels',
        label: 'Panels',
        tabs: [
          { key: 'companies',        label: 'Panel Companies' },
          { key: 'employees',        label: 'Panel Employees' },
          { key: 'bill-heads',       label: 'Bill Head' },
          { key: 'provisional-bill', label: 'Panel Provisional Bill' },
          { key: 'opd-bill',         label: 'OPD Bill (Panel OPD Provisional Bill)' },
          { key: 'distribution',     label: 'Distribution (Panel Discharge and Refund)' },
          { key: 'distribution-opd', label: 'Distribution OPD (OPD Bill Discharge and Refund)' },
          { key: 'billing',          label: 'Billing' },
          { key: 'lab-billing',      label: 'Lab Billing' },
          { key: 'slip-transfer',    label: 'Slip Transfer (Panel: older OPD visit → admission)' },
          { key: 'lab-parameters',   label: 'Lab Parameters' },
          { key: 'cheque-received',  label: 'Panel Cheque Transaction' },
          { key: 'bill-comparison',  label: 'Bill Comparison Report' },
          { key: 'billing-detail',   label: 'Billing Detail Report' },
          { key: 'cheques-report',   label: 'Panel Cheques Report' },
          { key: 'cheque-posting-report', label: 'Panel Cheque Posting Report' },
          { key: 'medicine-report',  label: 'Medicine Report' },
          { key: 'opd-admit-report', label: 'OPD Admit Report' },
          { key: 'opd-status-history', label: 'OPD Status History' },
          { key: 'doctor-wise-statement', label: 'Doctor Wise Statement' },
          { key: 'reprint',          label: 'Reprint Panel Bill/Form' },
          { key: 'update-rates',     label: 'Update Rates' },
        ],
      },

      // ── Inquiries ────────────────────────────────────────────────────────────
      {
        key: 'inquiries',
        label: 'Inquiries',
        tabs: [
          { key: 'revenue-dashboard', label: 'Revenue Dashboard' },
          { key: 'patient-documents', label: 'Patient Documents' },
          { key: 'patient-search',    label: 'Patient Search' },
        ],
      },

      // ── Reports ──────────────────────────────────────────────────────────────
      {
        key: 'reports',
        label: 'Reports',
        tabs: [
          { key: 'reprint',                         label: 'Reprint' },
          { key: 'form-reprint',                    label: 'Form Reprint' },
          { key: 'departmental-performance',        label: 'Departmental Performance' },
          { key: 'doctor-departmental-performance', label: 'Doctor Departmental Performance' },
          { key: 'admission-wise',                  label: 'Admission Report' },
          { key: 'ot-register',                     label: 'OT Register Report' },
          { key: 'birth-certificate',               label: 'Birth Certificate Report' },
          { key: 'appointment',                     label: 'Appointment Register' },
          { key: 'department-patients',             label: 'Department wise Patients' },
          { key: 'user-date-summary',               label: 'User by Date Summary' },
          { key: 'handover-report',                 label: 'Handover Report' },
          { key: 'patients-list',                   label: 'Patients List' },
          { key: 'consultant-wise',                 label: 'Consultant Wise Patients' },
          { key: 'death-certificate',               label: 'Death Certificate Report' },
          { key: 'discharge-certificate',           label: 'Discharge Certificate Report' },
          { key: 'antenatal',                       label: 'Antenatal Report' },
          { key: 'admission-status-change',         label: 'Admission Status Change Report' },
          { key: 'status-change-history',           label: 'Status Change History Report' },
          { key: 'consultant-statement',            label: 'Consultant Statement' },
          { key: 'consultant-rates',                label: 'Consultant Rates' },
          { key: 'medicine-list',                   label: 'Medicine List' },
          { key: 'medicine-issuance',               label: 'Medicine Issuance' },
          { key: 'ward-wise-bill',                  label: 'Ward Wise Bill Report' },
          { key: 'statement-of-surgery',             label: 'Statement of Surgery' },
          { key: 'status-wise-admission',             label: 'Status Wise Admission' },
          { key: 'admission-distribution',            label: 'Admission Distribution' },
          { key: 'ward-wise-payment-distribution',    label: 'Ward Wise Payment Distribution' },
          { key: 'department-monthly-comparison',     label: 'Department wise Monthly Comparison' },
          { key: 'cancel-refund-history',              label: 'Cancel & Refund Slip History' },
          { key: 'doctor-schedule',                    label: 'Doctor Schedule Report' },
          { key: 'general-payment',                    label: 'General Payment Date Wise' },
          { key: 'cash-pending-report',                label: 'Cash Pending Report' },
          { key: 'credit-pending-report',              label: 'Credit Pending Report' },
        ],
      },

      // ── Parameters ───────────────────────────────────────────────────────────
      { key: 'department',      label: 'Department' },
      { key: 'sub-department',  label: 'Sub Department' },
      { key: 'staff-category',  label: 'Staff Category' },
      { key: 'doctors',         label: 'Doctors / Consultant' },
      { key: 'room-category',   label: 'Room Category' },
      { key: 'bed',             label: 'Bed' },
      { key: 'bill-heads',      label: 'Bill Heads' },
      { key: 'surgery-types',   label: 'Surgery Types' },
      { key: 'symptoms',        label: 'Symptoms' },
      { key: 'diseases',        label: 'Diseases' },
      { key: 'document-types',  label: 'Document Types' },
      { key: 'discharge-types', label: 'Discharge Types' },
      { key: 'shift',           label: 'Shift' },
      { key: 'credit-card',     label: 'Credit Card %' },
      { key: 'death-certificate', label: 'Death Certificate (Parameter)' },
      { key: 'pharmacy-stores', label: 'Pharmacy Stores' },
    ],
  },
  // Accounts — two books with their own permissions (owner, 2026-11-23): a
  // user may hold Cash GL, Corporate, or both, each with its own tabs.
  accounts: {
    label: 'Accounts — Cash GL',
    dashboardRoute: '/accounts-module',
    subModules: ACCOUNTS_SUBMODULES,
  },
  'accounts-corporate': {
    label: 'Accounts — Corporate',
    dashboardRoute: '/accounts-module',
    subModules: ACCOUNTS_SUBMODULES,
  },
};

/**
 * Check if a user has access to a module, sub-module, and optionally a tab.
 *
 * Supports two permission formats:
 *  - Legacy (old): { employee: ['gatepass', 'attendance'] }  — arrays
 *  - New format:   { employee: { gatepass: true, attendance: ['daily-view'] } } — objects
 *
 * @param {object} user        - User from auth store
 * @param {string} module      - Module key e.g. 'employee'
 * @param {string} [subModule] - Sub-module key e.g. 'attendance'
 * @param {string} [tab]       - Tab key e.g. 'daily-view'
 * @returns {boolean}
 */
export function hasPermission(user, module, subModule = null, tab = null) {
  if (!user) return false;
  if (user.isSuperAdmin) return true;

  const permissions = user.permissions || {};
  const modulePerms = permissions[module];
  if (!modulePerms) return false;

  // ── Module-level check ────────────────────────────────────────────────────
  if (!subModule) {
    if (Array.isArray(modulePerms)) return modulePerms.length > 0; // legacy
    return typeof modulePerms === 'object' && Object.keys(modulePerms).length > 0;
  }

  // ── Sub-module check ──────────────────────────────────────────────────────
  if (Array.isArray(modulePerms)) {
    // Legacy format: no tab restrictions — if sub-module in list, full access
    if (!modulePerms.includes(subModule)) return false;
    return true;
  }

  const subPerm = modulePerms[subModule];
  if (subPerm === undefined || subPerm === null || subPerm === false) return false;

  if (!tab) {
    return subPerm === true || (Array.isArray(subPerm) && subPerm.length > 0);
  }

  // ── Tab-level check ───────────────────────────────────────────────────────
  if (subPerm === true) return true;            // full access → all tabs allowed
  if (Array.isArray(subPerm)) return subPerm.includes(tab);
  return false;
}

/**
 * Convert legacy array-format permissions to the new object format.
 * Safe to call on already-new-format permissions — returns a clean copy.
 *
 * Old: { employee: ['gatepass', 'attendance'] }
 * New: { employee: { gatepass: true, attendance: ['daily-view', 'all-records', ...] } }
 */
export function normalizePermissions(perms) {
  if (!perms || typeof perms !== 'object') return {};
  const result = {};

  for (const [modKey, modPerms] of Object.entries(perms)) {
    if (!PERMISSIONS_MAP[modKey]) continue;

    if (Array.isArray(modPerms)) {
      // Legacy → convert to new format with full tab access
      result[modKey] = {};
      for (const subKey of modPerms) {
        const subDef = PERMISSIONS_MAP[modKey].subModules.find((s) => s.key === subKey);
        if (!subDef) continue;
        result[modKey][subKey] = subDef.tabs ? subDef.tabs.map((t) => t.key) : true;
      }
    } else if (typeof modPerms === 'object' && modPerms !== null) {
      result[modKey] = { ...modPerms };
    }
  }

  return result;
}

/**
 * Returns true if the user is allowed to enter back-dated transactions.
 * SuperAdmin always can. Others need allowBackDating flag in their permissions.
 */
export function canBackDate(user) {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  return user.permissions?.allowBackDating === true;
}

/**
 * Returns true if this user must submit a Cashier Handover for the current
 * business day before they're allowed to log out. SuperAdmin is never
 * gated. Others need requiresHandover flag in their permissions (set via
 * User Management, same "boolean sitting in the permissions JSON blob"
 * pattern as allowBackDating).
 */
export function requiresHandover(user) {
  if (!user) return false;
  if (user.isSuperAdmin) return false;
  return user.permissions?.requiresHandover === true;
}

// ── Accounts books (owner, 2026-11-23) ───────────────────────────────────────
export const ACCOUNTS_MODULES = ['accounts', 'accounts-corporate'];
/** The permission module of an Accounts book ('corporate' | 'non-corporate'). */
export const accountsModuleOf = (entityType) => (entityType === 'corporate' ? 'accounts-corporate' : 'accounts');

/** Accounts access for one book when entityType is given, else for either book. */
export function hasAccounts(user, entityType = null, subModule = null, tab = null) {
  if (entityType) return hasPermission(user, accountsModuleOf(entityType), subModule, tab);
  return ACCOUNTS_MODULES.some((m) => hasPermission(user, m, subModule, tab));
}

// Clinic General Payment's "Panel Payment" button (owner, 2026-12-04): the
// Super Admin, an Accounts — Corporate user, or a user with the
// "General Payment — Panel" tick. Only an explicit tick counts — an old
// "whole Transactions" grant does not. Same rule as the server's
// hasGeneralPaymentPanel (accountsBook.middleware.js).
export function canPanelPayment(user) {
  if (!user) return false;
  if (user.isSuperAdmin || hasAccounts(user, 'corporate')) return true;
  const t = user.permissions?.clinic?.transactions;
  return Array.isArray(t) && t.includes('general-payment') && t.includes('general-payment-panel');
}

// Which permission an Accounts page needs, from its path after
// /accounts/:entityType/ (e.g. 'transactions/voucher-expense/form'). Screens
// with no tab of their own follow the nearest one.
const ACCOUNTS_TAB_ALIASES = {
  'expense-drafts': 'voucher-expense',
  'cheque-presentation': 'cheque-printing',
  'bank-book': 'bank-statement',
  'bank-reconciliation': 'bank-statement',
  'statement-pdfs': 'bank-statement',
};
export function accountsPermissionFor(rest) {
  const [section, page] = String(rest || '').split('/');
  if (section === 'parameters') return { subModule: 'parameters', tab: page || null };
  if (section === 'transactions') return { subModule: 'transactions', tab: page ? (ACCOUNTS_TAB_ALIASES[page] || page) : null };
  if (section === 'inquiry') return { subModule: 'inquiry', tab: null };
  if (section === 'reports') return { subModule: 'reports', tab: null };
  return { subModule: null, tab: null };
}

// ── Admin — the Super Admin's own options (owner, 2026-12-16) ───────────────
// What only the Super Admin could do is now a tick each, stored as
// permissions.admin = { '<key>': true }. Only the Super Admin can give them
// (User Management → "Admin — Super Admin ke options"; the server keeps a
// Manager's save from changing them). A Manager is an ordinary user holding
// 'user-management': they may give other users any module permission, but
// never change their own ID or another Manager. The server checks the same
// keys (hospital-hms-backend/src/middleware/adminPower.js).
export const ADMIN_POWERS = [
  { key: 'user-management',      label: 'User Management',                      hint: 'Create / edit / deactivate users and give them module access (Manager). Cannot change their own ID or another Manager.' },
  { key: 'connected-pcs',        label: 'Connected PCs + Printer Setup',        hint: 'Allow / block PCs; printers for direct printing.' },
  { key: 'reserved-numbers',     label: 'Reserved Numbers (page)',              hint: 'Reserve Slip # / Admission #.' },
  { key: 'number-counters',      label: 'Number Counters',                      hint: 'Where Slip # / Admission # / Antenatal # numbering starts.' },
  { key: 'full-slip-edit',       label: 'Full Slip Edit',                       hint: 'Edit the whole slip, including its date / time.' },
  { key: 'month-status',         label: 'File & Month Status',                  hint: 'Set the Cash / Panel open month and allow one file of a closed month.' },
  { key: 'back-date',            label: 'Back Date — Clinic',                   hint: 'Past dates on the OPD / Admission / Receiving forms.' },
  { key: 'antenatal-number',     label: 'Enter Antenatal # by hand' },
  { key: 'admission-lookup',     label: 'Admission Lookup (↵) — Admission form' },
  { key: 'advance-edit',         label: 'Advance Payment edit — Admission Adjustment' },
  { key: 'cancel-any-date',      label: 'Cancel Slip — slips of any date',      hint: 'Other staff can cancel only today\'s slips.' },
  { key: 'reprint-certificates', label: 'Reprint — Birth / Death Certificate' },
  { key: 'attendance-locked',    label: 'Attendance — locked rows edit' },
  { key: 'salary-lock',          label: 'Salary Lock — Accounts List Attachments' },
  { key: 'voucher-quick-add',    label: 'Voucher Expense — add Main GL / Sub GL / Account right there' },
  { key: 'voucher-delete',       label: 'Voucher Expense — Delete' },
  { key: 'voucher-line-actions', label: 'Voucher Expense — line Edit / Print Slip / Remove', hint: 'The three buttons on each confirmed line of a voucher.' },
  { key: 'income-voucher-edit',  label: 'Income Voucher — Edit',                hint: 'Edit on Pending Income Vouchers and on Voucher Reprint (income).' },
  { key: 'bank-recon-reopen',    label: 'Bank Reconciliation — Reopen' },
  { key: 'opd-file-reopen',      label: 'OPD File Reopen — Panels',             hint: 'Reopen a closed OPD Bill / Distribution OPD / Billing (OPD) slip bill; a reason is required.' },
];

/** The Super Admin, or a user the Super Admin gave this Admin option. */
export function canAdmin(user, key) {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const a = user.permissions?.admin;
  return !!a && typeof a === 'object' && !Array.isArray(a) && a[key] === true;
}
