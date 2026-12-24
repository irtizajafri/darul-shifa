// Mode of payment for money received against an admission or a slip's
// balance: Cash, Credit Card, JazzCash (owner, 2026-11-20) and Online
// (owner, 2026-12-23). Values are what the backend stores (receivingMode in
// clinic.service.js).
export const RECEIVING_MODES = [
  { value: 'cash', label: 'Cash' },
  { value: 'cc', label: 'Credit Card' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'online', label: 'Online' },
];

const LABELS = { cash: 'Cash', private: 'Cash', jazzcash: 'JazzCash', online: 'Online', 'bank online': 'Online', cc: 'Credit Card', 'c card': 'Credit Card', 'credit card': 'Credit Card' };
export const receivingModeLabel = (v) => LABELS[String(v || 'cash').toLowerCase()] || String(v);
