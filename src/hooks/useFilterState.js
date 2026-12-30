import { createContext, useContext, useEffect, useState } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// Report filter fields that survive a trip to the report and back (owner,
// 2026-12-14). Clicking OK opens the report on its own page, so the filter
// page unmounts; coming back (the report's Back / Close, or Chrome's Back) it
// used to start again from its defaults. A drop-in for useState:
//
//   const [fromDate, setFromDate] = useFilterState('fromDate', firstOfMonth());
//   const [toDate, setToDate]     = useFilterState('toDate', today(), { follows: fromDate });
//
// - Every change is kept for this tab + this page (the address path, so the
//   Cash GL and Corporate books keep their own).
// - Coming BACK to the page (a POP navigation) starts from the kept values;
//   opening it afresh (from a menu / card) starts from the defaults, so a tab
//   left open overnight never quietly reuses yesterday's dates.
// - `follows`: the "To" of a From / To pair takes the "From" value whenever
//   the From changes (owner, 2026-12-14) — it can still be changed after.
//   Only for non-date pairs (voucher #, GL, doctor, department, admission #…):
//   a DATE "To" stays on its own default, e.g. today (owner, 2026-12-30), so
//   date pairs don't pass `follows`.
//   Not when both changed together (a preset button setting a whole range),
//   and not on the first render / when the page comes back.
// - Kept in memory only: gone with the tab, or on a page refresh.

export const TabIdContext = createContext(null);

const kept = new Map(); // `${tabId}|${pathname}` → { [name]: value }

export function forgetTabFilters(tabId) {
  const prefix = `${tabId}|`;
  for (const k of kept.keys()) if (k.startsWith(prefix)) kept.delete(k);
}

export default function useFilterState(name, initial, options = {}) {
  const tabId = useContext(TabIdContext);
  const { pathname } = useLocation();
  const navType = useNavigationType();
  const key = `${tabId}|${pathname}`;
  const following = Object.prototype.hasOwnProperty.call(options, 'follows');
  const { follows } = options;

  const [value, setValue] = useState(() => {
    const saved = kept.get(key);
    if (navType === 'POP' && saved && Object.prototype.hasOwnProperty.call(saved, name)) return saved[name];
    return typeof initial === 'function' ? initial() : initial;
  });

  useEffect(() => {
    const m = kept.get(key) || {};
    m[name] = value;
    kept.set(key, m);
  }, [key, name, value]);

  // To follows From, worked out during render from what the last render had
  // (React's "storing information from previous renders" pattern).
  const [track, setTrack] = useState({ follows, value });
  if (following) {
    if (follows !== track.follows) {
      // From moved: copy it — unless To moved in the same update.
      const next = value === track.value ? follows : value;
      setTrack({ follows, value: next });
      if (next !== value) setValue(next);
    } else if (value !== track.value) {
      setTrack({ follows, value });
    }
  }

  return [value, setValue];
}
