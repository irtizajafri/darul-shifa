// Printed bill rows (owner, 2026-12-05) — Medical Bill (Provisional Bill)
// and Discharge Bill prints only; the bill screens keep every row as it is.
//
// 1. Same charge on several rows → one line: e.g. five "CONSULTANT VISIT ON
//    CALL" rows of 1 × 800 print as one line, Qty 5, Amount 4,000. Rows only
//    join when they really are the same charge (same Bill Head and rate, and
//    on the Discharge Bill the same doctor too); a different rate stays its
//    own line.
// 2. Rows follow the Bill Heads → Print Order arrows (billPrintOrder,
//    migration 095). A row whose head has no place set keeps its old order,
//    after the arranged ones — so until the order is set, the print keeps the
//    old order.
// Totals never change: a joined line's Amount is the sum of its rows.

const round2 = (n) => Math.round(n * 100) / 100;

/** Rows with the same key become one: Qty and Amount added, first row's place. */
export function joinBillRows(rows, keyOf) {
  const out = [];
  const byKey = new Map();
  rows.forEach((row) => {
    const key = keyOf(row);
    const hit = key != null ? byKey.get(key) : null;
    if (!hit) {
      const copy = { ...row };
      out.push(copy);
      if (key != null) byKey.set(key, copy);
      return;
    }
    hit.qty = round2((Number(hit.qty) || 0) + (Number(row.qty) || 0));
    hit.amount = round2((Number(hit.amount) || 0) + (Number(row.amount) || 0));
  });
  return out;
}

const placeOf = (head) => (Number.isInteger(head?.billPrintOrder) ? head.billPrintOrder : null);

/** Arranged heads first (1, 2, 3 …); every other row after them, in its old order. */
export function sortByPrintOrder(rows, headOf = (r) => r.billHead) {
  return rows
    .map((row, i) => ({ row, i, place: placeOf(headOf(row)) }))
    .sort((a, b) => {
      if (a.place != null && b.place != null && a.place !== b.place) return a.place - b.place;
      if (a.place != null && b.place == null) return -1;
      if (a.place == null && b.place != null) return 1;
      return a.i - b.i;
    })
    .map((x) => x.row);
}

const rateKey = (r) => (Number(r) || 0).toFixed(2);

/** Discharge Bill: same Bill Head + rate + what the row prints (In Account of /
 *  Description — the doctor) = one line. Slip and pharmacy rows stay as they are. */
export const dischargeBillRowKey = (item) => (
  item.billHeadId && item.source !== 'slip' && item.source !== 'pharmacy'
    ? `${item.billHeadId}|${rateKey(item.rate)}|${item.line?.account || ''}|${item.line?.description || ''}`
    : null
);

/** Medical Bill: same Bill Head + same rate = one line. */
export const medicalBillRowKey = (item) => (item.billHeadId ? `${item.billHeadId}|${rateKey(item.rate)}` : null);
