// The rate a doctor / test line gets on a slip (owner, 2026-11-13): an On Call
// slip takes the Odd Charges set in Doctor Parameters → Sub Dept Info, any
// other slip takes Normal Charges. A line whose Odd Charges is left at 0 keeps
// Normal Charges, so it never comes out free.
// A panel slip (owner, 2026-12-16; migration 108) takes the Panel Rate set
// there instead, On Call or not; a line whose Panel Rate is 0 keeps the rule
// above.
export function slipRate(row, onCall, panel = false) {
  const panelRate = Number(row.panelRate) || 0;
  if (panel && panelRate > 0) return panelRate;
  const normal = Number(row.listNormalCharges ?? row.normalCharges) || 0;
  const odd = Number(row.oddCharges) || 0;
  return onCall && odd > 0 ? odd : normal;
}

// A doctor-list row priced for the slip. normalCharges carries the rate the
// screen uses everywhere (list, total, saved amount); listNormalCharges keeps
// Doctor Parameters' own Normal Charges, so the rate can be worked out again.
export const withSlipRate = (row, onCall, panel = false) => ({
  ...row,
  listNormalCharges: Number(row.listNormalCharges ?? row.normalCharges) || 0,
  normalCharges: slipRate(row, onCall, panel),
});

// Lines already picked, when On Call is ticked or unticked or the slip turns
// panel / not panel: each takes the new rate × its quantity. A price typed at
// slip time (Miscellaneous "Price") stays as typed.
export const repriceLine = (line, onCall, panel = false) => (line.typedPrice != null
  ? line
  : { ...line, normalCharges: slipRate(line, onCall, panel) * (Number(line.quantity) || 1) });
