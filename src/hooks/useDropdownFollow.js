import { useEffect, useLayoutEffect, useRef } from 'react';

// A dropdown list drawn over the page (portal / position: fixed) used to
// close on ANY scroll — the page's, and also the scroll of its own list, so
// one mouse-wheel step (or Arrow ↓ past the last visible row) inside the list
// shut it (owner, 2026-12-14: GD / GIN / GRN / PO). While `open`:
//   - a scroll inside the list (`listRef`) is ignored;
//   - any other scroll (the page or a panel) calls `reposition(rect)` on the
//     next frame, with the box's (`anchorRef`) new screen rect, so the list
//     moves along with its box;
//   - once the box has scrolled out of sight (off the screen, or out of a
//     scrolling panel it sits in), `close()` is called instead.
// A window resize repositions too.
function anchorInSight(el) {
  const r = el.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) return false;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = window.getComputedStyle(p);
    if (/(auto|scroll|hidden|clip)/.test(`${s.overflowY} ${s.overflowX}`)) {
      const pr = p.getBoundingClientRect();
      if (r.bottom <= pr.top || r.top >= pr.bottom) return false;
    }
  }
  return true;
}

export default function useDropdownFollow({ open, anchorRef, listRef, reposition, close }) {
  const latest = useRef({ reposition, close });
  useLayoutEffect(() => { latest.current = { reposition, close }; });

  useEffect(() => {
    if (!open) return undefined;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const a = anchorRef?.current;
        if (!a) return;
        if (!anchorInSight(a)) { latest.current.close?.(); return; }
        latest.current.reposition?.(a.getBoundingClientRect());
      });
    };
    const onScroll = (e) => {
      const list = listRef?.current;
      if (list && e.target instanceof Node && list.contains(e.target)) return;
      follow();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', follow);
    };
  }, [open, anchorRef, listRef]);
}
