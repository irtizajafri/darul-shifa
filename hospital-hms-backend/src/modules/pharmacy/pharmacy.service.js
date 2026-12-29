const prisma = require('../../config/db');
const { fullPatientName } = require('../../utils/patientName');

// Al Shifa Hospital Pharmacy — the 7th module (owner, 2026-11-17).
// Goods Demand (GD) → Goods Issuance (GIN), the same flow as Inventory's, but
// kept fully apart from Inventory: no stock is kept or checked, no suppliers
// or categories. A GIN can't issue more than its GD asked for.
//   Medicines   — Clinic's Medicine List (ClinicMedicine); its retail price
//                 is the GIN's default rate, editable at issue.
//   Department  — Inventory → Master Setup → Departments (required, as in
//                 Inventory's GD; owner 2026-11-17). Only the list is read.
//   Patient     — an Admission # or a Panel Slip # (optional, not both),
//                 checked the way Inventory checks them.
//   Issued To   — an HR employee.
// Patient bill (owner, 2026-12-16; migration 106): a GIN on an Admission #
// makes, in the same save, the same Outside Store line on the Provisional
// Bill that staff type by hand (store "AL SHIFA HOSPITAL PHARMACY"); from
// there it is the hand-typed flow, nothing new. An accepted MRN adds a minus
// "Return:" line for each GIN line still on the bill. Panel Slip # GINs are
// read live by the clinic's panel bills; a slip on an admission's bill has
// its medicine moved onto that admission (syncSlipPharmacy, 2026-12-28).

const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (v) => {
  const s = String(v ?? '').trim();
  return s || null;
};
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const PKT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' });
const pktToday = () => PKT_DAY.format(new Date());
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const QTY_EPS = 1e-9;

// "YYYYMMDD" + 3-digit number for the day + "-gd" / "-gin", like Inventory
// (20261117001-gd). Made inside the save's transaction; a clash on the
// unique code (two saves at once) is retried.
async function nextCode(tx, model, suffix, day) {
  const prefix = day.replace(/-/g, '');
  const rows = await tx[model].findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
  const max = rows.reduce((m, r) => {
    const n = Number(String(r.code).split('-')[0].slice(8));
    return Number.isFinite(n) && n > m ? n : m;
  }, 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}-${suffix}`;
}
async function withCodeRetry(fn) {
  for (let i = 0; i < 4; i += 1) {
    try {
      return await fn();
    } catch (e) {
      if (e?.code === 'P2002' && i < 3) continue;
      throw e;
    }
  }
  return null;
}

// ─── Lookups ─────────────────────────────────────────────────────────────────

async function searchMedicines(q) {
  const term = String(q || '').trim();
  return prisma.clinicMedicine.findMany({
    where: {
      status: 'active',
      ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { code: { contains: term, mode: 'insensitive' } }] } : {}),
    },
    select: { id: true, code: true, name: true, packSize: true, retailPrice: true },
    orderBy: { name: 'asc' },
    take: 40,
  });
}

// ─── Panel visit → one parent slip (owner, 2026-12-28) ───────────────────────
// A panel patient's visit is every active panel slip of the same patient in
// one hospital business day (08:00 → 07:59 PKT) — the same patient match as
// the clinic's slips (Panel Employee + Dependent, else Company + Patient
// Name). Its medicine goes on ONE slip, the parent: the day's first General
// OPD / Consultant OPD slip, else the first Emergency / Ambulance slip, else
// the day's first slip. The GD picker shows only parents.
const PRIMARY_DEPTS = ['General OPD', 'Consultant OPD'];
const EXEMPT_DEPTS = ['Emergency', 'Ambulance'];
const VISIT_SELECT = {
  id: true, serialNo: true, status: true, paymentType: true, patientType: true, patientName: true, department: true, createdAt: true,
  panelCompanyId: true, panelEmployeeId: true, panelDependentId: true, admitNo: true, adjustPayment: true,
};
// The business day is named for its 08:00 start (08:00 PKT = 03:00 UTC).
const bizDayOf = (d) => new Date(new Date(d).getTime() - 3 * 3600000).toISOString().slice(0, 10);
const bizStart = (day) => new Date(`${day}T03:00:00.000Z`);
const nameKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
const whoOf = (v) => (v.panelEmployeeId ? `e${v.panelEmployeeId}:${v.panelDependentId || 0}` : `c${v.panelCompanyId || 0}:${nameKey(v.patientName)}`);
const visitKey = (v) => `${bizDayOf(v.createdAt)}|${whoOf(v)}`;
const isPanelVisit = (v) => String(v?.paymentType || '').toLowerCase() === 'panel';
function pickParent(members) {
  const sorted = [...members].sort((a, b) => (new Date(a.createdAt) - new Date(b.createdAt)) || (a.id - b.id));
  return sorted.find((m) => PRIMARY_DEPTS.includes(m.department))
    || sorted.find((m) => EXEMPT_DEPTS.includes(m.department))
    || sorted[0];
}
// Active panel slips in the given business days whose patient is one of
// `people` (slip rows), grouped by visit key.
async function visitGroups(people) {
  const days = [...new Set(people.map((p) => bizDayOf(p.createdAt)))];
  if (!days.length) return new Map();
  const empIds = [...new Set(people.map((p) => p.panelEmployeeId).filter(Boolean))];
  const names = [...new Set(people.filter((p) => !p.panelEmployeeId).map((p) => String(p.patientName || '').trim()).filter(Boolean))];
  const who = [
    ...(empIds.length ? [{ panelEmployeeId: { in: empIds } }] : []),
    ...names.map((n) => ({ panelEmployeeId: null, patientName: { equals: n, mode: 'insensitive' } })),
  ];
  if (!who.length) return new Map();
  const rows = await prisma.clinicOpdVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      OR: days.map((d) => ({ createdAt: { gte: bizStart(d), lt: new Date(bizStart(d).getTime() + 86400000) } })),
      AND: [{ OR: who }],
    },
    select: VISIT_SELECT,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const groups = new Map();
  for (const r of rows) {
    const k = visitKey(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return groups;
}
// The parent slip of this slip's visit (the slip itself when it is the
// parent, or when it isn't an active panel slip — assertPatient says why).
async function parentSlipOf(slip) {
  const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: VISIT_SELECT });
  if (!v || !isPanelVisit(v) || v.status !== 'active') return v;
  const members = (await visitGroups([v])).get(visitKey(v)) || [v];
  return pickParent(members);
}
// Every active panel slip of this slip's visit (oldest first); [] when it
// isn't an active panel slip.
async function visitSlipsOf(slip) {
  const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: VISIT_SELECT });
  if (!v || !isPanelVisit(v) || v.status !== 'active') return [];
  const members = (await visitGroups([v])).get(visitKey(v)) || [v];
  return [...members].sort((a, b) => (new Date(a.createdAt) - new Date(b.createdAt)) || (a.id - b.id));
}
// GD picker: parent slips only, each with the visit's other slips.
async function searchParentSlips(q) {
  const term = text(q);
  const candidates = await prisma.clinicOpdVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      ...(term ? { OR: [{ serialNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] } : {}),
    },
    select: VISIT_SELECT,
    orderBy: { id: 'desc' },
    take: 60,
  });
  const groups = await visitGroups(candidates);
  const seen = new Set();
  const out = [];
  for (const c of candidates) {
    const k = visitKey(c);
    if (seen.has(k)) continue;
    seen.add(k);
    const members = groups.get(k) || [c];
    const parent = pickParent(members);
    out.push({
      id: parent.id,
      admissionNo: parent.serialNo, // same key name as the clinic's slip search — the picker's row shape
      patientName: fullPatientName(parent.patientType, parent.patientName),
      department: parent.department || '',
      createdAt: parent.createdAt,
      admitNo: parent.admitNo && parent.adjustPayment ? parent.admitNo : null,
      slips: members.filter((m) => m.id !== parent.id).map((m) => ({ serialNo: m.serialNo, department: m.department || '' })),
    });
  }
  return out;
}

// A slip carried on an admission's bill (Admit # + Adjust Payment) has its
// medicine on that admission's Provisional Bill, not on the slip.
const linkedAdmissionNo = (v) => (v && v.status === 'active' && v.adjustPayment && text(v.admitNo)) || null;

// Same rules as Inventory's GD/GIN (assertAdmissionOpenForIssue /
// assertPanelSlipOpenForIssue): a real admission whose file isn't closed or
// wiped out; a real, active panel slip whose company cheque hasn't come in.
// toParent (new GD only): a slip # goes to its visit's parent slip, and a
// parent slip on an admission's bill goes to that admission
// (movedFromSlipNo keeps the slip).
async function assertPatient({ admissionNumber, opdSlipNo }, verb = 'issued', { toParent = false } = {}) {
  const adm = text(admissionNumber);
  let slip = text(opdSlipNo);
  if (adm && slip) throw fail(400, 'Choose either an Admission # or a Panel Slip #, not both');
  if (adm) {
    const a = await prisma.clinicAdmission.findUnique({ where: { admissionNo: adm }, select: { status: true, patientTitle: true, patientName: true } });
    if (!a) throw fail(400, `Admission # ${adm} not found`);
    if (a.status === 'closed' || a.status === 'wipeout') throw fail(400, `Admission # ${adm} file is ${a.status === 'closed' ? 'closed' : 'wiped out'} — no more medicine can be ${verb} on it`);
    return { admissionNumber: adm, opdSlipNo: null, movedFromSlipNo: null, patientName: fullPatientName(a.patientTitle, a.patientName) };
  }
  if (slip) {
    const typed = slip;
    let v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: VISIT_SELECT });
    if (!v) throw fail(400, `Slip # ${slip} not found`);
    if (!isPanelVisit(v)) throw fail(400, `Slip # ${slip} is not a panel slip`);
    if (v.status !== 'active') throw fail(400, `Slip # ${slip} has been cancelled`);
    if (toParent) {
      v = (await parentSlipOf(slip)) || v;
      slip = v.serialNo;
    }
    const linked = toParent ? linkedAdmissionNo(v) : null;
    if (linked) {
      const onAdm = await assertPatient({ admissionNumber: linked }, verb);
      return { ...onAdm, movedFromSlipNo: slip, typedSlipNo: typed };
    }
    const cheque = await prisma.clinicPanelChequeReceiptOpdItem.findUnique({ where: { opdVisitId: v.id }, select: { id: true } });
    const partOf = slip !== typed ? ` (the parent slip of Slip # ${typed}'s visit)` : '';
    if (cheque) throw fail(400, `Slip # ${slip}${partOf}: the panel cheque has come in (bill final) — no more medicine can be ${verb} on it`);
    return { admissionNumber: null, opdSlipNo: slip, movedFromSlipNo: null, typedSlipNo: typed, patientName: fullPatientName(v.patientType, v.patientName) };
  }
  return { admissionNumber: null, opdSlipNo: null, movedFromSlipNo: null, patientName: null };
}

// ─── Provisional Bill (owner, 2026-12-16) ────────────────────────────────────
// The Outside Store this module's medicine is billed under, found by name
// (its id differs between databases). Missing → the GIN isn't saved, so no
// medicine is issued without its bill line.
const AL_SHIFA_STORE_NAME = 'AL SHIFA HOSPITAL PHARMACY';
const storeKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toUpperCase();
async function alShifaStore(client) {
  const hits = (await client.clinicPharmacyStore.findMany({ select: { id: true, name: true, status: true }, orderBy: { id: 'asc' } }))
    .filter((s) => storeKey(s.name) === AL_SHIFA_STORE_NAME);
  const store = hits.find((s) => s.status === 'active') || hits[0];
  if (!store) throw fail(400, `Medical Store "${AL_SHIFA_STORE_NAME}" not found — add it on the Provisional Bill (Pharmacy → Outside Store), then save the GIN again`);
  return store;
}
const isClosedFile = (status) => status === 'closed' || status === 'wipeout';

// ─── Goods Demand (GD) ───────────────────────────────────────────────────────

const GD_INCLUDE = {
  items: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
  gins: { select: { id: true, code: true, issueDate: true, totalAmount: true }, orderBy: { id: 'asc' } },
};

async function createGD({ requestDate, departmentId, admissionNumber, opdSlipNo, patientName, comment, items, createdByName } = {}) {
  const day = isIsoDate(requestDate) ? requestDate : pktToday();
  if (day > pktToday()) throw fail(400, 'Request Date can\'t be in the future');
  const dept = departmentId ? await prisma.inventoryDepartment.findUnique({ where: { id: Number(departmentId) }, select: { id: true, name: true, status: true } }) : null;
  if (!dept) throw fail(400, 'Select the Department');
  if (dept.status !== 'active') throw fail(400, `Department ${dept.name} is inactive`);
  // A Panel Slip # goes to its visit's parent slip (owner, 2026-12-28).
  const patient = await assertPatient({ admissionNumber, opdSlipNo }, 'issued', { toParent: true });

  const lines = (Array.isArray(items) ? items : []).map((it, i) => ({ medicineId: Number(it.medicineId), quantity: Number(it.quantity), i }));
  if (!lines.length) throw fail(400, 'Add at least one medicine');
  const bad = lines.find((l) => !Number.isInteger(l.medicineId) || !(l.quantity > 0));
  if (bad) throw fail(400, `Line ${bad.i + 1}: pick a medicine and enter a quantity above 0`);
  const meds = await prisma.clinicMedicine.findMany({ where: { id: { in: lines.map((l) => l.medicineId) } }, select: { id: true, code: true, name: true, packSize: true } });
  const medById = new Map(meds.map((m) => [m.id, m]));
  const missing = lines.find((l) => !medById.has(l.medicineId));
  if (missing) throw fail(400, `Line ${missing.i + 1}: medicine not found in the Medicine List`);

  // Where it really went, for the save message.
  const typed = patient.typedSlipNo;
  const via = typed && patient.movedFromSlipNo && patient.movedFromSlipNo !== typed ? ` (Slip # ${typed} is part of its visit)` : '';
  const note = typed && patient.admissionNumber
    ? `Slip # ${patient.movedFromSlipNo}${via} is on Admission # ${patient.admissionNumber}'s bill — this GD is on Admission # ${patient.admissionNumber}`
    : typed && patient.opdSlipNo !== typed ? `Slip # ${typed} is part of Slip # ${patient.opdSlipNo}'s visit — this GD is on Slip # ${patient.opdSlipNo}` : null;

  const gd = await withCodeRetry(() => prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, 'pharmacyGD', 'gd', day);
    return tx.pharmacyGD.create({
      data: {
        code,
        requestDate: new Date(`${day}T00:00:00Z`),
        departmentId: dept.id,
        departmentName: dept.name,
        admissionNumber: patient.admissionNumber,
        opdSlipNo: patient.opdSlipNo,
        movedFromSlipNo: patient.movedFromSlipNo,
        // A typed name wins; otherwise the admission's / slip's own name.
        patientName: text(patientName) || patient.patientName,
        comment: text(comment),
        createdByName: text(createdByName),
        items: {
          create: lines.map((l, idx) => {
            const m = medById.get(l.medicineId);
            return { medicineId: m.id, medicineCode: m.code, medicineName: m.name, packSize: m.packSize || null, quantityRequested: l.quantity, sortOrder: idx };
          }),
        },
      },
      include: GD_INCLUDE,
    });
  }));
  return note ? { ...gd, note } : gd;
}

function dateRangeWhere(field, from, to) {
  if (!isIsoDate(from) && !isIsoDate(to)) return {};
  const range = {};
  if (isIsoDate(from)) range.gte = new Date(`${from}T00:00:00Z`);
  if (isIsoDate(to)) range.lte = new Date(`${to}T00:00:00Z`);
  return { [field]: range };
}
function patientWhere({ admissionNumber, opdSlipNo, patientType, q }) {
  const and = [];
  if (text(admissionNumber)) and.push({ admissionNumber: { contains: text(admissionNumber), mode: 'insensitive' } });
  if (text(opdSlipNo)) and.push({ opdSlipNo: { contains: text(opdSlipNo), mode: 'insensitive' } });
  if (patientType === 'admission') and.push({ admissionNumber: { not: null } });
  if (patientType === 'panel') and.push({ opdSlipNo: { not: null } });
  if (patientType === 'none') and.push({ admissionNumber: null, opdSlipNo: null });
  const term = text(q);
  if (term) {
    and.push({ OR: [
      { code: { contains: term, mode: 'insensitive' } },
      { patientName: { contains: term, mode: 'insensitive' } },
      { admissionNumber: { contains: term, mode: 'insensitive' } },
      { opdSlipNo: { contains: term, mode: 'insensitive' } },
    ] });
  }
  return and.length ? { AND: and } : {};
}

async function listGDs({ from, to, status, departmentId, admissionNumber, opdSlipNo, patientType, q } = {}) {
  return prisma.pharmacyGD.findMany({
    where: {
      ...dateRangeWhere('requestDate', from, to),
      ...(['open', 'partial', 'closed'].includes(status) ? { status } : status === 'pending' ? { status: { in: ['open', 'partial'] } } : {}),
      ...(departmentId ? { departmentId: Number(departmentId) } : {}),
      ...patientWhere({ admissionNumber, opdSlipNo, patientType, q }),
    },
    include: GD_INCLUDE,
    orderBy: [{ requestDate: 'desc' }, { id: 'desc' }],
    take: 1000,
  });
}

// One GD, each line with the Medicine List's retail price now (the rate a
// GIN would take).
async function getGD(id) {
  const gd = await prisma.pharmacyGD.findUnique({ where: { id: Number(id) }, include: GD_INCLUDE });
  if (!gd) throw fail(404, 'GD not found');
  const ids = gd.items.map((it) => it.medicineId).filter(Boolean);
  const meds = ids.length ? await prisma.clinicMedicine.findMany({ where: { id: { in: ids } }, select: { id: true, retailPrice: true } }) : [];
  const price = new Map(meds.map((m) => [m.id, Number(m.retailPrice) || 0]));
  return { ...gd, items: gd.items.map((it) => ({ ...it, currentRate: price.get(it.medicineId) ?? 0 })) };
}

// ─── Goods Issuance (GIN) ────────────────────────────────────────────────────

const GIN_INCLUDE = { items: { orderBy: { id: 'asc' } }, gd: { select: { id: true, code: true, requestDate: true, comment: true } } };

const lineStatus = (requested, issued) => (issued + QTY_EPS >= requested ? 'issued' : issued > QTY_EPS ? 'partial' : 'pending');

async function createGIN({ gdId, issueDate, issuedToId, items, createdByName } = {}) {
  const day = isIsoDate(issueDate) ? issueDate : pktToday();
  if (day > pktToday()) throw fail(400, 'Issue Date can\'t be in the future');
  let gd = await prisma.pharmacyGD.findUnique({ where: { id: Number(gdId) }, include: { items: true } });
  if (!gd) throw fail(404, 'Select the GD to issue against');
  // A slip GD whose slip went onto (or off) an admission's bill since: its
  // medicine moves first, so this GIN bills where the slip is billed (owner,
  // 2026-12-28).
  const gdSlip = gd.opdSlipNo || gd.movedFromSlipNo;
  if (gdSlip) {
    const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: gdSlip }, select: VISIT_SELECT });
    const target = linkedAdmissionNo(v);
    if (v?.status === 'active' && (target ? gd.admissionNumber !== target : gd.admissionNumber != null)) {
      const r = await syncSlipPharmacy(gdSlip);
      if (r.skipped) throw fail(400, r.skipped);
      gd = await prisma.pharmacyGD.findUnique({ where: { id: gd.id }, include: { items: true } });
    }
  }
  if (gd.status === 'closed') throw fail(400, `GD ${gd.code} is fully issued`);
  if (day < gd.requestDate.toISOString().slice(0, 10)) throw fail(400, 'Issue Date can\'t be before the GD\'s Request Date');
  // The patient's file / slip must still be open now, as in Inventory.
  await assertPatient({ admissionNumber: gd.admissionNumber, opdSlipNo: gd.opdSlipNo });

  let issuedTo = null;
  if (issuedToId) {
    const e = await prisma.employee.findUnique({ where: { id: Number(issuedToId) }, select: { id: true, firstName: true, lastName: true, empCode: true } });
    if (!e) throw fail(400, 'Issued To: employee not found');
    issuedTo = { id: e.id, name: `${e.firstName || ''} ${e.lastName || ''}`.trim() };
  }
  if (!issuedTo) throw fail(400, 'Select Issued To');

  const itemById = new Map(gd.items.map((it) => [it.id, it]));
  const lines = (Array.isArray(items) ? items : [])
    .map((l) => ({ gdItemId: Number(l.gdItemId), quantity: Number(l.quantity), rate: l.rate === '' || l.rate == null ? null : Number(l.rate) }))
    .filter((l) => l.quantity > 0);
  if (!lines.length) throw fail(400, 'Enter the quantity to issue for at least one medicine');
  for (const l of lines) {
    const it = itemById.get(l.gdItemId);
    if (!it) throw fail(400, 'A line is not on this GD');
    const left = it.quantityRequested - it.quantityIssued;
    if (l.quantity > left + QTY_EPS) throw fail(400, `${it.medicineName}: only ${round2(left)} left to issue on this GD`);
    if (l.rate !== null && !(Number.isFinite(l.rate) && l.rate >= 0)) throw fail(400, `${it.medicineName}: enter a valid rate`);
  }
  const meds = await prisma.clinicMedicine.findMany({
    where: { id: { in: [...new Set(lines.map((l) => itemById.get(l.gdItemId).medicineId).filter(Boolean))] } },
    select: { id: true, retailPrice: true },
  });
  const priceOf = new Map(meds.map((m) => [m.id, Number(m.retailPrice) || 0]));
  // An Admission # GIN also goes on the Provisional Bill — check the store
  // before anything is saved.
  const billAdmissionNo = text(gd.admissionNumber);
  const billStore = billAdmissionNo ? await alShifaStore(prisma) : null;

  return withCodeRetry(() => prisma.$transaction(async (tx) => {
    const code = await nextCode(tx, 'pharmacyGIN', 'gin', day);
    const ginLines = lines.map((l) => {
      const it = itemById.get(l.gdItemId);
      // The rate typed at issue (owner, 2026-11-17), else the list price.
      const rate = round2(l.rate !== null ? l.rate : (priceOf.get(it.medicineId) || 0));
      return {
        gdItemId: it.id, medicineId: it.medicineId, medicineCode: it.medicineCode, medicineName: it.medicineName, packSize: it.packSize,
        quantity: l.quantity, rate, amount: round2(rate * l.quantity),
      };
    });
    const gin = await tx.pharmacyGIN.create({
      data: {
        code, gdId: gd.id, issueDate: new Date(`${day}T00:00:00Z`),
        issuedToId: issuedTo.id, issuedToName: issuedTo.name,
        departmentId: gd.departmentId, departmentName: gd.departmentName,
        admissionNumber: gd.admissionNumber, opdSlipNo: gd.opdSlipNo, movedFromSlipNo: gd.movedFromSlipNo, patientName: gd.patientName,
        totalAmount: round2(ginLines.reduce((s, l) => s + l.amount, 0)),
        createdByName: text(createdByName),
        // Its lines go onto the Provisional Bill below, in this transaction.
        billedAt: billAdmissionNo ? new Date() : null,
        items: { create: ginLines },
      },
      include: GIN_INCLUDE,
    });
    // Running issued quantity and status on each GD line, then the GD.
    for (const l of lines) {
      const updated = await tx.pharmacyGDItem.update({ where: { id: l.gdItemId }, data: { quantityIssued: { increment: l.quantity } } });
      if (updated.quantityIssued > updated.quantityRequested + QTY_EPS) throw fail(409, `${updated.medicineName}: issued more than demanded (another GIN was saved at the same time) — try again`);
      await tx.pharmacyGDItem.update({ where: { id: l.gdItemId }, data: { status: lineStatus(updated.quantityRequested, updated.quantityIssued) } });
    }
    const after = await tx.pharmacyGDItem.findMany({ where: { gdId: gd.id }, select: { status: true } });
    const status = after.every((x) => x.status === 'issued') ? 'closed' : after.some((x) => x.status !== 'pending') ? 'partial' : 'open';
    await tx.pharmacyGD.update({ where: { id: gd.id }, data: { status } });
    // The same line staff type by hand on the Provisional Bill → Pharmacy →
    // Outside Store, one per medicine. All or nothing with the GIN.
    if (billAdmissionNo) {
      const adm = await tx.clinicAdmission.findUnique({ where: { admissionNo: billAdmissionNo }, select: { id: true, status: true } });
      if (!adm) throw fail(400, `Admission # ${billAdmissionNo} not found`);
      if (isClosedFile(adm.status)) throw fail(400, `Admission # ${billAdmissionNo} file is ${adm.status === 'closed' ? 'closed' : 'wiped out'} — no more medicine can be issued on it`);
      await tx.clinicProvisionalPharmacyItem.createMany({
        data: gin.items.map((it) => ({
          admissionId: adm.id,
          storeId: billStore.id,
          medicine: it.medicineName,
          qty: it.quantity,
          rate: Number(it.rate),
          amount: Number(it.amount),
          medDate: gin.issueDate,
          remarks: `GIN ${gin.code}`,
          createdByName: gin.createdByName,
          sourceGinItemId: it.id,
        })),
      });
    }
    return gin;
  }));
}

async function listGINs({ from, to, departmentId, admissionNumber, opdSlipNo, patientType, issuedToId, medicine, q } = {}) {
  const med = text(medicine);
  return prisma.pharmacyGIN.findMany({
    where: {
      ...dateRangeWhere('issueDate', from, to),
      ...(departmentId ? { departmentId: Number(departmentId) } : {}),
      ...(issuedToId ? { issuedToId: Number(issuedToId) } : {}),
      ...(med ? { items: { some: { OR: [{ medicineName: { contains: med, mode: 'insensitive' } }, { medicineCode: { contains: med, mode: 'insensitive' } }] } } } : {}),
      ...patientWhere({ admissionNumber, opdSlipNo, patientType, q }),
    },
    include: GIN_INCLUDE,
    orderBy: [{ issueDate: 'desc' }, { id: 'desc' }],
    take: 2000,
  });
}

async function getGIN(id) {
  const gin = await prisma.pharmacyGIN.findUnique({ where: { id: Number(id) }, include: GIN_INCLUDE });
  if (!gin) throw fail(404, 'GIN not found');
  return gin;
}

async function getSummary() {
  const today = new Date(`${pktToday()}T00:00:00Z`);
  const [gdToday, ginToday, pendingGDs, todayAmount] = await Promise.all([
    prisma.pharmacyGD.count({ where: { requestDate: today } }),
    prisma.pharmacyGIN.count({ where: { issueDate: today } }),
    prisma.pharmacyGD.count({ where: { status: { in: ['open', 'partial'] } } }),
    prisma.pharmacyGIN.aggregate({ where: { issueDate: today }, _sum: { totalAmount: true } }),
  ]);
  return { gdToday, ginToday, pendingGDs, issuedTodayAmount: Number(todayAmount._sum.totalAmount) || 0 };
}

// ─── Medicine Return (MRN, owner 2026-11-27; migration 088) ─────────────────
// Medicine issued on a GIN that comes back (e.g. one box of Panadol from an
// admission). The ward / department side asks for it ("MRN — request"); the
// pharmacy side — a user with "MRN — verify" gets a pop-up — accepts or
// rejects it. Only accepted returns count in the reports. A line can't take
// back more than was issued, less what's already returned or waiting.

const MRN_INCLUDE = { items: { orderBy: { id: 'asc' }, include: { gin: { select: { id: true, code: true, issueDate: true } } } } };

// Returned or waiting (accepted + pending) per GIN line.
async function heldBack(client, ginItemIds) {
  if (!ginItemIds.length) return new Map();
  const rows = await client.pharmacyMRNItem.groupBy({
    by: ['ginItemId'],
    where: { ginItemId: { in: ginItemIds }, mrn: { status: { in: ['pending', 'accepted'] } } },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.ginItemId, Number(r._sum.quantity) || 0]));
}

// One patient's issued medicines and how much of each can still come back.
async function returnableFor({ admissionNumber, opdSlipNo } = {}) {
  const adm = text(admissionNumber);
  const slip = text(opdSlipNo);
  if (!adm && !slip) throw fail(400, 'Enter an Admission # or a Slip #');
  await followSlipLinks({ admissionNumber: adm, opdSlipNo: adm ? null : slip });
  const gins = await prisma.pharmacyGIN.findMany({
    where: adm ? { admissionNumber: adm } : { opdSlipNo: slip },
    include: { items: { orderBy: { id: 'asc' } } },
    orderBy: { issueDate: 'asc' },
  });
  if (!gins.length) throw fail(404, adm ? `No GIN found for Admission # ${adm}` : `No GIN found for Slip # ${slip}`);
  const back = await heldBack(prisma, gins.flatMap((g) => g.items.map((i) => i.id)));
  const lines = gins.flatMap((g) => g.items.map((i) => {
    const returned = back.get(i.id) || 0;
    return {
      ginItemId: i.id, ginId: g.id, ginCode: g.code, issueDate: g.issueDate, departmentName: g.departmentName,
      medicineId: i.medicineId, medicineCode: i.medicineCode, medicineName: i.medicineName, packSize: i.packSize,
      issued: i.quantity, returned, returnable: Math.max(0, i.quantity - returned), rate: Number(i.rate),
    };
  }));
  return { admissionNumber: adm, opdSlipNo: adm ? null : slip, patientName: gins[gins.length - 1].patientName, lines };
}

async function createMRN({ admissionNumber, opdSlipNo, reason, items, requestedByName } = {}) {
  const want = (Array.isArray(items) ? items : [])
    .map((l) => ({ ginItemId: Number(l.ginItemId), quantity: Number(l.quantity) }))
    .filter((l) => l.ginItemId && l.quantity > 0);
  if (!want.length) throw fail(400, 'Enter a return quantity for at least one medicine');
  if (!text(reason)) throw fail(400, 'Enter the reason for the return');
  const adm = text(admissionNumber);
  const slip = text(opdSlipNo);
  if (!adm && !slip) throw fail(400, 'Enter an Admission # or a Slip #');
  await followSlipLinks({ admissionNumber: adm, opdSlipNo: adm ? null : slip });
  // As for a GIN: the file / panel slip must still be open.
  await assertPatient({ admissionNumber: adm, opdSlipNo: adm ? null : slip }, 'returned');
  const day = pktToday();
  return withCodeRetry(() => prisma.$transaction(async (tx) => {
    const ginItems = await tx.pharmacyGINItem.findMany({ where: { id: { in: want.map((l) => l.ginItemId) } }, include: { gin: true } });
    const byId = new Map(ginItems.map((i) => [i.id, i]));
    const back = await heldBack(tx, want.map((l) => l.ginItemId));
    let total = 0;
    let first = null;
    const lines = want.map((l) => {
      const it = byId.get(l.ginItemId);
      if (!it) throw fail(400, 'GIN line not found');
      if (adm ? it.gin.admissionNumber !== adm : it.gin.opdSlipNo !== slip) throw fail(400, `${it.medicineName} was not issued to this patient`);
      const left = it.quantity - (back.get(it.id) || 0);
      if (l.quantity > left + QTY_EPS) throw fail(400, left > QTY_EPS ? `${it.medicineName}: at most ${+left.toFixed(3)} can be returned` : `${it.medicineName}: nothing left to return`);
      const amount = round2(l.quantity * Number(it.rate));
      total += amount;
      first = first || it.gin;
      return {
        ginId: it.ginId, ginItemId: it.id, medicineId: it.medicineId, medicineCode: it.medicineCode,
        medicineName: it.medicineName, packSize: it.packSize, quantity: l.quantity, rate: it.rate, amount,
      };
    });
    return tx.pharmacyMRN.create({
      data: {
        code: await nextCode(tx, 'pharmacyMRN', 'mrn', day),
        returnDate: new Date(`${day}T00:00:00Z`),
        admissionNumber: first.admissionNumber, opdSlipNo: first.opdSlipNo, movedFromSlipNo: first.movedFromSlipNo, patientName: first.patientName,
        departmentId: first.departmentId, departmentName: first.departmentName,
        reason: text(reason), status: 'pending', totalAmount: round2(total),
        requestedByName: text(requestedByName),
        items: { create: lines },
      },
      include: MRN_INCLUDE,
    });
  }));
}

async function listMRNs({ from, to, status, q } = {}) {
  const term = text(q);
  return prisma.pharmacyMRN.findMany({
    where: {
      ...dateRangeWhere('returnDate', from, to),
      ...(['pending', 'accepted', 'rejected'].includes(status) ? { status } : {}),
      ...(term ? { OR: [
        { code: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } },
        { admissionNumber: { contains: term } }, { opdSlipNo: { contains: term } },
      ] } : {}),
    },
    include: MRN_INCLUDE,
    orderBy: { id: 'desc' },
    take: 500,
  });
}

const pendingMRNs = () => prisma.pharmacyMRN.findMany({ where: { status: 'pending' }, include: MRN_INCLUDE, orderBy: { id: 'asc' } });

async function verifyMRN(id, { action, note, verifiedByName } = {}) {
  if (!['accept', 'reject'].includes(action)) throw fail(400, 'Choose Accept or Reject');
  if (action === 'reject' && !text(note)) throw fail(400, 'Enter the reason for rejecting');
  const mrnId = Number(id) || 0;
  const accept = action === 'accept';
  return prisma.$transaction(async (tx) => {
    const mrn = await tx.pharmacyMRN.findUnique({
      where: { id: mrnId },
      include: { items: { orderBy: { id: 'asc' }, include: { ginItem: { select: { provisionalItem: { select: { admissionId: true, storeId: true } } } } } } },
    });
    if (!mrn || mrn.status !== 'pending') throw fail(409, 'This MRN was already verified or not found');
    // A closed / wiped-out file's bill can't change (owner, 2026-12-16).
    if (accept && mrn.admissionNumber) {
      const adm = await tx.clinicAdmission.findUnique({ where: { admissionNo: mrn.admissionNumber }, select: { status: true } });
      if (adm && isClosedFile(adm.status)) throw fail(400, `Admission # ${mrn.admissionNumber} file is ${adm.status === 'closed' ? 'closed' : 'wiped out'} — this return can't be accepted; reject it with a note instead`);
    }
    const { count } = await tx.pharmacyMRN.updateMany({
      where: { id: mrnId, status: 'pending' },
      data: { status: accept ? 'accepted' : 'rejected', verifiedByName: text(verifiedByName), verifiedAt: new Date(), verifyNote: text(note) },
    });
    if (!count) throw fail(409, 'This MRN was already verified or not found');
    // Minus line on the Provisional Bill, dated the accept day, for each
    // returned GIN line still on the bill — a GIN from before the bill link,
    // or whose line staff deleted, is left to them, as by hand.
    const onBill = accept ? mrn.items.filter((i) => i.ginItem?.provisionalItem) : [];
    if (onBill.length) {
      const medDate = new Date(`${pktToday()}T00:00:00Z`);
      await tx.clinicProvisionalPharmacyItem.createMany({
        data: onBill.map((i) => ({
          admissionId: i.ginItem.provisionalItem.admissionId,
          storeId: i.ginItem.provisionalItem.storeId,
          medicine: `Return: ${i.medicineName}`,
          qty: -i.quantity,
          rate: Number(i.rate),
          amount: -Number(i.amount),
          medDate,
          remarks: `MRN ${mrn.code}`,
          createdByName: text(verifiedByName),
          sourceMrnItemId: i.id,
        })),
      });
    }
    return tx.pharmacyMRN.findUnique({ where: { id: mrnId }, include: MRN_INCLUDE });
  });
}

// ─── Slip on an admission's bill → its medicine follows (owner, 2026-12-28) ──
// A panel slip given an Admit # with Adjust Payment is billed on that
// admission's Provisional Bill, so its GDs / GINs / MRNs move there too:
// Admission # set, the Slip # kept in movedFromSlipNo, each GIN line given
// the same AL SHIFA line a GIN on the admission makes, each accepted return
// its minus line. Link taken off → they move back onto the slip (their bill
// lines go); Admit # changed → on to the new admission. Not changed: a
// closed / wiped-out file's bill, a slip whose panel cheque has come in, a
// cancelled slip. Safe to run any number of times (only rows not where the
// link says are touched). If the admission's Discharge Bill was already
// opened, its Pharmacy rows don't refresh by themselves — drOpened says so.
async function syncSlipPharmacy(serialNo) {
  const slip = text(serialNo);
  const result = { store: 'AL SHIFA', slipNo: slip, to: null, from: [], moved: { gd: 0, gin: 0, mrn: 0 }, amount: 0, drOpened: [], skipped: null };
  if (!slip) return result;
  const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: VISIT_SELECT });
  if (!v) return result;
  const own = { OR: [{ opdSlipNo: slip }, { movedFromSlipNo: slip }] };
  const [gds, gins, mrns] = await Promise.all([
    prisma.pharmacyGD.findMany({ where: own, select: { id: true, admissionNumber: true } }),
    prisma.pharmacyGIN.findMany({ where: own, include: { items: { orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } }),
    prisma.pharmacyMRN.findMany({ where: own, include: { items: { orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } }),
  ]);
  if (!gds.length && !gins.length && !mrns.length) return result;
  const target = linkedAdmissionNo(v);
  result.to = target;
  const misplaced = (r) => (target ? r.admissionNumber !== target : r.admissionNumber != null);
  const mGds = gds.filter(misplaced);
  const mGins = gins.filter(misplaced);
  const mMrns = mrns.filter(misplaced);
  if (!mGds.length && !mGins.length && !mMrns.length) return result;
  const skip = (why) => ({ ...result, skipped: why });
  if (v.status !== 'active') return skip(`Slip # ${slip} is cancelled — its medicine was left where it is`);

  const leaving = [...new Set([...mGds, ...mGins, ...mMrns].map((r) => r.admissionNumber).filter(Boolean))];
  result.from = leaving;
  const admNos = [...new Set([...leaving, ...(target ? [target] : [])])];
  const adms = await prisma.clinicAdmission.findMany({ where: { admissionNo: { in: admNos } }, select: { id: true, admissionNo: true, status: true } });
  const admBy = new Map(adms.map((a) => [a.admissionNo, a]));
  if (target && !admBy.has(target)) return skip(`Admission # ${target} not found — Slip # ${slip}'s medicine stays where it is`);
  for (const no of admNos) {
    const a = admBy.get(no);
    if (a && isClosedFile(a.status)) return skip(`Admission # ${no} file is ${a.status === 'closed' ? 'closed' : 'wiped out'} — Slip # ${slip}'s medicine can't move ${no === target ? 'onto' : 'off'} its bill`);
  }
  // Rows leaving or reaching the slip itself change the slip's panel bill.
  const touchesSlip = !target || [...mGds, ...mGins, ...mMrns].some((r) => r.admissionNumber == null);
  if (touchesSlip) {
    const cheque = await prisma.clinicPanelChequeReceiptOpdItem.findUnique({ where: { opdVisitId: v.id }, select: { id: true } });
    if (cheque) return skip(`Slip # ${slip}: the panel cheque has come in (bill final) — its medicine can't move`);
  }
  const accepted = mMrns.filter((m) => m.status === 'accepted');
  let store = null;
  if (target && (mGins.length || accepted.length)) {
    try { store = await alShifaStore(prisma); } catch (e) { return skip(e.message); }
  }
  const tgt = target ? admBy.get(target) : null;
  const pktDay = (d) => new Date(`${PKT_DAY.format(new Date(d))}T00:00:00Z`);

  await prisma.$transaction(async (tx) => {
    const ginItemIds = mGins.flatMap((g) => g.items.map((i) => i.id));
    const mrnItemIds = mMrns.flatMap((m) => m.items.map((i) => i.id));
    // Their lines on the admission they leave (or a stale copy) go first.
    if (ginItemIds.length) await tx.clinicProvisionalPharmacyItem.deleteMany({ where: { sourceGinItemId: { in: ginItemIds } } });
    if (mrnItemIds.length) await tx.clinicProvisionalPharmacyItem.deleteMany({ where: { sourceMrnItemId: { in: mrnItemIds } } });
    const data = target
      ? { admissionNumber: target, opdSlipNo: null, movedFromSlipNo: slip }
      : { admissionNumber: null, opdSlipNo: slip, movedFromSlipNo: null };
    if (mGds.length) await tx.pharmacyGD.updateMany({ where: { id: { in: mGds.map((r) => r.id) } }, data });
    if (mGins.length) await tx.pharmacyGIN.updateMany({ where: { id: { in: mGins.map((r) => r.id) } }, data: { ...data, billedAt: target ? new Date() : null } });
    if (mMrns.length) await tx.pharmacyMRN.updateMany({ where: { id: { in: mMrns.map((r) => r.id) } }, data });
    if (!target) return;
    // The same lines createGIN / verifyMRN make on an admission.
    const ginLines = mGins.flatMap((g) => g.items.map((it) => ({
      admissionId: tgt.id, storeId: store.id, medicine: it.medicineName, qty: it.quantity,
      rate: Number(it.rate), amount: Number(it.amount), medDate: g.issueDate,
      remarks: `GIN ${g.code}`, createdByName: g.createdByName, sourceGinItemId: it.id,
    })));
    if (ginLines.length) await tx.clinicProvisionalPharmacyItem.createMany({ data: ginLines });
    // A return counts only while its GIN line is on this bill (as verifyMRN).
    const returnItems = accepted.flatMap((m) => m.items.map((it) => ({ m, it })));
    if (returnItems.length) {
      const onBill = new Set((await tx.clinicProvisionalPharmacyItem.findMany({
        where: { admissionId: tgt.id, sourceGinItemId: { in: returnItems.map((r) => r.it.ginItemId) } },
        select: { sourceGinItemId: true },
      })).map((r) => r.sourceGinItemId));
      const minus = returnItems.filter((r) => onBill.has(r.it.ginItemId)).map(({ m, it }) => ({
        admissionId: tgt.id, storeId: store.id, medicine: `Return: ${it.medicineName}`, qty: -it.quantity,
        rate: Number(it.rate), amount: -Number(it.amount), medDate: m.verifiedAt ? pktDay(m.verifiedAt) : m.returnDate,
        remarks: `MRN ${m.code}`, createdByName: m.verifiedByName, sourceMrnItemId: it.id,
      }));
      if (minus.length) await tx.clinicProvisionalPharmacyItem.createMany({ data: minus });
    }
  });

  result.moved = { gd: mGds.length, gin: mGins.length, mrn: mMrns.length };
  result.amount = round2(mGins.reduce((t, g) => t + Number(g.totalAmount || 0), 0) - accepted.reduce((t, m) => t + Number(m.totalAmount || 0), 0));
  // Discharge Bill already opened → its Pharmacy rows need a hand update.
  const touched = adms.filter((a) => a.admissionNo === target || leaving.includes(a.admissionNo));
  if (touched.length) {
    const opened = await prisma.clinicDischargeBillItem.groupBy({ by: ['admissionId'], where: { admissionId: { in: touched.map((a) => a.id) } } });
    const openedIds = new Set(opened.map((o) => o.admissionId));
    result.drOpened = touched.filter((a) => openedIds.has(a.id)).map((a) => a.admissionNo);
  }
  return result;
}

// Before an MRN reads / writes a patient's GINs: slips whose link moved
// their medicine (above) are brought up to date, and a Slip # whose
// medicine now sits on an admission points there.
async function followSlipLinks({ admissionNumber, opdSlipNo }) {
  const adm = text(admissionNumber);
  const slip = text(opdSlipNo);
  if (slip) {
    const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: VISIT_SELECT });
    const linked = linkedAdmissionNo(v);
    if (!linked) return;
    const r = await syncSlipPharmacy(slip);
    if (r.skipped) throw fail(400, r.skipped);
    throw fail(400, `Slip # ${slip} is on Admission # ${linked}'s bill — its medicine is there now; enter Admission # ${linked}`);
  }
  if (adm) {
    const slips = (await prisma.clinicOpdVisit.findMany({
      where: { admitNo: adm, adjustPayment: true, status: 'active', paymentType: { equals: 'panel', mode: 'insensitive' } },
      select: { serialNo: true },
    })).map((x) => x.serialNo);
    if (!slips.length) return;
    const behind = await prisma.pharmacyGIN.findMany({ where: { opdSlipNo: { in: slips } }, select: { opdSlipNo: true }, distinct: ['opdSlipNo'] });
    for (const b of behind) await syncSlipPharmacy(b.opdSlipNo);
  }
}

// ─── Summary reports (owner, 2026-11-27) ─────────────────────────────────────
// One line per issued medicine (GIN date in range) and per accepted return
// (MRN date in range, negative), each with everything the reports group by:
// date, medicine, who made the GIN / GD, Issued To, department, patient,
// Cash / Panel / General and panel company. The screen groups them.
async function reportLines({ from, to } = {}) {
  const [gins, mrns] = await Promise.all([
    prisma.pharmacyGIN.findMany({
      where: dateRangeWhere('issueDate', from, to),
      include: { items: true, gd: { select: { code: true, createdByName: true, departmentName: true } } },
      orderBy: { issueDate: 'asc' },
    }),
    // A return counts on the day the pharmacy accepted it (Pakistan time).
    prisma.pharmacyMRN.findMany({
      where: { status: 'accepted', ...(isIsoDate(from) || isIsoDate(to) ? { verifiedAt: {
        ...(isIsoDate(from) ? { gte: new Date(`${from}T00:00:00+05:00`) } : {}),
        ...(isIsoDate(to) ? { lt: new Date(new Date(`${to}T00:00:00+05:00`).getTime() + 86400000) } : {}),
      } } : {}) },
      include: { items: { include: { gin: { include: { gd: { select: { code: true, createdByName: true } } } } } } },
      orderBy: { verifiedAt: 'asc' },
    }),
  ]);
  // Cash / Panel / General and the panel company, from the admission or slip.
  const admNos = [...new Set([...gins.map((g) => g.admissionNumber), ...mrns.map((m) => m.admissionNumber)].filter(Boolean))];
  const slips = [...new Set([...gins.map((g) => g.opdSlipNo), ...mrns.map((m) => m.opdSlipNo)].filter(Boolean))];
  const [adms, visits] = await Promise.all([
    admNos.length ? prisma.clinicAdmission.findMany({ where: { admissionNo: { in: admNos } }, select: { admissionNo: true, patientCategory: true, panelCompanyId: true } }) : [],
    slips.length ? prisma.clinicOpdVisit.findMany({ where: { serialNo: { in: slips } }, select: { serialNo: true, panelCompanyId: true } }) : [],
  ]);
  const companyIds = [...new Set([...adms, ...visits].map((r) => r.panelCompanyId).filter(Boolean))];
  const companies = companyIds.length ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true, code: true } }) : [];
  const companyName = new Map(companies.map((c) => [c.id, c.name || c.code]));
  const admBy = new Map(adms.map((a) => [a.admissionNo, a]));
  const visitBy = new Map(visits.map((v) => [v.serialNo, v]));
  const classOf = (admissionNumber, opdSlipNo) => {
    if (admissionNumber) {
      const a = admBy.get(admissionNumber);
      const panel = a?.patientCategory === 'panel';
      return { cls: panel ? 'panel' : 'cash', company: panel ? (companyName.get(a.panelCompanyId) || '') : '' };
    }
    if (opdSlipNo) return { cls: 'panel', company: companyName.get(visitBy.get(opdSlipNo)?.panelCompanyId) || '' };
    return { cls: 'general', company: '' };
  };
  const day = (d) => new Date(d).toISOString().slice(0, 10);
  const pktDay = (d) => new Date(new Date(d).getTime() + 5 * 3600000).toISOString().slice(0, 10);
  const lines = [];
  for (const g of gins) {
    const c = classOf(g.admissionNumber, g.opdSlipNo);
    for (const i of g.items) {
      lines.push({
        kind: 'issue', date: day(g.issueDate), doc: g.code, gdCode: g.gd?.code || '',
        ginBy: g.createdByName || '', issuedToId: g.issuedToId, issuedTo: g.issuedToName || '', gdBy: g.gd?.createdByName || '',
        departmentId: g.departmentId, department: g.departmentName || '', admissionNumber: g.admissionNumber || '', opdSlipNo: g.opdSlipNo || '', patientName: g.patientName || '',
        cls: c.cls, company: c.company,
        medicineId: i.medicineId, medicineCode: i.medicineCode || '', medicineName: i.medicineName, packSize: i.packSize || '',
        qty: i.quantity, rate: Number(i.rate), amount: round2(i.amount),
      });
    }
  }
  for (const m of mrns) {
    const c = classOf(m.admissionNumber, m.opdSlipNo);
    for (const i of m.items) {
      lines.push({
        kind: 'return', date: pktDay(m.verifiedAt), doc: m.code, gdCode: i.gin?.gd?.code || '',
        ginBy: i.gin?.createdByName || '', issuedToId: i.gin?.issuedToId ?? null, issuedTo: i.gin?.issuedToName || '', gdBy: i.gin?.gd?.createdByName || '',
        departmentId: m.departmentId ?? i.gin?.departmentId ?? null, department: m.departmentName || i.gin?.departmentName || '', admissionNumber: m.admissionNumber || '', opdSlipNo: m.opdSlipNo || '', patientName: m.patientName || '',
        cls: c.cls, company: c.company,
        medicineId: i.medicineId, medicineCode: i.medicineCode || '', medicineName: i.medicineName, packSize: i.packSize || '',
        qty: -i.quantity, rate: Number(i.rate), amount: -round2(i.amount),
      });
    }
  }
  return { from: isIsoDate(from) ? from : null, to: isIsoDate(to) ? to : null, lines };
}

module.exports = {
  searchMedicines, searchParentSlips, parentSlipOf, visitSlipsOf, createGD, listGDs, getGD, createGIN, listGINs, getGIN, getSummary,
  returnableFor, createMRN, listMRNs, pendingMRNs, verifyMRN, reportLines,
  syncSlipPharmacy,
  // Panel visit grouping, for the clinic's Admission → OPD Visits popup.
  visitHelpers: { bizDayOf, bizStart, nameKey, whoOf, visitKey, pickParent },
};
