const prisma = require('../../config/db');
const { fullPatientName } = require('../../utils/patientName');

const ACTIVE = 'active';
const INACTIVE = 'inactive';
const USEFUL_LIFE_UNITS = ['years', 'months', 'hours'];

let usefulLifeUnitColumnEnsured = false;
let masterCodesNormalized = false;

async function ensureUsefulLifeUnitColumn() {
  if (usefulLifeUnitColumnEnsured) return;

  await prisma.$executeRawUnsafe(
    "ALTER TABLE \"InventoryItem\" ADD COLUMN IF NOT EXISTS \"usefulLifeUnit\" TEXT DEFAULT 'years'"
  );

  usefulLifeUnitColumnEnsured = true;
}

function normalizeStatus(value) {
  const v = String(value || ACTIVE).trim().toLowerCase();
  return v === INACTIVE ? INACTIVE : ACTIVE;
}

function padSequence(num) {
  return String(num).padStart(3, '0');
}

function padTwo(num) {
  return String(num).padStart(2, '0');
}

function parseTwoDigitCode(value) {
  const raw = String(value || '').trim();
  if (!/^\d{2}$/.test(raw)) return null;
  return raw;
}

function getDatePrefix(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

function normalizeCodeSuffix(value) {
  return String(value || '').trim().toLowerCase();
}

async function generateDateCode(modelKey, codeField = 'code') {
  const prefix = getDatePrefix();
  const latest = await prisma[modelKey].findFirst({
    where: {
      [codeField]: {
        startsWith: prefix,
      },
    },
    orderBy: {
      [codeField]: 'desc',
    },
    select: {
      [codeField]: true,
    },
  });

  let nextSeq = 1;
  if (latest?.[codeField]) {
    const tail = String(latest[codeField]).slice(8);
    const parsed = Number(tail);
    nextSeq = Number.isFinite(parsed) && parsed > 0 ? parsed + 1 : 1;
  }

  return `${prefix}${padSequence(nextSeq)}`;
}

async function generateDocCode(modelKey, suffix, codeField = 'code') {
  const prefix = getDatePrefix();
  const safeSuffix = normalizeCodeSuffix(suffix);
  const latest = await prisma[modelKey].findFirst({
    where: {
      [codeField]: {
        startsWith: prefix,
      },
    },
    orderBy: {
      [codeField]: 'desc',
    },
    select: {
      [codeField]: true,
    },
  });

  let nextSeq = 1;
  if (latest?.[codeField]) {
    const code = String(latest[codeField]);
    const [head] = code.split('-');
    const tail = String(head || '').slice(8);
    const parsed = Number(tail);
    nextSeq = Number.isFinite(parsed) && parsed > 0 ? parsed + 1 : 1;
  }

  return `${prefix}${padSequence(nextSeq)}-${safeSuffix}`;
}

async function generateTwoDigitMasterCode(modelKey, extraWhere = {}) {
  const existing = await prisma[modelKey].findMany({
    where: extraWhere,
    select: { code: true },
  });

  let maxCode = 0;
  existing.forEach((row) => {
    const parsed = Number(parseTwoDigitCode(row?.code));
    if (Number.isFinite(parsed)) {
      maxCode = Math.max(maxCode, parsed);
    }
  });

  return padTwo(maxCode + 1);
}

async function generateSubcategoryCode(categoryId) {
  const category = await prisma.inventoryCategory.findUnique({
    where: { id: categoryId },
    select: { code: true },
  });
  if (!category) throw new Error('Category not found');
  const catCode = String(category.code || '');
  const existing = await prisma.inventorySubcategory.findMany({
    where: { categoryId },
    select: { code: true },
  });
  let maxSeq = 0;
  existing.forEach((row) => {
    const code = String(row.code || '');
    if (code.startsWith(catCode) && code.length === catCode.length + 2) {
      const seq = Number(code.slice(catCode.length));
      if (Number.isFinite(seq) && seq > 0) maxSeq = Math.max(maxSeq, seq);
    }
  });
  return `${catCode}${padTwo(maxSeq + 1)}`;
}

async function ensureMasterCodeNormalization() {
  if (masterCodesNormalized) return;

  await prisma.$transaction(async (tx) => {
    const categories = await tx.inventoryCategory.findMany({
      orderBy: [{ id: 'asc' }],
      select: { id: true, code: true },
    });

    const subcategories = await tx.inventorySubcategory.findMany({
      orderBy: [{ categoryId: 'asc' }, { id: 'asc' }],
      select: { id: true, categoryId: true, code: true },
    });

    const categoriesNeedNormalization = categories.some((row) => !parseTwoDigitCode(row.code));
    const subcategoriesNeedNormalization = subcategories.some((row) => !/^\d{4}$/.test(String(row.code || '')));

    if (!categoriesNeedNormalization && !subcategoriesNeedNormalization) {
      return;
    }

    await Promise.all(categories.map((row) =>
      tx.inventoryCategory.update({
        where: { id: row.id },
        data: { code: `TMP-CAT-${row.id}` },
      })
    ));

    await Promise.all(subcategories.map((row) =>
      tx.inventorySubcategory.update({
        where: { id: row.id },
        data: { code: `TMP-SUB-${row.id}` },
      })
    ));

    await Promise.all(categories.map((row, index) =>
      tx.inventoryCategory.update({
        where: { id: row.id },
        data: { code: padTwo(index + 1) },
      })
    ));

    const categoryCodeMap = {};
    categories.forEach((row, index) => {
      categoryCodeMap[row.id] = padTwo(index + 1);
    });
    const subSeqByCat = {};
    const subcategoryUpdates = subcategories.map((row) => {
      const catCode = categoryCodeMap[row.categoryId] || '00';
      subSeqByCat[row.categoryId] = (subSeqByCat[row.categoryId] || 0) + 1;
      return { id: row.id, code: `${catCode}${padTwo(subSeqByCat[row.categoryId])}` };
    });
    await Promise.all(subcategoryUpdates.map((u) =>
      tx.inventorySubcategory.update({
        where: { id: u.id },
        data: { code: u.code },
      })
    ));
  });

  masterCodesNormalized = true;
}

async function generateInventoryItemCode({ categoryId, subcategoryId }) {
  await ensureMasterCodeNormalization();

  const parsedCategoryId = Number(categoryId);
  const parsedSubcategoryId = Number(subcategoryId);

  const [categoryRow, subcategoryRow] = await Promise.all([
    prisma.inventoryCategory.findUnique({ where: { id: parsedCategoryId }, select: { id: true, code: true } }),
    prisma.inventorySubcategory.findUnique({ where: { id: parsedSubcategoryId }, select: { id: true, code: true, categoryId: true } }),
  ]);

  if (!categoryRow) throw new Error('Selected category does not exist');
  if (!subcategoryRow) throw new Error('Selected subcategory does not exist');
  if (Number(subcategoryRow.categoryId) !== parsedCategoryId) {
    throw new Error('Selected subcategory does not belong to selected category');
  }

  const [categorySequence, subcategorySequence] = await Promise.all([
    prisma.inventoryCategory.count({ where: { id: { lte: parsedCategoryId } } }),
    prisma.inventorySubcategory.count({ where: { categoryId: parsedCategoryId, id: { lte: parsedSubcategoryId } } }),
  ]);

  const categoryPart = parseTwoDigitCode(categoryRow.code) || padTwo(categorySequence);
  const subCode = String(subcategoryRow.code || '');
  const subcategoryPart = subCode.length === 4 ? subCode.slice(2) : (parseTwoDigitCode(subCode) || padTwo(subcategorySequence));
  const itemPrefix = `PD${categoryPart}${subcategoryPart}`;

  const latestInSubcategory = await prisma.inventoryItem.findFirst({
    where: {
      categoryId: parsedCategoryId,
      subcategoryId: parsedSubcategoryId,
      code: {
        startsWith: itemPrefix,
      },
    },
    orderBy: { code: 'desc' },
    select: { code: true },
  });

  let nextItemSequence = 1;
  if (latestInSubcategory?.code) {
    const tail = String(latestInSubcategory.code).slice(itemPrefix.length);
    const parsedTail = Number(tail);
    if (Number.isFinite(parsedTail) && parsedTail > 0) {
      nextItemSequence = parsedTail + 1;
    }
  }

  // Retry mechanism to ensure uniqueness
  let generatedCode = `${itemPrefix}${padSequence(nextItemSequence)}`;
  let retries = 0;
  const maxRetries = 10;

  while (retries < maxRetries) {
    const existingCode = await prisma.inventoryItem.findUnique({ where: { code: generatedCode } });
    if (!existingCode) {
      return generatedCode;
    }
    // Code exists, increment and try again
    nextItemSequence += 1;
    generatedCode = `${itemPrefix}${padSequence(nextItemSequence)}`;
    retries += 1;
  }

  throw new Error('Could not generate unique item code after multiple attempts');
}

function normalizeSearch(search) {
  return String(search || '').trim();
}

function parsePositiveNumber(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n;
}

function parseOptionalDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseOptionalString(value) {
  const v = String(value || '').trim();
  return v ? v : null;
}

function normalizeCustomerType(value) {
  const v = String(value || 'walking').trim().toLowerCase();
  if (v === 'customer') return 'customer';
  if (v === 'admission') return 'admission';
  if (v === 'panel_opd') return 'panel_opd';
  return 'walking';
}

// A patient's bill (admission, or a panel OPD slip — migration 050): stock
// has already gone out on the GIN, so the invoice moves none.
const isPatientBillType = (t) => t === 'admission' || t === 'panel_opd';
const isNamedCustomerType = (t) => t === 'customer' || isPatientBillType(t);

function buildSearchFilter(search, fields) {
  const q = normalizeSearch(search);
  if (!q) return {};

  return {
    OR: fields.map((f) => ({
      [f]: { contains: q, mode: 'insensitive' },
    })),
  };
}

function buildStatusFilter(status) {
  if (!status) return {};
  const normalized = String(status).toLowerCase();
  if (normalized !== ACTIVE && normalized !== INACTIVE) return {};
  return { status: normalized };
}

async function listCategories({ search, status }) {
  await ensureMasterCodeNormalization();

  return prisma.inventoryCategory.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'name']),
      ...buildStatusFilter(status),
    },
    include: {
      _count: {
        select: { subcategories: true, items: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createCategory(payload) {
  await ensureMasterCodeNormalization();

  const name = String(payload.name || '').trim();
  const duplicate = await prisma.inventoryCategory.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
  if (duplicate) throw new Error('Category with this name already exists');

  const status = normalizeStatus(payload.status);
  const code = parseTwoDigitCode(payload.code) || await generateTwoDigitMasterCode('inventoryCategory');

  return prisma.inventoryCategory.create({
    data: {
      code,
      name,
      status,
    },
  });
}

async function listSubcategories({ search, status, categoryId }) {
  await ensureMasterCodeNormalization();

  const parsedCategoryId = parsePositiveNumber(categoryId);
  return prisma.inventorySubcategory.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'name']),
      ...buildStatusFilter(status),
      ...(parsedCategoryId ? { categoryId: parsedCategoryId } : {}),
    },
    include: {
      category: true,
      _count: {
        select: { items: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createSubcategory(payload) {
  await ensureMasterCodeNormalization();

  const name = String(payload.name || '').trim();
  const catId = Number(payload.categoryId);
  const duplicate = await prisma.inventorySubcategory.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, categoryId: catId }, select: { id: true } });
  if (duplicate) throw new Error('Subcategory with this name already exists in the selected category');

  const status = normalizeStatus(payload.status);

  // Never use a user-supplied code for subcategories — always auto-generate
  let code = await generateSubcategoryCode(catId);

  // Safety: if generated code already exists globally, keep incrementing
  let attempt = 0;
  while (attempt < 10) {
    const codeExists = await prisma.inventorySubcategory.findFirst({ where: { code }, select: { id: true } });
    if (!codeExists) break;
    attempt++;
    const category = await prisma.inventoryCategory.findUnique({ where: { id: catId }, select: { code: true } });
    const catCode = String(category?.code || '');
    const existing = await prisma.inventorySubcategory.findMany({ where: { categoryId: catId }, select: { code: true } });
    let maxSeq = 0;
    existing.forEach((row) => {
      const c = String(row.code || '');
      if (c.startsWith(catCode) && c.length === catCode.length + 2) {
        const seq = Number(c.slice(catCode.length));
        if (Number.isFinite(seq) && seq > 0) maxSeq = Math.max(maxSeq, seq);
      }
    });
    code = `${catCode}${String(maxSeq + 1 + attempt).padStart(2, '0')}`;
  }

  return prisma.inventorySubcategory.create({
    data: {
      code,
      name,
      status,
      categoryId: Number(payload.categoryId),
    },
  });
}

async function listSuppliers({ search, status }) {
  return prisma.inventorySupplier.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'name', 'address', 'contactDetails', 'bankingDetails']),
      ...buildStatusFilter(status),
    },
    include: {
      _count: {
        select: { items: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createSupplier(payload) {
  const name = String(payload.name || '').trim();
  const duplicate = await prisma.inventorySupplier.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
  if (duplicate) throw new Error('Supplier with this name already exists');

  const status = normalizeStatus(payload.status);
  const code = String(payload.code || '').trim() || await generateTwoDigitMasterCode('inventorySupplier');

  return prisma.inventorySupplier.create({
    data: {
      code,
      name: String(payload.name || '').trim(),
      address: payload.address ? String(payload.address).trim() : null,
      contactDetails: payload.contactDetails ? String(payload.contactDetails).trim() : null,
      bankingDetails: payload.bankingDetails ? String(payload.bankingDetails).trim() : null,
      status,
    },
  });
}

async function listStorages({ search, status }) {
  return prisma.inventoryStorage.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'name', 'numberAllotment']),
      ...buildStatusFilter(status),
    },
    include: {
      _count: {
        select: { items: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createStorage(payload) {
  const name = String(payload.name || '').trim();
  const duplicate = await prisma.inventoryStorage.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
  if (duplicate) throw new Error('Storage with this name already exists');

  const status = normalizeStatus(payload.status);
  const code = String(payload.code || '').trim() || await generateTwoDigitMasterCode('inventoryStorage');

  return prisma.inventoryStorage.create({
    data: {
      code,
      name: String(payload.name || '').trim(),
      numberAllotment: payload.numberAllotment ? String(payload.numberAllotment).trim() : null,
      status,
    },
  });
}

async function listDepartments({ search, status }) {
  return prisma.inventoryDepartment.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'name']),
      ...buildStatusFilter(status),
    },
    include: {
      _count: {
        select: { gds: true, gins: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createDepartment(payload) {
  const name = String(payload.name || '').trim();
  const duplicate = await prisma.inventoryDepartment.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
  if (duplicate) throw new Error('Department with this name already exists');

  const status = normalizeStatus(payload.status);
  const code = String(payload.code || '').trim() || await generateTwoDigitMasterCode('inventoryDepartment');

  return prisma.inventoryDepartment.create({
    data: {
      code,
      name: String(payload.name || '').trim(),
      status,
    },
  });
}

async function listDemandCategoryTypes({ search, status }) {
  return prisma.inventoryDemandCategoryType.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'name']),
      ...buildStatusFilter(status),
    },
    include: {
      _count: {
        select: { gds: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createDemandCategoryType(payload) {
  const status = normalizeStatus(payload.status);
  const code = String(payload.code || '').trim() || await generateDateCode('inventoryDemandCategoryType');

  return prisma.inventoryDemandCategoryType.create({
    data: {
      code,
      name: String(payload.name || '').trim(),
      status,
    },
  });
}

async function getLastGrnRateForItemLikeName(itemName) {
  const normalizedName = String(itemName || '').trim();
  if (!normalizedName) return null;

  const existingItem = await prisma.inventoryItem.findFirst({
    where: {
      name: { equals: normalizedName, mode: 'insensitive' },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });

  if (!existingItem) return null;

  const movement = await prisma.inventoryStockMovement.findFirst({
    where: {
      itemId: existingItem.id,
      movementType: 'IN',
      referenceType: 'GRN',
      unitRate: { not: null },
    },
    orderBy: { createdAt: 'desc' },
    select: { unitRate: true },
  });

  if (!movement?.unitRate) return null;
  return movement.unitRate;
}

async function validateActiveMasterRecords({ categoryId, subcategoryId, supplierId, storageId }) {
  const parsedStorageId = parsePositiveNumber(storageId);
  const parsedSupplierId = parsePositiveNumber(supplierId);

  const [category, subcategory, supplier, storage] = await Promise.all([
    prisma.inventoryCategory.findUnique({ where: { id: Number(categoryId) } }),
    prisma.inventorySubcategory.findUnique({ where: { id: Number(subcategoryId) } }),
    parsedSupplierId
      ? prisma.inventorySupplier.findUnique({ where: { id: parsedSupplierId } })
      : Promise.resolve(null),
    parsedStorageId
      ? prisma.inventoryStorage.findUnique({ where: { id: Number(parsedStorageId) } })
      : Promise.resolve(null),
  ]);

  if (!category) throw new Error('Selected category does not exist');
  if (!subcategory) throw new Error('Selected subcategory does not exist');
  if (parsedSupplierId && !supplier) throw new Error('Selected supplier/vendor does not exist');
  if (parsedStorageId && !storage) throw new Error('Selected storage/shelf does not exist');

  if (subcategory.categoryId !== Number(categoryId)) {
    throw new Error('Selected subcategory does not belong to selected category');
  }

  if (category.status !== ACTIVE) throw new Error('Selected category is inactive');
  if (subcategory.status !== ACTIVE) throw new Error('Selected subcategory is inactive');
  if (parsedSupplierId && supplier && supplier.status !== ACTIVE) throw new Error('Selected supplier/vendor is inactive');
  if (storage && storage.status !== ACTIVE) throw new Error('Selected storage/shelf is inactive');
}

async function listItems({ search, status, categoryId, supplierId, assetType }) {
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSupplierId = parsePositiveNumber(supplierId);

  const items = await prisma.inventoryItem.findMany({
    where: {
      ...buildStatusFilter(status),
      ...buildSearchFilter(search, ['code', 'name', 'itemType', 'unit']),
      ...(parsedCategoryId ? { categoryId: parsedCategoryId } : {}),
      ...(parsedSupplierId ? { supplierId: parsedSupplierId } : {}),
      ...(assetType ? { itemType: assetType } : {}),
    },
    include: {
      category: true,
      subcategory: true,
      storage: true,
      reorderAlerts: {
        where: { status: 'open' },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  // Opening-stock-specific quantity, separate from currentStock (which also
  // folds in anything received later via GRN) — the Edit form needs this
  // exact figure so editing opening stock never double-counts GRN receipts
  // as if they were part of the original opening count.
  const openingMovements = await prisma.inventoryStockMovement.findMany({
    where: { itemId: { in: items.map((i) => i.id) }, referenceType: 'OPENING' },
    select: { itemId: true, quantity: true },
  });
  const openingByItem = new Map(openingMovements.map((m) => [m.itemId, Number(m.quantity) || 0]));
  return items.map((i) => ({ ...i, openingStock: openingByItem.get(i.id) || 0 }));
}

async function listPurchaseOrders({ search, status, supplierId, itemId, dateFrom, dateTo, assetType }) {
  const parsedSupplierId = parsePositiveNumber(supplierId);
  const parsedItemId = parsePositiveNumber(itemId);

  return prisma.inventoryPurchaseOrder.findMany({
    where: {
      ...buildStatusFilter(status),
      ...buildSearchFilter(search, ['code', 'lastPurchaseSupplier']),
      ...(parsedSupplierId ? { supplierId: parsedSupplierId } : {}),
      ...(parsedItemId ? { itemId: parsedItemId } : {}),
      ...(dateFrom || dateTo
        ? {
            poDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {}),
      ...(assetType ? { item: { itemType: assetType } } : {}),
    },
    include: {
      supplier: true,
      item: true,
      category: true,
      subcategory: true,
      grn: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createPurchaseOrderLine(tx, payload, { code } = {}) {
  const supplierId = Number(payload.supplierId);
  const itemId = Number(payload.itemId);
  const requiredQuantity = parsePositiveNumber(payload.requiredQuantity);

  if (!Number.isFinite(requiredQuantity) || requiredQuantity <= 0) {
    throw new Error('requiredQuantity must be a positive number');
  }

  const [supplier, item, latestGrn] = await Promise.all([
    prisma.inventorySupplier.findUnique({ where: { id: supplierId } }),
    prisma.inventoryItem.findUnique({ where: { id: itemId }, include: { category: true, subcategory: true } }),
    prisma.inventoryGRN.findFirst({
      where: { itemId },
      include: { supplier: true },
      orderBy: { receivedDate: 'desc' },
    }),
  ]);

  if (!supplier) throw new Error('Selected supplier does not exist');
  if (!item) throw new Error('Selected item does not exist');
  if (supplier.status !== ACTIVE) throw new Error('Selected supplier is inactive');
  if (item.status !== ACTIVE) throw new Error('Selected item is inactive');
  
  // Check if supplier is in item's suppliers array
  const itemSupplierIds = Array.isArray(item.supplierId) ? item.supplierId : [];
  if (itemSupplierIds.length > 0 && !itemSupplierIds.includes(supplierId)) {
    throw new Error('Selected item does not belong to selected supplier');
  }

  let orderedRate = parsePositiveNumber(payload.orderedRate);
  if (!Number.isFinite(orderedRate)) {
    if (latestGrn?.receivedRate) orderedRate = Number(latestGrn.receivedRate);
    else throw new Error('orderedRate is required because item has never been purchased before');
  }

  const poCode = String(code || payload.code || '').trim() || await generateDocCode('inventoryPurchaseOrder', 'po');

  return tx.inventoryPurchaseOrder.create({
    data: {
      code: poCode,
      supplierId,
      itemId,
      categoryId: item.categoryId,
      subcategoryId: item.subcategoryId,
      inHandQuantity: parsePositiveNumber(payload.inHandQuantity, item.currentStock) || 0,
      requiredQuantity,
      orderedRate,
      expectedDate: new Date(payload.expectedDate),
      poDate: payload.poDate ? new Date(payload.poDate) : new Date(),
      lastPurchaseDate: latestGrn?.receivedDate || null,
      lastPurchaseSupplier: latestGrn?.supplier?.name || null,
      lastPurchaseRate: latestGrn?.receivedRate || null,
      lastPurchaseQuantity: latestGrn?.receivedQuantity || null,
      status: 'open',
    },
    include: {
      supplier: true,
      item: true,
      category: true,
      subcategory: true,
    },
  });
}

async function createPurchaseOrder(payload) {
  const hasMultiItems = Array.isArray(payload.items) && payload.items.length > 0;

  if (!hasMultiItems) {
    return createPurchaseOrderLine(prisma, payload);
  }

  const supplierId = Number(payload.supplierId);
  const lines = payload.items.map((line) => ({
    itemId: Number(line.itemId),
    requiredQuantity: Number(line.requiredQuantity),
    orderedRate: line.orderedRate,
    inHandQuantity: line.inHandQuantity,
  }));

  if (!Number.isFinite(supplierId) || supplierId <= 0) {
    throw new Error('supplierId is required');
  }

  if (lines.length === 0) {
    throw new Error('At least one item is required');
  }

  const rootCode = String(payload.code || '').trim() || await generateDocCode('inventoryPurchaseOrder', 'po');

  return prisma.$transaction(async (tx) => {
    const created = [];

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const lineCode = lines.length === 1
        ? rootCode
        : `${rootCode}-${String(index + 1).padStart(2, '0')}`;

      // eslint-disable-next-line no-await-in-loop
      const po = await createPurchaseOrderLine(tx, {
        ...payload,
        supplierId,
        ...line,
      }, {
        code: lineCode,
      });

      created.push(po);
    }

    return {
      batchCode: rootCode,
      supplierId,
      totalLines: created.length,
      records: created,
    };
  });
}

async function listGRNs({ search, supplierId, itemId, categoryId, subcategoryId, dateFrom, dateTo, assetType }) {
  const parsedSupplierId = parsePositiveNumber(supplierId);
  const parsedItemId = parsePositiveNumber(itemId);
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);

  return prisma.inventoryGRN.findMany({
    where: {
      ...buildSearchFilter(search, ['code']),
      ...(parsedSupplierId ? { supplierId: parsedSupplierId } : {}),
  ...(parsedItemId ? { itemId: parsedItemId } : {}),
      ...(parsedCategoryId ? { categoryId: parsedCategoryId } : {}),
      ...(parsedSubcategoryId ? { subcategoryId: parsedSubcategoryId } : {}),
      ...(dateFrom || dateTo
        ? {
            receivedDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {}),
      ...(assetType ? { item: { itemType: assetType } } : {}),
    },
    include: {
      purchaseOrder: true,
      supplier: true,
      item: true,
      category: true,
      subcategory: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createGRN(payload) {
  const receivedQuantity = parsePositiveNumber(payload.receivedQuantity);
  const receivedRate = parsePositiveNumber(payload.receivedRate);

  if (!Number.isFinite(receivedQuantity) || receivedQuantity < 0) {
    throw new Error('receivedQuantity must be a non-negative number');
  }
  if (!Number.isFinite(receivedRate) || receivedRate <= 0) {
    throw new Error('receivedRate must be a positive number');
  }

  const po = payload.poId
    ? await prisma.inventoryPurchaseOrder.findUnique({ where: { id: Number(payload.poId) } })
    : await prisma.inventoryPurchaseOrder.findUnique({ where: { code: String(payload.poCode || '').trim() } });

  if (!po) throw new Error('Linked PO not found');
  if (po.grn) throw new Error('A GRN already exists for this PO');

  const existingGRN = await prisma.inventoryGRN.findUnique({ where: { poId: po.id } });
  if (existingGRN) throw new Error('A GRN already exists for this PO');

  const code = String(payload.code || '').trim() || await generateDocCode('inventoryGRN', 'grn');
  const paymentMode = payload.paymentMode === 'panel' ? 'panel' : 'cash';
  // Parent GRN # (owner, 2026-11-02): the GRN screen saves a delivery item by
  // item and passes the first item's code as the parent of the rest, so the
  // whole delivery is paid in one go; a GRN saved on its own is its own parent.
  let parentCode = code;
  if (payload.parentCode) {
    const parent = await prisma.inventoryGRN.findUnique({
      where: { code: String(payload.parentCode).trim() },
      select: { code: true, supplierId: true, paymentMode: true },
    });
    if (!parent) throw new Error('Parent GRN not found');
    if (parent.supplierId !== po.supplierId || parent.paymentMode !== paymentMode) {
      throw new Error('Parent GRN must have the same supplier and payment mode');
    }
    parentCode = parent.code;
  }
  const poOrderedRate = Number(po.orderedRate ?? po.lastPurchaseRate ?? receivedRate);
  const totalAmount = receivedQuantity * receivedRate;

  return prisma.$transaction(async (tx) => {
    const grn = await tx.inventoryGRN.create({
      data: {
        code,
        parentCode,
        poId: po.id,
        supplierId: po.supplierId,
        itemId: po.itemId,
        categoryId: po.categoryId,
        subcategoryId: po.subcategoryId,
        orderedQuantity: po.requiredQuantity,
  orderedRate: poOrderedRate,
        receivedQuantity,
        receivedRate,
        retailPrice: payload.retailPrice ? Number(payload.retailPrice) : null,
        totalAmount,
        receivedDate: payload.receivedDate ? new Date(payload.receivedDate) : new Date(),
        billDate: payload.billDate ? new Date(payload.billDate) : null,
        paymentType: payload.paymentType === 'installment' ? 'installment' : 'cash',
        paymentNote: payload.paymentNote ? String(payload.paymentNote).trim() : null,
        paymentMode,
        manufacturer: payload.manufacturer ? String(payload.manufacturer).trim() : null,
        model: payload.model ? String(payload.model).trim() : null,
      },
    });

    await tx.inventoryPurchaseOrder.update({
      where: { id: po.id },
      data: { status: 'received' },
    });

    const item = await tx.inventoryItem.findUnique({ where: { id: po.itemId } });
    const previousStock = Number(item?.currentStock || 0);
    const newStock = previousStock + receivedQuantity;

    await tx.inventoryStockMovement.create({
      data: {
        itemId: po.itemId,
        movementType: 'IN',
        quantity: receivedQuantity,
        unitRate: receivedRate,
        previousStock,
        newStock,
        referenceType: 'GRN',
        referenceId: grn.code,
        expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : null,
        note: payload.note ? String(payload.note).trim() : null,
      },
    });

    const updatedItem = await tx.inventoryItem.update({
      where: { id: po.itemId },
      data: {
        currentStock: newStock,
        lastGrnRate: payload.retailPrice ? Number(payload.retailPrice) : receivedRate,
        purchasePrice: receivedRate,
      },
    });

    await syncReorderAlert(tx, updatedItem);

    if (updatedItem.itemType === 'fixed asset') {
      const count = Math.floor(receivedQuantity);
      const existingTags = await tx.assetInstance.findMany({
        where: { itemId: po.itemId },
        select: { assetTag: true },
      });
      let nextSeq = 1;
      if (existingTags.length > 0) {
        const maxSeq = existingTags.reduce((max, inst) => {
          const parts = String(inst.assetTag).split('-');
          const tail = Number(parts[parts.length - 1]);
          return Number.isFinite(tail) && tail > max ? tail : max;
        }, 0);
        if (maxSeq > 0) nextSeq = maxSeq + 1;
      }
      const instanceData = [];
      for (let i = 0; i < count; i++) {
        instanceData.push({
          assetTag: `${updatedItem.code}-${String(nextSeq + i).padStart(2, '0')}`,
          itemId: po.itemId,
          grnId: grn.id,
          condition: 'working',
        });
      }
      await tx.assetInstance.createMany({ data: instanceData });
    }

    return grn;
  });
}

async function updateGRN(id, payload) {
  const grn = await prisma.inventoryGRN.findUnique({ where: { id: Number(id) } });
  if (!grn) throw new Error('GRN not found');

  return prisma.$transaction(async (tx) => {
    const data = {};
    if (payload.receivedDate !== undefined) data.receivedDate = payload.receivedDate ? new Date(payload.receivedDate) : grn.receivedDate;
    if (payload.billDate !== undefined) data.billDate = payload.billDate ? new Date(payload.billDate) : null;
    if (payload.paymentType !== undefined) data.paymentType = payload.paymentType === 'installment' ? 'installment' : 'cash';
    if (payload.paymentNote !== undefined) data.paymentNote = payload.paymentNote ? String(payload.paymentNote).trim() : null;
    if (payload.paymentMode !== undefined) data.paymentMode = payload.paymentMode === 'panel' ? 'panel' : 'cash';
    if (payload.supplierId !== undefined && payload.supplierId) data.supplierId = Number(payload.supplierId);

    const newQty = payload.receivedQuantity !== undefined ? Number(payload.receivedQuantity) : null;
    const newRate = payload.receivedRate !== undefined ? Number(payload.receivedRate) : null;

    if (newQty !== null && Number.isFinite(newQty) && newQty >= 0) {
      const delta = newQty - Number(grn.receivedQuantity);
      if (delta !== 0) {
        if (delta < 0) {
          const item = await tx.inventoryItem.findUnique({ where: { id: grn.itemId } });
          if (Number(item?.currentStock || 0) + delta < 0) {
            throw new Error(`Cannot reduce quantity — stock would go negative`);
          }
        }
        await tx.inventoryItem.update({
          where: { id: grn.itemId },
          data: { currentStock: { increment: delta } },
        });
        await tx.inventoryStockMovement.updateMany({
          where: { referenceType: 'GRN', referenceId: grn.code },
          data: { quantity: newQty },
        });
        data.receivedQuantity = newQty;
      }
    }

    if (newRate !== null && Number.isFinite(newRate) && newRate >= 0) {
      data.receivedRate = newRate;
    }

    const finalQty = data.receivedQuantity ?? Number(grn.receivedQuantity);
    const finalRate = data.receivedRate ?? Number(grn.receivedRate);
    if (data.receivedQuantity !== undefined || data.receivedRate !== undefined) {
      data.totalAmount = finalQty * finalRate;
    }

    return tx.inventoryGRN.update({
      where: { id: Number(id) },
      data,
      include: {
        purchaseOrder: { include: { supplier: true } },
        supplier: true,
        item: true,
      },
    });
  });
}

// Medicine for an admitted patient (GD/GIN with an Admission Number) is billed
// to that admission — the number must be a real admission whose file is still
// open. Closed / wiped-out files take no more medicine.
async function assertAdmissionOpenForIssue(admissionNumber, action = 'issue') {
  const admNo = admissionNumber ? String(admissionNumber).trim() : '';
  if (!admNo) return null;
  const admission = await prisma.clinicAdmission.findUnique({
    where: { admissionNo: admNo },
    select: { status: true, patientTitle: true, patientName: true },
  });
  if (!admission) {
    throw Object.assign(new Error(`Admission # ${admNo} is not in the system — choose a valid admission number`), { status: 400 });
  }
  if (admission.status === 'closed' || admission.status === 'wipeout') {
    const what = action === 'return' ? 'medicine cannot be returned (the bill is final)' : 'medicine cannot be issued';
    throw Object.assign(new Error(`The file of Admission # ${admNo} is ${admission.status === 'closed' ? 'closed' : 'wipe-out'} — ${what}`), { status: 400 });
  }
  return admission;
}

// Medicine for a panel OPD slip (GD/GIN with a Panel Slip, migration 050) is
// billed to that slip's Panel Billing — it must be a real, active panel slip
// whose company cheque hasn't come in yet (bill final after that).
async function assertPanelSlipOpenForIssue(slipNo, action = 'issue') {
  const no = slipNo ? String(slipNo).trim() : '';
  if (!no) return null;
  const visit = await prisma.clinicOpdVisit.findUnique({
    where: { serialNo: no },
    select: { id: true, status: true, paymentType: true, patientName: true },
  });
  if (!visit) throw Object.assign(new Error(`Slip # ${no} is not in the system — choose a valid panel slip`), { status: 400 });
  if (String(visit.paymentType || '').toLowerCase() !== 'panel') {
    throw Object.assign(new Error(`Slip # ${no} is not a panel slip`), { status: 400 });
  }
  if (visit.status !== 'active') throw Object.assign(new Error(`Slip # ${no} is cancelled`), { status: 400 });
  const cheque = await prisma.clinicPanelChequeReceiptOpdItem.findUnique({ where: { opdVisitId: visit.id }, select: { id: true } });
  if (cheque) {
    const what = action === 'return' ? 'medicine cannot be returned' : 'medicine cannot be issued';
    throw Object.assign(new Error(`The panel cheque for Slip # ${no} has been received (bill final) — ${what}`), { status: 400 });
  }
  return visit;
}

// Whose bill a GD / GIN / MRN goes to: an admission or a panel OPD slip.
function patientRefOf(rec) {
  const slip = rec?.opdSlipNo ? String(rec.opdSlipNo).trim() : '';
  if (slip) return { kind: 'slip', no: slip, customerType: 'panel_opd', field: 'opdSlipNo', label: `Slip # ${slip}` };
  const adm = rec?.admissionNumber ? String(rec.admissionNumber).trim() : '';
  if (adm) return { kind: 'admission', no: adm, customerType: 'admission', field: 'admissionNumber', label: `Admission # ${adm}` };
  return null;
}

async function assertPatientRefOpen(ref, action = 'issue') {
  if (!ref) return null;
  return ref.kind === 'slip' ? assertPanelSlipOpenForIssue(ref.no, action) : assertAdmissionOpenForIssue(ref.no, action);
}

// Re-adds a sales invoice header's lines into subTotal / discount / total.
async function recomputeSalesInvoiceHeaderTotals(tx, headerId) {
  const header = await tx.inventorySalesInvoiceHeader.findUnique({
    where: { id: headerId },
    include: { items: { select: { totalAmount: true } } },
  });
  if (!header) return;
  const subTotal = Number(header.items.reduce((s, l) => s + Number(l.totalAmount || 0), 0).toFixed(2));
  const discountAmount = Number((subTotal * (Number(header.discountPercent || 0) / 100)).toFixed(2));
  await tx.inventorySalesInvoiceHeader.update({
    where: { id: header.id },
    data: { subTotal, discountAmount, totalAmount: Number((subTotal - discountAmount).toFixed(2)) },
  });
}

// A GIN line's quantity changed (or went to 0): keep the auto-made admission
// invoice line that bills it in step — same quantity, its own (possibly
// edited) rate. Older invoice lines merged across GINs aren't linked to one
// GIN line, so they are left as they are.
async function syncInvoiceLineForGinItem(tx, ginItemId, newQty) {
  const line = await tx.inventorySalesInvoice.findFirst({ where: { ginItemId } });
  if (!line) return;
  if (newQty > 0) {
    await tx.inventorySalesInvoice.update({
      where: { id: line.id },
      data: { quantity: newQty, totalAmount: Number((newQty * Number(line.saleRate)).toFixed(2)) },
    });
  } else {
    await tx.inventorySalesInvoice.delete({ where: { id: line.id } });
  }
  if (!line.headerId) return;
  const remaining = await tx.inventorySalesInvoice.count({ where: { headerId: line.headerId } });
  if (remaining === 0) {
    await tx.inventorySalesInvoiceHeader.delete({ where: { id: line.headerId } });
  } else {
    await recomputeSalesInvoiceHeaderTotals(tx, line.headerId);
  }
}

async function updateGIN(id, payload) {
  const gin = await prisma.inventoryGIN.findUnique({
    where: { id: Number(id) },
    include: { ginItems: true },
  });
  if (!gin) throw new Error('GIN not found');

  return prisma.$transaction(async (tx) => {
    const data = {};
    if (payload.issueDate !== undefined) data.issueDate = payload.issueDate ? new Date(payload.issueDate) : gin.issueDate;
    if (payload.issuedById !== undefined) data.issuedById = payload.issuedById ? Number(payload.issuedById) : null;
    if (payload.departmentId !== undefined && payload.departmentId) data.departmentId = Number(payload.departmentId);

    if (Array.isArray(payload.ginItems) && payload.ginItems.length > 0) {
      for (const { id: ginItemId, issuedQuantity } of payload.ginItems) {
        const newQty = Number(issuedQuantity);
        if (!Number.isFinite(newQty) || newQty < 0) continue;

        const ginItem = gin.ginItems.find((gi) => gi.id === Number(ginItemId));
        if (!ginItem) continue;

        const delta = newQty - Number(ginItem.issuedQuantity);
        if (delta === 0) continue;

        if (delta > 0) {
          const item = await tx.inventoryItem.findUnique({ where: { id: ginItem.itemId } });
          if (Number(item?.currentStock || 0) < delta) {
            throw new Error(`Insufficient stock for item (need ${delta} more but only ${item?.currentStock || 0} available)`);
          }
        }

        await tx.inventoryGINItem.update({
          where: { id: Number(ginItemId) },
          data: { issuedQuantity: newQty },
        });
        await syncInvoiceLineForGinItem(tx, Number(ginItemId), newQty);

        await tx.inventoryItem.update({
          where: { id: ginItem.itemId },
          data: { currentStock: { decrement: delta } },
        });

        const existingMovement = await tx.inventoryStockMovement.findFirst({
          where: { referenceType: 'GIN', referenceId: gin.code, itemId: ginItem.itemId },
        });
        if (existingMovement) {
          await tx.inventoryStockMovement.update({
            where: { id: existingMovement.id },
            data: { quantity: newQty },
          });
        } else if (newQty > 0) {
          await tx.inventoryStockMovement.create({
            data: {
              itemId: ginItem.itemId,
              movementType: 'OUT',
              quantity: newQty,
              previousStock: 0,
              newStock: 0,
              referenceType: 'GIN',
              referenceId: gin.code,
            },
          });
        }
      }
    }

    return tx.inventoryGIN.update({
      where: { id: Number(id) },
      data,
      include: {
        gdHeader: { include: { department: true } },
        department: true,
        ginItems: { include: { item: true, gdItem: true, assetInstances: true } },
        issuedBy: { select: { id: true, firstName: true, lastName: true, empCode: true } },
      },
    });
  });
}

async function listAssetInstances({ itemId, condition, availableOnly, excludeDiscarded } = {}) {
  const parsedItemId = parsePositiveNumber(itemId);
  // availableOnly is opt-in — Asset Shifting and Maintenance call this same
  // endpoint to find already-issued/deployed units (that's the whole point
  // of those two screens), so this can't default to filtering ginItemId.
  // Only the GIN unit picker (GoodsIssue.jsx) passes availableOnly=true,
  // since a unit already tied to a GIN must disappear from future GINs —
  // matches the ginItemId:null "available/untouched" convention already
  // used by the opening-stock-decrease safety check elsewhere in this file.
  const wantsAvailableOnly = String(availableOnly).toLowerCase() === 'true';
  // excludeDiscarded is opt-in for the Goods Discard picker — unlike GIN, a
  // unit already issued/deployed (has a ginItemId/location) is normally
  // EXACTLY what gets discarded (it broke while in use), so this must not
  // filter on ginItemId — only already-discarded units should disappear.
  const wantsExcludeDiscarded = String(excludeDiscarded).toLowerCase() === 'true';
  return prisma.assetInstance.findMany({
    where: {
      ...(parsedItemId ? { itemId: parsedItemId } : {}),
      ...(condition ? { condition: String(condition) } : {}),
      ...(wantsAvailableOnly ? { ginItemId: null } : {}),
      ...(wantsExcludeDiscarded ? { condition: { not: 'discarded' } } : {}),
    },
    include: { item: { select: { name: true, code: true } } },
    orderBy: { assetTag: 'asc' },
  });
}

// itemId → comma-joined distinct Location(s) currently on that item's asset
// units (GD/GIN "Add Location" → Select Asset Units). Backs the Location
// filter/column on the item-level Inventory Reports (Item List, Reorder,
// Discard) — same lightweight aggregate Stock Position already computes
// inline, pulled out here so those reports can reuse it without pulling
// every AssetInstance's full row into the browser.
async function getItemLocationMap() {
  const rows = await prisma.assetInstance.findMany({
    where: { location: { not: null } },
    select: { itemId: true, location: true },
  });
  const byItem = new Map();
  for (const row of rows) {
    if (!row.location) continue;
    const set = byItem.get(row.itemId) || new Set();
    set.add(row.location);
    byItem.set(row.itemId, set);
  }
  const map = {};
  for (const [itemId, set] of byItem) map[itemId] = [...set].join(', ');
  return map;
}

async function updateAssetInstance(id, { condition, location, serialNumber, notes }) {
  return prisma.assetInstance.update({
    where: { id: Number(id) },
    data: {
      ...(condition ? { condition: String(condition) } : {}),
      ...(location !== undefined ? { location: location || null } : {}),
      ...(serialNumber !== undefined ? { serialNumber: serialNumber || null } : {}),
      ...(notes !== undefined ? { notes: notes || null } : {}),
    },
  });
}

// ── Asset Shifting ─────────────────────────────────────────────────────────────

async function shiftAsset({ assetInstanceId, toLocation, reason, shiftedBy }) {
  const id = Number(assetInstanceId);
  if (!id) throw new Error('assetInstanceId is required');
  if (!toLocation?.trim()) throw new Error('New location is required');

  const instance = await prisma.assetInstance.findUnique({
    where: { id },
    include: { item: { select: { name: true } } },
  });
  if (!instance) throw new Error('Asset instance not found');

  const fromLocation = instance.location || null;
  const newLocation  = toLocation.trim();

  return prisma.$transaction(async (tx) => {
    await tx.assetInstance.update({
      where: { id },
      data: { location: newLocation },
    });
    return tx.assetShiftLog.create({
      data: {
        assetInstanceId: id,
        assetTag:     instance.assetTag,
        itemName:     instance.item?.name || '',
        fromLocation,
        toLocation:   newLocation,
        reason:       reason?.trim()    || null,
        shiftedBy:    shiftedBy?.trim() || null,
      },
    });
  });
}

async function listShiftLogs({ assetInstanceId, itemId, search, dateFrom, dateTo } = {}) {
  const where = {};

  if (assetInstanceId) where.assetInstanceId = Number(assetInstanceId);

  if (itemId) {
    // filter via the assetInstance relation
    where.assetInstance = { itemId: Number(itemId) };
  }

  if (search?.trim()) {
    const s = search.trim();
    where.OR = [
      { assetTag:    { contains: s, mode: 'insensitive' } },
      { itemName:    { contains: s, mode: 'insensitive' } },
      { fromLocation:{ contains: s, mode: 'insensitive' } },
      { toLocation:  { contains: s, mode: 'insensitive' } },
      { shiftedBy:   { contains: s, mode: 'insensitive' } },
    ];
  }

  if (dateFrom || dateTo) {
    where.shiftedAt = {};
    if (dateFrom) where.shiftedAt.gte = new Date(dateFrom);
    if (dateTo) {
      const d = new Date(dateTo);
      d.setDate(d.getDate() + 1);
      where.shiftedAt.lt = d;
    }
  }

  return prisma.assetShiftLog.findMany({
    where,
    orderBy: { shiftedAt: 'desc' },
    include: { assetInstance: { select: { id: true, condition: true, location: true } } },
  });
}

async function listGDs({ search, departmentId, demandCategoryTypeId, categoryId, subcategoryId, status, dateFrom, dateTo }) {
  const parsedDepartmentId = parsePositiveNumber(departmentId);
  const parsedDemandCategoryTypeId = parsePositiveNumber(demandCategoryTypeId);
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);

  return prisma.inventoryGD.findMany({
    where: {
      ...buildSearchFilter(search, ['code']),
      ...buildStatusFilter(status),
      ...(parsedDepartmentId ? { departmentId: parsedDepartmentId } : {}),
      ...(parsedDemandCategoryTypeId ? { demandCategoryTypeId: parsedDemandCategoryTypeId } : {}),
      ...(parsedCategoryId ? { item: { categoryId: parsedCategoryId } } : {}),
      ...(parsedSubcategoryId ? { item: { subcategoryId: parsedSubcategoryId } } : {}),
      ...(dateFrom || dateTo
        ? {
            requestDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {}),
    },
    include: {
      item: { include: { category: true, subcategory: true } },
      department: true,
      demandCategoryType: true,
      gdHeader: true,
      gins: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function listGDHeaders({ departmentId, status, dateFrom, dateTo, admissionNumber, opdSlipNo } = {}) {
  const parsedDepartmentId = parsePositiveNumber(departmentId);
  const admNo = admissionNumber ? String(admissionNumber).trim() : null;
  const slipNo = opdSlipNo ? String(opdSlipNo).trim() : null;
  return prisma.inventoryGDHeader.findMany({
    where: {
      ...(parsedDepartmentId ? { departmentId: parsedDepartmentId } : {}),
      ...buildStatusFilter(status),
      ...(admNo ? { admissionNumber: admNo } : {}),
      ...(slipNo ? { opdSlipNo: slipNo } : {}),
      ...(dateFrom || dateTo
        ? { requestDate: { ...(dateFrom ? { gte: new Date(dateFrom) } : {}), ...(dateTo ? { lte: new Date(dateTo) } : {}) } }
        : {}),
    },
    include: {
      department: true,
      gdItems: {
        include: { item: { include: { category: true, subcategory: true } } },
      },
      gins: { include: { ginItems: { include: { item: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

// Toggle the isIgnored flag on a GD header.
// When ignored the GD is hidden from the GIN creation dropdown but still
// visible in all reports, the Reprint panel, and can be un-ignored at any time.
async function ignoreGDHeader({ id, isIgnored }) {
  const headerId = parsePositiveNumber(id);
  if (!headerId) throw new Error('Invalid GD header id');
  return prisma.inventoryGDHeader.update({
    where: { id: headerId },
    data: { isIgnored: Boolean(isIgnored) },
    include: {
      department: true,
      gdItems: { include: { item: { include: { category: true, subcategory: true } } } },
    },
  });
}

async function createGD(payload) {
  const itemId = Number(payload.itemId);
  const departmentId = Number(payload.departmentId);
  const quantityRequested = parsePositiveNumber(payload.quantityRequested);

  if (!Number.isFinite(quantityRequested) || quantityRequested <= 0) {
    throw new Error('quantityRequested must be a positive number');
  }

  const [item, department] = await Promise.all([
    prisma.inventoryItem.findUnique({ where: { id: itemId }, include: { category: true } }),
    prisma.inventoryDepartment.findUnique({ where: { id: departmentId } }),
  ]);

  if (!item) throw new Error('Item not found');
  if (!department) throw new Error('Department not found');
  if (department.status !== ACTIVE) throw new Error('Department is inactive');

  const requestedDemandTypeId = parsePositiveNumber(payload.demandCategoryTypeId);
  let resolvedDemandType = null;

  if (requestedDemandTypeId) {
    resolvedDemandType = await prisma.inventoryDemandCategoryType.findUnique({
      where: { id: requestedDemandTypeId },
    });
  }

  if (!resolvedDemandType) {
    resolvedDemandType = await prisma.inventoryDemandCategoryType.findFirst({
      where: { status: ACTIVE },
      orderBy: { createdAt: 'asc' },
    });
  }

  if (!resolvedDemandType) {
    const generatedCode = await generateDateCode('inventoryDemandCategoryType');
    resolvedDemandType = await prisma.inventoryDemandCategoryType.create({
      data: {
        code: generatedCode,
        name: 'General',
        status: ACTIVE,
      },
    });
  }

  const code = String(payload.code || '').trim() || await generateDocCode('inventoryGD', 'gd');
  return prisma.inventoryGD.create({
    data: {
      code,
      itemId,
      departmentId,
      demandCategoryTypeId: resolvedDemandType.id,
      quantityRequested,
      requestDate: payload.requestDate ? new Date(payload.requestDate) : new Date(),
      status: 'open',
    },
    include: {
      item: { include: { category: true, subcategory: true } },
      department: true,
      demandCategoryType: true,
    },
  });
}

async function createGDBatch({ departmentId, items = [], admissionNumber, opdSlipNo: typedSlipNo, patientName, comment, createdByName }) {
  const deptId = Number(departmentId);
  // A Panel Slip # goes to its visit's parent slip — the day's first General
  // / Consultant OPD slip of that panel patient (owner, 2026-12-28; the same
  // rule as the Pharmacy GD). Not an active panel slip → checked below as before.
  let opdSlipNo = typedSlipNo;
  let slipNote = null;
  let movedFromSlipNo = null;
  const typed = typedSlipNo ? String(typedSlipNo).trim() : '';
  if (typed) {
    const parent = await require('../pharmacy/pharmacy.service').parentSlipOf(typed);
    if (parent?.serialNo && parent.serialNo !== typed) {
      opdSlipNo = parent.serialNo;
      slipNote = `Slip # ${typed} is part of Slip # ${parent.serialNo}'s visit — this GD is on Slip # ${parent.serialNo}`;
    }
    // A parent slip on an admission's bill (Admit # + Adjust Payment): the
    // GD goes on that admission, as its medicine does (owner, 2026-12-28).
    const linked = linkedAdmissionOfVisit(parent);
    if (linked && !String(admissionNumber || '').trim()) {
      const via = parent.serialNo !== typed ? ` (Slip # ${typed} is part of its visit)` : '';
      slipNote = `Slip # ${parent.serialNo}${via} is on Admission # ${linked}'s bill — this GD is on Admission # ${linked}`;
      movedFromSlipNo = parent.serialNo;
      admissionNumber = linked;
      opdSlipNo = null;
    }
  }
  if (!Number.isFinite(deptId) || deptId <= 0) throw new Error('Invalid departmentId');
  if (!Array.isArray(items) || items.length === 0) throw new Error('items array is required');

  const department = await prisma.inventoryDepartment.findUnique({ where: { id: deptId } });
  if (!department) throw new Error('Department not found');
  if (department.status !== ACTIVE) throw new Error('Department is inactive');
  if (String(admissionNumber || '').trim() && String(opdSlipNo || '').trim()) {
    throw Object.assign(new Error('A GD is for an Admission or a Panel Slip — not both'), { status: 400 });
  }
  await assertAdmissionOpenForIssue(admissionNumber);
  const slipVisit = await assertPanelSlipOpenForIssue(opdSlipNo);

  let resolvedDemandType = await prisma.inventoryDemandCategoryType.findFirst({
    where: { status: ACTIVE },
    orderBy: { createdAt: 'asc' },
  });
  if (!resolvedDemandType) {
    const generatedCode = await generateDateCode('inventoryDemandCategoryType');
    resolvedDemandType = await prisma.inventoryDemandCategoryType.create({
      data: { code: generatedCode, name: 'General', status: ACTIVE },
    });
  }

  const validatedItems = [];
  for (const entry of items) {
    const itemId = Number(entry.itemId);
    const qty = parsePositiveNumber(entry.quantityRequested);
    if (!Number.isFinite(itemId) || itemId <= 0) throw new Error(`Invalid itemId: ${entry.itemId}`);
    if (!Number.isFinite(qty) || qty <= 0) throw new Error('quantityRequested must be positive');
    const item = await prisma.inventoryItem.findUnique({ where: { id: itemId } });
    if (!item) throw new Error(`Item not found: ${itemId}`);
    validatedItems.push({ itemId, qty, location: entry.location ? String(entry.location).trim() : null });
  }

  const headerCode = await generateDocCode('inventoryGDHeader', 'gdh');
  const header = await prisma.inventoryGDHeader.create({
    data: {
      code: headerCode,
      departmentId: deptId,
      status: 'open',
      requestDate: new Date(),
      admissionNumber: admissionNumber ? String(admissionNumber).trim() : null,
      opdSlipNo: opdSlipNo ? String(opdSlipNo).trim() : null,
      movedFromSlipNo,
      patientName: patientName ? String(patientName).trim() : (slipVisit?.patientName || null),
      comment: comment ? String(comment).trim() : null,
      createdByName: createdByName ? String(createdByName).trim() : null,
    },
  });

  const gdItems = [];
  for (const { itemId, qty, location } of validatedItems) {
    const code = await generateDocCode('inventoryGD', 'gd');
    const gd = await prisma.inventoryGD.create({
      data: {
        code,
        itemId,
        departmentId: deptId,
        gdHeaderId: header.id,
        demandCategoryTypeId: resolvedDemandType.id,
        quantityRequested: qty,
        requestDate: new Date(),
        status: 'open',
        location: location || null,
      },
      include: { item: { include: { category: true, subcategory: true } } },
    });
    gdItems.push(gd);
  }

  await prisma.gdNotification.create({ data: { gdHeaderId: header.id } });

  return {
    ...header,
    department,
    gdItems,
    ...(slipNote ? { note: slipNote } : {}),
  };
}

async function listGINs({ search, departmentId, itemId, categoryId, subcategoryId, dateFrom, dateTo, assetType, admissionNumber, opdSlipNo, issuedById, patientType, panelCompanyId }) {
  const parsedDepartmentId = parsePositiveNumber(departmentId);
  const parsedItemId = parsePositiveNumber(itemId);
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);
  const parsedIssuedById = parsePositiveNumber(issuedById);
  const admNo = admissionNumber ? String(admissionNumber).trim() : null;
  const slipNo = opdSlipNo ? String(opdSlipNo).trim() : null;

  // Each filter type uses OR to match either single-item GINs (gin.itemId/gin.item)
  // or multi-item GINs from GD headers (items stored in ginItems, gin.itemId is null).
  // Multiple active filters AND together so they all must match.
  const itemConditions = [];
  if (parsedItemId) itemConditions.push({ OR: [{ itemId: parsedItemId }, { ginItems: { some: { itemId: parsedItemId } } }] });
  if (parsedCategoryId) itemConditions.push({ OR: [{ item: { categoryId: parsedCategoryId } }, { ginItems: { some: { item: { categoryId: parsedCategoryId } } } }] });
  if (parsedSubcategoryId) itemConditions.push({ OR: [{ item: { subcategoryId: parsedSubcategoryId } }, { ginItems: { some: { item: { subcategoryId: parsedSubcategoryId } } } }] });
  if (assetType) itemConditions.push({ OR: [{ item: { itemType: assetType } }, { ginItems: { some: { item: { itemType: assetType } } } }] });

  // Issuance Report "Patient Type": 'admission' = any admitted patient's GIN,
  // 'cash' / 'panel' = only GINs whose Admission # is a cash / panel admission
  // (ClinicAdmission.patientCategory — 'panel', anything else is cash).
  if (patientType === 'admission') {
    itemConditions.push({ admissionNumber: { not: null } });
  } else if (patientType === 'cash' || patientType === 'panel') {
    // Panel can be narrowed to one Panel Company (Clinic → Panel Companies).
    const companyId = patientType === 'panel' ? parsePositiveNumber(panelCompanyId) : null;
    const admissions = await prisma.clinicAdmission.findMany({
      where: {
        patientCategory: patientType === 'panel' ? 'panel' : { not: 'panel' },
        ...(companyId ? { panelCompanyId: companyId } : {}),
      },
      select: { admissionNo: true },
    });
    const byAdmission = { admissionNumber: { in: admissions.map((a) => a.admissionNo) } };
    if (patientType === 'panel') {
      // Panel OPD slip GINs are panel too (a slip is always panel)
      const slipWhere = companyId
        ? { opdSlipNo: { in: (await prisma.clinicOpdVisit.findMany({ where: { panelCompanyId: companyId, paymentType: { equals: 'panel', mode: 'insensitive' } }, select: { serialNo: true } })).map((v) => v.serialNo) } }
        : { opdSlipNo: { not: null } };
      itemConditions.push({ OR: [byAdmission, slipWhere] });
    } else {
      itemConditions.push(byAdmission);
    }
  }

  const gins = await prisma.inventoryGIN.findMany({
    where: {
      ...buildSearchFilter(search, ['code']),
      ...(parsedDepartmentId ? { departmentId: parsedDepartmentId } : {}),
      ...(admNo ? { admissionNumber: admNo } : {}),
      ...(slipNo ? { opdSlipNo: slipNo } : {}),
      ...(parsedIssuedById ? { issuedById: parsedIssuedById } : {}),
      ...(dateFrom || dateTo
        ? {
            // Whole days: a GIN saved with a time (e.g. 10:49) on the To date
            // must still count — new Date('YYYY-MM-DD') alone is that day's 00:00.
            issueDate: {
              ...(dateFrom ? { gte: new Date(`${String(dateFrom).slice(0, 10)}T00:00:00.000Z`) } : {}),
              ...(dateTo ? { lte: new Date(`${String(dateTo).slice(0, 10)}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(itemConditions.length > 0 ? { AND: itemConditions } : {}),
    },
    include: {
      gd: true,
      gdHeader: { include: { department: true } },
      department: true,
      item: { include: { category: true, subcategory: true } },
      issuedBy: { select: { id: true, firstName: true, lastName: true, empCode: true } },
      ginItems: { include: { item: { include: { category: true, subcategory: true } }, gdItem: true, assetInstances: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  // Admitted patient's GIN → 'cash' / 'panel' (Issuance Report's patient-wise
  // summary). Unknown admission numbers stay null.
  const admNos = [...new Set(gins.map((g) => g.admissionNumber).filter(Boolean))];
  const slipNos = [...new Set(gins.map((g) => g.opdSlipNo).filter(Boolean))];
  if (!admNos.length && !slipNos.length) return gins;
  const [admissions, slipVisits] = await Promise.all([
    admNos.length ? prisma.clinicAdmission.findMany({
      where: { admissionNo: { in: admNos } },
      select: { admissionNo: true, patientCategory: true, patientTitle: true, patientName: true, panelCompanyId: true },
    }) : [],
    slipNos.length ? prisma.clinicOpdVisit.findMany({
      where: { serialNo: { in: slipNos } },
      select: { serialNo: true, patientName: true, panelCompanyId: true },
    }) : [],
  ]);
  const byNo = new Map(admissions.map((a) => [a.admissionNo, a]));
  const visitBySlip = new Map(slipVisits.map((v) => [v.serialNo, v]));
  // Panel admissions' / slips' company — printed by its code (soft-linked id).
  const companyIds = [...new Set([...admissions.map((a) => a.panelCompanyId), ...slipVisits.map((v) => v.panelCompanyId)].filter(Boolean))];
  const companies = companyIds.length
    ? await prisma.clinicPanelCompany.findMany({ where: { id: { in: companyIds } }, select: { id: true, code: true, name: true } })
    : [];
  const companyById = new Map(companies.map((c) => [c.id, c]));
  return gins.map((g) => {
    if (g.opdSlipNo) {
      const v = visitBySlip.get(g.opdSlipNo);
      const company = v ? companyById.get(v.panelCompanyId) : null;
      return {
        ...g,
        patientCategory: 'panel',
        panelCompanyCode: company?.code || null,
        panelCompanyName: company?.name || null,
        admissionPatientName: v?.patientName || null,
      };
    }
    const adm = g.admissionNumber ? byNo.get(g.admissionNumber) : null;
    const company = adm?.patientCategory === 'panel' ? companyById.get(adm.panelCompanyId) : null;
    return {
      ...g,
      patientCategory: adm ? (adm.patientCategory === 'panel' ? 'panel' : 'cash') : null,
      panelCompanyCode: company?.code || null,
      panelCompanyName: company?.name || null,
      // GD's typed patient name is optional — fall back to the admission's.
      admissionPatientName: adm ? admissionPatientName(adm) : null,
    };
  });
}

async function createGIN(payload) {
  const gdHeaderId = parsePositiveNumber(payload.gdHeaderId);

  if (gdHeaderId) {
    return createGINFromHeader({ gdHeaderId, items: payload.items, issueDate: payload.issueDate, note: payload.note, issuedById: payload.issuedById, createdByName: payload.createdByName });
  }

  const issuedQuantity = parsePositiveNumber(payload.issuedQuantity);
  if (!Number.isFinite(issuedQuantity) || issuedQuantity <= 0) {
    throw new Error('issuedQuantity must be a positive number');
  }

  const gd = payload.gdId
    ? await prisma.inventoryGD.findUnique({ where: { id: Number(payload.gdId) }, include: { gins: true, item: true } })
    : await prisma.inventoryGD.findUnique({ where: { code: String(payload.gdCode || '').trim() }, include: { gins: true, item: true } });

  if (!gd) throw new Error('Linked GD not found');

  const alreadyIssued = (gd.gins || []).reduce((sum, x) => sum + (Number(x.issuedQuantity) || 0), 0);
  const remainingDemand = Number(gd.quantityRequested) - alreadyIssued;

  if (remainingDemand <= 0) throw new Error('GD already fulfilled');
  if (issuedQuantity > remainingDemand) throw new Error('issuedQuantity cannot exceed remaining GD quantity');

  const stock = Number(gd.item?.currentStock || 0);
  if (issuedQuantity > stock) throw new Error('Insufficient stock for issuance');

  const code = String(payload.code || '').trim() || await generateDocCode('inventoryGIN', 'gin');

  return prisma.$transaction(async (tx) => {
    const item = await tx.inventoryItem.findUnique({ where: { id: gd.itemId } });

    // Lock the rate in effect right now onto the GIN itself — Sales Invoice
    // reads this instead of the item's live rate, so a later rate change
    // never retroactively changes what an already-issued GIN is billed at.
    const gin = await tx.inventoryGIN.create({
      data: {
        code,
        gdId: gd.id,
        itemId: gd.itemId,
        departmentId: gd.departmentId,
        issuedQuantity,
        unitRate: Number(item?.lastGrnRate || item?.purchasePrice || 0),
        issueDate: payload.issueDate ? new Date(payload.issueDate) : new Date(),
        status: 'issued',
        createdByName: payload.createdByName ? String(payload.createdByName).trim() : null,
      },
    });

    const previousStock = Number(item?.currentStock || 0);
    const newStock = previousStock - issuedQuantity;

    await tx.inventoryStockMovement.create({
      data: {
        itemId: gd.itemId,
        movementType: 'OUT',
        quantity: issuedQuantity,
        unitRate: Number(item?.lastGrnRate || item?.purchasePrice || 0),
        previousStock,
        newStock,
        referenceType: 'GIN',
        referenceId: gin.code,
        note: payload.note ? String(payload.note).trim() : null,
      },
    });

    const updatedItem = await tx.inventoryItem.update({
      where: { id: gd.itemId },
      data: { currentStock: newStock },
    });

    await syncReorderAlert(tx, updatedItem);

    const totalIssuedAfter = alreadyIssued + issuedQuantity;
    await tx.inventoryGD.update({
      where: { id: gd.id },
      data: { status: totalIssuedAfter >= Number(gd.quantityRequested) ? 'closed' : 'partial' },
    });

    return gin;
  });
}

async function createGINFromHeader({ gdHeaderId, items = [], issueDate, note, issuedById, createdByName }) {
  const header = await prisma.inventoryGDHeader.findUnique({
    where: { id: gdHeaderId },
    include: {
      gdItems: { include: { item: true, gins: true } },
      department: true,
    },
  });

  if (!header) throw new Error('GD Header not found');
  // A slip GD whose slip went onto (or off) an admission's bill since: its
  // medicine moves first, so this GIN bills where the slip is billed (owner,
  // 2026-12-28).
  if (await slipMedicineBehind(header)) {
    const r = await syncSlipInventory(header.opdSlipNo || header.movedFromSlipNo);
    if (r.skipped) throw Object.assign(new Error(r.skipped), { status: 400 });
    Object.assign(header, await prisma.inventoryGDHeader.findUnique({ where: { id: header.id }, select: { admissionNumber: true, opdSlipNo: true, movedFromSlipNo: true, patientName: true } }));
  }
  if (header.status === 'closed') throw new Error('GD already fully issued');
  const billTo = patientRefOf(header); // admission or panel OPD slip
  await assertPatientRefOpen(billTo);

  const itemsMap = {};
  // Fixed-asset lines only — which specific serial-tagged units (out of the
  // item's pool) are actually going out with this GIN. Optional: current-
  // asset items (no serial units) never send this, and older callers that
  // predate this feature still work unchanged.
  const assetInstancesMap = {};
  if (Array.isArray(items) && items.length > 0) {
    for (const entry of items) {
      const gdItemId = Number(entry.gdItemId);
      itemsMap[gdItemId] = parsePositiveNumber(entry.issuedQuantity);
      if (Array.isArray(entry.assetInstanceIds) && entry.assetInstanceIds.length > 0) {
        assetInstancesMap[gdItemId] = entry.assetInstanceIds.map(Number).filter(Boolean);
      }
    }
  }

  const ginCode = await generateDocCode('inventoryGIN', 'gin');
  const invoiceCode = billTo ? await generateDocCode('inventorySalesInvoiceHeader', 'sinv') : null;

  return prisma.$transaction(async (tx) => {
    const parsedIssuedById = parsePositiveNumber(issuedById);
    const billableLines = []; // admission / panel-slip GIN → its own Sales Invoice, below
    const gin = await tx.inventoryGIN.create({
      data: {
        code: ginCode,
        gdHeaderId: header.id,
        departmentId: header.departmentId,
        issueDate: issueDate ? new Date(issueDate) : new Date(),
        admissionNumber: header.admissionNumber || null,
        opdSlipNo: header.opdSlipNo || null,
        movedFromSlipNo: header.movedFromSlipNo || null,
        patientName: header.patientName || null,
        status: 'issued',
        createdByName: createdByName ? String(createdByName).trim() : null,
        ...(parsedIssuedById ? { issuedById: parsedIssuedById } : {}),
      },
    });

    for (const gdItem of header.gdItems) {
      const userSubmitted = Object.prototype.hasOwnProperty.call(itemsMap, gdItem.id);
      const qty = userSubmitted
        ? itemsMap[gdItem.id]
        : parsePositiveNumber(gdItem.quantityRequested - (gdItem.gins || []).reduce((s, g) => s + (Number(g.issuedQuantity) || 0), 0));

      if (qty === 0 && userSubmitted) {
        const zeroItem = await tx.inventoryItem.findUnique({ where: { id: gdItem.itemId } });
        await tx.inventoryGINItem.create({
          data: {
            ginId: gin.id, gdItemId: gdItem.id, itemId: gdItem.itemId, issuedQuantity: 0,
            unitRate: Number(zeroItem?.lastGrnRate || zeroItem?.purchasePrice || 0),
          },
        });
        continue;
      }
      if (!qty || qty < 0) continue;

      const currentItem = await tx.inventoryItem.findUnique({ where: { id: gdItem.itemId } });
      const stock = Number(currentItem?.currentStock || 0);
      if (qty > stock) throw new Error(`Insufficient stock for item: ${gdItem.item?.name || gdItem.itemId}`);

      const createdGinItem = await tx.inventoryGINItem.create({
        data: {
          ginId: gin.id,
          gdItemId: gdItem.id,
          itemId: gdItem.itemId,
          issuedQuantity: qty,
          unitRate: Number(currentItem?.lastGrnRate || currentItem?.purchasePrice || 0),
        },
      });
      billableLines.push({ ginItem: createdGinItem, item: currentItem });

      const pickedInstanceIds = assetInstancesMap[gdItem.id];
      if (pickedInstanceIds && pickedInstanceIds.length > 0) {
        if (pickedInstanceIds.length !== qty) {
          throw new Error(`Select exactly ${qty} asset unit(s) for ${gdItem.item?.name || gdItem.itemId}`);
        }
        const pickedInstances = await tx.assetInstance.findMany({ where: { id: { in: pickedInstanceIds } } });
        if (pickedInstances.length !== pickedInstanceIds.length) {
          throw new Error('One or more selected asset units were not found');
        }
        for (const inst of pickedInstances) {
          if (inst.itemId !== gdItem.itemId) throw new Error(`Asset unit ${inst.assetTag} does not belong to this item`);
          if (inst.condition !== 'working') throw new Error(`Asset unit ${inst.assetTag} is not available (currently "${inst.condition}")`);
          // Safety net independent of the picker's own filtering (which can
          // be bypassed by calling this endpoint directly) — a unit already
          // tied to a prior GIN must not be silently re-issued/overwritten.
          if (inst.ginItemId) throw new Error(`Asset unit ${inst.assetTag} is already issued on another GIN`);
        }
        await tx.assetInstance.updateMany({
          where: { id: { in: pickedInstanceIds } },
          data: { location: gdItem.location || null, ginItemId: createdGinItem.id },
        });
      }

      const previousStock = stock;
      const newStock = stock - qty;

      await tx.inventoryStockMovement.create({
        data: {
          itemId: gdItem.itemId,
          movementType: 'OUT',
          quantity: qty,
          unitRate: Number(currentItem?.lastGrnRate || currentItem?.purchasePrice || 0),
          previousStock,
          newStock,
          referenceType: 'GIN',
          referenceId: gin.code,
          note: note ? String(note).trim() : null,
        },
      });

      const updatedItem = await tx.inventoryItem.update({
        where: { id: gdItem.itemId },
        data: { currentStock: newStock },
      });

      await syncReorderAlert(tx, updatedItem);

      const alreadyIssued = (gdItem.gins || []).reduce((s, g) => s + (Number(g.issuedQuantity) || 0), 0);
      const totalIssued = alreadyIssued + qty;
      await tx.inventoryGD.update({
        where: { id: gdItem.id },
        data: { status: totalIssued >= Number(gdItem.quantityRequested) ? 'closed' : 'partial' },
      });
    }

    // Admitted patient / panel OPD slip: the GIN bills itself — one Sales
    // Invoice per GIN, one line per GIN line at the GIN's locked rate, each
    // line pointing at its GIN line. Stock already moved above, so the
    // invoice moves none. The admission's Provisional Bill "Pharmacy Bill
    // (Hospital Store)" — or the slip's Panel Billing Medicine — reads these
    // invoice lines, so the medicine shows on the bill straight away.
    if (invoiceCode && billableLines.length) {
      const subTotal = Number(billableLines
        .reduce((s, { ginItem }) => s + Number(ginItem.issuedQuantity) * Number(ginItem.unitRate || 0), 0)
        .toFixed(2));
      const invoiceHeader = await tx.inventorySalesInvoiceHeader.create({
        data: {
          code: invoiceCode,
          invoiceDate: gin.issueDate,
          customerType: billTo.customerType,
          customerName: billTo.no,
          subTotal,
          discountPercent: 0,
          discountAmount: 0,
          totalAmount: subTotal,
        },
      });
      for (let i = 0; i < billableLines.length; i++) {
        const { ginItem, item } = billableLines[i];
        const saleRate = Number(ginItem.unitRate || 0);
        const quantity = Number(ginItem.issuedQuantity);
        await tx.inventorySalesInvoice.create({
          data: {
            code: `${invoiceCode}-${padTwo(i + 1)}`,
            headerId: invoiceHeader.id,
            itemId: ginItem.itemId,
            invoiceDate: gin.issueDate,
            customerType: billTo.customerType,
            customerName: billTo.no,
            quantity,
            purchasePrice: Number(item?.purchasePrice || 0),
            retailPrice: saleRate,
            markupPercent: 0,
            saleRate,
            totalAmount: Number((quantity * saleRate).toFixed(2)),
            createdByName: createdByName ? String(createdByName).trim() || null : null,
            ginItemId: ginItem.id,
          },
        });
      }
      await tx.inventoryGINItem.updateMany({
        where: { id: { in: billableLines.map(({ ginItem }) => ginItem.id) } },
        data: { isBilled: true },
      });
    }

    const updatedGdItems = await tx.inventoryGD.findMany({ where: { gdHeaderId: header.id } });
    const allClosed = updatedGdItems.every((g) => g.status === 'closed');
    const anyClosed = updatedGdItems.some((g) => g.status !== 'open');
    await tx.inventoryGDHeader.update({
      where: { id: header.id },
      data: { status: allClosed ? 'closed' : anyClosed ? 'partial' : 'open' },
    });

    return tx.inventoryGIN.findUnique({
      where: { id: gin.id },
      include: {
        gdHeader: { include: { department: true } },
        ginItems: { include: { item: true, gdItem: true, assetInstances: true } },
        department: true,
        issuedBy: { select: { id: true, firstName: true, lastName: true, empCode: true } },
      },
    });
  });
}

async function listSalesInvoices({ search, itemId, customerType, dateFrom, dateTo }) {
  const parsedItemId = parsePositiveNumber(itemId);
  const normalizedCustomerType = customerType ? normalizeCustomerType(customerType) : null;

  return prisma.inventorySalesInvoice.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'customerName']),
      ...(parsedItemId ? { itemId: parsedItemId } : {}),
      ...(normalizedCustomerType ? { customerType: normalizedCustomerType } : {}),
      ...(dateFrom || dateTo
        ? {
            invoiceDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {}),
    },
    include: {
      item: { include: { category: true, subcategory: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createSalesInvoice(payload) {
  const itemId = Number(payload.itemId);
  const quantity = parsePositiveNumber(payload.quantity);
  const markupPercent = parsePositiveNumber(payload.markupPercent);
  const customerType = normalizeCustomerType(payload.customerType);
  const customerName = payload.customerName ? String(payload.customerName).trim() : '';

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('quantity must be a positive number');
  }

  if (!Number.isFinite(markupPercent) || markupPercent < 1 || markupPercent > 100) {
    throw new Error('markupPercent must be between 1 and 100');
  }

  if (customerType === 'customer' && !customerName) {
    throw new Error('customerName is required when customerType is customer');
  }

  return prisma.$transaction(async (tx) => {
    const item = await tx.inventoryItem.findUnique({
      where: { id: itemId },
      include: { category: true, subcategory: true },
    });

    if (!item) throw new Error('Item not found');
    if (item.status !== ACTIVE) throw new Error('Selected item is inactive');

    const stock = Number(item.currentStock || 0);
    if (quantity > stock) throw new Error('Insufficient stock for sales invoice');

    const purchasePrice = Number(item.purchasePrice || 0);
    const retailPrice = Number(item.lastGrnRate || item.purchasePrice || 0);
    const saleRate = retailPrice * (1 + (markupPercent / 100));
    const totalAmount = saleRate * quantity;

    const code = String(payload.code || '').trim() || await generateDocCode('inventorySalesInvoice', 'sinv');
    const invoice = await tx.inventorySalesInvoice.create({
      data: {
        code,
        itemId,
        invoiceDate: payload.invoiceDate ? new Date(payload.invoiceDate) : new Date(),
        customerType,
        customerName: isNamedCustomerType(customerType) ? customerName : 'Walking Customer',
        quantity,
        purchasePrice,
        retailPrice,
        markupPercent,
        saleRate,
        totalAmount,
        createdByName: payload.createdByName ? String(payload.createdByName).trim() || null : null,
      },
      include: {
        item: { include: { category: true, subcategory: true } },
      },
    });

    const previousStock = stock;
    const newStock = previousStock - quantity;

    await tx.inventoryStockMovement.create({
      data: {
        itemId,
        movementType: 'OUT',
        quantity,
        unitRate: saleRate,
        previousStock,
        newStock,
        referenceType: 'SALES_INVOICE',
        referenceId: invoice.code,
        note: `Sales invoice for ${invoice.customerType}`,
      },
    });

    const updatedItem = await tx.inventoryItem.update({
      where: { id: itemId },
      data: { currentStock: newStock },
    });

    await syncReorderAlert(tx, updatedItem);

    return invoice;
  });
}

// Change the sale rate of ONE saved invoice line (Sales Invoice → admission
// search → "Already billed" rows). Only this invoice's own numbers move: the
// line's saleRate/totalAmount and its header's subTotal/discount/total.
// Deliberately untouched: the item master rates (purchasePrice/lastGrnRate),
// the GIN's locked unitRate, stock and stock movements — so no other invoice,
// GIN or patient is affected. The patient's Provisional/Final Bill "Pharmacy
// Bill (Hospital Store)" reads these invoice lines directly, so it follows
// the new rate (agreed with the owner, 2026-10-07).
async function updateSalesInvoiceLineRate(lineId, payload = {}) {
  const id = Number(lineId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Invalid invoice line id');
  const saleRate = Number(payload.saleRate);
  if (!Number.isFinite(saleRate) || saleRate < 0) throw new Error('Rate must be zero or a positive number');

  return prisma.$transaction(async (tx) => {
    const line = await tx.inventorySalesInvoice.findUnique({ where: { id } });
    if (!line) throw new Error('Invoice line not found');

    const totalAmount = Number((Number(line.quantity) * saleRate).toFixed(2));
    await tx.inventorySalesInvoice.update({
      where: { id },
      data: { saleRate, totalAmount },
    });

    if (line.headerId) {
      const header = await tx.inventorySalesInvoiceHeader.findUnique({
        where: { id: line.headerId },
        include: { items: { select: { totalAmount: true } } },
      });
      const subTotal = Number(header.items.reduce((s, l) => s + Number(l.totalAmount || 0), 0).toFixed(2));
      const discountAmount = Number((subTotal * (Number(header.discountPercent || 0) / 100)).toFixed(2));
      await tx.inventorySalesInvoiceHeader.update({
        where: { id: header.id },
        data: { subTotal, discountAmount, totalAmount: Number((subTotal - discountAmount).toFixed(2)) },
      });
      return tx.inventorySalesInvoiceHeader.findUnique({
        where: { id: header.id },
        include: { items: { include: { item: { include: { category: true, subcategory: true } } } } },
      });
    }
    return tx.inventorySalesInvoice.findUnique({ where: { id }, include: { item: true } });
  });
}

async function listSalesInvoiceHeaders({ search, customerType, dateFrom, dateTo }) {
  const normalizedCustomerType = customerType ? normalizeCustomerType(customerType) : null;

  return prisma.inventorySalesInvoiceHeader.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'customerName']),
      ...(normalizedCustomerType ? { customerType: normalizedCustomerType } : {}),
      ...(dateFrom || dateTo
        ? {
            invoiceDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {}),
    },
    include: {
      items: {
        include: {
          item: { include: { category: true, subcategory: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createSalesInvoiceWithItems(payload) {
  const customerType = normalizeCustomerType(payload.customerType);
  const customerName = payload.customerName ? String(payload.customerName).trim() : '';
  const invoiceDate = payload.invoiceDate ? new Date(payload.invoiceDate) : new Date();
  const lineItems = Array.isArray(payload.items) ? payload.items : [];
  const createdByName = payload.createdByName ? String(payload.createdByName).trim() || null : null;

  if (lineItems.length === 0) throw new Error('At least one item is required');

  if (isNamedCustomerType(customerType) && !customerName) {
    throw new Error('customerName is required when customerType is customer or admission');
  }

  const discountPercent = Math.min(100, Math.max(0, Number(payload.discountPercent || 0)));

  return prisma.$transaction(async (tx) => {
    const headerCode = await generateDocCode('inventorySalesInvoiceHeader', 'sinv');
    let subTotal = 0;
    const createdLines = [];

    for (let i = 0; i < lineItems.length; i++) {
      const line = lineItems[i];
      const itemId = Number(line.itemId);
      const quantity = parsePositiveNumber(line.quantity);

      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error(`Item ${i + 1}: quantity must be a positive number`);
      }

      const item = await tx.inventoryItem.findUnique({
        where: { id: itemId },
        include: { category: true, subcategory: true },
      });

      if (!item) throw new Error(`Item ${i + 1}: not found`);
      if (item.status !== ACTIVE) throw new Error(`Item ${i + 1}: ${item.name} is inactive`);

      // Admission-billing lines were already deducted from stock when their GIN
      // was issued — this invoice is billing-only for those, not a fresh sale,
      // so it must not re-check or re-deduct stock a second time.
      const stock = Number(item.currentStock || 0);
      if (!isPatientBillType(customerType) && quantity > stock) {
        throw new Error(`Item ${i + 1}: insufficient stock for ${item.name} (available: ${stock})`);
      }

      const purchasePrice = Number(item.purchasePrice || 0);
      const retailPrice = Number(item.lastGrnRate || item.purchasePrice || 0);
      const saleRate = line.saleRate != null ? Number(line.saleRate) : retailPrice;
      const totalAmount = saleRate * quantity;
      subTotal += totalAmount;

      // A line that bills exactly one GIN line / single-item GIN remembers it,
      // so Sales Invoice can show (and re-rate) it under that GIN.
      const lineGinItemIds = Array.isArray(line.ginItemIds) ? line.ginItemIds.map(Number).filter(Boolean) : [];
      const lineGinIds = Array.isArray(line.ginIds) ? line.ginIds.map(Number).filter(Boolean) : [];

      createdLines.push({
        itemId,
        quantity,
        purchasePrice,
        retailPrice,
        markupPercent: 0,
        saleRate,
        totalAmount,
        item,
        ginItemId: lineGinItemIds.length === 1 && !lineGinIds.length ? lineGinItemIds[0] : null,
        ginId: lineGinIds.length === 1 && !lineGinItemIds.length ? lineGinIds[0] : null,
      });
    }

    // Which GIN(s)/GINItem(s) each line's quantity came from (admission
    // billing only) — flipped to isBilled below so Sales Invoice's
    // admission-search picker never offers the same stock issuance twice.
    const allGinIds = lineItems.flatMap((l) => Array.isArray(l.ginIds) ? l.ginIds.map(Number).filter(Boolean) : []);
    const allGinItemIds = lineItems.flatMap((l) => Array.isArray(l.ginItemIds) ? l.ginItemIds.map(Number).filter(Boolean) : []);

    const discountAmount = subTotal * (discountPercent / 100);
    const grandTotal = subTotal - discountAmount;

    const header = await tx.inventorySalesInvoiceHeader.create({
      data: {
        code: headerCode,
        invoiceDate,
        customerType,
        customerName: isNamedCustomerType(customerType) ? customerName : 'Walking Customer',
        subTotal,
        discountPercent,
        discountAmount,
        totalAmount: grandTotal,
      },
    });

    const invoiceLines = [];
    for (let i = 0; i < createdLines.length; i++) {
      const line = createdLines[i];
      const lineCode = `${headerCode}-${padTwo(i + 1)}`;

      const invoice = await tx.inventorySalesInvoice.create({
        data: {
          code: lineCode,
          headerId: header.id,
          itemId: line.itemId,
          invoiceDate,
          customerType,
          customerName: isNamedCustomerType(customerType) ? customerName : 'Walking Customer',
          quantity: line.quantity,
          purchasePrice: line.purchasePrice,
          retailPrice: line.retailPrice,
          markupPercent: line.markupPercent,
          saleRate: line.saleRate,
          totalAmount: line.totalAmount,
          createdByName,
          ginItemId: line.ginItemId,
          ginId: line.ginId,
        },
        include: {
          item: { include: { category: true, subcategory: true } },
        },
      });

      invoiceLines.push(invoice);

      // Admission-billing lines: stock already left the store at GIN-issue time
      // — this invoice must not move stock again (see the guard above).
      if (!isPatientBillType(customerType)) {
        const newStock = Number(line.item.currentStock || 0) - line.quantity;
        await tx.inventoryStockMovement.create({
          data: {
            itemId: line.itemId,
            movementType: 'OUT',
            quantity: line.quantity,
            unitRate: line.saleRate,
            previousStock: Number(line.item.currentStock || 0),
            newStock,
            referenceType: 'SALES_INVOICE',
            referenceId: lineCode,
            note: `Sales invoice for ${customerType}`,
          },
        });

        const updatedItem = await tx.inventoryItem.update({
          where: { id: line.itemId },
          data: { currentStock: newStock },
        });

        await syncReorderAlert(tx, updatedItem);
      }
    }

    // Bill each GIN / GIN line once only: flip only those not billed yet, and
    // if any was already billed (another tab, a second Save, a stale screen)
    // the whole save rolls back — so the same medicine can't land on the
    // patient's bill twice.
    const alreadyBilled = Object.assign(
      new Error('Some GIN lines of this invoice are already billed — refresh the screen and check again'),
      { status: 409 },
    );
    if (allGinIds.length) {
      const ids = [...new Set(allGinIds)];
      const r = await tx.inventoryGIN.updateMany({ where: { id: { in: ids }, isBilled: false }, data: { isBilled: true } });
      if (r.count !== ids.length) throw alreadyBilled;
    }
    if (allGinItemIds.length) {
      const ids = [...new Set(allGinItemIds)];
      const r = await tx.inventoryGINItem.updateMany({ where: { id: { in: ids }, isBilled: false }, data: { isBilled: true } });
      if (r.count !== ids.length) throw alreadyBilled;
    }

    return { ...header, items: invoiceLines };
  });
}

async function listGDNs({ search, itemId, categoryId, subcategoryId, dateFrom, dateTo, assetType, location }) {
  const parsedItemId = parsePositiveNumber(itemId);
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);
  const locationFilter = location ? String(location).trim() : null;

  const rows = await prisma.inventoryGDN.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'reason']),
      ...(parsedItemId ? { itemId: parsedItemId } : {}),
      ...(parsedCategoryId ? { item: { categoryId: parsedCategoryId } } : {}),
      ...(parsedSubcategoryId ? { item: { subcategoryId: parsedSubcategoryId } } : {}),
      ...(assetType ? { item: { itemType: assetType } } : {}),
      ...(locationFilter ? { item: { assetInstances: { some: { location: { equals: locationFilter, mode: 'insensitive' } } } } } : {}),
      ...(dateFrom || dateTo
        ? {
            discardedDate: {
              ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
              ...(dateTo ? { lte: new Date(dateTo) } : {}),
            },
          }
        : {}),
    },
    include: {
      item: { include: { category: true, subcategory: true } },
    },
    orderBy: [{ discardedDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

  if (!rows.length) return [];

  const itemIds = [...new Set(rows.map((row) => Number(row.itemId)).filter((id) => Number.isFinite(id) && id > 0))];
  const targetGdnCodes = new Set(rows.map((row) => String(row.code || '').trim()).filter(Boolean));

  const maxDiscardedDate = rows.reduce((latest, row) => {
    const rowDate = row?.discardedDate ? new Date(row.discardedDate) : null;
    if (!rowDate || Number.isNaN(rowDate.getTime())) return latest;
    if (!latest) return rowDate;
    return rowDate > latest ? rowDate : latest;
  }, null);

  const [itemMetaRows, stockMovements] = await Promise.all([
    prisma.inventoryItem.findMany({
      where: { id: { in: itemIds } },
      select: {
        id: true,
        code: true,
        name: true,
        purchasePrice: true,
        lastGrnRate: true,
      },
    }),
    prisma.inventoryStockMovement.findMany({
      where: {
        itemId: { in: itemIds },
        ...(maxDiscardedDate
          ? {
              createdAt: { lte: maxDiscardedDate },
            }
          : {}),
      },
      select: {
        id: true,
        itemId: true,
        movementType: true,
        quantity: true,
        unitRate: true,
        previousStock: true,
        newStock: true,
        referenceType: true,
        referenceId: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const itemMetaById = new Map(itemMetaRows.map((row) => [row.id, row]));
  const fifoLotsByItemId = new Map();
  const discardAmountByCode = new Map();

  itemIds.forEach((id) => {
    fifoLotsByItemId.set(id, []);
  });

  stockMovements.forEach((movement) => {
    const itemIdValue = Number(movement.itemId);
    const itemMeta = itemMetaById.get(itemIdValue);
    const lots = fifoLotsByItemId.get(itemIdValue) || [];
    const movementType = String(movement.movementType || '').trim().toUpperCase();
    const qty = Number(movement.quantity || 0);
    const fallbackRate = Number(itemMeta?.lastGrnRate ?? itemMeta?.purchasePrice ?? 0);
    const movementRate = Number(movement.unitRate);
    const effectiveRate = Number.isFinite(movementRate) && movementRate >= 0 ? movementRate : fallbackRate;

    const consumeOrThrow = (consumeQty, contextLabel) => {
      if (consumeQty <= 0) return 0;

      const consumed = consumeFifoLotsWithCost(lots, consumeQty);
      if (consumed.remaining > 0) {
        const itemLabel = itemMeta?.code
          ? `${itemMeta.code} (${itemMeta?.name || 'Unknown Item'})`
          : `${itemMeta?.name || `Item#${itemIdValue}`}`;
        throw new Error(`FIFO stock insufficient for ${itemLabel} while processing ${contextLabel}`);
      }

      fifoLotsByItemId.set(itemIdValue, lots);
      return consumed.cost;
    };

    if (movementType === 'IN') {
      if (qty > 0) {
        lots.push({ quantity: qty, rate: effectiveRate });
        fifoLotsByItemId.set(itemIdValue, lots);
      }
      return;
    }

    if (movementType === 'OUT') {
      const outCost = consumeOrThrow(qty, String(movement.referenceType || 'OUT'));
      const refType = String(movement.referenceType || '').trim().toUpperCase();
      const refId = String(movement.referenceId || '').trim();

      if (refType === 'GDN' && refId && targetGdnCodes.has(refId)) {
        discardAmountByCode.set(refId, Number(discardAmountByCode.get(refId) || 0) + outCost);
      }
      return;
    }

    if (movementType === 'ADJUSTMENT') {
      const previousStock = Number(movement.previousStock || 0);
      const newStock = Number(movement.newStock || 0);
      const delta = newStock - previousStock;

      if (delta > 0) {
        lots.push({ quantity: delta, rate: effectiveRate });
        fifoLotsByItemId.set(itemIdValue, lots);
      } else if (delta < 0) {
        consumeOrThrow(Math.abs(delta), 'ADJUSTMENT');
      }
    }
  });

  return rows
    .map((row) => {
      const amount = Number(discardAmountByCode.get(String(row.code || '').trim()) || 0);
      return {
        ...row,
        amount: Number(amount.toFixed(2)),
      };
    })
    .sort((a, b) => {
      const timeA = new Date(a.discardedDate || a.createdAt || 0).getTime();
      const timeB = new Date(b.discardedDate || b.createdAt || 0).getTime();
      return timeB - timeA;
    });
}

async function createGDN(payload) {
  const itemId = Number(payload.itemId);
  const quantity = parsePositiveNumber(payload.quantity);
  const reason = String(payload.reason || '').trim();
  const assetInstanceIds = Array.isArray(payload.assetInstanceIds)
    ? payload.assetInstanceIds.map(Number).filter((n) => Number.isFinite(n))
    : [];

  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('quantity must be a positive number');
  }
  if (!reason) {
    throw new Error('reason is required');
  }

  return prisma.$transaction(async (tx) => {
    const item = await tx.inventoryItem.findUnique({
      where: { id: itemId },
      include: { category: true, subcategory: true },
    });

    if (!item) throw new Error('Item not found');

    const previousStock = Number(item.currentStock || 0);
    if (quantity > previousStock) throw new Error('Insufficient stock for discard');

    // Fixed-asset items may name exactly which units are being discarded —
    // same "Select Asset Units" pattern as GIN/Maintenance. Validated and
    // re-fetched inside the transaction (not trusted from the picker) so a
    // stale selection can't discard a unit that's meanwhile been
    // re-tagged/already discarded by another request.
    let pickedInstances = [];
    if (assetInstanceIds.length > 0) {
      if (assetInstanceIds.length !== quantity) {
        throw new Error(`Select exactly ${quantity} asset unit(s) for ${item.name}`);
      }
      pickedInstances = await tx.assetInstance.findMany({ where: { id: { in: assetInstanceIds } } });
      if (pickedInstances.length !== assetInstanceIds.length) {
        throw new Error('One or more selected asset units were not found');
      }
      for (const inst of pickedInstances) {
        if (inst.itemId !== itemId) throw new Error(`Asset unit ${inst.assetTag} does not belong to this item`);
        if (inst.condition === 'discarded') throw new Error(`Asset unit ${inst.assetTag} is already discarded`);
      }
    }

    const code = String(payload.code || '').trim() || await generateDocCode('inventoryGDN', 'gdn');

    const gdn = await tx.inventoryGDN.create({
      data: {
        code,
        itemId,
        quantity,
        reason,
        scrapValue: payload.scrapValue != null && payload.scrapValue !== '' ? Number(payload.scrapValue) : null,
        discardedDate: payload.discardedDate ? new Date(payload.discardedDate) : new Date(),
      },
      include: {
        item: { include: { category: true, subcategory: true } },
      },
    });

    if (pickedInstances.length > 0) {
      await tx.assetInstance.updateMany({
        where: { id: { in: pickedInstances.map((i) => i.id) } },
        data: { condition: 'discarded', gdnId: gdn.id },
      });
    }

    const newStock = previousStock - quantity;

    await tx.inventoryStockMovement.create({
      data: {
        itemId,
        movementType: 'OUT',
        quantity,
        previousStock,
        newStock,
        referenceType: 'GDN',
        referenceId: gdn.code,
        note: reason,
      },
    });

    const updatedItem = await tx.inventoryItem.update({
      where: { id: itemId },
      data: { currentStock: newStock },
    });

    await syncReorderAlert(tx, updatedItem);

    return gdn;
  });
}

async function createItem(payload) {
  const name = String(payload.name || '').trim();
  const categoryId = Number(payload.categoryId);
  const subcategoryId = Number(payload.subcategoryId);
  const userProvidedCode = payload.code && String(payload.code).trim() ? String(payload.code).trim() : null;
  const status = normalizeStatus(payload.status);
  const itemType = String(payload.itemType || '').trim().toLowerCase();
  const usefulLifeUnit = String(payload.usefulLifeUnit || 'years').trim().toLowerCase();

  const assetConditionRaw = String(payload.assetCondition || '').trim().toLowerCase();
  const assetCondition = assetConditionRaw || 'working';
  const parsedSupplierId = parsePositiveNumber(payload.supplierId);

  await validateActiveMasterRecords(payload);

  // Duplicate check: fixed asset → name + model must be unique; current asset → name alone
  const model = parseOptionalString(payload.model);
  if (itemType === 'fixed asset') {
    if (!model) throw new Error('Model is required for fixed assets');
    const duplicateItem = await prisma.inventoryItem.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        model: { equals: model, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicateItem) throw new Error('A fixed asset with the same name and model already exists');
  } else {
    const duplicateItem = await prisma.inventoryItem.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
      select: { id: true },
    });
    if (duplicateItem) throw new Error('Item with this name already exists');
  }

  let purchasePrice = parsePositiveNumber(payload.purchasePrice);
  if (purchasePrice === null) {
    const lastRate = await getLastGrnRateForItemLikeName(name);
    if (lastRate === null) {
      throw new Error('purchasePrice is required for first-time item (no previous GRN rate found)');
    }
    purchasePrice = lastRate;
  }

  const reorderLevel = parsePositiveNumber(payload.reorderLevel, 0);
  const hasExpiry = Boolean(payload.hasExpiry);
  const usefulLifeYears = parsePositiveNumber(payload.usefulLifeYears);
  const bookValue = parsePositiveNumber(payload.bookValue);

  // Retry logic for code uniqueness (handles race conditions)
  let created;
  let retries = 0;
  const maxRetries = 5;

  while (retries < maxRetries) {
    try {
      const code = userProvidedCode || await generateInventoryItemCode({ categoryId, subcategoryId });
      
      created = await prisma.inventoryItem.create({
        data: {
          code,
          name,
          itemType,
          unit: String(payload.unit || '').trim().toLowerCase(),
          purchasePrice,
          lastGrnRate: purchasePrice,
          hasExpiry,
          reorderLevel: reorderLevel || 0,
          currentStock: parsePositiveNumber(payload.currentStock, 0) || 0,
          status,
          brand: parseOptionalString(payload.brand),
          model: parseOptionalString(payload.model),
          serialNumber: parseOptionalString(payload.serialNumber),
          assetLocation: parseOptionalString(payload.assetLocation),
          purchaseDate: parseOptionalDate(payload.purchaseDate),
          warrantyUntil: parseOptionalDate(payload.warrantyUntil),
          usefulLifeYears: Number.isFinite(usefulLifeYears) && usefulLifeYears > 0 ? Math.round(usefulLifeYears) : null,
          assetCondition,
          bookValue: Number.isFinite(bookValue) ? bookValue : (itemType === 'fixed asset' ? purchasePrice : null),
          comment: parseOptionalString(payload.comment),
          categoryId,
          subcategoryId,
          supplierId: parsedSupplierId || null,
          storageId: parsePositiveNumber(payload.storageId),
        },
        include: {
          category: true,
          subcategory: true,
          storage: true,
        },
      });
      
      // Success - break out of retry loop
      break;
    } catch (err) {
      retries += 1;
      // If unique constraint error and not user-provided code, retry with new code
      if (String(err.message).toLowerCase().includes('unique') && !userProvidedCode && retries < maxRetries) {
        continue;
      }
      // Otherwise throw the error
      throw err;
    }
  }

  if (!created) {
    throw new Error('Failed to create item after multiple attempts');
  }

  if (Number.isFinite(usefulLifeYears) && usefulLifeYears > 0 && USEFUL_LIFE_UNITS.includes(usefulLifeUnit)) {
    try {
      await ensureUsefulLifeUnitColumn();
      await prisma.$executeRaw`
        UPDATE "InventoryItem"
        SET "usefulLifeUnit" = ${usefulLifeUnit}
        WHERE "id" = ${created.id}
      `;
    } catch {
      // Non-blocking: legacy DB may not support this optional field yet.
    }
  }

  await syncReorderAlert(prisma, created);

  const openingQty = parsePositiveNumber(payload.currentStock, 0) || 0;
  if (openingQty > 0) {
    const openingRate = Number(purchasePrice || 0);
    // Guard against duplicate OPENING movements (race condition / double-submit)
    await prisma.inventoryStockMovement.deleteMany({
      where: { itemId: created.id, referenceType: 'OPENING' },
    });
    await prisma.inventoryStockMovement.create({
      data: {
        itemId: created.id,
        movementType: 'OPENING',
        referenceType: 'OPENING',
        quantity: openingQty,
        unitRate: openingRate,
        previousStock: 0,
        newStock: openingQty,
        note: 'Opening stock on item creation',
      },
    });

    if (created.itemType === 'fixed asset') {
      const count = Math.floor(openingQty);
      const instanceData = [];
      for (let i = 0; i < count; i++) {
        instanceData.push({
          assetTag: `${created.code}-${String(i + 1).padStart(2, '0')}`,
          itemId: created.id,
          condition: 'working',
        });
      }
      if (instanceData.length > 0) {
        await prisma.assetInstance.createMany({ data: instanceData });
      }
    }
  }

  return created;
}

async function updateItem(itemId, payload) {
  const id = Number(itemId);
  const existing = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!existing) throw new Error('Item not found');

  const name = String(payload.name || '').trim();
  const status = normalizeStatus(payload.status);
  const itemType = String(payload.itemType || '').trim().toLowerCase();
  const usefulLifeUnit = String(payload.usefulLifeUnit || 'years').trim().toLowerCase();
  const assetConditionRaw = String(payload.assetCondition || '').trim().toLowerCase();
  const assetCondition = assetConditionRaw || 'working';
  const parsedSupplierId = parsePositiveNumber(payload.supplierId);
  const reorderLevel = parsePositiveNumber(payload.reorderLevel, 0);
  const hasExpiry = Boolean(payload.hasExpiry);
  const usefulLifeYears = parsePositiveNumber(payload.usefulLifeYears);
  const bookValue = parsePositiveNumber(payload.bookValue);

  const model = parseOptionalString(payload.model);
  if (itemType === 'fixed asset') {
    if (!model) throw new Error('Model is required for fixed assets');
    const duplicate = await prisma.inventoryItem.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        model: { equals: model, mode: 'insensitive' },
        id: { not: id },
      },
      select: { id: true },
    });
    if (duplicate) throw new Error('A fixed asset with the same name and model already exists');
  } else if (name !== existing.name) {
    const duplicate = await prisma.inventoryItem.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, id: { not: id } },
      select: { id: true },
    });
    if (duplicate) throw new Error('Item with this name already exists');
  }

  const purchasePrice = parsePositiveNumber(payload.purchasePrice) ?? existing.purchasePrice;

  // Handle opening stock change: skip if currentStock not provided in payload
  const openingStockProvided = payload.currentStock !== undefined && payload.currentStock !== null;
  const newOpeningQty = openingStockProvided ? (parsePositiveNumber(payload.currentStock) || 0) : null;
  const existingOpeningMovement = openingStockProvided
    ? await prisma.inventoryStockMovement.findFirst({ where: { itemId: id, referenceType: 'OPENING' } })
    : null;
  const oldOpeningQty = existingOpeningMovement ? Number(existingOpeningMovement.quantity || 0) : 0;
  const openingDelta = openingStockProvided ? (newOpeningQty - oldOpeningQty) : 0;

  // Fixed assets can have their opening count adjusted after creation (each
  // unit is a distinct AssetInstance the sync block below keeps in step);
  // current assets stay locked once set — their stock is meant to move only
  // through GRN/GIN after that, so silently reopening the opening figure
  // there would be easy to lose track of against later transactions.
  if (openingDelta !== 0 && existingOpeningMovement && itemType !== 'fixed asset') {
    throw new Error('Opening stock cannot be changed once it has already been set');
  }

  // Resolve (and validate) which AssetInstances a decrease would remove
  // *before* writing anything — the whole edit below isn't wrapped in a
  // transaction, so this must fail closed ahead of the item/movement writes,
  // not mid-way through them.
  let instancesToRemove = [];
  if (openingDelta < 0 && itemType === 'fixed asset') {
    const openingInstanceIds = (
      await prisma.assetInstance.findMany({ where: { itemId: id, grnId: null }, select: { id: true } })
    ).map((i) => i.id);
    const removeCount = -openingDelta;
    const untouched = await prisma.assetInstance.findMany({
      where: { id: { in: openingInstanceIds }, ginItemId: null, location: null, shiftLogs: { none: {} } },
      select: { id: true },
      orderBy: { id: 'desc' },
      take: removeCount,
    });
    if (untouched.length < removeCount) {
      throw new Error(
        `Opening stock can be reduced by only ${untouched.length} unit(s) — the other units are already issued/shifted and cannot be removed.`,
      );
    }
    instancesToRemove = untouched.map((i) => i.id);
  }

  const updated = await prisma.inventoryItem.update({
    where: { id },
    data: {
      name,
      itemType,
      unit: String(payload.unit || '').trim().toLowerCase(),
      purchasePrice,
      hasExpiry,
      reorderLevel: reorderLevel || 0,
      status,
      brand: parseOptionalString(payload.brand),
      model: parseOptionalString(payload.model),
      serialNumber: parseOptionalString(payload.serialNumber),
      assetLocation: parseOptionalString(payload.assetLocation),
      purchaseDate: parseOptionalDate(payload.purchaseDate),
      warrantyUntil: parseOptionalDate(payload.warrantyUntil),
      usefulLifeYears: Number.isFinite(usefulLifeYears) && usefulLifeYears > 0 ? Math.round(usefulLifeYears) : null,
      assetCondition,
      bookValue: Number.isFinite(bookValue) ? bookValue : null,
      comment: parseOptionalString(payload.comment),
      categoryId: Number(payload.categoryId),
      subcategoryId: Number(payload.subcategoryId),
      supplierId: parsedSupplierId || null,
      storageId: parsePositiveNumber(payload.storageId),
      ...(openingDelta !== 0 && { currentStock: Math.max(0, Number(existing.currentStock || 0) + openingDelta) }),
    },
    include: { category: true, subcategory: true, storage: true },
  });

  // Sync OPENING stock movement if changed
  if (openingDelta !== 0) {
    if (existingOpeningMovement) {
      await prisma.inventoryStockMovement.delete({ where: { id: existingOpeningMovement.id } });
    }
    if (newOpeningQty !== null && newOpeningQty > 0) {
      await prisma.inventoryStockMovement.create({
        data: {
          itemId: id,
          movementType: 'OPENING',
          referenceType: 'OPENING',
          quantity: newOpeningQty,
          unitRate: purchasePrice,
          previousStock: 0,
          newStock: newOpeningQty,
          note: 'Opening stock updated via item edit',
        },
      });
    }

    // Sync AssetInstance records for fixed assets
    if (updated.itemType === 'fixed asset') {
      if (openingDelta > 0) {
        // Add new instances
        const allTags = await prisma.assetInstance.findMany({
          where: { itemId: id },
          select: { assetTag: true },
        });
        let nextSeq = 1;
        if (allTags.length > 0) {
          const maxSeq = allTags.reduce((max, inst) => {
            const parts = String(inst.assetTag).split('-');
            const tail = Number(parts[parts.length - 1]);
            return Number.isFinite(tail) && tail > max ? tail : max;
          }, 0);
          if (maxSeq > 0) nextSeq = maxSeq + 1;
        }
        const newInstances = [];
        for (let i = 0; i < openingDelta; i++) {
          newInstances.push({
            assetTag: `${updated.code}-${String(nextSeq + i).padStart(2, '0')}`,
            itemId: id,
            condition: 'working',
          });
        }
        if (newInstances.length > 0) await prisma.assetInstance.createMany({ data: newInstances });
      } else if (openingDelta < 0 && instancesToRemove.length > 0) {
        // Removable set (untouched — never issued/shifted) was already
        // resolved and validated above, before any writes happened.
        await prisma.assetInstance.deleteMany({ where: { id: { in: instancesToRemove } } });
      }
    }
  }

  try {
    await ensureUsefulLifeUnitColumn();
    await prisma.$executeRaw`UPDATE "InventoryItem" SET "usefulLifeUnit" = ${usefulLifeUnit} WHERE "id" = ${updated.id}`;
  } catch { /* non-blocking */ }

  await syncReorderAlert(prisma, updated);

  return updated;
}

async function updateCategory(id, payload) {
  const existing = await prisma.inventoryCategory.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error('Category not found');
  return prisma.inventoryCategory.update({
    where: { id: Number(id) },
    data: {
      name: String(payload.name || '').trim(),
      status: normalizeStatus(payload.status),
    },
  });
}

async function deleteCategory(id) {
  const numId = Number(id);
  const existing = await prisma.inventoryCategory.findUnique({ where: { id: numId } });
  if (!existing) throw new Error('Category not found');
  const itemCount = await prisma.inventoryItem.count({ where: { categoryId: numId } });
  if (itemCount > 0) throw new Error('Category has items and cannot be deleted. Set status to inactive instead.');
  await prisma.inventorySubcategory.deleteMany({ where: { categoryId: numId } });
  await prisma.inventoryCategory.delete({ where: { id: numId } });
  return { id: numId, deleted: true };
}

async function updateSubcategory(id, payload) {
  const existing = await prisma.inventorySubcategory.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error('Subcategory not found');
  return prisma.inventorySubcategory.update({
    where: { id: Number(id) },
    data: {
      name: String(payload.name || '').trim(),
      status: normalizeStatus(payload.status),
      categoryId: Number(payload.categoryId),
    },
    include: { category: true },
  });
}

async function deleteSubcategory(id) {
  const numId = Number(id);
  const existing = await prisma.inventorySubcategory.findUnique({ where: { id: numId } });
  if (!existing) throw new Error('Subcategory not found');
  const itemCount = await prisma.inventoryItem.count({ where: { subcategoryId: numId } });
  if (itemCount > 0) throw new Error('Subcategory has items and cannot be deleted. Set status to inactive instead.');
  await prisma.inventorySubcategory.delete({ where: { id: numId } });
  return { id: numId, deleted: true };
}

async function updateSupplier(id, payload) {
  const existing = await prisma.inventorySupplier.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error('Supplier not found');
  return prisma.inventorySupplier.update({
    where: { id: Number(id) },
    data: {
      name: String(payload.name || '').trim(),
      address: payload.address ? String(payload.address).trim() : null,
      contactDetails: payload.contactDetails ? String(payload.contactDetails).trim() : null,
      bankingDetails: payload.bankingDetails ? String(payload.bankingDetails).trim() : null,
      status: normalizeStatus(payload.status),
    },
  });
}

async function deleteSupplier(id) {
  const numId = Number(id);
  const existing = await prisma.inventorySupplier.findUnique({ where: { id: numId } });
  if (!existing) throw new Error('Supplier not found');
  const [itemCount, poCount, grnCount] = await Promise.all([
    prisma.inventoryItem.count({ where: { supplierId: numId } }),
    prisma.inventoryPurchaseOrder.count({ where: { supplierId: numId } }),
    prisma.inventoryGRN.count({ where: { supplierId: numId } }),
  ]);
  if (itemCount > 0 || poCount > 0 || grnCount > 0) throw new Error('Supplier has linked records and cannot be deleted. Set status to inactive instead.');
  await prisma.inventorySupplier.delete({ where: { id: numId } });
  return { id: numId, deleted: true };
}

async function updateStorage(id, payload) {
  const existing = await prisma.inventoryStorage.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error('Storage not found');
  return prisma.inventoryStorage.update({
    where: { id: Number(id) },
    data: {
      name: String(payload.name || '').trim(),
      numberAllotment: payload.numberAllotment ? String(payload.numberAllotment).trim() : null,
      status: normalizeStatus(payload.status),
    },
  });
}

async function deleteStorage(id) {
  const numId = Number(id);
  const existing = await prisma.inventoryStorage.findUnique({ where: { id: numId } });
  if (!existing) throw new Error('Storage not found');
  const itemCount = await prisma.inventoryItem.count({ where: { storageId: numId } });
  if (itemCount > 0) throw new Error('Storage has items and cannot be deleted. Set status to inactive instead.');
  await prisma.inventoryStorage.delete({ where: { id: numId } });
  return { id: numId, deleted: true };
}

// ── Locations (Master Setup) ─────────────────────────────────────────────────
async function listLocations({ search, status }) {
  return prisma.inventoryLocation.findMany({
    where: {
      ...buildSearchFilter(search, ['code', 'name']),
      ...buildStatusFilter(status),
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function createLocation(payload) {
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('Location name is required');
  const duplicate = await prisma.inventoryLocation.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
  if (duplicate) throw new Error('Location with this name already exists');

  const status = normalizeStatus(payload.status);
  const code = String(payload.code || '').trim() || await generateTwoDigitMasterCode('inventoryLocation');

  return prisma.inventoryLocation.create({ data: { code, name, status } });
}

async function updateLocation(id, payload) {
  const existing = await prisma.inventoryLocation.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error('Location not found');
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('Location name is required');
  const duplicate = await prisma.inventoryLocation.findFirst({
    where: { name: { equals: name, mode: 'insensitive' }, id: { not: Number(id) } },
    select: { id: true },
  });
  if (duplicate) throw new Error('Location with this name already exists');

  return prisma.inventoryLocation.update({
    where: { id: Number(id) },
    data: { name, status: normalizeStatus(payload.status) },
  });
}

async function deleteLocation(id) {
  const numId = Number(id);
  const existing = await prisma.inventoryLocation.findUnique({ where: { id: numId } });
  if (!existing) throw new Error('Location not found');
  await prisma.inventoryLocation.delete({ where: { id: numId } });
  return { id: numId, deleted: true };
}

// Excel import — sheet is just an S.No/Locations name list (see MasterSetup's
// Locations tab), so there's nothing to "preview" beyond which names are
// brand-new vs. already in the master list; existing names are silently
// skipped on confirm rather than erroring, since re-uploading the same sheet
// (or a superset of it) later is expected, not a mistake.
function cleanLocationNames(names) {
  const seen = new Set();
  const cleaned = [];
  for (const raw of names || []) {
    const name = String(raw || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(name);
  }
  return cleaned;
}

async function previewLocationImport(names) {
  const cleaned = cleanLocationNames(names);
  const existing = await prisma.inventoryLocation.findMany({ select: { name: true } });
  const existingNames = new Set(existing.map((r) => r.name.toLowerCase()));

  const toCreate = cleaned.filter((n) => !existingNames.has(n.toLowerCase()));
  const alreadyExists = cleaned.filter((n) => existingNames.has(n.toLowerCase()));

  return { toCreate, alreadyExists, totalInFile: (names || []).length };
}

async function confirmLocationImport(names) {
  const cleaned = cleanLocationNames(names);
  const existing = await prisma.inventoryLocation.findMany({ select: { name: true } });
  const existingNames = new Set(existing.map((r) => r.name.toLowerCase()));
  const toCreate = cleaned.filter((n) => !existingNames.has(n.toLowerCase()));
  if (toCreate.length === 0) return { created: 0 };

  let seq = 0;
  const existingCodes = await prisma.inventoryLocation.findMany({ select: { code: true } });
  existingCodes.forEach((row) => {
    const parsed = Number(parseTwoDigitCode(row?.code));
    if (Number.isFinite(parsed)) seq = Math.max(seq, parsed);
  });

  await prisma.inventoryLocation.createMany({
    data: toCreate.map((name) => {
      seq += 1;
      return { code: padTwo(seq), name, status: ACTIVE };
    }),
  });

  return { created: toCreate.length };
}

async function updateDepartment(id, payload) {
  const existing = await prisma.inventoryDepartment.findUnique({ where: { id: Number(id) } });
  if (!existing) throw new Error('Department not found');
  return prisma.inventoryDepartment.update({
    where: { id: Number(id) },
    data: {
      name: String(payload.name || '').trim(),
      status: normalizeStatus(payload.status),
    },
  });
}

async function deleteDepartment(id) {
  const numId = Number(id);
  const existing = await prisma.inventoryDepartment.findUnique({ where: { id: numId } });
  if (!existing) throw new Error('Department not found');
  const [gdCount, ginCount] = await Promise.all([
    prisma.inventoryGD.count({ where: { departmentId: numId } }),
    prisma.inventoryGIN.count({ where: { departmentId: numId } }),
  ]);
  if (gdCount > 0 || ginCount > 0) throw new Error('Department has linked records and cannot be deleted. Set status to inactive instead.');
  await prisma.inventoryDepartment.delete({ where: { id: numId } });
  return { id: numId, deleted: true };
}

async function updateItemStatus(itemId, payload) {
  const id = Number(itemId);
  const existing = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!existing) throw new Error('Item not found');

  const status = normalizeStatus(payload.status);
  return prisma.inventoryItem.update({
    where: { id },
    data: { status },
    include: {
      category: true,
      subcategory: true,
      storage: true,
    },
  });
}

async function deleteItem(itemId) {
  const id = Number(itemId);
  const existing = await prisma.inventoryItem.findUnique({ where: { id } });
  if (!existing) throw new Error('Item not found');

  const [poCount, grnCount, gdCount, ginCount, movementCount] = await Promise.all([
    prisma.inventoryPurchaseOrder.count({ where: { itemId: id } }),
    prisma.inventoryGRN.count({ where: { itemId: id } }),
    prisma.inventoryGD.count({ where: { itemId: id } }),
    prisma.inventoryGIN.count({ where: { itemId: id } }),
    prisma.inventoryStockMovement.count({ where: { itemId: id } }),
  ]);

  const hasTransactions = poCount > 0 || grnCount > 0 || gdCount > 0 || ginCount > 0 || movementCount > 0;
  if (hasTransactions) {
    throw new Error('Item has transaction history and cannot be deleted. Please set status to inactive instead.');
  }

  await prisma.inventoryReorderAlert.deleteMany({ where: { itemId: id } });
  await prisma.inventoryItem.delete({ where: { id } });

  return { id, deleted: true };
}

async function syncReorderAlert(tx, item) {
  const openAlert = await tx.inventoryReorderAlert.findFirst({
    where: {
      itemId: item.id,
      status: 'open',
    },
    orderBy: { createdAt: 'desc' },
  });

  if (item.currentStock <= item.reorderLevel) {
    const message = `Reorder required for ${item.name} (${item.code}): stock ${item.currentStock} <= threshold ${item.reorderLevel}`;

    if (!openAlert) {
      await tx.inventoryReorderAlert.create({
        data: {
          itemId: item.id,
          thresholdQty: item.reorderLevel,
          currentQty: item.currentStock,
          status: 'open',
          message,
        },
      });
    } else {
      await tx.inventoryReorderAlert.update({
        where: { id: openAlert.id },
        data: {
          currentQty: item.currentStock,
          thresholdQty: item.reorderLevel,
          message,
        },
      });
    }
    return;
  }

  if (openAlert) {
    await tx.inventoryReorderAlert.update({
      where: { id: openAlert.id },
      data: {
        status: 'resolved',
        currentQty: item.currentStock,
        resolvedAt: new Date(),
      },
    });
  }
}

async function addStockMovement(itemId, payload) {
  const id = Number(itemId);
  const qty = parsePositiveNumber(payload.quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    throw new Error('quantity must be a positive number');
  }

  const movementType = String(payload.movementType || '').trim().toUpperCase();
  if (!['IN', 'OUT', 'ADJUSTMENT'].includes(movementType)) {
    throw new Error('movementType must be IN, OUT, or ADJUSTMENT');
  }

  return prisma.$transaction(async (tx) => {
    const item = await tx.inventoryItem.findUnique({ where: { id } });
    if (!item) throw new Error('Item not found');

    const previousStock = Number(item.currentStock || 0);
    let newStock = previousStock;

    if (movementType === 'IN') newStock = previousStock + qty;
    else if (movementType === 'OUT') newStock = previousStock - qty;
    else newStock = qty;

    if (newStock < 0) {
      throw new Error('Insufficient stock for OUT movement');
    }

    const unitRate = parsePositiveNumber(payload.unitRate);
    const referenceType = payload.referenceType ? String(payload.referenceType).trim().toUpperCase() : null;
    const referenceId = payload.referenceId ? String(payload.referenceId).trim() : null;

    const movement = await tx.inventoryStockMovement.create({
      data: {
        itemId: id,
        movementType,
        quantity: qty,
        unitRate,
        previousStock,
        newStock,
        referenceType,
        referenceId,
        note: payload.note ? String(payload.note).trim() : null,
        expiryDate: payload.expiryDate ? new Date(payload.expiryDate) : null,
      },
    });

    const updatePayload = {
      currentStock: newStock,
    };

    if (movementType === 'IN' && referenceType === 'GRN' && Number.isFinite(unitRate)) {
      updatePayload.lastGrnRate = unitRate;
      updatePayload.purchasePrice = unitRate;
    }

    const updatedItem = await tx.inventoryItem.update({
      where: { id },
      data: updatePayload,
    });

    await syncReorderAlert(tx, updatedItem);

    return {
      movement,
      item: updatedItem,
    };
  });
}

async function listOpenReorderAlerts({ assetType } = {}) {
  return prisma.inventoryReorderAlert.findMany({
    where: {
      status: 'open',
      ...(assetType ? { item: { itemType: assetType } } : {}),
    },
    include: {
      item: {
        include: {
          category: true,
          subcategory: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

function toStartOfDay(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d;
}

function toEndOfDay(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(23, 59, 59, 999);
  return d;
}

function normalizeUnit(unit) {
  return String(unit || '').trim().toLowerCase();
}

function getBaseUnitAndQuantity(unit, quantity) {
  const qty = Number(quantity) || 0;
  const normalized = normalizeUnit(unit);

  if (normalized === 'ml') {
    return { baseUnit: 'liters', baseQuantity: qty / 1000 };
  }

  if (normalized === 'dozen') {
    return { baseUnit: 'pieces', baseQuantity: qty * 12 };
  }

  if (normalized === 'feet') {
    return { baseUnit: 'millimeters', baseQuantity: qty * 304.8 };
  }

  if (normalized === 'inches') {
    return { baseUnit: 'millimeters', baseQuantity: qty * 25.4 };
  }

  if (normalized === 'centimeter') {
    return { baseUnit: 'millimeters', baseQuantity: qty * 10 };
  }

  if (normalized === 'kg' || normalized === 'liters' || normalized === 'pieces' || normalized === 'boxes' || normalized === 'millimeters') {
    return { baseUnit: normalized, baseQuantity: qty };
  }

  return { baseUnit: normalized || 'units', baseQuantity: qty };
}

function resolveMovementDelta(movement) {
  const type = String(movement?.movementType || '').trim().toUpperCase();
  const qty = Number(movement?.quantity || 0);

  if (type === 'IN') return qty;
  if (type === 'OUT') return -qty;
  if (type === 'OPENING') return qty;

  if (type === 'ADJUSTMENT') {
    const previousStock = Number(movement?.previousStock || 0);
    const newStock = Number(movement?.newStock || 0);
    return newStock - previousStock;
  }

  return 0;
}

function consumeFifoLots(lots, quantity) {
  let remaining = Number(quantity) || 0;

  while (remaining > 0 && lots.length > 0) {
    const first = lots[0];
    if (first.quantity <= remaining) {
      remaining -= first.quantity;
      lots.shift();
    } else {
      first.quantity -= remaining;
      remaining = 0;
    }
  }
}

function calculateLotsAmount(lots) {
  return lots.reduce((sum, lot) => sum + (Number(lot.quantity || 0) * Number(lot.rate || 0)), 0);
}

function consumeFifoLotsWithCost(lots, quantity) {
  let remaining = Number(quantity) || 0;
  let totalCost = 0;

  while (remaining > 0 && lots.length > 0) {
    const first = lots[0];
    const lotQuantity = Number(first.quantity || 0);
    const lotRate = Number(first.rate || 0);

    if (lotQuantity <= remaining) {
      totalCost += lotQuantity * lotRate;
      remaining -= lotQuantity;
      lots.shift();
    } else {
      totalCost += remaining * lotRate;
      first.quantity = lotQuantity - remaining;
      remaining = 0;
    }
  }

  return {
    consumed: Number(quantity || 0) - remaining,
    remaining,
    cost: totalCost,
  };
}

function consumeFifoLotsWithBreakdown(lots, quantity) {
  let remaining = Number(quantity) || 0;
  let totalCost = 0;
  const breakdown = [];

  while (remaining > 0 && lots.length > 0) {
    const first = lots[0];
    const lotQuantity = Number(first.quantity || 0);
    const lotRate = Number(first.rate || 0);

    if (lotQuantity <= remaining) {
      totalCost += lotQuantity * lotRate;
      breakdown.push({ quantity: lotQuantity, rate: lotRate, amount: lotQuantity * lotRate });
      remaining -= lotQuantity;
      lots.shift();
    } else {
      totalCost += remaining * lotRate;
      breakdown.push({ quantity: remaining, rate: lotRate, amount: remaining * lotRate });
      first.quantity = lotQuantity - remaining;
      remaining = 0;
    }
  }

  return {
    consumed: Number(quantity || 0) - remaining,
    remaining,
    cost: totalCost,
    breakdown,
  };
}

function formatFifoBreakdown(breakdown) {
  if (!Array.isArray(breakdown) || breakdown.length === 0) return '';
  return breakdown
    .map((entry) => `${Number(entry.quantity || 0).toFixed(2)} @ ${Number(entry.rate || 0).toFixed(2)}`)
    .join(' + ');
}

function formatRemainingBreakdown(lots) {
  if (!Array.isArray(lots) || lots.length === 0) return '';
  return lots
    .filter((lot) => Number(lot.quantity || 0) > 0)
    .map((lot) => `${Number(lot.quantity || 0).toFixed(2)} @ ${Number(lot.rate || 0).toFixed(2)}`)
    .join(' + ');
}

async function listItemLedgerReport({ dateFrom, dateTo, itemId, categoryId, subcategoryId, assetType, departmentId, location }) {
  const parsedItemId = parsePositiveNumber(itemId);
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);
  const parsedDepartmentId = parsePositiveNumber(departmentId);
  const locationFilter = location ? String(location).trim() : null;

  const fromDate = toStartOfDay(dateFrom);
  const toDate = toEndOfDay(dateTo);

  const items = await prisma.inventoryItem.findMany({
    where: {
      ...(parsedItemId ? { id: parsedItemId } : {}),
      ...(parsedCategoryId ? { categoryId: parsedCategoryId } : {}),
      ...(parsedSubcategoryId ? { subcategoryId: parsedSubcategoryId } : {}),
      ...(assetType ? { itemType: assetType } : {}),
      // Same GD/GIN-stamped AssetInstance location Stock Position filters
      // by — which item(s) currently have a unit at that location.
      ...(locationFilter ? { assetInstances: { some: { location: { equals: locationFilter, mode: 'insensitive' } } } } : {}),
    },
    include: {
      category: true,
      subcategory: true,
    },
    orderBy: [{ code: 'asc' }, { name: 'asc' }],
  });

  if (!items.length) {
    return {
      rows: [],
      groups: [],
      summary: {
        itemCount: 0,
        openingBalance: 0,
        totalReceived: 0,
        totalIssued: 0,
        closingBalance: 0,
      },
    };
  }

  const itemIds = items.map((item) => item.id);
  const itemById = new Map(items.map((item) => [item.id, item]));

  const stockMovements = await prisma.inventoryStockMovement.findMany({
    where: {
      itemId: { in: itemIds },
    },
    select: {
      id: true,
      itemId: true,
      movementType: true,
      quantity: true,
  unitRate: true,
      previousStock: true,
      newStock: true,
      referenceType: true,
      referenceId: true,
      note: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  const grnRefs = [...new Set(
    stockMovements
      .filter((m) => String(m.referenceType || '').toUpperCase() === 'GRN' && m.referenceId)
      .map((m) => String(m.referenceId))
  )];
  const ginRefs = [...new Set(
    stockMovements
      .filter((m) => String(m.referenceType || '').toUpperCase() === 'GIN' && m.referenceId)
      .map((m) => String(m.referenceId))
  )];

  const [grns, gins] = await Promise.all([
    grnRefs.length
      ? prisma.inventoryGRN.findMany({
          where: { code: { in: grnRefs } },
          select: { code: true, receivedDate: true },
        })
      : Promise.resolve([]),
    ginRefs.length
      ? prisma.inventoryGIN.findMany({
          where: { code: { in: ginRefs } },
          select: { code: true, issueDate: true, departmentId: true, department: { select: { name: true } } },
        })
      : Promise.resolve([]),
  ]);

  const grnDateByCode = new Map(grns.map((row) => [row.code, row.receivedDate]));
  const ginDateByCode = new Map(gins.map((row) => [row.code, row.issueDate]));
  const ginDeptByCode = new Map(gins.map((row) => [row.code, { id: row.departmentId, name: row.department?.name || null }]));

  const normalizedMovements = stockMovements
    .map((movement) => {
      const referenceType = String(movement.referenceType || '').trim().toUpperCase();
      const referenceId = movement.referenceId ? String(movement.referenceId) : null;
      const delta = resolveMovementDelta(movement);

      let eventDate = movement.createdAt;
      let sortDate = movement.createdAt;
      if (referenceType === 'OPENING' || movement.movementType?.toUpperCase() === 'OPENING') {
        eventDate = new Date(0); // epoch — always process first
        sortDate = new Date(0);
      } else if (referenceType === 'GIN' && referenceId && ginDateByCode.has(referenceId)) {
        eventDate = ginDateByCode.get(referenceId) || movement.createdAt; // display date = issueDate
        // sortDate stays as movement.createdAt so same-day GRNs sort before GINs correctly
      }

      return {
        ...movement,
        referenceType,
        referenceId,
        delta,
        eventDate,
        sortDate,
      };
    })
    .filter((movement) => {
      if (!Number.isFinite(movement.delta) || movement.delta === 0) return false;
      return true;
    })
    .sort((a, b) => {
      const timeA = new Date(a.sortDate).getTime();
      const timeB = new Date(b.sortDate).getTime();
      if (timeA !== timeB) return timeA - timeB;

      const typeA = a.delta >= 0 ? 0 : 1;
      const typeB = b.delta >= 0 ? 0 : 1;
      if (typeA !== typeB) return typeA - typeB;

      return a.id - b.id;
    });

  const stateByItemId = new Map();
  const openingByItemId = new Map();

  itemIds.forEach((id) => {
    stateByItemId.set(id, {
      runningBalance: 0,
      runningAmount: 0,
      fifoLots: [],
    });
    openingByItemId.set(id, { quantity: 0, amount: 0 });
  });

  const rows = [];

  normalizedMovements.forEach((movement) => {
    const item = itemById.get(movement.itemId);
    if (!item) return;

    const state = stateByItemId.get(item.id);
    if (!state) return;

    const isOpeningMovement = movement.referenceType === 'OPENING' || String(movement.movementType || '').toUpperCase() === 'OPENING';
    const isBeforeRange = isOpeningMovement || (Boolean(fromDate) && new Date(movement.eventDate) < fromDate);
    const isAfterRange = !isOpeningMovement && Boolean(toDate) && new Date(movement.eventDate) > toDate;

    const isInbound = movement.delta > 0;
    const movementAbsQty = Math.abs(movement.delta);
    const { baseUnit, baseQuantity } = getBaseUnitAndQuantity(item.unit, movementAbsQty);

    const movementRate = Number(movement.unitRate || 0);
  let receivedRate = 0;
  let receivedAmount = 0;
  let issueAmount = 0;
  let issuedQuantity = 0;
  let issuanceBreakdown = '';
  let remainingBreakdown = '';

    if (isInbound) {
      receivedRate = movementRate;
      receivedAmount = baseQuantity * movementRate;
      state.fifoLots.push({
        quantity: baseQuantity,
        rate: movementRate,
        date: movement.eventDate,
      });
      state.runningBalance += baseQuantity;
      state.runningAmount += receivedAmount;
    } else {
      const fifoResult = consumeFifoLotsWithBreakdown(state.fifoLots, baseQuantity);
      issuedQuantity = fifoResult.consumed;
      issueAmount = fifoResult.cost;
      issuanceBreakdown = formatFifoBreakdown(fifoResult.breakdown);
      state.runningBalance -= issuedQuantity;
      state.runningAmount = Math.max(0, state.runningAmount - issueAmount);
    }

    remainingBreakdown = formatRemainingBreakdown(state.fifoLots);

    if (isBeforeRange) {
      openingByItemId.set(item.id, {
        quantity: state.runningBalance,
        amount: state.runningAmount,
      });
      return;
    }

    if (isAfterRange) {
      return;
    }

    rows.push({
      key: `${movement.id}`,
      date: (movement.referenceType === 'OPENING' || movement.movementType?.toUpperCase() === 'OPENING')
        ? null
        : new Date(movement.eventDate).toISOString(),
      itemId: item.id,
      itemCode: item.code,
      itemName: item.name,
      category: item.category?.name || '-',
      subcategory: item.subcategory?.name || '-',
      receivedQuantity: isInbound ? baseQuantity : 0,
      receivedRate: isInbound ? receivedRate : 0,
      receivedAmount: isInbound ? receivedAmount : 0,
      issuanceQuantity: isInbound ? 0 : issuedQuantity,
      issuanceAmount: isInbound ? 0 : issueAmount,
  issuanceBreakdown: isInbound ? '' : issuanceBreakdown,
      remainingQuantity: state.runningBalance,
      remainingAmount: state.runningAmount,
  remainingBreakdown,
      baseUnit,
      sourceType: movement.referenceType || movement.movementType,
      referenceNo: movement.referenceId || '-',
      note: movement.note || null,
      departmentName: (!isInbound && movement.referenceType === 'GIN' && movement.referenceId)
        ? (ginDeptByCode.get(movement.referenceId)?.name || null)
        : null,
      departmentId: (!isInbound && movement.referenceType === 'GIN' && movement.referenceId)
        ? (ginDeptByCode.get(movement.referenceId)?.id || null)
        : null,
    });
  });

  const groupsMap = new Map();
  rows.forEach((row) => {
    if (!groupsMap.has(row.itemId)) {
      groupsMap.set(row.itemId, {
        itemId: row.itemId,
        itemCode: row.itemCode,
        itemName: row.itemName,
        category: row.category,
        subcategory: row.subcategory,
        baseUnit: row.baseUnit,
        openingBalance: openingByItemId.get(row.itemId)?.quantity || 0,
        openingAmount: openingByItemId.get(row.itemId)?.amount || 0,
        rows: [],
      });
    }

    groupsMap.get(row.itemId).rows.push(row);
  });

  // Items with only opening stock (no transactions in date range) — include them too
  for (const [id, opening] of openingByItemId.entries()) {
    if (groupsMap.has(id)) continue;
    if (!opening.quantity || opening.quantity <= 0) continue;
    const item = itemById.get(id);
    if (!item) continue;
    const { baseUnit } = getBaseUnitAndQuantity(item.unit, 1);
    groupsMap.set(id, {
      itemId: id,
      itemCode: item.code,
      itemName: item.name,
      category: item.category?.name || '-',
      subcategory: item.subcategory?.name || '-',
      baseUnit,
      openingBalance: opening.quantity,
      openingAmount: opening.amount || 0,
      rows: [],
    });
  }

  const groups = Array.from(groupsMap.values()).map((group) => {
    const totalReceived = group.rows.reduce((sum, row) => sum + (Number(row.receivedQuantity) || 0), 0);
    const totalIssued = group.rows.reduce((sum, row) => sum + (Number(row.issuanceQuantity) || 0), 0);
    const totalReceivedAmount = group.rows.reduce((sum, row) => sum + (Number(row.receivedAmount) || 0), 0);
    const totalIssuedAmount = group.rows.reduce((sum, row) => sum + (Number(row.issuanceAmount) || 0), 0);
    const closingBalance = group.rows.length
      ? Number(group.rows[group.rows.length - 1].remainingQuantity || 0)
      : Number(group.openingBalance || 0);
    const closingAmount = group.rows.length
      ? Number(group.rows[group.rows.length - 1].remainingAmount || 0)
      : Number(group.openingAmount || 0);

    return {
      ...group,
      totalReceived,
      totalIssued,
      closingBalance,
      totalReceivedAmount,
      totalIssuedAmount,
      closingAmount,
    };
  });

  const filteredGroups = parsedDepartmentId
    ? groups
        .map((group) => {
          const deptRows = group.rows.filter((row) => row.departmentId === parsedDepartmentId);
          if (deptRows.length === 0) return null;
          const totalIssued = deptRows.reduce((sum, r) => sum + (Number(r.issuanceQuantity) || 0), 0);
          const totalIssuedAmount = deptRows.reduce((sum, r) => sum + (Number(r.issuanceAmount) || 0), 0);
          return { ...group, rows: deptRows, totalReceived: 0, totalReceivedAmount: 0, totalIssued, totalIssuedAmount };
        })
        .filter(Boolean)
    : groups;

  const summary = filteredGroups.reduce((acc, group) => {
    acc.itemCount += 1;
    acc.openingBalance += Number(group.openingBalance || 0);
    acc.totalReceived += Number(group.totalReceived || 0);
    acc.totalIssued += Number(group.totalIssued || 0);
    acc.closingBalance += Number(group.closingBalance || 0);
    acc.openingAmount += Number(group.openingAmount || 0);
    acc.totalReceivedAmount += Number(group.totalReceivedAmount || 0);
    acc.totalIssuedAmount += Number(group.totalIssuedAmount || 0);
    acc.closingAmount += Number(group.closingAmount || 0);
    return acc;
  }, {
    itemCount: 0,
    openingBalance: 0,
    totalReceived: 0,
    totalIssued: 0,
    closingBalance: 0,
    openingAmount: 0,
    totalReceivedAmount: 0,
    totalIssuedAmount: 0,
    closingAmount: 0,
  });

  return {
    rows,
    groups: filteredGroups,
    summary,
  };
}

async function listShortExpiryReport({
  dateFrom,
  dateTo,
  itemId,
  categoryId,
  subcategoryId,
  dateLog,
  dateLogFrom,
  dateLogTo,
  assetType,
}) {
  const parsedItemId = parsePositiveNumber(itemId);
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);
  const expiryFrom = toStartOfDay(dateFrom);
  const expiryTo = toEndOfDay(dateTo);

  let logDates = [];
  if (dateLog) {
    const single = toStartOfDay(dateLog);
    if (single) logDates = [single];
  } else if (dateLogFrom || dateLogTo) {
    const from = toStartOfDay(dateLogFrom || dateLogTo);
    const to = toStartOfDay(dateLogTo || dateLogFrom);
    if (from && to) {
      const start = from <= to ? from : to;
      const end = from <= to ? to : from;
      const cursor = new Date(start);

      while (cursor <= end) {
        logDates.push(new Date(cursor));
        cursor.setDate(cursor.getDate() + 1);
        if (logDates.length > 366) break;
      }
    }
  }

  if (!logDates.length) {
    logDates = [toStartOfDay(new Date())];
  }

  const maxLogDate = logDates.reduce((latest, current) => (current > latest ? current : latest), logDates[0]);
  const maxLogEnd = toEndOfDay(maxLogDate);

  const items = await prisma.inventoryItem.findMany({
    where: {
      hasExpiry: true,
      ...(parsedItemId ? { id: parsedItemId } : {}),
      ...(parsedCategoryId ? { categoryId: parsedCategoryId } : {}),
      ...(parsedSubcategoryId ? { subcategoryId: parsedSubcategoryId } : {}),
      ...(assetType ? { itemType: assetType } : {}),
    },
    include: {
      category: true,
      subcategory: true,
    },
    orderBy: [{ code: 'asc' }, { name: 'asc' }],
  });

  if (!items.length) return [];

  const itemById = new Map(items.map((row) => [row.id, row]));
  const itemIds = items.map((row) => row.id);

  const stockMovements = await prisma.inventoryStockMovement.findMany({
    where: {
      itemId: { in: itemIds },
      movementType: { in: ['IN', 'OUT', 'ADJUSTMENT'] },
      createdAt: { lte: maxLogEnd },
    },
    select: {
      id: true,
      itemId: true,
      movementType: true,
      quantity: true,
      previousStock: true,
      newStock: true,
      expiryDate: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  const rows = [];
  const msPerDay = 24 * 60 * 60 * 1000;

  logDates.forEach((logDate) => {
    const logDateEnd = toEndOfDay(logDate);
    const lotsByItemId = new Map(itemIds.map((id) => [id, []]));

    stockMovements.forEach((movement) => {
      if (new Date(movement.createdAt) > logDateEnd) return;

      const lots = lotsByItemId.get(movement.itemId) || [];
      const movementType = String(movement.movementType || '').trim().toUpperCase();
      const qty = Number(movement.quantity || 0);

      if (movementType === 'IN') {
        if (qty > 0 && movement.expiryDate) {
          lots.push({
            quantity: qty,
            expiryDate: new Date(movement.expiryDate),
          });
        }
        lotsByItemId.set(movement.itemId, lots);
        return;
      }

      if (movementType === 'OUT') {
        consumeFifoLots(lots, qty);
        lotsByItemId.set(movement.itemId, lots);
        return;
      }

      if (movementType === 'ADJUSTMENT') {
        const previousStock = Number(movement.previousStock || 0);
        const newStock = Number(movement.newStock || 0);
        const delta = newStock - previousStock;

        if (delta > 0 && movement.expiryDate) {
          lots.push({
            quantity: delta,
            expiryDate: new Date(movement.expiryDate),
          });
          lotsByItemId.set(movement.itemId, lots);
          return;
        }

        if (delta < 0) {
          consumeFifoLots(lots, Math.abs(delta));
          lotsByItemId.set(movement.itemId, lots);
        }
      }
    });

    itemIds.forEach((itemIdValue) => {
      const item = itemById.get(itemIdValue);
      const lots = lotsByItemId.get(itemIdValue) || [];

      lots.forEach((lot) => {
        const lotQty = Number(lot.quantity || 0);
        const lotExpiry = lot.expiryDate ? new Date(lot.expiryDate) : null;
        if (!lotExpiry || Number.isNaN(lotExpiry.getTime())) return;
        if (lotQty <= 0) return;

        if (expiryFrom && lotExpiry < expiryFrom) return;
        if (expiryTo && lotExpiry > expiryTo) return;

        const daysLeft = Math.ceil((toStartOfDay(lotExpiry).getTime() - logDate.getTime()) / msPerDay);
        if (daysLeft < 0 || daysLeft > 30) return;

        rows.push({
          key: `${itemIdValue}-${lotExpiry.toISOString()}-${logDate.toISOString()}`,
          date: lotExpiry.toISOString(),
          dateLog: logDate.toISOString(),
          itemId: item.id,
          itemName: item.name,
          itemCode: item.code,
          category: item.category?.name || '-',
          subcategory: item.subcategory?.name || '-',
          quantity: Number(lotQty.toFixed(2)),
          daysLeft,
        });
      });
    });
  });

  const aggregated = new Map();
  rows.forEach((row) => {
    const key = `${row.itemId}-${row.date}-${row.dateLog}`;
    if (!aggregated.has(key)) {
      aggregated.set(key, { ...row });
      return;
    }

    const existing = aggregated.get(key);
    existing.quantity = Number((Number(existing.quantity || 0) + Number(row.quantity || 0)).toFixed(2));
    aggregated.set(key, existing);
  });

  return Array.from(aggregated.values()).sort((a, b) => {
    const logA = new Date(a.dateLog).getTime();
    const logB = new Date(b.dateLog).getTime();
    if (logA !== logB) return logB - logA;

    const expA = new Date(a.date).getTime();
    const expB = new Date(b.date).getTime();
    if (expA !== expB) return expA - expB;

    return String(a.itemCode || '').localeCompare(String(b.itemCode || ''));
  });
}

async function listItemAddOptions({ search }) {
  await ensureMasterCodeNormalization();

  const q = normalizeSearch(search);

  const [categories, subcategories, suppliers, storages, locations, departments, demandCategoryTypes] = await Promise.all([
    prisma.inventoryCategory.findMany({
      where: {
        status: ACTIVE,
        ...buildSearchFilter(q, ['code', 'name']),
      },
      orderBy: { name: 'asc' },
    }),
    prisma.inventorySubcategory.findMany({
      where: {
        status: ACTIVE,
        ...buildSearchFilter(q, ['code', 'name']),
      },
      include: { category: true },
      orderBy: { name: 'asc' },
    }),
    prisma.inventorySupplier.findMany({
      where: {
        status: ACTIVE,
        ...buildSearchFilter(q, ['code', 'name']),
      },
      orderBy: { name: 'asc' },
    }),
    prisma.inventoryStorage.findMany({
      where: {
        status: ACTIVE,
        ...buildSearchFilter(q, ['code', 'name', 'numberAllotment']),
      },
      orderBy: { name: 'asc' },
    }),
    prisma.inventoryLocation.findMany({
      where: {
        status: ACTIVE,
        ...buildSearchFilter(q, ['code', 'name']),
      },
      orderBy: { name: 'asc' },
    }),
    prisma.inventoryDepartment.findMany({
      where: {
        status: ACTIVE,
        ...buildSearchFilter(q, ['code', 'name']),
      },
      orderBy: { name: 'asc' },
    }),
    prisma.inventoryDemandCategoryType.findMany({
      where: {
        status: ACTIVE,
        ...buildSearchFilter(q, ['code', 'name']),
      },
      orderBy: { name: 'asc' },
    }),
  ]);

  return { categories, subcategories, suppliers, storages, locations, departments, demandCategoryTypes };
}

async function listStockPositionReport({ asOfDate, categoryId, subcategoryId, assetType, brand, location, itemId }) {
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);
  const parsedItemId = parsePositiveNumber(itemId);
  const brandFilter = brand ? String(brand).trim() : null;
  const locationFilter = location ? String(location).trim() : null;

  // Set asOfDate to end of day if provided, else use today
  const snapshotDate = asOfDate ? toEndOfDay(asOfDate) : toEndOfDay(new Date());

  // Fetch all items matching filters
  const items = await prisma.inventoryItem.findMany({
    where: {
      ...(parsedItemId ? { id: parsedItemId } : {}),
      ...(parsedCategoryId ? { categoryId: parsedCategoryId } : {}),
      ...(parsedSubcategoryId ? { subcategoryId: parsedSubcategoryId } : {}),
      ...(assetType ? { itemType: assetType } : {}),
      ...(brandFilter ? { brand: { equals: brandFilter, mode: 'insensitive' } } : {}),
      // Location now tracks where a fixed asset's actual units currently
      // are (stamped via GD/GIN's "Add Location" → Select Asset Units),
      // not the old one-time-typed InventoryItem.assetLocation note.
      ...(locationFilter ? { assetInstances: { some: { location: { equals: locationFilter, mode: 'insensitive' } } } } : {}),
    },
    include: {
      category: true,
      subcategory: true,
    },
    orderBy: [{ code: 'asc' }, { name: 'asc' }],
  });

  if (!items.length) {
    return {
      rows: [],
      total: {
        itemCount: 0,
        totalQuantity: 0,
        totalAmount: 0,
      },
    };
  }

  const itemIds = items.map((item) => item.id);
  const itemById = new Map(items.map((item) => [item.id, item]));

  const assetInstanceRows = await prisma.assetInstance.findMany({
    where: { itemId: { in: itemIds }, location: { not: null } },
    select: { itemId: true, location: true },
  });
  const locationsByItemId = new Map();
  for (const row of assetInstanceRows) {
    if (!row.location) continue;
    const set = locationsByItemId.get(row.itemId) || new Set();
    set.add(row.location);
    locationsByItemId.set(row.itemId, set);
  }

  // Fetch all stock movements up to asOfDate
  const stockMovements = await prisma.inventoryStockMovement.findMany({
    where: {
      itemId: { in: itemIds },
      createdAt: { lte: snapshotDate },
    },
    select: {
      id: true,
      itemId: true,
      movementType: true,
      quantity: true,
      unitRate: true,
      previousStock: true,
      newStock: true,
      referenceType: true,
      referenceId: true,
      note: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  // Fetch GRN and GIN references to get actual event dates
  const grnRefs = [...new Set(
    stockMovements
      .filter((m) => String(m.referenceType || '').toUpperCase() === 'GRN' && m.referenceId)
      .map((m) => String(m.referenceId))
  )];
  const ginRefs = [...new Set(
    stockMovements
      .filter((m) => String(m.referenceType || '').toUpperCase() === 'GIN' && m.referenceId)
      .map((m) => String(m.referenceId))
  )];

  const [grns, gins] = await Promise.all([
    grnRefs.length
      ? prisma.inventoryGRN.findMany({
          where: { code: { in: grnRefs } },
          select: { code: true, receivedDate: true },
        })
      : Promise.resolve([]),
    ginRefs.length
      ? prisma.inventoryGIN.findMany({
          where: { code: { in: ginRefs } },
          select: { code: true, issueDate: true },
        })
      : Promise.resolve([]),
  ]);

  const grnDateByCode = new Map(grns.map((row) => [row.code, row.receivedDate]));
  const ginDateByCode = new Map(gins.map((row) => [row.code, row.issueDate]));

  // Normalize and sort movements
  const normalizedMovements = stockMovements
    .map((movement) => {
      const referenceType = String(movement.referenceType || '').trim().toUpperCase();
      const referenceId = movement.referenceId ? String(movement.referenceId) : null;
      const delta = resolveMovementDelta(movement);

      let eventDate = movement.createdAt;
      let sortDate = movement.createdAt;
      if (referenceType === 'OPENING' || movement.movementType?.toUpperCase() === 'OPENING') {
        eventDate = new Date(0); // epoch — always process first
        sortDate = new Date(0);
      } else if (referenceType === 'GIN' && referenceId && ginDateByCode.has(referenceId)) {
        eventDate = ginDateByCode.get(referenceId) || movement.createdAt; // display date = issueDate
        // sortDate stays as movement.createdAt so same-day GRNs sort before GINs correctly
      }

      return {
        ...movement,
        referenceType,
        referenceId,
        delta,
        eventDate,
        sortDate,
      };
    })
    .filter((movement) => {
      if (!Number.isFinite(movement.delta) || movement.delta === 0) return false;
      return true;
    })
    .sort((a, b) => {
      const timeA = new Date(a.sortDate).getTime();
      const timeB = new Date(b.sortDate).getTime();
      if (timeA !== timeB) return timeA - timeB;

      const typeA = a.delta >= 0 ? 0 : 1;
      const typeB = b.delta >= 0 ? 0 : 1;
      if (typeA !== typeB) return typeA - typeB;

      return a.id - b.id;
    });

  // Initialize state for each item
  const stateByItemId = new Map();
  itemIds.forEach((id) => {
    stateByItemId.set(id, {
      runningBalance: 0,
      runningAmount: 0,
      fifoLots: [],
    });
  });

  // Process all movements to reach asOfDate snapshot
  normalizedMovements.forEach((movement) => {
    const state = stateByItemId.get(movement.itemId);
    if (!state) return;

    const isInbound = movement.delta > 0;
    const movementAbsQty = Math.abs(movement.delta);

    const movementRate = Number(movement.unitRate || 0);

    if (isInbound) {
      const { baseQuantity } = getBaseUnitAndQuantity(itemById.get(movement.itemId).unit, movementAbsQty);
      const receivedAmount = baseQuantity * movementRate;
      state.fifoLots.push({
        quantity: baseQuantity,
        rate: movementRate,
        date: movement.eventDate,
      });
      state.runningBalance += baseQuantity;
      state.runningAmount += receivedAmount;
    } else {
      const { baseQuantity } = getBaseUnitAndQuantity(itemById.get(movement.itemId).unit, movementAbsQty);
      const fifoResult = consumeFifoLotsWithBreakdown(state.fifoLots, baseQuantity);
      state.runningBalance -= fifoResult.consumed;
      state.runningAmount = Math.max(0, state.runningAmount - fifoResult.cost);
    }
  });

  // Build rows for stock position snapshot
  const rows = items.map((item) => {
    const state = stateByItemId.get(item.id);
    const { baseUnit } = getBaseUnitAndQuantity(item.unit, 1);
    const remainingBreakdown = formatRemainingBreakdown(state?.fifoLots || []);

    return {
      key: item.id,
      code: item.code,
      name: item.name,
      category: item.category?.name || '-',
      subcategory: item.subcategory?.name || '-',
      currentQuantity: state?.runningBalance || 0,
      currentAmount: state?.runningAmount || 0,
      breakdown: remainingBreakdown,
      unit: baseUnit,
      status: item.status,
      brand: item.brand || '-',
      location: locationsByItemId.has(item.id) ? [...locationsByItemId.get(item.id)].join(', ') : '-',
      itemType: item.itemType || '-',
    };
  }).filter((row) => row.currentQuantity > 0); // Only show items with stock

  // Calculate totals
  const total = rows.reduce((acc, row) => {
    acc.itemCount += 1;
    acc.totalQuantity += row.currentQuantity;
    acc.totalAmount += row.currentAmount;
    return acc;
  }, {
    itemCount: 0,
    totalQuantity: 0,
    totalAmount: 0,
  });

  return {
    rows,
    total,
    asOfDate: snapshotDate.toISOString(),
  };
}

async function listUnreadGdNotifications() {
  return prisma.gdNotification.findMany({
    where: { isRead: false },
    include: {
      gdHeader: {
        include: { department: true, gdItems: { include: { item: true } } },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function markGdNotificationsRead(ids) {
  if (Array.isArray(ids) && ids.length > 0) {
    await prisma.gdNotification.updateMany({ where: { id: { in: ids } }, data: { isRead: true } });
  } else {
    await prisma.gdNotification.updateMany({ where: { isRead: false }, data: { isRead: true } });
  }
}

async function resyncAllItemCurrentStock() {
  const items = await prisma.inventoryItem.findMany({ select: { id: true } });

  for (const item of items) {
    const movements = await prisma.inventoryStockMovement.findMany({
      where: { itemId: item.id },
      select: { movementType: true, quantity: true, previousStock: true, newStock: true },
    });

    let stock = 0;
    for (const m of movements) {
      stock += resolveMovementDelta(m);
    }

    await prisma.inventoryItem.update({
      where: { id: item.id },
      data: { currentStock: Math.max(0, stock) },
    });
  }

  return { synced: items.length };
}

// ─── MRN — Material Return Note ───────────────────────────────────────────────

async function listMRNs({ search = '', departmentId = '', ginId = '', admissionNumber = '', opdSlipNo = '', dateFrom = '', dateTo = '' } = {}) {
  const where = {};
  if (admissionNumber) where.admissionNumber = String(admissionNumber).trim();
  if (opdSlipNo) where.opdSlipNo = String(opdSlipNo).trim();
  if (departmentId && Number(departmentId) > 0) where.departmentId = Number(departmentId);
  if (ginId && Number(ginId) > 0) where.ginId = Number(ginId);
  if (dateFrom || dateTo) {
    where.returnDate = {};
    if (dateFrom) where.returnDate.gte = new Date(dateFrom);
    if (dateTo) where.returnDate.lte = new Date(dateTo + 'T23:59:59');
  }
  if (search) {
    where.OR = [
      { code: { contains: search, mode: 'insensitive' } },
      { receivedBy: { contains: search, mode: 'insensitive' } },
      { admissionNumber: { contains: search, mode: 'insensitive' } },
      { opdSlipNo: { contains: search, mode: 'insensitive' } },
      { patientName: { contains: search, mode: 'insensitive' } },
    ];
  }

  return prisma.inventoryMRN.findMany({
    where,
    orderBy: { returnDate: 'desc' },
    include: {
      gin: { select: { id: true, code: true, issueDate: true } },
      department: { select: { id: true, name: true } },
      mrnItems: {
        include: {
          item: { select: { id: true, code: true, name: true, unit: true } },
        },
      },
    },
  });
}

// ─── MRN helpers (admission medicine returns) ─────────────────────────────────

// "Mr" + "MS. MESHA" → "MS. MESHA": skip the title when the name has one.
function admissionPatientName(adm) {
  return fullPatientName(adm?.patientTitle, adm?.patientName);
}

// The rate each GIN line was billed at for this admission: its own linked
// invoice line (auto-invoice / per-GIN Save), else — for older invoices that
// merged GINs — the one invoice line of that item if there is exactly one,
// else the GIN line's locked rate. Return lines (mrnItemId) never count.
// customerType 'panel_opd' for a panel OPD slip's bill (customerName = Slip #).
async function resolveAdmissionBilledRates(db, admissionNumber, ginItems, customerType = 'admission') {
  const lines = await db.inventorySalesInvoice.findMany({
    where: { customerType, customerName: admissionNumber, mrnItemId: null, quantity: { gt: 0 } },
    select: { itemId: true, ginItemId: true, ginId: true, saleRate: true },
  });
  const byGinItem = new Map();
  const legacyByItem = new Map();
  lines.forEach((l) => {
    if (l.ginItemId) byGinItem.set(l.ginItemId, l.saleRate);
    else if (!l.ginId) legacyByItem.set(l.itemId, [...(legacyByItem.get(l.itemId) || []), l.saleRate]);
  });
  const rates = new Map();
  ginItems.forEach((gi) => {
    const legacy = legacyByItem.get(gi.itemId);
    rates.set(gi.id, Number(
      byGinItem.get(gi.id)
      ?? (gi.isBilled && legacy && legacy.length === 1 ? legacy[0] : null)
      ?? gi.unitRate ?? 0,
    ));
  });
  return rates;
}

// Quantity already returned per GIN line (both MRN modes record ginItemId).
async function returnedQtyByGinItem(db, ginItemIds) {
  if (!ginItemIds.length) return new Map();
  const rows = await db.inventoryMRNItem.groupBy({
    by: ['ginItemId'],
    where: { ginItemId: { in: ginItemIds } },
    _sum: { returnedQty: true },
  });
  return new Map(rows.map((r) => [r.ginItemId, Number(r._sum.returnedQty || 0)]));
}

// ── GIN Transfer (owner, 2026-12-12; migration 100) ─────────────────────────
// A GIN issued on the wrong Admission # (the patient is picked on the GD and
// every GIN of that GD bills it) moves to the right admission: the GIN — and,
// when asked, the other GINs of its GD on the same patient — its bill lines
// (the Sales Invoice it made, linked line by line through ginItemId / ginId)
// and the minus lines of any return (MRN) on it. The wrong patient's
// Provisional / Medical Bill loses the medicine and the right one gets it, at
// the same rate; stock does not move. Admission to admission only (panel
// slips later). The wrong file must not be closed (its bill is final) and the
// right one must be open; a discharged file only warns. A GIN billed the old
// way (a merged invoice line not linked to it) can't be moved automatically
// and is refused.
const GIN_TRANSFER_INCLUDE = {
  ginItems: { include: { item: { select: { name: true } } }, orderBy: { id: 'asc' } },
  item: { select: { name: true } },
  department: { select: { name: true } },
  gdHeader: { select: { id: true, code: true } },
};
const round2 = (n) => Number((Number(n) || 0).toFixed(2));
const admissionPatientLabel = (a) => fullPatientName(a?.patientTitle, a?.patientName);

// ─── Panel Slip on an admission's bill → its Hospital Store medicine follows ─
// (owner, 2026-12-28; the same as pharmacy.service syncSlipPharmacy). A panel
// slip with an Admit # AND Adjust Payment is billed on that admission's
// Provisional Bill, so its GD / GIN / MRN rows move there too (Admission #
// set, the Slip # kept in movedFromSlipNo) and their Sales Invoice lines go
// from 'panel_opd' / Slip # to 'admission' / Admission # — the Provisional
// Bill's FAIR PRICE then has them, the slip's panel bill no longer does. Link
// taken off → back onto the slip; Admit # changed → on to the new admission.
// Not changed: a closed / wiped-out file's bill, a slip whose panel cheque
// has come in, a cancelled slip. Safe to run any number of times.
const linkedAdmissionOfVisit = (v) => (v && v.status === 'active' && v.adjustPayment && String(v.admitNo || '').trim()) || null;

// A slip GD header not where its slip's link says (see syncSlipInventory).
async function slipMedicineBehind(header) {
  const slip = header?.opdSlipNo || header?.movedFromSlipNo;
  if (!slip) return false;
  const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: { status: true, admitNo: true, adjustPayment: true } });
  if (v?.status !== 'active') return false;
  const target = linkedAdmissionOfVisit(v);
  return target ? header.admissionNumber !== target : header.admissionNumber != null;
}

// Moves Sales Invoice lines to another bill (customerType / customerName); a
// header whose lines don't all move is split, as moveGinBillLines does.
async function moveBillLinesTo(tx, lineIds, to) {
  if (!lineIds.length) return;
  const lines = await tx.inventorySalesInvoice.findMany({ where: { id: { in: lineIds } }, select: { id: true, headerId: true } });
  await tx.inventorySalesInvoice.updateMany({ where: { id: { in: lineIds } }, data: to });
  const byHeader = new Map();
  lines.forEach((l) => { if (l.headerId) byHeader.set(l.headerId, [...(byHeader.get(l.headerId) || []), l.id]); });
  for (const [headerId, ids] of byHeader) {
    const count = await tx.inventorySalesInvoice.count({ where: { headerId } });
    if (count === ids.length) {
      await tx.inventorySalesInvoiceHeader.update({ where: { id: headerId }, data: to });
      continue;
    }
    const old = await tx.inventorySalesInvoiceHeader.findUnique({ where: { id: headerId } });
    let n = 1;
    while (await tx.inventorySalesInvoiceHeader.findUnique({ where: { code: `${old.code}-S${n}` }, select: { id: true } })) n++;
    const header = await tx.inventorySalesInvoiceHeader.create({
      data: { code: `${old.code}-S${n}`, invoiceDate: old.invoiceDate, customerType: to.customerType, customerName: to.customerName, discountPercent: old.discountPercent },
    });
    await tx.inventorySalesInvoice.updateMany({ where: { id: { in: ids } }, data: { headerId: header.id } });
    await recomputeSalesInvoiceHeaderTotals(tx, header.id);
    await recomputeSalesInvoiceHeaderTotals(tx, headerId);
  }
}

async function syncSlipInventory(serialNo) {
  const slip = String(serialNo || '').trim();
  const result = { store: 'FAIR PRICE', slipNo: slip || null, to: null, from: [], moved: { gd: 0, gin: 0, mrn: 0 }, amount: 0, drOpened: [], skipped: null };
  if (!slip) return result;
  const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: { id: true, status: true, admitNo: true, adjustPayment: true } });
  if (!v) return result;
  const own = { OR: [{ opdSlipNo: slip }, { movedFromSlipNo: slip }] };
  const [gds, gins] = await Promise.all([
    prisma.inventoryGDHeader.findMany({ where: own, select: { id: true, admissionNumber: true } }),
    prisma.inventoryGIN.findMany({ where: own, select: { id: true, admissionNumber: true, ginItems: { select: { id: true } } } }),
  ]);
  // A return follows its GINs: the slip's own MRNs, and one made on the
  // admission later whose every line is from this slip's GINs.
  const slipGinIds = new Set(gins.map((g) => g.id));
  const slipGinItemIds = new Set(gins.flatMap((g) => g.ginItems.map((i) => i.id)));
  const ofSlip = (mi) => slipGinIds.has(mi.ginId) || slipGinItemIds.has(mi.ginItemId);
  const mrns = (await prisma.inventoryMRN.findMany({
    where: { OR: [
      ...own.OR,
      ...(slipGinIds.size ? [{ ginId: { in: [...slipGinIds] } }, { mrnItems: { some: { ginId: { in: [...slipGinIds] } } } }] : []),
      ...(slipGinItemIds.size ? [{ mrnItems: { some: { ginItemId: { in: [...slipGinItemIds] } } } }] : []),
    ] },
    select: { id: true, ginId: true, opdSlipNo: true, movedFromSlipNo: true, admissionNumber: true, mrnItems: { select: { id: true, ginId: true, ginItemId: true } } },
  })).filter((m) => m.opdSlipNo === slip || m.movedFromSlipNo === slip
    || (m.mrnItems.length ? m.mrnItems.every((mi) => ofSlip(mi) || (!mi.ginId && !mi.ginItemId && slipGinIds.has(m.ginId))) : slipGinIds.has(m.ginId)));
  if (!gds.length && !gins.length && !mrns.length) return result;
  const target = linkedAdmissionOfVisit(v);
  result.to = target;
  const misplaced = (r) => (target ? r.admissionNumber !== target : r.admissionNumber != null);
  const mGds = gds.filter(misplaced);
  const mGins = gins.filter(misplaced);
  const mMrns = mrns.filter(misplaced);
  if (!mGds.length && !mGins.length && !mMrns.length) return result;
  const skip = (why) => ({ ...result, skipped: why });
  if (v.status !== 'active') return skip(`Slip # ${slip} is cancelled — its Hospital Store medicine was left where it is`);

  const leaving = [...new Set([...mGds, ...mGins, ...mMrns].map((r) => r.admissionNumber).filter(Boolean))];
  result.from = leaving;
  const admNos = [...new Set([...leaving, ...(target ? [target] : [])])];
  const adms = await prisma.clinicAdmission.findMany({ where: { admissionNo: { in: admNos } }, select: { id: true, admissionNo: true, status: true } });
  const admBy = new Map(adms.map((a) => [a.admissionNo, a]));
  if (target && !admBy.has(target)) return skip(`Admission # ${target} not found — Slip # ${slip}'s Hospital Store medicine stays where it is`);
  for (const no of admNos) {
    const a = admBy.get(no);
    if (a && ['closed', 'wipeout'].includes(a.status)) return skip(`Admission # ${no} file is ${a.status === 'closed' ? 'closed' : 'wiped out'} — Slip # ${slip}'s Hospital Store medicine can't move ${no === target ? 'onto' : 'off'} its bill`);
  }
  const touchesSlip = !target || [...mGds, ...mGins, ...mMrns].some((r) => r.admissionNumber == null);
  if (touchesSlip) {
    const cheque = await prisma.clinicPanelChequeReceiptOpdItem.findUnique({ where: { opdVisitId: v.id }, select: { id: true } });
    if (cheque) return skip(`Slip # ${slip}: the panel cheque has come in (bill final) — its Hospital Store medicine can't move`);
  }

  // Their bill lines on the bill they leave: the slip's ('panel_opd') or the
  // admission's they were moved to.
  const ginIds = mGins.map((g) => g.id);
  const ginItemIds = mGins.flatMap((g) => g.ginItems.map((i) => i.id));
  const mrnItemIds = mMrns.flatMap((m) => m.mrnItems.map((i) => i.id));
  const linkOr = [
    ...(ginItemIds.length ? [{ ginItemId: { in: ginItemIds } }] : []),
    ...(ginIds.length ? [{ ginId: { in: ginIds } }] : []),
    ...(mrnItemIds.length ? [{ mrnItemId: { in: mrnItemIds } }] : []),
  ];
  const billOr = [
    ...([...mGins, ...mMrns].some((r) => r.admissionNumber == null) ? [{ customerType: 'panel_opd', customerName: slip }] : []),
    ...leaving.map((no) => ({ customerType: 'admission', customerName: no })),
  ];
  const lines = linkOr.length && billOr.length
    ? await prisma.inventorySalesInvoice.findMany({ where: { AND: [{ OR: linkOr }, { OR: billOr }] }, select: { id: true, totalAmount: true } })
    : [];

  const data = target
    ? { admissionNumber: target, opdSlipNo: null, movedFromSlipNo: slip }
    : { admissionNumber: null, opdSlipNo: slip, movedFromSlipNo: null };
  await prisma.$transaction(async (tx) => {
    if (mGds.length) await tx.inventoryGDHeader.updateMany({ where: { id: { in: mGds.map((r) => r.id) } }, data });
    if (mGins.length) await tx.inventoryGIN.updateMany({ where: { id: { in: ginIds } }, data });
    if (mMrns.length) await tx.inventoryMRN.updateMany({ where: { id: { in: mMrns.map((r) => r.id) } }, data });
    await moveBillLinesTo(tx, lines.map((l) => l.id), target
      ? { customerType: 'admission', customerName: target }
      : { customerType: 'panel_opd', customerName: slip });
  }, { timeout: 30000 });

  result.moved = { gd: mGds.length, gin: mGins.length, mrn: mMrns.length };
  result.amount = round2(lines.reduce((t, l) => t + Number(l.totalAmount || 0), 0));
  // Medicine lines on the slip not tied to any GIN / return (made by hand
  // before the link existed) stay on the slip — said, so staff see it.
  if (target) {
    const stray = await prisma.inventorySalesInvoice.count({ where: { customerType: 'panel_opd', customerName: slip } });
    if (stray) result.note = `${stray} Hospital Store bill line(s) on Slip # ${slip} are not linked to a GIN — they stay on the slip`;
  }
  const touched = adms.filter((a) => a.admissionNo === target || leaving.includes(a.admissionNo));
  if (touched.length) {
    const opened = await prisma.clinicDischargeBillItem.groupBy({ by: ['admissionId'], where: { admissionId: { in: touched.map((a) => a.id) } } });
    const openedIds = new Set(opened.map((o) => o.admissionId));
    result.drOpened = touched.filter((a) => openedIds.has(a.id)).map((a) => a.admissionNo);
  }
  return result;
}

// Before an MRN reads / writes a patient's GINs: slips whose link moved
// their medicine are brought up to date, and a Slip # whose medicine now
// sits on an admission points there.
async function followSlipLinksInventory({ admissionNumber, opdSlipNo }) {
  const adm = String(admissionNumber || '').trim();
  const slip = String(opdSlipNo || '').trim();
  if (slip) {
    const v = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: slip }, select: { status: true, admitNo: true, adjustPayment: true } });
    const linked = linkedAdmissionOfVisit(v);
    if (!linked) return;
    const r = await syncSlipInventory(slip);
    if (r.skipped) throw Object.assign(new Error(r.skipped), { status: 400 });
    throw Object.assign(new Error(`Slip # ${slip} is on Admission # ${linked}'s bill — its medicine is there now; enter Admission # ${linked}`), { status: 400 });
  }
  if (adm) {
    const slips = (await prisma.clinicOpdVisit.findMany({
      where: { admitNo: adm, adjustPayment: true, status: 'active', paymentType: { equals: 'panel', mode: 'insensitive' } },
      select: { serialNo: true },
    })).map((x) => x.serialNo);
    if (!slips.length) return;
    const behind = await prisma.inventoryGIN.findMany({ where: { opdSlipNo: { in: slips } }, select: { opdSlipNo: true }, distinct: ['opdSlipNo'] });
    for (const b of behind) await syncSlipInventory(b.opdSlipNo);
  }
}

// The admission as the screen shows it, so the right patient is plain to see.
async function ginTransferAdmissionCard(db, admissionNo) {
  const no = String(admissionNo || '').trim();
  if (!no) return null;
  const a = await db.clinicAdmission.findUnique({
    where: { admissionNo: no },
    select: { admissionNo: true, mrNo: true, patientTitle: true, patientName: true, patientCategory: true, status: true, bedId: true, createdAt: true },
  });
  if (!a) return null;
  const bed = a.bedId
    ? await db.clinicBed.findUnique({ where: { id: a.bedId }, select: { name: true, roomCategory: { select: { name: true } } } })
    : null;
  return {
    admissionNo: a.admissionNo, mrNo: a.mrNo, patientName: admissionPatientLabel(a), patientCategory: a.patientCategory,
    status: a.status, admitDate: a.createdAt, bed: bed?.name || null, ward: bed?.roomCategory?.name || null,
  };
}

// The bill lines of these GINs on `fromNo`: their sale lines and the minus
// lines of returns made against them.
async function ginTransferBillLines(db, gins, fromNo) {
  const ginIds = gins.map((g) => g.id);
  const ginItemIds = gins.flatMap((g) => (g.ginItems || []).map((x) => x.id));
  const sale = await db.inventorySalesInvoice.findMany({
    where: { customerType: 'admission', customerName: fromNo, mrnItemId: null, OR: [{ ginItemId: { in: ginItemIds } }, { ginId: { in: ginIds } }] },
    select: { id: true, headerId: true, totalAmount: true, ginItemId: true, ginId: true },
  });
  const mrnItems = await db.inventoryMRNItem.findMany({
    where: { OR: [{ ginItemId: { in: ginItemIds } }, { ginId: { in: ginIds } }] },
    select: { id: true, mrnId: true, ginItemId: true, ginId: true, returnedQty: true },
  });
  const ret = mrnItems.length
    ? await db.inventorySalesInvoice.findMany({
      where: { customerType: 'admission', customerName: fromNo, mrnItemId: { in: mrnItems.map((m) => m.id) } },
      select: { id: true, headerId: true, totalAmount: true },
    })
    : [];
  return { sale, ret, mrnItems };
}

// One GIN as the screen lists it: its medicines, returns and bill amount.
function describeGinForTransfer(gin, { sale, mrnItems }) {
  const itemToGin = new Map((gin.ginItems || []).map((x) => [x.id, gin.id]));
  const ofThis = (l) => l.ginId === gin.id || itemToGin.has(l.ginItemId);
  const returnedBy = new Map();
  mrnItems.filter(ofThis).forEach((m) => {
    const k = m.ginItemId || `gin-${gin.id}`;
    returnedBy.set(k, (returnedBy.get(k) || 0) + Number(m.returnedQty || 0));
  });
  const lines = (gin.ginItems || []).length
    ? gin.ginItems.map((gi) => ({ itemName: gi.item?.name || '', qty: Number(gi.issuedQuantity), returned: returnedBy.get(gi.id) || 0, rate: Number(gi.unitRate || 0) }))
    : (gin.itemId ? [{ itemName: gin.item?.name || '', qty: Number(gin.issuedQuantity || 0), returned: returnedBy.get(`gin-${gin.id}`) || 0, rate: Number(gin.unitRate || 0) }] : []);
  lines.forEach((l) => { l.amount = round2((l.qty - l.returned) * l.rate); });
  const billed = sale.filter(ofThis);
  const flagged = gin.isBilled || (gin.ginItems || []).some((x) => x.isBilled);
  return {
    id: gin.id, code: gin.code, issueDate: gin.issueDate, department: gin.department?.name || null,
    gdHeaderId: gin.gdHeaderId, gdCode: gin.gdHeader?.code || null,
    admissionNumber: gin.admissionNumber, patientName: gin.patientName,
    lines, total: round2(lines.reduce((sum, l) => sum + l.amount, 0)),
    // linked: its own bill lines move with it · none: never billed · legacy: billed the old way
    billState: billed.length ? 'linked' : (flagged ? 'legacy' : 'none'),
  };
}

const LEGACY_BILL_MSG = (code) => `GIN # ${code} was billed the old way (Sales Invoice) — its bill line is not linked to this GIN, so it cannot be transferred automatically`;

async function getGinForTransfer(code) {
  const c = String(code || '').trim();
  if (!c) throw Object.assign(new Error('Enter the GIN #'), { status: 400 });
  const gin = await prisma.inventoryGIN.findFirst({ where: { code: { equals: c, mode: 'insensitive' } }, include: GIN_TRANSFER_INCLUDE });
  if (!gin) throw Object.assign(new Error(`GIN # ${c} not found`), { status: 404 });
  if (!gin.admissionNumber) {
    throw Object.assign(new Error(gin.opdSlipNo
      ? `GIN # ${gin.code} is on Panel Slip # ${gin.opdSlipNo} — only Admission # GINs can be transferred for now`
      : `GIN # ${gin.code} is not on any Admission #`), { status: 400 });
  }
  const siblings = gin.gdHeaderId
    ? await prisma.inventoryGIN.findMany({
      where: { gdHeaderId: gin.gdHeaderId, admissionNumber: gin.admissionNumber, id: { not: gin.id } },
      include: GIN_TRANSFER_INCLUDE, orderBy: { id: 'asc' },
    })
    : [];
  const bill = await ginTransferBillLines(prisma, [gin, ...siblings], gin.admissionNumber);
  const admission = await ginTransferAdmissionCard(prisma, gin.admissionNumber);
  let blocked = null;
  if (admission && ['closed', 'wipeout'].includes(admission.status)) {
    blocked = `The file of Admission # ${gin.admissionNumber} is ${admission.status === 'closed' ? 'closed' : 'wipe-out'} — its bill is final; the GIN cannot be transferred`;
  }
  const main = describeGinForTransfer(gin, bill);
  if (!blocked && main.billState === 'legacy') blocked = LEGACY_BILL_MSG(gin.code);
  return {
    gin: main,
    siblings: siblings.map((g) => describeGinForTransfer(g, bill)),
    admission,
    blocked,
    warnings: admission?.status === 'discharge' ? [`Admission # ${gin.admissionNumber} is discharged — its bill may already be printed`] : [],
  };
}

// Bill lines move to `toNo`. A header holding only moved lines moves whole;
// one that also bills other medicine of the wrong patient keeps that, and the
// moved lines get a header of their own — both headers' totals worked out
// again.
async function moveGinBillLines(tx, lineIds, toNo) {
  if (!lineIds.length) return;
  const lines = await tx.inventorySalesInvoice.findMany({ where: { id: { in: lineIds } }, select: { id: true, headerId: true } });
  await tx.inventorySalesInvoice.updateMany({ where: { id: { in: lineIds } }, data: { customerName: toNo } });
  const byHeader = new Map();
  lines.forEach((l) => { if (l.headerId) byHeader.set(l.headerId, [...(byHeader.get(l.headerId) || []), l.id]); });
  for (const [headerId, ids] of byHeader) {
    const count = await tx.inventorySalesInvoice.count({ where: { headerId } });
    if (count === ids.length) {
      await tx.inventorySalesInvoiceHeader.update({ where: { id: headerId }, data: { customerName: toNo } });
      continue;
    }
    const old = await tx.inventorySalesInvoiceHeader.findUnique({ where: { id: headerId } });
    let n = 1;
    while (await tx.inventorySalesInvoiceHeader.findUnique({ where: { code: `${old.code}-T${n}` }, select: { id: true } })) n++;
    const header = await tx.inventorySalesInvoiceHeader.create({
      data: { code: `${old.code}-T${n}`, invoiceDate: old.invoiceDate, customerType: old.customerType, customerName: toNo, discountPercent: old.discountPercent },
    });
    await tx.inventorySalesInvoice.updateMany({ where: { id: { in: ids } }, data: { headerId: header.id } });
    await recomputeSalesInvoiceHeaderTotals(tx, header.id);
    await recomputeSalesInvoiceHeaderTotals(tx, headerId);
  }
}

async function transferGin({ ginId, toAdmissionNumber, reason, includeSiblings = false, createdByName, createdByUserId } = {}) {
  const why = String(reason || '').trim();
  if (!why) throw Object.assign(new Error('Write the reason for the transfer'), { status: 400 });
  const gin = await prisma.inventoryGIN.findUnique({ where: { id: Number(ginId) || 0 }, include: GIN_TRANSFER_INCLUDE });
  if (!gin) throw Object.assign(new Error('GIN not found'), { status: 404 });
  const fromNo = gin.admissionNumber;
  if (!fromNo) throw Object.assign(new Error(`GIN # ${gin.code} is not on any Admission #`), { status: 400 });
  const toNo = String(toAdmissionNumber || '').trim();
  if (!toNo) throw Object.assign(new Error('Choose a valid Admission #'), { status: 400 });
  if (toNo === fromNo) throw Object.assign(new Error(`GIN # ${gin.code} is already on Admission # ${toNo}`), { status: 400 });

  const fromAdm = await ginTransferAdmissionCard(prisma, fromNo);
  if (fromAdm && ['closed', 'wipeout'].includes(fromAdm.status)) {
    throw Object.assign(new Error(`The file of Admission # ${fromNo} is ${fromAdm.status === 'closed' ? 'closed' : 'wipe-out'} — its bill is final; the GIN cannot be transferred`), { status: 400 });
  }
  await assertAdmissionOpenForIssue(toNo); // must exist, not closed / wiped out
  const toAdm = await ginTransferAdmissionCard(prisma, toNo);

  const gins = [gin];
  if (includeSiblings && gin.gdHeaderId) {
    gins.push(...await prisma.inventoryGIN.findMany({
      where: { gdHeaderId: gin.gdHeaderId, admissionNumber: fromNo, id: { not: gin.id } },
      include: GIN_TRANSFER_INCLUDE, orderBy: { id: 'asc' },
    }));
  }
  const bill = await ginTransferBillLines(prisma, gins, fromNo);
  for (const g of gins) {
    if (describeGinForTransfer(g, bill).billState === 'legacy') throw Object.assign(new Error(LEGACY_BILL_MSG(g.code)), { status: 400 });
  }
  const warnings = [fromAdm, toAdm]
    .filter((a) => a?.status === 'discharge')
    .map((a) => `Admission # ${a.admissionNo} was already discharged`);
  const amount = round2([...bill.sale, ...bill.ret].reduce((sum, l) => sum + Number(l.totalAmount || 0), 0));
  const toName = toAdm?.patientName || null;
  const ids = gins.map((g) => g.id);

  const log = await prisma.$transaction(async (tx) => {
    // Moved by hand now — no longer follows its Panel Slip's link (113).
    await tx.inventoryGIN.updateMany({ where: { id: { in: ids } }, data: { admissionNumber: toNo, patientName: toName, opdSlipNo: null, movedFromSlipNo: null } });
    // The GD moves too once none of its GINs is left on the wrong patient —
    // what it still has to issue then bills the right one.
    if (gin.gdHeaderId) {
      const left = await tx.inventoryGIN.count({ where: { gdHeaderId: gin.gdHeaderId, admissionNumber: fromNo } });
      if (left === 0) {
        await tx.inventoryGDHeader.update({ where: { id: gin.gdHeaderId }, data: { admissionNumber: toNo, patientName: toName, opdSlipNo: null, movedFromSlipNo: null } });
      }
    }
    await moveGinBillLines(tx, [...bill.sale, ...bill.ret].map((l) => l.id), toNo);
    // A return follows once every GIN it was made against is on the right
    // patient (one return can cover lines of several GINs).
    for (const mrnId of [...new Set(bill.mrnItems.map((m) => m.mrnId))]) {
      const items = await tx.inventoryMRNItem.findMany({ where: { mrnId }, select: { ginItemId: true, ginId: true } });
      const lineGins = await tx.inventoryGINItem.findMany({ where: { id: { in: items.map((x) => x.ginItemId).filter(Boolean) } }, select: { ginId: true } });
      const ginIdsOfMrn = [...new Set([...items.map((x) => x.ginId), ...lineGins.map((x) => x.ginId)].filter(Boolean))];
      const stillWrong = await tx.inventoryGIN.count({ where: { id: { in: ginIdsOfMrn }, NOT: { admissionNumber: toNo } } });
      if (ginIdsOfMrn.length && stillWrong === 0) {
        await tx.inventoryMRN.update({ where: { id: mrnId }, data: { admissionNumber: toNo, patientName: toName, movedFromSlipNo: null } });
      }
    }
    return tx.inventoryGINTransfer.create({
      data: {
        ginId: gin.id, ginCode: gin.code, ginsJson: gins.map((g) => ({ id: g.id, code: g.code })), gdHeaderId: gin.gdHeaderId || null,
        fromAdmissionNumber: fromNo, fromPatientName: fromAdm?.patientName || gin.patientName || null,
        toAdmissionNumber: toNo, toPatientName: toName,
        amount, reason: why, warningsJson: warnings.length ? warnings : undefined,
        createdByUserId: createdByUserId ? String(createdByUserId) : null,
        createdByName: createdByName ? String(createdByName).trim() || null : null,
      },
    });
  });
  return { ...log, gins: gins.map((g) => g.code), warnings };
}

// GINs on an admission, for the transfer screen's picker — by GIN #,
// Admission # or patient name, newest first.
async function searchGinsForTransfer(q) {
  const t = String(q || '').trim();
  const where = { AND: [{ admissionNumber: { not: null } }, { NOT: { admissionNumber: '' } }] };
  if (t) {
    where.AND.push({ OR: [
      { code: { contains: t, mode: 'insensitive' } },
      { admissionNumber: { contains: t } },
      { patientName: { contains: t, mode: 'insensitive' } },
    ] });
  }
  const rows = await prisma.inventoryGIN.findMany({
    where, orderBy: { id: 'desc' }, take: 50,
    select: { id: true, code: true, issueDate: true, admissionNumber: true, patientName: true, department: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, code: r.code, issueDate: r.issueDate, admissionNumber: r.admissionNumber, patientName: r.patientName, department: r.department?.name || null }));
}

async function listGinTransfers() {
  return prisma.inventoryGINTransfer.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
}

// Minus "Return" lines on the patient's bill for an admission MRN — a Sales
// Invoice of its own (customerType 'admission', same customerName), so the
// Provisional Bill's Pharmacy (Hospital Store) total drops by the return.
async function createAdmissionReturnBillLines(tx, { invoiceCode, admissionNumber, returnDate, createdByName, lines, customerType = 'admission' }) {
  if (!lines.length) return;
  const total = Number(lines.reduce((s, l) => s + l.qty * l.rate, 0).toFixed(2));
  const header = await tx.inventorySalesInvoiceHeader.create({
    data: {
      code: invoiceCode,
      invoiceDate: returnDate,
      customerType,
      customerName: admissionNumber,
      subTotal: -total,
      discountPercent: 0,
      discountAmount: 0,
      totalAmount: -total,
    },
  });
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    await tx.inventorySalesInvoice.create({
      data: {
        code: `${invoiceCode}-${padTwo(i + 1)}`,
        headerId: header.id,
        itemId: l.itemId,
        invoiceDate: returnDate,
        customerType,
        customerName: admissionNumber,
        quantity: -l.qty,
        purchasePrice: Number(l.purchasePrice || 0),
        retailPrice: l.rate,
        markupPercent: 0,
        saleRate: l.rate,
        totalAmount: -Number((l.qty * l.rate).toFixed(2)),
        createdByName: createdByName || null,
        mrnItemId: l.mrnItemId,
      },
    });
  }
}

// Stock back in for one returned line (movement IN + currentStock).
async function restockReturnedItem(tx, { itemId, qty, rate, mrnCode, notes }) {
  const currentItem = await tx.inventoryItem.findUnique({ where: { id: itemId } });
  const previousStock = Number(currentItem?.currentStock || 0);
  const newStock = previousStock + qty;
  await tx.inventoryStockMovement.create({
    data: {
      itemId,
      movementType: 'IN',
      quantity: qty,
      ...(rate != null ? { unitRate: rate } : {}),
      previousStock,
      newStock,
      referenceType: 'MRN',
      referenceId: mrnCode,
      note: notes ? String(notes).trim() : null,
    },
  });
  const updatedItem = await tx.inventoryItem.update({ where: { id: itemId }, data: { currentStock: newStock } });
  await syncReorderAlert(tx, updatedItem);
  return currentItem;
}

const MRN_INCLUDE = {
  gin: { select: { id: true, code: true, issueDate: true } },
  department: { select: { id: true, name: true } },
  mrnItems: { include: { item: { select: { id: true, code: true, name: true, unit: true } } } },
};

// MRN page "Admission #" mode — every GIN line issued to this admission,
// GIN-wise and date-wise, with how much is still returnable and the billed
// rate a return would be credited at.
async function getAdmissionReturnables(admissionNumber) {
  const admNo = String(admissionNumber || '').trim();
  if (!admNo) throw Object.assign(new Error('Enter the Admission #'), { status: 400 });
  await followSlipLinksInventory({ admissionNumber: admNo });
  const admission = await prisma.clinicAdmission.findUnique({
    where: { admissionNo: admNo },
    select: { admissionNo: true, patientTitle: true, patientName: true, status: true },
  });
  if (!admission) throw Object.assign(new Error(`Admission # ${admNo} is not in the system`), { status: 404 });
  return buildReturnables({ kind: 'admission', no: admNo, customerType: 'admission', field: 'admissionNumber' }, {
    admissionNo: admission.admissionNo,
    patientName: admissionPatientName(admission),
    status: admission.status,
  });
}

// MRN page "Panel Slip" mode — same as the Admission # mode, for the GINs
// issued against a panel OPD slip (migration 050).
async function getSlipReturnables(slipNo) {
  const no = String(slipNo || '').trim();
  if (!no) throw Object.assign(new Error('Enter the Slip #'), { status: 400 });
  await followSlipLinksInventory({ opdSlipNo: no });
  const visit = await prisma.clinicOpdVisit.findUnique({ where: { serialNo: no }, select: { serialNo: true, patientName: true, status: true, paymentType: true } });
  if (!visit) throw Object.assign(new Error(`Slip # ${no} is not in the system`), { status: 404 });
  return buildReturnables({ kind: 'slip', no, customerType: 'panel_opd', field: 'opdSlipNo' }, {
    admissionNo: visit.serialNo,
    opdSlipNo: visit.serialNo,
    patientName: visit.patientName,
    status: visit.status,
  });
}

async function buildReturnables(ref, patient) {
  const gins = await prisma.inventoryGIN.findMany({
    where: { [ref.field]: ref.no },
    include: {
      department: { select: { name: true } },
      gdHeader: { select: { department: { select: { name: true } } } },
      ginItems: { include: { item: { select: { id: true, code: true, name: true, unit: true } } } },
    },
    orderBy: [{ issueDate: 'asc' }, { id: 'asc' }],
  });
  const allGinItems = gins.flatMap((g) => g.ginItems);
  const [rates, returned] = await Promise.all([
    resolveAdmissionBilledRates(prisma, ref.no, allGinItems, ref.customerType),
    returnedQtyByGinItem(prisma, allGinItems.map((gi) => gi.id)),
  ]);

  return {
    admission: patient,
    gins: gins
      .map((g) => ({
        id: g.id,
        code: g.code,
        issueDate: g.issueDate,
        department: g.department?.name || g.gdHeader?.department?.name || '-',
        lines: g.ginItems
          .filter((gi) => Number(gi.issuedQuantity) > 0)
          .map((gi) => {
            const issued = Number(gi.issuedQuantity);
            const back = returned.get(gi.id) || 0;
            return {
              ginItemId: gi.id,
              itemId: gi.itemId,
              itemCode: gi.item?.code || '-',
              itemName: gi.item?.name || '-',
              unit: gi.item?.unit || '',
              issued,
              returned: back,
              returnable: Math.max(0, Number((issued - back).toFixed(4))),
              rate: rates.get(gi.id) ?? 0,
            };
          }),
      }))
      .filter((g) => g.lines.length),
  };
}

async function createMRN(payload = {}) {
  if (payload.admissionNumber || payload.opdSlipNo) return createAdmissionMRN(payload);
  return createGinMRN(payload);
}

// By Admission #: lines from any of the admission's GINs, each capped at
// what's still returnable on its own GIN line, credited at the billed rate,
// back into stock, and a minus "Return" invoice on the patient's bill.
// Panel Slip mode (opdSlipNo) works the same way against the slip's GINs.
async function createAdmissionMRN({ admissionNumber, opdSlipNo, returnDate, receivedBy, notes, createdByName, items = [] }) {
  await followSlipLinksInventory(String(opdSlipNo || '').trim() ? { opdSlipNo } : { admissionNumber });
  const ref = patientRefOf({ admissionNumber, opdSlipNo });
  const admNo = ref.no;
  const admission = await assertPatientRefOpen(ref, 'return');
  const wanted = (Array.isArray(items) ? items : [])
    .map((e) => ({ ginItemId: Number(e.ginItemId), qty: parsePositiveNumber(e.returnedQty) }))
    .filter((e) => e.ginItemId > 0 && e.qty > 0);
  if (!wanted.length) throw Object.assign(new Error('Enter a return qty for at least one item'), { status: 400 });

  const ginItems = await prisma.inventoryGINItem.findMany({
    where: { id: { in: wanted.map((w) => w.ginItemId) } },
    include: { gin: { select: { id: true, admissionNumber: true, opdSlipNo: true } }, item: { select: { name: true, purchasePrice: true } } },
  });
  const byId = new Map(ginItems.map((gi) => [gi.id, gi]));
  const [rates, returned] = await Promise.all([
    resolveAdmissionBilledRates(prisma, admNo, ginItems, ref.customerType),
    returnedQtyByGinItem(prisma, ginItems.map((gi) => gi.id)),
  ]);
  for (const w of wanted) {
    const gi = byId.get(w.ginItemId);
    if (!gi || gi.gin?.[ref.field] !== admNo) {
      throw Object.assign(new Error(`This item is not on this ${ref.kind === 'slip' ? 'slip' : 'admission'}'s GIN`), { status: 400 });
    }
    const max = Number(gi.issuedQuantity) - (returned.get(gi.id) || 0);
    if (w.qty > max + 0.0001) {
      throw Object.assign(new Error(`"${gi.item?.name || gi.itemId}": ${w.qty} cannot be returned, only ${Math.max(0, max).toFixed(2)} is returnable`), { status: 400 });
    }
  }

  const mrnCode = await generateDocCode('inventoryMRN', 'mrn');
  const invoiceCode = await generateDocCode('inventorySalesInvoiceHeader', 'sinv');
  const when = returnDate ? new Date(returnDate) : new Date();
  const by = createdByName ? String(createdByName).trim() || null : null;

  return prisma.$transaction(async (tx) => {
    const mrn = await tx.inventoryMRN.create({
      data: {
        code: mrnCode,
        [ref.field]: admNo,
        patientName: (ref.kind === 'slip' ? admission?.patientName : admissionPatientName(admission)) || null,
        createdByName: by,
        returnDate: when,
        receivedBy: receivedBy ? String(receivedBy).trim() : null,
        notes: notes ? String(notes).trim() : null,
      },
    });
    const billLines = [];
    for (const w of wanted) {
      const gi = byId.get(w.ginItemId);
      const rate = rates.get(gi.id) ?? 0;
      const mrnItem = await tx.inventoryMRNItem.create({
        data: {
          mrnId: mrn.id, itemId: gi.itemId, ginItemId: gi.id, ginId: gi.ginId,
          returnedQty: w.qty, rate, amount: Number((w.qty * rate).toFixed(2)),
        },
      });
      await restockReturnedItem(tx, { itemId: gi.itemId, qty: w.qty, rate, mrnCode, notes });
      billLines.push({ itemId: gi.itemId, qty: w.qty, rate, mrnItemId: mrnItem.id, purchasePrice: gi.item?.purchasePrice });
    }
    await createAdmissionReturnBillLines(tx, { invoiceCode, admissionNumber: admNo, returnDate: when, createdByName: by, lines: billLines, customerType: ref.customerType });
    return tx.inventoryMRN.findUnique({ where: { id: mrn.id }, include: MRN_INCLUDE });
  });
}

// By GIN (department return, the original MRN). When that GIN belongs to an
// admission, the return is also credited on the patient's bill at the billed
// rate, same as the Admission # mode.
async function createGinMRN({ ginId, returnDate, receivedBy, notes, createdByName, items = [] }) {
  if (!ginId) throw new Error('GIN is required');
  if (!Array.isArray(items) || items.length === 0) throw new Error('At least one item is required');

  const gin = await prisma.inventoryGIN.findUnique({
    where: { id: Number(ginId) },
    include: {
      ginItems: { include: { item: { select: { id: true, name: true, currentStock: true, purchasePrice: true } } } },
      department: true,
    },
  });
  if (!gin) throw new Error('GIN not found');
  // Its slip went onto (or off) an admission's bill since — the GIN moves
  // first, so the return is credited where the GIN is billed now.
  if (await slipMedicineBehind(gin)) {
    const r = await syncSlipInventory(gin.opdSlipNo || gin.movedFromSlipNo);
    if (r.skipped) throw Object.assign(new Error(r.skipped), { status: 400 });
    Object.assign(gin, await prisma.inventoryGIN.findUnique({ where: { id: gin.id }, select: { admissionNumber: true, opdSlipNo: true, movedFromSlipNo: true } }));
  }
  // Admission or panel OPD slip GIN — the return is credited on that bill
  const billRef = patientRefOf(gin);
  const admNo = billRef?.no || '';
  if (billRef) await assertPatientRefOpen(billRef, 'return');

  // Total issued per item in this GIN
  const issuedMap = {};   // itemId → issued qty
  const ginItemMap = {};  // itemId → GIN line (for FK link + billed rate)
  for (const gi of gin.ginItems) {
    issuedMap[gi.itemId] = (issuedMap[gi.itemId] || 0) + Number(gi.issuedQuantity || 0);
    ginItemMap[gi.itemId] = gi;
  }

  // Already returned from this GIN — by GIN MRNs and by Admission # MRNs.
  const prevItems = await prisma.inventoryMRNItem.findMany({
    where: { OR: [{ mrn: { ginId: gin.id } }, { ginId: gin.id }] },
    select: { itemId: true, returnedQty: true },
  });
  const alreadyReturned = {};
  for (const mi of prevItems) {
    alreadyReturned[mi.itemId] = (alreadyReturned[mi.itemId] || 0) + Number(mi.returnedQty || 0);
  }

  const rates = billRef ? await resolveAdmissionBilledRates(prisma, admNo, gin.ginItems, billRef.customerType) : new Map();
  const mrnCode = await generateDocCode('inventoryMRN', 'mrn');
  const invoiceCode = admNo ? await generateDocCode('inventorySalesInvoiceHeader', 'sinv') : null;
  const when = returnDate ? new Date(returnDate) : new Date();
  const by = createdByName ? String(createdByName).trim() || null : null;

  return prisma.$transaction(async (tx) => {
    const mrn = await tx.inventoryMRN.create({
      data: {
        code: mrnCode,
        ginId: gin.id,
        departmentId: gin.departmentId,
        admissionNumber: billRef?.kind === 'admission' ? admNo : null,
        opdSlipNo: billRef?.kind === 'slip' ? admNo : null,
        patientName: gin.patientName || null,
        createdByName: by,
        returnDate: when,
        receivedBy: receivedBy ? String(receivedBy).trim() : null,
        notes: notes ? String(notes).trim() : null,
      },
    });

    const billLines = [];
    for (const entry of items) {
      const itemId = Number(entry.itemId);
      const qty = parsePositiveNumber(entry.returnedQty);
      if (!qty || qty <= 0) continue;

      const maxReturnable = (issuedMap[itemId] || 0) - (alreadyReturned[itemId] || 0);
      if (qty > maxReturnable + 0.0001) {
        const itemName = ginItemMap[itemId]?.item?.name || String(itemId);
        throw new Error(`"${itemName}": ${qty} cannot be returned, only ${maxReturnable.toFixed(2)} is returnable`);
      }

      const gi = ginItemMap[itemId];
      const rate = gi && admNo ? (rates.get(gi.id) ?? 0) : null;
      const mrnItem = await tx.inventoryMRNItem.create({
        data: {
          mrnId: mrn.id,
          itemId,
          ginItemId: gi?.id || null,
          ginId: gin.id,
          returnedQty: qty,
          ...(rate != null ? { rate, amount: Number((qty * rate).toFixed(2)) } : {}),
        },
      });
      await restockReturnedItem(tx, { itemId, qty, rate, mrnCode, notes });
      if (admNo) billLines.push({ itemId, qty, rate, mrnItemId: mrnItem.id, purchasePrice: gi?.item?.purchasePrice });
    }

    if (admNo) {
      await createAdmissionReturnBillLines(tx, { invoiceCode, admissionNumber: admNo, returnDate: when, createdByName: by, lines: billLines, customerType: billRef.customerType });
    }
    return tx.inventoryMRN.findUnique({ where: { id: mrn.id }, include: MRN_INCLUDE });
  });
}

// ── Bulk Items Import (Excel) ─────────────────────────────────────────────────

const BULK_VALID_UNITS = ['kg', 'liters', 'pieces', 'boxes', 'ml', 'dozen', 'feet', 'inches', 'millimeters', 'centimeter'];
const BULK_VALID_CONDITIONS = ['working', 'under repair', 'condemned', 'in store'];
const BULK_VALID_ITEM_TYPES = ['fixed asset', 'current asset'];

async function previewBulkItems(rows) {
  const [allCategories, allSubcategories, allItems] = await Promise.all([
    prisma.inventoryCategory.findMany({ select: { id: true, name: true } }),
    prisma.inventorySubcategory.findMany({ select: { id: true, name: true, categoryId: true } }),
    prisma.inventoryItem.findMany({ select: { id: true, name: true, model: true, itemType: true } }),
  ]);

  const catMap = new Map(allCategories.map((c) => [c.name.trim().toLowerCase(), c]));
  const subMap = new Map(allSubcategories.map((s) => [`${s.categoryId}::${s.name.trim().toLowerCase()}`, s]));

  const existingKeys = new Set(
    allItems.map((i) => {
      const n = String(i.name || '').trim().toLowerCase();
      const m = String(i.model || '').trim().toLowerCase();
      return i.itemType === 'fixed asset' ? `${n}::${m}` : n;
    })
  );

  const toCreate = [];
  const alreadyExists = [];
  const invalidRows = [];
  const newCategoriesSet = new Set();
  const newSubcategoriesSet = new Set();
  const seenInBatch = new Set();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;
    const name = String(row.name || '').trim();
    if (!name) { invalidRows.push({ row: rowNum, reason: 'Item name is empty' }); continue; }

    const catName = String(row.categoryName || '').trim();
    if (!catName) { invalidRows.push({ row: rowNum, reason: `"${name}" — category missing` }); continue; }

    const rawType = String(row.assetType || 'fixed asset').trim().toLowerCase();
    const itemType = BULK_VALID_ITEM_TYPES.includes(rawType) ? rawType : 'fixed asset';
    const model = String(row.model || '').trim();

    const dupKey = itemType === 'fixed asset' ? `${name.toLowerCase()}::${model.toLowerCase()}` : name.toLowerCase();
    if (existingKeys.has(dupKey) || seenInBatch.has(dupKey)) {
      alreadyExists.push(name);
      continue;
    }

    const cat = catMap.get(catName.toLowerCase());
    if (!cat) newCategoriesSet.add(catName);

    const subName = String(row.subcategoryName || '').trim();
    if (subName) {
      const subKey = cat ? `${cat.id}::${subName.toLowerCase()}` : null;
      if (!subKey || !subMap.has(subKey)) newSubcategoriesSet.add(`${catName} → ${subName}`);
    }

    toCreate.push({
      rowNum,
      name,
      category: catName,
      subcategory: subName || '-',
      itemType,
      model: model || '-',
    });
    seenInBatch.add(dupKey);
  }

  return {
    totalInFile: rows.length,
    toCreate: toCreate.length,
    toCreateSample: toCreate.slice(0, 100),
    alreadyExists: alreadyExists.length,
    invalidRows,
    newCategories: [...newCategoriesSet],
    newSubcategories: [...newSubcategoriesSet],
  };
}

async function bulkImportItems(rows) {
  // Load all master data once
  const [allCategories, allSubcategories, allSuppliers, allItems] = await Promise.all([
    prisma.inventoryCategory.findMany({ select: { id: true, name: true, code: true } }),
    prisma.inventorySubcategory.findMany({ select: { id: true, name: true, categoryId: true, code: true } }),
    prisma.inventorySupplier.findMany({ select: { id: true, name: true } }),
    prisma.inventoryItem.findMany({ select: { id: true, name: true, model: true, itemType: true } }),
  ]);

  const catMap = new Map(allCategories.map((c) => [c.name.trim().toLowerCase(), c]));
  const subMap = new Map(allSubcategories.map((s) => [`${s.categoryId}::${s.name.trim().toLowerCase()}`, s]));
  const supMap = new Map(allSuppliers.map((s) => [s.name.trim().toLowerCase(), s]));

  const existingKeys = new Set(
    allItems.map((i) => {
      const n = String(i.name || '').trim().toLowerCase();
      const m = String(i.model || '').trim().toLowerCase();
      return i.itemType === 'fixed asset' ? `${n}::${m}` : n;
    })
  );

  let created = 0;
  let skipped = 0;
  const errors = [];
  const seenInBatch = new Set();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;

    try {
      const name = String(row.name || '').trim();
      if (!name) { errors.push({ row: rowNum, reason: 'Item name is empty' }); continue; }

      const catName = String(row.categoryName || '').trim();
      if (!catName) { errors.push({ row: rowNum, reason: `"${name}" — category missing` }); continue; }

      const rawType = String(row.assetType || 'fixed asset').trim().toLowerCase();
      const itemType = BULK_VALID_ITEM_TYPES.includes(rawType) ? rawType : 'fixed asset';
      const model = parseOptionalString(row.model);

      const dupKey = itemType === 'fixed asset' ? `${name.toLowerCase()}::${(model || '').toLowerCase()}` : name.toLowerCase();
      if (existingKeys.has(dupKey) || seenInBatch.has(dupKey)) { skipped++; continue; }

      // Find or create category
      let cat = catMap.get(catName.toLowerCase());
      if (!cat) {
        const codeSeq = String(catMap.size + 1).padStart(2, '0');
        cat = await prisma.inventoryCategory.create({
          data: { code: `C${codeSeq}`, name: catName, status: 'active' },
          select: { id: true, name: true, code: true },
        });
        catMap.set(catName.toLowerCase(), cat);
      }

      // Find or create subcategory
      const subName = String(row.subcategoryName || '').trim();
      const subKey = `${cat.id}::${subName.toLowerCase()}`;
      let sub = subName ? subMap.get(subKey) : null;
      if (!sub && subName) {
        const subSeq = String(subMap.size + 1).padStart(2, '0');
        sub = await prisma.inventorySubcategory.create({
          data: { code: `${cat.code || 'S'}${subSeq}`, name: subName, categoryId: cat.id, status: 'active' },
          select: { id: true, name: true, categoryId: true, code: true },
        });
        subMap.set(subKey, sub);
      }
      if (!sub) { errors.push({ row: rowNum, reason: `"${name}" — subcategory missing` }); continue; }

      // Supplier (optional, no auto-create)
      const supName = String(row.supplierName || '').trim();
      const sup = supName ? supMap.get(supName.toLowerCase()) : null;

      const purchasePrice = Math.max(0, parseFloat(row.purchasePrice) || 0);
      const openingStock = Math.max(0, parseInt(row.openingStock) || 0);
      const reorderLevel = Math.max(0, parseInt(row.reorderLevel) || 0);
      const rawUnit = String(row.unit || '').trim().toLowerCase();
      const unit = BULK_VALID_UNITS.includes(rawUnit) ? rawUnit : 'pieces';
      const rawCond = String(row.condition || '').trim().toLowerCase();
      const assetCondition = BULK_VALID_CONDITIONS.includes(rawCond) ? rawCond : 'working';
      const rawStatus = String(row.status || 'active').trim().toLowerCase();
      const status = rawStatus === 'inactive' ? 'inactive' : 'active';
      const rawUsefulLife = parseInt(row.usefulLife) || null;
      const usefulLifeUnit = String(row.usefulLifeUnit || 'years').trim().toLowerCase();

      // Generate unique code
      let code;
      let codeRetry = 0;
      while (codeRetry < 5) {
        try {
          code = await generateInventoryItemCode({ categoryId: cat.id, subcategoryId: sub.id });
          break;
        } catch {
          codeRetry++;
          if (codeRetry >= 5) throw new Error('Could not generate unique code');
        }
      }

      const createdItem = await prisma.inventoryItem.create({
        data: {
          code,
          name,
          itemType,
          unit,
          purchasePrice,
          lastGrnRate: purchasePrice,
          hasExpiry: false,
          reorderLevel,
          currentStock: openingStock,
          status,
          brand: parseOptionalString(row.brand),
          model: parseOptionalString(row.model),
          serialNumber: parseOptionalString(row.serialNumber),
          assetLocation: parseOptionalString(row.assetLocation),
          purchaseDate: parseOptionalDate(row.purchaseDate),
          warrantyUntil: parseOptionalDate(row.warrantyUntil),
          usefulLifeYears: rawUsefulLife && rawUsefulLife > 0 ? rawUsefulLife : null,
          assetCondition,
          bookValue: null,
          comment: parseOptionalString(row.comment),
          categoryId: cat.id,
          subcategoryId: sub.id,
          supplierId: sup ? sup.id : null,
          storageId: null,
        },
      });

      // Optional: usefulLifeUnit raw update
      if (rawUsefulLife && rawUsefulLife > 0) {
        try {
          await ensureUsefulLifeUnitColumn();
          await prisma.$executeRaw`UPDATE "InventoryItem" SET "usefulLifeUnit" = ${usefulLifeUnit} WHERE "id" = ${createdItem.id}`;
        } catch { /* non-fatal */ }
      }

      // Opening stock movement
      if (openingStock > 0) {
        await prisma.inventoryStockMovement.create({
          data: {
            itemId: createdItem.id,
            movementType: 'OPENING',
            referenceType: 'OPENING',
            quantity: openingStock,
            unitRate: purchasePrice,
            previousStock: 0,
            newStock: openingStock,
            note: 'Opening stock from bulk import',
          },
        });

        if (itemType === 'fixed asset') {
          const count = Math.floor(openingStock);
          const instanceData = [];
          for (let j = 0; j < count; j++) {
            instanceData.push({ assetTag: `${createdItem.code}-${String(j + 1).padStart(2, '0')}`, itemId: createdItem.id, condition: 'working' });
          }
          if (instanceData.length > 0) await prisma.assetInstance.createMany({ data: instanceData });
        }

        await syncReorderAlert(prisma, createdItem);
      }

      existingKeys.add(dupKey);
      seenInBatch.add(dupKey);
      created++;
    } catch (err) {
      errors.push({ row: rowNum, reason: err.message });
    }
  }

  return { created, skipped, errors };
}

module.exports = {
  listCategories,
  createCategory,
  listSubcategories,
  createSubcategory,
  listSuppliers,
  createSupplier,
  listStorages,
  createStorage,
  listDepartments,
  createDepartment,
  listDemandCategoryTypes,
  createDemandCategoryType,
  listItems,
  createItem,
  updateItem,
  updateItemStatus,
  deleteItem,
  updateCategory,
  deleteCategory,
  updateSubcategory,
  deleteSubcategory,
  updateSupplier,
  deleteSupplier,
  updateStorage,
  deleteStorage,
  listLocations,
  createLocation,
  updateLocation,
  deleteLocation,
  previewLocationImport,
  confirmLocationImport,
  updateDepartment,
  deleteDepartment,
  listPurchaseOrders,
  createPurchaseOrder,
  listGRNs,
  createGRN,
  updateGRN,
  listGDs,
  createGD,
  createGDBatch,
  listGDHeaders,
  ignoreGDHeader,
  listGINs,
  createGIN,
  updateGIN,
  listSalesInvoices,
  createSalesInvoice,
  listSalesInvoiceHeaders,
  createSalesInvoiceWithItems,
  updateSalesInvoiceLineRate,
  listGDNs,
  createGDN,
  addStockMovement,
  listOpenReorderAlerts,
  listItemAddOptions,
  listItemLedgerReport,
  listDailySalesReport,
  listSupplierLedgerReport,
  listStockPositionReport,
  listShortExpiryReport,
  listExpiredItemsReport,
  listMaintenances,
  createMaintenance,
  receiveMaintenance,
  listAssetInstances,
  getItemLocationMap,
  updateAssetInstance,
  shiftAsset,
  listShiftLogs,
  listUnreadGdNotifications,
  markGdNotificationsRead,
  resyncAllItemCurrentStock,
  listMRNs,
  createMRN,
  getGinForTransfer,
  searchGinsForTransfer,
  getGinTransferAdmission: (no) => ginTransferAdmissionCard(prisma, no),
  transferGin,
  syncSlipInventory,
  listGinTransfers,
  getAdmissionReturnables,
  getSlipReturnables,
  previewBulkItems,
  bulkImportItems,
};

async function listMaintenances({ itemId, supplierId, categoryId, subcategoryId, dateFrom, dateTo, assetType, departmentId } = {}) {
  const where = {};

  if (itemId && Number(itemId) > 0) where.itemId = Number(itemId);
  if (supplierId && Number(supplierId) > 0) where.supplierId = Number(supplierId);

  if (dateFrom || dateTo) {
    where.date = {};
    if (dateFrom) where.date.gte = new Date(dateFrom);
    if (dateTo) where.date.lte = new Date(dateTo);
  }

  if (categoryId && Number(categoryId) > 0) {
    where.item = { ...where.item, categoryId: Number(categoryId) };
  }
  if (subcategoryId && Number(subcategoryId) > 0) {
    where.item = { ...where.item, subcategoryId: Number(subcategoryId) };
  }
  if (assetType) {
    where.item = { ...where.item, itemType: assetType };
  }
  if (departmentId && Number(departmentId) > 0) {
    where.assetInstances = {
      some: {
        ginItem: {
          gin: { gdHeader: { departmentId: Number(departmentId) } },
        },
      },
    };
  }

  return prisma.inventoryMaintenance.findMany({
    where,
    include: {
      item: { include: { category: true, subcategory: true } },
      supplier: true,
      employee: { select: { id: true, firstName: true, lastName: true, empCode: true } },
      assetInstances: {
        select: {
          id: true, assetTag: true, condition: true, location: true,
          ginItem: { include: { gin: { include: { gdHeader: { include: { department: true } } } } } },
        },
      },
    },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  });
}

async function generateMoNumber(date) {
  const d = date ? new Date(date) : new Date();
  const dateStr =
    d.getFullYear().toString() +
    String(d.getMonth() + 1).padStart(2, '0') +
    String(d.getDate()).padStart(2, '0');

  // Try plain date first, then append -02, -03 etc. if already taken
  const existing = await prisma.inventoryMaintenance.findMany({
    where: { moNumber: { startsWith: dateStr } },
    select: { moNumber: true },
  });

  if (existing.length === 0) return dateStr;
  return `${dateStr}-${String(existing.length + 1).padStart(2, '0')}`;
}

async function createMaintenance({ itemId, supplierId, employeeId, natureOfRepair, cost, date, assetInstanceIds, printedBy, generatedAt }) {
  const instanceIds = Array.isArray(assetInstanceIds) ? assetInstanceIds.map(Number).filter(Boolean) : [];
  const moNumber = await generateMoNumber(date);

  const record = await prisma.inventoryMaintenance.create({
    data: {
      moNumber,
      itemId: Number(itemId),
      supplierId: Number(supplierId),
      employeeId: employeeId ? Number(employeeId) : null,
      natureOfRepair: String(natureOfRepair).trim(),
      cost: cost != null && cost !== '' ? Number(cost) : null,
      date: new Date(date),
      status: 'in_repair',
      printedBy: printedBy ? String(printedBy).trim() : null,
      generatedAt: generatedAt ? new Date(generatedAt) : null,
    },
    include: {
      item: { include: { category: true, subcategory: true } },
      supplier: true,
      employee: { select: { id: true, firstName: true, lastName: true, empCode: true } },
      assetInstances: { select: { id: true, assetTag: true, condition: true, location: true } },
      gdns: true,
    },
  });

  if (instanceIds.length > 0) {
    await prisma.assetInstance.updateMany({
      where: { id: { in: instanceIds } },
      data: { condition: 'under repair', maintenanceId: record.id },
    });
    // `record.assetInstances` above was captured by the create()'s own
    // `include` — BEFORE this updateMany runs, so it's always empty at this
    // point despite the units being linked correctly in the DB a moment
    // later. Re-fetch them so the object this function returns (used
    // directly for the Bill 1 auto-print right after creation) actually
    // carries the linked units instead of printing no asset tags at all.
    record.assetInstances = await prisma.assetInstance.findMany({
      where: { id: { in: instanceIds } },
      select: { id: true, assetTag: true, condition: true, location: true },
    });
  }

  return record;
}

async function receiveMaintenance({ id, receivedDate, checkedBy, action, scrapValue, actualCost, warrantyDays }) {
  const maintenanceId = Number(id);
  if (!maintenanceId) throw new Error('Invalid maintenance id');

  const existing = await prisma.inventoryMaintenance.findUnique({
    where: { id: maintenanceId },
    include: {
      item: true,
      assetInstances: { select: { id: true, assetTag: true } },
    },
  });

  if (!existing) throw new Error('Maintenance record not found');
  if (existing.status !== 'in_repair') throw new Error('Record is not in repair status');

  if (action === 'complete') {
    // Mark as completed — asset instances go back to working
    const updated = await prisma.inventoryMaintenance.update({
      where: { id: maintenanceId },
      data: {
        status: 'completed',
        receivedDate: receivedDate ? new Date(receivedDate) : new Date(),
        checkedBy: checkedBy ? String(checkedBy).trim() : null,
        actualCost: actualCost != null && actualCost !== '' ? Number(actualCost) : null,
        warrantyDays: warrantyDays != null && warrantyDays !== '' ? Number(warrantyDays) : null,
      },
      include: {
        item: { include: { category: true, subcategory: true } },
        supplier: true,
        employee: { select: { id: true, firstName: true, lastName: true, empCode: true } },
        assetInstances: { select: { id: true, assetTag: true, condition: true, location: true } },
        gdns: true,
      },
    });

    if (existing.assetInstances.length > 0) {
      await prisma.assetInstance.updateMany({
        where: { maintenanceId },
        data: { condition: 'working' },
      });
    }

    return updated;
  }

  if (action === 'discard') {
    // Mark as discarded — create GDN with scrap value
    const gdnCode = await generateDocCode('inventoryGDN', 'gdn');
    const instanceTags = existing.assetInstances.map((a) => a.assetTag).join(', ');
    const gdnReason = `Discarded after repair — MO: ${existing.moNumber || existing.id}${instanceTags ? ` | Assets: ${instanceTags}` : ''}`;

    return prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryMaintenance.update({
        where: { id: maintenanceId },
        data: {
          status: 'discarded',
          receivedDate: receivedDate ? new Date(receivedDate) : new Date(),
          checkedBy: checkedBy ? String(checkedBy).trim() : null,
          actualCost: actualCost != null && actualCost !== '' ? Number(actualCost) : null,
          warrantyDays: warrantyDays != null && warrantyDays !== '' ? Number(warrantyDays) : null,
        },
        include: {
          item: { include: { category: true, subcategory: true } },
          supplier: true,
          assetInstances: { select: { id: true, assetTag: true, condition: true, location: true } },
        },
      });

      // Update asset instances condition
      if (existing.assetInstances.length > 0) {
        await tx.assetInstance.updateMany({
          where: { maintenanceId },
          data: { condition: 'discarded' },
        });
      }

      // Determine quantity to discard
      const qty = existing.assetInstances.length > 0 ? existing.assetInstances.length : 1;
      const item = existing.item;
      const previousStock = Number(item.currentStock || 0);
      const newStock = Math.max(0, previousStock - qty);

      const gdn = await tx.inventoryGDN.create({
        data: {
          code: gdnCode,
          itemId: existing.itemId,
          quantity: qty,
          reason: gdnReason,
          scrapValue: scrapValue != null && scrapValue !== '' ? Number(scrapValue) : null,
          discardedDate: receivedDate ? new Date(receivedDate) : new Date(),
          maintenanceId,
        },
        include: { item: true },
      });

      await tx.inventoryStockMovement.create({
        data: {
          itemId: existing.itemId,
          movementType: 'OUT',
          quantity: qty,
          previousStock,
          newStock,
          referenceType: 'GDN',
          referenceId: gdn.code,
          note: gdnReason,
        },
      });

      await tx.inventoryItem.update({
        where: { id: existing.itemId },
        data: { currentStock: newStock },
      });

      return { ...updated, gdns: [gdn] };
    });
  }

  throw new Error('action must be "complete" or "discard"');
}

async function listExpiredItemsReport({ exactDate, itemId, categoryId, subcategoryId, assetType } = {}) {
  const parsedItemId = parsePositiveNumber(itemId);
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);

  const dayStart = toStartOfDay(exactDate);
  const dayEnd = toEndOfDay(exactDate);

  const itemWhere = {
    hasExpiry: true,
    ...(parsedItemId ? { id: parsedItemId } : {}),
    ...(parsedCategoryId ? { categoryId: parsedCategoryId } : {}),
    ...(parsedSubcategoryId ? { subcategoryId: parsedSubcategoryId } : {}),
    ...(assetType ? { itemType: assetType } : {}),
  };

  const movementWhere = {
    movementType: 'IN',
    item: itemWhere,
    ...(dayStart && dayEnd
      ? { expiryDate: { gte: dayStart, lte: dayEnd } }
      : { expiryDate: { lte: new Date() } }),
  };

  const movements = await prisma.inventoryStockMovement.findMany({
    where: movementWhere,
    include: {
      item: {
        include: {
          category: true,
          subcategory: true,
        },
      },
    },
    orderBy: [{ expiryDate: 'asc' }, { createdAt: 'desc' }],
  });

  return movements.map((m) => ({
    key: m.id,
    expiryDate: m.expiryDate,
    itemCode: m.item?.code || '-',
    itemName: m.item?.name || '-',
    category: m.item?.category?.name || '-',
    subcategory: m.item?.subcategory?.name || '-',
    quantity: Number(m.quantity || 0),
    referenceId: m.referenceId || '-',
  }));
}

async function listDailySalesReport({ dateFrom, dateTo, customerName, categoryId, subcategoryId, assetType, admissionOnly } = {}) {
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);
  const fromDate = toStartOfDay(dateFrom);
  const toDate = toEndOfDay(dateTo);

  const headers = await prisma.inventorySalesInvoiceHeader.findMany({
    where: {
      ...(fromDate || toDate
        ? {
            invoiceDate: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
      ...(customerName
        ? {
            OR: [
              { customerName: { contains: customerName, mode: 'insensitive' } },
              { customerType: { equals: 'walking', mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(admissionOnly ? { customerType: { in: ['admission', 'panel_opd', 'customer'] } } : {}),
    },
    include: {
      items: {
        where: {
          ...(parsedCategoryId ? { item: { categoryId: parsedCategoryId } } : {}),
          ...(parsedSubcategoryId ? { item: { subcategoryId: parsedSubcategoryId } } : {}),
          ...(assetType ? { item: { itemType: assetType } } : {}),
        },
        include: {
          item: { include: { category: true, subcategory: true } },
        },
      },
    },
    orderBy: { invoiceDate: 'desc' },
  });

  let grandTotalQty = 0;
  let grandTotalPurchase = 0;
  let grandTotalRetail = 0;
  let grandTotalProfit = 0;

  const invoices = headers
    .filter((h) => h.items.length > 0)
    .map((h) => {
      let invTotalQty = 0;
      let invTotalPurchase = 0;
      let invTotalRetail = 0;
      let invTotalProfit = 0;

      const lines = h.items.map((line) => {
        const qty = Number(line.quantity || 0);
        const purchasePrice = Number(line.purchasePrice || 0);
        const retailPrice = Number(line.retailPrice || 0);
        const profitPerUnit = retailPrice - purchasePrice;
        const totalPurchase = purchasePrice * qty;
        const totalRetail = retailPrice * qty;
        const totalProfit = profitPerUnit * qty;

        invTotalQty += qty;
        invTotalPurchase += totalPurchase;
        invTotalRetail += totalRetail;
        invTotalProfit += totalProfit;

        return {
          lineCode: line.code,
          itemId: line.itemId,
          itemName: line.item?.name || '-',
          itemCode: line.item?.code || '-',
          category: line.item?.category?.name || '-',
          subcategory: line.item?.subcategory?.name || '-',
          qty,
          purchasePrice,
          retailPrice,
          saleRate: Number(line.saleRate || retailPrice),
          profitPerUnit,
          totalPurchase,
          totalRetail,
          totalProfit,
        };
      });

      grandTotalQty += invTotalQty;
      grandTotalPurchase += invTotalPurchase;
      grandTotalRetail += invTotalRetail;
      grandTotalProfit += invTotalProfit;

      return {
        invoiceId: h.id,
        invoiceCode: h.code,
        invoiceDate: h.invoiceDate,
        customerType: h.customerType,
        customerName: isNamedCustomerType(h.customerType) ? h.customerName : 'Walking Customer',
        lines,
        subtotalQty: invTotalQty,
        subtotalPurchase: invTotalPurchase,
        subtotalRetail: invTotalRetail,
        subtotalProfit: invTotalProfit,
      };
    });

  return {
    invoices,
    summary: {
      invoiceCount: invoices.length,
      grandTotalQty,
      grandTotalPurchase,
      grandTotalRetail,
      grandTotalProfit,
    },
  };
}

async function listSupplierLedgerReport({ dateFrom, dateTo, supplierName, categoryId, subcategoryId, assetType } = {}) {
  const parsedCategoryId = parsePositiveNumber(categoryId);
  const parsedSubcategoryId = parsePositiveNumber(subcategoryId);
  const fromDate = toStartOfDay(dateFrom);
  const toDate = toEndOfDay(dateTo);

  const where = {};

  if (fromDate || toDate) {
    where.receivedDate = {};
    if (fromDate) where.receivedDate.gte = fromDate;
    if (toDate) where.receivedDate.lte = toDate;
  }

  if (supplierName) {
    where.supplier = { name: { contains: supplierName, mode: 'insensitive' } };
  }

  if (parsedCategoryId) where.categoryId = parsedCategoryId;
  if (parsedSubcategoryId) where.subcategoryId = parsedSubcategoryId;

  if (assetType && (assetType === 'fixed asset' || assetType === 'current asset')) {
    where.item = { itemType: assetType };
  }

  const grns = await prisma.inventoryGRN.findMany({
    where,
    include: {
      supplier: true,
      item: { include: { category: true, subcategory: true } },
      category: true,
      subcategory: true,
    },
    orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }],
  });

  let totalGrnValue = 0;

  const rows = grns.map((grn) => {
    const grnPrice = Number(grn.receivedRate || 0);
    const qty = Number(grn.receivedQuantity || 0);
    const total = Number(grn.totalAmount || 0);
    totalGrnValue += total;

    return {
      grnId: grn.id,
      grnCode: grn.code,
      date: grn.receivedDate,
      billDate: grn.billDate || null,
      supplierName: grn.supplier?.name || '-',
      itemName: grn.item?.name || '-',
      itemCode: grn.item?.code || '-',
      itemType: grn.item?.itemType || '-',
      categoryName: grn.category?.name || grn.item?.category?.name || '-',
      subcategoryName: grn.subcategory?.name || grn.item?.subcategory?.name || '-',
      receivedQuantity: qty,
      grnPrice,
      totalAmount: total,
    };
  });

  return {
    rows,
    summary: {
      totalRecords: rows.length,
      totalGrnValue,
    },
  };
}
