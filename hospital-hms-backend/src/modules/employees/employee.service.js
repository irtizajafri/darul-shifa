const prisma = require('../../config/db');

let isMasterTableReady = false;
let isExtendedEmployeeColumnsReady = false;
let isRosterHistoryTableReady = false;

function normalizeString(value, { emptyToNull = false } = {}) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const normalized = String(value).trim();
  if (!normalized) return emptyToNull ? null : '';
  return normalized;
}

function normalizeNumber(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeJsonArray(value, fallback = []) {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value : fallback;
}

function normalizeBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const normalized = String(value).trim().toLowerCase();
  return ['true', '1', 'yes', 'y', 'on'].includes(normalized);
}

function setIfDefined(target, key, value) {
  if (value !== undefined) target[key] = value;
}

function employeeModelHasField(fieldName) {
  const fields = prisma?._runtimeDataModel?.models?.Employee?.fields || [];
  return fields.some((f) => f.name === fieldName);
}

function isMissingNightShiftColumnError(error) {
  return error?.code === 'P2022' && String(error?.meta?.column || '').includes('isNightShift');
}

async function ensureEmployeeMasterTables() {
  if (isMasterTableReady) return;

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS employee_departments (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
    )
  `);

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS employee_designations (
      id SERIAL PRIMARY KEY,
      department_id INTEGER NOT NULL REFERENCES employee_departments(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW(),
      UNIQUE (department_id, name)
    )
  `);

  await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS idx_employee_designations_department_id ON employee_designations(department_id)');
  isMasterTableReady = true;
}

async function ensureRosterHistoryTable() {
  if (isRosterHistoryTableReady) return;
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS employee_roster_history (
      id SERIAL PRIMARY KEY,
      employee_id INTEGER NOT NULL REFERENCES "Employee"(id) ON DELETE CASCADE,
      duty_roster JSONB NOT NULL DEFAULT '[]',
      is_night_shift BOOLEAN NOT NULL DEFAULT false,
      effective_from DATE NOT NULL,
      created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL DEFAULT NOW()
    )
  `);
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_roster_history_emp_date
    ON employee_roster_history(employee_id, effective_from)
  `);
  await prisma.$executeRawUnsafe(
    'ALTER TABLE employee_roster_history ADD COLUMN IF NOT EXISTS duty_type TEXT'
  );
  isRosterHistoryTableReady = true;
}

async function saveRosterHistory(employeeId, dutyRoster, isNightShift, effectiveFrom, dutyType) {
  await ensureRosterHistoryTable();
  const id = toIntId(employeeId, 'employee id');
  const rosterJson = JSON.stringify(Array.isArray(dutyRoster) ? dutyRoster : []);
  const nightShift = Boolean(isNightShift);
  const today = effectiveFrom
    ? String(effectiveFrom).slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const duty = dutyType === undefined || dutyType === null || dutyType === ''
    ? null
    : String(dutyType);
  // COALESCE: a null incoming duty_type must not wipe an already-recorded one
  await prisma.$executeRawUnsafe(`
    INSERT INTO employee_roster_history (employee_id, duty_roster, is_night_shift, effective_from, duty_type)
    VALUES ($1, $2::jsonb, $3, $4, $5)
    ON CONFLICT (employee_id, effective_from) DO UPDATE SET
      duty_roster = EXCLUDED.duty_roster,
      is_night_shift = EXCLUDED.is_night_shift,
      duty_type = COALESCE(EXCLUDED.duty_type, employee_roster_history.duty_type)
  `, id, rosterJson, nightShift, today, duty);
}

async function getRosterHistory(employeeId) {
  await ensureRosterHistoryTable();
  const id = toIntId(employeeId, 'employee id');
  const rows = await prisma.$queryRawUnsafe(`
    SELECT id, employee_id, duty_roster, is_night_shift, effective_from, duty_type
    FROM employee_roster_history
    WHERE employee_id = $1
    ORDER BY effective_from ASC
  `, id);
  return rows.map(r => ({
    id: Number(r.id),
    employeeId: Number(r.employee_id),
    dutyRoster: typeof r.duty_roster === 'string' ? JSON.parse(r.duty_roster) : (r.duty_roster || []),
    isNightShift: Boolean(r.is_night_shift),
    effectiveFrom: r.effective_from,
    dutyType: r.duty_type || null,
  }));
}

async function ensureExtendedEmployeeColumns() {

  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "cnicFrontDoc" TEXT');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "cnicBackDoc" TEXT');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "cnicExpiryDate" TEXT');

  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "hasEobi" BOOLEAN DEFAULT FALSE');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "hasSocialSecurity" BOOLEAN DEFAULT FALSE');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "hasHealthCard" BOOLEAN DEFAULT FALSE');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "hasOtherBenefit" BOOLEAN DEFAULT FALSE');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "otherBenefitText" TEXT');

  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "eobiContribution" DOUBLE PRECISION DEFAULT 0');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "socialSecurityContribution" DOUBLE PRECISION DEFAULT 0');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "healthCardContribution" DOUBLE PRECISION DEFAULT 0');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "otherBenefitContribution" DOUBLE PRECISION DEFAULT 0');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "late" BOOLEAN DEFAULT FALSE');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "short" BOOLEAN DEFAULT FALSE');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "incrementMonths" INTEGER');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "incrementPercentage" DOUBLE PRECISION');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "leaveEncashmentEnabled" BOOLEAN DEFAULT FALSE');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "leaveEncashmentRate" DOUBLE PRECISION DEFAULT 0');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "leaveEncashmentPastLeaves" DOUBLE PRECISION DEFAULT 0');
  await prisma.$executeRawUnsafe('ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "leaveEncashmentMonthlyLeaves" DOUBLE PRECISION DEFAULT 2');
  await prisma.$executeRawUnsafe(`ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "extraAllowances" JSONB DEFAULT '[]'`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "Employee" ADD COLUMN IF NOT EXISTS "educationDocs" JSONB DEFAULT '[]'`);
  await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_emp_code_unique ON "Employee" ("empCode") WHERE "empCode" IS NOT NULL');

}

async function assertEmpCodeUnique(empCode, { excludeEmployeeId } = {}) {
  const normalized = normalizeString(empCode, { emptyToNull: true });
  if (!normalized) return normalized;

  let duplicate = [];
  if (excludeEmployeeId !== undefined && excludeEmployeeId !== null) {
    const id = toIntId(excludeEmployeeId, 'employee id');
    duplicate = await prisma.$queryRaw`
      SELECT id
      FROM "Employee"
      WHERE "empCode" IS NOT NULL
        AND LOWER("empCode") = LOWER(${normalized})
        AND id <> ${id}
      LIMIT 1
    `;
  } else {
    duplicate = await prisma.$queryRaw`
      SELECT id
      FROM "Employee"
      WHERE "empCode" IS NOT NULL
        AND LOWER("empCode") = LOWER(${normalized})
      LIMIT 1
    `;
  }

  if (duplicate.length) {
    const err = new Error('Employee code already exists. Please use a unique employee code.');
    err.status = 409;
    throw err;
  }

  return normalized;
}

function normalizeExtendedFields(payload = {}) {
  return {
    cnicFrontDoc: normalizeString(payload.cnicFrontDoc, { emptyToNull: true }),
    cnicBackDoc: normalizeString(payload.cnicBackDoc, { emptyToNull: true }),
    cnicExpiryDate: normalizeString(payload.cnicExpiryDate, { emptyToNull: true }),
    hasEobi: normalizeBoolean(payload.hasEobi, false),
    hasSocialSecurity: normalizeBoolean(payload.hasSocialSecurity, false),
    hasHealthCard: normalizeBoolean(payload.hasHealthCard, false),
    hasOtherBenefit: normalizeBoolean(payload.hasOtherBenefit, false),
    otherBenefitText: normalizeString(payload.otherBenefitText, { emptyToNull: true }),
    eobiContribution: normalizeNumber(payload.eobiContribution, 0),
    socialSecurityContribution: normalizeNumber(payload.socialSecurityContribution, 0),
    healthCardContribution: normalizeNumber(payload.healthCardContribution, 0),
    otherBenefitContribution: normalizeNumber(payload.otherBenefitContribution, 0),
    late: normalizeNumber(payload.late, 0),
    short: normalizeNumber(payload.short, 0),
    incrementMonths: payload.incrementMonths != null && payload.incrementMonths !== '' ? Math.max(1, Math.round(Number(payload.incrementMonths) || 1)) : null,
    incrementPercentage: payload.incrementPercentage != null && payload.incrementPercentage !== '' ? Number(payload.incrementPercentage) || 0 : null,
    leaveEncashmentEnabled: normalizeBoolean(payload.leaveEncashmentEnabled, false),
    leaveEncashmentRate: payload.leaveEncashmentRate != null && payload.leaveEncashmentRate !== '' ? Math.max(0, Number(payload.leaveEncashmentRate) || 0) : 0,
    leaveEncashmentPastLeaves: payload.leaveEncashmentPastLeaves != null && payload.leaveEncashmentPastLeaves !== '' ? Math.max(0, Number(payload.leaveEncashmentPastLeaves) || 0) : 0,
    leaveEncashmentMonthlyLeaves: payload.leaveEncashmentMonthlyLeaves != null && payload.leaveEncashmentMonthlyLeaves !== '' ? Math.max(0, Number(payload.leaveEncashmentMonthlyLeaves) || 2) : 2,
    extraAllowances: Array.isArray(payload.extraAllowances)
      ? payload.extraAllowances.filter(a => a && a.type && Number(a.amount) > 0).map(a => ({ type: String(a.type).trim(), amount: Number(a.amount) }))
      : [],
    educationDocs: Array.isArray(payload.educationDocs)
      ? payload.educationDocs.filter(d => d && (String(d.title || '').trim() || d.file)).map(d => ({ title: String(d.title || '').trim(), file: d.file || null }))
      : [],
  };
}

function mergeExtendedFields(base, extended = {}) {
  return {
    ...base,
    cnicFrontDoc: extended.cnicFrontDoc ?? null,
    cnicBackDoc: extended.cnicBackDoc ?? null,
    cnicExpiryDate: extended.cnicExpiryDate ?? null,
    hasEobi: Boolean(extended.hasEobi),
    hasSocialSecurity: Boolean(extended.hasSocialSecurity),
    hasHealthCard: Boolean(extended.hasHealthCard),
    hasOtherBenefit: Boolean(extended.hasOtherBenefit),
    otherBenefitText: extended.otherBenefitText ?? null,
    eobiContribution: normalizeNumber(extended.eobiContribution, 0),
    socialSecurityContribution: normalizeNumber(extended.socialSecurityContribution, 0),
    healthCardContribution: normalizeNumber(extended.healthCardContribution, 0),
    otherBenefitContribution: normalizeNumber(extended.otherBenefitContribution, 0),
    late: normalizeNumber(extended.late, 0),
    short: normalizeNumber(extended.short, 0),
    incrementMonths: extended.incrementMonths ?? null,
    incrementPercentage: extended.incrementPercentage ?? null,
    leaveEncashmentEnabled: Boolean(extended.leaveEncashmentEnabled),
    leaveEncashmentRate: extended.leaveEncashmentRate != null ? Number(extended.leaveEncashmentRate) : 0,
    leaveEncashmentPastLeaves: extended.leaveEncashmentPastLeaves != null ? Number(extended.leaveEncashmentPastLeaves) : 0,
    leaveEncashmentMonthlyLeaves: extended.leaveEncashmentMonthlyLeaves != null ? Number(extended.leaveEncashmentMonthlyLeaves) : 2,
    extraAllowances: Array.isArray(extended.extraAllowances) ? extended.extraAllowances : (typeof extended.extraAllowances === 'string' ? JSON.parse(extended.extraAllowances || '[]') : []),
    educationDocs: Array.isArray(extended.educationDocs) ? extended.educationDocs : (typeof extended.educationDocs === 'string' ? JSON.parse(extended.educationDocs || '[]') : []),
  };
}

async function upsertExtendedEmployeeFields(employeeId, payload = {}) {
  await ensureExtendedEmployeeColumns();
  const id = toIntId(employeeId, 'employee id');
  const f = normalizeExtendedFields(payload);

  await prisma.$executeRaw`
    UPDATE "Employee"
    SET
      "cnicFrontDoc" = ${f.cnicFrontDoc},
      "cnicBackDoc" = ${f.cnicBackDoc},
      "cnicExpiryDate" = ${f.cnicExpiryDate},
      "hasEobi" = ${f.hasEobi},
      "hasSocialSecurity" = ${f.hasSocialSecurity},
      "hasHealthCard" = ${f.hasHealthCard},
      "hasOtherBenefit" = ${f.hasOtherBenefit},
      "otherBenefitText" = ${f.otherBenefitText},
      "eobiContribution" = ${f.eobiContribution},
      "socialSecurityContribution" = ${f.socialSecurityContribution},
      "healthCardContribution" = ${f.healthCardContribution},
      "otherBenefitContribution" = ${f.otherBenefitContribution},
      "late" = ${f.late},
      "short" = ${f.short},
      "incrementMonths" = ${f.incrementMonths},
      "incrementPercentage" = ${f.incrementPercentage},
      "leaveEncashmentEnabled" = ${f.leaveEncashmentEnabled},
      "leaveEncashmentRate" = ${f.leaveEncashmentRate},
      "leaveEncashmentPastLeaves" = ${f.leaveEncashmentPastLeaves},
      "leaveEncashmentMonthlyLeaves" = ${f.leaveEncashmentMonthlyLeaves}
    WHERE id = ${id}
  `;
  await prisma.$executeRawUnsafe(
    `UPDATE "Employee" SET "extraAllowances" = $1::jsonb WHERE id = $2`,
    JSON.stringify(f.extraAllowances),
    id
  );
  await prisma.$executeRawUnsafe(
    `UPDATE "Employee" SET "educationDocs" = $1::jsonb WHERE id = $2`,
    JSON.stringify(f.educationDocs),
    id
  );

  return f;
}

async function getExtendedFieldsByEmployeeIds(employeeIds = []) {
  await ensureExtendedEmployeeColumns();
  const ids = (employeeIds || [])
    .map((id) => Number.parseInt(String(id), 10))
    .filter((id) => Number.isInteger(id) && id > 0);

  if (!ids.length) return [];

  return prisma.$queryRawUnsafe(`
    SELECT
      id,
      "cnicFrontDoc",
      "cnicBackDoc",
      "cnicExpiryDate",
      "hasEobi",
      "hasSocialSecurity",
      "hasHealthCard",
      "hasOtherBenefit",
      "otherBenefitText",
      "eobiContribution",
      "socialSecurityContribution",
      "healthCardContribution",
      "otherBenefitContribution",
      "late",
      "short",
      "incrementMonths",
      "incrementPercentage",
      "leaveEncashmentEnabled",
      "leaveEncashmentRate",
      "leaveEncashmentPastLeaves",
      "leaveEncashmentMonthlyLeaves",
      "extraAllowances",
      "educationDocs"
    FROM "Employee"
    WHERE id IN (${ids.join(',')})
  `);
}

function normalizeMasterName(value, fieldLabel) {
  const normalized = String(value || '').trim();
  if (!normalized) {
    const err = new Error(`${fieldLabel} is required`);
    err.status = 400;
    throw err;
  }
  return normalized;
}

function toIntId(value, fieldLabel) {
  const id = Number.parseInt(String(value), 10);
  if (!Number.isInteger(id) || id <= 0) {
    const err = new Error(`Invalid ${fieldLabel}`);
    err.status = 400;
    throw err;
  }
  return id;
}

async function createEmployeeWithFallback(data) {
  try {
    return await prisma.employee.create({ data });
  } catch (error) {
    if (!isMissingNightShiftColumnError(error) || !Object.prototype.hasOwnProperty.call(data, 'isNightShift')) {
      throw error;
    }

    const fallbackData = { ...data };
    delete fallbackData.isNightShift;
    return prisma.employee.create({ data: fallbackData });
  }
}

async function updateEmployeeWithFallback(id, data) {
  try {
    return await prisma.employee.update({
      where: { id: parseInt(id) },
      data,
    });
  } catch (error) {
    if (!isMissingNightShiftColumnError(error) || !Object.prototype.hasOwnProperty.call(data, 'isNightShift')) {
      throw error;
    }

    const fallbackData = { ...data };
    delete fallbackData.isNightShift;
    return prisma.employee.update({
      where: { id: parseInt(id) },
      data: fallbackData,
    });
  }
}

async function list() {
  await ensureExtendedEmployeeColumns();
  // Do not include attendances here: it forces a join on Attendance and breaks
  // employee listing whenever the Attendance table is behind Prisma schema (e.g. pending migrations).
  const rows = await prisma.employee.findMany({
    orderBy: { id: 'desc' },
  });

  const extras = await getExtendedFieldsByEmployeeIds(rows.map((row) => row.id));
  const extraMap = new Map(extras.map((row) => [Number(row.id), row]));

  return rows.map((row) => mergeExtendedFields(row, extraMap.get(Number(row.id))));
}

async function get(id) {
  const employee = await prisma.employee.findUnique({
    where: { id: parseInt(id) },
    include: { dependents: { orderBy: { id: 'asc' } } },
  });

  if (!employee) return null;

  const [extended] = await getExtendedFieldsByEmployeeIds([employee.id]);
  return mergeExtendedFields(employee, extended);
}

async function getDependents(employeeId) {
  return prisma.employeeDependent.findMany({
    where: { employeeId: toIntId(employeeId, 'employee id') },
    orderBy: { id: 'asc' },
  });
}

async function addDependent(employeeId, payload) {
  return prisma.employeeDependent.create({
    data: {
      employeeId: toIntId(employeeId, 'employee id'),
      code: normalizeString(payload.code) || '',
      name: normalizeString(payload.name) || '',
      relation: normalizeString(payload.relation) || '',
      dob: payload.dob ? new Date(payload.dob) : null,
      gender: normalizeString(payload.gender) || 'male',
      status: normalizeString(payload.status) || 'active',
    },
  });
}

async function updateDependent(id, payload) {
  return prisma.employeeDependent.update({
    where: { id: toIntId(id, 'dependent id') },
    data: {
      code: normalizeString(payload.code) || '',
      name: normalizeString(payload.name) || '',
      relation: normalizeString(payload.relation) || '',
      dob: payload.dob ? new Date(payload.dob) : null,
      gender: normalizeString(payload.gender) || 'male',
      status: normalizeString(payload.status) || 'active',
    },
  });
}

async function deleteDependent(id) {
  return prisma.employeeDependent.delete({ where: { id: toIntId(id, 'dependent id') } });
}

async function create(payload) {
  await ensureExtendedEmployeeColumns();
  const empCode = await assertEmpCodeUnique(payload.empCode);

  const data = {
    empCode,
    firstName: normalizeString(payload.firstName),
    middleName: normalizeString(payload.middleName, { emptyToNull: true }),
    lastName: normalizeString(payload.lastName),
    fatherName: normalizeString(payload.fatherName, { emptyToNull: true }),
    dob: normalizeString(payload.dob, { emptyToNull: true }),
    gender: normalizeString(payload.gender, { emptyToNull: true }),
    maritalStatus: normalizeString(payload.maritalStatus, { emptyToNull: true }),
    spouseName: normalizeString(payload.spouseName, { emptyToNull: true }),
    nic: normalizeString(payload.nic, { emptyToNull: true }),
    birthPlace: normalizeString(payload.birthPlace, { emptyToNull: true }),
    beneficiaryName: normalizeString(payload.beneficiaryName, { emptyToNull: true }),
    beneficiaryRelation: normalizeString(payload.beneficiaryRelation, { emptyToNull: true }),
    address: normalizeString(payload.address, { emptyToNull: true }),
    city: normalizeString(payload.city, { emptyToNull: true }),
    phone: normalizeString(payload.phone, { emptyToNull: true }),
    email: normalizeString(payload.email, { emptyToNull: true }),
    reference1: normalizeString(payload.reference1, { emptyToNull: true }),
    reference2: normalizeString(payload.reference2, { emptyToNull: true }),

    departmentText: normalizeString(payload.department, { emptyToNull: true }),
    role: normalizeString(payload.designation, { emptyToNull: true }),
    status: normalizeString(payload.status, { emptyToNull: true }),
    appointmentDate: normalizeString(payload.appointmentDate, { emptyToNull: true }),
    weeklyHoliday: normalizeString(payload.weeklyHoliday, { emptyToNull: true }),
    workingDays: normalizeString(payload.workingDays, { emptyToNull: true }),
    disbursement: normalizeString(payload.disbursement, { emptyToNull: true }),
    // Contractor: salary not paid through Voucher Expense (115).
    isContractor: normalizeBoolean(payload.isContractor, false),
    salaryMonthly: normalizeNumber(payload.basicSalary, 0),
    allowances: normalizeJsonArray(payload.allowances, []),
    incentive: normalizeNumber(payload.incentive, 0),

    dutyType: normalizeString(payload.dutyType, { emptyToNull: true }),
    dutyRoster: normalizeJsonArray(payload.dutyRoster, []),

    photo: payload.photo ?? null,
    emergencyContact: normalizeString(payload.emergencyContact, { emptyToNull: true }),
    emergencyPhone: normalizeString(payload.emergencyPhone, { emptyToNull: true }),
    emergencyRelation: normalizeString(payload.emergencyRelation, { emptyToNull: true }),
    notes: normalizeString(payload.notes, { emptyToNull: true }),
    qualification: normalizeString(payload.qualification, { emptyToNull: true }),
  };

  if (employeeModelHasField('isNightShift')) {
    data.isNightShift = normalizeBoolean(payload.isNightShift, false);
  }

  const created = await createEmployeeWithFallback(data);
  const extended = await upsertExtendedEmployeeFields(created.id, payload);
  return mergeExtendedFields(created, extended);
}

async function update(id, payload) {
  await ensureExtendedEmployeeColumns();
  const data = {};

  if (payload.empCode !== undefined) {
    const empCode = await assertEmpCodeUnique(payload.empCode, { excludeEmployeeId: id });
    setIfDefined(data, 'empCode', empCode);
  }
  setIfDefined(data, 'firstName', normalizeString(payload.firstName));
  setIfDefined(data, 'middleName', normalizeString(payload.middleName, { emptyToNull: true }));
  setIfDefined(data, 'lastName', normalizeString(payload.lastName));
  setIfDefined(data, 'fatherName', normalizeString(payload.fatherName, { emptyToNull: true }));
  setIfDefined(data, 'dob', normalizeString(payload.dob, { emptyToNull: true }));
  setIfDefined(data, 'gender', normalizeString(payload.gender, { emptyToNull: true }));
  setIfDefined(data, 'maritalStatus', normalizeString(payload.maritalStatus, { emptyToNull: true }));
  setIfDefined(data, 'spouseName', normalizeString(payload.spouseName, { emptyToNull: true }));
  setIfDefined(data, 'nic', normalizeString(payload.nic, { emptyToNull: true }));
  setIfDefined(data, 'birthPlace', normalizeString(payload.birthPlace, { emptyToNull: true }));
  setIfDefined(data, 'beneficiaryName', normalizeString(payload.beneficiaryName, { emptyToNull: true }));
  setIfDefined(data, 'beneficiaryRelation', normalizeString(payload.beneficiaryRelation, { emptyToNull: true }));
  setIfDefined(data, 'address', normalizeString(payload.address, { emptyToNull: true }));
  setIfDefined(data, 'city', normalizeString(payload.city, { emptyToNull: true }));
  setIfDefined(data, 'phone', normalizeString(payload.phone, { emptyToNull: true }));
  setIfDefined(data, 'email', normalizeString(payload.email, { emptyToNull: true }));
  setIfDefined(data, 'reference1', normalizeString(payload.reference1, { emptyToNull: true }));
  setIfDefined(data, 'reference2', normalizeString(payload.reference2, { emptyToNull: true }));
  setIfDefined(data, 'departmentText', normalizeString(payload.department, { emptyToNull: true }));
  setIfDefined(data, 'role', normalizeString(payload.role || payload.designation, { emptyToNull: true }));
  setIfDefined(data, 'status', normalizeString(payload.status, { emptyToNull: true }));
  setIfDefined(data, 'appointmentDate', normalizeString(payload.appointmentDate, { emptyToNull: true }));
  setIfDefined(data, 'weeklyHoliday', normalizeString(payload.weeklyHoliday, { emptyToNull: true }));
  setIfDefined(data, 'workingDays', normalizeString(payload.workingDays, { emptyToNull: true }));
  setIfDefined(data, 'disbursement', normalizeString(payload.disbursement, { emptyToNull: true }));
  // Only when the form sends it — a partial update must not clear the tick.
  if (payload.isContractor !== undefined) data.isContractor = normalizeBoolean(payload.isContractor, false);

  if (payload.salaryMonthly !== undefined) {
    data.salaryMonthly = normalizeNumber(payload.salaryMonthly, 0);
  } else if (payload.basicSalary !== undefined) {
    data.salaryMonthly = normalizeNumber(payload.basicSalary, 0);
  }

  setIfDefined(data, 'allowances', normalizeJsonArray(payload.allowances, []));
  setIfDefined(data, 'incentive', normalizeNumber(payload.incentive, 0));
  setIfDefined(data, 'dutyType', normalizeString(payload.dutyType, { emptyToNull: true }));
  setIfDefined(data, 'dutyRoster', normalizeJsonArray(payload.dutyRoster, []));
  if (employeeModelHasField('isNightShift')) {
    setIfDefined(data, 'isNightShift', normalizeBoolean(payload.isNightShift, false));
  }
  setIfDefined(data, 'photo', payload.photo);
  setIfDefined(data, 'emergencyContact', normalizeString(payload.emergencyContact, { emptyToNull: true }));
  setIfDefined(data, 'emergencyPhone', normalizeString(payload.emergencyPhone, { emptyToNull: true }));
  setIfDefined(data, 'emergencyRelation', normalizeString(payload.emergencyRelation, { emptyToNull: true }));
  setIfDefined(data, 'notes', normalizeString(payload.notes, { emptyToNull: true }));
  setIfDefined(data, 'qualification', normalizeString(payload.qualification, { emptyToNull: true }));

  // Capture OLD roster BEFORE update (needed for auto-backfill)
  let oldEmpRoster = null;
  if (payload.dutyRoster !== undefined) {
    oldEmpRoster = await prisma.employee.findUnique({
      where: { id: parseInt(id) },
      select: { dutyRoster: true, isNightShift: true, dutyType: true },
    });
  }

  const updated = await updateEmployeeWithFallback(id, data);
  const extended = await upsertExtendedEmployeeFields(id, payload);

  if (payload.dutyRoster !== undefined) {
    const dutyTypeForHistory = payload.dutyType !== undefined
      ? payload.dutyType
      : (updated.dutyType ?? null);
    const nightShift = payload.isNightShift !== undefined ? payload.isNightShift : (updated.isNightShift ?? false);
    const newEffFrom  = payload.rosterEffectiveFrom || new Date().toISOString().slice(0, 10);
    const newEffDate  = new Date(newEffFrom);
    const firstOfMonth = new Date(Date.UTC(newEffDate.getUTCFullYear(), newEffDate.getUTCMonth(), 1));
    const firstOfMonthStr = firstOfMonth.toISOString().slice(0, 10);

    // Auto-backfill: if mid-month change and old roster exists and no history covers start of month
    if (newEffDate > firstOfMonth && oldEmpRoster?.dutyRoster) {
      await ensureRosterHistoryTable();
      const empIdInt = toIntId(id, 'employee id');
      const covered = await prisma.$queryRawUnsafe(
        `SELECT id FROM employee_roster_history WHERE employee_id = $1 AND effective_from <= $2::date LIMIT 1`,
        empIdInt, firstOfMonthStr
      );
      if (covered.length === 0) {
        await saveRosterHistory(
          id,
          oldEmpRoster.dutyRoster,
          oldEmpRoster.isNightShift ?? false,
          firstOfMonthStr,
          oldEmpRoster.dutyType ?? null
        );
      }
    }

    await saveRosterHistory(id, payload.dutyRoster, nightShift, newEffFrom, dutyTypeForHistory);

    // When user explicitly provides a custom effective-from date, propagate
    // the new roster to all intermediate history entries up to today.
    // Without this, auto-backfill entries created during the intervening
    // period would override the backdated change.
    if (payload.rosterEffectiveFrom) {
      await ensureRosterHistoryTable();
      const empIdInt = toIntId(id, 'employee id');
      const rosterJson = JSON.stringify(Array.isArray(payload.dutyRoster) ? payload.dutyRoster : []);
      const todayStr = new Date().toISOString().slice(0, 10);
      const duty = dutyTypeForHistory === undefined || dutyTypeForHistory === null || dutyTypeForHistory === ''
        ? null
        : String(dutyTypeForHistory);
      await prisma.$executeRawUnsafe(`
        UPDATE employee_roster_history
        SET duty_roster = $1::jsonb,
            is_night_shift = $2,
            duty_type = COALESCE($6, duty_type)
        WHERE employee_id = $3
        AND effective_from > $4::date
        AND effective_from <= $5::date
      `, rosterJson, nightShift, empIdInt, newEffFrom, todayStr, duty);
    }
  }

  return mergeExtendedFields(updated, extended);
}

async function remove(id) {
  try {
    await prisma.attendance.deleteMany({ where: { employeeId: parseInt(id) } });
    await prisma.employee.delete({
      where: { id: parseInt(id) }
    });
    return true;
  } catch (error) {
    if (error.code === 'P2025') return false; // Record not found
    throw error;
  }
}

async function listDepartmentHeads() {
  await ensureEmployeeMasterTables();

  const rows = await prisma.$queryRaw`
    SELECT id, name
    FROM employee_departments
    ORDER BY name ASC
  `;

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
  }));
}

async function createDepartmentHead(payload = {}) {
  await ensureEmployeeMasterTables();

  const name = normalizeMasterName(payload.name, 'Department name');

  const duplicate = await prisma.$queryRaw`
    SELECT id
    FROM employee_departments
    WHERE LOWER(name) = LOWER(${name})
    LIMIT 1
  `;

  if (duplicate.length) {
    const err = new Error('Department already exists');
    err.status = 409;
    throw err;
  }

  const created = await prisma.$queryRaw`
    INSERT INTO employee_departments (name)
    VALUES (${name})
    RETURNING id, name
  `;

  return {
    id: Number(created[0].id),
    name: created[0].name,
  };
}

async function removeDepartmentHead(id) {
  await ensureEmployeeMasterTables();

  const departmentId = toIntId(id, 'department id');
  const deleted = await prisma.$queryRaw`
    DELETE FROM employee_departments
    WHERE id = ${departmentId}
    RETURNING id
  `;

  if (!deleted.length) {
    return false;
  }

  return true;
}

async function listDesignationHeadsByDepartment(departmentId) {
  await ensureEmployeeMasterTables();

  const id = toIntId(departmentId, 'department id');
  const rows = await prisma.$queryRaw`
    SELECT id, name
    FROM employee_designations
    WHERE department_id = ${id}
    ORDER BY name ASC
  `;

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
  }));
}

async function createDesignationHead(payload = {}) {
  await ensureEmployeeMasterTables();

  const name = normalizeMasterName(payload.name, 'Designation name');
  const departmentId = toIntId(payload.departmentId, 'department id');

  const departmentExists = await prisma.$queryRaw`
    SELECT id
    FROM employee_departments
    WHERE id = ${departmentId}
    LIMIT 1
  `;

  if (!departmentExists.length) {
    const err = new Error('Department not found');
    err.status = 404;
    throw err;
  }

  const duplicate = await prisma.$queryRaw`
    SELECT id
    FROM employee_designations
    WHERE department_id = ${departmentId}
      AND LOWER(name) = LOWER(${name})
    LIMIT 1
  `;

  if (duplicate.length) {
    const err = new Error('Designation already exists in this department');
    err.status = 409;
    throw err;
  }

  const created = await prisma.$queryRaw`
    INSERT INTO employee_designations (department_id, name)
    VALUES (${departmentId}, ${name})
    RETURNING id, name
  `;

  return {
    id: Number(created[0].id),
    name: created[0].name,
    departmentId,
  };
}

async function removeDesignationHead(id) {
  await ensureEmployeeMasterTables();

  const designationId = toIntId(id, 'designation id');
  const deleted = await prisma.$queryRaw`
    DELETE FROM employee_designations
    WHERE id = ${designationId}
    RETURNING id
  `;

  if (!deleted.length) {
    return false;
  }

  return true;
}

module.exports = {
  list,
  get,
  create,
  update,
  remove,
  getRosterHistory,
  listDepartmentHeads,
  createDepartmentHead,
  removeDepartmentHead,
  listDesignationHeadsByDepartment,
  createDesignationHead,
  removeDesignationHead,
  getDependents,
  addDependent,
  updateDependent,
  deleteDependent,
};