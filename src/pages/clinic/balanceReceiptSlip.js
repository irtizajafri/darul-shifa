import JsBarcode from 'jsbarcode';
import { buildReceiptHtml } from './receiptUtils';

// Receive Balance Slip receipt (owner, 2026-12-03) — money taken against an
// OPD slip's balance had no paper at all. Printed in the OPD A6 slip's own
// design (buildReceiptHtml, untouched) under the receipt's own Slip #, right
// after the balance is taken, and again from Reports → Reprint (DUPLICATE).
//
// payment — the ClinicOpdBalancePayment row; visit — its OPD slip
// (getBalancePaymentForPrint on the server returns both).
export function buildBalanceReceiptHtml({ payment, visit, printedBy, isDuplicate = false }) {
  const amount = Number(payment?.amount) || 0;
  const serialNo = String(payment?.serialNo || '').trim();

  let barcodeDataUrl = '';
  if (serialNo) {
    try {
      const canvas = document.createElement('canvas');
      JsBarcode(canvas, serialNo, { format: 'CODE128', width: 2, height: 48, displayValue: true, fontSize: 11, margin: 4 });
      barcodeDataUrl = canvas.toDataURL('image/png');
    } catch { barcodeDataUrl = ''; }
  }

  const doc = {
    serialNo,
    department: 'Balance Receipt',
    patientType: visit?.patientType || '',
    patientName: visit?.patientName || '',
    mrNo: visit?.mrNo ?? null,
    age: visit?.age ?? null,
    ageMonths: visit?.ageMonths || 0,
    ageDays: visit?.ageDays || 0,
    createdAt: payment?.receivedAt || payment?.createdAt || new Date(),
    createdByName: payment?.createdByName || '',
    referredBy: '',
    doctors: [{ doctor: null, subDept: { name: `Balance of Slip # ${visit?.serialNo || ''}` }, amount }],
    totalAmount: amount,
    discount: 0,
    receive: amount,
    // cash / cc / jazzcash / online, as taken (receivingMode on the server).
    paymentType: payment?.paymentType || 'cash',
  };

  return buildReceiptHtml({ visit: doc, tokenNo: 0, isDuplicate: !!isDuplicate, barcodeDataUrl, printedBy })
    .replace(/<title>[^<]*<\/title>/, `<title>Balance Receipt - ${serialNo}</title>`);
}
