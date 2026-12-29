import { useMemo, useState } from 'react';
import { X, ClipboardList } from 'lucide-react';
import './PanelVisitsModal.scss';

// Admission → the panel patient's OPD visits (owner, 2026-12-28). One row per
// visit (a day's parent slip + its child slips). Ticked visits go onto the
// admission's bill, unticked ones stay on the OPD Bill; grey rows can't come
// (the reason is shown). All addable visits start ticked.
//   rows:      from GET /admission/panel-visits or /admission/adjustment/:id/panel-visits
//   onConfirm: (parent slip numbers of the ticked visits) => void
//   onCancel:  () => void

const money = (n) => Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayLabel = (d) => {
  const [y, m, dd] = String(d || '').split('-').map(Number);
  if (!y) return d || '–';
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/ /g, '-');
};

export default function PanelVisitsModal({ patientName, rows, onConfirm, onCancel, confirmLabel = 'Save admission', busy = false }) {
  const [ticked, setTicked] = useState(() => new Set(rows.filter((r) => r.status === 'ok').map((r) => r.key)));
  const addable = rows.filter((r) => r.status === 'ok');
  const chosen = addable.filter((r) => ticked.has(r.key));
  const totals = useMemo(() => chosen.reduce((t, r) => ({ fees: t.fees + r.fees, medicine: t.medicine + r.medicine }), { fees: 0, medicine: 0 }), [chosen]);
  const toggle = (key) => setTicked((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const allOn = addable.length > 0 && chosen.length === addable.length;

  return (
    <div className="ant-modal-overlay">
      <div className="ant-modal pvm" role="dialog" aria-modal="true" aria-labelledby="pvm-title">
        <div className="ant-modal-header">
          <div className="ant-modal-title" id="pvm-title"><ClipboardList size={16} /> OPD visits of {patientName || 'this patient'}</div>
          <button className="ant-modal-close" onClick={onCancel} disabled={busy} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="pvm-hint">
          Ticked visits are billed on this admission (all their slips and medicine). Untick a visit that must stay on its own OPD Bill.
        </p>
        <div className="ant-modal-body pvm-body">
          <table className="pvm-table">
            <thead>
              <tr>
                <th className="pvm-tick">
                  <input
                    type="checkbox" checked={allOn} disabled={!addable.length || busy} aria-label="Tick all"
                    onChange={() => setTicked(allOn ? new Set() : new Set(addable.map((r) => r.key)))}
                  />
                </th>
                <th>Date</th>
                <th>Slips</th>
                <th className="pvm-num">Fees / Tests</th>
                <th className="pvm-num">Medicine</th>
                <th>OPD Bill</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const can = r.status === 'ok';
                const on = r.status === 'linked' || (can && ticked.has(r.key));
                return (
                  <tr key={r.key} className={`pvm-row pvm-row--${r.status}${on ? ' is-on' : ''}`} onClick={() => can && !busy && toggle(r.key)}>
                    <td className="pvm-tick">
                      <input type="checkbox" checked={on} disabled={!can || busy} onChange={() => toggle(r.key)} onClick={(e) => e.stopPropagation()} aria-label={`Visit of ${dayLabel(r.day)}`} />
                    </td>
                    <td className="pvm-day">
                      {dayLabel(r.day)}
                      {r.arrived && <span className="pvm-chip">Arrived Slip</span>}
                    </td>
                    <td>
                      <div className="pvm-parent">Slip {r.parentSlipNo} <span>{r.parentDepartment}</span></div>
                      {r.slips.filter((x) => x.serialNo !== r.parentSlipNo).length > 0 && (
                        <div className="pvm-children">
                          {r.slips.filter((x) => x.serialNo !== r.parentSlipNo).map((x) => (
                            <span key={x.serialNo}>{x.serialNo} {x.department}</span>
                          ))}
                        </div>
                      )}
                      {r.slips.filter((x) => x.note).map((x) => (
                        <div key={`n${x.serialNo}`} className="pvm-note">Slip {x.serialNo}: {x.note} — stays where it is</div>
                      ))}
                      {r.why && <div className={`pvm-why pvm-why--${r.status}`}>{r.why}</div>}
                    </td>
                    <td className="pvm-num">{money(r.fees)}</td>
                    <td className="pvm-num">{money(r.medicine)}</td>
                    <td className="pvm-bill">{r.opdBill}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="pvm-footer">
          <div className="pvm-sum">
            {chosen.length
              ? <>{chosen.length} of {addable.length} visit(s) ticked — Rs {money(totals.fees)} fees/tests + Rs {money(totals.medicine)} medicine come onto this admission</>
              : <>No visit ticked — nothing comes onto this admission</>}
          </div>
          <div className="pvm-actions">
            <button className="ant-btn-cancel" onClick={onCancel} disabled={busy}>Cancel</button>
            <button className="ant-btn-confirm" onClick={() => onConfirm(chosen.map((r) => r.parentSlipNo))} disabled={busy}>
              {busy ? 'Please wait…' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
