const prisma = require('../../config/db');
const clinicSvc = require('./clinic.service');
const { fullPatientName } = require('../../utils/patientName');

// Clinic → Transactions → Cash Pending / Credit Pending (owner, 2026-11-17).
//
// Cash Pending: a cash file closed on Discharge and Refund with "Goes to Cash
// Pending". What it owes is its Provisional Bill's Balance (owner,
// 2026-11-18) — the screen shows the Provisional Bill's Bill Amount /
// Discount / Received / Balance, live. The patient pays it later here; each
// receipt is an ordinary admission payment (addAdmissionPayment), tagged
// againstCashPending, so it counts on the day it's received everywhere
// receipts count and lowers the Provisional Bill's Balance.
//
// Credit Pending: card money waits for the bank — CC OPD slips, and since
// 2026-12-16 (migration 103) admission advances, Receiving against Admission
// and Receive Balance taken by card too. When the bank pays, its amount and
// charges are recorded per row (ClinicCcSettlement). Tracking only — the
// revenue is counted as before.

const fail = (status, message) => Object.assign(new Error(message), { status });
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const PKT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' });
const pktToday = () => PKT_DAY.format(new Date());

// ─── Cash Pending ────────────────────────────────────────────────────────────

async function listCashPending({ q, show } = {}) {
  const term = String(q || '').trim();
  const admissions = await prisma.clinicAdmission.findMany({
    where: {
      dischargeCashPending: { gt: 0 },
      ...(term ? { OR: [
        { admissionNo: { contains: term, mode: 'insensitive' } },
        { patientName: { contains: term, mode: 'insensitive' } },
        { phoneNo: { contains: term } },
      ] } : {}),
    },
    select: {
      id: true, admissionNo: true, patientTitle: true, patientName: true, phoneNo: true, status: true,
      dischargeCashPending: true, dischargeCashPendingBy: true,
      payments: { where: { againstCashPending: true }, orderBy: { receivedAt: 'asc' }, select: { id: true, serialNo: true, amount: true, receivedAt: true } },
    },
    orderBy: { id: 'desc' },
  });
  // When each file was (last) closed.
  const logs = admissions.length
    ? await prisma.clinicAdmissionStatusLog.findMany({
        where: { admissionId: { in: admissions.map((a) => a.id) }, toStatus: 'closed' },
        orderBy: { id: 'asc' },
        select: { admissionId: true, changedAt: true },
      })
    : [];
  const closedAt = new Map(logs.map((l) => [l.admissionId, l.changedAt]));
  // Each file's Provisional Bill figures, live.
  const bills = await Promise.all(admissions.map((a) => clinicSvc.getProvisionalBillDetail(a.id).then((d) => d.balanceInfo).catch(() => null)));
  const rows = admissions.map((a, i) => {
    const b = bills[i] || {};
    return {
      admissionId: a.id,
      admissionNo: a.admissionNo,
      patientName: fullPatientName(a.patientTitle, a.patientName),
      phoneNo: a.phoneNo || '',
      status: a.status,
      closedAt: closedAt.get(a.id) || null,
      approvedBy: a.dischargeCashPendingBy || null,
      pendingAtClose: round2(a.dischargeCashPending),
      billAmount: round2(b.billAmount),
      discount: round2(b.discount),
      received: round2(b.amountReceived),
      balance: round2(Math.max(0, Number(b.balance) || 0)),
      receipts: a.payments.map((p) => ({ id: p.id, serialNo: p.serialNo, amount: Number(p.amount), receivedAt: p.receivedAt })),
    };
  });
  const shown = show === 'all' ? rows : show === 'cleared' ? rows.filter((r) => r.balance <= 0) : rows.filter((r) => r.balance > 0);
  return {
    rows: shown,
    totalRemaining: round2(rows.reduce((s, r) => s + r.balance, 0)),
    openCount: rows.filter((r) => r.balance > 0).length,
  };
}

async function receiveCashPending(admissionId, { amount, serialNo, receivedBy, confirmNotDuplicate, backDate, paymentType } = {}, actor = null) {
  const id = Number(admissionId);
  const a = await prisma.clinicAdmission.findUnique({ where: { id }, select: { id: true, dischargeCashPending: true } });
  if (!a || !(Number(a.dischargeCashPending) > 0)) throw fail(404, 'This file has no cash pending');
  // What's owed = the Provisional Bill's Balance now.
  const prov = await clinicSvc.getProvisionalBillDetail(id);
  const remaining = round2(Math.max(0, Number(prov.balanceInfo?.balance) || 0));
  if (!(remaining > 0)) throw fail(400, 'Nothing is pending on this file — its Provisional Bill balance is 0');
  const amt = Number(amount);
  if (!(amt > 0)) throw fail(400, 'Enter the amount received');
  if (amt > remaining + 0.005) throw fail(400, `Only Rs. ${remaining.toLocaleString()} is pending on this file`);
  // Same receipt path as Receiving against Admission (Slip #, back date,
  // the Patients List duplicate check), tagged against the pending balance.
  return clinicSvc.addAdmissionPayment(id, { serialNo, amount: amt, paymentType: paymentType || 'cash', receivedBy, confirmNotDuplicate, backDate, againstCashPending: true, actor });
}

// Provisional Bill: mark (or unmark) a cash file "Goes to Cash Pending"
// before discharge. Nothing is owed yet — the amount is fixed when the file
// closes on Discharge and Refund.
async function setCashPendingMark(admissionId, { marked, changedBy } = {}) {
  const a = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) }, select: { id: true, status: true, patientCategory: true } });
  if (!a) throw fail(404, 'Admission not found');
  if (a.patientCategory === 'panel') throw fail(400, 'Cash Pending is for cash files — a panel file uses "Goes to Other Income"');
  if (a.status === 'closed' || a.status === 'wipeout') throw fail(400, 'This file is already closed');
  return prisma.clinicAdmission.update({
    where: { id: a.id },
    data: marked
      ? { cashPendingMarked: true, cashPendingMarkedBy: String(changedBy || '').trim() || null, cashPendingMarkedAt: new Date() }
      : { cashPendingMarked: false, cashPendingMarkedBy: null, cashPendingMarkedAt: null },
    select: { id: true, cashPendingMarked: true, cashPendingMarkedBy: true, cashPendingMarkedAt: true },
  });
}

// ─── Credit Pending (card money waiting for the bank) ───────────────────────

const CC_TYPES = ['cc', 'c card', 'credit card'];
const ccWhere = (field) => ({ OR: CC_TYPES.map((t) => ({ [field]: { equals: t, mode: 'insensitive' } })) });
const DEAD_ADMISSION = ['wipeout', 'cancelled', 'canceled'];

// Card money sits in four places (owner, 2026-12-16; migration 103) — each
// row of the list is one of them, and a bank settlement points at exactly one:
//   opd                 a CC OPD slip (its total less any balance received later)
//   admissionAdvance    an admission's advance taken by card (patientCategory cc)
//   admissionReceiving  Receiving against Admission by card
//   opdBalance          Receive Balance against a slip, by card
// Excel copies (ADMISSION_IS_EXCEL_ROW / PAYMENT_IS_EXCEL_ROW) stay out, as in
// every other report — their money of record is the Excel row.
const SOURCES = {
  opd:                { key: 'opd', label: 'OPD', fk: 'visitId' },
  admissionAdvance:   { key: 'adv', label: 'Adm. Advance', fk: 'admissionId' },
  admissionReceiving: { key: 'rcv', label: 'Adm. Receiving', fk: 'admissionPaymentId' },
  opdBalance:         { key: 'bal', label: 'Balance', fk: 'opdBalancePaymentId' },
};
const SETTLEMENT_SELECT = { orderBy: { id: 'asc' }, select: { id: true, receivedDate: true, receivedAmount: true, bankCharges: true, bankAccountId: true, remarks: true, createdByName: true } };

function settlementFigures(list) {
  return {
    received: round2(list.reduce((s, x) => s + Number(x.receivedAmount), 0)),
    bankCharges: round2(list.reduce((s, x) => s + Number(x.bankCharges), 0)),
    settled: round2(list.reduce((s, x) => s + Number(x.receivedAmount) + Number(x.bankCharges), 0)),
    settlements: list.map((x) => ({ ...x, receivedAmount: Number(x.receivedAmount), bankCharges: Number(x.bankCharges) })),
  };
}

// `dateAndTerm`: the report applies the dates and the search together (the
// screen's search looks across all dates).
async function listCreditPending({ from, to, q, show, dateAndTerm = false, take = 2000 } = {}) {
  const term = String(q || '').trim();
  const contains = { contains: term, mode: 'insensitive' };
  let range = null;
  if ((!term || dateAndTerm) && (isIsoDate(from) || isIsoDate(to))) {
    // Business days (08:00 → 07:59 PKT).
    const f = isIsoDate(from) ? from : to;
    const t = isIsoDate(to) ? to : f;
    range = { gte: new Date(`${f}T08:00:00+05:00`), lt: new Date(Date.parse(`${t}T08:00:00+05:00`) + 86400000) };
  }
  const and = (...parts) => ({ AND: parts.filter(Boolean) });

  const [visits, admissions, admPayments, balPayments] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: and({ status: 'active' }, ccWhere('paymentType'),
        term ? { OR: [{ serialNo: contains }, { patientName: contains }] } : null,
        range ? { createdAt: range } : null),
      select: {
        id: true, serialNo: true, patientType: true, patientName: true, department: true, totalAmount: true, createdAt: true,
        balancePayments: { select: { amount: true } },
        ccSettlements: SETTLEMENT_SELECT,
      },
      orderBy: { createdAt: 'desc' },
      take,
    }),
    prisma.clinicAdmission.findMany({
      where: and(ccWhere('patientCategory'), { advancePayment: { gt: 0 } }, { status: { notIn: DEAD_ADMISSION } },
        term ? { OR: [{ serialNo: contains }, { patientName: contains }, { admissionNo: contains }] } : null,
        range ? { createdAt: range } : null),
      select: { id: true, serialNo: true, admissionNo: true, patientTitle: true, patientName: true, advancePayment: true, createdAt: true, ccSettlements: SETTLEMENT_SELECT },
      orderBy: { createdAt: 'desc' },
      take,
    }),
    prisma.clinicAdmissionPayment.findMany({
      where: and(ccWhere('paymentType'), { admission: { status: { notIn: DEAD_ADMISSION } } },
        term ? { OR: [{ serialNo: contains }, { admission: { patientName: contains } }, { admission: { admissionNo: contains } }] } : null,
        range ? { receivedAt: range } : null),
      select: { id: true, serialNo: true, amount: true, receivedAt: true, admission: { select: { admissionNo: true, patientTitle: true, patientName: true } }, ccSettlements: SETTLEMENT_SELECT },
      orderBy: { receivedAt: 'desc' },
      take,
    }),
    prisma.clinicOpdBalancePayment.findMany({
      where: and(ccWhere('paymentType'), { visit: { status: 'active' } },
        term ? { OR: [{ serialNo: contains }, { visit: { serialNo: contains } }, { visit: { patientName: contains } }] } : null,
        range ? { receivedAt: range } : null),
      select: { id: true, serialNo: true, amount: true, receivedAt: true, visit: { select: { serialNo: true, patientType: true, patientName: true, department: true } }, ccSettlements: SETTLEMENT_SELECT },
      orderBy: { receivedAt: 'desc' },
      take,
    }),
  ]);
  const [excelAdmissions, excelPayments] = await Promise.all([
    clinicSvc.idsMatching('ClinicAdmission', clinicSvc.ADMISSION_IS_EXCEL_ROW, admissions.map((a) => a.id)),
    clinicSvc.idsMatching('ClinicAdmissionPayment', clinicSvc.PAYMENT_IS_EXCEL_ROW, admPayments.map((p) => p.id)),
  ]);

  const row = (source, id, fields, amount, settlementList, balancePaid = 0) => {
    const f = settlementFigures(settlementList);
    return {
      key: `${SOURCES[source].key}-${id}`, source, sourceId: id, typeLabel: SOURCES[source].label,
      visitId: source === 'opd' ? id : null,
      admissionNo: null, ...fields,
      amount: round2(amount), balancePaid: round2(balancePaid),
      received: f.received, bankCharges: f.bankCharges,
      pending: round2(Math.max(0, amount - balancePaid - f.settled)),
      settlements: f.settlements,
    };
  };
  const name = fullPatientName;
  const rows = [
    // Part already taken through Receive Balance against Slip comes off the
    // slip (a card balance is its own row below).
    ...visits.map((v) => row('opd', v.id,
      { serialNo: v.serialNo, patientName: name(v.patientType, v.patientName), department: v.department, createdAt: v.createdAt },
      Number(v.totalAmount) || 0, v.ccSettlements, v.balancePayments.reduce((s, p) => s + Number(p.amount), 0))),
    ...admissions.filter((a) => !excelAdmissions.has(a.id)).map((a) => row('admissionAdvance', a.id,
      { serialNo: a.serialNo || '', admissionNo: a.admissionNo, patientName: name(a.patientTitle, a.patientName), department: 'Admission Advance', createdAt: a.createdAt },
      Number(a.advancePayment) || 0, a.ccSettlements)),
    ...admPayments.filter((p) => !excelPayments.has(p.id)).map((p) => row('admissionReceiving', p.id,
      { serialNo: p.serialNo, admissionNo: p.admission?.admissionNo || null, patientName: name(p.admission?.patientTitle, p.admission?.patientName), department: 'Admission Receiving', createdAt: p.receivedAt },
      Number(p.amount) || 0, p.ccSettlements)),
    ...balPayments.map((b) => row('opdBalance', b.id,
      { serialNo: b.serialNo || b.visit?.serialNo || '', slipNo: b.visit?.serialNo || null, patientName: name(b.visit?.patientType, b.visit?.patientName), department: `Balance — Slip # ${b.visit?.serialNo || ''}`.trim(), createdAt: b.receivedAt },
      Number(b.amount) || 0, b.ccSettlements)),
  ].sort((x, y) => new Date(y.createdAt) - new Date(x.createdAt));

  const shown = show === 'all' ? rows : show === 'settled' ? rows.filter((r) => r.pending <= 0) : rows.filter((r) => r.pending > 0);
  return { rows: shown, totalPending: round2(rows.reduce((s, r) => s + r.pending, 0)), pendingCount: rows.filter((r) => r.pending > 0).length };
}

// The ticked rows: `items` [{ source, id }] (or `keys` ['adv-5', …]); the old
// screen's `visitIds` still mean OPD slips.
function pickedKeys({ items, keys, visitIds }) {
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const src = SOURCES[it?.source];
    const id = Number(it?.id);
    if (src && Number.isInteger(id) && id > 0) out.push(`${src.key}-${id}`);
  }
  for (const k of Array.isArray(keys) ? keys : []) if (/^(opd|adv|rcv|bal)-\d+$/.test(String(k))) out.push(String(k));
  for (const v of Array.isArray(visitIds) ? visitIds : []) { const id = Number(v); if (Number.isInteger(id) && id > 0) out.push(`opd-${id}`); }
  return [...new Set(out)];
}

// The bank paid for one or more rows: the amount it credited, the rest of
// those rows' pending is its charges, shared in proportion to each row.
async function settleCreditPending({ items, keys, visitIds, receivedDate, receivedAmount, remarks, createdByName, bankAccountId } = {}) {
  const wanted = pickedKeys({ items, keys, visitIds });
  if (!wanted.length) throw fail(400, 'Tick the slips the bank has paid');
  const day = isIsoDate(receivedDate) ? receivedDate : null;
  if (!day) throw fail(400, 'Select the date the bank paid');
  if (day > pktToday()) throw fail(400, 'The received date can\'t be in the future');
  const { rows } = await listCreditPending({ show: 'all', take: 20000 });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const picked = wanted.map((k) => byKey.get(k));
  if (picked.some((r) => !r)) throw fail(400, 'A ticked row is not card money waiting for the bank');
  const done = picked.find((r) => r.pending <= 0);
  if (done) throw fail(400, `Slip # ${done.serialNo} is already settled`);
  const total = round2(picked.reduce((s, r) => s + r.pending, 0));
  const got = round2(receivedAmount);
  if (!(got > 0)) throw fail(400, 'Enter the amount the bank paid');
  if (got > total + 0.005) throw fail(400, `The bank amount is more than these slips' pending total (Rs. ${total.toLocaleString()})`);
  const charges = round2(total - got);
  // Optional (Bank Reconciliation, 077): the bank account the money came into.
  const bankId = bankAccountId ? Number(bankAccountId) : null;
  if (bankId && !(await prisma.accBankAccount.findUnique({ where: { id: bankId }, select: { id: true } }))) throw fail(400, 'Bank Account not found');

  // Split received / charges by each row's pending; the last row takes the
  // rounding so the parts add up exactly.
  let leftGot = got;
  let leftCharges = charges;
  const parts = picked.map((r, i) => {
    if (i === picked.length - 1) return { r, received: round2(leftGot), charges: round2(leftCharges) };
    const share = total ? r.pending / total : 0;
    const rec = round2(got * share);
    const ch = round2(r.pending - rec);
    leftGot = round2(leftGot - rec);
    leftCharges = round2(leftCharges - ch);
    return { r, received: rec, charges: ch };
  });
  await prisma.$transaction(parts.map((p) => prisma.clinicCcSettlement.create({
    data: {
      [SOURCES[p.r.source].fk]: p.r.sourceId,
      receivedDate: new Date(`${day}T00:00:00Z`), receivedAmount: p.received, bankCharges: p.charges,
      bankAccountId: bankId,
      remarks: String(remarks || '').trim() || null, createdByName: String(createdByName || '').trim() || null,
    },
  })));
  return { slips: parts.length, received: got, bankCharges: charges };
}

async function undoCreditSettlement(id) {
  const s = await prisma.clinicCcSettlement.findUnique({ where: { id: Number(id) } });
  if (!s) throw fail(404, 'Not found');
  // A bank-statement match on it goes too (the statement line is unmatched).
  await prisma.$transaction([
    prisma.accBankReconLink.deleteMany({ where: { bookType: 'cc', bookId: s.id } }),
    prisma.clinicCcSettlement.delete({ where: { id: s.id } }),
  ]);
  return { id: s.id };
}

// ─── Reports (Clinic → Reports, owner 2026-11-18) ───────────────────────────
// Same figures as the two Transactions screens, as printable reports.

const PKT_DATE = (d) => (d ? PKT_DAY.format(new Date(d)) : null);
const inDates = (day, from, to) => (!isIsoDate(from) || (day && day >= from)) && (!isIsoDate(to) || (day && day <= to));
const sumBy = (rows, k) => round2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));

// Cash Pending files; From / To = the day the file was closed (blank = all).
async function cashPendingReport({ from, to, show = 'pending', q } = {}) {
  const { rows: all } = await listCashPending({ q, show: 'all' });
  const rows = all
    .filter((r) => inDates(PKT_DATE(r.closedAt), from, to))
    .filter((r) => (show === 'all' ? true : show === 'cleared' ? r.balance <= 0 : r.balance > 0))
    .sort((a, b) => (new Date(a.closedAt || 0) - new Date(b.closedAt || 0)) || String(a.admissionNo).localeCompare(String(b.admissionNo)));
  rows.forEach((r) => { r.receivedAgainstPending = round2(r.receipts.reduce((s, p) => s + p.amount, 0)); });
  return {
    filters: { from: isIsoDate(from) ? from : null, to: isIsoDate(to) ? to : null, show, q: String(q || '').trim() || null },
    rows,
    totals: {
      files: rows.length,
      billAmount: sumBy(rows, 'billAmount'), discount: sumBy(rows, 'discount'), received: sumBy(rows, 'received'),
      balance: sumBy(rows, 'balance'), pendingAtClose: sumBy(rows, 'pendingAtClose'), receivedAgainstPending: sumBy(rows, 'receivedAgainstPending'),
    },
  };
}

// Card money; From / To = the business day it was taken (blank = all).
async function creditPendingReport({ from, to, show = 'pending', q } = {}) {
  const { rows: all } = await listCreditPending({ from, to, q, show: 'all', dateAndTerm: true, take: 20000 });
  const rows = all
    .filter((r) => (show === 'all' ? true : show === 'settled' ? r.pending <= 0 : r.pending > 0))
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const bankIds = [...new Set(rows.flatMap((r) => r.settlements.map((x) => x.bankAccountId)).filter(Boolean))];
  const banks = bankIds.length ? await prisma.accBankAccount.findMany({ where: { id: { in: bankIds } }, select: { id: true, bankName: true } }) : [];
  const bankName = new Map(banks.map((b) => [b.id, b.bankName]));
  rows.forEach((r) => r.settlements.forEach((x) => { x.bankName = x.bankAccountId ? bankName.get(x.bankAccountId) || null : null; }));
  return {
    filters: { from: isIsoDate(from) ? from : null, to: isIsoDate(to) ? to : null, show, q: String(q || '').trim() || null },
    rows,
    totals: {
      slips: rows.length,
      amount: sumBy(rows, 'amount'), balancePaid: sumBy(rows, 'balancePaid'), received: sumBy(rows, 'received'),
      bankCharges: sumBy(rows, 'bankCharges'), pending: sumBy(rows, 'pending'),
    },
  };
}

module.exports = {
  listCashPending, receiveCashPending, setCashPendingMark, listCreditPending, settleCreditPending, undoCreditSettlement,
  cashPendingReport, creditPendingReport,
};
