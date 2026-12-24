import JsBarcode from 'jsbarcode';
import { buildReceiptHtml } from './receiptUtils';

// Admission deposit slip (owner, 2026-12-02) — printed in the OPD A6 slip's
// own design (buildReceiptHtml, the "Save & Print" slip), even when the
// advance is 0. The admission is handed to that builder in an OPD visit's
// shape; the builder itself is untouched, so OPD slips can't change.
//
// created — the saved ClinicAdmission (numbers the server gave on save);
// form    — the Admission screen's form; consultant — the picked doctor.
// Reprint (Reports → Reprint, Slip #) passes the saved admission as both
// `created` and `form` (same field names) and isDuplicate: true.
export function buildAdmissionDepositSlipHtml({ created, form, consultant, printedBy, isDuplicate = false }) {
  const advance = Math.max(0, parseFloat(form.advancePayment || 0) || 0);
  const serialNo = String(created?.serialNo || form.serialNo || '').trim();
  const admissionNo = String(created?.admissionNo || form.admissionNo || '').trim();

  let barcodeDataUrl = '';
  if (serialNo) {
    try {
      const canvas = document.createElement('canvas');
      JsBarcode(canvas, serialNo, { format: 'CODE128', width: 2, height: 48, displayValue: true, fontSize: 11, margin: 4 });
      barcodeDataUrl = canvas.toDataURL('image/png');
    } catch { barcodeDataUrl = ''; }
  }

  const num = (v) => (v === '' || v == null ? null : Number(v));
  const visit = {
    serialNo,
    department: 'Admission',
    patientType: created?.patientTitle || form.patientTitle || '',
    patientName: created?.patientName || form.patientName || '',
    mrNo: created?.mrNo ?? (form.mrNo || null),
    age: num(form.ageYears),
    ageMonths: num(form.ageMonths) || 0,
    ageDays: num(form.ageDays) || 0,
    createdAt: created?.createdAt || new Date(),
    // On a reprint (DUPLICATE) the slip also names who made the admission.
    createdByName: created?.createdByName || '',
    referredBy: form.referredBy || '',
    // The slip's own "Admission #" line (shown when these three are set).
    admitPatient: true,
    adjustPayment: true,
    admitNo: admissionNo,
    doctors: [{
      // Consultant prints under the amounts, like the doctor on an OPD slip.
      doctor: consultant?.name ? { name: consultant.name, qualification: consultant.qualification, speciality: consultant.speciality } : null,
      subDept: { name: 'Admission Deposit' },
      amount: advance,
    }],
    totalAmount: advance,
    discount: 0,
    receive: advance,
    // The advance is paid the patient category's way (CC / JazzCash / Online),
    // else cash. Panel pays no advance (0) — its slip says CREDIT INVOICE like
    // a panel OPD slip.
    paymentType: ['cc', 'jazzcash', 'online', 'panel'].includes(form.patientCategory) ? form.patientCategory : 'cash',
  };

  return buildReceiptHtml({ visit, tokenNo: 0, isDuplicate: !!isDuplicate, barcodeDataUrl, printedBy })
    .replace(/<title>[^<]*<\/title>/, `<title>Admission Deposit - ${serialNo}</title>`);
}
