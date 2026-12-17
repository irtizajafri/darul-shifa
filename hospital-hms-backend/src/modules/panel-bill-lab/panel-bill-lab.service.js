const prisma = require('../../config/db');
// Pure text helpers only (no tables): the same H/L rule as Laboratories.
const { patientGroup, flagFor } = require('../laboratory/laboratory.service');

// Panels → Billing → Laboratory popup → Result / Print (owner, 2026-12-08).
// A lab report for the Laboratory items added on a panel bill — Admission #
// (ClinicPanelBillingItem) or Slip # (ClinicPanelOpdBillingItem) — one report
// per bill per date, printed in the department-wise lab format.
//  - Serial # and results are typed by hand.
//  - Test lines, units, reference ranges and the department come from
//    Laboratories → Setup (LabTest / LabParameter / LabCategory), read only.
//  - Kept apart: nothing is read from or written to Laboratories results, Lab
//    Billing (PanelLab*) or any slip. Bills are only read.
// Its own tables (migration 096): PanelBillLabReport — the Serial # per bill
// per date — and PanelBillLabResult — one per bill item, so a result follows
// its item when the item's date is moved.

const fail = (status, message) => Object.assign(new Error(message), { status });
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const text = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};
const toInt = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null;
};

const LAB_DEPARTMENT = 'Laboratory';
const SERIAL_MAX = 40;
const ROWS_ORDER = { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] };

const PKT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' });
const pktDay = (d) => PKT_DAY.format(new Date(d));
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(new Date(`${s}T00:00:00+05:00`).getTime());
const dayStart = (iso) => new Date(`${iso}T00:00:00+05:00`);
const dayEnd = (iso) => new Date(`${iso}T23:59:59.999+05:00`);

// The popup's Laboratory rows: every item grouped into Laboratory that isn't
// a "removed" marker (same as the Billing screen's manualDiagnosticRows).
const labItemWhere = { groupInto: { equals: LAB_DEPARTMENT, mode: 'insensitive' }, excluded: false };
const itemDay = (it) => pktDay(it.date || it.createdAt);
const itemDayWhere = (day) => ({
  OR: [
    { date: { gte: dayStart(day), lte: dayEnd(day) } },
    { date: null, createdAt: { gte: dayStart(day), lte: dayEnd(day) } },
  ],
});

function ageText(v) {
  const parts = [];
  if (v.age) parts.push(`${v.age}Y`);
  if (v.ageMonths) parts.push(`${v.ageMonths}M`);
  if (v.ageDays) parts.push(`${v.ageDays}D`);
  return parts.join(' ');
}

const PANEL_IDS = { panelCompanyId: true, panelEmployeeId: true };
const SOURCES = {
  admission: {
    billNoLabel: 'Admission #',
    load: (id) => prisma.clinicAdmission.findUnique({
      where: { id },
      select: {
        id: true, admissionNo: true, mrNo: true, patientTitle: true, patientName: true, ageYears: true, ageMonths: true, ageDays: true,
        gender: true, referredBy: true, status: true, ...PANEL_IDS,
      },
    }),
    // → the shape patientGroup / ageText use
    person: (a) => ({ ...a, age: a.ageYears, patientType: a.patientTitle, billNo: a.admissionNo }),
    items: (where) => prisma.clinicPanelBillingItem.findMany({ where, orderBy: { id: 'asc' } }),
    parentField: 'admissionId',
  },
  opd: {
    billNoLabel: 'Slip #',
    load: (id) => prisma.clinicOpdVisit.findUnique({
      where: { id },
      select: {
        id: true, serialNo: true, mrNo: true, patientType: true, patientName: true, age: true, ageMonths: true, ageDays: true,
        gender: true, referredBy: true, admitNo: true, status: true, ...PANEL_IDS,
      },
    }),
    person: (v) => ({ ...v, billNo: v.serialNo }),
    items: (where) => prisma.clinicPanelOpdBillingItem.findMany({ where, orderBy: { id: 'asc' } }),
    parentField: 'opdVisitId',
  },
};

async function labSubDepartments() {
  const depts = await prisma.clinicDepartment.findMany({ select: { id: true, name: true } });
  const ids = depts.filter((d) => norm(d.name) === norm(LAB_DEPARTMENT)).map((d) => d.id);
  if (!ids.length) return [];
  return prisma.clinicSubDepartment.findMany({ where: { departmentId: { in: ids } }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } });
}

async function panelNames(p) {
  const [company, employee] = await Promise.all([
    p.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: p.panelCompanyId }, select: { name: true } }) : null,
    p.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: p.panelEmployeeId }, select: { empCode: true, name: true } }) : null,
  ]);
  return { panelName: company?.name || null, empCode: employee?.empCode || null, employeeName: employee?.name || null };
}

// The bill, its Laboratory items on that date and each item's Laboratories
// setup (matched by the item's name, or code, to a Clinic LABORATORY test).
async function loadReport(sourceType, rawParentId, day) {
  const src = SOURCES[sourceType];
  const parentId = toInt(rawParentId);
  if (!src || !parentId) throw fail(400, 'Bill not found');
  if (!isIsoDate(day)) throw fail(400, 'Date is not valid');
  const parent = await src.load(parentId);
  if (!parent || ['cancelled', 'canceled'].includes(String(parent.status).toLowerCase())) throw fail(404, 'Bill not found');

  const items = (await src.items({ ...labItemWhere, [src.parentField]: parentId, ...itemDayWhere(day) }))
    .filter((it) => itemDay(it) === day);
  const subDepts = await labSubDepartments();
  const byName = new Map();
  subDepts.forEach((sd) => { if (!byName.has(norm(sd.name))) byName.set(norm(sd.name), sd); });
  subDepts.forEach((sd) => { if (sd.code && !byName.has(norm(sd.code))) byName.set(norm(sd.code), sd); });
  const lines = items.map((it) => {
    const sd = byName.get(norm(it.description)) || null;
    return { itemId: it.id, name: it.description, subDeptId: sd?.id || null, code: sd?.code || '' };
  });
  const subIds = [...new Set(lines.map((l) => l.subDeptId).filter(Boolean))];
  const setups = subIds.length
    ? await prisma.labTest.findMany({
        where: { subDeptId: { in: subIds } },
        include: { category: { select: { name: true, sortOrder: true } }, parameters: { where: { isActive: true }, ...ROWS_ORDER } },
      })
    : [];
  return { sourceType, src, parentId, day, person: src.person(parent), lines, setupBySub: new Map(setups.map((t) => [t.subDeptId, t])) };
}

const isTyped = (values) => (Array.isArray(values) ? values : []).some((v) => (v.kind || 'param') === 'param' && v.value);

async function getReport(sourceType, parentId, day) {
  const rep = await loadReport(sourceType, parentId, day);
  const [report, results, panel] = await Promise.all([
    prisma.panelBillLabReport.findUnique({ where: { sourceType_parentId_reportDay: { sourceType, parentId: rep.parentId, reportDay: day } } }),
    rep.lines.length
      ? prisma.panelBillLabResult.findMany({ where: { sourceType, itemId: { in: rep.lines.map((l) => l.itemId) } } })
      : [],
    panelNames(rep.person),
  ]);
  const resultByItem = new Map(results.map((r) => [r.itemId, r]));
  const p = rep.person;
  return {
    visit: {
      sourceType, parentId: rep.parentId, day,
      billNoLabel: rep.src.billNoLabel, billNo: p.billNo,
      mrNo: p.mrNo, patientType: p.patientType, patientName: p.patientName,
      age: ageText(p), gender: p.gender, referredBy: p.referredBy || null,
      createdAt: dayStart(day), patientGroup: patientGroup(p),
      ...panel,
    },
    report: report ? {
      id: report.id, serialNo: report.serialNo, printCount: report.printCount,
      updatedByName: report.updatedByName || report.createdByName, updatedAt: report.updatedAt,
    } : null,
    tests: rep.lines.map((l) => {
      const setup = l.subDeptId ? rep.setupBySub.get(l.subDeptId) : null;
      const rows = setup?.parameters || [];
      const r = resultByItem.get(l.itemId);
      // A saved value is tied to its setup row by id; a row removed and made
      // again (new id) is tied back by name, so its box isn't shown empty.
      const liveIds = new Set(rows.map((x) => x.id));
      const idByName = new Map(rows.filter((x) => x.kind === 'param').map((x) => [x.name.trim().toLowerCase(), x.id]));
      const linkOf = (v) => (v.parameterId && liveIds.has(v.parameterId)
        ? v.parameterId
        : (v.kind || 'param') === 'param' ? idByName.get(String(v.parameterName || '').trim().toLowerCase()) ?? null : null);
      const values = Array.isArray(r?.values) ? r.values : [];
      return {
        itemId: l.itemId,
        subDeptId: l.subDeptId,
        code: l.code,
        name: l.name,
        categoryName: setup?.category?.name || null,
        categorySort: setup?.category?.sortOrder ?? null,
        sampleType: setup?.sampleType || null,
        parameters: rows.map((x) => ({
          id: x.id, kind: x.kind, name: x.name, unit: x.unit, referenceRange: x.referenceRange, noteText: x.noteText,
          resultType: x.resultType, options: x.options,
        })),
        result: r ? {
          id: r.id, status: isTyped(values) || r.remarks ? 'done' : 'pending', remarks: r.remarks,
          enteredByName: r.enteredByName, enteredAt: r.enteredAt, updatedByName: r.updatedByName, updatedAt: r.updatedAt,
          values: values.map((v) => ({ ...v, parameterId: linkOf(v) })),
        } : null,
      };
    }),
  };
}

// Saves the Serial # and every test sent. A test with nothing typed and no
// saved result is left alone; a saved one cleared to nothing is removed. The
// report rows are stored as they are now, with the typed values, so a reprint
// shows the report as saved.
async function saveReport(sourceType, parentId, day, { serialNo, tests, userName } = {}) {
  const rep = await loadReport(sourceType, parentId, day);
  const serial = text(serialNo);
  if (serial && serial.length > SERIAL_MAX) throw fail(400, `Serial # cannot be longer than ${SERIAL_MAX} characters`);
  const who = text(userName);
  const group = patientGroup(rep.person);
  const lineByItem = new Map(rep.lines.map((l) => [l.itemId, l]));
  const existing = rep.lines.length
    ? await prisma.panelBillLabResult.findMany({ where: { sourceType, itemId: { in: rep.lines.map((l) => l.itemId) } } })
    : [];
  const existingByItem = new Map(existing.map((r) => [r.itemId, r]));

  const plans = [];
  for (const t of Array.isArray(tests) ? tests : []) {
    const line = lineByItem.get(Number(t.itemId));
    if (!line) throw fail(400, 'This test is not on this report');
    const params = (line.subDeptId && rep.setupBySub.get(line.subDeptId)?.parameters) || [];
    const entered = t.values && typeof t.values === 'object' ? t.values : {};
    const values = params.map((p, i) => {
      const value = p.kind === 'param' ? text(entered[p.id]) : null;
      return {
        parameterId: p.id, kind: p.kind, parameterName: p.name, unit: p.unit, referenceRange: p.referenceRange,
        noteText: p.noteText, value,
        flag: p.kind === 'param' && p.resultType === 'number' ? flagFor(value, p.referenceRange, group) : '', sortOrder: i,
      };
    });
    const remarks = text(t.remarks);
    const saved = existingByItem.get(line.itemId);
    const filled = isTyped(values) || !!remarks;
    if (!saved && !filled) continue;
    plans.push({ line, values, remarks, saved, filled });
  }

  await prisma.$transaction(async (tx) => {
    const key = { sourceType_parentId_reportDay: { sourceType, parentId: rep.parentId, reportDay: day } };
    const report = await tx.panelBillLabReport.findUnique({ where: key });
    if (report) {
      if ((report.serialNo || null) !== serial || plans.length) await tx.panelBillLabReport.update({ where: { id: report.id }, data: { serialNo: serial, updatedByName: who } });
    } else if (serial || plans.some((p) => p.filled)) {
      await tx.panelBillLabReport.create({ data: { sourceType, parentId: rep.parentId, reportDay: day, serialNo: serial, createdByName: who, updatedByName: who } });
    }
    for (const p of plans) {
      if (!p.filled) {
        await tx.panelBillLabResult.delete({ where: { id: p.saved.id } });
        continue;
      }
      const data = { parentId: rep.parentId, subDeptId: p.line.subDeptId, testName: p.line.name || '', remarks: p.remarks, values: p.values, updatedByName: who };
      if (p.saved) await tx.panelBillLabResult.update({ where: { id: p.saved.id }, data });
      else await tx.panelBillLabResult.create({ data: { ...data, sourceType, itemId: p.line.itemId, enteredByName: who } });
    }
  });
  return getReport(sourceType, parentId, day);
}

async function markPrinted(sourceType, parentId, day) {
  const id = toInt(parentId);
  if (!SOURCES[sourceType] || !id || !isIsoDate(day)) return { count: 0 };
  const r = await prisma.panelBillLabReport.updateMany({ where: { sourceType, parentId: id, reportDay: day }, data: { printCount: { increment: 1 } } });
  return { count: r.count };
}

module.exports = { getReport, saveReport, markPrinted };
