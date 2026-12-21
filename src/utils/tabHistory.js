import { useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { TabIdContext } from '../hooks/useFilterState';

// Each tab's own pages, in order (owner, 2026-12-21: "button ka loop phir
// shuru ho gaya"). Two things went round in circles:
//   - Back buttons that opened their menu as a NEW page (Accounts: Cash In
//     Hand's "Reports", Bank Deposit's "Transactions", the parameter pages…)
//     — the menu's own Back then stepped back onto the same screen, for ever;
//   - a report filter's Close that only stepped one page back — onto the
//     report it had just shown, when the menu bar had reopened the filter.
// TabsContainer (TabRouteSync) records every location of every tab here;
// pages use useTabBack():
//   goBack(fallback)      — one page back; on the tab's first page, the
//                           fallback replaces it (never a new page).
//   closeReport(fallback) — back past this report's own pages (its filter
//                           and its /view) to whatever came before; if
//                           nothing did, the fallback replaces it.

const stacks = new Map(); // tabId → { paths: string[], index }

/** The tab mounted (or re-mounted) with these entries. */
export function seedTabHistory(tabId, entries, index) {
  stacks.set(tabId, { paths: (entries || []).map((e) => (typeof e === 'string' ? e : `${e.pathname || ''}${e.search || ''}`)), index });
}

/** One location of a tab: PUSH (forward history dropped), REPLACE or POP. */
export function recordTabLocation(tabId, index, path, navType) {
  const st = stacks.get(tabId) || { paths: [], index: 0 };
  st.paths[index] = path;
  if (navType === 'PUSH') st.paths.length = index + 1;
  st.index = index;
  stacks.set(tabId, st);
}

export function forgetTabHistory(tabId) {
  stacks.delete(tabId);
}

// "/clinic/reports/consultant-wise/view?x=1" → "/clinic/reports/consultant-wise"
const reportBase = (path) => String(path || '').split('?')[0].replace(/\/view(\/.*)?$/, '').replace(/\/+$/, '');

export function useTabBack() {
  const navigate = useNavigate();
  const tabId = useContext(TabIdContext);

  const goBack = (fallback) => {
    const st = stacks.get(tabId);
    if (st && st.index > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };

  const closeReport = (fallback) => {
    const st = stacks.get(tabId);
    if (st) {
      const base = reportBase(st.paths[st.index]);
      for (let i = st.index - 1; i >= 0; i -= 1) {
        const p = st.paths[i];
        if (p == null) break;
        if (reportBase(p) !== base) { navigate(i - st.index); return; }
      }
    }
    navigate(fallback, { replace: true });
  };

  return { goBack, closeReport };
}
