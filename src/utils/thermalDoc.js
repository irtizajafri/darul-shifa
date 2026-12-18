import { openPrintWindow } from './printRelay';

// 80mm thermal parcha for store documents — Pharmacy GD / GIN and Inventory
// GD (owner, 2026-12-17: "thermal pe set krdo"). Same size rules as the OPD
// slip (thermalReceiptUtils.js): an 80mm roll, printed only inside the left
// 66mm (text 3mm–63mm; at 69mm the hospital's printer cut the right edge,
// 2026-12-18), height growing with the content. Plain
// Arial — no web font, the counter PCs are offline.
// The print goes to the PC's thermal printer when Connected PCs has one set
// for it (no dialog, like the OPD "Thermal & Save"); otherwise the print
// dialog opens with this 80mm layout.

export const tEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CSS = `
@page { size: 80mm auto; margin: 0; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html { margin: 0; padding: 0; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; background: #fff; width: 66mm; padding: 2mm 3mm; }
.t-name { text-align: center; font-weight: 900; font-size: 13px; letter-spacing: .3px; }
.t-title { text-align: center; font-weight: 900; font-size: 12px; margin-top: 2px; letter-spacing: .5px; }
.t-div { border-top: 1px dashed #000; margin: 5px 0; }
.t-div.solid { border-top: 1.5px solid #000; }
.t-row { display: flex; justify-content: space-between; gap: 6px; margin: 1.5px 0; }
.t-row .l { font-weight: 700; white-space: nowrap; }
.t-row .v { text-align: right; overflow-wrap: anywhere; }
table.t-items { width: 100%; border-collapse: collapse; table-layout: fixed; }
.t-items th { font-size: 10px; font-weight: 700; text-align: left; border-bottom: 1px solid #000; padding: 2px 1px; }
.t-items td { font-size: 10.5px; padding: 2.5px 1px; vertical-align: top; border-bottom: 1px dotted #777; overflow-wrap: anywhere; }
.t-items .n { text-align: right; white-space: nowrap; }
.t-items .sub { display: block; font-size: 9px; color: #222; }
.t-total { display: flex; justify-content: space-between; font-weight: 900; font-size: 12px; border-top: 1.5px solid #000; margin-top: 3px; padding-top: 3px; }
.t-note { margin-top: 5px; font-size: 10.5px; overflow-wrap: anywhere; }
.t-sign { margin-top: 14px; display: flex; flex-direction: column; gap: 14px; }
.t-sign div { border-top: 1px solid #000; padding-top: 2px; font-size: 10px; font-weight: 700; width: 60%; }
.t-foot { margin-top: 8px; font-size: 9px; line-height: 1.45; }
@media print {
  @page { size: 80mm auto; margin: 0; }
  html { margin: 0; padding: 0; }
  body { margin: 0; width: 66mm; padding: 2mm 3mm; }
}
`;

// One info line: bold label on the left, value on the right. Skipped when the
// value is empty.
export const tRow = (label, value) => (value == null || String(value).trim() === ''
  ? ''
  : `<div class="t-row"><span class="l">${tEsc(label)}</span><span class="v">${tEsc(value)}</span></div>`);

export function thermalDocHtml(title, body) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/><title>${tEsc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}

// win: a handle opened on the click (before any await) — pass it when the
// parcha is only ready after a save. Without one, it is opened here, which
// must still be inside the click.
export function openThermalWindow() {
  return openPrintWindow(undefined, { targets: ['thermal'] });
}

export function printThermalDoc(title, body, win) {
  const w = win && !win.closed ? win : openThermalWindow();
  w.document.write(thermalDocHtml(title, body));
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
  return w;
}
