import { buildReceiptHtml } from './receiptUtils';

// ── Receiving against Admission — payment receipt ────────────────────────────
// Printed in the OPD A6 slip's own design (buildReceiptHtml, untouched) — same
// as the Admission Deposit and Receive Balance Slip receipts (owner,
// 2026-12-03). The old receipt forced a 148×105mm page; with A4 / A5 paper
// loaded the printer turned it landscape and put it small in the middle of
// the sheet. buildReceiptHtml prints at true A6 size at the top of whatever
// paper is loaded (see its @media print note).
// Same arguments as before, so Receiving against Admission, Cash Pending
// Transaction and Reports → Reprint print it unchanged.
export function buildAdmissionPaymentReceiptHtml({ payment, admission, printedBy, barcodeDataUrl, isDuplicate }) {
  const amount = Number(payment?.amount) || 0;
  const serialNo = String(payment?.serialNo || '').trim();
  const num = (v) => (v === '' || v == null ? null : Number(v));

  const visit = {
    serialNo,
    department: 'Admission Receiving',
    patientType: admission?.patientTitle || '',
    patientName: admission?.patientName || '',
    mrNo: admission?.mrNo ?? null,
    age: num(admission?.ageYears),
    ageMonths: num(admission?.ageMonths) || 0,
    ageDays: num(admission?.ageDays) || 0,
    createdAt: payment?.receivedAt || payment?.createdAt || new Date(),
    // On a DUPLICATE the slip also names who took the money (migration 091).
    createdByName: payment?.createdByName || '',
    referredBy: '',
    // The slip's own "Admission #" line (shown when these three are set).
    admitPatient: true,
    adjustPayment: true,
    admitNo: admission?.admissionNo || '',
    doctors: [{
      doctor: null,
      subDept: { name: payment?.againstCashPending ? 'Admission Receiving (Cash Pending)' : 'Admission Receiving' },
      amount,
    }],
    totalAmount: amount,
    discount: 0,
    receive: amount,
    // cash / cc / jazzcash / online, as taken (receivingMode on the server).
    paymentType: payment?.paymentType || 'cash',
  };

  return buildReceiptHtml({ visit, tokenNo: 0, isDuplicate: !!isDuplicate, barcodeDataUrl, printedBy })
    .replace(/<title>[^<]*<\/title>/, `<title>Receiving Slip - ${serialNo}</title>`);
}
