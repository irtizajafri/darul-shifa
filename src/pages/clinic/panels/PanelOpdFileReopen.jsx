import { useState, useEffect, useCallback } from 'react';
import { DoorOpen, Search, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useShallow } from 'zustand/react/shallow';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import { useClinicStore } from '../../../store/useClinicStore';
import { useTabBack } from '../../../utils/tabHistory';
import '../Admission.scss';
import '../AdmissionAdjustment.scss';
import './PanelOpdFileReopen.scss';

// Clinic → Panels → Transaction → OPD File Reopen (owner, 2026-12-28).
// The Panel OPD chain's three Close doors — OPD Bill, Distribution OPD and
// the Billing slip bill — opened again with a reason, like Admission Status
// Change does for IPD files. Every reopen is written to Panels → Reports →
// OPD Status History. Only the Super Admin or a user given the "OPD File
// Reopen" Admin option reaches this screen (the server checks it too).

function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const day = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const time = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `${day}-${month}-${dt.getFullYear()} ${time}`;
}

// Each stage of a row: { key, label, closedAt, closedBy, exists, blocked }
function stagesOf(row) {
  const b = row?.opdBill;
  const h = row?.billing;
  return [
    { key: 'opd-bill', label: 'OPD Bill', exists: !!b, closedAt: b?.closedAt, closedBy: b?.closedBy, opdBillId: b?.id,
      blocked: b?.distClosedAt ? 'Distribution OPD of this file is closed — reopen Distribution OPD first' : '' },
    { key: 'distribution', label: 'Distribution OPD', exists: !!b?.closedAt, closedAt: b?.distClosedAt, closedBy: b?.distClosedBy, opdBillId: b?.id, blocked: '' },
    { key: 'billing', label: 'Billing (OPD)', exists: !!h, closedAt: h?.closedAt, closedBy: h?.closedBy, blocked: '' },
  ];
}

function StatusPill({ stage }) {
  if (!stage.exists) return <span className="opr-pill opr-pill--none">—</span>;
  return stage.closedAt
    ? <span className="opr-pill opr-pill--closed">Closed</span>
    : <span className="opr-pill opr-pill--open">Open</span>;
}

export default function PanelOpdFileReopen() {
  const { searchPanelOpdFilesForReopen, reopenPanelOpdStage } = useClinicStore(useShallow((s) => ({
    searchPanelOpdFilesForReopen: s.searchPanelOpdFilesForReopen, reopenPanelOpdStage: s.reopenPanelOpdStage,
  })));
  const { goBack } = useTabBack();

  const [term, setTerm] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [stage, setStage] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (q) => {
    setLoading(true);
    try {
      const data = await searchPanelOpdFilesForReopen(q);
      setRows(Array.isArray(data) ? data : []);
    } catch (err) {
      toast.error(err.message || 'Could not load the files');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [searchPanelOpdFilesForReopen]);

  useEffect(() => { load(''); }, [load]);

  const selected = rows.find((r) => r.opdVisitId === selectedId) || null;
  const stages = stagesOf(selected);
  const chosen = stages.find((s) => s.key === stage);

  const pick = (row) => {
    setSelectedId(row.opdVisitId);
    setStage('');
    setReason('');
  };

  const handleReopen = async () => {
    if (!selected || !chosen) { toast.error('Choose what to reopen'); return; }
    if (!reason.trim()) { toast.error('A reason is required'); return; }
    const ok = await confirmDialog({
      title: `Reopen ${chosen.label}`,
      message: `Slip # ${selected.serialNo} — ${selected.patientName}. ${chosen.label} will be open for changes again. Reason: "${reason.trim()}"`,
      confirmLabel: 'Reopen',
      danger: true,
    });
    if (!ok) return;
    setSaving(true);
    try {
      await reopenPanelOpdStage({ stage: chosen.key, opdBillId: chosen.opdBillId, opdVisitId: selected.opdVisitId, reason: reason.trim() });
      toast.success(`${chosen.label} reopened`);
      setStage('');
      setReason('');
      await load(term.trim());
    } catch (err) {
      toast.error(err.message || 'Could not reopen');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="adm-page">
      <ClinicMenuBar />

      <div className="aa-toolbar">
        <div className="aa-toolbar-icons">
          <button className="aa-tbtn aa-tbtn--exit" onClick={() => goBack('/clinic-module')} title="Exit">
            <DoorOpen size={16} />
          </button>
        </div>
        <span className="aa-toolbar-title">OPD File Reopen</span>
      </div>

      <div className="opr-body">
        <div className="opr-card">
          <div className="opr-search">
            <input
              className="opr-input"
              placeholder="Slip # or Patient"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') load(term.trim()); }}
            />
            <button className="opr-btn" onClick={() => load(term.trim())} disabled={loading}>
              <Search size={14} /> {loading ? 'Searching…' : 'Search'}
            </button>
            <span className="opr-hint">Panel OPD files with a closed OPD Bill, Distribution OPD or Billing — newest close first.</span>
          </div>

          <div className="opr-table-wrap">
            <table className="opr-table">
              <thead>
                <tr>
                  <th>Slip #</th><th>Patient</th><th>Department</th><th>Slip Date</th>
                  <th>OPD Bill</th><th>Distribution OPD</th><th>Billing (OPD)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const st = stagesOf(r);
                  return (
                    <tr key={r.opdVisitId} className={r.opdVisitId === selectedId ? 'is-selected' : ''} onClick={() => pick(r)}>
                      <td>{r.serialNo}</td>
                      <td>{r.patientName}</td>
                      <td>{r.department || ''}</td>
                      <td>{fmtDateTime(r.slipDate)}</td>
                      {st.map((s) => <td key={s.key}><StatusPill stage={s} /></td>)}
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr><td colSpan={7} className="opr-empty">{loading ? 'Loading…' : 'No closed Panel OPD files found'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {selected && (
          <div className="opr-card">
            <div className="opr-section-title">Slip # {selected.serialNo} — {selected.patientName}</div>
            {selected.admitNo && (
              <div className="opr-note">This slip is on Admission # {selected.admitNo}.</div>
            )}

            <div className="opr-stages">
              {stages.map((s) => {
                const canReopen = s.exists && !!s.closedAt && !s.blocked;
                return (
                  <label key={s.key} className={`opr-stage${canReopen ? '' : ' is-disabled'}${stage === s.key ? ' is-chosen' : ''}`}>
                    <input type="radio" name="opr-stage" disabled={!canReopen} checked={stage === s.key} onChange={() => setStage(s.key)} />
                    <div>
                      <div className="opr-stage-name">{s.label} <StatusPill stage={s} /></div>
                      <div className="opr-stage-sub">
                        {!s.exists && (s.key === 'distribution' ? 'Opens after the OPD Bill is closed' : 'Not made for this slip')}
                        {s.exists && s.closedAt && `Closed ${fmtDateTime(s.closedAt)}${s.closedBy ? ` by ${s.closedBy}` : ''}`}
                        {s.exists && !s.closedAt && 'Already open'}
                      </div>
                      {s.closedAt && s.blocked && <div className="opr-stage-warn">{s.blocked}</div>}
                      {s.key === 'billing' && s.closedAt && selected.chequeReceived && (
                        <div className="opr-stage-warn">A panel cheque is already received against this slip bill.</div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="opr-reason-row">
              <label className="opr-label">Reason</label>
              <input
                className="opr-input opr-input--wide"
                placeholder="Why is this file being reopened…"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={!stage}
              />
              <button className="opr-btn opr-btn--danger" onClick={handleReopen} disabled={saving || !stage}>
                <RotateCcw size={14} /> {saving ? 'Reopening…' : 'Reopen'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
