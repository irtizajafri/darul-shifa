import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, RefreshCw, Search, Unlock, X, Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import { confirmDialog } from '../../components/ui/ConfirmDialog';
import { API_BASE_URL } from '../../config';
import { fullPatientName } from '../../utils/patientName';
import './PendingTx.scss';
import './MonthStatus.scss';

// Clinic → Transactions → File & Month Status (owner, 2026-12-16; the old
// software's screen of the same name). Super Admin only.
// A file's month = its admission's month. Discharge and Refund (Cash) and
// Distribution (Panel) work only on files of the module's open month: "Auto"
// = the current month, or the month the Super Admin set. One file can be let
// through whatever the month ("File Number → Open"). Provisional Bill is
// never locked. Server: hospital-hms-backend/src/modules/clinic/monthLock.service.js.

const API = `${API_BASE_URL}/api/clinic/month-lock`;
const fmtDT = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const ACTION_LABEL = { 'set-month': 'Month set', auto: 'Set to auto', 'open-file': 'File allowed', 'remove-open': 'Allowance withdrawn' };

async function call(method, path = '', body) {
  const res = await fetch(`${API}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j?.ok === false) throw new Error(j?.message || 'Request failed');
  return j.data;
}

function ModuleCard({ mod, current, stopped, onSaved }) {
  const [month, setMonth] = useState(mod.openMonth);
  const [busy, setBusy] = useState(false);
  const [showList, setShowList] = useState(false);
  useEffect(() => { setMonth(mod.openMonth); }, [mod.openMonth]);
  const save = async (value) => {
    const label = value ? new Date(`${value}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : 'Auto (this month)';
    const ok = await confirmDialog({
      title: `${mod.label} month: ${label}`,
      message: value
        ? `In ${mod.label}, Discharge and Refund / Distribution will work only on files admitted in ${label}. Files of other months stay locked.`
        : `${mod.label} goes back to the calendar month.`,
      confirmLabel: 'Set',
    });
    if (!ok) return;
    setBusy(true);
    try { await call('PUT', `/${mod.module}`, { month: value || null }); toast.success(`${mod.label}: ${label}`); onSaved(); } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="ptx-card mst-card">
      <div className="mst-card__head">
        <h2>{mod.label}</h2>
        <span className={`mst-pill ${mod.auto ? 'mst-pill--auto' : 'mst-pill--set'}`}>{mod.auto ? 'Auto' : 'Set by the Super Admin'}</span>
      </div>
      <div className="mst-open">
        <span>Current month</span>
        <b>{mod.openMonthLabel}</b>
        {!mod.auto && <small>{mod.setByName} · {fmtDT(mod.setAt)}{mod.openMonth !== current ? ' — differs from the calendar month' : ''}</small>}
      </div>
      <div className="mst-set">
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label={`${mod.label} month`} />
        <button type="button" className="ptx-btn ptx-btn--primary" disabled={busy || !month || (!mod.auto && month === mod.openMonth)} onClick={() => save(month)}>Set</button>
        <button type="button" className="ptx-btn" disabled={busy || mod.auto} onClick={() => save(null)}>Auto</button>
      </div>
      <button type="button" className="mst-stopped" onClick={() => setShowList((s) => !s)} disabled={!stopped.length}>
        <Lock size={13} /> {stopped.length ? `${stopped.length} open ${stopped.length === 1 ? 'file' : 'files'} locked right now` : 'No open file is locked'}
      </button>
      {showList && stopped.length > 0 && (
        <div className="table-wrap mst-list">
          <table className="ptx-table ptx-table--inner">
            <thead><tr><th>Admission #</th><th>Patient</th><th>Admit</th><th>Mahina</th><th>Status</th></tr></thead>
            <tbody>{stopped.map((f) => (
              <tr key={f.admissionNo}><td><b>{f.admissionNo}</b></td><td>{f.patientName}</td><td className="nowrap">{fmtDay(f.admittedAt)}</td><td>{f.fileMonthLabel}</td><td className="muted">{f.status}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function MonthStatus() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [no, setNo] = useState('');
  const [found, setFound] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await call('GET')); } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const find = async () => {
    if (!no.trim()) return;
    setBusy(true);
    try { setFound(await call('GET', `/file?admissionNo=${encodeURIComponent(no.trim())}`)); } catch (e) { setFound(null); toast.error(e.message); } finally { setBusy(false); }
  };
  const open = async () => {
    setBusy(true);
    try {
      setFound(await call('POST', '/open-file', { admissionNo: found.admissionNo, note }));
      toast.success(`Admission # ${found.admissionNo} is now allowed`);
      setNote('');
      load();
    } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  const removeOpen = async (o) => {
    if (!(await confirmDialog({ title: 'Withdraw the allowance?', message: `Admission # ${o.admissionNo} goes back to its own month's (${o.fileMonthLabel}) rule.`, confirmLabel: 'Withdraw', danger: true }))) return;
    try { await call('DELETE', `/open-file/${o.id}`); toast.success('Allowance withdrawn'); if (found?.admissionNo === o.admissionNo) setFound(null); load(); } catch (e) { toast.error(e.message); }
  };

  const closedStatus = found && ['closed', 'wipeout'].includes(String(found.status).toLowerCase());

  return (
    <div className="ptx-page">
      <ClinicMenuBar />
      <div className="ptx-body">
        <div className="ptx-head">
          <div>
            <h1><CalendarClock size={20} /> File &amp; Month Status</h1>
            <p>A file's month = its admit month. Discharge and Refund (Cash) and Distribution (Panel) work only on files of the open month. The Provisional Bill is not locked.</p>
          </div>
          <button type="button" className="ptx-btn" onClick={load} disabled={loading}><RefreshCw size={14} /> Refresh</button>
        </div>

        {!data ? <div className="ptx-card ptx-empty">{loading ? 'Loading…' : 'Not open'}</div> : (
          <>
            <div className="mst-grid">
              {['cash', 'panel'].map((m) => (
                <ModuleCard key={m} mod={data.modules[m]} current={data.current} stopped={data.stopped[m]} onSaved={load} />
              ))}
            </div>

            <div className="ptx-card mst-card">
              <div className="mst-card__head"><h2>File Number — allow one file</h2></div>
              <p className="muted mst-hint">Whatever the month, an allowed file can be closed in Discharge and Refund / Distribution.</p>
              <div className="mst-set">
                <label className="ptx-search"><Search size={14} /><input value={no} onChange={(e) => setNo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && find()} placeholder="Admission #" aria-label="Admission number" /></label>
                <button type="button" className="ptx-btn" onClick={find} disabled={busy || !no.trim()}>Dhoondo</button>
              </div>
              {found && (
                <div className="mst-found">
                  <div className="ptx-facts">
                    <span>Admission #<b>{found.admissionNo}</b></span>
                    <span>Patient<b>{fullPatientName(found.patientTitle, found.patientName)}</b></span>
                    <span>{found.lock.moduleLabel}<b>{found.lock.fileMonthLabel}</b></span>
                    <span>Status<b>{found.status}</b></span>
                  </div>
                  {closedStatus ? <p className="muted">This file is already closed.</p>
                    : found.lock.exception ? <p className="mst-ok"><Unlock size={13} /> Allowed — {found.lock.exception.openedByName}, {fmtDT(found.lock.exception.openedAt)}</p>
                    : !found.lock.locked ? <p className="mst-ok">This file belongs to the open month ({found.lock.openMonthLabel}) — no allowance needed.</p>
                    : (
                      <div className="mst-set">
                        <input className="mst-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason (optional)" aria-label="Note" />
                        <button type="button" className="ptx-btn ptx-btn--primary" onClick={open} disabled={busy}><Unlock size={14} /> Allow</button>
                      </div>
                    )}
                </div>
              )}
              {data.opens.length > 0 && (
                <div className="table-wrap mst-list">
                  <table className="ptx-table ptx-table--inner">
                    <thead><tr><th>Admission #</th><th>Patient</th><th>Module</th><th>Month</th><th>Status</th><th>By / when</th><th>Reason</th><th /></tr></thead>
                    <tbody>{data.opens.map((o) => (
                      <tr key={o.id}>
                        <td><b>{o.admissionNo}</b></td><td>{o.patientName}</td><td>{o.module === 'panel' ? 'Panel' : 'Cash'}</td><td>{o.fileMonthLabel}</td><td className="muted">{o.status}</td>
                        <td className="nowrap">{o.openedByName} · {fmtDT(o.openedAt)}</td><td>{o.note || ''}</td>
                        <td className="r"><button type="button" className="ptx-icon" title="Withdraw the allowance" aria-label="Remove" onClick={() => removeOpen(o)}><X size={14} /></button></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="ptx-card mst-card">
              <div className="mst-card__head"><h2>History</h2></div>
              <div className="table-wrap">
                <table className="ptx-table ptx-table--inner">
                  <thead><tr><th>When</th><th>By</th><th>Module</th><th>What</th><th>Details</th></tr></thead>
                  <tbody>
                    {!data.log.length && <tr><td colSpan={5} className="ptx-empty">Nothing recorded yet.</td></tr>}
                    {data.log.map((l) => (
                      <tr key={l.id}>
                        <td className="nowrap">{fmtDT(l.createdAt)}</td><td>{l.byName}</td><td>{l.moduleLabel}</td><td>{ACTION_LABEL[l.action] || l.action}</td>
                        <td>
                          {l.action === 'set-month' && `${l.fromMonthLabel || 'Auto'} → ${l.toMonthLabel}`}
                          {l.action === 'auto' && `${l.fromMonthLabel || 'Auto'} → Auto`}
                          {(l.action === 'open-file' || l.action === 'remove-open') && `Admission # ${l.admissionNo} (${l.fromMonthLabel})${l.note ? ` — ${l.note}` : ''}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
