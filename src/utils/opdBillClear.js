import { confirmDialog } from '../components/ui/ConfirmDialog';

// A panel visit coming onto an admission whose open OPD Bill has entries
// (owner, 2027-01-02): the staff confirm first — the entries are removed
// (hand-entered medicine moves to the admission's Pharmacy) and the slips are
// billed on the admission instead. Used by the Admission save (Arrived Slip
// #'s visit) and Panels → Transaction → Slip Transfer.
//   bills: [{ billId, slipNo, entries, amount, pharmacyRows, pharmacyAmount, text }]

const money = (n) => Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function clearMessage(bills) {
  const total = bills.reduce((t, b) => t + (Number(b.amount) || 0), 0);
  const moved = bills.reduce((t, b) => t + (Number(b.pharmacyRows) || 0), 0);
  return [
    ...bills.map((b) => `• ${b.text}`),
    '',
    `Total removed: Rs ${money(total)}${moved ? ' (medicine rows move to the admission\'s Pharmacy)' : ''}.`,
    'The slips are billed on the admission instead.',
  ].join('\n');
}

// Slip Transfer: true = go ahead, false = cancelled.
export function confirmOpdBillClear(bills) {
  return confirmDialog({
    title: 'Remove OPD Bill entries?',
    message: `${clearMessage(bills)} Go ahead?`,
    confirmLabel: 'Yes, remove and transfer',
    danger: true,
  });
}

// Admission save: 'clear' (remove and bring the visit), 'skip' (save the
// admission, the visit stays on its OPD Bill) or null (don't save).
export function chooseOpdBillClearOnSave(bills) {
  return confirmDialog({
    title: 'Remove OPD Bill entries?',
    message: `${clearMessage(bills)}\n\nOr save the admission without this visit — it stays on its OPD Bill (Slip Transfer can bring it later).`,
    choices: [
      { label: 'Yes, remove and bring', value: 'clear', danger: true },
      { label: 'Save without this visit', value: 'skip' },
    ],
  });
}
