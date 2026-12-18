import { fullPatientName } from '../../utils/patientName';
// Lab report print (A4) — one page per department, laid out like the old
// software's report (owner, 2026-12-08; it used to be one page per test).
// Every done test of the slip sits under its Laboratories category
// (Haematology, Biochemistry, …): departments in the category order, tests in
// slip order, no test-name title — the rows (and their headings, e.g. CBC's
// "Erythrocyte") follow one another. A test with no category prints on its
// own page under its own name.
// Page: DIAGNOSTIC CENTER and the doctors' row, the patient block (Patient /
// Date / Print By, Lab # / Age / Sex, MR # / Referred By / Admission #), the
// department name, Test | Result | Limit | Remarks, the rows, Remarks, the
// Technician / Pathologist signature lines, the note and the form code.
// The letterhead (logo, "For Laboratory Use Only", address) is pre-printed,
// so its top and bottom stay blank (LETTERHEAD below).
// Arial 9pt throughout (owner, 2026-12-08; was 8pt), fixed to A4: the width is
// set in mm, so the layout doesn't change with the printer's paper.
// Rows come from the saved result's own copy (headings, notes, units, ranges
// as they were when saved), so a reprint matches the first print.
// Lab Billing (Panels) keeps its own copy of this: panelLabReportPrint.js.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pad2 = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => {
  if (!d) return '';
  const dt = new Date(d);
  return `${pad2(dt.getDate())}-${dt.toLocaleString('en-GB', { month: 'short' })}-${dt.getFullYear()}`;
};
// "15-Oct-2026 00:55:19", as on the old report.
const fmtDateTime = (d) => {
  if (!d) return '';
  const dt = new Date(d);
  return `${fmtDate(dt)} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
};
// "22Y 3M" (the server's age text) → "22 Years 3 Months"; Years and Months
// always show, as on the old report, Days only when there are some.
function ageLong(age) {
  const part = {};
  String(age || '').split(' ').forEach((p) => {
    const m = /^(\d+)([YMD])$/i.exec(p);
    if (m) part[m[2].toUpperCase()] = Number(m[1]);
  });
  if (!Object.keys(part).length) return String(age || '');
  return [`${part.Y || 0} Years`, `${part.M || 0} Months`, part.D ? `${part.D} Days` : ''].filter(Boolean).join(' ');
}

// Blank space for the pre-printed letterhead, in mm. Bottom raised 30 → 45 →
// 63 on the owner's letterhead prints (2026-11-11): the footer sat on the
// letterhead's address.
const LETTERHEAD = { top: 40, bottom: 63, side: 12 };
// A4 = 210 × 297mm; each page's block is what's left inside the margins.
const BLOCK_W = 210 - 2 * LETTERHEAD.side;
const BLOCK_H = 297 - LETTERHEAD.top - LETTERHEAD.bottom - 1;
const MARGIN = `${LETTERHEAD.top}mm ${LETTERHEAD.side}mm ${LETTERHEAD.bottom}mm`;

// Diagnostic Center doctors (owner, 2026-12-08): the first three are new, the
// last two as on the old report.
const DOCTORS = [
  ['Dr S Naqib Hussain', 'M.B.B.S.,D.C.P.', 'F.C.P.S.(PATH)'],
  ['Dr Mehmona', 'M.B.B.S,R.M.P', 'F.C.P.S.(RADIO)'],
  ['Dr Abdullah', 'M.B.B.S.,M.S.U.P', 'M.A.I.U.M (USA)'],
  ['Dr.K. Fatima', 'M.B.B.S.,R.M.P.', 'M.A.I.U.M.(USA)'],
  ['Dr.Farhat Ata', 'M.B.B.S.,R.M.P.', 'M.C.P.S.(CHEST)'],
];

const NOTE = 'The Result Can Not be Compared with Any other Laboratory . As every Laboratory has Its OWN PROCEDURES and Equipments and Internal Quality Control standards.';
const FORM_CODE = 'LAB/FM/001-03-00';

const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 9pt; color: #000; background: #fff; }
html, body { width: ${BLOCK_W}mm; }
.page { width: ${BLOCK_W}mm; min-height: ${BLOCK_H}mm; display: flex; flex-direction: column; break-after: page; page-break-after: always; }
.page:last-child { break-after: auto; page-break-after: auto; }
.dc { text-align: center; font-weight: 700; margin-bottom: 1.5mm; }
.docs { display: flex; gap: 2mm; padding-bottom: 2mm; }
.doc { flex: 1 1 0; display: flex; flex-direction: column; align-items: center; text-align: center; line-height: 1.15; }
.doc b { text-transform: uppercase; margin-bottom: 1px; }
.pt { width: 100%; table-layout: fixed; border-collapse: collapse; border-top: 1px solid #000; border-bottom: 1px solid #000; }
.pt td { padding: 1px 3px; vertical-align: top; overflow-wrap: anywhere; }
.pt tr:first-child td { padding-top: 1.5mm; }
.pt tr:last-child td { padding-bottom: 1.5mm; }
.pt .l { font-weight: 700; white-space: nowrap; overflow-wrap: normal; }
.dept { text-align: center; font-weight: 700; margin: 2mm 0; }
.res { width: 100%; table-layout: fixed; border-collapse: collapse; }
.res th { text-align: left; font-weight: 700; padding: 3px 4px; border-top: 1px solid #000; border-bottom: 1px solid #000; }
.res th:first-child { border-left: 1px solid #000; }
.res th:last-child { border-right: 1px solid #000; }
.res tr { break-inside: avoid; page-break-inside: avoid; }
.res td { padding: 1px 4px; vertical-align: top; overflow-wrap: anywhere; line-height: 1.15; }
.res tbody tr:first-child td { padding-top: 4px; }
.res .hd td { font-weight: 700; padding-top: 4px; }
.res .note td { white-space: pre-line; }
.res .free td { white-space: pre-wrap; line-height: 1.45; }
/* Each range prints line by line, as typed — same as Result Entry. */
.res td.rng { white-space: pre-line; line-height: 1.15; }
.res .abn { font-weight: 700; }
.res .flag { font-weight: 700; margin-left: 6px; }
.rule { border-top: 1px solid #000; margin-top: 4px; }
.rem { margin-top: 2mm; }
.rem .rl { margin-left: 14mm; min-height: 5mm; border-bottom: 1px solid #000; white-space: pre-wrap; padding: 1mm 0 .5mm; }
.foot { margin-top: auto; padding-top: 7mm; }
.cont { text-align: right; font-style: italic; margin-top: 2mm; }
/* paginate() measures each page with this on — natural height, print width. */
.measure .page { display: block; min-height: 0; padding: 0; margin: 0; width: ${BLOCK_W}mm; box-shadow: none; }
.sign { display: flex; justify-content: space-between; }
.sign span { width: 60mm; border-top: 1px solid #000; text-align: center; padding-top: 2px; }
.foot .note { margin-top: 3mm; line-height: 1.2; }
.foot .code { margin-top: 1mm; font-weight: 700; }
/* paginate() tries this first when a page is only a little too long (owner,
   2026-12-14: a Haematology page 1.8mm over sent its last row — Rh Factor —
   alone to a second page): only the blank gaps shrink, ~12mm in all. */
.page.tight .dept { margin: 1mm 0; }
.page.tight .rem { margin-top: 1mm; }
.page.tight .rem .rl { min-height: 4mm; padding: .5mm 0; }
.page.tight .foot { padding-top: 2mm; }
.page.tight .foot .note { margin-top: 1.5mm; }
@page { size: A4 portrait; margin: ${MARGIN}; }
@media screen {
  html, body { width: auto; }
  body { background: #e5e7eb; padding: 12px 0; }
  .page { width: 210mm; min-height: 297mm; padding: ${MARGIN}; margin: 0 auto 12px; background: #fff; box-shadow: 0 1px 6px rgba(0, 0, 0, .2); }
}
`;

const centerHead = () => `<div class="dc">DIAGNOSTIC CENTER</div>
<div class="docs">${DOCTORS.map(([name, a, b]) => `<div class="doc"><b>${esc(name)}</b><span>${esc(a)}</span><span>${esc(b)}</span></div>`).join('')}</div>`;

const cell = (label, value) => `<td class="l">${esc(label)}</td><td class="v">${esc(value || '—')}</td>`;
const COLS = '<colgroup><col style="width:22mm"/><col style="width:58mm"/><col style="width:21mm"/><col style="width:36mm"/><col style="width:23mm"/><col/></colgroup>';

function patientBlock(v, printedBy) {
  const gender = v.gender ? v.gender[0].toUpperCase() + v.gender.slice(1) : '';
  const name = fullPatientName(v.patientType, v.patientName);
  return `<table class="pt">${COLS}<tbody>
<tr>${cell('Patient:', name)}${cell('Date:', fmtDateTime(v.createdAt))}${cell('Print By:', printedBy)}</tr>
<tr>${cell('Lab #:', v.serialNo)}${cell('Age:', ageLong(v.age))}${cell('Sex:', gender)}</tr>
<tr>${cell('MR #:', v.mrNo)}${cell('Referred By:', v.referredBy)}${v.admitNo ? cell('Admission #:', v.admitNo) : '<td></td><td></td>'}</tr>
</tbody></table>`;
}

// Test lines without a result don't print; a heading prints only when a line
// under it does; notes always print.
// The range prints exactly as Result Entry shows it — one line per line
// typed in the setup, blank lines kept, left-aligned (owner, 2026-12-08;
// it was joined into one " / " line, 2026-11-11, which turned long ranges
// like Beta HCG's into one paragraph). `.rng` is white-space: pre-line,
// same as the screen's .lab-ranges-text.
const rangeText = (ref) => String(ref || '').replace(/\r\n?/g, '\n').trim();
const hasLines = (r) => (r.values || []).some((v) => (v.kind || 'param') === 'param' && v.value);

function resultRows(values) {
  const rows = values.map((v) => ({ ...v, kind: v.kind || 'param' }));
  const keep = rows.map((r) => r.kind !== 'param' || !!r.value);
  rows.forEach((r, i) => {
    if (r.kind !== 'heading') return;
    let j = i + 1;
    let any = false;
    while (j < rows.length && rows[j].kind !== 'heading') { if (rows[j].kind === 'param' && rows[j].value) any = true; j += 1; }
    keep[i] = any;
  });
  return rows.filter((_, i) => keep[i]).map((r) => {
    if (r.kind === 'heading') return `<tr class="hd"><td colspan="4">${esc(r.parameterName)}</td></tr>`;
    if (r.kind === 'note') return `<tr class="note"><td colspan="4">${r.parameterName ? `<b>${esc(r.parameterName)}:</b> ` : ''}${esc(r.noteText || '')}</td></tr>`;
    const unit = r.unit ? ` ${esc(r.unit)}` : '';
    const flag = r.flag ? `<span class="flag">${esc(r.flag)}</span>` : '';
    return `<tr><td>${esc(r.parameterName)}</td><td><span class="${r.flag ? 'abn' : ''}">${esc(r.value)}</span>${unit}${flag}</td><td class="rng">${esc(rangeText(r.referenceRange))}</td><td></td></tr>`;
  }).join('');
}

// A test with no result lines (written result only) prints its name and the
// text; a test's remarks go under Remarks, with its name when the page has
// more than one test.
function deptPage({ title, tests }, visit, printedBy) {
  // data-ts marks each test's first row: paginate() splits a page at a test,
  // never leaving a short test (e.g. Blood Group's ABO / Rh) in two parts.
  const body = tests.map((t) => (hasLines(t.result)
    ? resultRows(t.result.values)
    : `<tr class="hd"><td colspan="4">${esc(t.name)}</td></tr><tr class="free"><td colspan="4">${esc(t.result.remarks || '')}</td></tr>`).replace('<tr', '<tr data-ts="1"')).join('');
  const remarks = tests
    .filter((t) => hasLines(t.result) && String(t.result.remarks || '').trim())
    .map((t) => (tests.length > 1 ? `${t.name}: ${t.result.remarks.trim()}` : t.result.remarks.trim()));
  while (remarks.length < 2) remarks.push('');
  return `<section class="page">
<div class="hdr">${centerHead()}
${patientBlock(visit, printedBy)}
<div class="dept">${esc(title)}</div></div>
<table class="res"><colgroup><col style="width:34%"/><col style="width:21%"/><col style="width:33%"/><col/></colgroup>
<thead><tr><th>Test</th><th>Result</th><th>Limit</th><th>Remarks</th></tr></thead>
<tbody>${body}</tbody></table>
<div class="tail"><div class="rule"></div>
<div class="rem"><b>Remarks:</b>${remarks.map((x) => `<div class="rl">${esc(x)}</div>`).join('')}</div></div>
<div class="foot">
  <div class="sign"><span>Technician</span><span>Pathologist</span></div>
  <div class="note"><b>Note:</b> ${esc(NOTE)}</div>
  <div class="code">${esc(FORM_CODE)}</div>
</div>
</section>`;
}

// Runs in the print window before it prints. A department longer than one
// page is split here, not by the browser, so every page carries the full
// header (Chrome won't repeat a table header this tall): rows that don't fit
// move to a copy of the page; Remarks and the signatures stay on the last
// one, the others end with "Continued on next page". A heading never ends a
// page on its own, and a short group (a heading and up to 6 rows, e.g. CBC's
// Differential Count) moves over whole rather than leave one row behind.
// The same for a test (owner, 2026-12-14): its first row starts a group, so
// Blood Group's ABO Group and Rh Factor stay together. And a page only a
// little too long is first tightened (.tight: smaller blank gaps), and split
// only if it still doesn't fit.
const PAGINATE = `function paginate() {
  var LIMIT = ${BLOCK_H - 2} * 96 / 25.4;
  var fits = function (sec) { return sec.getBoundingClientRect().height <= LIMIT; };
  var last = function (tb) { return tb.rows[tb.rows.length - 1]; };
  document.body.classList.add('measure');
  var pages = Array.prototype.slice.call(document.querySelectorAll('section.page'));
  for (var i = 0; i < pages.length; i++) {
    var sec = pages[i];
    var tbody = sec.querySelector('table.res > tbody');
    if (fits(sec)) continue;
    sec.classList.add('tight');
    if (fits(sec) || !tbody || tbody.rows.length < 2) continue;
    sec.classList.remove('tight');
    var next = sec.cloneNode(true);
    var cont = document.createElement('div');
    cont.className = 'tail';
    cont.innerHTML = '<div class="rule"></div><div class="cont">Continued on next page</div>';
    sec.querySelector('.tail').replaceWith(cont);
    sec.querySelector('.foot').remove();
    var moved = 0;
    while (tbody.rows.length > 1 && (!fits(sec) || moved === 0)) { tbody.deleteRow(-1); moved += 1; }
    while (tbody.rows.length > 1 && last(tbody).classList.contains('hd')) { tbody.deleteRow(-1); }
    var hd = -1;
    for (var r = tbody.rows.length - 1; r > 0 && r >= tbody.rows.length - 6; r--) { if (tbody.rows[r].classList.contains('hd') || tbody.rows[r].hasAttribute('data-ts')) { hd = r; break; } }
    while (hd > 0 && tbody.rows.length > hd) tbody.deleteRow(-1);
    var keep = tbody.rows.length;
    var nbody = next.querySelector('table.res > tbody');
    for (var k = 0; k < keep; k++) nbody.deleteRow(0);
    sec.after(next);
    pages.splice(i + 1, 0, next);
  }
  document.body.classList.remove('measure');
}`;

// Done tests → department pages: categories by their order (then first seen),
// tests in slip order; a test without a category gets a page of its own,
// after the departments.
function departmentPages(tests) {
  const pages = [];
  const byName = new Map();
  tests.forEach((t, at) => {
    if (!t.result || t.result.status !== 'done') return;
    const name = String(t.categoryName || '').trim();
    if (!name) { pages.push({ title: t.name, sort: Infinity, at, tests: [t] }); return; }
    const key = name.toLowerCase();
    if (!byName.has(key)) {
      const page = { title: name, sort: Number.isFinite(t.categorySort) ? t.categorySort : 1e9, at, tests: [] };
      byName.set(key, page);
      pages.push(page);
    }
    byName.get(key).tests.push(t);
  });
  return pages.sort((a, b) => (a.sort - b.sort) || (a.at - b.at));
}

export function buildLabReportHtml({ visit, tests, printedBy }) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><title>Lab Report - ${esc(visit.serialNo)}</title><style>${CSS}</style></head>
<body>
${departmentPages(tests).map((p) => deptPage(p, visit, printedBy)).join('\n')}
<script>${PAGINATE}
window.onload = function(){ paginate(); window.print(); }</script>
</body></html>`;
}
