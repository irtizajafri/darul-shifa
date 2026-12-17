import { printThermalDoc, tEsc as esc, tRow } from '../../utils/thermalDoc';
import { PHARMACY_NAME, fmtDate, fmtQty, fmtAmt } from './pharmacyApi';

// GD / GIN parchas for Al Shifa Hospital Pharmacy — 80mm thermal (owner,
// 2026-12-17: "thermal pe set krdo"; they were A4). Straight to the PC's
// thermal printer when Connected PCs has one set, else the print dialog.

const patientRows = (d) => [
  d.admissionNumber ? tRow('Admission #:', d.admissionNumber) : d.opdSlipNo ? tRow('Panel Slip #:', d.opdSlipNo) : '',
  tRow('Patient:', d.patientName),
].join('');

// Medicine name with its code and pack underneath, small.
const medCell = (it) => {
  const sub = [it.medicineCode, it.packSize].filter(Boolean).join(' · ');
  return `${esc(it.medicineName)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}`;
};

const foot = (createdBy, printedBy) => `<div class="t-foot">Created by: ${esc(createdBy || '—')}<br/>Printed by: ${esc(printedBy || '—')}<br/>${esc(new Date().toLocaleString('en-GB'))}</div>`;

function gdBody(gd, printedBy) {
  const status = gd.status === 'closed' ? 'Issued' : gd.status === 'partial' ? 'Partially issued' : 'Open';
  return `
<div class="t-name">${esc(PHARMACY_NAME)}</div>
<div class="t-title">GOODS DEMAND (GD)</div>
<div class="t-div solid"></div>
${tRow('GD No:', gd.code)}
${tRow('Request Date:', fmtDate(gd.requestDate))}
${tRow('Department:', gd.departmentName)}
${tRow('Status:', status)}
${patientRows(gd)}
<div class="t-div"></div>
<table class="t-items"><colgroup><col/><col style="width:12mm"/><col style="width:13mm"/></colgroup>
<thead><tr><th>Medicine</th><th class="n">Req</th><th class="n">Issued</th></tr></thead>
<tbody>${(gd.items || []).map((it) => `<tr><td>${medCell(it)}</td><td class="n">${fmtQty(it.quantityRequested)}</td><td class="n">${fmtQty(it.quantityIssued)}</td></tr>`).join('')}</tbody></table>
<div class="t-row" style="margin-top:3px"><span class="l">Items:</span><span class="v">${(gd.items || []).length}</span></div>
${gd.comment ? `<div class="t-note"><b>Comment:</b> ${esc(gd.comment)}</div>` : ''}
<div class="t-sign"><div>Demanded By</div><div>Approved By</div><div>Pharmacy</div></div>
${foot(gd.createdByName, printedBy)}`;
}

function ginBody(gin, printedBy) {
  return `
<div class="t-name">${esc(PHARMACY_NAME)}</div>
<div class="t-title">GOODS ISSUANCE NOTE (GIN)</div>
<div class="t-div solid"></div>
${tRow('GIN No:', gin.code)}
${tRow('Issue Date:', fmtDate(gin.issueDate))}
${tRow('Against GD:', gin.gd?.code)}
${tRow('Department:', gin.departmentName)}
${patientRows(gin)}
${tRow('Issued To:', gin.issuedToName)}
<div class="t-div"></div>
<table class="t-items"><colgroup><col/><col style="width:10mm"/><col style="width:14mm"/><col style="width:16mm"/></colgroup>
<thead><tr><th>Medicine</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr></thead>
<tbody>${(gin.items || []).map((it) => `<tr><td>${medCell(it)}</td><td class="n">${fmtQty(it.quantity)}</td><td class="n">${fmtAmt(it.rate)}</td><td class="n">${fmtAmt(it.amount)}</td></tr>`).join('')}</tbody></table>
<div class="t-total"><span>Total (${(gin.items || []).length} items)</span><span>${fmtAmt(gin.totalAmount)}</span></div>
<div class="t-sign"><div>Issued By (Pharmacy)</div><div>Received By</div><div>Approved By</div></div>
${foot(gin.createdByName, printedBy)}`;
}

export const printGD = (gd, printedBy, win) => printThermalDoc(`GD ${gd.code}`, gdBody(gd, printedBy), win);
export const printGIN = (gin, printedBy, win) => printThermalDoc(`GIN ${gin.code}`, ginBody(gin, printedBy), win);
