const prisma = require('../../config/db');
// Same shared Prisma client — reusing Clinic's own revenue aggregation here
// (rather than re-deriving it) so "Income" for the Non-Corporate entity always
// matches what the Clinic Revenue Dashboard itself shows for patient revenue.
const clinicSvc = require('../clinic/clinic.service');
const { fullPatientName } = require('../../utils/patientName');

// ── Main GL ───────────────────────────────────────────────────────────────────

async function getMainGLs(entityType) {
  return prisma.accMainGL.findMany({
    where: { entityType },
    orderBy: { id: 'asc' },
  });
}

async function createMainGL({ name, entityType }) {
  // `code` is globally unique (not scoped by entityType — see schema), so the
  // sequence has to be counted across ALL Main GLs, not just this entityType's
  // — counting only this entityType's rows would regenerate "E-1" for the
  // first Corporate Main GL even though Non-Corporate already has one.
  const count = await prisma.accMainGL.count();
  const code = `E-${count + 1}`;
  return prisma.accMainGL.create({ data: { code, name: name.trim(), entityType } });
}

// ── Account Allocation edit / delete rules (owner's decision 2026-10-13) ────
// Main GL → Sub GL → Main Account → Sub Account.
//  • Anything a Voucher Expense line or a pending Draft sits on — the level
//    itself or anything under it — can be neither renamed nor deleted.
//  • Otherwise a rename (any change, even spelling) wipes everything under
//    it (the user then builds fresh children under the new name); a delete
//    removes it and everything under it. List Attachments links / names on
//    the removed accounts go with them (DB cascade).
// The screens call getAllocationUsage first to show what will go.
const ALLOC_LEVELS = {
  'main-gl':      { model: 'accMainGL',      field: 'mainGlId',      label: 'Main GL',      child: { model: 'accSubGL', parentField: 'mainGlId' } },
  'sub-gl':       { model: 'accSubGL',       field: 'subGlId',       label: 'Sub GL',       child: { model: 'accMainAccount', parentField: 'subGlId' } },
  'main-account': { model: 'accMainAccount', field: 'mainAccountId', label: 'Main Account', child: { model: 'accSubAccount', parentField: 'mainAccountId' } },
  'sub-account':  { model: 'accSubAccount',  field: 'subAccountId',  label: 'Sub Account',  child: null },
};

async function getAllocationUsage(level, id) {
  const cfg = ALLOC_LEVELS[level];
  if (!cfg) throw Object.assign(new Error('Level is not valid'), { status: 400 });
  const rowId = Number(id);
  const row = await prisma[cfg.model].findUnique({ where: { id: rowId } });
  if (!row) throw Object.assign(new Error(`${cfg.label} not found`), { status: 404 });

  // Everything under it
  let subGlIds = [], mainAccIds = [], subAccIds = [];
  if (level === 'main-gl') subGlIds = (await prisma.accSubGL.findMany({ where: { mainGlId: rowId }, select: { id: true } })).map((r) => r.id);
  if (level === 'sub-gl') mainAccIds = (await prisma.accMainAccount.findMany({ where: { subGlId: rowId }, select: { id: true } })).map((r) => r.id);
  if (subGlIds.length) mainAccIds = (await prisma.accMainAccount.findMany({ where: { subGlId: { in: subGlIds } }, select: { id: true } })).map((r) => r.id);
  if (level === 'main-account') subAccIds = (await prisma.accSubAccount.findMany({ where: { mainAccountId: rowId }, select: { id: true } })).map((r) => r.id);
  if (mainAccIds.length) subAccIds = (await prisma.accSubAccount.findMany({ where: { mainAccountId: { in: mainAccIds } }, select: { id: true } })).map((r) => r.id);

  // Vouchers / pending drafts on it or anything under it
  const usedWhere = {
    OR: [
      { [cfg.field]: rowId },
      ...(subGlIds.length ? [{ subGlId: { in: subGlIds } }] : []),
      ...(mainAccIds.length ? [{ mainAccountId: { in: mainAccIds } }] : []),
      ...(subAccIds.length ? [{ subAccountId: { in: subAccIds } }] : []),
    ],
  };
  // List Attachments links / typed names: under it (gone on rename) and its
  // own too (gone on delete)
  const ownMainAcc = level === 'main-account' ? [rowId] : [];
  const ownSubAcc = level === 'sub-account' ? [rowId] : [];
  const countLinks = (mIds, sIds) => Promise.all([
    mIds.length ? prisma.accPayeeHeadMainAccount.count({ where: { mainAccountId: { in: mIds } } }) : 0,
    sIds.length ? prisma.accPayeeHeadAccount.count({ where: { subAccountId: { in: sIds } } }) : 0,
    sIds.length ? prisma.accPayeeEntry.count({ where: { subAccountId: { in: sIds } } }) : 0,
  ]).then(([a, b, c]) => ({ headLinks: a + b, payeeNames: c }));

  const [voucherLines, pendingDrafts, onRename, onDelete] = await Promise.all([
    prisma.accVoucherExpenseEntry.count({ where: usedWhere }),
    prisma.accVoucherExpenseDraft.count({ where: { ...usedWhere, status: 'pending' } }),
    countLinks(mainAccIds, subAccIds),
    countLinks([...mainAccIds, ...ownMainAcc], [...subAccIds, ...ownSubAcc]),
  ]);

  return {
    level, id: rowId, name: row.name, label: cfg.label,
    voucherLines, pendingDrafts, locked: voucherLines + pendingDrafts > 0,
    under: { subGl: subGlIds.length, mainAccount: mainAccIds.length, subAccount: subAccIds.length },
    onRename, onDelete,
  };
}

function allocationLockedErr(u, action) {
  const parts = [];
  if (u.voucherLines) parts.push(`${u.voucherLines} voucher line(s)`);
  if (u.pendingDrafts) parts.push(`${u.pendingDrafts} pending draft(s)`);
  return Object.assign(new Error(`${u.label} "${u.name}" (or the accounts under it) has ${parts.join(' and ')} made on it — cannot ${action}`), { status: 409 });
}

async function renameAllocation(level, id, name) {
  const cfg = ALLOC_LEVELS[level];
  const newName = String(name || '').trim();
  if (!newName) throw Object.assign(new Error('Name cannot be empty'), { status: 400 });
  const u = await getAllocationUsage(level, id);
  if (newName === u.name) return prisma[cfg.model].findUnique({ where: { id: u.id } });
  if (u.locked) throw allocationLockedErr(u, 'edit');
  const ops = [];
  if (cfg.child) ops.push(prisma[cfg.child.model].deleteMany({ where: { [cfg.child.parentField]: u.id } }));
  ops.push(prisma[cfg.model].update({ where: { id: u.id }, data: { name: newName } }));
  const res = await prisma.$transaction(ops);
  return res[res.length - 1];
}

async function deleteAllocation(level, id) {
  const cfg = ALLOC_LEVELS[level];
  const u = await getAllocationUsage(level, id);
  if (u.locked) throw allocationLockedErr(u, 'delete');
  return prisma[cfg.model].delete({ where: { id: u.id } });
}

async function updateMainGL(id, { name }) {
  return renameAllocation('main-gl', id, name);
}

async function deleteMainGL(id) {
  return deleteAllocation('main-gl', id);
}

// ── Sub GL ────────────────────────────────────────────────────────────────────

async function getSubGLs(entityType, mainGlId) {
  return prisma.accSubGL.findMany({
    where: {
      entityType,
      ...(mainGlId ? { mainGlId: Number(mainGlId) } : {}),
    },
    include: { mainGL: { select: { id: true, code: true, name: true } } },
    orderBy: { id: 'asc' },
  });
}

async function createSubGL({ name, mainGlId, entityType }) {
  const parent = await prisma.accMainGL.findUnique({ where: { id: Number(mainGlId) } });
  if (!parent) throw new Error('Main GL not found');
  const count = await prisma.accSubGL.count({ where: { mainGlId: Number(mainGlId) } });
  const code = `${parent.code}.${count + 1}`;
  return prisma.accSubGL.create({ data: { code, name: name.trim(), mainGlId: Number(mainGlId), entityType } });
}

async function updateSubGL(id, { name }) {
  return renameAllocation('sub-gl', id, name);
}

async function deleteSubGL(id) {
  return deleteAllocation('sub-gl', id);
}

// ── Main Account ──────────────────────────────────────────────────────────────

async function getMainAccounts(entityType, subGlId) {
  return prisma.accMainAccount.findMany({
    where: {
      entityType,
      ...(subGlId ? { subGlId: Number(subGlId) } : {}),
    },
    include: { subGL: { select: { id: true, code: true, name: true } } },
    orderBy: { id: 'asc' },
  });
}

async function createMainAccount({ name, subGlId, entityType }) {
  const parent = await prisma.accSubGL.findUnique({ where: { id: Number(subGlId) } });
  if (!parent) throw new Error('Sub GL not found');
  const count = await prisma.accMainAccount.count({ where: { subGlId: Number(subGlId) } });
  const code = `${parent.code}.${count + 1}`;
  return prisma.accMainAccount.create({ data: { code, name: name.trim(), subGlId: Number(subGlId), entityType } });
}

async function updateMainAccount(id, { name }) {
  return renameAllocation('main-account', id, name);
}

async function deleteMainAccount(id) {
  return deleteAllocation('main-account', id);
}

// ── Sub Account ───────────────────────────────────────────────────────────────

async function getSubAccounts(entityType, mainAccountId) {
  return prisma.accSubAccount.findMany({
    where: {
      entityType,
      ...(mainAccountId ? { mainAccountId: Number(mainAccountId) } : {}),
    },
    include: { mainAccount: { select: { id: true, code: true, name: true } } },
    orderBy: { id: 'asc' },
  });
}

async function createSubAccount({ name, mainAccountId, entityType }) {
  const parent = await prisma.accMainAccount.findUnique({ where: { id: Number(mainAccountId) } });
  if (!parent) throw new Error('Main Account not found');
  const count = await prisma.accSubAccount.count({ where: { mainAccountId: Number(mainAccountId) } });
  const code = `${parent.code}.${count + 1}`;
  return prisma.accSubAccount.create({ data: { code, name: name.trim(), mainAccountId: Number(mainAccountId), entityType } });
}

async function updateSubAccount(id, { name }) {
  return renameAllocation('sub-account', id, name);
}

async function deleteSubAccount(id) {
  return deleteAllocation('sub-account', id);
}

// ── Voucher Expense — pending GRN queue (auto-popup) ────────────────────────
// Powers the "clear the backlog" popup on the Voucher Expense screen: every
// still-unpaid GRN that a "Vendors / Suppliers" head or an "Inventory" head
// (List Attachments) is wired up to for this entityType, flattened into one
// list, most-recent first, each row carrying the full Main GL → Sub GL →
// Main Account → Sub Account chain so the form can auto-fill itself the
// moment a row is picked. A head only contributes rows once it's actually
// linked to a Sub Account (AccPayeeHeadAccount) — that link is what tells us
// which account chain to auto-select, so an unlinked head has nowhere to
// land and is skipped. The same underlying GRN can legitimately appear
// twice (once under "Vendors / Suppliers", once under a more specific
// Inventory Head covering its subcategory) — that's intentional, it lets
// the user book it under whichever chain is correct.
async function getPendingGrnQueue(entityType) {
  const paymentMode = entityType === 'corporate' ? 'panel' : 'cash';

  // A GRN already staged into a saved-but-not-yet-posted Draft shouldn't
  // reappear here either — it's already queued to be marked paid once the
  // draft posts (see flashDraftsToVouchers), reappearing here would just
  // invite staff to pay it a second time before that happens.
  const pendingDraftGrnLinks = await prisma.accVoucherExpenseDraftGrn.findMany({
    where: { draft: { status: 'pending' } },
    select: { grnId: true },
  });
  const pendingDraftGrnIds = pendingDraftGrnLinks.map((l) => l.grnId);

  const heads = await prisma.accPayeeHead.findMany({
    where: { entityType, sourceType: { in: ['vendor', 'inventory'] } },
    include: {
      linkedAccounts: {
        take: 1,
        orderBy: { id: 'asc' },
        include: {
          subAccount: {
            select: {
              id: true, code: true, name: true,
              mainAccount: {
                select: {
                  id: true, code: true, name: true,
                  subGL: {
                    select: {
                      id: true, code: true, name: true,
                      mainGL: { select: { id: true, code: true, name: true } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const rows = [];
  for (const head of heads) {
    const link = head.linkedAccounts[0];
    if (!link) continue; // not wired to any Sub Account yet — nothing to auto-fill into
    if (head.sourceType === 'inventory' && !head.inventorySubcategoryId) continue;

    const sub = link.subAccount;
    const main = sub.mainAccount;
    const subGl = main.subGL;
    const mainGl = subGl.mainGL;

    const grns = await prisma.inventoryGRN.findMany({
      where: {
        isPaid: false,
        id: { notIn: pendingDraftGrnIds },
        paymentMode,
        ...(head.sourceType === 'inventory' ? { subcategoryId: head.inventorySubcategoryId } : {}),
      },
      include: { supplier: { select: { name: true } }, item: { select: { name: true } } },
      orderBy: [{ billDate: 'desc' }, { receivedDate: 'desc' }],
    });

    // One row per delivery (Parent GRN #, owner 2026-11-02) — a delivery is
    // paid in one go, so its items come as one line with their total.
    const deliveries = new Map();
    for (const g of grns) {
      const key = g.parentCode || g.code;
      if (!deliveries.has(key)) deliveries.set(key, []);
      deliveries.get(key).push(g);
    }

    for (const [parentCode, items] of deliveries) {
      const g = items[0];
      rows.push({
        id: `grn-${parentCode}-head-${head.id}`,
        grnId: g.id,
        grnIds: items.map((x) => x.id),
        itemCount: items.length,
        headId: head.id,
        headName: head.name,
        supplierName: g.supplier.name,
        itemName: items.map((x) => x.item.name).join(', '),
        code: parentCode,
        amount: items.reduce((s, x) => s + Number(x.totalAmount || 0), 0),
        date: g.billDate || g.receivedDate,
        chain: {
          mainGlId: mainGl.id, mainGlCode: mainGl.code, mainGlName: mainGl.name,
          subGlId: subGl.id, subGlCode: subGl.code, subGlName: subGl.name,
          mainAccountId: main.id, mainAccountCode: main.code, mainAccountName: main.name,
          subAccountId: sub.id, subAccountCode: sub.code, subAccountName: sub.name,
        },
      });
    }
  }

  rows.sort((a, b) => new Date(b.date) - new Date(a.date));
  return rows;
}

// Non-Corporate → Corporate copy (Parameters → "Copy from Non-Corporate").
// Re-runnable merge: Corporate gets every Non-Corporate Main GL → Sub GL →
// Main Account → Sub Account it doesn't have yet (matched by name under the
// same parent), plus the List Attachments setup — heads, their Sub/Main
// Account links (pointed at the matching Corporate accounts), staff
// category links, linked custom heads and the payee name lists. Nothing in
// Corporate is renamed, deleted or overwritten, and past vouchers are
// untouched. `code` is globally unique (not per book), so new Corporate rows
// get their own codes continuing each level's sequence (e.g. E-10, E-10.1).
const copyKey = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

async function copyChartToCorporate() {
  const SRC = 'non-corporate';
  const DST = 'corporate';
  const treeInclude = {
    subGLs: {
      orderBy: { id: 'asc' },
      include: { mainAccounts: { orderBy: { id: 'asc' }, include: { subAccounts: { orderBy: { id: 'asc' } } } } },
    },
  };
  const [srcTree, dstTree] = await Promise.all([
    prisma.accMainGL.findMany({ where: { entityType: SRC }, orderBy: { id: 'asc' }, include: treeInclude }),
    prisma.accMainGL.findMany({ where: { entityType: DST }, orderBy: { id: 'asc' }, include: treeInclude }),
  ]);
  if (srcTree.length === 0) throw new Error('Cash GL chart of accounts is empty — nothing to copy.');

  // System heads exist once per book — make sure Corporate has its own.
  await ensureSystemHeads(SRC);
  await ensureSystemHeads(DST);
  const headInclude = { linkedAccounts: true, linkedMainAccounts: true, staffCategoryLinks: true, linkedCustomHeads: true, entries: true };
  const [srcHeads, dstHeadsInit] = await Promise.all([
    prisma.accPayeeHead.findMany({ where: { entityType: SRC }, orderBy: { id: 'asc' }, include: headInclude }),
    prisma.accPayeeHead.findMany({ where: { entityType: DST }, orderBy: { id: 'asc' }, include: headInclude }),
  ]);

  const counts = {
    mainGL: 0, subGL: 0, mainAccount: 0, subAccount: 0,
    heads: 0, headAccounts: 0, headMainAccounts: 0, staffCategories: 0, customHeadLinks: 0, entries: 0,
  };
  const subAccountMap = new Map(); // Non-Corporate Sub Account id → Corporate id
  const mainAccountMap = new Map();

  await prisma.$transaction(async (tx) => {
    // Next free code directly under a parent code (max existing suffix + 1).
    const nextChildCode = async (model, parentCode) => {
      const rows = await tx[model].findMany({ where: { code: { startsWith: `${parentCode}.` } }, select: { code: true } });
      const max = rows.reduce((m, r) => {
        const tail = r.code.slice(parentCode.length + 1);
        return /^\d+$/.test(tail) ? Math.max(m, Number(tail)) : m;
      }, 0);
      return `${parentCode}.${max + 1}`;
    };
    const glCodes = await tx.accMainGL.findMany({ select: { code: true } });
    let glSeq = glCodes.reduce((m, g) => Math.max(m, Number(String(g.code).replace(/^E-/, '')) || 0), 0);

    for (const srcGL of srcTree) {
      let dstGL = dstTree.find((g) => copyKey(g.name) === copyKey(srcGL.name));
      if (!dstGL) {
        glSeq += 1;
        dstGL = { ...(await tx.accMainGL.create({ data: { code: `E-${glSeq}`, name: srcGL.name.trim(), entityType: DST } })), subGLs: [] };
        dstTree.push(dstGL);
        counts.mainGL += 1;
      }
      for (const srcSub of srcGL.subGLs) {
        let dstSub = dstGL.subGLs.find((x) => copyKey(x.name) === copyKey(srcSub.name));
        if (!dstSub) {
          const code = await nextChildCode('accSubGL', dstGL.code);
          dstSub = { ...(await tx.accSubGL.create({ data: { code, name: srcSub.name.trim(), mainGlId: dstGL.id, entityType: DST } })), mainAccounts: [] };
          dstGL.subGLs.push(dstSub);
          counts.subGL += 1;
        }
        for (const srcMA of srcSub.mainAccounts) {
          let dstMA = dstSub.mainAccounts.find((x) => copyKey(x.name) === copyKey(srcMA.name));
          if (!dstMA) {
            const code = await nextChildCode('accMainAccount', dstSub.code);
            dstMA = { ...(await tx.accMainAccount.create({ data: { code, name: srcMA.name.trim(), subGlId: dstSub.id, entityType: DST } })), subAccounts: [] };
            dstSub.mainAccounts.push(dstMA);
            counts.mainAccount += 1;
          }
          mainAccountMap.set(srcMA.id, dstMA.id);
          for (const srcSA of srcMA.subAccounts) {
            let dstSA = dstMA.subAccounts.find((x) => copyKey(x.name) === copyKey(srcSA.name));
            if (!dstSA) {
              const code = await nextChildCode('accSubAccount', dstMA.code);
              dstSA = await tx.accSubAccount.create({ data: { code, name: srcSA.name.trim(), mainAccountId: dstMA.id, entityType: DST } });
              dstMA.subAccounts.push(dstSA);
              counts.subAccount += 1;
            }
            subAccountMap.set(srcSA.id, dstSA.id);
          }
        }
      }
    }

    // ── List Attachments ──
    // System heads pair up by sourceType (one each per book); every other
    // head by sourceType + name (+ inventory subcategory for Inventory heads).
    const systemTypes = new Set(SYSTEM_HEAD_DEFS.map((d) => d.sourceType));
    const dstHeads = [...dstHeadsInit];
    const headMap = new Map();
    for (const h of srcHeads) {
      let d = systemTypes.has(h.sourceType)
        ? dstHeads.find((x) => x.sourceType === h.sourceType)
        : dstHeads.find((x) => x.sourceType === h.sourceType
            && copyKey(x.name) === copyKey(h.name)
            && (x.inventorySubcategoryId || null) === (h.inventorySubcategoryId || null));
      if (!d) {
        d = {
          ...(await tx.accPayeeHead.create({
            data: { name: h.name.trim(), sourceType: h.sourceType, entityType: DST, inventorySubcategoryId: h.inventorySubcategoryId || null },
          })),
          linkedAccounts: [], linkedMainAccounts: [], staffCategoryLinks: [], linkedCustomHeads: [], entries: [],
        };
        dstHeads.push(d);
        counts.heads += 1;
      }
      headMap.set(h.id, d);
    }

    for (const h of srcHeads) {
      const d = headMap.get(h.id);
      for (const l of h.linkedAccounts) {
        const subAccountId = subAccountMap.get(l.subAccountId);
        if (!subAccountId || d.linkedAccounts.some((x) => x.subAccountId === subAccountId)) continue;
        d.linkedAccounts.push(await tx.accPayeeHeadAccount.create({ data: { payeeHeadId: d.id, subAccountId } }));
        counts.headAccounts += 1;
      }
      for (const l of h.linkedMainAccounts) {
        const mainAccountId = mainAccountMap.get(l.mainAccountId);
        if (!mainAccountId || d.linkedMainAccounts.some((x) => x.mainAccountId === mainAccountId)) continue;
        d.linkedMainAccounts.push(await tx.accPayeeHeadMainAccount.create({ data: { payeeHeadId: d.id, mainAccountId } }));
        counts.headMainAccounts += 1;
      }
      for (const l of h.staffCategoryLinks) {
        if (d.staffCategoryLinks.some((x) => x.staffCategoryId === l.staffCategoryId)) continue;
        d.staffCategoryLinks.push(await tx.accPayeeHeadStaffCategory.create({ data: { payeeHeadId: d.id, staffCategoryId: l.staffCategoryId } }));
        counts.staffCategories += 1;
      }
      for (const l of h.linkedCustomHeads) {
        const custom = headMap.get(l.customHeadId);
        if (!custom || d.linkedCustomHeads.some((x) => x.customHeadId === custom.id)) continue;
        d.linkedCustomHeads.push(await tx.accPayeeHeadLinkedCustomHead.create({ data: { headId: d.id, customHeadId: custom.id } }));
        counts.customHeadLinks += 1;
      }
      // Payee name lists (ticked employees / suppliers / custom names), under
      // the matching Corporate Sub Account. An entry whose Sub Account has
      // no Corporate copy is skipped rather than filed under the wrong one.
      for (const e of h.entries) {
        const subAccountId = e.subAccountId ? subAccountMap.get(e.subAccountId) : null;
        if (e.subAccountId && !subAccountId) continue;
        if (d.entries.some((x) => (x.subAccountId || null) === subAccountId && copyKey(x.name) === copyKey(e.name))) continue;
        d.entries.push(await tx.accPayeeEntry.create({ data: { payeeHeadId: d.id, subAccountId, name: e.name } }));
        counts.entries += 1;
      }
    }
  }, { timeout: 120000 });

  return counts;
}

// ── Payee Heads ───────────────────────────────────────────────────────────────

const SYSTEM_HEAD_DEFS = [
  { sourceType: 'employee',        name: 'Employees' },
  { sourceType: 'employee-manual', name: 'Employees (Manual Amount)' },
  { sourceType: 'vendor',          name: 'Vendors / Suppliers' },
  { sourceType: 'doctor',          name: 'Doctors / Consultants' },
  // Names only (owner, 2026-12-30) — like Employees (Manual Amount): a click
  // fills the payee name and the Amount is typed; no visits popup, nothing
  // marked paid.
  { sourceType: 'doctor-manual',   name: 'Doctors / Consultants (Manual Amount)' },
  // No payee list of its own — just a single Link-to-Account target. When an
  // Advance/Loan is created (Employee Management), the backend looks up
  // whichever Sub Account is linked to this head (see
  // getAdvanceLoanVoucherAccountChain) and posts the auto Voucher Expense
  // against it. Left unlinked = no auto-voucher, just a warning back to HR.
  { sourceType: 'advance-loan',    name: 'Employee Advance/Loan' },
  // Same Link-to-Account-only pattern as advance-loan above. When a Slip
  // Refund or an Admission's Refund amount is processed (Clinic), the
  // backend posts an auto Voucher Expense against whichever Sub Account is
  // linked here — see getRefundVoucherAccountChain — in the SAME book
  // (Corporate/Panel vs Non-Corporate) as the original slip/admission, so
  // this head exists once per entityType, each linked separately.
  { sourceType: 'slip-admission-refund', name: 'Slip/Admission Refund' },
  // Same Link-to-Account-only pattern. When an Admission Discount is saved
  // (Clinic → Discount & Refund Against Admission), the backend posts an auto
  // Voucher Expense against whichever Sub Account is linked here — so the
  // discount appears in the accounts books even though no cash is going out.
  { sourceType: 'admission-discount', name: 'Admission Discount' },
];

async function ensureSystemHeads(entityType) {
  for (const def of SYSTEM_HEAD_DEFS) {
    const exists = await prisma.accPayeeHead.findFirst({ where: { sourceType: def.sourceType, entityType } });
    if (!exists) await prisma.accPayeeHead.create({ data: { name: def.name, sourceType: def.sourceType, entityType } });
  }
}

const LINKED_ACCOUNTS_INCLUDE = {
  linkedAccounts: {
    orderBy: { id: 'asc' },
    include: {
      subAccount: {
        select: {
          id: true, code: true, name: true,
          mainAccount: {
            select: {
              id: true, code: true, name: true,
              subGL: {
                select: {
                  id: true, code: true, name: true,
                  mainGL: { select: { id: true, code: true, name: true } },
                },
              },
            },
          },
        },
      },
    },
  },
  inventorySubcategory: { select: { id: true, code: true, name: true, category: { select: { id: true, name: true } } } },
  linkedMainAccounts: {
    orderBy: { id: 'asc' },
    include: { mainAccount: { select: { id: true, code: true, name: true } } },
  },
  staffCategoryLinks: {
    orderBy: { id: 'asc' },
    include: { staffCategory: { select: { id: true, name: true } } },
  },
  // sourceType='inventory' only — Custom (manual) Heads merged into this
  // head's own Payee list (see linkCustomHeadToInventoryHead).
  linkedCustomHeads: {
    orderBy: { id: 'asc' },
    include: { customHead: { select: { id: true, name: true } } },
  },
};

async function getPayeeHeads(entityType) {
  await ensureSystemHeads(entityType);
  return prisma.accPayeeHead.findMany({
    where: { entityType },
    orderBy: { id: 'asc' },
    include: LINKED_ACCOUNTS_INCLUDE,
  });
}

async function createPayeeHead({ name, sourceType = 'manual', entityType, inventorySubcategoryId, mainAccountId }) {
  const data = { name: name.trim(), sourceType, entityType };
  if (inventorySubcategoryId) data.inventorySubcategoryId = Number(inventorySubcategoryId);
  if (mainAccountId)          data.mainAccountId          = Number(mainAccountId);
  return prisma.accPayeeHead.create({ data, include: LINKED_ACCOUNTS_INCLUDE });
}

async function getInventoryHeadForMainAccount(mainAccountId) {
  const link = await prisma.accPayeeHeadMainAccount.findFirst({
    where: { mainAccountId: Number(mainAccountId) },
    include: { payeeHead: { select: { id: true, name: true, inventorySubcategoryId: true, sourceType: true } } },
  });
  if (!link?.payeeHead || link.payeeHead.sourceType !== 'inventory') return null;
  return link.payeeHead;
}

// ── Surgery/Anesthesia payee head (sourceType='surgery') ───────────────────
// Same shape as the Inventory head above, but the "catalog" is Clinic staff
// categories (Surgeon, Anaesthetic, …) instead of an inventory subcategory —
// reuses the exact same AccPayeeHeadMainAccount link, so no new link route
// was needed for it.

async function getSurgeryHeadForMainAccount(mainAccountId) {
  const link = await prisma.accPayeeHeadMainAccount.findFirst({
    where: { mainAccountId: Number(mainAccountId) },
    include: {
      payeeHead: {
        select: {
          id: true, name: true, sourceType: true,
          staffCategoryLinks: { include: { staffCategory: { select: { id: true, name: true } } } },
        },
      },
    },
  });
  if (!link?.payeeHead || link.payeeHead.sourceType !== 'surgery') return null;
  return link.payeeHead;
}

async function addPayeeHeadStaffCategory(headId, staffCategoryId) {
  return prisma.accPayeeHeadStaffCategory.create({
    data: { payeeHeadId: Number(headId), staffCategoryId: Number(staffCategoryId) },
    include: { staffCategory: { select: { id: true, name: true } } },
  });
}

async function removePayeeHeadStaffCategory(headId, staffCategoryId) {
  return prisma.accPayeeHeadStaffCategory.deleteMany({
    where: { payeeHeadId: Number(headId), staffCategoryId: Number(staffCategoryId) },
  });
}

// Payee list for a surgery/anesthesia head — doctors whose staff category is
// one of the ones linked to this head, tagged with that category's name so
// the picker can show e.g. "Dr X (Surgeon)". Pass staffCategoryId to narrow
// it down to just that one role (e.g. the user picked "Surgery" vs
// "Anesthesia" for this particular payment) — must still be one of the
// categories actually linked to this head.
async function getSurgeryPayeesForHead(headId, staffCategoryId) {
  const head = await prisma.accPayeeHead.findUnique({ where: { id: Number(headId) }, select: { sourceType: true } });

  // IPD Consultant Fee doesn't gate its payee list by Staff Category — a
  // doctor's actual pending amount comes entirely from whichever
  // ClinicDoctorSubDept links they have (see getPendingConsultantFees, which
  // has no category filter either), and plenty of doctors who bill through
  // Final Bill sub-departments (X-Ray/Lab providers etc.) have no Staff
  // Category set at all — filtering here would silently hide them even
  // though they have real pending fees. Show every active doctor instead;
  // one with nothing pending just shows an empty list on click, same as today.
  if (head?.sourceType === 'ipd-consultant') {
    const rows = await prisma.clinicDoctor.findMany({
      where: { status: 'active' },
      select: { id: true, name: true, code: true, staffCategory: { select: { name: true } } },
      orderBy: { name: 'asc' },
    });
    return rows.map((d) => ({ id: d.id, name: d.name, code: d.code, categoryName: d.staffCategory?.name || null }));
  }

  const links = await prisma.accPayeeHeadStaffCategory.findMany({
    where: { payeeHeadId: Number(headId) },
    select: { staffCategoryId: true },
  });
  let categoryIds = links.map((l) => l.staffCategoryId);
  if (staffCategoryId && categoryIds.includes(Number(staffCategoryId))) {
    categoryIds = [Number(staffCategoryId)];
  }
  if (categoryIds.length === 0) return [];
  const rows = await prisma.clinicDoctor.findMany({
    where: { status: 'active', staffCategoryId: { in: categoryIds } },
    select: { id: true, name: true, code: true, staffCategory: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  return rows.map((d) => ({ id: d.id, name: d.name, code: d.code, categoryName: d.staffCategory?.name || null }));
}

// ── IPD Consultant Fee payee head (sourceType='ipd-consultant') ────────────
// Same Main-Account link + staff-category filter as Surgery/Anesthesia above
// (reuses getSurgeryPayeesForHead as-is — it only cares about linked staff
// categories, not sourceType). What's different is where the Amount comes
// from: not typed by hand, but summed from that consultant's own unpaid
// Const Fee doctorFee rows already sitting in admissions' Final Bills.
async function getIpdConsultantHeadForMainAccount(mainAccountId) {
  const link = await prisma.accPayeeHeadMainAccount.findFirst({
    where: { mainAccountId: Number(mainAccountId) },
    include: {
      payeeHead: {
        select: {
          id: true, name: true, sourceType: true,
          staffCategoryLinks: { include: { staffCategory: { select: { id: true, name: true } } } },
        },
      },
    },
  });
  if (!link?.payeeHead || link.payeeHead.sourceType !== 'ipd-consultant') return null;
  return link.payeeHead;
}

// Whichever Sub Account is linked to the 'advance-loan' system head for this
// entityType (set up once via List Attachments → "Employee Advance/Loan" →
// Link to Account) — the posting target for auto-vouchers created from
// Employee Management when an Advance/Loan is saved. Returns null if the
// head hasn't been linked to an account yet (caller should skip the
// auto-voucher and surface that to the user rather than guessing an account).
async function getAdvanceLoanVoucherAccountChain(entityType) {
  const head = await prisma.accPayeeHead.findFirst({ where: { sourceType: 'advance-loan', entityType } });
  if (!head) return null;
  const link = await prisma.accPayeeHeadAccount.findFirst({
    where: { payeeHeadId: head.id },
    include: {
      subAccount: {
        include: { mainAccount: { include: { subGL: { include: { mainGL: true } } } } },
      },
    },
  });
  if (!link?.subAccount) return null;
  const sa = link.subAccount;
  return {
    subAccountId: sa.id,
    accountCode:  sa.code,
    accountName:  sa.name,
    mainAccountId: sa.mainAccount.id,
    subGlId:      sa.mainAccount.subGL.id,
    mainGlId:     sa.mainAccount.subGL.mainGL.id,
    subGlName:    sa.mainAccount.subGL.name,
    mainGlName:   sa.mainAccount.subGL.mainGL.name,
  };
}

// Same lookup as getAdvanceLoanVoucherAccountChain above, for the
// 'slip-admission-refund' system head instead — see clinic/refundVoucher.service.js.
async function getRefundVoucherAccountChain(entityType) {
  const head = await prisma.accPayeeHead.findFirst({ where: { sourceType: 'slip-admission-refund', entityType } });
  if (!head) return null;
  const link = await prisma.accPayeeHeadAccount.findFirst({
    where: { payeeHeadId: head.id },
    include: {
      subAccount: {
        include: { mainAccount: { include: { subGL: { include: { mainGL: true } } } } },
      },
    },
  });
  if (!link?.subAccount) return null;
  const sa = link.subAccount;
  return {
    subAccountId: sa.id,
    accountCode:  sa.code,
    accountName:  sa.name,
    mainAccountId: sa.mainAccount.id,
    subGlId:      sa.mainAccount.subGL.id,
    mainGlId:     sa.mainAccount.subGL.mainGL.id,
    subGlName:    sa.mainAccount.subGL.name,
    mainGlName:   sa.mainAccount.subGL.mainGL.name,
  };
}

async function getDiscountVoucherAccountChain(entityType) {
  const head = await prisma.accPayeeHead.findFirst({ where: { sourceType: 'admission-discount', entityType } });
  if (!head) return null;
  const link = await prisma.accPayeeHeadAccount.findFirst({
    where: { payeeHeadId: head.id },
    include: {
      subAccount: {
        include: { mainAccount: { include: { subGL: { include: { mainGL: true } } } } },
      },
    },
  });
  if (!link?.subAccount) return null;
  const sa = link.subAccount;
  return {
    subAccountId: sa.id,
    accountCode:  sa.code,
    accountName:  sa.name,
    mainAccountId: sa.mainAccount.id,
    subGlId:      sa.mainAccount.subGL.id,
    mainGlId:     sa.mainAccount.subGL.mainGL.id,
    subGlName:    sa.mainAccount.subGL.name,
    mainGlName:   sa.mainAccount.subGL.mainGL.name,
  };
}

// Unpaid doctor fees for one doctor, optionally narrowed to a date range —
// for Voucher Expense's IPD Consultant Fee picker. Only Discharge & Refund
// rows count (server PC change, 2026-10-26): the OPD slips' own doctor
// fees (ClinicOpdVisitDoctor, "opdv-<id>") no longer show here.
//   "dbi-<id>"  — ClinicDischargeBillItem rows (Const Fee, or any row added
//                 manually via the Doctor+Sub-Department picker — not
//                 Const-Fee-only, billHead.refDepartmentId also covers
//                 Laboratory/Ultrasound/X-Ray, see that model's subDeptId
//                 comment). doctorFee is already split and stored.
// entityType, when passed, narrows it by patientCategory the same
// way GRN/Doctor payments and the Surgery/Anesthesia admission picker already
// split Cash vs Panel elsewhere in Accounts ('corporate' book = Panel
// admissions only, 'non-corporate' book = everything except Panel).
// What a Final Bill row owes its consultant: the split doctorFee when the row
// has one, else the row's own amount — only rows with a doctor + sub-department
// split carry doctorFee (97% of them don't, server 2026-11-30). The picker,
// the voucher's paid record and the Payable report all use this, so they agree
// (the paid record used doctorFee alone and saved 0 for the rest).
const ipdConsultantFeeOf = (r) => (r.doctorFee !== null && r.doctorFee !== undefined
  ? Number(r.doctorFee) || 0
  : Number(r.amount) || 0);

// Admission # range for the IPD Consultant Fee popup (owner, 2026-12-17:
// "admission from / admission to" instead of dates). Numbers are compared as
// numbers (text would put "9" after "28910"); both ends included; either end
// may be blank. Returns null when neither is given.
function admissionRangeOf(admFrom, admTo) {
  const clean = (v) => String(v ?? '').trim();
  const from = clean(admFrom), to = clean(admTo);
  if (!from && !to) return null;
  for (const v of [from, to]) {
    if (v && !/^\d+$/.test(v)) throw Object.assign(new Error('Enter numbers only in Admission #'), { status: 400 });
  }
  const lo = from ? Number(from) : null, hi = to ? Number(to) : null;
  if (lo != null && hi != null && lo > hi) throw Object.assign(new Error('Admission From must be lower than Admission To'), { status: 400 });
  return { lo, hi };
}
const inAdmissionRange = (admissionNo, range) => {
  if (!range) return true;
  const s = String(admissionNo ?? '').trim();
  if (!/^\d+$/.test(s)) return false;
  const n = Number(s);
  return (range.lo == null || n >= range.lo) && (range.hi == null || n <= range.hi);
};

async function getPendingConsultantFees(doctorId, fromDate, toDate, entityType, { admFrom, admTo } = {}) {
  const admRange = admissionRangeOf(admFrom, admTo);
  const docId = Number(doctorId);
  const dateRange = {};
  if (fromDate) dateRange.gte = new Date(`${fromDate}T00:00:00`);
  if (toDate) dateRange.lte = new Date(`${toDate}T23:59:59`);
  const patientCategoryWhere = entityType === 'corporate' ? { equals: 'panel' }
    : entityType === 'non-corporate' ? { not: 'panel' }
    : undefined;

  // ── Source 1: Discharge Bill rows ──────────────────────────────────────
  const draftRes = await getPendingDraftReservations();
  const dbiWhere = { doctorId: docId, isPaid: false, ...(draftRes.dbiIds.length ? { id: { notIn: draftRes.dbiIds } } : {}) };
  if (fromDate || toDate) dbiWhere.createdAt = dateRange;
  if (patientCategoryWhere) dbiWhere.admission = { patientCategory: patientCategoryWhere };
  const dbiRows = (await prisma.clinicDischargeBillItem.findMany({
    where: dbiWhere,
    orderBy: { createdAt: 'desc' },
    include: {
      admission: {
        select: {
          id: true, admissionNo: true, patientTitle: true, patientName: true,
          dischargeCertificate: { select: { dischargeDate: true } },
        },
      },
    },
  })).filter((r) => inAdmissionRange(r.admission?.admissionNo, admRange));

  // subDeptId has no declared Prisma relation on this model (loose FK,
  // matches an existing ClinicSubDepartment.id) — resolved with a small
  // follow-up lookup instead of an include.
  const dbiSubDeptIds = [...new Set(dbiRows.map((r) => r.subDeptId).filter(Boolean))];
  const dbiSubDepts = dbiSubDeptIds.length
    ? await prisma.clinicSubDepartment.findMany({ where: { id: { in: dbiSubDeptIds } }, select: { id: true, name: true } })
    : [];
  const dbiSubDeptNameById = new Map(dbiSubDepts.map((s) => [s.id, s.name]));

  const dbiResults = dbiRows.map((r) => ({
    id: `dbi-${r.id}`,
    admissionId: r.admission?.id,
    admissionNo: r.admission?.admissionNo || '',
    patientName: r.admission ? fullPatientName(r.admission.patientTitle, r.admission.patientName) : '',
    date: r.createdAt,
    // Only set once the Discharge Certificate is actually issued — a row can
    // be pending before that happens, so this legitimately shows blank for
    // still-admitted patients rather than a guessed/wrong date.
    dischargeDate: r.admission?.dischargeCertificate?.dischargeDate || null,
    subDeptName: r.subDeptId ? (dbiSubDeptNameById.get(r.subDeptId) || null) : null,
    rate: Number(r.rate) || 0,
    amount: ipdConsultantFeeOf(r),
  }));

  // Oldest file first, today's at the bottom (owner, 2026-10-26).
  return dbiResults.sort((a, b) => new Date(a.date) - new Date(b.date));
}

async function getInventorySubcategories() {
  return prisma.inventorySubcategory.findMany({
    where: { status: 'active' },
    select: { id: true, code: true, name: true, category: { select: { id: true, name: true } } },
    orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
  });
}

async function getInventoryItemsBySubcategory(subcategoryId) {
  return prisma.inventoryItem.findMany({
    where: { subcategoryId: Number(subcategoryId), status: 'active' },
    select: { id: true, code: true, name: true },
    orderBy: { name: 'asc' },
  });
}

// Inventory Head's picker list = its own inventory items PLUS the manually-
// typed entries of every Custom Head linked to it (see
// AccPayeeHeadLinkedCustomHead) — merged into one list. `optionValue` is a
// prefixed string (not the raw numeric id) since InventoryItem ids and
// AccPayeeEntry ids are separate id spaces that can collide; the frontend
// matches on this instead of id, and `kind` tells it whether picking that
// row should fill Account Name/Code (an item) or Payee Name (a person).
async function getInventoryItemsForHead(headId) {
  const head = await prisma.accPayeeHead.findUnique({
    where: { id: Number(headId) },
    include: { linkedCustomHeads: { select: { customHeadId: true } } },
  });
  if (!head) throw Object.assign(new Error('Head not found'), { status: 404 });

  const [items, entries] = await Promise.all([
    head.inventorySubcategoryId ? getInventoryItemsBySubcategory(head.inventorySubcategoryId) : [],
    head.linkedCustomHeads.length
      ? prisma.accPayeeEntry.findMany({
          where: { payeeHeadId: { in: head.linkedCustomHeads.map((l) => l.customHeadId) } },
          orderBy: { name: 'asc' },
        })
      : [],
  ]);

  return [
    ...items.map((i) => ({ optionValue: `item-${i.id}`, id: i.id, code: i.code, name: i.name, kind: 'item' })),
    ...entries.map((e) => ({ optionValue: `payee-${e.id}`, id: e.id, code: '', name: e.name, kind: 'payee' })),
  ];
}

async function linkCustomHeadToInventoryHead(headId, customHeadId) {
  const [head, customHead] = await Promise.all([
    prisma.accPayeeHead.findUnique({ where: { id: Number(headId) } }),
    prisma.accPayeeHead.findUnique({ where: { id: Number(customHeadId) } }),
  ]);
  if (!head || head.sourceType !== 'inventory') throw Object.assign(new Error('Target head must be an Inventory Head'), { status: 400 });
  if (!customHead || customHead.sourceType !== 'manual') throw Object.assign(new Error('Linked head must be a Custom Head'), { status: 400 });

  return prisma.accPayeeHeadLinkedCustomHead.create({
    data: { headId: Number(headId), customHeadId: Number(customHeadId) },
  });
}

async function unlinkCustomHeadFromInventoryHead(headId, customHeadId) {
  return prisma.accPayeeHeadLinkedCustomHead.deleteMany({
    where: { headId: Number(headId), customHeadId: Number(customHeadId) },
  });
}

async function updatePayeeHead(id, body) {
  const data = {};
  if (body.name !== undefined) data.name = body.name.trim();
  return prisma.accPayeeHead.update({
    where: { id: Number(id) },
    data,
    include: LINKED_ACCOUNTS_INCLUDE,
  });
}

async function addInventoryHeadMainAccount(headId, mainAccountId) {
  return prisma.accPayeeHeadMainAccount.create({
    data: { payeeHeadId: Number(headId), mainAccountId: Number(mainAccountId) },
    include: { mainAccount: { select: { id: true, code: true, name: true } } },
  });
}

async function removeInventoryHeadMainAccount(headId, mainAccountId) {
  return prisma.accPayeeHeadMainAccount.deleteMany({
    where: { payeeHeadId: Number(headId), mainAccountId: Number(mainAccountId) },
  });
}

async function deletePayeeHead(id) {
  return prisma.accPayeeHead.delete({ where: { id: Number(id) } });
}

async function addHeadAccount(headId, subAccountId) {
  return prisma.accPayeeHeadAccount.create({
    data: { payeeHeadId: Number(headId), subAccountId: Number(subAccountId) },
    include: {
      subAccount: { select: { id: true, code: true, name: true } },
    },
  });
}

async function removeHeadAccount(headId, subAccountId) {
  return prisma.accPayeeHeadAccount.deleteMany({
    where: { payeeHeadId: Number(headId), subAccountId: Number(subAccountId) },
  });
}

// Mirrors the frontend's prevMonthInfo() (VoucherExpenseForm.jsx) — the
// Salary modal always pays out *last* calendar month's payslip, so "already
// paid" has to be checked against that same month/year.
function getPrevMonthYear() {
  const now = new Date();
  const m = now.getMonth(); // 0-11
  const month = String(m === 0 ? 12 : m).padStart(2, '0');
  const year = String(m === 0 ? now.getFullYear() - 1 : now.getFullYear());
  return { month, year };
}

// ─── Global salary-month lock (per user's design, 2026-10-06) ────────────────
// Voucher Expense's Employee payee list used to always check only "last
// calendar month" (getPrevMonthYear) — an employee never paid for August
// would quietly stop being flagged the moment September arrived, since the
// check moved on with the calendar regardless of the actual backlog. The
// lock makes the whole payroll cycle global: nobody's next month becomes
// payable until EVERY active employee is settled for the oldest unpaid one.
// A superadmin can flip isOverrideActive to temporarily bypass this and
// fall back to the old last-calendar-month-only behavior.
async function getSalaryLockSetting() {
  let row = await prisma.accSalaryLockSetting.findUnique({ where: { id: 1 } });
  if (!row) row = await prisma.accSalaryLockSetting.create({ data: { id: 1, isOverrideActive: false } });
  return row;
}

async function setSalaryLockOverride(active, userId, userName) {
  return prisma.accSalaryLockSetting.upsert({
    where: { id: 1 },
    update: { isOverrideActive: Boolean(active), updatedByUserId: userId || null, updatedByName: userName || null, updatedAt: new Date() },
    create: { id: 1, isOverrideActive: Boolean(active), updatedByUserId: userId || null, updatedByName: userName || null },
  });
}

// Walks backward month-by-month from today's last calendar month and
// returns the OLDEST month where at least one active employee still has no
// EmployeeSalaryPayment row. null means everyone's fully caught up through
// last calendar month. Bounded to a short lookback (3 months) on purpose —
// EmployeeSalaryPayment only exists for salaries actually paid through this
// Voucher Expense flow, so scanning back further would treat every month
// before this feature was adopted (or before an employee joined) as a fake
// "unpaid" gap and lock the whole system on day one. The real use case this
// guards against is a recent 1-2 month miss, not historical reconstruction.
// The lock never looks before this month (owner, 2026-12-30): salaries
// before November 2026 were not paid through Voucher Expense, so September /
// October would otherwise count as unpaid for everyone.
const SALARY_LOCK_START = { month: '11', year: '2026' };
const salaryLockStartKey = () => `${SALARY_LOCK_START.year}-${SALARY_LOCK_START.month}`;

async function getGlobalOldestUnpaidSalaryMonth(lookbackMonths = 3) {
  // Contractors are paid outside Voucher Expense (115) — never counted.
  const employees = await prisma.employee.findMany({ where: { status: 'Active', isContractor: false }, select: { empCode: true } });
  if (!employees.length) return null;
  const empCodes = employees.map((e) => e.empCode);

  const { month: lastMonth, year: lastYear } = getPrevMonthYear();
  const cursor = new Date(Number(lastYear), Number(lastMonth) - 1, 1);

  let oldestGap = null;
  for (let i = 0; i < lookbackMonths; i++) {
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    if (`${cursor.getFullYear()}-${m}` < salaryLockStartKey()) break;
    const y = String(cursor.getFullYear());
    const paidRows = await prisma.employeeSalaryPayment.findMany({
      where: { salaryMonth: m, salaryYear: y, empCode: { in: empCodes } },
      select: { empCode: true },
    });
    const paidSet = new Set(paidRows.map((r) => r.empCode));
    if (empCodes.some((c) => !paidSet.has(c))) oldestGap = { month: m, year: y };
    cursor.setMonth(cursor.getMonth() - 1);
  }
  return oldestGap;
}

// The single month Voucher Expense's Employee picker currently checks
// against — normally last calendar month, but pinned to the oldest unpaid
// month while the lock is active (and no override), so the picker can't
// move past a backlog. Includes the raw setting/backlog info too, for the
// superadmin status panel.
async function getSalaryCeilingMonth() {
  const [setting, last] = await Promise.all([getSalaryLockSetting(), Promise.resolve(getPrevMonthYear())]);
  const monthName = (m, y) => new Date(Number(y), Number(m) - 1, 1).toLocaleString('default', { month: 'long' });
  // Shown on the List Attachments panel: "checking from November 2026".
  const lockStart = `${monthName(SALARY_LOCK_START.month, SALARY_LOCK_START.year)} ${SALARY_LOCK_START.year}`;

  if (setting.isOverrideActive) {
    return { month: last.month, year: last.year, monthName: monthName(last.month, last.year), locked: false, overrideActive: true, oldestUnpaid: null, lockStart };
  }

  const oldest = await getGlobalOldestUnpaidSalaryMonth();
  if (!oldest) {
    return { month: last.month, year: last.year, monthName: monthName(last.month, last.year), locked: false, overrideActive: false, oldestUnpaid: null, lockStart };
  }
  const oldestDate = new Date(Number(oldest.year), Number(oldest.month) - 1, 1);
  const lastDate = new Date(Number(last.year), Number(last.month) - 1, 1);
  if (oldestDate.getTime() < lastDate.getTime()) {
    return { month: oldest.month, year: oldest.year, monthName: monthName(oldest.month, oldest.year), locked: true, overrideActive: false, oldestUnpaid: oldest, lockStart };
  }
  return { month: last.month, year: last.year, monthName: monthName(last.month, last.year), locked: false, overrideActive: false, oldestUnpaid: null, lockStart };
}

// Missing Salary Report — same "paid via a real voucher?" check Voucher
// Expense's own Employee payee list already uses (see sourceType==='employee'
// below), just for an arbitrary month/year instead of always last month.
async function getEmployeesDueForSalary(month, year) {
  const [employees, paidRows] = await Promise.all([
    prisma.employee.findMany({
      // Contractors are paid outside Voucher Expense (115).
      where: { status: 'Active', isContractor: false },
      orderBy: { firstName: 'asc' },
    }),
    prisma.employeeSalaryPayment.findMany({
      where: { salaryMonth: String(month), salaryYear: String(year) },
      select: { empCode: true },
    }),
  ]);
  const paidCodes = new Set(paidRows.map((r) => r.empCode));
  return employees.filter((e) => !paidCodes.has(e.empCode));
}

// Payee entries for HR-sourced heads are stored as plain name strings (see
// bulkSavePayeeEntries), but employee names in HR can carry stray spaces or
// an empty/null last name. A raw `===` / `includes` match then silently drops
// those employees from the Voucher Expense payee list no matter how often
// they're re-ticked. Compare on a normalized key instead: whitespace
// collapsed, trimmed, case-insensitive, and a dangling "null"/"undefined"
// last-name (left behind by older saves) ignored.
function cleanPayeeName(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}
function payeeNameKey(s) {
  return cleanPayeeName(s).replace(/\s+(null|undefined)$/i, '').toLowerCase();
}
function employeeDisplayName(e) {
  return cleanPayeeName(`${e.firstName ?? ''} ${e.lastName ?? ''}`);
}

async function getPayeeEntriesBySubAccount(subAccountId, entityType) {
  const link = await prisma.accPayeeHeadAccount.findFirst({
    where: { subAccountId: Number(subAccountId), payeeHead: { entityType } },
    include: { payeeHead: { include: { inventorySubcategory: { select: { id: true, name: true } } } } },
  });
  const head = link?.payeeHead;
  if (!head) return { type: null, headName: null, headId: null, entries: [], checkedNames: [] };

  if (head.sourceType === 'employee') {
    const checkedEntries = await prisma.accPayeeEntry.findMany({
      where: { payeeHeadId: head.id, subAccountId: Number(subAccountId) },
      select: { name: true },
    });
    const checkedNames = checkedEntries.map((e) => e.name);
    const checkedKeys = new Set(checkedNames.map(payeeNameKey));
    const rows = await prisma.employee.findMany({
      // Contractors' salary is not paid through Voucher Expense (115) — they
      // stay on the employee-manual head below for one-off payments.
      where: { status: 'Active', isContractor: false },
      select: { id: true, firstName: true, lastName: true, empCode: true },
      orderBy: { firstName: 'asc' },
    });
    const allEmps = rows.map((e) => ({ id: e.id, name: employeeDisplayName(e), code: e.empCode }));
    // Once an employee's salary voucher for the current ceiling month has
    // been paid, drop them from the pay-list — they only reappear once a new
    // (unpaid) month rolls around, same idea as the isPaid gates below for
    // vendor/doctor. The ceiling is normally last calendar month, but pinned
    // to the oldest unpaid month while the global salary lock is active (see
    // getSalaryCeilingMonth) — same month this head's Salary modal pays out.
    const ceiling = await getSalaryCeilingMonth();
    const paidRows = await prisma.employeeSalaryPayment.findMany({
      where: { salaryMonth: ceiling.month, salaryYear: ceiling.year },
      select: { empCode: true },
    });
    const paidCodes = new Set(paidRows.map((r) => r.empCode));
    const draftRes = await getPendingDraftReservations();
    for (const k of draftRes.salaryKeys) {
      const [code, m, y] = k.split('|');
      if (m === ceiling.month && y === ceiling.year) paidCodes.add(code);
    }
    const dueEmps = allEmps.filter((e) => !paidCodes.has(e.code));
    const filteredEntries = checkedNames.length > 0
      ? dueEmps.filter((e) => checkedKeys.has(payeeNameKey(e.name)))
      : dueEmps;
    return { type: 'employee', headName: head.name, headId: head.id, entries: filteredEntries, allEntries: dueEmps, checkedNames, salaryCeiling: ceiling };
  }

  // Same employee source as above, but deliberately NOT gated by salary-paid
  // status — this head is for one-off manual payments to an employee (e.g.
  // reimbursement, bonus) where the amount isn't derived from a payslip, so
  // clicking a payee in Voucher Expense just fills the name and leaves Amount
  // for manual entry (no Salary Verification popup — see linkedHeadType
  // handling in VoucherExpenseForm.jsx, which only auto-opens that popup for
  // sourceType==='employee').
  if (head.sourceType === 'employee-manual') {
    const checkedEntries = await prisma.accPayeeEntry.findMany({
      where: { payeeHeadId: head.id, subAccountId: Number(subAccountId) },
      select: { name: true },
    });
    const checkedNames = checkedEntries.map((e) => e.name);
    const checkedKeys = new Set(checkedNames.map(payeeNameKey));
    const rows = await prisma.employee.findMany({
      where: { status: 'Active' },
      select: { id: true, firstName: true, lastName: true, empCode: true },
      orderBy: { firstName: 'asc' },
    });
    const allEmps = rows.map((e) => ({ id: e.id, name: employeeDisplayName(e), code: e.empCode }));
    const filteredEntries = checkedNames.length > 0
      ? allEmps.filter((e) => checkedKeys.has(payeeNameKey(e.name)))
      : allEmps;
    return { type: 'employee-manual', headName: head.name, headId: head.id, entries: filteredEntries, allEntries: allEmps, checkedNames };
  }

  if (head.sourceType === 'vendor') {
    const checkedEntries = await prisma.accPayeeEntry.findMany({
      where: { payeeHeadId: head.id, subAccountId: Number(subAccountId) },
      select: { name: true },
    });
    const checkedNames = checkedEntries.map((e) => e.name);
    const allSuppliers = await prisma.inventorySupplier.findMany({
      where: { status: 'active' },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
    // Every active supplier is offered, not only those with an unpaid GRN
    // (owner, 2026-10-22 — same as the server fix): a supplier whose GRNs
    // are all paid still needs old/manual payments, and one with only
    // Maintenance due has no GRN at all. The GRN / Maintenance popup still
    // shows only what's unpaid for this book (Cash / Panel).
    const checkedKeys = new Set(checkedNames.map(payeeNameKey));
    const filteredEntries = checkedNames.length > 0
      ? allSuppliers.filter((s) => checkedKeys.has(payeeNameKey(s.name)))
      : allSuppliers;
    return { type: 'vendor', headName: head.name, headId: head.id, entries: filteredEntries, allSuppliers, checkedNames };
  }

  if (head.sourceType === 'doctor') {
    const checkedEntries = await prisma.accPayeeEntry.findMany({
      where: { payeeHeadId: head.id, subAccountId: Number(subAccountId) },
      select: { name: true },
    });
    const checkedNames = checkedEntries.map((e) => e.name);
    const rows = await prisma.clinicDoctor.findMany({
      where: { status: 'active' },
      select: { id: true, name: true, code: true, adminExpensePayee: true },
      orderBy: { name: 'asc' },
    });
    // adminExpense: the "ADMINSTRATIVE EXP" payee — its popup lists the
    // slips' admin charges instead of visits (109).
    const allDoctors = rows.map((d) => ({ id: d.id, name: d.name, code: d.code, ...(d.adminExpensePayee ? { adminExpense: true } : {}) }));
    // Every active doctor is offered, like vendors above (owner, 2026-12-02).
    // The old list kept only doctors with an unpaid PatientVisit, but the
    // popup (getConsultantVisits) also pays today's OPD (ClinicOpdVisitDoctor)
    // and Antenatal, so doctors due only there went missing from the list.
    // The popup still shows only what's unpaid (and not held in a Draft), and
    // a doctor line can't be saved without visits picked from it
    // (VoucherExpenseForm), so a doctor with nothing due can't be paid.
    // Ticked names: normalized keys (see payeeNameKey) — they can differ from
    // the doctor master only by spacing/case.
    const checkedKeys = new Set(checkedNames.map(payeeNameKey));
    const filteredEntries = checkedNames.length > 0
      ? allDoctors.filter((d) => checkedKeys.has(payeeNameKey(d.name)))
      : allDoctors;
    return { type: 'doctor', headName: head.name, headId: head.id, entries: filteredEntries, allEntries: allDoctors, checkedNames };
  }

  // Same doctor source as above, but names only (owner, 2026-12-30): for
  // payments that aren't against visits (old dues, bonus…). Voucher Expense
  // opens no popup for this type, so the Amount is typed and no visit / slip
  // is marked paid. The "ADMINSTRATIVE EXP" payee is left out — its admin
  // charges are paid only through its own popup (109).
  if (head.sourceType === 'doctor-manual') {
    const checkedEntries = await prisma.accPayeeEntry.findMany({
      where: { payeeHeadId: head.id, subAccountId: Number(subAccountId) },
      select: { name: true },
    });
    const checkedNames = checkedEntries.map((e) => e.name);
    const rows = await prisma.clinicDoctor.findMany({
      where: { status: 'active', adminExpensePayee: false },
      select: { id: true, name: true, code: true },
      orderBy: { name: 'asc' },
    });
    const allDoctors = rows.map((d) => ({ id: d.id, name: cleanPayeeName(d.name), code: d.code }));
    const checkedKeys = new Set(checkedNames.map(payeeNameKey));
    const filteredEntries = checkedNames.length > 0
      ? allDoctors.filter((d) => checkedKeys.has(payeeNameKey(d.name)))
      : allDoctors;
    return { type: 'doctor-manual', headName: head.name, headId: head.id, entries: filteredEntries, allEntries: allDoctors, checkedNames };
  }

  if (head.sourceType === 'inventory') {
    if (!head.inventorySubcategoryId) return { type: 'inventory', headName: head.name, headId: head.id, entries: [], checkedNames: [] };
    const rows = await prisma.inventoryItem.findMany({
      where: { subcategoryId: head.inventorySubcategoryId, status: 'active' },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    });
    return { type: 'inventory', headName: head.name, headId: head.id, entries: rows.map((i) => ({ id: i.id, name: i.name, code: i.code })), checkedNames: [] };
  }

  const rows = await prisma.accPayeeEntry.findMany({ where: { payeeHeadId: head.id }, orderBy: { name: 'asc' } });
  return { type: 'manual', headName: head.name, entries: rows.map((e) => ({ id: e.id, name: e.name, code: null })) };
}

// ── Payee Entries ─────────────────────────────────────────────────────────────

async function getPayeeEntries(headId, subAccountId) {
  const where = { payeeHeadId: Number(headId) };
  if (subAccountId) where.subAccountId = Number(subAccountId);
  return prisma.accPayeeEntry.findMany({ where, orderBy: { id: 'asc' } });
}

async function createPayeeEntry({ payeeHeadId, name }) {
  return prisma.accPayeeEntry.create({ data: { payeeHeadId: Number(payeeHeadId), name: name.trim() } });
}

async function deletePayeeEntry(id) {
  return prisma.accPayeeEntry.delete({ where: { id: Number(id) } });
}

async function bulkSavePayeeEntries({ payeeHeadId, subAccountId, names }) {
  const where = { payeeHeadId: Number(payeeHeadId) };
  if (subAccountId) where.subAccountId = Number(subAccountId);
  await prisma.accPayeeEntry.deleteMany({ where });
  // Clean + de-duplicate (same normalized key) so a re-save never stores
  // "Ali  Khan" and "Ali Khan" as two entries.
  const seen = new Set();
  const cleanNames = (names || [])
    .map(cleanPayeeName)
    .filter((n) => n && !seen.has(payeeNameKey(n)) && seen.add(payeeNameKey(n)));
  if (cleanNames.length > 0) {
    await prisma.accPayeeEntry.createMany({
      data: cleanNames.map((name) => ({
        payeeHeadId: Number(payeeHeadId),
        subAccountId: subAccountId ? Number(subAccountId) : null,
        name,
      })),
    });
  }
  return { saved: names?.length || 0 };
}

// Same population as the Voucher Expense payee list (Active only), so the
// List Attachments tick-count ("x / y selected") matches what Voucher Expense
// can actually show. Names come back cleaned (see cleanPayeeName).
async function getEmployeeList() {
  const rows = await prisma.employee.findMany({
    where: { status: 'Active' },
    select: { id: true, firstName: true, lastName: true, empCode: true },
    orderBy: { firstName: 'asc' },
  });
  return rows.map((e) => ({ ...e, fullName: employeeDisplayName(e) }));
}

async function getSupplierList() {
  const rows = await prisma.inventorySupplier.findMany({
    where: { status: 'active' },
    select: { id: true, name: true, code: true },
    orderBy: { name: 'asc' },
  });
  return rows.map((r) => ({ ...r, name: cleanPayeeName(r.name) }));
}

async function getDoctorList() {
  const rows = await prisma.clinicDoctor.findMany({
    where: { status: 'active' },
    // adminExpensePayee: List Attachments leaves that payee out of the
    // Doctors (Manual Amount) tick list.
    select: { id: true, name: true, code: true, adminExpensePayee: true },
    orderBy: { name: 'asc' },
  });
  return rows.map((r) => ({ ...r, name: cleanPayeeName(r.name) }));
}

// ── Bank Accounts ─────────────────────────────────────────────────────────────

async function getBankAccounts(entityType) {
  return prisma.accBankAccount.findMany({ where: { entityType }, orderBy: { id: 'asc' } });
}

async function createBankAccount({ bankName, accountNumber, entityType, openingBalance, openingDate }) {
  const bank = await prisma.accBankAccount.create({ data: { bankName: bankName.trim(), accountNumber: accountNumber.trim(), entityType } });
  if ((openingBalance === undefined || openingBalance === '') && !openingDate) return bank;
  return updateBankAccount(bank.id, { bankName, accountNumber, openingBalance, openingDate });
}

// Opening balance / date / active (Bank Reconciliation, 077) are optional —
// an edit that sends only the name and number leaves them as they are.
async function updateBankAccount(id, { bankName, accountNumber, openingBalance, openingDate, isActive }) {
  const data = { bankName: bankName.trim(), accountNumber: accountNumber.trim() };
  if (openingBalance !== undefined) {
    const ob = Number(String(openingBalance).replace(/,/g, '') || 0);
    if (!Number.isFinite(ob)) throw Object.assign(new Error('Opening balance is not a number'), { status: 400 });
    data.openingBalance = Math.round(ob * 100) / 100;
  }
  if (openingDate !== undefined) {
    if (openingDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(openingDate))) throw Object.assign(new Error('Opening date is not valid'), { status: 400 });
    data.openingDate = openingDate ? new Date(`${openingDate}T00:00:00Z`) : null;
  }
  if (isActive !== undefined) data.isActive = !!isActive;
  // An inactive bank can't stay the book's default (migration 111).
  if (isActive !== undefined && !isActive) data.isDefault = false;
  return prisma.accBankAccount.update({ where: { id: Number(id) }, data });
}

// Bank Accounts "Set as Default" (owner, 2026-12-23, migration 111): one
// default bank per book (Cash GL / Corporate). Turning one on turns the
// book's other default off. Pending Drafts' "Bank" picks it first.
async function setDefaultBankAccount(id, on) {
  const bank = await prisma.accBankAccount.findUnique({ where: { id: Number(id) } });
  if (!bank) throw Object.assign(new Error('Bank account not found'), { status: 404 });
  if (!on) return prisma.accBankAccount.update({ where: { id: bank.id }, data: { isDefault: false } });
  if (bank.isActive === false) throw Object.assign(new Error('An inactive bank cannot be the default — make it Active first'), { status: 400 });
  return prisma.$transaction(async (tx) => {
    await tx.accBankAccount.updateMany({ where: { entityType: bank.entityType, isDefault: true, NOT: { id: bank.id } }, data: { isDefault: false } });
    return tx.accBankAccount.update({ where: { id: bank.id }, data: { isDefault: true } });
  });
}

async function deleteBankAccount(id) {
  return prisma.accBankAccount.delete({ where: { id: Number(id) } });
}

// ── Cheque Serials ────────────────────────────────────────────────────────────

async function getChequeSerials(entityType, bankAccountId) {
  return prisma.accChequeSerial.findMany({
    where: bankAccountId
      ? { bankAccountId: Number(bankAccountId) }
      : { bankAccount: { entityType } },
    include: { bankAccount: { select: { bankName: true, accountNumber: true } } },
    orderBy: { id: 'asc' },
  });
}

async function createChequeSerial({ bankAccountId, fromSerial, toSerial }) {
  return prisma.accChequeSerial.create({
    data: { bankAccountId: Number(bankAccountId), fromSerial: fromSerial.trim(), toSerial: toSerial.trim() },
    include: { bankAccount: { select: { bankName: true, accountNumber: true } } },
  });
}

async function deleteChequeSerial(id) {
  return prisma.accChequeSerial.delete({ where: { id: Number(id) } });
}

async function getNextChequeSerial(bankAccountId) {
  const ranges = await prisma.accChequeSerial.findMany({
    where: { bankAccountId: Number(bankAccountId) },
    orderBy: { id: 'asc' },
  });
  if (ranges.length === 0) return null;

  // Cheque vouchers only: an Online voucher's line holds a transfer
  // reference ("IBFT-778"), which used to send the next number back to the
  // start of the cheque book.
  const lastEntry = await prisma.accVoucherExpenseEntry.findFirst({
    where: { voucher: { bankId: Number(bankAccountId), mode: 'cheque' }, chequeNo: { not: null } },
    orderBy: { id: 'desc' },
    select: { chequeNo: true },
  });
  // Cheques already written on pending drafts of this bank (Pending Drafts
  // "Bank", migration 111) count too — drafts wait for "Post Now", so two
  // drafts would otherwise get the same next number.
  const draftNums = (await prisma.accVoucherExpenseDraft.findMany({
    where: { bankId: Number(bankAccountId), status: 'pending', mode: 'cheque', chequeNo: { not: null } },
    select: { chequeNo: true },
  })).map((d) => parseInt(d.chequeNo, 10)).filter((n) => !isNaN(n));

  const postedNum = lastEntry?.chequeNo ? parseInt(lastEntry.chequeNo, 10) : NaN;
  if (isNaN(postedNum) && !draftNums.length) return ranges[0].fromSerial;

  const lastNum = Math.max(...(isNaN(postedNum) ? [] : [postedNum]), ...draftNums);
  const next = lastNum + 1;
  // Written as wide as the cheque book's numbers ("000101" → "000102"); it
  // used to drop the leading zeros ("102").
  const widthOf = (range) => String(range.fromSerial || '').trim().length;
  for (const range of ranges) {
    const from = parseInt(range.fromSerial, 10);
    const to   = parseInt(range.toSerial,   10);
    if (!isNaN(from) && !isNaN(to) && next >= from && next <= to) {
      return String(next).padStart(widthOf(range), '0');
    }
  }
  return String(next).padStart(widthOf(ranges[ranges.length - 1]), '0');
}

// ── Income Categories ─────────────────────────────────────────────────────────

// ── Voucher Expense ───────────────────────────────────────────────────────────

async function getNextCashSerial(entityType) {
  const lastEntry = await prisma.accVoucherExpenseEntry.findFirst({
    where: { voucher: { mode: 'cash', entityType } },
    orderBy: { id: 'desc' },
    select: { chequeNo: true },
  });
  const last = lastEntry?.chequeNo ? parseInt(lastEntry.chequeNo, 10) : 0;
  return isNaN(last) ? 1 : last + 1;
}

async function getAllPayeeEntries(entityType) {
  return prisma.accPayeeEntry.findMany({
    where: { payeeHead: { entityType } },
    include: { payeeHead: { select: { name: true } } },
    orderBy: [{ payeeHead: { name: 'asc' } }, { name: 'asc' }],
  });
}

// ─── Business Date Helper ─────────────────────────────────────────────────────
// Hospital day runs 8 AM → 7:59:59 AM next day. Entries made before 8 AM
// still belong to the previous business day.
function getBusinessDate() {
  const now = new Date();
  if (now.getHours() < 8) now.setDate(now.getDate() - 1);
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

// ─── Expense Draft ────────────────────────────────────────────────────────────

// `date` is the voucher's own Date field from the form — when it's a real
// backdated entry (e.g. today is 11 Sept but the form's Date says 1 Sept),
// the draft now posts under THAT day instead of always today's business
// date. A blank/invalid/future date falls back to today's business date
// (never post something dated ahead of when it was actually entered).
async function saveDraftExpenseEntry({ entityType, mode, bankId, mainGlId, mainGlName, subGlId, subGlName, mainAccountId, accountCode, accountName, subAccountId, subAccountName, payeeName, amount, chequeNo, chequeDate, chequeType, particulars, date, createdByUserId, createdByName, grnIds, visitIds, consultantFeeItemIds, salaryEmpCode, salaryMonth, salaryYear, admissionNo, admissionAmounts }) {
  // Same central check as Confirm — no draft for something already paid or
  // already sitting in another pending draft.
  await assertEntriesPayable([{ amount, grnIds, visitIds, consultantFeeItemIds, salaryEmpCode, salaryMonth, salaryYear }], { entityType });
  // One doctor once per admission file — assertEntriesPayable can't cover it:
  // it checks records with an isPaid flag (GRN, visits, consultant fees,
  // salary, utility, maintenance) and never sees the admission #. A Surgery /
  // Anaesthesia line marks nothing paid; payee + file is the only guard, and
  // drafts skipped it (server request, 2026-12-30). Hard refuse.
  await assertSurgeryPaidOnce([{ admissionNo, payeeName }]);
  // Clinic "Panel Payment" button: the form's heads are the Cash book's, the
  // draft goes to the Panel book — re-point at the Panel book's same-named
  // head (null when the heads already belong to `entityType`).
  const mapped = await mapDraftAccountsToBook({ mainGlId, subGlId, mainAccountId, subAccountId, accountCode, bankId }, entityType);
  if (mapped) await assertDraftLinksFitBook({ grnIds, consultantFeeItemIds }, entityType);
  const today = getBusinessDate();
  const businessDate = (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today) ? date : today;
  const draft = await prisma.accVoucherExpenseDraft.create({
    data: {
      businessDate, entityType, mode: mode || 'cash',
      bankId: bankId ? Number(bankId) : null,
      mainGlId: Number(mainGlId), mainGlName: mainGlName || '',
      subGlId: Number(subGlId),   subGlName:  subGlName  || '',
      mainAccountId: Number(mainAccountId), accountCode: accountCode || '', accountName: accountName || '',
      subAccountId:  subAccountId ? Number(subAccountId) : null, subAccountName: subAccountName || null,
      ...(mapped || {}),
      payeeName: payeeName || null,
      amount: Number(amount),
      chequeNo: chequeNo || null, chequeDate: chequeDate ? new Date(chequeDate) : null, chequeType: chequeType || null,
      particulars: particulars || null,
      admissionNo: splitAdmissionNos(admissionNo).join(', ') || null,
      admissionAmounts: cleanAdmissionAmounts(admissionNo, admissionAmounts, amount) ?? undefined,
      createdByUserId: createdByUserId != null ? String(createdByUserId) : null,
      createdByName: createdByName || null,
      salaryEmpCode: salaryEmpCode || null,
      salaryMonth: salaryMonth || null,
      salaryYear: salaryYear || null,
      visitIds: Array.isArray(visitIds) && visitIds.length ? visitIds : undefined,
      consultantFeeItemIds: Array.isArray(consultantFeeItemIds) && consultantFeeItemIds.length ? consultantFeeItemIds : undefined,
    },
  });

  // Record which GRN(s) this draft is paying off — isPaid doesn't flip yet
  // (that only happens once the draft actually becomes a real voucher, see
  // flashDraftsToVouchers) so a deleted-before-posting draft never leaves a
  // GRN wrongly marked paid.
  const cleanGrnIds = Array.isArray(grnIds) ? grnIds.map(Number).filter(Boolean) : [];
  if (cleanGrnIds.length) {
    const grns = await prisma.inventoryGRN.findMany({ where: { id: { in: cleanGrnIds } } });
    await prisma.accVoucherExpenseDraftGrn.createMany({
      data: grns.map((g) => ({ draftId: draft.id, grnId: g.id, amount: Number(g.totalAmount) || 0 })),
    });
  }

  return draft;
}

// Clinic Cancel Slip / Slip Refund / Admission Refund → Pending Draft
// (owner's decision 2026-10-20), posted by Day Close with the rest of the
// day. kind 'slip' | 'admission', ref = slip # / admission #. Not run through
// assertEntriesPayable — it pays nothing, and a cancel line is 0.
const CLINIC_REFUND_TEXT = {
  slip: 'AMOUNT REFUND TO THE PATIENT AGAINST SLIP #',
  admission: 'AMOUNT REFUND TO THE PATIENT AGAINST ADMISSION #',
};
async function saveClinicRefundDraft({ entityType, chain, kind, ref, payeeName, amount, date, createdByUserId, createdByName }) {
  const today = getBusinessDate();
  const businessDate = (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today) ? date : today;
  return prisma.accVoucherExpenseDraft.create({
    data: {
      businessDate, entityType, mode: 'cash',
      mainGlId: Number(chain.mainGlId), mainGlName: chain.mainGlName || '',
      subGlId: Number(chain.subGlId), subGlName: chain.subGlName || '',
      mainAccountId: Number(chain.mainAccountId), accountCode: chain.accountCode || '', accountName: chain.accountName || '',
      subAccountId: chain.subAccountId ? Number(chain.subAccountId) : null, subAccountName: chain.accountName || null,
      payeeName: payeeName || null,
      amount: Number(amount) || 0,
      particulars: `${CLINIC_REFUND_TEXT[kind]}${ref}`,
      clinicRefundKind: kind,
      clinicRefundRef: String(ref),
      createdByUserId: createdByUserId != null ? String(createdByUserId) : null,
      createdByName: createdByName || null,
    },
  });
}

// Day Close: a day's clinic refund drafts of one kind (and account) become
// ONE voucher line — "…AGAINST SLIP #a,b,c", amounts summed — the way the
// old system's voucher showed them.
function mergeClinicRefundDrafts(drafts) {
  const byKey = new Map();
  for (const d of drafts) {
    const key = `${d.clinicRefundKind}|${d.subAccountId || ''}|${d.mainAccountId}`;
    if (!byKey.has(key)) byKey.set(key, { first: d, refs: [], amount: 0 });
    const g = byKey.get(key);
    if (d.clinicRefundRef && !g.refs.includes(d.clinicRefundRef)) g.refs.push(d.clinicRefundRef);
    g.amount += Number(d.amount) || 0;
  }
  return [...byKey.values()].map(({ first, refs, amount }) => ({
    mainGlId: first.mainGlId, subGlId: first.subGlId,
    mainAccountId: first.mainAccountId, subAccountId: first.subAccountId,
    accountCode: first.accountCode, accountName: first.accountName,
    payeeName: null, amount,
    particulars: `${CLINIC_REFUND_TEXT[first.clinicRefundKind]}${refs.join(',')}`,
  }));
}

// Every still-pending draft, not just today's — a backdated one must stay
// visible/manageable here until it's actually posted, not disappear from
// view just because its date isn't today. userId narrows to "my own"
// drafts — used by Cashier Handover to total up one cashier's pending
// payments for the day; omitted everywhere else (unscoped, as before).
async function getDraftExpenses(entityType, userId) {
  const drafts = await prisma.accVoucherExpenseDraft.findMany({
    where: { entityType, status: 'pending', ...(userId ? { createdByUserId: String(userId) } : {}) },
    orderBy: [{ businessDate: 'asc' }, { mainGlName: 'asc' }, { createdAt: 'asc' }],
  });
  // Bank drafts show their bank (Pending Drafts "Bank", migration 111).
  const bankIds = [...new Set(drafts.map((d) => d.bankId).filter(Boolean))];
  if (!bankIds.length) return drafts;
  const banks = new Map((await prisma.accBankAccount.findMany({ where: { id: { in: bankIds } }, select: { id: true, bankName: true, accountNumber: true } })).map((b) => [b.id, b]));
  return drafts.map((d) => (d.bankId ? { ...d, bank: banks.get(d.bankId) || null } : d));
}

// Pending Drafts "Bank" (owner, 2026-12-23, migration 111): the payment was
// made from a bank, not from the cash drawer. Each draft takes the bank,
// Cheque / Online and its Cheque # (Reference # for Online), keeps its Cash
// Serial in cashChequeNo for "Back to Cash", and posts as a BANK voucher on
// Post Now. Cashier Handover deducts only cash drafts, so it stops counting
// them. Several drafts go in one save (ticked on Pending Drafts): one cheque
// for all — the same Cheque # on every line — or a cheque each. All or none.
// A Cheque # already on a voucher or on a draft outside this save is asked
// about, not refused: code CHEQUE_USED until confirmDuplicate is sent.
const draftWho = (d) => `${d.payeeName || d.accountName || 'draft'}, PKR ${Number(d.amount).toLocaleString('en-PK')}`;
async function setDraftsBank({ entityType, mode, bankId, lines, chequeDate, chequeType, confirmDuplicate } = {}) {
  const list = Array.isArray(lines) ? lines.map((l) => ({ id: Number(l?.id), chequeNo: String(l?.chequeNo ?? '').trim() })) : [];
  if (!list.length || list.some((l) => !Number.isInteger(l.id) || l.id < 1)) throw Object.assign(new Error('Choose the drafts'), { status: 400 });
  if (new Set(list.map((l) => l.id)).size !== list.length) throw Object.assign(new Error('A draft is listed twice'), { status: 400 });
  if (mode !== 'cheque' && mode !== 'online') throw Object.assign(new Error('Choose Cheque or Online'), { status: 400 });
  const drafts = await prisma.accVoucherExpenseDraft.findMany({ where: { id: { in: list.map((l) => l.id) } } });
  const byId = new Map(drafts.map((d) => [d.id, d]));
  for (const l of list) {
    const d = byId.get(l.id);
    if (!d) throw Object.assign(new Error('A draft was not found — refresh the page'), { status: 404 });
    if (d.status !== 'pending') throw Object.assign(new Error(`This draft is posted — it cannot be changed (${draftWho(d)})`), { status: 400 });
    if (d.clinicRefundKind) throw Object.assign(new Error('A Refund / Cancel Slip draft is paid in cash — it cannot be put on a bank'), { status: 400 });
  }
  const book = drafts[0].entityType;
  if (drafts.some((d) => d.entityType !== book) || (entityType && entityType !== book)) {
    throw Object.assign(new Error('The drafts are not all in this book — refresh the page'), { status: 400 });
  }
  const bank = bankId ? await prisma.accBankAccount.findUnique({ where: { id: Number(bankId) } }) : null;
  if (!bank || bank.entityType !== book) throw Object.assign(new Error(`Choose a bank of the ${BOOK_LABEL[book] || 'same'} book`), { status: 400 });
  if (bank.isActive === false) throw Object.assign(new Error('This bank is inactive — choose another'), { status: 400 });
  const missing = list.find((l) => !l.chequeNo);
  if (missing) throw Object.assign(new Error(`${mode === 'cheque' ? 'Enter the Cheque #' : 'Enter the Reference #'} (${draftWho(byId.get(missing.id))})`), { status: 400 });
  // Cheque / Transfer Date — the Presented / Unpresented Cheques list and the
  // bank matching only read cheques that have one. Not sent → the date the
  // draft already had, else its business day.
  const dateText = String(chequeDate ?? '').trim();
  if (dateText && !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) throw Object.assign(new Error(`${mode === 'cheque' ? 'Cheque Date' : 'Transfer Date'} is not a valid date`), { status: 400 });
  const typeText = String(chequeType ?? '').trim().toLowerCase();
  if (mode === 'cheque' && typeText && typeText !== 'bearer' && typeText !== 'order') throw Object.assign(new Error('Cheque Type must be Bearer or Order'), { status: 400 });

  if (mode === 'cheque' && !confirmDuplicate) {
    const ids = list.map((l) => l.id);
    const nos = [...new Set(list.map((l) => l.chequeNo))];
    const [onVouchers, onDrafts] = await Promise.all([
      prisma.accVoucherExpenseEntry.findMany({
        where: { chequeNo: { in: nos }, voucher: { bankId: bank.id } },
        select: { chequeNo: true, voucher: { select: { voucherNo: true } } },
      }),
      prisma.accVoucherExpenseDraft.findMany({
        where: { id: { notIn: ids }, status: 'pending', mode: 'cheque', bankId: bank.id, chequeNo: { in: nos } },
        select: { chequeNo: true, payeeName: true, accountName: true, amount: true },
      }),
    ]);
    const used = [
      ...[...new Map(onVouchers.map((e) => [`${e.chequeNo}|${e.voucher.voucherNo}`, `Cheque # ${e.chequeNo} is on voucher ${e.voucher.voucherNo}`])).values()],
      // One line per cheque #, however many drafts share it.
      ...[...onDrafts.reduce((m, d) => m.set(d.chequeNo, [...(m.get(d.chequeNo) || []), d]), new Map())].map(([no, ds]) => (ds.length === 1
        ? `Cheque # ${no} is on another pending draft (${draftWho(ds[0])})`
        : `Cheque # ${no} is on ${ds.length} other pending drafts (${ds.slice(0, 3).map(draftWho).join(' / ')}${ds.length > 3 ? ' …' : ''})`)),
    ];
    if (used.length) {
      throw Object.assign(new Error(`${bank.bankName}: ${used.slice(0, 5).join('; ')}${used.length > 5 ? ` and ${used.length - 5} more` : ''}`), { status: 409, code: 'CHEQUE_USED' });
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const l of list) {
      const d = byId.get(l.id);
      const cashSerial = d.mode === 'cash' ? d.chequeNo : d.cashChequeNo;
      const { count } = await tx.accVoucherExpenseDraft.updateMany({
        where: { id: d.id, status: 'pending' },
        data: {
          mode, bankId: bank.id, chequeNo: l.chequeNo, cashChequeNo: cashSerial || null,
          chequeDate: dateText ? new Date(dateText) : (d.chequeDate || new Date(d.businessDate)),
          chequeType: mode === 'cheque' ? (typeText || d.chequeType || 'bearer') : null,
        },
      });
      if (!count) throw Object.assign(new Error('A draft was just posted or changed — refresh the page'), { status: 409 });
    }
  });
  return prisma.accVoucherExpenseDraft.findMany({ where: { id: { in: list.map((l) => l.id) } }, orderBy: { id: 'asc' } });
}
// One draft's "Bank" button — the same save with one line.
async function setDraftBank(id, { mode, bankId, chequeNo, chequeDate, chequeType, confirmDuplicate } = {}) {
  const [draft] = await setDraftsBank({ mode, bankId, lines: [{ id, chequeNo }], chequeDate, chequeType, confirmDuplicate });
  return draft;
}

// Pending Drafts "Back to Cash": bank drafts are cash payments again, each
// with the Cash Serial it had (or the book's next ones, for a draft saved on
// a bank from the start). Drafts already Cash are left as they are.
async function setDraftsCash({ entityType, ids } = {}) {
  const want = Array.isArray(ids) ? [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
  if (!want.length) throw Object.assign(new Error('Choose the drafts'), { status: 400 });
  const drafts = await prisma.accVoucherExpenseDraft.findMany({ where: { id: { in: want } }, orderBy: { id: 'asc' } });
  if (drafts.length !== want.length) throw Object.assign(new Error('A draft was not found — refresh the page'), { status: 404 });
  const posted = drafts.find((d) => d.status !== 'pending');
  if (posted) throw Object.assign(new Error(`This draft is posted — it cannot be changed (${draftWho(posted)})`), { status: 400 });
  const book = drafts[0].entityType;
  if (drafts.some((d) => d.entityType !== book) || (entityType && entityType !== book)) {
    throw Object.assign(new Error('The drafts are not all in this book — refresh the page'), { status: 400 });
  }
  const onBank = drafts.filter((d) => d.mode !== 'cash');
  if (!onBank.length) throw Object.assign(new Error(want.length === 1 ? 'This draft is already Cash' : 'These drafts are already Cash'), { status: 400 });
  let nextSerial = onBank.some((d) => !d.cashChequeNo) ? await getNextCashSerial(book) : null;
  await prisma.$transaction(async (tx) => {
    for (const d of onBank) {
      let serial = d.cashChequeNo;
      if (!serial) { serial = String(nextSerial).padStart(2, '0'); nextSerial += 1; }
      const { count } = await tx.accVoucherExpenseDraft.updateMany({
        where: { id: d.id, status: 'pending' },
        data: { mode: 'cash', bankId: null, chequeNo: serial, cashChequeNo: null, chequeDate: null, chequeType: null },
      });
      if (!count) throw Object.assign(new Error('A draft was just posted or changed — refresh the page'), { status: 409 });
    }
  });
  return prisma.accVoucherExpenseDraft.findMany({ where: { id: { in: want } }, orderBy: { id: 'asc' } });
}
async function setDraftCash(id) {
  const [draft] = await setDraftsCash({ ids: [id] });
  return draft;
}

async function deleteDraftExpense(id) {
  const draft = await prisma.accVoucherExpenseDraft.findUnique({ where: { id: Number(id) } });
  if (!draft) throw Object.assign(new Error('Draft not found'), { status: 404 });
  if (draft.status === 'posted') throw Object.assign(new Error('Posted draft cannot be deleted'), { status: 400 });
  return prisma.accVoucherExpenseDraft.delete({ where: { id: Number(id) } });
}

// ── Cash ↔ Panel book for a General Payment draft (owner, 2026-10-24) ────────
// Cash (non-corporate) and Panel (corporate) keep SEPARATE charts of accounts
// — same heads, same names, but their own rows/ids/codes (e.g. "fuel" is E-1
// in Cash and E-4 in Panel). A draft moving books is re-pointed at the other
// book's head with the same name at every level (Main GL → Sub GL → Account
// → Sub Account); no match → refused, never posted under the wrong book.
const BOOK_LABEL = { corporate: 'Panel (Corporate)', 'non-corporate': 'Cash (Non-Corporate)' };
const sameName = (name) => ({ equals: String(name || '').trim(), mode: 'insensitive' });

async function mapDraftAccountsToBook(d, entityType) {
  const mainGl = await prisma.accMainGL.findUnique({ where: { id: Number(d.mainGlId) } });
  // Already this book's head (normal Cash save / Panel form) — nothing to map.
  if (!mainGl || mainGl.entityType === entityType) return null;
  const [subGl, mainAcc, subAcc] = await Promise.all([
    prisma.accSubGL.findUnique({ where: { id: Number(d.subGlId) } }),
    prisma.accMainAccount.findUnique({ where: { id: Number(d.mainAccountId) } }),
    d.subAccountId ? prisma.accSubAccount.findUnique({ where: { id: Number(d.subAccountId) } }) : null,
  ]);
  const path = [mainGl?.name, subGl?.name, mainAcc?.name, subAcc?.name].filter(Boolean).join(' → ');
  const noMatch = () => Object.assign(new Error(
    `This head was not found in the ${BOOK_LABEL[entityType]} book: "${path}". First create it with exactly this name in the ${BOOK_LABEL[entityType]} Chart of Accounts.`,
  ), { status: 400 });
  if (!subGl || !mainAcc || (d.subAccountId && !subAcc)) throw noMatch();

  const toMainGl = await prisma.accMainGL.findFirst({ where: { entityType, name: sameName(mainGl.name) } });
  const toSubGl = toMainGl && await prisma.accSubGL.findFirst({ where: { entityType, mainGlId: toMainGl.id, name: sameName(subGl.name) } });
  const toMainAcc = toSubGl && await prisma.accMainAccount.findFirst({ where: { entityType, subGlId: toSubGl.id, name: sameName(mainAcc.name) } });
  const toSubAcc = toMainAcc && subAcc
    ? await prisma.accSubAccount.findFirst({ where: { entityType, mainAccountId: toMainAcc.id, name: sameName(subAcc.name) } })
    : null;
  if (!toMainAcc || (subAcc && !toSubAcc)) throw noMatch();

  // Bank lines — same bank (name + account #) must exist in the other book.
  let bankId = d.bankId ? Number(d.bankId) : null;
  if (bankId) {
    const bank = await prisma.accBankAccount.findUnique({ where: { id: bankId } });
    if (bank && bank.entityType !== entityType) {
      const toBank = await prisma.accBankAccount.findFirst({ where: { entityType, bankName: sameName(bank.bankName), accountNumber: bank.accountNumber } });
      if (!toBank) throw Object.assign(new Error(`The ${BOOK_LABEL[entityType]} book has no bank "${bank.bankName} ${bank.accountNumber}"`), { status: 400 });
      bankId = toBank.id;
    }
  }

  // accountCode is the Sub Account's code when one is picked, else the
  // Account's (see VoucherExpenseForm) — swap whichever one it was.
  const accountCode = subAcc && d.accountCode === subAcc.code ? toSubAcc.code
    : d.accountCode === mainAcc.code ? toMainAcc.code
      : (toSubAcc?.code || toMainAcc.code);
  return {
    bankId,
    mainGlId: toMainGl.id, mainGlName: toMainGl.name,
    subGlId: toSubGl.id, subGlName: toSubGl.name,
    mainAccountId: toMainAcc.id, accountCode,
    subAccountId: toSubAcc?.id ?? null,
  };
}

// Linked items that belong to ONE book can't be paid from the other: a GRN
// is Cash or Panel by its paymentMode, an IPD/OPD consultant fee by the
// admission's patientCategory (same split getSupplierGRNs /
// getPendingConsultantFees list them by). Doctor visits and salary months
// aren't split by book, so they move as they are.
async function assertDraftLinksFitBook({ grnIds, consultantFeeItemIds }, entityType) {
  const label = BOOK_LABEL[entityType];
  const ids = (grnIds || []).map(Number).filter(Boolean);
  if (ids.length) {
    const want = entityType === 'corporate' ? 'panel' : 'cash';
    const bad = await prisma.inventoryGRN.findMany({ where: { id: { in: ids }, NOT: { paymentMode: want } }, select: { code: true } });
    if (bad.length) {
      throw Object.assign(new Error(`This payment has GRN ${bad.map((g) => g.code).join(', ')}, which is not in the ${label} book — it cannot be sent to ${label}`), { status: 400 });
    }
  }
  const f = splitFeeIds(consultantFeeItemIds);
  const isPanel = (cat) => cat === 'panel';
  const fits = (cat) => (entityType === 'corporate' ? isPanel(cat) : !isPanel(cat));
  if (f.dbi.length) {
    const rows = await prisma.clinicDischargeBillItem.findMany({ where: { id: { in: f.dbi } }, select: { admission: { select: { admissionNo: true, patientCategory: true } } } });
    const bad = rows.filter((r) => !fits(r.admission?.patientCategory));
    if (bad.length) {
      throw Object.assign(new Error(`This payment has the consultant fee of Admission #${bad.map((r) => r.admission?.admissionNo).join(', ')}, which is not in the ${label} book — it cannot be sent to ${label}`), { status: 400 });
    }
  }
  if (f.opdv.length) {
    const rows = await prisma.clinicOpdVisitDoctor.findMany({ where: { id: { in: f.opdv } }, select: { visit: { select: { admitNo: true } } } });
    const admitNos = [...new Set(rows.map((r) => r.visit?.admitNo).filter(Boolean))];
    const adms = admitNos.length
      ? await prisma.clinicAdmission.findMany({ where: { admissionNo: { in: admitNos } }, select: { admissionNo: true, patientCategory: true } })
      : [];
    const catByNo = new Map(adms.map((a) => [a.admissionNo, a.patientCategory]));
    const bad = rows.filter((r) => !r.visit?.admitNo || !catByNo.has(r.visit.admitNo) || !fits(catByNo.get(r.visit.admitNo)));
    if (bad.length) {
      throw Object.assign(new Error(`This payment has a consultant fee (Admission #${[...new Set(bad.map((r) => r.visit?.admitNo || '?'))].join(', ')}) that is not in the ${label} book — it cannot be sent to ${label}`), { status: 400 });
    }
  }
}

// Pending Draft "Panel" / "Cash" button — moves one pending draft to the
// other book's Pending Draft, in place: same row, same businessDate, its
// GRN / visit / fee / salary links untouched (so they stay reserved and get
// marked paid when that book posts it — Day Close for Cash, "Post Now" for
// Panel). Clinic refund drafts always stay in Cash.
async function moveDraftExpense(id, entityType) {
  if (!BOOK_LABEL[entityType]) throw Object.assign(new Error('Invalid book'), { status: 400 });
  const draft = await prisma.accVoucherExpenseDraft.findUnique({
    where: { id: Number(id) },
    include: { grnPayments: { select: { grnId: true } } },
  });
  if (!draft) throw Object.assign(new Error('Draft not found'), { status: 404 });
  if (draft.status !== 'pending') throw Object.assign(new Error('This draft is posted — it cannot be moved'), { status: 400 });
  if (draft.clinicRefundKind) throw Object.assign(new Error('A Refund / Cancel Slip draft cannot be moved'), { status: 400 });
  if (draft.entityType === entityType) throw Object.assign(new Error(`The draft is already in ${BOOK_LABEL[entityType]}`), { status: 400 });

  // Administrative Expense is paid from Cash GL only (109).
  if (entityType === 'corporate' && splitVisitIds(draft.visitIds).adm.length) {
    throw Object.assign(new Error('An Administrative Expense draft cannot be sent to Corporate — it is paid from Cash GL'), { status: 400 });
  }
  const mapped = await mapDraftAccountsToBook(draft, entityType);
  await assertDraftLinksFitBook({ grnIds: draft.grnPayments.map((g) => g.grnId), consultantFeeItemIds: draft.consultantFeeItemIds }, entityType);

  // Guarded on still-pending in the old book, so a Day Close / Post Now
  // that ran meanwhile can't be overwritten.
  const { count } = await prisma.accVoucherExpenseDraft.updateMany({
    where: { id: draft.id, status: 'pending', entityType: draft.entityType },
    data: { entityType, ...(mapped || {}) },
  });
  if (!count) throw Object.assign(new Error('The draft was just posted or changed — refresh the page'), { status: 409 });
  return prisma.accVoucherExpenseDraft.findUnique({ where: { id: draft.id } });
}

// Called by day-close job (and the manual "Post Now" button): flashes every
// PENDING draft dated `date` or EARLIER — not just exactly `date` — so a
// backdated draft (Date field set to an earlier day than it was actually
// saved) still gets swept up and posted under its own real date, and any
// draft a missed day-close run left behind also self-heals on the next run
// instead of being stuck forever. Grouped by (businessDate, Main GL) — not
// Main GL alone — so each day's entries become their own voucher(s), dated
// correctly, rather than every backdated entry getting stamped with `date`.
async function flashDraftsToVouchers(date, entityType = 'non-corporate') {
  const drafts = await prisma.accVoucherExpenseDraft.findMany({
    where: { entityType, businessDate: { lte: date }, status: 'pending' },
    orderBy: { createdAt: 'asc' },
  });
  if (!drafts.length) return [];
  // Same doctor paid twice on one admission file → a log line only; the
  // posting goes on (owner, 2026-12-30).
  await logDayCloseDuplicates(drafts);

  // Group by businessDate + mainGlId, and by mode + bank so a cheque or
  // online draft posts as that (it used to be forced to cash — Bank
  // Reconciliation, 2026-11-18). All-cash drafts group exactly as before.
  const groups = {};
  for (const d of drafts) {
    const dMode = d.mode === 'cheque' || d.mode === 'online' ? d.mode : 'cash';
    const key = `${d.businessDate}|${d.mainGlId}|${dMode}|${dMode === 'cash' ? '' : d.bankId || ''}`;
    if (!groups[key]) groups[key] = [];
    groups[key].push(d);
  }

  const vouchers = [];
  for (const groupDrafts of Object.values(groups)) {
    const groupDate = groupDrafts[0].businessDate;
    const totalAmount = groupDrafts.reduce((s, e) => s + Number(e.amount), 0);
    // Clinic refund drafts collapse into one line per kind (added after the
    // voucher is created); every other draft stays its own line, in the same
    // order as voucher.entries, which the linking below relies on.
    const entries = groupDrafts.filter((e) => !e.clinicRefundKind);
    const refundLines = mergeClinicRefundDrafts(groupDrafts.filter((e) => e.clinicRefundKind));
    const voucherNo   = await generateVoucherNo(entityType, groupDate);
    const gMode = groupDrafts[0].mode === 'cheque' || groupDrafts[0].mode === 'online' ? groupDrafts[0].mode : 'cash';
    const voucher = await prisma.accVoucherExpense.create({
      data: {
        voucherNo, voucherType: gMode === 'cash' ? 'CASH' : 'BANK', voucherDate: new Date(groupDate),
        mode: gMode, bankId: gMode === 'cash' ? null : groupDrafts[0].bankId || null,
        entityType, totalAmount, source: 'draft-auto',
        entries: {
          create: entries.map((e) => ({
            mainGlId:     e.mainGlId,     subGlId:      e.subGlId,
            mainAccountId: e.mainAccountId, subAccountId: e.subAccountId,
            accountCode:  e.accountCode,  accountName:  e.accountName,
            payeeName:    e.payeeName,    amount:       Number(e.amount),
            chequeNo:     e.chequeNo,     chequeDate:   e.chequeDate,
            chequeType:   e.chequeType,   particulars:  e.particulars,
            // Admission file(s) — Discharge and Refund shows the posted line
            // on each one (migration 059).
            admissionNo:  e.admissionNo || null,
            admissionAmounts: e.admissionAmounts ?? undefined,
          })),
        },
      },
      // In id order = the order they were given in. Without it Postgres
      // returns them as they lie on disk, and everything below that pairs
      // entries[i] with voucher.entries[i] lands on another line (server
      // finding, 2026-12-21; old records put right by migration 110).
      include: { entries: { orderBy: { id: 'asc' } } },
    });
    for (const line of refundLines) {
      await prisma.accVoucherExpenseEntry.create({ data: { voucherId: voucher.id, ...line } });
    }
    // Mark all group's drafts as posted
    await prisma.accVoucherExpenseDraft.updateMany({
      where: { id: { in: groupDrafts.map((e) => e.id) } },
      data:  { status: 'posted', postedVoucherId: voucher.id },
    });
    // Now that a real voucher actually exists, move each draft's recorded
    // GRN(s) onto its new entry and flip isPaid — see migration 034.
    await linkDraftGrnPayments(entries, voucher.entries);

    // Same for Employee salary / Doctor consultant-fee linkage (migration
    // 037) — entries here are the draft rows themselves, which already carry
    // visitIds/consultantFeeItemIds/salaryEmpCode etc. in the same shape
    // createVoucherExpense's own `entries` param does, so the exact same
    // linking logic/function applies unchanged.
    const allVisitIds = entries.flatMap((e) => Array.isArray(e.visitIds) ? e.visitIds : []);
    const { old: oldVisitIds, opd: opdDoctorIds, ant: antenatalIds } = splitVisitIds(allVisitIds);
    if (antenatalIds.length > 0) {
      await prisma.clinicAntenatal.updateMany({ where: { id: { in: antenatalIds } }, data: { isPaid: true } });
    }
    if (oldVisitIds.length > 0) {
      await prisma.patientVisit.updateMany({ where: { id: { in: oldVisitIds } }, data: { isPaid: true } });
    }
    if (opdDoctorIds.length > 0) {
      await prisma.clinicOpdVisitDoctor.updateMany({ where: { id: { in: opdDoctorIds } }, data: { isPaid: true } });
    }

    for (const e of entries) {
      if (e.salaryEmpCode && e.salaryMonth && e.salaryYear) {
        await prisma.employeeSalaryPayment.upsert({
          where: { empCode_salaryMonth_salaryYear: { empCode: e.salaryEmpCode, salaryMonth: e.salaryMonth, salaryYear: e.salaryYear } },
          update: {},
          create: { empCode: e.salaryEmpCode, salaryMonth: e.salaryMonth, salaryYear: e.salaryYear, voucherNo: voucher.voucherNo },
        });
      }
    }

    // Record on each posted line what it marked paid (see markEntriesPaid /
    // paidRefs) so deleting this voucher later can put those items back.
    // (entries[i] is the draft behind voucher.entries[i], refund lines aside.)
    const draftGrnIds = new Set((await prisma.accVoucherExpenseDraftGrn.findMany({ where: { draftId: { in: entries.map((d) => d.id) } }, select: { draftId: true } })).map((g) => g.draftId));
    const draftHasGrn = entries.map((d) => draftGrnIds.has(d.id));
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const v = splitVisitIds(e.visitIds);
      const salary = e.salaryEmpCode && e.salaryMonth && e.salaryYear
        ? { empCode: String(e.salaryEmpCode), month: String(e.salaryMonth), year: String(e.salaryYear) } : null;
      // Admin charges held by this draft are paid by its posted line (109).
      await markAdminExpensePaid(v.adm, voucher.entries[i].id);
      // The paid-link rows Consultant Payment History reads (2026-12-21).
      if (v.opd.length) await linkOpdDoctorFees(voucher.entries[i].id, v.opd, { scaleTo: onlyOpdFees(e, v) && !draftHasGrn[i] ? voucher.entries[i].amount : null });
      if (v.old.length || v.opd.length || v.ant.length || v.adm.length || salary) {
        await prisma.accVoucherExpenseEntry.update({
          where: { id: voucher.entries[i].id },
          data: { paidRefs: { visitIds: v.old, opdDoctorIds: v.opd, antenatalIds: v.ant, adminExpenseVisitIds: v.adm, utilityBillIds: [], salary } },
        });
      }
    }
    await linkConsultantFeeItems(entries, voucher.entries);

    vouchers.push({ voucherNo: voucher.voucherNo, mainGlName: groupDrafts[0].mainGlName, businessDate: groupDate, entriesCount: entries.length + refundLines.length, totalAmount });
  }
  return vouchers;
}

// Draft-side equivalent of linkGrnPayments (below) — `drafts[i]` and
// `createdEntries[i]` line up positionally, same assumption that function
// already relies on for the direct voucher-creation path.
async function linkDraftGrnPayments(drafts, createdEntries) {
  const draftGrnLinks = await prisma.accVoucherExpenseDraftGrn.findMany({
    where: { draftId: { in: drafts.map((d) => d.id) } },
  });
  if (!draftGrnLinks.length) return;

  const byDraftId = new Map();
  for (const link of draftGrnLinks) {
    if (!byDraftId.has(link.draftId)) byDraftId.set(link.draftId, []);
    byDraftId.get(link.draftId).push(link);
  }

  const entryRows = [];
  const grnIdsToMark = [];
  for (let i = 0; i < drafts.length; i++) {
    for (const link of (byDraftId.get(drafts[i].id) || [])) {
      entryRows.push({ voucherExpenseEntryId: createdEntries[i].id, grnId: link.grnId, amount: link.amount });
      grnIdsToMark.push(link.grnId);
    }
  }
  if (!entryRows.length) return;

  await prisma.accVoucherExpenseEntryGrn.createMany({ data: entryRows });
  await prisma.inventoryGRN.updateMany({ where: { id: { in: grnIdsToMark } }, data: { isPaid: true } });
}

async function generateVoucherNo(entityType, voucherDate) {
  const d = new Date(voucherDate);
  const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const prefix = `VE-${dateStr}`;
  // Next number = highest existing sequence for this day + 1, not count + 1:
  // after a voucher is deleted the count drops below the highest number in
  // use, and count + 1 then collides with an existing voucherNo ("Unique
  // constraint failed on (voucherNo, entityType)"). Same fix as server PC.
  const existing = await prisma.accVoucherExpense.findMany({
    where: { voucherNo: { startsWith: prefix }, entityType },
    select: { voucherNo: true },
  });
  let maxSeq = 0;
  for (const v of existing) {
    const seq = parseInt(v.voucherNo.split('-').pop(), 10);
    if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
  }
  return `${prefix}-${String(maxSeq + 1).padStart(3, '0')}`;
}

// ── Central "is it still payable?" check + paid marking (2026-10-08) ─────────
// Every voucher line that pays a linked item (GRN, doctor visit, IPD/OPD
// consultant fee, salary month, utility bill) goes through ONE check before
// anything is written, and ONE function that marks the items paid — whether
// the line arrives via Confirm (new/append), or anywhere else that creates
// expense vouchers. Lists then simply hide whatever is paid or reserved.

// Visit ids: plain number = PatientVisit (legacy), "opd-<id>" =
// ClinicOpdVisitDoctor, "ant-<id>" = ClinicAntenatal registration,
// "adm-<id>" = the Administrative Expense of ClinicOpdVisit <id> (109).
// A voucher line that paid nothing but OPD doctor fee lines ("opd-" ids) —
// its own amount is then exactly what those lines were paid.
const onlyOpdFees = (e, v) => v.opd.length > 0 && !v.old.length && !v.ant.length && !v.adm.length
  && !(Array.isArray(e.consultantFeeItemIds) && e.consultantFeeItemIds.length)
  && !(Array.isArray(e.grnIds) && e.grnIds.length)
  && !(Array.isArray(e.utilityBillIds) && e.utilityBillIds.length)
  && !(Array.isArray(e.maintenanceIds) && e.maintenanceIds.length)
  && !(e.salaryEmpCode && e.salaryMonth && e.salaryYear);

const splitVisitIds = (ids) => {
  const arr = Array.isArray(ids) ? ids : [];
  const tagged = (prefix) => arr.filter((id) => String(id).startsWith(prefix)).map((id) => Number(String(id).slice(prefix.length))).filter(Boolean);
  return {
    old: arr.filter((id) => !/^(opd|ant|adm)-/.test(String(id))).map(Number).filter(Boolean),
    opd: tagged('opd-'),
    ant: tagged('ant-'),
    adm: tagged('adm-'),
  };
};

// Administrative Expense (migration 109): marks / clears "paid" on the slips
// a voucher line paid. Only an unpaid slip is marked, and only the line that
// paid it clears it.
async function markAdminExpensePaid(visitIds, entryId) {
  if (!visitIds.length) return;
  await prisma.clinicOpdVisit.updateMany({
    where: { id: { in: visitIds }, adminExpensePaidAt: null },
    data: { adminExpensePaidAt: new Date(), adminExpenseEntryId: entryId },
  });
}
async function clearAdminExpensePaid(visitIds, entryId) {
  if (!visitIds.length) return;
  await prisma.clinicOpdVisit.updateMany({
    where: { id: { in: visitIds }, OR: [{ adminExpenseEntryId: entryId }, { adminExpenseEntryId: null }] },
    data: { adminExpensePaidAt: null, adminExpenseEntryId: null },
  });
}
const splitFeeIds = (ids) => {
  const arr = Array.isArray(ids) ? ids : [];
  return {
    dbi: arr.filter((id) => String(id).startsWith('dbi-')).map((id) => Number(String(id).slice(4))).filter(Boolean),
    opdv: arr.filter((id) => String(id).startsWith('opdv-')).map((id) => Number(String(id).slice(5))).filter(Boolean),
  };
};

// Items held by pending (not yet posted) Drafts — treated as already taken.
async function getPendingDraftReservations() {
  const drafts = await prisma.accVoucherExpenseDraft.findMany({
    where: { status: 'pending' },
    select: { visitIds: true, consultantFeeItemIds: true, salaryEmpCode: true, salaryMonth: true, salaryYear: true, grnPayments: { select: { grnId: true } } },
  });
  const res = { grnIds: [], visitIds: [], opdDoctorIds: [], antenatalIds: [], adminVisitIds: [], dbiIds: [], salaryKeys: [] };
  for (const d of drafts) {
    res.grnIds.push(...d.grnPayments.map((g) => g.grnId));
    const v = splitVisitIds(d.visitIds);
    res.visitIds.push(...v.old);
    res.opdDoctorIds.push(...v.opd);
    res.antenatalIds.push(...v.ant);
    res.adminVisitIds.push(...v.adm);
    const f = splitFeeIds(d.consultantFeeItemIds);
    res.dbiIds.push(...f.dbi);
    res.opdDoctorIds.push(...f.opdv);
    if (d.salaryEmpCode && d.salaryMonth && d.salaryYear) res.salaryKeys.push(`${d.salaryEmpCode}|${d.salaryMonth}|${d.salaryYear}`);
  }
  return res;
}

const payErr = (msg) => Object.assign(new Error(msg), { status: 409 });

// Surgery/Anesthesia lines (admissionNo set from the admission picker — may
// carry several files, comma-joined): one payee is paid once per file. A
// different payee (surgeon vs anesthetist) on the same file is fine.
// excludeVoucherId — editing a voucher re-saves its own lines, so they don't
// count against themselves.
const splitAdmissionNos = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

// A line covering several files carries each file's own amount (owner,
// 2026-10-27): every file needs one above 0 and they must add up to the
// line's amount. One file (or none) → null, the line's amount is the file's.
function cleanAdmissionAmounts(admissionNo, amounts, total) {
  const files = splitAdmissionNos(admissionNo);
  if (files.length < 2) return null;
  const src = amounts && typeof amounts === 'object' ? amounts : {};
  const out = {};
  for (const no of files) {
    const a = Number(src[no]);
    if (!(a > 0)) throw Object.assign(new Error(`Enter the amount for file ${no}`), { status: 400 });
    out[no] = a;
  }
  const sum = Object.values(out).reduce((s, a) => s + a, 0);
  if (Math.abs(sum - Number(total)) > 0.01) throw Object.assign(new Error(`The files' total (${sum}) does not equal the line amount (${Number(total)})`), { status: 400 });
  return out;
}
// Payee names compared loosely: case, extra spaces and dots / commas /
// hyphens don't count, so "DR ASAD" = "DR. ASAD" = "dr.asad" (server
// request, 2026-12-30: the dot let a second payment through).
const payeeKey = (v) => String(v || '').replace(/[.,\-]/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
const fileAmountOf = (row, no) => {
  const a = row.admissionAmounts && typeof row.admissionAmounts === 'object' ? Number(row.admissionAmounts[no]) : NaN;
  return Number.isFinite(a) ? a : Number(row.amount) || 0;
};

// One doctor is paid once per admission file (Surgery / Anaesthesia lines —
// the only lines that carry an admission #). A posted voucher line OR a
// pending draft counts (server request, 2026-12-30: admission 179404 — draft
// 190 pending, a manual voucher for the same DR ASAD + file passed, then Day
// Close posted the draft too: Rs 6,000 on a Rs 3,000 rate). Hard refuse, no
// "save anyway" (owner). Runs on the direct voucher road and on draft save;
// Day Close only logs (logDayCloseDuplicates).
async function assertSurgeryPaidOnce(entries, { excludeVoucherId, excludeDraftIds } = {}) {
  const wanted = [];
  for (const e of entries) {
    const files = splitAdmissionNos(e.admissionNo);
    if (!files.length || !payeeKey(e.payeeName)) continue;
    files.forEach((no) => wanted.push({ no, payee: String(e.payeeName).trim(), key: `${payeeKey(e.payeeName)}|${no}` }));
  }
  if (!wanted.length) return;

  const seen = new Set();
  for (const w of wanted) {
    if (seen.has(w.key)) throw payErr(`${w.payee}'s payment for file ${w.no} is in this voucher twice`);
    seen.add(w.key);
  }

  // Looked up by file number (payee names are matched below, loosely — a DB
  // equals can't do that).
  const files = [...new Set(wanted.map((w) => w.no))];
  const skipDrafts = (Array.isArray(excludeDraftIds) ? excludeDraftIds : []).map(Number).filter((n) => n > 0);
  const [existing, pending] = await Promise.all([
    prisma.accVoucherExpenseEntry.findMany({
      where: {
        payeeName: { not: null },
        OR: files.map((no) => ({ admissionNo: { contains: no } })),
        ...(excludeVoucherId ? { voucherId: { not: Number(excludeVoucherId) } } : {}),
      },
      select: { payeeName: true, admissionNo: true, voucher: { select: { voucherNo: true } } },
    }),
    prisma.accVoucherExpenseDraft.findMany({
      where: {
        status: 'pending',
        payeeName: { not: null },
        OR: files.map((no) => ({ admissionNo: { contains: no } })),
        ...(skipDrafts.length ? { id: { notIn: skipDrafts } } : {}),
      },
      select: { id: true, payeeName: true, admissionNo: true, amount: true, admissionAmounts: true },
      orderBy: { id: 'asc' },
    }),
  ]);
  const paidIn = new Map();
  existing.forEach((x) => splitAdmissionNos(x.admissionNo).forEach((no) => {
    const k = `${payeeKey(x.payeeName)}|${no}`;
    if (!paidIn.has(k)) paidIn.set(k, { voucherNo: x.voucher?.voucherNo || '' });
  }));
  pending.forEach((d) => splitAdmissionNos(d.admissionNo).forEach((no) => {
    const k = `${payeeKey(d.payeeName)}|${no}`;
    if (!paidIn.has(k)) paidIn.set(k, { draftId: d.id, amount: fileAmountOf(d, no) });
  }));
  const hit = wanted.find((w) => paidIn.has(w.key));
  if (!hit) return;
  const where = paidIn.get(hit.key);
  if (where.draftId) {
    throw payErr(`${hit.payee} already has a pending payment for file ${hit.no} (Rs ${where.amount.toLocaleString('en')}, draft ${where.draftId}) — delete that draft first`);
  }
  throw payErr(`${hit.payee} has already been paid for file ${hit.no} (Voucher ${where.voucherNo})`);
}

// Day Close / Post Now never stops for this (owner: a throw would hold the
// whole day's posting, and some split drafts are meant to post) — it only
// writes one log line per doctor + file that is paid more than once by these
// drafts and the vouchers already posted. Never throws.
async function logDayCloseDuplicates(drafts) {
  try {
    const byKey = new Map();
    for (const d of drafts) {
      if (!payeeKey(d.payeeName)) continue;
      for (const no of splitAdmissionNos(d.admissionNo)) {
        const k = `${payeeKey(d.payeeName)}|${no}`;
        if (!byKey.has(k)) byKey.set(k, { payee: String(d.payeeName).trim(), no, drafts: [], posted: [] });
        byKey.get(k).drafts.push({ id: d.id, amount: fileAmountOf(d, no) });
      }
    }
    if (!byKey.size) return;
    const files = [...new Set([...byKey.values()].map((x) => x.no))];
    const posted = await prisma.accVoucherExpenseEntry.findMany({
      where: { payeeName: { not: null }, OR: files.map((no) => ({ admissionNo: { contains: no } })) },
      select: { payeeName: true, admissionNo: true, amount: true, admissionAmounts: true, voucher: { select: { voucherNo: true } } },
    });
    for (const x of posted) {
      for (const no of splitAdmissionNos(x.admissionNo)) {
        const g = byKey.get(`${payeeKey(x.payeeName)}|${no}`);
        if (g) g.posted.push({ voucherNo: x.voucher?.voucherNo || '', amount: fileAmountOf(x, no) });
      }
    }
    for (const g of byKey.values()) {
      if (g.drafts.length + g.posted.length < 2) continue;
      const total = [...g.drafts, ...g.posted].reduce((s, r) => s + r.amount, 0);
      const already = g.posted.length ? ` already posted ${g.posted.map((p) => p.voucherNo).join(',')}` : '';
      console.warn(`[daycloseduplicate] ${g.payee} file ${g.no} drafts ${g.drafts.map((d) => d.id).join(',')}${already} total ${total}`);
    }
  } catch (err) {
    console.warn('[daycloseduplicate] check failed:', err.message);
  }
}

// One delivery (Parent GRN #) is paid in one go (owner, 2026-11-02): a
// payment that takes some of a delivery's items must take all its still-
// unpaid items of the same book. Items already sitting in a pending draft
// count as covered. Runs when a payment or draft is made — a saved draft
// posting later is never stopped by it.
async function assertWholeDeliveries(grnIds) {
  if (!grnIds.length) return;
  const picked = await prisma.inventoryGRN.findMany({
    where: { id: { in: grnIds } },
    select: { parentCode: true, paymentMode: true },
  });
  const parents = [...new Set(picked.map((g) => g.parentCode).filter(Boolean))];
  if (!parents.length) return;
  const [siblings, drafts] = await Promise.all([
    prisma.inventoryGRN.findMany({
      where: { parentCode: { in: parents }, isPaid: false },
      select: { id: true, code: true, parentCode: true, paymentMode: true },
    }),
    getPendingDraftReservations(),
  ]);
  const covered = new Set([...grnIds, ...drafts.grnIds]);
  const wanted = new Set(picked.map((g) => `${g.parentCode}|${g.paymentMode}`));
  const missing = siblings.filter((g) => wanted.has(`${g.parentCode}|${g.paymentMode}`) && !covered.has(g.id));
  if (missing.length) {
    const parent = missing[0].parentCode;
    const codes = missing.filter((g) => g.parentCode === parent).map((g) => g.code).join(', ');
    throw payErr(`GRN ${parent} is one delivery — include its other items (${codes}) in this payment too`);
  }
}

// Each book pays its own doctor slips (owner, 2026-12-16): the Corporate
// book only panel slips, Cash GL (non-corporate) never a panel slip — the
// same split getConsultantVisits() offers. A Corporate voucher used to take
// cash slips (paid from the wrong book, then gone from Cash GL's list).
// No book given (an internal caller) → not checked.
async function assertVisitsInBook({ opdDoc, oldVisit, antIds, admIds = [] }, entityType) {
  // Administrative Expense is a Cash GL payment only (109).
  if (admIds.length && entityType === 'corporate') {
    throw Object.assign(new Error('Administrative Expense is paid from the Cash GL book only, not Corporate'), { status: 400 });
  }
  if (entityType !== 'corporate' && entityType !== 'non-corporate') return;
  if (!opdDoc.length && !oldVisit.length && !antIds.length) return;
  const panelBook = entityType === 'corporate';
  const isPanel = (t) => String(t || '').trim().toLowerCase() === 'panel';
  const [opdRows, pvRows, antRows] = await Promise.all([
    opdDoc.length ? prisma.clinicOpdVisitDoctor.findMany({ where: { id: { in: opdDoc } }, select: { visit: { select: { serialNo: true, paymentType: true } } } }) : [],
    oldVisit.length ? prisma.patientVisit.findMany({ where: { id: { in: oldVisit } }, select: { serialNo: true, paymentType: true } }) : [],
    antIds.length ? prisma.clinicAntenatal.findMany({ where: { id: { in: antIds } }, select: { serialNo: true, antenatalNo: true, paymentType: true } }) : [],
  ]);
  const wrong = [...new Set([
    ...opdRows.filter((r) => isPanel(r.visit?.paymentType) !== panelBook).map((r) => r.visit?.serialNo),
    ...pvRows.filter((r) => isPanel(r.paymentType) !== panelBook).map((r) => r.serialNo),
    ...antRows.filter((r) => isPanel(r.paymentType) !== panelBook).map((r) => r.serialNo || r.antenatalNo),
  ].map((x) => String(x || '-')))];
  if (!wrong.length) return;
  const list = `${wrong.slice(0, 10).join(', ')}${wrong.length > 10 ? ` (+${wrong.length - 10} more)` : ''}`;
  throw Object.assign(new Error(panelBook
    ? `The Corporate book pays panel slips only — these slips belong to Cash GL; pay them there: ${list}`
    : `These are panel slips — pay them from the Corporate book, not Cash GL: ${list}`), { status: 400 });
}

// Administrative Expense slips (109): each must still be payable — carry an
// admin charge, not yet paid, an active non-panel slip with no Slip Refund.
// The same rules getAdminExpenseSlips() lists by.
async function assertAdminExpensePayable(admIds) {
  if (!admIds.length) return;
  const rows = await prisma.clinicOpdVisit.findMany({
    where: { id: { in: admIds } },
    select: { id: true, serialNo: true, status: true, paymentType: true, refundedAt: true, adminExpenseAmount: true, adminExpensePaidAt: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = admIds.filter((id) => !byId.has(id));
  if (missing.length) throw Object.assign(new Error('Administrative Expense: some slips were not found — reopen the popup and select again'), { status: 400 });
  const paid = rows.filter((r) => r.adminExpensePaidAt);
  if (paid.length) throw payErr(`The Administrative Expense of these slips is already paid: ${paid.map((r) => r.serialNo).slice(0, 10).join(', ')}`);
  const bad = rows.filter((r) => !(Number(r.adminExpenseAmount) >= 1) || r.status !== 'active'
    || String(r.paymentType || '').trim().toLowerCase() === 'panel' || r.refundedAt);
  if (bad.length) throw Object.assign(new Error(`The Administrative Expense of these slips cannot be paid (cancelled / refunded / panel, or no admin charge): ${bad.map((r) => r.serialNo).slice(0, 10).join(', ')}`), { status: 400 });
}

async function assertEntriesPayable(entries, { ignoreDrafts = false, entityType } = {}) {
  const grnIds = [], oldVisit = [], opdDoc = [], antIds = [], admIds = [], dbi = [], utilIds = [], salary = [], maintIds = [];
  for (const e of entries) {
    const amt = Number(e.amount);
    // Minus amounts are allowed on lines that pay nothing (refund /
    // correction, owner's decision 2026-10-13); a line that pays a GRN /
    // visit / fee / salary / utility / maintenance must still be above 0
    // (checked just below).
    if (!Number.isFinite(amt)) throw Object.assign(new Error('Amount is not valid — it cannot be empty'), { status: 400 });
    // A line that pays something (GRN / visit / fee / salary / utility) must
    // carry a real amount. A plain zero line is allowed — e.g. the audit-only
    // line a Cancel Slip's Pending Draft posts (refundVoucher.service tryCreateRefundDraft).
    const paysSomething = (Array.isArray(e.grnIds) && e.grnIds.length) || (Array.isArray(e.visitIds) && e.visitIds.length)
      || (Array.isArray(e.consultantFeeItemIds) && e.consultantFeeItemIds.length) || (Array.isArray(e.utilityBillIds) && e.utilityBillIds.length)
      || (Array.isArray(e.maintenanceIds) && e.maintenanceIds.length)
      || (e.salaryEmpCode && e.salaryMonth && e.salaryYear);
    if (paysSomething && !(amt > 0)) throw Object.assign(new Error('Every line\'s amount must be more than 0'), { status: 400 });
    grnIds.push(...(Array.isArray(e.grnIds) ? e.grnIds.map(Number).filter(Boolean) : []));
    const v = splitVisitIds(e.visitIds); oldVisit.push(...v.old); opdDoc.push(...v.opd); antIds.push(...v.ant); admIds.push(...v.adm);
    const f = splitFeeIds(e.consultantFeeItemIds); dbi.push(...f.dbi); opdDoc.push(...f.opdv);
    utilIds.push(...(Array.isArray(e.utilityBillIds) ? e.utilityBillIds.map(Number).filter(Boolean) : []));
    maintIds.push(...(Array.isArray(e.maintenanceIds) ? e.maintenanceIds.map(Number).filter(Boolean) : []));
    if (e.salaryEmpCode && e.salaryMonth && e.salaryYear) salary.push({ empCode: String(e.salaryEmpCode), salaryMonth: String(e.salaryMonth), salaryYear: String(e.salaryYear) });
  }
  const dup = (arr) => arr.find((x, i) => arr.indexOf(x) !== i);
  if (dup(grnIds) || dup(oldVisit) || dup(opdDoc) || dup(antIds) || dup(admIds) || dup(dbi) || dup(utilIds) || dup(maintIds)) throw payErr('The same item is in this voucher twice');
  await assertVisitsInBook({ opdDoc, oldVisit, antIds, admIds }, entityType);
  await assertAdminExpensePayable(admIds);

  const [paidGrns, paidVisits, paidOpd, paidAnt, paidDbi, paidUtil, paidSalary, paidMaint] = await Promise.all([
    grnIds.length ? prisma.inventoryGRN.findMany({ where: { id: { in: grnIds }, isPaid: true }, select: { code: true } }) : [],
    oldVisit.length ? prisma.patientVisit.findMany({ where: { id: { in: oldVisit }, isPaid: true }, select: { serialNo: true } }) : [],
    opdDoc.length ? prisma.clinicOpdVisitDoctor.findMany({ where: { id: { in: opdDoc }, isPaid: true }, select: { id: true } }) : [],
    antIds.length ? prisma.clinicAntenatal.findMany({ where: { id: { in: antIds }, isPaid: true }, select: { id: true } }) : [],
    dbi.length ? prisma.clinicDischargeBillItem.findMany({ where: { id: { in: dbi }, isPaid: true }, select: { id: true } }) : [],
    utilIds.length ? prisma.utilityActualBill.findMany({ where: { id: { in: utilIds }, isPaid: true }, select: { id: true } }) : [],
    salary.length ? prisma.employeeSalaryPayment.findMany({ where: { OR: salary }, select: { empCode: true, salaryMonth: true, salaryYear: true, voucherNo: true } }) : [],
    maintIds.length ? prisma.inventoryMaintenance.findMany({ where: { id: { in: maintIds }, isPaid: true }, select: { moNumber: true } }) : [],
  ]);
  if (paidGrns.length) throw payErr(`This GRN is already paid: ${paidGrns.map((g) => g.code).join(', ')}`);
  if (paidVisits.length || paidOpd.length || paidAnt.length) throw payErr('Some doctor visit fees are already paid — reopen the popup and select again');
  if (paidDbi.length) throw payErr('Some IPD consultant fees are already paid — reopen the popup and select again');
  if (paidUtil.length) throw payErr('This utility bill is already paid');
  if (paidMaint.length) throw payErr(`This maintenance is already paid: ${paidMaint.map((m) => m.moNumber || '-').join(', ')}`);
  if (paidSalary.length) {
    const p = paidSalary[0];
    throw payErr(`Employee ${p.empCode}'s ${p.salaryMonth}/${p.salaryYear} salary is already paid (Voucher ${p.voucherNo})`);
  }
  await assertWholeDeliveries(grnIds);

  if (!ignoreDrafts) {
    const r = await getPendingDraftReservations();
    const inDraft = grnIds.some((x) => r.grnIds.includes(x)) || oldVisit.some((x) => r.visitIds.includes(x))
      || opdDoc.some((x) => r.opdDoctorIds.includes(x)) || antIds.some((x) => r.antenatalIds.includes(x)) || dbi.some((x) => r.dbiIds.includes(x))
      || admIds.some((x) => r.adminVisitIds.includes(x))
      || salary.some((x) => r.salaryKeys.includes(`${x.empCode}|${x.salaryMonth}|${x.salaryYear}`));
    if (inDraft) throw payErr('A Draft for this payment already exists (not posted yet) — it cannot be paid again');
  }
}

// Marks everything `entries[i]` pays as paid and records it against
// `createdEntries[i]` (same order). Returns nothing; throws on DB errors.
async function markEntriesPaid(entries, createdEntries, voucherNo) {
  await linkGrnPayments(entries, createdEntries);
  await linkConsultantFeeItems(entries, createdEntries);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const v = splitVisitIds(e.visitIds);
    const utilIds = Array.isArray(e.utilityBillIds) ? e.utilityBillIds.map(Number).filter(Boolean) : [];
    const maintIds = Array.isArray(e.maintenanceIds) ? e.maintenanceIds.map(Number).filter(Boolean) : [];
    if (maintIds.length) await prisma.inventoryMaintenance.updateMany({ where: { id: { in: maintIds } }, data: { isPaid: true, paidVoucherEntryId: createdEntries[i].id } });
    if (v.old.length) await prisma.patientVisit.updateMany({ where: { id: { in: v.old } }, data: { isPaid: true } });
    if (v.opd.length) await prisma.clinicOpdVisitDoctor.updateMany({ where: { id: { in: v.opd } }, data: { isPaid: true } });
    // The paid-link rows Consultant Payment History reads (2026-12-21).
    if (v.opd.length) await linkOpdDoctorFees(createdEntries[i].id, v.opd, { scaleTo: onlyOpdFees(e, v) ? createdEntries[i].amount : null });
    if (v.ant.length) await prisma.clinicAntenatal.updateMany({ where: { id: { in: v.ant } }, data: { isPaid: true } });
    await markAdminExpensePaid(v.adm, createdEntries[i].id);
    if (utilIds.length) await prisma.utilityActualBill.updateMany({ where: { id: { in: utilIds } }, data: { isPaid: true, paidVoucherEntryId: createdEntries[i].id } });
    let salary = null;
    if (e.salaryEmpCode && e.salaryMonth && e.salaryYear) {
      salary = { empCode: String(e.salaryEmpCode), month: String(e.salaryMonth), year: String(e.salaryYear) };
      await prisma.employeeSalaryPayment.create({
        data: { empCode: salary.empCode, salaryMonth: salary.month, salaryYear: salary.year, voucherNo },
      });
    }
    if (v.old.length || v.opd.length || v.ant.length || v.adm.length || utilIds.length || maintIds.length || salary) {
      await prisma.accVoucherExpenseEntry.update({
        where: { id: createdEntries[i].id },
        data: { paidRefs: { visitIds: v.old, opdDoctorIds: v.opd, antenatalIds: v.ant, adminExpenseVisitIds: v.adm, utilityBillIds: utilIds, maintenanceIds: maintIds, salary } },
      });
    }
  }
}

// Puts back to unpaid everything one saved voucher line had paid.
async function unmarkEntryPaid(entryId, voucherNo) {
  const entry = await prisma.accVoucherExpenseEntry.findUnique({
    where: { id: Number(entryId) },
    include: { grnPayments: true, consultantFeeItems: true, opdDoctorFeeItems: true },
  });
  if (!entry) return;
  const refs = entry.paidRefs || {};
  const grnIds = entry.grnPayments.map((g) => g.grnId);
  const dbiIds = entry.consultantFeeItems.map((c) => c.dischargeBillItemId);
  const opdFeeIds = entry.opdDoctorFeeItems.map((o) => o.opdVisitDoctorId);
  if (grnIds.length) await prisma.inventoryGRN.updateMany({ where: { id: { in: grnIds } }, data: { isPaid: false } });
  if (dbiIds.length) await prisma.clinicDischargeBillItem.updateMany({ where: { id: { in: dbiIds } }, data: { isPaid: false } });
  const opdIds = [...opdFeeIds, ...(Array.isArray(refs.opdDoctorIds) ? refs.opdDoctorIds : [])];
  if (opdIds.length) await prisma.clinicOpdVisitDoctor.updateMany({ where: { id: { in: opdIds } }, data: { isPaid: false } });
  if (Array.isArray(refs.visitIds) && refs.visitIds.length) await prisma.patientVisit.updateMany({ where: { id: { in: refs.visitIds } }, data: { isPaid: false } });
  if (Array.isArray(refs.antenatalIds) && refs.antenatalIds.length) await prisma.clinicAntenatal.updateMany({ where: { id: { in: refs.antenatalIds } }, data: { isPaid: false } });
  // Admin charges (109): by the slips this line recorded, and by the line id
  // itself — a save that failed before writing paidRefs leaves no mark.
  if (Array.isArray(refs.adminExpenseVisitIds)) await clearAdminExpensePaid(refs.adminExpenseVisitIds.map(Number).filter(Boolean), entry.id);
  await prisma.clinicOpdVisit.updateMany({ where: { adminExpenseEntryId: entry.id }, data: { adminExpensePaidAt: null, adminExpenseEntryId: null } });
  if (Array.isArray(refs.utilityBillIds) && refs.utilityBillIds.length) {
    await prisma.utilityActualBill.updateMany({ where: { id: { in: refs.utilityBillIds } }, data: { isPaid: false, paidVoucherEntryId: null } });
  }
  if (Array.isArray(refs.maintenanceIds) && refs.maintenanceIds.length) {
    await prisma.inventoryMaintenance.updateMany({ where: { id: { in: refs.maintenanceIds } }, data: { isPaid: false, paidVoucherEntryId: null } });
  }
  if (refs.salary?.empCode) {
    await prisma.employeeSalaryPayment.deleteMany({
      where: { empCode: refs.salary.empCode, salaryMonth: refs.salary.month, salaryYear: refs.salary.year, voucherNo },
    });
  }
  // link rows (GRN / consultant / OPD fee) are removed by the entry's cascade delete
}

const entryCreateData = (e) => ({
  mainGlId: Number(e.mainGlId),
  subGlId: Number(e.subGlId),
  mainAccountId: Number(e.mainAccountId),
  subAccountId: e.subAccountId ? Number(e.subAccountId) : null,
  accountCode: e.accountCode,
  accountName: e.accountName,
  payeeName: e.payeeName || null,
  amount: Number(e.amount),
  chequeNo: e.chequeNo || null,
  chequeDate: e.chequeDate ? new Date(e.chequeDate) : null,
  chequeType: e.chequeType || null,
  particulars: e.particulars || null,
  admissionNo: e.admissionNo || null,
  admissionAmounts: cleanAdmissionAmounts(e.admissionNo, e.admissionAmounts, e.amount) ?? undefined,
});

// Confirm on an already-open voucher: add one more line to it.
async function appendVoucherExpenseEntry(voucherId, entry) {
  const voucher = await prisma.accVoucherExpense.findUnique({ where: { id: Number(voucherId) } });
  if (!voucher) throw Object.assign(new Error('Voucher not found'), { status: 404 });
  await assertEntriesPayable([entry], { entityType: voucher.entityType });
  await assertSurgeryPaidOnce([entry]);
  const created = await prisma.accVoucherExpenseEntry.create({ data: { ...entryCreateData(entry), voucherId: voucher.id } });
  try {
    await markEntriesPaid([entry], [created], voucher.voucherNo);
  } catch (err) {
    await unmarkEntryPaid(created.id, voucher.voucherNo).catch(() => {});
    await prisma.accVoucherExpenseEntry.delete({ where: { id: created.id } }).catch(() => {});
    throw err;
  }
  return refreshVoucherTotal(voucher.id);
}

// Remove one confirmed line (before printing): unpay its items, drop it, and
// delete the voucher itself if that was its last line.
async function removeVoucherExpenseEntry(voucherId, entryId) {
  const voucher = await prisma.accVoucherExpense.findUnique({ where: { id: Number(voucherId) }, include: { entries: { select: { id: true } } } });
  if (!voucher) throw Object.assign(new Error('Voucher not found'), { status: 404 });
  if (!voucher.entries.some((e) => e.id === Number(entryId))) throw Object.assign(new Error('This line does not belong to this voucher'), { status: 400 });
  await unmarkEntryPaid(entryId, voucher.voucherNo);
  await prisma.accVoucherExpenseEntry.delete({ where: { id: Number(entryId) } });
  if (voucher.entries.length <= 1) {
    await prisma.accVoucherExpense.delete({ where: { id: voucher.id } });
    return { deleted: true, voucherNo: voucher.voucherNo };
  }
  return refreshVoucherTotal(voucher.id);
}

async function refreshVoucherTotal(voucherId) {
  const entries = await prisma.accVoucherExpenseEntry.findMany({ where: { voucherId: Number(voucherId) }, select: { amount: true } });
  const totalAmount = entries.reduce((s, e) => s + Number(e.amount), 0);
  return prisma.accVoucherExpense.update({ where: { id: Number(voucherId) }, data: { totalAmount }, include: { entries: { orderBy: { id: 'asc' } } } });
}

async function createVoucherExpense({ entityType, mode, bankId, voucherDate, entries }) {
  const voucherType = mode === 'cash' ? 'CASH' : 'BANK';
  if (!Array.isArray(entries) || !entries.length) throw Object.assign(new Error('At least one line is required'), { status: 400 });
  await assertEntriesPayable(entries, { entityType });
  await assertSurgeryPaidOnce(entries);
  const voucherNo = await generateVoucherNo(entityType, voucherDate);
  const totalAmount = entries.reduce((s, e) => s + Number(e.amount), 0);

  const voucher = await prisma.accVoucherExpense.create({
    data: {
      voucherNo, voucherType,
      voucherDate: new Date(voucherDate),
      mode,
      bankId: bankId ? Number(bankId) : null,
      entityType, totalAmount,
      entries: {
        create: entries.map((e) => ({
          mainGlId: Number(e.mainGlId),
          subGlId: Number(e.subGlId),
          mainAccountId: Number(e.mainAccountId),
          subAccountId: e.subAccountId ? Number(e.subAccountId) : null,
          accountCode: e.accountCode,
          accountName: e.accountName,
          payeeName: e.payeeName || null,
          amount: Number(e.amount),
          chequeNo: e.chequeNo || null,
          chequeDate: e.chequeDate ? new Date(e.chequeDate) : null,
          chequeType: e.chequeType || null,
          particulars: e.particulars || null,
          admissionNo: e.admissionNo || null,
          admissionAmounts: cleanAdmissionAmounts(e.admissionNo, e.admissionAmounts, e.amount) ?? undefined,
        })),
      },
    },
    // In id order = the order they were given in; markEntriesPaid pairs the
    // two lists by position (see flashDraftsToVouchers).
    include: { entries: { orderBy: { id: 'asc' } } },
  });

  try {
    await markEntriesPaid(entries, voucher.entries, voucher.voucherNo);
  } catch (err) {
    // Don't leave a half-marked voucher behind — undo and remove it.
    for (const ce of voucher.entries) await unmarkEntryPaid(ce.id, voucher.voucherNo).catch(() => {});
    await prisma.accVoucherExpense.delete({ where: { id: voucher.id } }).catch(() => {});
    throw err;
  }

  return voucher;
}

// IPD Consultant Fee payee type — an entry can carry which Final Bill Const
// Fee rows (ClinicDischargeBillItem) its Amount was summed from (multiple
// admissions picked into one payment); record that link and flip each one
// isPaid so it stops showing as still-owed. `createdEntries` must be in the
// same order as `entries` — a nested `create` gives ids in input order, but
// returns the rows in that order only when asked to (orderBy id).
// itemIds come prefixed ("dbi-123" / "opdv-45") — see getPendingConsultantFees
// for why there are two source tables — so each id is routed to its own
// table's link-record + isPaid flip instead of assuming one shape.
async function linkConsultantFeeItems(entries, createdEntries) {
  for (let i = 0; i < entries.length; i++) {
    const rawIds = Array.isArray(entries[i].consultantFeeItemIds) ? entries[i].consultantFeeItemIds : [];
    if (!rawIds.length) continue;

    const dbiIds = rawIds.filter((id) => String(id).startsWith('dbi-')).map((id) => Number(String(id).slice(4))).filter(Boolean);
    const opdIds = rawIds.filter((id) => String(id).startsWith('opdv-')).map((id) => Number(String(id).slice(5))).filter(Boolean);

    if (dbiIds.length) {
      const items = await prisma.clinicDischargeBillItem.findMany({ where: { id: { in: dbiIds } } });
      await prisma.accVoucherExpenseEntryConsultantFee.createMany({
        data: items.map((it) => ({
          voucherExpenseEntryId: createdEntries[i].id,
          dischargeBillItemId: it.id,
          amount: ipdConsultantFeeOf(it),
        })),
      });
      await prisma.clinicDischargeBillItem.updateMany({ where: { id: { in: dbiIds } }, data: { isPaid: true } });
    }

    if (opdIds.length) {
      await linkOpdDoctorFees(createdEntries[i].id, opdIds, { rule: 'received-share' });
      await prisma.clinicOpdVisitDoctor.updateMany({ where: { id: { in: opdIds } }, data: { isPaid: true } });
    }
  }
}

// OPD doctor fees one voucher line paid, as the link rows Consultant Payment
// History reads for its OPD "Paid" group (server finding, 2026-12-21: the
// Doctor payee popup's "opd-<id>" path marked the lines paid but never wrote
// these rows, so OPD Paid was always 0.00). Ids already linked to this line
// are skipped, so a second call adds nothing.
//   rule 'payable'        — "opd-" ids (Doctor payee popup): the amount the
//                           popup showed and the voucher paid
//                           (opdDoctorLinePayable).
//   rule 'received-share' — "opdv-" ids (IPD Consultant Fee popup): each row's
//                           share of what the visit received, then the
//                           doctor/sub-dept fee split — this path's rule, kept.
//   scaleTo — the voucher line's own amount when it paid nothing but these
//   lines: the rows are scaled to add up to exactly that (an amount edited by
//   hand, or rates changed since).
async function linkOpdDoctorFees(entryId, opdVisitDoctorIds, { rule = 'payable', scaleTo = null } = {}) {
  const ids = [...new Set((opdVisitDoctorIds || []).map(Number).filter(Boolean))];
  if (!entryId || !ids.length) return;
  const already = await prisma.accVoucherExpenseEntryOpdDoctorFee.findMany({
    where: { voucherExpenseEntryId: Number(entryId), opdVisitDoctorId: { in: ids } }, select: { opdVisitDoctorId: true },
  });
  const linked = new Set(already.map((l) => l.opdVisitDoctorId));
  const rows = await prisma.clinicOpdVisitDoctor.findMany({
    where: { id: { in: ids.filter((id) => !linked.has(id)) } },
    include: {
      doctor: { select: { name: true } },
      subDept: { select: { name: true } },
      visit: { select: { receive: true, discount: true, doctors: { select: { amount: true } } } },
    },
  });
  if (!rows.length) return;

  let amounts;
  if (rule === 'received-share') {
    // r.amount is each test's gross listed rate — discount applies at the
    // whole-visit level, not per test. Each row gets its proportional share
    // of what the visit really received: (row gross ÷ visit gross) × receive.
    const links = await prisma.clinicDoctorSubDept.findMany({
      where: { OR: rows.map((r) => ({ doctorId: r.doctorId, subDeptId: r.subDeptId })) },
    });
    const linkByKey = new Map(links.map((l) => [`${l.doctorId}-${l.subDeptId}`, l]));
    amounts = rows.map((r) => {
      const link = linkByKey.get(`${r.doctorId}-${r.subDeptId}`);
      const grossTotal = r.visit.doctors.reduce((t, x) => t + (Number(x.amount) || 0), 0);
      const receive = Number(r.visit.receive) || 0;
      const receivedShare = grossTotal > 0 ? (Number(r.amount) || 0) / grossTotal * receive : 0;
      return link ? clinicSvc.calcFeeSplit(receivedShare, link.paymentType, link.normalFees).doctorFee : 0;
    });
  } else {
    const rateRows = await clinicSvc.getDoctorSubDeptRates();
    const lookups = new Map();
    amounts = rows.map((r) => {
      const name = r.doctor?.name || '';
      if (!lookups.has(name)) lookups.set(name, doctorRateLookup(rateRows, name).rateFor);
      const feeTotal = r.visit.doctors.reduce((t, x) => t + (Number(x.amount) || 0), 0);
      return opdDoctorLinePayable(
        { amount: r.amount, feeTotal, discount: r.visit.discount, panelPercent: r.panelPercent, subDeptName: r.subDept?.name || '' },
        lookups.get(name),
      ).payableAmount;
    });
  }

  const target = scaleTo == null ? null : Math.round(Number(scaleTo) * 100) / 100;
  if (target != null && target > 0 && already.length === 0) amounts = scaleAmountsTo(amounts, target);

  await prisma.accVoucherExpenseEntryOpdDoctorFee.createMany({
    data: rows.map((r, k) => ({ voucherExpenseEntryId: Number(entryId), opdVisitDoctorId: r.id, amount: amounts[k] })),
  });
}

// Amounts scaled to add up to exactly `target` (2 decimals): in proportion to
// themselves, or equally when they are all 0; the rounding left-over goes on
// the largest row.
function scaleAmountsTo(amounts, target) {
  const sum = amounts.reduce((t, a) => t + (Number(a) || 0), 0);
  if (Math.abs(sum - target) < 0.005) return amounts;
  const scaled = amounts.map((a) => Math.round((sum > 0 ? (Number(a) || 0) / sum : 1 / amounts.length) * target * 100) / 100);
  const diff = Math.round((target - scaled.reduce((t, a) => t + a, 0)) * 100) / 100;
  if (diff) {
    const k = scaled.indexOf(Math.max(...scaled));
    scaled[k] = Math.round((scaled[k] + diff) * 100) / 100;
  }
  return scaled;
}

// Supplier/GRN payment picker — same idea as linkConsultantFeeItems above,
// against InventoryGRN this time (see migration 015). Records exactly which
// voucher entry paid which GRN(s), at each GRN's own totalAmount, then flips
// isPaid so it stops showing as still-owed. Before this, the picker only
// ever bulk-flipped isPaid with no link back to the voucher — see
// getSupplierPaymentHistory's "Paid" side for why that mattered.
async function linkGrnPayments(entries, createdEntries) {
  for (let i = 0; i < entries.length; i++) {
    const grnIds = Array.isArray(entries[i].grnIds) ? entries[i].grnIds.map(Number).filter(Boolean) : [];
    if (!grnIds.length) continue;

    const grns = await prisma.inventoryGRN.findMany({ where: { id: { in: grnIds } } });
    await prisma.accVoucherExpenseEntryGrn.createMany({
      data: grns.map((g) => ({
        voucherExpenseEntryId: createdEntries[i].id,
        grnId: g.id,
        amount: Number(g.totalAmount) || 0,
      })),
    });
    await prisma.inventoryGRN.updateMany({ where: { id: { in: grnIds } }, data: { isPaid: true } });
  }
}

// Voucher Expense's Voucher # search (owner, 2026-11-03): every voucher of
// the book, newest first, with its lines' Main GL names but not the lines
// themselves — the one picked is then loaded in full (Voucher Reprint's
// search).
async function listVoucherExpenseNumbers(entityType) {
  const rows = await prisma.$queryRaw`
    SELECT v.id, v."voucherNo", v."voucherType", v."voucherDate", v.mode,
           COUNT(e.id)::int AS "lineCount", COALESCE(SUM(e.amount), 0) AS total,
           COALESCE(string_agg(DISTINCT mg.name, ', '), '') AS "mainGl"
    FROM "AccVoucherExpense" v
    LEFT JOIN "AccVoucherExpenseEntry" e ON e."voucherId" = v.id
    LEFT JOIN "AccMainGL" mg ON mg.id = e."mainGlId"
    WHERE v."entityType" = ${entityType}
    GROUP BY v.id
    ORDER BY v."voucherDate" DESC, v."voucherNo" DESC
  `;
  return rows.map((r) => ({ ...r, total: Number(r.total) }));
}

async function getVoucherExpenses(entityType) {
  return prisma.accVoucherExpense.findMany({
    where: { entityType },
    include: { entries: true },
    orderBy: { createdAt: 'desc' },
  });
}

// Voucher # embeds its date (VE-YYYYMMDD-NNN) and generateVoucherNo scopes
// the running count to that same date — so changing the Voucher Date on edit
// must re-slot the voucher under its new date's next free number, exactly as
// if it had been created there in the first place (e.g. edit to a date that
// already has 6 vouchers → this one becomes #7). Only regenerates when the
// date-part actually changed; saving mode/bank/entries with the date left
// alone keeps the existing number, so it isn't reassigned on every edit.
async function updateVoucherExpense(id, { mode, bankId, voucherDate, entries }) {
  const existing = await prisma.accVoucherExpense.findUnique({ where: { id: Number(id) }, include: { entries: true } });
  if (!existing) throw Object.assign(new Error('Voucher not found'), { status: 404 });
  if (!Array.isArray(entries) || entries.length === 0) {
    throw Object.assign(new Error('At least one entry is required'), { status: 400 });
  }
  await assertSurgeryPaidOnce(entries, { excludeVoucherId: existing.id });

  // Lines are matched to the saved ones by their id (owner, 2026-11-03). A
  // kept line is updated in place, so whatever it paid (GRN, salary, fees,
  // maintenance, utility…) stays linked to it; a dropped line puts its items
  // back to unpaid, as removing a line does; a new line is checked and marks
  // its items paid, as Confirm does. Every line used to be deleted and
  // created again, which lost all those links but the consultant fees'.
  const savedIds = new Set(existing.entries.map((e) => e.id));
  const isKept = (e) => e.id != null && savedIds.has(Number(e.id));
  const kept = entries.filter(isKept);
  const added = entries.filter((e) => !isKept(e));
  const keptIds = new Set(kept.map((e) => Number(e.id)));
  const dropped = existing.entries.filter((e) => !keptIds.has(e.id));
  if (added.length) await assertEntriesPayable(added, { entityType: existing.entityType });

  const voucherType = mode === 'cash' ? 'CASH' : 'BANK';
  const totalAmount = entries.reduce((s, e) => s + Number(e.amount), 0);

  const dateKey = (d) => {
    const dt = new Date(d);
    return `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`;
  };
  const dateChanged = dateKey(voucherDate) !== dateKey(existing.voucherDate);
  const voucherNo = dateChanged
    ? await generateVoucherNo(existing.entityType, voucherDate)
    : existing.voucherNo;

  for (const e of dropped) await unmarkEntryPaid(e.id, existing.voucherNo);
  if (dropped.length) await prisma.accVoucherExpenseEntry.deleteMany({ where: { id: { in: dropped.map((e) => e.id) } } });

  for (const e of kept) {
    await prisma.accVoucherExpenseEntry.update({ where: { id: Number(e.id) }, data: entryCreateData(e) });
  }

  // A new number (date changed) carries the kept lines' salary months along.
  if (voucherNo !== existing.voucherNo) {
    const salaries = existing.entries
      .filter((e) => keptIds.has(e.id))
      .map((e) => e.paidRefs?.salary)
      .filter((sal) => sal?.empCode);
    for (const sal of salaries) {
      await prisma.employeeSalaryPayment.updateMany({
        where: { empCode: sal.empCode, salaryMonth: sal.month, salaryYear: sal.year, voucherNo: existing.voucherNo },
        data: { voucherNo },
      });
    }
  }

  await prisma.accVoucherExpense.update({
    where: { id: existing.id },
    data: {
      voucherNo,
      voucherType,
      voucherDate: new Date(voucherDate),
      mode,
      bankId: bankId ? Number(bankId) : null,
      totalAmount,
    },
  });

  if (added.length) {
    const created = [];
    for (const e of added) {
      created.push(await prisma.accVoucherExpenseEntry.create({ data: { ...entryCreateData(e), voucherId: existing.id } }));
    }
    try {
      await markEntriesPaid(added, created, voucherNo);
    } catch (err) {
      for (const c of created) {
        await unmarkEntryPaid(c.id, voucherNo).catch(() => {});
        await prisma.accVoucherExpenseEntry.delete({ where: { id: c.id } }).catch(() => {});
      }
      throw err;
    }
  }

  return prisma.accVoucherExpense.findUnique({ where: { id: existing.id }, include: { entries: { orderBy: { id: 'asc' } } } });
}

async function deleteVoucherExpense(id) {
  const voucher = await prisma.accVoucherExpense.findUnique({ where: { id: Number(id) }, include: { entries: { select: { id: true } } } });
  if (!voucher) throw Object.assign(new Error('Voucher not found'), { status: 404 });
  // Put back to unpaid EVERYTHING each line had paid — GRNs, IPD/OPD
  // consultant fees, doctor visits, utility bills and the salary month
  // (previously salary/visits stayed "paid" forever after a delete).
  for (const e of voucher.entries) await unmarkEntryPaid(e.id, voucher.voucherNo);
  // Older vouchers (before paidRefs existed) only had GRN/consultant links;
  // salary rows were linked by voucher number alone — clear those too, but
  // only when no OTHER voucher (the other book) carries the same number.
  const sameNo = await prisma.accVoucherExpense.count({ where: { voucherNo: voucher.voucherNo } });
  if (sameNo === 1) await prisma.employeeSalaryPayment.deleteMany({ where: { voucherNo: voucher.voucherNo } });
  if (sameNo === 1) await prisma.clinicAdmissionDiscountRefund.deleteMany({ where: { voucherNo: voucher.voucherNo } });
  // AccVoucherExpenseEntry (and its children) cascade-delete automatically
  await prisma.accVoucherExpense.delete({ where: { id: Number(id) } });
  return { deleted: true, id: Number(id) };
}

async function getIncomeCategories(entityType) {
  return prisma.accIncomeCategory.findMany({ where: { entityType }, orderBy: { id: 'asc' } });
}

async function createIncomeCategory({ name, entityType }) {
  return prisma.accIncomeCategory.create({ data: { name: name.trim(), entityType } });
}

async function updateIncomeCategory(id, { name }) {
  return prisma.accIncomeCategory.update({ where: { id: Number(id) }, data: { name: name.trim() } });
}

async function deleteIncomeCategory(id) {
  return prisma.accIncomeCategory.delete({ where: { id: Number(id) } });
}

function normDoctorRateName(s) {
  return String(s || '').toLowerCase().replace(/[-._]/g, ' ').replace(/\s+/g, ' ').trim();
}

// One doctor's fee-share rates by sub-department name (Clinic → Doctors →
// Sub-Department Rates), as the Doctor payee popup reads them: the sub-dept's
// own row, else the doctor's first row.
function doctorRateLookup(rateRows, doctorName) {
  const dk = normDoctorRateName(doctorName);
  const bySubDept = {};
  let firstRate = null;
  for (const r of rateRows) {
    if (normDoctorRateName(r.doctorName) !== dk) continue;
    const sk = normDoctorRateName(r.subDeptName);
    if (!bySubDept[sk]) bySubDept[sk] = r;
    if (!firstRate) firstRate = r;
  }
  return { bySubDept, firstRate, rateFor: (subDeptName) => bySubDept[normDoctorRateName(subDeptName)] || firstRate };
}

// What one OPD doctor line pays the doctor — the amount the Doctor payee
// popup shows and the voucher pays. The line's gross less its share of the
// slip's discount (opdDoctorFeeReceived); a panel line saved with the
// doctor's Panel % (migration 108) is paid by it, any other line by the Sub
// Dept Normal Fees rule. Shared with the paid-link rows (linkOpdDoctorFees)
// so Consultant Payment History shows what was really paid (2026-12-21).
function opdDoctorLinePayable({ amount, feeTotal, discount, panelPercent, subDeptName }, rateFor) {
  const received = clinicSvc.opdDoctorFeeReceived(amount, feeTotal, discount);
  const rate = panelPercent != null && Number(panelPercent) > 0
    ? { paymentType: 'percent', normalFees: Number(panelPercent) }
    : rateFor(subDeptName);
  const hasRate = !!(rate && rate.normalFees);
  const payableAmount = Math.round(hasRate
    ? (rate.paymentType === 'percent' ? received * rate.normalFees / 100 : rate.normalFees)
    : received);
  return { received, rate, hasRate, payableAmount };
}

// Administrative Expense (owner, 2026-12-17; migration 109). The doctor-master
// payee "ADMINSTRATIVE EXP" (ClinicDoctor.adminExpensePayee) is not a real
// doctor: its popup lists every slip's unpaid admin charge, all doctors
// together, each at the amount the slip charged. Cash GL only. Left out:
// cancelled slips, Slip Refunds, panel slips, charges already paid or held
// in a pending Draft. Ultrasound slips are in. Ids are "adm-<slip id>".
async function getAdminExpenseSlips(dateFrom, dateTo, entityType) {
  if (entityType === 'corporate') return [];
  const draftRes = await getPendingDraftReservations();
  const where = {
    adminExpenseAmount: { gte: 1 },
    adminExpensePaidAt: null,
    status: 'active',
    refundedAt: null,
    NOT: { paymentType: { equals: 'panel', mode: 'insensitive' } },
    ...(draftRes.adminVisitIds.length ? { id: { notIn: draftRes.adminVisitIds } } : {}),
  };
  if (dateFrom || dateTo) {
    where.createdAt = {
      ...(dateFrom ? { gte: new Date(dateFrom + 'T00:00:00+05:00') } : {}),
      ...(dateTo ? { lte: new Date(dateTo + 'T23:59:59.999+05:00') } : {}),
    };
  }
  const slips = await prisma.clinicOpdVisit.findMany({
    where,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true, serialNo: true, patientName: true, department: true, paymentType: true, createdAt: true, adminExpenseAmount: true,
      doctors: { select: { doctor: { select: { name: true, administrativeExpenseEnabled: true } } } },
    },
  });
  return slips.map((s) => {
    const pkt = new Date(new Date(s.createdAt).getTime() + 5 * 60 * 60 * 1000);
    const amount = Number(s.adminExpenseAmount) || 0;
    const adminDocs = s.doctors.filter((d) => d.doctor?.administrativeExpenseEnabled).map((d) => d.doctor.name);
    const doctorName = [...new Set(adminDocs.length ? adminDocs : s.doctors.map((d) => d.doctor?.name).filter(Boolean))].join(', ');
    return {
      id: `adm-${s.id}`,
      serialNo: s.serialNo,
      visitDate: pkt.toISOString().slice(0, 10),
      visitTime: `${String(pkt.getUTCHours()).padStart(2, '0')}:${String(pkt.getUTCMinutes()).padStart(2, '0')}`,
      patientName: s.patientName,
      subDepartment: s.department,
      doctorName,
      paymentType: s.paymentType,
      received: amount, payableAmount: amount, hasRate: false, ratePercent: null,
      adminExpense: true,
    };
  });
}

async function getConsultantVisits(doctorName, dateFrom, dateTo, entityType) {
  // "ADMINSTRATIVE EXP" (109) pays the slips' admin charges, not doctor visits.
  const adminPayee = await prisma.clinicDoctor.findFirst({
    where: { adminExpensePayee: true, name: { equals: String(doctorName || '').trim(), mode: 'insensitive' } },
    select: { id: true },
  });
  if (adminPayee) return getAdminExpenseSlips(dateFrom, dateTo, entityType);

  // Each book pays its own slips (owner, 2026-12-16): Cash GL (non-corporate)
  // lists every slip except panel — unchanged — and the Corporate book lists
  // ONLY panel slips (OPD + Antenatal), whose money comes from the panel
  // company. It used to get the Cash GL list too, so cash slips were paid
  // from Corporate and panel slips from nowhere. The old software's panel
  // visits (PatientVisit) are not offered in Corporate: their Received is 0,
  // so their fee is unknown, and they belong to the old software.
  // assertEntriesPayable() holds the same rule on save.
  // Items already sitting in a pending (not yet posted) Draft are reserved —
  // offering them again here would let them be paid twice.
  const draftRes = await getPendingDraftReservations();
  const panelBook = entityType === 'corporate';
  const where = { doctor: doctorName, isPaid: false, paymentType: { not: 'Panel' }, ...(draftRes.visitIds.length ? { id: { notIn: draftRes.visitIds } } : {}) };
  if (dateFrom) where.visitDate = { ...(where.visitDate || {}), gte: new Date(dateFrom) };
  if (dateTo)   where.visitDate = { ...(where.visitDate || {}), lte: new Date(dateTo) };

  // Older visits live on PatientVisit (the legacy bulk-imported table above);
  // newer ones are recorded per-doctor on ClinicOpdVisitDoctor against a live
  // ClinicOpdVisit — both feed this same payable-visits list so a consultant's
  // pending fee voucher covers visits from either source.
  const opdVisitWhere = {
    isPaid: false,
    ...(draftRes.opdDoctorIds.length ? { id: { notIn: draftRes.opdDoctorIds } } : {}),
    doctor: { name: { equals: doctorName, mode: 'insensitive' } },
    // A slip adjusted into the admission with nothing taken at the counter
    // (owner, 2026-12-05): its fee is settled in the admission, so it is not
    // paid again here. Adjusted slips that did take money (receive > 0) and
    // admitted-but-not-adjusted slips stay. IPD fees are not from this list
    // (getPendingConsultantFees). The date bounds below spread this object,
    // so the NOT stays.
    visit: { status: 'active', NOT: { adjustPayment: true, receive: 0 } },
  };
  if (dateFrom) {
    const from = new Date(dateFrom + 'T00:00:00+05:00');
    opdVisitWhere.visit = { ...opdVisitWhere.visit, createdAt: { ...(opdVisitWhere.visit.createdAt || {}), gte: from } };
  }
  if (dateTo) {
    const to = new Date(dateTo + 'T23:59:59+05:00');
    opdVisitWhere.visit = { ...opdVisitWhere.visit, createdAt: { ...(opdVisitWhere.visit.createdAt || {}), lte: to } };
  }

  // Antenatal registrations under this doctor (underTreatmentId), paid at the
  // doctor's rate like an OPD visit. Panel registrations are billed to the
  // panel, so not paid here.
  const antenatalDoctor = await prisma.clinicDoctor.findFirst({ where: { name: { equals: doctorName, mode: 'insensitive' } }, select: { id: true } });
  const antenatalWhere = {
    underTreatmentId: antenatalDoctor?.id ?? -1,
    isPaid: false,
    paymentType: panelBook ? { equals: 'panel', mode: 'insensitive' } : { not: 'panel' },
    status: { not: 'cancelled' },
    amount: { gt: 0 },
    ...(draftRes.antenatalIds.length ? { id: { notIn: draftRes.antenatalIds } } : {}),
  };
  if (dateFrom) antenatalWhere.registrationDate = { ...(antenatalWhere.registrationDate || {}), gte: new Date(dateFrom) };
  if (dateTo)   antenatalWhere.registrationDate = { ...(antenatalWhere.registrationDate || {}), lte: new Date(dateTo) };

  const [visits, opdDoctorRows, antenatalRows, rateRows] = await Promise.all([
    panelBook ? [] : prisma.patientVisit.findMany({
      where,
      orderBy: [{ visitDate: 'asc' }, { visitTime: 'asc' }],
      select: { id: true, serialNo: true, visitDate: true, visitTime: true, patientName: true, subDepartment: true, paymentType: true, received: true },
    }),
    prisma.clinicOpdVisitDoctor.findMany({
      where: opdVisitWhere,
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, amount: true, panelPercent: true,
        subDept: { select: { name: true } },
        visit: { select: { serialNo: true, patientName: true, paymentType: true, createdAt: true, discount: true, doctors: { select: { amount: true } } } },
      },
    }),
    prisma.clinicAntenatal.findMany({
      where: antenatalWhere,
      orderBy: [{ registrationDate: 'asc' }, { id: 'asc' }],
      select: { id: true, serialNo: true, antenatalNo: true, registrationDate: true, patientName: true, paymentType: true, amount: true, createdAt: true },
    }),
    // Same doctor/sub-department fee-share table the Consultant Wise Report
    // uses (Clinic → Doctors → Sub-Department Rates) — reused here so the
    // voucher amount matches that report instead of paying out the full
    // patient-collected amount.
    clinicSvc.getDoctorSubDeptRates(),
  ]);

  const { bySubDept, firstRate, rateFor } = doctorRateLookup(rateRows, doctorName);

  const oldRows = visits.map((v) => {
    const received = Number(v.received || 0);
    const rate = bySubDept[normDoctorRateName(v.subDepartment)] || firstRate;
    const hasRate = !!(rate && rate.normalFees);
    const payableAmount = Math.round(hasRate
      ? (rate.paymentType === 'percent' ? received * rate.normalFees / 100 : rate.normalFees)
      : received);
    return { ...v, received, payableAmount, hasRate, ratePercent: hasRate && rate.paymentType === 'percent' ? rate.normalFees : null };
  });

  const newRows = opdDoctorRows.filter((d) => (String(d.visit.paymentType || '').toLowerCase() === 'panel') === panelBook).map((d) => {
    // d.amount is the test's gross listed rate; the slip's discount comes off
    // the doctors' fees only, not the admin charge in the slip total. A slip
    // with several fee rows shares it in rate ratio, as the Patients List does.
    // Same helper the Consultant Statement uses (clinic.service.js).
    const feeTotal = d.visit.doctors.reduce((s, x) => s + Number(x.amount || 0), 0);
    const subDept = d.subDept?.name || '';
    // Panel % line / Sub Dept Normal Fees rule — opdDoctorLinePayable.
    const { received, rate, hasRate, payableAmount } = opdDoctorLinePayable(
      { amount: d.amount, feeTotal, discount: d.visit.discount, panelPercent: d.panelPercent, subDeptName: subDept }, rateFor);
    // PKT clock read off the shifted time with getUTC*, sent as a plain day
    // ("2026-11-19") like the legacy rows — a UTC-tagged Date got +5h again
    // in the browser, so slips after 7 PM showed the next day (server fix,
    // 2026-11-21).
    const pkt = new Date(new Date(d.visit.createdAt).getTime() + 5 * 60 * 60 * 1000);
    return {
      id: `opd-${d.id}`,
      serialNo: d.visit.serialNo,
      visitDate: pkt.toISOString().slice(0, 10),
      visitTime: `${String(pkt.getUTCHours()).padStart(2, '0')}:${String(pkt.getUTCMinutes()).padStart(2, '0')}`,
      patientName: d.visit.patientName,
      subDepartment: subDept,
      paymentType: d.visit.paymentType,
      received, payableAmount, hasRate,
      ratePercent: hasRate && rate.paymentType === 'percent' ? rate.normalFees : null,
    };
  });

  const antRows = antenatalRows.map((a) => {
    const amount = Number(a.amount || 0);
    // The sub-department isn't named exactly "Antenatal" (e.g. "ANTENATAL REG FEE").
    const antKey = Object.keys(bySubDept).find((k) => k.includes('antenatal'));
    const rate = (antKey && bySubDept[antKey]) || firstRate;
    const hasRate = !!(rate && rate.normalFees);
    const payableAmount = Math.round(hasRate
      ? (rate.paymentType === 'percent' ? amount * rate.normalFees / 100 : rate.normalFees)
      : amount);
    const pkt = new Date(new Date(a.createdAt).getTime() + 5 * 60 * 60 * 1000);
    return {
      id: `ant-${a.id}`,
      serialNo: a.serialNo || a.antenatalNo,
      visitDate: a.registrationDate,
      visitTime: `${String(pkt.getUTCHours()).padStart(2, '0')}:${String(pkt.getUTCMinutes()).padStart(2, '0')}`,
      patientName: a.patientName,
      subDepartment: 'Antenatal',
      paymentType: a.paymentType,
      received: amount, payableAmount, hasRate,
      ratePercent: hasRate && rate.paymentType === 'percent' ? rate.normalFees : null,
    };
  });

  return [...oldRows, ...newRows, ...antRows];
}

// Inventory Maintenance jobs back from repair (completed / discarded) with an
// Actual Cost, not yet paid — payable to the supplier from Non-Corporate
// Voucher Expense, listed in the same Vendors popup as the GRNs.
async function getSupplierMaintenance(supplierId, entityType) {
  if (entityType && entityType !== 'non-corporate') return [];
  return prisma.inventoryMaintenance.findMany({
    where: { supplierId: Number(supplierId), isPaid: false, status: { not: 'in_repair' }, actualCost: { gt: 0 } },
    include: { item: { select: { name: true } } },
    orderBy: [{ receivedDate: 'desc' }, { date: 'desc' }],
  });
}

async function getSupplierGRNs(supplierId, entityType) {
  const draftRes = await getPendingDraftReservations();
  return prisma.inventoryGRN.findMany({
    where: {
      supplierId: Number(supplierId),
      isPaid: false,
      ...(draftRes.grnIds.length ? { id: { notIn: draftRes.grnIds } } : {}),
      paymentMode: entityType === 'corporate' ? 'panel' : 'cash',
    },
    include: { item: { select: { name: true } } },
    orderBy: { receivedDate: 'desc' },
  });
}

// ── Voucher Income ────────────────────────────────────────────────────────────

async function generateIncomeVoucherNo(entityType, voucherDate) {
  const d = new Date(voucherDate);
  const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const prefix = `VI-${dateStr}`;
  const count = await prisma.accVoucherIncome.count({ where: { voucherNo: { startsWith: prefix }, entityType } });
  return `${prefix}-${String(count + 1).padStart(3, '0')}`;
}

async function createVoucherIncome({ entityType, mode, bankId, voucherDate, entries }) {
  const voucherType = mode === 'cash' ? 'CASH' : mode === 'card' ? 'CARD' : 'BANK';
  const voucherNo = await generateIncomeVoucherNo(entityType, voucherDate);
  const totalAmount = entries.reduce((s, e) => s + Number(e.amount), 0);
  return prisma.accVoucherIncome.create({
    data: {
      voucherNo, voucherType,
      voucherDate: new Date(voucherDate),
      mode,
      bankId: bankId ? Number(bankId) : null,
      entityType, totalAmount,
      entries: {
        create: entries.map((e) => ({
          incomeCategoryId:   e.incomeCategoryId ? Number(e.incomeCategoryId) : null,
          incomeCategoryName: e.incomeCategoryName || null,
          amount:             Number(e.amount),
          particulars:        e.particulars || null,
        })),
      },
    },
    include: { entries: true },
  });
}

// Reports > GL Balance Report — all 5 Report Types (Summary, Summary Sub,
// Detail Voucher, Detail Summary, Account Level Summary) come off the same
// Main GL > Sub GL > Payee tree; the type just controls how deep it renders
// and whether individual vouchers stay separate or get summed per payee.
// There is no per-payee "Account" row in this chart of accounts (see the
// Payee Name filter's own comment above) — Payee Name is the leaf, always.
async function getGLBalanceReport({ entityType, mainGlId, subGlId, mainAccountId, subAccountId, payeeName, dateFrom, dateTo, reportType }) {
  const voucherFilter = { entityType };
  if (dateFrom || dateTo) {
    voucherFilter.voucherDate = {};
    if (dateFrom) voucherFilter.voucherDate.gte = new Date(dateFrom);
    if (dateTo) voucherFilter.voucherDate.lte = new Date(dateTo + 'T23:59:59');
  }
  const entryWhere = { voucher: voucherFilter };
  if (mainGlId) entryWhere.mainGlId = Number(mainGlId);
  if (subGlId) entryWhere.subGlId = Number(subGlId);
  if (mainAccountId) entryWhere.mainAccountId = Number(mainAccountId);
  if (subAccountId) entryWhere.subAccountId = Number(subAccountId);
  if (payeeName) entryWhere.payeeName = payeeName;

  const entries = await prisma.accVoucherExpenseEntry.findMany({
    where: entryWhere,
    include: { voucher: { select: { voucherNo: true, voucherDate: true } } },
    orderBy: { id: 'asc' },
  });
  if (!entries.length) return { reportType, groups: [], grandTotal: 0 };

  const mainGlIds = [...new Set(entries.map((e) => e.mainGlId))];
  const subGlIdsAll = [...new Set(entries.map((e) => e.subGlId))];
  const [mainGLs, subGLs] = await Promise.all([
    prisma.accMainGL.findMany({ where: { id: { in: mainGlIds } } }),
    prisma.accSubGL.findMany({ where: { id: { in: subGlIdsAll } } }),
  ]);
  const mainGlById = new Map(mainGLs.map((g) => [g.id, g]));
  const subGlById = new Map(subGLs.map((g) => [g.id, g]));

  const wantsSubGl = reportType !== 'Summary';
  const wantsPayeeRows = ['Detail Voucher', 'Detail Summary', 'Account Level Summary'].includes(reportType);
  const wantsVoucherRows = reportType === 'Detail Voucher';

  // Main GL -> Sub GL -> payeeName, each level's Map preserves first-seen
  // (i.e. chronological voucher) order, which Account Level Summary then
  // re-sorts at the payee level only.
  const mainMap = new Map();
  for (const e of entries) {
    const amt = Number(e.amount);
    if (!mainMap.has(e.mainGlId)) mainMap.set(e.mainGlId, { total: 0, subMap: new Map() });
    const mg = mainMap.get(e.mainGlId);
    mg.total += amt;
    if (!wantsSubGl) continue;

    if (!mg.subMap.has(e.subGlId)) mg.subMap.set(e.subGlId, { total: 0, payeeMap: new Map() });
    const sg = mg.subMap.get(e.subGlId);
    sg.total += amt;
    if (!wantsPayeeRows) continue;

    const key = e.payeeName || '(no name)';
    if (!sg.payeeMap.has(key)) sg.payeeMap.set(key, { total: 0, rows: [] });
    const p = sg.payeeMap.get(key);
    p.total += amt;
    if (wantsVoucherRows) {
      p.rows.push({
        payeeName: e.payeeName || '',
        voucherNo: e.voucher.voucherNo,
        voucherDate: e.voucher.voucherDate,
        chequeNo: e.chequeNo || '',
        amount: amt,
      });
    }
  }

  const groups = [...mainMap.entries()].map(([mgId, mg]) => {
    const glInfo = mainGlById.get(mgId);
    let subGroups = [];
    if (wantsSubGl) {
      subGroups = [...mg.subMap.entries()].map(([sgId, sg]) => {
        const sgInfo = subGlById.get(sgId);
        let payeeRows = [];
        if (wantsPayeeRows) {
          payeeRows = [...sg.payeeMap.entries()].map(([name, p]) => ({
            payeeName: name, amount: p.total, rows: p.rows,
          }));
          if (reportType === 'Account Level Summary') {
            payeeRows.sort((a, b) => a.payeeName.localeCompare(b.payeeName));
          }
        }
        return { code: sgInfo?.code || '', name: sgInfo?.name || '', total: sg.total, payeeRows };
      });
    }
    return { code: glInfo?.code || '', name: glInfo?.name || '', total: mg.total, subGroups };
  });

  const grandTotal = groups.reduce((s, g) => s + g.total, 0);
  return { reportType, groups, grandTotal };
}

// Reports > GL Balance Report's 5th filter (Payee Name) — the chart of
// accounts has no per-payee code (see e.g. every Salary entry sharing one
// Sub Account, distinguished only by payeeName), so instead of a formal
// lookup table this just surfaces every distinct payeeName actually used in
// this entityType's Expense vouchers.
async function getDistinctPayeeNames(entityType) {
  const rows = await prisma.accVoucherExpenseEntry.findMany({
    where: { payeeName: { not: null }, voucher: { entityType } },
    select: { payeeName: true },
    distinct: ['payeeName'],
    orderBy: { payeeName: 'asc' },
  });
  return rows.map((r) => r.payeeName).filter(Boolean);
}

// Reports > Consultant Payment History — two status groups (Un-Paid/Payable,
// Paid), each broken down by consultant. Un-Paid never has a real voucher
// (nothing to pay it with yet), so per explicit decision it's exempt from
// the Voucher Date/Voucher # filters entirely — only Paid rows, which do
// have a real voucher behind them, get filtered by those.
//   IPD  -> ClinicDischargeBillItem (rows with a consultant; doctorFee, or
//           the row's amount when it has no split — ipdConsultantFeeOf),
//           paid via AccVoucherExpenseEntryConsultantFee.
//   OPD  -> ClinicOpdVisitDoctor rows, paid via
//           AccVoucherExpenseEntryOpdDoctorFee.
// These names match the two Payee Head types this system already has
// ("IPD Consultant Fee" / "OPD Doctor Fee") — not literally "is this
// patient an OPD or Indoor patient".
async function getConsultantPaymentHistory({
  entityType, consultantFrom, consultantTo, dateFrom, dateTo, voucherFrom, voucherTo, reportType, opdIndoor, paymentType,
}) {
  const doctorWhere = {};
  if (consultantFrom || consultantTo) {
    doctorWhere.code = {};
    if (consultantFrom) doctorWhere.code.gte = consultantFrom;
    if (consultantTo) doctorWhere.code.lte = consultantTo;
  }
  const doctors = await prisma.clinicDoctor.findMany({ where: doctorWhere, select: { id: true, code: true, name: true } });
  const doctorIds = doctors.map((d) => d.id);
  const doctorById = new Map(doctors.map((d) => [d.id, d]));
  if (!doctorIds.length) return { reportType, statusGroups: [], grandTotal: 0 };

  const wantsUnpaid = paymentType !== 'Paid';
  const wantsPaid = paymentType !== 'Payable';
  const isIpd = opdIndoor === 'IPD';
  // Date Wise Summary (owner, 2026-12-28): one line per day. Paid days go by
  // the voucher's date; Un-Paid has no voucher yet, so its days go by the
  // slip / admission date — and there (only in this view) the Voucher Date
  // range picks which slips count, so a month shows that month's payable.
  // Detail / Summary keep listing every un-paid row, as before.
  const isDateWise = reportType === 'Date Wise';
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const slipDateRange = isDateWise && (isDay(dateFrom) || isDay(dateTo))
    ? {
      ...(isDay(dateFrom) ? { gte: new Date(`${dateFrom}T00:00:00+05:00`) } : {}),
      ...(isDay(dateTo) ? { lte: new Date(`${dateTo}T23:59:59.999+05:00`) } : {}),
    }
    : null;
  // Calendar day in Pakistan time — the day the Detail view prints.
  const pktDayOf = (d) => {
    if (!d) return '';
    const t = new Date(d).getTime();
    return Number.isNaN(t) ? '' : new Date(t + 5 * 3600 * 1000).toISOString().slice(0, 10);
  };

  const voucherFilter = { entityType };
  if (dateFrom || dateTo) {
    voucherFilter.voucherDate = {};
    if (dateFrom) voucherFilter.voucherDate.gte = new Date(dateFrom);
    if (dateTo) voucherFilter.voucherDate.lte = new Date(dateTo + 'T23:59:59');
  }
  if (voucherFrom || voucherTo) {
    voucherFilter.voucherNo = {};
    if (voucherFrom) voucherFilter.voucherNo.gte = voucherFrom;
    if (voucherTo) voucherFilter.voucherNo.lte = voucherTo;
  }

  let unpaidRows = [];
  let paidRows = [];

  if (isIpd) {
    if (wantsUnpaid) {
      const items = await prisma.clinicDischargeBillItem.findMany({
        // Every unpaid row of the consultant, as the voucher's picker lists
        // them — not only rows with a doctorFee split.
        where: {
          doctorId: { in: doctorIds }, isPaid: false,
          ...(slipDateRange ? { admission: { createdAt: slipDateRange } } : {}),
        },
        include: { admission: { select: { admissionNo: true, patientName: true, patientTitle: true, createdAt: true } } },
      });
      unpaidRows = items.map((i) => ({
        doctorId: i.doctorId,
        admitNo: i.admission?.admissionNo || '',
        patName: fullPatientName(i.admission?.patientTitle, i.admission?.patientName),
        opDate: i.admission?.createdAt || null,
        amount: ipdConsultantFeeOf(i),
        voucherNo: '',
      }));
    }
    if (wantsPaid) {
      const links = await prisma.accVoucherExpenseEntryConsultantFee.findMany({
        where: {
          dischargeBillItem: { doctorId: { in: doctorIds } },
          voucherExpenseEntry: { voucher: voucherFilter },
        },
        include: {
          dischargeBillItem: { include: { admission: { select: { admissionNo: true, patientName: true, patientTitle: true } } } },
          voucherExpenseEntry: { include: { voucher: { select: { voucherNo: true, voucherDate: true } } } },
        },
      });
      paidRows = links.map((l) => ({
        doctorId: l.dischargeBillItem.doctorId,
        admitNo: l.dischargeBillItem.admission?.admissionNo || '',
        patName: fullPatientName(l.dischargeBillItem.admission?.patientTitle, l.dischargeBillItem.admission?.patientName),
        opDate: l.voucherExpenseEntry.voucher.voucherDate,
        amount: Number(l.amount || 0),
        voucherNo: l.voucherExpenseEntry.voucher.voucherNo,
      }));
    }
  } else {
    if (wantsUnpaid) {
      const items = await prisma.clinicOpdVisitDoctor.findMany({
        where: {
          doctorId: { in: doctorIds }, isPaid: false,
          ...(slipDateRange ? { visit: { createdAt: slipDateRange } } : {}),
        },
        include: { visit: { select: { patientName: true, createdAt: true, serialNo: true } } },
      });
      unpaidRows = items.map((i) => ({
        doctorId: i.doctorId,
        admitNo: '',
        slipNo: i.visit?.serialNo || '',
        patName: i.visit?.patientName || '',
        opDate: i.visit?.createdAt || null,
        amount: Number(i.amount || 0),
        voucherNo: '',
      }));
    }
    if (wantsPaid) {
      const links = await prisma.accVoucherExpenseEntryOpdDoctorFee.findMany({
        where: {
          opdVisitDoctor: { doctorId: { in: doctorIds } },
          voucherExpenseEntry: { voucher: voucherFilter },
        },
        include: {
          opdVisitDoctor: { include: { visit: { select: { patientName: true, serialNo: true } } } },
          voucherExpenseEntry: { include: { voucher: { select: { voucherNo: true, voucherDate: true } } } },
        },
      });
      paidRows = links.map((l) => ({
        doctorId: l.opdVisitDoctor.doctorId,
        admitNo: '',
        slipNo: l.opdVisitDoctor.visit?.serialNo || '',
        patName: l.opdVisitDoctor.visit?.patientName || '',
        opDate: l.voucherExpenseEntry.voucher.voucherDate,
        amount: Number(l.amount || 0),
        voucherNo: l.voucherExpenseEntry.voucher.voucherNo,
      }));
    }
  }

  function buildGroup(status, label, rows) {
    const byDoctor = new Map();
    for (const r of rows) {
      if (!byDoctor.has(r.doctorId)) byDoctor.set(r.doctorId, []);
      byDoctor.get(r.doctorId).push(r);
    }
    const consultants = [...byDoctor.entries()].map(([docId, rws]) => {
      const doc = doctorById.get(docId);
      const total = rws.reduce((s, r) => s + r.amount, 0);
      return {
        code: doc?.code || '', name: doc?.name || '', count: rws.length, total,
        rows: reportType === 'Detail' ? rws : [],
      };
    });
    const total = consultants.reduce((s, c) => s + c.total, 0);
    if (!isDateWise) return { status, label, consultants, total };
    // opDate is the voucher date on Paid rows and the slip / admission date
    // on Un-Paid rows (see above).
    const byDay = new Map();
    for (const r of rows) {
      const date = pktDayOf(r.opDate) || '';
      if (!byDay.has(date)) byDay.set(date, { date, count: 0, total: 0 });
      const d = byDay.get(date);
      d.count += 1;
      d.total += r.amount;
    }
    const days = [...byDay.values()].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    return { status, label, consultants: [], days, count: rows.length, total };
  }

  const statusGroups = [];
  if (wantsUnpaid) statusGroups.push(buildGroup('N', 'Un-Paid', unpaidRows));
  if (wantsPaid) statusGroups.push(buildGroup('Y', 'Paid', paidRows));

  const grandTotal = statusGroups.reduce((s, g) => s + g.total, 0);
  return { reportType, statusGroups, grandTotal };
}

// Reports > Supplier Payment History — same shape as Consultant Payment
// History (two status groups, Un-Paid exempt from the Voucher Date/# filters
// since it has no real voucher yet). Source is InventoryGRN throughout:
//   Un-Paid -> GRN rows with isPaid = false.
//   Paid    -> AccVoucherExpenseEntryGrn links (see migration 015 /
//              linkGrnPayments) — only covers GRNs paid from that point on;
//              earlier ones have isPaid=true with no recoverable Voucher No.
async function getSupplierPaymentHistory({
  entityType, supplierFrom, supplierTo, dateFrom, dateTo, voucherFrom, voucherTo, reportType, paymentType,
}) {
  const supplierWhere = {};
  if (supplierFrom || supplierTo) {
    supplierWhere.code = {};
    if (supplierFrom) supplierWhere.code.gte = supplierFrom;
    if (supplierTo) supplierWhere.code.lte = supplierTo;
  }
  const suppliers = await prisma.inventorySupplier.findMany({ where: supplierWhere, select: { id: true, code: true, name: true } });
  const supplierIds = suppliers.map((s) => s.id);
  const supplierById = new Map(suppliers.map((s) => [s.id, s]));
  if (!supplierIds.length) return { reportType, statusGroups: [], grandTotal: 0 };

  const wantsUnpaid = paymentType !== 'Paid';
  const wantsPaid = paymentType !== 'Payable';

  const voucherFilter = { entityType };
  if (dateFrom || dateTo) {
    voucherFilter.voucherDate = {};
    if (dateFrom) voucherFilter.voucherDate.gte = new Date(dateFrom);
    if (dateTo) voucherFilter.voucherDate.lte = new Date(dateTo + 'T23:59:59');
  }
  if (voucherFrom || voucherTo) {
    voucherFilter.voucherNo = {};
    if (voucherFrom) voucherFilter.voucherNo.gte = voucherFrom;
    if (voucherTo) voucherFilter.voucherNo.lte = voucherTo;
  }

  let unpaidRows = [];
  let paidRows = [];

  if (wantsUnpaid) {
    const grns = await prisma.inventoryGRN.findMany({
      where: { supplierId: { in: supplierIds }, isPaid: false },
      include: { item: { select: { name: true } } },
    });
    unpaidRows = grns.map((g) => ({
      supplierId: g.supplierId,
      grnCode: g.code,
      itemName: g.item?.name || '',
      opDate: g.billDate || g.receivedDate,
      amount: Number(g.totalAmount || 0),
      voucherNo: '',
    }));
  }
  if (wantsPaid) {
    const links = await prisma.accVoucherExpenseEntryGrn.findMany({
      where: {
        grn: { supplierId: { in: supplierIds } },
        voucherExpenseEntry: { voucher: voucherFilter },
      },
      include: {
        grn: { include: { item: { select: { name: true } } } },
        voucherExpenseEntry: { include: { voucher: { select: { voucherNo: true, voucherDate: true } } } },
      },
    });
    paidRows = links.map((l) => ({
      supplierId: l.grn.supplierId,
      grnCode: l.grn.code,
      itemName: l.grn.item?.name || '',
      opDate: l.voucherExpenseEntry.voucher.voucherDate,
      amount: Number(l.amount || 0),
      voucherNo: l.voucherExpenseEntry.voucher.voucherNo,
    }));
  }

  function buildGroup(status, label, rows) {
    const bySupplier = new Map();
    for (const r of rows) {
      if (!bySupplier.has(r.supplierId)) bySupplier.set(r.supplierId, []);
      bySupplier.get(r.supplierId).push(r);
    }
    const items = [...bySupplier.entries()].map(([supId, rws]) => {
      const sup = supplierById.get(supId);
      const total = rws.reduce((s, r) => s + r.amount, 0);
      return {
        code: sup?.code || '', name: sup?.name || '', count: rws.length, total,
        rows: reportType === 'Detail' ? rws : [],
      };
    });
    const total = items.reduce((s, c) => s + c.total, 0);
    return { status, label, suppliers: items, total };
  }

  const statusGroups = [];
  if (wantsUnpaid) statusGroups.push(buildGroup('N', 'Un-Paid', unpaidRows));
  if (wantsPaid) statusGroups.push(buildGroup('Y', 'Paid', paidRows));

  const grandTotal = statusGroups.reduce((s, g) => s + g.total, 0);
  return { reportType, statusGroups, grandTotal };
}

async function getVoucherIncomes(entityType) {
  return prisma.accVoucherIncome.findMany({
    // A pending Day Close voucher lives in Pending Drafts until posted.
    where: { entityType, status: 'posted' },
    include: { entries: true },
    orderBy: { createdAt: 'desc' },
  });
}

// Auto-generated (Day Close) vouchers are meant to stay frozen — reject the
// edit outright rather than silently letting one drift from what was booked.
// Voucher # embeds its date (VI-YYYYMMDD-NNN, see generateIncomeVoucherNo) —
// changing the Voucher Date on edit re-slots it under the new date's next
// free number, same reasoning as updateVoucherExpense.
async function updateVoucherIncome(id, { mode, bankId, voucherDate, entries }) {
  const existing = await prisma.accVoucherIncome.findUnique({ where: { id: Number(id) } });
  if (!existing) throw Object.assign(new Error('Voucher not found'), { status: 404 });
  if (existing.status === 'pending') {
    throw Object.assign(new Error('This voucher is still pending — edit and post it from Pending Drafts'), { status: 403 });
  }
  if (existing.source === 'auto') {
    throw Object.assign(new Error('Auto-generated (Day Close) vouchers cannot be edited'), { status: 403 });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw Object.assign(new Error('At least one entry is required'), { status: 400 });
  }

  const voucherType = mode === 'cash' ? 'CASH' : mode === 'card' ? 'CARD' : 'BANK';
  const totalAmount = entries.reduce((s, e) => s + Number(e.amount), 0);

  const dateKey = (d) => {
    const dt = new Date(d);
    return `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`;
  };
  const dateChanged = dateKey(voucherDate) !== dateKey(existing.voucherDate);
  const voucherNo = dateChanged
    ? await generateIncomeVoucherNo(existing.entityType, voucherDate)
    : existing.voucherNo;

  await prisma.accVoucherIncomeEntry.deleteMany({ where: { voucherId: Number(id) } });

  return prisma.accVoucherIncome.update({
    where: { id: Number(id) },
    data: {
      voucherNo,
      voucherType,
      voucherDate: new Date(voucherDate),
      mode,
      bankId: bankId ? Number(bankId) : null,
      totalAmount,
      entries: {
        create: entries.map((e) => ({
          incomeCategoryId:   e.incomeCategoryId ? Number(e.incomeCategoryId) : null,
          incomeCategoryName: e.incomeCategoryName || null,
          amount:             Number(e.amount),
          particulars:        e.particulars || null,
        })),
      },
    },
    include: { entries: true },
  });
}

async function getVouchersForReprint({ type, entityType, voucherFrom, voucherTo, dateFrom, dateTo }) {
  const where = { entityType };
  // Voucher # — typed in any case, whole or partial:
  //  • From only → that voucher (or every voucher starting with it, e.g.
  //    "VE-20261008" = that whole day), not "everything after it".
  //  • To is inclusive of anything starting with it ("VE-20261008" as To
  //    still takes VE-20261008-003).
  const vFrom = String(voucherFrom || '').trim().toUpperCase();
  const vTo = String(voucherTo || '').trim().toUpperCase();
  if (vFrom && !vTo) {
    where.voucherNo = { startsWith: vFrom };
  } else if (vFrom || vTo) {
    where.voucherNo = {};
    if (vFrom) where.voucherNo.gte = vFrom;
    if (vTo)   where.voucherNo.lte = `${vTo}\uffff`;
  }
  if (dateFrom || dateTo) {
    where.voucherDate = {};
    if (dateFrom) where.voucherDate.gte = new Date(dateFrom);
    if (dateTo)   where.voucherDate.lte = new Date(new Date(dateTo).setHours(23, 59, 59, 999));
  }

  if (type === 'expense') {
    const vouchers = await prisma.accVoucherExpense.findMany({
      where, include: { entries: true }, orderBy: { voucherNo: 'desc' },
    });

    const allEntries = vouchers.flatMap((v) => v.entries);
    const mainGlIds  = [...new Set(allEntries.map((e) => e.mainGlId).filter(Boolean))];
    const subGlIds   = [...new Set(allEntries.map((e) => e.subGlId).filter(Boolean))];
    const mainAccIds = [...new Set(allEntries.map((e) => e.mainAccountId).filter(Boolean))];
    const subAccIds  = [...new Set(allEntries.map((e) => e.subAccountId).filter(Boolean))];

    const [mainGLs, subGLs, mainAccs, subAccs] = await Promise.all([
      mainGlIds.length  ? prisma.accMainGL.findMany({ where: { id: { in: mainGlIds } } })        : [],
      subGlIds.length   ? prisma.accSubGL.findMany({ where: { id: { in: subGlIds } } })          : [],
      mainAccIds.length ? prisma.accMainAccount.findMany({ where: { id: { in: mainAccIds } } })  : [],
      subAccIds.length  ? prisma.accSubAccount.findMany({ where: { id: { in: subAccIds } } })    : [],
    ]);

    const mgMap = Object.fromEntries(mainGLs.map((x) => [x.id, x.name]));
    const sgMap = Object.fromEntries(subGLs.map((x) => [x.id, x.name]));
    const maMap = Object.fromEntries(mainAccs.map((x) => [x.id, x.name]));
    const saMap = Object.fromEntries(subAccs.map((x) => [x.id, x.name]));

    return vouchers.map((v) => ({
      ...v,
      entries: v.entries.map((e) => ({
        ...e,
        mainGlName:      mgMap[e.mainGlId]      || '',
        subGlName:       sgMap[e.subGlId]       || '',
        mainAccountName: maMap[e.mainAccountId] || '',
        subAccountName:  saMap[e.subAccountId]  || '',
      })),
    }));
  }

  return prisma.accVoucherIncome.findMany({ where: { ...where, status: 'posted' }, include: { entries: true }, orderBy: { voucherNo: 'desc' } });
}

async function getNextVoucherNo(type, entityType, voucherDate) {
  if (type === 'expense') return generateVoucherNo(entityType, voucherDate);
  if (type === 'income')  return generateIncomeVoucherNo(entityType, voucherDate);
  throw new Error('Invalid type');
}

async function createBankDeposit({ bankAccountId, depositOf, depositDate, depositSlipNo, depositedBy, amount, entityType }) {
  return prisma.accBankDeposit.create({
    data: {
      bankAccountId: Number(bankAccountId),
      depositOf:     new Date(depositOf),
      depositDate:   new Date(depositDate),
      depositSlipNo: depositSlipNo?.trim() || null,
      depositedBy:   depositedBy?.trim()   || null,
      amount:        Number(amount),
      entityType,
    },
    include: { bankAccount: { select: { bankName: true, accountNumber: true } } },
  });
}

// Looks up the actual recorded Bank Deposit for a bank+date so the Deposit
// Adjustment form can auto-fill its "POSTED" column instead of having the
// user re-type numbers that already exist in the system.
async function getBankDepositForDate({ entityType, bankAccountId, depositOf }) {
  if (!bankAccountId || !depositOf) return null;
  return prisma.accBankDeposit.findFirst({
    where: { entityType, bankAccountId: Number(bankAccountId), depositOf: new Date(depositOf) },
    orderBy: { createdAt: 'desc' },
  });
}

async function createBankDepositAdj({ bankAccountId, postedDepositOf, postedDepositDate, postedDepositSlipNo, postedDepositedBy, postedAmount, adjDepositDate, adjDepositSlipNo, adjDepositedBy, adjAmount, adjustedBy, entityType }) {
  return prisma.accBankDepositAdj.create({
    data: {
      bankAccountId:      Number(bankAccountId),
      postedDepositOf:    new Date(postedDepositOf),
      postedDepositDate:  new Date(postedDepositDate),
      postedDepositSlipNo: postedDepositSlipNo?.trim() || null,
      postedDepositedBy:  postedDepositedBy?.trim()   || null,
      postedAmount:       Number(postedAmount),
      adjDepositDate:     new Date(adjDepositDate),
      adjDepositSlipNo:   adjDepositSlipNo?.trim()    || null,
      adjDepositedBy:     adjDepositedBy?.trim()      || null,
      adjAmount:          Number(adjAmount),
      adjustedBy:         adjustedBy?.trim()          || null,
      entityType,
    },
    include: { bankAccount: { select: { bankName: true, accountNumber: true } } },
  });
}

async function getBankDepositAdjs(entityType) {
  return prisma.accBankDepositAdj.findMany({
    where: { entityType },
    orderBy: { createdAt: 'desc' },
    include: { bankAccount: { select: { bankName: true, accountNumber: true } } },
  });
}

// Reports > Voucher (Expense) Summary Matrix — same crosstab shape as
// getIncomeSummaryMatrix: one row per calendar day in the range, one column
// per Main GL (instead of Account Category), cell = that day's Expense
// total for that GL. Every calendar day is emitted, even zero-expense ones.
async function getVoucherSummaryMatrix({ entityType, mainGlFrom, mainGlTo, dateFrom, dateTo }) {
  const glWhere = { entityType };
  if (mainGlFrom || mainGlTo) {
    glWhere.code = {};
    if (mainGlFrom) glWhere.code.gte = mainGlFrom;
    if (mainGlTo) glWhere.code.lte = mainGlTo;
  }
  const mainGLs = await prisma.accMainGL.findMany({ where: glWhere, orderBy: { code: 'asc' } });
  const glIds = new Set(mainGLs.map((g) => g.id));

  const where = { entityType };
  if (dateFrom || dateTo) {
    where.voucherDate = {};
    if (dateFrom) where.voucherDate.gte = new Date(dateFrom);
    if (dateTo) where.voucherDate.lte = new Date(dateTo + 'T23:59:59');
  }
  const vouchers = await prisma.accVoucherExpense.findMany({ where, include: { entries: true } });

  const byDate = {};
  if (dateFrom && dateTo) {
    const d = new Date(dateFrom);
    const end = new Date(dateTo);
    while (d <= end) {
      byDate[d.toISOString().slice(0, 10)] = {};
      d.setDate(d.getDate() + 1);
    }
  }

  for (const v of vouchers) {
    const day = v.voucherDate.toISOString().slice(0, 10);
    if (!byDate[day]) byDate[day] = {};
    for (const e of v.entries) {
      if (!e.mainGlId || !glIds.has(e.mainGlId)) continue;
      byDate[day][e.mainGlId] = (byDate[day][e.mainGlId] || 0) + Number(e.amount);
    }
  }

  const rows = Object.keys(byDate).sort().map((date) => {
    const amounts = byDate[date];
    const total = Object.values(amounts).reduce((s, a) => s + a, 0);
    return { date, amounts, total };
  });

  const columnTotals = {};
  let grandTotal = 0;
  for (const row of rows) {
    for (const gl of mainGLs) {
      const amt = row.amounts[gl.id] || 0;
      columnTotals[gl.id] = (columnTotals[gl.id] || 0) + amt;
    }
    grandTotal += row.total;
  }

  return { mainGLs, rows, columnTotals, grandTotal };
}

// Reports > Income Summary Matrix — one row per calendar day in the range,
// one column per Account Category (AccIncomeCategory), cell = that day's
// income for that category (Auto day-close AND manual Voucher Income
// entries both count — a category is a category regardless of how the
// voucher behind it was created). Mirrors getVoucherSummaryMatrix's
// day-then-dimension grouping shape, keyed by incomeCategoryId instead of
// mainGlId, plus every calendar day is emitted (even zero-income ones) since
// the legacy report this replaces always printed a full date range.
async function getIncomeSummaryMatrix({ entityType, categoryFrom, categoryTo, dateFrom, dateTo }) {
  const catWhere = { entityType };
  if (categoryFrom || categoryTo) {
    catWhere.name = {};
    if (categoryFrom) catWhere.name.gte = categoryFrom;
    if (categoryTo) catWhere.name.lte = categoryTo;
  }
  const categories = await prisma.accIncomeCategory.findMany({ where: catWhere, orderBy: { name: 'asc' } });
  const categoryIds = new Set(categories.map((c) => c.id));

  const where = { entityType };
  if (dateFrom || dateTo) {
    where.voucherDate = {};
    if (dateFrom) where.voucherDate.gte = new Date(dateFrom);
    if (dateTo) where.voucherDate.lte = new Date(dateTo + 'T23:59:59');
  }
  const vouchers = await prisma.accVoucherIncome.findMany({ where: { ...where, status: 'posted' }, include: { entries: true } });

  // Seed every calendar day in [dateFrom, dateTo] up front so days with zero
  // income still print a row (matches the legacy layout's blank/0.00 rows).
  const byDate = {};
  if (dateFrom && dateTo) {
    const d = new Date(dateFrom);
    const end = new Date(dateTo);
    while (d <= end) {
      byDate[d.toISOString().slice(0, 10)] = {};
      d.setDate(d.getDate() + 1);
    }
  }

  for (const v of vouchers) {
    const day = v.voucherDate.toISOString().slice(0, 10);
    if (!byDate[day]) byDate[day] = {};
    for (const e of v.entries) {
      if (!e.incomeCategoryId || !categoryIds.has(e.incomeCategoryId)) continue;
      byDate[day][e.incomeCategoryId] = (byDate[day][e.incomeCategoryId] || 0) + Number(e.amount);
    }
  }

  const rows = Object.keys(byDate).sort().map((date) => {
    const amounts = byDate[date];
    const total = Object.values(amounts).reduce((s, a) => s + a, 0);
    return { date, amounts, total };
  });

  const columnTotals = {};
  let grandTotal = 0;
  for (const row of rows) {
    for (const cat of categories) {
      const amt = row.amounts[cat.id] || 0;
      columnTotals[cat.id] = (columnTotals[cat.id] || 0) + amt;
    }
    grandTotal += row.total;
  }

  return { categories, rows, columnTotals, grandTotal };
}

// Reports > Income Summary Matrix > Import Excel — bulk-loads historical
// data in the exact shape the matrix prints (one row per date, one column
// per Account Category). One Voucher Income per date is created (same "one
// line per category" shape as generateAutoIncomeVoucherForDate), tagged
// source:'import' so it stays editable like any manual voucher but is still
// distinguishable in the data from a real day-close or a hand-typed entry.
// A date that already has ANY voucher for this entityType (auto, manual, or
// a previous import) is skipped outright — re-importing the same file, or a
// file overlapping a real day-close, must never double that day's total.
// Unmatched category names in the file get a new AccIncomeCategory created
// on the spot (ensureClinicIncomeCategories is generic despite its name —
// see Day Close section above).
async function bulkImportIncomeSummary({ entityType, rows }) {
  if (!Array.isArray(rows) || !rows.length) {
    throw Object.assign(new Error('No rows to import'), { status: 400 });
  }

  const allNames = [...new Set(rows.flatMap((r) => Object.keys(r.amounts || {})))];
  const categories = await ensureClinicIncomeCategories(entityType, allNames);

  let imported = 0;
  const skipped = [];
  for (const row of rows) {
    const voucherDate = new Date(row.date);
    if (isNaN(voucherDate.getTime())) { skipped.push({ date: row.date, reason: 'invalid date' }); continue; }

    const existing = await prisma.accVoucherIncome.findFirst({
      where: { entityType, voucherDate: { gte: new Date(row.date), lte: new Date(row.date + 'T23:59:59') } },
    });
    if (existing) { skipped.push({ date: row.date, reason: `already has ${existing.voucherNo}` }); continue; }

    const entries = Object.entries(row.amounts || {})
      .filter(([, amt]) => Number(amt) > 0)
      .map(([name, amt]) => ({
        incomeCategoryId: categories.get(name)?.id || null,
        incomeCategoryName: name,
        amount: Number(amt),
        particulars: 'Bulk import — Income Summary Matrix',
      }));
    if (!entries.length) { skipped.push({ date: row.date, reason: 'no non-zero amounts' }); continue; }

    const totalAmount = entries.reduce((s, e) => s + e.amount, 0);
    const voucherNo = await generateIncomeVoucherNo(entityType, voucherDate);
    await prisma.accVoucherIncome.create({
      data: {
        voucherNo, voucherType: 'CASH', voucherDate, mode: 'cash',
        entityType, totalAmount, source: 'import',
        entries: { create: entries },
      },
    });
    imported++;
  }

  return { imported, skipped };
}

async function getBankDeposits(entityType) {
  return prisma.accBankDeposit.findMany({
    where: { entityType },
    orderBy: { createdAt: 'desc' },
    include: { bankAccount: { select: { bankName: true, accountNumber: true } } },
  });
}

// ─── Upload Bank Statement ─────────────────────────────────────────────────
// Stores the bank's own statement exactly as exported (Date/Value Date/
// Instrument No./Particulars/Debit/Credit/Balance) — no matching/
// reconciliation logic yet, this is just the upload + a plain listing to
// confirm what landed. Every upload gets a fresh uploadBatchId (timestamp-
// based, good enough — not a real UUID lib dependency) so a bad upload can
// be identified/removed as one unit without guessing which rows came from it.

// Statement amounts may come as "1,234.00", "(500)", "-", "12,000 Cr".
function statementAmount(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = String(v).trim();
  if (!t || t === '-') return null;
  const neg = /^\(.*\)$/.test(t) || /\bdr\b/i.test(t);
  const n = Number(t.replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(n)) return null;
  return neg ? -Math.abs(n) : n;
}
// "YYYY-MM-DD" is taken as that calendar day (stored at 00:00 UTC, the same
// way voucher dates are); anything else goes through Date.
function statementDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00Z`);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
// Calendar day (PKT) of a stored statement date.
const statementDay = (d) => new Date(new Date(d).getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const statementKey = (day, debit, credit, instrumentNo, particulars) => [
  day, Number(debit || 0).toFixed(2), Number(credit || 0).toFixed(2),
  String(instrumentNo || '').trim().toUpperCase(),
  String(particulars || '').replace(/\s+/g, ' ').trim().toUpperCase(),
].join('|');

// The same file (or an overlapping period) uploaded again is not added twice:
// a line already on this bank with the same date, debit, credit, instrument
// no. and particulars is skipped. Repeats inside one file are kept (two
// identical bank charges on one day are real) — only as many as the bank
// already has are skipped.
async function bulkImportBankStatement({ bankAccountId, entityType, rows }) {
  if (!bankAccountId) throw Object.assign(new Error('Bank Account required'), { status: 400 });
  if (!Array.isArray(rows) || !rows.length) {
    throw Object.assign(new Error('No rows to import'), { status: 400 });
  }
  const uploadBatchId = `bsu-${Date.now()}`;
  const parsed = rows
    .map((r) => ({ r, date: statementDate(r.date) }))
    .filter((x) => x.date)
    .map(({ r, date }) => {
      const debit = Math.abs(statementAmount(r.debit) || 0);
      const credit = Math.abs(statementAmount(r.credit) || 0);
      const balance = statementAmount(r.balance);
      return {
        bankAccountId: Number(bankAccountId),
        entityType,
        date,
        valueDate: statementDate(r.valueDate),
        instrumentNo: String(r.instrumentNo || '').trim() || null,
        particulars: String(r.particulars || '').trim() || null,
        debit,
        credit,
        balance: balance === null ? null : balance,
        uploadBatchId,
      };
    })
    .filter((x) => x.debit > 0 || x.credit > 0);
  if (!parsed.length) throw Object.assign(new Error('No valid rows (a Date and a Debit or Credit amount) to import'), { status: 400 });

  const existing = await prisma.accBankStatementLine.findMany({
    where: { bankAccountId: Number(bankAccountId) },
    select: { date: true, debit: true, credit: true, instrumentNo: true, particulars: true },
  });
  const have = new Map();
  for (const l of existing) {
    const k = statementKey(statementDay(l.date), l.debit, l.credit, l.instrumentNo, l.particulars);
    have.set(k, (have.get(k) || 0) + 1);
  }
  const data = [];
  let skipped = 0;
  for (const x of parsed) {
    const k = statementKey(statementDay(x.date), x.debit, x.credit, x.instrumentNo, x.particulars);
    if ((have.get(k) || 0) > 0) { have.set(k, have.get(k) - 1); skipped += 1; continue; }
    data.push(x);
  }
  if (data.length) await prisma.accBankStatementLine.createMany({ data });
  const last = [...parsed].reverse().find((x) => x.balance !== null);
  // First the exact Instrument No matches — cheque # / deposit slip # (owner,
  // 2026-11-23) — then the older amount + cheque date rule on what's left.
  // Required here, not at the top: bankRecon is a separate module.
  const byInstrument = data.length ? await require('./bankRecon.service').matchByInstrument({ bankAccountId }) : { matched: 0 };
  const { autoMatched: byAmount } = data.length ? await matchBankStatementCheques(entityType) : { autoMatched: 0 };
  const autoMatched = byInstrument.matched + byAmount;
  return {
    imported: data.length, skipped, uploadBatchId: data.length ? uploadBatchId : null, autoMatched, matchedByInstrument: byInstrument.matched,
    closingBalance: last ? last.balance : null, closingDate: last ? statementDay(last.date) : null,
  };
}

// ─── Un-Presented Cheque List ───────────────────────────────────────────────
// A cheque-mode Voucher Expense entry is "Un-Presented" until its Bank
// Statement debit line is matched to it. Matched by (Amount, Cheque Date)
// only — no Instrument No. requirement, per explicit decision — and only
// auto-linked when that (amount, date) pair is unambiguous on BOTH sides
// (exactly one un-presented cheque AND exactly one un-matched statement
// line share it); anything with 2+ on either side is surfaced instead for
// manual confirmation rather than guessed.
async function computeChequeMatchGroups(entityType) {
  const entries = await prisma.accVoucherExpenseEntry.findMany({
    where: {
      matchedStatementLineId: null,
      // Ticked presented on Transactions → Presented / Unpresented Cheques.
      presentedDate: null,
      chequeNo: { not: null },
      chequeDate: { not: null },
      voucher: { entityType, mode: 'cheque' },
    },
    include: { voucher: { select: { voucherNo: true, voucherDate: true, bankId: true } } },
    orderBy: { chequeDate: 'asc' },
  });

  const usedLineIdRows = await prisma.accVoucherExpenseEntry.findMany({
    where: { matchedStatementLineId: { not: null } },
    select: { matchedStatementLineId: true },
  });
  const usedSet = new Set(usedLineIdRows.map((r) => r.matchedStatementLineId));
  const debitLines = await prisma.accBankStatementLine.findMany({ where: { entityType, debit: { gt: 0 } } });
  const unmatchedLines = debitLines.filter((l) => !usedSet.has(l.id));

  const dayKey = (d) => new Date(d).toISOString().slice(0, 10);
  const groupKey = (amount, date) => `${Number(amount)}|${dayKey(date)}`;

  const entriesByKey = new Map();
  for (const e of entries) {
    const k = groupKey(e.amount, e.chequeDate);
    if (!entriesByKey.has(k)) entriesByKey.set(k, []);
    entriesByKey.get(k).push(e);
  }
  const linesByKey = new Map();
  for (const l of unmatchedLines) {
    const k = groupKey(l.debit, l.date);
    if (!linesByKey.has(k)) linesByKey.set(k, []);
    linesByKey.get(k).push(l);
  }

  const autoMatchable = [];
  const ambiguous = [];
  for (const [k, es] of entriesByKey) {
    const ls = linesByKey.get(k) || [];
    if (!ls.length) continue; // no statement line yet — plain un-presented, nothing to review
    if (es.length === 1 && ls.length === 1) {
      // Not across banks: a cheque of one bank never clears on another's
      // statement (Bank Reconciliation, 2026-11-18).
      if (es[0].voucher.bankId && es[0].voucher.bankId !== ls[0].bankAccountId) continue;
      autoMatchable.push({ entry: es[0], line: ls[0] });
    } else {
      ambiguous.push({ key: k, entries: es, lines: ls });
    }
  }

  return { entries, autoMatchable, ambiguous };
}

async function matchBankStatementCheques(entityType) {
  const { autoMatchable } = await computeChequeMatchGroups(entityType);
  for (const { entry, line } of autoMatchable) {
    await prisma.accVoucherExpenseEntry.update({ where: { id: entry.id }, data: { matchedStatementLineId: line.id } });
  }
  return { autoMatched: autoMatchable.length };
}

// Un-Presented Cheque List filter (owner, 2026-12-28): Voucher Date and
// Cheque Date ranges, each optional (YYYY-MM-DD). No dates = the whole list,
// as before. The dates are stored as plain days, so the stored day is
// compared as text. A cheque with no Cheque Date is left out only while a
// Cheque Date range is set.
const storedDay = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const inDayRange = (d, from, to) => {
  if (!from && !to) return true;
  const day = storedDay(d);
  return !!day && (!from || day >= from) && (!to || day <= to);
};
function chequeListRange(q) {
  const out = {};
  for (const [key, label] of [['voucherFrom', 'Voucher Date From'], ['voucherTo', 'Voucher Date To'], ['chequeFrom', 'Cheque Date From'], ['chequeTo', 'Cheque Date To']]) {
    const v = String(q[key] || '').trim();
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw Object.assign(new Error(`${label} is not a valid date`), { status: 400 });
    out[key] = v || null;
  }
  return out;
}

async function getUnpresentedChequeList({ entityType, ...dates }) {
  const range = chequeListRange(dates);
  const inRange = (r) => inDayRange(r.voucherDate, range.voucherFrom, range.voucherTo)
    && inDayRange(r.chequeDate, range.chequeFrom, range.chequeTo);
  await matchBankStatementCheques(entityType);
  const { entries, ambiguous } = await computeChequeMatchGroups(entityType);

  // Description = the Main Account name, as on Cheque Wise Voucher Summary
  // (owner, 2026-11-18), in place of the payee.
  const mainIds = [...new Set(entries.map((e) => e.mainAccountId).filter(Boolean))];
  const mains = mainIds.length ? await prisma.accMainAccount.findMany({ where: { id: { in: mainIds } }, select: { id: true, name: true } }) : [];
  const mainName = new Map(mains.map((a) => [a.id, a.name]));
  const perEntry = entries.map((e) => ({
    id: e.id,
    voucherNo: e.voucher.voucherNo,
    voucherDate: e.voucher.voucherDate,
    chequeNo: e.chequeNo,
    chequeDate: e.chequeDate,
    payeeName: e.payeeName,
    description: mainName.get(e.mainAccountId) || e.accountName || '',
    amount: Number(e.amount),
  }));

  return {
    // One row per cheque number (owner, 2026-11-21): the same cheque # shows
    // once even when it sits in more than one voucher — amounts added up,
    // the voucher numbers listed together. Cheque # as typed (spaces and
    // letter case ignored).
    unpresented: oneRowPerCheque(perEntry, {
      keyOf: (r) => chequeKey(r.chequeNo),
      merge: (g) => ({
        ...g[0],
        entryIds: g.map((r) => r.id),
        voucherNo: joinDistinct(g.map((r) => r.voucherNo)),
        voucherDate: earliest(g.map((r) => r.voucherDate)),
        chequeDate: earliest(g.map((r) => r.chequeDate)),
        payeeName: joinDistinct(g.map((r) => r.payeeName)),
        description: joinDistinct(g.map((r) => r.description)),
        amount: Math.round(g.reduce((s, r) => s + r.amount, 0) * 100) / 100,
        lines: g.length,
      }),
    }).filter(inRange),
    // A group needing confirmation shows when any of its cheques is in range.
    needsReview: ambiguous.filter((g) => g.entries.some((e) => inRange({ voucherDate: e.voucher.voucherDate, chequeDate: e.chequeDate }))).map((g) => ({
      key: g.key,
      candidateEntries: g.entries.map((e) => ({
        id: e.id, voucherNo: e.voucher.voucherNo, chequeNo: e.chequeNo, chequeDate: e.chequeDate, payeeName: e.payeeName,
        description: mainName.get(e.mainAccountId) || e.accountName || '', amount: Number(e.amount),
      })),
      candidateLines: g.lines.map((l) => ({
        id: l.id, date: l.date, instrumentNo: l.instrumentNo, particulars: l.particulars, debit: Number(l.debit),
      })),
    })),
  };
}

// ─── Presented / Unpresented Cheques (Transactions, owner 2026-11-17) ─────────
// Every cheque of the book (cheque-mode Voucher Expense lines), newest cheque
// date first. Presented = ticked here with a Present Date, or matched to a
// Bank Statement line (that one can't be unticked here). Cash and Panel
// books stay apart (entityType).
// One cheque = one row (owner, 2026-11-30), as on the Unpresented Cheque
// List: cheque 13349 had 9 voucher lines and showed as 9 rows. The lines of a
// cheque (same cheque # in this book, spaces and letter case ignored, across
// vouchers) are added up; ticking presents all of them, unticking puts all of
// them back. A cheque only some of whose lines are presented shows as partly
// presented and still counts as unpresented.
const chequeKey = (no) => String(no || '').trim().toUpperCase() || null;
const round2c = (n) => Math.round(n * 100) / 100;

function chequeRow(lines) {
  // Names and vouchers in the order the lines were written.
  const g = [...lines].sort((a, b) => a.id - b.id);
  const done = g.filter((l) => l.presented);
  const open = g.filter((l) => !l.presented);
  const by = [...new Set(done.map((l) => l.clearedBy))];
  const latest = done.map((l) => l.clearDate).filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0] || null;
  return {
    id: g[0].id,
    entryIds: g.map((l) => l.id),
    voucherNo: joinDistinct(g.map((l) => l.voucherNo)),
    voucherDate: earliest(g.map((l) => l.voucherDate)),
    chequeNo: g[0].chequeNo,
    chequeDate: earliest(g.map((l) => l.chequeDate)),
    payeeName: joinDistinct(g.map((l) => l.payeeName)),
    amount: round2c(g.reduce((s, l) => s + l.amount, 0)),
    openAmount: round2c(open.reduce((s, l) => s + l.amount, 0)),
    lines: g.length,
    presentedLines: done.length,
    bankLines: g.filter((l) => l.clearedBy === 'bank').length,
    presented: open.length === 0,
    partial: done.length > 0 && open.length > 0,
    // The day the cheque cleared: its last line's, once every line has.
    clearDate: open.length ? null : latest,
    clearedBy: !done.length ? null : by.length > 1 ? 'mixed' : by[0],
    presentedByName: joinDistinct(done.map((l) => l.presentedByName)) || null,
    details: g.map((l) => ({
      id: l.id, voucherNo: l.voucherNo, payeeName: l.payeeName, amount: l.amount,
      presented: l.presented, clearDate: l.clearDate, clearedBy: l.clearedBy,
    })),
  };
}

async function getChequePresentation({ entityType, q } = {}) {
  const term = String(q || '').trim();
  const entries = await prisma.accVoucherExpenseEntry.findMany({
    where: {
      voucher: { entityType: entityType || 'non-corporate', mode: 'cheque' },
      chequeNo: term ? { contains: term, mode: 'insensitive' } : { not: null },
    },
    include: {
      voucher: { select: { voucherNo: true, voucherDate: true } },
      matchedStatementLine: { select: { date: true } },
    },
    orderBy: [{ chequeDate: 'desc' }, { id: 'desc' }],
  });
  const lines = entries.map((e) => {
    const bank = e.matchedStatementLine?.date || null;
    return {
      id: e.id,
      voucherNo: e.voucher.voucherNo,
      voucherDate: e.voucher.voucherDate,
      chequeNo: e.chequeNo,
      chequeDate: e.chequeDate,
      payeeName: e.payeeName || e.accountName || '',
      amount: Number(e.amount) || 0,
      presented: !!(bank || e.presentedDate),
      clearDate: e.presentedDate || bank,
      clearedBy: e.presentedDate ? 'manual' : bank ? 'bank' : null,
      presentedByName: e.presentedByName || null,
    };
  });
  // Grouped in the order the cheques first come (newest cheque date first).
  const groups = new Map();
  for (const l of lines) {
    const k = chequeKey(l.chequeNo) || `line-${l.id}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(l);
  }
  const rows = [...groups.values()].map(chequeRow);
  const open = rows.filter((r) => !r.presented);
  return {
    rows,
    unpresentedCount: open.length,
    unpresentedAmount: round2c(open.reduce((s, r) => s + r.openAmount, 0)),
  };
}

// The cheque a line belongs to: every cheque line of the same book with the
// same cheque # (spaces and letter case ignored).
async function loadChequeLines(id) {
  const e = await prisma.accVoucherExpenseEntry.findUnique({
    where: { id: Number(id) },
    include: { voucher: { select: { mode: true, entityType: true } } },
  });
  if (!e || e.voucher?.mode !== 'cheque' || !e.chequeNo) throw Object.assign(new Error('Cheque not found'), { status: 404 });
  const key = chequeKey(e.chequeNo);
  const pick = { id: true, chequeNo: true, presentedDate: true, matchedStatementLineId: true };
  if (!key) return { entry: e, lines: [{ id: e.id, chequeNo: e.chequeNo, presentedDate: e.presentedDate, matchedStatementLineId: e.matchedStatementLineId }] };
  const near = await prisma.accVoucherExpenseEntry.findMany({
    where: {
      chequeNo: { contains: String(e.chequeNo).trim(), mode: 'insensitive' },
      voucher: { entityType: e.voucher.entityType, mode: 'cheque' },
    },
    select: pick,
  });
  return { entry: e, lines: near.filter((l) => chequeKey(l.chequeNo) === key) };
}

async function markChequePresented(id, { date, userName } = {}) {
  const { entry, lines } = await loadChequeLines(id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw Object.assign(new Error('Select the Present Date'), { status: 400 });
  const open = lines.filter((l) => !l.matchedStatementLineId && !l.presentedDate);
  if (!open.length) {
    const allBank = lines.every((l) => l.matchedStatementLineId);
    throw Object.assign(new Error(allBank ? 'This cheque is already presented (matched to the Bank Statement)' : 'This cheque is already presented'), { status: 409 });
  }
  const presentedDate = new Date(`${date}T00:00:00Z`);
  const r = await prisma.accVoucherExpenseEntry.updateMany({
    where: { id: { in: open.map((l) => l.id) }, presentedDate: null, matchedStatementLineId: null },
    data: { presentedDate, presentedByName: String(userName || '').trim() || null, presentedAt: new Date() },
  });
  return { id: entry.id, presentedDate, presentedLines: r.count, lines: lines.length };
}

async function unmarkChequePresented(id) {
  const { entry, lines } = await loadChequeLines(id);
  const bank = lines.filter((l) => l.matchedStatementLineId);
  if (bank.length) {
    const msg = lines.length === 1
      ? 'Presented by the Bank Statement match — it can\'t be unticked here'
      : `Cheque ${String(entry.chequeNo).trim()}: ${bank.length} of ${lines.length} lines are matched to the Bank Statement — unmatch them in Bank Reconciliation first`;
    throw Object.assign(new Error(msg), { status: 409 });
  }
  const r = await prisma.accVoucherExpenseEntry.updateMany({
    where: { id: { in: lines.map((l) => l.id) }, presentedDate: { not: null } },
    data: { presentedDate: null, presentedByName: null, presentedAt: null },
  });
  return { id: entry.id, presentedDate: null, unpresentedLines: r.count, lines: lines.length };
}

async function confirmChequeMatch({ voucherExpenseEntryId, statementLineId }) {
  if (!voucherExpenseEntryId || !statementLineId) {
    throw Object.assign(new Error('voucherExpenseEntryId and statementLineId are required'), { status: 400 });
  }
  return prisma.accVoucherExpenseEntry.update({
    where: { id: Number(voucherExpenseEntryId) },
    data: { matchedStatementLineId: Number(statementLineId) },
  });
}

// Reports > Cheque Wise Voucher Summary — every Expense entry in the date
// range, across whichever modes are selected (Cash/Online/Cheque; all three
// by default). Cash and Online rows always show — those modes have no
// "presented" concept. Cheque rows are filtered to only the still
// Un-Presented ones (matchedStatementLineId still null) — once a cheque
// clears it drops off this list, same definition as Un-Presented Cheque
// List, just folded into this wider report alongside Cash/Online.
// One cheque = one row (owner, 2026-11-18): a cheque voucher with several
// account lines (e.g. Cheque 170169 for Mesionery Work ×2 and Religious)
// shows once — the amounts added up, the account codes / descriptions
// joined, and the earliest cheque date. Rows without a cheque # stay as
// they are. Keyed by voucher + cheque # as typed, so another cheque in the
// same voucher stays its own row.
const joinDistinct = (list) => [...new Set(list.map((x) => String(x || '').trim()).filter(Boolean))].join(', ');
function oneRowPerCheque(rows, { keyOf, merge }) {
  const out = [];
  const byKey = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!k) { out.push(r); continue; }
    if (!byKey.has(k)) { const g = [r]; byKey.set(k, g); out.push(g); } else byKey.get(k).push(r);
  }
  return out.map((x) => (Array.isArray(x) ? (x.length === 1 ? x[0] : merge(x)) : x));
}
const earliest = (dates) => dates.filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0] || null;

async function getChequeWiseVoucherSummary({ entityType, modes, dateFrom, dateTo }) {
  const modeList = Array.isArray(modes) && modes.length ? modes : ['cash', 'online', 'cheque'];

  const where = { entityType, mode: { in: modeList } };
  if (dateFrom || dateTo) {
    where.voucherDate = {};
    if (dateFrom) where.voucherDate.gte = new Date(dateFrom);
    if (dateTo) where.voucherDate.lte = new Date(dateTo + 'T23:59:59');
  }

  const vouchers = await prisma.accVoucherExpense.findMany({
    where,
    include: { entries: true },
    orderBy: [{ voucherDate: 'asc' }, { id: 'asc' }],
  });

  const bankIds = [...new Set(vouchers.map((v) => v.bankId).filter(Boolean))];
  const bankAccounts = bankIds.length
    ? await prisma.accBankAccount.findMany({ where: { id: { in: bankIds } } })
    : [];
  const bankById = new Map(bankAccounts.map((b) => [b.id, b]));

  // Description column shows the Main Account name, not Particulars —
  // e.accountCode/accountName fall back to Sub Account when one's picked, so
  // the actual Main Account needs its own lookup via mainAccountId.
  const mainAccountIds = [...new Set(vouchers.flatMap((v) => v.entries.map((e) => e.mainAccountId)).filter(Boolean))];
  const mainAccounts = mainAccountIds.length
    ? await prisma.accMainAccount.findMany({ where: { id: { in: mainAccountIds } } })
    : [];
  const mainAccountById = new Map(mainAccounts.map((a) => [a.id, a]));

  const rows = [];
  for (const v of vouchers) {
    const bankLabel = v.mode === 'cash' ? 'CASH' : v.mode === 'online' ? 'ONLINE' : (bankById.get(v.bankId)?.bankName || '');
    for (const e of v.entries) {
      if (v.mode === 'cheque' && (e.matchedStatementLineId || e.presentedDate)) continue; // already presented — drops off
      // chequeNo doubles as a plain running serial for Cash entries too (see
      // VoucherExpenseForm's cashSerial) — only a real Cheque # for
      // mode:'cheque', so only show it there.
      const isCheque = v.mode === 'cheque';
      rows.push({
        voucherDate: v.voucherDate,
        voucherNo: v.voucherNo,
        mode: v.mode,
        chequeNo: isCheque ? (e.chequeNo || '') : '',
        chequeDate: isCheque ? (e.chequeDate || null) : null,
        bankAccount: bankLabel,
        accountCode: e.accountCode,
        description: mainAccountById.get(e.mainAccountId)?.name || '',
        amount: Number(e.amount),
      });
    }
  }

  const merged = oneRowPerCheque(rows, {
    keyOf: (r) => (r.mode === 'cheque' && String(r.chequeNo || '').trim() ? `${r.voucherNo}|${String(r.chequeNo).trim()}` : null),
    merge: (g) => ({
      ...g[0],
      chequeDate: earliest(g.map((r) => r.chequeDate)),
      accountCode: joinDistinct(g.map((r) => r.accountCode)),
      description: joinDistinct(g.map((r) => r.description)),
      amount: Math.round(g.reduce((s, r) => s + r.amount, 0) * 100) / 100,
      lines: g.length,
    }),
  });
  const grandTotal = merged.reduce((s, r) => s + r.amount, 0);
  return { rows: merged, grandTotal };
}

async function getBankStatementLines({ bankAccountId, entityType, dateFrom, dateTo }) {
  const where = { entityType };
  if (bankAccountId) where.bankAccountId = Number(bankAccountId);
  if (dateFrom || dateTo) {
    where.date = {};
    if (dateFrom) where.date.gte = new Date(dateFrom);
    if (dateTo) where.date.lte = new Date(dateTo + 'T23:59:59');
  }
  return prisma.accBankStatementLine.findMany({
    where,
    orderBy: [{ date: 'asc' }, { id: 'asc' }],
  });
}

// ─── Inquiry Dashboard (Expense + Income vouchers, calendar-style) ────────────
// Same shape as the Clinic Revenue Dashboard's response (date/totalPatients/
// totalAmount/cashPatients.../panelPatients...) so the frontend calendar
// component ports over almost unchanged — "cash" slot carries Expense,
// "panel" slot carries Income here.
async function getAccountsInquiryDashboard({ entityType, period, year, month }) {
  entityType = entityType || 'non-corporate';
  year   = parseInt(year)  || new Date().getFullYear();
  month  = parseInt(month) || (new Date().getMonth() + 1);
  period = period || 'monthly_daily';

  let dateFrom = null, dateTo = null;
  if (period === 'monthly_daily') {
    const daysInMonth = new Date(year, month, 0).getDate();
    dateFrom = new Date(year, month - 1, 1);
    dateTo   = new Date(year, month - 1, daysInMonth, 23, 59, 59, 999);
  } else if (period === 'yearly_monthly' || period === 'yearly_daily') {
    dateFrom = new Date(year, 0, 1);
    dateTo   = new Date(year, 11, 31, 23, 59, 59, 999);
  }

  const where = { entityType };
  if (dateFrom && dateTo) where.voucherDate = { gte: dateFrom, lte: dateTo };

  const [expenses, incomes] = await Promise.all([
    prisma.accVoucherExpense.findMany({ where, select: { voucherDate: true, totalAmount: true } }),
    // Posted only: a pending Day Close voucher leaves its day open, so the
    // live Clinic merge below still covers it.
    prisma.accVoucherIncome.findMany({ where: { ...where, status: 'posted' }, select: { voucherDate: true, totalAmount: true, source: true } }),
  ]);

  // Dates that already have an auto day-close voucher — the real voucher above
  // (via the `incomes` loop) already carries that day's Clinic revenue, so the
  // live Clinic merge below must skip these dates to avoid double-counting.
  const closedDates = new Set(
    incomes.filter((v) => v.source === 'auto').map((v) => v.voucherDate.toISOString().slice(0, 10))
  );

  const bucketKey = (d) => {
    const dt = new Date(d);
    if (period === 'monthly_daily') return dt.toISOString().slice(0, 10);
    if (period === 'yearly_monthly' || period === 'yearly_daily') return dt.getMonth() + 1;
    return dt.getFullYear();
  };

  const map = new Map();
  // clinicPatients is tracked separately from incomeCount (which mixes voucher
  // counts with patient counts for the calendar's "In" badge) — it exists purely
  // so the summary bar can show a real patient headcount alongside the amounts.
  function bumpKey(key, count, amount, isExpense, clinicPatientCount = 0) {
    if (!map.has(key)) map.set(key, { key, totalCount: 0, totalAmount: 0, expenseCount: 0, expenseAmount: 0, incomeCount: 0, incomeAmount: 0, clinicPatients: 0, chequeCount: 0, chequeAmount: 0 });
    const e = map.get(key);
    e.totalCount += count;
    e.totalAmount += amount;
    if (isExpense) { e.expenseCount += count; e.expenseAmount += amount; }
    else { e.incomeCount += count; e.incomeAmount += amount; }
    e.clinicPatients += clinicPatientCount;
  }
  function bump(dateVal, amount, isExpense) {
    bumpKey(bucketKey(dateVal), 1, amount, isExpense);
  }
  for (const v of expenses) bump(v.voucherDate, Number(v.totalAmount) || 0, true);
  for (const v of incomes)  bump(v.voucherDate, Number(v.totalAmount) || 0, false);

  // "Income" for the Non-Corporate entity also includes Clinic patient revenue
  // (OPD + Admission), on top of manually-entered Voucher Income — pulled
  // straight from the Clinic Revenue Dashboard's own aggregation so the two
  // always agree.
  if (entityType === 'non-corporate') {
    const clinicRes = await clinicSvc.getRevenueDashboard({
      period, year, month,
      department: 'ALL', subDept: 'ALL', consultant: 'ALL', paymentType: 'ALL',
    });
    const keyField = period === 'monthly_daily' ? 'date' : period === 'multi_year' ? 'year' : 'month';
    for (const row of clinicRes.data) {
      const patients = Number(row.totalPatients) || 0;
      if (period === 'monthly_daily' && closedDates.has(row.date)) {
        // Amount is already booked via the real auto voucher (summed above) —
        // only add the live patient headcount so "Total Patients" stays accurate.
        bumpKey(row[keyField], 0, 0, false, patients);
        continue;
      }
      bumpKey(row[keyField], patients, Number(row.totalAmount) || 0, false, patients);
    }
  }

  // "Income" for the Corporate entity also includes Panel Cheque receipts
  // (see receivePanelCheque) — the actual received amount posted against a
  // panel/insurance company's cheque, keyed by that cheque's own Cheque Date
  // (same convention as Voucher's own voucherDate driving the calendar, not
  // when it was entered into the system).
  //
  // Both books also get the same cheques as a separate "Chq" figure (owner,
  // 2026-12-30) — shown on its own line in the calendar, on the cheque's
  // Deposit Date (chequeDate). It is NOT added to Cash GL's Income; Corporate's
  // Income keeps it as before, so there it shows how much of In is cheques.
  const chequeWhere = {};
  if (dateFrom && dateTo) chequeWhere.chequeDate = { gte: dateFrom, lte: dateTo };
  const cheques = await prisma.clinicPanelChequeReceipt.findMany({
    where: chequeWhere,
    select: { chequeDate: true, receivedAmount: true },
  });
  for (const c of cheques) {
    const amount = Number(c.receivedAmount) || 0;
    if (entityType === 'corporate') bump(c.chequeDate, amount, false);
    else bumpKey(bucketKey(c.chequeDate), 0, 0, false);
    const e = map.get(bucketKey(c.chequeDate));
    e.chequeCount += 1;
    e.chequeAmount += amount;
  }

  const toRow = (e, keyField) => ({
    [keyField]: e.key,
    totalPatients: e.totalCount, totalAmount: e.totalAmount,
    cashPatients: e.expenseCount, cashAmount: e.expenseAmount,
    panelPatients: e.incomeCount, panelAmount: e.incomeAmount,
    clinicPatients: e.clinicPatients,
    chequeCount: e.chequeCount || 0, chequeAmount: e.chequeAmount || 0,
    ccPatients: 0, ccAmount: 0,
  });

  let data = [];
  if (period === 'monthly_daily') {
    data = [...map.values()].map(e => toRow(e, 'date')).sort((a, b) => a.date.localeCompare(b.date));
  } else if (period === 'yearly_monthly' || period === 'yearly_daily') {
    for (let m = 1; m <= 12; m++) {
      const e = map.get(m) || { key: m, totalCount: 0, totalAmount: 0, expenseCount: 0, expenseAmount: 0, incomeCount: 0, incomeAmount: 0 };
      data.push(toRow(e, 'month'));
    }
  } else {
    data = [...map.values()].map(e => toRow(e, 'year')).sort((a, b) => a.year - b.year);
  }

  const totalAmount = data.reduce((s, d) => s + d.totalAmount, 0);
  const totalPatients  = data.reduce((s, d) => s + (d.clinicPatients || 0), 0);
  const incomeAmount   = data.reduce((s, d) => s + d.panelAmount, 0);
  const expenseAmount  = data.reduce((s, d) => s + d.cashAmount, 0);
  const netAmount       = incomeAmount - expenseAmount;
  const daysWithData = data.filter(d => d.totalAmount > 0).length;
  const dailyAvg = daysWithData > 0 ? totalAmount / daysWithData : 0;

  // Prognosis (monthly_daily only): today's run-rate projected across the month.
  let prognosis = 0;
  if (period === 'monthly_daily') {
    const today = new Date();
    const isCurrentMonth = today.getFullYear() === year && (today.getMonth() + 1) === month;
    const dayOfMonth = isCurrentMonth ? today.getDate() : new Date(year, month, 0).getDate();
    const soFar = data.filter(d => Number(d.date.slice(-2)) <= dayOfMonth).reduce((s, d) => s + d.totalAmount, 0);
    const daysInMonth = new Date(year, month, 0).getDate();
    prognosis = dayOfMonth > 0 ? (soFar / dayOfMonth) * daysInMonth : 0;
  }

  // Same month, previous year — for the sidebar comparison box.
  const lastYearWhere = { entityType };
  let lastYearAmount = 0;
  if (period === 'monthly_daily') {
    const lyFrom = new Date(year - 1, month - 1, 1);
    const lyTo   = new Date(year - 1, month - 1, new Date(year - 1, month, 0).getDate(), 23, 59, 59, 999);
    lastYearWhere.voucherDate = { gte: lyFrom, lte: lyTo };
    const [lyExp, lyInc] = await Promise.all([
      prisma.accVoucherExpense.findMany({ where: lastYearWhere, select: { totalAmount: true } }),
      prisma.accVoucherIncome.findMany({ where: { ...lastYearWhere, status: 'posted' }, select: { totalAmount: true } }),
    ]);
    lastYearAmount = [...lyExp, ...lyInc].reduce((s, v) => s + (Number(v.totalAmount) || 0), 0);

    if (entityType === 'non-corporate') {
      const lyClinic = await clinicSvc.getRevenueDashboard({
        period: 'monthly_daily', year: year - 1, month,
        department: 'ALL', subDept: 'ALL', consultant: 'ALL', paymentType: 'ALL',
      });
      lastYearAmount += lyClinic.data.reduce((s, d) => s + (Number(d.totalAmount) || 0), 0);
    }

    if (entityType === 'corporate') {
      const lyCheques = await prisma.clinicPanelChequeReceipt.findMany({
        where: { chequeDate: { gte: lyFrom, lte: lyTo } },
        select: { receivedAmount: true },
      });
      lastYearAmount += lyCheques.reduce((s, c) => s + (Number(c.receivedAmount) || 0), 0);
    }
  }

  const MN = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const trendData = period === 'monthly_daily'
    ? data.map(d => ({ label: d.date.slice(-2), totalPatients: d.totalPatients, totalAmount: d.totalAmount }))
    : period === 'multi_year'
    ? data.map(d => ({ label: String(d.year), totalPatients: d.totalPatients, totalAmount: d.totalAmount }))
    : data.map(d => ({ label: MN[d.month - 1], totalPatients: d.totalPatients, totalAmount: d.totalAmount }));

  return {
    period, year, month, data,
    summary: { totalPatients, totalAmount, incomeAmount, expenseAmount, netAmount, dailyAvg, prognosis, lastYearAmount, daysWithData },
    trendData,
  };
}

// Thin passthrough to Clinic's own per-department daily statement — used by
// the Inquiry calendar's double-click modal to show WHERE the Clinic-side
// "Income" for that day actually came from. Once a day is auto-closed, that
// revenue is already booked as a real Voucher Income (shown as its own card
// in the modal) — return null so it isn't shown/counted twice.
async function getClinicRevenueForDate(date) {
  const autoVoucher = await prisma.accVoucherIncome.findFirst({
    where: { entityType: 'non-corporate', source: 'auto', status: 'posted', voucherDate: new Date(date) },
    select: { id: true },
  });
  if (autoVoucher) return null;
  return clinicSvc.getDailyDepartmentStatement(date);
}

// Corporate's equivalent of getClinicRevenueForDate above — used by the
// Inquiry calendar's double-click modal to show WHICH Panel Cheques made up
// that day's Income (see getAccountsInquiryDashboard's Corporate merge).
// Each cheque can cover several admissions' Panel Billing at once — that
// count, plus the cheque's own totalAmount/deduction, is included so the
// modal shows exactly what was posted, not just a bare total.
async function getPanelChequeRevenueForDate(date) {
  const receipts = await prisma.clinicPanelChequeReceipt.findMany({
    where: { chequeDate: new Date(date) },
    include: { items: { select: { id: true } } },
    orderBy: { id: 'asc' },
  });
  if (!receipts.length) return { rows: [], total: { amount: 0, count: 0 } };

  // ClinicPanelChequeReceipt.panelCompanyId has no declared Prisma relation
  // (raw FK only) — same manual join clinic.service.js's own
  // getPanelChequeSummary already uses for this exact table.
  const companyIds = [...new Set(receipts.map((r) => r.panelCompanyId).filter(Boolean))];
  const companies = companyIds.length
    ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } })
    : [];
  const companyById = new Map(companies.map((c) => [c.id, c.name]));

  const rows = receipts.map((r) => ({
    id: r.id,
    companyName: companyById.get(r.panelCompanyId) || '—',
    chequeNo: r.chequeNo,
    billingMonth: r.billingMonth,
    billingYear: r.billingYear,
    admissionsCount: r.items.length,
    totalAmount: Number(r.totalAmount) || 0,
    receivedAmount: Number(r.receivedAmount) || 0,
    deduction: Number(r.deduction) || 0,
  }));

  const total = { amount: rows.reduce((s, r) => s + r.receivedAmount, 0), count: rows.length };
  return { rows, total };
}

// Single-day Income/Expense/Diff — same numbers the Inquiry calendar's day
// cell shows for that date, used to pre-fill the read-only diff hint on the
// Bank Deposit form when a "Deposit Of" date is picked.
async function getDailyIncomeExpenseDiff(date, entityType) {
  if (!date) throw Object.assign(new Error('Date is required'), { status: 400 });
  entityType = entityType || 'non-corporate';

  const where = { entityType, voucherDate: new Date(date) };
  const [expenses, incomes] = await Promise.all([
    prisma.accVoucherExpense.findMany({ where, select: { totalAmount: true } }),
    prisma.accVoucherIncome.findMany({ where: { ...where, status: 'posted' }, select: { totalAmount: true, source: true } }),
  ]);
  const expenseAmount = expenses.reduce((s, v) => s + (Number(v.totalAmount) || 0), 0);
  let incomeAmount = incomes.reduce((s, v) => s + (Number(v.totalAmount) || 0), 0);

  // Once the day is auto-closed, its Clinic revenue is already inside `incomes`
  // above (the frozen auto voucher) — only live-merge for still-open days.
  const alreadyClosed = incomes.some((v) => v.source === 'auto');
  if (entityType === 'non-corporate' && !alreadyClosed) {
    const clinic = await clinicSvc.getDailyDepartmentStatement(date);
    incomeAmount += Number(clinic.total.amount) || 0;
  }

  return { date, entityType, incomeAmount, expenseAmount, diff: incomeAmount - expenseAmount };
}

// ─── Day Close — auto Income Voucher generation ───────────────────────────────
// Every night at 8:00 AM (the hospital's business-day boundary) the previous
// business day is "closed": its Clinic patient revenue is booked as a real,
// frozen Voucher Income (one line per department) instead of being merged
// live into the dashboard on every request. See dayClose.job.js for the
// scheduler that calls this once a day.

async function ensureClinicIncomeCategories(entityType, departmentNames) {
  const names = [...new Set(departmentNames)];
  if (!names.length) return new Map();
  const existing = await prisma.accIncomeCategory.findMany({ where: { entityType, name: { in: names } } });
  const byName = new Map(existing.map((c) => [c.name, c]));
  for (const name of names) {
    if (byName.has(name)) continue;
    const created = await prisma.accIncomeCategory.create({ data: { name, entityType } });
    byName.set(name, created);
  }
  return byName;
}

// ─── Pending Income Drafts (owner, 2026-11-13) ───────────────────────────────
// Day Close's income voucher waits here: its lines can be changed, then it is
// posted only by hand ("Post Now"). Until then it isn't counted anywhere.

// Owner, 2026-11-18: a slip edited after 8:00 AM (the day still open while
// its voucher is pending) must reach the voucher. So a pending Day Close
// voucher that nobody has edited by hand is re-read from the Clinic figures
// whenever Pending Drafts loads and again on Post Now. One edited by hand
// (editedAt) is left as it is; `clinicNow` tells the screen whether the
// Clinic figures differ, and "Refresh from Clinic" brings them in.
const dayIsoOf = (d) => new Date(d).toISOString().slice(0, 10);
const linesKey = (entries, withText) => entries
  .map((e) => `${e.incomeCategoryName || ''}|${(Number(e.amount) || 0).toFixed(2)}${withText ? `|${e.particulars || ''}` : ''}`)
  .sort().join('\n');

async function replacePendingIncomeLines(v, clinic, { onlyIfUnedited, editedAt = null, editedByName = null } = {}) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.accVoucherIncome.updateMany({
      where: { id: v.id, status: 'pending', ...(onlyIfUnedited ? { editedAt: null } : {}) },
      data: { totalAmount: clinic.total, editedAt, editedByName },
    });
    if (!r.count) return false;
    await tx.accVoucherIncomeEntry.deleteMany({ where: { voucherId: v.id } });
    await tx.accVoucherIncomeEntry.createMany({ data: clinic.entries.map((e) => ({ voucherId: v.id, ...e })) });
    return true;
  });
}

// Brings an unedited pending Day Close voucher up to the Clinic figures.
// Returns the Clinic figures (null for a voucher that isn't Day Close's).
async function syncPendingIncomeFromClinic(v) {
  if (v.source !== 'auto') return null;
  const clinic = await clinicIncomeLines(dayIsoOf(v.voucherDate), v.entityType);
  if (!v.editedAt && clinic.total > 0 && linesKey(clinic.entries, true) !== linesKey(v.entries, true)) {
    await replacePendingIncomeLines(v, clinic, { onlyIfUnedited: true });
  }
  return clinic;
}

async function getPendingIncomeDrafts(entityType) {
  const load = () => prisma.accVoucherIncome.findMany({
    where: { entityType, status: 'pending' },
    include: { entries: { orderBy: { id: 'asc' } } },
    orderBy: [{ voucherDate: 'asc' }, { id: 'asc' }],
  });
  const before = await load();
  const clinicById = new Map();
  for (const v of before) {
    try { clinicById.set(v.id, await syncPendingIncomeFromClinic(v)); } catch { /* show it as saved */ }
  }
  const list = await load();
  return list.map((v) => {
    const clinic = clinicById.get(v.id);
    return {
      ...v,
      clinicNow: clinic ? {
        total: clinic.total,
        // Clinic figures differ from the voucher (only possible once edited by hand).
        changed: linesKey(clinic.entries, false) !== linesKey(v.entries, false),
      } : null,
    };
  });
}

// "Refresh from Clinic": the voucher's lines become the Clinic figures again
// and it follows them from now on (the hand edit is dropped).
async function refreshPendingIncomeDraft(id) {
  const v = await loadPendingIncome(id);
  if (v.source !== 'auto') throw Object.assign(new Error('Only the Day Close voucher can be refreshed from the Clinic'), { status: 400 });
  const clinic = await clinicIncomeLines(dayIsoOf(v.voucherDate), v.entityType);
  if (!(clinic.total > 0)) throw Object.assign(new Error('The Clinic shows no income for this day now'), { status: 400 });
  const ok = await replacePendingIncomeLines(v, clinic, { onlyIfUnedited: false });
  if (!ok) throw Object.assign(new Error('This voucher is already posted'), { status: 409 });
  return prisma.accVoucherIncome.findUnique({ where: { id: v.id }, include: { entries: { orderBy: { id: 'asc' } } } });
}

async function loadPendingIncome(id) {
  const v = await prisma.accVoucherIncome.findUnique({ where: { id: Number(id) } });
  if (!v) throw Object.assign(new Error('Voucher not found'), { status: 404 });
  if (v.status !== 'pending') throw Object.assign(new Error('This voucher is already posted'), { status: 409 });
  return v;
}

// Replaces the lines: [{ incomeCategoryId, amount, particulars }].
async function updatePendingIncomeDraft(id, { entries, userName } = {}) {
  const v = await loadPendingIncome(id);
  const list = (Array.isArray(entries) ? entries : []).map((e, i) => {
    const amount = Number(e.amount);
    if (!Number.isFinite(amount) || amount < 0) throw Object.assign(new Error(`Line ${i + 1}: enter a valid amount`), { status: 400 });
    if (!e.incomeCategoryId) throw Object.assign(new Error(`Line ${i + 1}: select an income category`), { status: 400 });
    return { incomeCategoryId: Number(e.incomeCategoryId), amount, particulars: String(e.particulars ?? '').trim() || null };
  });
  if (!list.length) throw Object.assign(new Error('At least one line is required'), { status: 400 });
  const cats = await prisma.accIncomeCategory.findMany({
    where: { id: { in: [...new Set(list.map((e) => e.incomeCategoryId))] }, entityType: v.entityType },
    select: { id: true, name: true },
  });
  const nameById = new Map(cats.map((c) => [c.id, c.name]));
  const missing = list.find((e) => !nameById.has(e.incomeCategoryId));
  if (missing) throw Object.assign(new Error('Income category not found'), { status: 400 });
  const totalAmount = list.reduce((s, e) => s + e.amount, 0);

  await prisma.$transaction(async (tx) => {
    // Still pending at save time (not posted from another PC meanwhile).
    const r = await tx.accVoucherIncome.updateMany({
      where: { id: v.id, status: 'pending' },
      // Edited by hand: from now on it no longer follows the Clinic figures.
      data: { totalAmount, editedAt: new Date(), editedByName: String(userName || '').trim() || null },
    });
    if (!r.count) throw Object.assign(new Error('This voucher is already posted'), { status: 409 });
    await tx.accVoucherIncomeEntry.deleteMany({ where: { voucherId: v.id } });
    await tx.accVoucherIncomeEntry.createMany({
      data: list.map((e) => ({
        voucherId: v.id, incomeCategoryId: e.incomeCategoryId, incomeCategoryName: nameById.get(e.incomeCategoryId),
        amount: e.amount, particulars: e.particulars,
      })),
    });
  });
  return prisma.accVoucherIncome.findUnique({ where: { id: v.id }, include: { entries: { orderBy: { id: 'asc' } } } });
}

async function postPendingIncomeDraft(id, { userName } = {}) {
  const v = await loadPendingIncome(id);
  // Not edited by hand: post the Clinic figures as they are now.
  if (!v.editedAt && v.source === 'auto') {
    const withLines = await prisma.accVoucherIncome.findUnique({ where: { id: v.id }, include: { entries: true } });
    await syncPendingIncomeFromClinic(withLines);
  }
  const r = await prisma.accVoucherIncome.updateMany({
    where: { id: v.id, status: 'pending' },
    data: { status: 'posted', postedAt: new Date(), postedByName: String(userName || '').trim() || null },
  });
  if (!r.count) throw Object.assign(new Error('This voucher is already posted'), { status: 409 });
  return prisma.accVoucherIncome.findUnique({ where: { id: v.id }, include: { entries: true } });
}

// The day's Clinic income as voucher lines — one per department.
async function clinicIncomeLines(date, entityType) {
  const stmt = await clinicSvc.getDailyDepartmentStatement(date);
  const rows = stmt.rows.filter((r) => Number(r.amount) > 0);
  const categories = await ensureClinicIncomeCategories(entityType, rows.map((r) => r.department));
  return {
    total: Number(stmt.total.amount) || 0,
    entries: rows.map((r) => ({
      incomeCategoryId:   categories.get(r.department)?.id || null,
      incomeCategoryName: r.department,
      amount:             Number(r.amount) || 0,
      particulars:        `Auto day-close — ${r.count} patient(s)`,
    })),
  };
}

async function generateAutoIncomeVoucherForDate(date, entityType = 'non-corporate') {
  const existing = await prisma.accVoucherIncome.findFirst({
    where: { entityType, source: 'auto', voucherDate: new Date(date) },
    include: { entries: true },
  });
  if (existing) return existing;

  const clinic = await clinicIncomeLines(date, entityType);
  const amount = clinic.total;
  if (amount <= 0) return null;

  const voucherNo = await generateIncomeVoucherNo(entityType, date);

  return prisma.accVoucherIncome.create({
    data: {
      voucherNo,
      voucherType: 'AUTO',
      voucherDate: new Date(date),
      mode: 'system',
      entityType,
      totalAmount: amount,
      source: 'auto',
      // Owner, 2026-11-13: Day Close no longer posts it — it waits in
      // Pending Drafts to be checked/edited and posted with "Post Now".
      status: 'pending',
      entries: { create: clinic.entries },
    },
    include: { entries: true },
  });
}

module.exports = {
  getChequePresentation, markChequePresented, unmarkChequePresented,
  appendVoucherExpenseEntry, removeVoucherExpenseEntry, assertEntriesPayable, getPendingDraftReservations,
  getAllocationUsage,
  getMainGLs, createMainGL, updateMainGL, deleteMainGL,
  getSubGLs, createSubGL, updateSubGL, deleteSubGL,
  getMainAccounts, createMainAccount, updateMainAccount, deleteMainAccount,
  getSubAccounts, createSubAccount, updateSubAccount, deleteSubAccount,
  copyChartToCorporate, getPendingGrnQueue, getEmployeesDueForSalary,
  getSalaryCeilingMonth, getSalaryLockSetting, setSalaryLockOverride, getGlobalOldestUnpaidSalaryMonth,
  getPayeeHeads, createPayeeHead, updatePayeeHead, deletePayeeHead, addHeadAccount, removeHeadAccount, addInventoryHeadMainAccount, removeInventoryHeadMainAccount,
  getSurgeryHeadForMainAccount, addPayeeHeadStaffCategory, removePayeeHeadStaffCategory, getSurgeryPayeesForHead,
  getIpdConsultantHeadForMainAccount, getPendingConsultantFees, getAdvanceLoanVoucherAccountChain, getRefundVoucherAccountChain, getDiscountVoucherAccountChain,
  getPayeeEntries, createPayeeEntry, deletePayeeEntry, bulkSavePayeeEntries, getEmployeeList, getSupplierList, getDoctorList, getInventorySubcategories, getInventoryItemsBySubcategory, getInventoryItemsForHead, linkCustomHeadToInventoryHead, unlinkCustomHeadFromInventoryHead, getInventoryHeadForMainAccount,
  getBankAccounts, createBankAccount, updateBankAccount, deleteBankAccount, setDefaultBankAccount,
  getChequeSerials, createChequeSerial, deleteChequeSerial, getNextChequeSerial, getNextCashSerial,
  getIncomeCategories, createIncomeCategory, updateIncomeCategory, deleteIncomeCategory,
  getAllPayeeEntries, createVoucherExpense, getVoucherExpenses, listVoucherExpenseNumbers, updateVoucherExpense, deleteVoucherExpense,
  saveDraftExpenseEntry, saveClinicRefundDraft, getDraftExpenses, deleteDraftExpense, moveDraftExpense, setDraftBank, setDraftCash, setDraftsBank, setDraftsCash, flashDraftsToVouchers, getBusinessDate,
  getPayeeEntriesBySubAccount, getSupplierGRNs, getSupplierMaintenance, getConsultantVisits,
  createVoucherIncome, getVoucherIncomes, updateVoucherIncome,
  getNextVoucherNo,
  getVouchersForReprint, getVoucherSummaryMatrix, getIncomeSummaryMatrix, bulkImportIncomeSummary, getDistinctPayeeNames, getGLBalanceReport, getConsultantPaymentHistory, getSupplierPaymentHistory,
  createBankDeposit, getBankDeposits, getBankDepositForDate,
  bulkImportBankStatement, getBankStatementLines,
  getUnpresentedChequeList, confirmChequeMatch, getChequeWiseVoucherSummary,
  createBankDepositAdj, getBankDepositAdjs,
  getVoucherSummary,
  getAccountsInquiryDashboard,
  getClinicRevenueForDate,
  getPanelChequeRevenueForDate,
  getDailyIncomeExpenseDiff,
  generateAutoIncomeVoucherForDate,
  getPendingIncomeDrafts, updatePendingIncomeDraft, postPendingIncomeDraft, refreshPendingIncomeDraft,
};

async function getVoucherSummary({ entityType, voucherFrom, voucherTo, supplierId, mainAccountId, dateFrom, dateTo }) {
  const where = { entityType };
  if (voucherFrom || voucherTo) {
    where.voucherNo = {};
    if (voucherFrom) where.voucherNo.gte = voucherFrom;
    if (voucherTo)   where.voucherNo.lte = voucherTo;
  }
  if (dateFrom || dateTo) {
    where.voucherDate = {};
    if (dateFrom) where.voucherDate.gte = new Date(dateFrom);
    if (dateTo)   where.voucherDate.lte = new Date(new Date(dateTo).setHours(23, 59, 59, 999));
  }

  let vouchers = await prisma.accVoucherExpense.findMany({
    where,
    include: { entries: true },
    orderBy: [{ voucherDate: 'asc' }, { voucherNo: 'asc' }],
  });

  if (supplierId) {
    const supplier = await prisma.inventorySupplier.findUnique({ where: { id: Number(supplierId) }, select: { name: true } });
    if (supplier) {
      vouchers = vouchers.filter((v) => v.entries.some((e) => e.payeeName === supplier.name));
    }
  }

  if (mainAccountId) {
    vouchers = vouchers.filter((v) => v.entries.some((e) => e.mainAccountId === Number(mainAccountId)));
  }

  if (!vouchers.length) return [];

  const allEntries = vouchers.flatMap((v) => v.entries);
  const mainGlIds  = [...new Set(allEntries.map((e) => e.mainGlId).filter(Boolean))];
  const subGlIds   = [...new Set(allEntries.map((e) => e.subGlId).filter(Boolean))];
  const mainAccIds = [...new Set(allEntries.map((e) => e.mainAccountId).filter(Boolean))];
  const subAccIds  = [...new Set(allEntries.map((e) => e.subAccountId).filter(Boolean))];

  const [mainGLs, subGLs, mainAccs, subAccs] = await Promise.all([
    mainGlIds.length  ? prisma.accMainGL.findMany({ where: { id: { in: mainGlIds } } })       : [],
    subGlIds.length   ? prisma.accSubGL.findMany({ where: { id: { in: subGlIds } } })         : [],
    mainAccIds.length ? prisma.accMainAccount.findMany({ where: { id: { in: mainAccIds } } }) : [],
    subAccIds.length  ? prisma.accSubAccount.findMany({ where: { id: { in: subAccIds } } })   : [],
  ]);

  const mgMap = Object.fromEntries(mainGLs.map((x) => [x.id, x.name]));
  const sgMap = Object.fromEntries(subGLs.map((x) => [x.id, x.name]));
  const maMap = Object.fromEntries(mainAccs.map((x) => [x.id, x.name]));
  const saMap = Object.fromEntries(subAccs.map((x) => [x.id, x.name]));

  return vouchers.map((v) => ({
    ...v,
    entries: v.entries.map((e) => ({
      ...e,
      mainGlName:      mgMap[e.mainGlId]      || '',
      subGlName:       sgMap[e.subGlId]       || '',
      mainAccountName: maMap[e.mainAccountId] || '',
      subAccountName:  saMap[e.subAccountId]  || '',
    })),
  }));
}
