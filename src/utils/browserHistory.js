// Chrome's Back / Forward buttons vs the app's tabs (owner, 2026-12-14).
//
// Every tab has its own <MemoryRouter> history (TabsContainer.jsx). The app
// used to mirror each step of it into the browser's history as well, and the
// two kept drifting apart:
//   - an in-app Back / Close (navigate(-1)) was written into the browser as a
//     NEW step forward, so a closed report came back on Chrome's Back;
//   - a page cleaning its own address on load (navigate(..., { replace }))
//     became a new step too, so Back landed on the old address, the page
//     cleaned it again, and Back never got anywhere (Receiving Against
//     Admission);
//   - switching / closing tabs overwrote steps of other tabs.
//
// Now the tab's own history is the only one. The browser keeps a fixed
// "cushion" of entries under the one the app sits on (TOP):
//     [ cushion d0 ] [ cushion d1 ] [ TOP ]
// Chrome's Back lands on a cushion entry; TabsContainer's popstate listener
// then moves the active tab back by that many steps (the same as its own
// Back) and returns the browser to TOP with history.go(+n). No new entries
// are ever added after that, so Forward has nothing to go to.
//
// The cushion is laid down on the first click / key press after load: Chrome
// skips, on Back, history entries a page added without the user touching it
// (anti back-button-trap rule), which would let Back walk straight out of
// the app.

export const TOP_DEPTH = 2;
const TOP = { hms: 'top', d: TOP_DEPTH };

let armed = false;
let restoring = false;  // between a Back onto a cushion and the go(+n) landing on TOP
let pendingPath = null; // the address to show once TOP is reached again

const here = () => window.location.pathname + window.location.search;

export const isRestoring = () => restoring;

// TabsContainer mount: after a refresh (F5) the cushion is still there.
export function initBrowserHistory() {
  armed = window.history.state?.hms === 'top';
  restoring = false;
  pendingPath = null;
  return armed;
}

// TabsContainer unmount (logout): forget it all — the login screen moves the
// browser history on its own, and the next login starts afresh.
export function resetBrowserHistory() {
  armed = false;
  restoring = false;
  pendingPath = null;
}

// The browser is no longer on TOP over a cushion (Back went past it, or
// something else moved the history): lay a new cushion on the next click.
export function disarmBrowserHistory() {
  armed = false;
}

// A user click / key press: lay the cushion down under the current page, if
// it isn't there yet (no-op otherwise).
export function armBrowserHistory() {
  if (armed) return;
  const url = here();
  window.history.replaceState({ hms: 'c', d: 0 }, '', url);
  window.history.pushState({ hms: 'c', d: 1 }, '', url);
  window.history.pushState(TOP, '', url);
  armed = true;
}

// Show `path` in the address bar without adding a history step.
export function setAddress(path) {
  if (!path) return;
  if (restoring) { pendingPath = path; return; }
  window.history.replaceState(armed ? TOP : window.history.state, '', path);
}

// Back landed on a cushion entry `steps` below TOP: go back up.
export function restoreTop(steps) {
  restoring = true;
  window.history.go(steps);
}

// The popstate after restoreTop(): show the page the tab is on now. Landing
// anywhere but TOP (the cushion was gone) disarms, for a fresh cushion on the
// next click.
export function finishRestore(fallbackPath, landedOnTop = true) {
  restoring = false;
  const path = pendingPath || fallbackPath;
  pendingPath = null;
  if (!landedOnTop) armed = false;
  if (path) window.history.replaceState(landedOnTop ? TOP : window.history.state, '', path);
}
