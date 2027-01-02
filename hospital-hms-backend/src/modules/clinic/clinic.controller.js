const service = require('./clinic.service');
const refundVoucherSvc = require('./refundVoucher.service');
const reprintSearchSvc = require('./reprintSearch.service');
const patientSearchSvc = require('./patientSearch.service');
const pendingTxSvc = require('./pendingTx.service');
// File & Month Status (owner, 2026-12-16; migration 105).
const monthLock = require('./monthLock.service');
const { success, fail } = require('../../utils/response');
// The logged-in user, for the auto Slip # / Admission #. Reserved numbers
// (owner, 2026-11-26): the Super Admin, and users given Clinic → Transactions
// "Reserved Numbers — reserve" (canReserve) / "— use" (canUseReserved) in
// User Management.
const { permissionsOf } = require('../../middleware/accountsBook.middleware');
const { hasAdminPower } = require('../../middleware/adminPower');
async function actorOf(req) {
  const isSuperAdmin = Boolean(req.user?.isSuperAdmin);
  const name = req.user?.name || req.user?.email || null;
  // Who is taking money — saved on each receipt (migration 091) so the
  // Cashier Handover can count it on that cashier.
  const userId = req.user?.id != null ? String(req.user.id) : null;
  if (isSuperAdmin || !req.user?.id) return { isSuperAdmin, name, userId, canReserve: isSuperAdmin, canUseReserved: isSuperAdmin, canTypeAntenatal: isSuperAdmin };
  const perms = await permissionsOf(req.user.id);
  const c = perms?.clinic;
  const tabs = Array.isArray(c) ? (c.includes('transactions') ? true : []) : c?.transactions;
  const has = (tab) => tabs === true || (Array.isArray(tabs) && tabs.includes(tab));
  // Admin options the Super Admin gave (owner, 2026-12-16): the Reserved
  // Numbers page lets its holder reserve; "Antenatal # haath se" lets them
  // type an Antenatal #.
  const admin = perms?.admin && typeof perms.admin === 'object' && !Array.isArray(perms.admin) ? perms.admin : {};
  return {
    isSuperAdmin, name, userId,
    canReserve: has('reserved-numbers') || admin['reserved-numbers'] === true,
    canUseReserved: has('reserved-numbers-use'),
    canTypeAntenatal: admin['antenatal-number'] === true,
  };
}
// The logged-in user's id for a cancel / refund Pending Draft, so the
// Cashier Handover deducts the refund from that cashier (owner, 2026-12-13).
// Falls back to the id the screen sent.
const draftUserIdOf = (req, sent) => {
  const id = req.user?.id ?? sent;
  return id != null && id !== '' ? String(id) : null;
};

// ─── Department ───────────────────────────────────────────────────────────────

async function getDepartments(req, res, next) {
  try {
    const data = await service.getAllDepartments();
    success(res, data);
  } catch (err) { next(err); }
}

async function createDepartment(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createDepartment({ name });
    success(res, data, 'Department created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Department name already exists');
    next(err);
  }
}

async function updateDepartment(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateDepartment(req.params.id, { name });
    success(res, data, 'Department updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Department name already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Department not found');
    next(err);
  }
}

async function deleteDepartment(req, res, next) {
  try {
    await service.deleteDepartment(req.params.id);
    success(res, null, 'Department deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Department not found');
    if (err.code === 'P2003') return fail(res, 409, 'Cannot delete department — its sub-departments are linked to panel or other records');
    next(err);
  }
}

// ─── Sub Department ───────────────────────────────────────────────────────────

async function getSubDepartments(req, res, next) {
  try {
    const data = await service.getAllSubDepartments();
    success(res, data);
  } catch (err) { next(err); }
}

async function createSubDepartment(req, res, next) {
  try {
    const { name, departmentId } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    if (!departmentId) return fail(res, 400, 'Department is required');
    const data = await service.createSubDepartment({ name, departmentId });
    success(res, data, 'Sub Department created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Sub Department already exists in this department');
    if (err.code === 'P2003') return fail(res, 404, 'Department not found');
    next(err);
  }
}

async function updateSubDepartment(req, res, next) {
  try {
    const { name, departmentId } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    if (!departmentId) return fail(res, 400, 'Department is required');
    const data = await service.updateSubDepartment(req.params.id, { name, departmentId });
    success(res, data, 'Sub Department updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Sub Department already exists in this department');
    if (err.code === 'P2025') return fail(res, 404, 'Sub Department not found');
    next(err);
  }
}

async function deleteSubDepartment(req, res, next) {
  try {
    await service.deleteSubDepartment(req.params.id);
    success(res, null, 'Sub Department deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Sub Department not found');
    next(err);
  }
}

// ─── Surgery Type ─────────────────────────────────────────────────────────────

async function getSurgeryTypes(req, res, next) {
  try {
    const data = await service.getAllSurgeryTypes();
    success(res, data);
  } catch (err) { next(err); }
}

async function createSurgeryType(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createSurgeryType({ name });
    success(res, data, 'Surgery Type created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Surgery Type already exists');
    next(err);
  }
}

async function updateSurgeryType(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateSurgeryType(req.params.id, { name });
    success(res, data, 'Surgery Type updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Surgery Type already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Surgery Type not found');
    next(err);
  }
}

async function deleteSurgeryType(req, res, next) {
  try {
    await service.deleteSurgeryType(req.params.id);
    success(res, null, 'Surgery Type deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Surgery Type not found');
    if (err.code === 'P2003') return fail(res, 409, 'Cannot delete — Surgery Type is linked to existing records');
    next(err);
  }
}

// ─── Symptom ────────────────────────────────────────────────────────────────

async function getSymptoms(req, res, next) {
  try {
    const data = await service.getAllSymptoms();
    success(res, data);
  } catch (err) { next(err); }
}

async function createSymptom(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createSymptom({ name });
    success(res, data, 'Symptom created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Symptom already exists');
    next(err);
  }
}

async function updateSymptom(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateSymptom(req.params.id, { name });
    success(res, data, 'Symptom updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Symptom already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Symptom not found');
    next(err);
  }
}

async function deleteSymptom(req, res, next) {
  try {
    await service.deleteSymptom(req.params.id);
    success(res, null, 'Symptom deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Symptom not found');
    if (err.code === 'P2003') return fail(res, 409, 'Cannot delete — Symptom is linked to existing records');
    next(err);
  }
}

// ─── Disease ────────────────────────────────────────────────────────────────

async function getDiseases(req, res, next) {
  try {
    const data = await service.getAllDiseases();
    success(res, data);
  } catch (err) { next(err); }
}

async function createDisease(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createDisease({ name });
    success(res, data, 'Disease created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Disease already exists');
    next(err);
  }
}

async function updateDisease(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateDisease(req.params.id, { name });
    success(res, data, 'Disease updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Disease already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Disease not found');
    next(err);
  }
}

async function deleteDisease(req, res, next) {
  try {
    await service.deleteDisease(req.params.id);
    success(res, null, 'Disease deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Disease not found');
    if (err.code === 'P2003') return fail(res, 409, 'Cannot delete — Disease is linked to existing records');
    next(err);
  }
}

// ─── Document Type ────────────────────────────────────────────────────────────

async function getDocumentTypes(req, res, next) {
  try {
    const data = await service.getAllDocumentTypes();
    success(res, data);
  } catch (err) { next(err); }
}

async function createDocumentType(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createDocumentType({ name });
    success(res, data, 'Document Type created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Document Type already exists');
    next(err);
  }
}

async function updateDocumentType(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateDocumentType(req.params.id, { name });
    success(res, data, 'Document Type updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Document Type already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Document Type not found');
    next(err);
  }
}

async function deleteDocumentType(req, res, next) {
  try {
    await service.deleteDocumentType(req.params.id);
    success(res, null, 'Document Type deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Document Type not found');
    if (err.code === 'P2003') return fail(res, 409, 'Cannot delete — Document Type is linked to existing records');
    next(err);
  }
}

// ─── Discharge Type ───────────────────────────────────────────────────────────

async function getDischargeTypes(req, res, next) {
  try {
    const data = await service.getAllDischargeTypes();
    success(res, data);
  } catch (err) { next(err); }
}

async function createDischargeType(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createDischargeType({ name });
    success(res, data, 'Discharge Type created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Discharge Type already exists');
    next(err);
  }
}

async function updateDischargeType(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateDischargeType(req.params.id, { name });
    success(res, data, 'Discharge Type updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Discharge Type already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Discharge Type not found');
    next(err);
  }
}

async function deleteDischargeType(req, res, next) {
  try {
    await service.deleteDischargeType(req.params.id);
    success(res, null, 'Discharge Type deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Discharge Type not found');
    if (err.code === 'P2003') return fail(res, 409, 'Cannot delete — Discharge Type is linked to existing records');
    next(err);
  }
}

async function getShifts(req, res, next) {
  try {
    const data = await service.getAllShifts();
    success(res, data);
  } catch (err) { next(err); }
}

async function createShift(req, res, next) {
  try {
    const { name, fromTime, toTime } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    if (!fromTime || !toTime) return fail(res, 400, 'From/To time is required');
    const data = await service.createShift({ name, fromTime, toTime });
    success(res, data, 'Shift created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Shift already exists');
    next(err);
  }
}

async function updateShift(req, res, next) {
  try {
    const { name, fromTime, toTime } = req.body;
    const data = await service.updateShift(req.params.id, { name, fromTime, toTime });
    success(res, data, 'Shift updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Shift already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Shift not found');
    next(err);
  }
}

async function deleteShift(req, res, next) {
  try {
    await service.deleteShift(req.params.id);
    success(res, null, 'Shift deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Shift not found');
    next(err);
  }
}

// ─── Credit Card Surcharge Parameter ──────────────────────────────────────────

async function getCcConfig(req, res, next) {
  try {
    const data = await service.getCcConfig();
    success(res, data);
  } catch (err) { next(err); }
}

async function updateCcConfig(req, res, next) {
  try {
    const { percentage, minAmount } = req.body;
    const data = await service.updateCcConfig({ percentage, minAmount });
    success(res, data, 'Credit Card parameter updated');
  } catch (err) { next(err); }
}

// ─── Upload Patient Document ──────────────────────────────────────────────────

async function searchAdmissionsForDocuments(req, res, next) {
  try {
    success(res, await service.searchAdmissionsForDocuments(req.query.q));
  } catch (err) { next(err); }
}

async function getPatientDocuments(req, res, next) {
  try {
    success(res, await service.getPatientDocuments(req.params.admissionId));
  } catch (err) { next(err); }
}

async function uploadPatientDocument(req, res, next) {
  try {
    if (!req.file) return fail(res, 400, 'File is required');
    const { admissionId, documentTypeId, uploadedBy } = req.body;
    if (!admissionId) return fail(res, 400, 'Admission is required');
    const data = await service.createPatientDocument({
      admissionId,
      documentTypeId,
      uploadedBy,
      fileName: req.file.originalname,
      filePath: `patient-documents/${req.file.filename}`,
      mimeType: req.file.mimetype,
      fileSize: req.file.size,
    });
    success(res, data, 'Document uploaded');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

async function getPatientDocumentsReport(req, res, next) {
  try {
    const { dateFrom, dateTo, q, documentTypeId } = req.query;
    success(res, await service.getPatientDocumentsReport({ dateFrom, dateTo, q, documentTypeId }));
  } catch (err) { next(err); }
}

// ─── Provisional Bill ─────────────────────────────────────────────────────────

async function getProvisionalBillDetail(req, res, next) {
  try {
    success(res, await service.getProvisionalBillDetail(req.params.admissionId));
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

async function setPharmacyBillExcluded(req, res, next) {
  try {
    const { excluded } = req.body;
    const data = await service.setPharmacyBillExcluded(req.params.admissionId, !!excluded);
    success(res, data, 'Updated');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

async function setDiagnosticBillExcluded(req, res, next) {
  try {
    const { excluded } = req.body;
    const data = await service.setDiagnosticBillExcluded(req.params.admissionId, !!excluded);
    success(res, data, 'Updated');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

async function updateWardHistoryRate(req, res, next) {
  try {
    const { enteredAt, rate } = req.body;
    const data = await service.updateWardHistoryRate(req.params.admissionId, enteredAt, rate);
    success(res, data, 'Ward rate updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addProvisionalBillItem(req, res, next) {
  try {
    const { roomCategoryId, billHeadId, qty, rate, remarks, patientType } = req.body;
    const data = await service.addProvisionalBillItem(req.params.admissionId, { roomCategoryId, billHeadId, qty, rate, remarks, patientType });
    success(res, data, 'Row added');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

async function addProvisionalBillItemFromVisit(req, res, next) {
  try {
    const { opdVisitId, amount } = req.body;
    const data = await service.addProvisionalBillItemFromVisit(req.params.admissionId, opdVisitId, amount);
    success(res, data, 'Slip added to the Provisional Bill');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deleteProvisionalBillItem(req, res, next) {
  try {
    await service.deleteProvisionalBillItem(req.params.itemId);
    success(res, null, 'Row deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Row not found');
    next(err);
  }
}

async function updateProvisionalBillItem(req, res, next) {
  try {
    const { roomCategoryId, billHeadId, qty, rate, remarks, patientType } = req.body;
    const data = await service.updateProvisionalBillItem(req.params.itemId, { roomCategoryId, billHeadId, qty, rate, remarks, patientType });
    success(res, data, 'Row updated');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    if (err.code === 'P2025') return fail(res, 404, 'Row not found');
    next(err);
  }
}

async function updateProvisionalBillHeader(req, res, next) {
  try {
    const { surgery, surgeryTypeId, dischargeTypeId } = req.body;
    const data = await service.updateProvisionalBillHeader(req.params.admissionId, { surgery, surgeryTypeId, dischargeTypeId });
    success(res, data, 'Updated');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

// ─── Pharmacy Stores ───────────────────────────────────────────────────────────

async function getPharmacyStores(req, res, next) {
  try { success(res, await service.getPharmacyStores()); } catch (err) { next(err); }
}

async function createPharmacyStore(req, res, next) {
  try {
    if (!req.body.name?.trim()) return fail(res, 400, 'Store name is required');
    success(res, await service.createPharmacyStore(req.body), 'Store added');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'This store name already exists');
    next(err);
  }
}

async function updatePharmacyStore(req, res, next) {
  try {
    success(res, await service.updatePharmacyStore(req.params.id, req.body), 'Store updated');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Store not found');
    if (err.code === 'P2002') return fail(res, 409, 'This store name already exists');
    next(err);
  }
}

async function deletePharmacyStore(req, res, next) {
  try {
    await service.deletePharmacyStore(req.params.id);
    success(res, null, 'Store deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    if (err.code === 'P2025') return fail(res, 404, 'Store not found');
    next(err);
  }
}

// ─── Provisional Bill > Pharmacy > Outside Hospital Store items ───────────────

async function listProvisionalPharmacyItems(req, res, next) {
  try { success(res, await service.listProvisionalPharmacyItems(req.params.admissionId)); } catch (err) { next(err); }
}

async function addProvisionalPharmacyItem(req, res, next) {
  try {
    const data = await service.addProvisionalPharmacyItem(req.params.admissionId, req.body);
    success(res, data, 'Medicine added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deleteProvisionalPharmacyItem(req, res, next) {
  try {
    await service.deleteProvisionalPharmacyItem(req.params.itemId);
    success(res, null, 'Row deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Row not found');
    next(err);
  }
}

// ─── Discharge and Refund ────────────────────────────────────────────────────

async function searchAdmissionsForDischargeRefund(req, res, next) {
  try {
    success(res, await service.searchAdmissionsForDischargeRefund(req.query.q, req.query.category));
  } catch (err) {
    next(err);
  }
}

async function getDischargeBillDetail(req, res, next) {
  try {
    const data = await service.getDischargeBillDetail(req.params.admissionId);
    // Whether this file's month is open for Discharge and Refund / Distribution.
    data.monthLock = await monthLock.lockStateOf(data.admission);
    success(res, data);
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

async function getDoctorSubDeptsForDepartment(req, res, next) {
  try {
    const { doctorId, departmentId } = req.query;
    success(res, await service.getDoctorSubDeptsForDepartment(doctorId, departmentId));
  } catch (err) {
    next(err);
  }
}

async function addDischargeBillItem(req, res, next) {
  try {
    const { billHeadId, doctorId, subDeptId, amount } = req.body;
    await monthLock.assertOpen({ admissionId: req.params.admissionId });
    const data = await service.addDischargeBillItem(req.params.admissionId, { billHeadId, doctorId, subDeptId, amount });
    success(res, data, 'Row added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updateDischargeBillItem(req, res, next) {
  try {
    const { amount } = req.body;
    await monthLock.assertOpen({ itemId: req.params.itemId });
    const data = await service.updateDischargeBillItem(req.params.itemId, { amount });
    success(res, data, 'Row updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deleteDischargeBillItem(req, res, next) {
  try {
    await monthLock.assertOpen({ itemId: req.params.itemId });
    await service.deleteDischargeBillItem(req.params.itemId);
    success(res, null, 'Row deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Row not found');
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function finalizeDischarge(req, res, next) {
  try {
    const { discountAmount, otherIncome, cashPending, changedBy, closingDate } = req.body;
    // Discharge and Refund / Distribution / Panel Billing's file close: only
    // a file of its module's open month (File & Month Status).
    await monthLock.assertOpen({ admissionId: req.params.admissionId });
    const data = await service.finalizeDischarge(req.params.admissionId, { discountAmount, otherIncome: !!otherIncome, cashPending: !!cashPending, changedBy, closingDate });
    success(res, data, 'File closed');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    if (err.status === 400) return fail(res, 400, err.message);
    if (err.status === 403) return fail(res, 403, err.message);
    next(err);
  }
}

// ─── Staff Category ───────────────────────────────────────────────────────────

async function getStaffCategories(req, res, next) {
  try {
    const data = await service.getAllStaffCategories();
    success(res, data);
  } catch (err) { next(err); }
}

async function createStaffCategory(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createStaffCategory({ name });
    success(res, data, 'Staff Category created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Staff Category already exists');
    next(err);
  }
}

async function updateStaffCategory(req, res, next) {
  try {
    const { name } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateStaffCategory(req.params.id, { name });
    success(res, data, 'Staff Category updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Staff Category already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Staff Category not found');
    next(err);
  }
}

async function deleteStaffCategory(req, res, next) {
  try {
    await service.deleteStaffCategory(req.params.id);
    success(res, null, 'Staff Category deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Staff Category not found');
    next(err);
  }
}

// ─── Doctor ───────────────────────────────────────────────────────────────────

async function getDoctors(req, res, next) {
  try {
    const data = await service.getAllDoctors({ minimal: req.query.minimal === 'true' });
    success(res, data);
  } catch (err) { next(err); }
}

async function createDoctor(req, res, next) {
  try {
    const { code, name, speciality, qualification, staffCategoryId, status, consultantDays, administrativeExpenseEnabled, administrativeExpenseRate, adminExpenseDepartments, antenatalRate, subDepts } = req.body;
    if (!code?.trim()) return fail(res, 400, 'Code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createDoctor({ code, name, speciality, qualification, staffCategoryId, status, consultantDays, administrativeExpenseEnabled, administrativeExpenseRate, adminExpenseDepartments, antenatalRate, subDepts });
    success(res, data, 'Doctor created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Doctor code already exists');
    next(err);
  }
}

async function updateDoctor(req, res, next) {
  try {
    const { code, name, speciality, qualification, staffCategoryId, status, consultantDays, administrativeExpenseEnabled, administrativeExpenseRate, adminExpenseDepartments, antenatalRate, subDepts } = req.body;
    if (!code?.trim()) return fail(res, 400, 'Code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateDoctor(req.params.id, { code, name, speciality, qualification, staffCategoryId, status, consultantDays, administrativeExpenseEnabled, administrativeExpenseRate, adminExpenseDepartments, antenatalRate, subDepts });
    success(res, data, 'Doctor updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Doctor code already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Doctor not found');
    next(err);
  }
}

async function updateDoctorAntenatalRate(req, res, next) {
  try {
    const data = await service.updateDoctorAntenatalRate(req.params.id, req.body.antenatalRate);
    success(res, data, 'Antenatal rate updated');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Doctor not found');
    next(err);
  }
}

async function deleteDoctor(req, res, next) {
  try {
    await service.deleteDoctor(req.params.id);
    success(res, null, 'Doctor deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Doctor not found');
    if (err.code === 'P2003') return fail(res, 409, 'Cannot delete doctor — they have existing OPD visit records');
    next(err);
  }
}

// ─── OPD ─────────────────────────────────────────────────────────────────────

async function getAvailableDoctors(req, res, next) {
  try {
    const { day, time, onCall, departmentName } = req.query;
    const data = await service.getAvailableDoctors({
      day: day || '',
      time: time || '',
      onCall: onCall === 'true',
      departmentName: departmentName || '',
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getNextSerialNo(req, res, next) {
  try {
    const data = await service.getNextSerialNo();
    success(res, { serialNo: data });
  } catch (err) { next(err); }
}

async function getNextMrNo(req, res, next) {
  try {
    const data = await service.getNextMrNo();
    success(res, { mrNo: data });
  } catch (err) { next(err); }
}

async function searchEmployees(req, res, next) {
  try {
    const data = await service.searchEmployees(req.query.q);
    success(res, data);
  } catch (err) { next(err); }
}

async function createOpdVisit(req, res, next) {
  try {
    // Slip # may be blank — the server gives the next number (auto numbering).
    const { patientName } = req.body;
    if (!patientName?.trim()) return fail(res, 400, 'Patient Name is required');
    const data = await service.createOpdVisit(req.body, await actorOf(req));
    success(res, data, 'OPD Visit saved');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Serial No already exists');
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getOpdVisits(req, res, next) {
  try {
    const data = await service.getOpdVisits();
    success(res, data);
  } catch (err) { next(err); }
}

// ─── Room Category ────────────────────────────────────────────────────────────

async function getRoomCategories(req, res, next) {
  try {
    const data = await service.getAllRoomCategories();
    success(res, data);
  } catch (err) { next(err); }
}

async function createRoomCategory(req, res, next) {
  try {
    const { code, name, rate, autoReleaseEnabled } = req.body;
    if (!code?.trim()) return fail(res, 400, 'Code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createRoomCategory({ code, name, rate, autoReleaseEnabled });
    success(res, data, 'Room Category created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Code or Name already exists');
    next(err);
  }
}

async function updateRoomCategory(req, res, next) {
  try {
    const { code, name, rate, autoReleaseEnabled } = req.body;
    if (!code?.trim()) return fail(res, 400, 'Code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updateRoomCategory(req.params.id, { code, name, rate, autoReleaseEnabled });
    success(res, data, 'Room Category updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Code or Name already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Room Category not found');
    next(err);
  }
}

async function deleteRoomCategory(req, res, next) {
  try {
    await service.deleteRoomCategory(req.params.id);
    success(res, null, 'Room Category deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Room Category not found');
    next(err);
  }
}

// ─── Bed ──────────────────────────────────────────────────────────────────────

async function getBeds(req, res, next) {
  try {
    const data = await service.getAllBeds();
    success(res, data);
  } catch (err) { next(err); }
}

async function createBed(req, res, next) {
  try {
    const { name, roomCategoryId } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Bed name is required');
    if (!roomCategoryId) return fail(res, 400, 'Room Category is required');
    const data = await service.createBed({ name, roomCategoryId });
    success(res, data, 'Bed created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Bed already exists in this room category');
    if (err.code === 'P2003') return fail(res, 404, 'Room Category not found');
    next(err);
  }
}

async function updateBed(req, res, next) {
  try {
    const { name, roomCategoryId } = req.body;
    if (!name?.trim()) return fail(res, 400, 'Bed name is required');
    if (!roomCategoryId) return fail(res, 400, 'Room Category is required');
    const data = await service.updateBed(req.params.id, { name, roomCategoryId });
    success(res, data, 'Bed updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Bed already exists in this room category');
    if (err.code === 'P2025') return fail(res, 404, 'Bed not found');
    next(err);
  }
}

async function deleteBed(req, res, next) {
  try {
    await service.deleteBed(req.params.id);
    success(res, null, 'Bed deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Bed not found');
    next(err);
  }
}

// ─── Bill Head ────────────────────────────────────────────────────────────────

async function getBillHeads(req, res, next) {
  try { success(res, await service.getAllBillHeads()); } catch (err) { next(err); }
}

async function saveBillHeadPrintOrder(req, res, next) {
  try {
    success(res, await service.saveBillHeadPrintOrder(req.body?.ids), 'Print order saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getBillHead(req, res, next) {
  try {
    const data = await service.getBillHeadById(req.params.id);
    if (!data) return fail(res, 404, 'Bill Head not found');
    success(res, data);
  } catch (err) { next(err); }
}

async function createBillHead(req, res, next) {
  try {
    const { headCode } = req.body;
    if (!headCode?.trim()) return fail(res, 400, 'Head Code is required');
    const data = await service.createBillHead(req.body);
    success(res, data, 'Bill Head created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Head Code already exists');
    next(err);
  }
}

async function updateBillHead(req, res, next) {
  try {
    const { headCode } = req.body;
    if (!headCode?.trim()) return fail(res, 400, 'Head Code is required');
    const data = await service.updateBillHead(req.params.id, req.body);
    success(res, data, 'Bill Head updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Head Code already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Bill Head not found');
    next(err);
  }
}

async function deleteBillHead(req, res, next) {
  try {
    await service.deleteBillHead(req.params.id);
    success(res, null, 'Bill Head deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Bill Head not found');
    next(err);
  }
}

// ─── Panel Company ────────────────────────────────────────────────────────────

async function getPanelCompanies(req, res, next) {
  try { success(res, await service.getAllPanelCompanies()); } catch (err) { next(err); }
}

async function getPanelCompany(req, res, next) {
  try {
    const data = await service.getPanelCompanyById(req.params.id);
    if (!data) return fail(res, 404, 'Panel Company not found');
    success(res, data);
  } catch (err) { next(err); }
}

async function createPanelCompany(req, res, next) {
  try {
    const { code, name } = req.body;
    if (!code?.trim()) return fail(res, 400, 'Code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createPanelCompany(req.body);
    success(res, data, 'Panel Company created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Code already exists');
    next(err);
  }
}

async function updatePanelCompany(req, res, next) {
  try {
    const { code, name } = req.body;
    if (!code?.trim()) return fail(res, 400, 'Code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updatePanelCompany(req.params.id, req.body);
    success(res, data, 'Panel Company updated');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Code already exists');
    if (err.code === 'P2025') return fail(res, 404, 'Panel Company not found');
    next(err);
  }
}

async function deletePanelCompany(req, res, next) {
  try {
    await service.deletePanelCompany(req.params.id);
    success(res, null, 'Panel Company deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Panel Company not found');
    next(err);
  }
}

// ─── Clinic > Parameters > Update Rates ────────────────────────────────────────
async function getPanelRateCard(req, res, next) {
  try {
    const data = await service.getPanelRateCard(req.params.id);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function savePanelRateCard(req, res, next) {
  try {
    const { subDeptRates, wardRates, doctorRates } = req.body || {};
    const data = await service.savePanelRateCard(req.params.id, { subDeptRates, wardRates, doctorRates });
    success(res, data, 'Rates updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Panel Employees ──────────────────────────────────────────────────────────

async function getPanelEmployees(req, res, next) {
  try {
    const data = await service.getAllPanelEmployees();
    success(res, data);
  } catch (err) { next(err); }
}

async function getPanelEmployee(req, res, next) {
  try {
    const data = await service.getPanelEmployeeById(req.params.id);
    if (!data) return fail(res, 404, 'Panel Employee not found');
    success(res, data);
  } catch (err) { next(err); }
}

async function createPanelEmployee(req, res, next) {
  try {
    const { companyId, empCode, name } = req.body;
    if (!companyId) return fail(res, 400, 'Company is required');
    if (!empCode?.trim()) return fail(res, 400, 'Employee code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.createPanelEmployee(req.body);
    success(res, data, 'Panel Employee created');
  } catch (err) {
    if (err.code === 'P2002') return fail(res, 409, 'Employee code already exists');
    next(err);
  }
}

async function updatePanelEmployee(req, res, next) {
  try {
    const { companyId, empCode, name } = req.body;
    if (!companyId) return fail(res, 400, 'Company is required');
    if (!empCode?.trim()) return fail(res, 400, 'Employee code is required');
    if (!name?.trim()) return fail(res, 400, 'Name is required');
    const data = await service.updatePanelEmployee(req.params.id, req.body);
    success(res, data, 'Panel Employee updated');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Panel Employee not found');
    if (err.code === 'P2002') return fail(res, 409, 'Employee code already exists');
    next(err);
  }
}

async function deletePanelEmployee(req, res, next) {
  try {
    await service.deletePanelEmployee(req.params.id);
    success(res, null, 'Panel Employee deleted');
  } catch (err) {
    if (err.code === 'P2025') return fail(res, 404, 'Panel Employee not found');
    next(err);
  }
}

// ─── Antenatal ────────────────────────────────────────────────────────────────

async function createAntenatal(req, res, next) {
  try {
    const { patientName } = req.body;
    if (!patientName?.trim()) return fail(res, 400, 'Patient Name is required');
    const data = await service.createAntenatal(req.body, await actorOf(req));
    success(res, data, 'Antenatal registration saved');
  } catch (err) { next(err); }
}

async function getAntenatalList(req, res, next) {
  try {
    success(res, await service.getAntenatalList());
  } catch (err) { next(err); }
}

async function getAntenatalByNo(req, res, next) {
  try {
    const record = await service.getAntenatalByNo(req.params.no);
    if (!record) return fail(res, 404, 'No antenatal found');
    success(res, record);
  } catch (err) { next(err); }
}

async function getAntenatalReport(req, res, next) {
  try {
    const { fromDate, toDate, dateField, doctorId } = req.query;
    const data = await service.getAntenatalReport({ fromDate, toDate, dateField, doctorId });
    success(res, data);
  } catch (err) { next(err); }
}

async function getOpdPatientByMrNo(req, res, next) {
  try {
    const record = await service.getOpdPatientByMrNo(req.params.mrNo);
    if (!record) return fail(res, 404, 'No patient found with this MR number');
    success(res, record);
  } catch (err) { next(err); }
}

async function getOpdPatientsByPhone(req, res, next) {
  try {
    const records = await service.getOpdPatientsByPhone(req.params.phone);
    success(res, records);
  } catch (err) { next(err); }
}

async function getOpdVisitBySerial(req, res, next) {
  try {
    const record = await service.getOpdVisitBySerial(req.params.serialNo);
    if (!record) return fail(res, 404, 'No OPD visit found with this slip number');
    success(res, record);
  } catch (err) { next(err); }
}

async function searchOpdVisitsForAdmission(req, res, next) {
  try {
    success(res, await service.searchOpdVisitsForAdmission(req.query.q));
  } catch (err) { next(err); }
}

async function getAdmissions(req, res, next) {
  try {
    success(res, await service.getAdmissions());
  } catch (err) { next(err); }
}

async function getAdmissionByNumber(req, res, next) {
  try {
    const data = await service.getAdmissionByNumber(req.params.admissionNo);
    if (!data) return fail(res, 404, 'No record found for this Admission #');
    success(res, data);
  } catch (err) { next(err); }
}

async function searchAdmissionsForReceiving(req, res, next) {
  try { success(res, await service.searchAdmissionsForReceiving(req.query.q, { surgeryOnly: req.query.surgeryOnly === '1', panelOnly: req.query.panelOnly === '1', page: req.query.page, pageSize: req.query.pageSize })); } catch (err) { next(err); }
}

async function getAdmissionForReceiving(req, res, next) {
  try {
    const data = await service.getAdmissionForReceiving(req.params.admissionNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addAdmissionPayment(req, res, next) {
  try {
    const { serialNo, amount, paymentType, receivedBy, confirmNotDuplicate, backDate } = req.body;
    const data = await service.addAdmissionPayment(req.params.admissionId, { serialNo, amount, paymentType, receivedBy, confirmNotDuplicate: !!confirmNotDuplicate, backDate, actor: await actorOf(req) });
    success(res, data, 'Payment received');
  } catch (err) {
    // POSSIBLE_DUPLICATE_RECEIPT — the screen asks, then resends with confirmNotDuplicate
    if (err.code === 'POSSIBLE_DUPLICATE_RECEIPT') return res.status(409).json({ ok: false, message: err.message, code: err.code, twinSerialNo: err.twinSerialNo });
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getAdmissionPaymentForPrint(req, res, next) {
  try {
    const data = await service.getAdmissionPaymentForPrint(req.params.id);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getAdmissionForDiscountRefund(req, res, next) {
  try {
    const data = await service.getAdmissionForDiscountRefund(req.params.admissionNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelAdmissionBilling(req, res, next) {
  try {
    const data = req.query.report === '1'
      ? await service.getPanelAdmissionBillingForReport(req.params.admissionNo)
      : await service.getPanelAdmissionBilling(req.params.admissionNo);
    // File & Month Status (owner, 2026-12-18): the screen shows the file's
    // month state and goes read-only when its month is locked.
    if (data?.admission?.id) data.monthLock = await monthLock.lockStateOfId(data.admission.id);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelDummyDischargeCert(req, res, next) {
  try {
    success(res, await service.getPanelDummyDischargeCert(req.params.admissionNo));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function savePanelDummyDischargeCert(req, res, next) {
  try {
    const { userName, ...data } = req.body || {};
    success(res, await service.savePanelDummyDischargeCert(req.params.admissionNo, data, { userName }), 'Saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updatePanelBillingItem(req, res, next) {
  try {
    const { qty, rate, date, remarks, dosage } = req.body;
    await monthLock.assertOpen({ panelItemId: req.params.itemId });
    const data = await service.updatePanelBillingItem(req.params.itemId, { qty, rate, date, remarks, dosage });
    success(res, data, 'Row updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function setPanelBillingParty(req, res, next) {
  try {
    const { panelCompanyId, panelEmployeeId } = req.body;
    if (req.params.sourceType !== 'opd') await monthLock.assertOpen({ admissionId: req.params.id });
    success(res, await service.setPanelBillingParty(req.params.sourceType, req.params.id, { panelCompanyId, panelEmployeeId }), 'Updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updatePanelBillingHeader(req, res, next) {
  try {
    const { admitDate, dischargeDate, patientName, consultantName, diagnosis, snoSeq, entitledFor, billDate } = req.body;
    await monthLock.assertOpen({ admissionId: req.params.admissionId });
    const data = await service.updatePanelBillingHeader(req.params.admissionId, { admitDate, dischargeDate, patientName, consultantName, diagnosis, snoSeq, entitledFor, billDate });
    success(res, data, 'Header updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addPanelBillingItem(req, res, next) {
  try {
    const { description, qty, rate, date, remarks, mergeInto, dosage } = req.body;
    await monthLock.assertOpen({ admissionId: req.params.admissionId });
    const data = await service.addPanelBillingItem(req.params.admissionId, { description, qty, rate, date, remarks, mergeInto, dosage });
    success(res, data, 'Row added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function overrideLiveDetailItem(req, res, next) {
  try {
    const { liveId, mergeInto, description, qty, rate, date, dosage, originalAmount } = req.body;
    await monthLock.assertOpen({ admissionId: req.params.admissionId });
    const data = await service.overrideLiveDetailItem(req.params.admissionId, liveId, { mergeInto, description, qty, rate, date, dosage, originalAmount });
    success(res, data, 'Row updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function excludeLiveDetailItem(req, res, next) {
  try {
    const { liveId, mergeInto, originalAmount } = req.body;
    await monthLock.assertOpen({ admissionId: req.params.admissionId });
    const data = await service.excludeLiveDetailItem(req.params.admissionId, liveId, { mergeInto, originalAmount });
    success(res, data, 'Row deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deletePanelBillingItem(req, res, next) {
  try {
    await monthLock.assertOpen({ panelItemId: req.params.itemId });
    const data = await service.deletePanelBillingItem(req.params.itemId);
    success(res, data, 'Row deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addPanelBillingItemsBulk(req, res, next) {
  try {
    await monthLock.assertOpen({ admissionId: req.params.admissionId });
    const data = await service.addPanelBillingItemsBulk(req.params.admissionId, req.body.items);
    success(res, data, 'Rows added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Panels > Transaction > Billing — OPD (Slip #) side ────────────────────────
async function searchPanelOpdVisits(req, res, next) {
  try {
    success(res, await service.searchPanelOpdVisits(req.query.q, { billing: req.query.billing === '1' }));
  } catch (err) { next(err); }
}

async function getPanelOpdVisitBilling(req, res, next) {
  try {
    const data = await service.getPanelOpdVisitBilling(req.params.serialNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updatePanelOpdBillingItem(req, res, next) {
  try {
    const { qty, rate, date, remarks, dosage } = req.body;
    const data = await service.updatePanelOpdBillingItem(req.params.itemId, { qty, rate, date, remarks, dosage });
    success(res, data, 'Row updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updatePanelOpdBillingHeader(req, res, next) {
  try {
    const { admitDate, dischargeDate, patientName, consultantName, diagnosis, snoSeq, entitledFor, billDate } = req.body;
    const data = await service.updatePanelOpdBillingHeader(req.params.opdVisitId, { admitDate, dischargeDate, patientName, consultantName, diagnosis, snoSeq, entitledFor, billDate });
    success(res, data, 'Header updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function closePanelOpdBilling(req, res, next) {
  try {
    const data = await service.closePanelOpdBilling(req.params.opdVisitId, { closedBy: req.body?.closedBy });
    success(res, data, 'Bill saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function overridePanelOpdLiveDetailItem(req, res, next) {
  try {
    const { liveId, mergeInto, description, qty, rate, date, dosage } = req.body;
    const data = await service.overridePanelOpdLiveDetailItem(req.params.opdVisitId, liveId, { mergeInto, description, qty, rate, date, dosage });
    success(res, data, 'Row updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function excludePanelOpdLiveDetailItem(req, res, next) {
  try {
    const { liveId, mergeInto } = req.body;
    const data = await service.excludePanelOpdLiveDetailItem(req.params.opdVisitId, liveId, { mergeInto });
    success(res, data, 'Row deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addPanelOpdBillingItem(req, res, next) {
  try {
    const { description, qty, rate, date, remarks, mergeInto, dosage } = req.body;
    const data = await service.addPanelOpdBillingItem(req.params.opdVisitId, { description, qty, rate, date, remarks, mergeInto, dosage });
    success(res, data, 'Row added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deletePanelOpdBillingItem(req, res, next) {
  try {
    const data = await service.deletePanelOpdBillingItem(req.params.itemId);
    success(res, data, 'Row deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addPanelOpdBillingItemsBulk(req, res, next) {
  try {
    const data = await service.addPanelOpdBillingItemsBulk(req.params.opdVisitId, req.body.items);
    success(res, data, 'Rows added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelBillHeads(req, res, next) {
  try {
    success(res, await service.getPanelBillHeads());
  } catch (err) { next(err); }
}

async function searchPanelBillHeads(req, res, next) {
  try {
    success(res, await service.searchPanelBillHeads(req.query.q));
  } catch (err) { next(err); }
}

async function createPanelBillHead(req, res, next) {
  try {
    const { description, kind } = req.body;
    const data = await service.createPanelBillHead({ description, kind });
    success(res, data, 'Head created');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updatePanelBillHead(req, res, next) {
  try {
    const { description, status } = req.body;
    const data = await service.updatePanelBillHead(req.params.id, { description, status });
    success(res, data, 'Head updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deletePanelBillHead(req, res, next) {
  try {
    const data = await service.deletePanelBillHead(req.params.id);
    success(res, data, 'Head deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addPanelBillHeadItem(req, res, next) {
  try {
    const { medicine, rate } = req.body;
    const data = await service.addPanelBillHeadItem(req.params.headId, { medicine, rate });
    success(res, data, 'Medicine added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deletePanelBillHeadItem(req, res, next) {
  try {
    const data = await service.deletePanelBillHeadItem(req.params.itemId);
    success(res, data, 'Medicine removed');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function addAdmissionDiscountRefund(req, res, next) {
  try {
    const { billAmount, receivedAmount, discountAmount, discountType, permissionBy, netBalance, refundAmount, createdByUserId, createdByName, voucherDate } = req.body;
    // First create the record (without voucher numbers yet)
    const data = await service.addAdmissionDiscountRefund(req.params.admissionId, {
      billAmount, receivedAmount, discountAmount, discountType, permissionBy, netBalance, refundAmount, createdByUserId, createdByName,
    });
    // Auto Voucher Expense — for both Refund and Discount amounts. Refund is
    // cash going back out; Discount is a waiver that still needs an accounts
    // entry so it shows up in the books. Neither blocks the save above if
    // the voucher creation fails — see tryCreate* helpers.
    const entityType = refundVoucherSvc.entityTypeFromPatientCategory(data.admission.patientCategory);

    // Refund → Pending Draft (Day Close posts it, one line per day for all
    // admission refunds); Discount still posts its voucher straight away.
    if (Number(refundAmount) > 0) {
      const result = await refundVoucherSvc.tryCreateRefundDraft({
        entityType, kind: 'admission', ref: data.admission.admissionNo,
        payeeName: data.admission.patientName,
        amount: Number(refundAmount),
        voucherDate, createdByUserId: draftUserIdOf(req, createdByUserId), createdByName,
      });
      if (result.drafted) data.voucherDrafted = true;
      else if (result.warning) data.voucherWarning = result.warning;
    }

    // Only the NEW part of the discount (over the previous entry's discount)
    // gets a voucher — the field is pre-filled with the existing discount.
    const discountIncrease = Math.round(((Number(discountAmount) || 0) - (Number(data.previousDiscount) || 0)) * 100) / 100;
    if (discountIncrease > 0) {
      const result = await refundVoucherSvc.tryCreateDiscountVoucher({
        entityType,
        payeeName: data.admission.patientName,
        amount: discountIncrease,
        particulars: `Admission Discount — ${data.admission.patientName} (${data.admission.admissionNo})`,
        voucherDate,
      });
      if (result.voucherNo) data.discountVoucherNo = result.voucherNo;
      else if (result.warning) data.discountVoucherWarning = result.warning;
    }

    // Patch voucher numbers back onto the saved record so history shows them
    if (data.voucherNo || data.discountVoucherNo) {
      await service.patchDiscountRefundVoucherNos(data.id, {
        voucherNo: data.voucherNo || null,
        discountVoucherNo: data.discountVoucherNo || null,
      });
    }

    success(res, data, 'Discount/Refund saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getDischargeCertificate(req, res, next) {
  try {
    const data = await service.getDischargeCertificate(req.params.admissionId);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function saveDischargeCertificate(req, res, next) {
  try {
    const {
      diagnosis, reasonOfDischarge, furtherTreatmentNeeded, medicinePrescribed,
      dischargeMedicine, followUp, medicalOfficer, createdByUserId, createdByName,
      dischargeDate,
    } = req.body;
    const data = await service.saveDischargeCertificate(req.params.admissionId, {
      diagnosis, reasonOfDischarge, furtherTreatmentNeeded, medicinePrescribed,
      dischargeMedicine, followUp, medicalOfficer, createdByUserId, createdByName,
      dischargeDate,
    });
    success(res, data, 'Discharge Certificate saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getDischargeCertificateReport(req, res, next) {
  try {
    const { fromDate, toDate } = req.query;
    const data = await service.getDischargeCertificateReport({ fromDate, toDate });
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getOtRegisterForAdmission(req, res, next) {
  try {
    const data = await service.getOtRegisterForAdmission(req.params.admissionNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function saveOtRegister(req, res, next) {
  try {
    const data = await service.saveOtRegister(req.params.admissionId, req.body);
    success(res, data, 'OT Register saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getOtRegisterReport(req, res, next) {
  try {
    const { fromDate, toDate, patientType, anaesthesiologistId, surgeonId, techId, surgeryTypeId, anaesthesiaType } = req.query;
    const data = await service.getOtRegisterReport({ fromDate, toDate, patientType, anaesthesiologistId, surgeonId, techId, surgeryTypeId, anaesthesiaType });
    success(res, data);
  } catch (err) { next(err); }
}

async function importOtRegister(req, res, next) {
  try {
    const data = await service.importOtRegister(req.body.rows);
    success(res, data, 'OT Register imported');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getBirthCertificateForAdmission(req, res, next) {
  try {
    const { sequenceNo } = req.query;
    const data = await service.getBirthCertificateForAdmission(req.params.admissionNo, sequenceNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function saveBirthCertificate(req, res, next) {
  try {
    const data = await service.saveBirthCertificate(req.params.admissionId, req.body);
    success(res, data, 'Birth Certificate saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getBirthCertificateReport(req, res, next) {
  try {
    const { fromDate, toDate } = req.query;
    const data = await service.getBirthCertificateReport({ fromDate, toDate });
    success(res, data);
  } catch (err) { next(err); }
}

async function importBirthCertificates(req, res, next) {
  try {
    const data = await service.importBirthCertificates(req.body.rows);
    success(res, data, 'Birth Certificates imported');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function searchSlipsForAppointment(req, res, next) {
  try {
    const data = await service.searchSlipsForAppointment({ q: req.query.q, fromDate: req.query.fromDate, toDate: req.query.toDate });
    success(res, data);
  } catch (err) { next(err); }
}

async function getAppointmentForSlip(req, res, next) {
  try {
    const data = await service.getAppointmentForSlip(req.params.slipNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function saveAppointment(req, res, next) {
  try {
    const data = await service.saveAppointment(req.body);
    success(res, data, 'Appointment saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getAppointmentReport(req, res, next) {
  try {
    const { dateType, date } = req.query;
    const data = await service.getAppointmentReport({ dateType, date });
    success(res, data);
  } catch (err) { next(err); }
}

async function createAdmission(req, res, next) {
  try {
    // Admission # / Slip # may be blank — the server gives the next numbers.
    if (!req.body.patientName?.trim()) return fail(res, 400, 'Patient Name is required');
    const data = await service.createAdmission(req.body, await actorOf(req));
    success(res, data, 'Admission saved');
  } catch (err) {
    // Belt-and-suspenders alongside the explicit pre-check in
    // service.createAdmission — this only fires if two saves for the same
    // admissionNo race past that check at the same instant.
    if (err.code === 'P2002') return fail(res, 409, req.body.admissionNo?.trim() ? `Admission # ${req.body.admissionNo} already exists` : 'This number was just saved by someone else — please Save again');
    next(err);
  }
}

async function getAdmissionFormPrintData(req, res, next) {
  try {
    success(res, await service.getAdmissionFormPrintData(req.params.admissionNo));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function checkAdmissionNoDuplicate(req, res, next) {
  try {
    success(res, await service.checkAdmissionNoDuplicate(req.query.admissionNo));
  } catch (err) { next(err); }
}

async function getAvailableBeds(req, res, next) {
  try {
    const { roomCategoryId, excludeAdmissionId } = req.query;
    if (!roomCategoryId) return success(res, []);
    success(res, await service.getAvailableBeds(roomCategoryId, excludeAdmissionId));
  } catch (err) { next(err); }
}

// ─── Admission Adjustment ────────────────────────────────────────────────────

async function searchAdmissionsForAdjustment(req, res, next) {
  try {
    success(res, await service.searchAdmissionsForAdjustment(req.query.q, req.query.entityType, req.query.includeDischarged === '1'));
  } catch (err) { next(err); }
}

async function searchAdmissionsForProvisionalBill(req, res, next) {
  try {
    success(res, await service.searchAdmissionsForProvisionalBill(req.query.q));
  } catch (err) { next(err); }
}

async function searchActiveAdmissionsForProvisionalBill(req, res, next) {
  try {
    success(res, await service.searchActiveAdmissionsForProvisionalBill(
      req.query.q,
      req.query.panelOnly === '1' || req.query.panelOnly === 'true',
      req.query.category,
      req.query.includeDischarged === '1',
    ));
  } catch (err) { next(err); }
}

async function searchPanelAdmissions(req, res, next) {
  try {
    success(res, await service.searchPanelAdmissions(req.query.q));
  } catch (err) { next(err); }
}

async function listPanelReprintAdmissions(req, res, next) {
  try {
    const { q, fromDate, toDate } = req.query;
    success(res, await service.listPanelReprintAdmissions({ q, fromDate, toDate }));
  } catch (err) { next(err); }
}

async function getPanelChequeSummary(req, res, next) {
  try {
    const { from, to } = req.query;
    success(res, await service.getPanelChequeSummary({ from, to }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelChequesReport(req, res, next) {
  try {
    const { status, from, to, panelCompanyId } = req.query;
    success(res, await service.getPanelChequesReport({ status, from, to, panelCompanyId }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelChequePostingReport(req, res, next) {
  try {
    const { from, to, basis } = req.query;
    success(res, await service.getPanelChequePostingReport({ from, to, basis }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function previewPanelChequeImport(req, res, next) {
  try {
    success(res, await service.previewPanelChequeImport(req.body.rows));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function confirmPanelChequeImport(req, res, next) {
  try {
    const { rows, companyNameMap } = req.body;
    const data = await service.confirmPanelChequeImport(rows, { companyNameMap });
    success(res, data, `${data.imported} admissions imported, ${data.updated} backfilled`);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function previewPanelMedicineIssuanceImport(req, res, next) {
  try {
    const { admissionNos, companyNames, totalRows, totalAmount } = req.body || {};
    success(res, await service.previewPanelMedicineIssuanceImport({ admissionNos, companyNames, totalRows, totalAmount }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function confirmPanelMedicineIssuanceImportBatch(req, res, next) {
  try {
    const { admissions, companyNameMap } = req.body || {};
    const data = await service.confirmPanelMedicineIssuanceImportBatch(admissions, { companyNameMap });
    success(res, data, `${data.imported} imported, ${data.refreshed} refreshed, ${data.itemsCreated} medicine rows`);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelMedicineIssuanceReport(req, res, next) {
  try {
    const { scopeMode, admissionNo, slipNo, dateType, fromDate, toDate, panelCompanyId, storeFilter, viewMode } = req.query;
    success(res, await service.getPanelMedicineIssuanceReport({ scopeMode, admissionNo, slipNo, dateType, fromDate, toDate, panelCompanyId, storeFilter, viewMode }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function previewPanelMedicineIssuanceTxnImport(req, res, next) {
  try {
    const { admissionNos, companyNames, totalRows, totalAmount } = req.body || {};
    success(res, await service.previewPanelMedicineIssuanceTxnImport({ admissionNos, companyNames, totalRows, totalAmount }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function confirmPanelMedicineIssuanceTxnImportBatch(req, res, next) {
  try {
    const { admissions, companyNameMap } = req.body || {};
    const data = await service.confirmPanelMedicineIssuanceTxnImportBatch(admissions, { companyNameMap });
    success(res, data, `${data.imported} imported, ${data.refreshed} refreshed, ${data.itemsCreated} medicine rows`);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelMedicineIssuanceTxnReport(req, res, next) {
  try {
    const { scopeMode, admissionNo, dateType, fromDate, toDate, storeFilter, viewMode } = req.query;
    success(res, await service.getPanelMedicineIssuanceTxnReport({ scopeMode, admissionNo, dateType, fromDate, toDate, storeFilter, viewMode }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function previewPanelAdmitReportImport(req, res, next) {
  try {
    const { admissionNos, companyNames, totalRows, totalAmount } = req.body || {};
    success(res, await service.previewPanelAdmitReportImport({ admissionNos, companyNames, totalRows, totalAmount }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function confirmPanelAdmitReportImportBatch(req, res, next) {
  try {
    const { admissions, companyNameMap } = req.body || {};
    const data = await service.confirmPanelAdmitReportImportBatch(admissions, { companyNameMap });
    success(res, data, `${data.imported} imported, ${data.refreshed} refreshed, ${data.deptsCreated} dept rows`);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Panels > Transaction > OPD Bill ─────────────────────────────────────────
const opdBillHandler = (fn) => async (req, res, next) => {
  try {
    success(res, await fn(req));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
};
const searchPanelOpdBills = opdBillHandler((req) => service.searchPanelOpdBills(req.query.q));
const openPanelOpdBill = opdBillHandler((req) => service.openPanelOpdBill(req.body?.serialNo, { createdByName: req.body?.createdByName }));
const previewPatientVisitAsOpdSlip = opdBillHandler((req) => service.previewPatientVisitAsOpdSlip(req.params.patientVisitId));
const convertPatientVisitToOpdBill = opdBillHandler((req) => service.convertPatientVisitToOpdBill(req.params.patientVisitId, req.body || {}));
// OPD Bill screen: slip amounts at the hospital rate (owner, 2027-01-02).
const getPanelOpdBillDetail = opdBillHandler((req) => service.getPanelOpdBillDetail(req.params.billId, { hospitalRate: true }));
const addPanelOpdBillItem = opdBillHandler((req) => service.addPanelOpdBillItem(req.params.billId, req.body || {}));
const addPanelOpdBillItemFromVisit = opdBillHandler((req) => service.addPanelOpdBillItemFromVisit(req.params.billId, req.body?.opdVisitId, req.body?.amount));
const updatePanelOpdBillItem = opdBillHandler((req) => service.updatePanelOpdBillItem(req.params.itemId, req.body || {}));
const deletePanelOpdBillItem = opdBillHandler((req) => service.deletePanelOpdBillItem(req.params.itemId));
const addPanelOpdBillPharmacyItem = opdBillHandler((req) => service.addPanelOpdBillPharmacyItem(req.params.billId, req.body || {}));
const deletePanelOpdBillPharmacyItem = opdBillHandler((req) => service.deletePanelOpdBillPharmacyItem(req.params.itemId));
const setPanelOpdBillExcluded = opdBillHandler((req) => service.setPanelOpdBillExcluded(req.params.billId, req.body || {}));
const closePanelOpdBill = opdBillHandler((req) => service.closePanelOpdBill(req.params.billId, { closedBy: req.body?.closedBy }));
const searchPanelOpdDistributions = opdBillHandler((req) => service.searchPanelOpdDistributions(req.query.q));
const getPanelOpdDistDetail = opdBillHandler((req) => service.getPanelOpdDistDetail(req.params.billId));
const addPanelOpdDistItem = opdBillHandler((req) => service.addPanelOpdDistItem(req.params.billId, req.body || {}));
const updatePanelOpdDistItem = opdBillHandler((req) => service.updatePanelOpdDistItem(req.params.itemId, req.body || {}));
const deletePanelOpdDistItem = opdBillHandler((req) => service.deletePanelOpdDistItem(req.params.itemId));
const finalizePanelOpdDist = opdBillHandler((req) => service.finalizePanelOpdDist(req.params.billId, req.body || {}));
// Panels > Transaction > OPD File Reopen (route needs the "OPD File Reopen" Admin option).
const searchPanelOpdFilesForReopen = opdBillHandler((req) => service.searchPanelOpdFilesForReopen(req.query.q));
const reopenPanelOpdStage = opdBillHandler((req) => service.reopenPanelOpdStage({
  stage: req.body?.stage, opdBillId: req.body?.opdBillId, opdVisitId: req.body?.opdVisitId, reason: req.body?.reason,
  changedBy: req.user?.name || req.body?.changedBy,
}));
const getPanelOpdStatusHistory = opdBillHandler(() => service.getPanelOpdStatusHistory());

async function getPanelAdmitReport(req, res, next) {
  try {
    const { scopeType, dateType, fromDate, toDate, panelCompanyId } = req.query;
    success(res, scopeType === 'opd'
      ? await service.getPanelOpdAdmitReport({ fromDate, toDate, panelCompanyId })
      : await service.getPanelAdmitReport({ dateType, fromDate, toDate, panelCompanyId }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function previewDoctorStatementImport(req, res, next) {
  try {
    const { doctorCode, doctorName, companyNames, totalVouchers, totalItems, totalAmount } = req.body || {};
    success(res, await service.previewDoctorStatementImport({ doctorCode, doctorName, companyNames, totalVouchers, totalItems, totalAmount }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function confirmDoctorStatementImport(req, res, next) {
  try {
    const { doctorCode, doctorName, companies } = req.body || {};
    const data = await service.confirmDoctorStatementImport({ doctorCode, doctorName, companies });
    success(res, data, `${data.vouchersCreated} vouchers, ${data.itemsCreated} items imported`);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getDoctorStatement(req, res, next) {
  try {
    const { doctorId, fromDate, toDate } = req.query;
    success(res, await service.getDoctorStatement({ doctorId, fromDate, toDate }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getUnpaidPanelAdmissions(req, res, next) {
  try {
    const { panelCompanyId, month, year } = req.query;
    success(res, await service.getUnpaidPanelAdmissions({ panelCompanyId, month, year }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function receivePanelCheque(req, res, next) {
  try {
    const {
      panelCompanyId, billingMonth, billingYear, chequeNo, chequeDate, receivedAmount, admissionIds, opdVisitIds,
      createdByUserId, createdByName, bankAccountId, depositDate,
    } = req.body;
    const data = await service.receivePanelCheque({
      panelCompanyId, billingMonth, billingYear, chequeNo, chequeDate, receivedAmount, admissionIds, opdVisitIds,
      createdByUserId, createdByName, bankAccountId, depositDate,
    });
    success(res, data, 'Cheque received');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getMedicineList(req, res, next) {
  try {
    const { search, status } = req.query;
    success(res, await service.getMedicineList({ search, status }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function createMedicine(req, res, next) {
  try {
    const data = await service.createMedicine(req.body);
    success(res, data, 'Medicine added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updateMedicine(req, res, next) {
  try {
    const data = await service.updateMedicine(req.params.id, req.body);
    success(res, data, 'Medicine updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function deleteMedicine(req, res, next) {
  try {
    await service.deleteMedicine(req.params.id);
    success(res, null, 'Medicine deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function previewMedicineImport(req, res, next) {
  try {
    success(res, await service.previewMedicineImport(req.body.rows));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function confirmMedicineImport(req, res, next) {
  try {
    const data = await service.confirmMedicineImport(req.body.rows);
    success(res, data, `${data.created} medicines added, ${data.updated} updated`);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getAdmissionForAdjustment(req, res, next) {
  try {
    success(res, await service.getAdmissionForAdjustment(req.params.id));
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    next(err);
  }
}

async function updateAdmissionAdjustment(req, res, next) {
  try {
    // Advance Payment: the Super Admin, or Admin → "Advance Payment edit".
    const data = await service.updateAdmissionAdjustment(req.params.id, req.body, { isSuperAdmin: await hasAdminPower(req, 'advance-edit') });
    success(res, data, 'Admission updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// Admission form, before save (owner, 2027-01-02): the Arrived Slip #'s visit
// — the only one the save brings, when it is of the admit day.
async function getArrivedVisitForNewAdmission(req, res, next) {
  try {
    success(res, await service.getArrivedVisitForNewAdmission(req.query || {}));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// Panels → Transaction → Slip Transfer (owner, 2027-01-02).
async function getSlipTransferVisits(req, res, next) {
  try {
    success(res, await service.getSlipTransferVisits(req.params.admissionNo, { slipNo: req.query.slipNo || null }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getSlipTransferPreview(req, res, next) {
  try {
    success(res, await service.getSlipTransferPreview(req.query.admissionNo, req.query.slipNo));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function transferSlipToAdmission(req, res, next) {
  try {
    const { admissionNo, slipNo } = req.body || {};
    const clearOpdBillIds = Array.isArray(req.body?.clearOpdBillIds) ? req.body.clearOpdBillIds : [];
    success(res, await service.transferSlipToAdmission(admissionNo, slipNo, { clearOpdBillIds }), 'Slip transfer done');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Admission Status Change ─────────────────────────────────────────────────

async function updateAdmissionStatus(req, res, next) {
  try {
    const { status, reason, changedBy } = req.body;
    const data = await service.updateAdmissionStatus(req.params.id, { status, reason, changedBy });
    success(res, data, status === 'wipeout' ? 'Admission wiped out' : 'Admission status updated');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    if (err.status === 400) return fail(res, 400, err.message);
    next(err);
  }
}

async function getPendingFiles(req, res, next) {
  try {
    success(res, await service.getPendingFiles());
  } catch (err) { next(err); }
}

async function getAdmissionWipeoutReport(req, res, next) {
  try {
    success(res, await service.getAdmissionWipeoutReport());
  } catch (err) { next(err); }
}

async function getAdmissionStatusChangeHistory(req, res, next) {
  try {
    success(res, await service.getAdmissionStatusChangeHistory());
  } catch (err) { next(err); }
}

// ─── Bed Shifting ─────────────────────────────────────────────────────────────

async function getBedShiftHistory(req, res, next) {
  try {
    success(res, await service.getBedShiftHistory(req.params.id));
  } catch (err) { next(err); }
}

async function correctAdmissionWard(req, res, next) {
  try {
    const { roomCategoryId, bedId } = req.body;
    success(res, await service.correctAdmissionWard(req.params.id, { roomCategoryId, bedId }), 'Ward updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function shiftAdmissionBed(req, res, next) {
  try {
    const { newBedId, shiftedBy, shiftedAt } = req.body;
    const data = await service.shiftAdmissionBed(req.params.id, { newBedId, shiftedBy, shiftedAt });
    success(res, data, 'Bed shifted');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    if (err.status === 400) return fail(res, 400, err.message);
    if (err.status === 409) return fail(res, 409, err.message);
    next(err);
  }
}

// ─── Bed Status ───────────────────────────────────────────────────────────────

async function setBedStatus(req, res, next) {
  try {
    const data = await service.setBedStatus(req.params.id, req.body.status);
    success(res, data, 'Bed status updated');
  } catch (err) {
    if (err.status === 404) return fail(res, 404, err.message);
    if (err.status === 400) return fail(res, 400, err.message);
    next(err);
  }
}

async function printOpdVisit(req, res, next) {
  try {
    const data = await service.printOpdVisit(req.params.id);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function reprintOpdVisitBySerial(req, res, next) {
  try {
    const data = await service.reprintOpdVisitBySerial(req.params.serialNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// Form Reprint — Super Admin, or a user with Clinic → Reports → Form Reprint
// ticked in User Management (same permission shape as actorOf above).
async function canFormReprint(req) {
  if (req.user?.isSuperAdmin || !req.user?.id) return true;
  const c = (await permissionsOf(req.user.id))?.clinic;
  const tabs = Array.isArray(c) ? (c.includes('reports') ? true : []) : c?.reports;
  return tabs === true || (Array.isArray(tabs) && tabs.includes('form-reprint'));
}

// Receive Balance Slip receipt — printed right after the balance is taken.
async function getBalancePaymentForPrint(req, res, next) {
  try {
    success(res, await service.getBalancePaymentForPrint(req.params.id));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getOpdFormReprint(req, res, next) {
  try {
    if (!(await canFormReprint(req))) return fail(res, 403, 'You do not have Form Reprint permission. If it was just ticked, wait 1 minute and try again; if it still does not work, ask the Super Admin to tick it in User Management');
    success(res, await service.getOpdFormReprint(req.params.serialNo));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function saveOpdFormVitals(req, res, next) {
  try {
    if (!(await canFormReprint(req))) return fail(res, 403, 'You do not have Form Reprint permission. If it was just ticked, wait 1 minute and try again; if it still does not work, ask the Super Admin to tick it in User Management');
    const { name } = await actorOf(req);
    success(res, await service.saveOpdFormVitals(req.body, name), 'Vitals saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getTodayOpdVisitsForCancel(req, res, next) {
  try { success(res, await service.getTodayOpdVisitsForCancel()); } catch (err) { next(err); }
}

async function searchOpdVisitsForCancel(req, res, next) {
  try { success(res, await service.searchOpdVisitsForCancel(req.query.q)); } catch (err) { next(err); }
}

async function getOpdVisitForCancel(req, res, next) {
  try {
    const data = await service.getOpdVisitForCancel(req.params.id);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function cancelOpdVisit(req, res, next) {
  try {
    const { reason, note, cancelledBy, voucherDate } = req.body;
    const data = await service.cancelOpdVisit(req.params.id, { reason, note, cancelledBy, cancelledByUserId: draftUserIdOf(req) });
    // Zero-amount Pending Draft for the audit record (Day Close joins the
    // day's cancels into one voucher line) — never blocks the cancel above.
    const entityType = refundVoucherSvc.entityTypeFromPaymentType(data.paymentType);
    const result = await refundVoucherSvc.tryCreateRefundDraft({
      entityType, kind: 'slip', ref: data.serialNo,
      payeeName: data.patientName, amount: 0,
      voucherDate, createdByUserId: draftUserIdOf(req), createdByName: cancelledBy, what: 'Slip cancelled',
    });
    if (result.drafted) data.voucherDrafted = true;
    else if (result.warning) data.voucherWarning = result.warning;
    success(res, data, 'Slip cancelled');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// Antenatal registration slips cancel from the same screen (owner,
// 2026-11-12), with the same zero-amount Pending Draft for Day Close.
async function getAntenatalForCancel(req, res, next) {
  try {
    success(res, await service.getAntenatalForCancel(req.params.id));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function cancelAntenatal(req, res, next) {
  try {
    const { reason, note, cancelledBy, voucherDate } = req.body;
    const data = await service.cancelAntenatal(req.params.id, { reason, note, cancelledBy, cancelledByUserId: draftUserIdOf(req) });
    const entityType = refundVoucherSvc.entityTypeFromPaymentType(data.paymentType);
    const result = await refundVoucherSvc.tryCreateRefundDraft({
      entityType, kind: 'slip', ref: data.serialNo,
      payeeName: data.patientName, amount: 0,
      voucherDate, createdByUserId: draftUserIdOf(req), createdByName: cancelledBy, what: 'Slip cancelled',
    });
    if (result.drafted) data.voucherDrafted = true;
    else if (result.warning) data.voucherWarning = result.warning;
    success(res, data, 'Slip cancelled');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function searchVisitsForRefund(req, res, next) {
  try { success(res, await service.searchVisitsForRefund(req.query.q)); } catch (err) { next(err); }
}

async function getVisitForRefund(req, res, next) {
  try {
    const data = await service.getVisitForRefund(req.params.source, req.params.id);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function refundVisit(req, res, next) {
  try {
    const { amount, reason, note, refundedBy, voucherDate } = req.body;
    const data = await service.refundVisit(req.params.source, req.params.id, { amount, reason, note, refundedBy });
    // Pending Draft (Day Close posts it) — never blocks the refund save above
    // even if this fails, see tryCreateRefundDraft. voucherDate is optional
    // (Back Date, gated client-side by canBackDate) — the draft's business
    // day falls back to today when not sent. The refund record itself
    // (refundedAt, above) always stays "now" — that's an activity log of
    // when the front desk processed it, separate from the accounting date.
    const entityType = refundVoucherSvc.entityTypeFromPaymentType(data.paymentType);
    const result = await refundVoucherSvc.tryCreateRefundDraft({
      entityType, kind: 'slip', ref: data.serialNo || '',
      payeeName: data.patientName,
      amount: Number(amount),
      voucherDate, createdByUserId: draftUserIdOf(req), createdByName: refundedBy,
    });
    if (result.drafted) data.voucherDrafted = true;
    else if (result.warning) data.voucherWarning = result.warning;
    success(res, data, 'Refund processed');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function searchVisitsForAdjustment(req, res, next) {
  try { success(res, await service.searchVisitsForAdjustment(req.query.q)); } catch (err) { next(err); }
}

async function getVisitForAdjustment(req, res, next) {
  try {
    const data = await service.getVisitForAdjustment(req.params.source, req.params.id);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ── Superadmin Full Slip Edit ─────────────────────────────────────────────
async function getOpdVisitForFullEdit(req, res, next) {
  try { success(res, await service.getOpdVisitForFullEdit(req.params.id)); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); next(err); }
}
// Reports → Reprint: the list to pick a slip / admission / antenatal from.
async function searchForReprint(req, res, next) {
  try { success(res, await reprintSearchSvc.searchForReprint(req.query || {})); }
  catch (err) { next(err); }
}
async function updateOpdVisitFull(req, res, next) {
  // The slip's date / time: the Super Admin, or Admin → "Full Slip Edit".
  try { success(res, await service.updateOpdVisitFull(req.params.id, req.body || {}, { isSuperAdmin: await hasAdminPower(req, 'full-slip-edit') }), 'Slip updated'); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); next(err); }
}
async function getOpdVisitEditLogs(req, res, next) {
  try { success(res, await service.getOpdVisitEditLogs(req.params.id)); }
  catch (err) { next(err); }
}
async function searchSlipsForFullEdit(req, res, next) {
  try { success(res, await service.searchSlipsForFullEdit(req.query.q)); }
  catch (err) { next(err); }
}
async function getOtherSlipForFullEdit(req, res, next) {
  try { success(res, await service.getOtherSlipForFullEdit(req.params.source, req.params.id)); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); next(err); }
}
async function updateOtherSlip(req, res, next) {
  try { success(res, await service.updateOtherSlip(req.params.source, req.params.id, req.body || {}), 'Slip updated'); }
  catch (err) { if (err.status) return fail(res, err.status, err.message); next(err); }
}

async function updateVisitPersonalInfo(req, res, next) {
  try {
    const data = await service.updateVisitPersonalInfo(req.params.source, req.params.id, req.body);
    success(res, data, 'Slip updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updateVisitDoctorAmount(req, res, next) {
  try {
    const { doctorRowId, amount } = req.body;
    const data = await service.updateVisitDoctorAmount(req.params.source, req.params.id, doctorRowId, amount);
    success(res, data, 'Amount updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function updateVisitDoctor(req, res, next) {
  try {
    const { doctorRowId, doctorId } = req.body;
    const data = await service.updateVisitDoctor(req.params.source, req.params.id, doctorRowId, doctorId);
    success(res, data, 'Doctor updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Slip Transfer ────────────────────────────────────────────────────────────

async function searchVisitsForSlipTransfer(req, res, next) {
  try {
    success(res, await service.searchVisitsForSlipTransfer(req.query.q));
  } catch (err) { next(err); }
}

async function getVisitForSlipTransfer(req, res, next) {
  try {
    success(res, await service.getVisitForSlipTransfer(req.params.source, req.params.id));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function transferSlipAdmission(req, res, next) {
  try {
    const data = await service.transferSlipAdmission(req.params.source, req.params.id, req.body.admitNo);
    success(res, data, 'Slip transferred');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Patient Visits ───────────────────────────────────────────────────────────

async function getConsultantRates(req, res, next) {
  try { success(res, await service.getAllConsultantRates()); } catch (err) { next(err); }
}

async function upsertConsultantRate(req, res, next) {
  try {
    const { consultantName, rate } = req.body;
    if (!consultantName?.trim()) return fail(res, 400, 'Consultant name required');
    if (rate === undefined || rate === '') return fail(res, 400, 'Rate required');
    const data = await service.upsertConsultantRate(consultantName.trim(), rate);
    success(res, data, 'Rate saved');
  } catch (err) { next(err); }
}

async function deleteConsultantRate(req, res, next) {
  try {
    await service.deleteConsultantRate(req.params.id);
    success(res, null, 'Rate deleted');
  } catch (err) { next(err); }
}

async function getConsultantNames(req, res, next) {
  try {
    success(res, await service.getConsultantNames({ activeOnly: req.query.activeOnly === '1' }));
  } catch (err) { next(err); }
}

async function getPatientVisitByAdmitNo(req, res, next) {
  try {
    const record = await service.getPatientVisitByAdmitNo(req.params.admitNo);
    if (!record) return fail(res, 404, 'No patient visit found with this admission number');
    success(res, record);
  } catch (err) { next(err); }
}

async function getDoctorSubDeptRates(req, res, next) {
  try { success(res, await service.getDoctorSubDeptRates()); } catch (err) { next(err); }
}

async function importDoctorSubDeptRates(req, res, next) {
  try {
    const { rows, deptTitle, doctorName } = req.body;
    if (!Array.isArray(rows) || rows.length === 0)
      return fail(res, 400, 'rows array required');
    const result = await service.importDoctorSubDeptRates(req.params.id, rows, deptTitle || '', doctorName || '');
    success(res, result, `${result.matched} sub-depts imported (${result.created} new, ${result.updated} updated, ${result.autoCreatedSubDepts} sub-depts auto-created)`);
  } catch (err) { next(err); }
}

async function bulkCreatePatientVisits(req, res, next) {
  try {
    const { rows, replaceDates, mergeDates } = req.body;
    if (!Array.isArray(rows) || rows.length === 0)
      return fail(res, 400, 'rows array required');
    const result = await service.bulkCreatePatientVisits(rows, replaceDates, mergeDates);
    const dedupNote = result.autoDeduped ? `, ${result.autoDeduped} duplicate(s) auto-removed` : '';
    success(res, {
      inserted: result.count,
      deleted: result.deleted,
      autoDeduped: result.autoDeduped,
      serialClashes: result.serialClashes,
      // Which department spellings this file reused, and which names were new
      // enough to be added to Parameters > Departments.
      importedDepartments: result.importedDepartments,
    }, `${result.count} records imported${dedupNote}`);
  } catch (err) { next(err); }
}

// Preview — how many duplicate Patient List rows exist in this range, without
// deleting anything yet (frontend shows a badge/confirm before calling delete).
async function findDuplicatePatientVisits(req, res, next) {
  try {
    const { fromDate, toDate } = req.query;
    const result = await service.findDuplicatePatientVisits({ fromDate, toDate });
    success(res, { duplicatesFound: result.duplicatesFound });
  } catch (err) { next(err); }
}

async function deleteDuplicatePatientVisits(req, res, next) {
  try {
    const { fromDate, toDate } = req.query;
    const result = await service.deleteDuplicatePatientVisits({ fromDate, toDate });
    success(res, result, `${result.deleted} duplicate record(s) removed`);
  } catch (err) { next(err); }
}

// Excel upload confirmation step — tells the frontend how many rows already
// exist for each date detected in the file, so it can ask the user before
// wiping and re-importing that date.
async function getPatientVisitDateCounts(req, res, next) {
  try {
    const dates = String(req.query.dates || '').split(',').map(d => d.trim()).filter(Boolean);
    if (!dates.length) return fail(res, 400, 'dates query param required');
    const data = await service.getPatientVisitDateCounts(dates);
    success(res, data);
  } catch (err) { next(err); }
}

async function generateAdmissionsFromVisits(req, res, next) {
  try {
    const result = await service.generateAdmissionsFromVisits();
    success(res, result, `${result.created} admission(s) created, ${result.skipped} already existed — ${result.diagnosticLinked} diagnostic visit(s) linked, ${result.diagnosticSkipped} skipped (no matching doctor/sub-department)`);
  } catch (err) { next(err); }
}

async function getPatientVisits(req, res, next) {
  try {
    const { fromDate, toDate, fromTime, toTime, paymentTypes, fromConsultant, toConsultant } = req.query;
    const types = paymentTypes ? paymentTypes.split(',').filter(Boolean) : [];
    const data = await service.getPatientVisits({ fromDate, toDate, fromTime, toTime, paymentTypes: types, fromConsultant, toConsultant });
    success(res, data);
  } catch (err) { next(err); }
}

async function getConsultantStatement(req, res, next) {
  try {
    const { consultantId, fromDate, toDate, fromTime, toTime, shift } = req.query;
    const data = await service.getConsultantStatement({ consultantId, fromDate, toDate, fromTime, toTime, shift });
    success(res, data);
  } catch (err) { next(err); }
}

async function getRevenueDashboard(req, res, next) {
  try {
    const { period, year, month, department, subDept, consultant, paymentType } = req.query;
    // CC on the day the bank paid — this screen only (owner, 2026-12-30).
    const data = await service.getRevenueDashboard({ period, year, month, department, subDept, consultant, paymentType, ccByBank: true });
    success(res, data);
  } catch (err) { next(err); }
}

// One Month view (built in the browser): CC slips to take out + bank lines to add.
async function getRevenueDashboardCcBank(req, res, next) {
  try {
    const data = await service.getRevenueDashboardCcBank({ fromDate: req.query.fromDate, toDate: req.query.toDate });
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getDailyDepartmentStatement(req, res, next) {
  try {
    // Dashboard popup = the Patients List of that business day.
    const data = await service.getDailyStatementFromPatientList(req.query.date, req.query.paymentType, { ccByBank: true });
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getDepartmentDoctorPerformance(req, res, next) {
  try {
    const { fromDate, toDate, fromDoctorCode, toDoctorCode, activeOnly } = req.query;
    const data = await service.getDepartmentDoctorPerformance({
      fromDate, toDate, fromDoctorCode, toDoctorCode,
      activeOnly: activeOnly === '1' || activeOnly === 'true',
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getAdmissionWiseReport(req, res, next) {
  try {
    const { fromDate, toDate, statusMode, patientType } = req.query;
    const data = await service.getAdmissionWiseReport({ fromDate, toDate, statusMode, patientType });
    success(res, data);
  } catch (err) { next(err); }
}

async function getStatementOfSurgery(req, res, next) {
  try {
    const { doctorFromCode, doctorToCode, fromDate, toDate, fromTime, toTime, patientType } = req.query;
    const data = await service.getStatementOfSurgery({ doctorFromCode, doctorToCode, fromDate, toDate, fromTime, toTime, patientType });
    success(res, data);
  } catch (err) { next(err); }
}

// Transactions → Cash Pending / Credit Pending
const pendingWrap = (fn) => async (req, res, next) => {
  try { success(res, await fn(req)); } catch (err) {
    if (err.status === 409 && err.code) return res.status(409).json({ ok: false, message: err.message, code: err.code, twinSerialNo: err.twinSerialNo });
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
};
const listCashPending = pendingWrap((req) => pendingTxSvc.listCashPending(req.query));
const receiveCashPending = pendingWrap(async (req) => pendingTxSvc.receiveCashPending(req.params.admissionId, req.body || {}, await actorOf(req)));
const setCashPendingMark = pendingWrap((req) => pendingTxSvc.setCashPendingMark(req.params.admissionId, req.body || {}));
const listCreditPending = pendingWrap((req) => pendingTxSvc.listCreditPending(req.query));
const cashPendingReport = pendingWrap((req) => pendingTxSvc.cashPendingReport(req.query));
const creditPendingReport = pendingWrap((req) => pendingTxSvc.creditPendingReport(req.query));
const settleCreditPending = pendingWrap((req) => pendingTxSvc.settleCreditPending(req.body || {}));
const undoCreditSettlement = pendingWrap((req) => pendingTxSvc.undoCreditSettlement(req.params.id));

// Inquiries → Patient Search
async function searchPatients(req, res, next) {
  try {
    const { name, fromDate, toDate, phone, sex, departmentId, subDeptId, patientType } = req.query;
    success(res, await patientSearchSvc.searchPatients({ name, fromDate, toDate, phone, sex, departmentId, subDeptId, patientType }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getStatusWiseAdmission(req, res, next) {
  try {
    const {
      dateFrom, dateTo, admissionFrom, admissionTo,
      doctorFromCode, doctorToCode, surgeryFromCode, surgeryToCode,
      patientTypes, admissionTypes, groupMode,
    } = req.query;
    const data = await service.getStatusWiseAdmission({
      dateFrom, dateTo, admissionFrom, admissionTo,
      doctorFromCode, doctorToCode, surgeryFromCode, surgeryToCode,
      patientTypes: patientTypes ? patientTypes.split(',').filter(Boolean) : null,
      admissionTypes: admissionTypes ? admissionTypes.split(',').filter(Boolean) : null,
      groupMode,
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getAdmissionDistribution(req, res, next) {
  try {
    const { admissionFrom, admissionTo, billHeadFromCode, billHeadToCode, closingFrom, closingTo, reportStyle } = req.query;
    const data = await service.getAdmissionDistribution({
      admissionFrom, admissionTo, billHeadFromCode, billHeadToCode, closingFrom, closingTo, reportStyle,
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getWardWisePaymentDistribution(req, res, next) {
  try {
    const { admissionFrom, admissionTo, dateFrom, dateTo, wardIds, salary, sharePercent, otherAdd, otherLess, patientType } = req.query;
    const data = await service.getWardWisePaymentDistribution({
      admissionFrom, admissionTo, dateFrom, dateTo,
      wardIds: wardIds ? wardIds.split(',').filter(Boolean) : [],
      salary, sharePercent, otherAdd, otherLess, patientType,
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getDepartmentMonthlyComparison(req, res, next) {
  try {
    const { deptFrom, deptTo, months } = req.query;
    const data = await service.getDepartmentMonthlyComparison({
      deptFrom, deptTo,
      months: months ? months.split(',').filter(Boolean) : [],
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getCancelRefundHistory(req, res, next) {
  try {
    const { type, dateFrom, dateTo, search } = req.query;
    const data = await service.getCancelRefundHistory({ type, dateFrom, dateTo, search });
    success(res, data);
  } catch (err) { next(err); }
}

async function getGeneralPaymentReport(req, res, next) {
  try {
    const { fromDate, toDate, doctorId } = req.query;
    success(res, await service.getGeneralPaymentReport({ fromDate, toDate, doctorId: doctorId || null }));
  } catch (err) { next(err); }
}

async function getDoctorScheduleReport(req, res, next) {
  try {
    const { doctorFromCode, doctorToCode, deptFromCode, deptToCode, activeOnly, day } = req.query;
    const data = await service.getDoctorScheduleReport({
      doctorFromCode, doctorToCode, deptFromCode, deptToCode, activeOnly: activeOnly === '1', day: day || null,
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getWardWiseBillReport(req, res, next) {
  try {
    const { billType, withSummary, patientTypes, dateMode, fromDate, toDate, ward, billHeads, consultants } = req.query;
    const data = await service.getWardWiseBillReport({
      billType,
      withSummary: withSummary !== '0',
      patientTypes: patientTypes && patientTypes !== 'ALL' ? patientTypes.split(',').filter(Boolean) : null,
      dateMode,
      fromDate,
      toDate,
      wardId: ward,
      billHeadIds: billHeads && billHeads !== 'ALL' ? billHeads.split(',').filter(Boolean) : null,
      consultantIds: consultants && consultants !== 'ALL' ? consultants.split(',').filter(Boolean) : null,
    });
    success(res, data);
  } catch (err) { next(err); }
}

async function getUserDateSummary(req, res, next) {
  try {
    const { userId, date, shift, userName } = req.query;
    const data = await service.getUserDateSummary({ userId, date, shift, userName });
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Cashier Handover ───────────────────────────────────────────────────────
async function listReceptionAssets(req, res, next) {
  try { success(res, await service.listReceptionAssets()); } catch (err) { next(err); }
}
async function createReceptionAsset(req, res, next) {
  try {
    const { name, quantity, condition, notes } = req.body;
    success(res, await service.createReceptionAsset({ name, quantity, condition, notes }), 'Item added');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function updateReceptionAsset(req, res, next) {
  try {
    const { name, quantity, condition, notes } = req.body;
    success(res, await service.updateReceptionAsset(req.params.id, { name, quantity, condition, notes }), 'Item updated');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function deleteReceptionAsset(req, res, next) {
  try {
    await service.deleteReceptionAsset(req.params.id);
    success(res, null, 'Item deleted');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
// Handover is always the logged-in cashier's own (owner, 2026-12-09): the
// user id the screen sends must be the token's — before, anyone could read
// or save another cashier's handover. With API_AUTH=off and no token, the
// screen's user is used, as before.
function handoverUser(req, sentId) {
  if (req.user?.id == null) return { id: sentId != null && sentId !== '' ? String(sentId) : null };
  const me = String(req.user.id);
  if (sentId != null && sentId !== '' && String(sentId) !== me) {
    throw Object.assign(new Error('You can only save a handover in your own name'), { status: 403 });
  }
  return { id: me, name: req.user.name || req.user.email || null };
}

async function getHandoverSummary(req, res, next) {
  try {
    success(res, await service.getHandoverSummary(handoverUser(req, req.query.userId).id));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
// Handover Report (owner, 2026-12-10).
async function getHandoverReport(req, res, next) {
  try {
    const { from, to, userId, shift } = req.query;
    success(res, await service.getHandoverReport({ from, to, userId, shift }));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function getHandoverStatusToday(req, res, next) {
  try {
    success(res, await service.getHandoverStatusToday(req.query.userId));
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function createHandover(req, res, next) {
  try {
    const { assetToUserId, assetToUserName, cashToUserId, cashToUserName, pettyCash, assets, totalCash, cashBreakdown, draftPaymentsTotal, drafts, cancelledTotal, otherExpense, otherExpenses, denominations, slipCount, firstSlipSerial, firstSlipTime, lastSlipSerial, lastSlipTime, netCash, notes, temporarySlips } = req.body;
    const me = handoverUser(req, req.body.fromUserId);
    const fromUserId = me.id;
    const fromUserName = req.body.fromUserName || me.name;
    const data = await service.createHandover({ fromUserId, fromUserName, assetToUserId, assetToUserName, cashToUserId, cashToUserName, pettyCash, assets, totalCash, cashBreakdown, draftPaymentsTotal, drafts, cancelledTotal, otherExpense, otherExpenses, denominations, slipCount, firstSlipSerial, firstSlipTime, lastSlipSerial, lastSlipTime, netCash, notes, temporarySlips });
    success(res, data, 'Handover saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function listHandovers(req, res, next) {
  try {
    const { fromDate, toDate, userId } = req.query;
    success(res, await service.listHandovers({ fromDate, toDate, userId }));
  } catch (err) { next(err); }
}

async function getBalanceSlips(req, res, next) {
  try {
    success(res, await service.getBalanceSlips());
  } catch (err) { next(err); }
}

async function receiveBalancePayment(req, res, next) {
  try {
    const { amount, paymentType, serialNo } = req.body;
    if (!amount || Number(amount) <= 0) return fail(res, 400, 'Valid amount required');
    const data = await service.receiveBalancePayment(req.params.id, Number(amount), paymentType, { serialNo, actor: await actorOf(req) });
    success(res, data, 'Balance received successfully');
  } catch (err) {
    if (err.message === 'Visit not found') return fail(res, 404, err.message);
    if (err.message === 'Invalid amount') return fail(res, 400, err.message);
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ─── Auto Slip # / Admission # (numbering.service.js, migration 083) ─────────
const numbering = require('./numbering.service');
// Where the numbers continue from: the Super Admin, or Admin → "Number
// Counters" (owner, 2026-12-16).
const superAdminOnly = async (req, res) => ((await hasAdminPower(req, 'number-counters')) ? true : (fail(res, 403, 'You do not have Number Counters permission — ask the Super Admin'), false));
// Reserved Numbers: who may look / reserve (Super Admin, or the User
// Management permission).
async function reservedAccess(req, res, need) {
  const actor = await actorOf(req);
  const ok = need === 'reserve' ? actor.canReserve : (actor.canReserve || actor.canUseReserved);
  if (!ok) { fail(res, 403, 'You do not have Reserved Numbers permission — contact the Super Admin'); return null; }
  return actor;
}
async function getNextNumber(req, res, next) {
  try { success(res, { kind: req.params.kind, number: String(await numbering.peek(req.params.kind)) }); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
// Antenatal # (owner, 2026-12-04): the next one for a registration date, and
// — Super Admin only — where the year's / overall numbers continue from.
async function getNextAntenatalNumber(req, res, next) {
  try { success(res, await numbering.peekAntenatal(req.query.date)); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function updateAntenatalCounter(req, res, next) {
  if (!(await superAdminOnly(req, res))) return;
  try { success(res, await numbering.updateAntenatalCounter(req.body || {}, await actorOf(req)), 'Saved'); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function listReservedNumbers(req, res, next) {
  if (!(await reservedAccess(req, res, 'view'))) return;
  try { success(res, await numbering.listReserved(req.query)); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function getNumberCounters(req, res, next) {
  if (!(await reservedAccess(req, res, 'view'))) return;
  try { success(res, await numbering.getCounters()); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function updateNumberCounter(req, res, next) {
  if (!(await superAdminOnly(req, res))) return;
  try { success(res, await numbering.updateCounter(req.params.kind, req.body || {}, await actorOf(req)), 'Saved'); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
// Reserve numbers as the old software skips them (owner, 2026-11-26).
async function reserveNumbers(req, res, next) {
  const actor = await reservedAccess(req, res, 'reserve');
  if (!actor) return;
  try { success(res, await numbering.reserveNumbers(req.body?.kind, req.body?.numbers, actor)); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
async function releaseReservedNumber(req, res, next) {
  if (!(await reservedAccess(req, res, 'reserve'))) return;
  try { success(res, await numbering.releaseReserved(req.params.id), 'Number released'); } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// ── File & Month Status (monthLock.service.js) ─────────────────────────────
// The Super Admin, or a user given the "File & Month Status" Admin option
// (permissions.admin['month-status'], owner 2026-12-18).
const monthLockActor = async (req) => ({ canManage: await hasAdminPower(req, 'month-status'), name: req.user?.name || null, email: req.user?.email || null });
const monthLockWrap = (fn) => async (req, res, next) => {
  try { success(res, await fn(req)); } catch (err) { if (err.status) return fail(res, err.status, err.message); next(err); }
};
const getMonthLock = monthLockWrap(async (req) => monthLock.overview(await monthLockActor(req)));
const setMonthLock = monthLockWrap(async (req) => monthLock.setMonth(req.params.module, req.body?.month ?? null, await monthLockActor(req)));
const findMonthLockFile = monthLockWrap(async (req) => {
  monthLock.assertCanManage(await monthLockActor(req));
  return monthLock.findFile(req.query.admissionNo);
});
const openMonthLockFile = monthLockWrap(async (req) => monthLock.openFile(req.body?.admissionNo, req.body?.note, await monthLockActor(req)));
const removeMonthLockOpen = monthLockWrap(async (req) => monthLock.removeOpen(req.params.id, await monthLockActor(req)));

module.exports = {
  getMonthLock, setMonthLock, findMonthLockFile, openMonthLockFile, removeMonthLockOpen,
  getNextNumber, listReservedNumbers, getNumberCounters, updateNumberCounter, reserveNumbers, releaseReservedNumber,
  searchForReprint,
  getGeneralPaymentReport,
  getOpdVisitForFullEdit,
  updateOpdVisitFull,
  getOpdVisitEditLogs,
  searchSlipsForFullEdit,
  getOtherSlipForFullEdit,
  updateOtherSlip,
  getDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  getSubDepartments,
  createSubDepartment,
  updateSubDepartment,
  deleteSubDepartment,
  getSurgeryTypes,
  createSurgeryType,
  updateSurgeryType,
  deleteSurgeryType,
  getSymptoms,
  createSymptom,
  updateSymptom,
  deleteSymptom,
  getDiseases,
  createDisease,
  updateDisease,
  deleteDisease,
  getDocumentTypes,
  createDocumentType,
  updateDocumentType,
  deleteDocumentType,
  getDischargeTypes,
  createDischargeType,
  updateDischargeType,
  deleteDischargeType,
  getShifts,
  createShift,
  updateShift,
  deleteShift,
  getCcConfig,
  updateCcConfig,
  searchAdmissionsForDocuments,
  getPatientDocuments,
  uploadPatientDocument,
  getPatientDocumentsReport,
  getProvisionalBillDetail,
  setPharmacyBillExcluded,
  setDiagnosticBillExcluded,
  updateWardHistoryRate,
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
  getStaffCategories,
  createStaffCategory,
  updateStaffCategory,
  deleteStaffCategory,
  getDoctors,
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
  getRoomCategories,
  createRoomCategory,
  updateRoomCategory,
  deleteRoomCategory,
  getBeds,
  createBed,
  updateBed,
  deleteBed,
  getBillHeads,
  saveBillHeadPrintOrder,
  getBillHead,
  createBillHead,
  updateBillHead,
  deleteBillHead,
  getPanelCompanies,
  getPanelCompany,
  createPanelCompany,
  updatePanelCompany,
  deletePanelCompany,
  getPanelRateCard,
  savePanelRateCard,
  getPanelEmployees,
  getPanelEmployee,
  createPanelEmployee,
  updatePanelEmployee,
  deletePanelEmployee,
  printOpdVisit,
  reprintOpdVisitBySerial,
  getOpdFormReprint,
  saveOpdFormVitals,
  getNextAntenatalNumber,
  updateAntenatalCounter,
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
  getPanelDummyDischargeCert,
  savePanelDummyDischargeCert,
  searchPanelOpdBills,
  openPanelOpdBill,
  previewPatientVisitAsOpdSlip,
  convertPatientVisitToOpdBill,
  getPanelOpdBillDetail,
  addPanelOpdBillItem,
  addPanelOpdBillItemFromVisit,
  updatePanelOpdBillItem,
  deletePanelOpdBillItem,
  addPanelOpdBillPharmacyItem,
  deletePanelOpdBillPharmacyItem,
  setPanelOpdBillExcluded,
  closePanelOpdBill,
  searchPanelOpdDistributions,
  getPanelOpdDistDetail,
  addPanelOpdDistItem,
  updatePanelOpdDistItem,
  deletePanelOpdDistItem,
  finalizePanelOpdDist,
  searchPanelOpdFilesForReopen,
  reopenPanelOpdStage,
  getPanelOpdStatusHistory,
  previewDoctorStatementImport,
  confirmDoctorStatementImport,
  getDoctorStatement,
  getUnpaidPanelAdmissions,
  receivePanelCheque,
  getMedicineList,
  createMedicine,
  updateMedicine,
  deleteMedicine,
  previewMedicineImport,
  confirmMedicineImport,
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
  closePanelOpdBilling,
  overridePanelOpdLiveDetailItem,
  excludePanelOpdLiveDetailItem,
  addPanelOpdBillingItem,
  deletePanelOpdBillingItem,
  addPanelOpdBillingItemsBulk,
  getPanelBillHeads,
  searchPanelBillHeads,
  createPanelBillHead,
  updatePanelBillHead,
  deletePanelBillHead,
  addPanelBillHeadItem,
  deletePanelBillHeadItem,
  addAdmissionDiscountRefund,
  getDischargeCertificate,
  saveDischargeCertificate,
  getDischargeCertificateReport,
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
  getPendingFiles,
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
  getConsultantRates,
  upsertConsultantRate,
  deleteConsultantRate,
  getConsultantNames,
  getPatientVisitByAdmitNo,
  getPatientVisits,
  getDoctorSubDeptRates,
  importDoctorSubDeptRates,
  importBillComparison,
  getBillComparisons,
  getConsultantStatement,
  getRevenueDashboard,
  getRevenueDashboardCcBank,
  getDailyDepartmentStatement,
  getDepartmentDoctorPerformance,
  getAdmissionWiseReport,
  getWardWiseBillReport,
  getStatementOfSurgery,
  getStatusWiseAdmission,
  searchPatients,
  listCashPending, receiveCashPending, setCashPendingMark, listCreditPending, settleCreditPending, undoCreditSettlement,
  cashPendingReport, creditPendingReport,
  getAdmissionDistribution,
  getWardWisePaymentDistribution,
  getDepartmentMonthlyComparison,
  getCancelRefundHistory,
  getDoctorScheduleReport,
  getUserDateSummary,
  getBalanceSlips,
  receiveBalancePayment,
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
  listReceptionAssets,
  createReceptionAsset,
  updateReceptionAsset,
  deleteReceptionAsset,
  getHandoverSummary,
  getHandoverReport,
  getHandoverStatusToday,
  createHandover,
  listHandovers,
};

async function importBillComparison(req, res, next) {
  try {
    const { rows } = req.body;
    if (!Array.isArray(rows) || !rows.length) return fail(res, 400, 'No rows provided');
    const result = await service.importBillComparison(rows);
    success(res, result, `Imported ${result.rowsInserted} rows`);
  } catch (err) { next(err); }
}

async function getBillComparisons(req, res, next) {
  try {
    const { mode, from, to, companyId, billed } = req.query;
    const data = mode
      ? await service.getBillComparisonLive({ mode, from, to, panelCompanyId: companyId, billed })
      : await service.getBillComparisons();
    success(res, data);
  } catch (err) {
    if (err.status === 400) return fail(res, 400, err.message);
    next(err);
  }
}

// ─── Panel Billing Detail (bill-head wise) ───────────────────────────────────
async function importPanelBillingDetail(req, res, next) {
  try {
    const { rows, periodFrom, periodTo } = req.body;
    if (!Array.isArray(rows) || !rows.length) return fail(res, 400, 'No rows provided');
    const result = await service.importPanelBillingDetail({ rows, periodFrom, periodTo });
    success(res, result, `${result.rowsInserted} bills imported (${result.billHeadsCreated} bill heads, ${result.companiesCreated} companies auto-created)`);
  } catch (err) { next(err); }
}

async function getPanelBillingDetails(req, res, next) {
  try {
    const { from, to, panelCompanyId, panelEmployeeId, consultantId } = req.query;
    const data = await service.getPanelBillingDetails({ from, to, panelCompanyId, panelEmployeeId, consultantId });
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function getPanelBillingByAdmit(req, res, next) {
  try {
    const data = await service.getPanelBillingByAdmit(req.params.admitNo);
    success(res, data);
  } catch (err) { next(err); }
}

// ─── Death Certificate ────────────────────────────────────────────────────────
async function lookupAdmissionByNo(req, res, next) {
  try {
    const allSlips = req.query.allSlips === '1' || req.query.allSlips === 'true';
    const data = await service.lookupAdmissionByNo(req.params.admissionNo, allSlips);
    if (!data) return fail(res, 404, allSlips ? 'No record found for this Slip #' : 'No record found for this Admission #');
    success(res, data);
  } catch (err) { next(err); }
}

async function searchAdmissions(req, res, next) {
  try {
    const allSlips = req.query.allSlips === '1' || req.query.allSlips === 'true';
    const data = await service.searchAdmissions(req.query.q, allSlips);
    success(res, data);
  } catch (err) { next(err); }
}

async function createDeathCertificate(req, res, next) {
  try {
    if (!req.body.admissionNo) return fail(res, 400, 'Admission # is required');
    const data = await service.createDeathCertificate(req.body);
    success(res, data, 'Death Certificate saved');
  } catch (err) { next(err); }
}

async function getDeathCertificates(req, res, next) {
  try {
    const { fromDate, toDate } = req.query;
    success(res, await service.getDeathCertificates({ fromDate, toDate }));
  } catch (err) { next(err); }
}

async function getDeathCertificate(req, res, next) {
  try {
    success(res, await service.getDeathCertificate(req.params.admissionNo));
  } catch (err) { next(err); }
}

async function updateDeathCertificate(req, res, next) {
  try {
    const data = await service.updateDeathCertificate(req.params.id, req.body);
    success(res, data, 'Death Certificate updated');
  } catch (err) { next(err); }
}

async function bulkImportDeathCertificates(req, res, next) {
  try {
    const { rows } = req.body;
    if (!Array.isArray(rows) || !rows.length) return fail(res, 400, 'No rows provided');
    const result = await service.bulkImportDeathCertificates(rows);
    success(res, result, `${result.created} new, ${result.updated} updated, ${result.skipped} skipped, ${result.doctorsCreated} new doctors auto-created`);
  } catch (err) { next(err); }
}

// ─── Surgery / Procedure Information ─────────────────────────────────────────
async function getSurgeryInformationForAdmission(req, res, next) {
  try {
    const data = await service.getSurgeryInformationForAdmission(req.params.admissionNo);
    success(res, data);
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function saveSurgeryInformation(req, res, next) {
  try {
    const data = await service.saveSurgeryInformation(req.params.admissionId, req.body);
    success(res, data, 'Surgery Information saved');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    next(err);
  }
}
