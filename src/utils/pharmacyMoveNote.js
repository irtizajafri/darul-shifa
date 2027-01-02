// What happened to a slip's medicine after its Admit # / Adjust Payment
// changed (owner, 2026-12-28) — the server's syncSlipPharmacy (AL SHIFA) /
// syncSlipInventory (FAIR PRICE) result, as one toast. Nothing moved → null.
export function pharmacyMoveNote(p) {
  if (!p) return null;
  const store = p.store || 'Pharmacy';
  if (p.skipped) return { warn: true, text: p.skipped };
  const m = p.moved || {};
  if (!((m.gd || 0) + (m.gin || 0) + (m.mrn || 0))) return p.note ? { warn: true, text: p.note } : null;
  const where = p.to ? `Admission # ${p.to}` : `Slip # ${p.slipNo}`;
  const parts = [m.gd ? `${m.gd} GD` : null, m.gin ? `${m.gin} GIN` : null, m.mrn ? `${m.mrn} MRN` : null].filter(Boolean).join(', ');
  const amount = Number(p.amount || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let text = `${store} medicine moved to ${where} (${parts}, Rs ${amount})`;
  if (p.note) text += ` — ${p.note}`;
  if (p.drOpened?.length) text += ` — the Discharge Bill of Admission # ${p.drOpened.join(', ')} is already open: update its Pharmacy row by hand`;
  return { warn: !!(p.drOpened?.length || p.note), text };
}

// Both stores' results of one slip save, as toasts.
export function medicineMoveNotes(data) {
  return [data?.pharmacy, data?.inventory].map(pharmacyMoveNote).filter(Boolean);
}

// Panel OPD visits brought onto an admission (owner, 2026-12-28 — the OPD
// Visits popup): which slips came onto the bill, which didn't and why, and
// what medicine moved with them.
export function arrivedSlipsNotes(a) {
  if (!a) return [];
  const notes = [];
  if (a.linked?.length) notes.push({ warn: false, text: `Slip # ${a.linked.join(', ')} added to this admission's bill (tests, OPD fee, medicine)` });
  (a.skipped || []).forEach((s) => notes.push({ warn: true, text: `Slip # ${s.slipNo} not added: ${s.why}` }));
  if (a.removedOpdBills?.length) notes.push({ warn: false, text: `The empty OPD Bill of Slip # ${a.removedOpdBills.join(', ')} was removed — the visit is billed on the admission now` });
  // Open OPD Bills with entries cleared after the staff confirmed (2027-01-02).
  (a.clearedOpdBills || []).forEach((c) => notes.push({ warn: false, text: `${c.text} — the bill is gone, the visit is billed on the admission now` }));
  (a.medicine || []).forEach((m) => notes.push(...medicineMoveNotes(m)));
  return notes;
}
