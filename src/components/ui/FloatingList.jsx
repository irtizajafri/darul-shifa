import { createPortal } from 'react-dom';
import useDropdownFollow from '../../hooks/useDropdownFollow';

// An input's suggestion list drawn over the page (portal, position: fixed),
// so the Card's overflow-hidden can't cut it off — the GIN "Issued To" and
// GRN "Select PO" lists showed only one or two rows (owner, 2026-12-14).
// `rect` = the input's getBoundingClientRect() when the list opened (the
// parent keeps it in state and gets the new one through `onMove` while the
// page scrolls). Opens below the input, or above it when there is no room.
// mousedown is kept off the input's focus, so dragging the list's scrollbar
// doesn't blur the input and close the list.
export default function FloatingList({ open, rect, anchorRef, listRef, maxHeight = 300, onMove, onClose, className = '', children }) {
  useDropdownFollow({ open, anchorRef, listRef, reposition: onMove, close: onClose });
  if (!open || !rect) return null;
  const below = window.innerHeight - rect.bottom;
  const up = below < maxHeight + 8 && rect.top > below;
  return createPortal(
    <div
      ref={listRef}
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left: rect.left,
        width: rect.width,
        maxHeight,
        zIndex: 9999,
        ...(up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      }}
      className={`bg-white border border-slate-200 rounded-md shadow-lg overflow-y-auto overscroll-contain ${className}`}
    >
      {children}
    </div>,
    document.body,
  );
}
