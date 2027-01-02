import { useCallback, useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { API_BASE_URL } from '../../config';
import useModalKeys from '../../hooks/useModalKeys';
import './AdmissionSearchModal.scss';

// Shared "Select Admission" picker (owner, 2026-12-03). The old pickers drew
// all ~10,000 admissions at once and re-drew them on every key — 15–20 s on
// the counter PCs. This one asks the server for one page (newest first) at a
// time; the typed Admission # / name is searched over the WHOLE table on the
// server, and scrolling down brings the next page, so every admission can
// still be reached — nothing is silently left out.
// Receiving against Admission uses it; other screens can switch to it.

const API = `${API_BASE_URL}/api/clinic`;
const PAGE_SIZE = 200;

function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  const day = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const time = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${day}/${month}/${dt.getFullYear()} ${time}`;
}
const fmt2 = (n) => Number(n || 0).toFixed(2);

// `panelOnly` (Slip Transfer, 2027-01-02): Panel files only.
export default function AdmissionSearchModal({ onSelect, onClose, title = 'Select Admission', surgeryOnly = false, panelOnly = false }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(null);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Each new search term is a new "generation"; an answer for an older term
  // (or an older page of it) that arrives late is dropped.
  const genRef = useRef(0);
  const loadingRef = useRef(false);
  useModalKeys({ active: true, onEsc: onClose });

  const fetchPage = useCallback(async (gen, term, pageNo) => {
    loadingRef.current = true;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ q: term, page: String(pageNo), pageSize: String(PAGE_SIZE) });
      if (surgeryOnly) qs.set('surgeryOnly', '1');
      if (panelOnly) qs.set('panelOnly', '1');
      const res = await fetch(`${API}/admission/receiving/search?${qs}`);
      const json = await res.json().catch(() => ({}));
      if (gen !== genRef.current) return;
      if (!res.ok) throw new Error(json.message || 'Could not load the list');
      const d = json.data || {};
      setRows((prev) => (pageNo === 1 ? (d.rows || []) : [...prev, ...(d.rows || [])]));
      setTotal(Number(d.total) || 0);
      setPage(pageNo);
      setHasMore(!!d.hasMore);
    } catch (e) {
      if (gen === genRef.current) setError(e.message || 'Could not load the list');
    } finally {
      if (gen === genRef.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [surgeryOnly, panelOnly]);

  // First page at once; while typing, half a second after the last key.
  useEffect(() => {
    const term = q.trim();
    const t = setTimeout(() => {
      const gen = ++genRef.current;
      fetchPage(gen, term, 1);
    }, term ? 400 : 0);
    return () => clearTimeout(t);
  }, [q, fetchPage]);

  const onScroll = (e) => {
    const el = e.currentTarget;
    if (!hasMore || loadingRef.current) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) fetchPage(genRef.current, q.trim(), page + 1);
  };

  const term = q.trim();
  return (
    <div className="asm-overlay">
      <div className="asm-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="asm-hdr">
          <span>{title}</span>
          <button type="button" className="asm-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="asm-search">
          <Search size={13} className="asm-search-icon" />
          <input
            autoFocus
            className="asm-search-input"
            placeholder="Search Admission # or Patient Name…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className="asm-info">
          {total == null
            ? 'Loading…'
            : term
              ? `"${term}": ${total.toLocaleString('en-PK')} found${rows.length < total ? ` — ${rows.length.toLocaleString('en-PK')} shown; scroll down for more` : ''}`
              : `${total.toLocaleString('en-PK')} admissions in all — newest first. Search by Admission # or name, or scroll down.`}
        </div>
        <div className="asm-body" onScroll={onScroll}>
          <table className="asm-tbl">
            <thead>
              <tr>
                <th>Admission #</th>
                <th>Patient</th>
                <th>Admission Date</th>
                <th className="asm-r">Paid So Far</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} tabIndex={0} onClick={() => onSelect(r)} onKeyDown={(e) => { if (e.key === 'Enter') onSelect(r); }}>
                  <td>{r.admissionNo}</td>
                  <td>{r.patientName}</td>
                  <td>{fmtDateTime(r.createdAt)}</td>
                  <td className="asm-r">{fmt2(r.paidSoFar)}</td>
                </tr>
              ))}
              {!loading && !error && total === 0 && (
                <tr><td colSpan={4} className="asm-empty">No admission found</td></tr>
              )}
            </tbody>
          </table>
          {loading && <div className="asm-loading">{rows.length ? 'Loading more admissions…' : 'Loading…'}</div>}
          {error && <div className="asm-error">{error}</div>}
        </div>
      </div>
    </div>
  );
}
