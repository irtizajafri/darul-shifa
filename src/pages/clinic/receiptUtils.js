import { RECEIPT_LOGO_DATA_URI } from './receiptLogo';
import { BETA_WATERMARK_HTML } from './betaWatermark';
import { fullPatientName } from '../../utils/patientName';

// ── Number to Words (Rupees) ──────────────────────────────────────────────────
const ONES = ['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine',
  'Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
const TENS = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];

function _w(n) {
  if (n === 0) return '';
  if (n < 20) return ONES[n] + ' ';
  if (n < 100) return TENS[Math.floor(n / 10)] + ' ' + _w(n % 10);
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' Hundred ' + _w(n % 100);
  if (n < 100000) return _w(Math.floor(n / 1000)) + 'Thousand ' + _w(n % 1000);
  if (n < 10000000) return _w(Math.floor(n / 100000)) + 'Lakh ' + _w(n % 100000);
  return _w(Math.floor(n / 10000000)) + 'Crore ' + _w(n % 10000000);
}

export function numberToWords(n) {
  const num = Math.round(Math.abs(n || 0));
  if (num === 0) return 'Zero Only';
  return _w(num).replace(/\s+/g, ' ').trim() + ' Only';
}

// ── Invoice label from payment type ──────────────────────────────────────────
// Owner, 2026-12-09: Panel → PANEL INVOICE; an Admit Patient + Adjust Payment
// slip (its amount goes to the admission's bill, nothing is taken here) →
// CASH IPD INVOICE — a panel patient's stays PANEL INVOICE; CC stays CREDIT INVOICE.
export function invoiceLabel(paymentType, { adjusted = false } = {}) {
  if (paymentType === 'panel') return 'PANEL INVOICE';
  if (adjusted) return 'CASH IPD INVOICE';
  switch (paymentType) {
    case 'cc':        return 'CREDIT INVOICE';
    case 'jazzcash':  return 'JAZZCASH';
    case 'online':    return 'ONLINE';
    case 'complementary': return 'COMPLEMENTARY';
    default:          return 'CASH INVOICE';
  }
}

// ── Receipt HTML ──────────────────────────────────────────────────────────────
export function buildReceiptHtml({ visit, tokenNo, isDuplicate, barcodeDataUrl, printedBy }) {
  const doc = visit;
  const docEntries = doc.doctors || [];
  // Distinct performing doctors (a visit can have multiple selected services/doctors) —
  // each gets its own row below the info-grid: name on the left, qualification/speciality parallel on the right.
  const seenDoctors = new Map();
  docEntries.forEach((d) => {
    const doctor = d.doctor;
    if (doctor?.name && !seenDoctors.has(doctor.name)) seenDoctors.set(doctor.name, doctor);
  });
  // Miscellaneous doesn't show doctor selection on the entry screen (it's not a real
  // consultation — items are just billed via a doctor record under the hood), so don't
  // print doctor rows on that slip either.
  const HIDE_DOCTOR_DEPTS = ['miscellaneous'];
  const hideDoctorRows = HIDE_DOCTOR_DEPTS.includes(String(doc.department || '').trim().toLowerCase());
  const doctorRowsHtml = hideDoctorRows ? '' : [...seenDoctors.values()].map((doctor) => {
    const extra = [doctor.qualification, doctor.speciality].filter(Boolean).join(', ');
    const days = (doctor.consultantDays || []).join(', ');
    const metaHtml = (extra || days)
      ? `<div class="doctor-meta">${extra ? `<span class="doctor-qual">${extra}</span>` : ''}${days ? `<span class="doctor-days">${days}</span>` : ''}</div>`
      : '';
    return `<div class="doctor-row"><span class="doctor-name">${doctor.name}</span>${metaHtml}</div>`;
  }).join('');

  const pt = doc.paymentType;
  // Panel slip (owner, 2026-12-18): the company pays later, so every amount
  // on the patient's slip prints 0.00 — service lines, Total, Received,
  // Balance and Grand Total. Only the print; the saved amounts don't change.
  const isPanelSlip = pt === 'panel';
  const label = invoiceLabel(pt, { adjusted: !!(doc.admitPatient && doc.adjustPayment) });
  const isComplementary = pt === 'complementary';

  const total     = isComplementary ? 0 : (doc.totalAmount || 0);
  const discount  = isComplementary ? 0 : (doc.discount   || 0);
  const received  = isComplementary ? 0 : (doc.receive    || 0);
  // doc.totalAmount already includes the CC surcharge (if any) — back it out
  // to get the pre-discount subtotal of the line items.
  const ccCharge     = isComplementary ? 0 : (doc.ccCharge     || 0);
  const ccPercentage = doc.ccPercentage || 0;
  const ccMinAmount  = doc.ccMinAmount  || 0;
  const preChargeTotal = Math.max(0, total - ccCharge);
  const grossAmt  = preChargeTotal + discount;
  const balance   = Math.max(0, total - received);

  // Duplicate: Printed By is whoever reprints it — also show who originally
  // made the slip (the ID it was created from).
  const createdByLine = isDuplicate && doc.createdByName ? doc.createdByName : '';

  // Admit Patient + Adjust Payment slip — its amount goes to this admission's
  // bill, so the slip names the admission it was adjusted against.
  const adjustedAdmitNo = doc.admitPatient && doc.adjustPayment && doc.admitNo ? String(doc.admitNo).trim() : '';

  const ageStr = [
    doc.age != null ? `${doc.age} Year(s)` : '0 Year(s)',
    `${doc.ageMonths || 0} Month(s)`,
    `${doc.ageDays   || 0} Day(s)`,
  ].join(' ');

  const visitDate = new Date(doc.createdAt);
  const dateStr = visitDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    .replace(/ /g, '/');
  const timeStr = visitDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  const fmt = (v) => Number(isPanelSlip ? 0 : (v || 0)).toFixed(2);

  // Token # is only meaningful for doctor-consultation departments (Dental/Therapy) —
  // Lab/Ultrasound/Radiology/Blood Bank/Misc/General OPD don't show it on the slip.
  // Token # shows for these departments (Ultrasound added, owner 2026-12-09).
  const TOKEN_DEPTS = ['dental opd', 'therapy', 'ultra sound, echo & color doppler'];
  const showToken = TOKEN_DEPTS.includes(String(doc.department || '').trim().toLowerCase()) && tokenNo > 0;

  // Administrative Expenses (Doctor Parameter's own toggle+rate) is added
  // to the visit's Total automatically when that doctor is picked (see
  // GeneralOPD's grandTotal) but deliberately NOT stored on the individual
  // ClinicOpdVisitDoctor row itself (that would overstate doctor-wise
  // revenue reports and doctor-fee-split reporting) — so it's folded back
  // in here, display-only, onto that doctor's first line item, so the
  // printed amount next to each service still adds up to the Total below.
  const shownAdminExpenseDoctors = new Set();
  // Only the admin charge this slip really carries is folded in (owner,
  // 2026-12-04): a doctor's charge can be off in some departments
  // (migration 094), so the doctor's switch alone doesn't mean this slip was
  // charged. Charged = total − CC charge − (fees − discount). Complementary
  // slips keep the display they always had.
  const feeGross = docEntries.reduce((s, d) => s + Number(d.amount || 0), 0);
  let adminLeft = isComplementary ? Infinity
    : Math.max(0, Math.round((total - ccCharge - Math.max(0, feeGross - discount)) * 100) / 100);
  const lineItemsHtml = (docEntries.length ? docEntries : [{ subDept: { name: doc.department || 'OPD' }, amount: grossAmt }])
    .map((d) => {
      let amt = d.amount;
      const adminRate = Number(d.doctor?.administrativeExpenseRate || 0);
      if (d.doctor?.administrativeExpenseEnabled && !shownAdminExpenseDoctors.has(d.doctor.id) && adminLeft >= adminRate - 0.005) {
        amt = Number(amt || 0) + adminRate;
        adminLeft -= adminRate;
        shownAdminExpenseDoctors.add(d.doctor.id);
      }
      return `<div class="line-item"><span>${(d.subDept?.name || '').toUpperCase()}${d.quantity > 1 ? ` x${d.quantity}` : ''}</span><span>${fmt(amt)}</span></div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<title>OPD Receipt - ${doc.serialNo}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  /* A6 landscape usable height is only ~105mm (~367px) minus margins — every
     size below is deliberately tight (not just "small") so that a slip with
     several line items (e.g. a Lab slip with 3-4 tests) still fits on ONE
     page instead of spilling onto a 2nd. The logo was the single biggest
     offender at a fixed 100px (~27% of the whole usable height on its own). */
  body { font-family: Arial, sans-serif; font-size: 9.5px; color: #000; background:#fff; width:520px; margin:auto; padding:6px 10px; }
  /* Logo box takes the SAME width as the rest of the slip content (body minus padding) */
  .logo-box { width:100%; }
  .logo-box .logo-img { width:100%; height:48px; object-fit:contain; }
  .address-box { text-align:center; margin-top:2px; }
  .address-box .address { font-size:8px; font-weight:700; margin-top:1px; color:#000; }
  .divider { border-top:1px solid #000; margin:3px 0; }
  .divider.thick { border-top:2px solid #000; }

  .info-grid { display:grid; grid-template-columns: 1.1fr 1fr 1fr; row-gap:2px; margin-top:2px; }
  .info-grid span { font-size:9px; }
  .info-grid .lbl { font-weight:600; }

  .doctor-row { display:flex; justify-content:space-between; align-items:flex-start; gap:8px; font-size:9.5px; margin-top:2px; }
  .doctor-row .doctor-name { font-weight:700; font-size:11px; }
  .doctor-meta { display:flex; flex-direction:column; align-items:flex-end; }
  .doctor-row .doctor-qual { font-weight:700; color:#333; text-align:right; }
  .doctor-row .doctor-days { font-size:8px; font-weight:400; color:#555; text-align:right; margin-top:1px; }

  .line-item { display:flex; justify-content:space-between; font-size:9.5px; padding:1px 0; }

  .amount-row { display:flex; justify-content:space-between; padding: 1px 0; font-size:9.5px; }
  .amount-row.total { font-weight:700; }
  .amount-row.balance-row { font-weight:700; color:#b91c1c; }
  .amount-row.grand { font-weight:700; border-top:2px double #000; margin-top:2px; padding-top:2px; font-size:10.5px; }

  .invoice-row { display:flex; justify-content:space-between; align-items:center; margin-top:2px; }
  .invoice-left { display:flex; align-items:baseline; gap:8px; }
  .duplicate-lbl { font-weight:700; font-size:10.5px; }
  .invoice-label { font-size:13px; font-weight:900; }
  .received-lbl { font-size:10.5px; font-weight:700; }

  .in-words { font-size:8.5px; margin: 3px 0 1px; }
  .disclaimer { font-size:7.5px; text-align:right; margin-top:3px; margin-left:auto; max-width:280px; color:#111; }

  .bottom { display:flex; justify-content:space-between; align-items:flex-end; margin-top:5px; }
  .barcode-area { display:flex; align-items:center; gap:10px; }
  .barcode-area img { height:28px; }
  .token-badge { display:flex; flex-direction:column; align-items:center; line-height:1; }
  .token-badge-lbl { font-size:7px; font-weight:700; letter-spacing:0.5px; text-transform:uppercase; }
  .token-badge-no { font-size:22px; font-weight:900; }
  .footer-urdu { font-size:7.5px; text-align:right; direction:rtl; max-width:280px; }

  /* Safety net: if content is ever unusually long (very long patient name,
     many doctors in Perform By) and a 2nd page becomes unavoidable, at least
     no single line gets visually sliced in half across the page break. */
  .info-grid, .line-item, .amount-row, .invoice-row, .bottom {
    page-break-inside: avoid;
  }

  @media print {
    /* Print at a FIXED physical A6 size on WHATEVER paper is loaded.
       size:auto = don't force a paper size, just use whatever the printer
       has (A6/A5/A4/A3). The body is then pinned to a fixed 148mm width (A6
       landscape width) so the slip always renders at true A6 size: on A6 paper
       it fills the sheet, on bigger paper it sits at the top-left corner at
       actual size with blank space around it. Because there's no page-size
       MISMATCH, the driver never shrinks/scales the slip ("thora sa content"),
       which is what a forced 148×105 @page caused on printers lacking A6.
       5mm padding keeps content off the physical edge (printers can't print
       edge-to-edge); height is left natural so nothing is ever clipped. */
    @page { size: auto; margin: 0; }
    html, body { margin: 0; padding: 0; }
    body { width: 148mm; margin: 0 auto; padding: 5mm; }
  }
</style>
</head>
<body>
${BETA_WATERMARK_HTML}
  <div class="logo-box">
    <img class="logo-img" src="${RECEIPT_LOGO_DATA_URI}" alt="logo" />
  </div>
  <div class="address-box">
    <div class="address">Jafar-e-Tayyar Co-operative Housing Society, Malir Karachi &nbsp; Ph.:4508390-91</div>
  </div>

  ${isDuplicate ? '<div style="text-align:center;color:red;font-weight:900;font-size:14px;letter-spacing:2px;">DUPLICATE</div>' : ''}

  <div class="info-grid">
    <span><span class="lbl">Serial #:</span> ${doc.serialNo}</span>
    <span><span class="lbl">Date :</span> ${dateStr} ${timeStr}</span>
    <span><span class="lbl">Printed By:</span> ${printedBy || '—'}${createdByLine ? `<br/><span class="lbl">Created By:</span> ${createdByLine}` : ''}</span>

    <span><span class="lbl">Patient :</span> ${fullPatientName(doc.patientType, doc.patientName)}</span>
    ${doc.mrNo ? `<span><span class="lbl">MR #:</span> ${doc.mrNo}</span>` : '<span></span>'}
    <span><span class="lbl">Age:</span> ${ageStr}</span>

    ${doc.referredBy && String(doc.referredBy).trim() ? `<span><span class="lbl">Ref. By</span> &nbsp;${doc.referredBy}</span>` : '<span></span>'}
    ${adjustedAdmitNo ? `<span><span class="lbl">Admission #:</span> ${adjustedAdmitNo}</span>` : '<span></span>'}
    <span></span>

    ${doc.antenatalNo && String(doc.antenatalNo).trim().toUpperCase() !== 'NA' ? `<span><span class="lbl">Antenatal #:</span> ${doc.antenatalNo}</span>` : '<span></span>'}
    ${doc.panelCompanyName ? `<span><span class="lbl">Company:</span> ${doc.panelCompanyName}</span>` : '<span></span>'}
    ${doc.panelEmployeeName ? `<span><span class="lbl">Employee:</span> ${doc.panelEmployeeName}</span>` : '<span></span>'}
  </div>

  <div class="divider"></div>

  ${lineItemsHtml}

  <div class="divider"></div>
  <div class="amount-row total"><span>Total:</span><span>${fmt(grossAmt)}</span></div>
  ${discount > 0 ? `<div class="amount-row"><span>Discount:</span><span>${fmt(discount)}</span></div>` : ''}
  ${ccCharge > 0 ? `<div class="amount-row"><span>CC Charge (${ccPercentage}%, Min ${fmt(ccMinAmount)}):</span><span>${fmt(ccCharge)}</span></div>` : ''}
  ${ccCharge === 0 && pt === 'cc' && (ccPercentage > 0 || ccMinAmount > 0) ? `<div class="amount-row"><span>CC Charge (${ccPercentage}%, Min ${fmt(ccMinAmount)}):</span><span>Not Applied</span></div>` : ''}

  <div class="divider"></div>
  <div class="invoice-row">
    <div class="invoice-left">
      ${isDuplicate ? '<span class="duplicate-lbl">Duplicate</span>' : ''}
      <span class="invoice-label">${label}</span>
    </div>
    <span class="received-lbl">Received&nbsp;&nbsp;${fmt(received)}</span>
  </div>
  ${isPanelSlip ? `<div class="amount-row"><span>Balance:</span><span>${fmt(0)}</span></div>` : balance > 0.01 ? `<div class="amount-row balance-row"><span>Balance:</span><span>${fmt(balance)}</span></div>` : ''}

  <div class="divider"></div>
  <div class="amount-row grand"><span>Grand Total:</span><span>${fmt(total)}</span></div>

  <div class="in-words">Received Rupees ${isComplementary ? 'Zero (Complementary)' : numberToWords(received)}</div>

  ${doctorRowsHtml}

  <div class="disclaimer">All Amount Received From Patients Treated As DONATION &amp; Exempt From Tax</div>

  <div class="bottom">
    <div class="barcode-area">
      ${barcodeDataUrl ? `<img src="${barcodeDataUrl}" alt="barcode"/>` : ''}
      ${showToken ? `<div class="token-badge"><span class="token-badge-lbl">Token</span><span class="token-badge-no">${tokenNo}</span></div>` : ''}
    </div>
    <div class="footer-urdu">اسپتال کے کیش کاؤنٹر کے علاوہ کسی بھی شخص کو کسی بھی قسم کی ادائیگی نہ کریں۔ بصورت دیگر اسپتال ذمہ دار نہ ہوگا۔</div>
  </div>

  <script>window.onload = function(){ window.print(); }</script>
</body>
</html>`;
}
