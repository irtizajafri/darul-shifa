const prisma = require('../../config/db');
const { fullPatientName } = require('../../utils/patientName');

// ── File & Month Status (owner, 2026-12-16; migration 105) ─────────────────
// A file's month is its admission's business month (08:00 → 08:00 PKT, the
// day every Clinic report uses). Discharge and Refund (Cash files) and
// Distribution (Panel files) work only on files of that module's OPEN month:
//   - nothing set → the current month, so when the month turns, last month's
//     unclosed files stop until the Super Admin opens them;
//   - the Super Admin sets a month (Cash and Panel apart) → only that month's
//     files, every other month's stop (e.g. December set in January stops
//     January's files);
//   - the Super Admin lets one file through (the old software's
//     "File Number → Open") → that file works whatever the month.
// Provisional Bill is never locked. The Super Admin is held by it too — they
// can change the month. Only the Discharge Bill write calls check it
// (clinic.controller.js); the Day Care auto close is not a person's work and
// is left alone.

const MODULES = ['cash', 'panel'];
const MODULE_LABEL = { cash: 'Cash', panel: 'Panel' };
const fail = (status, message) => Object.assign(new Error(message), { status });

// 'YYYY-MM' of the business day a moment falls in (PKT, day starts 08:00).
function bizMonthOf(d) {
  const t = new Date(new Date(d).getTime() + (5 - 8) * 3600 * 1000);
  return t.toISOString().slice(0, 7);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m) => (m && /^\d{4}-\d{2}$/.test(m) ? `${MONTHS[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : m || '');
const moduleOfCategory = (category) => (String(category || '').toLowerCase() === 'panel' ? 'panel' : 'cash');

async function settingOf(module) {
  return prisma.clinicMonthLock.findUnique({ where: { module } });
}

// Where each module stands now.
async function status() {
  const now = new Date();
  const current = bizMonthOf(now);
  const rows = await prisma.clinicMonthLock.findMany();
  const out = { current, modules: {} };
  for (const m of MODULES) {
    const r = rows.find((x) => x.module === m);
    const month = r?.month || null;
    out.modules[m] = {
      module: m, label: MODULE_LABEL[m],
      auto: !month, openMonth: month || current, openMonthLabel: monthLabel(month || current),
      setByName: r?.setByName || null, setAt: r?.setAt || null,
    };
  }
  return out;
}

// One admission's lock — sent with the Discharge Bill and checked on every
// write there.
async function lockStateOf(admission) {
  if (!admission) return null;
  const module = moduleOfCategory(admission.patientCategory);
  const s = await settingOf(module);
  const openMonth = s?.month || bizMonthOf(new Date());
  const fileMonth = bizMonthOf(admission.createdAt);
  const exception = await prisma.clinicMonthLockFileOpen.findUnique({ where: { admissionId: admission.id } });
  const locked = fileMonth !== openMonth && !exception;
  return {
    module, moduleLabel: MODULE_LABEL[module],
    fileMonth, fileMonthLabel: monthLabel(fileMonth),
    openMonth, openMonthLabel: monthLabel(openMonth), auto: !s?.month,
    exception: exception ? { openedByName: exception.openedByName, openedAt: exception.openedAt, note: exception.note } : null,
    locked,
    message: locked
      ? `This file belongs to ${monthLabel(fileMonth)} — the open month for ${MODULE_LABEL[module]} is ${monthLabel(openMonth)}. The Super Admin (or a user with the "File & Month Status" permission) can change the month or allow this file there.`
      : null,
  };
}

// Lock state by admission id (Panel Billing's response carries its own
// admission shape). null when the admission is not found.
async function lockStateOfId(admissionId) {
  const id = Number(admissionId);
  if (!Number.isInteger(id)) return null;
  const admission = await prisma.clinicAdmission.findUnique({ where: { id }, select: { id: true, patientCategory: true, createdAt: true } });
  return admission ? lockStateOf(admission) : null;
}

// Throws 403 when a write touches a locked file: a Discharge Bill item
// (itemId), a Panel Billing row (panelItemId, owner 2026-12-18: Panels →
// Billing follows File & Month Status too) or the admission itself.
async function assertOpen({ admissionId, itemId, panelItemId } = {}) {
  let id = admissionId != null ? Number(admissionId) : null;
  if (id == null && itemId != null) {
    const item = await prisma.clinicDischargeBillItem.findUnique({ where: { id: Number(itemId) }, select: { admissionId: true } });
    if (!item) return; // the route itself answers "not found"
    id = item.admissionId;
  }
  if (id == null && panelItemId != null) {
    const item = await prisma.clinicPanelBillingItem.findUnique({ where: { id: Number(panelItemId) }, select: { admissionId: true } });
    if (!item) return;
    id = item.admissionId;
  }
  if (!Number.isInteger(id)) return;
  const st = await lockStateOfId(id);
  if (st?.locked) throw fail(403, st.message);
}

const byOf = (actor) => actor?.name || actor?.email || 'Super Admin';
// The Super Admin, or a user given the "File & Month Status" Admin option
// (the controller works it out with hasAdminPower → actor.canManage).
const assertCanManage = (actor) => { if (!actor?.canManage) throw fail(403, 'You may not do this — get the "File & Month Status" permission from the Super Admin'); };

// month 'YYYY-MM', or null / 'auto' = back to the current month.
async function setMonth(module, month, actor) {
  assertCanManage(actor);
  if (!MODULES.includes(module)) throw fail(400, 'Module must be Cash or Panel');
  const next = month == null || month === '' || month === 'auto' ? null : String(month);
  if (next != null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(next)) throw fail(400, 'Choose a valid month');
  const before = await settingOf(module);
  const from = before?.month || null;
  await prisma.$transaction([
    prisma.clinicMonthLock.upsert({
      where: { module },
      create: { module, month: next, setByName: byOf(actor), setAt: new Date() },
      update: { month: next, setByName: byOf(actor), setAt: new Date() },
    }),
    prisma.clinicMonthLockLog.create({
      data: { module, action: next ? 'set-month' : 'auto', fromMonth: from, toMonth: next, byName: byOf(actor) },
    }),
  ]);
  return status();
}

// Find a file by Admission # for the "File Number" box.
async function findFile(admissionNo) {
  const no = String(admissionNo || '').trim();
  if (!no) throw fail(400, 'Enter the Admission #');
  const a = await prisma.clinicAdmission.findFirst({
    where: { admissionNo: { equals: no, mode: 'insensitive' } },
    select: { id: true, admissionNo: true, patientTitle: true, patientName: true, patientCategory: true, status: true, createdAt: true },
  });
  if (!a) throw fail(404, `Admission # ${no} not found`);
  return { ...a, lock: await lockStateOf(a) };
}

async function openFile(admissionNo, note, actor) {
  assertCanManage(actor);
  const a = await findFile(admissionNo);
  if (['closed', 'wipeout'].includes(String(a.status).toLowerCase())) throw fail(400, `Admission # ${a.admissionNo} is already ${a.status}`);
  if (a.lock.exception) throw fail(400, `Admission # ${a.admissionNo} is already allowed`);
  await prisma.$transaction([
    prisma.clinicMonthLockFileOpen.create({
      data: { admissionId: a.id, module: a.lock.module, fileMonth: a.lock.fileMonth, note: String(note || '').trim() || null, openedByName: byOf(actor) },
    }),
    prisma.clinicMonthLockLog.create({
      data: { module: a.lock.module, action: 'open-file', fromMonth: a.lock.fileMonth, admissionNo: a.admissionNo, note: String(note || '').trim() || null, byName: byOf(actor) },
    }),
  ]);
  return findFile(a.admissionNo);
}

async function removeOpen(id, actor) {
  assertCanManage(actor);
  const row = await prisma.clinicMonthLockFileOpen.findUnique({ where: { id: Number(id) }, include: { admission: { select: { admissionNo: true } } } });
  if (!row) throw fail(404, 'Allowance not found');
  await prisma.$transaction([
    prisma.clinicMonthLockFileOpen.delete({ where: { id: row.id } }),
    prisma.clinicMonthLockLog.create({
      data: { module: row.module, action: 'remove-open', fromMonth: row.fileMonth, admissionNo: row.admission?.admissionNo || null, byName: byOf(actor) },
    }),
  ]);
  return { id: row.id };
}

// The screen: both modules, the files let through, the not-yet-closed files
// each module's month stops, and the history.
async function overview(actor) {
  assertCanManage(actor);
  const st = await status();
  const [opens, pending, log] = await Promise.all([
    prisma.clinicMonthLockFileOpen.findMany({
      orderBy: { openedAt: 'desc' },
      include: { admission: { select: { admissionNo: true, patientTitle: true, patientName: true, status: true, patientCategory: true, createdAt: true } } },
    }),
    prisma.clinicAdmission.findMany({
      where: { status: { notIn: ['closed', 'wipeout', 'cancelled', 'canceled'] } },
      select: { id: true, admissionNo: true, patientTitle: true, patientName: true, patientCategory: true, status: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.clinicMonthLockLog.findMany({ orderBy: { id: 'desc' }, take: 300 }),
  ]);
  const openIds = new Set(opens.map((o) => o.admissionId));
  const stopped = { cash: [], panel: [] };
  for (const a of pending) {
    const m = moduleOfCategory(a.patientCategory);
    const fileMonth = bizMonthOf(a.createdAt);
    if (fileMonth !== st.modules[m].openMonth && !openIds.has(a.id)) {
      stopped[m].push({ admissionNo: a.admissionNo, patientName: fullPatientName(a.patientTitle, a.patientName), status: a.status, admittedAt: a.createdAt, fileMonth, fileMonthLabel: monthLabel(fileMonth) });
    }
  }
  return {
    ...st,
    stopped,
    opens: opens.map((o) => ({
      id: o.id, module: o.module, fileMonth: o.fileMonth, fileMonthLabel: monthLabel(o.fileMonth), note: o.note, openedByName: o.openedByName, openedAt: o.openedAt,
      admissionNo: o.admission?.admissionNo, patientName: fullPatientName(o.admission?.patientTitle, o.admission?.patientName), status: o.admission?.status,
    })),
    log: log.map((l) => ({ ...l, moduleLabel: MODULE_LABEL[l.module] || l.module, fromMonthLabel: monthLabel(l.fromMonth), toMonthLabel: monthLabel(l.toMonth) })),
  };
}

module.exports = { bizMonthOf, monthLabel, status, lockStateOf, lockStateOfId, assertOpen, assertCanManage, setMonth, findFile, openFile, removeOpen, overview };
