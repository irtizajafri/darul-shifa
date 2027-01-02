const prisma = require('../../config/db');
const numbering = require('./numbering.service');
const { fullPatientName } = require('../../utils/patientName');

// ─── Department name resolution ───────────────────────────────────────────────
// A department reaches us spelled many ways. The new system writes the value a
// dropdown gave it, so ClinicOpdVisit holds 11 clean names; the Patients List
// Excel import writes its department cell as free text, so PatientVisit holds
// 207, among them "CONSULTANT OPD", "consultant opd", "CONSULATNT OPD" and
// "CONSULTANT OPO" — one department, four spellings. Matching a department by
// its raw name therefore misses rows, which is how 661 panel OPD slips stayed
// invisible to the OPD Bill lookup (owner, 2026-11-12).
//
// Two layers make them agree: this key drops case, punctuation and spacing and
// reads "and" as "&", which covers 44 of those spellings on its own, and
// ClinicDepartmentAlias carries the real typos no rule can derive.

function departmentKey(name) {
  return String(name || '').toUpperCase().replace(/\bAND\b/g, '&').replace(/[^A-Z0-9&]+/g, '');
}

// Built once per process; every write below drops it.
let departmentKeyMap = null;

function clearDepartmentCache() {
  departmentKeyMap = null;
}

async function departmentsByKey() {
  if (departmentKeyMap) return departmentKeyMap;
  const [depts, aliases] = await Promise.all([
    // id order so that where two departments share a key — the import once
    // added "ULTRA SOUND , ECHO AND COLOR DOPPLER" beside the original
    // "Ultra Sound, Echo & Color Doppler" — the older row wins.
    prisma.clinicDepartment.findMany({ select: { id: true, name: true }, orderBy: { id: 'asc' } }),
    prisma.clinicDepartmentAlias.findMany({ select: { alias: true, departmentId: true } }),
  ]);
  const map = new Map();
  depts.forEach((d) => { const k = departmentKey(d.name); if (!map.has(k)) map.set(k, d); });
  // An alias never overrides a real department's own name.
  const byId = new Map(depts.map((d) => [d.id, d]));
  aliases.forEach((a) => {
    const k = departmentKey(a.alias);
    if (!map.has(k) && byId.has(a.departmentId)) map.set(k, byId.get(a.departmentId));
  });
  departmentKeyMap = map;
  return map;
}

// Raw department text -> the ClinicDepartment it means ({ id, name }), or null
// when it means nothing we know. The old system sometimes dropped a
// sub-department or a test name into its department column ("Peads OPD",
// "CHEST  X RAY"); those are not departments and resolve to null by design.
async function resolveDepartment(name) {
  if (!String(name || '').trim()) return null;
  return (await departmentsByKey()).get(departmentKey(name)) || null;
}

// ─── Department ───────────────────────────────────────────────────────────────

async function getAllDepartments() {
  return prisma.clinicDepartment.findMany({ orderBy: { name: 'asc' } });
}

async function createDepartment({ name }) {
  // Stop a second spelling of a department that already exists — the list
  // carried "Ultra Sound, Echo & Color Doppler" twice for weeks that way, and
  // every report that matched on the name then had to pick one.
  const clash = await resolveDepartment(name);
  if (clash) {
    throw Object.assign(new Error(`This department already exists: "${clash.name}"`), { status: 400 });
  }
  const count = await prisma.clinicDepartment.count();
  const code = String(count + 1).padStart(2, '0');
  const dept = await prisma.clinicDepartment.create({ data: { code, name: name.trim() } });
  clearDepartmentCache();
  return dept;
}

async function updateDepartment(id, { name }) {
  const dept = await prisma.clinicDepartment.update({
    where: { id: Number(id) },
    data: { name: name.trim() },
  });
  clearDepartmentCache();
  return dept;
}

async function deleteDepartment(id) {
  const dept = await prisma.clinicDepartment.delete({ where: { id: Number(id) } });
  clearDepartmentCache();
  return dept;
}

// ─── Sub Department ───────────────────────────────────────────────────────────

async function getAllSubDepartments() {
  return prisma.clinicSubDepartment.findMany({
    include: { department: { select: { id: true, name: true } } },
    orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
  });
}

async function createSubDepartment({ name, departmentId }) {
  const dept = await prisma.clinicDepartment.findUnique({ where: { id: Number(departmentId) } });
  if (!dept) throw Object.assign(new Error('Department not found'), { status: 404 });
  const count = await prisma.clinicSubDepartment.count({ where: { departmentId: Number(departmentId) } });
  const code = dept.code + String(count + 1).padStart(2, '0');
  return prisma.clinicSubDepartment.create({
    data: { code, name: name.trim(), departmentId: Number(departmentId) },
    include: { department: { select: { id: true, name: true } } },
  });
}

async function updateSubDepartment(id, { name, departmentId }) {
  return prisma.clinicSubDepartment.update({
    where: { id: Number(id) },
    data: { name: name.trim(), departmentId: Number(departmentId) },
    include: { department: { select: { id: true, name: true } } },
  });
}

async function deleteSubDepartment(id) {
  return prisma.clinicSubDepartment.delete({ where: { id: Number(id) } });
}

// ─── Surgery Type ─────────────────────────────────────────────────────────────

async function getAllSurgeryTypes() {
  return prisma.clinicSurgeryType.findMany({ orderBy: { code: 'asc' } });
}

async function createSurgeryType({ name }) {
  const count = await prisma.clinicSurgeryType.count();
  const code = `SU${String(count + 1).padStart(3, '0')}`;
  return prisma.clinicSurgeryType.create({ data: { code, name: name.trim() } });
}

async function updateSurgeryType(id, { name }) {
  return prisma.clinicSurgeryType.update({
    where: { id: Number(id) },
    data: { name: name.trim() },
  });
}

async function deleteSurgeryType(id) {
  return prisma.clinicSurgeryType.delete({ where: { id: Number(id) } });
}

// ─── Symptom ───────────────────────────────────────────────────────────────────

async function getAllSymptoms() {
  return prisma.clinicSymptom.findMany({ orderBy: { code: 'asc' } });
}

async function createSymptom({ name }) {
  const count = await prisma.clinicSymptom.count();
  const code = `SY${String(count + 1).padStart(3, '0')}`;
  return prisma.clinicSymptom.create({ data: { code, name: name.trim() } });
}

async function updateSymptom(id, { name }) {
  return prisma.clinicSymptom.update({
    where: { id: Number(id) },
    data: { name: name.trim() },
  });
}

async function deleteSymptom(id) {
  return prisma.clinicSymptom.delete({ where: { id: Number(id) } });
}

// ─── Disease ───────────────────────────────────────────────────────────────────

async function getAllDiseases() {
  return prisma.clinicDisease.findMany({ orderBy: { code: 'asc' } });
}

async function createDisease({ name }) {
  const count = await prisma.clinicDisease.count();
  const code = `DI${String(count + 1).padStart(3, '0')}`;
  return prisma.clinicDisease.create({ data: { code, name: name.trim() } });
}

async function updateDisease(id, { name }) {
  return prisma.clinicDisease.update({
    where: { id: Number(id) },
    data: { name: name.trim() },
  });
}

async function deleteDisease(id) {
  return prisma.clinicDisease.delete({ where: { id: Number(id) } });
}

// ─── Document Type ──────────────────────────────────────────────────────────────

async function getAllDocumentTypes() {
  return prisma.clinicDocumentType.findMany({ orderBy: { code: 'asc' } });
}

async function createDocumentType({ name }) {
  const count = await prisma.clinicDocumentType.count();
  const code = `DT${String(count + 1).padStart(3, '0')}`;
  return prisma.clinicDocumentType.create({ data: { code, name: name.trim() } });
}

async function updateDocumentType(id, { name }) {
  return prisma.clinicDocumentType.update({
    where: { id: Number(id) },
    data: { name: name.trim() },
  });
}

async function deleteDocumentType(id) {
  return prisma.clinicDocumentType.delete({ where: { id: Number(id) } });
}

// ─── Discharge Type ─────────────────────────────────────────────────────────────

async function getAllDischargeTypes() {
  return prisma.clinicDischargeType.findMany({ orderBy: { code: 'asc' } });
}

async function createDischargeType({ name }) {
  const count = await prisma.clinicDischargeType.count();
  const code = `DC${String(count + 1).padStart(3, '0')}`;
  return prisma.clinicDischargeType.create({ data: { code, name: name.trim() } });
}

async function updateDischargeType(id, { name }) {
  return prisma.clinicDischargeType.update({
    where: { id: Number(id) },
    data: { name: name.trim() },
  });
}

async function deleteDischargeType(id) {
  return prisma.clinicDischargeType.delete({ where: { id: Number(id) } });
}

// ─── Shift (Parameters) ─────────────────────────────────────────────────────
async function getAllShifts() {
  return prisma.clinicShift.findMany({ orderBy: { name: 'asc' } });
}

async function createShift({ name, fromTime, toTime }) {
  if (!name?.trim()) throw new Error('Shift name is required');
  if (!fromTime || !toTime) throw new Error('From/To time is required');
  return prisma.clinicShift.create({ data: { name: name.trim(), fromTime, toTime } });
}

async function updateShift(id, { name, fromTime, toTime }) {
  return prisma.clinicShift.update({
    where: { id: Number(id) },
    data: { name: name?.trim(), fromTime, toTime },
  });
}

async function deleteShift(id) {
  return prisma.clinicShift.delete({ where: { id: Number(id) } });
}

// Does a shift cover this "HH:MM"? Its start minute is in, its end minute is
// not (owner, 2026-12-10): with Shift C to 08:00 and Shift A from 08:00, a
// slip at 08:00 is Shift A's — both used to match, and whichever row the
// database returned first won. Handles a shift that wraps past midnight
// (e.g. 21:00 -> 08:00). Same rule as Auto Numbering and Consultant Statement.
const shiftCovers = (hhmm, from, to) => (from <= to ? (hhmm >= from && hhmm < to) : (hhmm >= from || hhmm < to));

// Match a timestamp's time-of-day against configured shifts. Returns null if
// no shift is configured yet, or none of the configured ranges cover this time.
async function resolveShiftForTime(date) {
  const shifts = await prisma.clinicShift.findMany({ orderBy: { id: 'asc' } });
  if (!shifts.length) return null;
  const hhmm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return shifts.find(s => shiftCovers(hhmm, s.fromTime, s.toTime)) || null;
}

// ─── Staff Category ───────────────────────────────────────────────────────────

async function getAllStaffCategories() {
  return prisma.clinicStaffCategory.findMany({ orderBy: { name: 'asc' } });
}

async function createStaffCategory({ name }) {
  return prisma.clinicStaffCategory.create({ data: { name: name.trim() } });
}

async function updateStaffCategory(id, { name }) {
  return prisma.clinicStaffCategory.update({
    where: { id: Number(id) },
    data: { name: name.trim() },
  });
}

async function deleteStaffCategory(id) {
  return prisma.clinicStaffCategory.delete({ where: { id: Number(id) } });
}

// ─── Doctor ───────────────────────────────────────────────────────────────────

const DOCTOR_INCLUDE = {
  staffCategory: { select: { id: true, name: true } },
  subDepts: {
    include: {
      subDept: {
        include: { department: { select: { id: true, name: true } } },
      },
    },
    orderBy: { id: 'asc' },
  },
};

// minimal=true skips the nested subDepts/rates tree — used by dropdown-only screens
// (Death Certificate, Revenue Dashboard filters, etc.) that just need id/code/name.
// Default (full) behavior is unchanged for screens that edit doctor rates.
async function getAllDoctors({ minimal } = {}) {
  if (minimal) {
    return prisma.clinicDoctor.findMany({
      // staffCategory: Consultant Statement lists only Consultant / Contractor.
      select: { id: true, code: true, name: true, status: true, staffCategory: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
  }
  return prisma.clinicDoctor.findMany({
    include: DOCTOR_INCLUDE,
    orderBy: { name: 'asc' },
  });
}

async function getDoctorById(id) {
  return prisma.clinicDoctor.findUnique({
    where: { id: Number(id) },
    include: DOCTOR_INCLUDE,
  });
}

function mapSubDept(s) {
  return {
    subDeptId: Number(s.subDeptId),
    fromTime: s.fromTime || null,
    toTime: s.toTime || null,
    normalCharges: Number(s.normalCharges) || 0,
    oddCharges: Number(s.oddCharges) || 0,
    paymentType: s.paymentType || 'amount',
    normalFees: Number(s.normalFees) || 0,
    oddFees: Number(s.oddFees) || 0,
    onCall: Boolean(s.onCall),
    consultantDays: s.consultantDays || [],
    priceEditable: Boolean(s.priceEditable),
    quantityEditable: Boolean(s.quantityEditable),
    panelRate: Math.max(0, Number(s.panelRate) || 0),
    panelPercent: Math.min(100, Math.max(0, Number(s.panelPercent) || 0)),
  };
}

// ─── Panel rate + share (owner, 2026-12-16; migration 108) ──────────────────
// Doctor Parameters → Sub Dept Info → Panel: Rate and Percentage. A panel
// slip's line is priced at the Panel Rate (screens: slipCharges.js) and
// saves the Panel Percentage it was made with; the doctor's share of that
// line is then that % (300 at 60% → 180 doctor, 120 hospital). 0 = not set →
// the old Normal Fees rule. Other slips are untouched.
const isPanelPayment = (paymentType) => String(paymentType || '').trim().toLowerCase() === 'panel';
const panelPercentOf = (link) => (link && Number(link.panelPercent) > 0 ? Number(link.panelPercent) : null);
const linkKey = (doctorId, subDeptId) => `${Number(doctorId)}-${Number(subDeptId)}`;
// doctorId-subDeptId → the Panel % set for it (only those that have one).
async function panelPercentMap(client, lines) {
  const pairs = (lines || []).filter((l) => Number(l.doctorId) && Number(l.subDeptId));
  if (!pairs.length) return new Map();
  const links = await client.clinicDoctorSubDept.findMany({
    where: { OR: pairs.map((l) => ({ doctorId: Number(l.doctorId), subDeptId: Number(l.subDeptId) })) },
    select: { doctorId: true, subDeptId: true, panelPercent: true },
  });
  return new Map(links.filter((k) => panelPercentOf(k) != null).map((k) => [linkKey(k.doctorId, k.subDeptId), panelPercentOf(k)]));
}
// A doctor row's split on Distribution / Distribution OPD: the Panel % when
// the row is panel money and one is set, else the Normal Fees rule.
function feeSplitFor(amount, link, { panel = false } = {}) {
  const pct = panel ? panelPercentOf(link) : null;
  return pct != null ? calcFeeSplit(amount, 'percent', pct) : calcFeeSplit(amount, link.paymentType, link.normalFees);
}

// Administrative Expense by department (owner, 2026-12-04; migration 094):
// a doctor's admin charge applies on a slip when it is on for the doctor and
// their department list is empty (every department — as before) or holds the
// slip's department. Same rule as src/pages/clinic/adminExpense.js.
const normDeptName = (s) => String(s || '').trim().toLowerCase();
function adminExpenseApplies(doctor, departmentName) {
  if (!doctor?.administrativeExpenseEnabled) return false;
  const list = Array.isArray(doctor.adminExpenseDepartments) ? doctor.adminExpenseDepartments : [];
  return !list.length || list.some((d) => normDeptName(d) === normDeptName(departmentName));
}
// The Administrative Expense a new slip carries (migration 109): what its
// total holds beyond the doctor fees (after discount) and the CC charge —
// the same rule the Patient List and migration 109 use — when at least one
// of its doctors' admin charge applies in this department. NULL = none.
// Stored on the slip so Voucher Expense can pay it once.
async function slipAdminExpenseAmount({ doctors = [], department, paymentType, totalAmount, ccCharge, discount }) {
  if (String(paymentType || '').toLowerCase() === 'complementary') return null;
  const ids = [...new Set(doctors.map((d) => Number(d.doctorId)).filter(Boolean))];
  if (!ids.length) return null;
  const docs = await prisma.clinicDoctor.findMany({
    where: { id: { in: ids } },
    select: { administrativeExpenseEnabled: true, adminExpenseDepartments: true },
  });
  if (!docs.some((d) => adminExpenseApplies(d, department || 'General OPD'))) return null;
  const gross = doctors.reduce((s, d) => s + (Number(d.amount) || 0), 0);
  const fees = Math.max(0, gross - (Number(discount) || 0));
  const amount = Math.round(((Number(totalAmount) || 0) - (Number(ccCharge) || 0) - fees) * 100) / 100;
  return amount >= 1 ? amount : null;
}
const cleanAdminDepartments = (enabled, list) => (enabled && Array.isArray(list)
  ? [...new Set(list.map((d) => String(d || '').trim()).filter(Boolean))].slice(0, 50)
  : []);

async function createDoctor({ code, name, speciality, qualification, staffCategoryId, status, consultantDays, administrativeExpenseEnabled, administrativeExpenseRate, adminExpenseDepartments, antenatalRate, subDepts = [] }) {
  return prisma.clinicDoctor.create({
    data: {
      code: code.trim(),
      name: name.trim(),
      speciality: speciality?.trim() || null,
      qualification: qualification?.trim() || null,
      staffCategoryId: staffCategoryId ? Number(staffCategoryId) : null,
      status: status || 'active',
      consultantDays: consultantDays || [],
      administrativeExpenseEnabled: Boolean(administrativeExpenseEnabled),
      administrativeExpenseRate: administrativeExpenseEnabled ? (Number(administrativeExpenseRate) || 0) : 0,
      adminExpenseDepartments: cleanAdminDepartments(administrativeExpenseEnabled, adminExpenseDepartments),
      antenatalRate: Number(antenatalRate) || 0,
      subDepts: { create: subDepts.map(mapSubDept) },
    },
    include: DOCTOR_INCLUDE,
  });
}

async function updateDoctor(id, { code, name, speciality, qualification, staffCategoryId, status, consultantDays, administrativeExpenseEnabled, administrativeExpenseRate, adminExpenseDepartments, antenatalRate, subDepts = [] }) {
  return prisma.$transaction(async (tx) => {
    await tx.clinicDoctorSubDept.deleteMany({ where: { doctorId: Number(id) } });
    return tx.clinicDoctor.update({
      where: { id: Number(id) },
      data: {
        code: code.trim(),
        name: name.trim(),
        speciality: speciality?.trim() || null,
        qualification: qualification?.trim() || null,
        staffCategoryId: staffCategoryId ? Number(staffCategoryId) : null,
        status: status || 'active',
        consultantDays: consultantDays || [],
        administrativeExpenseEnabled: Boolean(administrativeExpenseEnabled),
        administrativeExpenseRate: administrativeExpenseEnabled ? (Number(administrativeExpenseRate) || 0) : 0,
        adminExpenseDepartments: cleanAdminDepartments(administrativeExpenseEnabled, adminExpenseDepartments),
        antenatalRate: Number(antenatalRate) || 0,
        subDepts: { create: subDepts.map(mapSubDept) },
      },
      include: DOCTOR_INCLUDE,
    });
  });
}

// Doctor Parameters list's "Antenatal" quick-rate button — updates ONLY this
// one field (not the full updateDoctor, which would need the doctor's whole
// subDepts array re-sent too, risking wiping it if the caller doesn't have
// it loaded).
async function updateDoctorAntenatalRate(id, antenatalRate) {
  return prisma.clinicDoctor.update({
    where: { id: Number(id) },
    data: { antenatalRate: Number(antenatalRate) || 0 },
  });
}

async function deleteDoctor(id) {
  return prisma.clinicDoctor.delete({ where: { id: Number(id) } });
}

// ─── OPD ─────────────────────────────────────────────────────────────────────

const SUBDEPT_INCLUDE = {
  doctor: { select: { id: true, code: true, name: true, consultantDays: true, status: true, administrativeExpenseEnabled: true, administrativeExpenseRate: true, adminExpenseDepartments: true } },
  subDept: {
    include: { department: { select: { id: true, name: true } } },
  },
};

async function getAvailableDoctors({ day, time, onCall, departmentName }) {
  const where = { doctor: { status: 'active' } };
  if (departmentName) {
    // Department ko NORMALIZED tareeqe se match karo (case, spaces, punctuation ignore).
    // Isse "Blood Bank" ↔ "BLOOD BANK", "Dental OPD" ↔ "DENTAL OPD" jaise minor farak khud
    // handle ho jaate hain — har baar exact naam match ki zaroorat nahi (kam breakage).
    const norm = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const target = norm(departmentName);
    const depts = await prisma.clinicDepartment.findMany({ select: { id: true, name: true } });
    const ids = depts.filter((d) => norm(d.name) === target).map((d) => d.id);
    if (ids.length === 0) return [];
    where.subDept = { departmentId: { in: ids } };
  }
  const rows = await prisma.clinicDoctorSubDept.findMany({
    where,
    include: SUBDEPT_INCLUDE,
    orderBy: [{ doctor: { name: 'asc' } }],
  });

  if (onCall) return rows;

  return rows.filter(r => {
    const days = r.consultantDays?.length > 0 ? r.consultantDays : (r.doctor.consultantDays || []);
    if (days.length > 0 && !days.includes(day)) return false;
    if (!r.fromTime || !r.toTime) return true;
    return time >= r.fromTime && time <= r.toTime;
  });
}

async function getNextMrNo() {
  // Postgres sorts NULLs FIRST in a DESC order by default — many visits
  // (Emergency, etc.) save mrNo as null, so an unfiltered findFirst kept
  // landing on a null row and returning 1 every time regardless of the
  // real max. Exclude nulls so this actually finds the highest MR #.
  const last = await prisma.clinicOpdVisit.findFirst({
    where: { mrNo: { not: null } },
    orderBy: { mrNo: 'desc' },
    select: { mrNo: true },
  });
  return ((last?.mrNo || 0) + 1);
}

// Serial # sequence is shared across ClinicOpdVisit (General/Emergency/Clinic OPD)
// and ClinicAdmission — both draw from the same running number so Admission and
// OPD slips never collide, even though they live in separate tables.
// Since 2026-11-24 the numbers come from the locked counter in
// numbering.service.js (migration 083); this only shows the next one.
async function getNextSerialNo() {
  return String(await numbering.peek('slip'));
}

// The Serial # field is typed by hand (auto-fill is off while the legacy
// and new numbering differ), so a typo can land on a number already used
// anywhere in the shared sequence: OPD slips, admissions (advance slip),
// admission payments, antenatal, provisional bill items, and the legacy
// Excel rows in Patients List (PatientVisit). Checked before every create /
// serial change, so a collision surfaces as a clear message.
//
// One allowance: the SAME receipt re-entered from the Excel side — an Excel
// row with this Slip # that belongs to the same admission (admitNo) or the
// same patient (name, titles/punctuation ignored). Provisional Bill and the
// Patients List dedup recognise those pairs by Slip #, so blocking them
// would push staff to a different number and double-count the receipt.
// ctx: { patientName, admissionNo, source: 'pv', excludePvId }
//   source 'pv' — changing a Patients List row's own Slip #: a new-system
//   record of the same patient is that same receipt too.
const slipNameKey = (s) => String(s || '').toUpperCase()
  .replace(/^(MR|MRS|MS|MISS|BABY|MASTER|DR|B\/O|D\/O|S\/O|W\/O)\.?\s+/, '')
  .replace(/[^A-Z]/g, '');
function sameSlipPatient(a, b) {
  const x = slipNameKey(a), y = slipNameKey(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}

async function findSerialClash(serialNo, ctx = {}) {
  const no = String(serialNo ?? '').trim();
  if (!no) return null;
  const noInt = /^\d+$/.test(no) && Number(no) <= 2147483647 ? Number(no) : null;
  const [opd, adm, admPay, antenatal, pbi, pvRows, opdBal] = await Promise.all([
    prisma.clinicOpdVisit.findUnique({ where: { serialNo: no }, select: { patientName: true } }),
    prisma.clinicAdmission.findFirst({ where: { serialNo: no }, select: { admissionNo: true, patientName: true } }),
    prisma.clinicAdmissionPayment.findUnique({ where: { serialNo: no }, select: { admission: { select: { admissionNo: true, patientName: true } } } }),
    prisma.clinicAntenatal.findFirst({ where: { serialNo: no }, select: { patientName: true } }),
    prisma.clinicProvisionalBillItem.findFirst({ where: { serialNo: no }, select: { id: true } }),
    noInt != null
      ? prisma.patientVisit.findMany({
          where: { serialNo: noInt, ...(ctx.excludePvId ? { id: { not: Number(ctx.excludePvId) } } : {}) },
          select: { patientName: true, department: true, admitNo: true },
        })
      : [],
    // Receive Balance against Slip — its own Slip # (migration 083).
    prisma.clinicOpdBalancePayment.findUnique({ where: { serialNo: no }, select: { visit: { select: { serialNo: true, patientName: true } } } }),
  ]);

  const samePatient = (name) => ctx.source === 'pv' && sameSlipPatient(name, ctx.patientName);
  if (opd && !samePatient(opd.patientName)) return `OPD slip — ${opd.patientName}`;
  if (adm && !samePatient(adm.patientName)) return `Admission ${adm.admissionNo} — ${adm.patientName}`;
  if (admPay && !samePatient(admPay.admission?.patientName)) return `Admission ${admPay.admission?.admissionNo} payment — ${admPay.admission?.patientName}`;
  if (antenatal && !samePatient(antenatal.patientName)) return `Antenatal — ${antenatal.patientName}`;
  if (pbi) return 'Provisional Bill item';
  if (opdBal) return `Balance receipt of Slip # ${opdBal.visit?.serialNo} — ${opdBal.visit?.patientName}`;

  const other = pvRows.find((pv) => {
    if (ctx.admissionNo && pv.admitNo != null && String(pv.admitNo) === String(ctx.admissionNo).trim()) return false;
    return !sameSlipPatient(pv.patientName, ctx.patientName);
  });
  if (other) return `Patients List (Excel) — ${other.patientName}${other.department ? `, ${other.department}` : ''}`;
  return null;
}

async function assertSerialNoAvailable(serialNo, ctx = {}) {
  const clash = await findSerialClash(serialNo, ctx);
  if (clash) {
    throw Object.assign(new Error(`Slip # ${String(serialNo).trim()} is already used (${clash}) — enter a different number.`), { status: 409 });
  }
}

// Panel patients (owner, 2026-10-26): the day's first slip — the "primary"
// — must be General OPD or Consultant OPD. Any other panel slip (Laboratory,
// Radiology, Ultra Sound, …) is only allowed once that same patient already
// has a primary slip in the current hospital business day (08:00 → 07:59
// next morning PKT); the next day needs a new primary. Patient = Panel
// Employee + Dependent (none = SELF), or, when no employee was picked,
// Company + Patient Name. Emergency and Ambulance slips are never blocked.
// A back-dated slip (Super Admin) is checked against ITS business day, not
// today's (owner, 2026-11-23).
const PANEL_PRIMARY_DEPARTMENTS = ['General OPD', 'Consultant OPD'];
const PANEL_PRIMARY_EXEMPT_DEPARTMENTS = ['Emergency', 'Ambulance'];

function currentBusinessDayWindow(now = new Date()) {
  // 08:00 PKT = 03:00 UTC; the day is named for its 08:00 start.
  const day = new Date(now.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const start = new Date(`${day}T03:00:00.000Z`);
  return { start, end: new Date(start.getTime() + 24 * 3600 * 1000) };
}

async function assertPanelPrimarySlip({ paymentType, department, panelCompanyId, panelEmployeeId, panelDependentId, patientName, at = null, panelFile = false }) {
  if (String(paymentType || '').toLowerCase() !== 'panel') return;
  // A slip of an admitted patient's Panel file: the file covers the patient.
  if (panelFile) return;
  const dept = department || 'General OPD';
  if (PANEL_PRIMARY_DEPARTMENTS.includes(dept) || PANEL_PRIMARY_EXEMPT_DEPARTMENTS.includes(dept)) return;

  const { start, end } = currentBusinessDayWindow(at || new Date());
  const patientMatch = {};
  if (panelEmployeeId) {
    patientMatch.panelEmployeeId = Number(panelEmployeeId);
    patientMatch.panelDependentId = panelDependentId ? Number(panelDependentId) : null;
  } else {
    if (!patientName?.trim()) return;
    if (panelCompanyId) patientMatch.panelCompanyId = Number(panelCompanyId);
    patientMatch.patientName = { equals: patientName.trim(), mode: 'insensitive' };
  }
  const primary = await prisma.clinicOpdVisit.findFirst({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      department: { in: PANEL_PRIMARY_DEPARTMENTS },
      createdAt: { gte: start, lt: end },
      ...patientMatch,
    },
    select: { id: true },
  });
  // An open OPD Bill (Panels > Transaction > OPD Bill) covers the patient
  // beyond its first day — its later slips need no new primary (owner,
  // 2026-10-27).
  const openOpdBill = primary ? null : await prisma.clinicPanelOpdBill.findFirst({ where: { ...patientMatch, closedAt: null }, select: { id: true } });
  if (!primary && !openOpdBill) {
    // The business day is named for its 08:00 start (start = 03:00 UTC that day).
    const dayName = at ? `${start.toISOString().slice(8, 10)}-${start.toISOString().slice(5, 7)}-${start.toISOString().slice(0, 4)}` : 'today';
    throw Object.assign(new Error(
      `This panel patient (${patientName?.trim() || '—'}) has no General OPD or Consultant OPD slip for ${dayName} — make that first, then the ${dept} slip`
    ), { status: 400 });
  }
}

async function searchEmployees(q) {
  const term = (q || '').trim();
  if (!term) return [];
  return prisma.employee.findMany({
    where: {
      OR: [
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { empCode: { contains: term, mode: 'insensitive' } },
      ],
    },
    select: {
      id: true, empCode: true, firstName: true, middleName: true, lastName: true,
      phone: true, dob: true,
      dependents: { select: { id: true, code: true, name: true, relation: true, dob: true, gender: true }, orderBy: { id: 'asc' } },
    },
    take: 20,
  });
}

// ─── Credit Card Surcharge Parameter ──────────────────────────────────────────

async function getCcConfig() {
  const row = await prisma.clinicCreditCardConfig.findFirst({ orderBy: { id: 'asc' } });
  return row || { id: null, percentage: 0, minAmount: 0 };
}

async function updateCcConfig({ percentage, minAmount }) {
  const existing = await prisma.clinicCreditCardConfig.findFirst({ orderBy: { id: 'asc' } });
  const data = { percentage: Number(percentage) || 0, minAmount: Number(minAmount) || 0 };
  if (existing) {
    return prisma.clinicCreditCardConfig.update({ where: { id: existing.id }, data });
  }
  return prisma.clinicCreditCardConfig.create({ data });
}

// Super Admin back-dating (owner, 2026-10-27): a slip/admission saved with
// `backDate` takes that date-time as its own (createdAt) instead of now.
// Only the Super Admin's screens send it. Never a future time.
function resolveBackDate(backDate) {
  if (!backDate) return null;
  const d = new Date(backDate);
  if (Number.isNaN(d.getTime())) throw Object.assign(new Error('Back Date is not valid'), { status: 400 });
  if (d > new Date()) throw Object.assign(new Error('Back Date cannot be in the future'), { status: 400 });
  return d;
}

// Who made a slip / admission — the cashier the Handover counts it on. Taken
// from the login token (owner, 2026-12-09), like Receiving / Antenatal /
// Balance already do: the screen's own createdByUserId used to be saved as
// sent, so a request could put the cash on another cashier or on nobody
// ("Bina naam"). The screen's display name is kept when it is the same user.
// Only with no token (API_AUTH=off) is the screen's user used, as before.
function creatorOf(actor, sentId, sentName) {
  const name = String(sentName ?? '').trim() || null;
  if (actor?.userId) {
    const same = sentId != null && String(sentId) === actor.userId;
    return { createdByUserId: actor.userId, createdByName: (same && name) || actor.name || name };
  }
  return { createdByUserId: sentId != null && sentId !== '' ? String(sentId) : null, createdByName: name };
}

async function createOpdVisit({
  mrNo, serialNo: serialNoRaw, patientType, patientName, admitPatient, admitNo, adjustPayment, antenatal, antenatalNo,
  age, ageMonths, ageDays, gender, phoneNo, referredBy, driver, location, hospitalPatient, advisedBy,
  paymentType, visitType, onCall, employeeId, employeeName,
  totalAmount, discount, receive, refund,
  ccPercentage, ccMinAmount, ccCharge,
  panelCompanyId, panelEmployeeId, panelDependentId,
  department,
  createdByUserId, createdByName, backDate,
  doctors = [],
}, actor = null) {
  // A stray space typed with the Slip # (" 2872089") used to be saved as-is,
  // and Reprint's lookup then never matched it.
  const serialNo = typeof serialNoRaw === 'string' ? serialNoRaw.trim() : serialNoRaw;
  await assertSerialNoAvailable(serialNo, { patientName });
  const back = resolveBackDate(backDate);
  // A slip for a Panel admission file is a panel slip (owner, 2026-12-18).
  // The OPD forms switch to Panel when such a file is picked; this stops a
  // cash slip reaching the file any other way. The file covers the patient,
  // so the same-day primary-slip rule below doesn't apply to it.
  const linkedAdmissionNo = admitPatient ? String(admitNo ?? '').trim() : '';
  const linkedAdmission = linkedAdmissionNo
    ? await prisma.clinicAdmission.findUnique({ where: { admissionNo: linkedAdmissionNo }, select: { patientCategory: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true } })
    : null;
  const panelFile = String(linkedAdmission?.patientCategory || '').toLowerCase() === 'panel';
  if (panelFile && !isPanelPayment(paymentType)) {
    throw Object.assign(new Error(`Admission # ${linkedAdmissionNo} is a Panel file — make the slip on Panel`), { status: 400 });
  }
  if (panelFile && !panelCompanyId) {
    panelCompanyId = linkedAdmission.panelCompanyId;
    panelEmployeeId = linkedAdmission.panelEmployeeId;
    panelDependentId = linkedAdmission.panelDependentId;
  }
  await assertPanelPrimarySlip({ paymentType, department, panelCompanyId, panelEmployeeId, panelDependentId, patientName, at: back, panelFile });
  const now = back || new Date();
  const shift = await resolveShiftForTime(now);
  // A panel slip's lines keep the doctor's Panel % (migration 108).
  const panelPct = isPanelPayment(paymentType) ? await panelPercentMap(prisma, doctors) : new Map();
  // Admin charge on this slip, kept so Voucher Expense pays it once (109).
  const adminExpenseAmount = await slipAdminExpenseAmount({ doctors, department, paymentType, totalAmount, ccCharge, discount });
  // Blank Slip # (every screen except the Super Admin's typed one) — the next
  // number from the locked counter, taken in the same save.
  return numbering.withNumbers([{ kind: 'slip', typed: serialNo }], {
    actor, usedFor: `OPD slip (${department || 'General OPD'}) — ${patientName || ''}`,
  }, async (nums, tx) => tx.clinicOpdVisit.create({
    data: {
      ...(back ? { createdAt: back } : {}),
      ...(await opdToken(tx, doctors, now)),
      mrNo: mrNo ? Number(mrNo) : null,
      ...creatorOf(actor, createdByUserId, createdByName),
      shiftId: shift?.id || null,
      shiftName: shift?.name || null,
      serialNo: nums.slip,
      department: department || 'General OPD',
      patientType: patientType || 'MAST',
      patientName: patientName || '',
      admitPatient: Boolean(admitPatient),
      admitNo: admitPatient ? (admitNo?.trim() || null) : null,
      adjustPayment: admitPatient ? Boolean(adjustPayment) : false,
      antenatal: Boolean(antenatal),
      antenatalNo: antenatalNo || null,
      age: age ? Number(age) : null,
      ageMonths: Number(ageMonths) || 0,
      ageDays: Number(ageDays) || 0,
      gender: gender || 'male',
      phoneNo: phoneNo || null,
      referredBy: hospitalPatient === false ? null : (referredBy || null),
      driver: driver || null,
      location: location || null,
      hospitalPatient: hospitalPatient === undefined ? true : Boolean(hospitalPatient),
      advisedBy: hospitalPatient === false ? null : (advisedBy || null),
      paymentType: paymentType || 'cash',
      visitType: visitType || 'opd',
      onCall: Boolean(onCall),
      employeeId: employeeId ? Number(employeeId) : null,
      employeeName: employeeName || null,
      totalAmount: Number(totalAmount) || 0,
      discount: Number(discount) || 0,
      receive: Number(receive) || 0,
      refund: Number(refund) || 0,
      ccPercentage: Number(ccPercentage) || 0,
      ccMinAmount: Number(ccMinAmount) || 0,
      ccCharge: Number(ccCharge) || 0,
      adminExpenseAmount,
      panelCompanyId:  panelCompanyId  ? Number(panelCompanyId)  : null,
      panelEmployeeId: panelEmployeeId ? Number(panelEmployeeId) : null,
      panelDependentId: panelDependentId ? Number(panelDependentId) : null,
      doctors: {
        create: doctors.map(d => ({
          doctorId: Number(d.doctorId),
          subDeptId: Number(d.subDeptId),
          amount: Number(d.amount) || 0,
          extAmount: Number(d.extAmount) || 0,
          quantity: Number(d.quantity) || 1,
          panelPercent: panelPct.get(linkKey(d.doctorId, d.subDeptId)) ?? null,
        })),
      },
    },
    include: { doctors: true },
  }));
}

async function enrichOpdPatient(visit) {
  if (!visit) return null;
  let patientCategory = 'private';
  let panelLabel = '';
  if (visit.employeeId) {
    patientCategory = 'staff';
  } else if (visit.panelCompanyId) {
    patientCategory = 'panel';
    const company = await prisma.clinicPanelCompany.findUnique({ where: { id: visit.panelCompanyId }, select: { code: true } });
    const employee = visit.panelEmployeeId
      ? await prisma.clinicPanelEmployee.findUnique({ where: { id: visit.panelEmployeeId }, select: { empCode: true } })
      : null;
    panelLabel = [company?.code, employee?.empCode].filter(Boolean).join(' / ');
  }

  // Arrived Slip -> Admission auto-fill: agar is OPD visit pe SIRF EK
  // doctor attached hai, uski Staff Category se pata chalta hai RMO hai ya
  // Consultant (wahi 'rmo' substring-match convention jo Admission.jsx ke
  // apne RMO dropdown me hai). 0 ya 2+ doctors attached hon (jaisa
  // Laboratory/Ultrasound slips me aksar hota hai) tw ambiguous hai —
  // kuch bhi decide nahi karte, dono field khaali rehti hain, user khud
  // select kare.
  let arrivedUnderRmo = null;
  let arrivedConsultantId = null;
  const { doctors, ...rest } = visit;
  if (Array.isArray(doctors) && doctors.length === 1 && doctors[0].doctor) {
    const doc = doctors[0].doctor;
    const cat = String(doc.staffCategory?.name || '').toLowerCase().replace(/[^a-z]/g, '');
    if (cat.includes('rmo')) arrivedUnderRmo = doc.name;
    else arrivedConsultantId = doc.id;
  }

  return { ...rest, patientCategory, panelLabel, arrivedUnderRmo, arrivedConsultantId };
}

async function getOpdPatientByMrNo(mrNo) {
  const mrInt = parseInt(mrNo, 10);
  if (isNaN(mrInt)) return null;
  const visit = await prisma.clinicOpdVisit.findFirst({
    where: { mrNo: mrInt },
    orderBy: { id: 'desc' },
    select: { serialNo: true, mrNo: true, patientName: true, age: true, ageMonths: true, ageDays: true, gender: true, phoneNo: true, referredBy: true, employeeId: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true },
  });
  return enrichOpdPatient(visit);
}

async function getOpdPatientsByPhone(phoneNo) {
  const phone = (phoneNo || '').trim();
  if (!phone) return [];
  const visits = await prisma.clinicOpdVisit.findMany({
    where: { phoneNo: { contains: phone, mode: 'insensitive' } },
    orderBy: { id: 'desc' },
    select: { mrNo: true, patientType: true, patientName: true, age: true, ageMonths: true, ageDays: true, gender: true, phoneNo: true, referredBy: true, employeeId: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true },
  });
  const seen = new Set();
  const unique = [];
  for (const v of visits) {
    const key = v.mrNo != null ? String(v.mrNo) : `nophone_${v.patientName}`;
    if (!seen.has(key)) { seen.add(key); unique.push(v); }
  }
  return unique;
}

// Admission > "Arrived Slip #" lookup modal — search recent OPD visits by
// patient name, phone, MR # or Slip # so staff can pick the right slip
// instead of having to already know its exact serial number.
//
// A patient can only "arrive" at admission from General OPD, Consultant OPD
// or Emergency — a Laboratory/Ultrasound/etc. test slip is never the visit
// that led to an admission, so those departments are excluded here (they
// were showing up in this list before, confusing staff picking the right slip).
const ARRIVED_SLIP_DEPTS = ['General OPD', 'Consultant OPD', 'Emergency'];
async function searchOpdVisitsForAdmission(query) {
  const q = (query || '').trim();
  if (!q) return [];
  const mrNoNum = /^\d+$/.test(q) ? parseInt(q, 10) : null;
  const visits = await prisma.clinicOpdVisit.findMany({
    where: {
      department: { in: ARRIVED_SLIP_DEPTS },
      OR: [
        { patientName: { contains: q, mode: 'insensitive' } },
        { phoneNo: { contains: q, mode: 'insensitive' } },
        { serialNo: { contains: q, mode: 'insensitive' } },
        ...(mrNoNum != null ? [{ mrNo: mrNoNum }] : []),
      ],
    },
    orderBy: { id: 'desc' },
    take: 30,
    select: {
      serialNo: true, mrNo: true, patientType: true, patientName: true,
      age: true, ageMonths: true, ageDays: true, gender: true, phoneNo: true,
      referredBy: true, department: true, createdAt: true,
      employeeId: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true,
      doctors: { select: { doctor: { select: { id: true, name: true, staffCategory: { select: { name: true } } } } } },
    },
  });
  const enriched = await Promise.all(visits.map(enrichOpdPatient));

  // Also search the old bulk-imported "Patients List" (PatientVisit) — it only
  // ever captured patientName + serialNo (no phone/MR#/age/gender), so it can
  // only match on those two.
  //
  // Legacy department text is free-form/messy (e.g. "EMERGENCY & CHEST PAIN
  // CLINIC", "GENERAL CONSULTANT OPD", "GENERAL OPD NIGHT" — confirmed via a
  // DB spot-check), not the 3 clean fixed strings the new system writes, so
  // the same General OPD/Consultant OPD/Emergency restriction is applied here
  // as a best-effort "contains" match instead of an exact one.
  const pvWhere = {
    AND: [
      {
        OR: [
          { department: { contains: 'emergency', mode: 'insensitive' } },
          { department: { contains: 'consultant', mode: 'insensitive' } },
          { department: { contains: 'general opd', mode: 'insensitive' } },
        ],
      },
      {
        OR: [
          { patientName: { contains: q, mode: 'insensitive' } },
          ...(mrNoNum != null ? [{ serialNo: mrNoNum }] : []),
        ],
      },
    ],
  };
  const pvVisits = await prisma.patientVisit.findMany({
    where: pvWhere,
    orderBy: { id: 'desc' },
    take: 30,
    select: { serialNo: true, patientName: true, department: true, subDepartment: true, visitDate: true, visitTime: true },
  });
  const adaptedPv = pvVisits.map((pv) => {
    const dateStr = pv.visitDate.toISOString().slice(0, 10);
    const createdAt = pv.visitTime ? new Date(`${dateStr}T${pv.visitTime}:00`) : pv.visitDate;
    return {
      serialNo: pv.serialNo != null ? String(pv.serialNo) : '',
      mrNo: null, patientType: '', patientName: pv.patientName,
      age: null, ageMonths: 0, ageDays: 0, gender: null, phoneNo: null,
      referredBy: null, department: pv.department || pv.subDepartment || '',
      createdAt, patientCategory: 'private', panelLabel: '',
    };
  });

  return [...enriched, ...adaptedPv]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 30);
}

async function getOpdVisitBySerial(serialNo) {
  const no = serialNo.trim();
  const visit = await prisma.clinicOpdVisit.findFirst({
    where: { serialNo: { equals: no, mode: 'insensitive' } },
    select: {
      serialNo: true, mrNo: true, patientName: true, age: true, ageMonths: true, ageDays: true, gender: true, phoneNo: true, referredBy: true, employeeId: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true,
      doctors: { select: { doctor: { select: { id: true, name: true, staffCategory: { select: { name: true } } } } } },
    },
  });
  if (visit) return enrichOpdPatient(visit);

  // Fallback: Patients List (old bulk-imported Excel data) — only patientName is
  // available there; MR#, phone, age and gender were never captured in that import.
  const pvSerial = Number(no);
  if (pvSerial > 0 && pvSerial <= 2147483647) {
    const pv = await prisma.patientVisit.findFirst({ where: { serialNo: pvSerial } });
    if (pv) {
      return {
        serialNo: no, mrNo: null, patientName: pv.patientName,
        age: null, ageMonths: 0, ageDays: 0, gender: null,
        phoneNo: null, referredBy: null,
        employeeId: null, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null,
        patientCategory: 'private', panelLabel: '',
      };
    }
  }
  return null;
}

async function getOpdVisits() {
  return prisma.clinicOpdVisit.findMany({
    orderBy: { id: 'desc' },
    include: {
      doctors: {
        include: {
          doctor: { select: { id: true, code: true, name: true } },
          subDept: { select: { id: true, name: true } },
        },
      },
    },
  });
}

// ─── Room Category ────────────────────────────────────────────────────────────

async function getAllRoomCategories() {
  return prisma.clinicRoomCategory.findMany({ orderBy: { name: 'asc' } });
}

async function createRoomCategory({ code, name, rate, autoReleaseEnabled }) {
  return prisma.clinicRoomCategory.create({
    data: { code: code.trim().toUpperCase(), name: name.trim(), rate: Number(rate) || 0, autoReleaseEnabled: Boolean(autoReleaseEnabled) },
  });
}

async function updateRoomCategory(id, { code, name, rate, autoReleaseEnabled }) {
  return prisma.clinicRoomCategory.update({
    where: { id: Number(id) },
    data: { code: code.trim().toUpperCase(), name: name.trim(), rate: Number(rate) || 0, autoReleaseEnabled: Boolean(autoReleaseEnabled) },
  });
}

async function deleteRoomCategory(id) {
  return prisma.clinicRoomCategory.delete({ where: { id: Number(id) } });
}

// ─── Bed ──────────────────────────────────────────────────────────────────────

async function getAllBeds() {
  const beds = await prisma.clinicBed.findMany({
    include: { roomCategory: { select: { id: true, name: true, rate: true } } },
    orderBy: [{ roomCategory: { name: 'asc' } }, { name: 'asc' }],
  });
  const activeAdmissions = await prisma.clinicAdmission.findMany({
    where: { status: 'active', bedId: { not: null } },
    select: {
      bedId: true, admissionNo: true, mrNo: true,
      patientName: true, patientTitle: true,
      consultantId: true, createdAt: true,
    },
  });
  const admissionByBed = {};
  activeAdmissions.forEach(a => { admissionByBed[a.bedId] = a; });
  return beds.map(b => ({ ...b, admission: admissionByBed[b.id] || null }));
}

async function createBed({ name, roomCategoryId }) {
  return prisma.clinicBed.create({
    data: { name: name.trim(), roomCategoryId: Number(roomCategoryId) },
    include: { roomCategory: { select: { id: true, name: true, rate: true } } },
  });
}

async function updateBed(id, { name, roomCategoryId }) {
  return prisma.clinicBed.update({
    where: { id: Number(id) },
    data: { name: name.trim(), roomCategoryId: Number(roomCategoryId) },
    include: { roomCategory: { select: { id: true, name: true, rate: true } } },
  });
}

async function deleteBed(id) {
  return prisma.clinicBed.delete({ where: { id: Number(id) } });
}

// A bed normally flips straight to "available" the instant it's vacated.
// If its Room Category has autoReleaseEnabled on, instead stamp vacatedAt
// and leave status as-is — bedAutoRelease.job.js flips it to available
// once 6 hours have passed (housekeeping/turnover buffer). Used at every
// place a bed becomes vacant (admission adjustment, discharge/status
// change, bed shift) instead of writing status: 'available' directly.
async function releaseBedOrDelay(bedId) {
  const bed = await prisma.clinicBed.findUnique({
    where: { id: Number(bedId) },
    include: { roomCategory: { select: { autoReleaseEnabled: true } } },
  });
  if (!bed) return null;
  if (bed.roomCategory?.autoReleaseEnabled) {
    return prisma.clinicBed.update({ where: { id: Number(bedId) }, data: { vacatedAt: new Date() } });
  }
  return prisma.clinicBed.update({ where: { id: Number(bedId) }, data: { status: 'available', vacatedAt: null } });
}

// ─── Bill Head ────────────────────────────────────────────────────────────────

const BILL_HEAD_INCLUDE = {
  refDepartment: { select: { id: true, name: true } },
  wardRates: { include: { roomCategory: { select: { id: true, code: true, name: true } } }, orderBy: { roomCategory: { name: 'asc' } } },
  staffCategories: { include: { staffCategory: { select: { id: true, name: true } } } },
};

async function getAllBillHeads() {
  return prisma.clinicBillHead.findMany({
    include: {
      refDepartment: { select: { id: true, name: true } },
      wardRates: { include: { roomCategory: { select: { id: true, code: true, name: true } } } },
    },
    orderBy: { headCode: 'asc' },
  });
}

// Bill Heads → Print Order (owner, 2026-12-05; migration 095): the heads in
// the order the printed Medical Bill / Discharge Bill should list them. Each
// listed head gets its place (1, 2, 3 …); heads not in the list keep theirs.
async function saveBillHeadPrintOrder(ids) {
  if (!Array.isArray(ids) || !ids.length) throw { status: 400, message: 'The Bill Heads list is empty' };
  const list = ids.map(Number);
  if (list.some((n) => !Number.isInteger(n) || n <= 0)) throw { status: 400, message: 'Wrong Bill Head' };
  if (new Set(list).size !== list.length) throw { status: 400, message: 'A Bill Head appears twice' };
  const found = await prisma.clinicBillHead.count({ where: { id: { in: list } } });
  if (found !== list.length) throw { status: 400, message: 'No Bill Head found — refresh the page' };
  await prisma.$transaction(list.map((id, i) => prisma.clinicBillHead.update({ where: { id }, data: { billPrintOrder: i + 1 } })));
  return { saved: list.length };
}

async function getBillHeadById(id) {
  return prisma.clinicBillHead.findUnique({ where: { id: Number(id) }, include: BILL_HEAD_INCLUDE });
}

function mapWardRate(w) {
  return {
    roomCategoryId: Number(w.roomCategoryId),
    enabled: Boolean(w.enabled),
    rate: Number(w.rate) || 0,
    unit: w.unit?.trim() || null,
    status: w.status || 'active',
    payContractor: Boolean(w.payContractor),
    disSeq: Number(w.disSeq) || 0,
  };
}

async function createBillHead({ headCode, accountReceivable, description, type, refDepartmentId, staffCategoryRequired, discountApply, discountSeq, panelSortOrder, status, wardRates = [], staffCategoryIds = [] }) {
  return prisma.clinicBillHead.create({
    data: {
      headCode: headCode.trim(),
      accountReceivable: accountReceivable?.trim() || null,
      description: description?.trim() || '',
      type: type || 'both',
      refDepartmentId: refDepartmentId ? Number(refDepartmentId) : null,
      staffCategoryRequired: Boolean(staffCategoryRequired),
      discountApply: Boolean(discountApply),
      discountSeq: Number(discountSeq) || 0,
      panelSortOrder: panelSortOrder != null && panelSortOrder !== '' ? Number(panelSortOrder) : null,
      status: status || 'active',
      wardRates: { create: wardRates.map(mapWardRate) },
      staffCategories: staffCategoryIds.length > 0
        ? { create: staffCategoryIds.map(id => ({ staffCategoryId: Number(id) })) }
        : undefined,
    },
    include: BILL_HEAD_INCLUDE,
  });
}

async function updateBillHead(id, { headCode, accountReceivable, description, type, refDepartmentId, staffCategoryRequired, discountApply, discountSeq, panelSortOrder, status, wardRates = [], staffCategoryIds = [] }) {
  return prisma.$transaction(async (tx) => {
    await tx.clinicBillHeadWard.deleteMany({ where: { billHeadId: Number(id) } });
    await tx.clinicBillHeadStaffCat.deleteMany({ where: { billHeadId: Number(id) } });
    return tx.clinicBillHead.update({
      where: { id: Number(id) },
      data: {
        headCode: headCode.trim(),
        accountReceivable: accountReceivable?.trim() || null,
        description: description?.trim() || '',
        type: type || 'both',
        refDepartmentId: refDepartmentId ? Number(refDepartmentId) : null,
        staffCategoryRequired: Boolean(staffCategoryRequired),
        discountApply: Boolean(discountApply),
        discountSeq: Number(discountSeq) || 0,
        panelSortOrder: panelSortOrder != null && panelSortOrder !== '' ? Number(panelSortOrder) : null,
        status: status || 'active',
        wardRates: { create: wardRates.map(mapWardRate) },
        staffCategories: staffCategoryIds.length > 0
          ? { create: staffCategoryIds.map(scId => ({ staffCategoryId: Number(scId) })) }
          : undefined,
      },
      include: BILL_HEAD_INCLUDE,
    });
  });
}

async function deleteBillHead(id) {
  return prisma.clinicBillHead.delete({ where: { id: Number(id) } });
}

// ─── Panel Company ────────────────────────────────────────────────────────────

const PANEL_INCLUDE = {
  subDeptRates: {
    include: {
      subDept: { include: { department: { select: { id: true, name: true } } } },
    },
    orderBy: [{ subDept: { department: { name: 'asc' } } }, { subDept: { name: 'asc' } }],
  },
  admissionRates: {
    include: { billHead: { select: { id: true, headCode: true, description: true } } },
    orderBy: { billHead: { headCode: 'asc' } },
  },
  roomEntitlements: {
    include: { roomCategory: { select: { id: true, code: true, name: true } } },
    orderBy: { roomCategory: { name: 'asc' } },
  },
};

async function getAllPanelCompanies() {
  return prisma.clinicPanelCompany.findMany({ orderBy: { code: 'asc' } });
}

async function getPanelCompanyById(id) {
  return prisma.clinicPanelCompany.findUnique({ where: { id: Number(id) }, include: PANEL_INCLUDE });
}

function mapSubDeptRate(r) {
  return {
    subDeptId: Number(r.subDeptId),
    enabled: Boolean(r.enabled),
    rate: Number(r.rate) || 0,
    status: r.status || 'active',
  };
}

function mapAdmissionRate(r) {
  return {
    billHeadId: Number(r.billHeadId),
    enabled: Boolean(r.enabled),
    rate: Number(r.rate) || 0,
    status: r.status || 'active',
  };
}

function mapRoomEntitlement(r) {
  return {
    roomCategoryId: Number(r.roomCategoryId),
    enabled: Boolean(r.enabled),
    // No input for this on the Panel Company form itself (see Update Rates
    // instead) — passed through as-is so saving from here never zeroes out a
    // Ward rate set from that page.
    rate: Number(r.rate) || 0,
  };
}

async function createPanelCompany({ code, name, billingTo, status, subDeptRates = [], admissionRates = [], roomEntitlements = [] }) {
  return prisma.clinicPanelCompany.create({
    data: {
      code: code.trim().toUpperCase(),
      name: name.trim(),
      billingTo: billingTo || 'same',
      status: status || 'active',
      subDeptRates: { create: subDeptRates.map(mapSubDeptRate) },
      admissionRates: { create: admissionRates.map(mapAdmissionRate) },
      roomEntitlements: { create: roomEntitlements.map(mapRoomEntitlement) },
    },
    include: PANEL_INCLUDE,
  });
}

async function updatePanelCompany(id, { code, name, billingTo, status, subDeptRates = [], admissionRates = [], roomEntitlements = [] }) {
  return prisma.$transaction(async (tx) => {
    await tx.clinicPanelSubDeptRate.deleteMany({ where: { panelCompanyId: Number(id) } });
    await tx.clinicPanelAdmissionRate.deleteMany({ where: { panelCompanyId: Number(id) } });
    await tx.clinicPanelRoomEntitlement.deleteMany({ where: { panelCompanyId: Number(id) } });
    return tx.clinicPanelCompany.update({
      where: { id: Number(id) },
      data: {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        billingTo: billingTo || 'same',
        status: status || 'active',
        subDeptRates: { create: subDeptRates.map(mapSubDeptRate) },
        admissionRates: { create: admissionRates.map(mapAdmissionRate) },
        roomEntitlements: { create: roomEntitlements.map(mapRoomEntitlement) },
      },
      include: PANEL_INCLUDE,
    });
  });
}

async function deletePanelCompany(id) {
  return prisma.clinicPanelCompany.delete({ where: { id: Number(id) } });
}

// ─── Clinic > Parameters > Update Rates ────────────────────────────────────────
// A dedicated quick-access rate card for one Panel Company — Sub Department
// rates, Ward (Room Category) rates, and per-Doctor Consultant/RMO rates —
// separate from the full Panel Company edit screen (which has no rate input
// for Ward at all, and none for doctors). Which of the Consultant/RMO tabs a
// doctor shows up under is driven purely by that doctor's own
// ClinicDoctor.staffCategory — see ClinicPanelDoctorRate.
async function getPanelRateCard(panelCompanyId) {
  const id = Number(panelCompanyId);
  const [company, subDepartments, roomCategories, doctors, subDeptRates, roomRates, doctorRates] = await Promise.all([
    prisma.clinicPanelCompany.findUnique({ where: { id } }),
    prisma.clinicSubDepartment.findMany({
      include: { department: { select: { id: true, name: true } } },
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
    }),
    prisma.clinicRoomCategory.findMany({ orderBy: { name: 'asc' } }),
    prisma.clinicDoctor.findMany({
      select: { id: true, code: true, name: true, status: true, staffCategory: { select: { name: true } } },
      orderBy: { name: 'asc' },
    }),
    prisma.clinicPanelSubDeptRate.findMany({ where: { panelCompanyId: id } }),
    prisma.clinicPanelRoomEntitlement.findMany({ where: { panelCompanyId: id } }),
    prisma.clinicPanelDoctorRate.findMany({ where: { panelCompanyId: id } }),
  ]);
  if (!company) throw Object.assign(new Error('Panel Company not found'), { status: 404 });

  const subDeptById = new Map(subDeptRates.map((r) => [r.subDeptId, r]));
  const roomById = new Map(roomRates.map((r) => [r.roomCategoryId, r]));
  const doctorRateById = new Map(doctorRates.map((r) => [r.doctorId, r]));

  const buildDoctorRows = (categoryName) => doctors
    .filter((d) => d.staffCategory?.name === categoryName)
    .map((d) => {
      const ex = doctorRateById.get(d.id);
      return {
        doctorId: d.id, code: d.code, name: d.name,
        enabled: ex ? ex.enabled : true, rate: ex ? ex.rate : 0, status: ex ? ex.status : 'active',
      };
    });

  return {
    company: { id: company.id, code: company.code, name: company.name },
    subDeptRows: subDepartments.map((sd) => {
      const ex = subDeptById.get(sd.id);
      return {
        subDeptId: sd.id, deptName: sd.department?.name || '—', subDeptName: sd.name,
        enabled: ex ? ex.enabled : true, rate: ex ? ex.rate : 0, status: ex ? ex.status : 'active',
      };
    }),
    wardRows: roomCategories.map((rc) => {
      const ex = roomById.get(rc.id);
      return {
        roomCategoryId: rc.id, code: rc.code, name: rc.name,
        enabled: ex ? ex.enabled : true, rate: ex ? ex.rate : 0,
      };
    }),
    consultantRows: buildDoctorRows('Consultant'),
    rmoRows: buildDoctorRows('RMO'),
  };
}

async function savePanelRateCard(panelCompanyId, { subDeptRates = [], wardRates = [], doctorRates = [] }) {
  const id = Number(panelCompanyId);
  const company = await prisma.clinicPanelCompany.findUnique({ where: { id } });
  if (!company) throw Object.assign(new Error('Panel Company not found'), { status: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.clinicPanelSubDeptRate.deleteMany({ where: { panelCompanyId: id } });
    await tx.clinicPanelRoomEntitlement.deleteMany({ where: { panelCompanyId: id } });
    await tx.clinicPanelDoctorRate.deleteMany({ where: { panelCompanyId: id } });

    if (subDeptRates.length) {
      await tx.clinicPanelSubDeptRate.createMany({
        data: subDeptRates.map((r) => ({
          panelCompanyId: id, subDeptId: Number(r.subDeptId), enabled: Boolean(r.enabled),
          rate: Number(r.rate) || 0, status: r.status || 'active',
        })),
      });
    }
    if (wardRates.length) {
      await tx.clinicPanelRoomEntitlement.createMany({
        data: wardRates.map((r) => ({
          panelCompanyId: id, roomCategoryId: Number(r.roomCategoryId), enabled: Boolean(r.enabled),
          rate: Number(r.rate) || 0,
        })),
      });
    }
    if (doctorRates.length) {
      await tx.clinicPanelDoctorRate.createMany({
        data: doctorRates.map((r) => ({
          panelCompanyId: id, doctorId: Number(r.doctorId), enabled: Boolean(r.enabled),
          rate: Number(r.rate) || 0, status: r.status || 'active',
        })),
      });
    }
  });

  return getPanelRateCard(id);
}

// ─── Panel Employees ──────────────────────────────────────────────────────────

const EMP_INCLUDE = {
  company:     { select: { id: true, code: true, name: true } },
  billCompany: { select: { id: true, code: true, name: true } },
  dependents:  { orderBy: { id: 'asc' } },
  subDeptRates: {
    include: {
      subDept: {
        include: { department: { select: { id: true, name: true } } },
      },
    },
    orderBy: { subDept: { name: 'asc' } },
  },
  admissionRates: {
    include: { billHead: { select: { id: true, headCode: true, description: true } } },
    orderBy: { billHead: { headCode: 'asc' } },
  },
  roomEntitlements: {
    include: { roomCategory: { select: { id: true, code: true, name: true } } },
    orderBy: { roomCategory: { name: 'asc' } },
  },
};

function mapEmpSubDeptRate(r) {
  return { subDeptId: Number(r.subDeptId), enabled: Boolean(r.enabled), rate: Number(r.rate) || 0, status: r.status || 'active' };
}
function mapEmpAdmissionRate(r) {
  return { billHeadId: Number(r.billHeadId), enabled: Boolean(r.enabled), rate: Number(r.rate) || 0, status: r.status || 'active' };
}
function mapEmpRoomEntitlement(r) {
  return { roomCategoryId: Number(r.roomCategoryId), enabled: Boolean(r.enabled) };
}

async function getAllPanelEmployees() {
  return prisma.clinicPanelEmployee.findMany({
    include: {
      company:    { select: { id: true, code: true, name: true } },
      dependents: { orderBy: { id: 'asc' } },
    },
    orderBy: [{ company: { code: 'asc' } }, { empCode: 'asc' }],
  });
}

async function getPanelEmployeeById(id) {
  return prisma.clinicPanelEmployee.findUnique({ where: { id: Number(id) }, include: EMP_INCLUDE });
}

async function createPanelEmployee({
  companyId, empCode, title, name, dob, compCardNo, billCompanyId,
  gender, insuranceExpOn, entitlement, status,
  dependents = [], subDeptRates = [], admissionRates = [], roomEntitlements = [],
}) {
  return prisma.clinicPanelEmployee.create({
    data: {
      companyId:     Number(companyId),
      empCode:       empCode.trim().toUpperCase(),
      title:         title || 'MR',
      name:          name.trim(),
      dob:           dob ? new Date(dob) : null,
      compCardNo:    compCardNo || null,
      billCompanyId: billCompanyId ? Number(billCompanyId) : null,
      gender:        gender || 'male',
      insuranceExpOn: insuranceExpOn ? new Date(insuranceExpOn) : null,
      entitlement:   entitlement || 'general',
      status:        status || 'active',
      dependents:    { create: dependents.map((d) => ({ ...d, dob: d.dob ? new Date(d.dob) : null })) },
      subDeptRates:  { create: subDeptRates.map(mapEmpSubDeptRate) },
      admissionRates: { create: admissionRates.map(mapEmpAdmissionRate) },
      roomEntitlements: { create: roomEntitlements.map(mapEmpRoomEntitlement) },
    },
    include: EMP_INCLUDE,
  });
}

async function updatePanelEmployee(id, {
  companyId, empCode, title, name, dob, compCardNo, billCompanyId,
  gender, insuranceExpOn, entitlement, status,
  dependents = [], subDeptRates = [], admissionRates = [], roomEntitlements = [],
}) {
  return prisma.$transaction(async (tx) => {
    await tx.clinicPanelEmployeeDependent.deleteMany({ where: { employeeId: Number(id) } });
    await tx.clinicPanelEmpSubDeptRate.deleteMany({ where: { employeeId: Number(id) } });
    await tx.clinicPanelEmpAdmissionRate.deleteMany({ where: { employeeId: Number(id) } });
    await tx.clinicPanelEmpRoomEntitlement.deleteMany({ where: { employeeId: Number(id) } });
    return tx.clinicPanelEmployee.update({
      where: { id: Number(id) },
      data: {
        companyId:     Number(companyId),
        empCode:       empCode.trim().toUpperCase(),
        title:         title || 'MR',
        name:          name.trim(),
        dob:           dob ? new Date(dob) : null,
        compCardNo:    compCardNo || null,
        billCompanyId: billCompanyId ? Number(billCompanyId) : null,
        gender:        gender || 'male',
        insuranceExpOn: insuranceExpOn ? new Date(insuranceExpOn) : null,
        entitlement:   entitlement || 'general',
        status:        status || 'active',
        dependents:    { create: dependents.map((d) => ({ ...d, dob: d.dob ? new Date(d.dob) : null })) },
        subDeptRates:  { create: subDeptRates.map(mapEmpSubDeptRate) },
        admissionRates: { create: admissionRates.map(mapEmpAdmissionRate) },
        roomEntitlements: { create: roomEntitlements.map(mapEmpRoomEntitlement) },
      },
      include: EMP_INCLUDE,
    });
  });
}

async function deletePanelEmployee(id) {
  return prisma.clinicPanelEmployee.delete({ where: { id: Number(id) } });
}

// ─── Antenatal ────────────────────────────────────────────────────────────────

async function createAntenatal({
  serialNo, mrNo, antenatalNo, registrationDate, paymentType,
  patientName, age, husbandName, phoneNo, address,
  lmpDate, edd, underTreatmentId, para, gravidia, amount,
  employeeId, panelCompanyId, panelEmployeeId, panelDependentId,
}, actor = null) {
  await assertSerialNoAvailable(serialNo, { patientName });
  let saved = serialNo?.trim() || '';
  // Antenatal # is given on save (owner, 2026-12-04; numbering.service.js,
  // migration 092): year / that year's number / overall number. Only the
  // Super Admin may type one, or a user given Admin → "Antenatal # haath se"
  // (owner, 2026-12-16) — it must not be on another antenatal already.
  const typedAntenatalNo = actor?.isSuperAdmin || actor?.canTypeAntenatal ? String(antenatalNo || '').trim() : '';
  if (typedAntenatalNo) {
    const taken = await prisma.clinicAntenatal.findFirst({
      where: { antenatalNo: { equals: typedAntenatalNo, mode: 'insensitive' } },
      select: { patientName: true },
    });
    if (taken) throw Object.assign(new Error(`Antenatal # ${typedAntenatalNo} already belongs to ${taken.patientName} — enter another or leave it blank`), { status: 409 });
  }
  const antenatalYear = numbering.antenatalYearOf(registrationDate);
  // Blank Slip # — the next number from the locked counter (numbering.service.js).
  return numbering.withNumbers([{ kind: 'slip', typed: saved }], { actor, usedFor: `Antenatal — ${patientName || ''}` }, async (nums, tx) => tx.clinicAntenatal.create({
    data: {
      serialNo:         (saved = nums.slip),
      antenatalNo:      typedAntenatalNo || await numbering.drawAntenatalNo(tx, antenatalYear),
      // Who took the money — Cashier Handover (migration 091).
      createdByUserId:  actor?.userId || null,
      createdByName:    actor?.name || null,
      mrNo:             mrNo || '',
      registrationDate: registrationDate ? new Date(registrationDate) : new Date(),
      paymentType:      paymentType || 'private',
      patientName:      patientName || '',
      age:              age ? Number(age) : null,
      husbandName:      husbandName || null,
      phoneNo:          phoneNo || null,
      address:          address || null,
      lmpDate:          lmpDate ? new Date(lmpDate) : null,
      edd:              edd ? new Date(edd) : null,
      underTreatmentId: underTreatmentId ? Number(underTreatmentId) : null,
      para:             para !== undefined ? Number(para) : 0,
      gravidia:         gravidia !== undefined ? Number(gravidia) : 0,
      amount:           amount !== undefined ? Number(amount) : 0,
      employeeId:       employeeId ? Number(employeeId) : null,
      panelCompanyId:   panelCompanyId ? Number(panelCompanyId) : null,
      panelEmployeeId:  panelEmployeeId ? Number(panelEmployeeId) : null,
      panelDependentId: panelDependentId ? Number(panelDependentId) : null,
    },
  })).catch((err) => {
    // Two saves of the same Slip # at the same moment — the DB unique index
    // (migration 049) stops the second one.
    if (err.code === 'P2002') throw Object.assign(new Error(`Slip # ${saved} was just saved by someone else — enter a different number.`), { status: 409 });
    throw err;
  });
}

async function getAntenatalList() {
  return prisma.clinicAntenatal.findMany({ orderBy: { id: 'desc' } });
}

async function getAntenatalByNo(antenatalNo) {
  const antenatal = await prisma.clinicAntenatal.findFirst({
    where: { antenatalNo: { equals: antenatalNo, mode: 'insensitive' }, status: { not: 'cancelled' } },
    orderBy: { id: 'desc' },
  });
  return attachPanelNames(antenatal);
}

// dateField picks which date the From/To range filters on — mirrors the
// legacy "Antenatal Report" dialog's date-type dropdown (registration date
// vs. Expected Delivery date). underTreatmentId has no schema relation
// (see ClinicAntenatal), so the consultant name is resolved via a second
// query rather than an include.
async function getAntenatalReport({ fromDate, toDate, dateField, doctorId }) {
  const field = dateField === 'edd' ? 'edd' : 'registrationDate';
  const where = {};
  if (fromDate || toDate) {
    where[field] = {
      ...(fromDate ? { gte: new Date(fromDate + 'T00:00:00') } : {}),
      ...(toDate ? { lte: new Date(toDate + 'T23:59:59') } : {}),
    };
  }
  if (doctorId) where.underTreatmentId = Number(doctorId);
  where.status = { not: 'cancelled' };

  const rows = await prisma.clinicAntenatal.findMany({ where, orderBy: { id: 'asc' } });

  const doctorIds = [...new Set(rows.map((r) => r.underTreatmentId).filter(Boolean))];
  const doctors = doctorIds.length
    ? await prisma.clinicDoctor.findMany({ where: { id: { in: doctorIds } }, select: { id: true, name: true } })
    : [];
  const doctorNameById = Object.fromEntries(doctors.map((d) => [d.id, d.name]));

  const resolvedRows = rows.map((r) => ({
    id: r.id,
    antenatalNo: r.antenatalNo,
    serialNo: r.serialNo,
    registrationDate: r.registrationDate,
    patientName: r.patientName,
    consultantName: r.underTreatmentId ? (doctorNameById[r.underTreatmentId] || '—') : '—',
    lmpDate: r.lmpDate,
    edd: r.edd,
    phoneNo: r.phoneNo,
    husbandName: r.husbandName,
    amount: Number(r.amount) || 0,
  }));

  const totalAmount = resolvedRows.reduce((s, r) => s + r.amount, 0);
  return { rows: resolvedRows, totalCount: resolvedRows.length, totalAmount };
}

// ─── Receipt ─────────────────────────────────────────────────────────────────

// panelCompanyId/panelEmployeeId on ClinicOpdVisit are plain soft-linked ids
// (no Prisma @relation, same convention used elsewhere in this codebase), so
// an `include` can't pull the names — resolved here with a couple of extra
// lookups so General/Consultant/Emergency OPD and Ambulance slips (all of
// which share this one print function) can show which panel company/employee
// the visit was billed against, not just "CREDIT INVOICE".
async function attachPanelNames(visit) {
  if (!visit?.panelCompanyId) return visit;
  const [company, employee] = await Promise.all([
    prisma.clinicPanelCompany.findUnique({ where: { id: visit.panelCompanyId }, select: { name: true } }),
    visit.panelEmployeeId
      ? prisma.clinicPanelEmployee.findUnique({ where: { id: visit.panelEmployeeId }, select: { title: true, name: true } })
      : null,
  ]);
  return {
    ...visit,
    panelCompanyName: company?.name || null,
    panelEmployeeName: employee ? fullPatientName(employee.title, employee.name) : null,
  };
}

async function getOpdVisitForReceipt(id) {
  const visit = await prisma.clinicOpdVisit.findUnique({
    where: { id: Number(id) },
    include: {
      doctors: {
        include: {
          doctor: { include: { staffCategory: { select: { name: true } } } },
          subDept: { select: { id: true, name: true } },
        },
      },
    },
  });
  return attachPanelNames(visit);
}

// OPD Token # (owner, 2026-12-09) — per doctor (the slip's first doctor) per
// hospital business day, 08:00 PKT → 07:59:59 next morning. It used to be
// counted at PRINT time ("this doctor's slips today so far", on the UTC date),
// so two slips saved together printed the same token, a reprint showed a
// bigger one, and after midnight it counted yesterday. Now opdToken gives it
// in the save, under a lock per doctor per day, and it is kept on the slip
// (migration 097); print and reprint show it as saved (tokenOf).
const TOKEN_DAY_MS = 24 * 60 * 60 * 1000;
function tokenDayWindow(at) {
  // PKT clock moved back 8 hours, so the business day starts at its 00:00.
  const day = new Date(new Date(at).getTime() + (5 - 8) * 60 * 60 * 1000).toISOString().slice(0, 10);
  const start = new Date(`${day}T08:00:00+05:00`);
  return { day, start, end: new Date(start.getTime() + TOKEN_DAY_MS) };
}

// { tokenNo, tokenDoctorId } for a slip being saved in `tx` at time `at`.
// The lock makes a second save for the same doctor and day wait until this
// one commits, so it counts this slip too. Next = above both the day's slip
// lines for the doctor (slips from before migration 097 have no token) and
// the biggest token already given.
async function opdToken(tx, doctors, at) {
  const doctorId = Number(doctors?.[0]?.doctorId) || null;
  if (!doctorId) return {};
  const { day, start, end } = tokenDayWindow(at);
  await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `opd-token:${doctorId}:${day}`);
  // By the SLIP's time (a back-dated slip's doctor line is stamped "now").
  const lines = await tx.clinicOpdVisitDoctor.count({ where: { doctorId, visit: { createdAt: { gte: start, lt: end } } } });
  const top = await tx.clinicOpdVisit.aggregate({ _max: { tokenNo: true }, where: { tokenDoctorId: doctorId, createdAt: { gte: start, lt: end } } });
  return { tokenNo: Math.max(lines, top._max.tokenNo || 0) + 1, tokenDoctorId: doctorId };
}

// The token a print shows: the saved one; a slip from before migration 097
// shows its own place that day (this doctor's slip lines up to and including
// it), not today's running count.
async function tokenOf(visit) {
  if (visit?.tokenNo) return visit.tokenNo;
  const first = [...(visit?.doctors || [])].sort((a, b) => a.id - b.id)[0];
  if (!first?.doctorId) return 0;
  const at = visit.createdAt;
  const { start } = tokenDayWindow(at);
  return prisma.clinicOpdVisitDoctor.count({
    where: {
      doctorId: first.doctorId,
      visit: { createdAt: { gte: start } },
      OR: [{ visit: { createdAt: { lt: at } } }, { visit: { createdAt: at }, id: { lte: first.id } }],
    },
  });
}

// Transactions > Cancel Slip: list today's (business-day) active slips to pick from.
// Business day = 8:00 AM to 7:59:59 AM next day, same convention as the revenue dashboard.
async function getTodayOpdVisitsForCancel() {
  const now = new Date();
  const bizDate = new Date(now.getTime() - 8 * 60 * 60 * 1000);
  const y = bizDate.getFullYear(), m = bizDate.getMonth(), d = bizDate.getDate();
  const start = new Date(y, m, d, 8, 0, 0, 0);
  const end = new Date(y, m, d + 1, 7, 59, 59, 999);

  // Cancelled slips bhi list mein rehti hain (status ke saath dikhti hain) —
  // sirf revenue dashboard side amount exclude hota hai, list se nahi hatai jati.
  const [opd, antenatal] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: {
        id: true, serialNo: true, patientName: true, department: true,
        totalAmount: true, paymentType: true, createdAt: true, status: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.clinicAntenatal.findMany({ where: { createdAt: { gte: start, lte: end } }, orderBy: { createdAt: 'desc' } }),
  ]);
  return mergeCancelRows(opd, antenatal);
}

// Antenatal registrations are their own table but cancel from the same
// screen (owner, 2026-11-12); each row says which table it's from.
const antenatalCancelRow = (a) => ({
  source: 'antenatal', id: a.id, serialNo: a.serialNo || a.antenatalNo, patientName: a.patientName, department: 'Antenatal',
  totalAmount: Number(a.amount) || 0, paymentType: a.paymentType, createdAt: a.createdAt, status: a.status,
});
function mergeCancelRows(opd, antenatal, limit = null) {
  const rows = [...opd.map((v) => ({ source: 'opd', ...v })), ...antenatal.map(antenatalCancelRow)]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return limit ? rows.slice(0, limit) : rows;
}

// Superadmin-only "All Slips" search — same idea as Slip Refund/Slip
// Adjustment's own full-list search (no date restriction), but scoped to
// ClinicOpdVisit only since Cancel Slip's status/cancel concept only exists
// there, not on the legacy PatientVisit table. Regular staff still go
// through getTodayOpdVisitsForCancel above, which stays today-only.
async function searchOpdVisitsForCancel(q) {
  const term = String(q || '').trim();
  const like = { contains: term, mode: 'insensitive' };
  const where = term ? { OR: [{ serialNo: like }, { patientName: like }] } : {};
  const antWhere = term ? { OR: [{ serialNo: like }, { antenatalNo: like }, { patientName: like }] } : {};
  const [opd, antenatal] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where,
      select: {
        id: true, serialNo: true, patientName: true, department: true,
        totalAmount: true, paymentType: true, createdAt: true, status: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 150,
    }),
    prisma.clinicAntenatal.findMany({ where: antWhere, orderBy: { createdAt: 'desc' }, take: 150 }),
  ]);
  return mergeCancelRows(opd, antenatal, 150);
}

async function getOpdVisitForCancel(id) {
  const visit = await prisma.clinicOpdVisit.findUnique({
    where: { id: Number(id) },
    include: {
      doctors: {
        include: {
          doctor: { select: { code: true, name: true } },
          subDept: { select: { code: true, name: true } },
        },
      },
    },
  });
  if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
  return visit;
}

// cancelledByUserId = the logged-in user (migration 102): the handover takes
// the slip's cash off THEIR handover at cancelledAt (owner, 2026-12-16).
async function cancelOpdVisit(id, { reason, note, cancelledBy, cancelledByUserId }) {
  if (!reason) throw Object.assign(new Error('Cancel reason is required'), { status: 400 });
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(id) } });
  if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
  if (visit.status === 'cancelled') throw Object.assign(new Error('This slip is already cancelled'), { status: 400 });

  return prisma.clinicOpdVisit.update({
    where: { id: Number(id) },
    data: {
      status: 'cancelled',
      cancelReason: reason,
      cancelNote: note || null,
      cancelledAt: new Date(),
      cancelledBy: cancelledBy || null,
      cancelledByUserId: cancelledByUserId || null,
    },
  });
}

// An Antenatal registration in the Cancel Slip screen's shape: its one line
// is the registration fee under the doctor it's registered with.
async function getAntenatalForCancel(id) {
  const a = await prisma.clinicAntenatal.findUnique({ where: { id: Number(id) } });
  if (!a) throw Object.assign(new Error('Slip not found'), { status: 404 });
  const doctor = a.underTreatmentId
    ? await prisma.clinicDoctor.findUnique({ where: { id: a.underTreatmentId }, select: { code: true, name: true } })
    : null;
  return {
    source: 'antenatal', id: a.id, serialNo: a.serialNo || a.antenatalNo, antenatalNo: a.antenatalNo,
    patientType: '', patientName: a.patientName, age: a.age, gender: 'female', phoneNo: a.phoneNo,
    referredBy: null, department: 'Antenatal', totalAmount: Number(a.amount) || 0, paymentType: a.paymentType,
    createdAt: a.createdAt, status: a.status, cancelReason: a.cancelReason, cancelNote: a.cancelNote,
    cancelledAt: a.cancelledAt, cancelledBy: a.cancelledBy,
    doctors: [{
      id: 0,
      subDept: { code: a.antenatalNo || '', name: 'Antenatal Registration' },
      amount: Number(a.amount) || 0,
      doctor: { code: doctor?.code || '', name: doctor?.name || '' },
    }],
  };
}

async function cancelAntenatal(id, { reason, note, cancelledBy, cancelledByUserId }) {
  if (!reason) throw Object.assign(new Error('Cancel reason is required'), { status: 400 });
  const a = await prisma.clinicAntenatal.findUnique({ where: { id: Number(id) } });
  if (!a) throw Object.assign(new Error('Slip not found'), { status: 404 });
  if (a.status === 'cancelled') throw Object.assign(new Error('This slip is already cancelled'), { status: 400 });
  const updated = await prisma.clinicAntenatal.update({
    where: { id: a.id },
    data: { status: 'cancelled', cancelReason: reason, cancelNote: note || null, cancelledAt: new Date(), cancelledBy: cancelledBy || null, cancelledByUserId: cancelledByUserId || null },
  });
  return { ...updated, serialNo: updated.serialNo || updated.antenatalNo };
}

// Transactions > Slip Refund: full list (no date restriction, unlike Cancel Slip),
// searches BOTH ClinicOpdVisit (new system) and PatientVisit (old bulk import).
async function searchVisitsForRefund(q) {
  const term = String(q || '').trim();

  const ovWhere = term
    ? { OR: [{ serialNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }
    : {};
  const ovRows = await prisma.clinicOpdVisit.findMany({
    where: ovWhere,
    select: { id: true, serialNo: true, patientName: true, department: true, receive: true, refund: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const pvOr = [{ patientName: { contains: term, mode: 'insensitive' } }];
  const pvTermNum = Number(term);
  if (term && pvTermNum > 0 && pvTermNum <= 2147483647) pvOr.push({ serialNo: pvTermNum });
  const pvWhere = term ? { OR: pvOr } : {};
  const pvRows = await prisma.patientVisit.findMany({
    where: pvWhere,
    select: { id: true, serialNo: true, patientName: true, department: true, received: true, refund: true, visitDate: true },
    orderBy: { visitDate: 'desc' },
    take: 100,
  });

  const ov = ovRows.map(r => ({
    source: 'opd', id: r.id, serialNo: r.serialNo, patientName: r.patientName,
    department: r.department, receive: Number(r.receive), refund: Number(r.refund) || 0,
    createdAt: r.createdAt,
  }));
  const pv = pvRows.map(r => ({
    source: 'pv', id: r.id, serialNo: String(r.serialNo ?? ''), patientName: r.patientName,
    department: r.department || '', receive: Number(r.received), refund: Number(r.refund) || 0,
    createdAt: r.visitDate,
  }));

  return [...ov, ...pv].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 150);
}

async function getVisitForRefund(source, id) {
  if (source === 'opd') {
    const visit = await prisma.clinicOpdVisit.findUnique({
      where: { id: Number(id) },
      include: {
        doctors: {
          include: {
            doctor: { select: { code: true, name: true } },
            subDept: { select: { code: true, name: true } },
          },
        },
      },
    });
    if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
    return { source: 'opd', ...visit };
  }

  if (source === 'pv') {
    const pv = await prisma.patientVisit.findUnique({ where: { id: Number(id) } });
    if (!pv) throw Object.assign(new Error('Slip not found'), { status: 404 });
    return {
      source: 'pv', id: pv.id, serialNo: String(pv.serialNo ?? ''), patientName: pv.patientName,
      department: pv.department, receive: Number(pv.received), refund: Number(pv.refund) || 0,
      createdAt: pv.visitDate,
      doctors: [{
        id: 0,
        doctor:  { code: '', name: pv.doctor || '' },
        subDept: { code: '', name: pv.subDepartment || pv.department || '' },
        amount:  Number(pv.received),
      }],
    };
  }

  throw Object.assign(new Error('Invalid source'), { status: 400 });
}

async function refundVisit(source, id, { amount, reason, note, refundedBy }) {
  const amt = Number(amount);
  if (!amt || amt <= 0) throw Object.assign(new Error('Refund amount must be more than 0'), { status: 400 });
  if (!reason) throw Object.assign(new Error('Refund reason is required'), { status: 400 });

  if (source === 'opd') {
    const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(id) } });
    if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
    const remaining = Number(visit.receive) - Number(visit.refund || 0);
    if (amt > remaining + 0.01) throw Object.assign(new Error(`At most ${remaining.toFixed(2)} can be refunded`), { status: 400 });
    return prisma.clinicOpdVisit.update({
      where: { id: Number(id) },
      data: {
        refund: Number(visit.refund || 0) + amt,
        refundReason: reason, refundNote: note || null,
        refundedAt: new Date(), refundedBy: refundedBy || null,
      },
    });
  }

  if (source === 'pv') {
    const pv = await prisma.patientVisit.findUnique({ where: { id: Number(id) } });
    if (!pv) throw Object.assign(new Error('Slip not found'), { status: 404 });
    const remaining = Number(pv.received) - Number(pv.refund || 0);
    if (amt > remaining + 0.01) throw Object.assign(new Error(`At most ${remaining.toFixed(2)} can be refunded`), { status: 400 });
    return prisma.patientVisit.update({
      where: { id: Number(id) },
      data: {
        refund: Number(pv.refund || 0) + amt,
        refundReason: reason, refundNote: note || null,
        refundedAt: new Date(), refundedBy: refundedBy || null,
      },
    });
  }

  throw Object.assign(new Error('Invalid source'), { status: 400 });
}

// Transactions > Slip Adjustment: same full search/detail as Slip Refund (both
// ClinicOpdVisit and PatientVisit, no date restriction) — just delegates to the
// same lookups so the two screens never drift apart.
async function searchVisitsForAdjustment(q) {
  return searchVisitsForRefund(q);
}

async function getVisitForAdjustment(source, id) {
  return getVisitForRefund(source, id);
}

// Only patient-identity fields are editable here — department, sub-department
// and doctor stay intentionally locked (that assignment never changes here);
// Amount has its own separate endpoint, see updateVisitDoctorAmount below.
async function updateVisitPersonalInfo(source, id, fields) {
  if (source === 'opd') {
    const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(id) } });
    if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });

    const patientName = fields.patientName?.trim();
    if (!patientName) throw Object.assign(new Error('Patient Name cannot be empty'), { status: 400 });

    const newSerialNo = fields.serialNo?.trim();
    if (!newSerialNo) throw Object.assign(new Error('Serial # cannot be empty'), { status: 400 });
    if (newSerialNo !== visit.serialNo) await assertSerialNoAvailable(newSerialNo, { patientName });

    return prisma.clinicOpdVisit.update({
      where: { id: Number(id) },
      data: {
        serialNo:    newSerialNo,
        patientName,
        patientType: fields.patientType?.trim() || visit.patientType,
        age:         fields.age === '' || fields.age == null ? null : Number(fields.age),
        ageMonths:   Number(fields.ageMonths) || 0,
        ageDays:     Number(fields.ageDays) || 0,
        gender:      fields.gender || visit.gender,
        phoneNo:     fields.phoneNo?.trim() || null,
        referredBy:  fields.referredBy?.trim() || null,
        antenatalNo: fields.antenatalNo?.trim() || null,
        adjustedAt:  new Date(),
      },
    });
  }

  if (source === 'pv') {
    const pv = await prisma.patientVisit.findUnique({ where: { id: Number(id) } });
    if (!pv) throw Object.assign(new Error('Slip not found'), { status: 404 });

    const patientName = fields.patientName?.trim();
    if (!patientName) throw Object.assign(new Error('Patient Name cannot be empty'), { status: 400 });

    const newSerialNoRaw = fields.serialNo?.trim();
    if (!newSerialNoRaw) throw Object.assign(new Error('Serial # cannot be empty'), { status: 400 });
    const newSerialNo = Number(newSerialNoRaw);
    if (!Number.isFinite(newSerialNo)) throw Object.assign(new Error('Serial # must be a number'), { status: 400 });
    if (newSerialNo !== pv.serialNo) {
      await assertSerialNoAvailable(newSerialNoRaw, { patientName, admissionNo: pv.admitNo, source: 'pv', excludePvId: pv.id });
    }

    return prisma.patientVisit.update({
      where: { id: Number(id) },
      data: { patientName, serialNo: newSerialNo, adjustedAt: new Date() },
    });
  }

  throw Object.assign(new Error('Invalid source'), { status: 400 });
}

// Amount correction — one of the two fields updateVisitPersonalInfo
// deliberately refuses (Doctor is the other, see updateVisitDoctor below).
// Department/Sub Department stay locked (that assignment never changes
// here), but Amount can be fixed — and the whole slip's totals shift by the
// same delta that changed, so Total Amount/Received/Balance all stay
// self-consistent automatically.
async function updateVisitDoctorAmount(source, id, doctorRowId, newAmount) {
  const amt = Number(newAmount);
  if (!Number.isFinite(amt) || amt < 0) throw Object.assign(new Error('Enter a valid amount'), { status: 400 });

  if (source === 'opd') {
    const row = await prisma.clinicOpdVisitDoctor.findUnique({ where: { id: Number(doctorRowId) } });
    if (!row) throw Object.assign(new Error('Row not found'), { status: 404 });
    const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: row.visitId } });
    if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });

    const delta = amt - Number(row.amount);
    const [updatedRow, updatedVisit] = await prisma.$transaction([
      prisma.clinicOpdVisitDoctor.update({ where: { id: row.id }, data: { amount: amt } }),
      prisma.clinicOpdVisit.update({
        where: { id: visit.id },
        data: {
          totalAmount: Number(visit.totalAmount) + delta,
          receive: Number(visit.receive) + delta,
          adjustedAt: new Date(),
        },
      }),
    ]);
    return { totalAmount: updatedVisit.totalAmount, receive: updatedVisit.receive, amount: updatedRow.amount };
  }

  if (source === 'pv') {
    // Legacy PatientVisit has no separate doctor-row/totalAmount structure —
    // the Slip Adjustment screen's single synthetic "doctors[0]" row for
    // this source is really just `received` itself (see getVisitForRefund).
    const pv = await prisma.patientVisit.findUnique({ where: { id: Number(id) } });
    if (!pv) throw Object.assign(new Error('Slip not found'), { status: 404 });
    const updated = await prisma.patientVisit.update({ where: { id: pv.id }, data: { received: amt, adjustedAt: new Date() } });
    return { totalAmount: updated.received, receive: updated.received, amount: updated.received };
  }

  throw Object.assign(new Error('Invalid source'), { status: 400 });
}

// Doctor reassignment — a wrong-doctor correction never touches money, so
// unlike updateVisitDoctorAmount this never needs to shift the visit's own
// totals. New-system rows point at a real ClinicDoctor row (doctorId); the
// legacy table never had a doctor FK at all, only a free-text name, so that
// side just writes the picked doctor's name as text.
async function updateVisitDoctor(source, id, doctorRowId, doctorId) {
  if (source === 'opd') {
    const row = await prisma.clinicOpdVisitDoctor.findUnique({ where: { id: Number(doctorRowId) } });
    if (!row) throw Object.assign(new Error('Row not found'), { status: 404 });
    const doctor = await prisma.clinicDoctor.findUnique({ where: { id: Number(doctorId) } });
    if (!doctor) throw Object.assign(new Error('Doctor not found'), { status: 404 });
    // A panel line saved with a Panel % takes the new doctor's (migration 108).
    const panelPercent = row.panelPercent != null
      ? panelPercentOf(await prisma.clinicDoctorSubDept.findFirst({ where: { doctorId: doctor.id, subDeptId: row.subDeptId }, select: { panelPercent: true } }))
      : null;

    const [updated] = await prisma.$transaction([
      prisma.clinicOpdVisitDoctor.update({
        where: { id: row.id },
        data: { doctorId: doctor.id, ...(row.panelPercent != null ? { panelPercent } : {}) },
        include: { doctor: { select: { code: true, name: true } } },
      }),
      prisma.clinicOpdVisit.update({ where: { id: row.visitId }, data: { adjustedAt: new Date() } }),
    ]);
    return { doctor: updated.doctor };
  }

  if (source === 'pv') {
    const pv = await prisma.patientVisit.findUnique({ where: { id: Number(id) } });
    if (!pv) throw Object.assign(new Error('Slip not found'), { status: 404 });
    const doctor = await prisma.clinicDoctor.findUnique({ where: { id: Number(doctorId) } });
    if (!doctor) throw Object.assign(new Error('Doctor not found'), { status: 404 });

    await prisma.patientVisit.update({ where: { id: pv.id }, data: { doctor: doctor.name, adjustedAt: new Date() } });
    return { doctor: { code: doctor.code, name: doctor.name } };
  }

  throw Object.assign(new Error('Invalid source'), { status: 400 });
}

// ─── Transactions > Slip Transfer ─────────────────────────────────────────────
// Corrects a slip that was accidentally billed against the wrong Admission #
// (e.g. via the "Admit Patient" checkbox in General/Consultant/Emergency OPD) —
// search by Slip # (not Admission #), then move it to the right admission.

// Receiving against Admission slips can be moved too. Slip Refund shares the
// search above and can't refund them, so they're added here only.
async function searchVisitsForSlipTransfer(q) {
  const term = String(q || '').trim();
  const capWhere = term
    ? { OR: [{ serialNo: { contains: term, mode: 'insensitive' } }, { admission: { patientName: { contains: term, mode: 'insensitive' } } }] }
    : {};
  const [visits, capRows] = await Promise.all([
    searchVisitsForRefund(term),
    prisma.clinicAdmissionPayment.findMany({
      where: capWhere,
      include: { admission: { select: { patientName: true } } },
      orderBy: { receivedAt: 'desc' },
      take: 100,
    }),
  ]);
  const cap = capRows.map((r) => ({
    source: 'cap', id: r.id, serialNo: r.serialNo || '',
    patientName: r.admission?.patientName || '',
    department: 'Receiving Against Admission',
    receive: Number(r.amount), refund: 0,
    createdAt: r.receivedAt,
  }));
  return [...visits, ...cap].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 150);
}

async function getVisitForSlipTransfer(source, id) {
  if (source === 'cap') {
    const cap = await prisma.clinicAdmissionPayment.findUnique({
      where: { id: Number(id) },
      include: { admission: { select: { admissionNo: true, patientName: true } } },
    });
    if (!cap) throw Object.assign(new Error('Slip not found'), { status: 404 });
    return {
      source: 'cap', id: cap.id,
      serialNo: cap.serialNo || '',
      patientName: cap.admission?.patientName || '',
      department: 'Receiving Against Admission',
      receive: Number(cap.amount), refund: 0,
      admitNo: cap.admission?.admissionNo || null,
    };
  }
  const visit = await getVisitForRefund(source, id);
  if (source === 'pv') {
    const pv = await prisma.patientVisit.findUnique({ where: { id: Number(id) } });
    visit.admitNo = pv?.admitNo != null ? String(pv.admitNo) : null;
  }
  return visit;
}

// A slip's medicine follows its Admit # + Adjust Payment (owner,
// 2026-12-28): Al Shifa Pharmacy (pharmacy.service syncSlipPharmacy) and the
// Hospital Store / FAIR PRICE (inventory.service syncSlipInventory). Never
// fails the slip's own save — what happened comes back for the screen.
async function followSlipMedicine(serialNo) {
  const run = async (store, fn) => {
    try {
      return await fn(serialNo);
    } catch (e) {
      console.warn(`[${store}] slip medicine move failed`, serialNo, e.message);
      return { store, slipNo: serialNo, skipped: `Slip # ${serialNo}: its ${store} medicine could not be moved (${e.message})` };
    }
  };
  const [pharmacy, inventory] = await Promise.all([
    run('AL SHIFA', require('../pharmacy/pharmacy.service').syncSlipPharmacy),
    run('FAIR PRICE', require('../inventory/inventory.service').syncSlipInventory),
  ]);
  return { pharmacy, inventory };
}

// ─── Admission ← the patient's panel OPD visits (owner, 2026-12-28) ─────────
// A visit = one panel patient's active panel slips of one 08:00 day (parent +
// child slips, pharmacy.service visit rules). Since 2027-01-02 the admission
// save brings only the Arrived Slip #'s visit of the admission's own day, and
// Panels → Transaction → Slip Transfer brings an older one (the 7-day popup
// below is no longer shown on save). A visit that comes onto the bill: each slip
// gets Admit # + Adjust Payment, so its tests come in, its OPD fee shows under
// Pending Slips and its medicine (both stores) moves here. Visits not brought
// stay on the OPD Bill. Can't come (listed with the reason): a visit whose OPD Bill
// is closed, whose Panels → Billing (OPD) bill is made, another patient's, a
// non-Panel file; single slips already on another admission or whose panel
// cheque has come in stay where they are. An open OPD Bill with entries
// (owner, 2027-01-02) no longer stops it: once the staff confirm, its entries
// are removed (hand-entered medicine moves to the admission's Pharmacy) and
// the bill goes, with the slips' move, in one transaction — nothing is
// copied, the admission's bill reads the slips live by Admit #.
const PANEL_VISIT_DAYS = 7;
const panelVisitHelpers = () => require('../pharmacy/pharmacy.service').visitHelpers;

function isAdmissionPanelPatient(admission, v) {
  const { nameKey } = panelVisitHelpers();
  if (admission.panelEmployeeId) {
    return Number(v.panelEmployeeId) === Number(admission.panelEmployeeId)
      && Number(v.panelDependentId || 0) === Number(admission.panelDependentId || 0);
  }
  return !v.panelEmployeeId
    && nameKey(v.patientName) === nameKey(admission.patientName)
    && (!admission.panelCompanyId || Number(v.panelCompanyId) === Number(admission.panelCompanyId));
}

// Can this visit come onto the admission? { block } for the whole visit, or
// per-slip reasons (slipWhy), the empty OPD Bills that go once linked, and
// the open OPD Bills with entries that can be cleared once confirmed.
const visitRs = (n) => (Number(n) || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const visitCount = (n, one, many) => `${n} ${n === 1 ? one : many}`;
async function checkVisitForAdmission(admission, members) {
  const out = { block: null, slipWhy: new Map(), emptyBills: [], clearable: [], opdBill: 'none' };
  if (admission.patientCategory !== 'panel') return { ...out, block: 'the admission is not a Panel file' };
  if (!members.length || !isAdmissionPanelPatient(admission, members[0])) return { ...out, block: `Slip # ${members[0]?.serialNo || ''} is not this patient's slip` };
  const ids = members.map((m) => m.id);
  const [headers, cheques, bills] = await Promise.all([
    prisma.clinicPanelOpdBillingHeader.findMany({ where: { opdVisitId: { in: ids } }, select: { opdVisitId: true } }),
    prisma.clinicPanelChequeReceiptOpdItem.findMany({ where: { opdVisitId: { in: ids } }, select: { opdVisitId: true } }),
    Promise.all(members.map((m) => findOpdBillForVisit({ ...m, paymentType: 'panel', adjustPayment: false }))),
  ]);
  // An OPD Bill opens just by picking the slip on the OPD Bill screen — one
  // with nothing on it (open, no rows, nothing excluded, no Distribution,
  // never closed / reopened) doesn't stop it and is removed once its own slip
  // is on the admission. An open one with entries can be cleared (see
  // opdBillClearCheck); closed, Distribution started, closed + reopened, or
  // holding another visit's slips: check that bill, then by hand.
  const uniq = [...new Map(bills.filter(Boolean).map((b) => [b.id, b])).values()];
  for (const b of uniq) {
    if (await isOpdBillEmpty(b)) { out.emptyBills.push(b); continue; }
    const c = await opdBillClearCheck(b, ids);
    if (c.block) {
      out.opdBill = c.label;
      return { ...out, block: `OPD Bill (Slip # ${b.serialNo}) ${c.block} — check that bill, then link by hand (Full Slip Edit)` };
    }
    out.clearable.push(c);
  }
  out.opdBill = out.clearable.length ? 'has entries' : out.emptyBills.length ? 'open (empty)' : 'none';
  if (headers.length) return { ...out, block: 'a Panels → Billing (OPD) bill is made for this visit — check it, then link by hand (Full Slip Edit)' };
  const chequeIds = new Set(cheques.map((c) => c.opdVisitId));
  for (const m of members) {
    const on = String(m.admitNo || '').trim();
    if (on && on !== admission.admissionNo) out.slipWhy.set(m.serialNo, `already on Admission # ${on}`);
    else if (chequeIds.has(m.id)) out.slipWhy.set(m.serialNo, 'its panel cheque has come in');
  }
  // A bill is cleared only when every slip of the visit comes along.
  if (out.clearable.length && out.slipWhy.size) {
    const [no, why] = [...out.slipWhy.entries()][0];
    return { ...out, block: `Slip # ${no} ${why}, so the OPD Bill (Slip # ${out.clearable[0].slipNo}) can't be cleared — check that bill, then link by hand (Full Slip Edit)` };
  }
  return out;
}

// An OPD Bill that has something on it: can it be cleared for the admission?
// Not when closed, when Distribution OPD has started on it, when it was closed
// and reopened before, or when it also holds slips of another visit (it can't
// be split). Otherwise what would go: its bill lines and the hand-entered
// medicine that moves to the admission's Pharmacy.
async function opdBillClearCheck(bill, visitIds) {
  const b = await prisma.clinicPanelOpdBill.findUnique({ where: { id: bill.id } });
  if (!b) return { block: 'is gone', label: '-' };
  if (b.closedAt) return { block: 'is closed', label: 'closed' };
  const where = { opdBillId: b.id };
  const [items, pharmacy, distCount, logCount, members] = await Promise.all([
    prisma.clinicPanelOpdBillItem.findMany({ where, select: { amount: true } }),
    prisma.clinicPanelOpdBillPharmacyItem.findMany({ where, select: { amount: true } }),
    prisma.clinicPanelOpdDistItem.count({ where }),
    prisma.clinicPanelOpdStatusLog.count({ where }),
    prisma.clinicOpdVisit.findMany({ where: opdBillMemberWhere(b), select: { id: true, serialNo: true } }),
  ]);
  if (b.distImported || b.distClosedAt || distCount) return { block: 'has Distribution OPD started', label: 'distribution' };
  if (logCount) return { block: 'was closed and reopened before', label: 'reopened' };
  const others = members.filter((m) => !visitIds.includes(m.id));
  if (others.length) return { block: `also holds Slip # ${others.map((m) => m.serialNo).join(', ')} of another visit`, label: 'other visits' };
  const sum = (rows) => Math.round(rows.reduce((t, r) => t + (Number(r.amount) || 0), 0) * 100) / 100;
  return {
    billId: b.id, slipNo: b.serialNo,
    entries: items.length, amount: sum(items),
    pharmacyRows: pharmacy.length, pharmacyAmount: sum(pharmacy),
  };
}

// One line for the popup / confirm: what clearing this OPD Bill does.
function opdBillClearText(c) {
  const parts = [`${visitCount(c.entries, 'entry', 'entries')} (Rs ${visitRs(c.amount)}) removed`];
  if (c.pharmacyRows) parts.push(`${visitCount(c.pharmacyRows, 'medicine row', 'medicine rows')} (Rs ${visitRs(c.pharmacyAmount)}) moved to this admission's Pharmacy`);
  return `OPD Bill (Slip # ${c.slipNo}): ${parts.join(', ')}`;
}

// Brings one visit (any of its slips) onto the admission's bill. An OPD Bill
// with entries is cleared only when its id is in clearOpdBillIds (the staff
// confirmed it on the screen); otherwise the visit stays where it is.
async function linkVisitSlips(admission, slipNo, { clearOpdBillIds = [] } = {}) {
  const no = String(slipNo || '').trim();
  if (!no) return null;
  const members = await require('../pharmacy/pharmacy.service').visitSlipsOf(no);
  if (!members.length) return null; // not an active panel slip — nothing to bring
  const out = { slipNo: no, linked: [], skipped: [], medicine: [], removedOpdBills: [], clearedOpdBills: [] };
  const check = await checkVisitForAdmission(admission, members);
  if (check.block) return { ...out, skipped: members.map((m) => ({ slipNo: m.serialNo, why: check.block })) };
  const confirmed = new Set((clearOpdBillIds || []).map(Number));
  const unconfirmed = check.clearable.find((c) => !confirmed.has(c.billId));
  if (unconfirmed) {
    const why = `OPD Bill (Slip # ${unconfirmed.slipNo}) has entries — not confirmed, so the visit stays on it`;
    return { ...out, skipped: members.map((m) => ({ slipNo: m.serialNo, why })) };
  }
  const toLink = [];
  for (const m of members) {
    const why = check.slipWhy.get(m.serialNo);
    if (why) { out.skipped.push({ slipNo: m.serialNo, why }); continue; }
    if (String(m.admitNo || '').trim() === admission.admissionNo && m.adjustPayment) { out.linked.push(m.serialNo); continue; }
    toLink.push(m);
  }
  const slipData = { admitNo: admission.admissionNo, admitPatient: true, adjustPayment: true };
  if (check.clearable.length) {
    // Slips onto the admission + the confirmed OPD Bills cleared, together.
    await prisma.$transaction(async (tx) => {
      for (const m of toLink) await tx.clinicOpdVisit.update({ where: { id: m.id }, data: slipData });
      for (const c of check.clearable) {
        const b = await tx.clinicPanelOpdBill.findUnique({ where: { id: c.billId } });
        if (!b || b.closedAt || b.distImported || b.distClosedAt) throw Object.assign(new Error(`OPD Bill (Slip # ${c.slipNo}) changed meanwhile — open the OPD Visits again`), { status: 409 });
        const pharmacy = await tx.clinicPanelOpdBillPharmacyItem.findMany({ where: { opdBillId: b.id }, orderBy: { id: 'asc' } });
        if (pharmacy.length) {
          await tx.clinicProvisionalPharmacyItem.createMany({
            data: pharmacy.map((pi) => ({
              admissionId: admission.id, storeId: pi.storeId, medicine: pi.medicine, dosage: pi.dosage,
              qty: pi.qty, unit: pi.unit, rate: pi.rate, amount: pi.amount, medDate: pi.medDate,
              remarks: [`Moved from OPD Bill (Slip # ${b.serialNo})`, pi.remarks].filter(Boolean).join(' — '),
              createdByName: pi.createdByName,
            })),
          });
        }
        await tx.clinicPanelOpdBillPharmacyItem.deleteMany({ where: { opdBillId: b.id } });
        await tx.clinicPanelOpdBillItem.deleteMany({ where: { opdBillId: b.id } });
        await tx.clinicPanelOpdBill.delete({ where: { id: b.id } });
      }
    });
    out.clearedOpdBills = check.clearable.map((c) => ({ ...c, text: opdBillClearText(c) }));
    for (const m of toLink) {
      out.linked.push(m.serialNo);
      out.medicine.push(await followSlipMedicine(m.serialNo));
    }
  } else {
    for (const m of toLink) {
      await prisma.clinicOpdVisit.update({ where: { id: m.id }, data: slipData });
      out.linked.push(m.serialNo);
      out.medicine.push(await followSlipMedicine(m.serialNo));
    }
  }
  for (const b of check.emptyBills) {
    if (members.some((m) => m.id === b.opdVisitId && out.linked.includes(m.serialNo)) && await isOpdBillEmpty(b)) {
      await prisma.clinicPanelOpdBill.deleteMany({ where: { id: b.id, closedAt: null } });
      out.removedOpdBills.push(b.serialNo);
    }
  }
  return out;
}

// Several visits (the ticked ones) → one result for the screen.
async function linkVisitsToAdmission(admission, slipNos, { clearOpdBillIds = [] } = {}) {
  const out = { linked: [], skipped: [], medicine: [], removedOpdBills: [], clearedOpdBills: [] };
  const done = new Set();
  for (const no of [...new Set((slipNos || []).map((x) => String(x || '').trim()).filter(Boolean))]) {
    if (done.has(no)) continue;
    let r;
    try {
      r = await linkVisitSlips(admission, no, { clearOpdBillIds });
    } catch (e) {
      // One visit's failed transaction leaves it as it was; the rest go on.
      console.warn('[admission] OPD visit link failed', admission.admissionNo, no, e.message);
      out.skipped.push({ slipNo: no, why: `could not be added (${e.message})` });
      done.add(no);
      continue;
    }
    if (!r) { out.skipped.push({ slipNo: no, why: 'not an active panel slip' }); continue; }
    [...r.linked, ...r.skipped.map((x) => x.slipNo)].forEach((s) => done.add(s));
    out.linked.push(...r.linked);
    out.skipped.push(...r.skipped);
    out.medicine.push(...r.medicine);
    out.removedOpdBills.push(...r.removedOpdBills);
    out.clearedOpdBills.push(...r.clearedOpdBills);
  }
  return out;
}

// The patient's panel visits, newest first, the Arrived Slip #'s on top.
// `admission` may be unsaved (the form's fields). Default: from 7 days before
// the admit day (and the Arrived Slip #'s visit, if older). `allDays` (Slip
// Transfer, owner 2027-01-02): every day up to the admit day — the newest
// SLIP_TRANSFER_SLIPS slips, a visit cut at that edge left out — plus the
// visit of `slipNo` (searched by Slip #) whatever its age.
const SLIP_TRANSFER_SLIPS = 300;
async function listPanelVisitsForAdmission(admission, at = new Date(), { allDays = false, slipNo = null } = {}) {
  if (admission.patientCategory !== 'panel') return [];
  if (!admission.panelEmployeeId && !String(admission.patientName || '').trim()) return [];
  const { bizDayOf, bizStart, visitKey, pickParent } = panelVisitHelpers();
  const dayStart = bizStart(bizDayOf(at));
  const until = new Date(dayStart.getTime() + 86400000);
  const from = new Date(dayStart.getTime() - PANEL_VISIT_DAYS * 86400000);
  const arrivedNo = String(admission.arrivedSlipNo || '').trim();
  const arrived = arrivedNo
    ? await prisma.clinicOpdVisit.findUnique({ where: { serialNo: arrivedNo }, select: { createdAt: true, status: true, paymentType: true } })
    : null;
  const dayRange = (d0) => { const d = bizStart(bizDayOf(d0)); return { createdAt: { gte: d, lt: new Date(d.getTime() + 86400000) } }; };
  const extra = [];
  if (!allDays && arrived?.status === 'active' && new Date(arrived.createdAt) < from) extra.push(dayRange(arrived.createdAt));
  const searched = allDays && String(slipNo || '').trim()
    ? await prisma.clinicOpdVisit.findUnique({ where: { serialNo: String(slipNo).trim() }, select: { createdAt: true, status: true } })
    : null;
  if (searched?.status === 'active' && new Date(searched.createdAt) < until) extra.push(dayRange(searched.createdAt));
  const who = admission.panelEmployeeId
    ? { panelEmployeeId: Number(admission.panelEmployeeId) }
    : { panelEmployeeId: null, patientName: { contains: String(admission.patientName).trim().split(/\s+/).pop(), mode: 'insensitive' } };
  const base = { paymentType: { equals: 'panel', mode: 'insensitive' }, status: 'active', ...who };
  const select = {
    id: true, serialNo: true, status: true, paymentType: true, patientName: true, department: true, totalAmount: true, createdAt: true,
    panelCompanyId: true, panelEmployeeId: true, panelDependentId: true, admitNo: true, adjustPayment: true,
  };
  const byTime = (a, b) => (new Date(a.createdAt) - new Date(b.createdAt)) || (a.id - b.id);
  let found;
  if (allDays) {
    const [recent, more] = await Promise.all([
      prisma.clinicOpdVisit.findMany({ where: { ...base, createdAt: { lt: until } }, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: SLIP_TRANSFER_SLIPS }),
      extra.length ? prisma.clinicOpdVisit.findMany({ where: { ...base, OR: extra }, select }) : [],
    ]);
    // The oldest day at the cut may be partly there — left out (Slip # search brings it).
    const cutDay = recent.length === SLIP_TRANSFER_SLIPS ? bizDayOf(recent[recent.length - 1].createdAt) : null;
    const kept = cutDay ? recent.filter((v) => bizDayOf(v.createdAt) !== cutDay) : recent;
    found = [...new Map([...kept, ...more].map((v) => [v.id, v])).values()].sort(byTime);
  } else {
    found = await prisma.clinicOpdVisit.findMany({
      where: { ...base, OR: [{ createdAt: { gte: from } }, ...extra] },
      select,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }
  const slips = found.filter((v) => isAdmissionPanelPatient(admission, v));

  const groups = new Map();
  slips.forEach((v) => { const k = visitKey(v); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(v); });
  const medicine = await visitMedicineBySlip(slips.map((v) => v.serialNo));
  const rows = [];
  for (const [key, members] of groups) {
    const parent = pickParent(members);
    const check = await checkVisitForAdmission(admission, members);
    const onThis = admission.admissionNo
      && members.every((m) => String(m.admitNo || '').trim() === admission.admissionNo && m.adjustPayment);
    // Every slip held elsewhere (another admission / cheque in) — nothing would come.
    const held = !onThis && !check.block && members.every((m) => check.slipWhy.has(m.serialNo));
    if (held) check.block = `Slip # ${members[0].serialNo} ${check.slipWhy.get(members[0].serialNo)}${members.length > 1 ? ' (and the visit\'s other slips too)' : ''}`;
    rows.push({
      key,
      day: bizDayOf(parent.createdAt),
      parentSlipNo: parent.serialNo,
      parentDepartment: parent.department || 'General OPD',
      slips: members.map((m) => ({
        serialNo: m.serialNo, department: m.department || 'General OPD', amount: Number(m.totalAmount) || 0,
        note: onThis ? null : (check.slipWhy.get(m.serialNo) || null),
      })),
      fees: Math.round(members.reduce((t, m) => t + (Number(m.totalAmount) || 0), 0) * 100) / 100,
      medicine: Math.round(members.reduce((t, m) => t + (medicine.get(m.serialNo) || 0), 0) * 100) / 100,
      opdBill: check.opdBill,
      status: onThis ? 'linked' : (check.block ? 'blocked' : 'ok'),
      why: onThis ? `already on Admission # ${admission.admissionNo}`
        : check.block || (check.clearable.length ? `${check.clearable.map(opdBillClearText).join('; ')} — if you go ahead` : null),
      // Open OPD Bills with entries that go if this visit comes (confirmed on save).
      opdBillEntries: onThis || check.block ? [] : check.clearable.map((c) => ({ ...c, text: opdBillClearText(c) })),
      arrived: !!arrivedNo && members.some((m) => m.serialNo === arrivedNo),
    });
  }
  // The Arrived Slip # of another patient: said, so it isn't missed.
  if (arrivedNo && !rows.some((r) => r.arrived) && arrived?.status === 'active' && String(arrived.paymentType || '').toLowerCase() === 'panel') {
    rows.push({ key: `x|${arrivedNo}`, day: bizDayOf(arrived.createdAt), parentSlipNo: arrivedNo, parentDepartment: '', slips: [], fees: 0, medicine: 0, opdBill: '-', status: 'blocked', why: `Arrived Slip # ${arrivedNo} is not this patient's slip`, arrived: true });
  }
  return rows.sort((a, b) => (b.arrived - a.arrived) || b.day.localeCompare(a.day));
}

// Medicine on (or moved off) each slip: Al Shifa GINs less accepted returns,
// and the Hospital Store bill lines of its GINs / returns (+ unlinked slip lines).
async function visitMedicineBySlip(serials) {
  const out = new Map();
  if (!serials.length) return out;
  const add = (slip, n) => { if (slip) out.set(slip, (out.get(slip) || 0) + (Number(n) || 0)); };
  const mine = { OR: [{ opdSlipNo: { in: serials } }, { movedFromSlipNo: { in: serials } }] };
  const slipOf = (r) => r.opdSlipNo || r.movedFromSlipNo;
  const [phGins, phMrns, invGins, invMrns, stray] = await Promise.all([
    prisma.pharmacyGIN.findMany({ where: mine, select: { opdSlipNo: true, movedFromSlipNo: true, totalAmount: true } }),
    prisma.pharmacyMRN.findMany({ where: { ...mine, status: 'accepted' }, select: { opdSlipNo: true, movedFromSlipNo: true, totalAmount: true } }),
    prisma.inventoryGIN.findMany({ where: mine, select: { id: true, opdSlipNo: true, movedFromSlipNo: true, ginItems: { select: { id: true } } } }),
    prisma.inventoryMRN.findMany({ where: mine, select: { opdSlipNo: true, movedFromSlipNo: true, mrnItems: { select: { id: true } } } }),
    prisma.inventorySalesInvoice.findMany({ where: { customerType: 'panel_opd', customerName: { in: serials }, ginId: null, ginItemId: null, mrnItemId: null }, select: { customerName: true, totalAmount: true } }),
  ]);
  phGins.forEach((g) => add(slipOf(g), g.totalAmount));
  phMrns.forEach((m) => add(slipOf(m), -Number(m.totalAmount || 0)));
  stray.forEach((l) => add(l.customerName, l.totalAmount));
  const ginSlip = new Map(); const ginItemSlip = new Map(); const mrnItemSlip = new Map();
  invGins.forEach((g) => { ginSlip.set(g.id, slipOf(g)); g.ginItems.forEach((i) => ginItemSlip.set(i.id, slipOf(g))); });
  invMrns.forEach((m) => m.mrnItems.forEach((i) => mrnItemSlip.set(i.id, slipOf(m))));
  if (ginSlip.size || mrnItemSlip.size) {
    const lines = await prisma.inventorySalesInvoice.findMany({
      where: { OR: [
        ...(ginItemSlip.size ? [{ ginItemId: { in: [...ginItemSlip.keys()] } }] : []),
        ...(ginSlip.size ? [{ ginId: { in: [...ginSlip.keys()] } }] : []),
        ...(mrnItemSlip.size ? [{ mrnItemId: { in: [...mrnItemSlip.keys()] } }] : []),
      ] },
      select: { ginId: true, ginItemId: true, mrnItemId: true, totalAmount: true },
    });
    lines.forEach((l) => add((l.mrnItemId && mrnItemSlip.get(l.mrnItemId)) || (l.ginItemId && ginItemSlip.get(l.ginItemId)) || ginSlip.get(l.ginId), l.totalAmount));
  }
  return out;
}

// The visit list for the Admission form (not saved yet): its patient fields
// from the query string (getArrivedVisitForNewAdmission picks the Arrived
// Slip #'s row).
async function listPanelVisitsForNewAdmission(q = {}) {
  const at = resolveBackDate(q.backDate) || new Date();
  return listPanelVisitsForAdmission({
    patientCategory: q.patientCategory,
    panelCompanyId: q.panelCompanyId ? Number(q.panelCompanyId) : null,
    panelEmployeeId: q.panelEmployeeId ? Number(q.panelEmployeeId) : null,
    panelDependentId: q.panelDependentId ? Number(q.panelDependentId) : null,
    patientName: q.patientName,
    arrivedSlipNo: q.arrivedSlipNo,
  }, at);
}

// ─── Admission save: the Arrived Slip #'s visit of the same day only ────────
// (owner, 2027-01-02). On save a Panel file takes only the Arrived Slip #'s
// visit (its parent + child slips: tests, X-ray, ultrasound … and both
// stores' medicine), and only when that visit is of the admission's own
// 08:00 day. An older visit is brought with Panels → Transaction → Slip
// Transfer. `allowed` = the slip numbers the save may link.
async function arrivedVisitOfAdmissionDay(admission) {
  const no = String(admission.arrivedSlipNo || '').trim();
  const members = no && admission.patientCategory === 'panel'
    ? await require('../pharmacy/pharmacy.service').visitSlipsOf(no)
    : [];
  const { bizDayOf } = panelVisitHelpers();
  const day = members.length ? bizDayOf(members[0].createdAt) : null;
  const sameDay = !!day && day === bizDayOf(admission.createdAt || new Date());
  return { day, sameDay, allowed: new Set(sameDay ? members.map((m) => m.serialNo) : []), members };
}

// Admission form, before save: the Arrived Slip #'s visit as a popup row
// (status, OPD Bill entries to confirm) and whether it is of the admit day.
async function getArrivedVisitForNewAdmission(q = {}) {
  const at = resolveBackDate(q.backDate) || new Date();
  const { bizDayOf } = panelVisitHelpers();
  const admitDay = bizDayOf(at);
  const arrivedNo = String(q.arrivedSlipNo || '').trim();
  if (q.patientCategory !== 'panel' || !arrivedNo) return { admitDay, sameDay: false, row: null };
  const rows = await listPanelVisitsForNewAdmission(q);
  const row = rows.find((r) => r.arrived) || null;
  return { admitDay, sameDay: !!row && row.day === admitDay, row };
}

// ─── Panels → Transaction → Slip Transfer (owner, 2027-01-02) ───────────────
// An older panel visit of the patient → a Panel file's bill: pick the file,
// pick the visit's parent slip (any day up to the admit day), Transfer. The
// same link as the admission save (linkVisitSlips): Admit # + Adjust Payment
// on every slip of the visit, both stores' medicine follows, an open OPD Bill
// with entries cleared only once confirmed; the same blocks (another
// patient, closed OPD Bill, Panels → Billing (OPD) made, cheque in …).
async function slipTransferAdmission(admissionNo) {
  const no = String(admissionNo || '').trim();
  if (!no) throw Object.assign(new Error('Enter the Admission #'), { status: 400 });
  const a = await prisma.clinicAdmission.findFirst({ where: { admissionNo: no } });
  if (!a) throw Object.assign(new Error(`Admission # ${no} not found`), { status: 404 });
  let block = null;
  if (a.patientCategory !== 'panel') block = `Admission # ${a.admissionNo} is not a Panel file — slips are transferred to Panel files only`;
  else if (['closed', 'wipeout'].includes(a.status)) block = `Admission # ${a.admissionNo} file is ${a.status === 'closed' ? 'closed' : 'wiped out'} — slips can't be added to its bill`;
  return { a, block };
}

async function slipTransferCard(a) {
  const [company, employee, dependent] = await Promise.all([
    a.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: a.panelCompanyId }, select: { name: true } }) : null,
    a.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: a.panelEmployeeId }, select: { name: true, empCode: true } }) : null,
    a.panelDependentId ? prisma.clinicPanelEmployeeDependent.findUnique({ where: { id: a.panelDependentId }, select: { name: true } }) : null,
  ]);
  return {
    id: a.id, admissionNo: a.admissionNo, patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt, status: a.status, category: a.patientCategory, arrivedSlipNo: a.arrivedSlipNo || null,
    companyName: company?.name || null,
    employee: employee ? `${employee.name}${employee.empCode ? ` (${employee.empCode})` : ''}` : null,
    dependent: dependent?.name || null,
    admitDay: panelVisitHelpers().bizDayOf(a.createdAt),
  };
}

async function getSlipTransferVisits(admissionNo, { slipNo = null } = {}) {
  const { a, block } = await slipTransferAdmission(admissionNo);
  const admission = await slipTransferCard(a);
  if (block) return { admission, block, visits: [] };
  const visits = await listPanelVisitsForAdmission(a, a.createdAt, { allDays: true, slipNo });
  return { admission, block: null, visits };
}

// The medicine lines of a visit's slips (on the slip or moved with it):
// Al Shifa GINs (+ accepted returns, minus) and the Hospital Store bill lines.
async function visitMedicineLines(serials) {
  if (!serials.length) return [];
  const mine = { OR: [{ opdSlipNo: { in: serials } }, { movedFromSlipNo: { in: serials } }] };
  const slipOf = (r) => r.opdSlipNo || r.movedFromSlipNo;
  const [phGins, phMrns, invGins, invMrns, stray] = await Promise.all([
    prisma.pharmacyGIN.findMany({ where: mine, include: { items: { orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } }),
    prisma.pharmacyMRN.findMany({ where: { ...mine, status: 'accepted' }, include: { items: { orderBy: { id: 'asc' } } }, orderBy: { id: 'asc' } }),
    prisma.inventoryGIN.findMany({ where: mine, select: { id: true, code: true, opdSlipNo: true, movedFromSlipNo: true, ginItems: { select: { id: true } } } }),
    prisma.inventoryMRN.findMany({ where: mine, select: { code: true, opdSlipNo: true, movedFromSlipNo: true, mrnItems: { select: { id: true } } } }),
    prisma.inventorySalesInvoice.findMany({ where: { customerType: 'panel_opd', customerName: { in: serials }, ginId: null, ginItemId: null, mrnItemId: null }, include: { item: { select: { name: true } } } }),
  ]);
  const rows = [];
  phGins.forEach((g) => g.items.forEach((it) => rows.push({
    store: 'Al Shifa Pharmacy', slipNo: slipOf(g), ref: g.code, date: g.issueDate,
    medicine: it.medicineName, qty: Number(it.quantity), rate: Number(it.rate), amount: Number(it.amount),
  })));
  phMrns.forEach((m) => m.items.forEach((it) => rows.push({
    store: 'Al Shifa Pharmacy', slipNo: slipOf(m), ref: m.code, date: m.verifiedAt || m.returnDate,
    medicine: `Return: ${it.medicineName}`, qty: -Number(it.quantity), rate: Number(it.rate), amount: -Number(it.amount),
  })));
  const ginRef = new Map(); const ginItemRef = new Map(); const mrnItemRef = new Map();
  invGins.forEach((g) => { ginRef.set(g.id, g); g.ginItems.forEach((i) => ginItemRef.set(i.id, g)); });
  invMrns.forEach((m) => m.mrnItems.forEach((i) => mrnItemRef.set(i.id, m)));
  const lines = (ginRef.size || mrnItemRef.size) ? await prisma.inventorySalesInvoice.findMany({
    where: { OR: [
      ...(ginItemRef.size ? [{ ginItemId: { in: [...ginItemRef.keys()] } }] : []),
      ...(ginRef.size ? [{ ginId: { in: [...ginRef.keys()] } }] : []),
      ...(mrnItemRef.size ? [{ mrnItemId: { in: [...mrnItemRef.keys()] } }] : []),
    ] },
    include: { item: { select: { name: true } } },
    orderBy: { id: 'asc' },
  }) : [];
  const storeLine = (l, src) => ({
    store: 'Hospital Store', slipNo: src ? slipOf(src) : l.customerName, ref: src?.code || l.code, date: l.invoiceDate,
    medicine: `${l.mrnItemId ? 'Return: ' : ''}${l.item?.name || ''}`, qty: Number(l.quantity), rate: Number(l.saleRate), amount: Number(l.totalAmount),
  });
  lines.forEach((l) => rows.push(storeLine(l, (l.mrnItemId && mrnItemRef.get(l.mrnItemId)) || (l.ginItemId && ginItemRef.get(l.ginItemId)) || ginRef.get(l.ginId))));
  stray.forEach((l) => rows.push(storeLine(l, null)));
  return rows.sort((x, y) => new Date(x.date) - new Date(y.date));
}

async function getSlipTransferPreview(admissionNo, slipNo) {
  const { a, block: fileBlock } = await slipTransferAdmission(admissionNo);
  const no = String(slipNo || '').trim();
  if (!no) throw Object.assign(new Error('Pick a parent slip'), { status: 400 });
  const members = await require('../pharmacy/pharmacy.service').visitSlipsOf(no);
  if (!members.length) throw Object.assign(new Error(`Slip # ${no} is not an active panel slip`), { status: 400 });
  const { bizDayOf, pickParent } = panelVisitHelpers();
  const parent = pickParent(members);
  const day = bizDayOf(parent.createdAt);
  const admitDay = bizDayOf(a.createdAt);
  const check = fileBlock ? { block: fileBlock, slipWhy: new Map(), clearable: [], opdBill: '-' } : await checkVisitForAdmission(a, members);
  const onThis = members.every((m) => String(m.admitNo || '').trim() === a.admissionNo && m.adjustPayment);
  let block = check.block;
  if (!block && day > admitDay) block = `this visit (${day}) is after the admission day (${admitDay}) — only earlier visits are transferred`;
  if (!block && !onThis && members.every((m) => check.slipWhy.has(m.serialNo))) block = `Slip # ${members[0].serialNo} ${check.slipWhy.get(members[0].serialNo)}`;
  const serials = members.map((m) => m.serialNo);
  const [full, medicine] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: { id: { in: members.map((m) => m.id) } },
      select: {
        id: true, totalAmount: true,
        doctors: { select: { amount: true, quantity: true, doctor: { select: { name: true } }, subDept: { select: { name: true } } }, orderBy: { id: 'asc' } },
      },
    }),
    visitMedicineLines(serials),
  ]);
  const byId = new Map(full.map((v) => [v.id, v]));
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const slips = members.map((m) => ({
    serialNo: m.serialNo, department: m.department || 'General OPD', createdAt: m.createdAt,
    isParent: m.serialNo === parent.serialNo, amount: r2(byId.get(m.id)?.totalAmount),
    admitNo: m.adjustPayment ? (String(m.admitNo || '').trim() || null) : null,
    note: onThis ? null : (check.slipWhy.get(m.serialNo) || null),
    lines: (byId.get(m.id)?.doctors || []).map((d) => ({
      particulars: d.subDept?.name || '', doctor: d.doctor?.name || '', qty: Number(d.quantity) || 1, amount: r2(d.amount),
    })),
  }));
  return {
    admissionNo: a.admissionNo, day, admitDay, parentSlipNo: parent.serialNo,
    slips, fees: r2(slips.reduce((t, s) => t + s.amount, 0)),
    medicine, medicineTotal: r2(medicine.reduce((t, x) => t + x.amount, 0)),
    opdBill: check.opdBill,
    status: onThis ? 'linked' : (block ? 'blocked' : 'ok'),
    why: onThis ? `already on Admission # ${a.admissionNo}` : block,
    opdBillEntries: onThis || block ? [] : check.clearable.map((c) => ({ ...c, text: opdBillClearText(c) })),
  };
}

async function transferSlipToAdmission(admissionNo, slipNo, { clearOpdBillIds = [] } = {}) {
  const { a, block } = await slipTransferAdmission(admissionNo);
  if (block) throw Object.assign(new Error(block), { status: 400 });
  const no = String(slipNo || '').trim();
  const members = no ? await require('../pharmacy/pharmacy.service').visitSlipsOf(no) : [];
  if (!members.length) throw Object.assign(new Error(`Slip # ${no} is not an active panel slip`), { status: 400 });
  const { bizDayOf } = panelVisitHelpers();
  if (bizDayOf(members[0].createdAt) > bizDayOf(a.createdAt)) {
    throw Object.assign(new Error(`Slip # ${no}'s visit is after Admission # ${a.admissionNo}'s day — only earlier visits are transferred`), { status: 400 });
  }
  return linkVisitsToAdmission(a, [no], { clearOpdBillIds });
}

// Nothing done on this OPD Bill yet (see checkVisitForAdmission).
async function isOpdBillEmpty(bill) {
  const b = await prisma.clinicPanelOpdBill.findUnique({ where: { id: bill.id } });
  if (!b || b.closedAt || b.distImported || b.distClosedAt || b.pharmacyBillExcluded || b.diagnosticBillExcluded) return false;
  const where = { opdBillId: b.id };
  const counts = await Promise.all([
    prisma.clinicPanelOpdBillItem.count({ where }),
    prisma.clinicPanelOpdBillPharmacyItem.count({ where }),
    prisma.clinicPanelOpdDistItem.count({ where }),
    prisma.clinicPanelOpdStatusLog.count({ where }),
  ]);
  return counts.every((n) => n === 0);
}

async function transferSlipAdmission(source, id, admitNo) {
  const no = admitNo?.trim() || null;

  if (source === 'opd') {
    const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(id) } });
    if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
    const updated = await prisma.clinicOpdVisit.update({
      where: { id: Number(id) },
      data: { admitNo: no, admitPatient: Boolean(no) },
    });
    return { ...updated, ...(await followSlipMedicine(updated.serialNo)) };
  }

  if (source === 'pv') {
    const pv = await prisma.patientVisit.findUnique({ where: { id: Number(id) } });
    if (!pv) throw Object.assign(new Error('Slip not found'), { status: 404 });
    const numNo = no ? Number(no) : null;
    if (no && (!Number.isFinite(numNo) || numNo <= 0)) {
      throw Object.assign(new Error('Admission # must be a number for this old record'), { status: 400 });
    }
    return prisma.patientVisit.update({
      where: { id: Number(id) },
      data: { admitNo: numNo },
    });
  }

  if (source === 'cap') {
    const cap = await prisma.clinicAdmissionPayment.findUnique({
      where: { id: Number(id) },
      include: { admission: { select: { admissionNo: true } } },
    });
    if (!cap) throw Object.assign(new Error('Slip not found'), { status: 404 });
    if (!no) throw Object.assign(new Error('Admission # required'), { status: 400 });
    const newAdm = await prisma.clinicAdmission.findFirst({ where: { admissionNo: no } });
    if (!newAdm) throw Object.assign(new Error('Admission not found: ' + no), { status: 404 });

    // A payment linked from an Excel row keeps that row's Slip # (or
    // LEGACY-<row id>), and the row still names the old file. Move the row
    // too, or bills and reports count the money on both files.
    const isInt = (n) => Number.isInteger(n) && n > 0 && n <= 2147483647;
    const oldNo = Number(cap.admission?.admissionNo);
    const legacyId = /^LEGACY-(\d+)$/.exec(cap.serialNo || '')?.[1];
    const slipNo = Number(cap.serialNo);
    const copyWhere = !isInt(oldNo) ? null
      : legacyId ? { id: Number(legacyId), admitNo: oldNo }
      : isInt(slipNo) ? { serialNo: slipNo, admitNo: oldNo }
      : null;
    const copies = copyWhere ? await prisma.patientVisit.count({ where: copyWhere }) : 0;
    const newNum = Number(no);
    if (copies && !isInt(newNum)) {
      throw Object.assign(new Error('This slip also has an Excel row — Admission # must be a number'), { status: 400 });
    }
    const [updated] = await prisma.$transaction([
      prisma.clinicAdmissionPayment.update({ where: { id: cap.id }, data: { admissionId: newAdm.id } }),
      ...(copies ? [prisma.patientVisit.updateMany({ where: copyWhere, data: { admitNo: newNum } })] : []),
    ]);
    return updated;
  }

  throw Object.assign(new Error('Invalid source'), { status: 400 });
}

async function printOpdVisit(id) {
  const visit = await getOpdVisitForReceipt(id);
  if (!visit) throw Object.assign(new Error('Visit not found'), { status: 404 });
  const isDuplicate = (visit.printCount || 0) > 0;
  await prisma.$executeRaw`UPDATE "ClinicOpdVisit" SET "printCount" = COALESCE("printCount", 0) + 1 WHERE id = ${Number(id)}`;
  const tokenNo = await tokenOf(visit);
  return { visit, tokenNo, isDuplicate };
}

// Normalize a PatientVisit.paymentType string (from the old bulk Excel import) into
// the lowercase codes buildReceiptHtml/invoiceLabel expects.
function normalizePvPaymentType(pt) {
  const p = (pt || '').trim().toLowerCase();
  if (p === 'panel') return 'panel';
  if (p === 'complem.' || p === 'complementary') return 'complementary';
  if (p === 'jazzcash') return 'jazzcash';
  if (p === 'cc' || p === 'c card') return 'cc';
  return 'cash';
}

// Reprint screen (Report > Reprint) — looks a visit up by Serial # instead of id,
// then reuses the exact same print/duplicate logic as printOpdVisit.
// Checks ClinicOpdVisit (new system) first, then falls back to PatientVisit
// (the old bulk-imported "Patients List" — 6000+ rows, a different flat structure),
// adapting it into the same shape buildReceiptHtml expects so the same slip
// template renders either way.
async function reprintOpdVisitBySerial(serialNo) {
  const no = String(serialNo).trim();

  // Match ignoring case and any spaces saved around the stored Slip # (older
  // slips were saved untrimmed).
  const [idRow] = await prisma.$queryRaw`SELECT id FROM "ClinicOpdVisit" WHERE LOWER(TRIM("serialNo")) = LOWER(${no}) LIMIT 1`;
  const visit = idRow
    ? await prisma.clinicOpdVisit.findUnique({
        where: { id: idRow.id },
        include: {
          doctors: {
            include: {
              doctor: { include: { staffCategory: { select: { name: true } } } },
              subDept: { select: { id: true, name: true } },
            },
          },
        },
      })
    : null;
  if (visit) {
    await prisma.$executeRaw`UPDATE "ClinicOpdVisit" SET "printCount" = COALESCE("printCount", 0) + 1 WHERE id = ${visit.id}`;
    const tokenNo = await tokenOf(visit);
    return { visit: await attachPanelNames(visit), tokenNo, isDuplicate: true, source: 'opd' };
  }

  const pvSerial = Number(no);
  if (pvSerial > 0 && pvSerial <= 2147483647) {
    const pv = await prisma.patientVisit.findFirst({ where: { serialNo: pvSerial } });
    if (pv) {
      const total = Number(pv.received || 0) + Number(pv.discount || 0) + Number(pv.balance || 0);
      const dateStr = pv.visitDate.toISOString().slice(0, 10);
      const createdAt = pv.visitTime ? new Date(`${dateStr}T${pv.visitTime}:00`) : pv.visitDate;
      const adapted = {
        serialNo:    String(pv.serialNo),
        patientType: '',
        patientName: pv.patientName,
        age: null, ageMonths: 0, ageDays: 0,
        createdAt,
        referredBy:  '',
        antenatalNo: '',
        totalAmount: total,
        discount:    Number(pv.discount) || 0,
        receive:     Number(pv.received) || 0,
        paymentType: normalizePvPaymentType(pv.paymentType),
        doctors: [{
          doctor:  { name: pv.doctor || '' },
          subDept: { name: pv.subDepartment || pv.department || '' },
          amount:  total,
        }],
      };
      return { visit: adapted, tokenNo: 0, isDuplicate: true, source: 'patientVisit' };
    }
  }

  // Not an OPD slip: an admission deposit, an Admission Receiving or a
  // Receive Balance Slip receipt — they take their Slip # from the same
  // series (owner, 2026-12-03). Each comes back with its own `source`.
  const receipt = await findReceiptBySerial(no);
  if (receipt) return receipt;

  throw Object.assign(new Error('No record found for this Slip # (neither in the new system nor in the Patients List)'), { status: 404 });
}

// Reprint of the other receipts on the slip series (Reports → Reprint, Slip):
//   admissionDeposit   — the A6 deposit slip printed when the admission was
//                        made (src/pages/clinic/admissionDepositSlip.js)
//   admissionReceiving — the Receiving against Admission receipt
//   balanceReceipt     — the Receive Balance Slip receipt
// Always a DUPLICATE (as an OPD slip reprint is).
async function findReceiptBySerial(no) {
  const key = String(no || '').trim().toLowerCase();
  if (!key) return null;
  const [adm] = await prisma.$queryRaw`SELECT id FROM "ClinicAdmission" WHERE LOWER(TRIM("serialNo")) = ${key} ORDER BY id DESC LIMIT 1`;
  if (adm) return { source: 'admissionDeposit', ...(await getAdmissionDepositForPrint(adm.id)), isDuplicate: true };
  const [pay] = await prisma.$queryRaw`SELECT id FROM "ClinicAdmissionPayment" WHERE LOWER(TRIM("serialNo")) = ${key} LIMIT 1`;
  if (pay) {
    // Same getter (and print count) as the Admission screen's receipt reprint.
    const { payment } = await getAdmissionPaymentForPrint(pay.id);
    const { admission, ...rest } = payment;
    return { source: 'admissionReceiving', payment: rest, admission, isDuplicate: true };
  }
  const [bal] = await prisma.$queryRaw`SELECT id FROM "ClinicOpdBalancePayment" WHERE LOWER(TRIM("serialNo")) = ${key} LIMIT 1`;
  if (bal) return { source: 'balanceReceipt', ...(await getBalancePaymentForPrint(bal.id)), isDuplicate: true };
  return null;
}

// What the admission deposit slip prints, from the saved admission.
async function getAdmissionDepositForPrint(id) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(id) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  const consultant = admission.consultantId
    ? await prisma.clinicDoctor.findUnique({ where: { id: admission.consultantId }, select: { name: true, qualification: true, speciality: true } })
    : null;
  return { admission, consultant };
}

// What a Receive Balance Slip receipt prints: the receipt + its OPD slip.
async function getBalancePaymentForPrint(id) {
  const payment = await prisma.clinicOpdBalancePayment.findUnique({
    where: { id: Number(id) },
    include: {
      visit: {
        select: {
          id: true, serialNo: true, patientType: true, patientName: true, mrNo: true,
          age: true, ageMonths: true, ageDays: true, department: true, totalAmount: true, receive: true,
        },
      },
    },
  });
  if (!payment) throw Object.assign(new Error('Balance receipt not found'), { status: 404 });
  const { visit, ...rest } = payment;
  return { payment: rest, visit };
}

// ─── Form Reprint (Reports → Form Reprint, owner 2026-12-02) ─────────────────
// Only a slip's A4 form is reprinted (Clinical Record Form / Emergency Form /
// ECG Report), never the slip — so the slip is looked up the same way as
// reprintOpdVisitBySerial but nothing is changed (no print count). Any
// department, cancelled or not, new system or Patients List. Optional vital
// signs are kept per slip (ClinicOpdFormVitals, migration 090) and print on
// the form's VITAL SIGNS lines.
const FORM_VITAL_FIELDS = ['bloodPressure', 'pulseRate', 'temperature', 'weight', 'respiratoryRate', 'spo2'];
const FORM_VITAL_LABEL = {
  bloodPressure: 'Blood Pressure', pulseRate: 'Pulse Rate', temperature: 'Temperature',
  weight: 'Weight', respiratoryRate: 'Respiratory Rate', spo2: 'SpO2',
};
const VITAL_BP_RE = /^\d{2,3}\s*\/\s*\d{2,3}$/;
const VITAL_NUM_RE = /^\d{1,3}(\.\d{1,2})?$/;

function formVitalsOf(row) {
  if (!row) return null;
  const out = {};
  for (const k of FORM_VITAL_FIELDS) out[k] = row[k] || '';
  return { ...out, updatedByName: row.updatedByName || null, updatedAt: row.updatedAt };
}

async function getOpdFormReprint(serialNo) {
  const no = String(serialNo || '').trim();
  if (!no) throw Object.assign(new Error('Enter the Slip #'), { status: 400 });

  const [idRow] = await prisma.$queryRaw`SELECT id FROM "ClinicOpdVisit" WHERE LOWER(TRIM("serialNo")) = LOWER(${no}) LIMIT 1`;
  if (idRow) {
    const visit = await prisma.clinicOpdVisit.findUnique({
      where: { id: idRow.id },
      include: {
        doctors: {
          include: {
            doctor: { include: { staffCategory: { select: { name: true } } } },
            subDept: { select: { id: true, name: true } },
          },
        },
      },
    });
    const vitals = await prisma.clinicOpdFormVitals.findUnique({ where: { opdVisitId: visit.id } });
    return { source: 'opd', visitId: visit.id, visit, vitals: formVitalsOf(vitals) };
  }

  const pvSerial = Number(no);
  if (Number.isInteger(pvSerial) && pvSerial > 0 && pvSerial <= 2147483647) {
    const pv = await prisma.patientVisit.findFirst({ where: { serialNo: pvSerial } });
    if (pv) {
      const dateStr = pv.visitDate.toISOString().slice(0, 10);
      const createdAt = pv.visitTime ? new Date(`${dateStr}T${pv.visitTime}:00`) : pv.visitDate;
      const visit = {
        serialNo:    String(pv.serialNo),
        department:  pv.department || '',
        status:      'active',
        patientName: pv.patientName,
        mrNo: null, phoneNo: '', age: null, ageMonths: 0, ageDays: 0,
        createdAt,
        referredBy:  '',
        totalAmount: Number(pv.received || 0) + Number(pv.discount || 0) + Number(pv.balance || 0),
        discount:    Number(pv.discount) || 0,
        receive:     Number(pv.received) || 0,
        doctors: [{
          doctor:  { name: pv.doctor || '' },
          subDept: { name: pv.subDepartment || pv.department || '' },
        }],
      };
      const vitals = await prisma.clinicOpdFormVitals.findUnique({ where: { patientVisitId: pv.id } });
      return { source: 'patientVisit', visitId: pv.id, visit, vitals: formVitalsOf(vitals) };
    }
  }

  throw Object.assign(new Error('No record found for this Slip # (neither in the new system nor in the Patients List)'), { status: 404 });
}

// body: { source: 'opd' | 'patientVisit', visitId, vitals: { bloodPressure, … } }
async function saveOpdFormVitals(body, updatedByName) {
  const source = body?.source === 'opd' || body?.source === 'patientVisit' ? body.source : null;
  const visitId = Number(body?.visitId);
  if (!source || !Number.isInteger(visitId) || visitId <= 0) throw Object.assign(new Error('Slip is not valid — enter the Slip # again and open it'), { status: 400 });

  const data = {};
  for (const k of FORM_VITAL_FIELDS) {
    const v = String(body?.vitals?.[k] ?? '').trim();
    if (v && !(k === 'bloodPressure' ? VITAL_BP_RE : VITAL_NUM_RE).test(v)) {
      throw Object.assign(new Error(`${FORM_VITAL_LABEL[k]}: ${k === 'bloodPressure' ? 'Enter like 120/80' : 'enter a number only (e.g. 98.6)'}`), { status: 400 });
    }
    data[k] = v ? (k === 'bloodPressure' ? v.replace(/\s*\/\s*/, '/') : v) : null;
  }

  const key = source === 'opd' ? { opdVisitId: visitId } : { patientVisitId: visitId };
  const slip = source === 'opd'
    ? await prisma.clinicOpdVisit.findUnique({ where: { id: visitId }, select: { id: true } })
    : await prisma.patientVisit.findUnique({ where: { id: visitId }, select: { id: true } });
  if (!slip) throw Object.assign(new Error('Slip not found'), { status: 404 });

  const existing = await prisma.clinicOpdFormVitals.findUnique({ where: key });
  // Nothing typed and nothing saved before: no empty row.
  if (!existing && FORM_VITAL_FIELDS.every((k) => data[k] === null)) return null;
  const row = existing
    ? await prisma.clinicOpdFormVitals.update({ where: key, data: { ...data, updatedByName: updatedByName || null } })
    : await prisma.clinicOpdFormVitals.create({ data: { ...key, ...data, updatedByName: updatedByName || null } });
  return formVitalsOf(row);
}

// ─── Admission ────────────────────────────────────────────────────────────────

async function getAdmissions() {
  return prisma.clinicAdmission.findMany({ orderBy: { id: 'desc' } });
}

// Full admission record by its Admission # — used by the Reprint screen to reload
// and re-print an existing Admission Form (unlike lookupAdmissionByNo, which only
// returns a small snapshot for the Death Certificate screen).
async function getAdmissionByNumber(admissionNo) {
  const no = String(admissionNo).trim();
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: no },
    orderBy: { id: 'desc' },
  });
  if (admission) return admission;

  // Fallback: old bulk-imported Patients List — most real historical admissions
  // only live here (ClinicAdmission only has ones created in the new system).
  // Only patientName, doctor, amount and date were ever captured for these;
  // room/bed/age/gender/phone/address etc. were never part of that Excel import.
  const admNo = Number(no);
  if (admNo > 0 && admNo <= 2147483647) {
    const pv = await prisma.patientVisit.findFirst({ where: { admitNo: admNo } });
    if (pv) {
      return {
        id: null,
        serialNo: null,
        admissionNo: no,
        mrNo: null,
        arrivedSlipNo: pv.serialNo != null ? String(pv.serialNo) : null,
        patientTitle: 'Mr',
        patientCategory: 'private',
        patientName: pv.patientName,
        relationType: null, relationName: null,
        ageYears: 0, ageMonths: 0, ageDays: 0,
        gender: 'male',
        address: null, phoneNo: null,
        arrivedUnderRmo: null,
        consultantId: null,
        referredBy: pv.doctor || null,
        authorityLetter: false,
        responsibleParty: null,
        previousAdmission: null,
        advancePayment: Number(pv.received) || null,
        roomCategoryId: null, bedId: null,
        surgery: false, surgeryTypeId: null,
        referralPatient: false, referralNote: null,
        antenatal: false, antenatalNo: null,
        status: 'active',
        createdAt: pv.visitDate,
        updatedAt: pv.visitDate,
        _source: 'patientVisit',
      };
    }
  }

  return null;
}

// ─── Transactions > Receiving against Admission ──────────────────────────────
function admPaidSoFar(admission) {
  const adv = Number(admission.advancePayment) || 0;
  const paid = (admission.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
  return adv + paid;
}

// `surgeryOnly` — Surgery Information / OT Register pickers list only files
// admitted as Surgery (owner, 2026-10-23; see assertSurgeryFile).
// `page` (owner, 2026-12-03): the shared admission picker
// (AdmissionSearchModal) asks one page at a time — newest first, the typed
// term searched over the WHOLE table on the server — and gets
// { rows, total, page, pageSize, hasMore }. Scrolling asks the next page, so
// every admission can still be reached (nothing silently hidden). Without
// `page` it is the full list as before (the other pickers still use that).
// Paid So Far is summed in the database (GROUP BY), not by loading every
// payment row — same figure, several times faster.
async function searchAdmissionsForReceiving(q, { surgeryOnly = false, panelOnly = false, page = null, pageSize = 200 } = {}) {
  const term = String(q || '').trim();
  const where = term
    ? { OR: [{ admissionNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }
    : {};
  if (surgeryOnly) where.surgery = true;
  // Slip Transfer's picker (2027-01-02): Panel files only.
  if (panelOnly) where.patientCategory = 'panel';
  const pageNo = Number(page);
  const paged = Number.isInteger(pageNo) && pageNo >= 1;
  const size = Math.min(500, Math.max(20, Number(pageSize) || 200));
  // No cap without `page` — blank search or not, every admission (explicit
  // request: the old blank-search cap of 100 hid admissions silently).
  const [rows, total] = await Promise.all([
    prisma.clinicAdmission.findMany({
      where,
      select: { id: true, admissionNo: true, patientTitle: true, patientName: true, createdAt: true, status: true, advancePayment: true },
      orderBy: { id: 'desc' },
      ...(paged ? { skip: (pageNo - 1) * size, take: size } : {}),
    }),
    paged ? prisma.clinicAdmission.count({ where }) : Promise.resolve(null),
  ]);
  const sums = rows.length
    ? await prisma.clinicAdmissionPayment.groupBy({
      by: ['admissionId'],
      ...(paged ? { where: { admissionId: { in: rows.map((r) => r.id) } } } : {}),
      _sum: { amount: true },
    })
    : [];
  const paidById = new Map(sums.map((x) => [x.admissionId, Number(x._sum.amount || 0)]));
  const out = rows.map((a) => ({
    id: a.id,
    admissionNo: a.admissionNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt,
    paidSoFar: (Number(a.advancePayment) || 0) + (paidById.get(a.id) || 0),
    status: a.status,
  }));
  if (!paged) return out;
  return { rows: out, total, page: pageNo, pageSize: size, hasMore: pageNo * size < total };
}

// Admission Form print (Save & Print and Report > Reprint) — everything the
// form shows that isn't just the typed-in fields: who generated it, when it
// was really admitted, the room it's in now (= the room it was discharged
// from, since a room shift moves admission.bedId), every room shift, every
// payment (the advance first — it lives on the admission itself under its
// own Slip # — then each Receiving against Admission), and the discharge
// date (certificate, else the status change to Discharge).
async function getAdmissionFormPrintData(admissionNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
    include: { payments: { orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }] } },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });

  const [shifts, certificate, dischargeLog] = await Promise.all([
    prisma.clinicBedShiftHistory.findMany({ where: { admissionId: admission.id }, orderBy: [{ shiftedAt: 'asc' }, { id: 'asc' }] }),
    prisma.clinicDischargeCertificate.findUnique({ where: { admissionId: admission.id }, select: { dischargeDate: true } }),
    prisma.clinicAdmissionStatusLog.findFirst({ where: { admissionId: admission.id, toStatus: 'discharge' }, orderBy: { changedAt: 'desc' }, select: { changedAt: true } }),
  ]);

  const bedIds = [...new Set([admission.bedId, ...shifts.flatMap((h) => [h.fromBedId, h.toBedId])].filter(Boolean))];
  const beds = bedIds.length
    ? await prisma.clinicBed.findMany({ where: { id: { in: bedIds } }, include: { roomCategory: { select: { name: true } } } })
    : [];
  const bedById = new Map(beds.map((b) => [b.id, b]));
  const roomCategory = admission.roomCategoryId
    ? await prisma.clinicRoomCategory.findUnique({ where: { id: admission.roomCategoryId }, select: { name: true } })
    : null;
  const currentBed = bedById.get(admission.bedId);

  // The admission's own line comes first even when its advance is 0, under
  // its Slip #, as on the old software's form (owner, 2026-12-21).
  const payments = [{ date: admission.createdAt, amount: Number(admission.advancePayment) || 0, slipNo: admission.serialNo || '' }];
  admission.payments.forEach((p) => payments.push({ date: p.receivedAt || p.createdAt, amount: Number(p.amount) || 0, slipNo: p.serialNo }));

  return {
    admittedAt: admission.createdAt,
    admittedBy: admission.createdByName || null,
    roomCategoryName: currentBed?.roomCategory?.name || roomCategory?.name || null,
    roomName: currentBed?.name || null,
    roomHistory: shifts.map((h) => {
      const from = bedById.get(h.fromBedId);
      const to = bedById.get(h.toBedId);
      return {
        fromRoom: from?.name || null,
        fromCategory: from?.roomCategory?.name || null,
        toRoom: to?.name || null,
        toCategory: to?.roomCategory?.name || null,
        shiftedAt: h.shiftedAt,
        shiftedBy: h.shiftedBy || null,
      };
    }),
    payments,
    dischargeDate: certificate?.dischargeDate || dischargeLog?.changedAt || null,
    // Panel file, as the old form printed it: Referred By = the company's
    // name, Responsible Party = the employee's code (owner, 2026-12-21).
    ...(await admissionPanelParty(admission)),
  };
}

async function admissionPanelParty(admission) {
  if (String(admission.patientCategory || '').toLowerCase() !== 'panel') return {};
  const [company, employee] = await Promise.all([
    admission.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: Number(admission.panelCompanyId) }, select: { name: true } }) : null,
    admission.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: Number(admission.panelEmployeeId) }, select: { empCode: true } }) : null,
  ]);
  return { panelCompanyName: company?.name || null, panelEmployeeCode: employee?.empCode || null };
}

async function getAdmissionForReceiving(admissionNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    include: { payments: { orderBy: { id: 'desc' } } },
    orderBy: { id: 'desc' },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });
  return { ...admission, paidSoFar: admPaidSoFar(admission) };
}

// Mode of payment for money received against an admission (Receiving
// against Admission, Cash Pending) or a slip's balance (Receive Balance) —
// owner, 2026-11-20: Cash, Credit Card and JazzCash; Online added by the
// owner on 2026-12-23. Stored lower-case as the OPD slips are; blank = cash.
const RECEIVING_MODES = ['cash', 'cc', 'jazzcash', 'online'];
function receivingMode(paymentType) {
  const t = String(paymentType ?? '').trim().toLowerCase();
  if (!t) return 'cash';
  const m = t === 'credit card' || t === 'c card' ? 'cc' : t === 'jazz cash' ? 'jazzcash' : t === 'bank online' ? 'online' : t;
  if (!RECEIVING_MODES.includes(m)) throw Object.assign(new Error('Mode of payment must be Cash, Credit Card, JazzCash or Online'), { status: 400 });
  return m;
}

async function addAdmissionPayment(admissionId, { serialNo, amount, paymentType, receivedBy, confirmNotDuplicate, backDate, againstCashPending = false, actor = null }) {
  const back = resolveBackDate(backDate);
  const amt = Number(amount);
  if (!amt || amt <= 0) throw Object.assign(new Error('Amount must be more than 0'), { status: 400 });
  const mode = receivingMode(paymentType);
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  // Blank Slip # — the next number from the locked counter, taken in the
  // same save below (numbering.service.js).
  const no = serialNo?.trim() || '';
  if (no) await assertSerialNoAvailable(no, { admissionNo: admission.admissionNo, patientName: admission.patientName });

  // Same receipt typed with a different Slip #? Provisional Bill pairs an
  // Excel admission receipt with its re-entry only by Slip #, so a wrong
  // number counts the money twice. If this admission already has an Excel
  // receipt of the same amount that hasn't been re-entered yet, ask first
  // (a genuine second receipt of the same amount goes through on yes).
  if (!confirmNotDuplicate) {
    const admNoInt = Number(admission.admissionNo) || 0;
    const [pvRows, existing] = await Promise.all([
      admNoInt ? prisma.patientVisit.findMany({
        where: {
          admitNo: admNoInt,
          OR: [
            { department: { startsWith: 'adm', mode: 'insensitive' } },
            { subDepartment: { equals: 'Admission Deposit', mode: 'insensitive' } },
          ],
        },
        select: { serialNo: true, received: true, visitDate: true },
      }) : [],
      prisma.clinicAdmissionPayment.findMany({ where: { admissionId: admission.id }, select: { serialNo: true } }),
    ]);
    const taken = new Set(existing.map((p) => String(p.serialNo)));
    const twin = pvRows.find((pv) => pv.serialNo != null && String(pv.serialNo) !== no
      && !taken.has(String(pv.serialNo)) && Math.abs(Number(pv.received || 0) - amt) < 0.01);
    if (twin) {
      throw Object.assign(
        new Error(`The Patients List (Excel) already has a Rs. ${amt.toLocaleString()} receipt for admission ${admission.admissionNo} under Slip # ${twin.serialNo}. If this is the same receipt, enter Slip # ${twin.serialNo} — otherwise it will be counted twice.`),
        { status: 409, code: 'POSSIBLE_DUPLICATE_RECEIPT', twinSerialNo: String(twin.serialNo) },
      );
    }
  }
  const payment = await numbering.withNumbers([{ kind: 'slip', typed: no }], {
    actor, usedFor: `Admission ${admission.admissionNo} receipt${againstCashPending ? ' (Cash Pending)' : ''} — ${admission.patientName || ''}`,
  }, (nums, tx) => tx.clinicAdmissionPayment.create({
    data: {
      serialNo: nums.slip,
      admissionId: Number(admissionId),
      amount: amt,
      paymentType: mode,
      // Every report counts a receipt on receivedAt; createdAt stays the real
      // moment it was entered.
      ...(back ? { receivedAt: back } : {}),
      // Received on Cash Pending Transaction (pendingTx.service.js).
      ...(againstCashPending ? { againstCashPending: true } : {}),
      // Who took the money — Cashier Handover (migration 091).
      createdByUserId: actor?.userId || null,
      createdByName: actor?.name || null,
    },
  }));
  return { payment, receivedBy, admission };
}

async function getAdmissionPaymentForPrint(id) {
  const payment = await prisma.clinicAdmissionPayment.findUnique({
    where: { id: Number(id) },
    include: { admission: true },
  });
  if (!payment) throw Object.assign(new Error('Payment not found'), { status: 404 });
  const isDuplicate = (payment.printCount || 0) > 0;
  await prisma.clinicAdmissionPayment.update({ where: { id: Number(id) }, data: { printCount: { increment: 1 } } });
  return { payment, isDuplicate };
}

// ─── Transactions > Discount & Refund Against Admission ──────────────────────
async function getAdmissionForDiscountRefund(admissionNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });

  const [detail, history, certificate] = await Promise.all([
    getProvisionalBillDetail(admission.id),
    prisma.clinicAdmissionDiscountRefund.findMany({
      where: { admissionId: admission.id },
      orderBy: { id: 'desc' },
    }),
    prisma.clinicDischargeCertificate.findUnique({ where: { admissionId: admission.id }, select: { dischargeDate: true } }),
  ]);

  return {
    admission,
    billAmount: detail.balanceInfo.billAmount,
    receivedAmount: detail.balanceInfo.amountReceived,
    history,
    // For the printed Payment Refund Slip: every advance/receipt slip on this
    // admission, and the discharge date (from the Discharge Certificate).
    paymentHistory: detail.patientInfo?.paymentHistory || [],
    dischargeDate: certificate?.dischargeDate || null,
  };
}

// Panel > Billing — a company/employee-billable snapshot of an already-panel
// admission's Provisional Bill. Read-only for now (grid rows are always
// recomputed live from the actual Provisional Bill data — Ward History,
// bill-head items, Diagnostic tab, Pharmacy tab — nothing here is a stored
// copy yet; editing dates/rates and custom items comes later).
// Panels > Billing > Discharge Certificate (owner, 2026-10-29): a dummy,
// print-only certificate in the panel format — its own details, saved for
// reprint, nothing to do with the real Discharge Certificate. `defaults`
// fills a first print from the file; `saved` is what was printed last.
async function getPanelDummyDischargeCert(admissionNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo || '').trim() },
    orderBy: { id: 'desc' },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });
  if (admission.patientCategory !== 'panel') throw Object.assign(new Error('This admission is not in the Panel category'), { status: 400 });

  const [saved, roomCategory, bed, consultant, realCert] = await Promise.all([
    prisma.clinicPanelDummyDischargeCert.findUnique({ where: { admissionId: admission.id } }),
    admission.roomCategoryId ? prisma.clinicRoomCategory.findUnique({ where: { id: admission.roomCategoryId }, select: { name: true } }) : null,
    admission.bedId ? prisma.clinicBed.findUnique({ where: { id: admission.bedId }, select: { name: true } }) : null,
    admission.consultantId ? prisma.clinicDoctor.findUnique({ where: { id: admission.consultantId }, select: { name: true } }) : null,
    prisma.clinicDischargeCertificate.findUnique({ where: { admissionId: admission.id }, select: { dischargeDate: true, diagnosis: true } }),
  ]);
  const ymdPkt = (d) => (d ? new Date(new Date(d).getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10) : '');
  const defaults = {
    status: admission.status,
    patientName: fullPatientName(admission.patientTitle, admission.patientName),
    relationType: admission.relationType || '',
    relationName: admission.relationName || '',
    ageYears: admission.ageYears || 0,
    ageMonths: admission.ageMonths || 0,
    ageDays: admission.ageDays || 0,
    gender: admission.gender || 'male',
    room: roomCategory?.name || '',
    bed: bed?.name || '',
    consultant: consultant?.name || '',
    admitDate: ymdPkt(admission.createdAt),
    dischargeDate: ymdPkt(realCert?.dischargeDate || new Date()),
    diagnosis: realCert?.diagnosis || '',
    followUp: '',
    medicalOfficer: '',
  };
  return {
    admissionNo: admission.admissionNo,
    defaults,
    saved: saved ? { ...saved.data, savedAt: saved.updatedAt, savedBy: saved.updatedByName || saved.createdByName } : null,
  };
}

const PANEL_DUMMY_DC_FIELDS = ['status', 'patientName', 'relationType', 'relationName', 'ageYears', 'ageMonths', 'ageDays', 'gender', 'room', 'bed', 'consultant', 'admitDate', 'dischargeDate', 'diagnosis', 'followUp', 'medicalOfficer'];

async function savePanelDummyDischargeCert(admissionNo, payload = {}, { userName } = {}) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo || '').trim() },
    orderBy: { id: 'desc' },
    select: { id: true, admissionNo: true, patientCategory: true },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });
  if (admission.patientCategory !== 'panel') throw Object.assign(new Error('This admission is not in the Panel category'), { status: 400 });
  const data = {};
  PANEL_DUMMY_DC_FIELDS.forEach((k) => { if (payload[k] !== undefined) data[k] = typeof payload[k] === 'string' ? payload[k].trim() : payload[k]; });
  if (!data.patientName) throw Object.assign(new Error('Patient Name is required'), { status: 400 });
  const who = userName ? String(userName).trim() || null : null;
  const row = await prisma.clinicPanelDummyDischargeCert.upsert({
    where: { admissionId: admission.id },
    update: { data, updatedByName: who },
    create: { admissionId: admission.id, admissionNo: admission.admissionNo, data, createdByName: who, updatedByName: who },
  });
  return { ...row.data, savedAt: row.updatedAt, savedBy: row.updatedByName || row.createdByName };
}

// Panel Billing's Reports / Reprint (owner, 2026-10-29): any panel file,
// whatever its status — Admit too. A file not yet open for Billing (no
// certificate, not discharged) is built just for the report and its Billing
// rows are removed again, so the real Billing still starts fresh from the
// final Provisional Bill when the file gets there.
async function getPanelAdmissionBillingForReport(admissionNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
    select: { id: true, status: true, dischargeCertificate: { select: { id: true } } },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });
  const billable = admission.dischargeCertificate || ['discharge', 'closed'].includes(admission.status);
  const hadBilling = await prisma.clinicPanelBillingHeader.findUnique({ where: { admissionId: admission.id }, select: { admissionId: true } });
  const data = await getPanelAdmissionBilling(admissionNo, { report: true });
  if (!billable && !hadBilling) {
    await prisma.$transaction([
      prisma.clinicPanelBillingItem.deleteMany({ where: { admissionId: admission.id } }),
      prisma.clinicPanelBillingHeader.deleteMany({ where: { admissionId: admission.id } }),
    ]);
  }
  return data;
}

async function getPanelAdmissionBilling(admissionNo, { report = false } = {}) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });
  if (admission.patientCategory !== 'panel') {
    throw Object.assign(new Error('This admission is not in the Panel category'), { status: 400 });
  }

  const dischargeCertificate = await prisma.clinicDischargeCertificate.findUnique({ where: { admissionId: admission.id } });
  // Same gate as the search modal (see searchPanelAdmissions) — enforced here
  // too so typing an Admission # in directly can't skip it: a saved
  // Discharge Certificate, or (panel files) status Discharge.
  // A file discharged from Admission Status Change (no certificate) stays
  // viewable after it's closed too (owner, 2026-10-29) — it used to vanish
  // from Billing and its Reports the moment it went to Closed.
  if (!report && !dischargeCertificate && !['discharge', 'closed'].includes(admission.status)) {
    throw Object.assign(new Error('This admission has no Discharge Certificate yet and the file is not discharged — Billing shows only after that'), { status: 400 });
  }
  // Discharged via Admission Status Change (no certificate) → take the
  // discharge date from that status change.
  let statusDischargeDate = null;
  if (!dischargeCertificate) {
    const log = await prisma.clinicAdmissionStatusLog.findFirst({
      where: { admissionId: admission.id, toStatus: 'discharge' },
      orderBy: { changedAt: 'desc' },
      select: { changedAt: true },
    });
    statusDischargeDate = log?.changedAt || null;
  }

  // Panel Billing takes NOTHING from the Provisional Bill (owner,
  // 2026-10-30) — no heads, no Medicine / Lab / Radiology / Ultrasound lines;
  // every row starts at 0 and is filled here by hand (the Provisional Bill
  // still feeds Distribution). Only the consultant's name is read, from the
  // admission itself. `detail` keeps the shape the code below expects.
  const [consultantDoc, billHeads, panelHeadOrders, panelCompany, panelEmployee] = await Promise.all([
    admission.consultantId ? prisma.clinicDoctor.findUnique({ where: { id: admission.consultantId }, select: { id: true, name: true } }) : null,
    prisma.clinicBillHead.findMany({ where: { status: 'active' }, orderBy: { id: 'asc' } }),
    prisma.clinicPanelBillHead.findMany({ where: { panelSortOrder: { not: null } }, select: { description: true, panelSortOrder: true } }),
    admission.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: admission.panelCompanyId } }) : null,
    admission.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: admission.panelEmployeeId } }) : null,
  ]);

  const detail = { billItems: [], pharmacyRows: [], diagnosticRows: [], consultant: consultantDoc };

  // Panel Billing's fixed row sequence — renumbered to plain 1, 2, 3, ...
  // (see migration 030; was the legacy system's raw Sno x10 scheme, which
  // read as an odd 10/20/30 gap to staff). Keyed by description so it
  // applies uniformly to ClinicBillHead rows, ClinicPanelBillHead rows and
  // the two synthetic diagnostic rows below alike; applied at read time (not
  // baked into the snapshot's own sortOrder) so it takes effect for every
  // already-seeded admission too, not just newly-opened ones. Radiology /
  // Ultra Sound, Echo & Color Doppler have no head row of their own to store
  // a number on — slotted in right after Laboratory (18).
  const sortOrderByDesc = { Radiology: 19, 'Ultra Sound, Echo & Color Doppler': 19 };
  billHeads.forEach((h) => { if (h.panelSortOrder != null) sortOrderByDesc[h.description] = h.panelSortOrder; });
  panelHeadOrders.forEach((h) => { sortOrderByDesc[h.description] = h.panelSortOrder; });

  // Provisional Bill items grouped by bill head (Medicine/Laboratory come from
  // their own dedicated tabs — see below — never from headId-tagged items).
  const itemsByHeadId = {};
  detail.billItems.forEach((item) => {
    if (!item.billHeadId) return;
    (itemsByHeadId[item.billHeadId] ||= []).push(item);
  });

  const pharmacyAmount = detail.pharmacyRows.reduce((s, r) => s + Number(r.amount || 0), 0);

  // Laboratory / Radiology / Ultra Sound, Echo & Color Doppler used to all
  // fold into one combined "Laboratory" row — now each gets its own row,
  // amount, and (via `description` matching the department name) its own
  // filtered Diagnostic Bill popup.
  const diagByDept = { Laboratory: [], Radiology: [], 'Ultra Sound, Echo & Color Doppler': [] };
  detail.diagnosticRows.forEach((r) => { (diagByDept[r.department] ||= []).push(r); });
  const diagAmount = (dept) => diagByDept[dept].reduce((s, r) => s + Number(r.amount || 0), 0);

  // "Room Charges" is its own ClinicBillHead — the manually added Provisional
  // Bill items under it make up this screen's Room Charges row.
  const roomHead = billHeads.find((h) => h.description === 'Room Charges');
  const roomHeadItems = roomHead ? (itemsByHeadId[roomHead.id] || []) : [];
  const roomHeadAmount = roomHeadItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const roomHeadQty = roomHeadItems.reduce((s, i) => s + Number(i.qty || 0), 0);
  // Room Charges = the manually added Room Charges lines only — Ward History
  // days no longer bill (see getProvisionalBillDetail).
  const roomAmount = roomHeadAmount;
  const roomQty = roomHeadQty;

  const computedRows = [
    {
      billHeadId: roomHead?.id ?? null, code: roomHead?.headCode ?? null, description: 'Room Charges', kind: 'ward',
      qty: roomQty, rate: roomQty ? roomAmount / roomQty : 0, amount: roomAmount, remarks: null,
    },
    ...billHeads.filter((h) => h.description !== 'Room Charges').map((h) => {
      if (h.description === 'Medicine') {
        return { billHeadId: h.id, code: h.headCode, description: h.description, kind: 'pharmacy', qty: detail.pharmacyRows.length, rate: 0, amount: pharmacyAmount, remarks: null };
      }
      if (h.description === 'Laboratory') {
        return { billHeadId: h.id, code: h.headCode, description: h.description, kind: 'diagnostic', qty: diagByDept.Laboratory.length, rate: 0, amount: diagAmount('Laboratory'), remarks: null };
      }
      // Same treatment as Laboratory above — the legacy "Ultrasound" head
      // (Sno 24) now IS the "Ultra Sound, Echo & Color Doppler" diagnostic
      // row (used to be a separate synthetic row below with a different
      // description, so clicking "Ultrasound" did nothing; merged into one
      // clickable, diagnostic-sourced row so it opens the same detail-popup
      // Laboratory/Radiology already do, matching department = the real
      // diagnostic department name — see rowDoubleClick's DIAG_DEPT_ALIASES).
      if (h.description.toLowerCase() === 'ultrasound') {
        return { billHeadId: h.id, code: h.headCode, description: h.description, kind: 'diagnostic', qty: diagByDept['Ultra Sound, Echo & Color Doppler'].length, rate: 0, amount: diagAmount('Ultra Sound, Echo & Color Doppler'), remarks: null };
      }
      const items = itemsByHeadId[h.id] || [];
      const amount = items.reduce((s, i) => s + Number(i.amount || 0), 0);
      const qty = items.reduce((s, i) => s + Number(i.qty || 0), 0);
      return {
        billHeadId: h.id, code: h.headCode, description: h.description, kind: 'item',
        qty, rate: qty ? amount / qty : 0, amount, remarks: items.length === 1 ? (items[0].remarks || null) : null,
      };
    }),
    // Radiology has no ClinicBillHead of its own at all — purely
    // diagnostic-sourced, synthetic row (Ultra Sound's equivalent synthetic
    // row was removed — see the 'Ultrasound' special case above, which now
    // covers the same data under the legacy "Ultrasound" head instead).
    {
      billHeadId: null, code: null, description: 'Radiology', kind: 'diagnostic',
      qty: diagByDept.Radiology.length, rate: 0, amount: diagAmount('Radiology'), remarks: null,
    },
  ].filter(((seen) => (r) => { if (seen.has(r.description)) return false; seen.add(r.description); return true; })(new Set()));

  // Billing header — its own editable Admit Date/Discharge Date/Patient Name/
  // Consultant/Diagnosis/Sno, seeded once from the real admission/
  // certificate, same snapshot principle as the rows.
  const livePatientName = fullPatientName(admission.patientTitle, admission.patientName);
  let header = await prisma.clinicPanelBillingHeader.findUnique({ where: { admissionId: admission.id } });
  if (!header) {
    header = await prisma.clinicPanelBillingHeader.create({
      data: {
        admissionId: admission.id,
        admitDate: admission.createdAt,
        dischargeDate: dischargeCertificate?.dischargeDate || statusDischargeDate || null,
        patientName: livePatientName || null,
        consultantName: detail.consultant?.name || null,
        diagnosis: dischargeCertificate?.diagnosis || null,
      },
    });
  } else {
    // Backfill for headers created before Patient Name/Consultant/Diagnosis
    // existed on this table — a still-null field here means "never seeded",
    // never "user cleared it" (clearing wasn't even possible before these
    // fields existed), so it's always safe to fill in the original value.
    const backfill = {};
    if (header.patientName == null && livePatientName) backfill.patientName = livePatientName;
    if (header.consultantName == null && detail.consultant?.name) backfill.consultantName = detail.consultant.name;
    if (header.diagnosis == null && dischargeCertificate?.diagnosis) backfill.diagnosis = dischargeCertificate.diagnosis;
    // A certificate saved later fills in the discharge date if it was missing.
    if (header.dischargeDate == null && dischargeCertificate?.dischargeDate) backfill.dischargeDate = dischargeCertificate.dischargeDate;
    if (Object.keys(backfill).length) {
      header = await prisma.clinicPanelBillingHeader.update({ where: { admissionId: admission.id }, data: backfill });
    }
  }

  // Billing keeps its own independently-editable snapshot (Rate/Qty/Date/
  // Remarks), separate from the live Provisional Bill it was seeded from —
  // see ClinicPanelBillingItem. Seed it once, the very first time Billing is
  // opened for this admission; every load after that returns the snapshot
  // (with whatever edits were saved), never the freshly-recomputed numbers.
  // A head that actually had something in the Provisional Bill gets seeded
  // even if it's not in the canonical list below; a canonical-list head (see
  // migration 011 / sortOrderByDesc above) always gets seeded too, blank or
  // not, same as ClinicPanelBillHead simple heads already do — the legacy
  // 37-row template shows every row every time, ready to fill in. Every
  // row's Date starts out at the header's Admit Date (must stay within
  // Admit/Discharge — see updatePanelBillingItem).
  const canonicalHeadDescs = new Set(billHeads.filter((h) => h.panelSortOrder != null).map((h) => h.description));
  // Radiology too (it has no bill head of its own) — Medicine / Lab /
  // Radiology / Ultrasound items are now added from their own row's detail
  // popup, so all four rows must always be there to double-click.
  canonicalHeadDescs.add('Radiology');
  const usedRows = computedRows.filter((r) => Number(r.qty) > 0 || Number(r.amount) !== 0 || canonicalHeadDescs.has(r.description));

  let snapshotRows = await prisma.clinicPanelBillingItem.findMany({
    where: { admissionId: admission.id },
    orderBy: { sortOrder: 'asc' },
  });
  if (snapshotRows.length === 0) {
    await prisma.clinicPanelBillingItem.createMany({
      data: usedRows.map((r, i) => ({
        admissionId: admission.id,
        billHeadId: r.billHeadId,
        code: r.code,
        description: r.description,
        kind: r.kind,
        qty: r.qty,
        rate: r.rate,
        amount: r.amount,
        remarks: r.remarks,
        date: header.admitDate,
        sortOrder: i,
      })),
    });
    snapshotRows = await prisma.clinicPanelBillingItem.findMany({
      where: { admissionId: admission.id },
      orderBy: { sortOrder: 'asc' },
    });
  }

  // Two more sources sync in missing rows on EVERY load (not just first-seed)
  // — matched by description so an already-present row is never touched or
  // duplicated:
  //  1. Any live Provisional Bill head that's now "used" but wasn't yet at
  //     first-seed time (e.g. a Radiology/Ultrasound test added afterwards —
  //     see the Laboratory/Radiology/Ultrasound split above), or a head that
  //     simply didn't exist as its own row before this split existed.
  //  2. Simple Panel Bill Heads (Panels > Parameter > Bill Head) — no need to
  //     hunt them down via manual-add, they're just always there (blank
  //     until filled in). Package heads stay manual-add only.
  const simplePanelHeads = await prisma.clinicPanelBillHead.findMany({ where: { status: 'active', kind: 'simple' } });
  const existingDescriptions = new Set(snapshotRows.map((r) => r.description));
  const missingUsedRows = usedRows.filter((r) => !existingDescriptions.has(r.description));
  const missingPanelHeads = simplePanelHeads
    .filter((h) => !existingDescriptions.has(h.description) && !missingUsedRows.some((r) => r.description === h.description))
    .map((h) => ({ billHeadId: null, code: h.headCode, description: h.description, kind: 'item', qty: 0, rate: 0, amount: 0, remarks: null }));
  const toSync = [...missingUsedRows, ...missingPanelHeads];
  if (toSync.length) {
    const maxSort = snapshotRows.reduce((m, r) => Math.max(m, r.sortOrder), -1);
    await prisma.clinicPanelBillingItem.createMany({
      data: toSync.map((r, i) => ({
        admissionId: admission.id,
        billHeadId: r.billHeadId,
        code: r.code,
        description: r.description,
        kind: r.kind,
        qty: r.qty,
        rate: r.rate,
        amount: r.amount,
        remarks: r.remarks,
        date: header.admitDate,
        sortOrder: maxSort + 1 + i,
      })),
    });
    snapshotRows = await prisma.clinicPanelBillingItem.findMany({
      where: { admissionId: admission.id },
      orderBy: { sortOrder: 'asc' },
    });
  }

  // One-time correction for snapshots seeded before the Laboratory/Radiology/
  // Ultrasound split existed: back then "Laboratory" carried the combined
  // total of all three, so once Radiology/Ultrasound exist as their own rows
  // (just now or from an earlier load), that old combined amount would
  // double-count them from here on. Fix it down to the lab-only figure, but
  // ONLY when the existing amount exactly matches the old combined total —
  // i.e. it was genuinely never split, not something the user separately
  // edited since.
  const hasSeparateRadUs = snapshotRows.some((r) => (r.description === 'Radiology' || r.description === 'Ultra Sound, Echo & Color Doppler') && r.kind === 'diagnostic');
  if (hasSeparateRadUs) {
    const labRow = snapshotRows.find((r) => r.description === 'Laboratory' && r.kind === 'diagnostic');
    if (labRow) {
      const oldCombinedTotal = diagAmount('Laboratory') + diagAmount('Radiology') + diagAmount('Ultra Sound, Echo & Color Doppler');
      if (Math.abs(labRow.amount - oldCombinedTotal) < 0.01 && oldCombinedTotal !== diagAmount('Laboratory')) {
        await prisma.clinicPanelBillingItem.update({
          where: { id: labRow.id },
          data: { qty: diagByDept.Laboratory.length, rate: 0, amount: diagAmount('Laboratory') },
        });
        snapshotRows = await prisma.clinicPanelBillingItem.findMany({
          where: { admissionId: admission.id },
          orderBy: { sortOrder: 'asc' },
        });
      }
    }
  }

  // Manual Medicine/Laboratory/Radiology/Ultrasound adds (groupInto set) —
  // own row in the DB (own Date/Qty/Rate), but rolled into their head row's
  // displayed Amount here instead of appearing as a separate grid line; they
  // surface instead in that head's detail popup (pharmacyRows/diagnosticRows
  // below), itemized alongside the live Provisional Bill entries.
  const groupedRows = snapshotRows.filter((r) => r.groupInto);
  const ungroupedRows = snapshotRows.filter((r) => !r.groupInto);
  const groupedByHead = {};
  groupedRows.forEach((r) => { (groupedByHead[r.groupInto] ||= []).push(r); });

  const rows = ungroupedRows.map((r) => {
    const kind = r.description.toLowerCase() === 'ultrasound' && r.kind !== 'diagnostic' ? 'diagnostic' : r.kind;
    const extra = groupedByHead[r.description];
    if (!extra) return { id: r.id, billHeadId: r.billHeadId, code: r.code, description: r.description, kind, qty: r.qty, rate: r.rate, amount: r.amount, remarks: r.remarks, date: r.date };
    const extraQty = extra.reduce((s, x) => s + x.qty, 0);
    const extraAmount = extra.reduce((s, x) => s + x.amount, 0);
    const qty = r.qty + extraQty;
    const amount = r.amount + extraAmount;
    return { id: r.id, billHeadId: r.billHeadId, code: r.code, description: r.description, kind, qty, rate: qty ? amount / qty : 0, amount, remarks: r.remarks, date: r.date };
  });
  // A groupInto head with no matching row yet (this admission never had one
  // from the live Provisional Bill) — show it anyway, built purely from the
  // manual adds.
  Object.entries(groupedByHead).forEach(([head, extra]) => {
    if (rows.some((r) => r.description === head)) return;
    const qty = extra.reduce((s, x) => s + x.qty, 0);
    const amount = extra.reduce((s, x) => s + x.amount, 0);
    rows.push({ id: extra[0].id, billHeadId: null, code: null, description: head, kind: MERGE_HEAD_KIND[head] || 'item', qty, rate: qty ? amount / qty : 0, amount, remarks: null, date: extra[0].date });
  });

  // Display order always follows the legacy Sno sequence, not insertion/
  // snapshot order — anything outside that canonical list (NG Tube, Surgery,
  // other custom heads) keeps its existing relative order, pushed after it.
  rows.sort((a, b) => {
    const oa = sortOrderByDesc[a.description] ?? Infinity;
    const ob = sortOrderByDesc[b.description] ?? Infinity;
    return oa !== ob ? oa - ob : 0;
  });

  // Deduplicate rows with identical description
  const seenRowDesc = new Set();
  for (let i = rows.length - 1; i >= 0; i--) {
    const desc = rows[i].description;
    if (seenRowDesc.has(desc)) {
      const kept = rows.find((r) => r.description === desc);
      if (kept && Number(rows[i].amount) > Number(kept.amount)) {
        kept.amount = rows[i].amount; kept.qty = rows[i].qty; kept.rate = rows[i].rate;
      }
      rows.splice(i, 1);
    } else {
      seenRowDesc.add(desc);
    }
  }

  const billingAmount = rows.reduce((s, r) => s + Number(r.amount || 0), 0);

  // Excluded rows (see excludeLiveDetailItem) are pure zero-amount deletion
  // markers — already removed the live entry from totals via `overriddenLiveIds`
  // below, so they should never surface here as a ghost zero-amount line.
  const manualPharmacyRows = groupedByHead.Medicine?.filter((r) => !r.excluded).map((r) => ({
    id: `manual-${r.id}`, source: 'manual', storeName: null, date: r.date, medicine: r.description, dosage: r.dosage, qty: r.qty, rate: r.rate, amount: r.amount,
  })) || [];
  const manualDiagnosticRows = ['Laboratory', 'Radiology', 'Ultra Sound, Echo & Color Doppler']
    .flatMap((dept) => (groupedByHead[dept] || []).filter((r) => !r.excluded).map((r) => ({
      id: `manual-${r.id}`, date: r.date, conCode: null, department: dept, particulars: r.description, qty: r.qty, rate: r.rate, amount: r.amount,
    })));

  // A live entry that's been edited (see overrideLiveDetailItem) is replaced
  // by its override above — drop it here so it doesn't also still show as
  // the original, unedited live row.
  const overriddenLiveIds = new Set(groupedRows.filter((r) => r.overridesLiveId).map((r) => r.overridesLiveId));
  const liveRawPharmacyRows = detail.pharmacyRows.filter((r) => !overriddenLiveIds.has(r.id));
  const liveRawDiagnosticRows = detail.diagnosticRows.filter((r) => !overriddenLiveIds.has(r.id));

  const admitDate = header.admitDate;
  const dischargeDate = header.dischargeDate;
  // Billing Days count calendar dates (PKT), not hours: 19→19 and 19→20 are
  // 1 day, 19→21 is 2 — minimum 1.
  const pktDay = (d) => Math.floor((new Date(d).getTime() + 5 * 3600000) / 86400000);
  const days = Math.max(1, pktDay(dischargeDate || new Date()) - pktDay(admitDate));

  return {
    admission: {
      id: admission.id,
      admissionNo: admission.admissionNo,
      serialNo: formatBillingSno(header.snoSeq, admitDate) || admission.serialNo,
      snoSeq: header.snoSeq,
      patientName: header.patientName || livePatientName,
      status: admission.status,
      admitDate,
      dischargeDate,
      consultantName: header.consultantName,
      diagnosis: header.diagnosis,
      days,
      entitledFor: header.entitledFor,
      billDate: header.billDate,
      // Billing Covering Page shows it beside Patients Name.
      relationType: admission.relationType || null,
      relationName: admission.relationName || null,
    },
    company: panelCompany ? { id: panelCompany.id, code: panelCompany.code, name: panelCompany.name } : null,
    employee: panelEmployee ? { id: panelEmployee.id, empCode: panelEmployee.empCode, name: panelEmployee.name } : null,
    rows,
    pharmacyRows: [...liveRawPharmacyRows, ...manualPharmacyRows],
    diagnosticRows: [...liveRawDiagnosticRows, ...manualDiagnosticRows],
    billingAmount,
  };
}

// Billing's own Sno format — user types just a 2-digit sequence, Month/Year
// always come live from the current Admit Date (so editing Admit Date later
// keeps the Sno in sync instead of going stale).
function formatBillingSno(seq, admitDate) {
  if (!seq) return null;
  const d = admitDate ? new Date(admitDate) : new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${seq}-${mm}-${yy}`;
}

// Once the real Admission File is closed (finalizeDischarge — triggered from
// the Billing screen's own "Save" → "Yes, Close File") this Billing snapshot
// goes read-only for good. The frontend already disables every control once
// admission.status === 'closed', but every write path below re-checks this
// too so a closed file can't be reopened via a direct API call either —
// "wapsi open nahi hogi" has to hold even outside the UI.
async function assertBillingNotClosed(admissionId) {
  const admission = await prisma.clinicAdmission.findUnique({
    where: { id: Number(admissionId) }, select: { status: true },
  });
  if (admission?.status === 'closed') {
    throw Object.assign(new Error('This file is closed — Billing is now read-only'), { status: 400 });
  }
}

// Every row's Date must stay within its admission's Billing header
// Admit/Discharge Date range — shared by updatePanelBillingItem and every
// add-item path below.
// admitDate/dischargeDate are full datetimes (e.g. 2026-11-18 10:57:00), but
// the date input only ever supplies a bare date (midnight) — comparing full
// timestamps wrongly rejected the SAME calendar day as the admit date
// (00:00 < 10:57). Compare calendar days only. One rule for the single add,
// the bulk add (Pharmacy / Diagnostic "Copy to Date", "Add Selected") and
// the header's Discharge vs Admit (owner, 2026-12-07).
const panelBillDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
// 'before' (earlier day than Admit), 'after' (later day than Discharge) or null.
function dateOutsidePanelHeader(header, date) {
  if (!header || !date) return null;
  const day = panelBillDay(date);
  if (header.admitDate && day < panelBillDay(header.admitDate)) return 'before';
  if (header.dischargeDate && day > panelBillDay(header.dischargeDate)) return 'after';
  return null;
}
const PANEL_DATE_MSG = { before: 'Date cannot be before the Admit Date', after: 'Date cannot be after the Discharge Date' };

async function assertDateWithinHeader(admissionId, date) {
  const header = await prisma.clinicPanelBillingHeader.findUnique({ where: { admissionId: Number(admissionId) } });
  if (!header) return; // seeded on first Billing load — always present by the time items exist
  const out = dateOutsidePanelHeader(header, date);
  if (out) throw Object.assign(new Error(PANEL_DATE_MSG[out]), { status: 400 });
}

// Panels > Billing — inline Rate/Qty/Date/Remarks edit on a snapshot row (see
// getPanelAdmissionBilling). Amount is always re-derived server-side, never
// trusted from the client.
async function updatePanelBillingItem(itemId, { qty, rate, date, remarks, dosage }) {
  const item = await prisma.clinicPanelBillingItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await assertBillingNotClosed(item.admissionId);

  const q = qty != null ? Number(qty) : item.qty;
  const r = rate != null ? Number(rate) : item.rate;
  if (!Number.isFinite(q) || q < 0) throw Object.assign(new Error('Qty must be a valid number'), { status: 400 });
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });

  let newDate = item.date;
  if (date !== undefined) {
    newDate = date ? new Date(date) : null;
    if (date && Number.isNaN(newDate.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
    if (newDate) await assertDateWithinHeader(item.admissionId, newDate);
  }

  return prisma.clinicPanelBillingItem.update({
    where: { id: Number(itemId) },
    data: {
      qty: q, rate: r, amount: q * r,
      ...(date !== undefined ? { date: newDate } : {}),
      ...(remarks !== undefined ? { remarks: remarks?.trim() || null } : {}),
      ...(dosage !== undefined ? { dosage: dosage?.trim() || null } : {}),
    },
  });
}

// Panels > Billing header — editable Admit Date/Discharge Date (see
// ClinicPanelBillingHeader). Doesn't touch the real Admission/Discharge
// Certificate — a Billing-only override, same as everything else here.
async function updatePanelBillingHeader(admissionId, { admitDate, dischargeDate, patientName, consultantName, diagnosis, snoSeq, entitledFor, billDate }) {
  await assertBillingNotClosed(admissionId);
  const header = await prisma.clinicPanelBillingHeader.findUnique({ where: { admissionId: Number(admissionId) } });
  if (!header) throw Object.assign(new Error('Billing header not found — open Billing first'), { status: 404 });

  const newAdmit = admitDate !== undefined ? (admitDate ? new Date(admitDate) : null) : header.admitDate;
  const newDischarge = dischargeDate !== undefined ? (dischargeDate ? new Date(dischargeDate) : null) : header.dischargeDate;
  if (admitDate && Number.isNaN(newAdmit?.getTime())) throw Object.assign(new Error('Admit Date is not valid'), { status: 400 });
  if (dischargeDate && Number.isNaN(newDischarge?.getTime())) throw Object.assign(new Error('Discharge Date is not valid'), { status: 400 });
  // Calendar days — a same-day discharge of a patient admitted at 10:57 is fine.
  if (newAdmit && newDischarge && panelBillDay(newDischarge) < panelBillDay(newAdmit)) {
    throw Object.assign(new Error('Discharge Date cannot be before the Admit Date'), { status: 400 });
  }

  if (snoSeq !== undefined && snoSeq && !/^\d{2}$/.test(snoSeq)) {
    throw Object.assign(new Error('Sno must be a 2-digit number (e.g. 01)'), { status: 400 });
  }

  return prisma.clinicPanelBillingHeader.update({
    where: { admissionId: Number(admissionId) },
    data: {
      admitDate: newAdmit,
      dischargeDate: newDischarge,
      ...(patientName !== undefined ? { patientName: patientName?.trim() || null } : {}),
      ...(consultantName !== undefined ? { consultantName: consultantName?.trim() || null } : {}),
      ...(diagnosis !== undefined ? { diagnosis: diagnosis?.trim() || null } : {}),
      ...(snoSeq !== undefined ? { snoSeq: snoSeq || null } : {}),
      ...(entitledFor !== undefined ? { entitledFor: entitledFor?.trim() || null } : {}),
      ...(billDate !== undefined ? { billDate: billDate?.trim() || null } : {}),
    },
  });
}

// Manually add a Medicine/Laboratory/Ultrasound/Radiology line straight onto
// this admission's Billing snapshot — a real, separate row (own description,
// own custom Rate), never merged into the auto-seeded Medicine/Laboratory
// totals above and never touching the actual Provisional Bill. Only rows
// added this way (kind 'custom') can be deleted again — the auto-seeded ones
// stay a faithful, un-deletable copy of what really happened during the stay.
// Which head a manual add of each type folds into, instead of showing as its
// own new line — matches the Laboratory/Radiology/Ultrasound split above.
const MERGE_HEAD_KIND = {
  Medicine: 'pharmacy',
  Laboratory: 'diagnostic',
  Radiology: 'diagnostic',
  'Ultra Sound, Echo & Color Doppler': 'diagnostic',
};

async function addPanelBillingItem(admissionId, { description, qty, rate, date, remarks, mergeInto, dosage }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  if (admission.status === 'closed') throw Object.assign(new Error('This file is closed — Billing is now read-only'), { status: 400 });
  if (!description?.trim()) throw Object.assign(new Error('Description is required'), { status: 400 });
  const q = Number(qty);
  const r = Number(rate);
  if (!Number.isFinite(q) || q <= 0) throw Object.assign(new Error('Qty must be a valid number'), { status: 400 });
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });

  const header = await prisma.clinicPanelBillingHeader.findUnique({ where: { admissionId: Number(admissionId) } });
  const itemDate = date ? new Date(date) : header?.admitDate || null;
  if (date && Number.isNaN(itemDate.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
  if (itemDate) await assertDateWithinHeader(admissionId, itemDate);

  // Medicine/Laboratory/Radiology/Ultrasound manual adds stay their own row
  // (own Date/Qty/Rate, itemized in that head's detail popup — see
  // getPanelAdmissionBilling's grouping pass) but tagged groupInto so the
  // main grid rolls their amount into that head's single line instead of
  // showing a separate one.
  const isGrouped = mergeInto && MERGE_HEAD_KIND[mergeInto];

  const agg = await prisma.clinicPanelBillingItem.aggregate({
    where: { admissionId: Number(admissionId) },
    _max: { sortOrder: true },
  });

  return prisma.clinicPanelBillingItem.create({
    data: {
      admissionId: Number(admissionId),
      description: description.trim(),
      kind: isGrouped ? MERGE_HEAD_KIND[mergeInto] : 'custom',
      groupInto: isGrouped ? mergeInto : null,
      qty: q,
      rate: r,
      amount: q * r,
      date: itemDate,
      remarks: remarks?.trim() || null,
      dosage: dosage?.trim() || null,
      sortOrder: (agg._max.sortOrder ?? -1) + 1,
    },
  });
}

// Editing a *live* Provisional Bill entry (from the Pharmacy/Diagnostic
// detail popup) — the real Provisional Bill is never touched. Instead this
// creates a Billing-only override row (own Date/Qty/Rate/Dose, itemized in
// place of the live one) and removes just that live entry's original amount
// from the head's base row, so the total reflects the edit exactly once, not
// old-plus-new. Re-saving the same live entry again just edits that override
// row in place (see updatePanelBillingItem) rather than repeating this.
async function overrideLiveDetailItem(admissionId, liveId, { mergeInto, description, qty, rate, date, dosage, originalAmount }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  if (admission.status === 'closed') throw Object.assign(new Error('This file is closed — Billing is now read-only'), { status: 400 });
  if (!liveId) throw Object.assign(new Error('liveId is required'), { status: 400 });
  if (!mergeInto || !MERGE_HEAD_KIND[mergeInto]) throw Object.assign(new Error('Invalid head'), { status: 400 });
  if (!description?.trim()) throw Object.assign(new Error('Description is required'), { status: 400 });
  const q = Number(qty);
  const r = Number(rate);
  if (!Number.isFinite(q) || q <= 0) throw Object.assign(new Error('Qty must be a valid number'), { status: 400 });
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });

  const existingOverride = await prisma.clinicPanelBillingItem.findFirst({
    where: { admissionId: Number(admissionId), overridesLiveId: liveId },
  });
  if (existingOverride) {
    return updatePanelBillingItem(existingOverride.id, { qty: q, rate: r, date, dosage });
  }

  const header = await prisma.clinicPanelBillingHeader.findUnique({ where: { admissionId: Number(admissionId) } });
  const itemDate = date ? new Date(date) : header?.admitDate || null;
  if (date && Number.isNaN(itemDate.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
  if (itemDate) await assertDateWithinHeader(admissionId, itemDate);

  const baseRow = await prisma.clinicPanelBillingItem.findFirst({
    where: { admissionId: Number(admissionId), description: mergeInto, groupInto: null },
  });
  if (baseRow) {
    const origAmount = Number(originalAmount) || 0;
    const newQty = Math.max(0, baseRow.qty - 1);
    const newAmount = Math.max(0, baseRow.amount - origAmount);
    await prisma.clinicPanelBillingItem.update({
      where: { id: baseRow.id },
      data: { qty: newQty, amount: newAmount, rate: newQty ? newAmount / newQty : 0 },
    });
  }

  const agg = await prisma.clinicPanelBillingItem.aggregate({ where: { admissionId: Number(admissionId) }, _max: { sortOrder: true } });
  return prisma.clinicPanelBillingItem.create({
    data: {
      admissionId: Number(admissionId),
      description: description.trim(),
      kind: MERGE_HEAD_KIND[mergeInto],
      groupInto: mergeInto,
      overridesLiveId: liveId,
      qty: q,
      rate: r,
      amount: q * r,
      date: itemDate,
      dosage: dosage?.trim() || null,
      sortOrder: (agg._max.sortOrder ?? -1) + 1,
    },
  });
}

// Deleting a *live* Provisional Bill entry from the Pharmacy/Diagnostic
// detail popup — same "never touch the real Provisional Bill" principle as
// overrideLiveDetailItem: instead of an actual delete (there's no real row
// here to delete, `liveId` points into the Provisional Bill's own data),
// this creates a permanent zero-amount marker (own overridesLiveId,
// excluded:true) so the live entry disappears from this Billing screen for
// good, while the head's base row keeps the amount removed exactly once.
// Re-deleting an entry that was already edited via overrideLiveDetailItem
// (or already deleted) just re-zeroes that same row rather than double-
// subtracting from the base.
async function excludeLiveDetailItem(admissionId, liveId, { mergeInto, originalAmount }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  if (admission.status === 'closed') throw Object.assign(new Error('This file is closed — Billing is now read-only'), { status: 400 });
  if (!liveId) throw Object.assign(new Error('liveId is required'), { status: 400 });
  if (!mergeInto || !MERGE_HEAD_KIND[mergeInto]) throw Object.assign(new Error('Invalid head'), { status: 400 });

  const existing = await prisma.clinicPanelBillingItem.findFirst({
    where: { admissionId: Number(admissionId), overridesLiveId: liveId },
  });
  if (existing) {
    return prisma.clinicPanelBillingItem.update({
      where: { id: existing.id },
      data: { qty: 0, rate: 0, amount: 0, excluded: true },
    });
  }

  const baseRow = await prisma.clinicPanelBillingItem.findFirst({
    where: { admissionId: Number(admissionId), description: mergeInto, groupInto: null },
  });
  if (baseRow) {
    const origAmount = Number(originalAmount) || 0;
    const newQty = Math.max(0, baseRow.qty - 1);
    const newAmount = Math.max(0, baseRow.amount - origAmount);
    await prisma.clinicPanelBillingItem.update({
      where: { id: baseRow.id },
      data: { qty: newQty, amount: newAmount, rate: newQty ? newAmount / newQty : 0 },
    });
  }

  const agg = await prisma.clinicPanelBillingItem.aggregate({ where: { admissionId: Number(admissionId) }, _max: { sortOrder: true } });
  return prisma.clinicPanelBillingItem.create({
    data: {
      admissionId: Number(admissionId),
      description: mergeInto,
      kind: MERGE_HEAD_KIND[mergeInto],
      groupInto: mergeInto,
      overridesLiveId: liveId,
      excluded: true,
      qty: 0,
      rate: 0,
      amount: 0,
      sortOrder: (agg._max.sortOrder ?? -1) + 1,
    },
  });
}

async function deletePanelBillingItem(itemId) {
  const item = await prisma.clinicPanelBillingItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await assertBillingNotClosed(item.admissionId);
  // Deletable: free-standing manual adds (kind 'custom') and grouped manual
  // Medicine/Lab/Radiology/Ultrasound items (groupInto set) — never the head
  // rows themselves (ward/item/pharmacy/diagnostic with no groupInto).
  if (item.kind !== 'custom' && !item.groupInto) {
    throw Object.assign(new Error('Only manually added rows can be deleted'), { status: 400 });
  }
  await prisma.clinicPanelBillingItem.delete({ where: { id: Number(itemId) } });
  return { deleted: true };
}

// Confirming a checked subset of a Medicine Package's medicines onto a bill —
// each checked medicine becomes its own row (same shape/rules as a single
// addPanelBillingItem call, just batched into one round trip).
async function addPanelBillingItemsBulk(admissionId, items) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  if (admission.status === 'closed') throw Object.assign(new Error('This file is closed — Billing is now read-only'), { status: 400 });
  if (!Array.isArray(items) || !items.length) throw Object.assign(new Error('No item selected'), { status: 400 });

  const header = await prisma.clinicPanelBillingHeader.findUnique({ where: { admissionId: Number(admissionId) } });

  const agg = await prisma.clinicPanelBillingItem.aggregate({
    where: { admissionId: Number(admissionId) },
    _max: { sortOrder: true },
  });
  let nextSort = (agg._max.sortOrder ?? -1) + 1;

  const rows = items.map((it) => {
    const description = String(it.description || '').trim();
    const qty = Number(it.qty) || 1;
    const rate = Number(it.rate) || 0;
    if (!description) throw Object.assign(new Error('Description is required'), { status: 400 });
    const date = it.date ? new Date(it.date) : header?.admitDate || null;
    if (it.date && Number.isNaN(date.getTime())) throw Object.assign(new Error(`Date is not valid (${description})`), { status: 400 });
    // Calendar days, same rule as the single add (assertDateWithinHeader).
    const outside = dateOutsidePanelHeader(header, date);
    if (outside) throw Object.assign(new Error(`${description}: ${PANEL_DATE_MSG[outside]}`), { status: 400 });
    // Repeating an existing Medicine/Laboratory/Radiology/Ultrasound entry on
    // a new date (Pharmacy Bill / Diagnostic Bill popups) folds into that
    // head's row exactly like a fresh manual add does — Medicine Package
    // items (no mergeInto sent) stay standalone, per explicit instruction.
    const isGrouped = it.mergeInto && MERGE_HEAD_KIND[it.mergeInto];
    return {
      admissionId: Number(admissionId),
      description,
      kind: isGrouped ? MERGE_HEAD_KIND[it.mergeInto] : 'custom',
      groupInto: isGrouped ? it.mergeInto : null,
      qty,
      rate,
      amount: qty * rate,
      date,
      remarks: it.remarks?.trim() || null,
      dosage: it.dosage?.trim() || null,
      sortOrder: nextSort++,
    };
  });

  const firstSort = nextSort - rows.length;
  await prisma.clinicPanelBillingItem.createMany({ data: rows });
  return prisma.clinicPanelBillingItem.findMany({
    where: { admissionId: Number(admissionId), sortOrder: { gte: firstSort } },
    orderBy: { sortOrder: 'asc' },
  });
}

// ─── Panels > Transaction > Billing — OPD (Slip #) side ────────────────────────
// Same screen as Admission Billing above, toggled to Slip #. Since 2026-10-26
// (owner) it is a replica of Admission Billing: ONE bill per panel patient per
// hospital business day (08:00 → 07:59 PKT) — that day's slips, grouped the
// same way as assertPanelPrimarySlip / the OPD Admit Report (Panel Employee +
// Dependent, or Company + Patient Name). The bill lives on the day's primary
// slip (General / Consultant OPD); opening any of the day's slips opens it.
//   - Rows: the same bill heads, in the same panelSortOrder sequence.
//   - Laboratory / Radiology / Ultrasound slips and Medicine (panel_opd sales
//     invoices) are live lines in their head's detail popup — edited or
//     deleted Billing-only (overridesLiveId / excluded), like Admission.
//   - Consultation-type slips add into their head once each (seededVisitIds).
//   - Save locks it (closedAt) and stamps the Billing Date — "Billed".

// Which bill head a non-diagnostic slip adds into. General OPD goes to the
// "RMO CHARGES" panel head when one exists.
const OPD_DEPT_HEAD = {
  'Consultant OPD': 'a) Consultant Fee',
  'General OPD': 'RMO CHARGES',
  Emergency: 'c) Emergency Visit',
};
const OPD_FALLBACK_HEAD = 'a) Consultant Fee';
const OPD_OTHER_HEAD = 'Miscellaneous';
const OPD_DIAG_DEPTS = ['Laboratory', 'Radiology', 'Ultra Sound, Echo & Color Doppler'];

function panelPatientWhere(v) {
  if (v.panelEmployeeId) {
    return { panelEmployeeId: v.panelEmployeeId, panelDependentId: v.panelDependentId || null };
  }
  return {
    ...(v.panelCompanyId ? { panelCompanyId: v.panelCompanyId } : {}),
    patientName: { equals: String(v.patientName || '').trim(), mode: 'insensitive' },
  };
}

// The day's slips for this visit's patient, and which one owns the bill: a
// slip that already has a bill (kept as-is), else the first primary slip,
// else the first slip.
async function resolvePanelOpdGroup(visit) {
  // A slip on an OPD Bill (Panels > Transaction > OPD Bill) bills with that
  // OPD Bill's slips — first slip to its close — not just its own day.
  const opdBill = await findOpdBillForVisit(visit);
  if (opdBill) {
    const members = await prisma.clinicOpdVisit.findMany({
      where: opdBillMemberWhere(opdBill),
      include: { doctors: { include: { doctor: true, subDept: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    if (!members.some((m) => m.id === visit.id)) members.push(visit);
    const headers = await prisma.clinicPanelOpdBillingHeader.findMany({
      where: { opdVisitId: { in: members.map((m) => m.id) } },
      select: { opdVisitId: true },
    });
    const billed = new Set(headers.map((h) => h.opdVisitId));
    const owner = members.find((m) => billed.has(m.id)) || members.find((m) => m.id === opdBill.opdVisitId) || members[0];
    return { owner, members, opdBill };
  }
  const day = new Date(new Date(visit.createdAt).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const start = new Date(`${day}T03:00:00.000Z`);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  const members = await prisma.clinicOpdVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      createdAt: { gte: start, lt: end },
      // A slip on an admission (transferred, or made on the file) bills
      // with that admission, not with the day's OPD slips (owner, 2027-01-02).
      adjustPayment: false,
      ...panelPatientWhere(visit),
    },
    include: { doctors: { include: { doctor: true, subDept: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  if (!members.some((m) => m.id === visit.id)) members.push(visit);
  const headers = await prisma.clinicPanelOpdBillingHeader.findMany({
    where: { opdVisitId: { in: members.map((m) => m.id) } },
    select: { opdVisitId: true },
  });
  const billed = new Set(headers.map((h) => h.opdVisitId));
  const owner = members.find((m) => billed.has(m.id))
    || members.find((m) => PANEL_PRIMARY_DEPARTMENTS.includes(m.department))
    || members[0];
  return { owner, members };
}

// The slips (of these) whose Panels → Billing (OPD) bill is saved (closed):
// the slip holding the closed bill and the other slips of its group, the
// day's slips or the OPD Bill's (resolvePanelOpdGroup, the same group the
// Billing screen opens). Only patients with a closed bill are resolved.
async function closedOpdBillingSlipIds(rows) {
  const who = (v) => (v.panelEmployeeId
    ? `e${v.panelEmployeeId}:${v.panelDependentId || 0}`
    : `n:${String(v.patientName || '').trim().toUpperCase()}`);
  const closed = await prisma.clinicPanelOpdBillingHeader.findMany({
    where: { closedAt: { not: null } },
    select: { opdVisitId: true, opdVisit: { select: { panelEmployeeId: true, panelDependentId: true, patientName: true } } },
  });
  const hidden = new Set();
  if (!closed.length) return hidden;
  const closedOwners = new Set(closed.map((h) => h.opdVisitId));
  const patients = new Set(closed.filter((h) => h.opdVisit).map((h) => who(h.opdVisit)));
  const seen = new Set();
  for (const v of rows) {
    if (seen.has(v.id) || !patients.has(who(v))) continue;
    const { owner, members } = await resolvePanelOpdGroup(v);
    members.forEach((m) => seen.add(m.id));
    seen.add(v.id);
    if (closedOwners.has(owner.id)) { members.forEach((m) => hidden.add(m.id)); hidden.add(v.id); }
  }
  return hidden;
}

// billing: the Panels → Billing (OPD) lookup — leaves out slips on an
// admission and slips whose bill is saved / closed (owner, 2027-01-02;
// typing the Slip # still opens a saved bill for viewing / printing, and a
// reopened bill comes back). The Pharmacy / Inventory pickers call it
// without, so they still find such slips.
async function searchPanelOpdVisits(q, { billing = false } = {}) {
  const term = String(q || '').trim();
  let rows = await prisma.clinicOpdVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      ...(billing ? { adjustPayment: false } : {}),
      ...(term
        ? { OR: [{ serialNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }
        : {}),
    },
    orderBy: { id: 'desc' },
    take: billing ? 300 : 100,
  });
  if (billing && rows.length) {
    const hidden = await closedOpdBillingSlipIds(rows);
    rows = rows.filter((v) => !hidden.has(v.id)).slice(0, 100);
  }
  return rows.map((v) => ({
    id: v.id,
    admissionNo: v.serialNo, // same key name as searchPanelAdmissions — frontend lookup modal reuses its row shape
    patientName: v.patientName,
    createdAt: v.createdAt,
    status: v.status,
  }));
}

async function getPanelOpdVisitBilling(serialNo) {
  const visit = await prisma.clinicOpdVisit.findFirst({
    where: { serialNo: String(serialNo).trim() },
    include: { doctors: { include: { doctor: true, subDept: true } } },
  });
  if (!visit) throw Object.assign(new Error('No record found for this Slip #'), { status: 404 });
  if (String(visit.paymentType || '').toLowerCase() !== 'panel') {
    throw Object.assign(new Error('This visit is not in the Panel category'), { status: 400 });
  }
  if (visit.status !== 'active') throw Object.assign(new Error('This slip has been cancelled'), { status: 400 });
  // A slip on an admission (Slip Transfer, or made on the file) is billed
  // on that admission's Panel Billing — an OPD bill would bill it twice
  // (owner, 2027-01-02). One already made before (old data) still opens.
  if (visit.adjustPayment) {
    const made = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: visit.id }, select: { opdVisitId: true } });
    if (!made) {
      throw Object.assign(new Error(`Slip # ${visit.serialNo} is on Admission # ${String(visit.admitNo || '').trim()} — bill it in Panels → Billing (Admission)`), { status: 400 });
    }
  }

  // An OPD Bill only decides which slips bill together (first slip to its
  // close) — its heads and Outside Store medicine no longer come into Panel
  // Billing (owner, 2026-10-30, same as the admission side).
  const { owner, members } = await resolvePanelOpdGroup(visit);
  const opdBillItems = [];
  const opdBillOutside = [];

  const [billHeads, panelHeadOrders, simplePanelHeads, panelCompany, panelEmployee, panelDependent, invLines, pharmacyLines] = await Promise.all([
    prisma.clinicBillHead.findMany({ where: { status: 'active' }, orderBy: { id: 'asc' } }),
    prisma.clinicPanelBillHead.findMany({ where: { panelSortOrder: { not: null } }, select: { description: true, panelSortOrder: true } }),
    prisma.clinicPanelBillHead.findMany({ where: { status: 'active', kind: 'simple' } }),
    owner.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: owner.panelCompanyId } }) : null,
    owner.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: owner.panelEmployeeId } }) : null,
    owner.panelDependentId ? prisma.clinicPanelEmployeeDependent.findUnique({ where: { id: owner.panelDependentId } }) : null,
    // Medicine issued from Inventory against any of the day's slips (GD
    // "Panel Slip" → GIN → Sales Invoice customerType 'panel_opd'), MRN
    // returns as minus lines.
    prisma.inventorySalesInvoice.findMany({
      where: { customerType: 'panel_opd', customerName: { in: members.map((m) => m.serialNo) } },
      include: { item: { select: { code: true, name: true } } },
      orderBy: [{ invoiceDate: 'asc' }, { id: 'asc' }],
    }),
    // Al Shifa Hospital Pharmacy GINs / accepted MRNs on the day's slips
    // (owner, 2026-12-24) — Medicine head, as on the OPD Bill.
    slipPharmacyRows(members.map((m) => m.serialNo)),
  ]);

  // Same fixed sequence as Admission Billing (getPanelAdmissionBilling).
  const sortOrderByDesc = { Radiology: 19, 'Ultra Sound, Echo & Color Doppler': 19 };
  billHeads.forEach((h) => { if (h.panelSortOrder != null) sortOrderByDesc[h.description] = h.panelSortOrder; });
  panelHeadOrders.forEach((h) => { sortOrderByDesc[h.description] = h.panelSortOrder; });

  const headCodeByDesc = {};
  billHeads.forEach((h) => { headCodeByDesc[h.description] = { billHeadId: h.id, code: h.headCode }; });
  simplePanelHeads.forEach((h) => { if (!headCodeByDesc[h.description]) headCodeByDesc[h.description] = { billHeadId: null, code: h.headCode }; });
  const headForDept = (dept) => {
    const want = OPD_DEPT_HEAD[dept] || OPD_OTHER_HEAD;
    if (headCodeByDesc[want]) return want;
    return OPD_DEPT_HEAD[dept] ? OPD_FALLBACK_HEAD : OPD_OTHER_HEAD;
  };

  // Live lines — same shapes as the Provisional Bill's diagnosticRows /
  // pharmacyRows, so the detail popups and the three reports work unchanged.
  const liveDiagnosticRows = [];
  members.filter((m) => OPD_DIAG_DEPTS.includes(m.department)).forEach((v) => {
    (v.doctors || []).forEach((d) => {
      liveDiagnosticRows.push({
        id: `${v.id}-${d.id}`, date: v.createdAt, conCode: d.doctor?.code || null, department: v.department,
        particulars: d.subDept?.name || null, qty: d.quantity || 1, rate: d.quantity ? d.amount / d.quantity : d.amount, amount: d.amount || 0,
      });
    });
    if (!v.doctors?.length) {
      liveDiagnosticRows.push({ id: `${v.id}`, date: v.createdAt, conCode: null, department: v.department, particulars: null, qty: 1, rate: v.totalAmount || 0, amount: v.totalAmount || 0 });
    }
  });
  const livePharmacyRows = invLines.map((si) => ({
    id: `inv-${si.id}`, source: 'hospital', storeName: null, code: si.item?.code || null,
    date: si.invoiceDate, medicine: `${si.quantity < 0 ? 'Return: ' : ''}${si.item?.name || '—'}`,
    qty: si.quantity, rate: si.saleRate, amount: si.totalAmount,
  }));
  opdBillOutside.forEach((pi) => livePharmacyRows.push({
    id: `opdout-${pi.id}`, source: 'outside', storeName: null, code: null,
    date: pi.medDate, medicine: pi.medicine, qty: pi.qty, rate: pi.rate, amount: pi.amount,
  }));
  livePharmacyRows.push(...pharmacyLines);

  const livePatientName = owner.patientName;
  let header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: owner.id } });
  const headerExisted = !!header;
  if (!header) {
    const consultantVisit = members.find((m) => PANEL_PRIMARY_DEPARTMENTS.includes(m.department)) || owner;
    header = await prisma.clinicPanelOpdBillingHeader.create({
      data: {
        opdVisitId: owner.id,
        visitDate: owner.createdAt,
        billingDate: null,
        patientName: livePatientName || null,
        consultantName: consultantVisit.doctors?.[0]?.doctor?.name || null,
        diagnosis: null,
      },
    });
  }
  const locked = !!header.closedAt;
  // A saved bill shows only what it was saved with — a slip / medicine of the
  // same day made after Save stays off it.
  if (locked) {
    const cutoff = new Date(header.closedAt).getTime();
    const before = (d) => new Date(d).getTime() <= cutoff;
    for (let i = liveDiagnosticRows.length - 1; i >= 0; i -= 1) if (!before(liveDiagnosticRows[i].date)) liveDiagnosticRows.splice(i, 1);
    // A GIN's issueDate is a plain date — its own save time decides.
    for (let i = livePharmacyRows.length - 1; i >= 0; i -= 1) if (!before(livePharmacyRows[i].madeAt || livePharmacyRows[i].date)) livePharmacyRows.splice(i, 1);
    for (let i = members.length - 1; i >= 0; i -= 1) if (members[i].id !== owner.id && !before(members[i].createdAt)) members.splice(i, 1);
  }

  let snapshotRows = await prisma.clinicPanelOpdBillingItem.findMany({ where: { opdVisitId: owner.id }, orderBy: { sortOrder: 'asc' } });
  const reloadSnapshot = async () => {
    snapshotRows = await prisma.clinicPanelOpdBillingItem.findMany({ where: { opdVisitId: owner.id }, orderBy: { sortOrder: 'asc' } });
  };

  if (!locked) {
    // Every Admission head row (canonical list + simple Panel Heads), blank
    // until filled — added once, matched by description.
    const canonical = [
      { billHeadId: headCodeByDesc['Room Charges']?.billHeadId ?? null, code: headCodeByDesc['Room Charges']?.code ?? null, description: 'Room Charges', kind: 'ward' },
      ...billHeads.filter((h) => h.description !== 'Room Charges' && h.panelSortOrder != null).map((h) => ({
        billHeadId: h.id, code: h.headCode, description: h.description,
        kind: h.description === 'Medicine' ? 'pharmacy' : (h.description === 'Laboratory' || h.description.toLowerCase() === 'ultrasound') ? 'diagnostic' : 'item',
      })),
      { billHeadId: null, code: null, description: 'Radiology', kind: 'diagnostic' },
      ...simplePanelHeads.map((h) => ({ billHeadId: null, code: h.headCode, description: h.description, kind: 'item' })),
    ];
    const have = new Set(snapshotRows.filter((r) => !r.groupInto).map((r) => r.description));
    const missing = canonical.filter((r, i, arr) => !have.has(r.description) && arr.findIndex((x) => x.description === r.description) === i);
    if (missing.length) {
      const maxSort = snapshotRows.reduce((m, r) => Math.max(m, r.sortOrder), -1);
      await prisma.clinicPanelOpdBillingItem.createMany({
        data: missing.map((r, i) => ({
          opdVisitId: owner.id, billHeadId: r.billHeadId, code: r.code, description: r.description, kind: r.kind,
          qty: 0, rate: 0, amount: 0, remarks: null, date: header.visitDate, sortOrder: maxSort + 1 + i,
        })),
      });
      await reloadSnapshot();
    }

    // Consultation-type slips of the day not yet on the bill → add into
    // their head row once each.
    const seeded = new Set(header.seededVisitIds || []);
    // A bill made before 2026-10-26 already holds its own slip's lines.
    if (headerExisted && !seeded.size && snapshotRows.some((r) => r.amount)) seeded.add(owner.id);
    const newSlips = members.filter((m) => !OPD_DIAG_DEPTS.includes(m.department) && !seeded.has(m.id));
    if (newSlips.length) {
      for (const m of newSlips) {
        const desc = headForDept(m.department);
        const lines = m.doctors?.length ? m.doctors : [{ quantity: 1, amount: m.totalAmount || 0 }];
        const addQty = lines.reduce((s, d) => s + (d.quantity || 1), 0);
        const addAmt = lines.reduce((s, d) => s + Number(d.amount || 0), 0);
        const row = snapshotRows.find((r) => !r.groupInto && r.description === desc);
        if (row) {
          const qty = row.qty + addQty;
          const amount = row.amount + addAmt;
          await prisma.clinicPanelOpdBillingItem.update({ where: { id: row.id }, data: { qty, amount, rate: qty ? amount / qty : 0 } });
        } else {
          const maxSort = snapshotRows.reduce((mx, r) => Math.max(mx, r.sortOrder), -1);
          await prisma.clinicPanelOpdBillingItem.create({
            data: {
              opdVisitId: owner.id, billHeadId: headCodeByDesc[desc]?.billHeadId ?? null, code: headCodeByDesc[desc]?.code ?? null,
              description: desc, kind: 'item', qty: addQty, rate: addQty ? addAmt / addQty : 0, amount: addAmt, date: header.visitDate, sortOrder: maxSort + 1,
            },
          });
        }
        await reloadSnapshot();
      }
      header = await prisma.clinicPanelOpdBillingHeader.update({
        where: { opdVisitId: owner.id },
        data: { seededVisitIds: [...seeded, ...newSlips.map((m) => m.id)] },
      });
    }

    // OPD Bill heads not yet on this bill → add into their head row once each.
    const seededItems = new Set(header.seededOpdBillItemIds || []);
    const newItems = opdBillItems.filter((i) => !seededItems.has(i.id));
    if (newItems.length) {
      const heads = await prisma.clinicBillHead.findMany({ where: { id: { in: [...new Set(newItems.map((i) => i.billHeadId))] } }, select: { id: true, description: true, headCode: true } });
      const headById = new Map(heads.map((h) => [h.id, h]));
      for (const it of newItems) {
        const head = headById.get(it.billHeadId);
        if (!head) continue;
        const row = snapshotRows.find((r) => !r.groupInto && r.description === head.description);
        if (row) {
          const qty = row.qty + it.qty;
          const amount = row.amount + it.amount;
          await prisma.clinicPanelOpdBillingItem.update({ where: { id: row.id }, data: { qty, amount, rate: qty ? amount / qty : 0 } });
        } else {
          const maxSort = snapshotRows.reduce((mx, r) => Math.max(mx, r.sortOrder), -1);
          await prisma.clinicPanelOpdBillingItem.create({
            data: {
              opdVisitId: owner.id, billHeadId: head.id, code: head.headCode, description: head.description, kind: 'item',
              qty: it.qty, rate: it.rate, amount: it.amount, date: header.visitDate, sortOrder: maxSort + 1,
            },
          });
        }
        await reloadSnapshot();
      }
      header = await prisma.clinicPanelOpdBillingHeader.update({
        where: { opdVisitId: owner.id },
        data: { seededOpdBillItemIds: [...seededItems, ...newItems.map((i) => i.id)] },
      });
    }

    // Medicine / Laboratory / Radiology / Ultrasound head rows carry the live
    // lines' total (less any edited / deleted ones) — kept current while the
    // bill is open, so every report summing the bill's rows stays right.
    const overriddenLive = new Set(snapshotRows.filter((r) => r.overridesLiveId).map((r) => r.overridesLiveId));
    const liveTotals = {
      Medicine: livePharmacyRows.filter((r) => !overriddenLive.has(r.id)),
      Laboratory: liveDiagnosticRows.filter((r) => r.department === 'Laboratory' && !overriddenLive.has(r.id)),
      Radiology: liveDiagnosticRows.filter((r) => r.department === 'Radiology' && !overriddenLive.has(r.id)),
      Ultrasound: liveDiagnosticRows.filter((r) => r.department === 'Ultra Sound, Echo & Color Doppler' && !overriddenLive.has(r.id)),
    };
    let changed = false;
    for (const [desc, lines] of Object.entries(liveTotals)) {
      const row = snapshotRows.find((r) => !r.groupInto && r.description === desc);
      if (!row) continue;
      const qty = lines.length;
      const amount = lines.reduce((s, l) => s + Number(l.amount || 0), 0);
      if (row.qty !== qty || Math.abs(row.amount - amount) > 0.001) {
        await prisma.clinicPanelOpdBillingItem.update({ where: { id: row.id }, data: { qty, amount, rate: 0 } });
        changed = true;
      }
    }
    if (changed) await reloadSnapshot();
  }

  // Display — same grouping pass and order as getPanelAdmissionBilling.
  const groupedRows = snapshotRows.filter((r) => r.groupInto);
  const ungroupedRows = snapshotRows.filter((r) => !r.groupInto);
  const groupedByHead = {};
  groupedRows.forEach((r) => { (groupedByHead[r.groupInto] ||= []).push(r); });
  // Lab / Radiology / Ultrasound manual adds group under the department name
  // (MERGE_HEAD_KIND), while the Ultrasound head row is called "Ultrasound".
  const extrasFor = (desc) => [...(groupedByHead[desc] || []), ...(desc === 'Ultrasound' ? groupedByHead['Ultra Sound, Echo & Color Doppler'] || [] : [])];

  const rows = ungroupedRows.map((r) => {
    const kind = r.description.toLowerCase() === 'ultrasound' && r.kind !== 'diagnostic' ? 'diagnostic' : r.kind;
    const extra = extrasFor(r.description);
    if (!extra.length) return { id: r.id, billHeadId: r.billHeadId, code: r.code, description: r.description, kind, qty: r.qty, rate: r.rate, amount: r.amount, remarks: r.remarks, date: r.date };
    const qty = r.qty + extra.reduce((s, x) => s + x.qty, 0);
    const amount = r.amount + extra.reduce((s, x) => s + x.amount, 0);
    return { id: r.id, billHeadId: r.billHeadId, code: r.code, description: r.description, kind, qty, rate: qty ? amount / qty : 0, amount, remarks: r.remarks, date: r.date };
  });
  Object.entries(groupedByHead).forEach(([head, extra]) => {
    if (rows.some((r) => r.description === head || (head === 'Ultra Sound, Echo & Color Doppler' && r.description === 'Ultrasound'))) return;
    const qty = extra.reduce((s, x) => s + x.qty, 0);
    const amount = extra.reduce((s, x) => s + x.amount, 0);
    rows.push({ id: extra[0].id, billHeadId: null, code: null, description: head, kind: MERGE_HEAD_KIND[head] || 'item', qty, rate: qty ? amount / qty : 0, amount, remarks: null, date: extra[0].date });
  });
  rows.sort((a, b) => {
    const oa = sortOrderByDesc[a.description] ?? Infinity;
    const ob = sortOrderByDesc[b.description] ?? Infinity;
    return oa !== ob ? oa - ob : 0;
  });
  // Deduplicate rows with identical description (same as Admission Billing).
  const seenRowDesc = new Set();
  for (let i = rows.length - 1; i >= 0; i--) {
    const desc = rows[i].description;
    if (seenRowDesc.has(desc)) {
      const kept = rows.find((r) => r.description === desc);
      if (kept && Number(rows[i].amount) > Number(kept.amount)) {
        kept.amount = rows[i].amount; kept.qty = rows[i].qty; kept.rate = rows[i].rate;
      }
      rows.splice(i, 1);
    } else {
      seenRowDesc.add(desc);
    }
  }
  const billingAmount = rows.reduce((s, r) => s + Number(r.amount || 0), 0);

  const overriddenLiveIds = new Set(groupedRows.filter((r) => r.overridesLiveId).map((r) => r.overridesLiveId));
  const manualPharmacyRows = (groupedByHead.Medicine || []).filter((r) => !r.excluded).map((r) => ({
    id: `manual-${r.id}`, source: 'manual', storeName: null, date: r.date, medicine: r.description, dosage: r.dosage, qty: r.qty, rate: r.rate, amount: r.amount,
  }));
  const manualDiagnosticRows = OPD_DIAG_DEPTS.flatMap((dept) => (groupedByHead[dept] || []).filter((r) => !r.excluded).map((r) => ({
    id: `manual-${r.id}`, date: r.date, conCode: null, department: dept, particulars: r.description, qty: r.qty, rate: r.rate, amount: r.amount,
  })));

  const visitDate = header.visitDate;
  const billingDate = header.billingDate;

  return {
    admission: {
      id: owner.id,
      admissionNo: owner.serialNo, // same key name as the admission response — frontend renders whichever mode it's in
      sourceType: 'opd',
      serialNo: formatBillingSno(header.snoSeq, visitDate) || owner.serialNo,
      snoSeq: header.snoSeq,
      patientName: header.patientName || livePatientName,
      status: locked ? 'closed' : 'active',
      admitDate: visitDate,
      dischargeDate: billingDate,
      consultantName: header.consultantName,
      diagnosis: header.diagnosis,
      days: 1,
      entitledFor: header.entitledFor,
      billDate: header.billDate,
      closedAt: header.closedAt,
      relationType: panelDependent ? (panelDependent.relation || 'Dependent') : null,
      relationName: panelDependent ? (panelEmployee?.name || null) : null,
      // The day's slips this bill covers (the owner first).
      slips: [owner, ...members.filter((m) => m.id !== owner.id)].map((m) => ({ serialNo: m.serialNo, department: m.department })),
    },
    company: panelCompany ? { id: panelCompany.id, code: panelCompany.code, name: panelCompany.name } : null,
    employee: panelEmployee ? { id: panelEmployee.id, empCode: panelEmployee.empCode, name: panelEmployee.name } : null,
    rows,
    pharmacyRows: [...livePharmacyRows.filter((r) => !overriddenLiveIds.has(r.id)), ...manualPharmacyRows],
    diagnosticRows: [...liveDiagnosticRows.filter((r) => !overriddenLiveIds.has(r.id)), ...manualDiagnosticRows],
    billingAmount,
  };
}

// Saved (closedAt) → read-only for good, same as a closed Admission file.
async function assertOpdBillingNotClosed(opdVisitId) {
  const header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(opdVisitId) }, select: { closedAt: true } });
  if (header?.closedAt) throw Object.assign(new Error('This bill is saved (locked) — Billing is now read-only'), { status: 400 });
}

// Every row's Date must stay within its visit's Billing header Visit/Billing
// Date range — same idea as assertDateWithinHeader for Admission Billing.
async function assertOpdDateWithinHeader(opdVisitId, date) {
  const header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(opdVisitId) } });
  if (!header) return;
  const d = new Date(date);
  // visitDate/billingDate are full datetimes, but date inputs only ever
  // supply a bare date (midnight) — same fix as assertDateWithinHeader
  // (Admission side): compare calendar days only, not full timestamps.
  const dDay = new Date(d); dDay.setHours(0, 0, 0, 0);
  if (header.visitDate) {
    const visitDay = new Date(header.visitDate); visitDay.setHours(0, 0, 0, 0);
    if (dDay < visitDay) throw Object.assign(new Error('Date cannot be before the Visit Date'), { status: 400 });
  }
  if (header.billingDate) {
    const billingDay = new Date(header.billingDate); billingDay.setHours(0, 0, 0, 0);
    if (dDay > billingDay) throw Object.assign(new Error('Date cannot be after the Billing Date'), { status: 400 });
  }
}

async function updatePanelOpdBillingItem(itemId, { qty, rate, date, remarks, dosage }) {
  const item = await prisma.clinicPanelOpdBillingItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await assertOpdBillingNotClosed(item.opdVisitId);

  const q = qty != null ? Number(qty) : item.qty;
  const r = rate != null ? Number(rate) : item.rate;
  if (!Number.isFinite(q) || q < 0) throw Object.assign(new Error('Qty must be a valid number'), { status: 400 });
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });

  let newDate = item.date;
  if (date !== undefined) {
    newDate = date ? new Date(date) : null;
    if (date && Number.isNaN(newDate.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
    if (newDate) await assertOpdDateWithinHeader(item.opdVisitId, newDate);
  }

  return prisma.clinicPanelOpdBillingItem.update({
    where: { id: Number(itemId) },
    data: {
      qty: q, rate: r, amount: q * r,
      ...(date !== undefined ? { date: newDate } : {}),
      ...(remarks !== undefined ? { remarks: remarks?.trim() || null } : {}),
      ...(dosage !== undefined ? { dosage: dosage?.trim() || null } : {}),
    },
  });
}

// Panels > Billing header — Company / Employee picked by hand (e.g. a file
// that came in without one). Saved on the admission / OPD slip itself
// (panelCompanyId / panelEmployeeId), since Panel Cheque Transaction and the
// panel reports read it from there. Picking an employee with no company
// takes that employee's company; changing the employee clears the old
// dependent. Refused once the file is closed or its company cheque is in.
async function setPanelBillingParty(sourceType, id, { panelCompanyId, panelEmployeeId }) {
  const isOpd = sourceType === 'opd';
  const recId = Number(id);
  const rec = isOpd
    ? await prisma.clinicOpdVisit.findUnique({ where: { id: recId }, select: { id: true, panelEmployeeId: true } })
    : await prisma.clinicAdmission.findUnique({ where: { id: recId }, select: { id: true, status: true, panelEmployeeId: true } });
  if (!rec) throw Object.assign(new Error(isOpd ? 'Slip not found' : 'Admission not found'), { status: 404 });
  if (!isOpd && rec.status === 'closed') throw Object.assign(new Error('This file is closed — Billing is now read-only'), { status: 400 });
  if (isOpd) await assertOpdBillingNotClosed(recId);
  const cheque = isOpd
    ? await prisma.clinicPanelChequeReceiptOpdItem.findUnique({ where: { opdVisitId: recId }, select: { id: true } })
    : await prisma.clinicPanelChequeReceiptItem.findUnique({ where: { admissionId: recId }, select: { id: true } });
  if (cheque) throw Object.assign(new Error('The panel cheque for this has been received — Company / Employee can no longer be changed'), { status: 400 });

  const empId = panelEmployeeId ? Number(panelEmployeeId) : null;
  let compId = panelCompanyId ? Number(panelCompanyId) : null;
  const employee = empId ? await prisma.clinicPanelEmployee.findUnique({ where: { id: empId }, select: { id: true, companyId: true } }) : null;
  if (empId && !employee) throw Object.assign(new Error('Employee not found'), { status: 400 });
  if (!compId && employee) compId = employee.companyId;
  if (compId && !(await prisma.clinicPanelCompany.findUnique({ where: { id: compId }, select: { id: true } }))) {
    throw Object.assign(new Error('Company not found'), { status: 400 });
  }

  const data = {
    panelCompanyId: compId,
    panelEmployeeId: empId,
    ...(empId !== rec.panelEmployeeId ? { panelDependentId: null } : {}),
  };
  return isOpd
    ? prisma.clinicOpdVisit.update({ where: { id: recId }, data, select: { id: true, panelCompanyId: true, panelEmployeeId: true } })
    : prisma.clinicAdmission.update({ where: { id: recId }, data, select: { id: true, panelCompanyId: true, panelEmployeeId: true } });
}

async function updatePanelOpdBillingHeader(opdVisitId, { admitDate, dischargeDate, patientName, consultantName, diagnosis, snoSeq, entitledFor, billDate }) {
  await assertOpdBillingNotClosed(opdVisitId);
  const header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(opdVisitId) } });
  if (!header) throw Object.assign(new Error('Billing header not found — open Billing first'), { status: 404 });

  // Frontend keeps sending the same admitDate/dischargeDate field names
  // (shared component with Admission Billing) — mapped here onto
  // visitDate/billingDate.
  const newVisitDate = admitDate !== undefined ? (admitDate ? new Date(admitDate) : null) : header.visitDate;
  const newBillingDate = dischargeDate !== undefined ? (dischargeDate ? new Date(dischargeDate) : null) : header.billingDate;
  if (admitDate && Number.isNaN(newVisitDate?.getTime())) throw Object.assign(new Error('Visit Date is not valid'), { status: 400 });
  if (dischargeDate && Number.isNaN(newBillingDate?.getTime())) throw Object.assign(new Error('Billing Date is not valid'), { status: 400 });
  // Calendar days — the date box sends midnight, the visit has a time.
  const dayOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  if (newVisitDate && newBillingDate && dayOf(newBillingDate) < dayOf(newVisitDate)) {
    throw Object.assign(new Error('Billing Date cannot be before the Visit Date'), { status: 400 });
  }

  if (snoSeq !== undefined && snoSeq && !/^\d{2}$/.test(snoSeq)) {
    throw Object.assign(new Error('Sno must be a 2-digit number (e.g. 01)'), { status: 400 });
  }

  const updated = await prisma.clinicPanelOpdBillingHeader.update({
    where: { opdVisitId: Number(opdVisitId) },
    data: {
      visitDate: newVisitDate,
      billingDate: newBillingDate,
      ...(patientName !== undefined ? { patientName: patientName?.trim() || null } : {}),
      ...(consultantName !== undefined ? { consultantName: consultantName?.trim() || null } : {}),
      ...(diagnosis !== undefined ? { diagnosis: diagnosis?.trim() || null } : {}),
      ...(snoSeq !== undefined ? { snoSeq: snoSeq || null } : {}),
      ...(entitledFor !== undefined ? { entitledFor: entitledFor?.trim() || null } : {}),
      ...(billDate !== undefined ? { billDate: billDate?.trim() || null } : {}),
    },
  });
  // Same field names as the Admission header response.
  return { ...updated, admitDate: updated.visitDate, dischargeDate: updated.billingDate };
}

// Billing "Save" → "Yes" for a Slip bill: locks it like a closed Admission
// file and stamps the Billing Date (if not set) — that is what makes it
// "Billed" for Bill Comparison and Panel Cheques.
async function closePanelOpdBilling(opdVisitId, { closedBy } = {}) {
  const header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(opdVisitId) } });
  if (!header) throw Object.assign(new Error('Billing header not found — open Billing first'), { status: 404 });
  if (header.closedAt) throw Object.assign(new Error('This bill is already saved (locked)'), { status: 400 });
  const updated = await prisma.clinicPanelOpdBillingHeader.update({
    where: { opdVisitId: Number(opdVisitId) },
    data: { closedAt: new Date(), closedBy: closedBy || null, billingDate: header.billingDate || new Date() },
  });
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(opdVisitId) }, select: { serialNo: true, patientName: true } });
  await logPanelOpdStatus({
    stage: 'billing', opdVisitId: Number(opdVisitId), serialNo: visit?.serialNo || '',
    patientName: header.patientName || visit?.patientName || '', fromStatus: 'open', toStatus: 'closed', changedBy: closedBy || null,
  });
  return updated;
}

async function addPanelOpdBillingItem(opdVisitId, { description, qty, rate, date, remarks, mergeInto, dosage }) {
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(opdVisitId) } });
  if (!visit) throw Object.assign(new Error('Visit not found'), { status: 404 });
  await assertOpdBillingNotClosed(opdVisitId);
  if (!description?.trim()) throw Object.assign(new Error('Description is required'), { status: 400 });
  const q = Number(qty);
  const r = Number(rate);
  if (!Number.isFinite(q) || q <= 0) throw Object.assign(new Error('Qty must be a valid number'), { status: 400 });
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });

  const header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(opdVisitId) } });
  const itemDate = date ? new Date(date) : header?.visitDate || null;
  if (date && Number.isNaN(itemDate.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
  if (itemDate) await assertOpdDateWithinHeader(opdVisitId, itemDate);

  const isGrouped = mergeInto && MERGE_HEAD_KIND[mergeInto];

  const agg = await prisma.clinicPanelOpdBillingItem.aggregate({
    where: { opdVisitId: Number(opdVisitId) },
    _max: { sortOrder: true },
  });

  return prisma.clinicPanelOpdBillingItem.create({
    data: {
      opdVisitId: Number(opdVisitId),
      description: description.trim(),
      kind: isGrouped ? MERGE_HEAD_KIND[mergeInto] : 'custom',
      groupInto: isGrouped ? mergeInto : null,
      qty: q,
      rate: r,
      amount: q * r,
      date: itemDate,
      remarks: remarks?.trim() || null,
      dosage: dosage?.trim() || null,
      sortOrder: (agg._max.sortOrder ?? -1) + 1,
    },
  });
}

// Editing a live line of the day's slips (Pharmacy / Diagnostic popup) —
// same as overrideLiveDetailItem, except the head row's total is
// recomputed from the live lines on every load (getPanelOpdVisitBilling),
// so nothing is subtracted here.
async function overridePanelOpdLiveDetailItem(opdVisitId, liveId, { mergeInto, description, qty, rate, date, dosage }) {
  await assertOpdBillingNotClosed(opdVisitId);
  if (!liveId) throw Object.assign(new Error('liveId is required'), { status: 400 });
  if (!mergeInto || !MERGE_HEAD_KIND[mergeInto]) throw Object.assign(new Error('Invalid head'), { status: 400 });
  if (!description?.trim()) throw Object.assign(new Error('Description is required'), { status: 400 });
  const q = Number(qty);
  const r = Number(rate);
  if (!Number.isFinite(q) || q <= 0) throw Object.assign(new Error('Qty must be a valid number'), { status: 400 });
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });

  const existing = await prisma.clinicPanelOpdBillingItem.findFirst({ where: { opdVisitId: Number(opdVisitId), overridesLiveId: liveId } });
  if (existing) return updatePanelOpdBillingItem(existing.id, { qty: q, rate: r, date, dosage });

  const header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(opdVisitId) } });
  const itemDate = date ? new Date(date) : header?.visitDate || null;
  if (date && Number.isNaN(itemDate.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
  if (itemDate) await assertOpdDateWithinHeader(opdVisitId, itemDate);

  const agg = await prisma.clinicPanelOpdBillingItem.aggregate({ where: { opdVisitId: Number(opdVisitId) }, _max: { sortOrder: true } });
  return prisma.clinicPanelOpdBillingItem.create({
    data: {
      opdVisitId: Number(opdVisitId), description: description.trim(), kind: MERGE_HEAD_KIND[mergeInto], groupInto: mergeInto,
      overridesLiveId: liveId, qty: q, rate: r, amount: q * r, date: itemDate, dosage: dosage?.trim() || null,
      sortOrder: (agg._max.sortOrder ?? -1) + 1,
    },
  });
}

// Deleting a live line — zero-amount marker, same as excludeLiveDetailItem.
async function excludePanelOpdLiveDetailItem(opdVisitId, liveId, { mergeInto }) {
  await assertOpdBillingNotClosed(opdVisitId);
  if (!liveId) throw Object.assign(new Error('liveId is required'), { status: 400 });
  if (!mergeInto || !MERGE_HEAD_KIND[mergeInto]) throw Object.assign(new Error('Invalid head'), { status: 400 });
  const existing = await prisma.clinicPanelOpdBillingItem.findFirst({ where: { opdVisitId: Number(opdVisitId), overridesLiveId: liveId } });
  if (existing) {
    return prisma.clinicPanelOpdBillingItem.update({ where: { id: existing.id }, data: { qty: 0, rate: 0, amount: 0, excluded: true } });
  }
  const agg = await prisma.clinicPanelOpdBillingItem.aggregate({ where: { opdVisitId: Number(opdVisitId) }, _max: { sortOrder: true } });
  return prisma.clinicPanelOpdBillingItem.create({
    data: {
      opdVisitId: Number(opdVisitId), description: mergeInto, kind: MERGE_HEAD_KIND[mergeInto], groupInto: mergeInto,
      overridesLiveId: liveId, excluded: true, qty: 0, rate: 0, amount: 0, sortOrder: (agg._max.sortOrder ?? -1) + 1,
    },
  });
}

async function deletePanelOpdBillingItem(itemId) {
  const item = await prisma.clinicPanelOpdBillingItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await assertOpdBillingNotClosed(item.opdVisitId);
  // Same rule as Admission: only manual adds — never the head rows.
  if (item.kind !== 'custom' && !item.groupInto) {
    throw Object.assign(new Error('Only manually added rows can be deleted'), { status: 400 });
  }
  await prisma.clinicPanelOpdBillingItem.delete({ where: { id: Number(itemId) } });
  return { deleted: true };
}

async function addPanelOpdBillingItemsBulk(opdVisitId, items) {
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(opdVisitId) } });
  if (!visit) throw Object.assign(new Error('Visit not found'), { status: 404 });
  await assertOpdBillingNotClosed(opdVisitId);
  if (!Array.isArray(items) || !items.length) throw Object.assign(new Error('No item selected'), { status: 400 });

  const header = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(opdVisitId) } });

  const agg = await prisma.clinicPanelOpdBillingItem.aggregate({
    where: { opdVisitId: Number(opdVisitId) },
    _max: { sortOrder: true },
  });
  let nextSort = (agg._max.sortOrder ?? -1) + 1;

  const dayOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const rows = items.map((it) => {
    const description = String(it.description || '').trim();
    const qty = Number(it.qty) || 1;
    const rate = Number(it.rate) || 0;
    if (!description) throw Object.assign(new Error('Description is required'), { status: 400 });
    const date = it.date ? new Date(it.date) : header?.visitDate || null;
    if (it.date && Number.isNaN(date.getTime())) throw Object.assign(new Error(`Date is not valid (${description})`), { status: 400 });
    if (date && header) {
      if (header.visitDate && dayOf(date) < dayOf(header.visitDate)) {
        throw Object.assign(new Error(`${description}: Date cannot be before the Visit Date`), { status: 400 });
      }
      if (header.billingDate && dayOf(date) > dayOf(header.billingDate)) {
        throw Object.assign(new Error(`${description}: Date cannot be after the Billing Date`), { status: 400 });
      }
    }
    const isGrouped = it.mergeInto && MERGE_HEAD_KIND[it.mergeInto];
    return {
      opdVisitId: Number(opdVisitId),
      description,
      kind: isGrouped ? MERGE_HEAD_KIND[it.mergeInto] : 'custom',
      groupInto: isGrouped ? it.mergeInto : null,
      qty,
      rate,
      amount: qty * rate,
      date,
      remarks: it.remarks?.trim() || null,
      dosage: it.dosage?.trim() || null,
      sortOrder: nextSort++,
    };
  });

  const firstSort = nextSort - rows.length;
  await prisma.clinicPanelOpdBillingItem.createMany({ data: rows });
  return prisma.clinicPanelOpdBillingItem.findMany({
    where: { opdVisitId: Number(opdVisitId), sortOrder: { gte: firstSort } },
    orderBy: { sortOrder: 'asc' },
  });
}

// ─── Panels > Parameter > Bill Head (Panel-only, separate from ClinicBillHead) ──

async function getPanelBillHeads() {
  return prisma.clinicPanelBillHead.findMany({
    include: { packageItems: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { id: 'desc' },
  });
}

// Manual-add combo in Panel Billing — active heads only, optional text filter.
async function searchPanelBillHeads(q) {
  const term = String(q || '').trim();
  return prisma.clinicPanelBillHead.findMany({
    where: {
      status: 'active',
      ...(term ? { description: { contains: term, mode: 'insensitive' } } : {}),
    },
    include: { packageItems: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { description: 'asc' },
    take: 30,
  });
}

async function createPanelBillHead({ description, kind }) {
  if (!description?.trim()) throw Object.assign(new Error('Name is required'), { status: 400 });
  const count = await prisma.clinicPanelBillHead.count();
  const headCode = `PBH${String(count + 1).padStart(3, '0')}`;
  return prisma.clinicPanelBillHead.create({
    data: {
      headCode,
      description: description.trim(),
      kind: kind === 'package' ? 'package' : 'simple',
    },
    include: { packageItems: true },
  });
}

async function updatePanelBillHead(id, { description, status }) {
  const head = await prisma.clinicPanelBillHead.findUnique({ where: { id: Number(id) } });
  if (!head) throw Object.assign(new Error('Head not found'), { status: 404 });
  return prisma.clinicPanelBillHead.update({
    where: { id: Number(id) },
    data: {
      ...(description !== undefined ? { description: description.trim() } : {}),
      ...(status !== undefined ? { status } : {}),
    },
    include: { packageItems: { orderBy: { sortOrder: 'asc' } } },
  });
}

async function deletePanelBillHead(id) {
  const head = await prisma.clinicPanelBillHead.findUnique({ where: { id: Number(id) } });
  if (!head) throw Object.assign(new Error('Head not found'), { status: 404 });
  await prisma.clinicPanelBillHead.delete({ where: { id: Number(id) } });
  return { deleted: true };
}

async function addPanelBillHeadItem(headId, { medicine, rate }) {
  const head = await prisma.clinicPanelBillHead.findUnique({ where: { id: Number(headId) } });
  if (!head) throw Object.assign(new Error('Head not found'), { status: 404 });
  if (!medicine?.trim()) throw Object.assign(new Error('Medicine name is required'), { status: 400 });
  const r = Number(rate);
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });

  const agg = await prisma.clinicPanelBillHeadItem.aggregate({
    where: { headId: Number(headId) },
    _max: { sortOrder: true },
  });

  return prisma.clinicPanelBillHeadItem.create({
    data: {
      headId: Number(headId),
      medicine: medicine.trim(),
      rate: r,
      sortOrder: (agg._max.sortOrder ?? -1) + 1,
    },
  });
}

async function deletePanelBillHeadItem(itemId) {
  const item = await prisma.clinicPanelBillHeadItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await prisma.clinicPanelBillHeadItem.delete({ where: { id: Number(itemId) } });
  return { deleted: true };
}

async function sumAdmissionRefunds(admissionId) {
  const agg = await prisma.clinicAdmissionDiscountRefund.aggregate({
    where: { admissionId: Number(admissionId) },
    _sum: { refundAmount: true },
  });
  return Number(agg._sum.refundAmount) || 0;
}

async function addAdmissionDiscountRefund(admissionId, {
  billAmount, receivedAmount, discountAmount, discountType, permissionBy, netBalance, refundAmount,
  createdByUserId, createdByName, voucherNo, discountVoucherNo,
}) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  // Refund can never exceed the money still held for this admission:
  // everything received minus every refund already paid out. Checked on the
  // server (not just the screen) so no refund voucher is ever created for
  // money that isn't there.
  const refund = Number(refundAmount) || 0;
  if (refund < 0) throw Object.assign(new Error('Refund amount cannot be negative'), { status: 400 });
  const detail = await getProvisionalBillDetail(admission.id);
  const refundable = Number(detail.balanceInfo.amountReceived) || 0; // already net of past refunds
  if (refund > refundable + 0.005) {
    throw Object.assign(new Error(
      `Refund ${refund.toFixed(2)} is too much — only ${refundable.toFixed(2)} is left to refund on this admission (Received less all earlier refunds).`,
    ), { status: 400 });
  }
  // The Discount field comes pre-filled with the current (latest) discount,
  // so re-saving it must not book that same discount again. Only the
  // increase over the previous discount gets a new discount voucher.
  const previous = await prisma.clinicAdmissionDiscountRefund.findFirst({
    where: { admissionId: Number(admissionId) },
    orderBy: { id: 'desc' },
    select: { discountAmount: true },
  });
  const previousDiscount = Number(previous?.discountAmount) || 0;

  const created = await prisma.clinicAdmissionDiscountRefund.create({
    data: {
      admissionId: Number(admissionId),
      billAmount: Number(billAmount) || 0,
      receivedAmount: Number(receivedAmount) || 0,
      discountAmount: Number(discountAmount) || 0,
      discountType: discountType === 'percent' ? 'percent' : 'amount',
      permissionBy: permissionBy?.trim() || null,
      netBalance: Number(netBalance) || 0,
      refundAmount: Number(refundAmount) || 0,
      voucherNo: voucherNo || null,
      discountVoucherNo: discountVoucherNo || null,
      createdByUserId: createdByUserId != null ? String(createdByUserId) : null,
      createdByName: createdByName || null,
    },
  });
  return {
    ...created,
    previousDiscount,
    admission: {
      admissionNo: admission.admissionNo,
      patientName: fullPatientName(admission.patientTitle, admission.patientName),
      patientCategory: admission.patientCategory,
    },
  };
}

async function patchDiscountRefundVoucherNos(id, { voucherNo, discountVoucherNo }) {
  return prisma.clinicAdmissionDiscountRefund.update({
    where: { id: Number(id) },
    data: {
      ...(voucherNo        != null ? { voucherNo }        : {}),
      ...(discountVoucherNo != null ? { discountVoucherNo } : {}),
    },
  });
}

const DISCHARGE_REASONS = ['treated', 'transfer', 'lama', 'expired', 'discharge_on_request'];

// ─── Discharge Certificate (from Discount & Refund Against Admission, once
// balance hits zero) ───────────────────────────────────────────────────────────
async function getDischargeCertificate(admissionId) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  const [roomCategory, bed, consultant, certificate] = await Promise.all([
    admission.roomCategoryId ? prisma.clinicRoomCategory.findUnique({ where: { id: admission.roomCategoryId } }) : null,
    admission.bedId ? prisma.clinicBed.findUnique({ where: { id: admission.bedId } }) : null,
    admission.consultantId ? prisma.clinicDoctor.findUnique({ where: { id: admission.consultantId }, select: { id: true, name: true } }) : null,
    prisma.clinicDischargeCertificate.findUnique({ where: { admissionId: Number(admissionId) } }),
  ]);

  return { admission, roomCategory, bed, consultant, certificate };
}

async function saveDischargeCertificate(admissionId, {
  diagnosis, reasonOfDischarge, furtherTreatmentNeeded, medicinePrescribed,
  dischargeMedicine, followUp, medicalOfficer, createdByUserId, createdByName,
  dischargeDate, changedAt,
}) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  // Panel file: Reason / Further Treatment / Medicine Prescribed aren't asked
  // (owner, 2026-10-23) — the reason column and the status-change log still
  // need one, so it's recorded as a normal "Patient Treated" discharge.
  const isPanel = admission.patientCategory === 'panel';
  if (isPanel) {
    if (!DISCHARGE_REASONS.includes(reasonOfDischarge)) reasonOfDischarge = 'treated';
    furtherTreatmentNeeded = null;
    medicinePrescribed = null;
  }
  if (!DISCHARGE_REASONS.includes(reasonOfDischarge)) {
    throw Object.assign(new Error('Reason of Discharge is required'), { status: 400 });
  }
  // Editable/mandatory — was always server "now" before, so a discharge
  // being entered late (or backdated on purpose) had no way to record the
  // actual discharge date; staff can now open it to any date, including
  // one in the past, but never before the patient was even admitted.
  if (!dischargeDate) throw Object.assign(new Error('Discharge Date is required'), { status: 400 });
  const parsedDischargeDate = new Date(dischargeDate);
  if (Number.isNaN(parsedDischargeDate.getTime())) {
    throw Object.assign(new Error('Discharge Date is not valid'), { status: 400 });
  }
  // Compared as PKT calendar days — the date-only Discharge Date parses to
  // 05:00 PKT, so comparing instants refused a same-day discharge for anyone
  // admitted later that morning.
  const pktDayOf = (d) => Math.floor((new Date(d).getTime() + 5 * 3600000) / 86400000);
  if (pktDayOf(parsedDischargeDate) < pktDayOf(admission.createdAt)) {
    throw Object.assign(new Error('Discharge Date cannot be before the Admission Date'), { status: 400 });
  }

  const data = {
    diagnosis: diagnosis?.trim() || null,
    reasonOfDischarge,
    furtherTreatmentNeeded: furtherTreatmentNeeded === 'yes' || furtherTreatmentNeeded === 'no' ? furtherTreatmentNeeded : null,
    medicinePrescribed: medicinePrescribed === 'yes' || medicinePrescribed === 'no' ? medicinePrescribed : null,
    dischargeMedicine: dischargeMedicine?.trim() || null,
    followUp: followUp?.trim() || null,
    medicalOfficer: medicalOfficer?.trim() || null,
    dischargeDate: parsedDischargeDate,
  };

  const saved = await prisma.clinicDischargeCertificate.upsert({
    where: { admissionId: Number(admissionId) },
    update: data,
    create: {
      admissionId: Number(admissionId),
      ...data,
      createdByUserId: createdByUserId != null ? String(createdByUserId) : null,
      createdByName: createdByName || null,
    },
  });

  // Saving the Discharge Certificate IS the discharge action now — it flips
  // the admission to 'discharge' and frees its bed (updateAdmissionStatus
  // already does both). "Discharge and Refund" no longer triggers this; it
  // only closes files that are already in 'discharge' status. Skip the flip
  // if the file was already closed — editing the certificate afterwards
  // (e.g. fixing a typo) shouldn't silently re-open a closed file.
  if (admission.status !== 'closed') {
    // updateAdmissionStatus requires a Reason for every real transition —
    // "Reason of Discharge" (validated above against DISCHARGE_REASONS) IS
    // that reason here, no separate prompt needed.
    await updateAdmissionStatus(admissionId, { status: 'discharge', reason: reasonOfDischarge, changedBy: createdByName || null, changedAt });
  }

  return saved;
}

// ─── Report > Discharge Certificate ────────────────────────────────────────────
async function getDischargeCertificateReport({ fromDate, toDate }) {
  const where = {};
  if (fromDate || toDate) {
    where.dischargeDate = {};
    if (fromDate) where.dischargeDate.gte = new Date(`${fromDate}T00:00:00`);
    if (toDate) where.dischargeDate.lte = new Date(`${toDate}T23:59:59`);
  }
  const certs = await prisma.clinicDischargeCertificate.findMany({ where, orderBy: { dischargeDate: 'desc' } });
  if (!certs.length) return [];

  const admissionIds = [...new Set(certs.map((c) => c.admissionId))];
  const admissions = await prisma.clinicAdmission.findMany({ where: { id: { in: admissionIds } } });
  const admById = {}; admissions.forEach((a) => { admById[a.id] = a; });

  const roomCategoryIds = [...new Set(admissions.map((a) => a.roomCategoryId).filter(Boolean))];
  const bedIds = [...new Set(admissions.map((a) => a.bedId).filter(Boolean))];
  const consultantIds = [...new Set(admissions.map((a) => a.consultantId).filter(Boolean))];
  const [roomCategories, beds, consultants] = await Promise.all([
    roomCategoryIds.length ? prisma.clinicRoomCategory.findMany({ where: { id: { in: roomCategoryIds } } }) : [],
    bedIds.length ? prisma.clinicBed.findMany({ where: { id: { in: bedIds } } }) : [],
    consultantIds.length ? prisma.clinicDoctor.findMany({ where: { id: { in: consultantIds } }, select: { id: true, name: true } }) : [],
  ]);
  const rcById = {}; roomCategories.forEach((r) => { rcById[r.id] = r; });
  const bedById = {}; beds.forEach((b) => { bedById[b.id] = b; });
  const consultantById = {}; consultants.forEach((c) => { consultantById[c.id] = c; });

  return certs.map((c) => {
    const admission = admById[c.admissionId] || null;
    return {
      id: c.id,
      admissionId: c.admissionId,
      admissionNo: admission?.admissionNo || '',
      patientTitle: admission?.patientTitle || '',
      patientName: admission?.patientName || '',
      ageYears: admission?.ageYears || 0,
      ageMonths: admission?.ageMonths || 0,
      ageDays: admission?.ageDays || 0,
      gender: admission?.gender || '',
      status: admission?.status || '',
      roomCategory: admission?.roomCategoryId ? rcById[admission.roomCategoryId]?.name || null : null,
      bed: admission?.bedId ? bedById[admission.bedId]?.name || null : null,
      consultant: admission?.consultantId ? consultantById[admission.consultantId]?.name || null : null,
      reasonOfDischarge: c.reasonOfDischarge,
      diagnosis: c.diagnosis,
      furtherTreatmentNeeded: c.furtherTreatmentNeeded,
      medicinePrescribed: c.medicinePrescribed,
      followUp: c.followUp,
      medicalOfficer: c.medicalOfficer,
      dischargeDate: c.dischargeDate,
    };
  });
}

// ─── Transactions > OT Register ───────────────────────────────────────────────
// Surgery Information and OT Register open only files admitted as Surgery
// (Admission / Admission Adjustment: General Admission vs Surgery).
function assertSurgeryFile(admission) {
  if (!admission.surgery) {
    throw Object.assign(new Error('This is a General Admission file — only Surgery files open here (select Surgery in Admission Adjustment)'), { status: 400 });
  }
}

async function getOtRegisterForAdmission(admissionNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });
  assertSurgeryFile(admission);

  // Every OT entry of this admission (newest first) — the screen lists them
  // with Edit; a new Save adds another surgery instead of overwriting the
  // latest. Imported rows that only carry the Admission # count too.
  const otRegisters = await prisma.clinicOtRegister.findMany({
    where: { OR: [{ admissionId: admission.id }, { admissionId: null, admissionNo: admission.admissionNo }] },
    orderBy: [{ surgeryDateTime: 'desc' }, { id: 'desc' }],
  });

  return { admission, otRegister: otRegisters[0] || null, otRegisters };
}

// ─── Appointment ───────────────────────────────────────────────────────────────
function opdVisitConsultantNames(visit) {
  return [...new Set((visit.doctors || []).map(d => d.doctor?.name).filter(Boolean))].join(', ');
}

async function searchSlipsForAppointment({ q, fromDate, toDate } = {}) {
  const term = String(q || '').trim();
  const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  // From/To picked on the lookup (defaults to the last 3 months there). With
  // no dates at all, fall back to the last 90 days so the search stays bounded.
  //
  // createdAt is a Postgres "timestamp without time zone" column (naive
  // PKT wall-clock value) — the range is compared in raw SQL on its calendar
  // date instead of a JS Date, avoiding the Prisma/JS-Date-vs-naive-column
  // skew already found and fixed elsewhere in this file (see getPatientVisits).
  // Legacy-migrated rows (serialNo "LEGACY-<id>") are never bookable slips.
  const params = [];
  const conds = [`"serialNo" NOT LIKE 'LEGACY-%'`];
  if (isYmd(fromDate)) { params.push(fromDate); conds.push(`"createdAt"::date >= $${params.length}::date`); }
  if (isYmd(toDate))   { params.push(toDate);   conds.push(`"createdAt"::date <= $${params.length}::date`); }
  if (!isYmd(fromDate) && !isYmd(toDate)) conds.push(`"createdAt" >= (NOW() - INTERVAL '90 days')`);
  if (term) {
    params.push(`%${term}%`);
    conds.push(`("serialNo" ILIKE $${params.length} OR "patientName" ILIKE $${params.length})`);
  }
  return prisma.$queryRawUnsafe(`
    SELECT id, "serialNo", "patientName", department, "createdAt"
    FROM "ClinicOpdVisit"
    WHERE ${conds.join(' AND ')}
    ORDER BY "createdAt" DESC
    LIMIT 300
  `, ...params);
}

async function getAppointmentForSlip(slipNo) {
  const visit = await prisma.clinicOpdVisit.findFirst({
    where: { serialNo: { equals: String(slipNo).trim(), mode: 'insensitive' } },
    include: { doctors: { include: { doctor: true } } },
  });
  if (!visit) throw Object.assign(new Error('No record found for this Slip #'), { status: 404 });

  const appointment = await prisma.clinicAppointment.findFirst({
    where: { slipNo: visit.serialNo },
    orderBy: { id: 'desc' },
  });

  return {
    visit: {
      serialNo: visit.serialNo,
      patientName: fullPatientName(visit.patientType, visit.patientName),
      antenatalNo: visit.antenatalNo,
      phoneNo: visit.phoneNo,
      consultantName: opdVisitConsultantNames(visit),
    },
    appointment,
  };
}

async function saveAppointment(payload) {
  const slipNo = String(payload.slipNo || '').trim();
  if (!slipNo) throw Object.assign(new Error('Slip # is required'), { status: 400 });

  const visit = await prisma.clinicOpdVisit.findFirst({
    where: { serialNo: { equals: slipNo, mode: 'insensitive' } },
    include: { doctors: { include: { doctor: true } } },
  });
  if (!visit) throw Object.assign(new Error('No record found for this Slip #'), { status: 404 });

  const data = {
    slipNo: visit.serialNo,
    opdVisitId: visit.id,
    patientName: fullPatientName(visit.patientType, visit.patientName),
    antenatalNo: visit.antenatalNo || null,
    consultantName: opdVisitConsultantNames(visit) || null,
    nextAppointmentDate: payload.nextAppointmentDate ? new Date(payload.nextAppointmentDate) : null,
    phoneNo: payload.phoneNo?.trim() || null,
    createdByUserId: payload.createdByUserId != null ? String(payload.createdByUserId) : null,
    createdByName: payload.createdByName || null,
  };

  // One appointment record per slip — saving again updates it instead of
  // piling up duplicates for the same slip.
  const existing = await prisma.clinicAppointment.findFirst({ where: { slipNo: visit.serialNo } });
  if (existing) {
    return prisma.clinicAppointment.update({ where: { id: existing.id }, data });
  }
  return prisma.clinicAppointment.create({ data });
}

// ─── Reports > Appointment Register ───────────────────────────────────────────
async function getAppointmentReport({ dateType, date }) {
  const dt = date ? new Date(date + 'T00:00:00') : new Date();
  const dayStart = new Date(dt); dayStart.setHours(0, 0, 0, 0);
  const dayEnd   = new Date(dt); dayEnd.setHours(23, 59, 59, 999);

  let appointments;
  if (dateType === 'nextVisit') {
    appointments = await prisma.clinicAppointment.findMany({
      where: { nextAppointmentDate: { gte: dayStart, lte: dayEnd } },
      orderBy: { slipNo: 'asc' },
    });
  } else if (dateType === 'entry') {
    appointments = await prisma.clinicAppointment.findMany({
      where: { createdAt: { gte: dayStart, lte: dayEnd } },
      orderBy: { slipNo: 'asc' },
    });
  } else {
    // 'lastVisit' — filter by the linked OPD visit's own createdAt.
    const visitsThatDay = await prisma.clinicOpdVisit.findMany({
      where: { createdAt: { gte: dayStart, lte: dayEnd } },
      select: { id: true },
    });
    const visitIds = visitsThatDay.map(v => v.id);
    appointments = visitIds.length
      ? await prisma.clinicAppointment.findMany({ where: { opdVisitId: { in: visitIds } }, orderBy: { slipNo: 'asc' } })
      : [];
  }

  // "Last Visit" is shown as a column regardless of which date type was
  // filtered on, so always resolve the linked visit's createdAt.
  const opdVisitIds = [...new Set(appointments.map(a => a.opdVisitId).filter(Boolean))];
  const visits = opdVisitIds.length
    ? await prisma.clinicOpdVisit.findMany({ where: { id: { in: opdVisitIds } }, select: { id: true, createdAt: true } })
    : [];
  const visitById = Object.fromEntries(visits.map(v => [v.id, v]));

  const rows = appointments.map(a => ({
    id: a.id,
    slipNo: a.slipNo,
    patientName: a.patientName,
    consultantName: a.consultantName,
    lastVisitDate: a.opdVisitId ? (visitById[a.opdVisitId]?.createdAt || null) : null,
    nextAppointmentDate: a.nextAppointmentDate,
    phoneNo: a.phoneNo,
    createdByName: a.createdByName,
  }));

  return { rows, total: { count: rows.length } };
}

// ─── Birth Certificate ─────────────────────────────────────────────────────────
async function getBirthCertificateForAdmission(admissionNo, sequenceNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });

  const seq = Number(sequenceNo) || 1;
  const [birthCertificate, surgeryInfo] = await Promise.all([
    prisma.clinicBirthCertificate.findUnique({
      where: { admissionId_sequenceNo: { admissionId: admission.id, sequenceNo: seq } },
    }),
    prisma.clinicSurgeryInformation.findUnique({ where: { admissionId: admission.id }, select: { surgeryTypeId: true } }),
  ]);
  // Mode of Delivery (owner, 2026-10-29) comes from the admission's surgery —
  // Surgery Information first, else the surgery ticked on the admission.
  const surgeryTypeId = surgeryInfo?.surgeryTypeId || (admission.surgery ? admission.surgeryTypeId : null);
  const surgeryType = surgeryTypeId
    ? await prisma.clinicSurgeryType.findUnique({ where: { id: surgeryTypeId }, select: { id: true, code: true, name: true } })
    : null;

  return { admission, birthCertificate, surgeryType };
}

async function saveBirthCertificate(admissionId, payload) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  const seq = Number(payload.sequenceNo) || 1;
  const data = {
    admissionNo: admission.admissionNo,
    motherName: payload.motherName?.trim() || '',
    fatherName: payload.fatherName?.trim() || null,
    address: payload.address?.trim() || null,
    bloodGroup: payload.bloodGroup || null,
    birthTime: payload.birthTime ? new Date(payload.birthTime) : null,
    weight: payload.weight ? Number(payload.weight) : null,
    gender: payload.gender || null,
    remarks: payload.remarks?.trim() || null,
    createdByUserId: payload.createdByUserId != null ? String(payload.createdByUserId) : null,
    createdByName: payload.createdByName || null,
  };

  return prisma.clinicBirthCertificate.upsert({
    where: { admissionId_sequenceNo: { admissionId: Number(admissionId), sequenceNo: seq } },
    update: data,
    create: { admissionId: Number(admissionId), sequenceNo: seq, ...data },
  });
}

// ─── Reports > Birth Certificate Report ───────────────────────────────────────
async function getBirthCertificateReport({ fromDate, toDate }) {
  const where = {};
  const fromDt = fromDate ? new Date(fromDate + 'T00:00:00') : null;
  const toDt   = toDate   ? new Date(toDate   + 'T23:59:59') : null;
  if (fromDt || toDt) {
    where.birthTime = {};
    if (fromDt) where.birthTime.gte = fromDt;
    if (toDt)   where.birthTime.lte = toDt;
  }

  const rows = await prisma.clinicBirthCertificate.findMany({ where, orderBy: { birthTime: 'asc' } });
  return {
    rows: rows.map(r => ({
      id: r.id,
      admissionNo: r.admissionNo,
      motherName: r.motherName,
      fatherName: r.fatherName,
      address: r.address,
      birthTime: r.birthTime,
      gender: r.gender,
      weight: r.weight,
      bloodGroup: r.bloodGroup,
    })),
    total: { count: rows.length },
  };
}

// ─── Reports > Birth Certificate — Bulk Excel Import ──────────────────────────
async function importBirthCertificates(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error('No rows found'), { status: 400 });

  const admissionNos = [...new Set(rows.map(r => String(r.admitNo || '').trim()).filter(Boolean))];
  const admissions = admissionNos.length
    ? await prisma.clinicAdmission.findMany({ where: { admissionNo: { in: admissionNos } }, orderBy: { id: 'desc' } })
    : [];
  const admByNo = {};
  admissions.forEach(a => { if (!admByNo[a.admissionNo]) admByNo[a.admissionNo] = a; });

  const result = { inserted: 0, linkedToExistingAdmission: 0, missingAdmitNo: 0, invalidDate: 0 };

  for (const r of rows) {
    const admissionNo = String(r.admitNo || '').trim();
    if (!admissionNo) { result.missingAdmitNo++; continue; }
    const admission = admByNo[admissionNo] || null;

    const birthTime = r.dateOfBirth ? new Date(r.dateOfBirth) : null;
    if (!birthTime || Number.isNaN(birthTime.getTime())) { result.invalidDate++; continue; }

    // A bulk-imported row has no admission-form sequence to key off of — each
    // import just appends a new record instead of upserting by sequence #.
    // When linked to a real admission that already has a certificate (e.g.
    // created via the entry form), the unique (admissionId, sequenceNo)
    // constraint means sequenceNo 1 is taken — bump to the next free slot.
    let seq = 1;
    if (admission) {
      const existing = await prisma.clinicBirthCertificate.findMany({
        where: { admissionId: admission.id }, select: { sequenceNo: true },
      });
      if (existing.length) seq = Math.max(...existing.map(e => e.sequenceNo)) + 1;
    }

    await prisma.clinicBirthCertificate.create({
      data: {
        admissionId: admission?.id || null,
        admissionNo,
        sequenceNo: seq,
        motherName: r.motherName?.trim() || '',
        fatherName: r.fatherName?.trim() || null,
        address: r.address?.trim() || null,
        bloodGroup: r.bloodGroup?.trim() || null,
        birthTime,
        weight: r.weight ? Number(r.weight) : null,
        gender: r.gender?.trim().toLowerCase() || null,
      },
    });
    result.inserted++;
    if (admission) result.linkedToExistingAdmission++;
  }

  return result;
}

const OT_ANAESTHESIA_TYPES = ['General', 'Spinal', 'Local'];

async function saveOtRegister(admissionId, payload) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  assertSurgeryFile(admission);
  if (!payload.surgeryDateTime) throw Object.assign(new Error('Surgery Date and Time is required'), { status: 400 });
  // Anaesthesia Type (owner, 2026-12-12; migration 101): General / Spinal /
  // Local, required once an Anaesthesiologist is picked; none without one.
  const anaesthesiologistId = payload.anaesthesiologistId ? Number(payload.anaesthesiologistId) : null;
  const anaesthesiaType = anaesthesiologistId ? (OT_ANAESTHESIA_TYPES.find((t) => t.toLowerCase() === String(payload.anaesthesiaType || '').trim().toLowerCase()) || null) : null;
  if (anaesthesiologistId && !anaesthesiaType) {
    throw Object.assign(new Error('Choose the Anaesthesia Type — General, Spinal or Local'), { status: 400 });
  }

  const data = {
    admissionNo: admission.admissionNo,
    patientName: fullPatientName(admission.patientTitle, admission.patientName),
    patientCategory: admission.patientCategory || 'private',
    surgeryDateTime: new Date(payload.surgeryDateTime),
    anaesthesiologistId,
    anaesthesiologistOnCall: Boolean(payload.anaesthesiologistOnCall),
    anaesthesiaType,
    surgeon1Id: payload.surgeon1Id ? Number(payload.surgeon1Id) : null,
    surgeon1OnCall: Boolean(payload.surgeon1OnCall),
    surgeon2Id: payload.surgeon2Id ? Number(payload.surgeon2Id) : null,
    surgeon2OnCall: Boolean(payload.surgeon2OnCall),
    tech1Id: payload.tech1Id ? Number(payload.tech1Id) : null,
    tech1OnCall: Boolean(payload.tech1OnCall),
    tech2Id: payload.tech2Id ? Number(payload.tech2Id) : null,
    tech2OnCall: Boolean(payload.tech2OnCall),
    surgeryTypeId: payload.surgeryTypeId ? Number(payload.surgeryTypeId) : null,
    useBlood: Boolean(payload.useBlood),
    bloodType: payload.useBlood ? (payload.bloodType || null) : null,
    bloodQty: payload.useBlood && payload.bloodQty ? Number(payload.bloodQty) : null,
    createdByUserId: payload.createdByUserId != null ? String(payload.createdByUserId) : null,
    createdByName: payload.createdByName || null,
  };

  if (payload.id) {
    // Edit — only an entry that belongs to this admission (or an imported
    // one carrying its Admission #); the creator stamp stays the original.
    const existing = await prisma.clinicOtRegister.findUnique({ where: { id: Number(payload.id) } });
    if (!existing || (existing.admissionId !== admission.id && !(existing.admissionId == null && existing.admissionNo === admission.admissionNo))) {
      throw Object.assign(new Error('This OT entry does not belong to this admission'), { status: 400 });
    }
    const { createdByUserId, createdByName, ...editData } = data; // eslint-disable-line no-unused-vars
    return prisma.clinicOtRegister.update({ where: { id: existing.id }, data: { ...editData, admissionId: admission.id } });
  }
  return prisma.clinicOtRegister.create({ data: { admissionId: Number(admissionId), ...data } });
}

// ─── Reports > OT Register Report ─────────────────────────────────────────────
const OT_CATEGORY_ORDER = ['private', 'panel', 'staff', 'cc', 'complementary'];

async function getOtRegisterReport({ fromDate, toDate, patientType, anaesthesiologistId, surgeonId, techId, surgeryTypeId, anaesthesiaType }) {
  // Anaesthesia Type filter (owner, 2026-12-12): General / Spinal / Local —
  // OT Register entries by their own type, Surgery Information by its
  // anesthesiaType; entries without one ("—") don't match a type.
  const wantType = OT_ANAESTHESIA_TYPES.find((t) => t.toLowerCase() === String(anaesthesiaType || '').trim().toLowerCase()) || null;
  // surgeryDateTime/operationDateTime are Postgres "timestamp without time
  // zone" columns (naive PKT wall-clock values) — filtering them via Prisma
  // `where: { field: { gte/lte: new Date(...) } } }` silently shifts the
  // window by the Node process's UTC offset (5h on a PKT-timezone machine),
  // the same class of bug already fixed in getPatientVisits/
  // getAdmissionWiseReport this session. Fixed here the same way: fetch a
  // generously-buffered candidate set via Prisma, then narrow to the exact
  // window with a raw SQL comparison against plain date strings (no JS Date
  // involved).
  const where = {};
  const fromDt = fromDate ? new Date(fromDate + 'T00:00:00') : null;
  const toDt   = toDate   ? new Date(toDate   + 'T23:59:59') : null;
  if (fromDt || toDt) {
    const bufFrom = fromDt ? new Date(fromDt) : new Date(toDt);
    bufFrom.setDate(bufFrom.getDate() - 1);
    const bufTo = toDt ? new Date(toDt) : new Date(fromDt);
    bufTo.setDate(bufTo.getDate() + 1);
    where.surgeryDateTime = { gte: bufFrom, lte: bufTo };
  }

  // Each lookup filters independently (AND across fields); Surgeon/Tech each
  // match either of their two slots on a register entry (OR within the field).
  const andConditions = [];
  if (anaesthesiologistId) andConditions.push({ anaesthesiologistId: Number(anaesthesiologistId) });
  if (surgeonId) andConditions.push({ OR: [{ surgeon1Id: Number(surgeonId) }, { surgeon2Id: Number(surgeonId) }] });
  if (techId) andConditions.push({ OR: [{ tech1Id: Number(techId) }, { tech2Id: Number(techId) }] });
  if (surgeryTypeId) andConditions.push({ surgeryTypeId: Number(surgeryTypeId) });
  if (wantType) andConditions.push({ anaesthesiaType: wantType });
  if (andConditions.length) where.AND = andConditions;
  if (patientType && patientType !== 'ALL') where.patientCategory = patientType;

  let otRows = await prisma.clinicOtRegister.findMany({ where, orderBy: { surgeryDateTime: 'asc' } });
  if (fromDate && toDate) {
    const preciseOtIds = await prisma.$queryRawUnsafe(`
      SELECT id FROM "ClinicOtRegister" WHERE "surgeryDateTime" BETWEEN $1::timestamp AND $2::timestamp
    `, `${fromDate} 00:00:00`, `${toDate} 23:59:59`);
    const idSet = new Set(preciseOtIds.map((r) => r.id));
    otRows = otRows.filter((r) => idSet.has(r.id));
  }

  // Also pull staffing (Anaesthesiologist/Consultant/RMO/Tech) entered via
  // Surgery/Procedure Information — that screen never creates a
  // ClinicOtRegister row of its own (its "items" side is a separate GD/GIN
  // requisition flow, deliberately untouched here), so without this an
  // admission's OT staffing would only ever show up if someone ALSO
  // manually filled the OT Register form for the same surgery. Skips any
  // admission that already has a real ClinicOtRegister row, so the same
  // surgery never lists twice.
  const siWhere = {};
  if (fromDt || toDt) {
    const bufFrom = fromDt ? new Date(fromDt) : new Date(toDt);
    bufFrom.setDate(bufFrom.getDate() - 1);
    const bufTo = toDt ? new Date(toDt) : new Date(fromDt);
    bufTo.setDate(bufTo.getDate() + 1);
    siWhere.operationDateTime = { gte: bufFrom, lte: bufTo };
  }
  if (surgeryTypeId) siWhere.surgeryTypeId = Number(surgeryTypeId);
  if (wantType) siWhere.anesthesiaType = wantType;
  if (anaesthesiologistId) siWhere.anesthesistId = Number(anaesthesiologistId);
  if (surgeonId) siWhere.consultantIds = { has: Number(surgeonId) };
  if (techId) siWhere.techIds = { has: Number(techId) };
  const alreadyRegisteredAdmissionIds = new Set(otRows.map(r => r.admissionId).filter(Boolean));

  let surgInfoRows = await prisma.clinicSurgeryInformation.findMany({
    where: siWhere,
    include: { admission: { select: { admissionNo: true, patientTitle: true, patientName: true, patientCategory: true } } },
    orderBy: { operationDateTime: 'asc' },
  });
  if (fromDate && toDate) {
    const preciseSiIds = await prisma.$queryRawUnsafe(`
      SELECT id FROM "ClinicSurgeryInformation" WHERE "operationDateTime" BETWEEN $1::timestamp AND $2::timestamp
    `, `${fromDate} 00:00:00`, `${toDate} 23:59:59`);
    const siIdSet = new Set(preciseSiIds.map((r) => r.id));
    surgInfoRows = surgInfoRows.filter((r) => siIdSet.has(r.id));
  }
  const surgInfoFiltered = surgInfoRows.filter(r =>
    r.admission &&
    !alreadyRegisteredAdmissionIds.has(r.admissionId) &&
    (!patientType || patientType === 'ALL' || r.admission.patientCategory === patientType)
  );

  if (!otRows.length && !surgInfoFiltered.length) return { groups: [], total: { count: 0 } };

  const doctorIds = [...new Set([
    ...otRows.flatMap(r => [r.anaesthesiologistId, r.surgeon1Id, r.surgeon2Id, r.tech1Id, r.tech2Id]),
    ...surgInfoFiltered.flatMap(r => [r.anesthesistId, ...r.consultantIds, ...r.rmoIds, ...r.techIds]),
  ].filter(Boolean))];
  const surgeryTypeIds = [...new Set([
    ...otRows.map(r => r.surgeryTypeId),
    ...surgInfoFiltered.map(r => r.surgeryTypeId),
  ].filter(Boolean))];

  const [doctors, surgeryTypes] = await Promise.all([
    doctorIds.length ? prisma.clinicDoctor.findMany({ where: { id: { in: doctorIds } }, select: { id: true, name: true } }) : [],
    surgeryTypeIds.length ? prisma.clinicSurgeryType.findMany({ where: { id: { in: surgeryTypeIds } } }) : [],
  ]);
  const docById = Object.fromEntries(doctors.map(d => [d.id, d]));
  const stById  = Object.fromEntries(surgeryTypes.map(s => [s.id, s]));
  const nameOf = (id) => (id ? (docById[id]?.name || null) : null);
  const namesOf = (ids) => (ids || []).map(nameOf).filter(Boolean).join(', ') || null;

  const otMapped = otRows.map(r => ({
    id: r.id,
    source: 'ot-register',
    admissionNo: r.admissionNo,
    patientName: r.patientName,
    patientCategory: r.patientCategory,
    description: r.surgeryTypeId ? (stById[r.surgeryTypeId]?.name || '') : '',
    surgeryDate: r.surgeryDateTime,
    anaesthesiologist: nameOf(r.anaesthesiologistId),
    anaesthesiaType: r.anaesthesiaType || null,
    surgeon1: nameOf(r.surgeon1Id),
    surgeon2: nameOf(r.surgeon2Id),
    rmo: null,
    tech1: nameOf(r.tech1Id),
    tech2: nameOf(r.tech2Id),
    createdAt: r.createdAt,
  }));

  // Surgery/Procedure Information stores consultants/RMOs/techs as arrays
  // (no fixed "1st/2nd" slots like OT Register) — first two consultants/
  // techs fill the surgeon1/2 and tech1/2 display slots to match the OT
  // Register table's own column layout; any beyond that get folded into
  // slot 2 as extra comma-joined names rather than silently dropped.
  const siMapped = surgInfoFiltered.map(r => {
    const consultantNames = (r.consultantIds || []).map(nameOf).filter(Boolean);
    const techNames = (r.techIds || []).map(nameOf).filter(Boolean);
    return {
      id: `si_${r.id}`,
      source: 'surgery-info',
      admissionNo: r.admission.admissionNo,
      patientName: fullPatientName(r.admission.patientTitle, r.admission.patientName),
      patientCategory: r.admission.patientCategory,
      description: r.surgeryTypeId ? (stById[r.surgeryTypeId]?.name || '') : '',
      surgeryDate: r.operationDateTime,
      anaesthesiologist: nameOf(r.anesthesistId),
      anaesthesiaType: r.anesthesiaType && r.anesthesiaType !== 'None' ? r.anesthesiaType : null,
      surgeon1: consultantNames[0] || null,
      surgeon2: consultantNames.slice(1).join(', ') || null,
      rmo: namesOf(r.rmoIds),
      tech1: techNames[0] || null,
      tech2: techNames.slice(1).join(', ') || null,
      createdAt: r.createdAt,
    };
  });

  const rows = [...otMapped, ...siMapped].sort((a, b) => new Date(a.surgeryDate) - new Date(b.surgeryDate));

  const groups = [];
  const seenCats = new Set(rows.map(r => r.patientCategory));
  const orderedCats = [...OT_CATEGORY_ORDER.filter(c => seenCats.has(c)), ...[...seenCats].filter(c => !OT_CATEGORY_ORDER.includes(c))];
  for (const cat of orderedCats) {
    const catRows = rows.filter(r => r.patientCategory === cat);
    groups.push({ category: cat, rows: catRows, count: catRows.length });
  }

  return { groups, total: { count: rows.length } };
}

// ─── Reports > OT Register — Bulk Excel Import ────────────────────────────────
function normName(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' '); }

async function importOtRegister(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error('No rows found'), { status: 400 });

  const admissionNos = [...new Set(rows.map(r => String(r.admitNo || '').trim()).filter(Boolean))];
  const admissions = admissionNos.length
    ? await prisma.clinicAdmission.findMany({ where: { admissionNo: { in: admissionNos } }, orderBy: { id: 'desc' } })
    : [];
  // Last (most recent) admission wins if an admission # was ever reused.
  const admByNo = {};
  admissions.forEach(a => { if (!admByNo[a.admissionNo]) admByNo[a.admissionNo] = a; });

  const allDoctors = await prisma.clinicDoctor.findMany({ select: { id: true, name: true } });
  const docByName = {};
  allDoctors.forEach(d => { docByName[normName(d.name)] = d; });
  function findDoctor(name) {
    const n = normName(name);
    return n ? (docByName[n] || null) : null;
  }

  let surgeryTypes = await prisma.clinicSurgeryType.findMany();
  const stByName = {};
  surgeryTypes.forEach(s => { stByName[normName(s.name)] = s; });
  let stCount = surgeryTypes.length;
  async function findOrCreateSurgeryType(name) {
    const n = normName(name);
    if (!n) return null;
    if (stByName[n]) return stByName[n];
    stCount += 1;
    const created = await prisma.clinicSurgeryType.create({
      data: { code: `SU${String(stCount).padStart(3, '0')}`, name: String(name).trim() },
    });
    stByName[n] = created;
    return created;
  }

  const result = { inserted: 0, linkedToExistingAdmission: 0, missingAdmitNo: 0, invalidDate: 0, doctorsNotMatched: 0, surgeryTypesCreated: 0 };

  for (const r of rows) {
    const admissionNo = String(r.admitNo || '').trim();
    if (!admissionNo) { result.missingAdmitNo++; continue; }
    // Historical rows are kept even when there's no matching ClinicAdmission —
    // admissionNo/patientName/patientCategory are stored directly either way,
    // linking to the real admission only when one exists.
    const admission = admByNo[admissionNo] || null;

    const surgeryDateTime = r.opDate ? new Date(r.opDate) : null;
    if (!surgeryDateTime || Number.isNaN(surgeryDateTime.getTime())) { result.invalidDate++; continue; }

    let surgeryTypeId = null;
    if (r.description?.trim()) {
      const existed = Boolean(stByName[normName(r.description)]);
      const st = await findOrCreateSurgeryType(r.description);
      if (!existed && st) result.surgeryTypesCreated++;
      surgeryTypeId = st?.id || null;
    }

    const nameFields = [
      ['anaesthesiologistId', r.anaesthetic],
      ['surgeon1Id', r.surgeon1],
      ['surgeon2Id', r.surgeon2],
      ['tech1Id', r.tech1],
      ['tech2Id', r.tech2],
    ];
    const resolved = {};
    for (const [key, name] of nameFields) {
      const doc = findDoctor(name);
      resolved[key] = doc?.id || null;
      if (name?.trim() && !doc) result.doctorsNotMatched++;
    }

    await prisma.clinicOtRegister.create({
      data: {
        admissionId: admission?.id || null,
        admissionNo,
        patientName: admission ? fullPatientName(admission.patientTitle, admission.patientName) : (r.patName?.trim() || ''),
        patientCategory: admission?.patientCategory || 'private',
        surgeryDateTime,
        surgeryTypeId,
        ...resolved,
      },
    });
    if (admission) result.linkedToExistingAdmission++;
    result.inserted++;
  }

  return result;
}

// Admission form's Admission # field — real-time duplicate check as the user
// types, before they even hit Save (createAdmission below rejects the actual
// duplicate at save time; this is just the early warning for the UI).
async function checkAdmissionNoDuplicate(admissionNo) {
  const no = String(admissionNo || '').trim();
  if (!no) return { exists: false };
  const existing = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: no },
    select: { patientName: true },
  });
  return existing ? { exists: true, patientName: existing.patientName } : { exists: false };
}

async function createAdmission(data, actor = null) {
  await assertSerialNoAvailable(data.serialNo, { admissionNo: data.admissionNo, patientName: data.patientName });
  const admissionNo = data.admissionNo?.trim();
  if (admissionNo) {
    const existing = await prisma.clinicAdmission.findFirst({
      where: { admissionNo },
      select: { patientName: true },
    });
    if (existing) {
      throw Object.assign(
        new Error(`Admission # ${admissionNo} already exists (Patient: ${existing.patientName})`),
        { status: 400 }
      );
    }
  }
  const back = resolveBackDate(data.backDate);
  // Blank Slip # / Admission # — the next numbers from the locked counters,
  // taken in the same save (numbering.service.js).
  const admission = await numbering.withNumbers([
    { kind: 'admission', typed: admissionNo },
    { kind: 'slip', typed: data.serialNo },
  ], { actor, usedFor: `Admission — ${data.patientName?.trim() || ''}` }, (nums, tx) => tx.clinicAdmission.create({
    data: {
      ...(back ? { createdAt: back } : {}),
      serialNo:          nums.slip,
      admissionNo:       nums.admission,
      mrNo:              data.mrNo ? Number(data.mrNo) : null,
      arrivedSlipNo:     data.arrivedSlipNo?.trim() || null,
      patientTitle:      data.patientTitle || 'Mr',
      patientCategory:   data.patientCategory || 'private',
      patientName:       data.patientName?.trim() || '',
      relationType:      data.relationType || null,
      relationName:      data.relationName?.trim() || null,
      ageYears:          data.ageYears ? Number(data.ageYears) : 0,
      ageMonths:         data.ageMonths ? Number(data.ageMonths) : 0,
      ageDays:           data.ageDays ? Number(data.ageDays) : 0,
      gender:            data.gender || 'male',
      address:           data.address?.trim() || null,
      phoneNo:           data.phoneNo?.trim() || null,
      arrivedUnderRmo:   data.arrivedUnderRmo?.trim() || null,
      consultantId:      data.consultantId ? Number(data.consultantId) : null,
      referredBy:        data.referredBy?.trim() || null,
      authorityLetter:   Boolean(data.authorityLetter),
      responsibleParty:  data.responsibleParty?.trim() || null,
      previousAdmission: data.previousAdmission?.trim() || null,
      advancePayment:    data.advancePayment ? Number(data.advancePayment) : null,
      roomCategoryId:    data.roomCategoryId ? Number(data.roomCategoryId) : null,
      bedId:             data.bedId ? Number(data.bedId) : null,
      surgery:           Boolean(data.surgery),
      surgeryTypeId:     data.surgeryTypeId ? Number(data.surgeryTypeId) : null,
      referralPatient:   Boolean(data.referralPatient),
      referralNote:      data.referralNote?.trim() || null,
      antenatal:         Boolean(data.antenatal),
      antenatalNo:       data.antenatalNo?.trim() || null,
      panelCompanyId:    data.panelCompanyId ? Number(data.panelCompanyId) : null,
      panelEmployeeId:   data.panelEmployeeId ? Number(data.panelEmployeeId) : null,
      panelDependentId:  data.panelDependentId ? Number(data.panelDependentId) : null,
      ...creatorOf(actor, data.createdByUserId, data.createdByName),
    },
  }));
  if (admission.bedId) {
    await prisma.clinicBed.update({
      where: { id: admission.bedId },
      data: { status: 'occupied', vacatedAt: null },
    });
  }
  // The Arrived Slip #'s panel visit comes onto this bill — only when it is of
  // the admission's own day (owner, 2027-01-02; was: the 7-day popup's ticked
  // visits). Any other slip sent is left where it is and said; older visits
  // come with Panels → Transaction → Slip Transfer. None sent = none. Never
  // fails the admission's save.
  let arrivedSlips = null;
  const sentSlips = [...new Set((Array.isArray(data.linkVisitSlips) ? data.linkVisitSlips : []).map((x) => String(x || '').trim()).filter(Boolean))];
  if (sentSlips.length) {
    const viaTransfer = 'bring it with Panels → Transaction → Slip Transfer';
    try {
      const av = await arrivedVisitOfAdmissionDay(admission);
      const ok = sentSlips.filter((no) => av.allowed.has(no));
      arrivedSlips = ok.length
        ? await linkVisitsToAdmission(admission, ok, { clearOpdBillIds: Array.isArray(data.clearOpdBillIds) ? data.clearOpdBillIds : [] })
        : { linked: [], skipped: [], medicine: [], removedOpdBills: [], clearedOpdBills: [] };
      for (const no of sentSlips.filter((x) => !av.allowed.has(x))) {
        const ofArrived = av.members.some((m) => m.serialNo === no);
        arrivedSlips.skipped.push({ slipNo: no, why: ofArrived && av.day
          ? `is of ${av.day}, not the admission's day — ${viaTransfer}`
          : `is not the Arrived Slip's visit of the admission's day — ${viaTransfer}` });
      }
    } catch (e) {
      console.warn('[admission] OPD visit link failed', admission.admissionNo, e.message);
      arrivedSlips = { linked: [], skipped: sentSlips.map((no) => ({ slipNo: no, why: `could not be added (${e.message}) — ${viaTransfer}` })), medicine: [], removedOpdBills: [], clearedOpdBills: [] };
    }
  }
  return arrivedSlips ? { ...admission, arrivedSlips } : admission;
}

async function getAvailableBeds(roomCategoryId, excludeAdmissionId) {
  const where = { status: 'active', bedId: { not: null } };
  if (excludeAdmissionId) where.id = { not: Number(excludeAdmissionId) };
  const activeBedIds = await prisma.clinicAdmission.findMany({
    where,
    select: { bedId: true },
  });
  const occupiedIds = activeBedIds.map((r) => r.bedId).filter(Boolean);
  return prisma.clinicBed.findMany({
    where: {
      roomCategoryId: Number(roomCategoryId),
      status: { not: 'not_working' },
      id: { notIn: occupiedIds.length > 0 ? occupiedIds : [-1] },
    },
    orderBy: { name: 'asc' },
  });
}

// ─── Transactions > Admission Adjustment ─────────────────────────────────────
// Reopens an existing admission for editing — every field is editable except
// advancePayment, which only the Super Admin may change (owner, 2026-11-27 —
// as Full Slip Edit already allows): it's the original receipt amount, already
// reflected in Revenue Dashboard / Patients List, so for anyone else it stays
// locked.

// entityType is optional and, when passed, narrows by patientCategory the
// same way GRN/Doctor payments already split Cash vs Panel elsewhere in
// Accounts ('corporate' book = Panel files only, 'non-corporate' book =
// everything except Panel — private/staff/cc). Left undefined for callers
// that don't care about the split (e.g. Inventory GD's admission picker),
// so existing behaviour there is unchanged.
// includeDischarged — Accounts > Voucher Expense's Surgery/Anesthesia
// picker: surgeon/anesthetist are usually paid after discharge, so a
// Discharge-status file must stay pickable there (Admission Adjustment and
// Inventory keep the admitted-only list).
async function searchAdmissionsForAdjustment(q, entityType, includeDischarged = false) {
  const term = String(q || '').trim();
  const where = {
    status: includeDischarged ? { in: ['active', 'discharge'] } : 'active',
    ...(term
      ? { OR: [{ admissionNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }
      : {}),
    ...(entityType === 'corporate' ? { patientCategory: 'panel' } : {}),
    ...(entityType === 'non-corporate' ? { patientCategory: { not: 'panel' } } : {}),
  };
  const rows = await prisma.clinicAdmission.findMany({
    where,
    orderBy: { id: 'desc' },
    // Was capped at 100 — but this list is status:'active' only, which is a
    // naturally small/bounded set (currently-admitted patients), not the full
    // admission history. The old cap silently hid older active admissions
    // (e.g. ones created in bulk via "Generate Admissions") once 100+ newer
    // admissions had been created since — even though they were still 'active'
    // and should always be findable here. 1000 gives headroom well above the
    // real active-patient count without ever showing the full historical table.
    take: 1000,
  });
  return rows.map((a) => ({
    id: a.id,
    admissionNo: a.admissionNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt,
    status: a.status,
    // Clinic General Payment lists both books' files and tags each (Cash /
    // Panel) — the tag decides which save button the payment may use.
    patientCategory: a.patientCategory,
  }));
}

// Provisional Bill needs to stay viewable/reprintable for an admission at ANY
// status (active, discharge, closed) — billing is a historical record, not
// gated to only-active admissions like searchAdmissionsForAdjustment (which
// many other active-admission workflows rely on and must NOT be widened).
async function searchAdmissionsForProvisionalBill(q) {
  const term = String(q || '').trim();
  const where = term
    ? { OR: [{ admissionNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }
    : {};
  const rows = await prisma.clinicAdmission.findMany({
    where,
    orderBy: { id: 'desc' },
    take: 100,
  });
  return rows.map((a) => ({
    id: a.id,
    admissionNo: a.admissionNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt,
    status: a.status,
  }));
}

// Provisional Bill's OWN "start/continue a bill" lookup — unlike
// searchAdmissionsForProvisionalBill above (kept status-agnostic on purpose,
// for reprinting an already-closed bill), a *fresh* Provisional Bill should
// only ever be reachable for a currently-admitted (active) patient — once
// Discharged/Closed, further billing work moves to Final Bill (Discharge &
// Refund, which already stays discharge-status-only on its own lookup) or
// to Reports > Reprint, never back through this one.
// category: 'panel' → panel admissions only, 'cash' → everything that is NOT
// panel (patientCategory 'private' etc.), anything else → all. panelOnly is
// the older boolean form of category 'panel', kept for compatibility.
// includeDischarged — Provisional Bill lookup's "Discharge / Close bhi"
// tick: those files open too (e.g. to set their ward — see correctAdmissionWard).
async function searchActiveAdmissionsForProvisionalBill(q, panelOnly, category, includeDischarged = false) {
  const term = String(q || '').trim();
  const cat = category === 'panel' || category === 'cash' ? category : (panelOnly ? 'panel' : null);
  const where = {
    status: includeDischarged ? { in: ['active', 'discharge', 'closed'] } : 'active',
    ...(cat === 'panel' ? { patientCategory: 'panel' } : {}),
    ...(cat === 'cash' ? { NOT: { patientCategory: 'panel' } } : {}),
    ...(term
      ? { OR: [{ admissionNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }
      : {}),
  };
  const rows = await prisma.clinicAdmission.findMany({ where, orderBy: { id: 'desc' }, take: 100 });
  return rows.map((a) => ({
    id: a.id,
    admissionNo: a.admissionNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt,
    status: a.status,
  }));
}

// Panels > Transaction > Billing — lookup modal's own search, Panel-category
// admissions only (any status — Billing is meant to keep showing an admission
// even after Discharge/Closed, unlike the active-only Provisional Bill lookup).
async function searchPanelAdmissions(q) {
  const term = String(q || '').trim();
  const where = {
    patientCategory: 'panel',
    // Only once Discharge Certificate is actually saved for this admission —
    // that's the one definitive "provisional billing is done, ready to bill
    // the company" event; before that it stays out of Billing entirely, per
    // explicit instruction (Provisional Bill itself is still worked on the
    // normal Provisional Bill screen the whole time, same as any admission).
    // ...or, for panel files only, once the file status is Discharge — e.g.
    // discharged from Admission Status Change without a certificate. It
    // would otherwise drop out of Provisional Bill (active-only) and never
    // reach Billing either (owner's decision, 2026-10-08).
    AND: [
      { OR: [{ dischargeCertificate: { isNot: null } }, { status: { in: ['discharge', 'closed'] } }] },
      ...(term
        ? [{ OR: [{ admissionNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }]
        : []),
    ],
  };
  const rows = await prisma.clinicAdmission.findMany({ where, orderBy: { id: 'desc' }, take: 100 });
  return rows.map((a) => ({
    id: a.id,
    admissionNo: a.admissionNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt,
    status: a.status,
  }));
}

// Panels > Reports > Reprint Panel Bill/Form — panel files only, any
// status, admitted in the From/To range (or matching the search), newest
// first, with their company (owner, 2026-10-27).
async function listPanelReprintAdmissions({ q, fromDate, toDate }) {
  const term = String(q || '').trim();
  const where = { patientCategory: 'panel' };
  if (term) where.OR = [{ admissionNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }];
  else if (fromDate && toDate) where.createdAt = { gte: new Date(`${fromDate}T00:00:00`), lte: new Date(`${toDate}T23:59:59.999`) };
  const rows = await prisma.clinicAdmission.findMany({ where, orderBy: { id: 'desc' }, take: 300 });
  const compIds = [...new Set(rows.map((a) => a.panelCompanyId).filter(Boolean))];
  const companies = compIds.length ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: compIds } }, select: { id: true, name: true } }) : [];
  const compName = new Map(companies.map((c) => [c.id, c.name]));
  return rows.map((a) => ({
    id: a.id,
    admissionNo: a.admissionNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    companyName: compName.get(a.panelCompanyId) || '',
    createdAt: a.createdAt,
    status: a.status,
  }));
}

const CHEQUE_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// Panels > Panel Cheque Transaction — Month/Year (and Month/Year/Company)
// summary of every "posted" (File Closed — see finalizeDischarge, triggered
// from the Billing screen's own Save button) Panel admission's Billing
// amount, plus whatever's actually been received/deducted against it so far
// via receivePanelCheque. Grouped by the admission's own Billing Discharge
// Date (ClinicPanelBillingHeader.dischargeDate — Billing's own editable
// date, independent of the real Admission/Discharge Certificate dates).
async function getPanelChequeSummary({ from, to }) {
  const dischargeDateFilter = {};
  if (from) {
    const start = new Date(from);
    if (!Number.isNaN(start.getTime())) dischargeDateFilter.gte = start;
  }
  if (to) {
    const end = new Date(to);
    if (!Number.isNaN(end.getTime())) { end.setHours(23, 59, 59, 999); dischargeDateFilter.lte = end; }
  }

  const admissions = await prisma.clinicAdmission.findMany({
    where: {
      patientCategory: 'panel',
      status: 'closed',
      panelBillingHeader: {
        dischargeDate: Object.keys(dischargeDateFilter).length ? dischargeDateFilter : { not: null },
      },
    },
    select: { id: true, panelCompanyId: true, panelBillingHeader: { select: { dischargeDate: true } } },
  });
  // No early-return-if-empty here anymore — OPD visits (merged in below) can
  // still have data for this range even when there are zero matching
  // admissions, so both sources always get a chance to run.
  const admissionIds = admissions.map((a) => a.id);
  const companyIds = [...new Set(admissions.map((a) => a.panelCompanyId).filter(Boolean))];

  const [amountRows, receiptItems, companies] = admissionIds.length
    ? await Promise.all([
        prisma.clinicPanelBillingItem.groupBy({ by: ['admissionId'], where: { admissionId: { in: admissionIds } }, _sum: { amount: true } }),
        prisma.clinicPanelChequeReceiptItem.findMany({ where: { admissionId: { in: admissionIds } } }),
        companyIds.length ? prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } } }) : [],
      ])
    : [[], [], []];

  const amountByAdmission = {};
  amountRows.forEach((r) => { amountByAdmission[r.admissionId] = Number(r._sum.amount) || 0; });
  const receiptByAdmission = {};
  receiptItems.forEach((r) => { receiptByAdmission[r.admissionId] = r; });
  const companyById = {};
  companies.forEach((c) => { companyById[c.id] = c; });

  const monthMap = {};
  const companyMap = {};

  for (const a of admissions) {
    const d = a.panelBillingHeader?.dischargeDate;
    if (!d) continue;
    const dt = new Date(d);
    const year = dt.getFullYear();
    const month = dt.getMonth() + 1;
    const receipt = receiptByAdmission[a.id];
    // Once a cheque has been posted for this admission (receivePanelCheque),
    // its billed amount stops counting toward "still outstanding" (IPD Amt /
    // Total) — it only contributes via Received/Deduction below, as a
    // settled historical fact for that month/company, not as pending money.
    const ipdAmt = receipt ? 0 : (amountByAdmission[a.id] || 0);
    const received = receipt ? Number(receipt.receivedShare) || 0 : 0;
    const deduction = receipt ? Number(receipt.deductionShare) || 0 : 0;

    const mKey = `${year}-${month}`;
    if (!monthMap[mKey]) {
      monthMap[mKey] = { monthName: CHEQUE_MONTH_NAMES[month - 1], month, year, ipdAmt: 0, opdAmt: 0, received: 0, deduction: 0 };
    }
    monthMap[mKey].ipdAmt += ipdAmt;
    monthMap[mKey].received += received;
    monthMap[mKey].deduction += deduction;

    const company = companyById[a.panelCompanyId];
    const cKey = `${year}-${month}-${a.panelCompanyId || 'none'}`;
    if (!companyMap[cKey]) {
      companyMap[cKey] = {
        monthName: CHEQUE_MONTH_NAMES[month - 1], month, year,
        panelCompanyId: a.panelCompanyId || null,
        company: company ? company.name : 'Unknown',
        companyCode: company ? company.code : null,
        ipdAmt: 0, opdAmt: 0, received: 0, deduction: 0,
      };
    }
    companyMap[cKey].ipdAmt += ipdAmt;
    companyMap[cKey].received += received;
    companyMap[cKey].deduction += deduction;
  }

  // Panel OPD visits (Slip #) merge into the exact same month/company
  // buckets, keyed by their own Billing Date (ClinicPanelOpdBillingHeader.
  // billingDate — same role as panelBillingHeader.dischargeDate above) —
  // same "already-cheque-received amount drops out of Total, only shows via
  // Received/Deduction" rule.
  const opdVisits = await prisma.clinicOpdVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      panelBillingHeader: {
        billingDate: Object.keys(dischargeDateFilter).length ? dischargeDateFilter : { not: null },
      },
    },
    select: { id: true, panelCompanyId: true, panelBillingHeader: { select: { billingDate: true } } },
  });

  if (opdVisits.length) {
    const opdVisitIds = opdVisits.map((v) => v.id);
    const opdCompanyIds = [...new Set(opdVisits.map((v) => v.panelCompanyId).filter(Boolean))];

    const [opdAmountRows, opdReceiptItems, opdCompanies] = await Promise.all([
      prisma.clinicPanelOpdBillingItem.groupBy({ by: ['opdVisitId'], where: { opdVisitId: { in: opdVisitIds } }, _sum: { amount: true } }),
      prisma.clinicPanelChequeReceiptOpdItem.findMany({ where: { opdVisitId: { in: opdVisitIds } } }),
      opdCompanyIds.length ? prisma.clinicPanelCompany.findMany({ where: { id: { in: opdCompanyIds } } }) : [],
    ]);

    const amountByOpdVisit = {};
    opdAmountRows.forEach((r) => { amountByOpdVisit[r.opdVisitId] = Number(r._sum.amount) || 0; });
    const receiptByOpdVisit = {};
    opdReceiptItems.forEach((r) => { receiptByOpdVisit[r.opdVisitId] = r; });
    const opdCompanyById = {};
    opdCompanies.forEach((c) => { opdCompanyById[c.id] = c; });
    companies.forEach((c) => { opdCompanyById[c.id] = c; }); // reuse admission-side lookups already fetched above

    for (const v of opdVisits) {
      const d = v.panelBillingHeader?.billingDate;
      if (!d) continue;
      const dt = new Date(d);
      const year = dt.getFullYear();
      const month = dt.getMonth() + 1;
      const receipt = receiptByOpdVisit[v.id];
      const opdAmt = receipt ? 0 : (amountByOpdVisit[v.id] || 0);
      const received = receipt ? Number(receipt.receivedShare) || 0 : 0;
      const deduction = receipt ? Number(receipt.deductionShare) || 0 : 0;

      const mKey = `${year}-${month}`;
      if (!monthMap[mKey]) {
        monthMap[mKey] = { monthName: CHEQUE_MONTH_NAMES[month - 1], month, year, ipdAmt: 0, opdAmt: 0, received: 0, deduction: 0 };
      }
      monthMap[mKey].opdAmt += opdAmt;
      monthMap[mKey].received += received;
      monthMap[mKey].deduction += deduction;

      const company = opdCompanyById[v.panelCompanyId];
      const cKey = `${year}-${month}-${v.panelCompanyId || 'none'}`;
      if (!companyMap[cKey]) {
        companyMap[cKey] = {
          monthName: CHEQUE_MONTH_NAMES[month - 1], month, year,
          panelCompanyId: v.panelCompanyId || null,
          company: company ? company.name : 'Unknown',
          companyCode: company ? company.code : null,
          ipdAmt: 0, opdAmt: 0, received: 0, deduction: 0,
        };
      }
      companyMap[cKey].opdAmt += opdAmt;
      companyMap[cKey].received += received;
      companyMap[cKey].deduction += deduction;
    }
  }

  // Balance = the still-pending total — ipdAmt/opdAmt above already exclude
  // anything a cheque has covered, so there's nothing left to net out here
  // (no more double-subtracting Received/Deduction from it).
  const finish = (r) => ({ ...r, total: r.ipdAmt + r.opdAmt, balance: r.ipdAmt + r.opdAmt });
  const monthRows = Object.values(monthMap).map(finish).sort((a, b) => (a.year - b.year) || (a.month - b.month));
  const companyRows = Object.values(companyMap).map(finish)
    .sort((a, b) => (a.year - b.year) || (a.month - b.month) || a.company.localeCompare(b.company));

  return { monthRows, companyRows };
}

function emptyReportTotals() {
  return { patCount: 0, ipdAmt: 0, opdAmt: 0, amount: 0, received: 0, deduction: 0, balance: 0 };
}

// Panels > Reports > Panel Cheques Report — the "Bill Report" dialog's
// Preview: every "posted" (File Closed) Panel admission, filtered by
// Due/Received status and (optionally) Billing Discharge Date range, built
// as a full Company → Billing-Month → Patient tree. "Due" = no cheque has
// ever covered this admission yet (Balance = full amount); "Received" = it's
// already in a ClinicPanelChequeReceiptItem — settled for good, no partial
// state exists (see receivePanelCheque). The frontend's Comp/Month/Patient
// radio just decides how much of this same tree it renders.
async function getPanelChequesReport({ status, from, to, panelCompanyId }) {
  const stat = String(status || 'both').toLowerCase();

  const dischargeDateFilter = {};
  if (from) { const s = new Date(from); if (!Number.isNaN(s.getTime())) dischargeDateFilter.gte = s; }
  if (to) { const e = new Date(to); if (!Number.isNaN(e.getTime())) { e.setHours(23, 59, 59, 999); dischargeDateFilter.lte = e; } }

  const where = {
    patientCategory: 'panel',
    status: 'closed',
    panelBillingHeader: { dischargeDate: Object.keys(dischargeDateFilter).length ? dischargeDateFilter : { not: null } },
  };
  if (panelCompanyId && String(panelCompanyId) !== 'ALL') where.panelCompanyId = Number(panelCompanyId);

  const admissions = await prisma.clinicAdmission.findMany({
    where,
    select: {
      id: true, admissionNo: true, patientTitle: true, patientName: true, panelCompanyId: true,
      panelBillingHeader: { select: { dischargeDate: true, patientName: true } },
    },
  });
  if (!admissions.length) return { companies: [], grandTotal: emptyReportTotals() };

  const admissionIds = admissions.map((a) => a.id);
  const companyIds = [...new Set(admissions.map((a) => a.panelCompanyId).filter(Boolean))];

  const [amountRows, receiptItems, companies] = await Promise.all([
    prisma.clinicPanelBillingItem.groupBy({ by: ['admissionId'], where: { admissionId: { in: admissionIds } }, _sum: { amount: true } }),
    prisma.clinicPanelChequeReceiptItem.findMany({ where: { admissionId: { in: admissionIds } } }),
    companyIds.length ? prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } } }) : [],
  ]);

  const amountByAdmission = {};
  amountRows.forEach((r) => { amountByAdmission[r.admissionId] = Number(r._sum.amount) || 0; });
  const receiptByAdmission = {};
  receiptItems.forEach((r) => { receiptByAdmission[r.admissionId] = r; });
  const companyById = {};
  companies.forEach((c) => { companyById[c.id] = c; });

  const filtered = admissions.filter((a) => {
    const paid = !!receiptByAdmission[a.id];
    if (stat === 'due') return !paid;
    if (stat === 'received') return paid;
    return true;
  });

  // Company → Billing-Month → Patient tree
  const companyMap = new Map();
  for (const a of filtered) {
    const d = a.panelBillingHeader?.dischargeDate;
    if (!d) continue;
    const dt = new Date(d);
    const year = dt.getFullYear();
    const month = dt.getMonth() + 1;
    const ipdAmt = amountByAdmission[a.id] || 0;
    const receipt = receiptByAdmission[a.id];
    const received = receipt ? Number(receipt.receivedShare) || 0 : 0;
    const deduction = receipt ? Number(receipt.deductionShare) || 0 : 0;
    const balance = Math.max(0, ipdAmt - received - deduction);

    const compId = a.panelCompanyId || 0;
    if (!companyMap.has(compId)) {
      companyMap.set(compId, {
        panelCompanyId: a.panelCompanyId || null,
        companyCode: companyById[compId]?.code || null,
        companyName: companyById[compId]?.name || 'Unknown',
        months: new Map(),
      });
    }
    const compEntry = companyMap.get(compId);
    const mKey = `${year}-${month}`;
    if (!compEntry.months.has(mKey)) {
      compEntry.months.set(mKey, { month, year, monthLabel: `${String(month).padStart(2, '0')} - ${year}`, patients: [] });
    }
    compEntry.months.get(mKey).patients.push({
      admissionId: a.id,
      admissionNo: a.admissionNo,
      patientName: a.panelBillingHeader?.patientName || fullPatientName(a.patientTitle, a.patientName),
      billType: 'Admission',
      date: d,
      amount: ipdAmt,
      received, deduction, balance,
      status: receipt ? 'Received' : 'Due',
    });
  }

  const sumPatients = (patients) => patients.reduce((acc, p) => {
    acc.patCount += 1; acc.ipdAmt += p.amount; acc.received += p.received; acc.deduction += p.deduction; acc.balance += p.balance;
    return acc;
  }, emptyReportTotals());

  const companiesOut = [];
  for (const compEntry of companyMap.values()) {
    const sortedMonths = [...compEntry.months.values()].sort((a, b) => (a.year - b.year) || (a.month - b.month));
    const monthsOut = [];
    let compTotals = emptyReportTotals();
    let compSno = 0;
    for (const m of sortedMonths) {
      m.patients.sort((a, b) => new Date(a.date) - new Date(b.date));
      const patientsOut = m.patients.map((p) => ({ ...p, sno: ++compSno }));
      const mTotals = sumPatients(m.patients);
      mTotals.amount = mTotals.ipdAmt + mTotals.opdAmt;
      ['patCount', 'ipdAmt', 'opdAmt', 'received', 'deduction', 'balance'].forEach((k) => { compTotals[k] += mTotals[k]; });
      monthsOut.push({ month: m.month, year: m.year, monthLabel: m.monthLabel, ...mTotals, patients: patientsOut });
    }
    compTotals.amount = compTotals.ipdAmt + compTotals.opdAmt;
    companiesOut.push({
      panelCompanyId: compEntry.panelCompanyId,
      companyCode: compEntry.companyCode,
      companyName: compEntry.companyName,
      ...compTotals,
      months: monthsOut,
    });
  }
  companiesOut.sort((a, b) => a.companyName.localeCompare(b.companyName));

  const grandTotal = companiesOut.reduce((acc, c) => {
    acc.patCount += c.patCount; acc.ipdAmt += c.ipdAmt; acc.opdAmt += c.opdAmt; acc.received += c.received; acc.deduction += c.deduction; acc.balance += c.balance;
    return acc;
  }, emptyReportTotals());
  grandTotal.amount = grandTotal.ipdAmt + grandTotal.opdAmt;

  return { companies: companiesOut, grandTotal };
}

// Panel Cheque Transaction modal's checklist — every "posted" admission for
// this company/Billing-Month that hasn't been fully covered by a cheque yet.
// Once an admission is included in a ClinicPanelChequeReceiptItem it's
// settled for good and drops out of this list (no partial-payment tracking).
async function getUnpaidPanelAdmissions({ panelCompanyId, month, year }) {
  const compId = Number(panelCompanyId);
  const m = Number(month);
  const y = Number(year);
  if (!compId || !m || !y) throw Object.assign(new Error('Company and Billing Month are required'), { status: 400 });

  const start = new Date(y, m - 1, 1);
  const end = new Date(y, m, 1);

  const admissions = await prisma.clinicAdmission.findMany({
    where: {
      patientCategory: 'panel',
      status: 'closed',
      panelCompanyId: compId,
      panelBillingHeader: { dischargeDate: { gte: start, lt: end } },
    },
    select: {
      id: true, admissionNo: true, patientTitle: true, patientName: true,
      panelBillingHeader: { select: { patientName: true } },
    },
  });

  const admissionIds = admissions.map((a) => a.id);
  const [amountRows, receiptItems] = admissionIds.length
    ? await Promise.all([
        prisma.clinicPanelBillingItem.groupBy({ by: ['admissionId'], where: { admissionId: { in: admissionIds } }, _sum: { amount: true } }),
        prisma.clinicPanelChequeReceiptItem.findMany({ where: { admissionId: { in: admissionIds } }, select: { admissionId: true } }),
      ])
    : [[], []];
  const amountByAdmission = {};
  amountRows.forEach((r) => { amountByAdmission[r.admissionId] = Number(r._sum.amount) || 0; });
  const paidIds = new Set(receiptItems.map((r) => r.admissionId));

  const admissionRows = admissions
    .filter((a) => !paidIds.has(a.id))
    .map((a) => ({
      id: `adm-${a.id}`,
      admissionId: a.id,
      opdVisitId: null,
      billType: 'Admission',
      number: a.admissionNo,
      patName: a.panelBillingHeader?.patientName || fullPatientName(a.patientTitle, a.patientName),
      amount: amountByAdmission[a.id] || 0,
    }));

  // Panel OPD visits (Slip #) for the same company/Billing Month — same
  // checklist, tagged with their own Bill Type so the existing "Bill Type"
  // column already tells them apart (see receivePanelCheque).
  const opdVisits = await prisma.clinicOpdVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      panelCompanyId: compId,
      panelBillingHeader: { billingDate: { gte: start, lt: end } },
    },
    select: {
      id: true, serialNo: true, patientName: true,
      panelBillingHeader: { select: { patientName: true } },
    },
  });

  const opdVisitIds = opdVisits.map((v) => v.id);
  const [opdAmountRows, opdReceiptItems] = opdVisitIds.length
    ? await Promise.all([
        prisma.clinicPanelOpdBillingItem.groupBy({ by: ['opdVisitId'], where: { opdVisitId: { in: opdVisitIds } }, _sum: { amount: true } }),
        prisma.clinicPanelChequeReceiptOpdItem.findMany({ where: { opdVisitId: { in: opdVisitIds } }, select: { opdVisitId: true } }),
      ])
    : [[], []];
  const amountByOpdVisit = {};
  opdAmountRows.forEach((r) => { amountByOpdVisit[r.opdVisitId] = Number(r._sum.amount) || 0; });
  const paidOpdIds = new Set(opdReceiptItems.map((r) => r.opdVisitId));

  const opdRows = opdVisits
    .filter((v) => !paidOpdIds.has(v.id))
    .map((v) => ({
      id: `opd-${v.id}`,
      admissionId: null,
      opdVisitId: v.id,
      billType: 'OPD Slip',
      number: v.serialNo,
      patName: v.panelBillingHeader?.patientName || v.patientName,
      amount: amountByOpdVisit[v.id] || 0,
    }));

  return [...admissionRows, ...opdRows].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
}

// Save a cheque received from a Panel company against a chosen batch of its
// posted admissions AND/OR panel OPD visits (Slip #) for one Billing Month —
// locks in each bill's Billing amount and its proportional share of
// Received/Deduction (based on the typed receivedAmount vs the batch's
// combined amount, admissions + OPD slips together — real insurance
// practice, one cheque settles everything due for that company/month).
// Every covered admission/visit then permanently drops out of
// getUnpaidPanelAdmissions. `opdVisitIds` is optional — omitting it behaves
// exactly as before this was added (admissions-only).
async function receivePanelCheque({ panelCompanyId, billingMonth, billingYear, chequeNo, chequeDate, receivedAmount, admissionIds, opdVisitIds, createdByUserId, createdByName, bankAccountId, depositDate }) {
  const compId = Number(panelCompanyId);
  const m = Number(billingMonth);
  const y = Number(billingYear);
  if (!compId) throw Object.assign(new Error('Panel Company is required'), { status: 400 });
  if (!m || !y) throw Object.assign(new Error('Billing Month/Year is required'), { status: 400 });
  if (!chequeNo?.trim()) throw Object.assign(new Error('Cheque # is required'), { status: 400 });
  // The screen calls this date "Deposit Date" (owner, 2026-12-30).
  if (!chequeDate) throw Object.assign(new Error('Deposit Date is required'), { status: 400 });
  const ids = Array.isArray(admissionIds) ? [...new Set(admissionIds.map(Number).filter(Boolean))] : [];
  const opdIds = Array.isArray(opdVisitIds) ? [...new Set(opdVisitIds.map(Number).filter(Boolean))] : [];
  if (!ids.length && !opdIds.length) throw Object.assign(new Error('Select at least one bill'), { status: 400 });
  const received = Number(receivedAmount);
  if (!Number.isFinite(received) || received < 0) throw Object.assign(new Error('Amount must be a valid number'), { status: 400 });
  const chequeDt = new Date(chequeDate);
  if (Number.isNaN(chequeDt.getTime())) throw Object.assign(new Error('Deposit Date is not valid'), { status: 400 });
  // Optional (Bank Reconciliation, 077): the bank it went into and when.
  const bankId = bankAccountId ? Number(bankAccountId) : null;
  if (bankId && !(await prisma.accBankAccount.findUnique({ where: { id: bankId }, select: { id: true } }))) throw Object.assign(new Error('Bank Account not found'), { status: 400 });
  if (depositDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(depositDate))) throw Object.assign(new Error('Deposit Date is not valid'), { status: 400 });

  const admissions = ids.length
    ? await prisma.clinicAdmission.findMany({
        where: { id: { in: ids }, panelCompanyId: compId, patientCategory: 'panel', status: 'closed' },
      })
    : [];
  if (admissions.length !== ids.length) {
    throw Object.assign(new Error('Some selected bills do not match this company/status'), { status: 400 });
  }

  const opdVisits = opdIds.length
    ? await prisma.clinicOpdVisit.findMany({
        where: { id: { in: opdIds }, panelCompanyId: compId, paymentType: { equals: 'panel', mode: 'insensitive' }, status: 'active' },
      })
    : [];
  if (opdVisits.length !== opdIds.length) {
    throw Object.assign(new Error('Some selected OPD slips do not match this company/status'), { status: 400 });
  }

  const [already, alreadyOpd] = await Promise.all([
    ids.length ? prisma.clinicPanelChequeReceiptItem.findMany({ where: { admissionId: { in: ids } } }) : [],
    opdIds.length ? prisma.clinicPanelChequeReceiptOpdItem.findMany({ where: { opdVisitId: { in: opdIds } } }) : [],
  ]);
  if (already.length || alreadyOpd.length) {
    throw Object.assign(new Error('Some selected bills have already been received in a cheque'), { status: 409 });
  }

  const [amountRows, opdAmountRows] = await Promise.all([
    ids.length ? prisma.clinicPanelBillingItem.groupBy({ by: ['admissionId'], where: { admissionId: { in: ids } }, _sum: { amount: true } }) : [],
    opdIds.length ? prisma.clinicPanelOpdBillingItem.groupBy({ by: ['opdVisitId'], where: { opdVisitId: { in: opdIds } }, _sum: { amount: true } }) : [],
  ]);
  const amountByAdmission = {};
  amountRows.forEach((r) => { amountByAdmission[r.admissionId] = Number(r._sum.amount) || 0; });
  const amountByOpdVisit = {};
  opdAmountRows.forEach((r) => { amountByOpdVisit[r.opdVisitId] = Number(r._sum.amount) || 0; });

  const totalAmount = ids.reduce((s, id) => s + (amountByAdmission[id] || 0), 0)
    + opdIds.reduce((s, id) => s + (amountByOpdVisit[id] || 0), 0);
  const deduction = totalAmount - received;

  return prisma.clinicPanelChequeReceipt.create({
    data: {
      panelCompanyId: compId,
      chequeNo: chequeNo.trim(),
      chequeDate: chequeDt,
      billingMonth: m,
      billingYear: y,
      totalAmount,
      receivedAmount: received,
      deduction,
      bankAccountId: bankId,
      depositDate: bankId && depositDate ? new Date(`${depositDate}T00:00:00Z`) : null,
      createdByUserId: createdByUserId != null ? String(createdByUserId) : null,
      createdByName: createdByName || null,
      items: {
        create: ids.map((id) => {
          const amt = amountByAdmission[id] || 0;
          const share = totalAmount > 0 ? amt / totalAmount : 0;
          return { admissionId: id, amount: amt, receivedShare: received * share, deductionShare: deduction * share };
        }),
      },
      opdItems: {
        create: opdIds.map((id) => {
          const amt = amountByOpdVisit[id] || 0;
          const share = totalAmount > 0 ? amt / totalAmount : 0;
          return { opdVisitId: id, amount: amt, receivedShare: received * share, deductionShare: deduction * share };
        }),
      },
    },
    include: { items: true, opdItems: true },
  });
}

// Panels > Reports > Panel Cheque Posting Report — legacy "Penal Cheque
// Posting Report": every cheque posted from Panel Cheque Transaction, grouped
// by Cheque #, one line per admission / OPD slip it settled.
//   basis 'posting' — From/To on the day the cheque was entered (createdAt,
//                     PKT day), i.e. the day the money came in.
//   basis 'posted'  — From/To on the cheque's own CHQ DATE, typed when it
//                     was received (owner, 2026-11-04) — the date each line
//                     shows. It used to be the Billing Month's last day.
// Cheque header amount = what the cheque actually brought in (receivedAmount,
// summed if the same Cheque # was posted in more than one go). The Excel
// import's synthetic "LEGACY-…" receipts are left out — their entry time is
// the import run, not a real posting.
async function getPanelChequePostingReport({ from, to, basis }) {
  if (!from || !to) throw Object.assign(new Error('From and To dates are required'), { status: 400 });
  const byPosted = String(basis || 'posting').toLowerCase() === 'posted';

  const where = { NOT: { createdByName: 'Legacy Import' } };
  // CHQ DATE is a plain date, saved at UTC midnight; the entry time is a
  // real instant, so its day runs in PKT.
  const start = byPosted ? new Date(`${from}T00:00:00.000Z`) : new Date(`${from}T00:00:00+05:00`);
  const end = byPosted ? new Date(`${to}T23:59:59.999Z`) : new Date(`${to}T23:59:59.999+05:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
  where[byPosted ? 'chequeDate' : 'createdAt'] = { gte: start, lte: end };

  const receipts = await prisma.clinicPanelChequeReceipt.findMany({
    where,
    include: { items: { orderBy: { id: 'asc' } }, opdItems: { orderBy: { id: 'asc' } } },
    orderBy: [byPosted ? { chequeDate: 'asc' } : { createdAt: 'asc' }, { id: 'asc' }],
  });

  const admissionIds = [...new Set(receipts.flatMap((r) => r.items.map((i) => i.admissionId)))];
  const opdIds = [...new Set(receipts.flatMap((r) => r.opdItems.map((i) => i.opdVisitId)))];
  const [admissions, opdVisits] = await Promise.all([
    admissionIds.length ? prisma.clinicAdmission.findMany({
      where: { id: { in: admissionIds } },
      select: { id: true, admissionNo: true, patientTitle: true, patientName: true, panelBillingHeader: { select: { patientName: true } } },
    }) : [],
    opdIds.length ? prisma.clinicOpdVisit.findMany({ where: { id: { in: opdIds } }, select: { id: true, serialNo: true, patientName: true } }) : [],
  ]);
  const admById = new Map(admissions.map((a) => [a.id, a]));
  const opdById = new Map(opdVisits.map((v) => [v.id, v]));

  const groups = new Map();
  for (const r of receipts) {
    const key = r.chequeNo;
    if (!groups.has(key)) groups.set(key, { chequeNo: key, amount: 0, lines: [] });
    const g = groups.get(key);
    g.amount += Number(r.receivedAmount) || 0;
    const common = { postedDate: new Date(r.chequeDate).toISOString().slice(0, 10), chequeNo: r.chequeNo, user: r.createdByName || '', postingAt: r.createdAt };
    r.items.forEach((i) => {
      const a = admById.get(i.admissionId);
      g.lines.push({
        type: 'Admission',
        refNo: a?.admissionNo || '',
        patientName: a?.panelBillingHeader?.patientName || fullPatientName(a?.patientTitle, a?.patientName),
        ...common,
      });
    });
    r.opdItems.forEach((i) => {
      const v = opdById.get(i.opdVisitId);
      g.lines.push({ type: 'OPD', refNo: v?.serialNo || '', patientName: v?.patientName || '', ...common });
    });
  }

  const cheques = [...groups.values()].sort((a, b) => a.chequeNo.localeCompare(b.chequeNo));
  const grandTotal = cheques.reduce((s, c) => s + c.amount, 0);
  return { cheques, grandTotal };
}

const TITLE_WORDS = new Set(['MR', 'MRS', 'MS', 'MASTER', 'BABY', 'DR']);

// Splits "MR FAIZAN MUGHAL" -> { title: 'Mr', name: 'FAIZAN MUGHAL' }. Only
// strips the first word if it's a recognised title — everything else (incl.
// odd legacy entries like "MR MRS TOOBA AMIR") stays in the name as-is.
function splitPatientTitle(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/);
  const first = (parts[0] || '').toUpperCase();
  if (TITLE_WORDS.has(first)) {
    const title = first.charAt(0) + first.slice(1).toLowerCase();
    return { title, name: parts.slice(1).join(' ').trim() || fullName.trim() };
  }
  return { title: 'Mr', name: fullName.trim() };
}

// Panels > Panel Cheques Report > Excel Import — dry-run check against a
// parsed-but-not-yet-written row list (see the frontend's client-side .xls
// parser) before anything touches the DB: which Company names don't match
// an existing ClinicPanelCompany, and which Admission #s would collide with
// records that already exist (or repeat within the file itself).
//
// Back to creating an admission when no real one matches (match-only was
// tried and reverted same day — see chat — most of this sheet's admission
// #s have no live counterpart at all, so match-only imported nothing).
async function previewPanelChequeImport(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error('No row found'), { status: 400 });

  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c; });

  const admissionNos = [...new Set(rows.map((r) => String(r.admissionNo || '').trim()).filter(Boolean))];
  const existing = admissionNos.length
    ? await prisma.clinicAdmission.findMany({
        where: { admissionNo: { in: admissionNos } },
        select: { admissionNo: true, patientCategory: true, status: true, _count: { select: { panelBillingItems: true } } },
      })
    : [];
  const existingByNo = new Map();
  existing.forEach((a) => existingByNo.set(a.admissionNo, a));

  const unmatchedCompanies = new Set();
  const collisions = new Set(); // real, already-closed or non-panel — will be skipped
  const willUpdateSet = new Set(); // real, still-open panel admission with no billing yet — will be backfilled in place
  const duplicatesInFile = new Set();
  const seenInFile = new Set();
  let totalAmount = 0;
  let willImport = 0;

  for (const r of rows) {
    const key = String(r.companyName || '').trim().toLowerCase();
    if (key && !companyByName[key]) unmatchedCompanies.add(r.companyName.trim());
    const no = String(r.admissionNo || '').trim();
    if (!no) continue;
    if (seenInFile.has(no)) { duplicatesInFile.add(no); continue; }
    const existingAdm = existingByNo.get(no);
    if (existingAdm) {
      if (existingAdm.patientCategory !== 'panel' || existingAdm.status === 'closed' || existingAdm._count.panelBillingItems > 0) {
        collisions.add(no); continue;
      }
      willUpdateSet.add(no);
    }
    seenInFile.add(no);
    totalAmount += Number(r.amount) || 0;
    willImport += 1;
  }

  return {
    totalRows: rows.length,
    willImport,
    willUpdate: willUpdateSet.size,
    totalAmount,
    unmatchedCompanies: [...unmatchedCompanies],
    collisions: [...collisions],
    duplicatesInFile: [...duplicatesInFile],
  };
}

// Actually writes the import — one ClinicAdmission (+ its own
// ClinicPanelBillingHeader/Item + a minimal ClinicDischargeCertificate so it
// behaves like any other posted Panel admission everywhere in the app) per
// row, plus a synthetic single-admission ClinicPanelChequeReceipt for any
// row already marked "received" in the source data (status: 'received') —
// so it correctly drops out of the unpaid checklist immediately. Rows whose
// Company still isn't resolved (not in DB and not covered by
// companyNameMap) are skipped, same as existing-admission collisions/
// in-file duplicates — never guessed.
async function confirmPanelChequeImport(rows, { companyNameMap } = {}) {
  if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error('No row found'), { status: 400 });

  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c.id; });

  const admissionNos = [...new Set(rows.map((r) => String(r.admissionNo || '').trim()).filter(Boolean))];
  const existing = admissionNos.length
    ? await prisma.clinicAdmission.findMany({
        where: { admissionNo: { in: admissionNos } },
        select: { id: true, admissionNo: true, patientCategory: true, status: true, _count: { select: { panelBillingItems: true } } },
      })
    : [];
  const existingByNo = new Map();
  existing.forEach((a) => existingByNo.set(a.admissionNo, a));
  const seenInFile = new Set();

  let imported = 0;
  let updated = 0;
  let skipped = 0;
  const BATCH = 20; // modest concurrency — thousands of rows, each several inserts

  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    await Promise.all(batch.map(async (r) => {
      const no = String(r.admissionNo || '').trim();
      if (!no || seenInFile.has(no)) { skipped += 1; return; }
      seenInFile.add(no);

      const key = String(r.companyName || '').trim().toLowerCase();
      const panelCompanyId = companyByName[key] || (companyNameMap && companyNameMap[key]) || null;
      if (!panelCompanyId) { skipped += 1; return; }

      const dt = new Date(r.date);
      if (Number.isNaN(dt.getTime())) { skipped += 1; return; }

      const amount = Number(r.amount) || 0;
      const { title, name } = splitPatientTitle(r.patientName);
      const gender = title === 'Mrs' || title === 'Ms' ? 'female' : 'male';

      const existingAdm = existingByNo.get(no);
      let admissionId;
      let isUpdate = false;

      if (existingAdm) {
        // Same admission # already real in the live system — only safe to
        // backfill it as this legacy record if it's genuinely still the
        // same in-progress Panel patient: panel category, not already
        // closed (closed = already went through the real workflow, that
        // data is authoritative), and no Billing of its own yet (never
        // touch one someone's actively working on). Anything else (e.g. a
        // reused admission # now belonging to a different/private patient)
        // is skipped, never overwritten.
        if (existingAdm.patientCategory !== 'panel' || existingAdm.status === 'closed' || existingAdm._count.panelBillingItems > 0) {
          skipped += 1; return;
        }
        admissionId = existingAdm.id;
        isUpdate = true;
        await prisma.clinicAdmission.update({ where: { id: admissionId }, data: { panelCompanyId, status: 'closed' } });
      } else {
        const admission = await prisma.clinicAdmission.create({
          data: {
            admissionNo: no, patientTitle: title, patientCategory: 'panel', patientName: name,
            gender, panelCompanyId, status: 'closed', createdAt: dt,
          },
        });
        admissionId = admission.id;
      }

      await Promise.all([
        prisma.clinicPanelBillingHeader.upsert({
          where: { admissionId },
          create: { admissionId, admitDate: dt, dischargeDate: dt, patientName: name },
          update: { admitDate: dt, dischargeDate: dt },
        }),
        prisma.clinicPanelBillingItem.create({
          data: { admissionId, description: 'Legacy Import', kind: 'custom', qty: 1, rate: amount, amount, date: dt, sortOrder: 0 },
        }),
        prisma.clinicDischargeCertificate.upsert({
          where: { admissionId },
          create: { admissionId, reasonOfDischarge: 'treated', dischargeDate: dt },
          update: {},
        }),
      ]);

      if (r.status === 'received') {
        await prisma.clinicPanelChequeReceipt.create({
          data: {
            panelCompanyId, chequeNo: `LEGACY-${no}`, chequeDate: dt,
            billingMonth: dt.getMonth() + 1, billingYear: dt.getFullYear(),
            totalAmount: amount, receivedAmount: amount, deduction: 0,
            createdByName: 'Legacy Import',
            items: { create: [{ admissionId, amount, receivedShare: amount, deductionShare: 0 }] },
          },
        });
      }

      if (isUpdate) updated += 1; else imported += 1;
    }));
  }

  return { imported, updated, skipped };
}

// ─── Panel Medicine Issuance Import ("MADICAL ISSUANCE REPORT FOR PANEL") ────
// Same admission create-vs-backfill-vs-skip safety model as the Panel Cheque
// import above, but per-admission there are many medicine rows (not one lump
// sum) — each becomes its own ClinicPanelBillingItem with kind:'pharmacy',
// groupInto:'Medicine', exactly like a manual "Medicine" add from the Panel
// Billing screen itself (see addPanelBillingItem/MERGE_HEAD_KIND). The
// dispensing store (Saboor Medical Store, Hospital Store, OT Supplies, …) has
// no dedicated column on the item, so it's kept in `remarks` rather than
// dropped — and is also backfilled into ClinicPharmacyStore so it shows up
// as a real, selectable Outside Store going forward.
//
// The source file (.xls, Crystal Reports export) is capped at 65,535 rows by
// the legacy file format itself — a genuinely large export lands mid-record
// at that ceiling. previewPanelMedicineIssuanceImport/confirm don't need to
// know about that (the frontend parser flags `truncated` for the user), they
// just work on whatever admissions were actually parsed.
//
// Preview only needs the admission#/company-name universe, not the full
// (potentially 50k+ row) item payload — keeps that request tiny regardless
// of file size. Confirm is called once per BATCH of admissions (the frontend
// chunks a large file into several requests) so a single POST body never
// gets anywhere near Express's json size limit, and progress can be shown.
//
// Fully standalone — this import NEVER creates or matches a ClinicAdmission
// (create-on-import and match-only were both tried and both reverted; the
// user then asked for the report to just show the file's own data as-is,
// with zero effect on the real admission system either way). Everything
// lands only in ClinicPanelMedicineIssuanceAdmission/Item, keyed by
// admissionNo as plain text — re-uploading the same admission# refreshes
// its rows in place rather than duplicating them.
async function previewPanelMedicineIssuanceImport({ admissionNos, companyNames, totalRows, totalAmount }) {
  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c; });
  const unmatchedCompanies = [...new Set((companyNames || []).map((n) => String(n).trim()).filter(Boolean))]
    .filter((name) => !companyByName[name.toLowerCase()]);

  const uniqueAdmNos = [...new Set((admissionNos || []).map((n) => String(n).trim()).filter(Boolean))];
  const existing = uniqueAdmNos.length
    ? await prisma.clinicPanelMedicineIssuanceAdmission.findMany({
        where: { admissionNo: { in: uniqueAdmNos } },
        select: { admissionNo: true },
      })
    : [];
  const existingSet = new Set(existing.map((a) => a.admissionNo));

  let willCreate = 0, willRefresh = 0;
  uniqueAdmNos.forEach((no) => { if (existingSet.has(no)) willRefresh += 1; else willCreate += 1; });

  return {
    totalAdmissions: uniqueAdmNos.length, willCreate, willRefresh,
    totalRows: Number(totalRows) || 0, totalAmount: Number(totalAmount) || 0,
    unmatchedCompanies,
  };
}

async function confirmPanelMedicineIssuanceImportBatch(admissions, { companyNameMap } = {}) {
  if (!Array.isArray(admissions) || !admissions.length) throw Object.assign(new Error('No admission found'), { status: 400 });

  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c.id; });

  // Ensure every store name this batch references exists as a real
  // ClinicPharmacyStore (case-insensitive match on the name half, same
  // "CODE - Name, only the name matters" convention as company parsing).
  const storeNamesInBatch = new Set();
  admissions.forEach((a) => (a.items || []).forEach((it) => {
    const raw = String(it.store || '').trim();
    if (!raw) return;
    const dash = raw.indexOf(' - ');
    storeNamesInBatch.add((dash !== -1 ? raw.slice(dash + 3) : raw).trim());
  }));
  const existingStores = await prisma.clinicPharmacyStore.findMany();
  const storeByName = new Map(existingStores.map((s) => [s.name.trim().toLowerCase(), s.name]));
  for (const name of storeNamesInBatch) {
    if (!name || storeByName.has(name.toLowerCase())) continue;
    await prisma.clinicPharmacyStore.create({ data: { name } });
    storeByName.set(name.toLowerCase(), name);
  }
  const resolveStoreLabel = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    const dash = trimmed.indexOf(' - ');
    const name = (dash !== -1 ? trimmed.slice(dash + 3) : trimmed).trim();
    return storeByName.get(name.toLowerCase()) || name || null;
  };

  const admissionNos = admissions.map((a) => String(a.admissionNo || '').trim()).filter(Boolean);
  const existing = admissionNos.length
    ? await prisma.clinicPanelMedicineIssuanceAdmission.findMany({
        where: { admissionNo: { in: admissionNos } },
        select: { id: true, admissionNo: true },
      })
    : [];
  const existingByNo = new Map(existing.map((a) => [a.admissionNo, a.id]));

  let imported = 0, refreshed = 0, skipped = 0, itemsCreated = 0;
  const seenInBatch = new Set();

  for (const adm of admissions) {
    const no = String(adm.admissionNo || '').trim();
    if (!no || seenInBatch.has(no) || !Array.isArray(adm.items) || !adm.items.length) { skipped += 1; continue; }
    seenInBatch.add(no);

    // Company is best-effort only — an unresolved/blank company name no
    // longer drops the row (there's no real ClinicAdmission it needs to
    // attach to), it just leaves panelCompanyId null and the report shows
    // "—", same as any other missing field in an as-is display.
    const key = String(adm.companyName || '').trim().toLowerCase();
    const panelCompanyId = companyByName[key] || (companyNameMap && companyNameMap[key]) || null;

    const admitDt = new Date(adm.admitDate);
    if (Number.isNaN(admitDt.getTime())) { skipped += 1; continue; }
    const disDt = adm.dischargeDate ? new Date(adm.dischargeDate) : admitDt;

    const existingId = existingByNo.get(no);
    let issuanceAdmissionId;

    if (existingId) {
      issuanceAdmissionId = existingId;
      await prisma.clinicPanelMedicineIssuanceAdmission.update({
        where: { id: issuanceAdmissionId },
        data: { patientName: adm.patientName || null, panelCompanyId, admitDate: admitDt, dischargeDate: disDt },
      });
      // Full refresh — this admission#'s rows are replaced wholesale with
      // whatever this upload says, never merged/appended, so re-uploading
      // the same or an updated file never duplicates items.
      await prisma.clinicPanelMedicineIssuanceItem.deleteMany({ where: { issuanceAdmissionId } });
      refreshed += 1;
    } else {
      const created = await prisma.clinicPanelMedicineIssuanceAdmission.create({
        data: { admissionNo: no, patientName: adm.patientName || null, panelCompanyId, admitDate: admitDt, dischargeDate: disDt },
      });
      issuanceAdmissionId = created.id;
      imported += 1;
    }

    const itemRows = adm.items.map((it, idx) => {
      const qty = Number(it.qty) || 0;
      const rate = Number(it.rate) || 0;
      const medDt = it.medDate ? new Date(it.medDate) : admitDt;
      return {
        issuanceAdmissionId,
        description: String(it.description || '').trim() || 'Medicine',
        medDate: Number.isNaN(medDt.getTime()) ? admitDt : medDt,
        qty, rate,
        amount: Number.isFinite(Number(it.amount)) ? Number(it.amount) : qty * rate,
        store: resolveStoreLabel(it.store),
        sortOrder: idx,
      };
    });
    await prisma.clinicPanelMedicineIssuanceItem.createMany({ data: itemRows });
    itemsCreated += itemRows.length;
  }

  return { imported, refreshed, skipped, itemsCreated };
}

// Panels > Reports > Medicine Report — "View" results. Reads only from the
// standalone ClinicPanelMedicineIssuanceAdmission/Item tables above — this
// report is a plain reflection of whatever was last imported, it never
// joins against ClinicAdmission. panelCompanyId is a plain soft-linked id
// (no @relation, same convention as ClinicAdmission.panelCompanyId
// elsewhere in this file), so companies are fetched separately and mapped
// by id rather than included.
async function getPanelMedicineIssuanceReport({ scopeMode, admissionNo, slipNo, dateType, fromDate, toDate, panelCompanyId, storeFilter, viewMode }) {
  const where = {};
  if (scopeMode === 'admission' && admissionNo) {
    where.admissionNo = String(admissionNo).trim();
  }
  if (panelCompanyId && panelCompanyId !== 'ALL') {
    where.panelCompanyId = Number(panelCompanyId);
  }
  if (scopeMode === 'date' && fromDate && toDate) {
    const field = dateType === 'admission' ? 'admitDate' : 'dischargeDate';
    where[field] = { gte: new Date(`${fromDate}T00:00:00`), lte: new Date(`${toDate}T23:59:59`) };
  }

  const storeName = storeFilter && storeFilter !== 'ALL' && storeFilter !== 'hospital'
    ? (await prisma.clinicPharmacyStore.findUnique({ where: { id: Number(storeFilter) }, select: { name: true } }))?.name
    : null;
  // OPD rows come in the uploaded rows' shape, so the store filter and the
  // report below treat them the same.
  const [rows, live] = scopeMode === 'opd' ? [await loadOpdBillMedicines({ slipNo, fromDate, toDate, panelCompanyId }), []] : await Promise.all([
    prisma.clinicPanelMedicineIssuanceAdmission.findMany({
      where,
      include: { items: { orderBy: { medDate: 'asc' } } },
    }),
    // Panel admissions' Provisional Bill > Pharmacy Bill medicine (live).
    loadLiveAdmissionMedicines({ category: 'panel', scopeMode, admissionNo, dateType, fromDate, toDate, panelCompanyId, storeFilter }),
  ]);
  const uploaded = rows
    .map((a) => ({ ...a, items: a.items.filter((i) => uploadedStoreMatches(i.store, storeFilter, storeName)) }))
    .filter((a) => a.items.length);
  const admissions = [...uploaded, ...live];

  const companyIds = [...new Set(admissions.map((a) => a.panelCompanyId).filter(Boolean))];
  const companies = companyIds.length
    ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } } })
    : [];
  const companyById = new Map(companies.map((c) => [c.id, c]));

  if (viewMode === 'summary') {
    const summaryRows = admissions.map((a) => {
      const total = a.items.reduce((s, i) => s + Number(i.amount || 0), 0);
      return {
        admissionNo: a.admissionNo,
        patientName: a.patientName,
        companyName: companyById.get(a.panelCompanyId)?.name || null,
        admitDate: a.admitDate,
        dischargeDate: a.dischargeDate,
        itemCount: a.items.length,
        total,
      };
    }).sort((x, y) => new Date(x.admitDate) - new Date(y.admitDate));
    const grandTotal = summaryRows.reduce((s, r) => s + r.total, 0);
    return { mode: 'summary', rows: summaryRows, grandTotal };
  }

  // Details — Day -> Patient -> Medicine, matching the legacy "MADICAL
  // ISSUANCE REPORT FOR PANEL" layout: one Day Wise Total per date, one
  // patient block (with its own header info + TOTAL) per admission that had
  // medicine on that day.
  const dayMap = new Map(); // 'YYYY-MM-DD' -> [{ admission, item }]
  admissions.forEach((a) => {
    a.items.forEach((item) => {
      const d = item.medDate || a.admitDate;
      const dayKey = new Date(d).toISOString().slice(0, 10);
      if (!dayMap.has(dayKey)) dayMap.set(dayKey, []);
      dayMap.get(dayKey).push({ admission: a, item });
    });
  });

  const days = [...dayMap.entries()]
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([dayKey, entries]) => {
      const byAdmission = new Map();
      entries.forEach(({ admission, item }) => {
        if (!byAdmission.has(admission.id)) byAdmission.set(admission.id, { admission, items: [] });
        byAdmission.get(admission.id).items.push(item);
      });
      const patients = [...byAdmission.values()]
        .map(({ admission: a, items }) => {
          const patientTotal = items.reduce((s, i) => s + Number(i.amount || 0), 0);
          return {
            admissionNo: a.admissionNo,
            patientName: a.patientName,
            companyName: companyById.get(a.panelCompanyId)?.name || null,
            admitDate: a.admitDate,
            dischargeDate: a.dischargeDate,
            items: items.map((i, idx) => ({
              sno: idx + 1, description: i.description, medDate: i.medDate,
              rate: i.rate, qty: i.qty, amount: i.amount, store: i.store,
            })),
            patientTotal,
          };
        })
        .sort((x, y) => x.admissionNo.localeCompare(y.admissionNo));
      const dayTotal = patients.reduce((s, p) => s + p.patientTotal, 0);
      return { date: dayKey, patients, dayTotal };
    });

  const grandTotal = days.reduce((s, d) => s + d.dayTotal, 0);
  return { mode: 'details', days, grandTotal };
}

// ─── Panels > Transaction > Medicine Issuance ──────────────────────────────────
// Exact same "MADICAL ISSUANCE REPORT FOR PANEL" import/report as
// previewPanelMedicineIssuanceImport/confirmPanelMedicineIssuanceImportBatch/
// getPanelMedicineIssuanceReport above (same Excel format, same parsing
// contract from the frontend, same standalone/never-touches-ClinicAdmission
// principle) — but a fully separate table set
// (ClinicPanelMedicineIssuanceTxnAdmission/Item), per explicit request to
// keep this Transaction-side copy independent of the Report-side one.

async function previewPanelMedicineIssuanceTxnImport({ admissionNos, companyNames, totalRows, totalAmount }) {
  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c; });
  const unmatchedCompanies = [...new Set((companyNames || []).map((n) => String(n).trim()).filter(Boolean))]
    .filter((name) => !companyByName[name.toLowerCase()]);

  const uniqueAdmNos = [...new Set((admissionNos || []).map((n) => String(n).trim()).filter(Boolean))];
  const existing = uniqueAdmNos.length
    ? await prisma.clinicPanelMedicineIssuanceTxnAdmission.findMany({
        where: { admissionNo: { in: uniqueAdmNos } },
        select: { admissionNo: true },
      })
    : [];
  const existingSet = new Set(existing.map((a) => a.admissionNo));

  let willCreate = 0, willRefresh = 0;
  uniqueAdmNos.forEach((no) => { if (existingSet.has(no)) willRefresh += 1; else willCreate += 1; });

  return {
    totalAdmissions: uniqueAdmNos.length, willCreate, willRefresh,
    totalRows: Number(totalRows) || 0, totalAmount: Number(totalAmount) || 0,
    unmatchedCompanies,
  };
}

async function confirmPanelMedicineIssuanceTxnImportBatch(admissions, { companyNameMap } = {}) {
  if (!Array.isArray(admissions) || !admissions.length) throw Object.assign(new Error('No admission found'), { status: 400 });

  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c.id; });

  const storeNamesInBatch = new Set();
  admissions.forEach((a) => (a.items || []).forEach((it) => {
    const raw = String(it.store || '').trim();
    if (!raw) return;
    const dash = raw.indexOf(' - ');
    storeNamesInBatch.add((dash !== -1 ? raw.slice(dash + 3) : raw).trim());
  }));
  const existingStores = await prisma.clinicPharmacyStore.findMany();
  const storeByName = new Map(existingStores.map((s) => [s.name.trim().toLowerCase(), s.name]));
  for (const name of storeNamesInBatch) {
    if (!name || storeByName.has(name.toLowerCase())) continue;
    await prisma.clinicPharmacyStore.create({ data: { name } });
    storeByName.set(name.toLowerCase(), name);
  }
  const resolveStoreLabel = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    const dash = trimmed.indexOf(' - ');
    const name = (dash !== -1 ? trimmed.slice(dash + 3) : trimmed).trim();
    return storeByName.get(name.toLowerCase()) || name || null;
  };

  const admissionNos = admissions.map((a) => String(a.admissionNo || '').trim()).filter(Boolean);
  const existing = admissionNos.length
    ? await prisma.clinicPanelMedicineIssuanceTxnAdmission.findMany({
        where: { admissionNo: { in: admissionNos } },
        select: { id: true, admissionNo: true },
      })
    : [];
  const existingByNo = new Map(existing.map((a) => [a.admissionNo, a.id]));

  let imported = 0, refreshed = 0, skipped = 0, itemsCreated = 0;
  const seenInBatch = new Set();

  for (const adm of admissions) {
    const no = String(adm.admissionNo || '').trim();
    if (!no || seenInBatch.has(no) || !Array.isArray(adm.items) || !adm.items.length) { skipped += 1; continue; }
    seenInBatch.add(no);

    const key = String(adm.companyName || '').trim().toLowerCase();
    const panelCompanyId = companyByName[key] || (companyNameMap && companyNameMap[key]) || null;

    const admitDt = new Date(adm.admitDate);
    if (Number.isNaN(admitDt.getTime())) { skipped += 1; continue; }
    const disDt = adm.dischargeDate ? new Date(adm.dischargeDate) : admitDt;

    const existingId = existingByNo.get(no);
    let issuanceAdmissionId;

    if (existingId) {
      issuanceAdmissionId = existingId;
      await prisma.clinicPanelMedicineIssuanceTxnAdmission.update({
        where: { id: issuanceAdmissionId },
        data: { patientName: adm.patientName || null, panelCompanyId, admitDate: admitDt, dischargeDate: disDt },
      });
      await prisma.clinicPanelMedicineIssuanceTxnItem.deleteMany({ where: { issuanceAdmissionId } });
      refreshed += 1;
    } else {
      const created = await prisma.clinicPanelMedicineIssuanceTxnAdmission.create({
        data: { admissionNo: no, patientName: adm.patientName || null, panelCompanyId, admitDate: admitDt, dischargeDate: disDt },
      });
      issuanceAdmissionId = created.id;
      imported += 1;
    }

    const itemRows = adm.items.map((it, idx) => {
      const qty = Number(it.qty) || 0;
      const rate = Number(it.rate) || 0;
      const medDt = it.medDate ? new Date(it.medDate) : admitDt;
      return {
        issuanceAdmissionId,
        description: String(it.description || '').trim() || 'Medicine',
        medDate: Number.isNaN(medDt.getTime()) ? admitDt : medDt,
        qty, rate,
        amount: Number.isFinite(Number(it.amount)) ? Number(it.amount) : qty * rate,
        store: resolveStoreLabel(it.store),
        sortOrder: idx,
      };
    });
    await prisma.clinicPanelMedicineIssuanceTxnItem.createMany({ data: itemRows });
    itemsCreated += itemRows.length;
  }

  return { imported, refreshed, skipped, itemsCreated };
}

// ─── Live admission medicine (Provisional Bill > Pharmacy Bill tab) ─────────
// Both stores of that tab, as one list per admission:
//   • Hospital / In-House Store — Inventory Sales Invoices billed against the
//     admission number (customerType 'admission').
//   • Outside Hospital Store    — ClinicProvisionalPharmacyItem, store per line.
// category 'cash' = every non-panel admission, 'panel' = patientCategory
// 'panel'. Discharge date follows the Provisional Bill rule: Discharge
// Certificate first, else the latest status change to 'discharge'.
// storeFilter: 'ALL' | 'hospital' | a ClinicPharmacyStore id.
const HOSPITAL_STORE_LABEL = 'HOSPITAL STORE'; // same spelling as Pharmacy Stores + legacy uploads
const MED_ISSUANCE_STATUS_LABEL = { active: 'ADMIT', discharge: 'DISCHARGE', closed: 'CLOSE', wipeout: 'WIPEOUT' };

// Only the Pharmacy Stores entry actually called "HOSPITAL STORE" stands for
// the In-House (Sales Invoice) medicine. Match the name exactly — a loose
// /hospital/i test also caught "AL SHIFA HOSPITAL PHARMACY" and pulled the
// In-House lines into that store's report (owner, 2026-11-12).
function isHospitalStoreName(name) {
  return String(name || '').trim().toUpperCase() === HOSPITAL_STORE_LABEL;
}

function medicineDateRange(fromDate, toDate) {
  return { gte: new Date(`${fromDate}T00:00:00`), lte: new Date(`${toDate}T23:59:59.999`) };
}

function localYmd(d) {
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

async function loadLiveAdmissionMedicines({ category, scopeMode, admissionNo, dateType, fromDate, toDate, panelCompanyId, storeFilter }) {
  const where = { patientCategory: category === 'panel' ? 'panel' : { not: 'panel' } };
  if (category === 'panel' && panelCompanyId && panelCompanyId !== 'ALL') where.panelCompanyId = Number(panelCompanyId);

  const byDate = scopeMode === 'date' && fromDate && toDate;
  const range = byDate ? medicineDateRange(fromDate, toDate) : null;
  if (scopeMode === 'admission') {
    if (!admissionNo) return [];
    where.admissionNo = String(admissionNo).trim();
  } else if (byDate && dateType === 'admission') {
    where.createdAt = range;
  } else if (byDate && dateType === 'discharge') {
    const [certs, logs] = await Promise.all([
      prisma.clinicDischargeCertificate.findMany({ where: { dischargeDate: range }, select: { admissionId: true } }),
      prisma.clinicAdmissionStatusLog.findMany({ where: { toStatus: 'discharge', changedAt: range, admissionId: { not: null } }, select: { admissionId: true } }),
    ]);
    where.id = { in: [...new Set([...certs, ...logs].map((r) => r.admissionId))] };
  } else if (byDate && dateType === 'medicine') {
    const [pharm, sales] = await Promise.all([
      prisma.clinicProvisionalPharmacyItem.findMany({ where: { medDate: range }, select: { admissionId: true }, distinct: ['admissionId'] }),
      prisma.inventorySalesInvoice.findMany({ where: { customerType: 'admission', invoiceDate: range }, select: { customerName: true }, distinct: ['customerName'] }),
    ]);
    where.OR = [
      { id: { in: pharm.map((r) => r.admissionId) } },
      { admissionNo: { in: sales.map((r) => r.customerName).filter(Boolean) } },
    ];
  }

  const admissions = await prisma.clinicAdmission.findMany({
    where,
    select: {
      id: true, admissionNo: true, patientTitle: true, patientName: true, status: true,
      panelCompanyId: true, createdAt: true,
      dischargeCertificate: { select: { dischargeDate: true } },
    },
  });
  if (!admissions.length) return [];

  const ids = admissions.map((a) => a.id);
  const nos = admissions.map((a) => a.admissionNo);
  const medRange = byDate && dateType === 'medicine' ? range : undefined;
  // The Pharmacy Stores entry named "HOSPITAL STORE" also stands for the
  // In-House (Sales Invoice) medicine, so picking it brings both. Any other
  // store brings only its own lines, even when "hospital" appears in its name.
  let wantHospital = true;
  let wantOutside = true;
  let outsideStoreId = null;
  if (storeFilter === 'hospital') {
    wantOutside = false;
  } else if (storeFilter && storeFilter !== 'ALL') {
    outsideStoreId = Number(storeFilter);
    const store = await prisma.clinicPharmacyStore.findUnique({ where: { id: outsideStoreId }, select: { name: true } });
    wantHospital = isHospitalStoreName(store?.name);
  }

  const [logs, pharmItems, salesItems] = await Promise.all([
    prisma.clinicAdmissionStatusLog.findMany({
      where: { admissionId: { in: ids }, toStatus: 'discharge' },
      orderBy: { changedAt: 'desc' },
      select: { admissionId: true, changedAt: true },
    }),
    wantOutside
      ? prisma.clinicProvisionalPharmacyItem.findMany({
          where: { admissionId: { in: ids }, ...(medRange ? { medDate: medRange } : {}), ...(outsideStoreId ? { storeId: outsideStoreId } : {}) },
          include: { store: { select: { name: true } } },
          orderBy: [{ medDate: 'asc' }, { id: 'asc' }],
        })
      : [],
    wantHospital
      ? prisma.inventorySalesInvoice.findMany({
          where: { customerType: 'admission', customerName: { in: nos } },
          include: { item: { select: { name: true } } },
          orderBy: [{ invoiceDate: 'asc' }, { id: 'asc' }],
        }).then((all) => {
          // Same counting as the Provisional Bill (effectiveAdmissionInvoiceLines),
          // per admission over all its invoices — then the medicine-date range.
          const byAdm = new Map();
          all.forEach((l) => { if (!byAdm.has(l.customerName)) byAdm.set(l.customerName, []); byAdm.get(l.customerName).push(l); });
          return [...byAdm.values()].flatMap(effectiveAdmissionInvoiceLines)
            .filter((l) => !medRange || (l.invoiceDate >= medRange.gte && l.invoiceDate <= medRange.lte));
        })
      : [],
  ]);

  const statusDischarge = new Map();
  logs.forEach((l) => { if (!statusDischarge.has(l.admissionId)) statusDischarge.set(l.admissionId, l.changedAt); });

  const itemsByAdmission = new Map(admissions.map((a) => [a.id, []]));
  const idByNo = new Map(admissions.map((a) => [a.admissionNo, a.id]));
  salesItems.forEach((s) => {
    itemsByAdmission.get(idByNo.get(s.customerName))?.push({
      // MRN returns are minus lines on the same admission invoices.
      description: `${s.quantity < 0 ? 'Return: ' : ''}${s.item?.name || 'Medicine'}`, medDate: s.invoiceDate,
      rate: s.saleRate, qty: s.quantity, amount: s.totalAmount,
      store: HOSPITAL_STORE_LABEL, createdByName: s.createdByName, createdAt: s.createdAt,
    });
  });
  pharmItems.forEach((p) => {
    itemsByAdmission.get(p.admissionId)?.push({
      description: p.medicine, medDate: p.medDate,
      rate: p.rate, qty: p.qty, amount: p.amount,
      store: p.store?.name || null, createdByName: p.createdByName, createdAt: p.createdAt,
    });
  });

  return admissions
    .map((a) => {
      const dischargeDate = a.dischargeCertificate?.dischargeDate || statusDischarge.get(a.id) || null;
      return {
        id: `live-${a.id}`,
        admissionNo: a.admissionNo,
        // Skip the title when the name already carries one ("MS. MESHA").
        patientName: fullPatientName(a.patientTitle, a.patientName),
        panelCompanyId: a.panelCompanyId,
        admitDate: a.createdAt,
        dischargeDate,
        status: MED_ISSUANCE_STATUS_LABEL[a.status] || String(a.status || '').toUpperCase(),
        items: itemsByAdmission.get(a.id).sort((x, y) => new Date(x.medDate) - new Date(y.medDate)),
      };
    })
    // A discharge-date filter matched on certificate OR status-log date —
    // keep only admissions whose effective discharge date is in range.
    .filter((a) => !(byDate && dateType === 'discharge') || (a.dischargeDate && new Date(a.dischargeDate) >= range.gte && new Date(a.dischargeDate) <= range.lte))
    .filter((a) => a.items.length);
}

// Panels > Medicine Report, OPD (owner, 2026-11-05): the OPD Bill's Pharmacy tab,
// one row per bill. A Slip # — any slip of the bill — brings that bill alone;
// without one, every bill's medicine dated inside the range.
// A slip with medicine but no OPD Bill opened (owner, 2026-12-24) reports on
// its own — one row under its Slip #, its Inventory (panel_opd Sales
// Invoices) and Al Shifa Pharmacy (GIN / accepted MRN) lines — instead of
// staying invisible. Where a bill exists nothing changes, so the bill's
// hand-typed Outside Store lines are never lost.
async function loadOpdBillMedicines({ slipNo, fromDate, toDate, panelCompanyId }) {
  const slip = String(slipNo || '').trim();
  const companyId = panelCompanyId && panelCompanyId !== 'ALL' ? Number(panelCompanyId) : null;
  const range = slip ? null : medicineDateRange(fromDate, toDate);
  const inRange = (d) => !range || (new Date(d) >= range.gte && new Date(d) <= range.lte);
  const companyOk = (id) => !companyId || id === companyId;

  let bills;
  let loneVisits = [];
  if (slip) {
    const visit = await prisma.clinicOpdVisit.findFirst({ where: { serialNo: slip } });
    const bill = await prisma.clinicPanelOpdBill.findFirst({ where: { serialNo: slip } })
      || (visit ? await findOpdBillForVisit(visit) : null);
    bills = bill && companyOk(bill.panelCompanyId) ? [bill] : [];
    if (!bill && visit && companyOk(visit.panelCompanyId)) loneVisits = [visit];
  } else {
    // A medicine's date can sit outside its bill's open-to-close days.
    const dated = await prisma.clinicPanelOpdBillPharmacyItem.findMany({ where: { medDate: range }, select: { opdBillId: true }, distinct: ['opdBillId'] });
    bills = await prisma.clinicPanelOpdBill.findMany({
      where: {
        ...(companyId ? { panelCompanyId: companyId } : {}),
        OR: [
          { id: { in: dated.map((d) => d.opdBillId) } },
          { startAt: { lte: range.lte }, OR: [{ closedAt: null }, { closedAt: { gte: range.gte } }] },
        ],
      },
    });
  }

  const rows = [];
  const covered = new Set(); // slip #s already reported through a bill
  const seenBills = new Set();
  const addBill = async (bill) => {
    if (seenBills.has(bill.id)) return;
    seenBills.add(bill.id);
    const { admission, pharmacyRows, slips } = await getPanelOpdBillDetail(bill.id);
    (slips || []).forEach((sl) => covered.add(sl.serialNo));
    rows.push({
      id: `opd-${bill.id}`,
      admissionNo: bill.serialNo,
      patientName: admission.patientName,
      panelCompanyId: bill.panelCompanyId,
      admitDate: bill.startAt,
      dischargeDate: bill.closedAt,
      items: pharmacyRows
        .filter((r) => inRange(r.date))
        .map((r) => ({
          description: r.medicine, medDate: r.date, rate: r.rate, qty: r.qty, amount: r.amount,
          store: r.source === 'hospital' ? HOSPITAL_STORE_LABEL : r.storeName,
        }))
        .sort((x, y) => new Date(x.medDate) - new Date(y.medDate)),
    });
  };
  for (const bill of bills) await addBill(bill);

  if (range) {
    // Slips with medicine inside the range that no listed bill covers: the
    // bill they belong to (one that closed before the range), else the slip
    // alone. MRN dates are the PKT day of acceptance — a day either side here,
    // the exact day is checked line by line below.
    const wide = { gte: new Date(range.gte.getTime() - 86400000), lte: new Date(range.lte.getTime() + 86400000) };
    const [inv, gins, mrns] = await Promise.all([
      prisma.inventorySalesInvoice.findMany({ where: { customerType: 'panel_opd', invoiceDate: range }, select: { customerName: true }, distinct: ['customerName'] }),
      prisma.pharmacyGIN.findMany({ where: { opdSlipNo: { not: null }, issueDate: wide }, select: { opdSlipNo: true }, distinct: ['opdSlipNo'] }),
      prisma.pharmacyMRN.findMany({ where: { status: 'accepted', opdSlipNo: { not: null }, verifiedAt: wide }, select: { opdSlipNo: true }, distinct: ['opdSlipNo'] }),
    ]);
    const candidates = [...new Set([...inv.map((r) => r.customerName), ...gins.map((g) => g.opdSlipNo), ...mrns.map((m) => m.opdSlipNo)].filter(Boolean))]
      .filter((no) => !covered.has(no));
    const visits = candidates.length
      ? await prisma.clinicOpdVisit.findMany({ where: { serialNo: { in: candidates } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
      : [];
    for (const v of visits) {
      if (covered.has(v.serialNo)) continue;
      const bill = await findOpdBillForVisit(v);
      if (bill) {
        if (companyOk(bill.panelCompanyId)) await addBill(bill);
        covered.add(v.serialNo);
      } else if (companyOk(v.panelCompanyId)) {
        loneVisits.push(v);
      }
    }
  }

  for (const v of loneVisits) {
    const [inv, pharmacy] = await Promise.all([
      prisma.inventorySalesInvoice.findMany({
        where: { customerType: 'panel_opd', customerName: v.serialNo },
        include: { item: { select: { name: true } } },
        orderBy: [{ invoiceDate: 'asc' }, { id: 'asc' }],
      }),
      slipPharmacyRows([v.serialNo]),
    ]);
    const items = [
      ...inv.map((si) => ({
        description: `${si.quantity < 0 ? 'Return: ' : ''}${si.item?.name || '—'}`, medDate: si.invoiceDate,
        rate: si.saleRate, qty: si.quantity, amount: si.totalAmount, store: HOSPITAL_STORE_LABEL,
      })),
      ...pharmacy.map((r) => ({ description: r.medicine, medDate: r.date, rate: r.rate, qty: r.qty, amount: r.amount, store: r.storeName })),
    ].filter((i) => inRange(i.medDate)).sort((x, y) => new Date(x.medDate) - new Date(y.medDate));
    if (!items.length) continue;
    rows.push({
      id: `opdslip-${v.id}`,
      admissionNo: v.serialNo,
      patientName: fullPatientName(v.patientType, v.patientName),
      panelCompanyId: v.panelCompanyId,
      admitDate: v.createdAt,
      dischargeDate: null,
      items,
    });
  }
  return rows;
}

// Does an uploaded (legacy .xls) item's free-text store label match the
// chosen store filter?
function uploadedStoreMatches(label, storeFilter, storeName) {
  if (!storeFilter || storeFilter === 'ALL') return true;
  if (storeFilter === 'hospital') return isHospitalStoreName(label);
  const l = String(label || '').toLowerCase();
  return !!storeName && l.includes(storeName.toLowerCase());
}

// Clinic > Report > Medicine Issuance — "MADICAL ISSUANCE REPORT FOR CASH".
// Cash (non-panel) admissions' Pharmacy Bill medicine, live from the
// Provisional Bill, plus whatever was uploaded from the legacy .xls into
// ClinicPanelMedicineIssuanceTxn* (same admission # → one block).
// dateType: 'admission' | 'discharge' | 'medicine'. Details are grouped by
// admit date (Day Wise Total), one block per admission with all its lines.
async function getPanelMedicineIssuanceTxnReport({ scopeMode, admissionNo, dateType, fromDate, toDate, storeFilter, viewMode }) {
  const byDate = scopeMode === 'date' && fromDate && toDate;
  const range = byDate ? medicineDateRange(fromDate, toDate) : null;
  const storeName = storeFilter && storeFilter !== 'ALL' && storeFilter !== 'hospital'
    ? (await prisma.clinicPharmacyStore.findUnique({ where: { id: Number(storeFilter) }, select: { name: true } }))?.name
    : null;

  const where = {};
  if (scopeMode === 'admission' && admissionNo) where.admissionNo = String(admissionNo).trim();
  if (byDate && dateType === 'admission') where.admitDate = range;
  if (byDate && dateType === 'discharge') where.dischargeDate = range;
  if (byDate && dateType === 'medicine') where.items = { some: { medDate: range } };

  const [uploadedRows, live] = await Promise.all([
    prisma.clinicPanelMedicineIssuanceTxnAdmission.findMany({
      where,
      include: { items: { orderBy: [{ medDate: 'asc' }, { sortOrder: 'asc' }] } },
    }),
    loadLiveAdmissionMedicines({ category: 'cash', scopeMode, admissionNo, dateType, fromDate, toDate, storeFilter }),
  ]);

  const byNo = new Map(live.map((a) => [a.admissionNo, a]));
  uploadedRows.forEach((u) => {
    const items = u.items
      .filter((i) => uploadedStoreMatches(i.store, storeFilter, storeName))
      .filter((i) => !(byDate && dateType === 'medicine') || (i.medDate && i.medDate >= range.gte && i.medDate <= range.lte))
      .map((i) => ({
        description: i.description, medDate: i.medDate, rate: i.rate, qty: i.qty, amount: i.amount,
        store: i.store, createdByName: null, createdAt: null,
      }));
    if (!items.length) return;
    const existing = byNo.get(u.admissionNo);
    if (existing) {
      existing.items = [...items, ...existing.items];
      return;
    }
    byNo.set(u.admissionNo, {
      id: `upload-${u.id}`, admissionNo: u.admissionNo, patientName: u.patientName,
      admitDate: u.admitDate, dischargeDate: u.dischargeDate, status: null, items,
    });
  });
  const admissions = [...byNo.values()].sort((x, y) =>
    (new Date(x.admitDate || 0) - new Date(y.admitDate || 0)) || x.admissionNo.localeCompare(y.admissionNo));
  const sum = (items) => items.reduce((s, i) => s + Number(i.amount || 0), 0);

  if (viewMode === 'summary') {
    const rows = admissions.map((a) => ({
      admissionNo: a.admissionNo, patientName: a.patientName, status: a.status,
      admitDate: a.admitDate, dischargeDate: a.dischargeDate,
      itemCount: a.items.length, total: sum(a.items),
    }));
    return { mode: 'summary', rows, grandTotal: rows.reduce((s, r) => s + r.total, 0) };
  }

  const dayMap = new Map(); // admit 'YYYY-MM-DD' -> patients
  admissions.forEach((a) => {
    const dayKey = a.admitDate ? localYmd(a.admitDate) : '—';
    if (!dayMap.has(dayKey)) dayMap.set(dayKey, []);
    dayMap.get(dayKey).push({
      admissionNo: a.admissionNo, patientName: a.patientName, status: a.status,
      admitDate: a.admitDate, dischargeDate: a.dischargeDate,
      items: a.items.map((i, idx) => ({ sno: idx + 1, ...i })),
      patientTotal: sum(a.items),
    });
  });
  const days = [...dayMap.entries()]
    .sort(([x], [y]) => x.localeCompare(y))
    .map(([date, patients]) => ({ date, patients, dayTotal: patients.reduce((s, p) => s + p.patientTotal, 0) }));
  return { mode: 'details', days, grandTotal: days.reduce((s, d) => s + d.dayTotal, 0) };
}

// Panels > Reports > OPD Admit Report ("Admission" scope, "Details" view) —
// bulk import for the legacy "ADMISSION WISE PANEL REPORT" (RptAdmitPanel.rpt)
// Excel export. Same standalone architecture as the Medicine Report import
// above (see its comment right before previewPanelMedicineIssuanceImport) —
// never creates or matches a ClinicAdmission, everything lands only in
// ClinicPanelAdmitReportAdmission/Dept, keyed by admissionNo as plain text.
// Employee is kept as plain text (no master-list resolution — there's no
// established "match Panel Employee by name" convention anywhere else in
// this file to reuse); Company reuses the exact same resolve/unmatched-code
// flow as Medicine Report since that's shared master data, not the "fake
// admission" problem the standalone redesign exists to avoid.
async function previewPanelAdmitReportImport({ admissionNos, companyNames, totalRows, totalAmount }) {
  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c; });
  const unmatchedCompanies = [...new Set((companyNames || []).map((n) => String(n).trim()).filter(Boolean))]
    .filter((name) => !companyByName[name.toLowerCase()]);

  const uniqueAdmNos = [...new Set((admissionNos || []).map((n) => String(n).trim()).filter(Boolean))];
  const existing = uniqueAdmNos.length
    ? await prisma.clinicPanelAdmitReportAdmission.findMany({
        where: { admissionNo: { in: uniqueAdmNos } },
        select: { admissionNo: true },
      })
    : [];
  const existingSet = new Set(existing.map((a) => a.admissionNo));

  let willCreate = 0, willRefresh = 0;
  uniqueAdmNos.forEach((no) => { if (existingSet.has(no)) willRefresh += 1; else willCreate += 1; });

  return {
    totalAdmissions: uniqueAdmNos.length, willCreate, willRefresh,
    totalRows: Number(totalRows) || 0, totalAmount: Number(totalAmount) || 0,
    unmatchedCompanies,
  };
}

async function confirmPanelAdmitReportImportBatch(admissions, { companyNameMap } = {}) {
  if (!Array.isArray(admissions) || !admissions.length) throw Object.assign(new Error('No admission found'), { status: 400 });

  const companies = await prisma.clinicPanelCompany.findMany();
  const companyByName = {};
  companies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c.id; });

  const admissionNos = admissions.map((a) => String(a.admissionNo || '').trim()).filter(Boolean);
  const existing = admissionNos.length
    ? await prisma.clinicPanelAdmitReportAdmission.findMany({
        where: { admissionNo: { in: admissionNos } },
        select: { id: true, admissionNo: true },
      })
    : [];
  const existingByNo = new Map(existing.map((a) => [a.admissionNo, a.id]));

  let imported = 0, refreshed = 0, skipped = 0, deptsCreated = 0;
  const seenInBatch = new Set();

  for (const adm of admissions) {
    const no = String(adm.admissionNo || '').trim();
    if (!no || seenInBatch.has(no) || !Array.isArray(adm.depts) || !adm.depts.length) { skipped += 1; continue; }
    seenInBatch.add(no);

    // Company is best-effort only, same as Medicine Report — an
    // unresolved/blank company name never drops the row, it just leaves
    // panelCompanyId null and the report shows "—".
    const key = String(adm.companyName || '').trim().toLowerCase();
    const panelCompanyId = companyByName[key] || (companyNameMap && companyNameMap[key]) || null;

    const admitDt = adm.admitDate ? new Date(adm.admitDate) : null;
    const disDt = adm.dischargeDate ? new Date(adm.dischargeDate) : null;

    const existingId = existingByNo.get(no);
    let reportAdmissionId;

    if (existingId) {
      reportAdmissionId = existingId;
      await prisma.clinicPanelAdmitReportAdmission.update({
        where: { id: reportAdmissionId },
        data: {
          patientName: adm.patientName || null, employeeName: adm.employeeName || null,
          panelCompanyId, status: adm.status || null, admitDate: admitDt, dischargeDate: disDt,
        },
      });
      // Full refresh — replaces this admission#'s dept rows wholesale, same
      // never-merge/never-append rule as Medicine Report's item refresh.
      await prisma.clinicPanelAdmitReportDept.deleteMany({ where: { reportAdmissionId } });
      refreshed += 1;
    } else {
      const created = await prisma.clinicPanelAdmitReportAdmission.create({
        data: {
          admissionNo: no, patientName: adm.patientName || null, employeeName: adm.employeeName || null,
          panelCompanyId, status: adm.status || null, admitDate: admitDt, dischargeDate: disDt,
        },
      });
      reportAdmissionId = created.id;
      imported += 1;
    }

    // Depts are created one at a time (not createMany) because — only when
    // this admission came from the "...with slip" export — each needs its
    // own id before its Slip children can be inserted underneath it.
    const slipRows = [];
    for (let idx = 0; idx < adm.depts.length; idx++) {
      const d = adm.depts[idx];
      const createdDept = await prisma.clinicPanelAdmitReportDept.create({
        data: {
          reportAdmissionId,
          dept: String(d.dept || '').trim() || 'ADMIT',
          slip: Number(d.slip) || 0,
          amount: Number(d.amount) || 0,
          sortOrder: idx,
        },
      });
      deptsCreated += 1;
      if (Array.isArray(d.slips)) {
        d.slips.forEach((s, sidx) => {
          slipRows.push({
            reportDeptId: createdDept.id,
            slipNo: Number.isFinite(Number(s.slipNo)) ? Number(s.slipNo) : null,
            patientName: s.patientName || null,
            amount: Number(s.amount) || 0,
            sortOrder: sidx,
          });
        });
      }
    }
    if (slipRows.length) await prisma.clinicPanelAdmitReportSlip.createMany({ data: slipRows });
  }

  return { imported, refreshed, skipped, deptsCreated };
}

// Panels > Reports > OPD Admit Report — "OPD" scope (owner, 2026-10-26).
// Live panel slips (every OPD department, Emergency, Ambulance) plus panel
// Antenatal registrations, grouped into one row per hospital business day
// (08:00 → 07:59 next morning PKT) per patient — Panel Employee + Dependent
// (none = SELF), or Company + Patient Name when no employee was picked (same
// identity as assertPanelPrimarySlip). Each row breaks down by department,
// and With Slip lists the slips. Cancelled slips are left out. Same shape as
// getPanelAdmitReport so the page renders both alike.
async function getPanelOpdAdmitReport({ fromDate, toDate, panelCompanyId }) {
  if (!fromDate || !toDate) throw Object.assign(new Error('From and To dates are required'), { status: 400 });
  // Business day D runs D 08:00 PKT (= D 03:00 UTC) → D+1 08:00 PKT.
  const start = new Date(`${fromDate}T03:00:00.000Z`);
  const end = new Date(`${toDate}T03:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
  end.setUTCDate(end.getUTCDate() + 1);
  const companyId = panelCompanyId && String(panelCompanyId) !== 'ALL' ? Number(panelCompanyId) : null;

  const visitWhere = {
    paymentType: { equals: 'panel', mode: 'insensitive' },
    status: 'active',
    createdAt: { gte: start, lt: end },
  };
  const antWhere = { paymentType: { equals: 'panel', mode: 'insensitive' }, status: { not: 'cancelled' }, createdAt: { gte: start, lt: end } };
  if (companyId) { visitWhere.panelCompanyId = companyId; antWhere.panelCompanyId = companyId; }

  const [visits, antenatals] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: visitWhere,
      orderBy: { createdAt: 'asc' },
      select: { serialNo: true, patientName: true, department: true, totalAmount: true, createdAt: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true, admitNo: true },
    }),
    prisma.clinicAntenatal.findMany({
      where: antWhere,
      orderBy: { createdAt: 'asc' },
      select: { serialNo: true, antenatalNo: true, patientName: true, amount: true, createdAt: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true },
    }),
  ]);

  // A slip with the Admit # of an admission is on that admission's bill — the
  // Admit side lists it under the admission (it picks slips by Admit #), so it
  // is left out here, or it would count twice (owner, 2026-12-28).
  const admitNos = [...new Set(visits.map((v) => String(v.admitNo || '').trim()).filter(Boolean))];
  const admittedNos = new Set(admitNos.length
    ? (await prisma.clinicAdmission.findMany({ where: { admissionNo: { in: admitNos } }, select: { admissionNo: true } })).map((a) => a.admissionNo)
    : []);
  const slips = [
    ...visits.filter((v) => !admittedNos.has(String(v.admitNo || '').trim()))
      .map(({ admitNo, ...v }) => ({ ...v, dept: v.department || 'General OPD', slipNo: v.serialNo, amount: Number(v.totalAmount) || 0 })),
    ...antenatals.map((a) => ({ ...a, dept: 'Antenatal', slipNo: a.serialNo || a.antenatalNo, amount: Number(a.amount) || 0 })),
  ].sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt));

  const compIds = [...new Set(slips.map((r) => r.panelCompanyId).filter(Boolean))];
  const empIds = [...new Set(slips.map((r) => r.panelEmployeeId).filter(Boolean))];
  const depIds = [...new Set(slips.map((r) => r.panelDependentId).filter(Boolean))];
  const [companies, employees, dependents] = await Promise.all([
    compIds.length ? prisma.clinicPanelCompany.findMany({ where: { id: { in: compIds } }, select: { id: true, code: true, name: true } }) : [],
    empIds.length ? prisma.clinicPanelEmployee.findMany({ where: { id: { in: empIds } }, select: { id: true, name: true } }) : [],
    depIds.length ? prisma.clinicPanelEmployeeDependent.findMany({ where: { id: { in: depIds } }, select: { id: true, relation: true } }) : [],
  ]);
  const compById = new Map(companies.map((c) => [c.id, c]));
  const empName = new Map(employees.map((e) => [e.id, e.name]));
  const depRel = new Map(dependents.map((d) => [d.id, d.relation]));

  const groups = new Map();
  for (const sl of slips) {
    const bizDay = new Date(new Date(sl.createdAt).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
    const who = sl.panelEmployeeId
      ? `e${sl.panelEmployeeId}:${sl.panelDependentId || 0}`
      : `c${sl.panelCompanyId || 0}:${String(sl.patientName || '').trim().toUpperCase()}`;
    const key = `${bizDay}|${who}`;
    if (!groups.has(key)) {
      const comp = compById.get(sl.panelCompanyId);
      groups.set(key, {
        admissionNo: key,
        date: bizDay,
        patientName: sl.patientName,
        relation: sl.panelDependentId ? (depRel.get(sl.panelDependentId) || 'DEPENDENT').toUpperCase() : 'SELF',
        employeeName: empName.get(sl.panelEmployeeId) || '',
        companyName: comp ? comp.name : '',
        companyCode: comp ? comp.code : '',
        slip: 0,
        amount: 0,
        deptMap: new Map(),
        serials: [],
      });
    }
    const g = groups.get(key);
    if (sl.department !== undefined) g.serials.push(sl.serialNo);
    g.slip += 1;
    g.amount += sl.amount;
    if (!g.deptMap.has(sl.dept)) g.deptMap.set(sl.dept, { dept: sl.dept, slip: 0, amount: 0, slips: [] });
    const d = g.deptMap.get(sl.dept);
    d.slip += 1;
    d.amount += sl.amount;
    d.slips.push({ slipNo: sl.slipNo, patientName: sl.patientName, amount: sl.amount });
  }

  // Medicine (owner, 2026-12-28), two lines kept apart — the same lines the
  // panel bills read for the visit's slips:
  //   AL SHIFA   — Al Shifa Pharmacy GINs, less accepted returns;
  //   FAIR PRICE — the Hospital Store: Inventory GD "Panel Slip" → GIN →
  //                Sales Invoice 'panel_opd' (MRN returns are minus lines).
  // Medicine moved onto an admission is off its slip, so it isn't counted
  // here and on the Admit side both.
  const allSerials = [...new Set([...groups.values()].flatMap((g) => g.serials))];
  const alShifaBySlip = new Map();
  const fairPriceBySlip = new Map();
  const [alShifaRows, fairPriceRows] = await Promise.all([
    slipPharmacyRows(allSerials),
    allSerials.length ? prisma.inventorySalesInvoice.findMany({
      where: { customerType: 'panel_opd', customerName: { in: allSerials } },
      select: { customerName: true, totalAmount: true },
    }) : [],
  ]);
  alShifaRows.forEach((r) => alShifaBySlip.set(r.slipNo, (alShifaBySlip.get(r.slipNo) || 0) + Number(r.amount || 0)));
  fairPriceRows.forEach((r) => fairPriceBySlip.set(r.customerName, (fairPriceBySlip.get(r.customerName) || 0) + Number(r.totalAmount || 0)));
  const addMedicine = (g, dept, bySlip) => {
    const slipsWithMed = [...new Set(g.serials)].map((no) => ({ slipNo: no, amount: Math.round((bySlip.get(no) || 0) * 100) / 100 })).filter((x) => Math.abs(x.amount) >= 0.005);
    if (!slipsWithMed.length) return;
    const amount = Math.round(slipsWithMed.reduce((t, x) => t + x.amount, 0) * 100) / 100;
    g.deptMap.set(dept, { dept, slip: 0, amount, slips: slipsWithMed.map((x) => ({ slipNo: x.slipNo, patientName: g.patientName, amount: x.amount })) });
    g.amount += amount;
  };
  for (const g of groups.values()) {
    addMedicine(g, 'AL SHIFA', alShifaBySlip);
    addMedicine(g, 'FAIR PRICE', fairPriceBySlip);
  }

  const admissions = [...groups.values()].map(({ deptMap, serials, ...g }) => ({ ...g, depts: [...deptMap.values()] }));
  const totals = admissions.reduce((t, g) => { t.slip += g.slip; t.amount += g.amount; return t; }, { admissionCount: admissions.length, slip: 0, amount: 0 });
  return { admissions, totals };
}

// Panels > Reports > OPD Admit Report — "Admission" scope, "Details" view
// results. Reads only from the standalone tables above — never joins
// against ClinicAdmission. Header-row Slip/Amount are always derived from
// the dept breakdown rows rather than stored, so they can never drift.
async function getPanelAdmitReport({ dateType, fromDate, toDate, panelCompanyId }) {
  const where = {};
  if (panelCompanyId && panelCompanyId !== 'ALL') {
    where.panelCompanyId = Number(panelCompanyId);
  }
  if (fromDate && toDate) {
    const field = dateType === 'admit' ? 'admitDate' : 'dischargeDate';
    where[field] = { gte: new Date(`${fromDate}T00:00:00`), lte: new Date(`${toDate}T23:59:59`) };
  }

  const rows = await prisma.clinicPanelAdmitReportAdmission.findMany({
    where,
    include: {
      depts: {
        orderBy: { sortOrder: 'asc' },
        include: { slips: { orderBy: { sortOrder: 'asc' } } },
      },
    },
    orderBy: { admitDate: 'asc' },
  });

  const companyIds = [...new Set(rows.map((a) => a.panelCompanyId).filter(Boolean))];
  const companies = companyIds.length
    ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } } })
    : [];
  const companyById = new Map(companies.map((c) => [c.id, c]));

  const admissions = rows.map((a) => {
    const slip = a.depts.reduce((s, d) => s + Number(d.slip || 0), 0);
    const amount = a.depts.reduce((s, d) => s + Number(d.amount || 0), 0);
    return {
      admissionNo: a.admissionNo,
      patientName: a.patientName,
      employeeName: a.employeeName,
      companyName: companyById.get(a.panelCompanyId)?.name || null,
      status: a.status,
      admitDate: a.admitDate,
      dischargeDate: a.dischargeDate,
      slip, amount,
      depts: a.depts.map((d) => ({
        dept: d.dept, slip: d.slip, amount: d.amount,
        slips: d.slips.map((s) => ({ slipNo: s.slipNo, patientName: s.patientName, amount: s.amount })),
      })),
    };
  });

  // The import only covers files up to the legacy cut-over — every live
  // panel admission not on file is added from the live tables (owner,
  // 2026-10-27).
  const imported = new Set((await prisma.clinicPanelAdmitReportAdmission.findMany({ select: { admissionNo: true } })).map((r) => r.admissionNo));
  const live = (await getLivePanelAdmitRows({ dateType, fromDate, toDate, panelCompanyId })).filter((a) => !imported.has(a.admissionNo));
  admissions.push(...live);
  const dateKey = dateType === 'admit' ? 'admitDate' : 'dischargeDate';
  admissions.sort((x, y) => new Date(x[dateKey] || x.admitDate) - new Date(y[dateKey] || y.admitDate));

  const totals = {
    admissionCount: admissions.length,
    slip: admissions.reduce((s, a) => s + a.slip, 0),
    amount: admissions.reduce((s, a) => s + a.amount, 0),
  };

  return { mode: 'details', admissions, totals };
}

// Legacy report's short department names, so live and imported rows read alike.
const ADMIT_REPORT_DEPT = {
  LABORATORY: 'Lab', RADIOLOGY: 'XRAY', 'ULTRA SOUND, ECHO & COLOR DOPPLER': 'US', 'BLOOD BANK': 'BB',
  'CONSULTANT OPD': 'COPD', 'GENERAL OPD': 'GOPD', EMERGENCY: 'EMR',
};
const LIVE_ADMISSION_STATUS = { active: 'Admit', discharge: 'Discharge', closed: 'Closed' };

// Live panel admissions in the same shape as getPanelAdmitReport's rows:
// an ADMIT line for the admission itself, then the slips made against it
// (ClinicOpdVisit.admitNo) per department. Discharge date = Discharge
// Certificate, else when the file was moved to Discharge.
async function getLivePanelAdmitRows({ dateType, fromDate, toDate, panelCompanyId }) {
  const where = { panelCompanyId: { not: null }, status: { in: Object.keys(LIVE_ADMISSION_STATUS) } };
  if (panelCompanyId && panelCompanyId !== 'ALL') where.panelCompanyId = Number(panelCompanyId);
  const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
  const to = toDate ? new Date(`${toDate}T23:59:59.999`) : null;
  if (dateType === 'admit' && from && to) where.createdAt = { gte: from, lte: to };
  if (dateType !== 'admit') where.status = { in: ['discharge', 'closed'] };

  let rows = await prisma.clinicAdmission.findMany({
    where,
    select: { id: true, admissionNo: true, serialNo: true, patientName: true, status: true, createdAt: true, panelCompanyId: true, panelEmployeeId: true },
  });
  if (!rows.length) return [];
  const ids = rows.map((a) => a.id);
  const [certs, logs] = await Promise.all([
    prisma.clinicDischargeCertificate.findMany({ where: { admissionId: { in: ids } }, select: { admissionId: true, dischargeDate: true } }),
    prisma.clinicAdmissionStatusLog.findMany({ where: { admissionId: { in: ids }, toStatus: 'discharge' }, orderBy: { changedAt: 'asc' }, select: { admissionId: true, changedAt: true } }),
  ]);
  const disDate = new Map(logs.map((l) => [l.admissionId, l.changedAt]));
  certs.forEach((c) => { if (c.dischargeDate) disDate.set(c.admissionId, c.dischargeDate); });
  if (dateType !== 'admit' && from && to) {
    rows = rows.filter((a) => { const d = disDate.get(a.id); return d && d >= from && d <= to; });
  }
  if (!rows.length) return [];

  const empIds = [...new Set(rows.map((a) => a.panelEmployeeId).filter(Boolean))];
  const compIds = [...new Set(rows.map((a) => a.panelCompanyId).filter(Boolean))];
  const [visits, employees, companies] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: { admitNo: { in: rows.map((a) => a.admissionNo) }, status: 'active', paymentType: { not: 'canceled' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { serialNo: true, admitNo: true, patientName: true, department: true, totalAmount: true },
    }),
    empIds.length ? prisma.clinicPanelEmployee.findMany({ where: { id: { in: empIds } }, select: { id: true, name: true } }) : [],
    prisma.clinicPanelCompany.findMany({ where: { id: { in: compIds } }, select: { id: true, name: true } }),
  ]);
  const empName = new Map(employees.map((e) => [e.id, e.name]));
  const compName = new Map(companies.map((c) => [c.id, c.name]));
  const visitsByAdm = new Map();
  visits.forEach((v) => { if (!visitsByAdm.has(v.admitNo)) visitsByAdm.set(v.admitNo, []); visitsByAdm.get(v.admitNo).push(v); });
  const medicine = await admissionMedicineTotals(rows);

  return rows.map((a) => {
    const depts = [{ dept: 'ADMIT', slip: 1, amount: 0, slips: [{ slipNo: a.serialNo || a.admissionNo, patientName: a.patientName, amount: 0 }] }];
    (visitsByAdm.get(a.admissionNo) || []).forEach((v) => {
      const name = ADMIT_REPORT_DEPT[String(v.department || '').toUpperCase()] || v.department || 'MISC';
      let d = depts.find((x) => x.dept === name);
      if (!d) { d = { dept: name, slip: 0, amount: 0, slips: [] }; depts.push(d); }
      const amount = Number(v.totalAmount) || 0;
      d.slip += 1;
      d.amount += amount;
      d.slips.push({ slipNo: v.serialNo, patientName: v.patientName, amount });
    });
    // The two medicine lines, apart (owner, 2026-12-28).
    const med = medicine.get(a.id);
    if (med && Math.abs(med.alShifa) >= 0.005) depts.push({ dept: 'AL SHIFA', slip: 0, amount: med.alShifa, slips: [] });
    if (med && Math.abs(med.fairPrice) >= 0.005) depts.push({ dept: 'FAIR PRICE', slip: 0, amount: med.fairPrice, slips: [] });
    return {
      admissionNo: a.admissionNo,
      patientName: a.patientName,
      employeeName: empName.get(a.panelEmployeeId) || null,
      companyName: compName.get(a.panelCompanyId) || null,
      status: LIVE_ADMISSION_STATUS[a.status],
      admitDate: a.createdAt,
      dischargeDate: disDate.get(a.id) || null,
      slip: depts.reduce((s, d) => s + d.slip, 0),
      amount: depts.reduce((s, d) => s + d.amount, 0),
      depts,
    };
  });
}

// OPD / Admit Report (owner, 2026-12-28): each admission's medicine per
// store, kept apart — AL SHIFA (Al Shifa Hospital Pharmacy: its GIN lines /
// the Outside Store lines under that store) and FAIR PRICE (the Hospital
// Store's sales invoices). Once D&R is opened, from the Discharge Bill's
// Pharmacy rows (excluded rows left out; an old bill's one "Pharmacy" row,
// from before the per-store split, was the Hospital Store's); before that,
// the Provisional Bill's — nothing when its Pharmacy is excluded from the
// bill. Other Outside Stores aren't either column.
async function admissionMedicineTotals(adms) {
  const out = new Map();
  const ids = adms.map((a) => a.id);
  if (!ids.length) return out;
  const add = (id, key, amt) => {
    const m = out.get(id) || { alShifa: 0, fairPrice: 0 };
    m[key] = Math.round((m[key] + (Number(amt) || 0)) * 100) / 100;
    out.set(id, m);
  };
  const [drRows, flags] = await Promise.all([
    prisma.clinicDischargeBillItem.findMany({ where: { admissionId: { in: ids } }, select: { admissionId: true, source: true, description: true, amount: true, excluded: true } }),
    prisma.clinicAdmission.findMany({ where: { id: { in: ids } }, select: { id: true, admissionNo: true, pharmacyBillExcluded: true } }),
  ]);
  const opened = new Set(drRows.map((r) => r.admissionId));
  for (const r of drRows) {
    if (r.source !== 'pharmacy' || r.excluded) continue;
    const k = pharmacyStoreKey(r.description);
    if (k === AL_SHIFA_PHARMACY_NAME) add(r.admissionId, 'alShifa', r.amount);
    else if (k === HOSPITAL_PHARMACY_STORE_NAME || k === 'PHARMACY') add(r.admissionId, 'fairPrice', r.amount);
  }
  const prov = flags.filter((a) => !opened.has(a.id) && !a.pharmacyBillExcluded);
  if (!prov.length) return out;
  const [outside, invoices] = await Promise.all([
    prisma.clinicProvisionalPharmacyItem.findMany({
      where: { admissionId: { in: prov.map((a) => a.id) } },
      select: { admissionId: true, amount: true, store: { select: { name: true } } },
    }),
    prisma.inventorySalesInvoice.findMany({
      where: { customerType: 'admission', customerName: { in: prov.map((a) => a.admissionNo) } },
      orderBy: { invoiceDate: 'asc' },
    }),
  ]);
  outside.forEach((pi) => { if (pharmacyStoreKey(pi.store?.name) === AL_SHIFA_PHARMACY_NAME) add(pi.admissionId, 'alShifa', pi.amount); });
  const idByNo = new Map(prov.map((a) => [a.admissionNo, a.id]));
  const invByAdm = new Map();
  invoices.forEach((si) => { if (!invByAdm.has(si.customerName)) invByAdm.set(si.customerName, []); invByAdm.get(si.customerName).push(si); });
  for (const [no, lines] of invByAdm) {
    effectiveAdmissionInvoiceLines(lines).forEach((si) => add(idByNo.get(no), 'fairPrice', si.totalAmount));
  }
  return out;
}

// Panels > Reports > Doctor Wise Statement — bulk import for the legacy
// "Statement of Consultant for Indoor Files" export. Standalone, same
// architecture/rationale as every other Panel report import in this file
// (see previewPanelMedicineIssuanceImport's comment) — never creates or
// matches a ClinicAdmission. A source file is scoped to one doctor;
// re-importing wipes and recreates every voucher already on file for that
// doctorCode, since a fresh export for a doctor is that doctor's current
// complete truth (see the model comment in schema.prisma).
async function previewDoctorStatementImport({ doctorCode, doctorName, companyNames, totalVouchers, totalItems, totalAmount }) {
  const code = String(doctorCode || '').trim();
  const name = String(doctorName || '').trim();
  if (!code) throw Object.assign(new Error('Doctor code not found in the file'), { status: 400 });

  // The file's own doctor code is a LEGACY code (e.g. "1030") that does not
  // necessarily match this doctor's live ClinicDoctor.code (e.g. "DAA") —
  // resolve by NAME instead, same principle as Company resolution elsewhere.
  const [doctor, existingCount, companies] = await Promise.all([
    name ? prisma.clinicDoctor.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } }) : null,
    prisma.clinicDoctorStatementVoucher.count({ where: { doctorCode: code } }),
    prisma.clinicPanelCompany.findMany(),
  ]);
  const companyByName = new Set(companies.map((c) => c.name.trim().toLowerCase()));
  const unmatchedCompanies = [...new Set((companyNames || []).map((n) => String(n).trim()).filter(Boolean))]
    .filter((cName) => !companyByName.has(cName.toLowerCase()));

  return {
    doctorCode: code,
    doctorName: name,
    doctorMatched: Boolean(doctor),
    doctorRealCode: doctor?.code || null,
    willReplace: existingCount > 0,
    existingVoucherCount: existingCount,
    totalVouchers: Number(totalVouchers) || 0,
    totalItems: Number(totalItems) || 0,
    totalAmount: Number(totalAmount) || 0,
    unmatchedCompanies,
  };
}

async function confirmDoctorStatementImport({ doctorCode, doctorName, companies }) {
  const code = String(doctorCode || '').trim();
  const name = String(doctorName || '').trim();
  if (!code || !Array.isArray(companies) || !companies.length) {
    throw Object.assign(new Error('Doctor code or company data not found'), { status: 400 });
  }

  const [matchedDoctor, panelCompanies] = await Promise.all([
    name ? prisma.clinicDoctor.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } }) : null,
    prisma.clinicPanelCompany.findMany(),
  ]);
  const clinicDoctorId = matchedDoctor?.id || null;
  const companyByName = {};
  panelCompanies.forEach((c) => { companyByName[c.name.trim().toLowerCase()] = c.id; });

  // Full refresh — this doctor's statement is replaced wholesale with
  // whatever this file says (cascades to every item under each voucher).
  await prisma.clinicDoctorStatementVoucher.deleteMany({ where: { doctorCode: code } });

  let vouchersCreated = 0, itemsCreated = 0;
  let sortOrder = 0;

  for (const comp of companies) {
    const companyName = String(comp.companyName || '').trim();
    if (!companyName || !Array.isArray(comp.vouchers)) continue;
    const key = companyName.toLowerCase();
    const panelCompanyId = companyByName[key] || null;

    for (const v of comp.vouchers) {
      if (!Array.isArray(v.items) || !v.items.length) continue;
      const createdVoucher = await prisma.clinicDoctorStatementVoucher.create({
        data: {
          doctorCode: code, doctorName: name, clinicDoctorId,
          companyCode: comp.companyCode || null, companyName, panelCompanyId,
          totalPatients: Number(v.totalPatients) || v.items.length,
          totalAmount: Number(v.totalAmount) || v.items.reduce((s, it) => s + (Number(it.amount) || 0), 0),
          amountWords: v.amountWords || null,
          signeeName: v.signeeName || null,
          sortOrder: sortOrder++,
        },
      });
      vouchersCreated += 1;

      const itemRows = v.items.map((it, idx) => ({
        voucherId: createdVoucher.id,
        admissionNo: String(it.admissionNo || '').trim(),
        patientName: String(it.patientName || '').trim(),
        surgery: it.surgery || null,
        opDate: it.opDate ? new Date(it.opDate) : null,
        amount: Number(it.amount) || 0,
        sortOrder: idx,
      }));
      await prisma.clinicDoctorStatementItem.createMany({ data: itemRows });
      itemsCreated += itemRows.length;
    }
  }

  return { vouchersCreated, itemsCreated, doctorMatched: Boolean(matchedDoctor) };
}

// Panels > Reports > Doctor Wise Statement — results. Reads only from the
// standalone tables above. Doctor is matched by clinicDoctorId (resolved by
// NAME at import time — the file's own doctorCode is a legacy code that
// doesn't necessarily match ClinicDoctor.code, see confirm above). Date
// range is best-effort against each item's own Op. Date — an item with no
// Op. Date (e.g. a plain "General Admission" line, never a surgery) always
// passes through rather than being hidden, since the source file itself
// includes those undated rows in every date-ranged export it produces.
async function getDoctorStatement({ doctorId, fromDate, toDate }) {
  const doctor = await prisma.clinicDoctor.findUnique({ where: { id: Number(doctorId) } });
  if (!doctor) throw Object.assign(new Error('Doctor not found'), { status: 404 });

  const vouchers = await prisma.clinicDoctorStatementVoucher.findMany({
    where: { clinicDoctorId: doctor.id },
    include: { items: { orderBy: { sortOrder: 'asc' } } },
    orderBy: { sortOrder: 'asc' },
  });

  const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
  const to = toDate ? new Date(`${toDate}T23:59:59`) : null;
  const inRange = (d) => {
    if (!d) return true;
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  };

  const companyIds = [...new Set(vouchers.map((v) => v.panelCompanyId).filter(Boolean))];
  const panelCompanies = companyIds.length
    ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } } })
    : [];
  const companyById = new Map(panelCompanies.map((c) => [c.id, c]));

  const filteredVouchers = vouchers
    .map((v) => ({ ...v, items: v.items.filter((it) => inRange(it.opDate)) }))
    .filter((v) => v.items.length);

  const companyMap = new Map();
  filteredVouchers.forEach((v) => {
    const key = v.panelCompanyId || v.companyName;
    if (!companyMap.has(key)) {
      companyMap.set(key, {
        companyCode: v.companyCode,
        companyName: companyById.get(v.panelCompanyId)?.name || v.companyName,
        vouchers: [],
      });
    }
    const amount = v.items.reduce((s, it) => s + Number(it.amount || 0), 0);
    companyMap.get(key).vouchers.push({
      totalPatients: v.items.length,
      totalAmount: amount,
      amountWords: v.amountWords,
      signeeName: v.signeeName,
      items: v.items.map((it) => ({
        admissionNo: it.admissionNo, patientName: it.patientName,
        surgery: it.surgery, opDate: it.opDate, amount: it.amount,
      })),
    });
  });

  const companiesOut = [...companyMap.values()].map((c) => ({
    ...c,
    totalPatients: c.vouchers.reduce((s, v) => s + v.totalPatients, 0),
    totalAmount: c.vouchers.reduce((s, v) => s + v.totalAmount, 0),
  })).sort((a, b) => a.companyName.localeCompare(b.companyName));

  const grandTotal = companiesOut.reduce((s, c) => s + c.totalAmount, 0);
  const grandPatients = companiesOut.reduce((s, c) => s + c.totalPatients, 0);

  return {
    doctor: { id: doctor.id, code: doctor.code, name: doctor.name },
    companies: companiesOut,
    grandTotal, grandPatients,
  };
}

async function getAdmissionForAdjustment(id) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(id) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  // A Panel file's codes as the OPD forms show them ("PQA / 39-MUH / 01"), so
  // an OPD slip picked for this file goes on Panel without the panel popup
  // (owner, 2026-12-18).
  if (admission.panelCompanyId) admission.panelLabel = await admissionPanelLabel(admission);
  return admission;
}

async function admissionPanelLabel({ panelCompanyId, panelEmployeeId, panelDependentId }) {
  const [company, employee, dependent] = await Promise.all([
    panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: Number(panelCompanyId) }, select: { code: true } }) : null,
    panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: Number(panelEmployeeId) }, select: { empCode: true } }) : null,
    panelDependentId ? prisma.clinicPanelEmployeeDependent.findUnique({ where: { id: Number(panelDependentId) }, select: { code: true } }) : null,
  ]);
  return [company?.code, employee?.empCode, dependent?.code].filter(Boolean).join(' / ');
}

async function updateAdmissionAdjustment(id, data, { isSuperAdmin = false } = {}) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(id) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  // Advance Payment: only the Super Admin changes it; the screen sends the
  // same amount back for everyone else, which leaves it as it is.
  let advanceChange = {};
  if (data.advancePayment !== undefined && data.advancePayment !== null && String(data.advancePayment).trim() !== '') {
    const amt = Number(data.advancePayment);
    if (!Number.isFinite(amt) || amt < 0) throw Object.assign(new Error('Enter a valid Advance Payment'), { status: 400 });
    const newAmt = Math.round(amt * 100) / 100;
    if (Math.abs(newAmt - (Number(admission.advancePayment) || 0)) > 0.004) {
      if (!isSuperAdmin) throw Object.assign(new Error('You may not change the Advance Payment — get the "Advance Payment edit" permission from the Super Admin'), { status: 403 });
      advanceChange = { advancePayment: newAmt };
    }
  }
  const newSerial = data.serialNo?.trim() || null;
  if (newSerial && newSerial !== admission.serialNo) {
    await assertSerialNoAvailable(newSerial, {
      admissionNo: data.admissionNo?.trim() || admission.admissionNo,
      patientName: data.patientName?.trim() || admission.patientName,
    });
  }

  const newBedId = data.bedId ? Number(data.bedId) : null;
  const oldBedId = admission.bedId;

  const updated = await prisma.clinicAdmission.update({
    where: { id: Number(id) },
    data: {
      serialNo:          data.serialNo?.trim() || null,
      admissionNo:       data.admissionNo?.trim() || '',
      mrNo:              data.mrNo ? Number(data.mrNo) : null,
      arrivedSlipNo:     data.arrivedSlipNo?.trim() || null,
      patientTitle:      data.patientTitle || 'Mr',
      patientCategory:   data.patientCategory || 'private',
      patientName:       data.patientName?.trim() || '',
      relationType:      data.relationType || null,
      relationName:      data.relationName?.trim() || null,
      ageYears:          data.ageYears ? Number(data.ageYears) : 0,
      ageMonths:         data.ageMonths ? Number(data.ageMonths) : 0,
      ageDays:           data.ageDays ? Number(data.ageDays) : 0,
      gender:            data.gender || 'male',
      address:           data.address?.trim() || null,
      phoneNo:           data.phoneNo?.trim() || null,
      arrivedUnderRmo:   data.arrivedUnderRmo?.trim() || null,
      consultantId:      data.consultantId ? Number(data.consultantId) : null,
      referredBy:        data.referredBy?.trim() || null,
      authorityLetter:   Boolean(data.authorityLetter),
      responsibleParty:  data.responsibleParty?.trim() || null,
      previousAdmission: data.previousAdmission?.trim() || null,
      // advancePayment: only when the Super Admin changed it (see above)
      ...advanceChange,
      roomCategoryId:    data.roomCategoryId ? Number(data.roomCategoryId) : null,
      bedId:             newBedId,
      surgery:           Boolean(data.surgery),
      surgeryTypeId:     data.surgeryTypeId ? Number(data.surgeryTypeId) : null,
      referralPatient:   Boolean(data.referralPatient),
      referralNote:      data.referralNote?.trim() || null,
      antenatal:         Boolean(data.antenatal),
      antenatalNo:       data.antenatalNo?.trim() || null,
      panelCompanyId:    data.panelCompanyId ? Number(data.panelCompanyId) : null,
      panelEmployeeId:   data.panelEmployeeId ? Number(data.panelEmployeeId) : null,
      panelDependentId:  data.panelDependentId ? Number(data.panelDependentId) : null,
    },
  });

  if (newBedId !== oldBedId) {
    if (oldBedId) {
      await releaseBedOrDelay(oldBedId).catch(() => {});
    }
    if (newBedId) {
      await prisma.clinicBed.update({ where: { id: newBedId }, data: { status: 'occupied', vacatedAt: null } }).catch(() => {});
    }
  }

  return updated;
}

// ─── Transactions > Admission Status Change ──────────────────────────────────
// File Status dropdown: active ("Admit") / discharge / closed / wipeout.
// Wipeout deletes the admission (and its payments, via cascade) after saving
// a full snapshot + reason into ClinicAdmissionWipeoutLog for the report.

const WIPEOUT_REASONS = ['Baby file not allowed', 'Billing to other admission', 'Cancelled file', 'Cash Received', 'Panel closed'];

async function updateAdmissionStatus(id, { status, reason, changedBy, changedAt }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(id) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  if (!['active', 'discharge', 'closed', 'wipeout'].includes(status)) {
    throw Object.assign(new Error('Invalid file status'), { status: 400 });
  }

  if (status === 'wipeout') {
    if (!reason?.trim() || !WIPEOUT_REASONS.includes(reason)) {
      throw Object.assign(new Error('A valid Reason is required for Wipeout'), { status: 400 });
    }

    await prisma.clinicAdmissionWipeoutLog.create({
      data: {
        admissionNo:       admission.admissionNo,
        serialNo:          admission.serialNo,
        mrNo:              admission.mrNo,
        arrivedSlipNo:     admission.arrivedSlipNo,
        patientTitle:      admission.patientTitle,
        patientCategory:   admission.patientCategory,
        patientName:       admission.patientName,
        ageYears:          admission.ageYears,
        ageMonths:         admission.ageMonths,
        ageDays:           admission.ageDays,
        gender:            admission.gender,
        address:           admission.address,
        phoneNo:           admission.phoneNo,
        arrivedUnderRmo:   admission.arrivedUnderRmo,
        consultantId:      admission.consultantId,
        referredBy:        admission.referredBy,
        authorityLetter:   admission.authorityLetter,
        responsibleParty:  admission.responsibleParty,
        previousAdmission: admission.previousAdmission,
        advancePayment:    admission.advancePayment,
        roomCategoryId:    admission.roomCategoryId,
        bedId:             admission.bedId,
        surgery:           admission.surgery,
        surgeryTypeId:     admission.surgeryTypeId,
        referralPatient:   admission.referralPatient,
        referralNote:      admission.referralNote,
        antenatal:         admission.antenatal,
        antenatalNo:       admission.antenatalNo,
        admittedAt:        admission.createdAt,
        reason:            reason.trim(),
        wipedOutBy:        changedBy || null,
      },
    });

    if (admission.bedId) {
      await releaseBedOrDelay(admission.bedId).catch(() => {});
    }
    await prisma.clinicAdmission.delete({ where: { id: Number(id) } });
    return { wiped: true };
  }

  // Nothing to do if Save is clicked without actually changing the status —
  // no reason required, no log entry, matches it being a true no-op.
  if (status === admission.status) {
    return admission;
  }

  if (!reason?.trim()) {
    throw Object.assign(new Error('A reason is required'), { status: 400 });
  }

  const updated = await prisma.clinicAdmission.update({ where: { id: Number(id) }, data: { status } });

  // Wipeout gets its own dedicated log/report (above, since the admission
  // row itself is gone after that) — every OTHER status transition lands
  // here instead, so "who moved this from Closed back to Admit, and why"
  // is always answerable later (see Reports > Status Change History).
  await prisma.clinicAdmissionStatusLog.create({
    data: {
      admissionId: admission.id,
      admissionNo: admission.admissionNo,
      patientName: fullPatientName(admission.patientTitle, admission.patientName),
      fromStatus: admission.status,
      toStatus: status,
      reason: reason.trim(),
      changedBy: changedBy || null,
      ...(changedAt ? { changedAt } : {}),
    },
  });

  if (admission.bedId) {
    if (status === 'active') {
      await prisma.clinicBed.update({ where: { id: admission.bedId }, data: { status: 'occupied', vacatedAt: null } }).catch(() => {});
    } else {
      await releaseBedOrDelay(admission.bedId).catch(() => {});
    }
  }

  return updated;
}

async function getAdmissionWipeoutReport() {
  return prisma.clinicAdmissionWipeoutLog.findMany({ orderBy: { wipedOutAt: 'desc' } });
}

async function getAdmissionStatusChangeHistory() {
  return prisma.clinicAdmissionStatusLog.findMany({ orderBy: { changedAt: 'desc' } });
}

// ─── Transactions > Bed Shifting ──────────────────────────────────────────────

async function getBedShiftHistory(admissionId) {
  return prisma.clinicBedShiftHistory.findMany({
    where: { admissionId: Number(admissionId) },
    orderBy: { id: 'desc' },
  });
}

// shiftedAt — optional (Provisional Bill's Bed Shift lets staff enter when
// the patient actually moved); defaults to now. Must fall after the admission
// / previous shift and not in the future.
async function shiftAdmissionBed(admissionId, { newBedId, shiftedBy, shiftedAt }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  if (admission.status !== 'active') throw Object.assign(new Error('Bed shift is only for an admitted patient — use "Correct Ward" on a discharged file'), { status: 400 });
  let when = new Date();
  if (shiftedAt) {
    when = new Date(shiftedAt);
    if (Number.isNaN(when.getTime())) throw Object.assign(new Error('Shift time is not valid'), { status: 400 });
    if (when > new Date(Date.now() + 5 * 60000)) throw Object.assign(new Error('Shift time cannot be in the future'), { status: 400 });
    const lastShift = await prisma.clinicBedShiftHistory.findFirst({ where: { admissionId: admission.id }, orderBy: { shiftedAt: 'desc' }, select: { shiftedAt: true } });
    const floor = lastShift?.shiftedAt && lastShift.shiftedAt > admission.createdAt ? lastShift.shiftedAt : admission.createdAt;
    if (when <= floor) throw Object.assign(new Error('Shift time must be after the admission / the previous shift'), { status: 400 });
  }

  const newBed = await prisma.clinicBed.findUnique({ where: { id: Number(newBedId) } });
  if (!newBed) throw Object.assign(new Error('Bed not found'), { status: 404 });
  if (newBed.status === 'not_working') throw Object.assign(new Error('This bed is "Not Working" — it cannot be selected'), { status: 400 });
  if (newBed.id === admission.bedId) throw Object.assign(new Error('The patient is already on this bed'), { status: 400 });

  const conflict = await prisma.clinicAdmission.findFirst({
    where: { status: 'active', bedId: newBed.id, id: { not: admission.id } },
  });
  if (conflict) throw Object.assign(new Error('This bed is already taken by another active patient'), { status: 409 });

  const oldBedId = admission.bedId;

  await prisma.clinicBedShiftHistory.create({
    data: { admissionId: admission.id, fromBedId: oldBedId, toBedId: newBed.id, shiftedBy: shiftedBy || null, shiftedAt: when },
  });

  const updated = await prisma.clinicAdmission.update({
    where: { id: admission.id },
    data: { bedId: newBed.id, roomCategoryId: newBed.roomCategoryId },
  });

  if (oldBedId) {
    await releaseBedOrDelay(oldBedId).catch(() => {});
  }
  await prisma.clinicBed.update({ where: { id: newBed.id }, data: { status: 'occupied', vacatedAt: null } }).catch(() => {});

  return updated;
}

// Provisional Bill "Ward Theek Karein" — the ward was picked wrong at
// admission (or never set, e.g. imported files): set the right Room Category
// for the WHOLE stay, no shift history. Admitted patients also move to a bed
// of that ward (old bed freed); Discharge / Closed files just get the ward
// (the patient has left — no bed). A file with bed-shift history is fixed
// through Bed Shift instead (its ward comes from the shifts).
async function correctAdmissionWard(admissionId, { roomCategoryId, bedId }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  if (!['active', 'discharge', 'closed'].includes(admission.status)) {
    throw Object.assign(new Error('The ward of this file cannot be changed'), { status: 400 });
  }
  const shifts = await prisma.clinicBedShiftHistory.count({ where: { admissionId: admission.id } });
  if (shifts) throw Object.assign(new Error('This file has a bed shift history — correct the ward through Bed Shift'), { status: 400 });
  const room = await prisma.clinicRoomCategory.findUnique({ where: { id: Number(roomCategoryId) } });
  if (!room) throw Object.assign(new Error('Choose a ward'), { status: 400 });

  if (admission.status !== 'active') {
    return prisma.clinicAdmission.update({ where: { id: admission.id }, data: { roomCategoryId: room.id, bedId: null } });
  }

  const newBedId = bedId ? Number(bedId) : null;
  if (!newBedId) throw Object.assign(new Error('Choose a bed'), { status: 400 });
  if (newBedId !== admission.bedId) {
    const bed = await prisma.clinicBed.findUnique({ where: { id: newBedId } });
    if (!bed || bed.roomCategoryId !== room.id) throw Object.assign(new Error('This bed is not in this ward'), { status: 400 });
    if (bed.status === 'not_working') throw Object.assign(new Error('This bed is "Not Working"'), { status: 400 });
    const conflict = await prisma.clinicAdmission.findFirst({ where: { status: 'active', bedId: newBedId, id: { not: admission.id } } });
    if (conflict) throw Object.assign(new Error('This bed is already taken by another active patient'), { status: 409 });
  }
  const updated = await prisma.clinicAdmission.update({ where: { id: admission.id }, data: { roomCategoryId: room.id, bedId: newBedId } });
  if (admission.bedId && admission.bedId !== newBedId) await releaseBedOrDelay(admission.bedId).catch(() => {});
  await prisma.clinicBed.update({ where: { id: newBedId }, data: { status: 'occupied', vacatedAt: null } }).catch(() => {});
  return updated;
}

// ─── Bed Status (manual free / not-working toggle) ────────────────────────────

async function setBedStatus(bedId, status) {
  if (!['available', 'occupied', 'not_working'].includes(status)) {
    throw Object.assign(new Error('Invalid bed status'), { status: 400 });
  }
  const bed = await prisma.clinicBed.findUnique({ where: { id: Number(bedId) } });
  if (!bed) throw Object.assign(new Error('Bed not found'), { status: 404 });

  if (status === 'available' || status === 'not_working') {
    await prisma.clinicAdmission.updateMany({
      where: { bedId: Number(bedId), status: 'active' },
      data: { bedId: null },
    });
  }

  // Manual override always wins — clear any pending auto-release timer so
  // a stale vacatedAt can't later flip this bed against staff's own choice.
  return prisma.clinicBed.update({ where: { id: Number(bedId) }, data: { status, vacatedAt: null } });
}

// ─── Transactions > Upload Patient Document ──────────────────────────────────
// Documents attach to an existing ClinicAdmission (searchable by Admission #,
// MR #, phone, or patient name). documentTypeId is a loose reference (like
// surgeryTypeId/consultantId elsewhere) — resolved manually below rather than
// via a Prisma relation, since ClinicDocumentType rows can be added/removed
// independently of ClinicPatientDocument's own lifecycle.

function mapAdmissionForDocSearch(a) {
  return {
    id: a.id,
    admissionNo: a.admissionNo,
    mrNo: a.mrNo,
    phoneNo: a.phoneNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt,
  };
}

async function searchAdmissionsForDocuments(q) {
  const term = String(q || '').trim();
  if (!term) {
    const rows = await prisma.clinicAdmission.findMany({ orderBy: { id: 'desc' }, take: 50 });
    return rows.map(mapAdmissionForDocSearch);
  }
  const or = [
    { admissionNo: { contains: term, mode: 'insensitive' } },
    { patientName: { contains: term, mode: 'insensitive' } },
    { phoneNo: { contains: term, mode: 'insensitive' } },
  ];
  const asNum = Number(term);
  if (!Number.isNaN(asNum)) or.push({ mrNo: asNum });
  const rows = await prisma.clinicAdmission.findMany({ where: { OR: or }, orderBy: { id: 'desc' }, take: 100 });
  return rows.map(mapAdmissionForDocSearch);
}

async function getDocumentTypeMap() {
  const types = await prisma.clinicDocumentType.findMany();
  const byId = {};
  types.forEach((t) => { byId[t.id] = t; });
  return byId;
}

async function getPatientDocuments(admissionId) {
  const docs = await prisma.clinicPatientDocument.findMany({
    where: { admissionId: Number(admissionId) },
    orderBy: { id: 'desc' },
  });
  const typeById = await getDocumentTypeMap();
  return docs.map((d) => ({ ...d, documentType: typeById[d.documentTypeId] || null }));
}

async function createPatientDocument(data) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(data.admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  return prisma.clinicPatientDocument.create({
    data: {
      admissionId:    Number(data.admissionId),
      documentTypeId: data.documentTypeId ? Number(data.documentTypeId) : null,
      fileName:       data.fileName,
      filePath:       data.filePath,
      mimeType:       data.mimeType || null,
      fileSize:       data.fileSize || null,
      uploadedBy:     data.uploadedBy || null,
    },
  });
}

async function getPatientDocumentsReport({ dateFrom, dateTo, q, documentTypeId }) {
  const where = {};

  if (dateFrom || dateTo) {
    where.uploadedAt = {};
    if (dateFrom) where.uploadedAt.gte = new Date(`${dateFrom}T00:00:00`);
    if (dateTo) where.uploadedAt.lte = new Date(`${dateTo}T23:59:59`);
  }
  if (documentTypeId) where.documentTypeId = Number(documentTypeId);

  const term = String(q || '').trim();
  if (term) {
    const or = [
      { admission: { admissionNo: { contains: term, mode: 'insensitive' } } },
      { admission: { patientName: { contains: term, mode: 'insensitive' } } },
      { admission: { phoneNo: { contains: term, mode: 'insensitive' } } },
    ];
    const asNum = Number(term);
    if (!Number.isNaN(asNum)) or.push({ admission: { mrNo: asNum } });
    where.OR = or;
  }

  const docs = await prisma.clinicPatientDocument.findMany({
    where,
    include: { admission: true },
    orderBy: { uploadedAt: 'desc' },
  });
  const typeById = await getDocumentTypeMap();
  return docs.map((d) => ({ ...d, documentType: typeById[d.documentTypeId] || null }));
}

// ─── Transactions > Provisional Bill ──────────────────────────────────────────
// "Diagnostic Bill" rows are NOT stored anywhere separately — they're computed
// live from ClinicOpdVisit rows whose admitNo matches this admission's
// admissionNo (set via the "Admit Patient" lookup added to General/Consultant/
// Emergency OPD), one row per doctor/sub-department entry on each such visit.

// Departments that count as "Diagnostic" for the Diagnostic Bill tab, besides
// Laboratory (which stays auto-included exactly as before — unchanged).
// These instead show up as double-click-to-add "Pending Diagnostic Slips",
// same mechanic as the Provisional tab's Pending Slips.
const DIAGNOSTIC_DEPTS = ['Radiology', 'Ultra Sound, Echo & Color Doppler'];

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Ward History is derived, not stored — it's rebuilt from ClinicBedShiftHistory
// (fromBedId/toBedId/shiftedAt, already recorded by the Bed Shifting screen)
// plus the admission's own starting ward/bed/createdAt as segment 1. Each
// segment bills at the room category's *current* rate (this codebase has no
// date-effective rate history anywhere else either, so this stays consistent)
// for the number of days it was occupied — any part of a day counts as a full
// day (standard hospital room-billing convention), and the still-open segment
// (transferredAt = null) keeps accruing days up to "now" on every view.
function computeWardHistory({ admission, shiftHistory, bedsById, roomCategoriesById, rateOverridesByEnteredAt, asOfDate }) {
  const segments = [];
  const sorted = [...shiftHistory].sort((a, b) => new Date(a.shiftedAt) - new Date(b.shiftedAt));

  // A bed shift overwrites admission.roomCategoryId / bedId with the NEW
  // ward, so the stay before the first shift is read off that shift's
  // fromBed — otherwise the days before the shift were charged at the new
  // ward's rate.
  const firstShift = sorted[0];
  const firstFromBed = firstShift?.fromBedId ? bedsById[firstShift.fromBedId] : null;
  let curRoomCategoryId = firstShift ? (firstFromBed?.roomCategoryId || admission.roomCategoryId || null) : (admission.roomCategoryId || null);
  let curBedId = firstShift ? (firstShift.fromBedId || null) : (admission.bedId || null);
  let curEnteredAt = admission.createdAt;

  const pushSegment = (roomCategoryId, bedId, enteredAt, transferredAt) => {
    const roomCategory = roomCategoryId ? roomCategoriesById[roomCategoryId] || null : null;
    const bed = bedId ? bedsById[bedId] || null : null;
    const startMs = new Date(enteredAt).getTime();
    // The still-open (last) segment has no transferredAt — for a still-active
    // admission that means "counting up to right now" (a live running total
    // is correct while the patient is actually still admitted). But once the
    // patient has discharged/closed, "now" would keep inflating Ward History
    // every time the bill is reprinted later — freeze it at asOfDate (the
    // Discharge Certificate's dischargeDate) instead.
    const endMs = (transferredAt ? new Date(transferredAt) : (asOfDate || new Date())).getTime();
    const days = Math.max(1, Math.ceil((endMs - startMs) / MS_PER_DAY));
    // A segment is uniquely identified by its enteredAt timestamp within this
    // admission — manual overrides (see updateWardHistoryRate) key off it,
    // falling back to the room category's live rate when none was set.
    const override = rateOverridesByEnteredAt?.get(new Date(enteredAt).getTime());
    const rate = override != null ? override : (Number(roomCategory?.rate) || 0);
    segments.push({
      roomCategoryId, roomCategory, bedId, bed,
      enteredAt, transferredAt: transferredAt || null,
      days, rate, charges: days * rate,
    });
  };

  for (const shift of sorted) {
    pushSegment(curRoomCategoryId, curBedId, curEnteredAt, shift.shiftedAt);
    curBedId = shift.toBedId;
    curRoomCategoryId = bedsById[shift.toBedId]?.roomCategoryId || null;
    curEnteredAt = shift.shiftedAt;
  }
  // Final (still current, or only) segment — open-ended while still active
  // (shows "Current" on screen/print). Once discharged/closed, cap it at
  // asOfDate so it also displays as an actual "Transferred"/end timestamp
  // instead of misleadingly still saying "Current" on a reprinted bill.
  pushSegment(curRoomCategoryId, curBedId, curEnteredAt, asOfDate || null);

  return segments;
}

// Admission medicine bills (Inventory Sales Invoices) — which lines count.
// Before GIN-linked billing (Oct 2026) the admission's medicine bill was kept
// as ONE running bill: each update was saved as a NEW invoice carrying the
// whole bill again (old lines + new), so adding them all up counted the same
// medicine several times (e.g. a 13,000 bill showing 67,700). Those lines —
// not tied to a GIN (no ginItemId / ginId) and not an MRN return — are
// snapshots of that running bill: only the LATEST save counts (a medicine at
// two rates keeps its two rows inside it). GIN-linked lines (each GIN bills
// itself once) and MRN return lines always count. One save = one header (or,
// before headers existed, one invoice timestamp). Owner's rule 2026-10-17.
function effectiveAdmissionInvoiceLines(lines) {
  const isSnapshot = (l) => !l.ginItemId && !l.ginId && !l.mrnItemId && Number(l.quantity) > 0;
  const saveKey = (l) => (l.headerId != null ? `h${l.headerId}` : `d${new Date(l.invoiceDate).getTime()}`);
  let latest = null;
  for (const l of lines) {
    if (!isSnapshot(l)) continue;
    const t = new Date(l.invoiceDate).getTime();
    const hid = l.headerId || 0;
    if (!latest || t > latest.t || (t === latest.t && hid > latest.hid)) latest = { key: saveKey(l), t, hid };
  }
  return lines.filter((l) => !isSnapshot(l) || saveKey(l) === latest.key);
}

async function getProvisionalBillDetail(admissionId) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  const [
    roomCategory, bed, surgeryType, dischargeType, consultant,
    billItems, labVisits, diagnosticOtherVisits, otherVisits,
    payments, rawSalesInvoiceItems, outsidePharmacyItems, shiftHistory, rateOverrideRows, latestDiscountRefund,
    dischargeCertificate,
  ] = await Promise.all([
    admission.roomCategoryId ? prisma.clinicRoomCategory.findUnique({ where: { id: admission.roomCategoryId } }) : null,
    admission.bedId ? prisma.clinicBed.findUnique({ where: { id: admission.bedId } }) : null,
    admission.surgeryTypeId ? prisma.clinicSurgeryType.findUnique({ where: { id: admission.surgeryTypeId } }) : null,
    admission.dischargeTypeId ? prisma.clinicDischargeType.findUnique({ where: { id: admission.dischargeTypeId } }) : null,
    admission.consultantId ? prisma.clinicDoctor.findUnique({ where: { id: admission.consultantId }, select: { id: true, name: true } }) : null,
    prisma.clinicProvisionalBillItem.findMany({ where: { admissionId: Number(admissionId) }, orderBy: { id: 'asc' } }),
    // Diagnostic Bill tab — Laboratory counts toward this admission's bill
    // auto-shown (unchanged). Only visits with "Adjust Payment" checked count
    // — an admitNo-linked visit whose OPD slip was already paid for
    // separately (Adjust Payment left unchecked) must not be billed twice.
    prisma.clinicOpdVisit.findMany({
      where: { admitNo: admission.admissionNo, adjustPayment: true, department: 'Laboratory' },
      include: { doctors: { include: { doctor: true, subDept: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    // Diagnostic-but-not-Lab (Radiology / Ultrasound-Echo-Doppler) — shown as
    // double-click-to-add "Pending Diagnostic Slips" in the Diagnostic tab.
    prisma.clinicOpdVisit.findMany({
      where: { admitNo: admission.admissionNo, adjustPayment: true, department: { in: DIAGNOSTIC_DEPTS } },
      orderBy: { createdAt: 'asc' },
    }),
    // Everything else (Consultant OPD, Emergency, Ambulance, etc.) shows as a
    // "pending slip" the user must double-click to add to the Provisional
    // Bill tab — never auto-counted into billAmount.
    prisma.clinicOpdVisit.findMany({
      where: { admitNo: admission.admissionNo, adjustPayment: true, department: { notIn: ['Laboratory', ...DIAGNOSTIC_DEPTS] } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.clinicAdmissionPayment.findMany({ where: { admissionId: Number(admissionId) }, orderBy: { id: 'asc' } }),
    // Pharmacy Bill (Hospital / In-House Store) — Inventory Sales Invoices
    // billed against this admission (Search by Admission Number → Save
    // Invoice flow); Clinic and Inventory share one Prisma client/DB so this
    // is a direct query, no HTTP call.
    prisma.inventorySalesInvoice.findMany({
      where: { customerType: 'admission', customerName: admission.admissionNo },
      include: { item: true },
      orderBy: { invoiceDate: 'asc' },
    }),
    // Pharmacy Bill (Outside Hospital Store) — manually entered.
    prisma.clinicProvisionalPharmacyItem.findMany({
      where: { admissionId: Number(admissionId) },
      include: { store: { select: { id: true, name: true } } },
      orderBy: { id: 'asc' },
    }),
    prisma.clinicBedShiftHistory.findMany({ where: { admissionId: Number(admissionId) } }),
    prisma.clinicWardHistoryRateOverride.findMany({ where: { admissionId: Number(admissionId) } }),
    // Discount & Refund Against Admission — each entry is computed fresh
    // against the (unchanged) gross bill amount, so only the latest one is
    // the currently-active discount, not a sum of every entry ever made.
    prisma.clinicAdmissionDiscountRefund.findFirst({
      where: { admissionId: Number(admissionId) },
      orderBy: { id: 'desc' },
    }),
    prisma.clinicDischargeCertificate.findUnique({ where: { admissionId: Number(admissionId) } }),
  ]);

  const roomCategoryIds = [...new Set(billItems.map((i) => i.roomCategoryId).filter(Boolean))];
  const billHeadIds = [...new Set(billItems.map((i) => i.billHeadId).filter(Boolean))];
  // Already-added items sourced from a diagnostic (non-Lab) OPD visit belong
  // in the Diagnostic tab, not the Provisional tab — need each such item's
  // source visit's department to tell them apart.
  const sourceVisitIds = [...new Set(billItems.map((i) => i.sourceOpdVisitId).filter(Boolean))];
  // Ward History needs every bed/room-category ever touched by this
  // admission — the admission's current ones plus everything in its shift
  // history (from and to).
  const bedIds = [...new Set([
    admission.bedId,
    ...shiftHistory.map((s) => s.fromBedId),
    ...shiftHistory.map((s) => s.toBedId),
  ].filter(Boolean))];

  const [wardRows, headRows, sourceVisits, historyBeds] = await Promise.all([
    roomCategoryIds.length ? prisma.clinicRoomCategory.findMany({ where: { id: { in: roomCategoryIds } } }) : [],
    billHeadIds.length ? prisma.clinicBillHead.findMany({ where: { id: { in: billHeadIds } } }) : [],
    // doctors/subDept included too — a diagnostic (Radiology/Ultrasound) item
    // pulled in from a pending slip has no billHead of its own, so its actual
    // test name has to come from here (see addedDiagnosticItems below),
    // instead of falling back to the generic "Auto-added from ... slip"
    // remarks addProvisionalBillItemFromVisit stamps on it.
    sourceVisitIds.length ? prisma.clinicOpdVisit.findMany({
      where: { id: { in: sourceVisitIds } },
      select: { id: true, department: true, doctors: { include: { doctor: true, subDept: true } } },
    }) : [],
    bedIds.length ? prisma.clinicBed.findMany({ where: { id: { in: bedIds } } }) : [],
  ]);
  const wardById = {}; wardRows.forEach((w) => { wardById[w.id] = w; });
  const headById = {}; headRows.forEach((h) => { headById[h.id] = h; });
  const sourceVisitDeptById = {}; const sourceVisitById = {};
  sourceVisits.forEach((v) => { sourceVisitDeptById[v.id] = v.department; sourceVisitById[v.id] = v; });
  const bedsById = {}; historyBeds.forEach((b) => { bedsById[b.id] = b; });
  if (admission.bedId && !bedsById[admission.bedId] && bed) bedsById[admission.bedId] = bed;

  // Ward History rate lookup needs every room-category touched by the shift
  // history's beds too (not just billItems' own wards).
  const wardRoomCategoryIds = [...new Set([
    admission.roomCategoryId,
    ...historyBeds.map((b) => b.roomCategoryId),
  ].filter(Boolean))];
  const missingWardIds = wardRoomCategoryIds.filter((id) => !wardById[id]);
  if (missingWardIds.length) {
    const extra = await prisma.clinicRoomCategory.findMany({ where: { id: { in: missingWardIds } } });
    extra.forEach((w) => { wardById[w.id] = w; });
  }

  const rateOverridesByEnteredAt = new Map(
    rateOverrideRows.map((r) => [new Date(r.enteredAt).getTime(), r.rate])
  );
  // Once the patient is no longer active, freeze the open-ended ward segment
  // at the actual discharge moment instead of "now" (see computeWardHistory).
  const asOfDate = admission.status !== 'active' && dischargeCertificate?.dischargeDate
    ? new Date(dischargeCertificate.dischargeDate)
    : null;
  // Ward History is a movement record only (owner's decision 2026-10-19):
  // ward/bed/entered/transferred show, but its auto-counted days never bill —
  // room days are charged only from the manually added Room Charges lines.
  const wardHistory = computeWardHistory({
    admission, shiftHistory, bedsById, roomCategoriesById: wardById, rateOverridesByEnteredAt, asOfDate,
  }).map(({ days, rate, charges, ...seg }) => seg); // eslint-disable-line no-unused-vars

  const resolvedBillItemsAll = billItems.map((item) => ({
    ...item,
    roomCategory: item.roomCategoryId ? wardById[item.roomCategoryId] || null : null,
    billHead: item.billHeadId ? headById[item.billHeadId] || null : null,
    sourceDepartment: item.sourceOpdVisitId ? sourceVisitDeptById[item.sourceOpdVisitId] || null : null,
  }));
  const isAddedDiagnostic = (item) => item.sourceDepartment && DIAGNOSTIC_DEPTS.includes(item.sourceDepartment);
  const resolvedBillItems = resolvedBillItemsAll.filter((i) => !isAddedDiagnostic(i));
  const addedDiagnosticItems = resolvedBillItemsAll.filter(isAddedDiagnostic);

  const diagnosticRows = [];
  labVisits.forEach((v) => {
    (v.doctors || []).forEach((d) => {
      diagnosticRows.push({
        id: `${v.id}-${d.id}`,
        date: v.createdAt,
        conCode: d.doctor?.code || null,
        department: v.department,
        particulars: d.subDept?.name || null,
        amount: d.amount || 0,
      });
    });
    if (!v.doctors?.length) {
      diagnosticRows.push({
        id: `${v.id}`,
        date: v.createdAt,
        conCode: null,
        department: v.department,
        particulars: null,
        amount: v.totalAmount || 0,
      });
    }
  });
  addedDiagnosticItems.forEach((item) => {
    const srcDoctor = item.sourceOpdVisitId ? sourceVisitById[item.sourceOpdVisitId]?.doctors?.[0] : null;
    diagnosticRows.push({
      id: `item-${item.id}`,
      date: item.createdAt,
      conCode: srcDoctor?.doctor?.code || null,
      department: item.sourceDepartment,
      particulars: item.billHead?.description || srcDoctor?.subDept?.name || null,
      amount: item.amount || 0,
    });
  });

  const addedVisitIds = new Set(resolvedBillItemsAll.map((i) => i.sourceOpdVisitId).filter(Boolean));
  const pendingSlips = otherVisits
    .filter((v) => !addedVisitIds.has(v.id))
    .map((v) => ({
      id: v.id,
      date: v.createdAt,
      department: v.department,
      patientName: v.patientName,
      amount: v.totalAmount || 0,
    }));
  const pendingDiagnosticSlips = diagnosticOtherVisits
    .filter((v) => !addedVisitIds.has(v.id))
    .map((v) => ({
      id: v.id,
      date: v.createdAt,
      department: v.department,
      patientName: v.patientName,
      amount: v.totalAmount || 0,
    }));

  const pharmacyRows = [
    ...effectiveAdmissionInvoiceLines(rawSalesInvoiceItems).map((si) => ({
      id: `inv-${si.id}`,
      source: 'hospital',
      storeName: null,
      // Inventory item code — legacy "PHARMACY/MEDICAL STORE BILL" print
      // shows every line as "code - name" (see getMedicineBillReport); only
      // Hospital Store rows have one (Outside Store / manual Panel Billing
      // adds never did in the legacy system either).
      code: si.item?.code || null,
      date: si.invoiceDate,
      // An MRN (medicine the patient didn't use) bills back as a minus line.
      medicine: `${si.quantity < 0 ? 'Return: ' : ''}${si.item?.name || '—'}`,
      qty: si.quantity,
      rate: si.saleRate,
      amount: si.totalAmount,
    })),
    ...outsidePharmacyItems.map((pi) => ({
      id: `out-${pi.id}`,
      itemId: pi.id,
      source: 'outside',
      storeName: pi.store?.name || null,
      date: pi.medDate,
      medicine: pi.medicine,
      dosage: pi.dosage,
      qty: pi.qty,
      unit: pi.unit,
      rate: pi.rate,
      amount: pi.amount,
      remarks: pi.remarks,
      // Made by an Al Shifa Pharmacy GIN / MRN (migration 106) — otherwise
      // the same line as one typed by hand.
      fromPharmacy: pi.sourceGinItemId ? 'gin' : pi.sourceMrnItemId ? 'mrn' : null,
    })),
  ];

  const provisionalAmount = resolvedBillItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const diagnosticAmount  = diagnosticRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  // Pharmacy (both Hospital Store sales-invoice items and manually-entered
  // Outside Store items) now counts toward Bill Amount — matches how
  // importProvisionalDataIntoDischargeBill already folds the same pharmacyRows
  // total into the Final Bill, so Provisional and Discharge agree.
  const pharmacyAmount = pharmacyRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  // Either total can be excluded from the bill via setPharmacyBillExcluded/
  // setDiagnosticBillExcluded (e.g. a panel company billing its own pharmacy
  // separately) — the rows themselves stay visible/untouched either way,
  // only whether they count toward billAmount changes.
  const billAmount = provisionalAmount
    + (admission.diagnosticBillExcluded ? 0 : diagnosticAmount)
    + (admission.pharmacyBillExcluded ? 0 : pharmacyAmount);
  const discountAmount = Number(latestDiscountRefund?.discountAmount) || 0;
  const netBillAmount = Math.max(0, billAmount - discountAmount);

  // A legacy-imported admission's REAL deposit history lives in PatientVisit
  // (department='Admission'/'Admission Deposit' rows, one per payment the old
  // Excel system recorded) — admission.advancePayment alone often doesn't
  // reflect that. Any of those rows already re-entered into
  // ClinicAdmissionPayment share that same serialNo — skip only those, so a
  // genuinely later top-up isn't dropped. Same fallback as getDischargeBillDetail.
  const pvAdmissionRows = await prisma.patientVisit.findMany({
    where: {
      admitNo: Number(admission.admissionNo) || 0,
      OR: [
        { department: { in: ['Admission', 'Admission Deposit'], mode: 'insensitive' } },
        // Some legacy Excel rows have the department misspelled (e.g.
        // "ADIMISSION") — anything starting "adm" still counts.
        { department: { startsWith: 'adm', mode: 'insensitive' } },
        { subDepartment: { equals: 'Admission Deposit', mode: 'insensitive' } },
      ],
    },
    orderBy: { serialNo: 'asc' },
  });
  const capSerialNos = new Set(payments.map((p) => String(p.serialNo)).filter(Boolean));
  const pvOnlyRows = pvAdmissionRows.filter((pv) => !capSerialNos.has(String(pv.serialNo || `LEGACY-${pv.id}`)));

  const paymentHistory = [];
  if (pvOnlyRows.length > 0) {
    pvOnlyRows.forEach((pv) => {
      paymentHistory.push({ date: pv.visitDate, slipNo: String(pv.serialNo || '—'), amount: Number(pv.received || 0) });
    });
  }
  // The advance is listed unless a row already holds it: its own Slip #, the
  // payment old Generate made at the admission's time, or (old Excel files
  // have no Slip # on the admission) an Excel row of the same amount that
  // isn't a Receiving payment's copy.
  const advAmt  = Number(admission.advancePayment) || 0;
  const advSlip = String(admission.serialNo || '');
  const advInCap = (advSlip && capSerialNos.has(advSlip))
      || payments.some((p) => Number(p.amount) === advAmt
          && Math.abs(new Date(p.receivedAt) - new Date(admission.createdAt)) < 60000);
  const advInPv  = pvOnlyRows.some((pv) => String(pv.serialNo) === advSlip
      || Math.abs(Number(pv.received || 0) - advAmt) < 1);
  if (advAmt > 0 && !advInCap && !advInPv) {
      paymentHistory.push({ date: admission.createdAt, slipNo: admission.serialNo || '—', amount: advAmt });
  }
  payments.forEach((p) => paymentHistory.push({ date: p.receivedAt, slipNo: p.serialNo || '—', amount: Number(p.amount) }));
  // Raw payment ledger total — patientInfo keeps this as-is (a true record of
  // what was actually receipted), separate from the "effective" figure below.
  const amountReceived = paymentHistory.reduce((s, p) => s + p.amount, 0);
  // Money already refunded (per the latest Discount & Refund entry) has
  // physically left the till, so it must reduce what's still "received"
  // against this bill — otherwise Balance/Refund keep recalculating as if
  // that refund was never actually paid out.
  // EVERY refund entry is money that physically left the till (each one
  // creates its own refund voucher), so subtract the SUM of all of them —
  // not just the latest entry's. Using only the latest made Received jump
  // back up after a second, smaller refund (3000 then 90 → showed 2910).
  // (Discount is different: only the latest entry is the active discount.)
  const refundGiven = await sumAdmissionRefunds(admission.id);
  const netAmountReceived = Math.max(0, amountReceived - refundGiven);
  // Panel patient's company — printed on its own line on the bill (the
  // "S/o" line must not carry the company name; see ProvisionalBillPrintTemplate).
  const panelCompany = admission.panelCompanyId
    ? await prisma.clinicPanelCompany.findUnique({ where: { id: admission.panelCompanyId }, select: { name: true } }).catch(() => null)
    : null;

  return {
    admission,
    panelCompanyName: panelCompany?.name || null,
    roomCategory,
    bed,
    surgeryType,
    dischargeType,
    consultant,
    billItems: resolvedBillItems,
    wardHistory,
    diagnosticRows,
    diagnosticAmount,
    diagnosticBillExcluded: !!admission.diagnosticBillExcluded,
    pendingSlips,
    pendingDiagnosticSlips,
    pharmacyRows,
    pharmacyAmount,
    pharmacyBillExcluded: !!admission.pharmacyBillExcluded,
    patientInfo: { paymentHistory, amountReceived },
    balanceInfo: {
      billAmount,
      discount: discountAmount,
      discountPermissionBy: latestDiscountRefund?.permissionBy || null,
      netBillAmount,
      amountReceived: netAmountReceived,
      balance: Math.max(0, netBillAmount - netAmountReceived),
      refund: Math.max(0, netAmountReceived - netBillAmount),
    },
  };
}

// Provisional Bill's auto "Medicine (Pharmacy)" row — remove/restore toggle.
// The underlying sales invoices/outside-store items are never touched, only
// whether their total counts toward this admission's Bill Amount.
async function setPharmacyBillExcluded(admissionId, excluded) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  return prisma.clinicAdmission.update({
    where: { id: Number(admissionId) },
    data: { pharmacyBillExcluded: excluded },
  });
}

// Same as setPharmacyBillExcluded above, for the auto "Diagnostic" row.
async function setDiagnosticBillExcluded(admissionId, excluded) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  return prisma.clinicAdmission.update({
    where: { id: Number(admissionId) },
    data: { diagnosticBillExcluded: excluded },
  });
}

// Ward History rate is otherwise fully derived (see computeWardHistory) — this
// is the one write path, keyed by the segment's own enteredAt timestamp so it
// survives re-fetches without needing a stored segment id.
async function updateWardHistoryRate(admissionId, enteredAt, rate) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  const r = Number(rate);
  if (!Number.isFinite(r) || r < 0) throw Object.assign(new Error('Rate must be a valid number'), { status: 400 });
  const enteredAtDate = new Date(enteredAt);
  if (Number.isNaN(enteredAtDate.getTime())) throw Object.assign(new Error('enteredAt is not valid'), { status: 400 });

  return prisma.clinicWardHistoryRateOverride.upsert({
    where: { admissionId_enteredAt: { admissionId: Number(admissionId), enteredAt: enteredAtDate } },
    update: { rate: r },
    create: { admissionId: Number(admissionId), enteredAt: enteredAtDate, rate: r },
  });
}

// Provisional Bill (owner, 2026-10-26): one row per Head + Ward — adding
// (or editing a row into) a Head + Ward pair that is already on the bill is
// refused; change Qty/Rate on the existing row instead. Lines pulled in
// from an OPD slip don't count.
async function assertProvisionalItemNotDuplicate(admissionId, { roomCategoryId, billHeadId }, exceptItemId = null) {
  if (!billHeadId) return;
  const dup = await prisma.clinicProvisionalBillItem.findFirst({
    where: {
      admissionId: Number(admissionId),
      billHeadId: Number(billHeadId),
      roomCategoryId: roomCategoryId ? Number(roomCategoryId) : null,
      sourceOpdVisitId: null,
      ...(exceptItemId ? { id: { not: Number(exceptItemId) } } : {}),
    },
    select: { id: true },
  });
  if (!dup) return;
  const [head, ward] = await Promise.all([
    prisma.clinicBillHead.findUnique({ where: { id: Number(billHeadId) }, select: { description: true } }),
    roomCategoryId ? prisma.clinicRoomCategory.findUnique({ where: { id: Number(roomCategoryId) }, select: { name: true } }) : null,
  ]);
  throw Object.assign(new Error(
    `${head?.description || 'This head'}${ward ? ` (${ward.name})` : ''} is already on the bill — it cannot be added again; edit that row`
  ), { status: 400 });
}

async function addProvisionalBillItem(admissionId, { roomCategoryId, billHeadId, qty, rate, remarks, patientType }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  await assertProvisionalItemNotDuplicate(admissionId, { roomCategoryId, billHeadId });
  const q = Number(qty) || 1;
  const r = Number(rate) || 0;
  // No Slip # of its own (owner, 2026-11-25): a Provisional Bill line belongs
  // to the admission (its Admission #). It used to take a number from the
  // shared Slip # series, which made the counters' next number jump.
  return prisma.clinicProvisionalBillItem.create({
    data: {
      admissionId: Number(admissionId),
      roomCategoryId: roomCategoryId ? Number(roomCategoryId) : null,
      billHeadId: billHeadId ? Number(billHeadId) : null,
      qty: q,
      rate: r,
      amount: q * r,
      remarks: remarks?.trim() || null,
      patientType: patientType || null,
    },
  });
}

// First-4-letters-of-first-word match (e.g. "Consultant" vs "Const Fee" both
// start "cons") — a deliberately simple heuristic, not a configured mapping;
// falls back to no head (billHeadId null) when nothing lines up, rather than
// guessing wrong.
function firstWordKey(s) {
  return String(s || '').trim().split(/\s+/)[0]?.toLowerCase().slice(0, 4) || '';
}

async function addProvisionalBillItemFromVisit(admissionId, opdVisitId, overrideAmount) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(opdVisitId) } });
  if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
  if (visit.admitNo !== admission.admissionNo || !visit.adjustPayment) {
    throw Object.assign(new Error('This slip is not linked to this admission'), { status: 400 });
  }
  if (visit.department === 'Laboratory') {
    throw Object.assign(new Error('Laboratory slips come into the Diagnostic Bill automatically'), { status: 400 });
  }

  const already = await prisma.clinicProvisionalBillItem.findFirst({ where: { sourceOpdVisitId: visit.id } });
  if (already) throw Object.assign(new Error('This slip has already been added'), { status: 409 });

  const heads = await prisma.clinicBillHead.findMany({ where: { type: { in: ['provisional', 'both'] } } });
  const deptKey = firstWordKey(visit.department);
  const matchedHead = heads.find((h) => firstWordKey(h.description) === deptKey) || null;

  const amount = overrideAmount != null ? Number(overrideAmount) : (Number(visit.totalAmount) || 0);
  return prisma.clinicProvisionalBillItem.create({
    data: {
      admissionId: Number(admissionId),
      roomCategoryId: admission.roomCategoryId || null,
      billHeadId: matchedHead?.id || null,
      qty: 1,
      rate: amount,
      amount,
      remarks: `Auto-added from ${visit.department} slip (${visit.serialNo})`,
      sourceOpdVisitId: visit.id,
    },
  });
}

async function deleteProvisionalBillItem(itemId) {
  return prisma.clinicProvisionalBillItem.delete({ where: { id: Number(itemId) } });
}

async function updateProvisionalBillItem(itemId, { roomCategoryId, billHeadId, qty, rate, remarks, patientType }) {
  const existing = await prisma.clinicProvisionalBillItem.findUnique({ where: { id: Number(itemId) } });
  if (!existing) throw Object.assign(new Error('Bill item not found'), { status: 404 });
  if (!existing.sourceOpdVisitId) await assertProvisionalItemNotDuplicate(existing.admissionId, { roomCategoryId, billHeadId }, existing.id);
  const q = Number(qty) || 1;
  const r = Number(rate) || 0;
  return prisma.clinicProvisionalBillItem.update({
    where: { id: Number(itemId) },
    data: {
      roomCategoryId: roomCategoryId ? Number(roomCategoryId) : null,
      billHeadId: billHeadId ? Number(billHeadId) : null,
      qty: q,
      rate: r,
      amount: q * r,
      remarks: remarks?.trim() || null,
      patientType: patientType || null,
    },
  });
}

async function updateProvisionalBillHeader(admissionId, { surgery, surgeryTypeId, dischargeTypeId }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  return prisma.clinicAdmission.update({
    where: { id: Number(admissionId) },
    data: {
      surgery: Boolean(surgery),
      surgeryTypeId: surgery && surgeryTypeId ? Number(surgeryTypeId) : null,
      dischargeTypeId: dischargeTypeId ? Number(dischargeTypeId) : null,
    },
  });
}

// ─── Panels > Transaction > OPD Bill ─────────────────────────────────────────
// The Provisional Bill for a panel OPD patient (owner, 2026-10-27), same
// screen and flow as an admission's: opened from a General / Consultant OPD
// panel slip, then every panel slip of the same patient (Panel Employee +
// Dependent, or Company + Patient Name — panelPatientWhere) belongs to it
// until it is closed — Laboratory shows in the Diagnostic tab by itself,
// Radiology / Ultrasound and the other slips are double-click-to-add, Panel
// Slip medicine (Sales Invoices 'panel_opd') fills the Pharmacy tab and
// Outside Store medicine is entered here. Once closed, the patient's next
// General / Consultant slip opens a new bill. Slips made against an
// admission (Adjust Payment) stay with the admission.

const OPD_BILL_PRIMARY_DEPTS = PANEL_PRIMARY_DEPARTMENTS;

function opdBillMemberWhere(bill) {
  return {
    paymentType: { equals: 'panel', mode: 'insensitive' },
    status: 'active',
    adjustPayment: false,
    ...panelPatientWhere(bill),
    createdAt: { gte: bill.startAt, ...(bill.closedAt ? { lte: bill.closedAt } : {}) },
  };
}

// The OPD Bill a panel slip belongs to (or null): the patient's latest bill
// that started at or before the slip and was still open when it was made.
async function findOpdBillForVisit(visit) {
  if (String(visit.paymentType || '').toLowerCase() !== 'panel' || visit.adjustPayment) return null;
  const at = new Date(visit.createdAt);
  return prisma.clinicPanelOpdBill.findFirst({
    where: {
      ...panelPatientWhere(visit),
      startAt: { lte: at },
      OR: [{ closedAt: null }, { closedAt: { gte: at } }],
    },
    orderBy: { startAt: 'desc' },
  });
}

async function assertOpdBillOpen(billId) {
  const bill = await prisma.clinicPanelOpdBill.findUnique({ where: { id: Number(billId) } });
  if (!bill) throw Object.assign(new Error('OPD Bill not found'), { status: 404 });
  if (bill.closedAt) throw Object.assign(new Error('This OPD Bill is closed — nothing in it can be changed now'), { status: 400 });
  return bill;
}

// Lookup: panel General / Consultant OPD slips, newest first, each with its
// OPD Bill's state when it opened one. Slips that came in through the Patients
// List Excel are listed alongside (source 'pv'); picking one converts it into a
// real slip first — see convertPatientVisitToOpdBill.
async function searchPanelOpdBills(q) {
  const term = String(q || '').trim();
  // A slip that became an admission (Admit # on it) is billed on that
  // admission, not on an OPD Bill — hidden here, like the PatientVisit half
  // below (owner, 2026-12-28). One whose OPD Bill is already open stays
  // listed, so that bill can still be finished and closed.
  const openBillVisitIds = (await prisma.clinicPanelOpdBill.findMany({ where: { closedAt: null }, select: { opdVisitId: true } }))
    .map((b) => b.opdVisitId);
  const rows = await prisma.clinicOpdVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      status: 'active',
      adjustPayment: false,
      department: { in: OPD_BILL_PRIMARY_DEPTS },
      AND: [
        { OR: [{ admitNo: null }, ...(openBillVisitIds.length ? [{ id: { in: openBillVisitIds } }] : [])] },
        ...(term ? [{ OR: [{ serialNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }] : []),
      ],
    },
    orderBy: { id: 'desc' },
    take: 100,
  });
  const bills = rows.length
    ? await prisma.clinicPanelOpdBill.findMany({ where: { opdVisitId: { in: rows.map((v) => v.id) } }, select: { opdVisitId: true, closedAt: true } })
    : [];
  const billByVisit = new Map(bills.map((b) => [b.opdVisitId, b]));
  const live = rows.map((v) => {
    const b = billByVisit.get(v.id);
    return {
      id: v.id,
      source: 'opd',
      admissionNo: v.serialNo, // same key as the admission lookups — the modal reuses its row shape
      patientName: v.patientName,
      department: v.department,
      createdAt: v.createdAt,
      status: b ? (b.closedAt ? 'closed' : 'active') : null,
    };
  });

  // PatientVisit's department is the Excel's free text, so the department can't
  // be filtered in the query the way it is above — resolveDepartment decides
  // per row instead, which is what lets "CONSULATNT OPD" through.
  const pvRows = await prisma.patientVisit.findMany({
    where: {
      paymentType: { equals: 'panel', mode: 'insensitive' },
      admitNo: null,
      // serialNo is a 32-bit int: a longer number (a phone #) must not reach it.
      ...(term ? { OR: [
        ...(Number.isInteger(Number(term)) && Number(term) > 0 && Number(term) <= 2147483647 ? [{ serialNo: Number(term) }] : []),
        { patientName: { contains: term, mode: 'insensitive' } },
      ] } : {}),
    },
    orderBy: { id: 'desc' },
    take: 300,
  });
  const primaryKeys = OPD_BILL_PRIMARY_DEPTS.map((d) => departmentKey(d));
  const legacy = [];
  for (const r of pvRows) {
    const dept = await resolveDepartment(r.department);
    if (!dept || !primaryKeys.includes(departmentKey(dept.name))) continue;
    legacy.push({
      id: r.id,
      source: 'pv',
      admissionNo: r.serialNo == null ? '' : String(r.serialNo),
      patientName: r.patientName,
      department: dept.name,
      // The Excel's date + typed time (PKT); the date alone reads as 05:00 AM.
      createdAt: /^\d{1,2}:\d{2}/.test(r.visitTime || '')
        ? new Date(`${r.visitDate.toISOString().slice(0, 10)}T${r.visitTime.slice(0, 5).padStart(5, '0')}:00+05:00`)
        : r.visitDate,
      status: null,
    });
    if (legacy.length >= 100) break;
  }

  return [...live, ...legacy];
}

// Slip # → its OPD Bill, opening a new one from a General / Consultant slip.
async function openPanelOpdBill(serialNo, { createdByName } = {}) {
  const no = String(serialNo || '').trim();
  const visit = await prisma.clinicOpdVisit.findFirst({ where: { serialNo: no } });
  if (!visit) throw Object.assign(new Error('No record found for this Slip #'), { status: 404 });
  if (String(visit.paymentType || '').toLowerCase() !== 'panel') throw Object.assign(new Error('This slip is not a panel slip'), { status: 400 });
  if (visit.status !== 'active') throw Object.assign(new Error('This slip has been cancelled'), { status: 400 });
  if (visit.adjustPayment) throw Object.assign(new Error(`This slip goes on the bill of Admission # ${visit.admitNo || ''} — view it in the Panel Provisional Bill`), { status: 400 });

  const existing = await findOpdBillForVisit(visit);
  if (existing) return { id: existing.id };
  if (!OPD_BILL_PRIMARY_DEPTS.includes(visit.department)) {
    throw Object.assign(new Error('This slip has no OPD Bill — an OPD Bill opens from a General OPD or Consultant OPD slip'), { status: 400 });
  }
  const later = await prisma.clinicPanelOpdBill.findFirst({
    where: { ...panelPatientWhere(visit), startAt: { gt: visit.createdAt } },
    select: { serialNo: true },
  });
  if (later) throw Object.assign(new Error(`This patient already has a later OPD Bill (Slip # ${later.serialNo})`), { status: 400 });

  const bill = await prisma.clinicPanelOpdBill.create({
    data: {
      opdVisitId: visit.id,
      serialNo: visit.serialNo,
      startAt: visit.createdAt,
      panelCompanyId: visit.panelCompanyId,
      panelEmployeeId: visit.panelEmployeeId,
      panelDependentId: visit.panelDependentId,
      patientName: String(visit.patientName || '').trim(),
      createdByName: createdByName ? String(createdByName).trim() || null : null,
    },
  });
  return { id: bill.id };
}

// ── Patients List slip -> a real panel OPD slip, so it can carry an OPD Bill ──
// A panel OPD slip that came in through the Patients List Excel sits in
// PatientVisit: a flat row of text, no doctor/sub-department rows and no panel
// company, while the whole OPD Bill is built on ClinicOpdVisit and its doctor
// lines. Rather than teach every bill function a second row shape, the slip is
// promoted into a real one first — the same move generateAdmissionsFromVisits
// already makes for admissions, and for the same reason: the legacy row goes
// away in the same transaction, because Patients List and the Revenue
// Dashboard read both tables and would otherwise count the patient twice
// (owner, 2026-11-12, for slips 2878401 / 2879573).
//
// Nothing here guesses. The preview below says what it could work out and what
// it could not; the panel company / employee and, where the name is unclear,
// the sub-department come back from the user's confirmation.

// The Excel's sub-department, matched inside the resolved department. Its
// spelling is as loose as the department's — "Peads OPD" for "PEDS OPD",
// "Skin Treatment OPD" for "SKIN OPD" — so a doctor priced for exactly one
// sub-department of that department is the stronger signal and wins.
async function proposeOpdSubDept({ departmentId, subDepartmentText, doctorId }) {
  const subDepts = await prisma.clinicSubDepartment.findMany({
    where: { departmentId },
    select: { id: true, code: true, name: true },
    orderBy: { name: 'asc' },
  });
  const rates = doctorId
    ? await prisma.clinicDoctorSubDept.findMany({
        where: { doctorId, subDeptId: { in: subDepts.map((s) => s.id) } },
        select: { subDeptId: true, normalCharges: true },
      })
    : [];
  const rateBySubDept = new Map(rates.map((r) => [r.subDeptId, r.normalCharges]));

  const wanted = departmentKey(subDepartmentText);
  const byName = wanted ? subDepts.find((s) => departmentKey(s.name) === wanted) : null;
  const priced = rates.length === 1 ? subDepts.find((s) => s.id === rates[0].subDeptId) : null;

  const proposed = byName || priced || null;
  return {
    options: subDepts.map((s) => ({ ...s, rate: rateBySubDept.get(s.id) ?? null })),
    proposed: proposed ? { ...proposed, rate: rateBySubDept.get(proposed.id) ?? null } : null,
    // So the screen can say why, and the user can disagree.
    proposedBy: byName ? 'name' : priced ? 'doctor-rate' : null,
  };
}

// What converting this Patients List slip would do, decided but not done.
async function previewPatientVisitAsOpdSlip(patientVisitId) {
  const row = await prisma.patientVisit.findUnique({ where: { id: Number(patientVisitId) } });
  if (!row) throw Object.assign(new Error('This slip was not found in the Patients List'), { status: 404 });

  const blockers = [];
  if (String(row.paymentType || '').toLowerCase() !== 'panel') blockers.push('This slip is not a panel slip');
  if (row.admitNo) blockers.push(`This slip is linked to Admission # ${row.admitNo} — view it in the Panel Provisional Bill`);

  const serial = row.serialNo == null ? '' : String(row.serialNo);
  if (!serial) blockers.push('This slip has no Slip #');
  const serialTaken = serial ? await prisma.clinicOpdVisit.findFirst({ where: { serialNo: serial }, select: { id: true } }) : null;
  if (serialTaken) blockers.push(`Slip # ${serial} already exists in the new system`);

  const dept = await resolveDepartment(row.department);
  if (!dept) blockers.push(`Department "${row.department || '—'}" is not in the departments list`);
  else if (!OPD_BILL_PRIMARY_DEPTS.some((d) => departmentKey(d) === departmentKey(dept.name))) {
    blockers.push(`An OPD Bill opens only from a ${OPD_BILL_PRIMARY_DEPTS.join(' / ')} slip — this one is ${dept.name}`);
  }

  // Doctor: exact name first, then the same fuzzy compare the admission
  // promotion uses.
  let doctor = row.doctor
    ? await prisma.clinicDoctor.findFirst({ where: { name: { equals: String(row.doctor).trim(), mode: 'insensitive' } }, select: { id: true, name: true } })
    : null;
  if (!doctor && row.doctor) {
    const all = await prisma.clinicDoctor.findMany({ select: { id: true, name: true } });
    const target = normalizeForFuzzyMatch(row.doctor);
    doctor = all.find((d) => normalizeForFuzzyMatch(d.name) === target) || null;
  }
  if (!doctor) blockers.push(`Doctor "${row.doctor || '—'}" was not found in the doctors list`);

  const subDept = dept && doctor
    ? await proposeOpdSubDept({ departmentId: dept.id, subDepartmentText: row.subDepartment, doctorId: doctor.id })
    : { options: [], proposed: null, proposedBy: null };

  // Panel company / employee — PatientVisit carries neither, only the word
  // "Panel", so these are candidates for the user to choose from, never a pick.
  const name = String(row.patientName || '').replace(/^(mr|mrs|ms|miss|master|baby|dr|b\/o)\.?\s+/i, '').trim();
  const words = name.split(/\s+/).filter((w) => w.length > 2);
  const employees = words.length
    ? await prisma.clinicPanelEmployee.findMany({
        where: { OR: words.map((w) => ({ name: { contains: w, mode: 'insensitive' } })) },
        select: { id: true, name: true, empCode: true, companyId: true, status: true },
        take: 25,
      })
    : [];
  const companyIds = [...new Set(employees.map((e) => e.companyId).filter(Boolean))];
  const companies = companyIds.length
    ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true, code: true } })
    : [];
  const companyById = new Map(companies.map((c) => [c.id, c]));

  return {
    patientVisitId: row.id,
    serialNo: serial,
    patientName: row.patientName,
    visitDate: row.visitDate,
    visitTime: row.visitTime,
    received: Number(row.received || 0),
    fileDepartment: row.department,
    fileSubDepartment: row.subDepartment,
    fileDoctor: row.doctor,
    department: dept,
    doctor,
    subDept,
    employeeCandidates: employees.map((e) => ({ ...e, company: companyById.get(e.companyId) || null })),
    blockers,
    canConvert: blockers.length === 0,
  };
}

// Do it: the legacy row becomes a real panel OPD slip and its OPD Bill opens.
async function convertPatientVisitToOpdBill(patientVisitId, { panelCompanyId, panelEmployeeId, panelDependentId, subDeptId, createdByName } = {}) {
  const preview = await previewPatientVisitAsOpdSlip(patientVisitId);
  if (!preview.canConvert) {
    throw Object.assign(new Error(preview.blockers.join('; ')), { status: 400 });
  }
  if (!panelCompanyId) {
    throw Object.assign(new Error('Select a panel company'), { status: 400 });
  }

  const chosenId = Number(subDeptId) || preview.subDept.proposed?.id;
  if (!chosenId) {
    throw Object.assign(new Error('Select a Sub Department'), { status: 400 });
  }
  const chosen = preview.subDept.options.find((s) => s.id === chosenId);
  if (!chosen) {
    throw Object.assign(new Error('This Sub Department does not belong to this department'), { status: 400 });
  }
  // The slip's own "received" is 0 on a panel slip — the company settles later
  // — so the real price comes from the doctor's rate, exactly as the admission
  // promotion does. Without a rate there is nothing to bill.
  const rate = Number(chosen.rate || 0);
  if (!rate) {
    throw Object.assign(new Error(`No rate is set for ${preview.doctor.name} — ${chosen.name}; add it in Consultant Rates`), { status: 400 });
  }

  const row = await prisma.patientVisit.findUnique({ where: { id: Number(patientVisitId) } });
  const at = row.visitTime
    ? new Date(`${row.visitDate.toISOString().slice(0, 10)}T${row.visitTime}:00`)
    : row.visitDate;

  // Store the department the way the new system spells it, not the way the
  // departments list does ("Consultant OPD", not "CONSULTANT OPD"): the slip
  // has to keep matching OPD_BILL_PRIMARY_DEPTS, which openPanelOpdBill and
  // opdBillMemberWhere compare exactly.
  const departmentName = OPD_BILL_PRIMARY_DEPTS.find((d) => departmentKey(d) === departmentKey(preview.department.name))
    || preview.department.name;

  // openPanelOpdBill refuses a slip that already has a later bill for the same
  // patient. Ask now, with the panel identity the user just chose, so a refusal
  // can't land after the slip has already been converted.
  const identity = {
    panelCompanyId: Number(panelCompanyId),
    panelEmployeeId: panelEmployeeId ? Number(panelEmployeeId) : null,
    panelDependentId: panelDependentId ? Number(panelDependentId) : null,
    patientName: row.patientName,
  };
  const at0 = row.visitTime
    ? new Date(`${row.visitDate.toISOString().slice(0, 10)}T${row.visitTime}:00`)
    : row.visitDate;
  const later = await prisma.clinicPanelOpdBill.findFirst({
    where: { ...panelPatientWhere(identity), startAt: { gt: isNaN(at0?.getTime()) ? row.visitDate : at0 } },
    select: { serialNo: true },
  });
  if (later) {
    throw Object.assign(new Error(`This patient already has a later OPD Bill (Slip # ${later.serialNo})`), { status: 400 });
  }

  const created = await prisma.$transaction(async (tx) => {
    const visit = await tx.clinicOpdVisit.create({
      data: {
        serialNo: preview.serialNo,
        patientName: String(row.patientName || '').trim(),
        paymentType: 'panel',
        department: departmentName,
        panelCompanyId: Number(panelCompanyId),
        panelEmployeeId: panelEmployeeId ? Number(panelEmployeeId) : null,
        panelDependentId: panelDependentId ? Number(panelDependentId) : null,
        // Panel: nothing collected at the counter, the whole amount is the
        // company's to settle — same as every slip the new system makes.
        totalAmount: rate,
        receive: 0,
        discount: Number(row.discount) || 0,
        adjustPayment: false,
        createdAt: isNaN(at?.getTime()) ? row.visitDate : at,
        doctors: { create: [{ doctorId: preview.doctor.id, subDeptId: chosen.id, amount: rate, quantity: 1 }] },
      },
    });
    await tx.patientVisit.delete({ where: { id: row.id } });
    return visit;
  });

  const bill = await openPanelOpdBill(preview.serialNo, { createdByName });
  return { id: bill.id, opdVisitId: created.id, serialNo: preview.serialNo, amount: rate };
}

// Same response shape as getProvisionalBillDetail (the page renders both),
// with `admission` standing in for the bill and isOpd set.
// Al Shifa Hospital Pharmacy medicine on Panel Slips (owner, 2026-12-24):
// GINs issued on a slip # and accepted MRN returns, read live by slip number
// — the same way the panel_opd Sales Invoices are, so nothing is written at
// issue time and old GINs show at once. They are Outside Store lines of the
// Al Shifa store (the OPD Bill / Provisional View split strictly on
// 'hospital' / 'outside'), have no itemId (nothing to delete), and carry
// fromPharmacy + remarks for the GIN / MRN badge. madeAt = when the line came
// in, for a saved Panels → Billing bill's cut-off (issueDate is a plain date).
const AL_SHIFA_PHARMACY_NAME = 'AL SHIFA HOSPITAL PHARMACY';
const pharmacyStoreKey = (n) => String(n || '').trim().replace(/\s+/g, ' ').toUpperCase();
async function alShifaPharmacyName() {
  // By name, the active row first — same pick as pharmacy.service alShifaStore().
  const hits = (await prisma.clinicPharmacyStore.findMany({ select: { name: true, status: true }, orderBy: { id: 'asc' } }))
    .filter((st) => pharmacyStoreKey(st.name) === AL_SHIFA_PHARMACY_NAME);
  return (hits.find((st) => st.status === 'active') || hits[0])?.name || AL_SHIFA_PHARMACY_NAME;
}
// The PKT calendar day of a moment, as a plain date (as GIN issueDate is).
const pktDateOf = (d) => new Date(`${new Date(new Date(d).getTime() + 5 * 3600000).toISOString().slice(0, 10)}T00:00:00.000Z`);
async function slipPharmacyRows(serials) {
  const list = [...new Set((serials || []).filter(Boolean))];
  if (!list.length) return [];
  const [ginItems, mrnItems, storeName] = await Promise.all([
    prisma.pharmacyGINItem.findMany({
      where: { gin: { opdSlipNo: { in: list } } },
      include: { gin: { select: { code: true, issueDate: true, opdSlipNo: true, createdAt: true } } },
      orderBy: [{ gin: { issueDate: 'asc' } }, { id: 'asc' }],
    }),
    prisma.pharmacyMRNItem.findMany({
      where: { mrn: { status: 'accepted', opdSlipNo: { in: list } } },
      include: { mrn: { select: { code: true, opdSlipNo: true, verifiedAt: true, returnDate: true, createdAt: true } } },
      orderBy: [{ mrnId: 'asc' }, { id: 'asc' }],
    }),
    alShifaPharmacyName(),
  ]);
  return [
    ...ginItems.map((it) => ({
      id: `phgin-${it.id}`, source: 'outside', storeName, code: null, date: it.gin.issueDate,
      medicine: it.medicineName, qty: it.quantity, rate: Number(it.rate), amount: Number(it.amount),
      remarks: `GIN ${it.gin.code}`, fromPharmacy: 'gin', slipNo: it.gin.opdSlipNo, madeAt: it.gin.createdAt,
    })),
    ...mrnItems.map((it) => {
      const at = it.mrn.verifiedAt || it.mrn.createdAt;
      return {
        id: `phmrn-${it.id}`, source: 'outside', storeName, code: null, date: it.mrn.verifiedAt ? pktDateOf(at) : it.mrn.returnDate,
        medicine: `Return: ${it.medicineName}`, qty: -it.quantity, rate: Number(it.rate), amount: -Number(it.amount),
        remarks: `MRN ${it.mrn.code}`, fromPharmacy: 'mrn', slipNo: it.mrn.opdSlipNo, madeAt: at,
      };
    }),
  ];
}

// ─── OPD Bill at the hospital rate (owner, 2027-01-02) ───────────────────────
// On the OPD Bill a panel slip's line priced at its Panel Rate (Sub Dept Info,
// migration 108: saved amount = Panel Rate × qty) reads at the hospital rate
// — Normal Charges × qty, or Odd Charges × qty on an On Call slip when Odd
// Charges is set — as slipRate (slipCharges.js) prices a cash slip. Every
// other line keeps its saved amount: it was already the hospital rate of its
// day (typed prices too). View only — the slips, Panels → Billing (the
// company's bill), Distribution OPD and the doctor's share keep the saved
// amounts. visits: slips with their `doctors` lines. Returns line id → and
// slip id → hospital amount, only where it differs from the saved one.
const sameAmount = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.005;
async function slipHospitalAmounts(visits) {
  const line = new Map();
  const slip = new Map();
  const panel = visits.filter((v) => isPanelPayment(v.paymentType) && v.doctors?.length);
  if (!panel.length) return { line, slip };
  const links = await prisma.clinicDoctorSubDept.findMany({
    where: { panelRate: { gt: 0 } },
    orderBy: { id: 'asc' },
    select: { doctorId: true, subDeptId: true, normalCharges: true, oddCharges: true, panelRate: true },
  });
  if (!links.length) return { line, slip };
  const linkOf = new Map();
  for (const k of links) {
    const key = linkKey(k.doctorId, k.subDeptId);
    if (!linkOf.has(key)) linkOf.set(key, k); // first link, as findFirst elsewhere
  }
  for (const v of panel) {
    let delta = 0;
    for (const d of v.doctors) {
      const k = linkOf.get(linkKey(d.doctorId, d.subDeptId));
      if (!k) continue;
      const qty = Number(d.quantity) || 1;
      const saved = Number(d.amount) || 0;
      if (!sameAmount(saved, Number(k.panelRate) * qty)) continue;
      const odd = Number(k.oddCharges) || 0;
      const hospital = (v.onCall && odd > 0 ? odd : (Number(k.normalCharges) || 0)) * qty;
      if (sameAmount(hospital, saved)) continue;
      line.set(d.id, hospital);
      delta += hospital - saved;
    }
    if (delta) slip.set(v.id, Math.round(((Number(v.totalAmount) || 0) + delta) * 100) / 100);
  }
  return { line, slip };
}

// A line added from a slip that the OPD Bill screen offered at the hospital
// rate: left as offered, it keeps the slip's saved amount, so Distribution
// OPD and the doctor's share stay as before. A different amount typed by
// staff is kept as typed.
async function savedAmountForOfferedSlip(visitId, amount) {
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(visitId) }, include: { doctors: true } });
  if (!visit) return amount;
  const hospital = (await slipHospitalAmounts([visit])).slip.get(visit.id);
  return hospital != null && sameAmount(amount, hospital) ? Number(visit.totalAmount) || 0 : amount;
}

async function getPanelOpdBillDetail(billId, { hospitalRate = false } = {}) {
  const bill = await prisma.clinicPanelOpdBill.findUnique({ where: { id: Number(billId) } });
  if (!bill) throw Object.assign(new Error('OPD Bill not found'), { status: 404 });

  const [primary, members, items, outsideItems, panelCompany, panelEmployee, panelDependent] = await Promise.all([
    prisma.clinicOpdVisit.findUnique({ where: { id: bill.opdVisitId }, include: { doctors: { include: { doctor: true } } } }),
    prisma.clinicOpdVisit.findMany({
      where: opdBillMemberWhere(bill),
      include: { doctors: { include: { doctor: true, subDept: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.clinicPanelOpdBillItem.findMany({ where: { opdBillId: bill.id }, orderBy: { id: 'asc' } }),
    prisma.clinicPanelOpdBillPharmacyItem.findMany({ where: { opdBillId: bill.id }, orderBy: { id: 'asc' } }),
    bill.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: bill.panelCompanyId }, select: { name: true } }) : null,
    bill.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: bill.panelEmployeeId }, select: { name: true } }) : null,
    bill.panelDependentId ? prisma.clinicPanelEmployeeDependent.findUnique({ where: { id: bill.panelDependentId }, select: { relation: true } }) : null,
  ]);

  const memberSerials = members.map((m) => m.serialNo);
  const roomCategoryIds = [...new Set(items.map((i) => i.roomCategoryId).filter(Boolean))];
  const billHeadIds = [...new Set(items.map((i) => i.billHeadId).filter(Boolean))];
  const storeIds = [...new Set(outsideItems.map((i) => i.storeId).filter(Boolean))];
  const [wardRows, headRows, stores, invLines, pharmacyLines] = await Promise.all([
    roomCategoryIds.length ? prisma.clinicRoomCategory.findMany({ where: { id: { in: roomCategoryIds } } }) : [],
    billHeadIds.length ? prisma.clinicBillHead.findMany({ where: { id: { in: billHeadIds } } }) : [],
    storeIds.length ? prisma.clinicPharmacyStore.findMany({ where: { id: { in: storeIds } }, select: { id: true, name: true } }) : [],
    memberSerials.length ? prisma.inventorySalesInvoice.findMany({
      where: { customerType: 'panel_opd', customerName: { in: memberSerials } },
      include: { item: { select: { code: true, name: true } } },
      orderBy: [{ invoiceDate: 'asc' }, { id: 'asc' }],
    }) : [],
    slipPharmacyRows(memberSerials),
  ]);
  const wardById = new Map(wardRows.map((w) => [w.id, w]));
  const headById = new Map(headRows.map((h) => [h.id, h]));
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const memberById = new Map(members.map((m) => [m.id, m]));
  // OPD Bill screen and Bill Comparison only (hospitalRate): slip amounts at
  // the hospital rate — see slipHospitalAmounts. A line added from a slip
  // reads so while it still holds that slip's saved amount (not edited).
  const hosp = hospitalRate ? await slipHospitalAmounts(members) : { line: new Map(), slip: new Map() };
  const slipAmount = (v) => (hosp.slip.has(v.id) ? hosp.slip.get(v.id) : v.totalAmount || 0);
  const lineAmount = (d) => (hosp.line.has(d.id) ? hosp.line.get(d.id) : d.amount || 0);
  const atHospitalRate = (item) => {
    const src = item.sourceOpdVisitId ? memberById.get(item.sourceOpdVisitId) : null;
    if (!src || !hosp.slip.has(src.id) || Number(item.qty) !== 1 || !sameAmount(item.amount, src.totalAmount)) return item;
    const h = hosp.slip.get(src.id);
    return { ...item, rate: h, amount: h };
  };

  const resolvedAll = items.map((item) => ({
    ...atHospitalRate(item),
    roomCategory: item.roomCategoryId ? wardById.get(item.roomCategoryId) || null : null,
    billHead: item.billHeadId ? headById.get(item.billHeadId) || null : null,
    sourceDepartment: item.sourceOpdVisitId ? memberById.get(item.sourceOpdVisitId)?.department || null : null,
  }));
  const isAddedDiagnostic = (i) => i.sourceDepartment && DIAGNOSTIC_DEPTS.includes(i.sourceDepartment);
  const billItems = resolvedAll.filter((i) => !isAddedDiagnostic(i));
  const addedDiagnosticItems = resolvedAll.filter(isAddedDiagnostic);

  const diagnosticRows = [];
  members.filter((v) => v.department === 'Laboratory').forEach((v) => {
    (v.doctors || []).forEach((d) => {
      diagnosticRows.push({ id: `${v.id}-${d.id}`, date: v.createdAt, conCode: d.doctor?.code || null, department: v.department, particulars: d.subDept?.name || null, amount: lineAmount(d) });
    });
    if (!v.doctors?.length) diagnosticRows.push({ id: `${v.id}`, date: v.createdAt, conCode: null, department: v.department, particulars: null, amount: v.totalAmount || 0 });
  });
  addedDiagnosticItems.forEach((item) => {
    const src = memberById.get(item.sourceOpdVisitId)?.doctors?.[0];
    diagnosticRows.push({
      id: `item-${item.id}`, date: item.createdAt, conCode: src?.doctor?.code || null, department: item.sourceDepartment,
      particulars: item.billHead?.description || src?.subDept?.name || null, amount: item.amount || 0,
    });
  });

  const addedVisitIds = new Set(resolvedAll.map((i) => i.sourceOpdVisitId).filter(Boolean));
  const slipRow = (v) => ({ id: v.id, date: v.createdAt, department: v.department, patientName: v.patientName, amount: slipAmount(v), serialNo: v.serialNo });
  const pendingSlips = members.filter((v) => v.department !== 'Laboratory' && !DIAGNOSTIC_DEPTS.includes(v.department) && !addedVisitIds.has(v.id)).map(slipRow);
  const pendingDiagnosticSlips = members.filter((v) => DIAGNOSTIC_DEPTS.includes(v.department) && !addedVisitIds.has(v.id)).map(slipRow);

  const pharmacyRows = [
    ...invLines.map((si) => ({
      id: `inv-${si.id}`, source: 'hospital', storeName: null, code: si.item?.code || null, date: si.invoiceDate,
      medicine: `${si.quantity < 0 ? 'Return: ' : ''}${si.item?.name || '—'}`, qty: si.quantity, rate: si.saleRate, amount: si.totalAmount,
    })),
    ...outsideItems.map((pi) => ({
      id: `out-${pi.id}`, itemId: pi.id, source: 'outside', storeName: storeName.get(pi.storeId) || null, date: pi.medDate,
      medicine: pi.medicine, dosage: pi.dosage, qty: pi.qty, unit: pi.unit, rate: pi.rate, amount: pi.amount, remarks: pi.remarks,
    })),
    // Al Shifa Hospital Pharmacy GIN / MRN lines of the bill's slips (live).
    ...pharmacyLines,
  ];

  const provisionalAmount = billItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const diagnosticAmount = diagnosticRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const pharmacyAmount = pharmacyRows.reduce((s, r) => s + Number(r.amount || 0), 0);
  const billAmount = provisionalAmount
    + (bill.diagnosticBillExcluded ? 0 : diagnosticAmount)
    + (bill.pharmacyBillExcluded ? 0 : pharmacyAmount);
  // Panel slips are paid by the company — whatever a slip did receive shows.
  const paymentHistory = members.filter((m) => Number(m.receive) > 0).map((m) => ({ date: m.createdAt, slipNo: m.serialNo, amount: Number(m.receive) }));
  const amountReceived = paymentHistory.reduce((s, p) => s + p.amount, 0);

  return {
    isOpd: true,
    admission: {
      id: bill.id,
      admissionNo: bill.serialNo,
      mrNo: primary?.mrNo ?? null,
      patientTitle: '',
      patientName: bill.patientName || primary?.patientName || '',
      patientCategory: 'panel',
      relationType: panelDependent ? (panelDependent.relation || 'Dependent') : null,
      relationName: panelDependent ? (panelEmployee?.name || null) : null,
      status: bill.closedAt ? 'closed' : 'active',
      createdAt: bill.startAt,
      closedAt: bill.closedAt,
      closedBy: bill.closedBy,
      surgery: false,
    },
    panelCompanyName: panelCompany?.name || null,
    roomCategory: null,
    bed: null,
    surgeryType: null,
    dischargeType: null,
    consultant: primary?.doctors?.[0]?.doctor ? { id: primary.doctors[0].doctor.id, name: primary.doctors[0].doctor.name } : null,
    slips: members.map((m) => ({ serialNo: m.serialNo, department: m.department, date: m.createdAt })),
    billItems,
    wardHistory: [],
    diagnosticRows,
    diagnosticAmount,
    diagnosticBillExcluded: bill.diagnosticBillExcluded,
    pendingSlips,
    pendingDiagnosticSlips,
    pharmacyRows,
    pharmacyAmount,
    pharmacyBillExcluded: bill.pharmacyBillExcluded,
    patientInfo: { paymentHistory, amountReceived },
    balanceInfo: {
      billAmount,
      discount: 0,
      discountPermissionBy: null,
      netBillAmount: billAmount,
      amountReceived,
      balance: Math.max(0, billAmount - amountReceived),
      refund: Math.max(0, amountReceived - billAmount),
    },
  };
}

async function addPanelOpdBillItem(billId, { roomCategoryId, billHeadId, qty, rate, remarks, patientType }) {
  await assertOpdBillOpen(billId);
  if (billHeadId) {
    const dup = await prisma.clinicPanelOpdBillItem.findFirst({
      where: { opdBillId: Number(billId), billHeadId: Number(billHeadId), roomCategoryId: roomCategoryId ? Number(roomCategoryId) : null, sourceOpdVisitId: null },
      select: { id: true },
    });
    if (dup) throw Object.assign(new Error('This head is already on the bill — it cannot be added again; edit that row'), { status: 400 });
  }
  const q = Number(qty) || 1;
  const r = Number(rate) || 0;
  return prisma.clinicPanelOpdBillItem.create({
    data: {
      opdBillId: Number(billId),
      roomCategoryId: roomCategoryId ? Number(roomCategoryId) : null,
      billHeadId: billHeadId ? Number(billHeadId) : null,
      qty: q, rate: r, amount: q * r,
      remarks: remarks?.trim() || null,
      patientType: patientType || null,
      serialNo: await numbering.takeNumber('slip'),
    },
  });
}

async function addPanelOpdBillItemFromVisit(billId, opdVisitId, overrideAmount) {
  const bill = await assertOpdBillOpen(billId);
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(opdVisitId) } });
  if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
  const owner = await findOpdBillForVisit(visit);
  if (!owner || owner.id !== bill.id) throw Object.assign(new Error('This slip does not belong to this OPD Bill'), { status: 400 });
  if (visit.department === 'Laboratory') throw Object.assign(new Error('Laboratory slips come into the Diagnostic Bill automatically'), { status: 400 });
  const already = await prisma.clinicPanelOpdBillItem.findFirst({ where: { opdBillId: bill.id, sourceOpdVisitId: visit.id }, select: { id: true } });
  if (already) throw Object.assign(new Error('This slip is already on the bill'), { status: 400 });

  const heads = await prisma.clinicBillHead.findMany({ where: { type: { in: ['provisional', 'both'] } } });
  const matchedHead = heads.find((h) => firstWordKey(h.description) === firstWordKey(visit.department)) || null;
  const amount = overrideAmount != null
    ? await savedAmountForOfferedSlip(visit.id, Number(overrideAmount))
    : (Number(visit.totalAmount) || 0);
  return prisma.clinicPanelOpdBillItem.create({
    data: {
      opdBillId: bill.id, billHeadId: matchedHead?.id || null, qty: 1, rate: amount, amount,
      remarks: `Auto-added from ${visit.department} slip (${visit.serialNo})`, sourceOpdVisitId: visit.id,
    },
  });
}

async function updatePanelOpdBillItem(itemId, { roomCategoryId, billHeadId, qty, rate, remarks, patientType }) {
  const item = await prisma.clinicPanelOpdBillItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Bill item not found'), { status: 404 });
  await assertOpdBillOpen(item.opdBillId);
  const q = Number(qty) || 1;
  let r = Number(rate) || 0;
  // The screen shows a slip line at the hospital rate; saved back with that
  // amount untouched (only head / remarks changed), it keeps the saved one.
  if (item.sourceOpdVisitId && q === 1 && Number(item.qty) === 1) {
    const src = await prisma.clinicOpdVisit.findUnique({ where: { id: item.sourceOpdVisitId }, select: { totalAmount: true } });
    if (src && sameAmount(item.amount, src.totalAmount)) r = await savedAmountForOfferedSlip(item.sourceOpdVisitId, r);
  }
  return prisma.clinicPanelOpdBillItem.update({
    where: { id: item.id },
    data: {
      roomCategoryId: roomCategoryId ? Number(roomCategoryId) : null,
      billHeadId: billHeadId ? Number(billHeadId) : null,
      qty: q, rate: r, amount: q * r,
      remarks: remarks?.trim() || null,
      patientType: patientType || null,
    },
  });
}

async function deletePanelOpdBillItem(itemId) {
  const item = await prisma.clinicPanelOpdBillItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Bill item not found'), { status: 404 });
  await assertOpdBillOpen(item.opdBillId);
  return prisma.clinicPanelOpdBillItem.delete({ where: { id: item.id } });
}

async function addPanelOpdBillPharmacyItem(billId, { storeId, medicine, dosage, qty, unit, rate, medDate, remarks, createdByName }) {
  await assertOpdBillOpen(billId);
  if (!storeId) throw Object.assign(new Error('Select a Medical Store'), { status: 400 });
  const store = await prisma.clinicPharmacyStore.findUnique({ where: { id: Number(storeId) }, select: { id: true } });
  if (!store) throw Object.assign(new Error('This Medical Store was not found'), { status: 400 });
  if (!medicine?.trim()) throw Object.assign(new Error('Medicine name is required'), { status: 400 });
  if (!medDate) throw Object.assign(new Error('Date is required'), { status: 400 });
  const q = Number(qty) || 1;
  const r = Number(rate) || 0;
  return prisma.clinicPanelOpdBillPharmacyItem.create({
    data: {
      opdBillId: Number(billId), storeId: store.id, medicine: medicine.trim(), dosage: dosage?.trim() || null,
      qty: q, unit: unit?.trim() || null, rate: r, amount: q * r, medDate: new Date(medDate),
      remarks: remarks?.trim() || null, createdByName: createdByName ? String(createdByName).trim() || null : null,
    },
  });
}

async function deletePanelOpdBillPharmacyItem(itemId) {
  const item = await prisma.clinicPanelOpdBillPharmacyItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await assertOpdBillOpen(item.opdBillId);
  return prisma.clinicPanelOpdBillPharmacyItem.delete({ where: { id: item.id } });
}

async function setPanelOpdBillExcluded(billId, { pharmacy, diagnostic }) {
  await assertOpdBillOpen(billId);
  return prisma.clinicPanelOpdBill.update({
    where: { id: Number(billId) },
    data: {
      ...(pharmacy !== undefined ? { pharmacyBillExcluded: Boolean(pharmacy) } : {}),
      ...(diagnostic !== undefined ? { diagnosticBillExcluded: Boolean(diagnostic) } : {}),
    },
  });
}

async function closePanelOpdBill(billId, { closedBy } = {}) {
  const bill = await assertOpdBillOpen(billId);
  const by = closedBy ? String(closedBy).trim() || null : null;
  const updated = await prisma.clinicPanelOpdBill.update({
    where: { id: Number(billId) },
    data: { closedAt: new Date(), closedBy: by },
  });
  await logPanelOpdStatus({
    stage: 'opd-bill', opdBillId: bill.id, opdVisitId: bill.opdVisitId, serialNo: bill.serialNo,
    patientName: bill.patientName || '', fromStatus: 'open', toStatus: 'closed', changedBy: by,
  });
  return updated;
}

// ─── Panels > Transaction > OPD File Reopen (migration 112) ─────────────────
// The OPD chain's three Close doors had no way back (owner, 2026-12-28).
// Same idea as Admission Status Change for IPD files: a reason is required
// and every close / reopen is logged (Panels > Reports > OPD Status History).
// Who: the Super Admin or a user given the "OPD File Reopen" Admin option
// (checked on the route). The IPD side (assertBillingNotClosed) is untouched.
const PANEL_OPD_STAGES = { 'opd-bill': 'OPD Bill', distribution: 'Distribution OPD', billing: 'Billing (OPD)' };

// A close must never fail because its history line could not be written
// (e.g. migration 112 not run yet) — the line is skipped with a warning.
async function logPanelOpdStatus(data) {
  try {
    await prisma.clinicPanelOpdStatusLog.create({ data });
  } catch (err) {
    console.warn('[panel-opd-status-log] not written:', err.message);
  }
}

// Panel OPD files with at least one closed stage, newest close first. One row
// per slip: its OPD Bill (+ Distribution OPD) and its Billing slip bill.
async function searchPanelOpdFilesForReopen(q) {
  const term = String(q || '').trim();
  const has = (field) => ({ [field]: { contains: term, mode: 'insensitive' } });
  const [closedBills, closedHeaders] = await Promise.all([
    prisma.clinicPanelOpdBill.findMany({
      where: { AND: [
        { OR: [{ closedAt: { not: null } }, { distClosedAt: { not: null } }] },
        ...(term ? [{ OR: [has('serialNo'), has('patientName')] }] : []),
      ] },
      select: { opdVisitId: true },
      orderBy: { id: 'desc' },
      take: 100,
    }),
    prisma.clinicPanelOpdBillingHeader.findMany({
      where: {
        closedAt: { not: null },
        ...(term ? { OR: [has('patientName'), { opdVisit: has('serialNo') }, { opdVisit: has('patientName') }] } : {}),
      },
      select: { opdVisitId: true },
      orderBy: { closedAt: 'desc' },
      take: 100,
    }),
  ]);
  const ids = [...new Set([...closedBills, ...closedHeaders].map((r) => r.opdVisitId))];
  if (!ids.length) return [];
  const [visits, bills, headers, cheques] = await Promise.all([
    prisma.clinicOpdVisit.findMany({ where: { id: { in: ids } }, select: { id: true, serialNo: true, patientName: true, department: true, createdAt: true, admitNo: true } }),
    prisma.clinicPanelOpdBill.findMany({ where: { opdVisitId: { in: ids } } }),
    prisma.clinicPanelOpdBillingHeader.findMany({ where: { opdVisitId: { in: ids } }, select: { opdVisitId: true, patientName: true, closedAt: true, closedBy: true, billingDate: true } }),
    prisma.clinicPanelChequeReceiptOpdItem.findMany({ where: { opdVisitId: { in: ids } }, select: { opdVisitId: true } }),
  ]);
  const billBy = new Map(bills.map((b) => [b.opdVisitId, b]));
  const headerBy = new Map(headers.map((h) => [h.opdVisitId, h]));
  const chequeIds = new Set(cheques.map((c) => c.opdVisitId));
  const rows = visits.map((v) => {
    const b = billBy.get(v.id);
    const h = headerBy.get(v.id);
    const lastClose = Math.max(
      ...[b?.closedAt, b?.distClosedAt, h?.closedAt].filter(Boolean).map((d) => new Date(d).getTime()), 0,
    );
    return {
      opdVisitId: v.id,
      serialNo: v.serialNo,
      patientName: h?.patientName || b?.patientName || v.patientName || '',
      department: v.department,
      slipDate: v.createdAt,
      admitNo: v.admitNo || null,
      opdBill: b ? { id: b.id, closedAt: b.closedAt, closedBy: b.closedBy, distClosedAt: b.distClosedAt, distClosedBy: b.distClosedBy } : null,
      billing: h ? { closedAt: h.closedAt, closedBy: h.closedBy, billingDate: h.billingDate } : null,
      chequeReceived: chequeIds.has(v.id),
      lastClose,
    };
  });
  return rows.sort((a, b) => b.lastClose - a.lastClose);
}

async function reopenPanelOpdStage({ stage, opdBillId, opdVisitId, reason, changedBy }) {
  if (!PANEL_OPD_STAGES[stage]) throw Object.assign(new Error('Choose what to reopen'), { status: 400 });
  const why = String(reason || '').trim();
  if (!why) throw Object.assign(new Error('A reason is required'), { status: 400 });
  const by = changedBy ? String(changedBy).trim() || null : null;

  if (stage === 'billing') {
    const header = await prisma.clinicPanelOpdBillingHeader.findUnique({
      where: { opdVisitId: Number(opdVisitId) },
      include: { opdVisit: { select: { serialNo: true, patientName: true } } },
    });
    if (!header) throw Object.assign(new Error('Billing of this slip not found'), { status: 404 });
    if (!header.closedAt) throw Object.assign(new Error('This Billing is already open'), { status: 400 });
    await prisma.$transaction([
      // Billing Date stays — it may have been typed in the header.
      prisma.clinicPanelOpdBillingHeader.update({ where: { opdVisitId: header.opdVisitId }, data: { closedAt: null, closedBy: null } }),
      prisma.clinicPanelOpdStatusLog.create({ data: {
        stage, opdVisitId: header.opdVisitId, serialNo: header.opdVisit?.serialNo || '',
        patientName: header.patientName || header.opdVisit?.patientName || '',
        fromStatus: 'closed', toStatus: 'open', reason: why, prevClosedAt: header.closedAt, prevClosedBy: header.closedBy, changedBy: by,
      } }),
    ]);
    return { ok: true };
  }

  const bill = await prisma.clinicPanelOpdBill.findUnique({ where: { id: Number(opdBillId) } });
  if (!bill) throw Object.assign(new Error('OPD Bill not found'), { status: 404 });
  let data;
  let prevClosedAt;
  let prevClosedBy;
  if (stage === 'distribution') {
    if (!bill.distClosedAt) throw Object.assign(new Error('Distribution OPD of this file is already open'), { status: 400 });
    // Discount / Other Income stay; the next Close File sets them again.
    data = { distClosedAt: null, distClosedBy: null };
    prevClosedAt = bill.distClosedAt;
    prevClosedBy = bill.distClosedBy;
  } else {
    if (!bill.closedAt) throw Object.assign(new Error('This OPD Bill is already open'), { status: 400 });
    if (bill.distClosedAt) throw Object.assign(new Error('Distribution OPD of this file is closed — reopen Distribution OPD first'), { status: 400 });
    data = { closedAt: null, closedBy: null };
    prevClosedAt = bill.closedAt;
    prevClosedBy = bill.closedBy;
  }
  await prisma.$transaction([
    prisma.clinicPanelOpdBill.update({ where: { id: bill.id }, data }),
    prisma.clinicPanelOpdStatusLog.create({ data: {
      stage, opdBillId: bill.id, opdVisitId: bill.opdVisitId, serialNo: bill.serialNo, patientName: bill.patientName || '',
      fromStatus: 'closed', toStatus: 'open', reason: why, prevClosedAt, prevClosedBy, changedBy: by,
    } }),
  ]);
  return { ok: true };
}

async function getPanelOpdStatusHistory() {
  return prisma.clinicPanelOpdStatusLog.findMany({ orderBy: [{ changedAt: 'desc' }, { id: 'desc' }] });
}

// ─── Pharmacy Stores (Provisional Bill > Pharmacy > Outside Hospital Store) ───
// A small hospital-managed list of external pharmacy names. The "Hospital /
// In-House Store" side needs no such list — it's derived live from Inventory
// Sales Invoices (see getProvisionalBillDetail's salesInvoiceItems query).

async function getPharmacyStores() {
  return prisma.clinicPharmacyStore.findMany({ orderBy: { name: 'asc' } });
}

async function createPharmacyStore({ name }) {
  return prisma.clinicPharmacyStore.create({ data: { name: name.trim() } });
}

async function updatePharmacyStore(id, { name, status }) {
  const data = {};
  if (name != null) data.name = name.trim();
  if (status != null) data.status = status;
  return prisma.clinicPharmacyStore.update({ where: { id: Number(id) }, data });
}

async function deletePharmacyStore(id) {
  const inUse = await prisma.clinicProvisionalPharmacyItem.findFirst({ where: { storeId: Number(id) } })
    || await prisma.clinicPanelOpdBillPharmacyItem.findFirst({ where: { storeId: Number(id) } });
  if (inUse) {
    throw Object.assign(new Error('This store is linked to an outside-pharmacy entry — it cannot be deleted; "Disable" it instead'), { status: 400 });
  }
  return prisma.clinicPharmacyStore.delete({ where: { id: Number(id) } });
}

// ─── Provisional Bill > Pharmacy > Outside Hospital Store items ───────────────

async function listProvisionalPharmacyItems(admissionId) {
  return prisma.clinicProvisionalPharmacyItem.findMany({
    where: { admissionId: Number(admissionId) },
    include: { store: { select: { id: true, name: true } } },
    orderBy: { id: 'asc' },
  });
}

async function addProvisionalPharmacyItem(admissionId, { storeId, medicine, dosage, qty, unit, rate, medDate, remarks, createdByName }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  if (!storeId) throw Object.assign(new Error('Select a Medical Store'), { status: 400 });
  const store = await prisma.clinicPharmacyStore.findUnique({ where: { id: Number(storeId) }, select: { id: true } });
  if (!store) throw Object.assign(new Error('This Medical Store was not found'), { status: 400 });
  if (!medicine?.trim()) throw Object.assign(new Error('Medicine name is required'), { status: 400 });
  if (!medDate) throw Object.assign(new Error('Date is required'), { status: 400 });
  const q = Number(qty) || 1;
  const r = Number(rate) || 0;
  return prisma.clinicProvisionalPharmacyItem.create({
    data: {
      admissionId: Number(admissionId),
      storeId: store.id,
      medicine: medicine.trim(),
      dosage: dosage?.trim() || null,
      qty: q,
      unit: unit?.trim() || null,
      rate: r,
      amount: q * r,
      medDate: new Date(medDate),
      remarks: remarks?.trim() || null,
      createdByName: createdByName ? String(createdByName).trim() || null : null,
    },
    include: { store: { select: { id: true, name: true } } },
  });
}

async function deleteProvisionalPharmacyItem(itemId) {
  return prisma.clinicProvisionalPharmacyItem.delete({ where: { id: Number(itemId) } });
}

// ─── Transactions > Discharge and Refund ─────────────────────────────────────
// A separate, standalone final bill (not the running Provisional Bill).
// Discharging a patient no longer happens here — that's the Discharge
// Certificate's job (Discount & Refund Against Admission), which flips the
// admission to 'discharge' and frees its bed. This page only ever operates
// on admissions already in 'discharge' status, and its one action is to
// finalize/close that file once billing here is done.
// category (owner, 2026-10-27): 'cash' → Billing → Discharge and Refund
// (every non-panel file), 'panel' → Panels → Distribution; anything else → all.
async function searchAdmissionsForDischargeRefund(q, category) {
  const term = String(q || '').trim();
  const where = {
    status: 'discharge',
    ...(category === 'panel' ? { patientCategory: 'panel' } : {}),
    ...(category === 'cash' ? { NOT: { patientCategory: 'panel' } } : {}),
    ...(term
      ? { OR: [{ admissionNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] }
      : {}),
  };
  const rows = await prisma.clinicAdmission.findMany({ where, orderBy: { id: 'desc' }, take: 100 });
  return rows.map((a) => ({
    id: a.id,
    admissionNo: a.admissionNo,
    patientName: fullPatientName(a.patientTitle, a.patientName),
    createdAt: a.createdAt,
  }));
}

// One-time snapshot of that admission's Provisional Bill (Bill Heads +
// Diagnostic, collapsed per department like the printed bill +
// summed Pharmacy) into this page's own ClinicDischargeBillItem rows —
// reuses getProvisionalBillDetail entirely rather than re-deriving any of
// it. Only runs once per admission (guarded by the caller checking for any
// non-manual row already existing) so re-opening this page later doesn't
// duplicate rows on top of whatever staff already edited/deleted here.

// Only one in-house pharmacy exists in this system and Sales Invoices carry
// no store field of their own — so unlike Outside Store (ClinicPharmacyStore),
// this name has nowhere to come from except a fixed constant.
const HOSPITAL_PHARMACY_STORE_NAME = 'FAIR PRICE MEDICAL STORE';

// Pharmacy rows need a payee so Voucher Expense's Pending Consultant Fees
// can pay the store: the Contractor-category ClinicDoctor whose name matches
// the store name, else the catch-all code 'PH' doctor. null when neither is
// set up (row still bills, just isn't payable from Voucher Expense).
async function resolvePharmacyPayees() {
  const contractors = await prisma.clinicDoctor.findMany({
    where: { OR: [
      { staffCategory: { name: { equals: 'Contractor', mode: 'insensitive' } } },
      { staffCategory: { name: { equals: 'MEDICIAN SUPPLIER', mode: 'insensitive' } } },
      { code: 'PH' },
    ] },
    select: { id: true, code: true, name: true, staffCategory: { select: { name: true } } },
  });
  const key = (n) => String(n || '').trim().toLowerCase();
  const byName = new Map(contractors
    .filter((d) => ['contractor', 'medician supplier'].includes(key(d.staffCategory?.name)))
    .map((d) => [key(d.name), d.id]));
  const fallbackId = contractors.find((d) => d.code === 'PH')?.id || null;
  return (storeName) => byName.get(key(storeName)) || fallbackId;
}

// Discharge & Refund: every Laboratory / Radiology / Ultrasound / Blood Bank
// slip of the file (Admit No + Adjust Payment, same as the Provisional Bill)
// comes in by itself — even a Radiology / Ultrasound / Blood Bank slip nobody
// double-clicked into the Provisional Bill — one row per test (sub-
// department) with its rate (owner, 2026-10-26). While the file is open the
// rows follow the slips: a new slip/test adds a row, a changed amount updates
// it, a slip taken off the file removes it. Staff can still edit or delete a
// row here: an edited amount (amountEdited) is no longer overwritten, and a
// deleted row stays as excluded (amount 0) so it doesn't come back. A closed
// file keeps what it had.
const DISCHARGE_SLIP_DEPTS = ['LABORATORY', 'RADIOLOGY', 'ULTRA SOUND, ECHO & COLOR DOPPLER', 'BLOOD BANK'];
const isDischargeSlipDept = (dept) => !!dept && DISCHARGE_SLIP_DEPTS.includes(String(dept).trim().toUpperCase());

async function syncDischargeSlipRows(admission) {
  const admissionId = admission.id;
  const [visits, provItems, existing] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: { admitNo: admission.admissionNo, adjustPayment: true },
      include: { doctors: { orderBy: { id: 'asc' }, include: { subDept: { select: { name: true } } } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.clinicProvisionalBillItem.findMany({
      where: { admissionId, sourceOpdVisitId: { not: null } },
      select: { sourceOpdVisitId: true, amount: true },
    }),
    prisma.clinicDischargeBillItem.findMany({ where: { admissionId, source: { in: ['slip', 'diagnostic'] } } }),
  ]);
  const provAmount = new Map(provItems.map((i) => [i.sourceOpdVisitId, Number(i.amount) || 0]));
  // One line per test. A slip without tests, or one added to the Provisional
  // Bill at an amount other than its tests' sum, is one line for the slip.
  const live = [];
  visits.filter((v) => isDischargeSlipDept(v.department)).forEach((v) => {
    const tests = v.doctors || [];
    const testsSum = tests.reduce((s, d) => s + (Number(d.amount) || 0), 0);
    const prov = provAmount.get(v.id);
    if (tests.length && (prov == null || Math.abs(prov - testsSum) < 0.01)) {
      tests.forEach((d) => {
        const qty = Number(d.quantity) || 1;
        const amount = Number(d.amount) || 0;
        live.push({ key: `${v.id}:${d.id}`, visitId: v.id, description: d.subDept?.name || v.department, qty, rate: amount / qty, amount });
      });
    } else {
      const amount = prov != null ? prov : Number(v.totalAmount) || 0;
      live.push({ key: `${v.id}:0`, visitId: v.id, description: `${v.department} slip`, qty: 1, rate: amount, amount });
    }
  });
  const liveKeys = new Set(live.map((l) => l.key));
  const byKey = new Map(existing.filter((e) => e.source === 'slip' && e.sourceLineKey).map((e) => [e.sourceLineKey, e]));

  // The old one-row-per-department / per-slip lines are replaced by the
  // per-test rows; so is a row whose slip or test left the file.
  const drop = existing.filter((e) => e.source === 'diagnostic' || !e.sourceLineKey || !liveKeys.has(e.sourceLineKey)).map((e) => e.id);
  const ops = [];
  if (drop.length) ops.push(prisma.clinicDischargeBillItem.deleteMany({ where: { id: { in: drop } } }));
  const toCreate = [];
  for (const l of live) {
    const row = byKey.get(l.key);
    if (!row) {
      toCreate.push({
        admissionId, billHeadId: null, doctorId: null, description: l.description, qty: l.qty, rate: l.rate, amount: l.amount,
        source: 'slip', sourceOpdVisitId: l.visitId, sourceLineKey: l.key,
      });
    } else if (row.excluded || row.amountEdited) {
      if (row.description !== l.description) ops.push(prisma.clinicDischargeBillItem.update({ where: { id: row.id }, data: { description: l.description } }));
    } else if (row.amount !== l.amount || row.qty !== l.qty || row.description !== l.description) {
      ops.push(prisma.clinicDischargeBillItem.update({ where: { id: row.id }, data: { description: l.description, qty: l.qty, rate: l.rate, amount: l.amount } }));
    }
  }
  if (toCreate.length) ops.push(prisma.clinicDischargeBillItem.createMany({ data: toCreate, skipDuplicates: true }));
  if (ops.length) await prisma.$transaction(ops);
}

// General Payment lines paid against this file (Surgery/Anesthesia heads —
// AccVoucherExpenseEntry.admissionNo, may list several files) as this bill's
// own rows, one per voucher line, so staff can edit or delete them here
// (owner, 2026-10-27). Same rules as the slip rows: an edited amount stays,
// a deleted row stays hidden, and a line taken off its voucher drops off.
// Editing here changes only this bill, never the voucher. Each file gets its
// own share (admissionAmounts), or the line's full amount on older lines.
async function syncDischargeVoucherRows(admission, entries) {
  const admissionId = admission.id;
  const existing = await prisma.clinicDischargeBillItem.findMany({ where: { admissionId, source: 'surgery-expense' } });
  const fileAmount = (e) => {
    const own = e.admissionAmounts && Number(e.admissionAmounts[admission.admissionNo]);
    return own > 0 ? own : Number(e.amount) || 0;
  };
  const live = entries.map((e) => ({ key: `ve:${e.id}`, description: e.accountName || 'General Payment', amount: fileAmount(e) }));
  const liveKeys = new Set(live.map((l) => l.key));
  const byKey = new Map(existing.map((e) => [e.sourceLineKey, e]));
  const ops = [];
  const drop = existing.filter((e) => !liveKeys.has(e.sourceLineKey)).map((e) => e.id);
  if (drop.length) ops.push(prisma.clinicDischargeBillItem.deleteMany({ where: { id: { in: drop } } }));
  const toCreate = [];
  for (const l of live) {
    const row = byKey.get(l.key);
    if (!row) {
      toCreate.push({ admissionId, description: l.description, qty: 1, rate: l.amount, amount: l.amount, source: 'surgery-expense', sourceLineKey: l.key });
    } else if (!row.excluded && !row.amountEdited && row.amount !== l.amount) {
      ops.push(prisma.clinicDischargeBillItem.update({ where: { id: row.id }, data: { qty: 1, rate: l.amount, amount: l.amount } }));
    }
  }
  if (toCreate.length) ops.push(prisma.clinicDischargeBillItem.createMany({ data: toCreate, skipDuplicates: true }));
  if (ops.length) await prisma.$transaction(ops);
}

async function importProvisionalDataIntoDischargeBill(admissionId) {
  const detail = await getProvisionalBillDetail(admissionId);
  const pharmacyPayeeFor = await resolvePharmacyPayees();
  const rows = [];

  detail.billItems.forEach((item) => {
    if (isDischargeSlipDept(item.sourceDepartment)) return;
    rows.push({
      admissionId: Number(admissionId),
      billHeadId: item.billHeadId || null,
      doctorId: null,
      description: item.billHead?.description || item.billHead?.headCode || null,
      qty: Number(item.qty) || 1,
      rate: Number(item.rate) || 0,
      amount: Number(item.amount) || 0,
      source: 'provisional',
    });
  });

  // Lab / Radiology / Ultrasound / Blood Bank are not imported here — each
  // slip is its own live row instead (see syncDischargeSlipRows).

  // Pharmacy splits into one row per store instead of a single combined
  // total — Hospital Store (the in-house pharmacy; only one exists in this
  // system, so its name is a fixed constant — Sales Invoices carry no store
  // field to read it from) and one row per Outside Store actually used
  // (from ClinicPharmacyStore.name, via each outside item's storeId).
  const hospitalPharmacyTotal = (detail.pharmacyRows || [])
    .filter((r) => r.source === 'hospital')
    .reduce((s, r) => s + Number(r.amount || 0), 0);
  if (hospitalPharmacyTotal > 0) {
    rows.push({
      admissionId: Number(admissionId),
      billHeadId: null,
      doctorId: pharmacyPayeeFor(HOSPITAL_PHARMACY_STORE_NAME),
      description: HOSPITAL_PHARMACY_STORE_NAME,
      qty: 1,
      rate: hospitalPharmacyTotal,
      amount: hospitalPharmacyTotal,
      source: 'pharmacy',
    });
  }

  const outsidePharmacyTotalsByStore = {};
  (detail.pharmacyRows || [])
    .filter((r) => r.source === 'outside')
    .forEach((r) => {
      const label = r.storeName || 'Outside Store';
      outsidePharmacyTotalsByStore[label] = (outsidePharmacyTotalsByStore[label] || 0) + Number(r.amount || 0);
    });
  Object.entries(outsidePharmacyTotalsByStore).forEach(([storeName, total]) => {
    if (total <= 0) return;
    rows.push({
      admissionId: Number(admissionId),
      billHeadId: null,
      doctorId: pharmacyPayeeFor(storeName),
      description: storeName,
      qty: 1,
      rate: total,
      amount: total,
      source: 'pharmacy',
    });
  });

  if (rows.length) {
    await prisma.clinicDischargeBillItem.createMany({ data: rows });
  }
}

// The Provisional Bill's Balance for an admission (what Cash Pending owes).
async function provisionalBalanceOf(admissionId) {
  const prov = await getProvisionalBillDetail(admissionId);
  return Math.max(0, Math.round((Number(prov.balanceInfo?.balance) || 0) * 100) / 100);
}

async function getDischargeBillDetail(admissionId) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });

  const alreadyImported = await prisma.clinicDischargeBillItem.count({
    where: { admissionId: Number(admissionId), source: { notIn: ['manual', 'slip', 'surgery-expense'] } },
  });
  if (!alreadyImported) {
    await importProvisionalDataIntoDischargeBill(admissionId);
  }
  if (admission.status !== 'closed') await syncDischargeSlipRows(admission);
  // A line may carry several files ("175129, 175130" — General Payment).
  const surgeryExpenseEntries = admission.admissionNo
    ? (await prisma.accVoucherExpenseEntry.findMany({ where: { admissionNo: { contains: admission.admissionNo } }, orderBy: { id: 'asc' } }))
      .filter((e) => String(e.admissionNo).split(',').map((x) => x.trim()).includes(admission.admissionNo))
    : [];
  await syncDischargeVoucherRows(admission, surgeryExpenseEntries);

  const [roomCategory, bed, billItems, payments, panelCompany, panelEmployee] = await Promise.all([
    admission.roomCategoryId ? prisma.clinicRoomCategory.findUnique({ where: { id: admission.roomCategoryId } }) : null,
    admission.bedId ? prisma.clinicBed.findUnique({ where: { id: admission.bedId } }) : null,
    // A slip row staff deleted stays as excluded (see syncDischargeSlipRows).
    prisma.clinicDischargeBillItem.findMany({ where: { admissionId: Number(admissionId), excluded: false }, orderBy: { id: 'asc' } }),
    prisma.clinicAdmissionPayment.findMany({ where: { admissionId: Number(admissionId) }, orderBy: { id: 'asc' } }),
    // Panel patient's Company/Employee — same lookup as getPanelAdmissionBilling
    // — Final Bill previously showed the patient but never who's actually
    // being billed for a panel admission.
    admission.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: admission.panelCompanyId } }) : null,
    admission.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: admission.panelEmployeeId } }) : null,
  ]);

  const billHeadIds = [...new Set(billItems.map((i) => i.billHeadId).filter(Boolean))];
  const doctorIds = [...new Set(billItems.map((i) => i.doctorId).filter(Boolean))];
  const subDeptIds = [...new Set(billItems.map((i) => i.subDeptId).filter(Boolean))];
  const slipVisitIds = billItems.filter((i) => i.source === 'slip' && i.sourceOpdVisitId).map((i) => i.sourceOpdVisitId);
  const [headRows, doctorRows, subDeptRows, slipVisits] = await Promise.all([
    // refDepartment (name, not just id) included so the frontend can decide
    // "hide the Sub-Department picker for Lab/Radiology/Ultrasound" by
    // department NAME — the numeric refDepartmentId is per-database and
    // isn't safe to hardcode across deployments.
    billHeadIds.length ? prisma.clinicBillHead.findMany({ where: { id: { in: billHeadIds } }, include: { refDepartment: { select: { id: true, name: true } } } }) : [],
    doctorIds.length ? prisma.clinicDoctor.findMany({ where: { id: { in: doctorIds } } }) : [],
    subDeptIds.length ? prisma.clinicSubDepartment.findMany({ where: { id: { in: subDeptIds } } }) : [],
    slipVisitIds.length ? prisma.clinicOpdVisit.findMany({
      where: { id: { in: slipVisitIds } },
      select: { id: true, department: true, serialNo: true, createdAt: true },
    }) : [],
  ]);
  const headById = {}; headRows.forEach((h) => { headById[h.id] = h; });
  const doctorById = {}; doctorRows.forEach((d) => { doctorById[d.id] = d; });
  // Slip rows (one per test) show under one header per department; the
  // header and the slip no / date come from the slip itself.
  const slipById = new Map(slipVisits.map((v) => [v.id, v]));
  const slipInfo = (item) => {
    const v = slipById.get(item.sourceOpdVisitId);
    return v ? { department: v.department, serialNo: v.serialNo, date: v.createdAt } : null;
  };
  const subDeptById = {}; subDeptRows.forEach((s) => { subDeptById[s.id] = s; });

  const payeeByKey = new Map(surgeryExpenseEntries.map((e) => [`ve:${e.id}`, e.payeeName || '']));
  const resolvedBillItems = billItems.map((item) => ({
    ...item,
    billHead: item.billHeadId ? headById[item.billHeadId] || null : null,
    doctor: item.doctorId ? doctorById[item.doctorId] || null : null,
    subDept: item.subDeptId ? subDeptById[item.subDeptId] || null : null,
    ...(item.source === 'slip' ? { slip: slipInfo(item) } : {}),
    // General Payment row: the payee (surgeon/anaesthetist) shows in Dr./Staff.
    ...(item.source === 'surgery-expense' ? { doctor: payeeByKey.get(item.sourceLineKey) ? { name: payeeByKey.get(item.sourceLineKey) } : null } : {}),
  }));


  // Every split row (Const Fee/Laboratory/Ultrasound/X-Ray) only carries its
  // own doctorFee as its Amount — their combined hospitalShare instead shows
  // as ONE single "Hospital Share" line, recomputed live from all of them
  // every fetch rather than stored/synced as its own row. Adding a new split
  // row, editing one, or deleting one all just change this total automatically.
  const hospitalShareTotal = resolvedBillItems.reduce((s, i) => s + (Number(i.hospitalShare) || 0), 0);
  const hospitalShareRow = hospitalShareTotal > 0 ? [{
    id: 'hospital-share',
    billHeadId: null,
    doctorId: null,
    subDeptId: null,
    billHead: null,
    doctor: null,
    subDept: null,
    description: 'Hospital Share',
    qty: 1,
    rate: hospitalShareTotal,
    amount: hospitalShareTotal,
    source: 'hospital-share',
    readOnly: true,
  }] : [];

  const allBillItems = [...resolvedBillItems, ...hospitalShareRow];

  // A legacy-imported admission's REAL deposit history lives in PatientVisit
  // (department='Admission' rows, one per payment the old Excel system
  // recorded) — admission.advancePayment alone often doesn't reflect that.
  // Any of those rows already re-entered into ClinicAdmissionPayment during
  // migration share that same serialNo (confirmed live: 73 of 82
  // ClinicAdmissionPayment rows carry a legacy serialNo) — skip only those,
  // so a genuinely later top-up isn't dropped.
  const pvAdmissionRows = await prisma.patientVisit.findMany({
    where: {
      admitNo: Number(admission.admissionNo) || 0,
      OR: [
        { department: { in: ['Admission', 'Admission Deposit'], mode: 'insensitive' } },
        // Some legacy Excel rows have the department misspelled (e.g.
        // "ADIMISSION") — anything starting "adm" still counts.
        { department: { startsWith: 'adm', mode: 'insensitive' } },
        { subDepartment: { equals: 'Admission Deposit', mode: 'insensitive' } },
      ],
    },
    orderBy: { serialNo: 'asc' },
  });
  const capSerialNos = new Set(payments.map((p) => String(p.serialNo)).filter(Boolean));
  const pvOnlyRows = pvAdmissionRows.filter((pv) => !capSerialNos.has(String(pv.serialNo || `LEGACY-${pv.id}`)));

  const paymentHistory = [];
  if (pvOnlyRows.length > 0) {
    pvOnlyRows.forEach((pv) => {
      // pv.createdAt is the bulk-Excel-import timestamp (every row from the
      // same upload shares one identical value) — pv.visitDate is the real
      // payment date, confirmed live against actual imported rows.
      paymentHistory.push({ date: pv.visitDate, slipNo: String(pv.serialNo || '—'), amount: Number(pv.received || 0) });
    });
  }
  // Same rule as getProvisionalBillDetail.
  const advAmt  = Number(admission.advancePayment) || 0;
  const advSlip = String(admission.serialNo || '');
  const advInCap = (advSlip && capSerialNos.has(advSlip))
      || payments.some((p) => Number(p.amount) === advAmt
          && Math.abs(new Date(p.receivedAt) - new Date(admission.createdAt)) < 60000);
  const advInPv  = pvOnlyRows.some((pv) => String(pv.serialNo) === advSlip
      || Math.abs(Number(pv.received || 0) - advAmt) < 1);
  if (advAmt > 0 && !advInCap && !advInPv) {
      paymentHistory.push({ date: admission.createdAt, slipNo: admission.serialNo || '—', amount: advAmt });
  }
  payments.forEach((p) => paymentHistory.push({ date: p.receivedAt, slipNo: p.serialNo, amount: Number(p.amount) }));
  const amountReceived = paymentHistory.reduce((s, p) => s + p.amount, 0);

  const billAmount = allBillItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const discountAmount = Number(admission.dischargeDiscount) || 0;
  // A refund already given out (via Discount & Refund Against Admission)
  // has physically left the till, same as on Provisional Bill — it must
  // reduce what's still counted as "received" here too.
  // Sum of ALL refunds given (see getProvisionalBillDetail for why).
  const refundGiven = await sumAdmissionRefunds(admissionId);
  const netAmountReceived = Math.max(0, amountReceived - refundGiven);
  const netAmount = Math.max(0, billAmount - discountAmount);
  // Panel file closed via "Goes to Other Income" (see finalizeDischarge).
  const otherIncomeAmount = Number(admission.dischargeOtherIncome) || 0;
  // Cash file closed via "Goes to Cash Pending": what's still to receive —
  // the pending amount at close less receipts taken against it since.
  // Owner, 2026-11-18: what's owed is the Provisional Bill's Balance (the
  // figure staff see on the Provisional Bill), not this Final Bill's.
  // provisionalBalance is sent for any cash file (the "Goes to Cash Pending"
  // box shows it); cashPendingAmount only once the file closed that way.
  let provisionalBalance = null;
  let cashPendingAmount = 0;
  if (admission.patientCategory !== 'panel') {
    provisionalBalance = await provisionalBalanceOf(admission.id);
    if (Number(admission.dischargeCashPending) > 0) cashPendingAmount = provisionalBalance;
  }

  // Itemised Medical Bill print header/footer (owner, 2026-10-26): Dis Date,
  // Closed On, and Created By / Last updated By = whoever closed the file
  // first / last (the ->closed status logs).
  const [certificate, closeLogs] = await Promise.all([
    prisma.clinicDischargeCertificate.findUnique({ where: { admissionId: admission.id }, select: { dischargeDate: true } }),
    prisma.clinicAdmissionStatusLog.findMany({
      where: { admissionId: admission.id, toStatus: 'closed' },
      orderBy: { id: 'asc' },
      select: { changedBy: true, changedAt: true },
    }),
  ]);
  const firstClose = closeLogs[0] || null;
  const lastClose = closeLogs[closeLogs.length - 1] || null;

  return {
    admission,
    roomCategory,
    bed,
    company: panelCompany,
    employee: panelEmployee,
    billItems: allBillItems,
    dischargeDate: certificate?.dischargeDate || null,
    billLog: {
      closedOn: admission.status === 'closed' ? lastClose?.changedAt || null : null,
      createdBy: firstClose?.changedBy || null,
      createdAt: firstClose?.changedAt || null,
      updatedBy: lastClose?.changedBy || null,
      updatedAt: lastClose?.changedAt || null,
    },
    paymentHistory,
    amountReceived: netAmountReceived,
    // Refunds already given on this file — only shown on the Final Bill print
    // (owner, 2026-11-27); the figures above stay as they were.
    refundGiven,
    billAmount,
    discountAmount,
    otherIncomeAmount,
    cashPendingAmount,
    provisionalBalance,
    // A file closed into Cash Pending owes on the Provisional Bill, not here.
    balance: Number(admission.dischargeCashPending) > 0 ? 0 : Math.max(0, netAmount - netAmountReceived - otherIncomeAmount),
    refund: Math.max(0, netAmountReceived - netAmount),
  };
}

// A Bill Head with a refDepartmentId (Const Fee/Laboratory/Ultrasound/X-Ray)
// means the fee is split between doctor and hospital — Doctor + Sub-Department
// (that doctor's own list within that department) become mandatory so the
// right ClinicDoctorSubDept row (Normal Fees + amount/percent) can price the
// split. Any other Bill Head keeps working exactly as before (doctor optional,
// no split).
async function getDoctorSubDeptsForDepartment(doctorId, departmentId) {
  const rows = await prisma.clinicDoctorSubDept.findMany({
    where: { doctorId: Number(doctorId), subDept: { departmentId: Number(departmentId) } },
    include: { subDept: { select: { id: true, code: true, name: true } } },
    orderBy: { id: 'asc' },
  });
  return rows.map((r) => ({
    subDeptId: r.subDeptId,
    subDeptName: r.subDept?.name || '',
    subDeptCode: r.subDept?.code || '',
    paymentType: r.paymentType,
    normalFees: r.normalFees,
    panelPercent: r.panelPercent,
  }));
}

function calcFeeSplit(amount, paymentType, normalFees) {
  const fee = paymentType === 'percent' ? (amount * (Number(normalFees) || 0)) / 100 : (Number(normalFees) || 0);
  return { doctorFee: fee, hospitalShare: amount - fee };
}

async function addDischargeBillItem(admissionId, { billHeadId, doctorId, subDeptId, amount }) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  const amt = Number(amount) || 0;

  const billHead = billHeadId ? await prisma.clinicBillHead.findUnique({ where: { id: Number(billHeadId) } }) : null;

  // Same rule as the Provisional Bill (owner, 2026-10-26): a Head already on
  // this bill can't be added again — edit that row's Amount instead. Heads
  // split by doctor (Const Fee / Lab / Ultrasound / X-Ray) count as the same
  // only with the same Doctor + Sub-Department.
  if (billHead) {
    const dup = await prisma.clinicDischargeBillItem.findFirst({
      where: {
        admissionId: Number(admissionId),
        billHeadId: billHead.id,
        ...(billHead.refDepartmentId
          ? { doctorId: doctorId ? Number(doctorId) : null, subDeptId: subDeptId ? Number(subDeptId) : null }
          : {}),
      },
      select: { id: true },
    });
    if (dup) {
      throw Object.assign(new Error(
        `${billHead.description}${billHead.refDepartmentId ? ' (with this Doctor / Sub-Department)' : ''} is already on the bill — it cannot be added again; edit that row's Amount`
      ), { status: 400 });
    }
  }

  let doctorFee = null;
  let hospitalShare = null;
  let rowAmount = amt;
  if (billHead?.refDepartmentId) {
    if (!doctorId || !subDeptId) {
      throw Object.assign(new Error(`Select both the Doctor and the Sub-Department for ${billHead.description || 'this head'}`), { status: 400 });
    }
    const link = await prisma.clinicDoctorSubDept.findFirst({
      where: { doctorId: Number(doctorId), subDeptId: Number(subDeptId) },
    });
    if (!link) throw Object.assign(new Error('No fee is set for this doctor in this Sub-Department'), { status: 400 });
    // A panel file's Distribution shares by the Panel % when set (migration 108).
    const split = feeSplitFor(amt, link, { panel: admission.patientCategory === 'panel' });
    doctorFee = split.doctorFee;
    hospitalShare = split.hospitalShare;
    // The row itself only carries the doctor's cut from here on — every
    // split row's Hospital Share instead gets pulled together into one
    // combined "Hospital Share" line (computed live in getDischargeBillDetail
    // from every row's stored hospitalShare), not duplicated per-row.
    rowAmount = doctorFee;
  }

  return prisma.clinicDischargeBillItem.create({
    data: {
      admissionId: Number(admissionId),
      billHeadId: billHeadId ? Number(billHeadId) : null,
      doctorId: doctorId ? Number(doctorId) : null,
      subDeptId: subDeptId ? Number(subDeptId) : null,
      doctorFee,
      hospitalShare,
      qty: 1,
      rate: rowAmount,
      amount: rowAmount,
      source: 'manual',
    },
  });
}

// Inline amount edit (screen + Ward-History-rate use the same pattern) —
// works on any row regardless of source (manual or snapshot-imported). For a
// split row Amount IS the doctor's fee (Hospital Share lives separately, see
// above) so an edit just keeps doctorFee in sync — Hospital Share stays
// frozen at whatever it was originally split as, since the row no longer
// stores a "total" to re-derive it from.
async function updateDischargeBillItem(itemId, { amount }) {
  const item = await prisma.clinicDischargeBillItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt < 0) throw Object.assign(new Error('Amount must be a valid number'), { status: 400 });
  const qty = Number(item.qty) || 1;
  const data = { amount: amt, rate: qty ? amt / qty : amt };

  if (item.hospitalShare != null) {
    data.doctorFee = amt;
  }
  // From now on the slip no longer overwrites this amount.
  if (item.source === 'slip' || item.source === 'surgery-expense') data.amountEdited = true;

  return prisma.clinicDischargeBillItem.update({ where: { id: Number(itemId) }, data });
}

async function deleteDischargeBillItem(itemId) {
  const item = await prisma.clinicDischargeBillItem.findUnique({ where: { id: Number(itemId) }, select: { source: true } });
  // A slip row would come straight back from the slip — keep it hidden
  // with no amount instead (see syncDischargeSlipRows).
  if (item?.source === 'slip' || item?.source === 'surgery-expense') {
    return prisma.clinicDischargeBillItem.update({ where: { id: Number(itemId) }, data: { excluded: true, amount: 0, rate: 0 } });
  }
  return prisma.clinicDischargeBillItem.delete({ where: { id: Number(itemId) } });
}

// Closing Date (owner, 2026-10-24): staff pick Current Date or any custom
// date, past or future. It lands on the ->closed status log's changedAt,
// which is what "Closing Date" means everywhere (see getAdmissionDistribution).
// A custom day keeps the current time of day so same-day ordering still holds.
function resolveClosingDate(closingDate) {
  if (!closingDate) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(closingDate));
  if (!m) throw Object.assign(new Error('Closing Date is not valid'), { status: 400 });
  const d = new Date();
  d.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) throw Object.assign(new Error('Closing Date is not valid'), { status: 400 });
  return d;
}

async function finalizeDischarge(admissionId, { discountAmount, otherIncome, cashPending, changedBy, closingDate }) {
  const closedAt = resolveClosingDate(closingDate);
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  // This page never discharges anymore (Discharge Certificate does) — it
  // only finalizes/closes a file that's already in 'discharge' status.
  if (admission.status !== 'discharge') {
    throw Object.assign(new Error('Only a discharged patient\'s file can be closed here'), { status: 400 });
  }

  // File can only be closed once Balance Amount is fully cleared (Refund
  // owed to the patient, i.e. balance already at 0, doesn't block this —
  // only a positive outstanding balance does). Recomputed fresh here against
  // the discount actually being submitted, not the stale admission.dischargeDiscount
  // (which only gets set by this same call, further down).
  //
  // Panel files clear it with "Goes to Other Income" (owner's decision
  // 2026-10-19): the remaining balance is written off as Other Income
  // (stored on the admission, shown as minus) so Balance reaches 0. Nothing
  // is posted to Accounts for it. Cash files never get that option.
  const isPanel = admission.patientCategory === 'panel';
  if (otherIncome && !isPanel) {
    throw Object.assign(new Error('Other Income is for Panel files only'), { status: 400 });
  }
  if (cashPending && isPanel) {
    throw Object.assign(new Error('Cash Pending is for cash files — a panel file uses "Goes to Other Income"'), { status: 400 });
  }
  const detail = await getDischargeBillDetail(admissionId);
  // Bill Amount is rounded on screen (DischargeRefund) — the check uses the
  // same rounded figure, else a .40 fraction blocks a Balance shown as 0.
  const netAmount = Math.max(0, Math.round(detail.billAmount) - (Number(discountAmount) || 0));
  const outstanding = Math.max(0, netAmount - detail.amountReceived);
  const otherIncomeAmount = isPanel && otherIncome ? outstanding : 0;
  // Cash file (owner, 2026-11-17): the balance stays to be received later on
  // Cash Pending Transaction. Kept as the total pending incl. any receipts
  // already taken against it (a re-closed file), so pending − those = what's left.
  // Owner, 2026-11-18: the amount owed is the Provisional Bill's Balance, and
  // the file closes into Cash Pending with it (this Final Bill's own balance
  // doesn't block it).
  const cashPendingNow = !isPanel && cashPending ? await provisionalBalanceOf(admissionId) : 0;
  if (!isPanel && cashPending && !(cashPendingNow > 0)) {
    throw Object.assign(new Error('The Provisional Bill has no balance — nothing goes to Cash Pending. Untick "Goes to Cash Pending".'), { status: 400 });
  }
  const cashPendingTotal = cashPendingNow;
  const balance = cashPendingNow > 0 ? 0 : outstanding - otherIncomeAmount;
  if (balance > 0) {
    throw Object.assign(
      new Error(isPanel
        ? `The file cannot be closed — Balance Rs. ${balance.toFixed(2)} is still due. For a Panel file tick "Goes to Other Income"`
        : `The file cannot be closed — Balance Amount Rs. ${balance.toFixed(2)} is still due`),
      { status: 400 }
    );
  }

  await prisma.clinicAdmission.update({
    where: { id: Number(admissionId) },
    data: {
      dischargeDiscount: discountAmount != null ? Number(discountAmount) : null,
      dischargeOtherIncome: otherIncomeAmount || null,
      ...(cashPendingNow > 0
        ? { dischargeCashPending: cashPendingTotal, dischargeCashPendingBy: changedBy || null, cashPendingMarked: true }
        : !isPanel ? { dischargeCashPending: null, dischargeCashPendingBy: null, cashPendingMarked: false } : {}),
    },
  });

  // No user-facing Reason field on this screen (it's a structural transition)
  // — updateAdmissionStatus still requires one for its log, so supply the one
  // true reason this ever happens, per category.
  const reason = otherIncomeAmount
    ? `Panel — balance Rs. ${otherIncomeAmount.toFixed(2)} goes to Other Income`
    : cashPendingNow > 0 ? `Cash — balance Rs. ${cashPendingNow.toFixed(2)} goes to Cash Pending (to receive later)`
    : isPanel ? 'Panel — balance cleared — file closed' : 'Balance cleared — file closed';
  return updateAdmissionStatus(admissionId, { status: 'closed', reason, changedBy, changedAt: closedAt });
}

// ─── Clinic > Transactions > Pending Files ───────────────────────────────────
// Day Care files (owner, 2026-11-04): a DAY CARE UNIT file worth Rs. 300 closes
// by itself 12 hours after admission, through the steps staff would take —
// Room Charges line on the Provisional Bill, Discharge Certificate, then
// Discharge and Refund. A file that doesn't fit that stays open and is listed
// with the reason, for staff to close by hand. The ward name is exact, as it
// is spelled on the server.
const DAY_CARE_WARD = 'DAY CARE UNIT';
const DAY_CARE_ROOM_HEAD = 'Room Charges';
const DAY_CARE_FILE_AMOUNT = 300;
const DAY_CARE_HOURS = 12;
const DAY_CARE_CLOSED_BY = 'Auto Close (Day Care)';

function dayCareHoldReason(admission, { balanceInfo, pendingSlips, pendingDiagnosticSlips }, reopened) {
  const bill = Math.round(balanceInfo.billAmount);
  const slips = pendingSlips.length + pendingDiagnosticSlips.length;
  if (admission.patientCategory === 'panel') return 'It is a panel file';
  // Staff opened it again on purpose — closing it once more would undo that.
  if (reopened) return 'File reopened';
  if (balanceInfo.amountReceived !== DAY_CARE_FILE_AMOUNT) return `Received is Rs. ${balanceInfo.amountReceived}, not Rs. ${DAY_CARE_FILE_AMOUNT}`;
  if (slips) return `${slips} slip(s) still to be added to the Provisional Bill`;
  if (balanceInfo.discount > 0) return 'A discount is applied';
  if (bill !== 0 && bill !== DAY_CARE_FILE_AMOUNT) return `Bill is Rs. ${bill}, not Rs. ${DAY_CARE_FILE_AMOUNT}`;
  return null;
}

// Every open file in the ward, each with what decides its auto close.
async function getDayCareFiles() {
  const [ward, roomHead] = await Promise.all([
    prisma.clinicRoomCategory.findUnique({ where: { name: DAY_CARE_WARD } }),
    prisma.clinicBillHead.findFirst({ where: { description: DAY_CARE_ROOM_HEAD } }),
  ]);
  if (!ward) return { ward, roomHead, files: [] };

  const admissions = await prisma.clinicAdmission.findMany({
    where: { roomCategoryId: ward.id, status: { in: ['active', 'discharge'] } },
    orderBy: { createdAt: 'asc' },
  });
  const reopenLogs = await prisma.clinicAdmissionStatusLog.findMany({
    where: { admissionId: { in: admissions.map((a) => a.id) }, toStatus: 'active' },
    select: { admissionId: true },
  });
  const reopened = new Set(reopenLogs.map((l) => l.admissionId));

  const files = [];
  for (const admission of admissions) {
    const detail = await getProvisionalBillDetail(admission.id);
    const billAmount = Math.round(detail.balanceInfo.billAmount);
    let hold = dayCareHoldReason(admission, detail, reopened.has(admission.id));
    if (!hold && !billAmount && !roomHead) hold = `"${DAY_CARE_ROOM_HEAD}" Bill Head not found`;
    // A discharged file may already carry its own Discharge and Refund rows.
    if (!hold && admission.status === 'discharge') {
      const finalBill = Math.round((await getDischargeBillDetail(admission.id)).billAmount);
      if (finalBill && finalBill !== DAY_CARE_FILE_AMOUNT) hold = `Discharge Bill is Rs. ${finalBill}, not Rs. ${DAY_CARE_FILE_AMOUNT}`;
    }
    const closesAt = new Date(admission.createdAt.getTime() + DAY_CARE_HOURS * 3600000);
    files.push({
      admission, billAmount, closesAt, hold,
      received: detail.balanceInfo.amountReceived,
      due: !hold && closesAt.getTime() <= Date.now(),
    });
  }
  return { ward, roomHead, files };
}

async function getPendingFiles() {
  const [{ files }, closed] = await Promise.all([
    getDayCareFiles(),
    prisma.clinicAdmissionStatusLog.findMany({ where: { toStatus: 'closed', changedBy: DAY_CARE_CLOSED_BY }, orderBy: { id: 'desc' } }),
  ]);
  return {
    pending: files.map(({ admission: a, ...file }) => ({
      ...file,
      id: a.id,
      admissionNo: a.admissionNo,
      patientName: fullPatientName(a.patientTitle, a.patientName),
      status: a.status,
      admittedAt: a.createdAt,
    })),
    closed: closed.map((l) => ({ id: l.id, admissionNo: l.admissionNo, patientName: l.patientName, closedAt: l.changedAt })),
  };
}

async function closeDayCareFile({ admission, billAmount, closesAt }, ward, roomHead) {
  const id = admission.id;
  if (!billAmount) {
    // Without this line the bill is 0 and the Rs. 300 shows as a Refund owed.
    // No Slip # — nothing was issued, and the job must not use up the numbers
    // reception is working through (see getNextSerialNo).
    await prisma.clinicProvisionalBillItem.create({
      data: {
        admissionId: id, roomCategoryId: ward.id, billHeadId: roomHead.id,
        qty: 1, rate: DAY_CARE_FILE_AMOUNT, amount: DAY_CARE_FILE_AMOUNT, remarks: DAY_CARE_CLOSED_BY,
      },
    });
  }
  if (admission.status === 'active') {
    await saveDischargeCertificate(id, {
      reasonOfDischarge: 'treated', dischargeDate: closesAt, changedAt: closesAt, createdByName: DAY_CARE_CLOSED_BY,
    });
  }
  // finalizeDischarge only stops on a Balance, so a Refund owed has to stop here.
  const bill = await getDischargeBillDetail(id);
  if (Math.round(bill.billAmount) !== DAY_CARE_FILE_AMOUNT || bill.amountReceived !== DAY_CARE_FILE_AMOUNT) {
    throw new Error(`Discharge Bill Rs. ${bill.billAmount}, Received Rs. ${bill.amountReceived}`);
  }
  // The day the 12 hours ended, in PKT — an old file lands on its own day in
  // Distribution, not on the day this job happened to reach it.
  const closingDate = new Date(closesAt.getTime() + 5 * 3600000).toISOString().slice(0, 10);
  await finalizeDischarge(id, { discountAmount: 0, changedBy: DAY_CARE_CLOSED_BY, closingDate });
}

async function autoCloseDayCareFiles() {
  const { ward, roomHead, files } = await getDayCareFiles();
  let closed = 0;
  for (const file of files.filter((f) => f.due)) {
    try {
      await closeDayCareFile(file, ward, roomHead);
      closed += 1;
    } catch (err) {
      console.error(`❌ Day Care Auto-Close failed for ${file.admission.admissionNo}:`, err.message);
    }
  }
  return { closed };
}

// ─── Panels > Transaction > Distribution OPD ─────────────────────────────────
// The OPD Bill's Discharge and Refund (owner, 2026-10-27), same screen and
// rules as Distribution: a closed OPD Bill's heads and pharmacy are copied
// in once (like importProvisionalDataIntoDischargeBill), its Lab / Radiology
// / Ultrasound / Blood Bank slips are one row per test kept in step with
// the slips (like syncDischargeSlipRows), rows can be added / edited /
// deleted, and Close File (Discount, Goes to Other Income) ends it.

async function assertOpdDistOpen(billId) {
  const bill = await prisma.clinicPanelOpdBill.findUnique({ where: { id: Number(billId) } });
  if (!bill) throw Object.assign(new Error('OPD Bill not found'), { status: 404 });
  if (!bill.closedAt) throw Object.assign(new Error('Close the OPD Bill first — Distribution OPD opens after that'), { status: 400 });
  if (bill.distClosedAt) throw Object.assign(new Error('This OPD file is closed'), { status: 400 });
  return bill;
}

// Closed OPD Bills whose file isn't closed yet.
async function searchPanelOpdDistributions(q) {
  const term = String(q || '').trim();
  const rows = await prisma.clinicPanelOpdBill.findMany({
    where: {
      closedAt: { not: null },
      distClosedAt: null,
      ...(term ? { OR: [{ serialNo: { contains: term, mode: 'insensitive' } }, { patientName: { contains: term, mode: 'insensitive' } }] } : {}),
    },
    orderBy: { id: 'desc' },
    take: 100,
  });
  return rows.map((b) => ({ id: b.id, admissionNo: b.serialNo, patientName: b.patientName, createdAt: b.startAt }));
}

async function syncOpdDistSlipRows(bill) {
  const [visits, provItems, existing] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: opdBillMemberWhere(bill),
      include: { doctors: { orderBy: { id: 'asc' }, include: { subDept: { select: { name: true } } } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.clinicPanelOpdBillItem.findMany({ where: { opdBillId: bill.id, sourceOpdVisitId: { not: null } }, select: { sourceOpdVisitId: true, amount: true } }),
    prisma.clinicPanelOpdDistItem.findMany({ where: { opdBillId: bill.id, source: 'slip' } }),
  ]);
  const provAmount = new Map(provItems.map((i) => [i.sourceOpdVisitId, Number(i.amount) || 0]));
  const live = [];
  visits.filter((v) => isDischargeSlipDept(v.department)).forEach((v) => {
    const tests = v.doctors || [];
    const testsSum = tests.reduce((s, d) => s + (Number(d.amount) || 0), 0);
    const prov = provAmount.get(v.id);
    if (tests.length && (prov == null || Math.abs(prov - testsSum) < 0.01)) {
      tests.forEach((d) => {
        const qty = Number(d.quantity) || 1;
        const amount = Number(d.amount) || 0;
        live.push({ key: `${v.id}:${d.id}`, visitId: v.id, description: d.subDept?.name || v.department, qty, rate: amount / qty, amount });
      });
    } else {
      const amount = prov != null ? prov : Number(v.totalAmount) || 0;
      live.push({ key: `${v.id}:0`, visitId: v.id, description: `${v.department} slip`, qty: 1, rate: amount, amount });
    }
  });
  const liveKeys = new Set(live.map((l) => l.key));
  const byKey = new Map(existing.map((e) => [e.sourceLineKey, e]));
  const ops = [];
  const drop = existing.filter((e) => !liveKeys.has(e.sourceLineKey)).map((e) => e.id);
  if (drop.length) ops.push(prisma.clinicPanelOpdDistItem.deleteMany({ where: { id: { in: drop } } }));
  const toCreate = [];
  for (const l of live) {
    const row = byKey.get(l.key);
    if (!row) {
      toCreate.push({ opdBillId: bill.id, description: l.description, qty: l.qty, rate: l.rate, amount: l.amount, source: 'slip', sourceOpdVisitId: l.visitId, sourceLineKey: l.key });
    } else if (row.excluded || row.amountEdited) {
      if (row.description !== l.description) ops.push(prisma.clinicPanelOpdDistItem.update({ where: { id: row.id }, data: { description: l.description } }));
    } else if (row.amount !== l.amount || row.qty !== l.qty || row.description !== l.description) {
      ops.push(prisma.clinicPanelOpdDistItem.update({ where: { id: row.id }, data: { description: l.description, qty: l.qty, rate: l.rate, amount: l.amount } }));
    }
  }
  if (toCreate.length) ops.push(prisma.clinicPanelOpdDistItem.createMany({ data: toCreate, skipDuplicates: true }));
  if (ops.length) await prisma.$transaction(ops);
}

async function importOpdBillIntoDistribution(bill) {
  const detail = await getPanelOpdBillDetail(bill.id);
  const pharmacyPayeeFor = await resolvePharmacyPayees();
  const rows = [];
  detail.billItems.forEach((item) => {
    if (isDischargeSlipDept(item.sourceDepartment)) return;
    rows.push({
      opdBillId: bill.id, billHeadId: item.billHeadId || null,
      description: item.billHead?.description || item.billHead?.headCode || null,
      qty: Number(item.qty) || 1, rate: Number(item.rate) || 0, amount: Number(item.amount) || 0, source: 'provisional',
    });
  });
  const hospitalTotal = detail.pharmacyRows.filter((r) => r.source === 'hospital').reduce((s, r) => s + Number(r.amount || 0), 0);
  if (hospitalTotal > 0) {
    rows.push({ opdBillId: bill.id, doctorId: pharmacyPayeeFor(HOSPITAL_PHARMACY_STORE_NAME), description: HOSPITAL_PHARMACY_STORE_NAME, qty: 1, rate: hospitalTotal, amount: hospitalTotal, source: 'pharmacy' });
  }
  const outsideByStore = {};
  detail.pharmacyRows.filter((r) => r.source === 'outside').forEach((r) => {
    const label = r.storeName || 'Outside Store';
    outsideByStore[label] = (outsideByStore[label] || 0) + Number(r.amount || 0);
  });
  Object.entries(outsideByStore).forEach(([storeName, total]) => {
    if (total > 0) rows.push({ opdBillId: bill.id, doctorId: pharmacyPayeeFor(storeName), description: storeName, qty: 1, rate: total, amount: total, source: 'pharmacy' });
  });
  await prisma.$transaction([
    ...(rows.length ? [prisma.clinicPanelOpdDistItem.createMany({ data: rows })] : []),
    prisma.clinicPanelOpdBill.update({ where: { id: bill.id }, data: { distImported: true } }),
  ]);
}

// Same response shape as getDischargeBillDetail (the page renders both),
// `admission` standing in for the OPD Bill, isOpd set.
async function getPanelOpdDistDetail(billId) {
  let bill = await prisma.clinicPanelOpdBill.findUnique({ where: { id: Number(billId) } });
  if (!bill) throw Object.assign(new Error('OPD Bill not found'), { status: 404 });
  if (!bill.closedAt) throw Object.assign(new Error('Close the OPD Bill first — Distribution OPD opens after that'), { status: 400 });
  if (!bill.distImported) {
    await importOpdBillIntoDistribution(bill);
    bill = await prisma.clinicPanelOpdBill.findUnique({ where: { id: bill.id } });
  }
  if (!bill.distClosedAt) await syncOpdDistSlipRows(bill);

  const [items, opdDetail, company, employee] = await Promise.all([
    prisma.clinicPanelOpdDistItem.findMany({ where: { opdBillId: bill.id, excluded: false }, orderBy: { id: 'asc' } }),
    getPanelOpdBillDetail(bill.id),
    bill.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: bill.panelCompanyId } }) : null,
    bill.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: bill.panelEmployeeId } }) : null,
  ]);
  const billHeadIds = [...new Set(items.map((i) => i.billHeadId).filter(Boolean))];
  const doctorIds = [...new Set(items.map((i) => i.doctorId).filter(Boolean))];
  const subDeptIds = [...new Set(items.map((i) => i.subDeptId).filter(Boolean))];
  const slipVisitIds = items.filter((i) => i.source === 'slip' && i.sourceOpdVisitId).map((i) => i.sourceOpdVisitId);
  const [headRows, doctorRows, subDeptRows, slipVisits] = await Promise.all([
    billHeadIds.length ? prisma.clinicBillHead.findMany({ where: { id: { in: billHeadIds } }, include: { refDepartment: { select: { id: true, name: true } } } }) : [],
    doctorIds.length ? prisma.clinicDoctor.findMany({ where: { id: { in: doctorIds } } }) : [],
    subDeptIds.length ? prisma.clinicSubDepartment.findMany({ where: { id: { in: subDeptIds } } }) : [],
    slipVisitIds.length ? prisma.clinicOpdVisit.findMany({ where: { id: { in: slipVisitIds } }, select: { id: true, department: true, serialNo: true, createdAt: true } }) : [],
  ]);
  const headById = new Map(headRows.map((h) => [h.id, h]));
  const doctorById = new Map(doctorRows.map((d) => [d.id, d]));
  const subDeptById = new Map(subDeptRows.map((s) => [s.id, s]));
  const slipById = new Map(slipVisits.map((v) => [v.id, v]));
  const resolved = items.map((item) => {
    const v = item.source === 'slip' ? slipById.get(item.sourceOpdVisitId) : null;
    return {
      ...item,
      billHead: item.billHeadId ? headById.get(item.billHeadId) || null : null,
      doctor: item.doctorId ? doctorById.get(item.doctorId) || null : null,
      subDept: item.subDeptId ? subDeptById.get(item.subDeptId) || null : null,
      ...(item.source === 'slip' ? { slip: v ? { department: v.department, serialNo: v.serialNo, date: v.createdAt } : null } : {}),
    };
  });
  const hospitalShareTotal = resolved.reduce((s, i) => s + (Number(i.hospitalShare) || 0), 0);
  const billItems = hospitalShareTotal > 0 ? [...resolved, {
    id: 'hospital-share', billHeadId: null, doctorId: null, subDeptId: null, billHead: null, doctor: null, subDept: null,
    description: 'Hospital Share', qty: 1, rate: hospitalShareTotal, amount: hospitalShareTotal, source: 'hospital-share', readOnly: true,
  }] : resolved;

  const { paymentHistory, amountReceived } = opdDetail.patientInfo;
  const billAmount = billItems.reduce((s, i) => s + Number(i.amount || 0), 0);
  const discountAmount = Number(bill.distDiscount) || 0;
  const netAmount = Math.max(0, billAmount - discountAmount);
  const otherIncomeAmount = Number(bill.distOtherIncome) || 0;

  return {
    isOpd: true,
    admission: { ...opdDetail.admission, status: bill.distClosedAt ? 'closed' : 'discharge' },
    roomCategory: { name: 'OPD' },
    bed: null,
    company,
    employee,
    billItems,
    dischargeDate: bill.closedAt,
    billLog: {
      closedOn: bill.distClosedAt,
      createdBy: bill.distClosedBy,
      createdAt: bill.distClosedAt,
      updatedBy: bill.distClosedBy,
      updatedAt: bill.distClosedAt,
    },
    paymentHistory,
    amountReceived,
    billAmount,
    discountAmount,
    otherIncomeAmount,
    balance: Math.max(0, netAmount - amountReceived - otherIncomeAmount),
    refund: Math.max(0, amountReceived - netAmount),
  };
}

async function addPanelOpdDistItem(billId, { billHeadId, doctorId, subDeptId, amount }) {
  await assertOpdDistOpen(billId);
  const amt = Number(amount) || 0;
  const billHead = billHeadId ? await prisma.clinicBillHead.findUnique({ where: { id: Number(billHeadId) } }) : null;
  if (billHead) {
    const dup = await prisma.clinicPanelOpdDistItem.findFirst({
      where: {
        opdBillId: Number(billId), billHeadId: billHead.id, excluded: false,
        ...(billHead.refDepartmentId ? { doctorId: doctorId ? Number(doctorId) : null, subDeptId: subDeptId ? Number(subDeptId) : null } : {}),
      },
      select: { id: true },
    });
    if (dup) throw Object.assign(new Error(`${billHead.description} is already on the bill — it cannot be added again; edit that row's Amount`), { status: 400 });
  }
  let doctorFee = null;
  let hospitalShare = null;
  let rowAmount = amt;
  if (billHead?.refDepartmentId) {
    if (!doctorId || !subDeptId) throw Object.assign(new Error(`Select both the Doctor and the Sub-Department for ${billHead.description || 'this head'}`), { status: 400 });
    const link = await prisma.clinicDoctorSubDept.findFirst({ where: { doctorId: Number(doctorId), subDeptId: Number(subDeptId) } });
    if (!link) throw Object.assign(new Error('No fee is set for this doctor in this Sub-Department'), { status: 400 });
    // Distribution OPD is panel money — Panel % when set (migration 108).
    ({ doctorFee, hospitalShare } = feeSplitFor(amt, link, { panel: true }));
    rowAmount = doctorFee;
  }
  return prisma.clinicPanelOpdDistItem.create({
    data: {
      opdBillId: Number(billId), billHeadId: billHead?.id || null, doctorId: doctorId ? Number(doctorId) : null, subDeptId: subDeptId ? Number(subDeptId) : null,
      doctorFee, hospitalShare, qty: 1, rate: rowAmount, amount: rowAmount, source: 'manual',
    },
  });
}

async function updatePanelOpdDistItem(itemId, { amount }) {
  const item = await prisma.clinicPanelOpdDistItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await assertOpdDistOpen(item.opdBillId);
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt < 0) throw Object.assign(new Error('Amount must be a valid number'), { status: 400 });
  const qty = Number(item.qty) || 1;
  return prisma.clinicPanelOpdDistItem.update({
    where: { id: item.id },
    data: {
      amount: amt, rate: qty ? amt / qty : amt,
      ...(item.hospitalShare != null ? { doctorFee: amt } : {}),
      ...(item.source === 'slip' ? { amountEdited: true } : {}),
    },
  });
}

async function deletePanelOpdDistItem(itemId) {
  const item = await prisma.clinicPanelOpdDistItem.findUnique({ where: { id: Number(itemId) } });
  if (!item) throw Object.assign(new Error('Row not found'), { status: 404 });
  await assertOpdDistOpen(item.opdBillId);
  // A slip row would come straight back from its slip — kept hidden instead.
  if (item.source === 'slip') return prisma.clinicPanelOpdDistItem.update({ where: { id: item.id }, data: { excluded: true, amount: 0, rate: 0 } });
  return prisma.clinicPanelOpdDistItem.delete({ where: { id: item.id } });
}

async function finalizePanelOpdDist(billId, { discountAmount, otherIncome, changedBy, closingDate }) {
  await assertOpdDistOpen(billId);
  const closedAt = resolveClosingDate(closingDate) || new Date();
  const detail = await getPanelOpdDistDetail(billId);
  const netAmount = Math.max(0, Math.round(detail.billAmount) - (Number(discountAmount) || 0));
  const outstanding = Math.max(0, netAmount - detail.amountReceived);
  const otherIncomeAmount = otherIncome ? outstanding : 0;
  const balance = outstanding - otherIncomeAmount;
  if (balance > 0) {
    throw Object.assign(new Error(`The file cannot be closed — Balance Rs. ${balance.toFixed(2)} is still due. Tick "Goes to Other Income"`), { status: 400 });
  }
  const updated = await prisma.clinicPanelOpdBill.update({
    where: { id: Number(billId) },
    data: {
      distDiscount: discountAmount != null ? Number(discountAmount) : null,
      distOtherIncome: otherIncomeAmount || null,
      distClosedAt: closedAt,
      distClosedBy: changedBy ? String(changedBy).trim() || null : null,
    },
  });
  await logPanelOpdStatus({
    stage: 'distribution', opdBillId: updated.id, opdVisitId: updated.opdVisitId, serialNo: updated.serialNo,
    patientName: updated.patientName || '', fromStatus: 'open', toStatus: 'closed', changedBy: updated.distClosedBy,
  });
  return updated;
}

// ─── Patient Visits ───────────────────────────────────────────────────────────

// dates already in the file are shown to the user for confirmation before
// import (see getPatientVisitDateCounts); replaceDates carries the dates the
// user chose to wipe and re-import, deleted in the same transaction as the
// insert so a crash mid-import never leaves a date with no data at all.
async function bulkCreatePatientVisits(rows, replaceDates, mergeDates) {
  const data = rows.map((r) => ({
    serialNo:       r.serialNo       ? Number(r.serialNo)           : null,
    admitNo:        r.admitNo        ? Number(r.admitNo)            : null,
    visitDate:      new Date(r.visitDate),
    visitTime:      r.visitTime      || null,
    patientName:    String(r.patientName).trim(),
    department:     r.department     ? String(r.department).trim()     : null,
    subDepartment:  r.subDepartment  ? String(r.subDepartment).trim()  : null,
    doctor:         r.doctor         ? String(r.doctor).trim()         : null,
    paymentType:    r.paymentType    ? String(r.paymentType).trim()    : null,
    received:       Number(r.received)  || 0,
    balance:        Number(r.balance)   || 0,
    discount:       Number(r.discount)  || 0,
  }));

  const dates = Array.isArray(replaceDates) ? replaceDates.filter(Boolean) : [];
  const mDates = Array.isArray(mergeDates) ? mergeDates.filter(Boolean) : [];
  // Each date as a full-day range, not an exact-timestamp `in` — a live OPD
  // visit's visitDate isn't always stored at midnight, and an exact match
  // misses it (same approach as getPatientVisitDateCounts).
  const dayRanges = (list) => list.map((d) => {
    const iso = String(d).slice(0, 10);
    return { visitDate: { gte: new Date(`${iso}T00:00:00.000Z`), lte: new Date(`${iso}T23:59:59.999Z`) } };
  });
  // Serials already used in ClinicAdmissionPayment or ClinicOpdVisit must
  // never be re-used in PatientVisit — skip them in every import mode.
  const allFileSerials = [...new Set(data.map((r) => r.serialNo).filter(Boolean))];
  const usedInOtherTables = new Set();
  if (allFileSerials.length) {
    const [capRows, opdRows] = await Promise.all([
      prisma.clinicAdmissionPayment.findMany({ where: { serialNo: { in: allFileSerials.map(String) } }, select: { serialNo: true } }),
      prisma.clinicOpdVisit.findMany({ where: { serialNo: { in: allFileSerials.map(String) } }, select: { serialNo: true } }),
    ]);
    capRows.forEach((r) => usedInOtherTables.add(Number(r.serialNo)));
    opdRows.forEach((r) => usedInOtherTables.add(Number(r.serialNo)));
  }
  const skipConflicts = (rows) => rows.filter((r) => !r.serialNo || !usedInOtherTables.has(Number(r.serialNo)));

  let deletedCount = 0;
  let result;
  if (dates.length) {
    // Replace = only the slips in THIS file swap out their old lines. A
    // business-day export runs past midnight (8 Sep 08:00 → 9 Sep 07:59), so
    // wiping whole dates would also delete the next day's other slips.
    const fileSerials = [...new Set(data.map((r) => r.serialNo).filter(Boolean))];
    const safeData = skipConflicts(data);
    const [delRes, insRes] = await prisma.$transaction([
      prisma.patientVisit.deleteMany({ where: { OR: dayRanges(dates), serialNo: { in: fileSerials } } }),
      prisma.patientVisit.createMany({ data: safeData }),
    ]);
    deletedCount = delRes.count;
    result = insRes;
  } else if (mDates.length) {
    // Merge: existing serial numbers skip karo
    const existing = await prisma.patientVisit.findMany({
      where: { OR: dayRanges(mDates) },
      select: { serialNo: true },
    });
    const existingSerials = new Set(existing.map(e => Number(e.serialNo)).filter(Boolean));
    const newRows = skipConflicts(data.filter(r => !r.serialNo || !existingSerials.has(Number(r.serialNo))));
    result = await prisma.patientVisit.createMany({ data: newRows });
  } else {
    result = await prisma.patientVisit.createMany({ data: skipConflicts(data) });
  }

  // Auto-create new doctors in ClinicDoctor from imported doctor names
  const uniqueDoctorNames = [...new Set(
    data.map(r => r.doctor).filter(Boolean).map(n => n.trim())
  )];

  if (uniqueDoctorNames.length > 0) {
    const existing = await prisma.clinicDoctor.findMany({ select: { name: true } });
    // Punctuation and spacing dropped, same idea as departmentKey — a lowercase
    // compare alone let "DR, TAIMOOR" in beside "DR. TAIMOOR".
    const doctorKey = (n) => String(n || '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
    const existingNames = new Set(existing.map(d => doctorKey(d.name)));

    for (const name of uniqueDoctorNames) {
      if (existingNames.has(doctorKey(name))) continue;

      const initials = name.split(/\s+/).filter(Boolean)
        .map(w => w[0].toUpperCase()).join('').substring(0, 6) || 'DR';
      let code = initials;
      let i = 1;
      while (await prisma.clinicDoctor.findUnique({ where: { code } })) {
        code = `${initials}${i++}`;
      }

      await prisma.clinicDoctor.create({ data: { code, name, consultantDays: [] } });
      existingNames.add(doctorKey(name));
    }
  }

  // Auto-create new departments in ClinicDepartment from imported department
  // names. Matching through resolveDepartment, not on the raw name, so a file
  // spelling a known department differently reuses it instead of adding a
  // second row — a plain lowercase compare is what let "ULTRA SOUND , ECHO AND
  // COLOR DOPPLER" land beside "Ultra Sound, Echo & Color Doppler". Names that
  // resolve to nothing are still added, as before; a sub-department or test
  // name in the department column therefore still arrives as a department, and
  // only the owner can say which of those belong in the list.
  const uniqueDeptNames = [...new Set(
    data.map(r => r.department).filter(Boolean).map(n => n.trim())
  )];
  const importedDepartments = { created: [], reused: [] };

  for (const name of uniqueDeptNames) {
    const known = await resolveDepartment(name);
    if (known) {
      if (departmentKey(known.name) !== departmentKey(name) || known.name !== name) {
        importedDepartments.reused.push({ fileName: name, department: known.name });
      }
      continue;
    }

    const words = name.split(/\s+/).filter(Boolean);
    const initials = words.map(w => w[0].toUpperCase()).join('').substring(0, 6) || 'DEPT';
    let code = initials;
    let i = 1;
    while (await prisma.clinicDepartment.findFirst({ where: { code } })) {
      code = `${initials}${i++}`;
    }

    await prisma.clinicDepartment.create({ data: { code, name } });
    clearDepartmentCache(); // so the next spelling in this same file resolves to it
    importedDepartments.created.push(name);
  }

  // Cross-source duplicates (this same visit already exists as a new-system
  // OPD slip) only ever involve the dates actually present in this upload —
  // scope the auto-dedup pass to that range instead of the whole table.
  let autoDeduped = 0;
  const visitDates = data.map((r) => r.visitDate).filter(Boolean);
  if (visitDates.length) {
    const minDate = new Date(Math.min(...visitDates.map((d) => d.getTime())));
    const maxDate = new Date(Math.max(...visitDates.map((d) => d.getTime())));
    const dedupResult = await deleteDuplicatePatientVisits({
      fromDate: minDate.toISOString().slice(0, 10),
      toDate:   maxDate.toISOString().slice(0, 10),
    });
    autoDeduped = dedupResult.deleted;
  }

  const serialClashes = await findUploadSerialClashes(data);

  return { count: result.count, deleted: deletedCount, autoDeduped, serialClashes, importedDepartments };
}

// Patients List upload — Excel lines whose Slip # is already used in the new
// system by a DIFFERENT receipt (another patient / admission). The upload
// itself goes through (the Excel is the legacy system's record), but these
// are listed back so staff can fix the wrong number on one side. The same
// receipt on both sides (same patient, or same admission for admission
// receipts) is normal and left out — Patients List dedup / Provisional Bill
// already pair those by Slip #.
async function findUploadSerialClashes(rows) {
  const serials = [...new Set(rows.map((r) => r.serialNo).filter((n) => n != null).map(String))];
  if (!serials.length) return [];
  const [opd, adm, admPay, antenatal, pbi] = await Promise.all([
    prisma.clinicOpdVisit.findMany({ where: { serialNo: { in: serials } }, select: { serialNo: true, patientName: true } }),
    prisma.clinicAdmission.findMany({ where: { serialNo: { in: serials } }, select: { serialNo: true, admissionNo: true, patientName: true } }),
    prisma.clinicAdmissionPayment.findMany({ where: { serialNo: { in: serials } }, select: { serialNo: true, admission: { select: { admissionNo: true, patientName: true } } } }),
    prisma.clinicAntenatal.findMany({ where: { serialNo: { in: serials } }, select: { serialNo: true, patientName: true } }),
    prisma.clinicProvisionalBillItem.findMany({ where: { serialNo: { in: serials } }, select: { serialNo: true } }),
  ]);
  const used = new Map(); // serial → [{ label, patientName, admissionNo }]
  const add = (sn, rec) => { const k = String(sn); if (!used.has(k)) used.set(k, []); used.get(k).push(rec); };
  opd.forEach((r) => add(r.serialNo, { label: 'OPD slip', patientName: r.patientName }));
  adm.forEach((r) => add(r.serialNo, { label: `Admission ${r.admissionNo}`, patientName: r.patientName, admissionNo: r.admissionNo }));
  admPay.forEach((r) => add(r.serialNo, { label: `Admission ${r.admission?.admissionNo} payment`, patientName: r.admission?.patientName, admissionNo: r.admission?.admissionNo }));
  antenatal.forEach((r) => add(r.serialNo, { label: 'Antenatal', patientName: r.patientName }));
  pbi.forEach((r) => add(r.serialNo, { label: 'Provisional Bill item', patientName: null }));

  const clashes = [];
  const seen = new Set();
  for (const r of rows) {
    const recs = r.serialNo != null ? used.get(String(r.serialNo)) : null;
    if (!recs) continue;
    for (const rec of recs) {
      const sameAdmission = rec.admissionNo && r.admitNo != null && String(r.admitNo) === String(rec.admissionNo);
      if (sameAdmission || sameSlipPatient(rec.patientName, r.patientName)) continue;
      const key = `${r.serialNo}|${rec.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      clashes.push({
        serialNo: String(r.serialNo),
        excelPatient: r.patientName,
        excelDepartment: r.department || '',
        existing: `${rec.label}${rec.patientName ? ` — ${rec.patientName}` : ''}`,
      });
    }
  }
  return clashes;
}

async function getPatientVisitDateCounts(dates) {
  const counts = await Promise.all(
    dates.map(async (d) => {
      // Exact-timestamp match against a DATE column can miss the stored row
      // over a millisecond/timezone rounding difference — use a full-day
      // range instead so replaceDates always finds what's really there.
      const start = new Date(`${d}T00:00:00.000Z`);
      const end   = new Date(`${d}T23:59:59.999Z`);
      return {
        date:  d,
        count: await prisma.patientVisit.count({ where: { visitDate: { gte: start, lte: end } } }),
      };
    })
  );
  return counts.reduce((acc, { date, count }) => { acc[date] = count; return acc; }, {});
}

// Patient List Report can show the same patient twice: once imported from a
// legacy Excel sheet (PatientVisit, _source: 'old') and once from a slip
// created in the new system (ClinicOpdVisit, _source: 'opd') for that same
// visit, or twice from an Excel sheet uploaded more than once. Matched by
// serialNo + department + subDepartment + patientName (case-insensitive) —
// serialNo is required on both sides since that's the only field guaranteed
// unique per real visit across both sources.
async function findDuplicatePatientVisits({ fromDate, toDate }) {
  const visits = await getPatientVisits({ fromDate, toDate });
  const norm = (s) => String(s || '').trim().toLowerCase();

  const groups = new Map();
  for (const v of visits) {
    if (v._source !== 'old' && v._source !== 'opd') continue;
    if (v.serialNo == null || v.serialNo === '') continue;
    // Patient name deliberately NOT part of the key — a Serial Number is
    // allotted to exactly one visit, so Serial + Department + Sub Department
    // already proves it's the same real transaction. Requiring the name to
    // match too was actually making this MISS real duplicates whenever the
    // same Excel sheet was re-exported with slightly different spelling/
    // spacing in the name column between the two uploads.
    const key = [Number(v.serialNo), norm(v.department), norm(v.subDepartment)].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }

  const idsToDelete = [];
  for (const rows of groups.values()) {
    if (rows.length < 2) continue;
    const oldRows = rows.filter((r) => r._source === 'old');
    const opdRows = rows.filter((r) => r._source === 'opd');

    if (oldRows.length && opdRows.length) {
      // Cross-source duplicate — the legacy row is the stale one, the OPD
      // slip is the real record going forward.
      for (const r of oldRows) idsToDelete.push(r.id);
    } else if (oldRows.length > 1) {
      // Same Excel sheet imported more than once — keep the earliest row.
      const sorted = [...oldRows].sort((a, b) => a.id - b.id);
      for (const r of sorted.slice(1)) idsToDelete.push(r.id);
    }
  }

  return { duplicatesFound: idsToDelete.length, ids: idsToDelete };
}

async function deleteDuplicatePatientVisits({ fromDate, toDate }) {
  const { duplicatesFound, ids } = await findDuplicatePatientVisits({ fromDate, toDate });
  if (!ids.length) return { duplicatesFound: 0, deleted: 0 };
  const result = await prisma.patientVisit.deleteMany({ where: { id: { in: ids } } });
  return { duplicatesFound, deleted: result.count };
}

// Legacy patient names carry the title inline ("MRS. SHAHEEN", "BABY /O MEHREEN")
// — split it out so it doesn't get double-printed against the schema's default
// patientTitle ("Mr"), and infer gender from it where the title makes it clear.
const NAME_TITLE_MAP = {
  'mr':     { title: 'Mr',     gender: 'male' },
  'mr.':    { title: 'Mr',     gender: 'male' },
  'mrs':    { title: 'Mrs',    gender: 'female' },
  'mrs.':   { title: 'Mrs',    gender: 'female' },
  'ms':     { title: 'Ms',     gender: 'female' },
  'ms.':    { title: 'Ms',     gender: 'female' },
  'master': { title: 'Master', gender: 'male' },
  'baby':   { title: 'Baby',   gender: null },
};

function splitLegacyPatientName(rawName) {
  const raw = String(rawName || '').trim();
  const m = raw.match(/^([A-Za-z.]+)\s+(.+)$/);
  if (m) {
    const mapped = NAME_TITLE_MAP[m[1].toLowerCase()];
    if (mapped) return { title: mapped.title, name: m[2].trim(), gender: mapped.gender };
  }
  return { title: 'Mr', name: raw, gender: null };
}

// Copies an admission's Excel deposit rows into ClinicAdmissionPayment, so the
// Admission Form and Receiving against Admission see them. The row the advance
// came from is left out: the advance already holds that money, and those two
// screens add advance and payments together. A row already linked is skipped.
async function linkExcelDeposits(admission, rows, rowDateTime) {
  const advance = Number(admission.advancePayment) || 0;
  let advanceRowFound = advance <= 0;
  let linked = 0;
  for (const r of rows) {
    const amount = Number(r.received) || 0;
    if (amount <= 0) continue;
    if (!advanceRowFound && Math.abs(amount - advance) < 1) {
      advanceRowFound = true;
      continue;
    }
    const serialNo = r.serialNo ? String(r.serialNo) : `LEGACY-${r.id}`;
    const taken = await prisma.clinicAdmissionPayment.findUnique({ where: { serialNo }, select: { id: true } });
    if (taken) continue;
    await prisma.clinicAdmissionPayment.create({
      data: {
        serialNo,
        admissionId: admission.id,
        amount,
        // Same modes as Receiving against Admission (Cash / Credit Card / JazzCash / Online).
        paymentType: ['cc', 'c card', 'credit card'].includes((r.paymentType || '').toLowerCase()) ? 'cc' : /^jazz/i.test(r.paymentType || '') ? 'jazzcash' : /online/i.test(r.paymentType || '') ? 'online' : 'cash',
        receivedAt:  rowDateTime(r),
      },
    });
    linked++;
  }
  return linked;
}

// Legacy exports don't have a separate "Admission list" — admission events are
// rows inside the same Patients List export where department/subDepartment
// mentions "Admission" and Admit No is filled in (the deposit row). Once those
// visits are imported (bulkCreatePatientVisits), this turns each into a real,
// active ClinicAdmission so it shows up wherever admitted patients are looked
// up (e.g. Provisional Bill's admission search) — bed/room stay unassigned,
// filled in later via Admission Adjustment. Safe to re-run: an existing
// admission isn't created again, only its unlinked deposits are added.
async function generateAdmissionsFromVisits() {
  const candidateRows = await prisma.patientVisit.findMany({
    where: {
      admitNo: { not: null },
      OR: [
        { department:    { contains: 'admission', mode: 'insensitive' } },
        { subDepartment: { contains: 'admission', mode: 'insensitive' } },
      ],
    },
    orderBy: { id: 'asc' },
  });

  if (!candidateRows.length) return { created: 0, skipped: 0 };

  // A long admission often has several "Admission Deposit" rows under the same
  // Admit No — one per top-up payment during the stay, not just the first one.
  // Keep all of them per Admit No, oldest first; the first becomes the
  // admission's own advance payment, the rest become additional payment slips
  // (same as manually "Receiving Against Admission") so the total isn't lost
  // (see linkExcelDeposits).
  const byAdmitNo = new Map();
  for (const r of candidateRows) {
    if (!byAdmitNo.has(r.admitNo)) byAdmitNo.set(r.admitNo, []);
    byAdmitNo.get(r.admitNo).push(r);
  }
  for (const rows of byAdmitNo.values()) {
    rows.sort((a, b) => {
      const ka = `${a.visitDate.toISOString().slice(0, 10)}T${a.visitTime || '00:00'}`;
      const kb = `${b.visitDate.toISOString().slice(0, 10)}T${b.visitTime || '00:00'}`;
      return ka < kb ? -1 : ka > kb ? 1 : a.id - b.id;
    });
  }

  const admitNos = [...byAdmitNo.keys()].map(String);
  const existing = await prisma.clinicAdmission.findMany({
    where: { admissionNo: { in: admitNos } },
    select: { id: true, admissionNo: true, advancePayment: true },
  });
  const existingByNo = new Map(existing.map((a) => [a.admissionNo, a]));

  const PAYMENT_TYPE_MAP = { cash: 'private', staff: 'staff', panel: 'panel', cc: 'cc' };

  const rowDateTime = (r) => {
    if (!r.visitTime) return r.visitDate;
    const dt = new Date(`${r.visitDate.toISOString().slice(0, 10)}T${r.visitTime}:00`);
    return isNaN(dt.getTime()) ? r.visitDate : dt;
  };

  let created = 0;
  let skipped = 0;
  let paymentsLinked = 0;
  for (const [admitNo, allRows] of byAdmitNo) {
    const admissionNo = String(admitNo);
    const existingAdmission = existingByNo.get(admissionNo);
    if (existingAdmission) {
      paymentsLinked += await linkExcelDeposits(existingAdmission, allRows, rowDateTime);
      skipped++;
      continue;
    }
    const [row] = allRows;

    let consultantId = null;
    if (row.doctor) {
      const doctor = await prisma.clinicDoctor.findFirst({
        where: { name: { equals: row.doctor, mode: 'insensitive' } },
      });
      if (doctor) {
        consultantId = doctor.id;
      } else {
        const initials = row.doctor.split(/\s+/).filter(Boolean)
          .map((w) => w[0].toUpperCase()).join('').substring(0, 6) || 'DR';
        let code = initials;
        let i = 1;
        while (await prisma.clinicDoctor.findUnique({ where: { code } })) {
          code = `${initials}${i++}`;
        }
        const newDoctor = await prisma.clinicDoctor.create({ data: { code, name: row.doctor, consultantDays: [] } });
        consultantId = newDoctor.id;
      }
    }

    const { title, name, gender } = splitLegacyPatientName(row.patientName);

    const createdAdmission = await prisma.clinicAdmission.create({
      data: {
        admissionNo,
        serialNo:        await numbering.takeNumber('slip'),
        patientTitle:    title,
        patientName:     name,
        ...(gender ? { gender } : {}),
        patientCategory: PAYMENT_TYPE_MAP[(row.paymentType || '').toLowerCase()] || 'private',
        consultantId,
        advancePayment:  Number(row.received) || 0,
        status:          'active',
        createdAt:       rowDateTime(row),
      },
    });

    paymentsLinked += await linkExcelDeposits(createdAdmission, allRows, rowDateTime);
    created++;
  }

  // Second pass — the same legacy export's Laboratory/Radiology/Ultrasound
  // rows for these admissions are still plain, unlinked PatientVisit rows
  // (they don't say "Admission", so the loop above never touches them) —
  // Provisional Bill's Diagnostic Bill tab only reads real, admission-linked
  // ClinicOpdVisit/ClinicOpdVisitDoctor rows, so without this they'd never
  // show up there even though the admission itself now exists. Converts
  // every such row — for EVERY real admission, not just ones just created
  // above — into a real ClinicOpdVisit, but ONLY when both the Doctor name
  // and Sub-Department name in the row exactly match (case-insensitive) a
  // real record already in the system; no fuzzy/best-guess matching — a row
  // that doesn't match is left as a plain PatientVisit (still visible in
  // Patients List, just not linked to any admission's Provisional Bill).
  // Safe to re-run: each converted row is tagged with a unique
  // "LEGACY-<PatientVisit id>" serialNo, checked before creating again.
  const diagLinked = await linkDiagnosticVisitsForAdmissions();

  return { created, skipped, paymentsLinked, diagnosticLinked: diagLinked.linked, diagnosticSkipped: diagLinked.skipped };
}

const DIAGNOSTIC_IMPORT_DEPTS = ['Laboratory', 'Radiology', 'Ultra Sound, Echo & Color Doppler'];

// Best-guess fallback for Doctor/Sub-Department name matching — legacy
// exports carry the same test under slightly different punctuation/spacing
// from one row to the next (e.g. "S.G.P.T ( S.G.P.T. / ALT)" vs the real
// "S.G.P.T (S.G.P.T. / ALT)" — one stray space). An exact (case-insensitive)
// match is always tried FIRST; this normalized form is only the fallback
// when that fails, and even then it must still match exactly after
// normalizing — never a partial/similarity guess, so it can't misfile one
// real test as a different one.
function normalizeForFuzzyMatch(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[.,()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function linkDiagnosticVisitsForAdmissions() {
  const candidateRows = await prisma.patientVisit.findMany({
    where: {
      admitNo: { not: null },
      department: { in: DIAGNOSTIC_IMPORT_DEPTS, mode: 'insensitive' },
    },
    orderBy: { id: 'asc' },
  });
  if (!candidateRows.length) return { linked: 0, skipped: 0 };

  // Fetched once, matched in JS per row below — cheaper than a fuzzy-fallback
  // query per row, and the exact-match fast path below still covers most rows.
  const allDoctors = await prisma.clinicDoctor.findMany({ select: { id: true, name: true } });
  const allSubDepts = await prisma.clinicSubDepartment.findMany({
    select: { id: true, name: true, department: { select: { name: true } } },
  });

  let linked = 0;
  let skipped = 0;
  for (const row of candidateRows) {
    // Idempotent by construction, not by a lookup-and-skip check — the
    // source PatientVisit row is deleted in the same transaction as the
    // ClinicOpdVisit it becomes (see below), so a converted row can never
    // reappear as a candidate on a later run.
    const serialNo = `LEGACY-${row.id}`;
    const admissionNo = String(row.admitNo);
    const admission = await prisma.clinicAdmission.findFirst({ where: { admissionNo } });
    const dept = DIAGNOSTIC_IMPORT_DEPTS.find((d) => d.toLowerCase() === String(row.department || '').trim().toLowerCase());

    let doctor = row.doctor
      ? await prisma.clinicDoctor.findFirst({ where: { name: { equals: row.doctor.trim(), mode: 'insensitive' } } })
      : null;
    if (!doctor && row.doctor) {
      const target = normalizeForFuzzyMatch(row.doctor);
      doctor = allDoctors.find((d) => normalizeForFuzzyMatch(d.name) === target) || null;
    }

    let subDept = row.subDepartment && dept
      ? await prisma.clinicSubDepartment.findFirst({
          where: { name: { equals: row.subDepartment.trim(), mode: 'insensitive' }, department: { name: { equals: dept, mode: 'insensitive' } } },
        })
      : null;
    if (!subDept && row.subDepartment && dept) {
      const target = normalizeForFuzzyMatch(row.subDepartment);
      const deptTarget = dept.toLowerCase();
      subDept = allSubDepts.find((sd) => sd.department?.name?.toLowerCase() === deptTarget && normalizeForFuzzyMatch(sd.name) === target) || null;
    }

    if (!admission || !dept || !doctor || !subDept) { skipped++; continue; }

    const visitDateTime = row.visitTime
      ? new Date(`${row.visitDate.toISOString().slice(0, 10)}T${row.visitTime}:00`)
      : row.visitDate;
    // The legacy row's own "received" is what was actually collected at the
    // counter — for Panel that's routinely 0 (company settles later), which
    // would otherwise make every Panel diagnostic import show a Rs. 0 bill.
    // Use the real system price instead — Cash and Panel both bill off the
    // same ClinicDoctorSubDept.normalCharges (no separate per-panel-company
    // rate lookup, by the user's own call) — falling back to whatever was
    // actually received only if this doctor/sub-dept pairing was never
    // priced at all.
    const docSubDept = await prisma.clinicDoctorSubDept.findFirst({
      where: { doctorId: doctor.id, subDeptId: subDept.id },
      select: { normalCharges: true },
    });
    const amount = docSubDept?.normalCharges || Number(row.received) || 0;
    const paymentType = (row.paymentType || 'cash').trim().toLowerCase().replace('complem.', 'complementary');

    // Both in one transaction — the old PatientVisit row is deleted once
    // converted (not just left in place), otherwise this same amount would
    // double-count: once via the legacy row (Revenue Dashboard/Patients
    // List already read PatientVisit directly) and again via the new
    // ClinicOpdVisit row this creates.
    await prisma.$transaction([
      prisma.clinicOpdVisit.create({
        data: {
          serialNo,
          patientName: row.patientName,
          admitPatient: true,
          admitNo: admissionNo,
          adjustPayment: true,
          paymentType,
          department: dept,
          totalAmount: amount,
          receive: amount,
          discount: Number(row.discount) || 0,
          createdAt: isNaN(visitDateTime?.getTime()) ? row.visitDate : visitDateTime,
          doctors: {
            create: [{ doctorId: doctor.id, subDeptId: subDept.id, amount, quantity: 1 }],
          },
        },
      }),
      prisma.patientVisit.delete({ where: { id: row.id } }),
    ]);
    linked++;
  }

  return { linked, skipped };
}

async function getAllConsultantRates() {
  return prisma.consultantRate.findMany({ orderBy: { consultantName: 'asc' } });
}

async function upsertConsultantRate(consultantName, rate) {
  return prisma.consultantRate.upsert({
    where:  { consultantName },
    update: { rate: Number(rate) },
    create: { consultantName, rate: Number(rate) },
  });
}

async function deleteConsultantRate(id) {
  return prisma.consultantRate.delete({ where: { id: Number(id) } });
}

// Consultant name as compared by the Consultant Wise From/To range — case,
// spacing and stray padding ignored, so "Dr. Ali" and "DR.  ALI" are one name
// and the dropdown's order is exactly the order the range filter uses.
function consultantKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

// Consultant Wise dropdown: legacy Patients List doctor names + the HMS's
// own ClinicDoctor names (new-system slips carry those) — the legacy list
// alone never offered a doctor added after the Excel imports. activeOnly
// ("Active Consultants") = only ClinicDoctor rows with status 'active'.
async function getConsultantNames({ activeOnly = false } = {}) {
  const [legacy, doctors] = await Promise.all([
    activeOnly ? [] : prisma.patientVisit.findMany({
      where: { doctor: { not: null } },
      select: { doctor: true },
      distinct: ['doctor'],
    }),
    prisma.clinicDoctor.findMany({
      where: activeOnly ? { status: 'active' } : {},
      select: { name: true },
    }),
  ]);
  const byKey = new Map();
  for (const n of [...doctors.map((d) => d.name), ...legacy.map((r) => r.doctor)]) {
    const k = consultantKey(n);
    if (k && !byKey.has(k)) byKey.set(k, String(n).trim());
  }
  return [...byKey.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, n]) => n);
}

async function getPatientVisitByAdmitNo(admitNo) {
  const num = parseInt(admitNo, 10);
  if (isNaN(num)) return null;
  return prisma.patientVisit.findFirst({
    where: { admitNo: num },
    orderBy: { id: 'desc' },
  });
}

async function getDoctorSubDeptRates() {
  const rows = await prisma.clinicDoctorSubDept.findMany({
    include: {
      doctor:  { select: { name: true } },
      subDept: { select: { name: true } },
    },
  });
  return rows.map(r => ({
    doctorName:  r.doctor.name,
    subDeptName: r.subDept.name,
    paymentType: r.paymentType,
    normalFees:  Number(r.normalFees),
    oddFees:     Number(r.oddFees),
  }));
}

// Patients List (getPatientVisits) ka ek hi, saare 5 sources (PatientVisit,
// ClinicOpdVisit, ClinicAdmission, ClinicAdmissionPayment, ClinicAntenatal)
// me shared payment-type alias set — pehle har source apni alag (aur
// aapas me mismatched) alias-list bana raha tha, isliye "CC" checkbox
// PatientVisit ke legacy "C Card" rows ko miss kar deta tha, aur "Cash"
// checkbox Antenatal/Admission ke "private" wale rows ko miss kar deta tha.
// Ab expansion ek hi jagah, ek hi tarah se hoti hai.
function expandPaymentTypeVariants(paymentTypes) {
  if (!paymentTypes || paymentTypes.length === 0) return null;
  const variants = new Set();
  for (const raw of paymentTypes) {
    const t = String(raw);
    const lower = t.toLowerCase();
    variants.add(t);
    variants.add(lower);
    if (lower === 'complem.' || lower === 'complementary') {
      variants.add('complem.');
      variants.add('complementary');
    }
    if (lower === 'cc' || lower === 'c card' || lower === 'credit card') {
      variants.add('cc');
      variants.add('c card');
      variants.add('C Card');
      variants.add('credit card');
      variants.add('Credit Card');
    }
    // Online (owner, 2026-12-24): app rows store 'online'; old Excel
    // sheets can carry "Bank Online".
    if (lower === 'online' || lower === 'bank online') {
      variants.add('online');
      variants.add('Online');
      variants.add('ONLINE');
      variants.add('bank online');
      variants.add('Bank Online');
      variants.add('BANK ONLINE');
    }
    // "Cash" aur "private" is app me alag-alag jagah wahi ek cheez ke liye
    // use hote hain (Admission/Antenatal me non-staff/panel/complementary
    // payer ko "private" kehte hain, jabke OPD/legacy me seedha "cash") —
    // Cash checkbox dono ko cover kare.
    if (lower === 'cash' || lower === 'private') {
      variants.add('cash');
      variants.add('private');
    }
  }
  return [...variants];
}

// Naive-PKT-timestamp skew (see comment block below) se bachne ke liye:
// pehle Prisma se ek generously-buffered (±1 din) candidate set nikalo
// (skew se bhi safe), phir is helper se raw-SQL string-comparison ke
// zariye exact window tak narrow karo. Yeh pattern pehle 4 alag jagah
// (OPD/Admission/AdmissionPayment/Antenatal) hoobahu copy-paste tha —
// ab ek hi jagah hai, isliye future me sirf ek hi jagah maintain karni hai.
function bufferedTimestampWindow(fromDate, toDate, fromT, toT) {
  const bufFrom = new Date(`${fromDate}T${fromT}`); bufFrom.setDate(bufFrom.getDate() - 1);
  const bufTo   = new Date(`${toDate}T${toT}`);     bufTo.setDate(bufTo.getDate() + 1);
  return { gte: bufFrom, lte: bufTo };
}

async function narrowToPreciseWindow(tableName, dateField, rows, fromDate, toDate, fromT, toT) {
  if (!fromDate || !toDate) return rows;
  // createdAt stores UTC (Prisma converts JS Date to UTC before writing to
  // timestamp-without-timezone). fromT/toT are PKT wall-clock strings, so
  // subtract 5 h before the literal SQL comparison.
  const pktToUtc = (d, t) => new Date(`${d}T${t}+05:00`).toISOString().replace('T', ' ').slice(0, 19);
  const preciseRows = await prisma.$queryRawUnsafe(
    `SELECT id FROM "${tableName}" WHERE "${dateField}" BETWEEN $1::timestamp AND $2::timestamp`,
    pktToUtc(fromDate, fromT), pktToUtc(toDate, toT)
  );
  const idSet = new Set(preciseRows.map((r) => r.id));
  return rows.filter((r) => idSet.has(r.id));
}

// An Excel "Admission Deposit" can also sit in ClinicAdmission or
// ClinicAdmissionPayment. Reports count that money once, from the PatientVisit
// row; these two conditions spot the copies. Each reads the outer row by its
// table name, so use it where that table is unaliased.
//
// An admission is a copy when its Excel row is on the admission's own date or
// holds its advance. Admission # alone isn't enough: it hid real admissions
// whose Excel row was a separate deposit on another day.
const ADMISSION_IS_EXCEL_ROW = `EXISTS (
  SELECT 1 FROM "PatientVisit" pv
  WHERE pv."admitNo"::text = "ClinicAdmission"."admissionNo"
    AND pv.department ILIKE 'admission'
    AND (pv."visitDate"::date = ("ClinicAdmission"."createdAt" + INTERVAL '5 hours')::date
         OR ABS(COALESCE(pv.received, 0) - COALESCE("ClinicAdmission"."advancePayment", 0)) < 1)
)`;

// A payment is a copy when it carries the Excel row's Slip # (any department,
// any hour), or matches its day and amount. An Admission # match alone would
// drop later top-ups, which are real, separate money.
const PAYMENT_IS_EXCEL_ROW = `EXISTS (
  SELECT 1 FROM "ClinicAdmission" a2
  JOIN "PatientVisit" pv ON pv."admitNo"::text = a2."admissionNo"
  WHERE a2.id = "ClinicAdmissionPayment"."admissionId"
    AND ("ClinicAdmissionPayment"."serialNo" IN (pv."serialNo"::text, 'LEGACY-' || pv.id)
         OR (pv.department ILIKE 'admission'
             AND pv."visitDate"::date = "ClinicAdmissionPayment"."receivedAt"::date
             AND ABS(pv.received - "ClinicAdmissionPayment".amount) < 1))
)`;

async function idsMatching(tableName, condition, ids) {
  if (!ids.length) return new Set();
  const rows = await prisma.$queryRawUnsafe(`SELECT id FROM "${tableName}" WHERE id = ANY($1::int[]) AND ${condition}`, ids);
  return new Set(rows.map((r) => r.id));
}

// Hospital business day (08:00 → 07:59 next morning, PKT, named for its
// start day) of one Patients List row — sent with every row so the Revenue
// Dashboard groups days exactly as this list does instead of re-deriving
// them. Legacy rows carry a calendar date + typed PKT time; every other
// source is a real timestamp stored in UTC (Prisma), so +5h → PKT, −8h.
function patientListBusinessDay(v) {
  if (!v.visitDate) return null;
  if (v._source === 'old') {
    const datePart = new Date(v.visitDate).toISOString().slice(0, 10);
    const [h, m] = String(v.visitTime || '12:00').slice(0, 5).split(':').map((n) => Number(n) || 0);
    if (h * 60 + m >= 480) return datePart;
    const d = new Date(`${datePart}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }
  return new Date(new Date(v.visitDate).getTime() + (5 - 8) * 3600 * 1000).toISOString().slice(0, 10);
}

async function getPatientVisits({ fromDate, toDate, fromTime, toTime, paymentTypes, fromConsultant, toConsultant }) {
  // fromTime/toTime narrow the window within fromDate/toDate (e.g. the UI's
  // default 08:00:00 -> 07:59:59 hospital business day). Fall back to a full
  // calendar day for any caller that only passes fromDate/toDate.
  const fromT = fromTime || '00:00:00';
  const toT   = toTime   || '23:59:59';

  const where = {};

  if (fromDate && toDate) {
    where.visitDate = {
      gte: new Date(fromDate),
      lte: new Date(toDate),
    };
  }

  // Case-insensitive variants + Complem./complementary, CC/C Card,
  // Cash/private aliases — ek hi shared helper, saare sources isi ko
  // use karte hain (pehle har source ki apni, aapas me mismatched list thi).
  const typeVariants = expandPaymentTypeVariants(paymentTypes);
  if (typeVariants) {
    where.paymentType = { in: typeVariants };
  }

  let oldVisits = await prisma.patientVisit.findMany({
    where,
    orderBy: [{ visitDate: 'asc' }, { visitTime: 'asc' }],
  });

  // PatientVisit stores visitTime as free text (not a real timestamp), so the
  // fromTime/toTime narrowing can't go into the Prisma `where` above — do it
  // as a precise second pass here, reusing the same visitDate+visitTime
  // combination formula used elsewhere in this file for business-day math.
  // Blank visitTime defaults to noon so legacy rows with no recorded time
  // aren't dropped by a tight morning/evening window.
  if (fromDate && toDate) {
    const preciseRows = await prisma.$queryRawUnsafe(`
      SELECT id FROM "PatientVisit"
      WHERE ("visitDate" + COALESCE(NULLIF("visitTime",'')::time, '12:00'::time))
            BETWEEN $1::timestamp AND $2::timestamp
    `, `${fromDate} ${fromT}`, `${toDate} ${toT}`);
    const preciseIdSet = new Set(preciseRows.map((r) => r.id));
    oldVisits = oldVisits.filter((v) => preciseIdSet.has(v.id));
  }

  // Also fetch from ClinicOpdVisit (new General OPD)
  //
  // IMPORTANT: createdAt is a Postgres "timestamp without time zone" column
  // holding naive PKT wall-clock values (no tz info stored). Prisma converts
  // a JS Date passed into `where: { createdAt: { gte/lte } }` to its UTC
  // instant before sending it — which then gets compared directly against
  // those naive PKT values with NO offset correction, silently shifting the
  // window by the server's UTC offset (5h in PKT). Confirmed live: filtering
  // for "2026-07-02 08:00" -> "2026-07-03 07:59" this way wrongly pulled in
  // rows stored as "2026-07-02 07:44" (which belong to the PREVIOUS business
  // day). This also means results depend on the Node process's OS timezone —
  // works out fine on a machine already set to Asia/Karachi, breaks
  // differently wherever the server's default timezone is something else.
  // Fix: fetch a generously-buffered candidate set via Prisma (safe even
  // with the skew, since 1 full day >> the few hours of possible drift),
  // then narrow to the exact window with a raw SQL comparison against plain
  // date/time strings — that goes straight to Postgres as literal text, so
  // it's compared as the same naive value with no JS-Date/UTC conversion
  // involved at all.
  const opdWhere = {};
  if (fromDate && toDate) {
    opdWhere.createdAt = bufferedTimestampWindow(fromDate, toDate, fromT, toT);
  }
  if (typeVariants) {
    opdWhere.paymentType = { in: typeVariants };
  }
  let opdVisits = await prisma.clinicOpdVisit.findMany({
    where: opdWhere,
    include: {
      doctors: {
        include: {
          doctor:  { select: { name: true, administrativeExpenseEnabled: true } },
          subDept: { select: { name: true } },
        },
      },
      // Needed to subtract later balance top-ups back out of this visit's own
      // row below — otherwise that money would be counted twice (once here
      // on the slip's original day, again on its own row on the day it was
      // actually collected via Receive Balance Slip).
      balancePayments: { select: { amount: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  opdVisits = await narrowToPreciseWindow('ClinicOpdVisit', 'createdAt', opdVisits, fromDate, toDate, fromT, toT);

  const toHHMM = (dt) => {
    const d = new Date(dt);
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  };

  // A single OPD visit can carry multiple tests/doctors (e.g. Laboratory:
  // Dengue NS1 + MPICT PV-PF on one slip) — v.doctors[] holds one entry per
  // test. Previously only v.doctors[0] was read here, so any 2nd/3rd test on
  // the same visit silently never appeared in the Patient List (though the
  // slip/reprint itself was always correct, since that reads v.doctors in
  // full separately). Expand each visit into one row per doctor/test instead
  // of collapsing to a single row.
  // CC (credit card) money isn't hospital cash-in-hand until the bank
  // settles it, and an Adjust Payment slip's cost is deferred onto the
  // admission's own bill instead of being collected at the OPD counter —
  // both cases must show in Patient List as still outstanding ("Balance"),
  // never as "Received", per explicit request.
  const isCcPaymentType = (pt) => ['cc', 'c card', 'credit card'].includes(String(pt || '').toLowerCase());

  const mapped = [];
  for (const v of opdVisits) {
    // A cancelled booking never actually earned any money — same treatment
    // as getRevenueDashboard/getDailyDepartmentStatement (OV_CANCELLED):
    // patient still shows in the list, but received/discount/balance read 0
    // instead of whatever the visit's original figures were.
    const isCancelled = ['canceled', 'cancelled'].includes(String(v.status || '').toLowerCase());
    const isDeferred = !isCancelled && (Boolean(v.adjustPayment) || isCcPaymentType(v.paymentType));
    // v.receive already includes any later Receive Balance Slip top-ups —
    // subtract those back out so this row only shows what was actually
    // collected when the slip itself was created; the top-up has its own row
    // (mappedOpdBalPay) dated to when it was really received.
    const balancePaidLater = (v.balancePayments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
    const receivedAtCreation = Math.max(0, Number(v.receive || 0) - balancePaidLater);
    // Deferred rows (CC / Adjust Payment): nothing counts as actually
    // received yet — the whole not-yet-truly-collected amount (totalAmount
    // minus whatever later DID get collected via a Receive Balance Slip)
    // shows as Balance instead.
    const effReceived = isCancelled ? 0 : (isDeferred ? 0 : receivedAtCreation);
    const effBalance  = isCancelled ? 0 : (isDeferred ? (v.totalAmount - balancePaidLater) : (v.totalAmount - v.receive));

    // Administrative Expenses (Doctor Parameter toggle+rate) are folded into
    // v.totalAmount at slip time but never stored on any doctor row (see
    // GeneralOPD's adminExpenseTotal). Recover the amount as whatever the
    // total holds beyond the doctor fees (after discount) and the CC
    // surcharge — the snapshot actually charged, unaffected by later rate
    // edits — and only for slips with an admin-expense doctor, so legacy
    // totals that never matched their lines aren't mistaken for it.
    // Attached to the first row (the one carrying received/balance) as
    // adminExpense + the share of received/balance it accounts for; the
    // Patient List shows it as its own line, while row counts and totals
    // for every other consumer stay exactly as before.
    let adminExpense = 0;
    let adminExpenseDoctor = null;
    const adminDocs = (v.doctors || []).filter((d) => d.doctor?.administrativeExpenseEnabled);
    // Ultrasound slips never split it out (owner's decision 2026-10-20): the
    // admin expense stays inside the test's own row (850 + 150 = one 1000
    // line, one patient) — only other departments get the separate line.
    const isUltrasound = /ultra\s*sound/i.test(String(v.department || ''));
    if (!isCancelled && !isUltrasound && adminDocs.length && Number(v.totalAmount) > 0) {
      const gross = (v.doctors || []).reduce((s, d) => s + Number(d.amount || 0), 0);
      const doctorNet = Math.max(0, gross - Number(v.discount || 0));
      const diff = Math.round((Number(v.totalAmount) - Number(v.ccCharge || 0) - doctorNet) * 100) / 100;
      if (diff >= 1) {
        adminExpense = diff;
        adminExpenseDoctor = [...new Set(adminDocs.map((d) => d.doctor.name))].join(', ');
      }
    }
    const adminShare = adminExpense > 0 ? adminExpense / Number(v.totalAmount) : 0;
    const adminReceived = Math.round(effReceived * adminShare * 100) / 100;
    const adminBalance  = Math.round(effBalance * adminShare * 100) / 100;
    const adminFields = adminExpense > 0
      ? { adminExpense, adminExpenseDoctor, adminReceived, adminBalance }
      : {};

    const baseRow = {
      serialNo:      v.serialNo,
      admitNo:       v.admitNo || null,
      mrNo:          v.mrNo || null,
      visitDate:     v.createdAt,
      visitTime:     toHHMM(v.createdAt),
      patientName:   v.patientName,
      department:    v.department || 'General OPD',
      paymentType:   v.paymentType,
      cancelled:     isCancelled,
      adjustedAt:    v.adjustedAt || null,
      shiftName:     v.shiftName || null,
      createdByName: v.createdByName || null,
      _source:       'opd',
    };

    if (!v.doctors || v.doctors.length === 0) {
      mapped.push({
        ...baseRow,
        id:            `opd_${v.id}_0`,
        subDepartment: null,
        doctor:        null,
        received:      effReceived,
        balance:       effBalance,
        discount:      isCancelled ? 0 : v.discount,
      });
    } else {
      // Money exists once per visit (v.receive / balance / discount), but a
      // multi-test slip (e.g. 4 lab tests) should show each test's own part.
      // Split the visit's doctor-fee money across its rows in proportion to
      // each row's listed rate (d.amount): part = rate / sum(rates) × total.
      // Discount is stored in rupees (a % discount is converted at slip
      // time), so a 10% slip discount comes out as exactly 10% of each test,
      // and a rupee discount is shared in the same rate ratio. Rounding
      // leftovers go to the LAST row so the rows always add up to exactly
      // the visit's figures.
      // The admin-expense share (if any) is not split — it stays on the
      // first row, where the Patient List peels it off as its own line.
      const weights = v.doctors.map((d) => Math.max(0, Number(d.amount || 0)));
      const weightSum = weights.reduce((s, w) => s + w, 0);
      const splitMoney = (total) => {
        const amt = Number(total || 0);
        if (!amt || weightSum <= 0 || v.doctors.length === 1) {
          return v.doctors.map((_, i) => (i === 0 ? amt : 0));
        }
        const parts = weights.map((w) => Math.round((amt * w / weightSum) * 100) / 100);
        const last = parts.length - 1;
        const allocated = parts.slice(0, last).reduce((s, p) => s + p, 0);
        parts[last] = Math.round((amt - allocated) * 100) / 100;
        return parts;
      };
      const adminRecv = adminFields.adminReceived || 0;
      const adminBal  = adminFields.adminBalance || 0;
      const recvParts = splitMoney(effReceived - adminRecv);
      const balParts  = splitMoney(effBalance - adminBal);
      const discParts = splitMoney(isCancelled ? 0 : v.discount);

      v.doctors.forEach((d, idx) => {
        mapped.push({
          ...baseRow,
          id:            `opd_${v.id}_${idx}`,
          subDepartment: d.subDept?.name || null,
          doctor:        d.doctor?.name  || null,
          received:      recvParts[idx] + (idx === 0 ? adminRecv : 0),
          balance:       balParts[idx] + (idx === 0 ? adminBal : 0),
          discount:      discParts[idx],
          // Doctor's Panel % this panel line was saved with (migration 108;
          // Consultant Wise Report shares by it).
          panelPercent:  d.panelPercent ?? null,
          ...(idx === 0 ? adminFields : {}),
        });
      });
    }
  }

  // Also fetch from ClinicAdmission — same naive-timestamp skew as
  // ClinicOpdVisit above, same buffer-then-raw-SQL-narrow fix.
  const admWhere = {};
  if (fromDate && toDate) {
    admWhere.createdAt = bufferedTimestampWindow(fromDate, toDate, fromT, toT);
  }
  if (typeVariants) {
    // ClinicAdmission.patientCategory sirf 'panel'/'private' hota hai — Cash
    // checkbox ke liye 'private' pehle se hi typeVariants me shamil hai
    // (expandPaymentTypeVariants ka shared cash/private alias).
    admWhere.patientCategory = { in: typeVariants };
  }
  let admissions = await prisma.clinicAdmission.findMany({
    where: admWhere,
    orderBy: { createdAt: 'asc' },
  });
  admissions = await narrowToPreciseWindow('ClinicAdmission', 'createdAt', admissions, fromDate, toDate, fromT, toT);
  const excelAdmissionIds = await idsMatching('ClinicAdmission', ADMISSION_IS_EXCEL_ROW, admissions.map((a) => a.id));
  admissions = admissions.filter((a) => !excelAdmissionIds.has(a.id));

  // Fetch consultant names for admissions
  const consultantIds = [...new Set(admissions.map(a => a.consultantId).filter(Boolean))];
  const consultants = consultantIds.length
    ? await prisma.clinicDoctor.findMany({ where: { id: { in: consultantIds } }, select: { id: true, name: true } })
    : [];
  const consultantMap = Object.fromEntries(consultants.map(c => [c.id, c.name]));

  const mappedAdm = admissions.map((v) => ({
    id:            `adm_${v.id}`,
    // Serial # is the shared running number (same sequence as General/Emergency
    // OPD); older admissions created before that existed fall back to their
    // Admission # so the row isn't blank. Admit No is always the Admission #.
    serialNo:      v.serialNo || v.admissionNo,
    admitNo:       v.admissionNo || null,
    mrNo:          v.mrNo || null,
    visitDate:     v.createdAt,
    visitTime:     toHHMM(v.createdAt),
    patientName:   fullPatientName(v.patientTitle, v.patientName),
    department:    'Admission',
    subDepartment: null,
    doctor:        v.consultantId ? (consultantMap[v.consultantId] || null) : null,
    paymentType:   v.patientCategory === 'private' ? 'cash' : (v.patientCategory || null),
    // CC advance is deferred money — Balance, not Received — same rule as the
    // OPD and Receiving-against-Admission rows.
    received:      isCcPaymentType(v.patientCategory) ? 0 : (Number(v.advancePayment) || 0),
    balance:       isCcPaymentType(v.patientCategory) ? (Number(v.advancePayment) || 0) : 0,
    discount:      0,
    // Who made the admission — User wise / shift wise grouping (owner, 2026-10-29).
    createdByName: v.createdByName || null,
    _source:       'admission',
  }));

  // Also fetch Receiving-against-Admission payments — each one is its own
  // transaction (own Serial #), counted on the day it was actually RECEIVED,
  // not the admission's original date. Without this, money taken via that
  // screen never showed up anywhere in the Patients List.
  const admPayWhere = {};
  if (fromDate && toDate) {
    admPayWhere.receivedAt = bufferedTimestampWindow(fromDate, toDate, fromT, toT);
  }
  if (typeVariants) {
    // Receipts are stored lower-case — cash / cc / jazzcash / online (the
    // modes Receiving against Admission takes) — and the
    // variants always carry the lower-case form, so they match directly.
    admPayWhere.paymentType = { in: typeVariants };
  }
  let admPaymentsRaw = await prisma.clinicAdmissionPayment.findMany({
    where: admPayWhere,
    include: { admission: { select: { admissionNo: true, patientTitle: true, patientName: true } } },
    orderBy: { receivedAt: 'asc' },
  });
  admPaymentsRaw = await narrowToPreciseWindow('ClinicAdmissionPayment', 'receivedAt', admPaymentsRaw, fromDate, toDate, fromT, toT);
  const excelPaymentIds = await idsMatching('ClinicAdmissionPayment', PAYMENT_IS_EXCEL_ROW, admPaymentsRaw.map((p) => p.id));
  const admPayments = admPaymentsRaw.filter((p) => !excelPaymentIds.has(p.id));

  const mappedAdmPay = admPayments.map((p) => ({
    id:            `admpay_${p.id}`,
    serialNo:      p.serialNo,
    admitNo:       p.admission?.admissionNo || null,
    visitDate:     p.receivedAt,
    visitTime:     toHHMM(p.receivedAt),
    patientName:   fullPatientName(p.admission?.patientTitle, p.admission?.patientName),
    department:    'Admission',
    subDepartment: null,
    doctor:        null,
    paymentType:   p.paymentType,
    received:      isCcPaymentType(p.paymentType) ? 0 : (Number(p.amount) || 0),
    balance:       isCcPaymentType(p.paymentType) ? (Number(p.amount) || 0) : 0,
    discount:      0,
    // Who took the money (migration 091) — User wise reports; older rows have none.
    createdByName: p.createdByName || null,
    _source:       'admission-payment',
  }));

  // Also fetch ClinicAntenatal — the 5th revenue source getRevenueDashboard/
  // getDailyDepartmentStatement include (ANT_BIZ) that this list was missing,
  // so a period's patient list/department breakdown reconciles with the
  // dashboard's own total for the same dates.
  const antWhere = {};
  if (fromDate && toDate) {
    antWhere.createdAt = bufferedTimestampWindow(fromDate, toDate, fromT, toT);
  }
  if (typeVariants) {
    antWhere.paymentType = { in: typeVariants };
  }
  let antenatalVisits = await prisma.clinicAntenatal.findMany({
    where: antWhere,
    orderBy: { createdAt: 'asc' },
  });
  antenatalVisits = await narrowToPreciseWindow('ClinicAntenatal', 'createdAt', antenatalVisits, fromDate, toDate, fromT, toT);
  const mappedAnt = antenatalVisits.map((v) => ({
    // A cancelled registration stays in the list at 0, like a cancelled OPD slip.
    cancelled:     v.status === 'cancelled',
    id:            `ant_${v.id}`,
    serialNo:      v.serialNo,
    admitNo:       null,
    mrNo:          v.mrNo || null,
    visitDate:     v.createdAt,
    visitTime:     toHHMM(v.createdAt),
    patientName:   v.patientName,
    department:    'Antenatal',
    subDepartment: null,
    doctor:        null,
    paymentType:   v.paymentType,
    received:      v.status === 'cancelled' ? 0 : (Number(v.amount) || 0),
    balance:       0,
    discount:      0,
    // Who took the money (migration 091) — User wise reports; older rows have none.
    createdByName: v.createdByName || null,
    _source:       'antenatal',
  }));

  // Also fetch OPD Balance payments (clinic/transactions/receive-balance-slip)
  // — a later top-up against an already-created OPD slip, counted on the day
  // it was actually collected (receivedAt), not the slip's original day. No
  // Serial # of its own (it's a top-up against an existing slip, not a new
  // visit) — falls back to date+time ordering like any other serial-less row.
  const opdBalPayWhere = {};
  if (fromDate && toDate) {
    opdBalPayWhere.receivedAt = bufferedTimestampWindow(fromDate, toDate, fromT, toT);
  }
  let opdBalPaymentsRaw = await prisma.clinicOpdBalancePayment.findMany({
    where: opdBalPayWhere,
    include: { visit: { select: { patientName: true, department: true, paymentType: true } } },
    orderBy: { receivedAt: 'asc' },
  });
  opdBalPaymentsRaw = await narrowToPreciseWindow('ClinicOpdBalancePayment', 'receivedAt', opdBalPaymentsRaw, fromDate, toDate, fromT, toT);
  // A balance received from 2026-11-20 on carries its own mode; older ones
  // go by the slip's payment type, as before.
  const balPayType = (p) => p.paymentType || p.visit?.paymentType || null;
  const opdBalPayments = typeVariants
    ? opdBalPaymentsRaw.filter((p) => typeVariants.includes(String(balPayType(p) || '').toLowerCase()))
    : opdBalPaymentsRaw;
  const mappedOpdBalPay = opdBalPayments.map((p) => ({
    id:            `opdbalpay_${p.id}`,
    // Its own Slip # since auto numbering (migration 083); none on older rows.
    serialNo:      p.serialNo || null,
    admitNo:       null,
    mrNo:          null,
    visitDate:     p.receivedAt,
    visitTime:     toHHMM(p.receivedAt),
    patientName:   p.visit?.patientName || '',
    department:    p.visit?.department || null,
    subDepartment: null,
    doctor:        null,
    paymentType:   balPayType(p),
    received:      Number(p.amount) || 0,
    balance:       0,
    discount:      0,
    // Who took the money (migration 091) — User wise reports; older rows have none.
    createdByName: p.createdByName || null,
    _source:       'opd-balance-payment',
  }));

  // Merge all sources, uppercase every patient name regardless of how the
  // source data was typed/imported (legacy Excel rows in particular carry
  // whatever casing the original sheet had), and order by Serial # ascending
  // — the shared running sequence across every source, so the list reads in
  // the same order it was actually issued instead of by source block.
  let merged = [...oldVisits.map(v => ({ ...v, _source: 'old' })), ...mapped, ...mappedAdm, ...mappedAdmPay, ...mappedAnt, ...mappedOpdBalPay];
  // Consultant From/To (Consultant Wise report) — applied to every source
  // here, not just the legacy PatientVisit query (new-system OPD/admission
  // rows used to come back for every consultant regardless of the range).
  if (fromConsultant || toConsultant) {
    const lo = fromConsultant ? consultantKey(fromConsultant) : null;
    const hi = toConsultant ? consultantKey(toConsultant) : null;
    merged = merged.filter((v) => {
      const k = consultantKey(v.doctor);
      return k && (!lo || k >= lo) && (!hi || k <= hi);
    });
  }
  merged = merged.map((v) => ({ ...v, patientName: String(v.patientName || '').toUpperCase(), businessDay: patientListBusinessDay(v) }));
  const sortMs = (v) => {
    const d = new Date(v.visitDate);
    const [h, m] = String(v.visitTime || '00:00').split(':').map((n) => Number(n) || 0);
    d.setHours(h, m, 0, 0);
    return d.getTime();
  };
  // A handful of rows (older legacy imports) have no serialNo at all — those
  // fall back to date+time so they don't all collapse to the same position.
  const serialNum = (v) => {
    const n = Number(v.serialNo);
    return Number.isFinite(n) && v.serialNo !== null && v.serialNo !== '' ? n : null;
  };
  merged.sort((a, b) => {
    const sa = serialNum(a), sb = serialNum(b);
    if (sa != null && sb != null) return sa - sb || sortMs(a) - sortMs(b);
    if (sa != null) return -1;
    if (sb != null) return 1;
    return sortMs(a) - sortMs(b);
  });
  return merged;
}

function normNameSvc(s) {
  return (s || '').toLowerCase().replace(/[-._]/g, ' ').replace(/\s+/g, ' ').trim();
}

async function importDoctorSubDeptRates(doctorId, rows, deptTitle, doctorName) {
  let dId = Number(doctorId);

  // Try by ID first
  let doctor = await prisma.clinicDoctor.findUnique({ where: { id: dId }, select: { id: true, name: true } });

  // Fallback: partial/fuzzy name match
  if (!doctor) {
    const allDoctors = await prisma.clinicDoctor.findMany({ select: { id: true, name: true } });
    if (doctorName) {
      const norm = (s) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const sentName = norm(doctorName);
      doctor = allDoctors.find((d) => norm(d.name) === sentName)
            || allDoctors.find((d) => norm(d.name).includes(sentName) || sentName.includes(norm(d.name)));
    }
    if (!doctor) {
      const allDoctors2 = await prisma.clinicDoctor.findMany({ select: { id: true, name: true } });
      throw new Error(`Doctor not found. Doctors in the database: ${allDoctors2.map((d) => `[${d.id}] ${d.name}`).join(' | ')}`);
    }
  }

  dId = doctor.id;

  // Load all sub-depts and departments once
  const allSubDepts = await prisma.clinicSubDepartment.findMany({ select: { id: true, name: true, departmentId: true } });
  const allDepts    = await prisma.clinicDepartment.findMany({ select: { id: true, name: true, code: true } });

  // Find department by title from Excel (e.g. "X-RAY", "ULTRA SOUND")
  let dept = null;
  if (deptTitle) {
    dept = allDepts.find((d) => normNameSvc(d.name) === normNameSvc(deptTitle));
    if (!dept) {
      const deptCount = await prisma.clinicDepartment.count();
      const newCode = String(deptCount + 1).padStart(2, '0');
      dept = await prisma.clinicDepartment.create({
        data: { code: newCode, name: deptTitle.trim() },
        select: { id: true, name: true, code: true },
      });
      allDepts.push(dept);
    }
  }

  let matched = 0, created = 0, updated = 0, autoCreatedSubDepts = 0;
  const notFound = [];

  for (const row of rows) {
    const normTest = normNameSvc(row.testName);

    // Try to find existing sub-dept — SIRF selected department ke andar (poore DB mein nahi).
    // Warna ek test jo kisi aur department mein mojood ho, wo galti se reuse ho jaata tha aur
    // selected department khali reh jaata (phantom empty department). Isliye dept.id se scope.
    let subDept = dept
      ? allSubDepts.find((sd) => sd.departmentId === dept.id && normNameSvc(sd.name) === normTest)
      : allSubDepts.find((sd) => normNameSvc(sd.name) === normTest);

    // If not found and we have a department → auto-create sub-dept
    if (!subDept && dept) {
      const count = await prisma.clinicSubDepartment.count({ where: { departmentId: dept.id } });
      const code  = dept.code + String(count + 1).padStart(2, '0');
      const newSd = await prisma.clinicSubDepartment.create({
        data: { code, name: row.testName.trim(), departmentId: dept.id },
        select: { id: true, name: true, departmentId: true },
      });
      allSubDepts.push(newSd); // update local cache
      subDept = newSd;
      autoCreatedSubDepts++;
    }

    if (!subDept) { notFound.push(row.testName); continue; }

    const existing = await prisma.clinicDoctorSubDept.findFirst({
      where: { doctorId: dId, subDeptId: subDept.id },
    });

    const rate = Number(row.normalFees) || 0;
    if (existing) {
      // Only update patient charges — preserve doctor's % (normalFees/paymentType) set via UI
      await prisma.clinicDoctorSubDept.update({
        where: { id: existing.id },
        data: { normalCharges: rate, oddCharges: rate },
      });
      updated++;
    } else {
      await prisma.clinicDoctorSubDept.create({
        data: {
          doctorId: dId,
          subDeptId: subDept.id,
          paymentType: 'percent',
          normalFees: 0,
          oddFees:    0,
          normalCharges: rate,
          oddCharges:    rate,
          onCall:        false,
          consultantDays: [],
        },
      });
      created++;
    }
    matched++;
  }

  return { matched, created, updated, autoCreatedSubDepts, notFound };
}

// One OPD doctor line's own fee after the slip's discount (owner, 2026-12-03).
// The discount comes off the doctors' fees only — never the admin expense or
// the CC charge that sit in the slip total — and a slip with several fee
// lines shares it in their ratio. General Payment (accounts.service.js
// getConsultantVisits) and the Consultant Statement both use this, so the
// paper a doctor is shown and the voucher they are paid always agree.
function opdDoctorFeeReceived(lineAmount, feeTotal, visitDiscount) {
  const gross = Number(lineAmount || 0);
  const total = Number(feeTotal || 0);
  const discount = Number(visitDiscount || 0);
  return total > 0 ? Math.max(0, gross - (discount * gross / total)) : gross;
}

async function getConsultantStatement({ consultantId, fromDate, toDate, fromTime, toTime, shift }) {
  const doctorId = Number(consultantId);
  if (!doctorId) throw new Error('consultantId required');

  const consultant = await prisma.clinicDoctor.findUnique({
    where: { id: doctorId },
    select: { id: true, code: true, name: true, speciality: true },
  });
  if (!consultant) throw new Error('Consultant not found');

  // Build rate maps: by subDeptId (for new OPD) and by normalised subDept name (for old PatientVisit)
  const rateRows = await prisma.clinicDoctorSubDept.findMany({
    where: { doctorId },
    include: { subDept: { select: { id: true, name: true } } },
  });
  const rateBySubDeptId = {};
  const rateBySubDeptName = {};
  for (const r of rateRows) {
    const info = { paymentType: r.paymentType, normalFees: Number(r.normalFees) };
    rateBySubDeptId[r.subDeptId] = info;
    rateBySubDeptName[normNameSvc(r.subDept.name)] = info;
  }

  const calcCons = (amount, admitPatient, rateInfo) => {
    if (admitPatient || !rateInfo?.normalFees) return 0;
    return rateInfo.paymentType === 'percent'
      ? amount * rateInfo.normalFees / 100
      : rateInfo.normalFees;
  };

  // One window from From date+time to To date+time (owner, 2026-10-29) —
  // "today 08:00 → tomorrow 07:59" is one business day. The time used to be
  // checked on its own, so that default always passed and two whole
  // calendar days came back.
  const fT = (fromTime || '00:00').slice(0, 5);
  const tT = (toTime || '23:59').slice(0, 5);
  const fromKey = fromDate ? `${fromDate} ${fT}` : null;
  const toKey   = toDate   ? `${toDate} ${tT}` : null;
  const inWindow = (key) => (!fromKey || key >= fromKey) && (!toKey || key <= toKey);
  const fromDt = fromDate ? new Date(`${fromDate}T${fT}:00`) : null;
  const toDt   = toDate   ? new Date(`${toDate}T${tT}:59.999`) : null;

  const toHHMM = (dt) => {
    const d = new Date(dt);
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  };

  // Shift (by id): a slip that saved its shift matches by it, every other
  // row by its time against the configured shifts.
  const shifts = shift && shift !== 'ALL' ? await prisma.clinicShift.findMany() : [];
  const pickedShift = shifts.find((s) => String(s.id) === String(shift)) || null;
  const shiftOfTime = (t) => shifts.find((s) => (s.fromTime <= s.toTime ? (t >= s.fromTime && t < s.toTime) : (t >= s.fromTime || t < s.toTime)))?.id ?? null;
  const inShift = (t, savedShiftId) => !pickedShift || (savedShiftId ? savedShiftId === pickedShift.id : shiftOfTime(t) === pickedShift.id);

  const result = [];

  // ── 1. Old PatientVisit table (imported data) ──────────────────────────────
  // visitDate is date-only — its bounds are the plain dates (PKT midnight
  // used to land on the day before).
  const oldWhere = { doctor: { equals: consultant.name, mode: 'insensitive' } };
  if (fromDate || toDate) {
    oldWhere.visitDate = {
      ...(fromDate ? { gte: new Date(`${fromDate}T00:00:00.000Z`) } : {}),
      ...(toDate ? { lte: new Date(`${toDate}T23:59:59.999Z`) } : {}),
    };
  }
  const oldVisits = await prisma.patientVisit.findMany({
    where: oldWhere,
    orderBy: [{ visitDate: 'asc' }, { visitTime: 'asc' }],
  });
  for (const v of oldVisits) {
    const t = (v.visitTime || '00:00').slice(0, 5);
    if (!inWindow(`${new Date(v.visitDate).toISOString().slice(0, 10)} ${t}`)) continue;
    if (!inShift(t, null)) continue;
    const rateInfo = rateBySubDeptName[normNameSvc(v.subDepartment || '')] || null;
    const amount   = Number(v.received || 0);
    result.push({
      id:            `old_${v.id}`,
      serialNo:      v.serialNo ? String(v.serialNo) : '—',
      mrNo:          v.admitNo || null,
      visitTime:     t,
      patientName:   v.patientName,
      paymentType:   (v.paymentType || 'Cash').toLowerCase(),
      amount,
      consAmt:       calcCons(amount, false, rateInfo),
      admitPatient:  false,
      admitNo:       null,
      department:    v.department,
      subDepartment: v.subDepartment,
    });
  }

  // ── 2. New ClinicOpdVisit table ────────────────────────────────────────────
  const newWhere = { doctors: { some: { doctorId } } };
  if (fromDt || toDt) newWhere.createdAt = { ...(fromDt ? { gte: fromDt } : {}), ...(toDt ? { lte: toDt } : {}) };
  // Every fee line of the slip comes back (the discount is shared over all
  // of them); this doctor's own lines are the rows.
  const newVisits = await prisma.clinicOpdVisit.findMany({
    where: newWhere,
    include: {
      doctors: {
        orderBy: { id: 'asc' },
        include: { subDept: { select: { id: true, name: true } } },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  for (const v of newVisits) {
    const mine = v.doctors.filter((d) => d.doctorId === doctorId);
    if (!mine.length) continue;
    const t = toHHMM(v.createdAt);
    if (!inShift(t, v.shiftId)) continue;
    const feeTotal = v.doctors.reduce((sum, d) => sum + Number(d.amount || 0), 0);
    // Amount = this doctor's own fee, as General Payment pays it (owner,
    // 2026-12-03) — it used to be the whole slip total, admin expense and
    // CC charge included, so Cons. Amt came out too high. A slip with two
    // lines of this doctor gives two rows, each under its own sub-department
    // and rate.
    for (const d of mine) {
      // A panel line saved with a Panel % (migration 108) shares by it.
      const rateInfo = d.panelPercent != null
        ? { paymentType: 'percent', normalFees: Number(d.panelPercent) }
        : rateBySubDeptId[d.subDeptId] || null;
      const amount = opdDoctorFeeReceived(d.amount, feeTotal, v.discount);
      result.push({
        id:            mine.length > 1 ? `new_${v.id}_${d.id}` : `new_${v.id}`,
        serialNo:      v.serialNo,
        mrNo:          v.mrNo,
        visitTime:     t,
        patientName:   v.patientName,
        paymentType:   (v.paymentType || 'cash').toLowerCase(),
        amount,
        consAmt:       calcCons(amount, v.admitPatient, rateInfo),
        admitPatient:  v.admitPatient,
        // The file the slip was admitted into — the Admission page's Adm #.
        admitNo:       v.admitPatient ? (v.admitNo || null) : null,
        department:    v.department,
        subDepartment: d.subDept?.name || null,
      });
    }
  }

  return { consultant, visits: result, shiftName: pickedShift?.name || 'ALL' };
}

// Revenue Dashboard payment-type ticks → which Patients List rows and which
// of their amounts. Since 2026-12-17 the dashboard sends any mix of types as
// one comma list ("Cash,C Card"); 'ALL' = every type; 'Discount' alone.
//   Each row counts by its OWN payment type:
//   Panel / CC — Received + Bal. A panel patient pays nothing at the counter
//                (the company pays later, owner 2026-11-17); since 2026-10-05
//                the Patients List keeps a CC row's Received at 0 until the
//                bank settles and puts it all in Balance (owner, 2026-12-17:
//                "yeh aana chahiye").
//   others     — Received (as before).
//   All        — every row by the same rule, Panel included (owner,
//                2026-12-17: All = every type ticked, so its total equals
//                the ticks added up; Panel used to count Rs 0 there).
//   Discount   — every row with a discount (any payment type); amount = Dis.
//                (it used to look for a "Discount" payment type, which
//                doesn't exist, so it showed nothing)
const isLaterPaidRevenueType = (pt) => ['panel', 'cc', 'c card', 'credit card'].includes(String(pt || '').trim().toLowerCase());
const receivedPlusBalance = (r) => (Number(r.received) || 0) + (Number(r.balance) || 0);
const revenueAmountOf = (r) => (isLaterPaidRevenueType(r.paymentType) ? receivedPlusBalance(r) : (Number(r.received) || 0));
function revenueRowRule(paymentType) {
  const list = String(paymentType || '').split(',').map((x) => x.trim()).filter(Boolean);
  const lower = list.map((x) => x.toLowerCase());
  if (!lower.length || lower.includes('all')) return { paymentTypes: [], keep: () => true, amountOf: revenueAmountOf };
  if (lower.includes('discount')) return { paymentTypes: [], keep: (r) => (Number(r.discount) || 0) > 0, amountOf: (r) => Number(r.discount) || 0 };
  return { paymentTypes: list, keep: () => true, amountOf: revenueAmountOf };
}
// Patients a dashboard row stands for: the row + its Administrative Expense
// line (as the Patients List counts them); a CC bank line says its own.
const revenuePatientsOf = (r) => (r._patients != null ? Number(r._patients) || 0 : 1 + (Number(r.adminExpense) > 0 ? 1 : 0));

// ─── Revenue Dashboard: CC on the day the bank paid (owner, 2026-12-30) ─────
// "cc ki jo amount jo total arhi hai wo nhi aye jo bank paid on waly din
// amount wo ayegi": a CC slip Credit Pending can settle leaves its own day —
// amount AND patient count (owner chose B) — and comes back on each Bank
// Received's Bank Paid On date as the Amount Credited by Bank (bank charges
// not shown). Not settled yet = not counted anywhere. Only the Revenue
// Dashboard and its day popup ask for this (ccByBank); Accounts Inquiry's
// Cash GL calls getRevenueDashboard without it and stays as it was. Old Excel
// rows and cancelled / wiped slips can never be settled, so they keep their
// own day.
const REV_CC_TYPES = ['cc', 'c card', 'credit card'];
const isRevCcType = (pt) => REV_CC_TYPES.includes(String(pt || '').trim().toLowerCase());
const revCcWhere = (field) => ({ OR: REV_CC_TYPES.map((t) => ({ [field]: { equals: t, mode: 'insensitive' } })) });
const REV_DEAD_ADMISSION = ['wipeout', 'cancelled', 'canceled'];
const CC_SETTLEMENT_FK = { opd: 'visitId', adv: 'admissionId', rcv: 'admissionPaymentId', bal: 'opdBalancePaymentId' };

// The tick choice moves CC to the bank's day: All, or a list with CC in it —
// not Discount (a CC slip's discount stays on its own day).
function ccMovesToBankDay(paymentType) {
  const list = String(paymentType || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (list.includes('discount')) return false;
  return !list.length || list.includes('all') || list.some(isRevCcType);
}

// Patients List row id → its Credit Pending row (pendingTx.service SOURCES
// keys): opd_<visit>_<n> → opd-<visit>, adm_ → adv-, admpay_ → rcv-,
// opdbalpay_ → bal-. Excel and Antenatal rows have none.
function ccSlipKeyOfRow(id) {
  const s = String(id || '');
  let m = /^opd_(\d+)_\d+$/.exec(s);
  if (m) return `opd-${m[1]}`;
  if ((m = /^adm_(\d+)$/.exec(s))) return `adv-${m[1]}`;
  if ((m = /^admpay_(\d+)$/.exec(s))) return `rcv-${m[1]}`;
  if ((m = /^opdbalpay_(\d+)$/.exec(s))) return `bal-${m[1]}`;
  return null;
}
const ccSlipKeyOfSettlement = (s) => {
  for (const [p, fk] of Object.entries(CC_SETTLEMENT_FK)) if (s[fk]) return `${p}-${s[fk]}`;
  return null;
};

// Which of these slips are card money Credit Pending can settle — the same
// rows its list (pendingTx.service listCreditPending) shows.
async function ccSettleableKeys(keys) {
  const ids = { opd: [], adv: [], rcv: [], bal: [] };
  for (const k of keys) {
    const [p, n] = String(k).split('-');
    if (ids[p] && Number(n) > 0) ids[p].push(Number(n));
  }
  const none = Promise.resolve([]);
  const [opd, adv, rcv, bal] = await Promise.all([
    ids.opd.length ? prisma.clinicOpdVisit.findMany({
      where: { AND: [{ id: { in: ids.opd } }, { status: 'active' }, revCcWhere('paymentType')] }, select: { id: true },
    }) : none,
    ids.adv.length ? prisma.clinicAdmission.findMany({
      where: { AND: [{ id: { in: ids.adv } }, revCcWhere('patientCategory'), { advancePayment: { gt: 0 } }, { status: { notIn: REV_DEAD_ADMISSION } }] }, select: { id: true },
    }) : none,
    ids.rcv.length ? prisma.clinicAdmissionPayment.findMany({
      where: { AND: [{ id: { in: ids.rcv } }, revCcWhere('paymentType'), { admission: { status: { notIn: REV_DEAD_ADMISSION } } }] }, select: { id: true },
    }) : none,
    ids.bal.length ? prisma.clinicOpdBalancePayment.findMany({
      where: { AND: [{ id: { in: ids.bal } }, revCcWhere('paymentType'), { visit: { status: 'active' } }] }, select: { id: true },
    }) : none,
  ]);
  const [excelAdm, excelPay] = await Promise.all([
    idsMatching('ClinicAdmission', ADMISSION_IS_EXCEL_ROW, adv.map((x) => x.id)),
    idsMatching('ClinicAdmissionPayment', PAYMENT_IS_EXCEL_ROW, rcv.map((x) => x.id)),
  ]);
  return new Set([
    ...opd.map((x) => `opd-${x.id}`),
    ...adv.filter((x) => !excelAdm.has(x.id)).map((x) => `adv-${x.id}`),
    ...rcv.filter((x) => !excelPay.has(x.id)).map((x) => `rcv-${x.id}`),
    ...bal.map((x) => `bal-${x.id}`),
  ]);
}

// Every Bank Received with Bank Paid On in [fromDate, toDate) (no dates =
// all), as Patients List-shaped rows on that day: one per row of the slip
// (its department / sub dept / doctor), the credited amount shared by those
// rows' amounts; the slip's patients count on its first Bank Received only.
async function ccBankLines({ fromDate, toDate } = {}) {
  const receivedDate = {};
  if (fromDate) receivedDate.gte = new Date(`${fromDate}T00:00:00Z`);
  if (toDate) receivedDate.lt = new Date(`${toDate}T00:00:00Z`);
  const list = await prisma.clinicCcSettlement.findMany({
    where: fromDate || toDate ? { receivedDate } : {},
    select: {
      id: true, receivedDate: true, receivedAmount: true,
      visitId: true, admissionId: true, admissionPaymentId: true, opdBalancePaymentId: true,
      visit: { select: { createdAt: true, department: true } },
      admission: { select: { createdAt: true } },
      admissionPayment: { select: { receivedAt: true } },
      opdBalancePayment: { select: { receivedAt: true, visit: { select: { department: true } } } },
    },
    orderBy: [{ receivedDate: 'asc' }, { id: 'asc' }],
  });
  const keyed = list.map((s) => ({ s, key: ccSlipKeyOfSettlement(s) })).filter((x) => x.key);
  if (!keyed.length) return [];
  const settleable = await ccSettleableKeys([...new Set(keyed.map((x) => x.key))]);
  const mine = keyed.filter((x) => settleable.has(x.key));
  if (!mine.length) return [];

  // First Bank Received of each slip (a second one only comes if the slip
  // grew after the first) — that one carries the patient count.
  const or = [];
  for (const [p, fk] of Object.entries(CC_SETTLEMENT_FK)) {
    const ids = [...new Set(mine.filter((x) => x.key.startsWith(`${p}-`)).map((x) => x.s[fk]))];
    if (ids.length) or.push({ [fk]: { in: ids } });
  }
  const every = await prisma.clinicCcSettlement.findMany({
    where: { OR: or },
    select: { id: true, visitId: true, admissionId: true, admissionPaymentId: true, opdBalancePaymentId: true },
    orderBy: [{ receivedDate: 'asc' }, { id: 'asc' }],
  });
  const firstId = new Map();
  for (const s of every) {
    const k = ccSlipKeyOfSettlement(s);
    if (k && !firstId.has(k)) firstId.set(k, s.id);
  }

  // The slips' own Patients List rows, read over the days they were made.
  const madeAt = (s) => s.visit?.createdAt || s.admission?.createdAt || s.admissionPayment?.receivedAt || s.opdBalancePayment?.receivedAt;
  const times = mine.map((x) => new Date(madeAt(x.s)).getTime()).filter(Number.isFinite);
  const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
  const rowsByKey = new Map();
  if (times.length) {
    const lo = times.reduce((a, b) => Math.min(a, b));
    const hi = times.reduce((a, b) => Math.max(a, b));
    const slipRows = await getPatientVisits({
      fromDate: isoDay(lo - 2 * 86400000), toDate: isoDay(hi + 2 * 86400000),
      fromTime: '08:00:00', toTime: '07:59:59', paymentTypes: ['C Card'],
    });
    for (const r of slipRows) {
      const k = ccSlipKeyOfRow(r.id);
      if (!k || !settleable.has(k)) continue;
      if (!rowsByKey.has(k)) rowsByKey.set(k, []);
      rowsByKey.get(k).push(r);
    }
  }

  const r2 = (n) => Math.round(n * 100) / 100;
  const lines = [];
  for (const { s, key } of mine) {
    const bankDay = s.receivedDate.toISOString().slice(0, 10);
    const amount = r2(Number(s.receivedAmount) || 0);
    const first = firstId.get(key) === s.id;
    const base = {
      businessDay: bankDay, visitDate: bankDay, paymentType: 'C Card', balance: 0, discount: 0, adminExpense: 0,
      settlementId: s.id, ccSlipKey: key, _source: 'cc-bank',
    };
    const rows = rowsByKey.get(key) || [];
    const weights = rows.map(receivedPlusBalance);
    const total = weights.reduce((a, b) => a + b, 0);
    if (!(total > 0)) {
      lines.push({
        ...base, id: `ccbank_${s.id}`, received: amount, _patients: first ? 1 : 0,
        department: s.visit?.department || s.opdBalancePayment?.visit?.department || 'Admission', subDepartment: null, doctor: null,
      });
      continue;
    }
    let left = amount;
    rows.forEach((r, i) => {
      const part = i === rows.length - 1 ? r2(left) : r2(amount * (weights[i] / total));
      left = r2(left - part);
      lines.push({
        ...base, id: `ccbank_${s.id}_${i}`, received: part, _patients: first ? revenuePatientsOf(r) : 0,
        department: r.department, subDepartment: r.subDepartment, doctor: r.doctor,
        serialNo: r.serialNo, patientName: r.patientName,
      });
    });
  }
  return lines;
}

// The dashboard's rows with CC on the bank's day: every row of a slip Credit
// Pending can settle comes out, the Bank Received lines of [fromDate, toDate)
// go in.
async function ccRowsByBankDay(rows, { fromDate, toDate } = {}) {
  const ccKeys = [...new Set(rows.filter((r) => isRevCcType(r.paymentType)).map((r) => ccSlipKeyOfRow(r.id)).filter(Boolean))];
  const [movedKeys, lines] = await Promise.all([
    ccKeys.length ? ccSettleableKeys(ccKeys) : Promise.resolve(new Set()),
    ccBankLines({ fromDate, toDate }),
  ]);
  const left = rows.filter((r) => !movedKeys.has(ccSlipKeyOfRow(r.id)));
  return { rows: left.concat(lines), movedKeys, lines };
}

// For the One Month view, which builds its days in the browser from the
// Patients List: the slips to take out (Credit Pending keys) and the bank
// lines to add, for business days fromDate → toDate (toDate not included).
async function getRevenueDashboardCcBank({ fromDate, toDate } = {}) {
  const iso = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  if (!iso(fromDate) || !iso(toDate)) throw Object.assign(new Error('From and To dates are required'), { status: 400 });
  const rows = await getPatientVisits({ fromDate, toDate, fromTime: '08:00:00', toTime: '07:59:59', paymentTypes: ['C Card'] });
  const { movedKeys, lines } = await ccRowsByBankDay(rows, { fromDate, toDate });
  return { movedKeys: [...movedKeys], lines };
}

// ─── Revenue Dashboard (Inquiries) ───────────────────────────────────────────

// Every Revenue Dashboard view (yearly 2026-10-31, One Month 2026-11-11):
// built from the Patients List rows themselves — same rows, same Received,
// same patient count as the list — instead of their own SQL totals, which
// counted Adjust Payment slips as received and skipped cancelled slips,
// Antenatal and admission payments. Filters work like the One Month view's.
async function getRevenueDashboardFromPatientList({ period, year, month, department, subDept, consultant, paymentType, ccByBank = false }) {
  const byDay  = period === 'monthly_daily';
  const byYear = period === 'multi_year';
  const keyField = byDay ? 'date' : byYear ? 'year' : 'month';
  const rule = revenueRowRule(paymentType);
  const { paymentTypes } = rule;

  const pad = (n) => String(n).padStart(2, '0');
  const firstOf = (y, m) => `${y}-${pad(m)}-01`;
  const afterMonth = (y, m) => (m === 12 ? firstOf(y + 1, 1) : firstOf(y, m + 1));

  // Trend window for the daily view: the twelve whole months ending with the
  // current one.
  const now = new Date();
  const tf = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const trendStart = firstOf(tf.getFullYear(), tf.getMonth() + 1);
  const trendEnd   = afterMonth(now.getFullYear(), now.getMonth() + 1);

  // The daily view needs three slices of the same rows — the month's days, the
  // trend's twelve months, and the same month a year ago — so span them all in
  // one read and fold it three ways rather than walking the list three times.
  let range;
  if (byYear) range = {};
  else if (byDay) {
    range = {
      fromDate: [trendStart, firstOf(year - 1, month), firstOf(year, month)].sort()[0],
      toDate:   [trendEnd, afterMonth(year, month)].sort().pop(),
      fromTime: '08:00:00', toTime: '07:59:59',
    };
  } else {
    range = { fromDate: firstOf(year, 1), toDate: firstOf(year + 1, 1), fromTime: '08:00:00', toTime: '07:59:59' };
  }
  let rows = await getPatientVisits({ ...range, paymentTypes });
  // Revenue Dashboard only: CC on the day the bank paid (see ccRowsByBankDay).
  if (ccByBank && ccMovesToBankDay(paymentType)) {
    rows = (await ccRowsByBankDay(rows, { fromDate: range.fromDate, toDate: range.toDate })).rows;
  }

  const matches = (value, filter) => !filter || filter === 'ALL' || String(value || '').toLowerCase().includes(String(filter).toLowerCase());
  const kept = rows.filter((r) => r.businessDay && rule.keep(r)
    && matches(r.department, department) && matches(r.subDepartment, subDept) && matches(r.doctor, consultant));

  // Every row lands in exactly one mode, so Cash + Panel + CC + JazzCash +
  // Other = Total (owner, 2026-11-20 — JazzCash used to be in the Total and
  // in no mode). Other = Online, Complementary, Staff and anything else.
  const blank = (field, k) => ({
    [field]: k, totalPatients: 0, totalAmount: 0, cashPatients: 0, cashAmount: 0, panelPatients: 0, panelAmount: 0, ccPatients: 0, ccAmount: 0,
    jazzcashPatients: 0, jazzcashAmount: 0, otherPatients: 0, otherAmount: 0,
  });
  const fold = (field, keyOf, seed = []) => {
    const out = new Map(seed.map((k) => [k, blank(field, k)]));
    for (const r of kept) {
      const k = keyOf(r.businessDay);
      if (k == null) continue;
      if (!out.has(k)) out.set(k, blank(field, k));
      const b = out.get(k);
      // + its Administrative Expense line, same as Patients List's count
      const n = revenuePatientsOf(r);
      const amt = rule.amountOf(r);
      const pt = String(r.paymentType || '').toLowerCase();
      b.totalPatients += n;
      b.totalAmount += amt;
      if (pt === 'cash' || pt === 'private')                 { b.cashPatients  += n; b.cashAmount  += amt; }
      else if (pt === 'panel')                               { b.panelPatients += n; b.panelAmount += amt; }
      else if (['c card', 'cc', 'credit card'].includes(pt)) { b.ccPatients    += n; b.ccAmount    += amt; }
      else if (pt === 'jazzcash' || pt === 'jazz cash')      { b.jazzcashPatients += n; b.jazzcashAmount += amt; }
      else                                                   { b.otherPatients += n; b.otherAmount += amt; }
    }
    return out;
  };

  let data;
  if (byDay) {
    const daysInMonth = new Date(year, month, 0).getDate();
    const seed = Array.from({ length: daysInMonth }, (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`);
    const ym = `${year}-${pad(month)}`;
    data = [...fold('date', (d) => (d.slice(0, 7) === ym ? d : null), seed).values()]
      .sort((a, b) => a.date.localeCompare(b.date));
  } else {
    const seed = byYear ? [] : Array.from({ length: 12 }, (_, i) => i + 1);
    data = [...fold(keyField, (d) => Number(byYear ? d.slice(0, 4) : d.slice(5, 7)), seed).values()]
      .sort((a, b) => a[keyField] - b[keyField]);
  }

  const totalPatients = data.reduce((s, d) => s + d.totalPatients, 0);
  const totalAmount   = data.reduce((s, d) => s + d.totalAmount, 0);
  const daysWithData  = data.filter((d) => d.totalPatients > 0).length;
  const dailyAvg      = daysWithData > 0 ? totalAmount / daysWithData : 0;

  const MN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  let prognosis = 0, lastYearAmount = 0, trendData;

  if (byDay) {
    prognosis = dailyAvg * new Date(year, month, 0).getDate();
    const ly = `${year - 1}-${pad(month)}`;
    lastYearAmount = kept.reduce((s, r) => s + (r.businessDay.slice(0, 7) === ly ? rule.amountOf(r) : 0), 0);
    trendData = [...fold('key', (d) => (d >= trendStart && d < trendEnd ? d.slice(0, 7) : null)).values()]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((b) => ({ label: `${MN[Number(b.key.slice(5, 7)) - 1]} ${b.key.slice(0, 4)}`, totalPatients: b.totalPatients, totalAmount: b.totalAmount }));
  } else {
    // Revenue Trend = the same buckets (months of this year up to now, or
    // every year), so the chart reads the same numbers as the grid.
    trendData = data
      .filter((d) => byYear || year < now.getFullYear() || d.month <= now.getMonth() + 1)
      .map((d) => ({ label: byYear ? String(d.year) : `${MN[d.month - 1]} ${year}`, totalPatients: d.totalPatients, totalAmount: d.totalAmount }));
  }

  return { period, year, month, data, summary: { totalPatients, totalAmount, dailyAvg, prognosis, lastYearAmount, daysWithData }, trendData };
}

// Legacy monthly engine — its own SQL over PatientVisit, ClinicOpdVisit,
// ClinicAdmission and ClinicAdmissionPayment, with rules of its own (cancelled
// PatientVisit rows dropped, Administrative Expense never counted as a
// patient), which is why its totals drifted from the Patients List. Kept here
// unrouted so getRevenueDashboard below can fall back to it by flipping one
// line; delete once the Patients-List numbers have been signed off.
async function getRevenueDashboardMonthlyLegacy({ period, year, month, department, subDept, consultant, paymentType }) {
  // ── PatientVisit WHERE ────────────────────────────────────────────────────
  // Cancelled slips revenue dashboard mein NAHI aayengi (case-insensitive, dono spellings).
  const pvConds  = [`LOWER("paymentType") NOT IN ('canceled','cancelled')`];
  const pvParams = [];
  if (department && department !== 'ALL') { pvParams.push(department);             pvConds.push(`department ILIKE $${pvParams.length}`); }
  if (subDept    && subDept    !== 'ALL') { pvParams.push(subDept);                pvConds.push(`"subDepartment" ILIKE $${pvParams.length}`); }
  if (consultant && consultant !== 'ALL') { pvParams.push(consultant);             pvConds.push(`doctor ILIKE $${pvParams.length}`); }
  if (paymentType && paymentType !== 'ALL') { pvParams.push(paymentType);          pvConds.push(`"paymentType" = $${pvParams.length}`); }
  const pvWhere = pvConds.join(' AND ');

  // ── ClinicOpdVisit WHERE ──────────────────────────────────────────────────
  // Cancelled slips ka patient dashboard mein dikhta rehta hai (count nahi ghatta) —
  // sirf uska amount contribution 0 kar dete hain (OV_AMT fragment neeche).
  const ovConds  = [];
  const ovParams = [];
  if (department && department !== 'ALL') { ovParams.push(department);             ovConds.push(`department ILIKE $${ovParams.length}`); }
  if (subDept    && subDept    !== 'ALL') { ovParams.push(subDept);                ovConds.push(`EXISTS (SELECT 1 FROM "ClinicOpdVisitDoctor" cod JOIN "ClinicSubDepartment" sd ON sd.id = cod."subDeptId" WHERE cod."visitId" = "ClinicOpdVisit".id AND sd.name ILIKE $${ovParams.length})`); }
  if (consultant && consultant !== 'ALL') { ovParams.push(consultant);             ovConds.push(`EXISTS (SELECT 1 FROM "ClinicOpdVisitDoctor" cod JOIN "ClinicDoctor" d ON d.id = cod."doctorId" WHERE cod."visitId" = "ClinicOpdVisit".id AND d.name ILIKE $${ovParams.length})`); }
  if (paymentType && paymentType !== 'ALL') { ovParams.push(paymentType.toLowerCase()); ovConds.push(`LOWER("paymentType") = $${ovParams.length}`); }
  const ovWhere = ovConds.length > 0 ? ovConds.join(' AND ') : 'TRUE';

  // ── ClinicAdmission WHERE ─────────────────────────────────────────────────
  // Advance payment taken at admission is real revenue — but for any
  // admission that was migrated from the legacy system, that same money is
  // *already* sitting in PatientVisit as a department='ADMISSION' row (the
  // legacy import synced it there). Counting it again here double-counts —
  // confirmed on 2-Jul-2026: 44 of 47 same-day admissions had a matching
  // PatientVisit ADMISSION row for the exact same amount. Only admissions
  // with NO such PatientVisit row (created directly in the new system, never
  // migrated) genuinely need this table as their revenue source.
  // Admission rows have no real department/sub-dept — they're always treated
  // as the "Admission" department; paymentType maps onto patientCategory
  // (private=Cash, cc=C Card, etc.).
  const ADM_PAYTYPE_MAP = { cash: 'private', staff: 'staff', panel: 'panel', complementary: 'complementary', 'c card': 'cc' };
  const admConds  = [`NOT ${ADMISSION_IS_EXCEL_ROW}`];
  const admParams = [];
  if (department && department !== 'ALL') { admParams.push(department);           admConds.push(`'Admission' ILIKE $${admParams.length}`); }
  if (subDept    && subDept    !== 'ALL') { admConds.push('FALSE'); } // admission has no sub-department
  if (consultant && consultant !== 'ALL') { admParams.push(consultant);           admConds.push(`EXISTS (SELECT 1 FROM "ClinicDoctor" d WHERE d.id = "ClinicAdmission"."consultantId" AND d.name ILIKE $${admParams.length})`); }
  if (paymentType && paymentType !== 'ALL') {
    const mapped = ADM_PAYTYPE_MAP[paymentType.toLowerCase()];
    if (mapped) { admParams.push(mapped); admConds.push(`"patientCategory" = $${admParams.length}`); }
    else { admConds.push('FALSE'); }
  }
  const admWhere = admConds.join(' AND ');

  // ── ClinicAdmissionPayment WHERE (Receiving against Admission) ───────────
  // Later top-up payments count as revenue on the day they're actually
  // RECEIVED (not the original admission day) — but don't count as an extra
  // "patient" since it's the same admission, not a new one.
  const admPayConds  = [`NOT ${PAYMENT_IS_EXCEL_ROW}`];
  const admPayParams = [];
  if (department && department !== 'ALL') { admPayParams.push(department); admPayConds.push(`'Admission' ILIKE $${admPayParams.length}`); }
  if (subDept    && subDept    !== 'ALL') { admPayConds.push('FALSE'); }
  if (consultant && consultant !== 'ALL') { admPayParams.push(consultant); admPayConds.push(`EXISTS (SELECT 1 FROM "ClinicAdmission" a JOIN "ClinicDoctor" d ON d.id = a."consultantId" WHERE a.id = "ClinicAdmissionPayment"."admissionId" AND d.name ILIKE $${admPayParams.length})`); }
  if (paymentType && paymentType !== 'ALL') {
    const ptl = paymentType.toLowerCase();
    const mapped = ptl === 'cash' ? 'cash' : (ptl === 'c card' || ptl === 'cc' ? 'cc' : (ptl === 'jazzcash' || ptl === 'online' ? ptl : null));
    if (mapped) { admPayParams.push(mapped); admPayConds.push(`"paymentType" = $${admPayParams.length}`); }
    else { admPayConds.push('FALSE'); }
  }
  const admPayWhere = admPayConds.join(' AND ');

  // ── Business day (hospital day) ───────────────────────────────────────────
  // Hospital ka din subah 8:00 AM se shuru ho kar agle din 7:59:59 AM tak chalta hai,
  // aur wo START waale din ke naam se count hota hai. To kisi visit ka business date =
  // DATE(timestamp - 8 hours). e.g. 3 July 07:59 AM → 2 July; 3 July 08:00 AM → 3 July.
  //   PatientVisit: visitDate (date) + visitTime (text "HH:MM") ko jodo, phir 8h ghatao.
  //                 time null/blank ho to midday maan lo taake apne hi visitDate par rahe.
  //   ClinicOpdVisit: createdAt timestamp se seedha 8h ghatao.
  const PV_BIZ      = `(("visitDate" + COALESCE(NULLIF("visitTime",'')::time, '12:00'::time)) - INTERVAL '8 hours')::date`;
  // createdAt / receivedAt are stored in UTC — PKT is +5h, the business
  // day starts at 08:00 PKT, so the date is (UTC + 5h − 8h) = UTC − 3h.
  // (Legacy PatientVisit date + typed time is already PKT: − 8h.)
  const OV_BIZ      = `("createdAt" - INTERVAL '3 hours')::date`;
  const ADM_BIZ     = `("createdAt" - INTERVAL '3 hours')::date`;
  const ADM_PAY_BIZ = `("receivedAt" - INTERVAL '3 hours')::date`;

  // Cancelled ClinicOpdVisit rows: patient still counts (COUNT(*) untouched), amount is 0.
  // A slip that's been refunded (Slip Refund) still shows its full/gross
  // Received amount here, deliberately NOT net of refund — refund is a
  // separate concern tracked on the slip itself, not something this
  // dashboard's revenue figures subtract.
  const OV_AMT = `(CASE WHEN LOWER(COALESCE(status,'')) IN ('canceled','cancelled') THEN 0 ELSE receive END)`;

  // ── Helper: aggregate row → object ───────────────────────────────────────
  // Same five modes as the live dashboard (2026-11-20): Other is whatever
  // isn't Cash / Panel / CC / JazzCash, so the modes add up to the Total.
  const toObj = (r, keyField) => {
    const o = {
      [keyField]:    r[keyField],
      totalPatients: Number(r.totalPatients),
      totalAmount:   Number(r.totalAmount),
      cashPatients:  Number(r.cashPatients),
      cashAmount:    Number(r.cashAmount),
      panelPatients: Number(r.panelPatients),
      panelAmount:   Number(r.panelAmount),
      ccPatients:    Number(r.ccPatients),
      ccAmount:      Number(r.ccAmount),
      jazzcashPatients: Number(r.jazzcashPatients || 0),
      jazzcashAmount:   Number(r.jazzcashAmount || 0),
    };
    o.otherPatients = o.totalPatients - o.cashPatients - o.panelPatients - o.ccPatients - o.jazzcashPatients;
    o.otherAmount = o.totalAmount - o.cashAmount - o.panelAmount - o.ccAmount - o.jazzcashAmount;
    return o;
  };

  // ── Helper: merge two maps by key ─────────────────────────────────────────
  const mergeMap = (pvMap, ovMap, keyField) => {
    const keys = new Set([...Object.keys(pvMap), ...Object.keys(ovMap)]);
    const out  = {};
    for (const k of keys) {
      const a = pvMap[k] || {}, b = ovMap[k] || {};
      out[k] = {
        [keyField]:    a[keyField] ?? b[keyField],
        totalPatients: (a.totalPatients||0) + (b.totalPatients||0),
        totalAmount:   (a.totalAmount  ||0) + (b.totalAmount  ||0),
        cashPatients:  (a.cashPatients ||0) + (b.cashPatients ||0),
        cashAmount:    (a.cashAmount   ||0) + (b.cashAmount   ||0),
        panelPatients: (a.panelPatients||0) + (b.panelPatients||0),
        panelAmount:   (a.panelAmount  ||0) + (b.panelAmount  ||0),
        ccPatients:    (a.ccPatients   ||0) + (b.ccPatients   ||0),
        ccAmount:      (a.ccAmount     ||0) + (b.ccAmount     ||0),
        jazzcashPatients: (a.jazzcashPatients||0) + (b.jazzcashPatients||0),
        jazzcashAmount:   (a.jazzcashAmount  ||0) + (b.jazzcashAmount  ||0),
        otherPatients: (a.otherPatients||0) + (b.otherPatients||0),
        otherAmount:   (a.otherAmount  ||0) + (b.otherAmount  ||0),
      };
    }
    return out;
  };

  // ── SQL fragments shared across periods ───────────────────────────────────
  // Gross Received throughout — deliberately not net of refund, see OV_AMT.
  const pvAggCols = `
    COUNT(*)::int AS "totalPatients",
    COALESCE(SUM(received),0) AS "totalAmount",
    COUNT(*) FILTER (WHERE "paymentType" = 'Cash')::int  AS "cashPatients",
    COALESCE(SUM(received) FILTER (WHERE "paymentType" = 'Cash'),0)  AS "cashAmount",
    COUNT(*) FILTER (WHERE "paymentType" = 'Panel')::int AS "panelPatients",
    COALESCE(SUM(received) FILTER (WHERE "paymentType" = 'Panel'),0) AS "panelAmount",
    COUNT(*) FILTER (WHERE "paymentType" = 'C Card')::int AS "ccPatients",
    COALESCE(SUM(received) FILTER (WHERE "paymentType" = 'C Card'),0) AS "ccAmount",
    COUNT(*) FILTER (WHERE "paymentType" ILIKE 'jazz%')::int AS "jazzcashPatients",
    COALESCE(SUM(received) FILTER (WHERE "paymentType" ILIKE 'jazz%'),0) AS "jazzcashAmount"`;

  const ovAggCols = `
    COUNT(*)::int AS "totalPatients",
    COALESCE(SUM(${OV_AMT}),0) AS "totalAmount",
    COUNT(*) FILTER (WHERE LOWER("paymentType") = 'cash')::int  AS "cashPatients",
    COALESCE(SUM(${OV_AMT}) FILTER (WHERE LOWER("paymentType") = 'cash'),0)  AS "cashAmount",
    COUNT(*) FILTER (WHERE LOWER("paymentType") = 'panel')::int AS "panelPatients",
    COALESCE(SUM(${OV_AMT}) FILTER (WHERE LOWER("paymentType") = 'panel'),0) AS "panelAmount",
    COUNT(*) FILTER (WHERE LOWER("paymentType") IN ('c card','cc','credit card'))::int AS "ccPatients",
    COALESCE(SUM(${OV_AMT}) FILTER (WHERE LOWER("paymentType") IN ('c card','cc','credit card')),0) AS "ccAmount",
    COUNT(*) FILTER (WHERE LOWER("paymentType") = 'jazzcash')::int AS "jazzcashPatients",
    COALESCE(SUM(${OV_AMT}) FILTER (WHERE LOWER("paymentType") = 'jazzcash'),0) AS "jazzcashAmount"`;

  const admAggCols = `
    COUNT(*)::int AS "totalPatients",
    COALESCE(SUM("advancePayment"),0) AS "totalAmount",
    COUNT(*) FILTER (WHERE "patientCategory" = 'private')::int AS "cashPatients",
    COALESCE(SUM("advancePayment") FILTER (WHERE "patientCategory" = 'private'),0) AS "cashAmount",
    COUNT(*) FILTER (WHERE "patientCategory" = 'panel')::int AS "panelPatients",
    COALESCE(SUM("advancePayment") FILTER (WHERE "patientCategory" = 'panel'),0) AS "panelAmount",
    COUNT(*) FILTER (WHERE "patientCategory" = 'cc')::int AS "ccPatients",
    COALESCE(SUM("advancePayment") FILTER (WHERE "patientCategory" = 'cc'),0) AS "ccAmount",
    COUNT(*) FILTER (WHERE "patientCategory" = 'jazzcash')::int AS "jazzcashPatients",
    COALESCE(SUM("advancePayment") FILTER (WHERE "patientCategory" = 'jazzcash'),0) AS "jazzcashAmount"`;

  // Receiving-against-Admission payments: amount only, never counted as a patient.
  const admPayAggCols = `
    0::int AS "totalPatients",
    COALESCE(SUM(amount),0) AS "totalAmount",
    0::int AS "cashPatients",
    COALESCE(SUM(amount) FILTER (WHERE "paymentType" = 'cash'),0) AS "cashAmount",
    0::int AS "panelPatients",
    0::numeric AS "panelAmount",
    0::int AS "ccPatients",
    COALESCE(SUM(amount) FILTER (WHERE "paymentType" = 'cc'),0) AS "ccAmount",
    0::int AS "jazzcashPatients",
    COALESCE(SUM(amount) FILTER (WHERE "paymentType" = 'jazzcash'),0) AS "jazzcashAmount"`;

  let data = [];

  if (period === 'monthly_daily') {
    const daysInMonth = new Date(year, month, 0).getDate();
    const startDate   = `${year}-${String(month).padStart(2,'0')}-01`;
    const endDate     = `${year}-${String(month).padStart(2,'0')}-${String(daysInMonth).padStart(2,'0')}`;

    const pvP = [...pvParams, startDate, endDate];
    const pvSi = pvParams.length + 1, pvEi = pvParams.length + 2;
    const pvRows = await prisma.$queryRawUnsafe(`
      SELECT ${PV_BIZ}::text AS date, ${pvAggCols}
      FROM "PatientVisit"
      WHERE ${pvWhere} AND ${PV_BIZ} >= $${pvSi}::date AND ${PV_BIZ} <= $${pvEi}::date
      GROUP BY ${PV_BIZ} ORDER BY ${PV_BIZ}
    `, ...pvP);

    const ovP = [...ovParams, startDate, endDate];
    const ovSi = ovParams.length + 1, ovEi = ovParams.length + 2;
    const ovRows = await prisma.$queryRawUnsafe(`
      SELECT ${OV_BIZ}::text AS date, ${ovAggCols}
      FROM "ClinicOpdVisit"
      WHERE ${ovWhere} AND ${OV_BIZ} >= $${ovSi}::date AND ${OV_BIZ} <= $${ovEi}::date
      GROUP BY ${OV_BIZ} ORDER BY date
    `, ...ovP);

    const admP = [...admParams, startDate, endDate];
    const admSi = admParams.length + 1, admEi = admParams.length + 2;
    const admRows = await prisma.$queryRawUnsafe(`
      SELECT ${ADM_BIZ}::text AS date, ${admAggCols}
      FROM "ClinicAdmission"
      WHERE ${admWhere} AND ${ADM_BIZ} >= $${admSi}::date AND ${ADM_BIZ} <= $${admEi}::date
      GROUP BY ${ADM_BIZ} ORDER BY date
    `, ...admP);

    const admPayP = [...admPayParams, startDate, endDate];
    const admPaySi = admPayParams.length + 1, admPayEi = admPayParams.length + 2;
    const admPayRows = await prisma.$queryRawUnsafe(`
      SELECT ${ADM_PAY_BIZ}::text AS date, ${admPayAggCols}
      FROM "ClinicAdmissionPayment"
      WHERE ${admPayWhere} AND ${ADM_PAY_BIZ} >= $${admPaySi}::date AND ${ADM_PAY_BIZ} <= $${admPayEi}::date
      GROUP BY ${ADM_PAY_BIZ} ORDER BY date
    `, ...admPayP);

    const pvMap = {}, ovMap = {}, admMap = {}, admPayMap = {};
    for (const r of pvRows) pvMap[r.date] = toObj(r, 'date');
    for (const r of ovRows) ovMap[r.date] = toObj(r, 'date');
    for (const r of admRows) admMap[r.date] = toObj(r, 'date');
    for (const r of admPayRows) admPayMap[r.date] = toObj(r, 'date');

    const merged = mergeMap(mergeMap(mergeMap(pvMap, ovMap, 'date'), admMap, 'date'), admPayMap, 'date');
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      if (!merged[key]) merged[key] = { date: key, totalPatients:0, totalAmount:0, cashPatients:0, cashAmount:0, panelPatients:0, panelAmount:0, ccPatients:0, ccAmount:0 };
    }
    data = Object.values(merged).sort((a,b) => a.date.localeCompare(b.date));
  }

  const totalPatients = data.reduce((s,d) => s + d.totalPatients, 0);
  const totalAmount   = data.reduce((s,d) => s + d.totalAmount,   0);
  const daysWithData  = data.filter(d => d.totalPatients > 0).length;
  const dailyAvg      = daysWithData > 0 ? totalAmount / daysWithData : 0;
  const daysInMonth   = new Date(year, month, 0).getDate();
  const prognosis     = period === 'monthly_daily' ? dailyAvg * daysInMonth : 0;

  // Last year same month
  let lastYearAmount = 0;
  if (period === 'monthly_daily') {
    const dim2    = new Date(year-1, month, 0).getDate();
    const lyStart = `${year-1}-${String(month).padStart(2,'0')}-01`;
    const lyEnd   = `${year-1}-${String(month).padStart(2,'0')}-${String(dim2).padStart(2,'0')}`;
    const pvLyP   = [...pvParams, lyStart, lyEnd];
    const pvLySi  = pvParams.length + 1, pvLyEi = pvParams.length + 2;
    const ovLyP   = [...ovParams, lyStart, lyEnd];
    const ovLySi  = ovParams.length + 1, ovLyEi = ovParams.length + 2;
    const admLyP  = [...admParams, lyStart, lyEnd];
    const admLySi = admParams.length + 1, admLyEi = admParams.length + 2;
    const admPayLyP  = [...admPayParams, lyStart, lyEnd];
    const admPayLySi = admPayParams.length + 1, admPayLyEi = admPayParams.length + 2;
    const [pvLy, ovLy, admLy, admPayLy] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT COALESCE(SUM(received),0) AS total FROM "PatientVisit" WHERE ${pvWhere} AND ${PV_BIZ} >= $${pvLySi}::date AND ${PV_BIZ} <= $${pvLyEi}::date`, ...pvLyP),
      prisma.$queryRawUnsafe(`SELECT COALESCE(SUM(${OV_AMT}),0) AS total FROM "ClinicOpdVisit" WHERE ${ovWhere} AND ${OV_BIZ} >= $${ovLySi}::date AND ${OV_BIZ} <= $${ovLyEi}::date`, ...ovLyP),
      prisma.$queryRawUnsafe(`SELECT COALESCE(SUM("advancePayment"),0) AS total FROM "ClinicAdmission" WHERE ${admWhere} AND ${ADM_BIZ} >= $${admLySi}::date AND ${ADM_BIZ} <= $${admLyEi}::date`, ...admLyP),
      prisma.$queryRawUnsafe(`SELECT COALESCE(SUM(amount),0) AS total FROM "ClinicAdmissionPayment" WHERE ${admPayWhere} AND ${ADM_PAY_BIZ} >= $${admPayLySi}::date AND ${ADM_PAY_BIZ} <= $${admPayLyEi}::date`, ...admPayLyP),
    ]);
    lastYearAmount = Number(pvLy[0]?.total||0) + Number(ovLy[0]?.total||0) + Number(admLy[0]?.total||0) + Number(admPayLy[0]?.total||0);
  }

  // Trend: last 12 months (all three sources)
  const [pvTrend, ovTrend, admTrend, admPayTrend] = await Promise.all([
    prisma.$queryRawUnsafe(`
      SELECT EXTRACT(YEAR FROM ${PV_BIZ})::int AS year, EXTRACT(MONTH FROM ${PV_BIZ})::int AS month,
        COUNT(*)::int AS "totalPatients", COALESCE(SUM(received),0) AS "totalAmount"
      FROM "PatientVisit"
      WHERE ${pvWhere} AND ${PV_BIZ} >= (CURRENT_DATE - INTERVAL '12 months')
      GROUP BY EXTRACT(YEAR FROM ${PV_BIZ}), EXTRACT(MONTH FROM ${PV_BIZ}) ORDER BY year, month
    `, ...pvParams),
    prisma.$queryRawUnsafe(`
      SELECT EXTRACT(YEAR FROM ${OV_BIZ})::int AS year, EXTRACT(MONTH FROM ${OV_BIZ})::int AS month,
        COUNT(*)::int AS "totalPatients", COALESCE(SUM(${OV_AMT}),0) AS "totalAmount"
      FROM "ClinicOpdVisit"
      WHERE ${ovWhere} AND ${OV_BIZ} >= (CURRENT_DATE - INTERVAL '12 months')
      GROUP BY EXTRACT(YEAR FROM ${OV_BIZ}), EXTRACT(MONTH FROM ${OV_BIZ}) ORDER BY year, month
    `, ...ovParams),
    prisma.$queryRawUnsafe(`
      SELECT EXTRACT(YEAR FROM ${ADM_BIZ})::int AS year, EXTRACT(MONTH FROM ${ADM_BIZ})::int AS month,
        COUNT(*)::int AS "totalPatients", COALESCE(SUM("advancePayment"),0) AS "totalAmount"
      FROM "ClinicAdmission"
      WHERE ${admWhere} AND ${ADM_BIZ} >= (CURRENT_DATE - INTERVAL '12 months')
      GROUP BY EXTRACT(YEAR FROM ${ADM_BIZ}), EXTRACT(MONTH FROM ${ADM_BIZ}) ORDER BY year, month
    `, ...admParams),
    prisma.$queryRawUnsafe(`
      SELECT EXTRACT(YEAR FROM ${ADM_PAY_BIZ})::int AS year, EXTRACT(MONTH FROM ${ADM_PAY_BIZ})::int AS month,
        0::int AS "totalPatients", COALESCE(SUM(amount),0) AS "totalAmount"
      FROM "ClinicAdmissionPayment"
      WHERE ${admPayWhere} AND ${ADM_PAY_BIZ} >= (CURRENT_DATE - INTERVAL '12 months')
      GROUP BY EXTRACT(YEAR FROM ${ADM_PAY_BIZ}), EXTRACT(MONTH FROM ${ADM_PAY_BIZ}) ORDER BY year, month
    `, ...admPayParams),
  ]);

  const trendMap = {};
  for (const r of pvTrend) { const k = `${r.year}-${r.month}`; trendMap[k] = { year: r.year, month: r.month, totalPatients: Number(r.totalPatients), totalAmount: Number(r.totalAmount) }; }
  for (const r of [...ovTrend, ...admTrend, ...admPayTrend]) {
    const k = `${r.year}-${r.month}`;
    if (trendMap[k]) { trendMap[k].totalPatients += Number(r.totalPatients); trendMap[k].totalAmount += Number(r.totalAmount); }
    else trendMap[k] = { year: r.year, month: r.month, totalPatients: Number(r.totalPatients), totalAmount: Number(r.totalAmount) };
  }

  const MN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const trendData = Object.values(trendMap)
    .sort((a,b) => a.year !== b.year ? a.year - b.year : a.month - b.month)
    .map(r => ({ label: `${MN[r.month-1]} ${r.year}`, totalPatients: r.totalPatients, totalAmount: r.totalAmount }));

  return { period, year, month, data, summary: { totalPatients, totalAmount, dailyAvg, prognosis, lastYearAmount, daysWithData }, trendData };
}

// ccByBank: CC on the day the bank paid — the Revenue Dashboard's own route
// only; Accounts Inquiry calls this without it.
async function getRevenueDashboard({ period, year, month, department, subDept, consultant, paymentType, ccByBank = false }) {
  year   = parseInt(year)  || new Date().getFullYear();
  month  = parseInt(month) || (new Date().getMonth() + 1);
  period = period || 'monthly_daily';
  const args = { period, year, month, department, subDept, consultant, paymentType, ccByBank };

  // Every view reads the Patients List, so the dashboard and the list can
  // never disagree. To put the daily view back on its old SQL, swap the line
  // below for: if (period === 'monthly_daily') return getRevenueDashboardMonthlyLegacy(args);
  return getRevenueDashboardFromPatientList(args);
}

// ─── Inquiries > Daily Department Statement (Revenue Dashboard day double-click) ──
// Same "Department wise Patients" source data as the calendar cells themselves
// (PatientVisit + ClinicOpdVisit + ClinicAdmission + ClinicAdmissionPayment,
// same business-day boundary), just grouped by department for one single day
// instead of by day for a whole period.
function canonicalRevenueDept(raw) {
  const u = (raw || '').trim().toUpperCase();
  if (!u) return 'Unknown';
  if (u.includes('EMERGENCY') || u.includes('CHEST PAIN')) return 'EMR & Chest Pain Clinic';
  if (u.includes('CONSULTANT')) return 'Consultant OPD';
  if (u.includes('GENERAL OPD')) return 'General OPD';
  if (u.includes('LAB')) return 'Laboratory';
  if (u.includes('ULTRA') || u === 'US') return 'Ultrasound';
  if (u.includes('X-RAY') || u.includes('XRAY') || u.includes('RADIOLOGY') || u.includes('C.T.') || u.includes('MRI')) return 'X-Ray & C.T. Scan/M.R.I';
  if (u.includes('BLOOD')) return 'Blood Bank';
  if (u.includes('MISC')) return 'Miscellaneous';
  if (u.includes('DENTAL')) return 'Dental OPD';
  if (u.includes('THERAPY')) return 'Therapy';
  if (u.includes('AMBULANCE')) return 'Ambulance';
  if (u.includes('ADMISSION')) return 'Admission';
  return raw.trim();
}

async function getDailyDepartmentStatement(date) {
  if (!date) throw Object.assign(new Error('Date is required'), { status: 400 });

  // Hospital business day: 8:00 AM to 7:59:59 AM next day, named for the
  // START day — same offset used by the Revenue Dashboard's own calendar
  // so this modal's totals reconcile with the cell the user double-clicked.
  const PV_BIZ      = `(("visitDate" + COALESCE(NULLIF("visitTime",'')::time, '12:00'::time)) - INTERVAL '8 hours')::date`;
  // createdAt / receivedAt are stored in UTC — PKT is +5h, the business
  // day starts at 08:00 PKT, so the date is (UTC + 5h − 8h) = UTC − 3h.
  // (Legacy PatientVisit date + typed time is already PKT: − 8h.)
  const OV_BIZ      = `("createdAt" - INTERVAL '3 hours')::date`;
  const ADM_BIZ     = `("createdAt" - INTERVAL '3 hours')::date`;
  const ADM_PAY_BIZ = `("receivedAt" - INTERVAL '3 hours')::date`;
  const ANT_BIZ     = `("createdAt" - INTERVAL '3 hours')::date`;
  // Cancelled ClinicOpdVisit rows: patient + cancel count still increment, amount/discount don't.
  const OV_CANCELLED = `LOWER(COALESCE(status,'')) IN ('canceled','cancelled')`;

  // Same double-count guard as getRevenueDashboard: a legacy-migrated
  // admission's advance/top-up payments are already sitting in PatientVisit
  // as department='ADMISSION' rows (both the count AND the amount) —
  // confirmed on 2-Jul-2026 (44 of 47 same-day admissions had a matching
  // PatientVisit row for the exact same amount). Skip both COUNT and SUM for
  // any admission that already has one, so this modal doesn't count the same
  // patient/amount twice.
  const ADM_NOT_MIGRATED = `NOT ${ADMISSION_IS_EXCEL_ROW}`;
  const ADM_PAY_NOT_MIGRATED = `NOT ${PAYMENT_IS_EXCEL_ROW}`;

  const [pvRows, ovRows, admRow, admPayRow, antRow] = await Promise.all([
    prisma.$queryRawUnsafe(`
      SELECT department,
        COUNT(*)::int AS count,
        COALESCE(SUM(received),0) AS amount,
        COALESCE(SUM(COALESCE(discount,0)),0) AS discount,
        0::int AS cancel
      FROM "PatientVisit"
      WHERE ${PV_BIZ} = $1::date
      GROUP BY department
    `, date),
    prisma.$queryRawUnsafe(`
      SELECT department,
        COUNT(*)::int AS count,
        COALESCE(SUM(CASE WHEN ${OV_CANCELLED} THEN 0 ELSE receive END),0) AS amount,
        COALESCE(SUM(CASE WHEN ${OV_CANCELLED} THEN 0 ELSE COALESCE(discount,0) END),0) AS discount,
        COUNT(*) FILTER (WHERE ${OV_CANCELLED})::int AS cancel
      FROM "ClinicOpdVisit"
      WHERE ${OV_BIZ} = $1::date
      GROUP BY department
    `, date),
    prisma.$queryRawUnsafe(`
      SELECT
        COUNT(*)::int AS count,
        COALESCE(SUM("advancePayment"),0) AS amount,
        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancel
      FROM "ClinicAdmission"
      WHERE ${ADM_BIZ} = $1::date AND ${ADM_NOT_MIGRATED}
    `, date),
    prisma.$queryRawUnsafe(`
      SELECT COALESCE(SUM(amount),0) AS amount
      FROM "ClinicAdmissionPayment"
      WHERE ${ADM_PAY_BIZ} = $1::date AND ${ADM_PAY_NOT_MIGRATED}
    `, date),
    prisma.$queryRawUnsafe(`
      SELECT
        COUNT(*)::int AS count,
        COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 0 ELSE amount END),0) AS amount,
        COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancel
      FROM "ClinicAntenatal"
      WHERE ${ANT_BIZ} = $1::date
    `, date),
  ]);

  const map = new Map();
  function bump(deptRaw, count, amount, discount, cancel) {
    const key = canonicalRevenueDept(deptRaw);
    if (!map.has(key)) map.set(key, { department: key, count: 0, amount: 0, discount: 0, cancel: 0 });
    const e = map.get(key);
    e.count += Number(count) || 0;
    e.amount += Number(amount) || 0;
    e.discount += Number(discount) || 0;
    e.cancel += Number(cancel) || 0;
  }

  for (const r of pvRows) bump(r.department, r.count, r.amount, r.discount, r.cancel);
  for (const r of ovRows) bump(r.department, r.count, r.amount, r.discount, r.cancel);
  const adm = admRow[0];
  if (adm && (Number(adm.count) > 0)) bump('Admission', adm.count, adm.amount, 0, adm.cancel);
  const admPay = admPayRow[0];
  if (admPay && Number(admPay.amount) > 0) bump('Admission', 0, admPay.amount, 0, 0);
  const ant = antRow[0];
  if (ant && Number(ant.count) > 0) bump('Antenatal', ant.count, ant.amount, 0, ant.cancel);

  const rows = [...map.values()].sort((a, b) => a.department.localeCompare(b.department));
  const total = rows.reduce((s, r) => ({
    count: s.count + r.count, amount: s.amount + r.amount, discount: s.discount + r.discount, cancel: s.cancel + r.cancel,
  }), { count: 0, amount: 0, discount: 0, cancel: 0 });

  return { date, rows, total, netReceived: total.amount };
}

// Revenue Dashboard day popup — built from that business day's Patients
// List rows themselves (same rows, same Received, same patient count), so
// the popup, the calendar cell and the Patients List always agree. Grouped
// by the same canonical department names as before.
// paymentType = the dashboard's radio (Cash / Panel / …; 'ALL' or empty =
// every type) — same Patients List filter the calendar itself uses.
// ccByBank: the dashboard's popup — CC on the day the bank paid, like its cells.
async function getDailyStatementFromPatientList(date, paymentType, { ccByBank = false } = {}) {
  if (!date) throw Object.assign(new Error('Date is required'), { status: 400 });
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const nextDay = next.toISOString().slice(0, 10);
  const rule = revenueRowRule(paymentType);
  let all = await getPatientVisits({ fromDate: date, toDate: nextDay, fromTime: '08:00:00', toTime: '07:59:59', paymentTypes: rule.paymentTypes });
  if (ccByBank && ccMovesToBankDay(paymentType)) all = (await ccRowsByBankDay(all, { fromDate: date, toDate: nextDay })).rows;
  const rows = all.filter(rule.keep);
  const map = new Map();
  for (const r of rows) {
    const key = r._source === 'antenatal' ? 'Antenatal' : canonicalRevenueDept(r.department || (r._source === 'admission' || r._source === 'admission-payment' ? 'Admission' : ''));
    if (!map.has(key)) map.set(key, { department: key, count: 0, amount: 0, discount: 0, cancel: 0 });
    const e = map.get(key);
    // + its Administrative Expense line — Patients List counts that line too
    e.count += revenuePatientsOf(r);
    e.amount += rule.amountOf(r);
    e.discount += Number(r.discount) || 0;
    if (r.cancelled) e.cancel += 1;
  }
  const out = [...map.values()].sort((a, b) => a.department.localeCompare(b.department));
  const total = out.reduce((s, r) => ({
    count: s.count + r.count, amount: s.amount + r.amount, discount: s.discount + r.discount, cancel: s.cancel + r.cancel,
  }), { count: 0, amount: 0, discount: 0, cancel: 0 });
  return { date, rows: out, total, netReceived: total.amount };
}

async function getBalanceSlips() {
  // Every slip with money still owed, admitted or walk-in, any department
  // (owner, 2026-11-12). Left out: cancelled slips; panel slips (the company
  // pays the balance, not the patient); Adjust Payment slips (their amount is
  // charged in the admission's bill, so taking it here would charge twice).
  // Status is saved as 'cancelled' — the old 'CANCELED' check never matched.
  const rows = await prisma.$queryRaw`
    SELECT id, "serialNo", "patientType", "patientName", "totalAmount", receive, "createdAt", department
    FROM "ClinicOpdVisit"
    WHERE "totalAmount" > receive AND "totalAmount" > 0
      AND LOWER(COALESCE(status, '')) NOT IN ('canceled', 'cancelled')
      AND LOWER(COALESCE("paymentType", '')) <> 'panel'
      AND NOT ("admitPatient" AND "adjustPayment")
    ORDER BY "createdAt" DESC
  `;
  return rows.map(r => ({
    id:          Number(r.id),
    serialNo:    r.serialNo,
    patientType: r.patientType,
    patientName: r.patientName,
    totalAmount: Number(r.totalAmount),
    receive:     Number(r.receive),
    balance:     Number(r.totalAmount) - Number(r.receive),
    createdAt:   r.createdAt,
    department:  r.department,
  }));
}

// ─── Department wise Doctor's Performance ──────────────────────────────────
// Flat, one-row-per-doctor summary: GOPD/COPD/EMR columns = how many patients
// this doctor personally saw (treating doctor) in each of those 3 OPD
// departments; Admit/Not Admit = split of that same patient set by whether
// they ended up admitted; LAB/US/XRAY = how many of this doctor's patients he
// referred onward to Laboratory / Ultrasound / Radiology (via the visit's
// `referredBy` field on the diagnostic-department visit). Old PatientVisit
// rows have no referredBy column at all (didn't exist in that era), so
// LAB/US/XRAY can only ever reflect ClinicOpdVisit (new-system) data — a real
// data gap in the old import, not a bug here.
const OWN_DEPT_BUCKETS = {
  GOPD: { contains: 'GENERAL OPD', excludes: ['CONSULTANT'], newName: 'General OPD' },
  COPD: { contains: 'CONSULTANT',  excludes: [],             newName: 'Consultant OPD' },
  EMR:  { contains: 'EMERGENCY',   excludes: [],             newName: 'Emergency' },
};
const REFERRAL_DEPT_BUCKETS = {
  LAB:  'Laboratory',
  US:   'Ultra Sound, Echo & Color Doppler',
  XRAY: 'Radiology',
};

async function getDepartmentDoctorPerformance({
  fromDate, toDate, fromDoctorCode, toDoctorCode, activeOnly,
}) {
  // Doctor codes here are short alphabetic strings (e.g. "DA2", "DABZ"), not
  // numbers — range filtering has to be lexicographic.
  const where = activeOnly ? { status: 'active' } : {};
  let doctorScope = await prisma.clinicDoctor.findMany({ where, select: { code: true, name: true } });
  let fromCode = fromDoctorCode ? fromDoctorCode.trim().toUpperCase() : null;
  let toCode   = toDoctorCode   ? toDoctorCode.trim().toUpperCase()   : null;
  if (fromCode != null && toCode != null && fromCode > toCode) [fromCode, toCode] = [toCode, fromCode];
  if (fromCode != null || toCode != null) {
    doctorScope = doctorScope.filter(d => {
      const code = (d.code || '').trim().toUpperCase();
      if (fromCode != null && code < fromCode) return false;
      if (toCode   != null && code > toCode)   return false;
      return true;
    });
  }

  const acc = new Map(); // nameLower -> accumulator
  for (const d of doctorScope) {
    acc.set(d.name.trim().toLowerCase(), {
      code: d.code, name: d.name,
      GOPD: 0, COPD: 0, EMR: 0, admit: 0, notAdmit: 0, LAB: 0, US: 0, XRAY: 0,
      detail: { GOPD: [], COPD: [], EMR: [], LAB: [], US: [], XRAY: [] },
    });
  }
  const scopeNames = new Set(acc.keys());

  const fromDt = fromDate ? new Date(fromDate + 'T00:00:00') : null;
  const toDt   = toDate   ? new Date(toDate   + 'T23:59:59') : null;
  // Either end may be left blank (owner, 2026-10-29) — a blank end used to
  // drop the date filter altogether. PatientVisit.visitDate is date-only, so
  // its bounds are the plain dates (PKT midnight fell on the day before).
  const range = (lo, hi) => (lo || hi ? { ...(lo ? { gte: lo } : {}), ...(hi ? { lte: hi } : {}) } : null);
  const createdRange = range(fromDt, toDt);
  const visitDateRange = range(fromDate ? new Date(`${fromDate}T00:00:00.000Z`) : null, toDate ? new Date(`${toDate}T23:59:59.999Z`) : null);

  const bump = (nameLower, key, row) => {
    const a = acc.get(nameLower);
    if (!a) return;
    a[key] += 1;
    a.detail[key].push(row);
    if (['GOPD', 'COPD', 'EMR'].includes(key)) {
      if (row.admitted) a.admit += 1; else a.notAdmit += 1;
    }
  };

  // ── Old PatientVisit (bulk-imported) — own-patient counts only ─────────
  const ownOrConds = Object.values(OWN_DEPT_BUCKETS).map(cfg => {
    const cond = { department: { contains: cfg.contains, mode: 'insensitive' } };
    return cfg.excludes.length
      ? { AND: [cond, ...cfg.excludes.map(x => ({ NOT: { department: { contains: x, mode: 'insensitive' } } }))] }
      : cond;
  });
  // Cancelled slips aren't patients.
  const oldWhere = { OR: ownOrConds, NOT: { paymentType: { in: ['CANCELED', 'Canceled', 'canceled', 'CANCELLED', 'Cancelled', 'cancelled'] } } };
  if (visitDateRange) oldWhere.visitDate = visitDateRange;
  const oldVisits = await prisma.patientVisit.findMany({ where: oldWhere });
  for (const v of oldVisits) {
    const nameLower = (v.doctor || '').trim().toLowerCase();
    if (!scopeNames.has(nameLower)) continue;
    const upper = (v.department || '').toUpperCase();
    const bucketKey = Object.entries(OWN_DEPT_BUCKETS).find(([, cfg]) =>
      upper.includes(cfg.contains) && !cfg.excludes.some(x => upper.includes(x))
    )?.[0];
    if (!bucketKey) continue;
    bump(nameLower, bucketKey, {
      slipNo: v.serialNo != null ? String(v.serialNo) : '—',
      slipDate: v.visitDate,
      patientName: v.patientName,
      admitted: v.admitNo != null,
      admissionNo: v.admitNo != null ? String(v.admitNo) : null,
    });
  }

  // ── New ClinicOpdVisit — own-patient counts (GOPD/COPD/EMR) ─────────────
  const ownNewNames = Object.values(OWN_DEPT_BUCKETS).map(c => c.newName);
  const ownOpdWhere = { department: { in: ownNewNames }, status: { not: 'cancelled' } };
  if (createdRange) ownOpdWhere.createdAt = createdRange;
  const ownOpdVisits = await prisma.clinicOpdVisit.findMany({
    where: ownOpdWhere,
    include: { doctors: { include: { doctor: { select: { name: true } } } } },
  });

  // Admit/Not Admit used to read ClinicOpdVisit.admitPatient — that checkbox
  // actually means "this slip is for an already-admitted inpatient" (used on
  // Lab/Radiology test slips to bill an existing admission, confirmed live:
  // 159 of 186 admitPatient=true rows are Laboratory, only 2 are GOPD/COPD),
  // not "this visit turned into an admission" — so GOPD/COPD/EMR consultation
  // visits almost never had it set and Admit stayed empty. Real signal: does
  // a ClinicAdmission actually exist for this patient, created on/after the
  // visit (within a week — long enough to cover the doctor deciding to admit
  // a few days later, short enough not to match an unrelated past/future
  // admission of someone with the same name/MR#).
  const admitWindowEnd = new Date((toDt || new Date()).getTime() + 7 * 24 * 60 * 60 * 1000);
  const admissionsForMatch = await prisma.clinicAdmission.findMany({
    where: { createdAt: { gte: fromDt || new Date(0), lte: admitWindowEnd } },
    select: { mrNo: true, patientName: true, createdAt: true, admissionNo: true },
  });
  const admByMrNo = new Map();
  const admByName = new Map();
  for (const a of admissionsForMatch) {
    if (a.mrNo != null) {
      if (!admByMrNo.has(a.mrNo)) admByMrNo.set(a.mrNo, []);
      admByMrNo.get(a.mrNo).push(a);
    }
    const nameKey = (a.patientName || '').trim().toLowerCase();
    if (nameKey) {
      if (!admByName.has(nameKey)) admByName.set(nameKey, []);
      admByName.get(nameKey).push(a);
    }
  }
  const findAdmissionFor = (visit) => {
    const candidates = (visit.mrNo != null ? admByMrNo.get(visit.mrNo) : null)
      || admByName.get((visit.patientName || '').trim().toLowerCase())
      || [];
    const visitTime = new Date(visit.createdAt).getTime();
    const windowEnd = visitTime + 7 * 24 * 60 * 60 * 1000;
    return candidates.find((a) => {
      const t = new Date(a.createdAt).getTime();
      return t >= visitTime && t <= windowEnd;
    }) || null;
  };

  for (const v of ownOpdVisits) {
    const bucketKey = Object.entries(OWN_DEPT_BUCKETS).find(([, cfg]) => cfg.newName === v.department)?.[0];
    if (!bucketKey) continue;
    const matchedAdmission = findAdmissionFor(v);
    const admitted = Boolean(matchedAdmission);
    const row = {
      slipNo: v.serialNo, slipDate: v.createdAt, patientName: v.patientName,
      admitted, admissionNo: admitted ? matchedAdmission.admissionNo : null,
    };
    for (const d of v.doctors) {
      const nameLower = (d.doctor?.name || '').trim().toLowerCase();
      if (!scopeNames.has(nameLower)) continue;
      bump(nameLower, bucketKey, row);
    }
  }

  // ── New ClinicOpdVisit — referral counts (LAB/US/XRAY), via referredBy ──
  const referralNewNames = Object.values(REFERRAL_DEPT_BUCKETS);
  const refWhere = { department: { in: referralNewNames }, referredBy: { not: null }, status: { not: 'cancelled' } };
  if (createdRange) refWhere.createdAt = createdRange;
  const refVisits = await prisma.clinicOpdVisit.findMany({ where: refWhere });
  for (const v of refVisits) {
    const nameLower = (v.referredBy || '').trim().toLowerCase();
    if (!scopeNames.has(nameLower)) continue;
    const bucketKey = Object.entries(REFERRAL_DEPT_BUCKETS).find(([, name]) => name === v.department)?.[0];
    if (!bucketKey) continue;
    bump(nameLower, bucketKey, {
      slipNo: v.serialNo, slipDate: v.createdAt, patientName: v.patientName,
      admitted: null, admissionNo: null,
    });
  }

  const rows = [...acc.values()]
    .map(a => ({ ...a, patients: a.GOPD + a.COPD + a.EMR }))
    .filter(a => a.patients + a.LAB + a.US + a.XRAY > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const total = rows.reduce((s, r) => ({
    patients: s.patients + r.patients, GOPD: s.GOPD + r.GOPD, COPD: s.COPD + r.COPD, EMR: s.EMR + r.EMR,
    admit: s.admit + r.admit, notAdmit: s.notAdmit + r.notAdmit,
    LAB: s.LAB + r.LAB, US: s.US + r.US, XRAY: s.XRAY + r.XRAY,
  }), { patients: 0, GOPD: 0, COPD: 0, EMR: 0, admit: 0, notAdmit: 0, LAB: 0, US: 0, XRAY: 0 });

  return { rows, total };
}

// ─── Admission Wise Report ──────────────────────────────────────────────────
// Per admission: an "ADMIT" bucket (Provisional Bill items entered directly —
// no sourceOpdVisitId) plus one bucket per department for items that were
// auto-added from a linked OPD visit (ProvisionalBill's "Pending Slips"
// mechanism, sourceOpdVisitId set) — COPD/Lab/MISC/US/XRay etc., matching the
// legacy report's category breakdown. ClinicAdmission has no dedicated
// discharge-date column, so "Dis Date" / the discharge-mode date filter both
// use `updatedAt` as the closest available proxy — flagged here since it's an
// approximation, not an exact field.
const REPORT_DEPT_CODE = {
  'General OPD': 'GOPD', 'Consultant OPD': 'COPD', 'Emergency': 'EMR',
  'Laboratory': 'LAB', 'Miscellaneous': 'MISC',
  'Ultra Sound, Echo & Color Doppler': 'US', 'Radiology': 'XRAY',
  'Dental OPD': 'DENTAL', 'Therapy': 'THERAPY', 'Blood Bank': 'BB', 'Ambulance': 'AMB',
};

async function getAdmissionWiseReport({ fromDate, toDate, statusMode, patientType }) {
  const where = {};
  where.status = statusMode === 'admit' ? 'active' : { in: ['discharge', 'closed'] };
  if (patientType && patientType !== 'ALL') where.patientCategory = patientType;

  // Admit mode filters by when the admission was created; Discharge mode
  // must filter by the actual Discharge Certificate date — NOT
  // ClinicAdmission.updatedAt, which is just "last time this row was
  // touched" (a bulk job once stamped hundreds of closed admissions with
  // the exact same updatedAt, silently breaking any discharge-date-range
  // filter). This matches the field the report itself displays as "Dis
  // Date" a few lines below (a.dischargeCertificate?.dischargeDate).
  //
  // Both createdAt and dischargeDate are Postgres "timestamp without time
  // zone" columns (naive PKT wall-clock values) — filtering them via
  // Prisma `where: { field: { gte/lte: new Date(...) } } }` silently shifts
  // the window by the Node process's UTC offset (see the same issue fixed
  // in getPatientVisits). Sidestepped here with a raw SQL query comparing
  // plain date/time strings directly, then narrowing by id.
  if (fromDate && toDate) {
    const fromStr = `${fromDate} 00:00:00`;
    const toStr   = `${toDate} 23:59:59`;
    let idRows;
    if (statusMode === 'admit') {
      idRows = await prisma.$queryRawUnsafe(`
        SELECT id FROM "ClinicAdmission" WHERE "createdAt" BETWEEN $1::timestamp AND $2::timestamp
      `, fromStr, toStr);
    } else {
      idRows = await prisma.$queryRawUnsafe(`
        SELECT "admissionId" AS id FROM "ClinicDischargeCertificate" WHERE "dischargeDate" BETWEEN $1::timestamp AND $2::timestamp
      `, fromStr, toStr);
    }
    where.id = { in: idRows.map((r) => r.id) };
  }

  const admissions = await prisma.clinicAdmission.findMany({
    where,
    include: {
      provisionalBillItems: true,
      dischargeCertificate: { select: { dischargeDate: true } },
    },
    orderBy: { admissionNo: 'asc' },
  });

  // Resolve sourceOpdVisitId -> department for every linked item in one query.
  const visitIds = [...new Set(
    admissions.flatMap(a => a.provisionalBillItems.map(i => i.sourceOpdVisitId).filter(Boolean))
  )];
  const visits = visitIds.length
    ? await prisma.clinicOpdVisit.findMany({ where: { id: { in: visitIds } }, select: { id: true, department: true, serialNo: true } })
    : [];
  const visitById = Object.fromEntries(visits.map(v => [v.id, v]));

  const rows = admissions.map(a => {
    const buckets = {}; // code -> { count, amount, items: [] }
    // The admission's own booking is itself a slip (its own serialNo + the
    // advance payment taken at admission time) — it must always count, even
    // when no Provisional Bill items have been added yet.
    buckets.ADMIT = { count: 1, amount: Number(a.advancePayment) || 0, items: [
      { slipNo: a.serialNo || '—', patientName: a.patientName, amount: Number(a.advancePayment) || 0 },
    ] };
    for (const item of a.provisionalBillItems) {
      const visit = item.sourceOpdVisitId ? visitById[item.sourceOpdVisitId] : null;
      const code = visit ? (REPORT_DEPT_CODE[visit.department] || visit.department || 'OTHER') : 'ADMIT';
      // Linked items reuse the source OPD visit's own slip #; manually-entered
      // (ADMIT) items get their own serialNo assigned at creation time.
      const slipNo = visit ? visit.serialNo : (item.serialNo || '—');
      if (!buckets[code]) buckets[code] = { count: 0, amount: 0, items: [] };
      buckets[code].count += 1;
      buckets[code].amount += Number(item.amount) || 0;
      buckets[code].items.push({ slipNo, patientName: a.patientName, amount: Number(item.amount) || 0 });
    }
    const slipCount = Object.values(buckets).reduce((s, b) => s + b.count, 0);
    const amount    = Object.values(buckets).reduce((s, b) => s + b.amount, 0);
    return {
      admissionNo: a.admissionNo,
      patientName: a.patientName,
      patientType: a.patientCategory,
      status: (a.status === 'discharge' || a.status === 'closed') ? 'Discharge' : 'Admit',
      admitDate: a.createdAt,
      // Was a.updatedAt — that's just "last time this row was touched", bumped
      // by any edit at all (a bulk job in this case had stamped every closed
      // admission with the exact same updatedAt, so every row showed the same
      // "discharge date"). The real discharge date lives on the Discharge
      // Certificate, one per admission — null here if it hasn't been issued yet.
      disDate: (a.status === 'discharge' || a.status === 'closed') ? (a.dischargeCertificate?.dischargeDate || null) : null,
      // Patients-list-style demographic fields, straight off the admission record.
      mrNo: a.mrNo || null,
      age: `${a.ageYears || 0}Y ${a.ageMonths || 0}M ${a.ageDays || 0}D`,
      gender: a.gender,
      phoneNo: a.phoneNo || null,
      slipCount, amount, buckets,
    };
  });

  const bucketCodes = [...new Set(rows.flatMap(r => Object.keys(r.buckets)))].sort((a, b) => (a === 'ADMIT' ? -1 : b === 'ADMIT' ? 1 : a.localeCompare(b)));

  const total = {
    admissions: rows.length,
    slipCount: rows.reduce((s, r) => s + r.slipCount, 0),
    amount:    rows.reduce((s, r) => s + r.amount, 0),
    byPatientType: {},
  };
  for (const r of rows) {
    if (!total.byPatientType[r.patientType]) total.byPatientType[r.patientType] = { admissions: 0, slipCount: 0, amount: 0, buckets: {} };
    const pt = total.byPatientType[r.patientType];
    pt.admissions += 1; pt.slipCount += r.slipCount; pt.amount += r.amount;
    for (const [code, b] of Object.entries(r.buckets)) {
      if (!pt.buckets[code]) pt.buckets[code] = { count: 0, amount: 0 };
      pt.buckets[code].count += b.count;
      pt.buckets[code].amount += b.amount;
    }
  }

  return { rows, bucketCodes, total };
}

// ─── Ward Wise Bill Report ────────────────────────────────────────────────────
// Groups Provisional/Final bill line items by the admission's Ward (Room
// Category), then by Bill Head within each ward — matching the legacy
// "Ward wise Provisonal Bill Report" Crystal Reports layout. Each line's
// gross ("Total Amount") is recomputed as qty*rate; the stored amount is the
// net figure after whatever manual adjustment was made when the line was
// entered/finalized, so Discount = TotalAmount - Amount is derived here
// rather than read off a dedicated column (neither bill-item table has one).
async function getWardWiseBillReport({
  billType = 'provisional', withSummary = true, patientTypes, dateMode = 'discharge',
  fromDate, toDate, wardId, billHeadIds, consultantIds,
}) {
  const admissionWhere = {};
  if (wardId && wardId !== 'ALL') admissionWhere.roomCategoryId = Number(wardId);
  if (consultantIds && consultantIds.length) admissionWhere.consultantId = { in: consultantIds.map(Number) };
  if (patientTypes && patientTypes.length) admissionWhere.patientCategory = { in: patientTypes };
  // "Discharge Date" only means anything for admissions that have actually
  // been discharged — same restriction getAdmissionWiseReport applies for
  // its own Discharge status-mode.
  if (dateMode === 'discharge') admissionWhere.status = { in: ['discharge', 'closed'] };

  const admissions = await prisma.clinicAdmission.findMany({
    where: admissionWhere,
    include: { dischargeCertificate: { select: { dischargeDate: true } } },
  });

  const fromDt = fromDate ? new Date(fromDate + 'T00:00:00') : null;
  const toDt   = toDate   ? new Date(toDate   + 'T23:59:59') : null;
  const filtered = admissions.filter(a => {
    const d = dateMode === 'admit' ? a.createdAt : a.dischargeCertificate?.dischargeDate;
    if (!d) return false;
    if (fromDt && new Date(d) < fromDt) return false;
    if (toDt && new Date(d) > toDt) return false;
    return true;
  });
  if (!filtered.length) return { billType, withSummary, wards: [], grandTotal: { totalAmount: 0, discount: 0, amount: 0 } };

  const admissionById = new Map(filtered.map(a => [a.id, a]));
  const itemWhere = { admissionId: { in: filtered.map(a => a.id) }, excluded: false };
  if (billHeadIds && billHeadIds.length) itemWhere.billHeadId = { in: billHeadIds.map(Number) };

  const items = billType === 'final'
    ? await prisma.clinicDischargeBillItem.findMany({ where: itemWhere })
    : await prisma.clinicProvisionalBillItem.findMany({ where: itemWhere });

  const [rooms, heads, doctors] = await Promise.all([
    prisma.clinicRoomCategory.findMany(),
    prisma.clinicBillHead.findMany(),
    prisma.clinicDoctor.findMany(),
  ]);
  const roomById  = new Map(rooms.map(r => [r.id, r]));
  const headById  = new Map(heads.map(h => [h.id, h]));
  const doctorById = new Map(doctors.map(d => [d.id, d]));

  const wardMap = new Map(); // roomCategoryId (0 = none) -> group
  for (const it of items) {
    const adm = admissionById.get(it.admissionId);
    if (!adm) continue;
    const wId = adm.roomCategoryId || 0;
    if (!wardMap.has(wId)) {
      const w = roomById.get(wId);
      wardMap.set(wId, {
        id: wId, name: w ? w.name : 'No Ward', code: w ? w.code : '',
        heads: new Map(), totalAmount: 0, discount: 0, amount: 0,
      });
    }
    const wg = wardMap.get(wId);
    const hId = it.billHeadId || 0;
    if (!wg.heads.has(hId)) {
      const h = headById.get(hId);
      wg.heads.set(hId, {
        id: hId, description: h ? h.description : 'Unspecified', headCode: h ? h.headCode : '',
        qty: 0, totalAmount: 0, discount: 0, amount: 0, lines: [],
      });
    }
    const hg = wg.heads.get(hId);
    const lineTotal  = (Number(it.qty) || 0) * (Number(it.rate) || 0);
    const lineAmount = Number(it.amount) || 0;
    const lineDiscount = lineTotal - lineAmount;

    hg.qty += Number(it.qty) || 0;
    hg.totalAmount += lineTotal;
    hg.amount += lineAmount;
    hg.discount += lineDiscount;
    wg.totalAmount += lineTotal;
    wg.amount += lineAmount;
    wg.discount += lineDiscount;

    if (!withSummary) {
      hg.lines.push({
        admissionNo: adm.admissionNo,
        slipNo: adm.arrivedSlipNo || adm.serialNo || '—',
        date: it.createdAt,
        patientName: adm.patientName,
        consultantName: doctorById.get(adm.consultantId)?.name || '',
        patientType: adm.patientCategory,
        rate: Number(it.rate) || 0,
        qty: Number(it.qty) || 0,
        totalAmount: lineTotal,
        discount: lineDiscount,
        amount: lineAmount,
      });
    }
  }

  const wards = [...wardMap.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(w => ({
      ...w,
      heads: [...w.heads.values()].sort((a, b) => a.description.localeCompare(b.description)),
    }));

  const grandTotal = wards.reduce((acc, w) => ({
    totalAmount: acc.totalAmount + w.totalAmount,
    discount: acc.discount + w.discount,
    amount: acc.amount + w.amount,
  }), { totalAmount: 0, discount: 0, amount: 0 });

  return { billType, withSummary, wards, grandTotal };
}

// ─── Statement of Surgery ("Statement of Consultant for Indoor Files") ───────
// Per-doctor statement of the Consultant Fee this doctor earned on IPD
// (admission) discharge bills within a date/time range — sourced from
// ClinicDischargeBillItem rows that carry a doctorId (only Consultant-Fee-
// category heads ever set one, alongside doctorFee/subDeptId). Amount shown
// is the doctor's own cut (doctorFee), not the full bill line amount — this
// report is really a payment statement for what the hospital owes the
// doctor, matching the legacy printout's "Total For Doctor" + signature
// lines. The "Surgery" column reuses this same screen for plain IPD visits:
// it shows the real Surgery Type + Op. Date when the admission actually has
// a Surgery Information record, falling back to a generic "Indoor Visit"
// label for the (majority) of rows that are just routine ward rounds.
async function getStatementOfSurgery({
  doctorFromCode, doctorToCode, fromDate, toDate, fromTime, toTime, patientType = 'cash',
}) {
  const doctorWhere = {};
  if (doctorFromCode || doctorToCode) {
    doctorWhere.code = {};
    if (doctorFromCode) doctorWhere.code.gte = doctorFromCode;
    if (doctorToCode) doctorWhere.code.lte = doctorToCode;
  }
  const doctors = await prisma.clinicDoctor.findMany({ where: doctorWhere, orderBy: { code: 'asc' } });
  if (!doctors.length) return { patientType, fromDate, toDate, doctors: [] };
  const doctorIds = doctors.map((d) => d.id);

  // Date+Time range combine into a single from/to instant — same "hospital
  // day" idea ConsultantStatementFilter already uses (08:00 -> next 07:59).
  const fromDt = fromDate ? new Date(`${fromDate}T${fromTime || '00:00'}:00`) : null;
  const toDt   = toDate   ? new Date(`${toDate}T${toTime || '23:59'}:59`)     : null;

  const itemWhere = { doctorId: { in: doctorIds }, excluded: false };
  if (fromDt || toDt) {
    itemWhere.createdAt = {};
    if (fromDt) itemWhere.createdAt.gte = fromDt;
    if (toDt) itemWhere.createdAt.lte = toDt;
  }

  const items = await prisma.clinicDischargeBillItem.findMany({
    where: itemWhere,
    include: { admission: { select: {
      id: true, admissionNo: true, patientName: true, patientCategory: true,
      panelCompanyId: true,
    } } },
  });

  const wantedCategory = patientType === 'panel' ? 'panel' : 'private';
  const filtered = items.filter((it) => it.admission && it.admission.patientCategory === wantedCategory);
  if (!filtered.length) return { patientType, fromDate, toDate, doctors: [] };

  const admissionIds = [...new Set(filtered.map((it) => it.admission.id))];
  const [surgeryInfos, surgeryTypes, panelCompanies] = await Promise.all([
    prisma.clinicSurgeryInformation.findMany({ where: { admissionId: { in: admissionIds } } }),
    prisma.clinicSurgeryType.findMany(),
    patientType === 'panel' ? prisma.clinicPanelCompany.findMany() : Promise.resolve([]),
  ]);
  const surgeryTypeById = new Map(surgeryTypes.map((s) => [s.id, s.name]));
  const surgeryByAdmission = new Map(surgeryInfos.map((s) => [s.admissionId, s]));
  const companyById = new Map(panelCompanies.map((c) => [c.id, c]));

  const byDoctor = new Map(doctorIds.map((id) => [id, []]));
  for (const it of filtered) {
    const surg = surgeryByAdmission.get(it.admission.id);
    byDoctor.get(it.doctorId)?.push({
      admissionNo: it.admission.admissionNo,
      patientName: it.admission.patientName,
      surgery: surg?.surgeryTypeId ? (surgeryTypeById.get(surg.surgeryTypeId) || 'Indoor Visit') : 'Indoor Visit',
      opDate: surg?.operationDateTime || null,
      amount: Number(it.doctorFee ?? it.amount) || 0,
      panelCompanyId: it.admission.panelCompanyId,
    });
  }

  const result = doctors
    .map((d) => {
      const rows = (byDoctor.get(d.id) || []).sort((a, b) => a.admissionNo.localeCompare(b.admissionNo));
      if (!rows.length) return null;
      const totalPatients = rows.length;
      const totalAmount = rows.reduce((s, r) => s + r.amount, 0);

      if (patientType !== 'panel') {
        return { code: d.code, name: d.name, rows, totalPatients, totalAmount };
      }

      const groupMap = new Map();
      for (const r of rows) {
        const cId = r.panelCompanyId || 0;
        if (!groupMap.has(cId)) {
          const c = companyById.get(cId);
          groupMap.set(cId, { code: c ? c.code : 'N/A', name: c ? c.name : 'Unassigned', rows: [] });
        }
        groupMap.get(cId).rows.push(r);
      }
      const groups = [...groupMap.values()]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((g) => ({
          ...g,
          totalPatients: g.rows.length,
          totalAmount: g.rows.reduce((s, r) => s + r.amount, 0),
        }));
      return { code: d.code, name: d.name, groups, totalPatients, totalAmount };
    })
    .filter(Boolean);

  return { patientType, fromDate, toDate, doctors: result };
}

// ─── Status Wise Admission ────────────────────────────────────────────────────
const PAT_STATUS_LABEL = { private: 'Private', staff: 'Staff', panel: 'Panel', complementary: 'Complementary', cc: 'CC', jazzcash: 'JazzCash', online: 'Online' };
const ADMISSION_STATUS_LABEL = { active: 'Active', discharge: 'Discharge', closed: 'Closed' };

// Business day of an admission time. Imported files carry only a date,
// stored as midnight UTC — that date is their day.
function statusWiseBusinessDay(createdAt) {
  const t = new Date(createdAt);
  if (t.getUTCHours() === 0 && t.getUTCMinutes() === 0 && t.getUTCSeconds() === 0 && t.getUTCMilliseconds() === 0) {
    return t.toISOString().slice(0, 10);
  }
  return new Date(t.getTime() + (5 - 8) * 3600 * 1000).toISOString().slice(0, 10);
}

async function getStatusWiseAdmission({
  dateFrom, dateTo, admissionFrom, admissionTo,
  doctorFromCode, doctorToCode, surgeryFromCode, surgeryToCode,
  patientTypes, admissionTypes, groupMode = 'normal',
}) {
  const where = {};
  // Date = the hospital business day (08:00 → 07:59 PKT, named for its
  // start), not the calendar day — a 01:00 admission belongs to the day
  // before (owner, 2026-10-29). Fetched with a day's margin either side and
  // narrowed by statusWiseBusinessDay below.
  if (dateFrom || dateTo) {
    where.createdAt = {};
    if (dateFrom) { const d = new Date(`${dateFrom}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); where.createdAt.gte = d; }
    if (dateTo) { const d = new Date(`${dateTo}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 2); where.createdAt.lt = d; }
  }
  if (patientTypes && patientTypes.length) where.patientCategory = { in: patientTypes };
  if (admissionTypes && admissionTypes.length) where.status = { in: admissionTypes };

  if (doctorFromCode || doctorToCode) {
    const doctorWhere = { code: {} };
    if (doctorFromCode) doctorWhere.code.gte = doctorFromCode;
    if (doctorToCode) doctorWhere.code.lte = doctorToCode;
    const doctorsInRange = await prisma.clinicDoctor.findMany({ where: doctorWhere, select: { id: true } });
    where.consultantId = { in: doctorsInRange.map((d) => d.id) };
  }
  if (surgeryFromCode || surgeryToCode) {
    const surgeryWhere = { code: {} };
    if (surgeryFromCode) surgeryWhere.code.gte = surgeryFromCode;
    if (surgeryToCode) surgeryWhere.code.lte = surgeryToCode;
    const surgeriesInRange = await prisma.clinicSurgeryType.findMany({ where: surgeryWhere, select: { id: true } });
    where.surgeryTypeId = { in: surgeriesInRange.map((s) => s.id) };
  }

  let admissions = await prisma.clinicAdmission.findMany({
    where,
    include: { dischargeCertificate: { select: { dischargeDate: true } } },
    orderBy: { admissionNo: 'asc' },
  });
  if (dateFrom || dateTo) {
    admissions = admissions.filter((a) => {
      const day = statusWiseBusinessDay(a.createdAt);
      return (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
    });
  }
  // Admission # range as numbers — as text "17380" fell between 170000 and
  // 180000, and a stray non-numeric number matched any open-ended range.
  if (admissionFrom || admissionTo) {
    const lo = admissionFrom ? Number(admissionFrom) : null;
    const hi = admissionTo ? Number(admissionTo) : null;
    admissions = admissions.filter((a) => {
      const n = Number(a.admissionNo);
      if (!Number.isFinite(n)) return false;
      return (lo == null || n >= lo) && (hi == null || n <= hi);
    });
  }
  if (!admissions.length) return { groupMode, rows: [], groups: [], grandTotal: emptyStatusTotal() };

  const admissionIds = admissions.map((a) => a.id);
  const [provItems, finalItems, doctors] = await Promise.all([
    prisma.clinicProvisionalBillItem.findMany({ where: { admissionId: { in: admissionIds } }, select: { admissionId: true, amount: true } }),
    prisma.clinicDischargeBillItem.findMany({ where: { admissionId: { in: admissionIds }, excluded: false }, select: { admissionId: true, amount: true } }),
    prisma.clinicDoctor.findMany({ select: { id: true, code: true, name: true } }),
  ]);
  const provByAdm = new Map();
  provItems.forEach((i) => provByAdm.set(i.admissionId, (provByAdm.get(i.admissionId) || 0) + (Number(i.amount) || 0)));
  const finalByAdm = new Map();
  finalItems.forEach((i) => finalByAdm.set(i.admissionId, (finalByAdm.get(i.admissionId) || 0) + (Number(i.amount) || 0)));
  const doctorById = new Map(doctors.map((d) => [d.id, d]));

  const rows = admissions.map((a) => ({
    admissionNo: a.admissionNo,
    admitDate: a.createdAt,
    patientName: a.patientName,
    patStatus: PAT_STATUS_LABEL[a.patientCategory] || a.patientCategory,
    preSNo: a.serialNo || '',
    advance: Number(a.advancePayment) || 0,
    provisionalBillAmount: provByAdm.get(a.id) || 0,
    finalBillAmount: finalByAdm.get(a.id) || 0,
    discount: Number(a.dischargeDiscount) || 0,
    refundDisDate: a.dischargeCertificate?.dischargeDate || null,
    status: ADMISSION_STATUS_LABEL[a.status] || a.status,
    lastUpdate: a.updatedAt,
    consultantId: a.consultantId,
  }));

  const grandTotal = sumStatusRows(rows);

  if (groupMode !== 'group') return { groupMode, rows, groups: [], grandTotal };

  const groupsMap = new Map();
  rows.forEach((r) => {
    const key = r.consultantId || 0;
    if (!groupsMap.has(key)) {
      const doc = doctorById.get(key);
      groupsMap.set(key, { code: doc ? doc.code : 'N/A', name: doc ? doc.name : 'Unassigned', rows: [] });
    }
    groupsMap.get(key).rows.push(r);
  });
  const groups = [...groupsMap.values()]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((g) => ({ ...g, total: sumStatusRows(g.rows) }));

  return { groupMode, rows: [], groups, grandTotal };
}

function emptyStatusTotal() {
  return { advance: 0, provisionalBillAmount: 0, finalBillAmount: 0, discount: 0 };
}
function sumStatusRows(rows) {
  return rows.reduce((acc, r) => ({
    advance: acc.advance + r.advance,
    provisionalBillAmount: acc.provisionalBillAmount + r.provisionalBillAmount,
    finalBillAmount: acc.finalBillAmount + r.finalBillAmount,
    discount: acc.discount + r.discount,
  }), emptyStatusTotal());
}

// ─── Admission Distribution ───────────────────────────────────────────────────
// Scoped to Closed admissions — "Closing Date" is a distinct, later lifecycle
// event than Discharge (active -> discharge -> closed, per
// ClinicAdmissionStatusLog), so it's read off that log's latest ->closed
// transition rather than reused from the Discharge Certificate. Bill Head
// range filter narrows both the per-admission breakdown AND its Bill Amount
// together (not just the breakdown) — an admission with zero items in the
// selected head range shouldn't show a Bill Amount from outside that range.
async function getAdmissionDistribution({
  admissionFrom, admissionTo, billHeadFromCode, billHeadToCode, closingFrom, closingTo, reportStyle = 'pageLayout',
}) {
  const admissionWhere = { status: 'closed' };
  if (admissionFrom || admissionTo) {
    admissionWhere.admissionNo = {};
    if (admissionFrom) admissionWhere.admissionNo.gte = admissionFrom;
    if (admissionTo) admissionWhere.admissionNo.lte = admissionTo;
  }

  const admissions = await prisma.clinicAdmission.findMany({ where: admissionWhere, orderBy: { admissionNo: 'asc' } });
  if (!admissions.length) return emptyDistribution(reportStyle);
  const admissionIds = admissions.map((a) => a.id);

  // A re-opened file has one ->closed line per close; the LAST one made (by
  // id) is its Closing Date, even when its custom date is earlier than an
  // older close (owner, 2026-10-26).
  const closingLogs = await prisma.clinicAdmissionStatusLog.findMany({
    where: { admissionId: { in: admissionIds }, toStatus: 'closed' },
    orderBy: { id: 'desc' },
  });
  const closingDateByAdm = new Map();
  closingLogs.forEach((l) => { if (!closingDateByAdm.has(l.admissionId)) closingDateByAdm.set(l.admissionId, l.changedAt); });

  const closingFromDt = closingFrom ? new Date(`${closingFrom}T00:00:00`) : null;
  const closingToDt   = closingTo   ? new Date(`${closingTo}T23:59:59`)   : null;
  const scoped = admissions.filter((a) => {
    const cd = closingDateByAdm.get(a.id) || a.updatedAt;
    if (closingFromDt && new Date(cd) < closingFromDt) return false;
    if (closingToDt && new Date(cd) > closingToDt) return false;
    return true;
  });
  if (!scoped.length) return emptyDistribution(reportStyle);
  const scopedIds = scoped.map((a) => a.id);

  let billHeadIdFilter = null;
  if (billHeadFromCode || billHeadToCode) {
    const headWhere = { headCode: {} };
    if (billHeadFromCode) headWhere.headCode.gte = billHeadFromCode;
    if (billHeadToCode) headWhere.headCode.lte = billHeadToCode;
    const headsInRange = await prisma.clinicBillHead.findMany({ where: headWhere, select: { id: true } });
    billHeadIdFilter = headsInRange.map((h) => h.id);
  }

  const itemWhere = { admissionId: { in: scopedIds }, excluded: false };
  if (billHeadIdFilter) itemWhere.billHeadId = { in: billHeadIdFilter };

  const [items, billHeads] = await Promise.all([
    prisma.clinicDischargeBillItem.findMany({ where: itemWhere, orderBy: { id: 'asc' } }),
    prisma.clinicBillHead.findMany(),
  ]);
  const headById = new Map(billHeads.map((h) => [h.id, h]));
  const itemsByAdm = new Map();
  items.forEach((it) => {
    if (!itemsByAdm.has(it.admissionId)) itemsByAdm.set(it.admissionId, []);
    itemsByAdm.get(it.admissionId).push(it);
  });

  // Only admissions that actually have >=1 item in the (possibly Bill-Head-
  // filtered) set — an empty admission has nothing to distribute.
  const admWithItems = scoped.filter((a) => (itemsByAdm.get(a.id) || []).length > 0);
  if (!admWithItems.length) return emptyDistribution(reportStyle);

  const admInfo = (a) => ({
    admissionNo: a.admissionNo,
    admitDate: a.createdAt,
    closingDate: closingDateByAdm.get(a.id) || a.updatedAt,
    status: 'Closed',
  });

  if (reportStyle === 'summary') {
    const rows = admWithItems.map((a) => {
      const rowItems = itemsByAdm.get(a.id) || [];
      const billAmount = rowItems.reduce((s, it) => s + (Number(it.amount) || 0), 0);
      return {
        admissionNo: a.admissionNo,
        dateTime: a.createdAt,
        advAmount: Number(a.advancePayment) || 0,
        billAmount,
        discount: Number(a.dischargeDiscount) || 0,
      };
    });
    return { reportStyle, rows };
  }

  if (reportStyle === 'billHeadWise') {
    const groupMap = new Map();
    admWithItems.forEach((a) => {
      (itemsByAdm.get(a.id) || []).forEach((it) => {
        const hId = it.billHeadId || 0;
        if (!groupMap.has(hId)) {
          const h = headById.get(hId);
          groupMap.set(hId, { description: h ? h.description : 'Unspecified', rows: [] });
        }
        groupMap.get(hId).rows.push({ ...admInfo(a), amount: Number(it.amount) || 0 });
      });
    });
    const groups = [...groupMap.values()]
      .sort((a, b) => a.description.localeCompare(b.description))
      .map((g) => ({
        description: g.description,
        headTotal: g.rows.reduce((s, r) => s + r.amount, 0),
        count: g.rows.length,
        rows: g.rows,
      }));
    return { reportStyle, groups };
  }

  if (reportStyle === 'matrix') {
    const headIdsUsed = [...new Set(items.map((it) => it.billHeadId || 0))];
    const heads = headIdsUsed
      .map((id) => ({ id, description: id ? (headById.get(id)?.description || 'Unspecified') : 'Unspecified' }))
      .sort((a, b) => a.description.localeCompare(b.description));
    const rows = admWithItems.map((a) => {
      const cells = {};
      (itemsByAdm.get(a.id) || []).forEach((it) => {
        const hId = it.billHeadId || 0;
        cells[hId] = (cells[hId] || 0) + (Number(it.amount) || 0);
      });
      const rowTotal = Object.values(cells).reduce((s, v) => s + v, 0);
      return { admissionNo: a.admissionNo, cells, rowTotal };
    });
    return { reportStyle, heads, rows };
  }

  // pageLayout (default)
  const admissionsOut = admWithItems.map((a) => {
    const rowItems = itemsByAdm.get(a.id) || [];
    const billAmount = rowItems.reduce((s, it) => s + (Number(it.amount) || 0), 0);
    return {
      ...admInfo(a),
      billAmount,
      items: rowItems.map((it) => ({
        description: headById.get(it.billHeadId)?.description || 'Unspecified',
        amount: Number(it.amount) || 0,
      })),
    };
  });
  return { reportStyle, admissions: admissionsOut };
}

function emptyDistribution(reportStyle) {
  if (reportStyle === 'summary') return { reportStyle, rows: [] };
  if (reportStyle === 'billHeadWise') return { reportStyle, groups: [] };
  if (reportStyle === 'matrix') return { reportStyle, heads: [], rows: [] };
  return { reportStyle, admissions: [] };
}

// ─── Ward Wise Payment Distribution ───────────────────────────────────────────
// One "Statement" section per selected Ward, each admission's bill peeled
// down to TAFD ("Total Amount For Doctor"). Re-done 2026-11-18 against the
// legacy NICU/PICU statement the owner compared it with (Oct 2026) — every
// figure now comes from the Provisional Bill, as the legacy one did:
//   Dep. Bil Amt = the Provisional Bill amount (all wards, before discount).
//   Discount     = what the final bill took off: Dep. Bil Amt − Final Bill
//                  (Discharge and Refund) total; with no final bill yet, the
//                  Provisional Bill's own discount.
//   OtherWards   = Provisional lines charged while in another ward
//                  (the line's ward ≠ this statement's ward).
//   Net Amt      = Dep. Bil Amt − Discount − OtherWards.
//   Dia Amt      = Dialysis heads in this ward (legacy column; no such head yet).
//   Pharm Amt    = Oxygen and medicine heads in this ward + the pharmacy
//                  rows when they count on the bill. ("Dubble Oxygen" is not
//                  pharmacy — the legacy sheet left it in Net.)
//   Cons/Rmo Amt = consultant visit / on-call / fee and RMO heads in this ward.
//   Procedure    = procedure / O.T. / surgeon fee heads in this ward.
//   TAFD         = Net − Dia − Pharm − Cons/Rmo − Procedure.
// The advance is no longer taken off (it isn't part of the doctor's amount).
// A file belongs to its admission ward; a closed file whose ward was cleared
// goes by the ward most of its charges were in.
const WWP_CONS_KEYWORDS = ['consultant', 'cons.', 'rmo', 'r.m.o', 'follow-up', 'emergency visit'];
const WWP_PROCEDURE_KEYWORDS = ['operation theater', 'surgeon fee', 'procedure'];
const WWP_DIALYSIS_KEYWORDS = ['dialysis', 'dialyses'];
const wwpDesc = (h) => String(h?.description || '').trim().toLowerCase();
const wwpIsPharm = (h) => !!h && (String(h.headCode || '').trim().toUpperCase() === 'OXY' || wwpDesc(h) === 'oxygen'
  || /medicine|medical store/.test(wwpDesc(h)));
const wwpHas = (h, words) => !!h && words.some((k) => wwpDesc(h).includes(k));

async function getWardWisePaymentDistribution({
  admissionFrom, admissionTo, dateFrom, dateTo, wardIds,
  salary, sharePercent, otherAdd, otherLess, patientType,
}) {
  if (!wardIds || !wardIds.length) return { wards: [], summary: null };
  const wardIdNums = wardIds.map(Number).filter(Boolean);

  const dateFromDt = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
  const dateToDt   = dateTo   ? new Date(`${dateTo}T23:59:59`)   : null;

  const rooms = await prisma.clinicRoomCategory.findMany({ where: { id: { in: wardIdNums } } });

  // Patient Type (owner, 2026-12-05): this statement is the doctors' payment
  // (TAFD). A panel file's money comes from the company (Panel Cheque
  // Transaction), and its billing is separate (ClinicPanelBillingItem) — so
  // the default is Cash only. "Cash" = not panel: patientCategory also holds
  // jazzcash / cc / complementary, and a list of names would silently drop
  // them (hence NOT, not `in`). patientCategory is never null.
  const ptype = (patientType === 'panel' || patientType === 'both') ? patientType : 'cash';

  const admissionWhere = {
    status: { in: ['discharge', 'closed'] },
    OR: [{ roomCategoryId: { in: wardIdNums } }, { roomCategoryId: null }],
    ...(ptype === 'panel' ? { patientCategory: 'panel' } : {}),
    ...(ptype === 'cash' ? { NOT: { patientCategory: 'panel' } } : {}),
  };
  if (admissionFrom || admissionTo) {
    admissionWhere.admissionNo = {};
    if (admissionFrom) admissionWhere.admissionNo.gte = admissionFrom;
    if (admissionTo) admissionWhere.admissionNo.lte = admissionTo;
  }
  const admissions = (await prisma.clinicAdmission.findMany({
    where: admissionWhere,
    include: { dischargeCertificate: { select: { dischargeDate: true } } },
    orderBy: { admissionNo: 'asc' },
  })).filter((a) => {
    const d = a.dischargeCertificate?.dischargeDate || a.updatedAt;
    if (!d) return false;
    if (dateFromDt && new Date(d) < dateFromDt) return false;
    if (dateToDt && new Date(d) > dateToDt) return false;
    return true;
  });

  // Ward of a file whose admission ward was cleared: where most of its
  // Provisional charges were.
  const noWardIds = admissions.filter((a) => !a.roomCategoryId).map((a) => a.id);
  const homeWardOf = new Map(admissions.filter((a) => a.roomCategoryId).map((a) => [a.id, a.roomCategoryId]));
  if (noWardIds.length) {
    const lines = await prisma.clinicProvisionalBillItem.findMany({
      where: { admissionId: { in: noWardIds }, roomCategoryId: { not: null } },
      select: { admissionId: true, roomCategoryId: true, amount: true },
    });
    const sums = new Map();
    lines.forEach((l) => {
      const m = sums.get(l.admissionId) || new Map();
      m.set(l.roomCategoryId, (m.get(l.roomCategoryId) || 0) + (Number(l.amount) || 0));
      sums.set(l.admissionId, m);
    });
    sums.forEach((m, admId) => {
      const [ward] = [...m.entries()].sort((x, y) => y[1] - x[1])[0];
      homeWardOf.set(admId, ward);
    });
  }
  const scoped = admissions.filter((a) => wardIdNums.includes(homeWardOf.get(a.id)));

  // Final Bill (Discharge and Refund) totals.
  const finalRows = scoped.length ? await prisma.clinicDischargeBillItem.groupBy({
    by: ['admissionId'], where: { admissionId: { in: scoped.map((a) => a.id) }, excluded: false }, _sum: { amount: true }, _count: { _all: true },
  }) : [];
  const finalOf = new Map(finalRows.map((r) => [r.admissionId, Number(r._sum.amount) || 0]));

  // Provisional Bill of each file, a few at a time.
  const detailOf = new Map();
  for (let i = 0; i < scoped.length; i += 6) {
    const chunk = scoped.slice(i, i + 6);
    const got = await Promise.all(chunk.map((a) => getProvisionalBillDetail(a.id).catch(() => null)));
    chunk.forEach((a, k) => detailOf.set(a.id, got[k]));
  }

  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const rowOf = (a) => {
    const ward = homeWardOf.get(a.id);
    const d = detailOf.get(a.id);
    const lines = d?.billItems || [];
    const gross = Number(d?.balanceInfo?.billAmount) || 0;
    const hasFinal = finalOf.has(a.id);
    const finalAmt = finalOf.get(a.id) || 0;
    const depBilAmt = hasFinal ? Math.max(gross, finalAmt) : gross;
    const discount = hasFinal ? depBilAmt - finalAmt : (Number(d?.balanceInfo?.discount) || 0);
    const inWard = (l) => !l.roomCategoryId || l.roomCategoryId === ward;
    const sumOf = (pred) => lines.filter((l) => inWard(l) && pred(l.billHead)).reduce((s, l) => s + (Number(l.amount) || 0), 0);
    const otherWards = lines.filter((l) => !inWard(l)).reduce((s, l) => s + (Number(l.amount) || 0), 0);
    const netAmt = depBilAmt - discount - otherWards;
    const diaAmt = sumOf((h) => wwpHas(h, WWP_DIALYSIS_KEYWORDS));
    const pharmAmt = sumOf(wwpIsPharm) + (d && !d.pharmacyBillExcluded ? Number(d.pharmacyAmount) || 0 : 0);
    const consRmoAmt = sumOf((h) => !wwpIsPharm(h) && wwpHas(h, WWP_CONS_KEYWORDS));
    const procedureAmt = sumOf((h) => !wwpIsPharm(h) && !wwpHas(h, WWP_CONS_KEYWORDS) && wwpHas(h, WWP_PROCEDURE_KEYWORDS));
    const tafd = netAmt - diaAmt - pharmAmt - consRmoAmt - procedureAmt;
    return {
      admissionNo: a.admissionNo, patientName: a.patientName,
      depBilAmt: round2(depBilAmt), discount: round2(discount), otherWards: round2(otherWards), netAmt: round2(netAmt),
      diaAmt: round2(diaAmt), pharmAmt: round2(pharmAmt), consRmoAmt: round2(consRmoAmt), procedureAmt: round2(procedureAmt), tafd: round2(tafd),
    };
  };

  const wardsOut = [];
  const grand = emptyPaymentTotal();
  for (const room of rooms) {
    const rows = scoped.filter((a) => homeWardOf.get(a.id) === room.id).map(rowOf);
    if (!rows.length) continue;
    const wardTotal = sumPaymentRows(rows);
    Object.keys(grand).forEach((k) => { grand[k] += wardTotal[k]; });
    wardsOut.push({ id: room.id, code: room.code, name: room.name, rows, total: wardTotal });
  }

  const salaryN = Number(salary) || 0;
  const shareN = Number(sharePercent) || 0;
  const addN = Number(otherAdd) || 0;
  const lessN = Number(otherLess) || 0;
  // Not confirmed against a real printout (no summary/footer visible in the
  // reference screenshot) — Salary/Share%/Other Add/Other Less are applied
  // once, against the grand TAFD across every selected ward.
  const netPayable = (grand.tafd * shareN) / 100 + salaryN + addN - lessN;

  return {
    wards: wardsOut,
    grandTotal: grand,
    summary: { salary: salaryN, sharePercent: shareN, otherAdd: addN, otherLess: lessN, netPayable, patientType: ptype },
  };
}

function emptyPaymentTotal() {
  return { depBilAmt: 0, discount: 0, otherWards: 0, netAmt: 0, diaAmt: 0, pharmAmt: 0, consRmoAmt: 0, procedureAmt: 0, tafd: 0 };
}
function sumPaymentRows(rows) {
  return rows.reduce((acc, r) => {
    Object.keys(acc).forEach((k) => { acc[k] += r[k]; });
    return acc;
  }, emptyPaymentTotal());
}

// ─── Department wise Monthly Comparison ───────────────────────────────────────
// Rows = ClinicDepartment (Bill Heads-style code range filter), columns = the
// individual months picked in the filter (not a continuous range — a
// scattered pick-list, so the query spans min->max month once and then
// buckets in JS rather than querying per month).
//
// Counts come from the same two "Patient List" sources getPatientVisits
// already merges (legacy PatientVisit rows + new ClinicOpdVisit rows),
// matched to a ClinicDepartment by case-insensitive name — PLUS
// ClinicAdmission rows counted directly into the "ADMISSION" department,
// since that department already exists as real data in PatientVisit
// (confirmed: `department='ADMISSION'` rows exist there) but new
// ClinicAdmission-sourced admissions have no PatientVisit/ClinicOpdVisit row
// at all, so they'd be invisible without this. Known gap: a handful of
// legacy PatientVisit department strings don't match a ClinicDepartment name
// exactly (typos like "ECO" vs "Echo", or a slightly reworded Emergency
// variant) — those rows won't land in any department bucket.
// Department wise Monthly Comparison (owner, 2026-10-29): rows are the same
// departments as Department wise Patients / Revenue Dashboard — every
// spelling of a department counted under one name (canonicalRevenueDept), in
// the filter's list order; From / To (names) pick a stretch of that list.
// Admissions come from ClinicAdmission only (the legacy "ADMISSION" visit
// rows are the same files), and cancelled slips don't count.
const MONTHLY_DEPT_ORDER = [
  'General OPD', 'Consultant OPD', 'Emergency', 'Dental OPD', 'Therapy',
  'Laboratory', 'Ultra Sound, Echo & Color Doppler', 'Radiology',
  'Blood Bank', 'Miscellaneous', 'Ambulance', 'Admission', 'Antenatal',
].map(canonicalRevenueDept);
const monthlyDeptRank = (name) => {
  const i = MONTHLY_DEPT_ORDER.indexOf(canonicalRevenueDept(name));
  return i === -1 ? MONTHLY_DEPT_ORDER.length : i;
};

async function getDepartmentMonthlyComparison({ deptFrom, deptTo, months }) {
  if (!months || !months.length) return { departments: [], months: [], columnTotals: {}, grandTotal: 0 };
  const sortedMonths = [...months].sort();

  const rangeFrom = new Date(`${sortedMonths[0]}-01T00:00:00`);
  const [ly, lm] = sortedMonths[sortedMonths.length - 1].split('-').map(Number);
  const rangeTo = new Date(ly, lm, 0, 23, 59, 59);
  // PatientVisit.visitDate is date-only — its bounds are the plain dates.
  const lastDay = new Date(Date.UTC(ly, lm, 0)).toISOString().slice(0, 10);
  const visitRange = { gte: new Date(`${sortedMonths[0]}-01T00:00:00.000Z`), lte: new Date(`${lastDay}T23:59:59.999Z`) };

  let lo = deptFrom ? monthlyDeptRank(deptFrom) : -Infinity;
  let hi = deptTo ? monthlyDeptRank(deptTo) : Infinity;
  if (lo > hi) [lo, hi] = [hi, lo];
  // To = the list's last department also takes in anything not on the list.
  if (hi === MONTHLY_DEPT_ORDER.length - 1) hi = Infinity;

  const [oldVisits, opdVisits, admissions] = await Promise.all([
    prisma.patientVisit.findMany({
      where: { visitDate: visitRange, NOT: { paymentType: { in: ['CANCELED', 'Canceled', 'canceled', 'CANCELLED', 'Cancelled', 'cancelled'] } } },
      select: { department: true, visitDate: true },
    }),
    prisma.clinicOpdVisit.findMany({ where: { createdAt: { gte: rangeFrom, lte: rangeTo }, status: { not: 'cancelled' } }, select: { department: true, createdAt: true } }),
    prisma.clinicAdmission.findMany({ where: { createdAt: { gte: rangeFrom, lte: rangeTo } }, select: { createdAt: true } }),
  ]);

  const monthKey = (d) => { const dt = new Date(d); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`; };
  // visitDate is a plain date (UTC midnight) — its month is the UTC one.
  const visitMonthKey = (d) => new Date(d).toISOString().slice(0, 7);

  const counts = new Map(); // canonical dept -> Map(monthKey -> count)
  const bump = (dept, mKey) => {
    if (!counts.has(dept)) counts.set(dept, new Map());
    const m = counts.get(dept);
    m.set(mKey, (m.get(mKey) || 0) + 1);
  };
  oldVisits.forEach((v) => {
    const dept = canonicalRevenueDept(v.department);
    if (dept !== 'Admission') bump(dept, visitMonthKey(v.visitDate));
  });
  opdVisits.forEach((v) => bump(canonicalRevenueDept(v.department), monthKey(v.createdAt)));
  admissions.forEach((a) => bump('Admission', monthKey(a.createdAt)));

  // Every listed department shows (0 if none that month); anything else
  // only when it had visits.
  const rows = [...new Set([...MONTHLY_DEPT_ORDER, ...counts.keys()])]
    .filter((dept) => { const r = monthlyDeptRank(dept); return r >= lo && r <= hi; })
    .sort((a, b) => (monthlyDeptRank(a) - monthlyDeptRank(b)) || a.localeCompare(b))
    .map((dept) => {
      const m = counts.get(dept) || new Map();
      const cells = {};
      sortedMonths.forEach((mo) => { cells[mo] = m.get(mo) || 0; });
      const rowTotal = Object.values(cells).reduce((sum, v) => sum + v, 0);
      return { id: dept, code: '', name: dept, cells, rowTotal };
    })
    .filter((r) => r.rowTotal > 0 || MONTHLY_DEPT_ORDER.includes(r.name));

  const columnTotals = {};
  sortedMonths.forEach((mo) => { columnTotals[mo] = rows.reduce((sum, r) => sum + r.cells[mo], 0); });
  const grandTotal = Object.values(columnTotals).reduce((sum, v) => sum + v, 0);

  return { departments: rows, months: sortedMonths, columnTotals, grandTotal };
}

// ─── Cancel & Refund Slip History ─────────────────────────────────────────────
// Self-designed (no legacy screenshot) — a straightforward audit trail over
// the cancel/refund fields Cancel Slip and Slip Refund already write:
//   Cancelled -> ClinicOpdVisit only (cancelReason/cancelledAt/cancelledBy;
//     PatientVisit, the legacy bulk-imported table, has no cancel fields at
//     all — cancellation is a new-system-only feature).
//   Refunded -> both ClinicOpdVisit and PatientVisit (refundReason/
//     refundedAt/refundedBy exist on both, mirroring searchVisitsForRefund's
//     own two-source merge).
// A visit can appear as BOTH a Cancelled row and a Refunded row (cancelling
// a slip doesn't auto-refund it) — that's intentional, not a duplicate.
// refund/refundReason/refundedAt are single fields, not a log, so a
// multi-part refund only ever shows its latest reason/amount-to-date here.
async function getCancelRefundHistory({ type = 'all', dateFrom, dateTo, search }) {
  const fromDt = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
  const toDt   = dateTo   ? new Date(`${dateTo}T23:59:59`)   : null;
  const inRange = (d) => {
    if (!d) return false;
    const dt = new Date(d);
    if (fromDt && dt < fromDt) return false;
    if (toDt && dt > toDt) return false;
    return true;
  };
  const term = (search || '').trim().toLowerCase();
  const matches = (name, slip) => !term || (name || '').toLowerCase().includes(term) || String(slip || '').toLowerCase().includes(term);

  const rows = [];

  if (type === 'all' || type === 'cancelled') {
    const [cancelled, cancelledAnt] = await Promise.all([
      prisma.clinicOpdVisit.findMany({
        where: { status: 'cancelled' },
        select: { id: true, serialNo: true, patientName: true, department: true, receive: true, cancelReason: true, cancelNote: true, cancelledAt: true, cancelledBy: true },
      }),
      prisma.clinicAntenatal.findMany({ where: { status: 'cancelled' } }),
    ]);
    cancelledAnt.forEach((a) => {
      const slip = a.serialNo || a.antenatalNo;
      if (!inRange(a.cancelledAt)) return;
      if (!matches(a.patientName, slip)) return;
      rows.push({
        source: 'antenatal', id: a.id, slipNo: slip, patientName: a.patientName, department: 'Antenatal',
        type: 'Cancelled', amount: Number(a.amount) || 0,
        reason: a.cancelReason || '', note: a.cancelNote || '',
        doneBy: a.cancelledBy || '', doneAt: a.cancelledAt,
      });
    });
    cancelled.forEach((v) => {
      if (!inRange(v.cancelledAt)) return;
      if (!matches(v.patientName, v.serialNo)) return;
      rows.push({
        source: 'opd', id: v.id, slipNo: v.serialNo, patientName: v.patientName, department: v.department,
        type: 'Cancelled', amount: Number(v.receive) || 0,
        reason: v.cancelReason || '', note: v.cancelNote || '',
        doneBy: v.cancelledBy || '', doneAt: v.cancelledAt,
      });
    });
  }

  if (type === 'all' || type === 'refunded') {
    const [opdRefunded, pvRefunded] = await Promise.all([
      prisma.clinicOpdVisit.findMany({
        where: { refundedAt: { not: null } },
        select: { id: true, serialNo: true, patientName: true, department: true, refund: true, refundReason: true, refundNote: true, refundedAt: true, refundedBy: true },
      }),
      prisma.patientVisit.findMany({
        where: { refundedAt: { not: null } },
        select: { id: true, serialNo: true, patientName: true, department: true, refund: true, refundReason: true, refundNote: true, refundedAt: true, refundedBy: true },
      }),
    ]);
    opdRefunded.forEach((v) => {
      if (!inRange(v.refundedAt)) return;
      if (!matches(v.patientName, v.serialNo)) return;
      rows.push({
        source: 'opd', id: v.id, slipNo: v.serialNo, patientName: v.patientName, department: v.department,
        type: 'Refunded', amount: Number(v.refund) || 0,
        reason: v.refundReason || '', note: v.refundNote || '',
        doneBy: v.refundedBy || '', doneAt: v.refundedAt,
      });
    });
    pvRefunded.forEach((v) => {
      if (!inRange(v.refundedAt)) return;
      if (!matches(v.patientName, v.serialNo)) return;
      rows.push({
        source: 'pv', id: v.id, slipNo: String(v.serialNo ?? ''), patientName: v.patientName, department: v.department,
        type: 'Refunded', amount: Number(v.refund) || 0,
        reason: v.refundReason || '', note: v.refundNote || '',
        doneBy: v.refundedBy || '', doneAt: v.refundedAt,
      });
    });
  }

  rows.sort((a, b) => new Date(b.doneAt) - new Date(a.doneAt));

  const summary = {
    cancelledCount: 0, cancelledAmount: 0,
    refundedCount: 0, refundedAmount: 0,
  };
  rows.forEach((r) => {
    if (r.type === 'Cancelled') { summary.cancelledCount += 1; summary.cancelledAmount += r.amount; }
    else { summary.refundedCount += 1; summary.refundedAmount += r.amount; }
  });

  return { rows, summary };
}

// ─── Doctor Schedule Report ────────────────────────────────────────────────────
// Self-designed (no legacy screenshot) — the Doctors/Consultant parameter
// screen already carries everything a schedule needs (per ClinicDoctorSubDept
// pairing: department, sub-department, consultantDays, from/toTime, onCall),
// this just filters and shapes that same data as a report. Only doctors with
// >=1 sub-dept assignment show up — a doctor with none (e.g. a payee-type
// placeholder like "Admission Deposit") has no schedule to report.
// ─── Reports > General Payment Date Wise ──────────────────────────────────────
// Payments that came in through Pending Draft (Cash GL), for any date — the
// day's ones show up the moment they're saved (real time), and they stay
// under their date after Day Close posts them into a voucher (owner,
// 2026-10-22). Mirrors the old system's "General Payment Date Wise":
// one block per business day, each line PayDate · Code · Particulars ·
// Amount. Code = the payee's ClinicDoctor code when the payee is a doctor
// (matched by name, case/spacing ignored). doctorId narrows to one
// consultant's payments.
// Both books (owner, 2026-10-24): non-corporate drafts = 'cash', corporate
// drafts = 'panel' — the report prints a Cash page and a Panel page per day.
// Clinic refund drafts (clinicRefundKind set) are patient refunds, not
// general payments, so they're left out.
async function getGeneralPaymentReport({ fromDate, toDate, doctorId }) {
  const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const where = { status: { in: ['pending', 'posted'] }, entityType: { in: ['non-corporate', 'corporate'] }, clinicRefundKind: null };
  if (isYmd(fromDate) || isYmd(toDate)) {
    where.businessDate = {};
    if (isYmd(fromDate)) where.businessDate.gte = fromDate;
    if (isYmd(toDate)) where.businessDate.lte = toDate;
  }
  const [drafts, doctors] = await Promise.all([
    prisma.accVoucherExpenseDraft.findMany({ where, orderBy: [{ businessDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] }),
    prisma.clinicDoctor.findMany({ select: { id: true, code: true, name: true } }),
  ]);
  const key = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const doctorByName = new Map(doctors.map((d) => [key(d.name), d]));
  const wanted = doctorId ? doctors.find((d) => d.id === Number(doctorId)) : null;
  if (doctorId && !wanted) return { rows: [], cashTotal: 0, panelTotal: 0, total: 0 };

  const rows = [];
  for (const d of drafts) {
    const doc = doctorByName.get(key(d.payeeName)) || null;
    if (wanted && doc?.id !== wanted.id) continue;
    rows.push({
      id: d.id,
      businessDate: d.businessDate,
      book: d.entityType === 'corporate' ? 'panel' : 'cash',
      mode: d.mode || 'cash',
      code: doc?.code || '',
      payeeName: d.payeeName || '',
      accountName: d.accountName || '',
      particulars: d.particulars || '',
      amount: Number(d.amount) || 0,
      createdByName: d.createdByName || '',
      createdAt: d.createdAt,
      posted: d.status === 'posted',
    });
  }
  const sum = (list) => list.reduce((s, r) => s + r.amount, 0);
  const cashTotal = sum(rows.filter((r) => r.book === 'cash'));
  const panelTotal = sum(rows.filter((r) => r.book === 'panel'));
  return { rows, cashTotal, panelTotal, total: cashTotal + panelTotal };
}

async function getDoctorScheduleReport({ doctorFromCode, doctorToCode, deptFromCode, deptToCode, activeOnly, day }) {
  const doctorWhere = {};
  if (doctorFromCode || doctorToCode) {
    doctorWhere.code = {};
    if (doctorFromCode) doctorWhere.code.gte = doctorFromCode;
    if (doctorToCode) doctorWhere.code.lte = doctorToCode;
  }
  if (activeOnly) doctorWhere.status = 'active';

  const doctors = await prisma.clinicDoctor.findMany({
    where: doctorWhere,
    include: {
      staffCategory: { select: { name: true } },
      subDepts: {
        include: { subDept: { include: { department: { select: { code: true, name: true } } } } },
        orderBy: { id: 'asc' },
      },
    },
    orderBy: { code: 'asc' },
  });

  const deptInRange = (code) => {
    if (!deptFromCode && !deptToCode) return true;
    if (deptFromCode && code < deptFromCode) return false;
    if (deptToCode && code > deptToCode) return false;
    return true;
  };

  // A row with no days of its own uses the doctor's days, the same rule the
  // slip screens use to list who is sitting today (getAvailableDoctors).
  const daysOf = (sd, d) => (sd.consultantDays?.length ? sd.consultantDays : (d.consultantDays || []));

  const result = doctors
    .map((d) => {
      const schedules = d.subDepts
        .filter((sd) => deptInRange(sd.subDept?.department?.code || ''))
        // Day filter — only schedule rows that actually run on the selected
        // day; a doctor with no such row drops out entirely below (same
        // !schedules.length guard already used for the dept-range filter).
        .filter((sd) => !day || daysOf(sd, d).includes(day))
        .map((sd) => ({
          department: sd.subDept?.department?.name || 'Unspecified',
          subDept: sd.subDept?.name || 'Unspecified',
          days: daysOf(sd, d),
          fromTime: sd.fromTime || null,
          toTime: sd.toTime || null,
          onCall: sd.onCall,
        }));
      if (!schedules.length) return null;
      return { code: d.code, name: d.name, speciality: d.speciality, staffCategory: d.staffCategory?.name || null, status: d.status, schedules };
    })
    .filter(Boolean);

  return { doctors: result };
}

// ─── User (by Date) Summary ──────────────────────────────────────────────────
// "User" here = the logged-in User Management account that created the visit
// (createdByUserId/createdByName, tagged automatically since the Shift
// feature was added) — only visits created after that point have this, same
// caveat as the Shift/User report above.
async function getUserDateSummary({ userId, date, shift, userName }) {
  // The Super Admin login isn't a row in the users table (owner, 2026-10-29)
  // — its slips are tagged 'super-admin' and must still be reportable.
  const user = userId === 'super-admin'
    ? { id: userId, name: userName || 'Super Admin' }
    : await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!user) throw Object.assign(new Error('User not found'), { status: 404 });

  // The hospital business day: 08:00 → 07:59:59 next morning (server runs
  // on PKT), so Shift C's after-midnight hours stay on their own day.
  const dayStart = new Date(date + 'T08:00:00');
  const dayEnd   = new Date(dayStart.getTime() + 24 * 3600 * 1000 - 1);
  const visits = await prisma.clinicOpdVisit.findMany({
    where: { createdByUserId: userId, createdAt: { gte: dayStart, lte: dayEnd } },
  });

  const shifts = await prisma.clinicShift.findMany({ orderBy: { id: 'asc' } });
  const resolveShift = (dt) => {
    const hhmm = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    return shifts.find(s => shiftCovers(hhmm, s.fromTime, s.toTime))?.name || null;
  };

  // Shift picked by id (a name is still accepted from old links) — a slip
  // that recorded its shift id matches by id, so renaming a shift doesn't
  // drop its older slips; slips without one go by their time.
  const picked = (!shift || shift === 'ALL') ? null
    : shifts.find(s => String(s.id) === String(shift)) || shifts.find(s => s.name === shift) || { id: null, name: shift };
  const scoped = !picked
    ? visits
    : visits.filter(v => (v.shiftId ? v.shiftId === picked.id : resolveShift(v.createdAt) === picked.name));

  const ptMap = new Map();
  for (const v of scoped) {
    const pt = v.paymentType || 'cash';
    const dept = v.department || 'Unknown';
    if (!ptMap.has(pt)) ptMap.set(pt, new Map());
    const dm = ptMap.get(pt);
    if (!dm.has(dept)) dm.set(dept, { count: 0, amount: 0 });
    const e = dm.get(dept);
    e.count += 1;
    e.amount += Number(v.receive) || 0;
  }

  const groups = [...ptMap.entries()].map(([paymentType, dm]) => ({
    paymentType,
    depts: [...dm.entries()].map(([dept, e]) => ({ dept, ...e })).sort((a, b) => a.dept.localeCompare(b.dept)),
    total: [...dm.values()].reduce((s, e) => ({ count: s.count + e.count, amount: s.amount + e.amount }), { count: 0, amount: 0 }),
  }));

  const usedShift = picked ? picked.name : 'ALL';
  const grandTotal = groups.reduce((s, g) => ({ count: s.count + g.total.count, amount: s.amount + g.total.amount }), { count: 0, amount: 0 });

  return { userName: user.name, shiftUsed: usedShift, groups, grandTotal };
}

async function receiveBalancePayment(id, amount, paymentType, { serialNo, actor = null } = {}) {
  const mode = receivingMode(paymentType);
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { id: Number(id) } });
  if (!visit) throw new Error('Visit not found');
  const balance = visit.totalAmount - visit.receive;
  if (amount <= 0 || amount > balance + 0.01) throw new Error('Invalid amount');
  // The receipt's own Slip # — blank = the next number from the locked
  // counter (auto numbering, numbering.service.js); only the Super Admin types one.
  const typed = String(serialNo ?? '').trim();
  if (typed) await assertSerialNoAvailable(typed, { patientName: visit.patientName });
  // The slip's own `receive` still gets the top-up (getBalanceSlips/every
  // other screen reads "balance owed" as totalAmount - receive) — but a
  // ClinicOpdBalancePayment row is what lets Patient List/revenue reports
  // show this money on the day it was actually collected, same as
  // ClinicAdmissionPayment does for admission top-ups.
  return numbering.withNumbers([{ kind: 'slip', typed }], {
    actor, usedFor: `Balance receipt of Slip # ${visit.serialNo} — ${visit.patientName || ''}`,
  }, async (nums, tx) => {
    const updated = await tx.clinicOpdVisit.update({
      where: { id: Number(id) },
      data:  { receive: visit.receive + amount },
      select: { id: true, serialNo: true, patientName: true, totalAmount: true, receive: true },
    });
    const payment = await tx.clinicOpdBalancePayment.create({
      data: {
        visitId: Number(id), amount, paymentType: mode, serialNo: nums.slip,
        // Who took the money — Cashier Handover (migration 091).
        createdByUserId: actor?.userId || null,
        createdByName: actor?.name || null,
      },
    });
    return { ...updated, receiptSerialNo: payment.serialNo, paymentId: payment.id };
  });
}

// ─── Medicine List (Pharmacy Price List) ─────────────────────────────────────

async function getMedicineList({ search, status } = {}) {
  const where = {};
  if (status && status !== 'all') where.status = status;
  const q = String(search || '').trim();
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
    ];
  }
  return prisma.clinicMedicine.findMany({ where, orderBy: { name: 'asc' } });
}

async function createMedicine({ code, name, packSize, retailPrice, tradePrice }) {
  const cleanCode = String(code || '').trim();
  const cleanName = String(name || '').trim();
  if (!cleanCode) throw Object.assign(new Error('Medicine code is required'), { status: 400 });
  if (!cleanName) throw Object.assign(new Error('Medicine name is required'), { status: 400 });
  const existing = await prisma.clinicMedicine.findUnique({ where: { code: cleanCode } });
  if (existing) throw Object.assign(new Error('This code already exists'), { status: 400 });
  return prisma.clinicMedicine.create({
    data: {
      code: cleanCode,
      name: cleanName,
      packSize: packSize ? String(packSize).trim() : null,
      retailPrice: Number(retailPrice) || 0,
      tradePrice: Number(tradePrice) || 0,
    },
  });
}

async function updateMedicine(id, { code, name, packSize, retailPrice, tradePrice, status }) {
  const medicine = await prisma.clinicMedicine.findUnique({ where: { id: Number(id) } });
  if (!medicine) throw Object.assign(new Error('Medicine not found'), { status: 404 });
  const data = {};
  if (code !== undefined) {
    const cleanCode = String(code).trim();
    if (!cleanCode) throw Object.assign(new Error('Medicine code is required'), { status: 400 });
    if (cleanCode !== medicine.code) {
      const dup = await prisma.clinicMedicine.findUnique({ where: { code: cleanCode } });
      if (dup) throw Object.assign(new Error('This code already exists'), { status: 400 });
    }
    data.code = cleanCode;
  }
  if (name !== undefined) {
    const cleanName = String(name).trim();
    if (!cleanName) throw Object.assign(new Error('Medicine name is required'), { status: 400 });
    data.name = cleanName;
  }
  if (packSize !== undefined) data.packSize = packSize ? String(packSize).trim() : null;
  if (retailPrice !== undefined) data.retailPrice = Number(retailPrice) || 0;
  if (tradePrice !== undefined) data.tradePrice = Number(tradePrice) || 0;
  if (status !== undefined) data.status = status === 'inactive' ? 'inactive' : 'active';
  return prisma.clinicMedicine.update({ where: { id: Number(id) }, data });
}

async function deleteMedicine(id) {
  const medicine = await prisma.clinicMedicine.findUnique({ where: { id: Number(id) } });
  if (!medicine) throw Object.assign(new Error('Medicine not found'), { status: 404 });
  await prisma.clinicMedicine.delete({ where: { id: Number(id) } });
  return { deleted: true };
}

// Dry-run: file ke rows ko live DB codes se compare karke sirf counts/warnings
// deta hai, kuch likhta nahi — Panel Cheque import ka wahi established pattern.
async function previewMedicineImport(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error('No row found'), { status: 400 });
  const codes = [...new Set(rows.map((r) => String(r.code || '').trim()).filter(Boolean))];
  const existing = codes.length
    ? await prisma.clinicMedicine.findMany({ where: { code: { in: codes } }, select: { code: true } })
    : [];
  const existingSet = new Set(existing.map((e) => e.code));
  const seenInFile = new Set();
  const duplicatesInFile = new Set();
  let willCreate = 0, willUpdate = 0, blank = 0;
  let totalRetail = 0, totalTrade = 0;
  for (const r of rows) {
    const code = String(r.code || '').trim();
    const name = String(r.name || '').trim();
    if (!code || !name) { blank += 1; continue; }
    if (seenInFile.has(code)) { duplicatesInFile.add(code); continue; }
    seenInFile.add(code);
    if (existingSet.has(code)) willUpdate += 1; else willCreate += 1;
    totalRetail += Number(r.retailPrice) || 0;
    totalTrade += Number(r.tradePrice) || 0;
  }
  return {
    totalRows: rows.length, willCreate, willUpdate, blank,
    duplicatesInFile: [...duplicatesInFile], totalRetail, totalTrade,
  };
}

// Actual writer — upsert by `code` (yehi legacy "id" column hai, file mein).
// Re-upload hamesha safe hai: existing medicine ka naam/price bas refresh
// hota hai, koi duplicate row nahi banti.
async function confirmMedicineImport(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Object.assign(new Error('No row found'), { status: 400 });
  const codes = [...new Set(rows.map((r) => String(r.code || '').trim()).filter(Boolean))];
  const existing = codes.length
    ? await prisma.clinicMedicine.findMany({ where: { code: { in: codes } }, select: { code: true } })
    : [];
  const existingSet = new Set(existing.map((e) => e.code));
  const seenInFile = new Set();
  let created = 0, updated = 0, skipped = 0;
  const BATCH = 50;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    await Promise.all(batch.map(async (r) => {
      const code = String(r.code || '').trim();
      const name = String(r.name || '').trim();
      if (!code || !name || seenInFile.has(code)) { skipped += 1; return; }
      seenInFile.add(code);
      const packSize = (r.packSize !== undefined && r.packSize !== null && String(r.packSize).trim() !== '')
        ? String(r.packSize).trim() : null;
      const retailPrice = Number(r.retailPrice) || 0;
      const tradePrice = Number(r.tradePrice) || 0;
      const isUpdate = existingSet.has(code);
      await prisma.clinicMedicine.upsert({
        where: { code },
        create: { code, name, packSize, retailPrice, tradePrice },
        update: { name, packSize, retailPrice, tradePrice },
      });
      if (isUpdate) updated += 1; else created += 1;
    }));
  }
  return { created, updated, skipped };
}

// ─── Cashier Handover ───────────────────────────────────────────────────────
// Reception items list — deliberately independent of Inventory's
// AssetInstance/GRN/GIN tracking (per explicit request): a Handover only
// ever READS this list (snapshots it into assetsJson), never writes to it —
// managing the list itself is a separate CRUD screen.
async function listReceptionAssets() {
  return prisma.clinicReceptionAsset.findMany({ orderBy: { name: 'asc' } });
}

async function createReceptionAsset({ name, quantity, condition, notes }) {
  if (!name || !String(name).trim()) throw Object.assign(new Error('Item name is required'), { status: 400 });
  return prisma.clinicReceptionAsset.create({
    data: {
      name: String(name).trim(),
      quantity: Number(quantity) || 0,
      condition: condition || 'working',
      notes: notes || null,
    },
  });
}

async function updateReceptionAsset(id, { name, quantity, condition, notes }) {
  const existing = await prisma.clinicReceptionAsset.findUnique({ where: { id: Number(id) } });
  if (!existing) throw Object.assign(new Error('Item not found'), { status: 404 });
  return prisma.clinicReceptionAsset.update({
    where: { id: Number(id) },
    data: {
      ...(name !== undefined ? { name: String(name).trim() } : {}),
      ...(quantity !== undefined ? { quantity: Number(quantity) || 0 } : {}),
      ...(condition !== undefined ? { condition } : {}),
      ...(notes !== undefined ? { notes: notes || null } : {}),
    },
  });
}

async function deleteReceptionAsset(id) {
  const existing = await prisma.clinicReceptionAsset.findUnique({ where: { id: Number(id) } });
  if (!existing) throw Object.assign(new Error('Item not found'), { status: 404 });
  return prisma.clinicReceptionAsset.delete({ where: { id: Number(id) } });
}

// Hospital business day: 8AM to 7:59:59AM next day — same convention used
// throughout this file and accounts.service.js's own getBusinessDate().
function handoverBusinessDate() {
  const now = new Date();
  if (now.getHours() < 8) now.setDate(now.getDate() - 1);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// Everything a cashier needs to see BEFORE submitting a handover: the
// current Reception assets (reference only — this call never modifies
// them), and today's Cash Handover numbers computed fresh from THEIR OWN
// data only:
//   Total Cash  = their own cash-paymentType ClinicOpdVisit slips created
//                 today (business day) — cancelled visits excluded, that
//                 money was never actually kept (same convention as
//                 getRevenueDashboard/getPatientVisits' OV_CANCELLED).
//   Draft Payments = their own still-pending Voucher Expense drafts saved
//                 today.
//   Net Cash    = Total Cash − Draft Payments.
// ClinicOpdVisit.createdAt is a naive "timestamp without time zone" column
// (see getPatientVisits comment on this same skew class) — compared here
// via raw SQL string literals, not a JS Date passed through Prisma's
// `where`, to avoid the UTC-offset shift bug already fixed elsewhere.
async function getHandoverSummary(userId) {
  if (!userId) throw Object.assign(new Error('userId is required'), { status: 400 });
  const businessDate = handoverBusinessDate();
  const uid = String(userId);

  const assets = await prisma.clinicReceptionAsset.findMany({ orderBy: { name: 'asc' } });

  // createdAt holds UTC, so the PKT window (08:00 → 07:59:59 next morning)
  // goes in as UTC too — compared as plain PKT clock strings it ran 5 hours
  // late and left the morning's cash slips out (owner, 2026-10-29).
  const pktToUtcSql = (d, t) => new Date(`${d}T${t}+05:00`).toISOString().replace('T', ' ').slice(0, 19);
  const dayStart = pktToUtcSql(businessDate, '08:00:00');
  // Up to this moment. createHandover recomputes the summary on Save and
  // saves the handover AT this windowEnd, so the next window starts exactly
  // where this one stopped — nothing falls between two handovers.
  const windowEnd = new Date();
  const toDateTime = windowEnd.toISOString().replace('T', ' ').replace('Z', '');

  // A new handover covers only what happened SINCE this cashier's last
  // handover — otherwise already-handed-over cash shows up again. Whatever
  // that handover's business day (owner, 2026-12-09): the window used to be
  // tied to today's 08:00 business day, so a night-shift cashier who took
  // cash before 08:00 and handed over after 08:00 lost it from every
  // handover. A cashier who never handed over starts at today's 08:00.
  const lastHandover = await prisma.clinicHandover.findFirst({
    where: { fromUserId: uid },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  // Strictly after the last handover, to the millisecond: cut to whole
  // seconds, anything saved in the same second just BEFORE the handover was
  // counted again in the next one (found in testing, 2026-12-03).
  const fromDateTime = lastHandover
    ? new Date(lastHandover.createdAt.getTime() + 1).toISOString().replace('T', ' ').replace('Z', '')
    : dayStart;

  // Every cash this cashier took in the window (owner, 2026-12-03,
  // migration 091) — not only OPD cash slips:
  //   opd                OPD cash slips
  //   admissionAdvance   cash (private) admission advance
  //   admissionReceiving cash Receiving against Admission, Cash Pending too
  //   antenatal          cash (private) Antenatal registration
  //   balance            cash Receive Balance Slip
  // Receipts count on receivedAt (as Patients List does), the rest on
  // createdAt — and ALL from the same window (since this cashier's last
  // handover today), so a second handover never counts anything twice.
  // Credit Card / JazzCash / Panel are not drawer cash and stay out.
  // OPD = what the slip took when it was made: a Receive Balance adds its
  // amount to the slip's `receive` too, so the balance receipts are taken
  // back out here (owner, 2026-12-09 — same as Patients List). Each balance
  // counts once, on its own row: its own cashier, mode and time. Before, a
  // balance was counted twice, a CC / JazzCash balance showed as cash, and
  // another cashier's balance also landed on the slip's cashier.
  // A cancelled slip still counts for its maker — the cash came in — and
  // comes off the handover of whoever CANCELLED it, when they cancelled it
  // (cancelledSql below; owner, 2026-12-16). Only cancels from before
  // migration 102 (no cancelledByUserId) keep the old rule: left out of the
  // maker's cash, deducted nowhere else.
  // $1/$2 = the window; `who` narrows to one cashier ($3) or to rows that
  // never recorded who took them.
  const OLD_CANCEL = (t) => `LOWER(COALESCE(${t}status, '')) IN ('cancelled', 'canceled') AND ${t}"cancelledByUserId" IS NULL`;
  const cashSourcesSql = (who, { skipExcel = false } = {}) => `
    SELECT 'opd' AS src, v."serialNo" AS no, v."createdAt" AS at,
           GREATEST(COALESCE(v.receive, 0)
             - COALESCE((SELECT SUM(b.amount) FROM "ClinicOpdBalancePayment" b WHERE b."visitId" = v.id), 0), 0)::numeric AS amt
      FROM "ClinicOpdVisit" v
     WHERE ${who} AND LOWER(v."paymentType") = 'cash'
       AND NOT (${OLD_CANCEL('v.')})
       AND v."createdAt" BETWEEN $1::timestamp AND $2::timestamp
    UNION ALL
    SELECT 'admissionAdvance', "serialNo", "createdAt", COALESCE("advancePayment", 0)::numeric
      FROM "ClinicAdmission"
     WHERE ${who} AND LOWER(COALESCE("patientCategory", '')) = 'private'
       AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')
       AND COALESCE("advancePayment", 0) > 0
       AND "createdAt" BETWEEN $1::timestamp AND $2::timestamp
       ${skipExcel ? `AND NOT ${ADMISSION_IS_EXCEL_ROW}` : ''}
    UNION ALL
    SELECT 'admissionReceiving', "serialNo", "receivedAt", COALESCE(amount, 0)::numeric
      FROM "ClinicAdmissionPayment"
     WHERE ${who} AND LOWER(COALESCE("paymentType", 'cash')) = 'cash'
       AND "receivedAt" BETWEEN $1::timestamp AND $2::timestamp
       ${skipExcel ? `AND NOT ${PAYMENT_IS_EXCEL_ROW}` : ''}
    UNION ALL
    SELECT 'antenatal', "serialNo", "createdAt", COALESCE(amount, 0)::numeric
      FROM "ClinicAntenatal"
     WHERE ${who} AND LOWER(COALESCE("paymentType", 'private')) = 'private'
       AND NOT (${OLD_CANCEL('')})
       AND "createdAt" BETWEEN $1::timestamp AND $2::timestamp
    UNION ALL
    SELECT 'balance', "serialNo", "receivedAt", COALESCE(amount, 0)::numeric
      FROM "ClinicOpdBalancePayment"
     WHERE ${who} AND LOWER(COALESCE("paymentType", 'cash')) = 'cash'
       AND "receivedAt" BETWEEN $1::timestamp AND $2::timestamp`;
  const mine = cashSourcesSql('"createdByUserId" = $3');
  // Cancelled Slips (owner, 2026-12-16; migration 102): cash slips THIS
  // cashier cancelled in the window — the money they paid back from the
  // drawer. OPD = the cash the slip took (as in its maker's OPD line) plus
  // its cash Receive Balance receipts, less any Slip Refund already paid
  // (that refund came off as its own draft). Antenatal = its fee (private).
  // Credit Card / JazzCash / Panel slips never put cash in the drawer.
  const cancelledSql = `
    SELECT * FROM (
      SELECT 'opd' AS src, v."serialNo" AS no, v."patientName" AS name, v."cancelledAt" AS at,
             GREATEST(
               CASE WHEN LOWER(v."paymentType") = 'cash'
                    THEN GREATEST(COALESCE(v.receive, 0)
                      - COALESCE((SELECT SUM(b.amount) FROM "ClinicOpdBalancePayment" b WHERE b."visitId" = v.id), 0), 0)
                    ELSE 0 END
               + COALESCE((SELECT SUM(b.amount) FROM "ClinicOpdBalancePayment" b
                            WHERE b."visitId" = v.id AND LOWER(COALESCE(b."paymentType", 'cash')) = 'cash'), 0)
               - COALESCE(v.refund, 0), 0)::numeric AS amt
        FROM "ClinicOpdVisit" v
       WHERE v."cancelledByUserId" = $3
         AND LOWER(COALESCE(v.status, '')) IN ('cancelled', 'canceled')
         AND v."cancelledAt" BETWEEN $1::timestamp AND $2::timestamp
      UNION ALL
      SELECT 'antenatal', COALESCE("serialNo", "antenatalNo"), "patientName", "cancelledAt", COALESCE(amount, 0)::numeric
        FROM "ClinicAntenatal"
       WHERE "cancelledByUserId" = $3 AND LOWER(COALESCE("paymentType", 'private')) = 'private'
         AND LOWER(COALESCE(status, '')) IN ('cancelled', 'canceled')
         AND "cancelledAt" BETWEEN $1::timestamp AND $2::timestamp
    ) c WHERE amt > 0 ORDER BY at`;
  // Cash in the window that never recorded who took it (rows from before
  // migration 091) — on no cashier, but shown, never hidden.
  const noName = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS count, COALESCE(SUM(amt), 0) AS total FROM (${cashSourcesSql('"createdByUserId" IS NULL', { skipExcel: true })}) s WHERE amt > 0`, fromDateTime, toDateTime);
  const unattributedCash = { amount: Number(noName?.[0]?.total || 0), count: Number(noName?.[0]?.count || 0) };
  // This cashier's cash Voucher Expense drafts — pending OR posted (narrowed
  // to each window by createdAt below). The 08:00 Day Close posts the day's
  // drafts into a voucher; counting only 'pending' ones dropped them from
  // every handover saved after 08:00 (Shift C every day), and the cashier
  // was asked for cash already paid out (owner, 2026-12-13). The window
  // alone stops a draft being counted in two handovers. Cash mode only: a
  // bank / cheque / online draft never leaves the drawer. Clinic refund
  // drafts (Slip / Admission Refund) count here too once they carry the
  // refunding user's id (same date).
  const draftsBroad = await prisma.accVoucherExpenseDraft.findMany({
    where: { createdByUserId: uid, mode: { equals: 'cash', mode: 'insensitive' } },
    orderBy: { createdAt: 'asc' },
  });

  // Everything one window holds: the five cash sources, the slip range, the
  // expense drafts and the non-cash. `from` / `to` are UTC timestamp strings.
  const figuresFor = async (from, to) => {
    const CASH_SOURCES = ['opd', 'admissionAdvance', 'admissionReceiving', 'antenatal', 'balance'];
    const [bySource, firstRow, lastRow, cancelledRows] = await Promise.all([
      prisma.$queryRawUnsafe(`SELECT src, COUNT(*)::int AS count, COALESCE(SUM(amt), 0) AS total FROM (${mine}) s GROUP BY src`, from, to, uid),
      prisma.$queryRawUnsafe(`SELECT no, at FROM (${mine}) s ORDER BY at ASC LIMIT 1`, from, to, uid),
      prisma.$queryRawUnsafe(`SELECT no, at FROM (${mine}) s ORDER BY at DESC LIMIT 1`, from, to, uid),
      prisma.$queryRawUnsafe(cancelledSql, from, to, uid),
    ]);
    const cancelledList = cancelledRows.map((r) => ({ source: r.src, serialNo: r.no, patientName: r.name, at: r.at, amount: Number(r.amt) }));
    const cancelled = {
      amount: Math.round(cancelledList.reduce((sum, r) => sum + r.amount, 0) * 100) / 100,
      count: cancelledList.length,
      rows: cancelledList,
    };
    const cashBreakdown = Object.fromEntries(CASH_SOURCES.map((k) => {
      const r = bySource.find((x) => x.src === k);
      return [k, { amount: Number(r?.total || 0), count: Number(r?.count || 0) }];
    }));
    const totalCash = CASH_SOURCES.reduce((sum, k) => sum + cashBreakdown[k].amount, 0);
    const slipCount = CASH_SOURCES.reduce((sum, k) => sum + cashBreakdown[k].count, 0);

    // Same "since last handover" narrowing as the cash slips above — an
    // already-handed-over draft must not reappear (and get counted again as
    // an expense) in the next handover the same day. createdAt is compared
    // via raw SQL string literals (not a JS Date through Prisma's `where`) to
    // avoid the naive-timestamp skew bug already fixed elsewhere.
    const preciseDraftIds = await prisma.$queryRawUnsafe(`
      SELECT id FROM "AccVoucherExpenseDraft" WHERE "createdAt" BETWEEN $1::timestamp AND $2::timestamp
    `, from, to);
    const draftIdSet = new Set(preciseDraftIds.map((r) => r.id));
    // A Cancel Slip's own draft is Rs 0 (an Accounts audit line only) — not
    // listed here; the cancel's money is the Cancelled Slips line above.
    const drafts = draftsBroad.filter((d) => draftIdSet.has(d.id) && !(d.clinicRefundKind && Number(d.amount) === 0));
    const draftPaymentsTotal = drafts.reduce((sum, d) => sum + Number(d.amount), 0);

    // CC / JazzCash / Online this cashier took in the same window (owner,
    // 2026-12-09) — shown and kept with the handover, never added to cash.
    // OPD is what the slip took when made (its later balance receipts count
    // on their own row, in their own mode).
    const nonCashRows = await prisma.$queryRawUnsafe(`
      SELECT mode, COUNT(*)::int AS count, COALESCE(SUM(amt), 0) AS total FROM (
        SELECT LOWER(v."paymentType") AS mode,
               GREATEST(COALESCE(v.receive, 0)
                 - COALESCE((SELECT SUM(b.amount) FROM "ClinicOpdBalancePayment" b WHERE b."visitId" = v.id), 0), 0)::numeric AS amt
          FROM "ClinicOpdVisit" v
         WHERE v."createdByUserId" = $3 AND LOWER(v."paymentType") IN ('cc', 'jazzcash', 'online')
           AND LOWER(COALESCE(v.status, '')) NOT IN ('cancelled', 'canceled')
           AND v."createdAt" BETWEEN $1::timestamp AND $2::timestamp
        UNION ALL
        SELECT LOWER("patientCategory"), COALESCE("advancePayment", 0)::numeric
          FROM "ClinicAdmission"
         WHERE "createdByUserId" = $3 AND LOWER(COALESCE("patientCategory", '')) IN ('cc', 'jazzcash', 'online')
           AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')
           AND COALESCE("advancePayment", 0) > 0
           AND "createdAt" BETWEEN $1::timestamp AND $2::timestamp
        UNION ALL
        SELECT LOWER("paymentType"), COALESCE(amount, 0)::numeric
          FROM "ClinicAdmissionPayment"
         WHERE "createdByUserId" = $3 AND LOWER(COALESCE("paymentType", '')) IN ('cc', 'jazzcash', 'online')
           AND "receivedAt" BETWEEN $1::timestamp AND $2::timestamp
        UNION ALL
        SELECT LOWER("paymentType"), COALESCE(amount, 0)::numeric
          FROM "ClinicOpdBalancePayment"
         WHERE "createdByUserId" = $3 AND LOWER(COALESCE("paymentType", '')) IN ('cc', 'jazzcash', 'online')
           AND "receivedAt" BETWEEN $1::timestamp AND $2::timestamp
      ) n WHERE amt > 0 GROUP BY mode`, from, to, uid);
    const nonCash = Object.fromEntries(['cc', 'jazzcash', 'online'].map((k) => {
      const r = nonCashRows.find((x) => x.mode === k);
      return [k, { amount: Number(r?.total || 0), count: Number(r?.count || 0) }];
    }));

    // Slip serial range — the first and last receipt (by time) this cashier
    // took in the window, over all five sources, so the print can show
    // "worked from slip # X to slip # Y" like the paper sheet.
    return {
      totalCash, slipCount, cashBreakdown,
      firstSlipSerial: firstRow?.[0]?.no || null,
      firstSlipTime: firstRow?.[0]?.at || null,
      lastSlipSerial: lastRow?.[0]?.no || null,
      lastSlipTime: lastRow?.[0]?.at || null,
      draftPaymentsTotal,
      drafts: drafts.map((d) => ({
        id: d.id, amount: Number(d.amount), payeeName: d.payeeName,
        particulars: d.particulars, mainGlName: d.mainGlName,
        clinicRefundKind: d.clinicRefundKind, clinicRefundRef: d.clinicRefundRef,
      })),
      nonCash,
      cancelled,
      netCash: Math.round((totalCash - draftPaymentsTotal - cancelled.amount) * 100) / 100,
    };
  };
  const hasActivity = (f) => f.slipCount > 0 || f.drafts.length > 0 || f.cancelled.count > 0 || Object.values(f.nonCash).some((x) => x.count > 0);

  const all = await figuresFor(fromDateTime, toDateTime);

  // Shift C — two parts on two pages (owner, 2026-12-10). The night shift
  // runs past the 08:00 business-day change (e.g. Baqar 9:00 PM → 9:00 AM),
  // so its handover after 08:00 prints one page for up to 7:59:59 AM (the
  // previous business day) and one from 8:00 AM. Still one handover, one
  // save, one note count. "Shift C" = the shift that is on at 07:59 (Clinic
  // → Parameters → Shift); it applies only when this cashier took money or
  // made an expense in that shift before 08:00 and again from 08:00.
  let parts = null;
  const dayStartAt = new Date(`${businessDate}T08:00:00+05:00`);
  const windowFromAt = lastHandover ? new Date(lastHandover.createdAt.getTime() + 1) : dayStartAt;
  if (windowFromAt < dayStartAt && windowEnd >= dayStartAt) {
    const shifts = await prisma.clinicShift.findMany({ orderBy: { id: 'asc' } });
    const night = shifts.find((x) => shiftCovers('07:59', x.fromTime, x.toTime));
    if (night) {
      const prevDate = new Date(new Date(`${businessDate}T12:00:00+05:00`).getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const nightStartAt = new Date(`${night.fromTime > '07:59' ? prevDate : businessDate}T${night.fromTime}:00+05:00`);
      const utc = (d) => d.toISOString().replace('T', ' ').replace('Z', '');
      // Part 1 ends a microsecond before 08:00 — nothing falls between.
      const cut = `${utc(new Date(dayStartAt.getTime() - 1))}999`;
      const nightFrom = utc(windowFromAt > nightStartAt ? windowFromAt : nightStartAt);
      const [p1, p2, inNight] = await Promise.all([
        figuresFor(fromDateTime, cut),
        figuresFor(utc(dayStartAt), toDateTime),
        figuresFor(nightFrom, cut),
      ]);
      if (hasActivity(inNight) && hasActivity(p2)) {
        parts = [
          { part: 1, shiftName: night.name, businessDate: prevDate, to: new Date(dayStartAt.getTime() - 1), ...p1 },
          { part: 2, shiftName: night.name, businessDate, from: dayStartAt, ...p2 },
        ];
      }
    }
  }

  return {
    businessDate,
    windowEnd,
    nonCash: all.nonCash,
    assets,
    totalCash: all.totalCash, slipCount: all.slipCount, cashBreakdown: all.cashBreakdown, unattributedCash,
    firstSlipSerial: all.firstSlipSerial, firstSlipTime: all.firstSlipTime, lastSlipSerial: all.lastSlipSerial, lastSlipTime: all.lastSlipTime,
    draftPaymentsTotal: all.draftPaymentsTotal,
    drafts: all.drafts,
    cancelled: all.cancelled,
    netCash: all.netCash,
    parts,
  };
}

// Used to gate logout for users with permissions.requiresHandover === true
// (see canBackDate-style helper in permissions.js) — has THIS user already
// submitted a handover for today's business day?
async function getHandoverStatusToday(userId) {
  if (!userId) throw Object.assign(new Error('userId is required'), { status: 400 });
  const businessDate = handoverBusinessDate();
  const existing = await prisma.clinicHandover.findFirst({
    where: { fromUserId: String(userId), businessDate },
    orderBy: { id: 'desc' },
  });
  return { businessDate, done: !!existing, handover: existing || null };
}

async function createHandover({ fromUserId, fromUserName, assetToUserId, assetToUserName, cashToUserId, cashToUserName, pettyCash, assets, totalCash, cashBreakdown, draftPaymentsTotal, drafts, cancelledTotal, otherExpense, otherExpenses, denominations, slipCount, firstSlipSerial, firstSlipTime, lastSlipSerial, lastSlipTime, netCash, notes, temporarySlips }) {
  // Other expenses one by one (owner, 2026-12-04): each needs a name and an
  // amount; the saved Other Expense is their total.
  let otherList = null;
  if (Array.isArray(otherExpenses)) {
    otherList = [];
    for (const e of otherExpenses) {
      const name = String(e?.name ?? '').trim().slice(0, 120);
      const amt = Number(e?.amount);
      if (!name && !(amt > 0)) continue;
      if (!name) throw Object.assign(new Error('Other Expense: enter a name with each amount'), { status: 400 });
      if (!(amt > 0)) throw Object.assign(new Error(`Other Expense "${name}": enter the amount`), { status: 400 });
      otherList.push({ name, amount: Math.round(amt * 100) / 100 });
    }
    otherExpense = otherList.length ? Math.round(otherList.reduce((s, e) => s + e.amount, 0) * 100) / 100 : null;
  }
  if (!fromUserId || !fromUserName) throw Object.assign(new Error('From user required'), { status: 400 });
  // Asset Handover and Cash Handover can go to two different employees —
  // each needs its own receiving user selected, independently.
  if (!assetToUserId || !assetToUserName) throw Object.assign(new Error('Select the employee you are handing the assets over to'), { status: 400 });
  if (!cashToUserId || !cashToUserName) throw Object.assign(new Error('Select the employee you are handing the cash over to'), { status: 400 });

  // The cash is worked out here, on Save, not taken from the screen (owner,
  // 2026-12-09): the screen loads its summary once, and cash taken while it
  // stayed open used to fall in neither handover. If anything changed since
  // the screen loaded, stop — the cashier sees the new figures and counts
  // again. The handover is saved AT the recomputed window's end, so the next
  // window starts exactly there.
  const now = await getHandoverSummary(fromUserId);
  const differs = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) > 0.005;
  // Cancelled Slips (migration 102) — checked when the screen sends it.
  const cancelChanged = cancelledTotal !== undefined && differs(now.cancelled.amount, cancelledTotal);
  if (differs(now.totalCash, totalCash) || Number(now.slipCount) !== (Number(slipCount) || 0) || differs(now.draftPaymentsTotal, draftPaymentsTotal) || cancelChanged) {
    const rs = (n) => `Rs ${Number(n || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
    throw Object.assign(new Error(
      `The figures changed after the screen was opened: Total Cash went from ${rs(totalCash)} to ${rs(now.totalCash)} (${now.slipCount} receipts)`
      + `${differs(now.draftPaymentsTotal, draftPaymentsTotal) ? `, Draft Payments ${rs(now.draftPaymentsTotal)}` : ''}`
      + `${cancelChanged ? `, Cancelled Slips ${rs(now.cancelled.amount)}` : ''}.`
      + ' Check the new figures, count the cash again, then Save.',
    ), { status: 409 });
  }
  const otherNum = (otherExpense != null && otherExpense !== '') ? Number(otherExpense) : 0;
  totalCash = now.totalCash;
  cashBreakdown = now.cashBreakdown;
  slipCount = now.slipCount;
  draftPaymentsTotal = now.draftPaymentsTotal;
  drafts = now.drafts;
  // Serials stay as the cashier left them on the screen (they can be edited
  // there); blank → the computed ones. Times are always the computed ones.
  firstSlipSerial = firstSlipSerial || now.firstSlipSerial;
  lastSlipSerial = lastSlipSerial || now.lastSlipSerial;
  firstSlipTime = now.firstSlipTime;
  lastSlipTime = now.lastSlipTime;
  netCash = Math.round((now.netCash - otherNum) * 100) / 100;

  // Petty Cash (owner, 2026-12-10): the shift's opening cash + parchiyan
  // (migration 098) were removed — the amount the next cashier takes over is
  // written in the Asset section's Petty Cash instead, and it must be filled
  // (0 or more). It is handed over as an asset, so it isn't part of the note
  // count; the count is checked against Net Cash. ClinicShiftOpening and the
  // opening columns stay only for the handovers saved with them.
  const petty = Number(pettyCash);
  if (pettyCash === '' || pettyCash == null || !Number.isFinite(petty) || petty < 0) {
    throw Object.assign(new Error('Enter Petty Cash (0 or more)'), { status: 400 });
  }
  const expectedCash = netCash;
  // Temporary Slips (owner, 2026-12-10; migration 099): one optional amount
  // written under Petty Cash — blank = none; not in the note count.
  const tempSlips = temporarySlips === '' || temporarySlips == null ? null : Number(temporarySlips);
  if (tempSlips != null && (!Number.isFinite(tempSlips) || tempSlips < 0)) {
    throw Object.assign(new Error('Enter a valid Temporary Slips amount (0 or more)'), { status: 400 });
  }

  // The note count is required (owner, 2026-12-09): handovers went in with no
  // count at all, so nobody could tell what cash was physically handed over.
  // With cash to hand over, the count must be filled; if it differs from Net
  // Cash by a rupee or more (short / extra), the reason must be written.
  const counts = Array.isArray(denominations) ? denominations : [];
  if (counts.some((d) => Number(d?.qty) < 0 || !Number.isFinite(Number(d?.qty ?? 0)))) {
    throw Object.assign(new Error('The note count has a wrong quantity'), { status: 400 });
  }
  const counted = Math.round(counts.reduce((sum, d) => sum + (Number(d?.denomination) || 0) * (Number(d?.qty) || 0), 0) * 100) / 100;
  if (expectedCash > 0 && !counts.some((d) => Number(d?.qty) > 0)) {
    throw Object.assign(new Error('Fill in the Cash Denomination Count — the handover cannot be saved without it'), { status: 400 });
  }
  if (Math.abs(counted - expectedCash) >= 1 && !String(notes ?? '').trim()) {
    const diff = Math.round((counted - expectedCash) * 100) / 100;
    throw Object.assign(new Error(`Counted Rs ${counted.toLocaleString('en-PK')} vs Net Cash Rs ${expectedCash.toLocaleString('en-PK')} — Rs ${Math.abs(diff).toLocaleString('en-PK')} ${diff < 0 ? 'short' : 'over'}; write the reason in Notes`), { status: 400 });
  }

  const businessDate = handoverBusinessDate();
  return prisma.clinicHandover.create({
    data: {
      businessDate,
      createdAt: now.windowEnd,
      nonCashJson: now.nonCash,
      fromUserId: String(fromUserId), fromUserName,
      assetToUserId: String(assetToUserId), assetToUserName,
      cashToUserId: String(cashToUserId), cashToUserName,
      pettyCash: Math.round(petty * 100) / 100,
      temporarySlips: tempSlips != null ? Math.round(tempSlips * 100) / 100 : null,
      assetsJson: Array.isArray(assets) ? assets : undefined,
      totalCash: totalCash != null ? Number(totalCash) : null,
      // The five parts of totalCash (migration 091); null on old handovers.
      // Shift C's two parts ride along as `parts` (owner, 2026-12-10), so a
      // reprint gives the same two pages; the Cancelled Slips taken off Net
      // Cash as `cancelled` (owner, 2026-12-16).
      cashBreakdownJson: cashBreakdown && typeof cashBreakdown === 'object'
        ? { ...cashBreakdown, ...(now.cancelled.count ? { cancelled: now.cancelled } : {}), ...(now.parts ? { parts: now.parts } : {}) }
        : undefined,
      draftPaymentsTotal: draftPaymentsTotal != null ? Number(draftPaymentsTotal) : null,
      draftsJson: Array.isArray(drafts) ? drafts : undefined,
      otherExpense: (otherExpense != null && otherExpense !== '') ? Number(otherExpense) : null,
      otherExpensesJson: otherList && otherList.length ? otherList : undefined,
      denominationsJson: Array.isArray(denominations) ? denominations : undefined,
      slipCount: slipCount != null ? Number(slipCount) : null,
      firstSlipSerial: firstSlipSerial || null,
      firstSlipTime: firstSlipTime ? new Date(firstSlipTime) : null,
      lastSlipSerial: lastSlipSerial || null,
      lastSlipTime: lastSlipTime ? new Date(lastSlipTime) : null,
      netCash: netCash != null ? Number(netCash) : null,
      notes: notes || null,
    },
  });
}

// ── Handover Report (owner, 2026-12-10) ────────────────────────────────────
// Every handover saved in the period, whole, so the report shows each one
// exactly as History's Print does (the owner's call the same day — the
// first version's receipt tables were dropped). The period is business days
// (08:00 → 08:00); User = who handed over; Shift = the shift of the
// handover's first slip (Shift C's two-part one keeps its own), so a night
// cashier's 9 AM handover is Shift C's, not Shift A's.
async function getHandoverReport({ from, to, userId, shift } = {}) {
  const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(new Date(`${d}T08:00:00+05:00`).getTime());
  if (!isDay(from) || !isDay(to)) throw Object.assign(new Error('Enter valid From and To dates'), { status: 400 });
  if (from > to) throw Object.assign(new Error('From date must be on or before To date'), { status: 400 });
  const start = new Date(`${from}T08:00:00+05:00`);
  const end = new Date(new Date(`${to}T08:00:00+05:00`).getTime() + 24 * 60 * 60 * 1000);
  const wantUser = userId && userId !== 'ALL' ? String(userId) : null;
  const wantShift = shift && shift !== 'ALL' ? String(shift) : null;

  const shifts = await prisma.clinicShift.findMany({ orderBy: { id: 'asc' } });
  const shiftOf = (d) => {
    const pkt = new Date(new Date(d).getTime() + 5 * 60 * 60 * 1000);
    const hhmm = `${String(pkt.getUTCHours()).padStart(2, '0')}:${String(pkt.getUTCMinutes()).padStart(2, '0')}`;
    return shifts.find((x) => shiftCovers(hhmm, x.fromTime, x.toTime))?.name || null;
  };

  const rows = await prisma.clinicHandover.findMany({
    where: { createdAt: { gte: start, lt: end }, ...(wantUser ? { fromUserId: wantUser } : {}) },
    orderBy: { createdAt: 'asc' },
  });
  const handovers = rows
    .map((h) => ({ ...h, shift: h.cashBreakdownJson?.parts?.[0]?.shiftName || shiftOf(h.firstSlipTime || h.createdAt) }))
    .filter((h) => !wantShift || h.shift === wantShift);

  return { period: { from, to, start, end }, filters: { userId: wantUser, shift: wantShift }, handovers };
}

// History/review list — any combination of date range and/or a specific
// cashier (fromUserId).
async function listHandovers({ fromDate, toDate, userId } = {}) {
  const where = {};
  if (userId) where.fromUserId = String(userId);
  if (fromDate && toDate) where.businessDate = { gte: fromDate, lte: toDate };
  return prisma.clinicHandover.findMany({ where, orderBy: { id: 'desc' } });
}

// ── Superadmin Full Slip Edit (Clinic > Transactions) ───────────────────────
// Edits a whole OPD slip of any department (General OPD, Emergency,
// Consultant, Laboratory, Radiology, Ultrasound, Miscellaneous, Ambulance…):
// patient details, tests/doctors,
// discount, payment type, received. Nothing is blocked by business state —
// every risky situation is returned as a WARNING the UI shows before saving
// (owner's decision, 2026-10-07). The one hard stop is technical: a test row
// whose doctor fee was already paid through a voucher can't be DELETED (the
// voucher's fee record points at it); its amount can still be changed.

async function buildFullEditWarnings(visit) {
  const warnings = [];
  const isCancelled = ['canceled', 'cancelled'].includes(String(visit.status || '').toLowerCase());
  if (isCancelled) {
    warnings.push({ code: 'cancelled', message: 'This slip is Cancelled — editing it will not remove the cancelled status.' });
  }

  const paidRows = (visit.doctors || []).filter((d) => d.isPaid);
  if (paidRows.length) {
    const names = paidRows.map((d) => `${d.subDept?.name || 'Test'} (${d.doctor?.name || '-'})`).join(', ');
    warnings.push({ code: 'doctor-paid', message: `The doctor fee of these lines has been paid by voucher: ${names}. Changing the amount leaves the paid voucher as it is; these lines cannot be removed.` });
  }

  // Business day = 08:00 → 07:59:59. createdAt is a naive timestamp, so do
  // the day/handover comparisons in SQL against the raw column (same reason
  // as getHandoverSummary / OV_BIZ elsewhere in this file).
  const [dayRow] = await prisma.$queryRawUnsafe(
    `SELECT to_char(("createdAt" - INTERVAL '3 hours')::date, 'YYYY-MM-DD') AS biz,
            EXISTS (SELECT 1 FROM "AccVoucherIncome" vi
                    WHERE vi.source = 'auto' AND vi."entityType" = 'non-corporate' AND vi.status = 'posted'
                      AND vi."voucherDate"::date = ("ClinicOpdVisit"."createdAt" - INTERVAL '3 hours')::date) AS closed,
            EXISTS (SELECT 1 FROM "ClinicHandover" h
                    WHERE h."fromUserId" = "ClinicOpdVisit"."createdByUserId"
                      AND h."createdAt" >= "ClinicOpdVisit"."createdAt") AS handed
     FROM "ClinicOpdVisit" WHERE id = $1`,
    Number(visit.id),
  );
  if (dayRow?.closed) {
    warnings.push({ code: 'day-closed', message: `This slip's day (${dayRow.biz}) is Day Closed — that day's auto income voucher was made with the old amount and will not change by itself.` });
  }
  if (dayRow?.handed) {
    warnings.push({ code: 'handover', message: `This slip's cash is already in ${visit.createdByName || 'cashier'}'s Handover — changing Received will not change the Handover total.` });
  }

  if (visit.admitNo && visit.adjustPayment) {
    const provItem = await prisma.clinicProvisionalBillItem.findFirst({ where: { sourceOpdVisitId: Number(visit.id) }, select: { amount: true } });
    warnings.push({
      code: 'admission',
      message: provItem
        ? `This slip is on the Provisional Bill of Admission # ${visit.admitNo} at ${provItem.amount} — the amount there will not change by itself.`
        : `This slip is linked to Admission # ${visit.admitNo} (Adjust Payment) — the patient's bill may be affected.`,
    });
  }

  const panelHeader = await prisma.clinicPanelOpdBillingHeader.findUnique({ where: { opdVisitId: Number(visit.id) }, select: { opdVisitId: true } }).catch(() => null);
  if (panelHeader) {
    warnings.push({ code: 'panel-billing', message: 'Panel Billing is already made for this slip — the Panel Billing amounts will not change by themselves.' });
  }

  const panelCheque = await prisma.clinicPanelChequeReceiptOpdItem.findUnique({ where: { opdVisitId: Number(visit.id) }, select: { id: true } }).catch(() => null);
  if (panelCheque) {
    warnings.push({ code: 'panel-cheque', message: 'The Panel Cheque for this slip has been received — the cheque amount will not change by itself.' });
  }

  const balancePaid = await prisma.clinicOpdBalancePayment.aggregate({ where: { visitId: Number(visit.id) }, _sum: { amount: true }, _count: true }).catch(() => null);
  if (balancePaid?._count) {
    warnings.push({ code: 'balance-paid', message: `This slip's balance was collected later ${balancePaid._count} time(s) (${Number(balancePaid._sum.amount || 0)}) — changing Received leaves those payments as they are.` });
  }
  return warnings;
}

async function loadVisitForFullEdit(id) {
  return prisma.clinicOpdVisit.findUnique({
    where: { id: Number(id) },
    include: {
      doctors: {
        include: {
          doctor: { select: { id: true, code: true, name: true, administrativeExpenseEnabled: true, administrativeExpenseRate: true, adminExpenseDepartments: true } },
          subDept: { select: { id: true, code: true, name: true } },
        },
        orderBy: { id: 'asc' },
      },
    },
  });
}

async function getOpdVisitForFullEdit(id) {
  const visit = await loadVisitForFullEdit(id);
  if (!visit) throw Object.assign(new Error('Slip not found'), { status: 404 });
  const [warnings, ccConfig, panelCompany, panelEmployee] = await Promise.all([
    buildFullEditWarnings(visit),
    getCcConfig(),
    visit.panelCompanyId ? prisma.clinicPanelCompany.findUnique({ where: { id: visit.panelCompanyId }, select: { name: true } }).catch(() => null) : null,
    visit.panelEmployeeId ? prisma.clinicPanelEmployee.findUnique({ where: { id: visit.panelEmployeeId }, select: { name: true } }).catch(() => null) : null,
  ]);
  return {
    visit: { ...visit, panelCompanyName: panelCompany?.name || null, panelEmployeeName: panelEmployee?.name || null },
    warnings,
    ccConfig: { percentage: Number(ccConfig.percentage || 0), minAmount: Number(ccConfig.minAmount || 0) },
  };
}

// Same total rules as the OPD screens at slip creation:
// total = max(0, gross − discount) + CC surcharge (on that) + admin expense
// (once per unique admin-expense doctor); complementary → everything 0.
// A slip with no test lines (Ambulance, older slips) is priced by its own
// amount instead (baseAmount).
async function computeFullEditTotals({ doctors, discount, paymentType, ccPercentage, ccMinAmount, baseAmount, department = '' }) {
  const isComplementary = String(paymentType || '').toLowerCase() === 'complementary';
  const gross = doctors.length
    ? doctors.reduce((s, d) => s + Number(d.amount || 0), 0)
    : Math.max(0, Number(baseAmount) || 0);
  const disc = isComplementary ? 0 : Math.min(Math.max(0, Number(discount) || 0), gross);
  const net = isComplementary ? 0 : Math.max(0, gross - disc);
  const doctorIds = [...new Set(doctors.map((d) => Number(d.doctorId)).filter(Boolean))];
  const docs = doctorIds.length
    ? await prisma.clinicDoctor.findMany({ where: { id: { in: doctorIds } }, select: { id: true, administrativeExpenseEnabled: true, administrativeExpenseRate: true, adminExpenseDepartments: true } })
    : [];
  // Only doctors whose admin charge applies in this slip's department (094).
  const admin = isComplementary ? 0 : docs.filter((d) => adminExpenseApplies(d, department)).reduce((s, d) => s + Number(d.administrativeExpenseRate || 0), 0);
  const isCc = String(paymentType || '').toLowerCase() === 'cc';
  const pct = isCc && !isComplementary ? Number(ccPercentage) || 0 : 0;
  const min = isCc && !isComplementary ? Number(ccMinAmount) || 0 : 0;
  const cc = pct > 0 && net >= min ? Math.round((net * pct) / 100) : 0;
  return { gross, discount: disc, adminExpense: admin, ccPercentage: pct, ccMinAmount: min, ccCharge: cc, totalAmount: net + cc + admin };
}

function fullEditSnapshot(v) {
  return {
    serialNo: v.serialNo, mrNo: v.mrNo, patientType: v.patientType, patientName: v.patientName,
    age: v.age, ageMonths: v.ageMonths, ageDays: v.ageDays, gender: v.gender, phoneNo: v.phoneNo,
    referredBy: v.referredBy, visitType: v.visitType, admitPatient: v.admitPatient, admitNo: v.admitNo,
    adjustPayment: v.adjustPayment, paymentType: v.paymentType, totalAmount: v.totalAmount,
    discount: v.discount, receive: v.receive, refund: v.refund, ccPercentage: v.ccPercentage,
    ccMinAmount: v.ccMinAmount, ccCharge: v.ccCharge, createdAt: v.createdAt,
    doctors: (v.doctors || []).map((d) => ({
      id: d.id, doctorId: d.doctorId, doctor: d.doctor?.name, subDeptId: d.subDeptId, subDept: d.subDept?.name,
      amount: d.amount, quantity: d.quantity, isPaid: d.isPaid,
    })),
  };
}

// "YYYY-MM-DDTHH:mm" in PKT for a stored time.
const pktMinuteOf = (d) => new Date(new Date(d).getTime() + 5 * 3600 * 1000).toISOString().slice(0, 16);

async function updateOpdVisitFull(id, payload = {}, { isSuperAdmin = false } = {}) {
  const before = await loadVisitForFullEdit(id);
  if (!before) throw Object.assign(new Error('Slip not found'), { status: 404 });

  // Slip date & time (owner, 2026-11-21) — Super Admin only, typed in PKT
  // ("YYYY-MM-DDTHH:mm"). Not in the future. Its test lines move with it (a
  // doctor's day count reads their own time).
  let createdAt = null;
  if (payload.createdAt) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(payload.createdAt));
    const at = m ? new Date(`${m[1]}T${m[2]}:${m[3]}:00+05:00`) : null;
    if (!at || Number.isNaN(at.getTime())) throw Object.assign(new Error('Slip date / time is not valid'), { status: 400 });
    if (`${m[1]}T${m[2]}:${m[3]}` !== pktMinuteOf(before.createdAt)) {
      if (!isSuperAdmin) throw Object.assign(new Error('You may not change the slip date / time — get the "Full Slip Edit" permission from the Super Admin'), { status: 403 });
      if (at.getTime() > Date.now() + 60 * 1000) throw Object.assign(new Error('A future date / time is not allowed'), { status: 400 });
      createdAt = at;
    }
  }

  const patientName = String(payload.patientName || '').trim();
  const serialNo = String(payload.serialNo || '').trim();
  if (!patientName) throw Object.assign(new Error('Patient name is required'), { status: 400 });
  if (!serialNo) throw Object.assign(new Error('Slip # is required'), { status: 400 });
  if (serialNo !== before.serialNo) await assertSerialNoAvailable(serialNo, { patientName });

  const rows = Array.isArray(payload.doctors) ? payload.doctors : [];
  // Slips that never had test lines (Ambulance, older slips) are edited by
  // amount; every other slip keeps at least one test/doctor line.
  const amountOnly = before.doctors.length === 0 && rows.length === 0;
  if (!rows.length && !amountOnly) throw Object.assign(new Error('At least one test/doctor is required'), { status: 400 });
  if (amountOnly && !(Number(payload.baseAmount) >= 0)) throw Object.assign(new Error('Enter a valid amount'), { status: 400 });
  for (const [i, r] of rows.entries()) {
    if (!Number(r.doctorId) || !Number(r.subDeptId)) throw Object.assign(new Error(`Line ${i + 1}: doctor/test missing`), { status: 400 });
    if (!(Number(r.amount) >= 0)) throw Object.assign(new Error(`Line ${i + 1}: amount is not valid`), { status: 400 });
  }

  const keptIds = new Set(rows.map((r) => Number(r.id)).filter(Boolean));
  const removed = before.doctors.filter((d) => !keptIds.has(d.id));
  const removedPaid = removed.filter((d) => d.isPaid);
  if (removedPaid.length) {
    throw Object.assign(new Error(`These lines cannot be removed because their doctor fee has been paid by voucher: ${removedPaid.map((d) => d.subDept?.name || d.id).join(', ')}`), { status: 400 });
  }

  const paymentType = String(payload.paymentType || before.paymentType || 'cash');
  const totals = await computeFullEditTotals({
    doctors: rows, discount: payload.discount, paymentType,
    ccPercentage: payload.ccPercentage, ccMinAmount: payload.ccMinAmount,
    baseAmount: payload.baseAmount, department: before.department,
  });
  const receive = Math.max(0, Number(payload.receive) || 0);
  const refund = Math.max(0, receive - totals.totalAmount);
  const admitNo = payload.admitNo ? String(payload.admitNo).trim() : null;
  const warnings = await buildFullEditWarnings(before);

  // Panel % (migration 108): a kept line with the same doctor and test keeps
  // the % it was saved with; a new or changed line takes today's; a slip
  // that is no longer panel has none.
  const panelSlip = isPanelPayment(paymentType);
  const panelPct = panelSlip ? await panelPercentMap(prisma, rows) : new Map();
  const panelPercentFor = (r) => {
    if (!panelSlip) return null;
    const old = before.doctors.find((d) => d.id === Number(r.id));
    if (old && old.doctorId === Number(r.doctorId) && old.subDeptId === Number(r.subDeptId) && isPanelPayment(before.paymentType)) return old.panelPercent ?? null;
    return panelPct.get(linkKey(r.doctorId, r.subDeptId)) ?? null;
  };

  await prisma.$transaction(async (tx) => {
    for (const d of removed) await tx.clinicOpdVisitDoctor.delete({ where: { id: d.id } });
    for (const r of rows) {
      const data = {
        doctorId: Number(r.doctorId), subDeptId: Number(r.subDeptId),
        amount: Number(r.amount) || 0, quantity: Math.max(1, Number(r.quantity) || 1),
        panelPercent: panelPercentFor(r),
      };
      if (Number(r.id) && before.doctors.some((d) => d.id === Number(r.id))) {
        await tx.clinicOpdVisitDoctor.update({ where: { id: Number(r.id) }, data });
      } else {
        await tx.clinicOpdVisitDoctor.create({ data: { ...data, visitId: before.id, extAmount: 0 } });
      }
    }
    await tx.clinicOpdVisit.update({
      where: { id: before.id },
      data: {
        serialNo, patientName,
        mrNo: payload.mrNo === '' || payload.mrNo == null ? null : Number(payload.mrNo),
        patientType: payload.patientType || before.patientType,
        age: payload.age === '' || payload.age == null ? null : Number(payload.age),
        ageMonths: Number(payload.ageMonths) || 0,
        ageDays: Number(payload.ageDays) || 0,
        gender: payload.gender || before.gender,
        phoneNo: payload.phoneNo ?? before.phoneNo,
        referredBy: payload.referredBy ?? before.referredBy,
        visitType: payload.visitType || before.visitType,
        admitPatient: Boolean(admitNo),
        admitNo,
        adjustPayment: Boolean(admitNo) && Boolean(payload.adjustPayment),
        paymentType,
        discount: totals.discount,
        totalAmount: totals.totalAmount,
        receive,
        refund,
        ccPercentage: totals.ccPercentage,
        ccMinAmount: totals.ccMinAmount,
        ccCharge: totals.ccCharge,
        // The admin charge follows the edit until Voucher Expense has paid
        // it; a paid one keeps the amount that was paid (migration 109).
        ...(before.adminExpensePaidAt ? {} : { adminExpenseAmount: totals.adminExpense >= 1 ? totals.adminExpense : null }),
        adjustedAt: new Date(),
        ...(createdAt ? { createdAt } : {}),
      },
    });
    if (createdAt) await tx.clinicOpdVisitDoctor.updateMany({ where: { visitId: before.id }, data: { createdAt } });
    // A Consultant appointment remembers its slip by number — keep it in step.
    if (serialNo !== before.serialNo) {
      await tx.clinicAppointment.updateMany({ where: { opdVisitId: before.id }, data: { slipNo: serialNo } });
    }
  });

  const after = await loadVisitForFullEdit(id);
  await prisma.clinicOpdVisitEditLog.create({
    data: {
      visitId: after.id,
      serialNo: after.serialNo,
      patientName: after.patientName,
      editedBy: payload.editedBy ? String(payload.editedBy) : null,
      warnings: warnings.map((w) => w.message),
      before: fullEditSnapshot(before),
      after: fullEditSnapshot(after),
    },
  });
  // Admit # / Adjust Payment may have changed — the medicine follows.
  const medicine = await followSlipMedicine(after.serialNo);
  return { visit: after, totals, warnings, ...medicine };
}

async function getOpdVisitEditLogs(visitId) {
  return prisma.clinicOpdVisitEditLog.findMany({ where: { source: 'opd', visitId: Number(visitId) }, orderBy: { editedAt: 'desc' } });
}

// ── Full Slip Edit: every other receipt (owner, 2026-11-04) ─────────────────
// Besides OPD slips (above), the search also finds what else the Patients
// List shows: Excel rows, admission receipts (the advance and Receiving
// against Admission) and Antenatal. Same rule as OPD slips: a risky situation
// is a warning, never a block, and every save is logged. A record's date,
// department, Admission # and Panel/Staff link don't change here.
const isAdmissionPvRow = (pv) => /^adm/i.test(String(pv.department || ''))
  || /^admission deposit$/i.test(String(pv.subDepartment || '').trim());

async function searchSlipsForFullEdit(q) {
  const term = String(q || '').trim();
  if (!term) return [];
  const like = { contains: term, mode: 'insensitive' };
  const num = /^\d+$/.test(term) && Number(term) <= 2147483647 ? Number(term) : null;

  const [opd, pv, admissions, payments, antenatal] = await Promise.all([
    prisma.clinicOpdVisit.findMany({
      where: { OR: [{ serialNo: like }, { patientName: like }, { admitNo: like }, ...(num != null ? [{ mrNo: num }] : [])] },
      select: { id: true, serialNo: true, patientName: true, department: true, receive: true, createdAt: true },
    }),
    prisma.patientVisit.findMany({
      where: { OR: [{ patientName: like }, ...(num != null ? [{ serialNo: num }, { admitNo: num }] : [])] },
      select: { id: true, serialNo: true, patientName: true, department: true, subDepartment: true, received: true, visitDate: true },
    }),
    prisma.clinicAdmission.findMany({
      where: { OR: [{ serialNo: like }, { admissionNo: like }, { patientName: like }, ...(num != null ? [{ mrNo: num }] : [])] },
      select: { id: true, serialNo: true, admissionNo: true, patientTitle: true, patientName: true, advancePayment: true, createdAt: true },
    }),
    prisma.clinicAdmissionPayment.findMany({
      where: { OR: [{ serialNo: like }, { admission: { admissionNo: like } }, { admission: { patientName: like } }] },
      select: { id: true, serialNo: true, amount: true, receivedAt: true, admission: { select: { admissionNo: true, patientTitle: true, patientName: true } } },
    }),
    prisma.clinicAntenatal.findMany({
      where: { OR: [{ serialNo: like }, { mrNo: like }, { antenatalNo: like }, { patientName: like }] },
      select: { id: true, serialNo: true, patientName: true, amount: true, createdAt: true },
    }),
  ]);

  // An admission whose receipt is an Excel row shows as that row, same as
  // the Patients List — its own advance isn't the receipt then.
  const excelAdmissionIds = await idsMatching('ClinicAdmission', ADMISSION_IS_EXCEL_ROW, admissions.map((a) => a.id));

  const rows = [
    ...opd.map((r) => ({ source: 'opd', id: r.id, serialNo: r.serialNo, patientName: r.patientName, department: r.department, receive: Number(r.receive) || 0, createdAt: r.createdAt })),
    ...pv.map((r) => ({ source: 'pv', id: r.id, serialNo: r.serialNo == null ? '' : String(r.serialNo), patientName: r.patientName, department: [r.department, r.subDepartment].filter(Boolean).join(' · '), receive: Number(r.received) || 0, createdAt: r.visitDate })),
    ...admissions.filter((a) => !excelAdmissionIds.has(a.id)).map((a) => ({ source: 'admission', id: a.id, serialNo: a.serialNo || '', patientName: fullPatientName(a.patientTitle, a.patientName), department: `Admission # ${a.admissionNo}`, receive: Number(a.advancePayment) || 0, createdAt: a.createdAt })),
    ...payments.map((p) => ({ source: 'admission-payment', id: p.id, serialNo: p.serialNo, patientName: fullPatientName(p.admission?.patientTitle, p.admission?.patientName), department: `Admission # ${p.admission?.admissionNo || ''}`, receive: Number(p.amount) || 0, createdAt: p.receivedAt })),
    ...antenatal.map((a) => ({ source: 'antenatal', id: a.id, serialNo: a.serialNo || '', patientName: a.patientName, department: 'Antenatal', receive: Number(a.amount) || 0, createdAt: a.createdAt })),
  ];
  // The exact Slip # first, then newest first.
  const rank = (r) => (String(r.serialNo) === term ? 0 : 1);
  return rows.sort((a, b) => rank(a) - rank(b) || new Date(b.createdAt) - new Date(a.createdAt));
}

async function loadOtherSlip(source, id) {
  const where = { id: Number(id) };
  if (source === 'pv') return prisma.patientVisit.findUnique({ where });
  if (source === 'admission') return prisma.clinicAdmission.findUnique({ where });
  if (source === 'admission-payment') return prisma.clinicAdmissionPayment.findUnique({ where, include: { admission: true } });
  if (source === 'antenatal') return prisma.clinicAntenatal.findUnique({ where });
  throw Object.assign(new Error('Invalid slip type'), { status: 400 });
}

function otherSlipFields(source, r) {
  if (source === 'pv') {
    return {
      serialNo: r.serialNo == null ? '' : String(r.serialNo), patientName: r.patientName,
      doctor: r.doctor || '', subDepartment: r.subDepartment || '', paymentType: r.paymentType || '',
      received: Number(r.received) || 0, balance: Number(r.balance) || 0, discount: Number(r.discount) || 0,
    };
  }
  if (source === 'admission') return { serialNo: r.serialNo || '', patientName: r.patientName, amount: Number(r.advancePayment) || 0 };
  if (source === 'admission-payment') return { serialNo: r.serialNo, amount: Number(r.amount) || 0, paymentType: r.paymentType };
  return { serialNo: r.serialNo || '', mrNo: r.mrNo || '', patientName: r.patientName, age: r.age ?? '', phoneNo: r.phoneNo || '', amount: Number(r.amount) || 0 };
}

function otherSlipMeta(source, r) {
  if (source === 'pv') return { type: 'Excel (Patients List)', department: r.department || '', date: r.visitDate, time: r.visitTime || '', admissionNo: r.admitNo ?? null, adjustedAt: r.adjustedAt };
  if (source === 'admission') return { type: 'Admission Advance', department: 'Admission', date: r.createdAt, admissionNo: r.admissionNo, patientCategory: r.patientCategory };
  if (source === 'admission-payment') return { type: 'Receiving against Admission', department: 'Admission', date: r.receivedAt, admissionNo: r.admission?.admissionNo, patientName: fullPatientName(r.admission?.patientTitle, r.admission?.patientName) };
  return { type: 'Antenatal', department: 'Antenatal', date: r.createdAt, paymentType: r.paymentType };
}

async function buildOtherSlipWarnings(source, r) {
  const warnings = [];
  const biz = source === 'pv'
    ? patientListBusinessDay({ _source: 'old', visitDate: r.visitDate, visitTime: r.visitTime })
    : patientListBusinessDay({ visitDate: source === 'admission-payment' ? r.receivedAt : r.createdAt });
  const closed = await prisma.accVoucherIncome.findFirst({
    // Closed = its Day Close income voucher is posted (a pending one can still be edited).
    where: { source: 'auto', entityType: 'non-corporate', status: 'posted', voucherDate: { gte: new Date(`${biz}T00:00:00.000Z`), lte: new Date(`${biz}T23:59:59.999Z`) } },
    select: { id: true },
  });
  if (closed) warnings.push({ code: 'day-closed', message: `This slip's day (${biz}) is Day Closed — that day's auto income voucher was made with the old amount and will not change by itself.` });

  if (source === 'pv') {
    warnings.push({ code: 'excel-import', message: 'This slip came from Excel — replacing that day\'s file again will undo this edit.' });
    if (r.isPaid) warnings.push({ code: 'doctor-paid', message: 'This line\'s doctor fee has been paid by voucher — changing the amount leaves the paid voucher as it is.' });
    if (Number(r.refund) > 0) warnings.push({ code: 'refund', message: `A refund of ${Number(r.refund)} has been made on this slip — it stays as it is.` });
    if (r.serialNo != null) {
      const lines = await prisma.patientVisit.count({ where: { serialNo: r.serialNo, visitDate: r.visitDate } });
      if (lines > 1) warnings.push({ code: 'multi-line', message: `This slip has ${lines} lines — the Slip # and name apply to all lines; other changes only to this line.` });
    }
    if (isAdmissionPvRow(r)) {
      warnings.push({ code: 'admission-bill', message: `This is a receipt of Admission # ${r.admitNo ?? '-'} — changing Received changes that file's Provisional Bill and discharge figures.` });
      const twin = r.serialNo != null
        ? await prisma.clinicAdmissionPayment.findUnique({ where: { serialNo: String(r.serialNo) }, select: { id: true } })
        : null;
      if (twin) warnings.push({ code: 'receipt-pair', message: 'A second entry of this receipt (Receiving against Admission) uses this same Slip # — changing the Slip # would count the amount twice on the Provisional Bill.' });
    }
    return warnings;
  }

  const admission = source === 'admission' ? r : source === 'admission-payment' ? r.admission : null;
  if (admission) {
    warnings.push({ code: 'admission-bill', message: `Changing the amount changes the Provisional Bill and discharge figures of Admission # ${admission.admissionNo}.` });
    if (admission.status !== 'active') warnings.push({ code: 'file-status', message: `This file is ${admission.status === 'closed' ? 'Closed' : 'Discharge'} — its saved figures will not change by themselves.` });
  }
  if (source === 'admission-payment') {
    const no = Number(r.serialNo);
    const twin = Number.isInteger(no) && no > 0 && no <= 2147483647
      ? await prisma.patientVisit.findFirst({ where: { serialNo: no, admitNo: Number(r.admission?.admissionNo) || 0 }, select: { id: true, department: true, subDepartment: true } })
      : null;
    if (twin && isAdmissionPvRow(twin)) warnings.push({ code: 'receipt-pair', message: 'This receipt is a second entry of the Excel receipt with this Slip # — changing the Slip # would count the amount twice on the Provisional Bill.' });
  }
  if (source === 'antenatal' && r.isPaid) warnings.push({ code: 'doctor-paid', message: 'This slip\'s doctor fee has been paid by voucher — changing the amount leaves the paid voucher as it is.' });
  return warnings;
}

async function getOtherSlipForFullEdit(source, id) {
  const r = await loadOtherSlip(source, id);
  if (!r) throw Object.assign(new Error('Slip not found'), { status: 404 });
  const [warnings, logs] = await Promise.all([
    buildOtherSlipWarnings(source, r),
    prisma.clinicOpdVisitEditLog.findMany({ where: { source, visitId: r.id }, orderBy: { editedAt: 'desc' } }),
  ]);
  return { source, id: r.id, fields: otherSlipFields(source, r), meta: otherSlipMeta(source, r), warnings, logs };
}

function slipAmount(value, label, { positive = false } = {}) {
  const n = Number(value);
  if (value === '' || value == null || !Number.isFinite(n) || n < 0 || (positive && n === 0)) {
    throw Object.assign(new Error(`Enter a valid ${label}`), { status: 400 });
  }
  return n;
}

async function updateOtherSlip(source, id, payload = {}) {
  const before = await loadOtherSlip(source, id);
  if (!before) throw Object.assign(new Error('Slip not found'), { status: 404 });
  const warnings = await buildOtherSlipWarnings(source, before);
  const serialNo = String(payload.serialNo ?? '').trim();
  const patientName = String(payload.patientName ?? '').trim();
  const needName = () => { if (!patientName) throw Object.assign(new Error('Patient name is required'), { status: 400 }); };
  let siblings = [];

  if (source === 'pv') {
    needName();
    const newNo = serialNo === '' ? null : Number(serialNo);
    if (serialNo === '' ? before.serialNo != null : !(Number.isInteger(newNo) && newNo > 0 && newNo <= 2147483647)) {
      throw Object.assign(new Error('Enter a valid Slip # number'), { status: 400 });
    }
    if (newNo != null && newNo !== before.serialNo) {
      await assertSerialNoAvailable(serialNo, { patientName, admissionNo: before.admitNo, source: 'pv', excludePvId: before.id });
    }
    const adjustedAt = new Date();
    // Slip # and name belong to the whole slip, so a change to either goes to
    // all its Excel lines. Any other edit leaves the other lines untouched.
    const otherLines = { serialNo: before.serialNo, visitDate: before.visitDate, id: { not: before.id } };
    if (before.serialNo != null && (newNo !== before.serialNo || patientName !== before.patientName)) {
      siblings = await prisma.patientVisit.findMany({ where: otherLines });
    }
    await prisma.$transaction([
      ...(siblings.length ? [prisma.patientVisit.updateMany({ where: otherLines, data: { serialNo: newNo, patientName, adjustedAt } })] : []),
      prisma.patientVisit.update({
        where: { id: before.id },
        data: {
          serialNo: newNo, patientName, adjustedAt,
          doctor: String(payload.doctor ?? '').trim() || null,
          subDepartment: String(payload.subDepartment ?? '').trim() || null,
          paymentType: String(payload.paymentType ?? '').trim() || null,
          received: slipAmount(payload.received, 'Received'),
          balance: slipAmount(payload.balance, 'Balance'),
          discount: slipAmount(payload.discount, 'Discount'),
        },
      }),
    ]);
  } else if (source === 'admission') {
    needName();
    const amount = slipAmount(payload.amount, 'Amount');
    if (serialNo && serialNo !== before.serialNo) await assertSerialNoAvailable(serialNo, { admissionNo: before.admissionNo, patientName });
    await prisma.clinicAdmission.update({ where: { id: before.id }, data: { serialNo: serialNo || null, patientName, advancePayment: amount } });
  } else if (source === 'admission-payment') {
    if (!serialNo) throw Object.assign(new Error('Slip # is required'), { status: 400 });
    const amount = slipAmount(payload.amount, 'Amount', { positive: true });
    if (serialNo !== before.serialNo) await assertSerialNoAvailable(serialNo, { admissionNo: before.admission?.admissionNo, patientName: before.admission?.patientName });
    await prisma.clinicAdmissionPayment.update({
      where: { id: before.id },
      data: { serialNo, amount, paymentType: receivingMode(payload.paymentType) },
    });
  } else {
    needName();
    const amount = slipAmount(payload.amount, 'Amount');
    if (serialNo && serialNo !== before.serialNo) await assertSerialNoAvailable(serialNo, { patientName });
    await prisma.clinicAntenatal.update({
      where: { id: before.id },
      data: {
        serialNo: serialNo || null, patientName, amount,
        mrNo: String(payload.mrNo ?? '').trim(),
        age: payload.age === '' || payload.age == null ? null : Number(payload.age),
        phoneNo: String(payload.phoneNo ?? '').trim() || null,
      },
    });
  }

  const after = await loadOtherSlip(source, id);
  const afterFields = otherSlipFields(source, after);
  const logEntry = {
    source,
    serialNo: afterFields.serialNo ? String(afterFields.serialNo) : null,
    patientName: afterFields.patientName || after.admission?.patientName || null,
    editedBy: payload.editedBy ? String(payload.editedBy) : null,
    warnings: warnings.map((w) => w.message),
  };
  // One entry per line changed, so each line's History shows its own edit.
  await prisma.clinicOpdVisitEditLog.createMany({
    data: [
      { ...logEntry, visitId: after.id, before: otherSlipFields(source, before), after: afterFields },
      ...siblings.map((line) => {
        const lineBefore = otherSlipFields(source, line);
        return { ...logEntry, visitId: line.id, before: lineBefore, after: { ...lineBefore, serialNo: afterFields.serialNo, patientName: afterFields.patientName } };
      }),
    ],
  });
  return getOtherSlipForFullEdit(source, id);
}

module.exports = {
  getPendingFiles,
  autoCloseDayCareFiles,
  getGeneralPaymentReport,
  getOpdVisitForFullEdit,
  updateOpdVisitFull,
  searchSlipsForFullEdit,
  getOtherSlipForFullEdit,
  updateOtherSlip,
  getDailyStatementFromPatientList,
  getOpdVisitEditLogs,
  calcFeeSplit,
  departmentKey,
  resolveDepartment,
  clearDepartmentCache,
  getAllDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getAllSubDepartments,
  createSubDepartment,
  updateSubDepartment,
  deleteSubDepartment,
  getAllSurgeryTypes,
  createSurgeryType,
  updateSurgeryType,
  deleteSurgeryType,
  getAllSymptoms,
  createSymptom,
  updateSymptom,
  deleteSymptom,
  getAllDiseases,
  createDisease,
  updateDisease,
  deleteDisease,
  getAllDocumentTypes,
  createDocumentType,
  updateDocumentType,
  deleteDocumentType,
  getAllDischargeTypes,
  createDischargeType,
  updateDischargeType,
  deleteDischargeType,
  getAllShifts,
  createShift,
  updateShift,
  deleteShift,
  getCcConfig,
  updateCcConfig,
  searchAdmissionsForDocuments,
  getPatientDocuments,
  createPatientDocument,
  getProvisionalBillDetail,
  setPharmacyBillExcluded,
  setDiagnosticBillExcluded,
  addProvisionalBillItem,
  addProvisionalBillItemFromVisit,
  deleteProvisionalBillItem,
  updateProvisionalBillItem,
  updateProvisionalBillHeader,
  getPharmacyStores,
  createPharmacyStore,
  updatePharmacyStore,
  deletePharmacyStore,
  listProvisionalPharmacyItems,
  addProvisionalPharmacyItem,
  deleteProvisionalPharmacyItem,
  searchAdmissionsForDischargeRefund,
  getDischargeBillDetail,
  getDoctorSubDeptsForDepartment,
  addDischargeBillItem,
  updateDischargeBillItem,
  deleteDischargeBillItem,
  finalizeDischarge,
  getPatientDocumentsReport,
  getAllStaffCategories,
  createStaffCategory,
  updateStaffCategory,
  deleteStaffCategory,
  getAllDoctors,
  getDoctorById,
  createDoctor,
  updateDoctor,
  updateDoctorAntenatalRate,
  deleteDoctor,
  getAvailableDoctors,
  getNextMrNo,
  getNextSerialNo,
  searchEmployees,
  createOpdVisit,
  getOpdVisits,
  printOpdVisit,
  reprintOpdVisitBySerial,
  getOpdFormReprint,
  saveOpdFormVitals,
  getBalancePaymentForPrint,
  getTodayOpdVisitsForCancel,
  searchOpdVisitsForCancel,
  getOpdVisitForCancel,
  cancelOpdVisit,
  getAntenatalForCancel,
  cancelAntenatal,
  searchVisitsForRefund,
  getVisitForRefund,
  refundVisit,
  searchVisitsForAdjustment,
  getVisitForAdjustment,
  updateVisitPersonalInfo,
  updateVisitDoctorAmount,
  updateVisitDoctor,
  searchVisitsForSlipTransfer,
  getVisitForSlipTransfer,
  transferSlipAdmission,
  getAllRoomCategories,
  createRoomCategory,
  updateRoomCategory,
  deleteRoomCategory,
  getAllBeds,
  createBed,
  updateBed,
  deleteBed,
  getAllBillHeads,
  saveBillHeadPrintOrder,
  getBillHeadById,
  createBillHead,
  updateBillHead,
  deleteBillHead,
  getAllPanelCompanies,
  getPanelCompanyById,
  createPanelCompany,
  updatePanelCompany,
  deletePanelCompany,
  getPanelRateCard,
  savePanelRateCard,
  getAllPanelEmployees,
  getPanelEmployeeById,
  createPanelEmployee,
  updatePanelEmployee,
  deletePanelEmployee,
  createAntenatal,
  getAntenatalList,
  getAntenatalByNo,
  getAntenatalReport,
  getOpdPatientByMrNo,
  getOpdPatientsByPhone,
  getOpdVisitBySerial,
  searchOpdVisitsForAdmission,
  getAdmissions,
  getAdmissionByNumber,
  searchAdmissionsForReceiving,
  getAdmissionForReceiving,
  addAdmissionPayment,
  getAdmissionPaymentForPrint,
  getAdmissionForDiscountRefund,
  getPanelAdmissionBilling,
  searchPanelAdmissions,
  listPanelReprintAdmissions,
  getPanelChequeSummary,
  getPanelChequesReport,
  getPanelChequePostingReport,
  getAdmissionFormPrintData,
  setPanelBillingParty,
  correctAdmissionWard,
  findSerialClash,
  findUploadSerialClashes,
  previewPanelChequeImport,
  confirmPanelChequeImport,
  previewPanelMedicineIssuanceImport,
  confirmPanelMedicineIssuanceImportBatch,
  getPanelMedicineIssuanceReport,
  previewPanelMedicineIssuanceTxnImport,
  confirmPanelMedicineIssuanceTxnImportBatch,
  getPanelMedicineIssuanceTxnReport,
  previewPanelAdmitReportImport,
  confirmPanelAdmitReportImportBatch,
  getPanelAdmitReport,
  getPanelOpdAdmitReport,
  searchPanelOpdBills,
  openPanelOpdBill,
  previewPatientVisitAsOpdSlip,
  convertPatientVisitToOpdBill,
  getPanelOpdBillDetail,
  getPanelAdmissionBillingForReport,
  getPanelDummyDischargeCert,
  savePanelDummyDischargeCert,
  addPanelOpdBillItem,
  addPanelOpdBillItemFromVisit,
  updatePanelOpdBillItem,
  deletePanelOpdBillItem,
  addPanelOpdBillPharmacyItem,
  deletePanelOpdBillPharmacyItem,
  setPanelOpdBillExcluded,
  closePanelOpdBill,
  searchPanelOpdFilesForReopen,
  reopenPanelOpdStage,
  getPanelOpdStatusHistory,
  searchPanelOpdDistributions,
  getPanelOpdDistDetail,
  addPanelOpdDistItem,
  updatePanelOpdDistItem,
  deletePanelOpdDistItem,
  finalizePanelOpdDist,
  previewDoctorStatementImport,
  confirmDoctorStatementImport,
  getDoctorStatement,
  getUnpaidPanelAdmissions,
  receivePanelCheque,
  updatePanelBillingItem,
  updatePanelBillingHeader,
  addPanelBillingItem,
  overrideLiveDetailItem,
  excludeLiveDetailItem,
  deletePanelBillingItem,
  addPanelBillingItemsBulk,
  searchPanelOpdVisits,
  getPanelOpdVisitBilling,
  updatePanelOpdBillingItem,
  updatePanelOpdBillingHeader,
  addPanelOpdBillingItem,
  deletePanelOpdBillingItem,
  addPanelOpdBillingItemsBulk,
  closePanelOpdBilling,
  overridePanelOpdLiveDetailItem,
  excludePanelOpdLiveDetailItem,
  getPanelBillHeads,
  searchPanelBillHeads,
  createPanelBillHead,
  updatePanelBillHead,
  deletePanelBillHead,
  addPanelBillHeadItem,
  deletePanelBillHeadItem,
  addAdmissionDiscountRefund, patchDiscountRefundVoucherNos,
  getDischargeCertificate,
  saveDischargeCertificate,
  getDischargeCertificateReport,
  updateWardHistoryRate,
  getOtRegisterForAdmission,
  saveOtRegister,
  getOtRegisterReport,
  importOtRegister,
  getBirthCertificateForAdmission,
  saveBirthCertificate,
  getBirthCertificateReport,
  importBirthCertificates,
  searchSlipsForAppointment,
  getAppointmentForSlip,
  saveAppointment,
  getAppointmentReport,
  createAdmission,
  checkAdmissionNoDuplicate,
  getAvailableBeds,
  searchAdmissionsForAdjustment,
  searchAdmissionsForProvisionalBill,
  searchActiveAdmissionsForProvisionalBill,
  getAdmissionForAdjustment,
  updateAdmissionAdjustment,
  getArrivedVisitForNewAdmission,
  getSlipTransferVisits,
  getSlipTransferPreview,
  transferSlipToAdmission,
  updateAdmissionStatus,
  getAdmissionWipeoutReport,
  getAdmissionStatusChangeHistory,
  getBedShiftHistory,
  shiftAdmissionBed,
  setBedStatus,
  bulkCreatePatientVisits,
  getPatientVisitDateCounts,
  findDuplicatePatientVisits,
  deleteDuplicatePatientVisits,
  generateAdmissionsFromVisits,
  getAllConsultantRates,
  upsertConsultantRate,
  deleteConsultantRate,
  getConsultantNames,
  getPatientVisitByAdmitNo,
  getPatientVisits,
  getDoctorSubDeptRates,
  importDoctorSubDeptRates,
  importBillComparison,
  getBillComparisons,
  getBillComparisonLive,
  getConsultantStatement,
  opdDoctorFeeReceived,
  getRevenueDashboard,
  getRevenueDashboardCcBank,
  getDailyDepartmentStatement,
  getBalanceSlips,
  receiveBalancePayment,
  getDepartmentDoctorPerformance,
  getAdmissionWiseReport,
  getWardWiseBillReport,
  getStatementOfSurgery,
  getStatusWiseAdmission,
  getAdmissionDistribution,
  getWardWisePaymentDistribution,
  getDepartmentMonthlyComparison,
  getCancelRefundHistory,
  getDoctorScheduleReport,
  getUserDateSummary,
  getHandoverReport,
  importPanelBillingDetail,
  getPanelBillingDetails,
  getPanelBillingByAdmit,
  lookupAdmissionByNo,
  searchAdmissions,
  createDeathCertificate,
  getDeathCertificates,
  getDeathCertificate,
  updateDeathCertificate,
  bulkImportDeathCertificates,
  getSurgeryInformationForAdmission,
  saveSurgeryInformation,
  getMedicineList,
  createMedicine,
  updateMedicine,
  deleteMedicine,
  previewMedicineImport,
  confirmMedicineImport,
  listReceptionAssets,
  createReceptionAsset,
  updateReceptionAsset,
  deleteReceptionAsset,
  getHandoverSummary,
  getHandoverStatusToday,
  createHandover,
  listHandovers,
  // Excel-copy rules, shared with Credit Pending (pendingTx.service).
  idsMatching,
  ADMISSION_IS_EXCEL_ROW,
  PAYMENT_IS_EXCEL_ROW,
};

// ─── Panel Billing Detail (bill-head wise) ───────────────────────────────────
// Labels here must stay in sync with ClinicBillHead.description — 3 of them
// were renamed to their legacy Sno label (migration 011); kept in step here
// too so importPanelBillingDetail's find-or-create keeps matching the same
// row instead of silently creating a duplicate "Const Fee"/etc. head.
const PANEL_BILL_HEADS = [
  { key: 'constFee',        label: 'a) Consultant Fee' },
  { key: 'followUp',        label: 'b) Follow-up' },
  { key: 'anesthesia',      label: 'Anesthesia Charges' },
  { key: 'medicine',        label: 'Medicine' },
  { key: 'laboratory',      label: 'Laboratory' },
  { key: 'costOfBlood',     label: 'Cost of Blood' },
  { key: 'echocardiograph', label: 'Echocardiograph' },
  { key: 'ultrasound',      label: 'Ultrasound' },
  { key: 'xRay',            label: 'X-Ray' },
  { key: 'physiotherapy',   label: 'Physiotherapy' },
  { key: 'ctScan',          label: 'C.T. Scan' },
  { key: 'surgeonFee',      label: 'Surgeon Fee' },
];

async function generateBillHeadCode(label) {
  const base = label.split(/\s+/).filter(Boolean).map(w => w[0]).join('')
    .toUpperCase().replace(/[^A-Z0-9]/g, '').substring(0, 8) || 'BH';
  if (!(await prisma.clinicBillHead.findUnique({ where: { headCode: base } }))) return base;
  for (let i = 1; i <= 999; i++) {
    const c = `${base}${i}`;
    if (!(await prisma.clinicBillHead.findUnique({ where: { headCode: c } }))) return c;
  }
  return `${base}_${Date.now()}`;
}

const dnum = (v) => (v == null ? 0 : Number(v));
function panelRowToNum(r) {
  return {
    id: r.id, admitNo: r.admitNo, patientName: r.patientName, consCode: r.consCode,
    companyName: r.companyName, panelCompanyId: r.panelCompanyId,
    constFee: dnum(r.constFee), followUp: dnum(r.followUp), anesthesia: dnum(r.anesthesia),
    medicine: dnum(r.medicine), laboratory: dnum(r.laboratory), costOfBlood: dnum(r.costOfBlood),
    echocardiograph: dnum(r.echocardiograph), ultrasound: dnum(r.ultrasound), xRay: dnum(r.xRay),
    physiotherapy: dnum(r.physiotherapy), ctScan: dnum(r.ctScan), surgeonFee: dnum(r.surgeonFee),
    totalAmount: dnum(r.totalAmount), periodFrom: r.periodFrom, periodTo: r.periodTo,
  };
}

// Upload: auto-create 12 bill heads + panel companies, then REPLACE all rows (cumulative snapshot)
async function importPanelBillingDetail({ rows, periodFrom, periodTo }) {
  const result = { billHeadsCreated: 0, companiesCreated: 0, rowsInserted: 0 };
  if (!Array.isArray(rows) || rows.length === 0) return result;

  // 1. Auto-create the 12 bill heads (find-or-create by description)
  for (const bh of PANEL_BILL_HEADS) {
    const existing = await prisma.clinicBillHead.findFirst({
      where: { description: { equals: bh.label, mode: 'insensitive' } },
    });
    if (!existing) {
      const headCode = await generateBillHeadCode(bh.label);
      await prisma.clinicBillHead.create({ data: { headCode, description: bh.label, type: 'both', status: 'active' } });
      result.billHeadsCreated++;
    }
  }

  // 2. Auto-create panel companies (find-or-create by name)
  const companyMap = {};
  const uniqueCompanies = [...new Set(rows.map(r => (r.companyName || '').trim()).filter(Boolean))];
  for (const name of uniqueCompanies) {
    let co = await prisma.clinicPanelCompany.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
    if (!co) {
      const code = await generateCompanyCode(name);
      co = await prisma.clinicPanelCompany.create({ data: { name, code, status: 'active' } });
      result.companiesCreated++;
    }
    companyMap[name.toLowerCase()] = co.id;
  }

  // 3. Replace all existing rows with this upload
  const pf = periodFrom ? new Date(periodFrom) : null;
  const pt = periodTo   ? new Date(periodTo)   : null;
  const data = rows.map(r => ({
    admitNo:        r.admitNo != null && r.admitNo !== '' ? String(r.admitNo) : null,
    patientName:    r.patientName || '',
    consCode:       (r.consCode && r.consCode !== '.') ? r.consCode : null,
    companyName:    r.companyName || null,
    panelCompanyId: r.companyName ? (companyMap[r.companyName.trim().toLowerCase()] || null) : null,
    constFee: dnum(r.constFee), followUp: dnum(r.followUp), anesthesia: dnum(r.anesthesia),
    medicine: dnum(r.medicine), laboratory: dnum(r.laboratory), costOfBlood: dnum(r.costOfBlood),
    echocardiograph: dnum(r.echocardiograph), ultrasound: dnum(r.ultrasound), xRay: dnum(r.xRay),
    physiotherapy: dnum(r.physiotherapy), ctScan: dnum(r.ctScan), surgeonFee: dnum(r.surgeonFee),
    totalAmount: dnum(r.totalAmount), periodFrom: pf, periodTo: pt,
  }));

  await prisma.clinicPanelBillingDetail.deleteMany({});
  const CHUNK = 1000;
  for (let i = 0; i < data.length; i += CHUNK) {
    await prisma.clinicPanelBillingDetail.createMany({ data: data.slice(i, i + CHUNK) });
  }
  result.rowsInserted = data.length;
  return result;
}

// Panels > Reports > Billing Detail Report — one line per panel admission
// whose Admit Date falls in From/To, whatever its status — Admit, Discharge
// or Closed (owner, 2026-12-08; it used to take only Closed files by Billing
// Discharge Date). Admit Date = Panels > Billing's own Admit Date when the
// file has Billing, otherwise the admission's date (what Billing seeds it
// from). A file whose Billing isn't filled yet still shows, at 0. Amounts per
// head straight from Panels > Billing (ClinicPanelBillingItem — the same
// snapshot that screen shows and saves), read live on every load. Manual Medicine/Lab/... adds (groupInto)
// count under their head, exactly as the Billing grid rolls them up. The 12
// columns are the legacy report's; Total Amount is the whole bill (every
// head, shown in a column or not) — same as the legacy report's own total.
//
// Files that came in through the Panel Cheque Excel import carry only one
// "Legacy Import" lump instead of real heads — for those, the head split is
// taken from the uploaded legacy Billing Detail Excel (ClinicPanelBillingDetail)
// when that has the same Admit #, otherwise only the Total shows.
const BILLING_DETAIL_HEAD_OF = {
  'a) Consultant Fee': 'constFee',
  'Const Fee': 'constFee',
  'b) Follow-up': 'followUp',
  'Anesthesia Charges': 'anesthesia',
  Medicine: 'medicine',
  Laboratory: 'laboratory',
  'Cost of Blood': 'costOfBlood',
  Echocardiograph: 'echocardiograph',
  Ultrasound: 'ultrasound',
  'Ultra Sound, Echo & Color Doppler': 'ultrasound',
  'X-Ray': 'xRay',
  Radiology: 'xRay',
  Physiotherapy: 'physiotherapy',
  'C.T. Scan': 'ctScan',
  'Surgeon Fee': 'surgeonFee',
  'Room Charges': 'roomCharges',
};
// Looked up ignoring case and extra spaces (server request, 2026-12-30: the
// live head is "ANESTHESIA CHARGES", so an exact match left the Anesthesia
// column empty on every file).
const billingHeadNameKey = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
const BILLING_DETAIL_HEAD_BY_NAME = new Map(Object.entries(BILLING_DETAIL_HEAD_OF).map(([name, key]) => [billingHeadNameKey(name), key]));
const billingDetailHeadOf = (name) => (name ? BILLING_DETAIL_HEAD_BY_NAME.get(billingHeadNameKey(name)) : undefined);
// Report-only columns (owner, 2026-12-30) — not in PANEL_BILL_HEADS: the
// Upload Excel creates bill heads from that list and the legacy Excel table
// has no such fields. Room Charges has its own column (legacy files have no
// split for it, so theirs stays in Others); Others = Total Amount − every
// named column, so a head nobody listed still lands somewhere and each row
// adds up to its Total.
const BILLING_DETAIL_REPORT_HEADS = [
  ...PANEL_BILL_HEADS,
  { key: 'roomCharges', label: 'Room Charges' },
  { key: 'others',      label: 'Others' },
];

async function getPanelBillingDetails({ from, to, panelCompanyId, panelEmployeeId, consultantId } = {}) {
  if (!from || !to) throw Object.assign(new Error('From and To dates are required'), { status: 400 });
  const start = new Date(`${from}T00:00:00+05:00`);
  const end = new Date(`${to}T23:59:59.999+05:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });

  const inPeriod = { gte: start, lte: end };
  const where = {
    patientCategory: 'panel',
    OR: [
      { panelBillingHeader: { is: { admitDate: inPeriod } } },
      { createdAt: inPeriod, panelBillingHeader: { is: null } },
      { createdAt: inPeriod, panelBillingHeader: { is: { admitDate: null } } },
    ],
  };
  if (panelCompanyId && panelCompanyId !== 'ALL') where.panelCompanyId = Number(panelCompanyId);
  if (panelEmployeeId && panelEmployeeId !== 'ALL') where.panelEmployeeId = Number(panelEmployeeId);

  const doctor = consultantId && consultantId !== 'ALL'
    ? await prisma.clinicDoctor.findUnique({ where: { id: Number(consultantId) }, select: { id: true, name: true } })
    : null;

  const admissions = await prisma.clinicAdmission.findMany({
    where,
    select: {
      id: true, admissionNo: true, patientTitle: true, patientName: true, panelCompanyId: true, consultantId: true,
      panelBillingHeader: { select: { patientName: true, consultantName: true, dischargeDate: true } },
    },
  });

  const ids = admissions.map((a) => a.id);
  const admNos = admissions.map((a) => String(a.admissionNo));
  const doctorIds = [...new Set(admissions.map((a) => a.consultantId).filter(Boolean))];
  const [items, legacyRows, companies, doctors, billHeads] = await Promise.all([
    ids.length ? prisma.clinicPanelBillingItem.findMany({ where: { admissionId: { in: ids } }, select: { admissionId: true, billHeadId: true, description: true, groupInto: true, amount: true } }) : [],
    admNos.length ? prisma.clinicPanelBillingDetail.findMany({ where: { admitNo: { in: admNos } } }) : [],
    prisma.clinicPanelCompany.findMany({ select: { id: true, name: true, code: true } }),
    doctorIds.length ? prisma.clinicDoctor.findMany({ where: { id: { in: doctorIds } }, select: { id: true, name: true } }) : [],
    prisma.clinicBillHead.findMany({ select: { id: true, description: true } }),
  ]);
  // A row seeded before a head was renamed keeps its old description —
  // its billHeadId still says which head it is.
  const billHeadDesc = Object.fromEntries(billHeads.map((h) => [h.id, h.description]));
  const itemsByAdm = {};
  items.forEach((i) => { (itemsByAdm[i.admissionId] ||= []).push(i); });
  const legacyByNo = {};
  legacyRows.forEach((r) => { if (r.admitNo && !legacyByNo[r.admitNo]) legacyByNo[r.admitNo] = r; });
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const doctorName = Object.fromEntries(doctors.map((d) => [d.id, d.name]));

  // Named columns (filled from the heads); Others is worked out after.
  const HEAD_KEYS = BILLING_DETAIL_REPORT_HEADS.map((h) => h.key).filter((k) => k !== 'others');
  const norm = (v) => String(v || '').trim().toLowerCase();
  const r2 = (n) => Math.round(n * 100) / 100;
  const rows = [];
  for (const a of admissions) {
    const list = itemsByAdm[a.id] || [];
    const legacyOnly = list.length > 0 && list.every((i) => i.description === 'Legacy Import');
    const legacy = legacyByNo[String(a.admissionNo)];
    const consName = a.panelBillingHeader?.consultantName || doctorName[a.consultantId] || (legacyOnly ? legacy?.consCode : null) || null;
    if (doctor && a.consultantId !== doctor.id && norm(consName) !== norm(doctor.name)) continue;

    const row = {
      id: a.id,
      admitNo: a.admissionNo,
      patientName: a.panelBillingHeader?.patientName || fullPatientName(a.patientTitle, a.patientName),
      consCode: consName,
      companyName: companyById.get(a.panelCompanyId)?.name || legacy?.companyName || null,
      companyCode: companyById.get(a.panelCompanyId)?.code || companyById.get(legacy?.panelCompanyId)?.code || null,
      dischargeDate: a.panelBillingHeader?.dischargeDate || null,
    };
    HEAD_KEYS.forEach((k) => { row[k] = 0; });
    row.totalAmount = list.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    if (legacyOnly) {
      if (legacy) HEAD_KEYS.forEach((k) => { row[k] = dnum(legacy[k]); });
    } else {
      list.forEach((i) => {
        const key = i.groupInto
          ? billingDetailHeadOf(i.groupInto)
          : (billingDetailHeadOf(billHeadDesc[i.billHeadId]) || billingDetailHeadOf(i.description));
        if (key) row[key] += Number(i.amount) || 0;
      });
    }
    const named = HEAD_KEYS.reduce((sum, k) => sum + row[k], 0);
    const others = r2(row.totalAmount - named);
    if (others < 0) console.warn(`[billingdetail] Admit # ${a.admissionNo}: named heads Rs ${r2(named)} are more than the Total Rs ${r2(row.totalAmount)}`);
    row.others = Math.max(0, others);
    rows.push(row);
  }
  rows.sort((x, y) => String(x.admitNo).localeCompare(String(y.admitNo), undefined, { numeric: true }));

  const totals = {};
  HEAD_KEYS.concat('others', 'totalAmount').forEach((k) => { totals[k] = rows.reduce((s, r) => s + r[k], 0); });
  return { rows, count: rows.length, totals, period: { from, to }, heads: BILLING_DETAIL_REPORT_HEADS };
}

// Single admission lookup for the Provisional Bill screen
async function getPanelBillingByAdmit(admitNo) {
  const row = await prisma.clinicPanelBillingDetail.findFirst({ where: { admitNo: String(admitNo) } });
  return row ? panelRowToNum(row) : null;
}

// ─── Panel Bill Comparison ────────────────────────────────────────────────────

async function generateCompanyCode(name) {
  const base = name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').toUpperCase().substring(0, 8) || 'CO';
  const exists = await prisma.clinicPanelCompany.findUnique({ where: { code: base } });
  if (!exists) return base;
  for (let i = 1; i <= 999; i++) {
    const c = `${base}${i}`;
    const ex = await prisma.clinicPanelCompany.findUnique({ where: { code: c } });
    if (!ex) return c;
  }
  return `${base}_${Date.now()}`;
}

async function generateEmpCode(companyId, name) {
  const base = `${companyId}-${name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').toUpperCase().substring(0, 6) || 'EMP'}`;
  const exists = await prisma.clinicPanelEmployee.findUnique({ where: { empCode: base } });
  if (!exists) return base;
  for (let i = 1; i <= 999; i++) {
    const c = `${base}${i}`;
    const ex = await prisma.clinicPanelEmployee.findUnique({ where: { empCode: c } });
    if (!ex) return c;
  }
  return `${base}_${Date.now()}`;
}

const TITLES_RE = /^(MRS?\.?|MS\.?|MISS|DR\.?|PROF\.?|COL\.?|GEN\.?|BRIG\.?|MAJ\.?|CPT\.?|LT\.?|SQN\.?|SGT\.?|CH\.?|HAFIZ|HAFIZA|HAJI|HAJIA|MIAN|BEGUM|SYED)\s+/i;
const FEMALE_TITLES = new Set(['MRS', 'MS', 'MISS', 'BEGUM', 'HAFIZA', 'HAJIA']);

function stripTitle(name) {
  return (name || '').replace(TITLES_RE, '').trim().toLowerCase();
}

function extractTitleInfo(rawName) {
  const m = (rawName || '').match(TITLES_RE);
  const rawTitle = m ? m[1].replace('.', '').toUpperCase() : 'MR';
  const title = rawTitle === 'MRS' ? 'MRS' : rawTitle === 'MS' ? 'MS' : rawTitle;
  const cleanName = (rawName || '').replace(TITLES_RE, '').trim().toUpperCase();
  const gender = FEMALE_TITLES.has(title) ? 'female' : 'male';
  return { title, cleanName, gender };
}

async function importBillComparison(rows) {
  const result = { companiesCreated: 0, employeesCreated: 0, dependentsCreated: 0, rowsInserted: 0 };

  // ── Step 1: find-or-create companies ──
  const companyMap = {};
  const uniqueCompanies = [...new Set(rows.map(r => (r.companyName || '').trim()).filter(Boolean))];
  for (const name of uniqueCompanies) {
    let co = await prisma.clinicPanelCompany.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
    });
    if (!co) {
      const code = await generateCompanyCode(name);
      co = await prisma.clinicPanelCompany.create({ data: { name, code, status: 'active' } });
      result.companiesCreated++;
    }
    companyMap[name.toLowerCase()] = co.id;
  }

  // ── Step 2: find-or-create employees + auto-add dependents from patient names ──
  const employeeMap = {};
  const uniqueEmps = [
    ...new Map(
      rows
        .filter(r => r.employeeName && r.companyName)
        .map(r => [`${r.companyName.trim().toLowerCase()}||${r.employeeName.trim().toLowerCase()}`, r])
    ).values(),
  ];

  for (const row of uniqueEmps) {
    const companyId = companyMap[row.companyName.trim().toLowerCase()];
    if (!companyId) continue;
    const empName = row.employeeName.trim();
    let emp = await prisma.clinicPanelEmployee.findFirst({
      where: { companyId, name: { equals: empName, mode: 'insensitive' } },
      include: { dependents: true },
    });
    if (!emp) {
      const empCode = await generateEmpCode(companyId, empName);
      emp = await prisma.clinicPanelEmployee.create({
        data: { companyId, name: empName, empCode, status: 'active' },
        include: { dependents: true },
      });
      result.employeesCreated++;
    }

    const empKey = `${companyId}||${empName.toLowerCase()}`;
    const empEntry = {
      id:         emp.id,
      empCode:    emp.empCode,
      nameLower:  stripTitle(emp.name),
      dependents: (emp.dependents || []).map(d => ({
        nameLower: stripTitle(d.name),
        relation:  (d.relation || 'DEPENDENT').toUpperCase(),
      })),
    };
    employeeMap[empKey] = empEntry;

    // Auto-add dependents: patient names that differ from employee name
    const empRows = rows.filter(r =>
      r.companyName?.trim().toLowerCase() === row.companyName.trim().toLowerCase() &&
      r.employeeName?.trim().toLowerCase() === empName.toLowerCase() &&
      r.patientName?.trim() &&
      stripTitle(r.patientName) !== empEntry.nameLower
    );

    const seenPatients = new Set();
    for (const empRow of empRows) {
      const patientNorm = stripTitle(empRow.patientName);
      if (seenPatients.has(patientNorm)) continue;
      seenPatients.add(patientNorm);

      // Skip if already a dependent
      if (empEntry.dependents.some(d => d.nameLower === patientNorm)) continue;

      const { title, cleanName, gender } = extractTitleInfo(empRow.patientName);
      const existingCount = await prisma.clinicPanelEmployeeDependent.count({ where: { employeeId: empEntry.id } });
      const depCode = `${emp.empCode}-D${existingCount + 1}`;

      await prisma.clinicPanelEmployeeDependent.create({
        data: {
          employeeId: empEntry.id,
          code:       depCode,
          title,
          name:       cleanName,
          relation:   '',
          gender,
          status:     'active',
        },
      });

      empEntry.dependents.push({ nameLower: patientNorm, relation: 'DEPENDENT' });
      result.dependentsCreated++;
    }
  }

  // ── Step 3: replace all bill rows ──
  // All lookups (companyId, empEntry) are already resolved from in-memory maps
  // built above — no per-row DB reads here, so this batches as one createMany
  // instead of N sequential inserts (same result, far fewer round trips).
  await prisma.clinicPanelBillRow.deleteMany({});
  const billRowsData = rows.map((row) => {
    const companyId = row.companyName ? companyMap[row.companyName.trim().toLowerCase()] : null;
    const empName   = row.employeeName?.trim().toLowerCase();
    const empKey    = companyId && empName ? `${companyId}||${empName}` : null;
    const empEntry  = empKey ? (employeeMap[empKey] || null) : null;
    const panelEmployeeId = empEntry?.id || null;

    let relation = 'SELF';
    if (empEntry && row.patientName) {
      const patientNorm = stripTitle(row.patientName);
      if (patientNorm === empEntry.nameLower) {
        relation = 'SELF';
      } else {
        const depMatch = empEntry.dependents.find(d => d.nameLower === patientNorm);
        relation = depMatch ? depMatch.relation : 'DEPENDENT';
      }
    }

    return {
      sno:            row.sno       || null,
      admitNo:        row.admitNo   || null,
      patientName:    row.patientName || '',
      employeeName:   row.employeeName || null,
      companyName:    row.companyName  || null,
      panelCompanyId: companyId || null,
      panelEmployeeId,
      relation,
      amount:         row.amount     ?? 0,
      billAmount:     row.billAmount ?? 0,
      diff:           row.diff       ?? 0,
    };
  });

  const CHUNK = 1000;
  for (let i = 0; i < billRowsData.length; i += CHUNK) {
    await prisma.clinicPanelBillRow.createMany({ data: billRowsData.slice(i, i + CHUNK) });
  }
  result.rowsInserted = billRowsData.length;
  return result;
}

async function getBillComparisons() {
  return prisma.clinicPanelBillRow.findMany({ orderBy: { sno: 'asc' } });
}

// Bill Comparison Report — live "Bill Report" filter (owner, 2026-10-26):
// Admission or OPD, From/To on the admission / slip date, Company, and
// ALL / Billed / Unbilled. Billed = Bill Amount is non-zero; Unbilled = Bill
// Amount is zero — the hospital's Amount plays no part (owner, 2026-12-05;
// it used to be "either one non-zero", 2026-10-26). "Amount" = the hospital's own bill
// (Provisional Bill's Bill Amount; OPD: the OPD Bill's Bill Amount since
// 2027-01-02, the slip total on no OPD Bill), "Bill Amount" =
// the Panel Billing total sent to the company, DEFF = Bill Amount − Amount
// (owner, 2026-10-26 — same as the legacy Excel).
async function getBillComparisonLive({ mode, from, to, panelCompanyId, billed }) {
  if (!from || !to) throw Object.assign(new Error('From and To dates are required'), { status: 400 });
  const start = new Date(`${from}T00:00:00+05:00`);
  const end = new Date(`${to}T23:59:59.999+05:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw Object.assign(new Error('Date is not valid'), { status: 400 });
  const companyId = panelCompanyId && String(panelCompanyId) !== 'ALL' ? Number(panelCompanyId) : null;
  const bill = ['billed', 'unbilled'].includes(billed) ? billed : 'all';
  const isOpd = mode === 'opd';

  let recs;
  if (isOpd) {
    // OPD mode (owner, 2027-01-02) — the Admission mode with the OPD Bill
    // (Panels → Transaction → OPD Bill) in place of the Provisional Bill:
    // one row per OPD Bill started in the range (its opening slip's business
    // day, 08:00 → 07:59 PKT). Amount = that OPD Bill's "Bill Amount", read
    // through getPanelOpdBillDetail (hospital rate, as the OPD Bill screen
    // shows it since 2027-01-02) so it matches the screen exactly (bill
    // lines + Diagnostic + Pharmacy, less what is excluded there; a slip not
    // yet added to the bill doesn't count). Bill Amount = the Panel Billing
    // (OPD) lines of the bill's slips.
    // Panel slips on no OPD Bill (owner's option A) stay as before, one row
    // per patient per business day (see getPanelOpdVisitBilling): Amount =
    // the slips' totals plus that day's panel Antenatal, Bill Amount = that
    // day's Panel Billing — marked noOpdBill. A slip on an OPD Bill that
    // started before From belongs to that bill, so it is in neither (like a
    // slip of a file admitted before From).
    const bizStart = new Date(`${from}T03:00:00.000Z`);
    const bizEnd = new Date(`${to}T03:00:00.000Z`);
    bizEnd.setUTCDate(bizEnd.getUTCDate() + 1);
    // A slip on an admission (Slip Transfer, or made on the file) is in
    // Admission mode under that Admission # — not here too (owner, 2027-01-02).
    const where = { paymentType: { equals: 'panel', mode: 'insensitive' }, status: 'active', adjustPayment: false, createdAt: { gte: bizStart, lt: bizEnd } };
    if (companyId) where.panelCompanyId = companyId;
    const antWhere = { paymentType: { equals: 'panel', mode: 'insensitive' }, status: { not: 'cancelled' }, createdAt: { gte: bizStart, lt: bizEnd } };
    if (companyId) antWhere.panelCompanyId = companyId;
    const [allVisits, antenatals, candidateBills] = await Promise.all([
      prisma.clinicOpdVisit.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true, serialNo: true, patientName: true, createdAt: true, totalAmount: true, department: true,
          panelCompanyId: true, panelEmployeeId: true, panelDependentId: true,
        },
      }),
      prisma.clinicAntenatal.findMany({
        where: antWhere,
        orderBy: { createdAt: 'asc' },
        select: { serialNo: true, antenatalNo: true, patientName: true, createdAt: true, amount: true, panelCompanyId: true, panelEmployeeId: true, panelDependentId: true },
      }),
      // Every OPD Bill that can hold a slip of the range.
      prisma.clinicPanelOpdBill.findMany({
        where: { startAt: { lt: bizEnd }, OR: [{ closedAt: null }, { closedAt: { gte: bizStart } }] },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    // Each bill's slips — opdBillMemberWhere, as the OPD Bill screen reads them.
    const membersOf = new Map();
    for (let i = 0; i < candidateBills.length; i += 10) {
      const part = await Promise.all(candidateBills.slice(i, i + 10).map((b) => prisma.clinicOpdVisit.findMany({
        where: opdBillMemberWhere(b), select: { id: true },
      }).then((ms) => [b.id, ms.map((m) => m.id)])));
      part.forEach(([id, ms]) => membersOf.set(id, ms));
    }
    const onBill = new Set([...membersOf.values()].flat());
    const bills = candidateBills.filter((b) => b.startAt >= bizStart && b.startAt < bizEnd
      && (!companyId || b.panelCompanyId === companyId)
      && (membersOf.get(b.id) || []).length); // no live slip left = nothing to bill
    const visits = allVisits.filter((v) => !onBill.has(v.id));

    const billMemberIds = bills.flatMap((b) => membersOf.get(b.id));
    const ids = [...visits.map((v) => v.id), ...billMemberIds];
    const [amounts, headers] = ids.length ? await Promise.all([
      prisma.clinicPanelOpdBillingItem.groupBy({ by: ['opdVisitId'], where: { opdVisitId: { in: ids } }, _sum: { amount: true } }),
      prisma.clinicPanelOpdBillingHeader.findMany({ where: { opdVisitId: { in: ids } }, select: { opdVisitId: true, patientName: true, closedAt: true } }),
    ]) : [[], []];
    const amt = new Map(amounts.map((r) => [r.opdVisitId, Number(r._sum.amount) || 0]));
    const hdr = new Map(headers.map((h) => [h.opdVisitId, h]));

    const opdBillAmount = new Map();
    for (let i = 0; i < bills.length; i += 10) {
      const part = await Promise.all(bills.slice(i, i + 10).map((b) => getPanelOpdBillDetail(b.id, { hospitalRate: true })
        .then((d) => [b.id, Number(d.balanceInfo?.billAmount) || 0]).catch(() => [b.id, 0])));
      part.forEach(([id, v]) => opdBillAmount.set(id, v));
    }
    const billRecs = bills.map((b) => {
      const ms = membersOf.get(b.id);
      const h = ms.map((id) => hdr.get(id)).find(Boolean);
      return {
        refNo: b.serialNo, date: b.startAt,
        patientName: h?.patientName || b.patientName,
        panelCompanyId: b.panelCompanyId, panelEmployeeId: b.panelEmployeeId, panelDependentId: b.panelDependentId,
        slipCount: ms.length,
        hospitalAmount: opdBillAmount.get(b.id) || 0,
        billAmount: Math.round(ms.reduce((s, id) => s + (amt.get(id) || 0), 0) * 100) / 100,
      };
    });

    const groups = new Map();
    const slipsAndAntenatal = [
      ...visits,
      ...antenatals.map((a) => ({ ...a, id: null, antenatal: true, serialNo: a.serialNo || a.antenatalNo, department: 'Antenatal', totalAmount: a.amount })),
    ].sort((x, y) => new Date(x.createdAt) - new Date(y.createdAt));
    for (const v of slipsAndAntenatal) {
      const bizDay = new Date(new Date(v.createdAt).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      const who = v.panelEmployeeId
        ? `e${v.panelEmployeeId}:${v.panelDependentId || 0}`
        : `c${v.panelCompanyId || 0}:${String(v.patientName || '').trim().toUpperCase()}`;
      const key = `${bizDay}|${who}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(v);
    }
    const dayRecs = [...groups.values()].map((members) => {
      const slips = members.filter((m) => !m.antenatal);
      const owner = slips.find((m) => hdr.has(m.id))
        || slips.find((m) => PANEL_PRIMARY_DEPARTMENTS.includes(m.department))
        || slips[0] || members[0];
      const h = hdr.get(owner.id);
      return {
        refNo: owner.serialNo, date: owner.createdAt,
        patientName: h?.patientName || owner.patientName,
        panelCompanyId: owner.panelCompanyId, panelEmployeeId: owner.panelEmployeeId, panelDependentId: owner.panelDependentId,
        slipCount: members.length,
        hospitalAmount: members.reduce((s, m) => s + (Number(m.totalAmount) || 0), 0),
        billAmount: amt.get(owner.id) || 0,
        noOpdBill: true,
      };
    });
    recs = [...billRecs, ...dayRecs].sort((x, y) => (new Date(x.date) - new Date(y.date)) || String(x.refNo).localeCompare(String(y.refNo)));
  } else {
    const where = { patientCategory: 'panel', createdAt: { gte: start, lte: end } };
    if (companyId) where.panelCompanyId = companyId;
    where.status = { in: ['active', 'discharge', 'closed'] };
    const admissions = await prisma.clinicAdmission.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, admissionNo: true, patientTitle: true, patientName: true, createdAt: true, status: true,
        panelCompanyId: true, panelEmployeeId: true, panelDependentId: true,
        panelBillingHeader: { select: { patientName: true } },
      },
    });
    const ids = admissions.map((a) => a.id);
    const amounts = ids.length
      ? await prisma.clinicPanelBillingItem.groupBy({ by: ['admissionId'], where: { admissionId: { in: ids } }, _sum: { amount: true } })
      : [];
    const amt = new Map(amounts.map((r) => [r.admissionId, Number(r._sum.amount) || 0]));
    // "Amount" = the Provisional Bill's Bill Amount (owner, 2026-10-26),
    // read through getProvisionalBillDetail so it matches that screen
    // exactly. It runs several queries per file, so go 10 files at a time.
    const prov = new Map();
    for (let i = 0; i < admissions.length; i += 10) {
      const part = await Promise.all(admissions.slice(i, i + 10).map((a) => getProvisionalBillDetail(a.id)
        .then((d) => [a.id, Number(d.balanceInfo?.billAmount) || 0]).catch(() => [a.id, 0])));
      part.forEach(([id, v]) => prov.set(id, v));
    }
    recs = admissions.map((a) => ({
      refNo: a.admissionNo, date: a.createdAt,
      patientName: a.panelBillingHeader?.patientName || fullPatientName(a.patientTitle, a.patientName),
      panelCompanyId: a.panelCompanyId, panelEmployeeId: a.panelEmployeeId, panelDependentId: a.panelDependentId,
      hospitalAmount: prov.get(a.id) || 0,
      billAmount: amt.get(a.id) || 0,
    }));
  }
  recs.forEach((r) => { r.billed = !!Number(r.billAmount || 0); });
  recs = recs.filter((r) => (bill === 'billed' ? r.billed : bill === 'unbilled' ? !r.billed : true));

  const compIds = [...new Set(recs.map((r) => r.panelCompanyId).filter(Boolean))];
  const empIds = [...new Set(recs.map((r) => r.panelEmployeeId).filter(Boolean))];
  const depIds = [...new Set(recs.map((r) => r.panelDependentId).filter(Boolean))];
  const [companies, employees, dependents] = await Promise.all([
    compIds.length ? prisma.clinicPanelCompany.findMany({ where: { id: { in: compIds } }, select: { id: true, name: true } }) : [],
    empIds.length ? prisma.clinicPanelEmployee.findMany({ where: { id: { in: empIds } }, select: { id: true, name: true } }) : [],
    depIds.length ? prisma.clinicPanelEmployeeDependent.findMany({ where: { id: { in: depIds } }, select: { id: true, relation: true } }) : [],
  ]);
  const compName = new Map(companies.map((c) => [c.id, c.name]));
  const empName = new Map(employees.map((e) => [e.id, e.name]));
  const depRel = new Map(dependents.map((d) => [d.id, d.relation]));

  return recs.map((r, i) => {
    return {
      id: `${isOpd ? 'opd' : 'adm'}-${r.refNo}`,
      sno: i + 1,
      admitNo: r.refNo,
      date: r.date,
      patientName: r.patientName,
      employeeName: empName.get(r.panelEmployeeId) || '',
      companyName: compName.get(r.panelCompanyId) || '',
      relation: r.panelDependentId ? (depRel.get(r.panelDependentId) || 'DEPENDENT').toUpperCase() : 'SELF',
      billed: r.billed,
      slipCount: r.slipCount || null,
      amount: r.hospitalAmount,
      billAmount: r.billAmount,
      diff: r.billAmount - r.hospitalAmount,
      ...(r.noOpdBill ? { noOpdBill: true } : {}),
    };
  });
}

// ─── Death Certificate ────────────────────────────────────────────────────────

// Lookup an admission by its admission number — used by the Death Certificate
// screen's Admission # search. Priority:
//   1. ClinicDeathCertificate — a certificate already exists (manual entry earlier,
//      or bulk-imported from the report's Excel format) → return the FULL record
//      so the form auto-fills everything (Death Time, Place, Relation, Religion,
//      Occupation, Cause, Medical Officer, Dr Address), not just the admission snapshot.
//   2. ClinicAdmission — new admissions created via the Admission screen.
//   3. PatientVisit.admitNo — old bulk-imported patient list (no age/gender/slip#,
//      those stay blank for manual entry).
async function lookupAdmissionByNo(admissionNo, allSlips) {
  const no = String(admissionNo).trim();

  // Many legacy "Brought Dead" certificates share a placeholder admissionNo ("1"),
  // so also match on arrivedSlipNo (the hospital's real unique certificate/slip #).
  const cert = await prisma.clinicDeathCertificate.findFirst({
    where: { OR: [{ admissionNo: no }, { arrivedSlipNo: no }] },
    orderBy: { id: 'desc' },
  });
  if (cert) {
    return {
      admissionId: cert.admissionId, admissionNo: cert.admissionNo, arrivedSlipNo: cert.arrivedSlipNo,
      patientName: cert.patientName, ageYears: cert.ageYears, ageMonths: cert.ageMonths,
      ageDays: cert.ageDays, gender: cert.gender, source: 'certificate',
      existingCertificateId: cert.id,
      deathTime: cert.deathTime, deathPlace: cert.deathPlace,
      relationType: cert.relationType, relationName: cert.relationName,
      religion: cert.religion, occupation: cert.occupation, causeOfDeath: cert.causeOfDeath,
      medicalOfficerId: cert.medicalOfficerId, drAddress: cert.drAddress,
    };
  }

  const adm = await prisma.clinicAdmission.findFirst({ where: { admissionNo: no }, orderBy: { id: 'desc' } });
  if (adm) {
    return {
      admissionId: adm.id, admissionNo: adm.admissionNo, arrivedSlipNo: adm.arrivedSlipNo,
      patientName: adm.patientName, ageYears: adm.ageYears, ageMonths: adm.ageMonths,
      ageDays: adm.ageDays, gender: adm.gender, source: 'admission',
    };
  }

  const admitNoNum = Number(no);
  if (admitNoNum) {
    const pv = await prisma.patientVisit.findFirst({ where: { admitNo: admitNoNum }, orderBy: { id: 'asc' } });
    if (pv) {
      return {
        admissionId: null, admissionNo: no, arrivedSlipNo: null,
        patientName: pv.patientName, ageYears: 0, ageMonths: 0, ageDays: 0,
        gender: 'male', source: 'patientVisit',
      };
    }
  }

  // "Admission" checkbox unchecked — not every death is an admitted inpatient
  // (OPD / brought-dead cases only ever get a plain slip #, no admitNo), so
  // fall back to matching ANY slip by its serial number instead of stopping here.
  if (allSlips) {
    const opd = await prisma.clinicOpdVisit.findFirst({ where: { serialNo: no }, orderBy: { id: 'desc' } });
    if (opd) {
      return {
        admissionId: null, admissionNo: opd.serialNo, arrivedSlipNo: null,
        patientName: opd.patientName, ageYears: opd.age || 0, ageMonths: opd.ageMonths || 0,
        ageDays: opd.ageDays || 0, gender: opd.gender || 'male', source: 'opdVisit',
      };
    }
    const bySerial = admitNoNum ? await prisma.patientVisit.findFirst({
      where: { serialNo: admitNoNum },
      orderBy: { id: 'asc' },
    }) : null;
    if (bySerial) {
      return {
        admissionId: null, admissionNo: no, arrivedSlipNo: null,
        patientName: bySerial.patientName, ageYears: 0, ageMonths: 0, ageDays: 0,
        gender: 'male', source: 'patientVisit',
      };
    }
  }
  return null;
}

// Searchable suggestions for the Admission # combobox — merges existing
// ClinicDeathCertificate records (already on file), ClinicAdmission records,
// and distinct PatientVisit.admitNo values, so the user can see & pick from
// what actually exists instead of guessing a number.
async function searchAdmissions(q, allSlips) {
  const term = (q || '').trim();
  const LIMIT = 20;

  const certs = await prisma.clinicDeathCertificate.findMany({
    where: term ? { OR: [
      { admissionNo: { contains: term, mode: 'insensitive' } },
      { arrivedSlipNo: { contains: term, mode: 'insensitive' } },
      { patientName: { contains: term, mode: 'insensitive' } },
    ] } : undefined,
    select: { admissionNo: true, arrivedSlipNo: true, patientName: true },
    orderBy: { id: 'desc' },
    take: LIMIT,
  });

  // "Admission" checkbox unchecked — stop restricting to admitted-inpatient
  // records and widen the pool to every slip (OPD/PatientVisit), admitted or not.
  const admissions = allSlips ? [] : await prisma.clinicAdmission.findMany({
    where: term ? { OR: [
      { admissionNo: { contains: term, mode: 'insensitive' } },
      { patientName: { contains: term, mode: 'insensitive' } },
    ] } : undefined,
    select: { admissionNo: true, patientName: true },
    orderBy: { id: 'desc' },
    take: LIMIT,
  });

  const pvWhere = allSlips
    ? (term ? `WHERE CAST("serialNo" AS TEXT) ILIKE $1 OR "patientName" ILIKE $1` : '')
    : (term
        ? `WHERE "admitNo" IS NOT NULL AND (CAST("admitNo" AS TEXT) ILIKE $1 OR "patientName" ILIKE $1)`
        : `WHERE "admitNo" IS NOT NULL`);
  const pvParams = term ? [`%${term}%`] : [];
  const pvOrderCol = allSlips ? 'serialNo' : 'admitNo';
  const pvRows = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT ON ("${pvOrderCol}") "serialNo", "admitNo", "patientName"
    FROM "PatientVisit" ${pvWhere}
    ORDER BY "${pvOrderCol}" DESC
    LIMIT ${LIMIT}
  `, ...pvParams);

  const opdRows = allSlips ? await prisma.clinicOpdVisit.findMany({
    where: term ? { OR: [
      { serialNo: { contains: term, mode: 'insensitive' } },
      { patientName: { contains: term, mode: 'insensitive' } },
    ] } : undefined,
    select: { serialNo: true, patientName: true },
    orderBy: { id: 'desc' },
    take: LIMIT,
  }) : [];

  const seen = new Set();
  const certSeen = new Set(); // separate dedup key: many legacy "Brought Dead" certs
                              // share admissionNo="1", so dedupe by arrivedSlipNo instead
  const results = [];
  for (const c of certs) {
    const lookupKey = c.arrivedSlipNo || c.admissionNo;
    if (certSeen.has(lookupKey)) continue;
    certSeen.add(lookupKey);
    results.push({
      admissionNo: c.admissionNo, arrivedSlipNo: c.arrivedSlipNo, patientName: c.patientName,
      source: 'certificate', lookupKey,
    });
  }
  for (const a of admissions) {
    if (seen.has(a.admissionNo) || certSeen.has(a.admissionNo)) continue;
    seen.add(a.admissionNo);
    results.push({ admissionNo: a.admissionNo, patientName: a.patientName, source: 'admission', lookupKey: a.admissionNo });
  }
  for (const o of opdRows) {
    if (seen.has(o.serialNo) || certSeen.has(o.serialNo)) continue;
    seen.add(o.serialNo);
    results.push({ admissionNo: o.serialNo, patientName: o.patientName, source: 'opdVisit', lookupKey: o.serialNo });
  }
  for (const r of pvRows) {
    const no = String(allSlips ? r.serialNo : r.admitNo);
    if (seen.has(no) || certSeen.has(no)) continue;
    seen.add(no);
    results.push({ admissionNo: no, patientName: r.patientName, source: 'patientVisit', lookupKey: no });
  }
  return results.slice(0, LIMIT);
}

async function createDeathCertificate(data) {
  return prisma.clinicDeathCertificate.create({
    data: {
      admissionId:      data.admissionId ? Number(data.admissionId) : null,
      admissionNo:       data.admissionNo,
      arrivedSlipNo:     data.arrivedSlipNo || null,
      patientName:       data.patientName || '',
      ageYears:          Number(data.ageYears) || 0,
      ageMonths:         Number(data.ageMonths) || 0,
      ageDays:           Number(data.ageDays) || 0,
      gender:            data.gender || 'male',
      deathTime:         data.deathTime ? new Date(data.deathTime) : null,
      deathPlace:        data.deathPlace || null,
      relationType:      data.relationType || 'S/o',
      relationName:      data.relationName || null,
      religion:          data.religion || null,
      occupation:        data.occupation || null,
      causeOfDeath:      data.causeOfDeath || null,
      medicalOfficerId:  data.medicalOfficerId ? Number(data.medicalOfficerId) : null,
      drAddress:         data.drAddress || null,
    },
  });
}

async function getDeathCertificates({ fromDate, toDate } = {}) {
  const where = {};
  if (fromDate && toDate) {
    where.deathTime = { gte: new Date(`${fromDate}T00:00:00`), lte: new Date(`${toDate}T23:59:59`) };
  }
  return prisma.clinicDeathCertificate.findMany({ where, orderBy: { deathTime: 'desc' } });
}

async function getDeathCertificate(admissionNo) {
  return prisma.clinicDeathCertificate.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
  });
}

async function updateDeathCertificate(id, data) {
  return prisma.clinicDeathCertificate.update({
    where: { id: Number(id) },
    data: {
      patientName:       data.patientName || '',
      ageYears:          Number(data.ageYears) || 0,
      ageMonths:         Number(data.ageMonths) || 0,
      ageDays:           Number(data.ageDays) || 0,
      gender:            data.gender || 'male',
      deathTime:         data.deathTime ? new Date(data.deathTime) : null,
      deathPlace:        data.deathPlace || null,
      relationType:      data.relationType || 'S/o',
      relationName:      data.relationName || null,
      religion:          data.religion || null,
      occupation:        data.occupation || null,
      causeOfDeath:      data.causeOfDeath || null,
      medicalOfficerId:  data.medicalOfficerId ? Number(data.medicalOfficerId) : null,
      drAddress:         data.drAddress || null,
    },
  });
}

async function generateDoctorCode(name) {
  const initials = name.split(/\s+/).filter(Boolean)
    .map(w => w[0].toUpperCase()).join('').substring(0, 6) || 'DR';
  let code = initials;
  let i = 1;
  while (await prisma.clinicDoctor.findUnique({ where: { code } })) {
    code = `${initials}${i++}`;
  }
  return code;
}

// Bulk import — same layout as the Death Certificate Report / its Excel export
// (Certificate = "arrivedSlipNo/admissionNo", Reason = cause of death, Date/Time,
// Place of death, Address of doctor, Patient name, W/o./S/o./D/o., Gender, Age,
// Religion, Occupation, plus a raw Doctor name from the source file).
//
// Real legacy exports show most "Brought Dead" certificates (no proper admission)
// share a placeholder admissionNo like "1" — that can't be used as a unique key or
// hundreds of unrelated certificates would collide. arrivedSlipNo is the hospital's
// actual unique certificate/slip number, so upserts are keyed on THAT (falling back
// to admissionNo only when a row has no slip number at all).
//
// doctorName (free text from the sheet) is matched against existing ClinicDoctor by
// normalized name; unmatched names auto-create a new doctor, same pattern used for
// bulk patient-list imports, so Medical Officer stays a proper linked record.
async function bulkImportDeathCertificates(rows) {
  const result = { created: 0, updated: 0, skipped: 0, doctorsCreated: 0 };

  const doctors = await prisma.clinicDoctor.findMany({ select: { id: true, name: true } });
  const doctorMap = new Map(doctors.map(d => [d.name.toLowerCase().trim(), d.id]));

  for (const row of rows) {
    const arrivedSlipNo = row.arrivedSlipNo ? String(row.arrivedSlipNo).trim() : '';
    const admissionNo = String(row.admissionNo || '').trim();
    const upsertKey = arrivedSlipNo || admissionNo;
    if (!upsertKey) { result.skipped++; continue; }

    let medicalOfficerId = null;
    const doctorName = (row.doctorName || '').trim();
    if (doctorName) {
      const key = doctorName.toLowerCase();
      if (doctorMap.has(key)) {
        medicalOfficerId = doctorMap.get(key);
      } else {
        const code = await generateDoctorCode(doctorName);
        const newDoc = await prisma.clinicDoctor.create({ data: { code, name: doctorName, consultantDays: [] } });
        doctorMap.set(key, newDoc.id);
        medicalOfficerId = newDoc.id;
        result.doctorsCreated++;
      }
    }

    const data = {
      admissionNo:      admissionNo || upsertKey,
      arrivedSlipNo:    arrivedSlipNo || null,
      patientName:      row.patientName || '',
      ageYears:         Number(row.ageYears) || 0,
      ageMonths:        Number(row.ageMonths) || 0,
      ageDays:          Number(row.ageDays) || 0,
      gender:           row.gender || 'male',
      deathTime:        row.deathTime ? new Date(row.deathTime) : null,
      deathPlace:       row.deathPlace || null,
      relationType:     row.relationType || 'S/o',
      relationName:     row.relationName || null,
      religion:         row.religion || null,
      occupation:       row.occupation || null,
      causeOfDeath:     row.causeOfDeath || null,
      drAddress:        row.drAddress || null,
      medicalOfficerId,
    };

    const existing = arrivedSlipNo
      ? await prisma.clinicDeathCertificate.findFirst({ where: { arrivedSlipNo } })
      : await prisma.clinicDeathCertificate.findFirst({ where: { admissionNo } });
    if (existing) {
      await prisma.clinicDeathCertificate.update({ where: { id: existing.id }, data });
      result.updated++;
    } else {
      await prisma.clinicDeathCertificate.create({ data });
      result.created++;
    }
  }
  return result;
}

// ─── Surgery / Procedure Information ─────────────────────────────────────────

async function getSurgeryInformationForAdmission(admissionNo) {
  const admission = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: String(admissionNo).trim() },
    orderBy: { id: 'desc' },
    include: { surgeryInformation: true },
  });
  if (!admission) throw Object.assign(new Error('No record found for this Admission #'), { status: 404 });
  assertSurgeryFile(admission);

  // Also return all doctors (with staff categories) so frontend can build staff grids
  const doctors = await prisma.clinicDoctor.findMany({
    where: { status: 'active' },
    select: { id: true, code: true, name: true, staffCategoryId: true, staffCategory: { select: { id: true, name: true } } },
    orderBy: { name: 'asc' },
  });

  return { admission, surgeryInformation: admission.surgeryInformation || null, doctors };
}

async function saveSurgeryInformation(admissionId, payload) {
  const admission = await prisma.clinicAdmission.findUnique({ where: { id: Number(admissionId) } });
  if (!admission) throw Object.assign(new Error('Admission not found'), { status: 404 });
  assertSurgeryFile(admission);

  const existing = await prisma.clinicSurgeryInformation.findUnique({ where: { admissionId: Number(admissionId) } });

  const toIntArr = (arr) => Array.isArray(arr) ? arr.map(Number).filter(n => !isNaN(n)) : [];

  const data = {
    operationDateTime: payload.operationDateTime ? new Date(payload.operationDateTime) : null,
    surgeryTypeId:     payload.surgeryTypeId ? Number(payload.surgeryTypeId) : null,
    anesthesistId:     payload.anesthesistId ? Number(payload.anesthesistId) : null,
    anesthesiaType:    payload.anesthesiaType || 'None',
    consultantIds:     toIntArr(payload.consultantIds),
    rmoIds:            toIntArr(payload.rmoIds),
    techIds:           toIntArr(payload.techIds),
    techOnCall:        Boolean(payload.techOnCall),
    // Items Used (free-text) is retired in favour of real GD requests — the
    // frontend no longer sends this key at all. Only overwrite it when a
    // caller explicitly passes something, so old saved records (and any
    // other future caller) aren't silently wiped to null on every re-save.
    ...(payload.itemsJson !== undefined
      ? { itemsJson: Array.isArray(payload.itemsJson) ? payload.itemsJson : null }
      : {}),
    createdByUserId:   payload.createdByUserId != null ? String(payload.createdByUserId) : null,
    createdByName:     payload.createdByName   || null,
  };

  if (existing) {
    return prisma.clinicSurgeryInformation.update({ where: { id: existing.id }, data });
  }
  return prisma.clinicSurgeryInformation.create({ data: { admissionId: Number(admissionId), ...data } });
}
