import { openPrintWindow } from '../../utils/printRelay';
import { numToWords } from '../../utils/numToWords';
import { PHARMACY_NAME, fmtDate, fmtQty, fmtAmt } from './pharmacyApi';

// GIN Report print as bills (owner, 2026-12-17: "print preview bill format
// me banao"; Patient-wise and Medicine-wise bill-like too). Look of the
// Provisional Bill print (Arial 7.5–8pt, boxed item table, total in words) on
// a plain A5 page — not the letterhead (owner: "letter head jesa nhi, normal
// A5 jesa, bill format bs"), with the bill's own heading.
//   Details       — one bill per patient, each on its own page.
//   Patient-wise  — one bill-style list, a line per patient.
//   Medicine-wise — one bill-style list, a line per medicine.
// No browser header / footer (owner: "header footer hatado"): the page has
// no margin, since Chrome prints its date / title / link / page number only
// inside a page margin. The A5 page's own 8mm top / bottom are a spacer row
// repeating on every printed page (.pg thead / tfoot), the 7mm sides the
// body's width. No signature / printed-on lines either.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const words = (n) => `RS. ${numToWords(Math.floor(Math.abs(Number(n) || 0))).toUpperCase() || 'ZERO'} ONLY.`;

const CSS = `
* { margin: 0; padding: 0; box-sizing: border-box; }
@page { size: A5 portrait; margin: 0; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 8pt; color: #000; background: #fff; width: 134mm; margin: 0 auto; }
.bill { page-break-after: always; }
.bill:last-child { page-break-after: auto; }
.pg { width: 100%; border-collapse: collapse; }
.pg > thead { display: table-header-group; }
.pg > tfoot { display: table-footer-group; }
.pg > thead > tr > td, .pg > tfoot > tr > td, .pg > tbody > tr > td { padding: 0; border: 0; }
.pg-top { height: 8mm; }
.pg-bot { height: 8mm; }
.t-row { display: flex; align-items: baseline; justify-content: center; margin-bottom: 1px; }
.t-title { font-weight: 900; font-size: 11pt; text-decoration: underline; }
.t-sub { text-align: center; font-weight: 700; font-size: 7.5pt; margin-bottom: 6px; letter-spacing: .3px; }
.hdr { width: 100%; border-collapse: collapse; font-size: 7.5pt; margin-bottom: 6px; }
.hdr td { padding: 1px 3px; vertical-align: top; }
.hdr .l { font-weight: 700; white-space: nowrap; }
.hdr .v { padding-right: 4px; }
.items { width: 100%; border-collapse: collapse; font-size: 7.5pt; }
.items th, .items td { border: 1px solid #999; padding: 1px 5px; }
.items th { background: #eee; text-align: left; }
.items .r { text-align: right; white-space: nowrap; }
.items .c { text-align: center; }
.items .code { display: block; font-size: 6.5pt; color: #444; }
.items thead { display: table-header-group; }
.items tr { page-break-inside: avoid; }
.grand td { font-weight: 700; border-top: 2px double #000 !important; }
.words { font-size: 7.5pt; font-weight: 700; margin: 5px 0; }
`;

const now = () => new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const period = (a, b) => (a && b && fmtDate(a) !== fmtDate(b) ? `${fmtDate(a)} to ${fmtDate(b)}` : fmtDate(a || b));
const hdrRow = (cells) => `<tr>${cells.map(([l, v]) => `<td class="l">${esc(l)}</td><td class="v">${esc(v)}</td>`).join('')}</tr>`;
// One bill inside the page spacer (8mm top / bottom on every printed page).
const page = (inner) => `<section class="bill"><table class="pg"><thead><tr><td><div class="pg-top"></div></td></tr></thead><tfoot><tr><td><div class="pg-bot"></div></td></tr></tfoot><tbody><tr><td>${inner}</td></tr></tbody></table></section>`;

function patientBill(b) {
  const idRow = b.adm ? ['Admission #:', b.adm] : b.slip ? ['Panel Slip #:', b.slip] : ['Type:', 'Department issue'];
  return page(`
<div class="t-row"><span class="t-title">PHARMACY BILL</span></div>
<div class="t-sub">${esc(PHARMACY_NAME)}</div>
<table class="hdr"><tbody>
${hdrRow([['Patient:', b.ref ? (b.name || '—') : 'General (no patient)'], idRow, ['Date:', period(b.first, b.last)]])}
${hdrRow([['Department:', b.depts.join(', ')], ['GINs:', String(b.gins)], ['Printed:', now()]])}
</tbody></table>
<table class="items"><thead><tr><th class="c" style="width:9mm">S.No</th><th>Medicine</th><th style="width:12mm">Pack</th><th class="r" style="width:12mm">Qty</th><th class="r" style="width:17mm">Rate</th><th class="r" style="width:21mm">Amount</th></tr></thead>
<tbody>${b.items.map((m, i) => `<tr><td class="c">${i + 1}</td><td>${esc(m.name)}${m.code ? `<span class="code">${esc(m.code)}</span>` : ''}</td><td>${esc(m.pack)}</td><td class="r">${fmtQty(m.qty)}</td><td class="r">${fmtAmt(m.rate)}</td><td class="r">${fmtAmt(m.amount)}</td></tr>`).join('')}
<tr class="grand"><td></td><td>Total (${b.items.length} ${b.items.length === 1 ? 'item' : 'items'})</td><td></td><td class="r">${fmtQty(b.qty)}</td><td></td><td class="r">${fmtAmt(b.amount)}</td></tr></tbody></table>
<div class="words">Total Amount: ${esc(words(b.amount))}</div>`);
}

function listBill(title, criteria, head, widths, rows, foot, total) {
  return page(`
<div class="t-row"><span class="t-title">${esc(title)}</span></div>
<div class="t-sub">${esc(PHARMACY_NAME)}</div>
<table class="hdr"><tbody>${hdrRow([['Report:', criteria], ['Printed:', now()]])}</tbody></table>
<table class="items"><thead><tr><th class="c" style="width:9mm">S.No</th>${head.map(([h, r], i) => `<th class="${r ? 'r' : ''}"${widths[i] ? ` style="width:${widths[i]}"` : ''}>${esc(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map((r, i) => `<tr><td class="c">${i + 1}</td>${r.map((v, j) => `<td class="${head[j][1] ? 'r' : ''}">${esc(v)}</td>`).join('')}</tr>`).join('')}
<tr class="grand"><td></td>${foot.map((v, j) => `<td class="${head[j][1] ? 'r' : ''}">${esc(v)}</td>`).join('')}</tr></tbody></table>
<div class="words">Total Amount: ${esc(words(total))}</div>`);
}

// view: 'details' | 'patient' | 'medicine'; table: the GIN Report table as
// shown on screen (details carries .bills).
export function printGinBills({ view, table, criteria }) {
  let body;
  let title;
  if (view === 'details') {
    title = 'Pharmacy Bills';
    body = (table.bills || []).map((b) => patientBill(b)).join('');
  } else if (view === 'patient') {
    title = 'Pharmacy Bills — Patient-wise';
    const total = table.rows.reduce((s, r) => s + Number(r[5] || 0), 0);
    body = listBill('PHARMACY BILLS — PATIENT-WISE', criteria,
      [['Adm # / Slip #'], ['Patient'], ['Department'], ['GINs', 1], ['Qty', 1], ['Amount', 1]], ['22mm', '', '', '10mm', '12mm', '21mm'],
      table.rows.map((r) => [r[0], r[1], r[2], r[3], fmtQty(r[4]), fmtAmt(r[5])]),
      ['Total', `${table.rows.length} patients`, '', table.rows.reduce((s, r) => s + Number(r[3] || 0), 0), fmtQty(table.rows.reduce((s, r) => s + Number(r[4] || 0), 0)), fmtAmt(total)],
      total);
  } else {
    title = 'Pharmacy Issue — Medicine-wise';
    const total = table.rows.reduce((s, r) => s + Number(r[4] || 0), 0);
    body = listBill('PHARMACY ISSUE — MEDICINE-WISE', criteria,
      [['Code'], ['Medicine'], ['Pack'], ['Qty', 1], ['Amount', 1]], ['17mm', '', '12mm', '14mm', '22mm'],
      table.rows.map((r) => [r[0], r[1], r[2], fmtQty(r[3]), fmtAmt(r[4])]),
      ['', `Total (${table.rows.length} medicines)`, '', fmtQty(table.rows.reduce((s, r) => s + Number(r[3] || 0), 0)), fmtAmt(total)],
      total);
  }
  const win = openPrintWindow();
  win.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
}
