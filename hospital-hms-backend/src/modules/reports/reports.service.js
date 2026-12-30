const prisma = require('../../config/db');

async function summary() {
  const [
    employees,
    attendance,
    gatePass,
    shortLeave,
    advanceLoan
  ] = await Promise.all([
    prisma.employee.count(),
    prisma.attendance.count(),
    prisma.gatePass.count(),
    prisma.shortLeave.count(),
    prisma.advanceLoan.count(),
  ]);

  return {
    employees,
    attendance,
    gatepass: gatePass,
    shortleave: shortLeave,
    advanceLoan,
  };
}

// ─── Missing Salary report (owner, 2026-12-17) ──────────────────────────────
// Every employee due a salary for one month, each with two amounts:
//   Paid Salary   — what the Voucher Expense line that paid it carried
//                   (EmployeeSalaryPayment → the voucher line whose
//                   paidRefs.salary is this employee and month), or a still
//                   pending Draft's amount (posts at 8 AM; counted as paid,
//                   the same as Voucher Expense's own employee list does);
//   Unpaid Salary — not paid yet: the NET salary of the month's saved
//                   payslip (Reports → Payslip → Save Payslip), the same
//                   amount Voucher Expense's Salary Verification pays (owner,
//                   2026-12-17). No saved payslip → null (the screen says
//                   "Payslip save nahi" and shows the monthly salary +
//                   allowances, monthlySalary, only as a guide).
// Active employees (not contractors, 115), plus anyone paid for that month
// even if no longer Active or a contractor. An unpaid employee with no salary set (0) is left out. A month that
// has not started yet gives no rows.
const pad2 = (m) => String(m || '').padStart(2, '0');
const nameOf = (e) => `${e.firstName || ''} ${e.lastName || ''}`.replace(/\s+(null|undefined)$/i, '').replace(/\s+/g, ' ').trim();
const monthlyOf = (e) => (Number(e.salaryMonthly) || 0)
  + (Array.isArray(e.allowances) ? e.allowances.reduce((s, a) => s + (Number(a?.amount) || 0), 0) : 0);
const PKT_YM = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' });

async function salaryStatus(month, year) {
  const m = pad2(month);
  const y = String(year || '');
  if (!/^(0[1-9]|1[0-2])$/.test(m) || !/^\d{4}$/.test(y)) throw Object.assign(new Error('Choose a valid Month and Year'), { status: 400 });
  if (`${y}-${m}` > PKT_YM.format(new Date()).slice(0, 7)) return { month: m, year: y, future: true, rows: [] };

  const [paidRows, drafts, payslips] = await Promise.all([
    prisma.employeeSalaryPayment.findMany({ where: { salaryMonth: m, salaryYear: y } }),
    prisma.accVoucherExpenseDraft.findMany({
      where: { status: 'pending', salaryMonth: m, salaryYear: y, salaryEmpCode: { not: null } },
      select: { salaryEmpCode: true, amount: true },
    }),
    prisma.payslipSnapshot.findMany({ where: { month: m, year: y }, select: { empCode: true, netSalary: true, savedAt: true } }),
  ]);
  const payslipBy = new Map(payslips.map((p) => [p.empCode, p]));
  const paidBy = new Map(paidRows.map((r) => [r.empCode, r]));
  const draftBy = new Map(drafts.map((d) => [d.salaryEmpCode, Number(d.amount) || 0]));

  const [employees, lines] = await Promise.all([
    prisma.employee.findMany({
      // Contractors (115) are paid outside Voucher Expense — left out unless
      // this month was paid / drafted for them anyway (history stays true).
      where: { OR: [{ status: 'Active', isContractor: false }, { empCode: { in: [...paidBy.keys(), ...draftBy.keys()] } }] },
      include: { department: { select: { name: true } } },
      orderBy: { firstName: 'asc' },
    }),
    paidRows.length
      ? prisma.accVoucherExpenseEntry.findMany({
        where: { voucher: { voucherNo: { in: [...new Set(paidRows.map((r) => r.voucherNo))] } } },
        select: { amount: true, paidRefs: true, voucher: { select: { voucherNo: true } } },
      })
      : [],
  ]);
  // The line that paid each employee's salary for this month.
  const lineAmount = new Map();
  for (const l of lines) {
    const sal = l.paidRefs && typeof l.paidRefs === 'object' ? l.paidRefs.salary : null;
    if (sal && pad2(sal.month) === m && String(sal.year) === y && paidBy.get(String(sal.empCode))?.voucherNo === l.voucher.voucherNo) {
      lineAmount.set(String(sal.empCode), Number(l.amount) || 0);
    }
  }

  const rows = [];
  for (const e of employees) {
    const monthly = monthlyOf(e);
    const paid = paidBy.get(e.empCode);
    const inDraft = draftBy.has(e.empCode);
    const state = paid ? 'paid' : inDraft ? 'draft' : 'unpaid';
    const slip = payslipBy.get(e.empCode);
    if (state === 'unpaid' && monthly <= 0 && !slip) continue;
    rows.push({
      empCode: e.empCode,
      name: nameOf(e),
      department: e.department?.name || e.departmentText || '',
      status: e.status || '',
      monthlySalary: monthly,
      state,
      // An old payment whose voucher line can't be traced shows no amount.
      paidSalary: paid ? (lineAmount.has(e.empCode) ? lineAmount.get(e.empCode) : null) : inDraft ? draftBy.get(e.empCode) : 0,
      unpaidSalary: state === 'unpaid' ? (slip ? Number(slip.netSalary) || 0 : null) : 0,
      payslipSaved: !!slip,
      payslipSavedAt: slip?.savedAt || null,
      voucherNo: paid ? paid.voucherNo : null,
    });
  }
  return { month: m, year: y, future: false, rows };
}

module.exports = { summary, salaryStatus };
