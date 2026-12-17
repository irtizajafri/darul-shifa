import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { pharmacyApi } from './pharmacyApi';

// Pick a medicine from Clinic's Medicine List (the binocular on the Pharmacy
// Reports' Medicine filter, owner 2026-12-17) — the same list the GD form
// searches: active medicines by name or code, 40 at a time.
export default function MedicinePickerModal({ onSelect, onClose }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const timer = useRef(null);

  const run = (term) => {
    pharmacyApi(`/medicines?q=${encodeURIComponent(term)}`)
      .then((d) => setRows(Array.isArray(d) ? d : []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    run('');
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const change = (v) => {
    setQ(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setLoading(true); run(v.trim()); }, 300);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Select medicine">
      <div className="bg-white w-full max-w-lg rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
        <div className="bg-emerald-50 border-b border-emerald-100 px-5 py-3 flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-emerald-900">Select Medicine</h2>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="px-5 py-3 border-b border-slate-100 shrink-0">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={q}
              onChange={(e) => change(e.target.value)}
              placeholder="Search by medicine name or code…"
              className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-md text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>
        <div className="overflow-y-auto">
          {loading ? (
            <div className="text-center text-sm text-slate-400 py-8">Loading…</div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                  <th className="px-4 py-2 text-left">Code</th>
                  <th className="px-4 py-2 text-left">Medicine</th>
                  <th className="px-4 py-2 text-left">Pack</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((m) => (
                  <tr key={m.id} tabIndex={0} onClick={() => onSelect(m)} onKeyDown={(e) => { if (e.key === 'Enter') onSelect(m); }} className="cursor-pointer hover:bg-emerald-50 focus:bg-emerald-50 focus:outline-none">
                    <td className="px-4 py-2 text-slate-500">{m.code || '—'}</td>
                    <td className="px-4 py-2 font-medium">{m.name}</td>
                    <td className="px-4 py-2 text-slate-500">{m.packSize || ''}</td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr><td colSpan={3} className="text-center text-slate-400 py-6">No medicine found</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
