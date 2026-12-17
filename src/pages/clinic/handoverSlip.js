// Cash Handover slip — the one print used by the Handover screen (Submit &
// Print), its History tab and Clinic → Reports → Handover Report (owner,
// 2026-12-10: the report shows each handover exactly as History prints it).
import { openPrintWindow } from '../../utils/printRelay';

// Starts the next slip (or Shift C's second page) on a new printed page.
export const PAGE_BREAK = '<div style="break-before:page;page-break-before:always"></div>';

export const fmt2 = (n) => Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const CONDITIONS = ['working', 'damaged', 'maintenance'];
// Only these conditions are printed — on the Cash slip (owner, 2026-12-10).
const FLAG_CONDITIONS = ['damaged', 'maintenance'];
const escHtml = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const DENOMINATIONS = [5, 10, 20, 50, 100, 500, 1000, 5000]; // Rs 5 note too (owner, 2026-12-04)
// Every cash the cashier took (owner, 2026-12-03 — server getHandoverSummary,
// migration 091): Total Cash is the sum of these five.
export const CASH_SOURCES = [
  ['opd', 'OPD Cash Slips'],
  ['admissionAdvance', 'Admission Advance'],
  ['admissionReceiving', 'Admission Receiving'],
  ['antenatal', 'Antenatal'],
  ['balance', 'Balance Received'],
];
// Not drawer cash — shown on the handover and its print (owner, 2026-12-09).
export const NON_CASH = [['cc', 'Credit Card'], ['jazzcash', 'JazzCash'], ['online', 'Online']];

function fmtDateLong(d) {
  return new Date(d).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-PK', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const HANDOVER_PRINT_CSS = `
  @page { size: A4; margin: 14mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Poppins', Arial, sans-serif; font-size: 9.5pt; color: #111; }
  .hop-header { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; }
  .hop-date { font-size: 9pt; color: #555; }
  .hop-name { font-size: 14pt; font-weight: 700; }
  .hop-title { font-weight: 700; font-size: 11pt; letter-spacing: 0.08em; border-bottom: 2px solid #333; padding-bottom: 6px; margin-bottom: 12px; }
  .hop-meta { display: flex; justify-content: space-between; font-size: 9pt; color: #333; padding-bottom: 4px; }
  .hop-slip-range { display: flex; justify-content: space-between; font-size: 8.5pt; color: #555; border-bottom: 1px solid #ccc; padding-bottom: 6px; margin-bottom: 10px; }
  .hop-split { display: flex; gap: 16px; margin-bottom: 14px; }
  .hop-denom-tbl, .hop-summary-tbl, .hop-expense-tbl { width: 100%; border-collapse: collapse; font-size: 9pt; }
  .hop-denom-tbl { flex: 1; }
  .hop-summary-tbl { flex: 1; align-self: flex-start; }
  .hop-denom-tbl th, .hop-expense-tbl th { background: #eee; text-align: left; padding: 3px 6px; border: 1px solid #ccc; }
  .hop-denom-tbl td, .hop-summary-tbl td, .hop-expense-tbl td { padding: 3px 6px; border: 1px solid #ddd; }
  .hop-denom-tbl tfoot td { font-weight: 700; border-top: 2px solid #333; }
  .hop-summary-tbl .hop-net td { font-weight: 700; border-top: 2px solid #333; font-size: 10.5pt; }
  .hop-r { text-align: right; font-variant-numeric: tabular-nums; }
  .hop-expense-title { font-weight: 700; letter-spacing: 0.05em; margin: 6px 0; border-top: 1px solid #333; padding-top: 8px; }
  .hop-assets-to { font-size: 8.5pt; color: #333; margin-top: 4px; }
  .hop-part { font-size: 9pt; font-weight: 600; color: #333; margin: -6px 0 8px; }
  .hop-count-note { border: 1px dashed #999; padding: 8px; font-size: 9pt; color: #333; }
  .hop-notes { margin-top: 8px; font-size: 9pt; white-space: pre-wrap; }
  .hop-left { flex: 1; align-self: flex-start; display: flex; flex-direction: column; gap: 8px; }
  .hop-left .hop-denom-tbl { flex: none; }
  .hop-sigs { display: flex; justify-content: space-between; margin-top: 50px; }
  .hop-sig { font-size: 9pt; text-align: center; width: 200px; }
  .hop-sig-line { border-top: 1px solid #555; margin-bottom: 4px; }
  .hop-footer { margin-top: 20px; font-size: 7.5pt; color: #999; }
`;

// `targetWindow`: a print window already opened on the click (before the
// submit's await) — a window opened after an await is blocked as a popup.
export function openHandoverPrint(title, html, targetWindow = null) {
  const win = targetWindow && !targetWindow.closed ? targetWindow : openPrintWindow();
  win.document.write(`<!DOCTYPE html><html><head><title>${title}</title><style>${HANDOVER_PRINT_CSS}</style></head><body>${html}<script>window.onafterprint = function () { window.close(); };</script></body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 400);
}

// Cash Handover — its own separate print: denomination-wise note count, an
// Amount/Exp/Other Exp/Total summary box, a numbered Expense Details list
// (the Voucher Expense drafts), the slip range worked, and Takeover
// From / Takeover To signature lines. Matches the hospital's existing
// paper handover sheet.
// There is no separate Asset slip any more (owner, 2026-12-10): Petty Cash
// sits in the summary box, and only items marked Damaged or Maintenance are
// listed here; with every item working, no asset part is printed.
function cashHandoverSlipHtml({ fromUserName, cashToUserName, assetToUserName, pettyCash, temporarySlips = null, assets, businessDate, slipCount, firstSlipSerial, firstSlipTime, lastSlipSerial, lastSlipTime, totalCash, cashBreakdown, draftPaymentsTotal, drafts, cancelled = null, otherExpense, otherExpenses, netCash, denominations, notes, openingCash, openingParchiyan, closingParchiyan, expectedCash, nonCash, printBy, part = null }) {
  // Note-wise, smallest note first like the screen (owner, 2026-12-10).
  const denomRows = [...denominations]
    .sort((a, b) => Number(a.denomination) - Number(b.denomination))
    .map((d) => `<tr><td>${d.denomination}</td><td>${d.qty}</td><td class="hop-r">${fmt2(d.qty * d.denomination)}</td></tr>`)
    .join('');
  const denomTotal = denominations.reduce((s, d) => s + d.qty * d.denomination, 0);
  // Short / extra against Net Cash (owner, 2026-12-09) — only when a count
  // was made (older handovers have none).
  const counted = denominations.some((d) => d.qty > 0);
  // Against what the drawer should have when an Opening Balance was saved
  // (migration 098, used 2026-12-09 → 12-10, reprints only); all others —
  // older ones and every handover since the Opening was removed — against
  // Net Cash.
  const hasOpening = expectedCash != null;
  // Shift C's page 2 counts the whole drawer: both parts' Net Cash.
  const target = hasOpening ? Number(expectedCash) : Number(part?.countTarget ?? netCash ?? 0);
  const diff = Math.round((denomTotal - target) * 100) / 100;
  const diffRow = counted && Math.abs(diff) >= 1
    ? `<tr><td colspan="2">${diff < 0 ? 'Kami (short)' : 'Ziyada (extra)'}</td><td class="hop-r">${fmt2(Math.abs(diff))}</td></tr>`
    : '';

  const expenseRows = (drafts || []).map((d, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${d.payeeName || d.mainGlName || '—'}</td>
      <td>${d.particulars || '—'}</td>
      <td class="hop-r">${fmt2(d.amount)}</td>
    </tr>
  `).join('')
    // Other expenses, each with its own name (owner, 2026-12-04).
    + (otherExpenses || []).map((e, i) => `
    <tr>
      <td>${(drafts || []).length + i + 1}</td>
      <td>${e.name || '—'}</td>
      <td>Other expense</td>
      <td class="hop-r">${fmt2(e.amount)}</td>
    </tr>
  `).join('');

  // Slips this cashier cancelled — paid back from the drawer, taken off Net
  // Cash (owner, 2026-12-16). Printed only when there are some.
  const cancelledHtml = cancelled?.count ? `
      <div class="hop-expense-title">CANCELLED SLIPS — MONEY RETURNED</div>
      <table class="hop-expense-tbl">
        <thead><tr><th>#</th><th>Slip #</th><th>Patient</th><th class="hop-r">Amount</th></tr></thead>
        <tbody>${(cancelled.rows || []).map((r, i) => `<tr><td>${i + 1}</td><td>${r.source === 'antenatal' ? 'Antenatal ' : ''}${escHtml(r.serialNo)}</td><td>${escHtml(r.patientName || '—')}</td><td class="hop-r">${fmt2(r.amount)}</td></tr>`).join('')}</tbody>
      </table>` : '';

  const flagged = (assets || []).filter((a) => FLAG_CONDITIONS.includes(String(a?.condition || '').toLowerCase()));
  const assetsHtml = flagged.length ? `
      <div class="hop-expense-title">ASSETS — DAMAGED / MAINTENANCE</div>
      <table class="hop-expense-tbl">
        <thead><tr><th>Item</th><th>Qty</th><th>Condition</th></tr></thead>
        <tbody>${flagged.map((a) => `<tr><td>${escHtml(a.name)}</td><td>${escHtml(a.quantity)}</td><td style="text-transform:capitalize">${escHtml(a.condition)}</td></tr>`).join('')}</tbody>
      </table>
      ${assetToUserName && assetToUserName !== cashToUserName ? `<div class="hop-assets-to">Assets to: <strong>${escHtml(assetToUserName)}</strong></div>` : ''}` : '';

  const html = `
    <div class="hop-page">
      <div class="hop-header">
        <div class="hop-date">${fmtDateLong(businessDate)}</div>
        <div class="hop-name">${fromUserName}</div>
      </div>
      <div class="hop-title">CASH HANDOVER${part ? ` — PART ${part.no} OF 2` : ''}</div>
      ${part ? `<div class="hop-part">${escHtml(part.label)}</div>` : ''}
      <div class="hop-meta">
        <span>No of Slips: <strong>${slipCount}</strong></span>
        <span>Date: <strong>${fmtDateLong(businessDate)}</strong></span>
      </div>
      ${slipCount > 0 ? `
      <div class="hop-slip-range">
        <span>From Slip # <strong>${firstSlipSerial || '—'}</strong> (${fmtDateTime(firstSlipTime)})</span>
        <span>To Slip # <strong>${lastSlipSerial || '—'}</strong> (${fmtDateTime(lastSlipTime)})</span>
      </div>` : ''}

      <div class="hop-split">
        <div class="hop-left">
        ${part?.no === 1 ? `
        <div class="hop-count-note">The note count is for the whole drawer — on Page 2 (Part 2), against the total of both parts.</div>` : `
        <table class="hop-denom-tbl">
          <thead><tr><th>Note</th><th>Qty</th><th class="hop-r">Amount</th></tr></thead>
          <tbody>${denomRows}</tbody>
          <tfoot><tr><td colspan="2">Total</td><td class="hop-r">${fmt2(denomTotal)}</td></tr>${diffRow}</tfoot>
        </table>`}
        ${nonCash ? `
        <table class="hop-denom-tbl">
          <thead><tr><th>Non-cash (not in the drawer)</th><th>Qty</th><th class="hop-r">Amount</th></tr></thead>
          <tbody>${NON_CASH.map(([k, l]) => `<tr><td>${l}</td><td>${nonCash[k]?.count || 0}</td><td class="hop-r">${fmt2(nonCash[k]?.amount || 0)}</td></tr>`).join('')}</tbody>
        </table>` : ''}
        </div>

        <table class="hop-summary-tbl">
          <tbody>
            ${cashBreakdown
              // Five parts, then their total (handovers from 2026-12-03 on).
              ? `${CASH_SOURCES.map(([k, label]) => `<tr><td>${label} (${cashBreakdown[k]?.count || 0})</td><td class="hop-r">${fmt2(cashBreakdown[k]?.amount || 0)}</td></tr>`).join('')}
            <tr class="hop-net"><td>Total Cash</td><td class="hop-r">${fmt2(totalCash)}</td></tr>`
              // Older handovers: the one line they were printed with.
              : `<tr><td>Amount</td><td class="hop-r">${fmt2(totalCash)}</td></tr>`}
            <tr><td>Exp</td><td class="hop-r">${fmt2(draftPaymentsTotal)}</td></tr>
            ${cancelled?.count ? `<tr><td>Cancelled Slips (${cancelled.count})</td><td class="hop-r">${fmt2(cancelled.amount)}</td></tr>` : ''}
            <tr><td>Other Exp</td><td class="hop-r">${fmt2(otherExpense)}</td></tr>
            <tr class="hop-net"><td>Total</td><td class="hop-r">${fmt2(netCash)}</td></tr>
            ${part?.no === 2 ? `
            <tr><td>Part 1 (night) Total</td><td class="hop-r">${fmt2(part.prevNet)}</td></tr>
            <tr class="hop-net"><td>Total (both parts)</td><td class="hop-r">${fmt2(part.countTarget)}</td></tr>` : ''}
            ${pettyCash != null ? `<tr><td>Petty Cash</td><td class="hop-r">${fmt2(pettyCash)}</td></tr>` : ''}
            ${temporarySlips != null ? `<tr><td>Temporary Slips</td><td class="hop-r">${fmt2(temporarySlips)}</td></tr>` : ''}
            ${hasOpening ? `
            <tr><td>Opening Cash</td><td class="hop-r">${fmt2(openingCash)}</td></tr>
            <tr><td>Opening Slips</td><td class="hop-r">${fmt2(openingParchiyan)}</td></tr>
            <tr><td>Slips (now)</td><td class="hop-r">− ${fmt2(closingParchiyan)}</td></tr>
            <tr class="hop-net"><td>In the drawer</td><td class="hop-r">${fmt2(expectedCash)}</td></tr>` : ''}
          </tbody>
        </table>
      </div>

      <div class="hop-expense-title">EXPENCE DETAILS</div>
      <table class="hop-expense-tbl">
        <thead><tr><th>#</th><th>Payee</th><th>Particulars</th><th class="hop-r">Amount</th></tr></thead>
        <tbody>${expenseRows || '<tr><td colspan="4" style="text-align:center;color:#888;">No expense drafts</td></tr>'}</tbody>
      </table>
${cancelledHtml}
${assetsHtml}
      ${notes ? `<div class="hop-notes"><strong>Notes:</strong> ${String(notes).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div>` : ''}

      <div class="hop-sigs">
        <div class="hop-sig"><div class="hop-sig-line"></div>Takeover From<br><strong>${fromUserName}</strong></div>
        <div class="hop-sig"><div class="hop-sig-line"></div>Takeover To<br><strong>${cashToUserName || '—'}</strong></div>
      </div>
      <div class="hop-footer">Printed by ${printBy} — ${new Date().toLocaleString('en-PK')}</div>
    </div>
  `;
  return html;
}

// Shift C (owner, 2026-12-10): a handover that ran past 08:00 prints two
// pages — Part 1 up to 7:59:59 AM (the previous business day), Part 2 from
// 8:00 AM with the Other Expense, the note count against both parts' Net
// Cash, Petty Cash and the damaged / maintenance assets. Every other
// handover prints its one page as before. `parts` comes from the server
// (getHandoverSummary; saved in cashBreakdownJson.parts).
export function handoverSlipsHtml({ parts, ...args }) {
  if (!Array.isArray(parts) || parts.length !== 2) return cashHandoverSlipHtml(args);
  const [p1, p2] = parts;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const shift = p1.shiftName ? `${p1.shiftName} · ` : '';
  const page1 = cashHandoverSlipHtml({
    ...args,
    businessDate: p1.businessDate,
    slipCount: p1.slipCount, firstSlipSerial: args.firstSlipSerial || p1.firstSlipSerial, firstSlipTime: p1.firstSlipTime,
    lastSlipSerial: p1.lastSlipSerial, lastSlipTime: p1.lastSlipTime,
    totalCash: p1.totalCash, cashBreakdown: p1.cashBreakdown,
    draftPaymentsTotal: p1.draftPaymentsTotal, drafts: p1.drafts, cancelled: p1.cancelled || null,
    otherExpense: 0, otherExpenses: [], netCash: p1.netCash, nonCash: p1.nonCash,
    pettyCash: null, temporarySlips: null, assets: [], notes: null,
    part: { no: 1, label: `${shift}Night — business day ${fmtDateLong(p1.businessDate)}, up to 7:59:59 AM` },
  });
  const page2 = cashHandoverSlipHtml({
    ...args,
    businessDate: p2.businessDate,
    slipCount: p2.slipCount, firstSlipSerial: p2.firstSlipSerial, firstSlipTime: p2.firstSlipTime,
    lastSlipSerial: args.lastSlipSerial || p2.lastSlipSerial, lastSlipTime: p2.lastSlipTime,
    totalCash: p2.totalCash, cashBreakdown: p2.cashBreakdown,
    draftPaymentsTotal: p2.draftPaymentsTotal, drafts: p2.drafts, cancelled: p2.cancelled || null,
    netCash: round2(Number(args.netCash) - Number(p1.netCash)), nonCash: p2.nonCash,
    part: { no: 2, label: `${shift}Morning — business day ${fmtDateLong(p2.businessDate)}, from 8:00 AM`, prevNet: p1.netCash, countTarget: args.netCash },
  });
  return `${page1}${PAGE_BREAK}${page2}`;
}

export function printCashHandoverSlip(args) {
  openHandoverPrint('Cash Handover Slip', handoverSlipsHtml(args));
}

// The slip arguments for a saved handover record (ClinicHandover row) — the
// same fields History's Print has always passed.
export function handoverSlipArgs(h, printBy) {
  return {
    fromUserName: h.fromUserName,
    cashToUserName: h.cashToUserName,
    assetToUserName: h.assetToUserName,
    pettyCash: h.pettyCash,
    temporarySlips: h.temporarySlips ?? null,
    assets: h.assetsJson || [],
    businessDate: h.businessDate,
    slipCount: h.slipCount ?? 0,
    firstSlipSerial: h.firstSlipSerial,
    firstSlipTime: h.firstSlipTime,
    lastSlipSerial: h.lastSlipSerial,
    lastSlipTime: h.lastSlipTime,
    totalCash: h.totalCash ?? 0,
    cashBreakdown: h.cashBreakdownJson || null,
    parts: h.cashBreakdownJson?.parts || null,
    draftPaymentsTotal: h.draftPaymentsTotal ?? 0,
    drafts: h.draftsJson || [],
    cancelled: h.cashBreakdownJson?.cancelled || null,
    otherExpense: h.otherExpense ?? 0,
    otherExpenses: h.otherExpensesJson || [],
    netCash: h.netCash ?? 0,
    denominations: h.denominationsJson || [],
    notes: h.notes || null,
    openingCash: h.openingCash,
    openingParchiyan: h.openingParchiyan,
    closingParchiyan: h.closingParchiyan,
    expectedCash: h.expectedCash,
    nonCash: h.nonCashJson || null,
    printBy: printBy || 'Cashier',
  };
}
