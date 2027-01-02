const express = require('express');
const path = require('path');
const multer = require('multer');
const controller = require('./clinic.controller');
const { requireAdminPower } = require('../../middleware/adminPower');
// Panels > Transaction > OPD File Reopen — the Super Admin or the Admin option (owner, 2026-12-28).
const opdFileReopen = requireAdminPower('opd-file-reopen', 'OPD File Reopen');
// Panels > Transaction > Slip Transfer — the Super Admin or the tab tick (owner, 2027-01-02).
const { requireTab } = require('../../middleware/subModuleGuard');
const slipTransfer = requireTab('clinic', 'panels', 'slip-transfer', 'Panels → Slip Transfer');
const router = express.Router();

const documentStorage = multer.diskStorage({
  destination: path.join(__dirname, '../../../uploads/patient-documents'),
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});
const uploadDocument = multer({ storage: documentStorage, limits: { fileSize: 20 * 1024 * 1024 } });

// Department
router.get('/departments', controller.getDepartments);
router.post('/departments', controller.createDepartment);
router.put('/departments/:id', controller.updateDepartment);
router.delete('/departments/:id', controller.deleteDepartment);

// Sub Department
router.get('/sub-departments', controller.getSubDepartments);
router.post('/sub-departments', controller.createSubDepartment);
router.put('/sub-departments/:id', controller.updateSubDepartment);
router.delete('/sub-departments/:id', controller.deleteSubDepartment);

// Surgery Type
router.get('/surgery-types', controller.getSurgeryTypes);
router.post('/surgery-types', controller.createSurgeryType);
router.put('/surgery-types/:id', controller.updateSurgeryType);
router.delete('/surgery-types/:id', controller.deleteSurgeryType);

// Symptom
router.get('/symptoms', controller.getSymptoms);
router.post('/symptoms', controller.createSymptom);
router.put('/symptoms/:id', controller.updateSymptom);
router.delete('/symptoms/:id', controller.deleteSymptom);

// Disease
router.get('/diseases', controller.getDiseases);
router.post('/diseases', controller.createDisease);
router.put('/diseases/:id', controller.updateDisease);
router.delete('/diseases/:id', controller.deleteDisease);

// Document Type
router.get('/document-types', controller.getDocumentTypes);
router.post('/document-types', controller.createDocumentType);
router.put('/document-types/:id', controller.updateDocumentType);
router.delete('/document-types/:id', controller.deleteDocumentType);

// Upload Patient Document
router.get('/patient-documents/search', controller.searchAdmissionsForDocuments);
router.get('/patient-documents/report', controller.getPatientDocumentsReport);
router.get('/patient-documents/by-admission/:admissionId', controller.getPatientDocuments);
router.post('/patient-documents/upload', uploadDocument.single('file'), controller.uploadPatientDocument);

// Discharge Type
router.get('/discharge-types', controller.getDischargeTypes);
router.post('/discharge-types', controller.createDischargeType);
router.put('/discharge-types/:id', controller.updateDischargeType);
router.delete('/discharge-types/:id', controller.deleteDischargeType);

// Shift
router.get('/shifts', controller.getShifts);
router.post('/shifts', controller.createShift);
router.put('/shifts/:id', controller.updateShift);
router.delete('/shifts/:id', controller.deleteShift);

router.get('/cc-config', controller.getCcConfig);
router.put('/cc-config', controller.updateCcConfig);

// Provisional Bill
router.get('/provisional-bill/search', controller.searchAdmissionsForProvisionalBill);
router.get('/provisional-bill/search-active', controller.searchActiveAdmissionsForProvisionalBill);
router.get('/provisional-bill/:admissionId', controller.getProvisionalBillDetail);
router.put('/provisional-bill/:admissionId/ward-history-rate', controller.updateWardHistoryRate);
router.post('/provisional-bill/:admissionId/items', controller.addProvisionalBillItem);
router.post('/provisional-bill/:admissionId/add-from-visit', controller.addProvisionalBillItemFromVisit);
router.patch('/provisional-bill/items/:itemId', controller.updateProvisionalBillItem);
router.delete('/provisional-bill/items/:itemId', controller.deleteProvisionalBillItem);
router.put('/provisional-bill/:admissionId/header', controller.updateProvisionalBillHeader);

// Pharmacy Stores (Provisional Bill > Pharmacy > Outside Hospital Store)
router.get('/pharmacy-stores', controller.getPharmacyStores);
router.post('/pharmacy-stores', controller.createPharmacyStore);
router.patch('/pharmacy-stores/:id', controller.updatePharmacyStore);
router.delete('/pharmacy-stores/:id', controller.deletePharmacyStore);
router.get('/provisional-bill/:admissionId/pharmacy-items', controller.listProvisionalPharmacyItems);
router.post('/provisional-bill/:admissionId/pharmacy-items', controller.addProvisionalPharmacyItem);
router.delete('/provisional-bill/pharmacy-items/:itemId', controller.deleteProvisionalPharmacyItem);
router.patch('/provisional-bill/:admissionId/pharmacy-excluded', controller.setPharmacyBillExcluded);
router.patch('/provisional-bill/:admissionId/diagnostic-excluded', controller.setDiagnosticBillExcluded);

// Discharge and Refund
router.get('/discharge-bill/search', controller.searchAdmissionsForDischargeRefund);
router.get('/discharge-bill/doctor-sub-depts', controller.getDoctorSubDeptsForDepartment);
router.get('/discharge-bill/:admissionId', controller.getDischargeBillDetail);
router.post('/discharge-bill/:admissionId/items', controller.addDischargeBillItem);
router.patch('/discharge-bill/items/:itemId', controller.updateDischargeBillItem);
router.delete('/discharge-bill/items/:itemId', controller.deleteDischargeBillItem);
router.put('/discharge-bill/:admissionId/finalize', controller.finalizeDischarge);
// File & Month Status (owner, 2026-12-16) — Super Admin only.
router.get('/month-lock', controller.getMonthLock);
router.get('/month-lock/file', controller.findMonthLockFile);
router.put('/month-lock/:module', controller.setMonthLock);
router.post('/month-lock/open-file', controller.openMonthLockFile);
router.delete('/month-lock/open-file/:id', controller.removeMonthLockOpen);

// Staff Category
router.get('/staff-categories', controller.getStaffCategories);
router.post('/staff-categories', controller.createStaffCategory);
router.put('/staff-categories/:id', controller.updateStaffCategory);
router.delete('/staff-categories/:id', controller.deleteStaffCategory);

// Doctors
router.get('/doctors', controller.getDoctors);
router.post('/doctors', controller.createDoctor);
router.put('/doctors/:id', controller.updateDoctor);
router.patch('/doctors/:id/antenatal-rate', controller.updateDoctorAntenatalRate);
router.delete('/doctors/:id', controller.deleteDoctor);
router.post('/doctors/:id/import-rates', controller.importDoctorSubDeptRates);

// OPD
router.get('/opd/available-doctors', controller.getAvailableDoctors);
router.get('/opd/next-serial', controller.getNextSerialNo);
// Auto Slip # / Admission # (migration 083): the next number (shown on the
// screens), and — Super Admin only — the reserved numbers and the counters.
router.get('/numbers/next/:kind', controller.getNextNumber);
// Antenatal # — year / that year's number / overall (migration 092).
router.get('/numbers/antenatal/next', controller.getNextAntenatalNumber);
router.put('/numbers/antenatal', controller.updateAntenatalCounter);
router.get('/numbers/reserved', controller.listReservedNumbers);
router.post('/numbers/reserved', controller.reserveNumbers);
router.delete('/numbers/reserved/:id', controller.releaseReservedNumber);
router.get('/numbers/counters', controller.getNumberCounters);
router.put('/numbers/counters/:kind', controller.updateNumberCounter);
router.get('/opd/next-mr', controller.getNextMrNo);
router.get('/opd/employee-search', controller.searchEmployees);
router.get('/opd', controller.getOpdVisits);
router.post('/opd', controller.createOpdVisit);
router.post('/opd/:id/print', controller.printOpdVisit);
router.get('/reprint/search', controller.searchForReprint);
router.get('/opd/reprint/:serialNo', controller.reprintOpdVisitBySerial);
// Form Reprint (Reports): a slip's A4 form + its saved vital signs.
router.get('/opd/form-reprint/:serialNo', controller.getOpdFormReprint);
router.put('/opd/form-reprint/vitals', controller.saveOpdFormVitals);
router.get('/opd/cancel/today-list', controller.getTodayOpdVisitsForCancel);
router.get('/opd/cancel/search', controller.searchOpdVisitsForCancel);
router.get('/opd/cancel/antenatal/:id', controller.getAntenatalForCancel);
router.post('/opd/cancel/antenatal/:id', controller.cancelAntenatal);
router.get('/opd/cancel/:id', controller.getOpdVisitForCancel);
router.post('/opd/cancel/:id', controller.cancelOpdVisit);
router.get('/opd/refund/search', controller.searchVisitsForRefund);
router.get('/opd/refund/:source/:id', controller.getVisitForRefund);
router.post('/opd/refund/:source/:id', controller.refundVisit);
router.get('/opd/adjustment/search', controller.searchVisitsForAdjustment);
router.get('/opd/adjustment/:source/:id', controller.getVisitForAdjustment);
router.put('/opd/adjustment/:source/:id', controller.updateVisitPersonalInfo);
router.put('/opd/adjustment/:source/:id/doctor-amount', controller.updateVisitDoctorAmount);
router.put('/opd/adjustment/:source/:id/doctor', controller.updateVisitDoctor);
// Superadmin Full Slip Edit (General OPD / Emergency) — UI is superadmin-only
router.get('/opd/full-edit/:id', controller.getOpdVisitForFullEdit);
router.put('/opd/full-edit/:id', controller.updateOpdVisitFull);
router.get('/opd/full-edit/:id/logs', controller.getOpdVisitEditLogs);
router.get('/slip-edit/search', controller.searchSlipsForFullEdit);
router.get('/slip-edit/:source/:id', controller.getOtherSlipForFullEdit);
router.put('/slip-edit/:source/:id', controller.updateOtherSlip);

// Slip Transfer
router.get('/opd/slip-transfer/search', controller.searchVisitsForSlipTransfer);
router.get('/opd/slip-transfer/:source/:id', controller.getVisitForSlipTransfer);
router.put('/opd/slip-transfer/:source/:id', controller.transferSlipAdmission);
router.get('/opd/balance-slips', controller.getBalanceSlips);
router.post('/opd/:id/receive-balance', controller.receiveBalancePayment);
router.get('/opd/balance-payment/:id/print', controller.getBalancePaymentForPrint);

// Cashier Handover
router.get('/reception-assets', controller.listReceptionAssets);
router.post('/reception-assets', controller.createReceptionAsset);
router.put('/reception-assets/:id', controller.updateReceptionAsset);
router.delete('/reception-assets/:id', controller.deleteReceptionAsset);
router.get('/handover/summary', controller.getHandoverSummary);
router.get('/handover/status-today', controller.getHandoverStatusToday);
router.post('/handover', controller.createHandover);
router.get('/handover', controller.listHandovers);

// Room Category
router.get('/room-categories', controller.getRoomCategories);
router.post('/room-categories', controller.createRoomCategory);
router.put('/room-categories/:id', controller.updateRoomCategory);
router.delete('/room-categories/:id', controller.deleteRoomCategory);

// Bed
router.get('/beds', controller.getBeds);
router.post('/beds', controller.createBed);
router.put('/beds/:id', controller.updateBed);
router.delete('/beds/:id', controller.deleteBed);

// Bill Head
router.get('/bill-heads', controller.getBillHeads);
// Print Order arrows (migration 095) — before /bill-heads/:id.
router.put('/bill-heads/print-order', controller.saveBillHeadPrintOrder);
router.get('/bill-heads/:id', controller.getBillHead);
router.post('/bill-heads', controller.createBillHead);
router.put('/bill-heads/:id', controller.updateBillHead);
router.delete('/bill-heads/:id', controller.deleteBillHead);

// Panel Company
router.get('/panel-companies', controller.getPanelCompanies);
router.get('/panel-companies/:id', controller.getPanelCompany);
router.post('/panel-companies', controller.createPanelCompany);
router.put('/panel-companies/:id', controller.updatePanelCompany);
router.delete('/panel-companies/:id', controller.deletePanelCompany);
router.get('/panel-companies/:id/rate-card', controller.getPanelRateCard);
router.put('/panel-companies/:id/rate-card', controller.savePanelRateCard);

// Panel Employees
router.get('/panel-employees', controller.getPanelEmployees);
router.get('/panel-employees/:id', controller.getPanelEmployee);
router.post('/panel-employees', controller.createPanelEmployee);
router.put('/panel-employees/:id', controller.updatePanelEmployee);
router.delete('/panel-employees/:id', controller.deletePanelEmployee);

// OPD patient lookup by MR#
router.get('/opd/by-mr/:mrNo', controller.getOpdPatientByMrNo);
router.get('/opd/by-phone/:phone', controller.getOpdPatientsByPhone);

// Antenatal
router.get('/antenatal', controller.getAntenatalList);
router.get('/antenatal/by-no/:no', controller.getAntenatalByNo);
router.post('/antenatal', controller.createAntenatal);
router.get('/reports/antenatal', controller.getAntenatalReport);

// Admission
router.get('/admission/available-beds', controller.getAvailableBeds);
router.get('/admission', controller.getAdmissions);
router.get('/admission/by-number/:admissionNo', controller.getAdmissionByNumber);
router.get('/admission/form-print/by-number/:admissionNo', controller.getAdmissionFormPrintData);
router.get('/admission/receiving/search', controller.searchAdmissionsForReceiving);
router.get('/admission/receiving/by-number/:admissionNo', controller.getAdmissionForReceiving);
router.post('/admission/receiving/:admissionId/pay', controller.addAdmissionPayment);
router.get('/admission/receiving/payment/:id/print', controller.getAdmissionPaymentForPrint);

router.get('/admission/discount-refund/by-number/:admissionNo', controller.getAdmissionForDiscountRefund);
router.post('/admission/discount-refund/:admissionId/add', controller.addAdmissionDiscountRefund);
router.get('/admission/panel-billing/search', controller.searchPanelAdmissions);
router.get('/admission/panel-reprint/list', controller.listPanelReprintAdmissions);
router.get('/admission/panel-billing/by-number/:admissionNo', controller.getPanelAdmissionBilling);
router.get('/admission/panel-dummy-discharge-cert/:admissionNo', controller.getPanelDummyDischargeCert);
router.put('/admission/panel-dummy-discharge-cert/:admissionNo', controller.savePanelDummyDischargeCert);
router.patch('/admission/panel-billing/items/:itemId', controller.updatePanelBillingItem);
router.patch('/admission/panel-billing/header/:admissionId', controller.updatePanelBillingHeader);
// Company / Employee by hand — sourceType 'admission' | 'opd'
router.patch('/panel-billing/party/:sourceType/:id', controller.setPanelBillingParty);
router.post('/admission/panel-billing/:admissionId/items', controller.addPanelBillingItem);
router.post('/admission/panel-billing/:admissionId/items/bulk', controller.addPanelBillingItemsBulk);
router.post('/admission/panel-billing/:admissionId/items/override', controller.overrideLiveDetailItem);
router.post('/admission/panel-billing/:admissionId/items/exclude', controller.excludeLiveDetailItem);
router.delete('/admission/panel-billing/items/:itemId', controller.deletePanelBillingItem);

// Panels > Transaction > Billing — OPD (Slip #) side, same screen toggled to
// look up a panel OPD visit by Slip # instead of an admission by Admission #.
router.get('/opd-panel-billing/search', controller.searchPanelOpdVisits);
router.get('/opd-panel-billing/by-serial/:serialNo', controller.getPanelOpdVisitBilling);
router.patch('/opd-panel-billing/items/:itemId', controller.updatePanelOpdBillingItem);
router.patch('/opd-panel-billing/header/:opdVisitId', controller.updatePanelOpdBillingHeader);
router.post('/opd-panel-billing/:opdVisitId/items', controller.addPanelOpdBillingItem);
router.post('/opd-panel-billing/:opdVisitId/items/bulk', controller.addPanelOpdBillingItemsBulk);
router.post('/opd-panel-billing/:opdVisitId/items/override', controller.overridePanelOpdLiveDetailItem);
router.post('/opd-panel-billing/:opdVisitId/items/exclude', controller.excludePanelOpdLiveDetailItem);
router.post('/opd-panel-billing/:opdVisitId/close', controller.closePanelOpdBilling);
router.delete('/opd-panel-billing/items/:itemId', controller.deletePanelOpdBillingItem);

// Panels > Panel Cheque Transaction
router.get('/panel-cheque/summary', controller.getPanelChequeSummary);
router.get('/panel-cheque/report', controller.getPanelChequesReport);
router.get('/panel-cheque/posting-report', controller.getPanelChequePostingReport);
router.get('/panel-cheque/unpaid', controller.getUnpaidPanelAdmissions);
router.post('/panel-cheque/receive', controller.receivePanelCheque);
router.post('/panel-cheque/import/preview', controller.previewPanelChequeImport);
router.post('/panel-cheque/import/confirm', controller.confirmPanelChequeImport);

// Panels > Reports > Medicine Report — bulk import ("Medical Issuance Report for Panel")
router.post('/panel-medicine-issuance/import/preview', controller.previewPanelMedicineIssuanceImport);
router.post('/panel-medicine-issuance/import/confirm', controller.confirmPanelMedicineIssuanceImportBatch);
router.get('/panel-medicine-issuance/report', controller.getPanelMedicineIssuanceReport);
router.post('/panel-medicine-issuance-txn/import/preview', controller.previewPanelMedicineIssuanceTxnImport);
router.post('/panel-medicine-issuance-txn/import/confirm', controller.confirmPanelMedicineIssuanceTxnImportBatch);
router.get('/panel-medicine-issuance-txn/report', controller.getPanelMedicineIssuanceTxnReport);

// Panels > Reports > OPD Admit Report — bulk import ("Admission Wise Panel Report")
router.post('/panel-admit-report/import/preview', controller.previewPanelAdmitReportImport);
router.post('/panel-admit-report/import/confirm', controller.confirmPanelAdmitReportImportBatch);
router.get('/panel-admit-report/report', controller.getPanelAdmitReport);
// Panels > Transaction > OPD Bill
router.get('/panel-opd-bill/search', controller.searchPanelOpdBills);
router.post('/panel-opd-bill/open', controller.openPanelOpdBill);
// Patients List (Excel) slip -> a real panel OPD slip, then its bill.
router.get('/panel-opd-bill/from-patient-visit/:patientVisitId', controller.previewPatientVisitAsOpdSlip);
router.post('/panel-opd-bill/from-patient-visit/:patientVisitId', controller.convertPatientVisitToOpdBill);
router.get('/panel-opd-bill/:billId', controller.getPanelOpdBillDetail);
router.post('/panel-opd-bill/:billId/items', controller.addPanelOpdBillItem);
router.post('/panel-opd-bill/:billId/add-from-visit', controller.addPanelOpdBillItemFromVisit);
router.patch('/panel-opd-bill/items/:itemId', controller.updatePanelOpdBillItem);
router.delete('/panel-opd-bill/items/:itemId', controller.deletePanelOpdBillItem);
router.post('/panel-opd-bill/:billId/pharmacy-items', controller.addPanelOpdBillPharmacyItem);
router.delete('/panel-opd-bill/pharmacy-items/:itemId', controller.deletePanelOpdBillPharmacyItem);
router.patch('/panel-opd-bill/:billId/excluded', controller.setPanelOpdBillExcluded);
router.post('/panel-opd-bill/:billId/close', controller.closePanelOpdBill);
// Panels > Transaction > Distribution OPD
router.get('/panel-opd-dist/search', controller.searchPanelOpdDistributions);
router.get('/panel-opd-dist/:billId', controller.getPanelOpdDistDetail);
router.post('/panel-opd-dist/:billId/items', controller.addPanelOpdDistItem);
router.patch('/panel-opd-dist/items/:itemId', controller.updatePanelOpdDistItem);
router.delete('/panel-opd-dist/items/:itemId', controller.deletePanelOpdDistItem);
router.put('/panel-opd-dist/:billId/finalize', controller.finalizePanelOpdDist);
router.get('/panel-opd-reopen/search', opdFileReopen, controller.searchPanelOpdFilesForReopen);
router.post('/panel-opd-reopen', opdFileReopen, controller.reopenPanelOpdStage);
router.get('/panel-opd-status-history', controller.getPanelOpdStatusHistory);

// Panels > Reports > Doctor Wise Statement — bulk import ("Statement of Consultant for Indoor Files")
router.post('/doctor-statement/import/preview', controller.previewDoctorStatementImport);
router.post('/doctor-statement/import/confirm', controller.confirmDoctorStatementImport);
router.get('/doctor-statement/report', controller.getDoctorStatement);

// Reports > Medicine List (Pharmacy Price List)
router.get('/medicine', controller.getMedicineList);
router.post('/medicine', controller.createMedicine);
router.patch('/medicine/:id', controller.updateMedicine);
router.delete('/medicine/:id', controller.deleteMedicine);
router.post('/medicine/import/preview', controller.previewMedicineImport);
router.post('/medicine/import/confirm', controller.confirmMedicineImport);

// Panels > Parameter > Bill Head (Panel-only)
router.get('/panel-bill-heads', controller.getPanelBillHeads);
router.get('/panel-bill-heads/search', controller.searchPanelBillHeads);
router.post('/panel-bill-heads', controller.createPanelBillHead);
router.put('/panel-bill-heads/:id', controller.updatePanelBillHead);
router.delete('/panel-bill-heads/:id', controller.deletePanelBillHead);
router.post('/panel-bill-heads/:headId/items', controller.addPanelBillHeadItem);
router.delete('/panel-bill-head-items/:itemId', controller.deletePanelBillHeadItem);
router.get('/admission/discharge-certificate/:admissionId', controller.getDischargeCertificate);
router.post('/admission/discharge-certificate/:admissionId', controller.saveDischargeCertificate);
router.get('/reports/discharge-certificate', controller.getDischargeCertificateReport);

router.get('/admission/ot-register/by-number/:admissionNo', controller.getOtRegisterForAdmission);
router.post('/admission/ot-register/:admissionId/save', controller.saveOtRegister);

router.get('/admission/surgery-information/by-number/:admissionNo', controller.getSurgeryInformationForAdmission);
router.post('/admission/surgery-information/:admissionId/save', controller.saveSurgeryInformation);

router.get('/admission/birth-certificate/by-number/:admissionNo', controller.getBirthCertificateForAdmission);
router.post('/admission/birth-certificate/:admissionId/save', controller.saveBirthCertificate);
router.get('/reports/birth-certificate', controller.getBirthCertificateReport);
router.post('/reports/birth-certificate/import', controller.importBirthCertificates);

router.get('/appointment/search', controller.searchSlipsForAppointment);
router.get('/appointment/by-slip/:slipNo', controller.getAppointmentForSlip);
router.post('/appointment/save', controller.saveAppointment);
router.get('/reports/appointment', controller.getAppointmentReport);
router.post('/admission', controller.createAdmission);
router.get('/admission/arrived-visit', controller.getArrivedVisitForNewAdmission);
router.get('/admission/check-duplicate', controller.checkAdmissionNoDuplicate);
router.get('/opd/by-serial/:serialNo', controller.getOpdVisitBySerial);
router.get('/opd/search-for-admission', controller.searchOpdVisitsForAdmission);

// Admission Adjustment
router.get('/admission/adjustment/search', controller.searchAdmissionsForAdjustment);
router.get('/admission/adjustment/:id', controller.getAdmissionForAdjustment);
router.put('/admission/adjustment/:id', controller.updateAdmissionAdjustment);

// Panels → Transaction → Slip Transfer
router.get('/slip-transfer/preview', slipTransfer, controller.getSlipTransferPreview);
router.get('/slip-transfer/admission/:admissionNo', slipTransfer, controller.getSlipTransferVisits);
router.post('/slip-transfer', slipTransfer, controller.transferSlipToAdmission);

// Admission Status Change
router.put('/admission/status/:id', controller.updateAdmissionStatus);
// NB: despite the name, this one is specifically the Wipeout report (kept
// as-is, an existing frontend page already relies on this exact URL) —
// status-change-history below is the general Admit/Discharge/Closed
// transition log.
router.get('/admission/status-change-report', controller.getAdmissionWipeoutReport);
router.get('/pending-files', controller.getPendingFiles);
router.get('/admission/status-change-history', controller.getAdmissionStatusChangeHistory);

// Bed Shifting
router.get('/admission/:id/bed-shifts', controller.getBedShiftHistory);
router.post('/admission/:id/bed-shift', controller.shiftAdmissionBed);
router.patch('/admission/:id/ward-correct', controller.correctAdmissionWard);

// Bed Status
router.put('/beds/:id/status', controller.setBedStatus);

// Consultant Rates
router.get('/doctor-subdept-rates', controller.getDoctorSubDeptRates);
router.get('/consultant-rates', controller.getConsultantRates);
router.post('/consultant-rates', controller.upsertConsultantRate);
router.delete('/consultant-rates/:id', controller.deleteConsultantRate);

// Patient Visits
router.get('/patient-visits/date-counts', controller.getPatientVisitDateCounts);
router.get('/patient-visits/duplicates', controller.findDuplicatePatientVisits);
router.delete('/patient-visits/duplicates', controller.deleteDuplicatePatientVisits);
router.post('/patient-visits/bulk', controller.bulkCreatePatientVisits);
router.post('/admission/generate-from-visits', controller.generateAdmissionsFromVisits);
router.get('/patient-visits/consultants', controller.getConsultantNames);
router.get('/patient-visits/by-admit/:admitNo', controller.getPatientVisitByAdmitNo);
router.get('/patient-visits', controller.getPatientVisits);

// Bill Comparison
router.post('/bill-comparison/import', controller.importBillComparison);
router.get('/bill-comparison', controller.getBillComparisons);

// Panel Billing Detail (bill-head wise)
router.post('/panel-billing/import', controller.importPanelBillingDetail);
router.get('/panel-billing', controller.getPanelBillingDetails);
router.get('/panel-billing/by-admit/:admitNo', controller.getPanelBillingByAdmit);

// Death Certificate
router.get('/admission/search', controller.searchAdmissions);
router.get('/admission/lookup/:admissionNo', controller.lookupAdmissionByNo);
router.post('/death-certificates/import', controller.bulkImportDeathCertificates);
router.post('/death-certificates', controller.createDeathCertificate);
router.get('/death-certificates', controller.getDeathCertificates);
router.put('/death-certificates/:id', controller.updateDeathCertificate);
router.get('/death-certificates/:admissionNo', controller.getDeathCertificate);

// Consultant Statement
router.get('/consultant-statement', controller.getConsultantStatement);

// Inquiries
router.get('/inquiries/revenue-dashboard', controller.getRevenueDashboard);
router.get('/inquiries/revenue-dashboard/cc-bank', controller.getRevenueDashboardCcBank);
router.get('/inquiries/daily-department-statement', controller.getDailyDepartmentStatement);

// Reports
router.get('/reports/department-doctor-performance', controller.getDepartmentDoctorPerformance);
router.get('/reports/admission-wise', controller.getAdmissionWiseReport);
router.get('/reports/ward-wise-bill', controller.getWardWiseBillReport);
router.get('/reports/statement-of-surgery', controller.getStatementOfSurgery);
router.get('/reports/status-wise-admission', controller.getStatusWiseAdmission);
router.get('/inquiries/patient-search', controller.searchPatients);
router.get('/transactions/cash-pending', controller.listCashPending);
router.post('/transactions/cash-pending/:admissionId/receive', controller.receiveCashPending);
router.put('/provisional-bill/:admissionId/cash-pending', controller.setCashPendingMark);
router.get('/transactions/credit-pending', controller.listCreditPending);
router.post('/transactions/credit-pending/settle', controller.settleCreditPending);
router.delete('/transactions/credit-pending/settlement/:id', controller.undoCreditSettlement);
router.get('/reports/admission-distribution', controller.getAdmissionDistribution);
router.get('/reports/ward-wise-payment-distribution', controller.getWardWisePaymentDistribution);
router.get('/reports/cash-pending', controller.cashPendingReport);
router.get('/reports/credit-pending', controller.creditPendingReport);
router.get('/reports/department-monthly-comparison', controller.getDepartmentMonthlyComparison);
router.get('/reports/cancel-refund-history', controller.getCancelRefundHistory);
router.get('/reports/doctor-schedule', controller.getDoctorScheduleReport);
router.get('/reports/general-payment', controller.getGeneralPaymentReport);
router.get('/reports/ot-register', controller.getOtRegisterReport);
router.post('/reports/ot-register/import', controller.importOtRegister);
router.get('/reports/user-date-summary', controller.getUserDateSummary);
router.get('/reports/handover-report', controller.getHandoverReport);

module.exports = router;
