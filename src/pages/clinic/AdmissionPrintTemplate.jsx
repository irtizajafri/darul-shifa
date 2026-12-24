import { RECEIPT_LOGO_DATA_URI } from './receiptLogo';
import { relationParts } from './relationText';
import { fullPatientName } from '../../utils/patientName';

function numToWords(n) {
  if (n === 0) return 'zero';
  const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function cvt(num) {
    if (num === 0) return '';
    if (num < 20) return ones[num] + ' ';
    if (num < 100) return tens[Math.floor(num / 10)] + (num % 10 ? '-' + ones[num % 10] : '') + ' ';
    if (num < 1000) return ones[Math.floor(num / 100)] + ' hundred ' + cvt(num % 100);
    if (num < 100000) return cvt(Math.floor(num / 1000)) + 'thousand ' + cvt(num % 1000);
    return cvt(Math.floor(num / 100000)) + 'lakh ' + cvt(num % 100000);
  }
  return cvt(Math.abs(Math.floor(n))).trim();
}

// 'Wednesday 02-Dec-2026 00:00', as the old software's form (owner, 2026-12-21)
function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  const weekday = dt.toLocaleDateString('en-GB', { weekday: 'long' });
  const p = (n) => String(n).padStart(2, '0');
  const mon = dt.toLocaleDateString('en-GB', { month: 'short' }).slice(0, 3);
  return `${weekday} ${p(dt.getDate())}-${mon}-${dt.getFullYear()} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

// '13-10-2026 15:17' — compact, for the Room / Payment History rows
function fmtShort(d) {
  if (!d) return '';
  const dt = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(dt.getDate())}-${p(dt.getMonth() + 1)}-${dt.getFullYear()} ${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

// `record` — the saved admission's own data (see getAdmissionFormPrintData /
// Admission.jsx): who generated it, real admit time, current room (= the
// room it was discharged from), room shifts, payments, discharge date. The
// typed-in fields still come from `form`.
export function AdmissionPrintTemplate({ form, doctors, roomCategories, availableBeds, isDuplicate, barcodeDataUrl, record = {}, printedBy = '' }) {
  // Old records without a Relation keep the previous S/o / D/o-by-Sex label.
  const rel = relationParts(form, form?.gender === 'female' ? 'D/o' : 'S/o');
  const consultant = doctors.find(d => String(d.id) === String(form.consultantId));
  const roomCat    = roomCategories.find(r => String(r.id) === String(form.roomCategoryId));
  const bed        = availableBeds.find(b => String(b.id) === String(form.bedId));
  const roomCategoryName = record.roomCategoryName || roomCat?.name || '—';
  const roomName         = record.roomName || bed?.name || '—';

  const admitDateTime = fmtDateTime(record.admittedAt || new Date());
  const roomHistory = record.roomHistory || [];
  const payments    = record.payments || [];
  // One A4 sheet whatever the file (owner, 2026-12-21): the more Payment /
  // Room History lines, the tighter the rows (admissionFormPrintUtils CSS).
  // A filled room line wraps to two lines, so it counts 1.5.
  const historyLines = Math.max(4, payments.length)
    + roomHistory.length * 1.5 + Math.max(0, 2 - roomHistory.length);
  const compact = historyLines <= 9 ? '' : historyLines <= 13 ? ' adm-compact-1' : historyLines <= 19 ? ' adm-compact-2' : ' adm-compact-3';

  const statusLabel = { private: 'Private', staff: 'Staff', panel: 'Panel', cc: 'CC', complementary: 'Complementary', jazzcash: 'JazzCash', online: 'Online' }[form.patientCategory] || 'Private';

  const ageStr = `${form.ageYears || 0} Year(s) ${form.ageMonths || 0} Month(s) ${form.ageDays || 0} Day(s)`;

  const advAmt   = parseFloat(form.advancePayment || 0) || 0;
  const advWords = numToWords(Math.floor(advAmt));
  // Panel file, as the old form: Referred By = the panel company, Responsible
  // Party = the employee's code (record, from the server); otherwise what was
  // typed on the Admission form (owner, 2026-12-21).
  const isPanelFile = form.patientCategory === 'panel';
  const referredBy  = (isPanelFile && record.panelCompanyName) || form.referredBy || '';
  const responsible = (isPanelFile && record.panelEmployeeCode) || form.responsibleParty || '';

  return (
    <div className={`adm-print${compact}`}>
      {/* Header — logo and hospital info live in their own full-width divs so the
          logo's width always matches the form's content width. */}
      <div className="adm-print-logo-box">
        <img src={RECEIPT_LOGO_DATA_URI} alt="Darul Shifa" className="adm-print-logo" />
      </div>
      <div className="adm-print-info-box">
        <div className="adm-print-hosp-addr">Jafar-e-Tayyar Co-operative Housing Society, Malir Karachi</div>
        <div className="adm-print-hosp-addr">Ph.:4508390-91, Fax:4508392 Email : darulshifa@yahoo.com</div>
        {isDuplicate && <div className="adm-print-duplicate">Duplicate</div>}
      </div>

      {/* Status bar */}
      <div className="adm-print-status-bar">
        <span>Patients Status: <strong>{statusLabel}</strong></span>
        <span className="adm-print-form-title">ADMISSION FORM</span>
        <span>Printed By: <strong>{printedBy || record.admittedBy || ''}</strong></span>
      </div>

      {/* Fields table */}
      <table className="adm-print-fields">
        <tbody>
          <tr>
            <td className="apf-lbl">Admission #:</td>
            <td className="apf-val">{form.admissionNo}</td>
            <td className="apf-lbl">Admit Date &amp; Time:</td>
            <td className="apf-val">{admitDateTime}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Patient Name:</td>
            <td className="apf-val">{fullPatientName(form.patientTitle, form.patientName)}</td>
            <td className="apf-lbl">{rel.label === 'Self' ? 'Self' : `${rel.label}.:`}</td>
            <td className="apf-val">{rel.name}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Room Category:</td>
            <td className="apf-val">{roomCategoryName}</td>
            <td className="apf-lbl">Room #:</td>
            <td className="apf-val">{roomName}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Age:</td>
            <td className="apf-val">{ageStr}</td>
            <td className="apf-lbl">Gender:</td>
            <td className="apf-val">{form.gender === 'male' ? 'Male' : 'Female'}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Address:</td>
            <td className="apf-val">{form.address}</td>
            <td className="apf-lbl">Phone / Mobile #:</td>
            <td className="apf-val">{form.phoneNo}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Arrived under RMO:</td>
            <td className="apf-val">{form.arrivedUnderRmo || 'Visiting Doctor (RMO)'}</td>
            <td className="apf-lbl">Consultant:</td>
            <td className="apf-val">{consultant?.name || '—'}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Referred By:</td>
            <td className="apf-val">{referredBy}</td>
            <td className="apf-lbl">Pre. Admit #:</td>
            <td className="apf-val">{form.previousAdmission || ''}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Responsible Party:</td>
            <td className="apf-val">{responsible}</td>
            <td className="apf-lbl">Authority Letter:</td>
            <td className="apf-val">{form.authorityLetter ? 'Yes' : 'No'}</td>
          </tr>
          <tr>
            <td className="apf-lbl">Adv. Received:</td>
            <td className="apf-val">Rs. {advAmt.toFixed(2)}</td>
            <td className="apf-lbl">Discharge Date:</td>
            <td className="apf-val">{fmtDateTime(record.dischargeDate)}</td>
          </tr>
        </tbody>
      </table>

      {/* Received line */}
      {/* Always, as the old form — "Rupees zero only" when no advance. */}
      <div className="adm-print-recv-line">
        Received with thanks from {responsible || form.patientName} Rupees {advWords} only.
      </div>

      {/* Room History */}
      <div className="adm-print-section-hdr"><span>ROOM HISTORY</span></div>
      <table className="adm-print-history">
        <tbody>
          {roomHistory.map((h, i) => (
            <tr key={`h-${i}`} className="aph-filled">
              <td>Shifted from <span>{[h.fromCategory, h.fromRoom].filter(Boolean).join(' / ') || '—'}</span></td>
              <td>Category <span>{h.toCategory || ''}</span></td>
              <td>Room # <span>{h.toRoom || ''}</span></td>
              <td>Date &amp; Time <span>{fmtShort(h.shiftedAt)}</span></td>
              <td>By <span>{h.shiftedBy || ''}</span></td>
            </tr>
          ))}
          {/* blank lines left to fill by hand — at least two rows in all */}
          {Array.from({ length: Math.max(0, 2 - roomHistory.length) }, (_, i) => (
            <tr key={i}>
              <td>Shifted <span className="dln dln-md" /></td>
              <td>Category <span className="dln dln-sm" /></td>
              <td>Room # <span className="dln dln-sm" /></td>
              <td>Date &amp; Time <span className="dln dln-md" /></td>
              <td>Sign. <span className="dln dln-sm" /></td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Payment History */}
      <div className="adm-print-section-hdr"><span>PAYMENT HISTORY</span></div>
      <table className="adm-print-history">
        <tbody>
          {payments.map((p, i) => (
            <tr key={`p-${i}`} className="aph-filled">
              <td>Date: <span>{fmtShort(p.date)}</span></td>
              <td>Amount: <span>{Number(p.amount || 0).toFixed(2)}</span></td>
              <td>Slip #: <span>{p.slipNo || ''}</span></td>
              <td>Sig. <span className="dln dln-sm" /></td>
            </tr>
          ))}
          {/* blank lines left to fill by hand — at least four rows in all */}
          {Array.from({ length: Math.max(0, 4 - payments.length) }, (_, i) => (
            <tr key={i}>
              <td>Date: <span className="dln dln-md" /></td>
              <td>Amount: <span className="dln dln-sm" /></td>
              <td>Slip #: <span className="dln dln-sm" /></td>
              <td>Sig. <span className="dln dln-sm" /></td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Halafnama */}
      <div className="adm-print-oath">
        <div className="adm-print-oath-title">حلف نامہ</div>
        {/* Old software's wording (owner, 2026-12-21) + the refund line this form always had. */}
        <p className="adm-print-oath-text" dir="rtl">
میں / ہم بخوبی واقف ہوں / ہیں کہ یہ ایک نجی ہسپتال ہے اور یہ کہ مجھے / ہمیں ہر اس سروس / سہولت (جو مجھے / ہمیں مہیا کی جائے گی) کا معاوضہ ادا کرنا ہے۔ میں / ہم اللہ کو حاضر و ناظر جان کر یہ وعدہ کرتا ہوں / کرتی ہوں / کرتے ہیں کہ میں / ہم ہسپتال کے بل کی ادائیگی کروں گا / کروں گی / کریں گے۔ کسی بھی قسم کا ریفنڈ صرف صاحب دستخط شخص کو دیا جائے گا۔</p>
      </div>

      {/* Signature row */}
      <div className="adm-print-sig-row">
        <span>Name: <span className="dln dln-lg" /></span>
        <span>Signature: <span className="dln dln-lg" /></span>
      </div>
      <div className="adm-print-sig-row">
        <span>Address: <span className="dln dln-lg" /></span>
        <span>Phone #: <span className="dln dln-lg" /></span>
      </div>

      {/* Diagnosis */}
      <table className="adm-print-diag">
        <tbody>
          <tr>
            <td className="apd-lbl">Provisional Diagnosis</td>
            <td className="apd-val"></td>
            <td className="apd-lbl apd-lbl-sm">Code Number</td>
            <td className="apd-val apd-val-sm apd-val--tall"></td>
          </tr>
          <tr>
            <td className="apd-lbl">Final Diagnosis</td>
            <td colSpan={3} className="apd-val"></td>
          </tr>
          <tr>
            <td className="apd-lbl">Operations</td>
            <td colSpan={3} className="apd-val apd-val--tall"></td>
          </tr>
        </tbody>
      </table>

      {/* Footer — form code + barcode */}
      <div className="adm-print-footer">
        <span className="adm-print-form-code">REC/FM/001-05-00</span>
        {barcodeDataUrl && <img src={barcodeDataUrl} alt="" className="adm-print-barcode" />}
      </div>
    </div>
  );
}
