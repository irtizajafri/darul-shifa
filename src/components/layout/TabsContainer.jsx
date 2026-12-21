import { memo, useEffect, useRef, useState } from 'react';
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useTabStore } from '../../store/useTabStore';
import {
  TOP_DEPTH, initBrowserHistory, armBrowserHistory, disarmBrowserHistory, resetBrowserHistory,
  restoreTop, finishRestore, isRestoring, setAddress,
} from '../../utils/browserHistory';
import ProtectedRoutes from '../../routes/ProtectedRoutes';
import { TabIdContext } from '../../hooks/useFilterState';
import { seedTabHistory, recordTabLocation, forgetTabHistory } from '../../utils/tabHistory';
import { resolveTabLabel } from '../../utils/tabLabels';

// Registers this tab's own navigate() into the tab store (see useTabStore's
// navigateActiveTab), keeps the tab's remembered `currentPath` in sync for
// TabBar/Sidebar/Command-Palette bookkeeping, and re-derives the tab's
// label/icon from wherever it actually is now (see resolveTabLabel).
//
// Deriving the label here — from the real location, on every navigation —
// instead of only from one specific click handler (Sidebar's old `go()`)
// is what makes it correct regardless of *how* the tab got here: a Sidebar
// click, a card on the Main Dashboard, a Link inside some page, or the
// user hitting back/forward inside this tab's own history. Any one-off
// "update the label here" call is guaranteed to miss some other path.
//
// Switching tabs itself never calls this navigate — each tab's
// <MemoryRouter> already remembers its own last location on its own, it
// just needs to become visible again.
//
// Where each tab stands in its own history (0 = its first page), so Chrome's
// Back knows how far this tab can go back (see usePopStateSync).
const tabIndex = new Map();

function TabRouteSync({ tabId, initialIndex = 0, initialEntries = null }) {
  const navigate = useNavigate();
  const location = useLocation();
  const navType = useNavigationType();
  // location.key → its place in this tab's history; a POP (navigate(-n))
  // lands on a key seen before.
  const keyIndexRef = useRef(new Map());
  const indexRef = useRef(initialIndex);
  const registerTabNavigate = useTabStore((s) => s.registerTabNavigate);
  const unregisterTabNavigate = useTabStore((s) => s.unregisterTabNavigate);
  const updateTabPath = useTabStore((s) => s.updateTabPath);
  const updateTabLabel = useTabStore((s) => s.updateTabLabel);
  // Whether this tab's real browser-history entry has been claimed yet —
  // its very first location (mount, or a brand-new tab's '/dashboard')
  // replaces the current entry instead of pushing a new one, same reason
  // switching tabs doesn't push either: it's not a step the user took
  // *inside* a page, it's just this tab's history catching up to what's
  // already showing.
  const hasSyncedHistoryRef = useRef(false);

  useEffect(() => {
    registerTabNavigate(tabId, navigate);
    return () => unregisterTabNavigate(tabId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, navigate]);
  useEffect(() => () => { tabIndex.delete(tabId); forgetTabHistory(tabId); }, [tabId]);

  useEffect(() => {
    const path = location.pathname + location.search;
    updateTabPath(tabId, path);
    const { label, Icon } = resolveTabLabel(location.pathname);
    updateTabLabel(tabId, label, Icon);

    // This tab's place in its own history: PUSH one step on, REPLACE the
    // same step, POP (navigate(-n), Close, Back) wherever that key was.
    const keys = keyIndexRef.current;
    if (!hasSyncedHistoryRef.current) {
      indexRef.current = initialIndex;
      // The pages this tab mounted with (a woken report: its filter + view).
      seedTabHistory(tabId, initialEntries || [path], initialIndex);
    }
    else if (navType === 'PUSH') indexRef.current += 1;
    else if (navType === 'POP') indexRef.current = keys.has(location.key) ? keys.get(location.key) : Math.max(0, indexRef.current - 1);
    keys.set(location.key, indexRef.current);
    tabIndex.set(tabId, indexRef.current);
    // Which page sits where in this tab — for Back / Close (utils/tabHistory).
    recordTabLocation(tabId, indexRef.current, path, hasSyncedHistoryRef.current ? navType : 'REPLACE');

    // The address bar shows the visible tab's page — never a new browser
    // history step (owner, 2026-12-14): the tab's own history is the only
    // one, and Chrome's Back walks it (usePopStateSync). It used to push a
    // step for every change, so a Close / Back became a step forward (the
    // closed report came back on Back) and a page cleaning its own address
    // trapped Back on itself.
    if (useTabStore.getState().activeTabId === tabId) setAddress(path);
    hasSyncedHistoryRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, location.key, location.pathname, location.search]);

  return null;
}

// Each open tab gets its own isolated <MemoryRouter> + the full route tree,
// mounted once and kept alive for as long as the tab stays open. Switching
// tabs only toggles which one is visible (opacity/display for the rest) — it
// never unmounts a tab's page, which is what actually preserves in-progress
// work (a loaded patient, a half-filled form) when the user hops to another
// tab and back. The old design shared one <Outlet/> across every tab, so
// switching tabs re-mounted the target page from scratch every time.
//
// A fully isolated router per tab (not just a cached element under one
// shared location) also matters for correctness, not just state: several
// pages drive a one-shot action off their own ?xxx=&autoprint=1 query string
// (Provisional Bill, Final Bill, Antenatal, Discount/Refund reprint, ...).
// With one shared location, a hidden background tab would see the active
// tab's search params change and could silently re-fire its own autoprint
// effect. A <MemoryRouter> per tab means each tab's location/searchParams
// are genuinely its own, so that can't happen.
//
// Wrapped in memo() and given only primitive props (tabId/initialPath/
// isActive, never the whole `tab` object) so that typing/navigating in one
// tab — which updates that tab's `currentPath` in the store on every
// keystroke-triggered route change — doesn't cascade a re-render into every
// *other* open tab's already-mounted page. Without this, a heavy page
// sitting in a background tab (a big grid, a report) would silently
// re-render every time you did anything in the tab you're actually using.
//
// Exception — report previews sleep while hidden (hang report, 2026-10-22):
// a hidden tab sitting on a report's /view page (often thousands of rows)
// is unmounted, keeping only its address; measured, 8 tabs of report
// previews held 1.6 GB and ~1.27M DOM nodes and made opening a new tab take
// 11s. Coming back re-mounts it at the same address (filter screen + view as
// its history, so Back still lands on the filter) and the report re-loads.
// Form/transaction pages never sleep, so half-filled work is never lost.
const isSleepablePath = (path) => /\/view(\?|$)/.test(String(path || ''));

function entriesFor(path) {
  if (!isSleepablePath(path)) return { entries: [path], index: 0 };
  const filterPath = String(path).split('?')[0].replace(/\/view$/, '');
  return { entries: [filterPath, path], index: 1 };
}

const TabInstance = memo(function TabInstance({ tabId, initialPath, isActive }) {
  const currentPath = useTabStore((s) => s.tabPaths[tabId]) || initialPath;
  const sleeping = !isActive && isSleepablePath(currentPath);
  // A fresh router (new key + entries) every time the tab wakes from sleep —
  // adjusted during render from the previous render's state (React's
  // "storing information from previous renders" pattern).
  const [mount, setMount] = useState(() => ({ key: 0, ...entriesFor(initialPath) }));
  const [wasSleeping, setWasSleeping] = useState(false);
  if (sleeping && !wasSleeping) setWasSleeping(true);
  if (!sleeping && wasSleeping) {
    setWasSleeping(false);
    setMount((m) => ({ key: m.key + 1, ...entriesFor(currentPath) }));
  }
  return (
    <div
      className={isActive ? 'tabs-container__pane tabs-container__pane--active' : 'tabs-container__pane'}
      // height:100% gives every page a definite frame height (the <main>
      // content box: viewport minus navbar minus <main>'s own padding), so
      // page roots can use `height: 100%` instead of `100vh` and stop
      // overflowing the frame by ~100px (which clipped footers and produced
      // a second scrollbar). Pages taller than the frame still overflow
      // visibly and <main> scrolls as before.
      style={{ display: isActive ? 'block' : 'none', height: '100%' }}
    >
      {!sleeping && (
        <MemoryRouter key={mount.key} initialEntries={mount.entries} initialIndex={mount.index}>
          <TabIdContext.Provider value={tabId}>
            <TabRouteSync tabId={tabId} initialIndex={mount.index} initialEntries={mount.entries} />
            <ProtectedRoutes />
          </TabIdContext.Provider>
        </MemoryRouter>
      )}
    </div>
  );
});

// Chrome's Back button = the active tab's own Back (owner, 2026-12-14; see
// utils/browserHistory.js). Back lands on a cushion entry under TOP: move the
// active tab back that many steps — or, at its first page, to the Dashboard
// (replacing it; on the Dashboard Back does nothing) — and return the browser
// to TOP. Reads store state live via getState(): the listener is registered
// once and must see whatever is current when Back is pressed.
function usePopStateSync() {
  useEffect(() => {
    // After a refresh the cushion is still there; otherwise it is laid down
    // on the first click / key press — and laid again on a later one if it
    // ever goes missing (armBrowserHistory is a no-op while it's in place).
    initBrowserHistory();
    const arm = () => armBrowserHistory();
    window.addEventListener('pointerdown', arm, true);
    window.addEventListener('keydown', arm, true);

    const onPopState = (e) => {
      const st = e.state;
      const { tabs: liveTabs, activeTabId: liveActiveId, activateTab, navigateFns, tabPaths } = useTabStore.getState();
      if (isRestoring()) {
        // The go(+n) back up from a cushion has landed.
        finishRestore(tabPaths[liveActiveId], st?.hms === 'top');
        return;
      }
      if (st?.hms === 'top') return;
      if (st?.hms === 'c') {
        const steps = Math.max(1, TOP_DEPTH - (Number(st.d) || 0));
        const nav = navigateFns[liveActiveId];
        const back = Math.min(steps, tabIndex.get(liveActiveId) || 0);
        if (nav) {
          if (back > 0) nav(-back);
          else if (String(tabPaths[liveActiveId] || '').split('?')[0] !== '/dashboard') nav('/dashboard', { replace: true });
        }
        restoreTop(steps);
        return;
      }
      // An entry from before the cushion (before the first click, an older
      // session's history, or Back pressed past the cushion) — let the tab
      // follow the address as before, and lay a new cushion on the next click.
      disarmBrowserHistory();
      const targetTabId = st?.tabId && liveTabs.some((t) => t.id === st.tabId) ? st.tabId : liveActiveId;
      if (targetTabId !== liveActiveId) activateTab(targetTabId);
      const path = window.location.pathname + window.location.search;
      navigateFns[targetTabId]?.(path, { replace: true, state: { __fromPopstate: true } });
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pointerdown', arm, true);
      window.removeEventListener('keydown', arm, true);
      resetBrowserHistory();
    };
  }, []);
}

export default function TabsContainer() {
  const tabs = useTabStore((s) => s.tabs);
  const activeTabId = useTabStore((s) => s.activeTabId);
  usePopStateSync();

  return (
    <main className="flex-1 p-4 lg:p-6 overflow-auto">
      {tabs.map((tab) => (
        <TabInstance key={tab.id} tabId={tab.id} initialPath={tab.path} isActive={tab.id === activeTabId} />
      ))}
    </main>
  );
}
