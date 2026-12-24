import { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Search, DoorOpen, Printer, X, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { useClinicStore } from '../../store/useClinicStore';
import { useAuthStore } from '../../store/useAuthStore';
import { hasPermission } from '../../utils/permissions';
import { API_BASE_URL } from '../../config';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import DischargeCertificateButton from '../../components/clinic/DischargeCertificateButton';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { confirmDialog } from '../../components/ui/ConfirmDialog';
import { buildProvisionalBillPrintHtml } from './provisionalBillPrintUtils';
import './Admission.scss';
import './AdmissionAdjustment.scss';
import { relationParts } from './relationText';
import './ProvisionalBill.scss';
import { openPrintWindow } from '../../utils/printRelay';
import { useShallow } from 'zustand/react/shallow';
import { fullPatientName } from '../../utils/patientName';

function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  const day   = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const year  = dt.getFullYear();
  const time  = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `${day}-${month}-${year} ${time}`;
}
function fmtDate(d) {
  if (!d) return '';
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, '0')}-${dt.toLocaleString('en-GB', { month: 'short' })}-${dt.getFullYear()}`;
}
function fmt2(n) { return Number(n || 0).toFixed(2); }
// Today in Pakistan time — toISOString() is UTC, which until 5 AM is still yesterday.
function todayIso() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }


// ── Admission Lookup Modal — active/admitted patients only ────────────────────
// category is fixed by the page (owner, 2026-10-27): Billing → Provisional
// Bill lists Cash (every non-panel) files, Panels → Transaction → Provisional
// Bill lists Panel files — no switch between them any more. searchAdmissions
// is searchActiveAdmissionsForProvisionalBill(q, category).
// opd (Panels → Transaction → OPD Bill): panel General / Consultant OPD
// slips instead, each with its OPD Bill's state.
function AdmissionLookupModal({ onSelect, onClose, searchAdmissions, category, opd = false }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  // "Discharge / Close bhi" — list those files too (e.g. to set their ward)
  const [withDischarged, setWithDischarged] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    setLoading(true);
    searchAdmissions(q, category, withDischarged)
      .then((data) => setRows(data || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchAdmissions, category, withDischarged]);

  function handleQueryChange(val) {
    setQ(val);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setLoading(true);
      searchAdmissions(val, category, withDischarged)
        .then((data) => setRows(data || []))
        .catch(() => setRows([]))
        .finally(() => setLoading(false));
    }, 300);
  }

  return (
    <div className="aa-overlay">
      <div className="aa-modal">
        <div className="aa-modal-hdr">
          <span>{opd ? 'Select Panel Slip — General / Consultant OPD' : `Select Admitted Patient — ${category === 'panel' ? 'Panel' : 'Cash'}`}</span>
          <button className="aa-modal-close" onClick={onClose}><X size={14} /></button>
        </div>
        <div className="aa-modal-search">
          <Search size={13} className="aa-modal-search-icon" />
          <input
            autoFocus
            className="aa-modal-search-input"
            placeholder={opd ? 'Search Slip # or Patient Name…' : 'Search Admission # or Patient Name…'}
            value={q}
            onChange={e => handleQueryChange(e.target.value)}
          />
          {!opd && (
            <label className="pb-lookup-all" title="Also show discharged and closed files in the list">
              <input type="checkbox" checked={withDischarged} onChange={(e) => setWithDischarged(e.target.checked)} />
              Discharge / Close bhi
            </label>
          )}
        </div>
        <div className="aa-modal-body">
          {loading ? (
            <div className="aa-modal-loading">Loading…</div>
          ) : (
            <table className="aa-modal-tbl">
              <thead>
                {opd ? (
                  <tr><th>Slip #</th><th>Patient</th><th>Department</th><th>Slip Date</th><th>OPD Bill</th></tr>
                ) : (
                  <tr>
                    <th>Admission #</th>
                    <th>Patient</th>
                    <th>Admission Date</th>
                    {withDischarged && <th>Status</th>}
                  </tr>
                )}
              </thead>
              <tbody>
                {rows.map(r => (opd ? (
                  // A Patients List slip shares its id space with a real one,
                  // so the source belongs in the key.
                  <tr key={`${r.source || 'opd'}_${r.id}`} onClick={() => onSelect(r)}>
                    <td>{r.admissionNo}</td>
                    <td>{r.patientName}</td>
                    <td>{r.department}</td>
                    <td>{fmtDateTime(r.createdAt)}</td>
                    <td>
                      {r.source === 'pv'
                        ? <span className="pb-src-badge" title="This slip came from the Patients List (Excel) — selecting it first makes a real slip">Patients List</span>
                        : ({ active: 'Open', closed: 'Closed' }[r.status] || '—')}
                    </td>
                  </tr>
                ) : (
                  <tr key={r.id} onClick={() => onSelect(r)}>
                    <td>{r.admissionNo}</td>
                    <td>{r.patientName}</td>
                    <td>{fmtDateTime(r.createdAt)}</td>
                    {withDischarged && <td>{{ active: 'Admit', discharge: 'Discharge', closed: 'Closed' }[r.status] || r.status}</td>}
                  </tr>
                )))}
                {!rows.length && (
                  <tr><td colSpan={opd ? 5 : (withDischarged ? 4 : 3)} className="aa-td-empty">{opd ? 'No panel General / Consultant slip found' : 'No admitted patient found'}</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Patients List slip → asli panel OPD slip, phir uska OPD Bill ───────────
// A panel OPD slip that came in through the Patients List Excel has no doctor
// rows and no panel company, so it cannot carry a bill as it stands. Everything
// the file does say is resolved and shown here; the panel company (and the
// sub-department, where the file's spelling is unclear) is the user's call.
function ConvertSlipModal({ row, preview, panelCompanies, onCancel, onConfirm }) {
  const [companyId, setCompanyId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [subDeptId, setSubDeptId] = useState(preview?.subDept?.proposed?.id ? String(preview.subDept.proposed.id) : '');
  const [saving, setSaving] = useState(false);

  const candidates = preview?.employeeCandidates || [];
  // An employee stands for a company, so picking one fills both.
  const employeesOfCompany = companyId ? candidates.filter((e) => String(e.companyId) === String(companyId)) : candidates;
  const subDepts = preview?.subDept?.options || [];
  const chosen = subDepts.find((s) => String(s.id) === String(subDeptId)) || null;

  async function handleConfirm() {
    setSaving(true);
    try {
      await onConfirm({
        panelCompanyId: Number(companyId),
        panelEmployeeId: employeeId ? Number(employeeId) : undefined,
        subDeptId: Number(subDeptId),
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="aa-overlay">
      <div className="aa-modal pb-convert-modal">
        <div className="aa-modal-hdr">
          <span>Slip # {row.admissionNo} — asli slip banayein</span>
          <button className="aa-modal-close" onClick={onCancel}><X size={14} /></button>
        </div>
        <div className="aa-modal-body">
          {!preview ? (
            <div className="aa-modal-loading">Loading…</div>
          ) : !preview.canConvert ? (
            <div className="pb-convert-blockers">
              <p>The OPD Bill for this slip cannot be opened:</p>
              <ul>{preview.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
            </div>
          ) : (
            <>
              <div className="pb-convert-note">
                This slip came from the Patients List (Excel). For the OPD Bill it will first become a real panel OPD slip — the line moves out of the Patients List into the new system. The patient count and received (Rs. {Number(preview.received || 0).toFixed(2)}) stay the same; the amount due from the company goes to the balance.
              </div>

              <table className="pb-convert-tbl">
                <tbody>
                  <tr><th>Patient</th><td>{preview.patientName}</td></tr>
                  <tr><th>Slip Date</th><td>{fmtDate(preview.visitDate)}{preview.visitTime ? ` ${preview.visitTime}` : ''}</td></tr>
                  <tr>
                    <th>Department</th>
                    <td>{preview.department?.name}
                      {preview.fileDepartment !== preview.department?.name && <span className="pb-convert-from"> (in the file: “{preview.fileDepartment}”)</span>}
                    </td>
                  </tr>
                  <tr>
                    <th>Doctor</th>
                    <td>{preview.doctor?.name}
                      {preview.fileDoctor !== preview.doctor?.name && <span className="pb-convert-from"> (in the file: “{preview.fileDoctor}”)</span>}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="pb-convert-field">
                <label>Sub Department</label>
                <select value={subDeptId} onChange={(e) => setSubDeptId(e.target.value)}>
                  <option value="">— Select —</option>
                  {subDepts.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}{s.rate ? ` — Rs. ${s.rate}` : ' — no rate'}</option>
                  ))}
                </select>
                <span className="pb-convert-from">
                  in the file: “{preview.fileSubDepartment || '—'}”
                  {preview.subDept?.proposedBy === 'doctor-rate' && ' — chosen from the doctor\'s rate'}
                  {preview.subDept?.proposedBy === 'name' && ' — matched by name'}
                </span>
              </div>

              <div className="pb-convert-field">
                <label>Panel Company</label>
                <select value={companyId} onChange={(e) => { setCompanyId(e.target.value); setEmployeeId(''); }}>
                  <option value="">— Select —</option>
                  {panelCompanies.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                </select>
              </div>

              <div className="pb-convert-field">
                <label>Panel Employee</label>
                <select value={employeeId} onChange={(e) => {
                  setEmployeeId(e.target.value);
                  const emp = candidates.find((x) => String(x.id) === e.target.value);
                  if (emp?.companyId) setCompanyId(String(emp.companyId));
                }}>
                  <option value="">— None (company + patient name only) —</option>
                  {employeesOfCompany.map((e) => (
                    <option key={e.id} value={e.id}>{e.empCode ? `${e.empCode} — ` : ''}{e.name}{e.company ? ` (${e.company.name})` : ''}</option>
                  ))}
                </select>
                <span className="pb-convert-from">
                  {candidates.length
                    ? `${candidates.length} employees with a similar name — pick the right one, otherwise the bill is made with company + name`
                    : 'no employee found with the patient\'s name'}
                </span>
              </div>

              {chosen && !chosen.rate && (
                <div className="pb-convert-warn">
                  No rate is set for {preview.doctor?.name} — {chosen.name}; it has to be added in Consultant Rates.
                </div>
              )}
            </>
          )}
        </div>
        <div className="pb-convert-actions">
          <button className="cwf-btn" onClick={onCancel} disabled={saving}>Cancel</button>
          <button
            className="cwf-btn cwf-btn--ok"
            onClick={handleConfirm}
            disabled={saving || !preview?.canConvert || !companyId || !subDeptId || !chosen?.rate}
          >
            {saving ? 'Making…' : 'Make the slip and open the OPD Bill'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Ward Theek Karein / Bed Shift (Provisional Bill header) ──────────────────
// mode 'correct' — wrong ward picked at admission (or never set): the whole
//   stay moves to the chosen ward; admitted patients also pick a bed of it,
//   Discharge / Closed files just get the ward (see correctAdmissionWard).
// mode 'shift' — the patient actually moved (admitted only): new ward + bed
//   and the time of the move; rooms are charged per ward from then on.
function WardChangeModal({ mode, detail, roomCategories, fetchAvailableBeds, onSave, onClose }) {
  const isShift = mode === 'shift';
  const needsBed = isShift || detail.admission.status === 'active';
  const [wardId, setWardId] = useState(isShift ? '' : String(detail.admission.roomCategoryId || ''));
  const [beds, setBeds] = useState([]);
  const [bedId, setBedId] = useState('');
  const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const [when, setWhen] = useState(nowLocal());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!needsBed || !wardId) return undefined;
    let off = false;
    fetchAvailableBeds(wardId, detail.admission.id)
      .then((list) => { if (!off) setBeds(list || []); })
      .catch(() => { if (!off) setBeds([]); });
    return () => { off = true; };
  }, [wardId, needsBed, fetchAvailableBeds, detail.admission.id]);

  const shownBeds = needsBed && wardId ? beds : [];

  async function handleSave() {
    if (!wardId) return toast.error('Choose a ward');
    if (needsBed && !bedId) return toast.error('Choose a bed');
    setSaving(true);
    try {
      await onSave({ roomCategoryId: Number(wardId), bedId: bedId ? Number(bedId) : null, shiftedAt: isShift ? new Date(when).toISOString() : undefined });
    } catch (e) {
      toast.error(e.message || 'Could not save');
      setSaving(false);
    }
  }

  return (
    <div className="pb-overlay" onClick={onClose}>
      <div className="pb-info-modal pb-ward-modal" onClick={e => e.stopPropagation()}>
        <div className="pb-info-hdr">
          <span>{isShift ? 'Bed Shift' : 'Correct Ward'}</span>
          <button className="pb-info-close" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="pb-info-body pb-ward-body">
          <p className="pb-ward-now">Now: <b>{detail.roomCategory?.name || '— (no ward)'}</b>{detail.bed?.name ? ` · Bed ${detail.bed.name}` : ''}</p>
          <label>{isShift ? 'New Ward' : 'Correct Ward'}</label>
          <SearchableSelect
            options={roomCategories}
            value={wardId}
            onChange={(v) => { setWardId(v ? String(v) : ''); setBedId(''); }}
            getKey={(r) => String(r.id)}
            getLabel={(r) => `${r.code ? `${r.code} - ` : ''}${r.name}`}
            placeholder="— Choose a ward —"
            size="sm"
          />
          {needsBed && (
            <>
              <label>Bed</label>
              <SearchableSelect
                options={shownBeds}
                value={bedId}
                onChange={(v) => setBedId(v ? String(v) : '')}
                getKey={(b) => String(b.id)}
                getLabel={(b) => b.name}
                placeholder={wardId ? (shownBeds.length ? '— Choose a bed —' : 'No free bed in this ward') : 'Choose a ward first'}
                disabled={!wardId}
                size="sm"
              />
            </>
          )}
          {isShift && (
            <>
              <label>Shift time</label>
              <input type="datetime-local" className="pb-ward-when" value={when} onChange={(e) => setWhen(e.target.value)} />
            </>
          )}
          <p className="pb-ward-hint">
            {isShift
              ? 'Room Charges use the old ward\'s rate for the days before the shift and the new ward\'s rate after it. The old bed will be freed.'
              : needsBed
                ? 'This becomes the ward for the whole stay (no shift history). The old bed will be freed.'
                : 'The file is discharged/closed — only the ward is set, not the bed. If the Final Bill is already made, its Room Charges will not change.'}
          </p>
          <button className="pb-save-header-btn" onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Patient Info Modal ─────────────────────────────────────────────────────────
function PatientInfoModal({ detail, onClose }) {
  const { admission, bed, roomCategory, patientInfo } = detail;
  return (
    <div className="pb-overlay" onClick={onClose}>
      <div className="pb-info-modal" onClick={e => e.stopPropagation()}>
        <div className="pb-info-hdr">
          <span>Patient Information</span>
          <button className="pb-info-close" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="pb-info-body">
          <div className="pb-info-row">
            <div><label>Name</label><span>{admission.patientName}</span></div>
            <div><label>Relation</label><span>{`${relationParts(admission).label} ${relationParts(admission).name || '—'}`}</span></div>
          </div>
          <div className="pb-info-row">
            <div><label>Room #</label><span>{bed?.name || '—'}</span></div>
            <div><label>Category</label><span>{roomCategory?.name || '—'}</span></div>
          </div>
          <table className="pb-info-tbl">
            <thead><tr><th>Date &amp; Time</th><th>Receipt #</th><th className="r">Amount</th></tr></thead>
            <tbody>
              {patientInfo.paymentHistory.map((p, i) => (
                <tr key={i}><td>{fmtDateTime(p.date)}</td><td>{p.slipNo}</td><td className="r">{fmt2(p.amount)}</td></tr>
              ))}
              {!patientInfo.paymentHistory.length && (
                <tr><td colSpan={3} className="pb-info-empty">No payments found</td></tr>
              )}
            </tbody>
          </table>
          <div className="pb-info-total">Amount Received <span>{fmt2(patientInfo.amountReceived)}</span></div>
        </div>
      </div>
    </div>
  );
}

// ── Balance Info Modal ─────────────────────────────────────────────────────────
function BalanceInfoModal({ detail, onClose }) {
  const { balanceInfo } = detail;
  return (
    <div className="pb-overlay" onClick={onClose}>
      <div className="pb-info-modal pb-info-modal--sm" onClick={e => e.stopPropagation()}>
        <div className="pb-info-hdr">
          <span>Balance Information</span>
          <button className="pb-info-close" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="pb-info-body">
          <div className="pb-balance-row"><label>Bill Amount</label><span>{fmt2(balanceInfo.billAmount)}</span></div>
          <div className="pb-balance-row pb-balance-row--discount">
            <label>Discount{balanceInfo.discountPermissionBy ? ` (by ${balanceInfo.discountPermissionBy})` : ''}</label>
            <span>-{fmt2(balanceInfo.discount)}</span>
          </div>
          <div className="pb-balance-row"><label>Amount Received</label><span>{fmt2(balanceInfo.amountReceived)}</span></div>
          <div className="pb-balance-row pb-balance-row--em"><label>Balance</label><span>{fmt2(balanceInfo.balance)}</span></div>
          <div className="pb-balance-row pb-balance-row--em"><label>Refund</label><span>{fmt2(balanceInfo.refund)}</span></div>
        </div>
      </div>
    </div>
  );
}

// ── Outside Store "Medicine" field — free-text input with a suggestions
// dropdown fed by the Medicine List (Reports > Medicine List). Picking a
// suggestion fills the name and, if Rate is still blank, its Retail price;
// typing something not in the list still works exactly as before (outside
// stores often sell things not yet catalogued here).
function MedicineAutocomplete({ value, onTextChange, onSelect }) {
  const { fetchMedicineList } = useClinicStore(useShallow((s) => ({ fetchMedicineList: s.fetchMedicineList })));
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const containerRef = useRef(null);
  const listRef = useRef(null);
  const debounceRef = useRef(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const handler = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false); setSearch(''); setResults([]); setHighlighted(-1);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    if (listRef.current && highlighted >= 0) {
      listRef.current.children[highlighted]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlighted]);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  // Search hits the backend as-you-type (debounced) instead of holding the
  // whole Medicine List in the browser — with 11k+ real medicines now
  // imported, fetching the full list on every Provisional Bill page load
  // was a ~2MB download every time, which is what made the app feel slow.
  // A live search only ever pulls back the handful of matching rows.
  function runSearch(q) {
    clearTimeout(debounceRef.current);
    const trimmed = q.trim();
    if (!trimmed) { setResults([]); setLoading(false); return; }
    setLoading(true);
    const reqId = ++reqIdRef.current;
    debounceRef.current = setTimeout(() => {
      fetchMedicineList({ status: 'active', search: trimmed })
        .then((data) => {
          if (reqId !== reqIdRef.current) return; // a newer keystroke already superseded this
          // Legacy import junk (names like "*", "-", "----") has no letters —
          // drop it so suggestions only show real medicine names.
          const usable = (data || []).filter((m) => /[a-zA-Z]/.test(m.name));
          setResults(usable.slice(0, 50));
        })
        .catch(() => { if (reqId === reqIdRef.current) setResults([]); })
        .finally(() => { if (reqId === reqIdRef.current) setLoading(false); });
    }, 300);
  }

  function selectMedicine(m) {
    onSelect(m);
    setSearch('');
    setResults([]);
    setOpen(false);
    setHighlighted(-1);
  }

  function handleKeyDown(e) {
    if (!open) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault(); setHighlighted((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault(); setHighlighted((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      if (highlighted >= 0 && results[highlighted]) { e.preventDefault(); selectMedicine(results[highlighted]); }
    } else if (e.key === 'Escape') {
      setOpen(false); setHighlighted(-1);
    }
  }

  return (
    <div className="pb-med-auto" ref={containerRef}>
      <input
        type="text"
        value={open ? search : value}
        onChange={(e) => {
          const v = e.target.value;
          setSearch(v); onTextChange(v); setOpen(true); setHighlighted(-1); runSearch(v);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder="Type a medicine name or select from the list"
        autoComplete="off"
      />
      {open && search.trim() && (
        <div className="pb-med-auto__list" ref={listRef}>
          {loading ? (
            <div className="pb-med-auto__empty">Searching…</div>
          ) : results.length === 0 ? (
            <div className="pb-med-auto__empty">No match — you can type it as free text</div>
          ) : results.map((m, idx) => (
            <div
              key={m.id}
              className={`pb-med-auto__opt ${idx === highlighted ? 'pb-med-auto__opt--active' : ''}`}
              onMouseDown={() => selectMedicine(m)}
              onMouseEnter={() => setHighlighted(idx)}
            >
              <span className="pb-med-auto__name">{m.name}</span>
              {m.packSize && <span className="pb-med-auto__pack">{m.packSize}</span>}
              <span className="pb-med-auto__price">Rs. {fmt2(m.retailPrice)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const PATIENT_TYPE_OPTIONS = ['In House', 'Discharge'];
const TABS = ['Provisional Bill', 'Diagnostic Bill', 'Pharmacy Bill'];

// One screen, two doors (owner, 2026-10-27): Billing → Provisional Bill is
// Cash files only, Panels → Transaction → Provisional Bill (`panel`) is Panel
// files only. A file of the other kind — typed, from the Bed screen or a
// link — is refused with a message pointing to the right menu.
const wrongProvisionalDoorMessage = (isPanelFile, panel) => {
  if (isPanelFile && !panel) return 'This is a panel file — open it from Panels → Transaction → Provisional Bill';
  if (!isPanelFile && panel) return 'This is not a panel file — open it from Billing → Provisional Bill';
  return null;
};

// `opd` — Panels → Transaction → OPD Bill (owner, 2026-10-27): the same
// screen for a panel OPD patient's OPD Bill (see getPanelOpdBillDetail) —
// opened from a General / Consultant slip, no ward / bed / surgery /
// discharge; Close OPD Bill instead of the Discharge Certificate.
export default function ProvisionalBill({ panel = false, opd = false }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuthStore();
  const printedBy = user?.name || user?.username || user?.email || '';
  const [wardModal, setWardModal] = useState(null); // 'correct' | 'shift' | null

  const {
    roomCategories, fetchRoomCategories,
    fetchAvailableBeds, shiftAdmissionBed, correctAdmissionWard,
    billHeads, fetchBillHeads,
    surgeryTypes, fetchSurgeryTypes,
    dischargeTypes, fetchDischargeTypes,
    searchAdmissionsForProvisionalBill,
    searchActiveAdmissionsForProvisionalBill,
    fetchProvisionalBillDetail,
    addProvisionalBillItem,
    addProvisionalBillItemFromVisit,
    updateProvisionalBillItem,
    deleteProvisionalBillItem,
    updateProvisionalBillHeader,
    pharmacyStores, fetchPharmacyStores, createPharmacyStore,
    addProvisionalPharmacyItem,
    deleteProvisionalPharmacyItem,
    setPharmacyBillExcluded,
    setDiagnosticBillExcluded,
    searchPanelOpdBills, openPanelOpdBill, fetchPanelOpdBillDetail,
    previewPatientVisitAsOpdSlip, convertPatientVisitToOpdBill, panelCompanies, fetchPanelCompanies,
    addPanelOpdBillItem, addPanelOpdBillItemFromVisit, updatePanelOpdBillItem, deletePanelOpdBillItem,
    addPanelOpdBillPharmacyItem, deletePanelOpdBillPharmacyItem, setPanelOpdBillExcluded, closePanelOpdBill,
  } = useClinicStore(useShallow((s) => ({ searchPanelOpdBills: s.searchPanelOpdBills, openPanelOpdBill: s.openPanelOpdBill, previewPatientVisitAsOpdSlip: s.previewPatientVisitAsOpdSlip, convertPatientVisitToOpdBill: s.convertPatientVisitToOpdBill, panelCompanies: s.panelCompanies, fetchPanelCompanies: s.fetchPanelCompanies, fetchPanelOpdBillDetail: s.fetchPanelOpdBillDetail, addPanelOpdBillItem: s.addPanelOpdBillItem, addPanelOpdBillItemFromVisit: s.addPanelOpdBillItemFromVisit, updatePanelOpdBillItem: s.updatePanelOpdBillItem, deletePanelOpdBillItem: s.deletePanelOpdBillItem, addPanelOpdBillPharmacyItem: s.addPanelOpdBillPharmacyItem, deletePanelOpdBillPharmacyItem: s.deletePanelOpdBillPharmacyItem, setPanelOpdBillExcluded: s.setPanelOpdBillExcluded, closePanelOpdBill: s.closePanelOpdBill, roomCategories: s.roomCategories, fetchRoomCategories: s.fetchRoomCategories, fetchAvailableBeds: s.fetchAvailableBeds, shiftAdmissionBed: s.shiftAdmissionBed, correctAdmissionWard: s.correctAdmissionWard, billHeads: s.billHeads, fetchBillHeads: s.fetchBillHeads, surgeryTypes: s.surgeryTypes, fetchSurgeryTypes: s.fetchSurgeryTypes, dischargeTypes: s.dischargeTypes, fetchDischargeTypes: s.fetchDischargeTypes, searchAdmissionsForProvisionalBill: s.searchAdmissionsForProvisionalBill, searchActiveAdmissionsForProvisionalBill: s.searchActiveAdmissionsForProvisionalBill, fetchProvisionalBillDetail: s.fetchProvisionalBillDetail, addProvisionalBillItem: s.addProvisionalBillItem, addProvisionalBillItemFromVisit: s.addProvisionalBillItemFromVisit, updateProvisionalBillItem: s.updateProvisionalBillItem, deleteProvisionalBillItem: s.deleteProvisionalBillItem, updateProvisionalBillHeader: s.updateProvisionalBillHeader, pharmacyStores: s.pharmacyStores, fetchPharmacyStores: s.fetchPharmacyStores, createPharmacyStore: s.createPharmacyStore, addProvisionalPharmacyItem: s.addProvisionalPharmacyItem, deleteProvisionalPharmacyItem: s.deleteProvisionalPharmacyItem, setPharmacyBillExcluded: s.setPharmacyBillExcluded, setDiagnosticBillExcluded: s.setDiagnosticBillExcluded })));

  // Same calls on an admission's Provisional Bill or an OPD Bill.
  const api = opd ? {
    fetchDetail: fetchPanelOpdBillDetail,
    addItem: addPanelOpdBillItem,
    addItemFromVisit: addPanelOpdBillItemFromVisit,
    updateItem: updatePanelOpdBillItem,
    deleteItem: deletePanelOpdBillItem,
    addPharmacyItem: addPanelOpdBillPharmacyItem,
    deletePharmacyItem: deletePanelOpdBillPharmacyItem,
    setPharmacyExcluded: (id, excluded) => setPanelOpdBillExcluded(id, { pharmacy: excluded }),
    setDiagnosticExcluded: (id, excluded) => setPanelOpdBillExcluded(id, { diagnostic: excluded }),
  } : {
    fetchDetail: fetchProvisionalBillDetail,
    addItem: addProvisionalBillItem,
    addItemFromVisit: addProvisionalBillItemFromVisit,
    updateItem: updateProvisionalBillItem,
    deleteItem: deleteProvisionalBillItem,
    addPharmacyItem: addProvisionalPharmacyItem,
    deletePharmacyItem: deleteProvisionalPharmacyItem,
    setPharmacyExcluded: setPharmacyBillExcluded,
    setDiagnosticExcluded: setDiagnosticBillExcluded,
  };
  const fetchDetail = api.fetchDetail;

  const [admissionId, setAdmissionId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showLookup, setShowLookup] = useState(true);
  // Patients List slip being converted, and what the server worked out about it.
  const [convertRow, setConvertRow] = useState(null);
  const [convertPreview, setConvertPreview] = useState(null);
  const [showPatientInfo, setShowPatientInfo] = useState(false);
  const [showBalanceInfo, setShowBalanceInfo] = useState(false);
  const [tab, setTab] = useState('Provisional Bill');
  const [reprintReady, setReprintReady] = useState(false);
  const [isDuplicate, setIsDuplicate] = useState(false);

  // ── Pending Slip Modal ────────────────────────────────────────────────────────
  const [slipModal, setSlipModal]       = useState(null); // { id, department, patientName, date, amount }
  const [slipAmount, setSlipAmount]     = useState('');
  const [addingSlip, setAddingSlip]     = useState(false);

  const [surgery, setSurgery] = useState(false);
  const [surgeryTypeId, setSurgeryTypeId] = useState('');
  const [dischargeTypeId, setDischargeTypeId] = useState('');
  const [savingHeader, setSavingHeader] = useState(false);

  const [row, setRow] = useState({ roomCategoryId: '', patientType: 'In House', billHeadId: '', qty: '1', rate: '', remarks: '' });
  const [addingRow, setAddingRow] = useState(false);
  const [editingItemId, setEditingItemId] = useState(null);

  const emptyPharmRow = { storeId: '', medDate: todayIso(), medicine: '', dosage: '', qty: '', unit: '', rate: '', remarks: '' };
  const [pharmRow, setPharmRow] = useState(emptyPharmRow);
  const [addingPharmRow, setAddingPharmRow] = useState(false);

  // Outside Hospital Store — inline "+ Add" so a biller mid-entry never has
  // to leave this screen just to register a store that isn't in the list yet
  // (full manage/rename/disable still lives at Parameters > Pharmacy Stores).
  const [showAddStore, setShowAddStore] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');
  const [addingStore, setAddingStore] = useState(false);

  useEffect(() => {
    fetchRoomCategories();
    fetchBillHeads();
    fetchSurgeryTypes();
    fetchDischargeTypes();
    fetchPharmacyStores();
    // Medicine List is 11k+ rows now — MedicineAutocomplete searches the
    // backend as-you-type instead of this page fetching the whole thing.
  }, [fetchRoomCategories, fetchBillHeads, fetchSurgeryTypes, fetchDischargeTypes, fetchPharmacyStores]);

  // Outside Store almost always means the same one shop ("Saboor Medical
  // store") — default the picker to it once the list loads instead of
  // making the biller pick it every single time. Only fills in while the
  // field is still blank, so it never overrides a deliberate choice.
  useEffect(() => {
    if (pharmRow.storeId) return;
    const def = pharmacyStores.find(s => s.status === 'active' && s.name.toLowerCase().includes('saboor'));
    if (def) setPharmRow(r => (r.storeId ? r : { ...r, storeId: def.id }));
  }, [pharmacyStores, pharmRow.storeId]);

  // "Goes to Cash Pending" (cash files, authorised users only).
  const canCashPending = !panel && !opd && (user?.isSuperAdmin || hasPermission(user, 'clinic', 'transactions', 'discharge-cash-pending'));
  const [markingPending, setMarkingPending] = useState(false);
  async function toggleCashPending(marked) {
    if (!detail) return;
    if (marked) {
      const ok = await confirmDialog({
        title: 'Goes to Cash Pending?',
        message: `Admission # ${detail.admission.admissionNo}: the patient will pay the balance later. The Discharge Certificate can be made with a balance, and on Discharge and Refund the file closes into Cash Pending Transaction.`,
        confirmLabel: 'Yes, Cash Pending',
      });
      if (!ok) return;
    }
    setMarkingPending(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/clinic/provisional-bill/${detail.admission.id}/cash-pending`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ marked, changedBy: user?.name || user?.username || user?.email || '' }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j?.ok === false) throw new Error(j?.message || 'Not saved');
      setDetail((d) => (d ? { ...d, admission: { ...d.admission, ...j.data } } : d));
      toast.success(marked ? 'Marked Goes to Cash Pending' : 'Cash Pending removed');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setMarkingPending(false);
    }
  }

  const loadDetail = useCallback(async (id, isFreshSelect) => {
    setLoading(true);
    try {
      const d = await fetchDetail(id);
      const wrongDoor = opd ? null : wrongProvisionalDoorMessage(d.admission.patientCategory === 'panel', panel);
      if (wrongDoor) { toast.error(wrongDoor); return null; }
      setDetail(d);
      setAdmissionId(d.admission.id);
      setSurgery(!!d.admission.surgery);
      setSurgeryTypeId(d.admission.surgeryTypeId != null ? String(d.admission.surgeryTypeId) : '');
      setDischargeTypeId(d.admission.dischargeTypeId != null ? String(d.admission.dischargeTypeId) : '');
      // Ward defaults to whichever ward the patient is actually admitted to —
      // only on first selecting this patient, not on every refresh-after-add
      // (so a deliberately-changed Ward for a later row isn't clobbered).
      if (isFreshSelect) {
        setRow(r => ({ ...r, roomCategoryId: d.admission.roomCategoryId != null ? String(d.admission.roomCategoryId) : '' }));
      }
      return d;
    } catch (e) {
      toast.error(e.message || 'Could not load the Provisional Bill');
      return null;
    } finally {
      setLoading(false);
    }
  }, [fetchDetail, panel, opd]);

  async function handleWardChange({ roomCategoryId, bedId, shiftedAt }) {
    if (wardModal === 'shift') {
      await shiftAdmissionBed(admissionId, { newBedId: bedId, shiftedBy: printedBy, shiftedAt });
      toast.success('Bed shifted');
    } else {
      await correctAdmissionWard(admissionId, { roomCategoryId, bedId });
      toast.success('Ward updated');
    }
    setWardModal(null);
    await loadDetail(admissionId, true);
  }

  async function handleSelect(rowSel) {
    setShowLookup(false);
    // Picking a (possibly different) admission is the one funnel every
    // "switch patient" path goes through (initial lookup, the inline search
    // icon, "Select Another Admission") — reset per-session state here so it
    // never leaks from whichever patient was open before:
    // - isDuplicate: otherwise this patient's very first print would
    //   wrongly carry the "Duplicate" watermark left over from printing the
    //   previous patient's bill.
    // - the Provisional Bill draft row: Ward/PatientType are already reset
    //   by loadDetail's isFreshSelect branch, but Head/Qty/Rate/Remarks
    //   aren't — leaving them would let a stale line item slip into the new
    //   patient's bill if "Add" is clicked before touching those fields.
    setIsDuplicate(false);
    setRow(r => ({ ...r, billHeadId: '', qty: '1', rate: '', remarks: '' }));
    setEditingItemId(null);
    setPharmRow(emptyPharmRow);
    let id = rowSel.id;
    if (opd && rowSel.source === 'pv') {
      // Came in through the Patients List Excel: it has to become a real slip
      // before it can carry a bill, and that needs the user's confirmation.
      setConvertRow(rowSel);
      setConvertPreview(null);
      setShowLookup(false);
      fetchPanelCompanies();
      previewPatientVisitAsOpdSlip(rowSel.id)
        .then(setConvertPreview)
        .catch((e) => {
          toast.error(e.message || 'Slip details not found');
          setConvertRow(null);
          setShowLookup(true);
        });
      return;
    }
    if (opd) {
      // Slip → its OPD Bill (a General / Consultant slip opens a new one).
      try {
        id = (await openPanelOpdBill(rowSel.admissionNo, printedBy)).id;
      } catch (e) {
        toast.error(e.message || 'Could not open the OPD Bill');
        setShowLookup(true);
        return;
      }
    }
    const d = await loadDetail(id, true);
    if (!d) setShowLookup(true);
  }

  // Reprint (Report > Reprint > Provisional Bill): ?admissionNo=...&autoprint=1
  useEffect(() => {
    const admissionNo = searchParams.get('admissionNo');
    const autoprint = searchParams.get('autoprint');
    if (!admissionNo || opd) return;
    (async () => {
      try {
        const rows = await searchAdmissionsForProvisionalBill(admissionNo);
        const match = rows.find(r => r.admissionNo === admissionNo) || rows[0];
        if (!match) { toast.error('No record found for this Admission #'); return; }
        setShowLookup(false);
        const d = await loadDetail(match.id, true);
        if (autoprint && d) { setIsDuplicate(true); setReprintReady(true); }
      } catch {
        toast.error('Provisional Bill reprint lookup failed');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Popup-based print (never window.print() on the main window — see
  // provisionalBillPrintUtils for why that used to freeze the whole app).
  function printProvisionalBillPopup() {
    const w = openPrintWindow('width=700,height=900');
    w.document.write(buildProvisionalBillPrintHtml({ detail, isDuplicate, printedBy }));
    w.document.close();
  }

  useEffect(() => {
    if (!reprintReady) return;
    const t = setTimeout(() => { printProvisionalBillPopup(); setReprintReady(false); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reprintReady]);

  function resetToLookup() {
    setAdmissionId(null);
    setDetail(null);
    setTab('Provisional Bill');
    setShowLookup(true);
  }

  async function handleSaveHeader() {
    setSavingHeader(true);
    try {
      await updateProvisionalBillHeader(admissionId, { surgery, surgeryTypeId, dischargeTypeId });
      toast.success('Updated');
      await loadDetail(admissionId);
    } catch (e) {
      toast.error(e.message || 'Update failed');
    } finally {
      setSavingHeader(false);
    }
  }

  function handleWardOrHeadChange(field, value) {
    const next = { ...row, [field]: value };
    if (field === 'roomCategoryId' || field === 'billHeadId') {
      const wardId = field === 'roomCategoryId' ? value : row.roomCategoryId;
      const headId = field === 'billHeadId' ? value : row.billHeadId;
      const head = billHeads.find(h => String(h.id) === String(headId));
      const wardRate = head?.wardRates?.find(wr => String(wr.roomCategoryId) === String(wardId) && wr.enabled);
      if (wardRate) next.rate = String(wardRate.rate);
    }
    setRow(next);
  }

  async function handleAddRow() {
    if (!row.billHeadId) return toast.error('Select the heads');
    setAddingRow(true);
    try {
      if (editingItemId) {
        await api.updateItem(editingItemId, row);
        toast.success('Row updated');
        setEditingItemId(null);
      } else {
        await api.addItem(admissionId, row);
      }
      setRow({ roomCategoryId: row.roomCategoryId, patientType: row.patientType, billHeadId: '', qty: '1', rate: '', remarks: '' });
      await loadDetail(admissionId);
    } catch (e) {
      toast.error(e.message || (editingItemId ? 'Could not update the row' : 'Could not add the row'));
    } finally {
      setAddingRow(false);
    }
  }

  // Reuses the same add-form (mirrors VoucherIncomeForm's edit-by-reload-
  // into-draft pattern) — clicking Edit loads the row's values back in and
  // "Add" switches to "Update" mode until saved or cancelled.
  function handleEditRow(item) {
    setEditingItemId(item.id);
    setRow({
      roomCategoryId: item.roomCategoryId != null ? String(item.roomCategoryId) : '',
      patientType: item.patientType || 'In House',
      billHeadId: item.billHeadId != null ? String(item.billHeadId) : '',
      qty: String(item.qty),
      rate: String(item.rate),
      remarks: item.remarks || '',
    });
  }

  function handleCancelEdit() {
    setEditingItemId(null);
    setRow(r => ({ ...r, billHeadId: '', qty: '1', rate: '', remarks: '' }));
  }

  function openSlipModal(slip) {
    setSlipModal(slip);
    setSlipAmount(String(slip.amount || ''));
  }

  async function handleAddFromModal() {
    if (!slipModal) return;
    const amt = parseFloat(slipAmount);
    if (isNaN(amt) || amt < 0) { toast.error('Enter a valid amount'); return; }
    setAddingSlip(true);
    try {
      await api.addItemFromVisit(admissionId, slipModal.id, amt);
      toast.success('Slip added to the Provisional Bill');
      setSlipModal(null);
      await loadDetail(admissionId);
    } catch (e) {
      toast.error(e.message || 'Could not add');
    } finally {
      setAddingSlip(false);
    }
  }

  async function handleDeleteRow(itemId) {
    try {
      await api.deleteItem(itemId);
      await loadDetail(admissionId);
    } catch (e) {
      toast.error(e.message || 'Could not delete the row');
    }
  }

  async function handleAddPharmacyItem() {
    // Outside-store medicine always belongs to a store (owner, 2026-10-22).
    if (!pharmRow.storeId) return toast.error('Select a Medical Store first');
    if (!pharmRow.medicine.trim()) return toast.error('Medicine name is required');
    if (!pharmRow.medDate) return toast.error('Select a date');
    setAddingPharmRow(true);
    try {
      await api.addPharmacyItem(admissionId, {
        ...pharmRow,
        createdByName: user?.name || user?.username || user?.email || null,
      });
      // Keep Store and Med. Date — the next medicine in this sitting is almost
      // always from the same outside store and day (a back date stays until
      // it's changed by hand), so only the item fields clear.
      setPharmRow(r => ({ ...emptyPharmRow, storeId: r.storeId, medDate: r.medDate }));
      await loadDetail(admissionId);
    } catch (e) {
      toast.error(e.message || 'Could not add the medicine');
    } finally {
      setAddingPharmRow(false);
    }
  }

  async function handleDeletePharmacyItem(itemId) {
    try {
      await api.deletePharmacyItem(itemId);
      await loadDetail(admissionId);
    } catch (e) {
      toast.error(e.message || 'Could not delete the row');
    }
  }

  // Auto "Medicine (Pharmacy)" / "Diagnostic" rows on the Bill Heads table —
  // remove/restore toggles Bill Amount without touching the underlying sales
  // invoices / OPD visits those totals are computed from.
  async function handleExcludePharmacy() {
    try {
      await api.setPharmacyExcluded(admissionId, true);
      await loadDetail(admissionId);
    } catch (e) { toast.error(e.message || 'Failed'); }
  }

  async function handleRestorePharmacy() {
    try {
      await api.setPharmacyExcluded(admissionId, false);
      await loadDetail(admissionId);
    } catch (e) { toast.error(e.message || 'Failed'); }
  }

  async function handleExcludeDiagnostic() {
    try {
      await api.setDiagnosticExcluded(admissionId, true);
      await loadDetail(admissionId);
    } catch (e) { toast.error(e.message || 'Failed'); }
  }

  async function handleRestoreDiagnostic() {
    try {
      await api.setDiagnosticExcluded(admissionId, false);
      await loadDetail(admissionId);
    } catch (e) { toast.error(e.message || 'Failed'); }
  }

  async function handleCloseOpdBill() {
    const ok = await confirmDialog({
      title: 'Close OPD Bill',
      message: `Close the OPD Bill (Slip # ${detail.admission.admissionNo})? After this, the patient's new slips will not come into this bill — the next OPD Bill opens from a new General / Consultant slip.`,
      confirmLabel: 'Close OPD Bill',
    });
    if (!ok) return;
    try {
      await closePanelOpdBill(admissionId, printedBy);
      toast.success('OPD Bill closed');
      await loadDetail(admissionId);
    } catch (e) {
      toast.error(e.message || 'Could not close the OPD Bill');
    }
  }

  async function handleAddStore() {
    if (!newStoreName.trim()) return toast.error('Store name is required');
    setAddingStore(true);
    try {
      const store = await createPharmacyStore({ name: newStoreName.trim() });
      setPharmRow(r => ({ ...r, storeId: store.id }));
      setNewStoreName('');
      setShowAddStore(false);
      toast.success('Store added');
    } catch (e) {
      toast.error(e.message || 'Could not add the store');
    } finally {
      setAddingStore(false);
    }
  }

  const provisionalHeads = billHeads.filter(h => h.type === 'provisional' || h.type === 'both');
  const qty = Number(row.qty) || 1;
  const rate = Number(row.rate) || 0;
  const pharmQty = Number(pharmRow.qty) || 0;
  const pharmRate = Number(pharmRow.rate) || 0;
  const activePharmacyStores = pharmacyStores.filter(s => s.status === 'active');

  return (
    <>
      {showLookup && (
        <AdmissionLookupModal
          onSelect={handleSelect}
          onClose={() => navigate(-1)}
          // Active-only here — once Discharged/Closed, further billing work
          // moves to Final Bill (Discharge & Refund) instead. Reprinting an
          // already-closed Provisional Bill (below, via ?admissionNo=) still
          // uses the status-agnostic search — that's a historical record,
          // not a "start new work" lookup.
          searchAdmissions={opd ? searchPanelOpdBills : searchActiveAdmissionsForProvisionalBill}
          category={panel ? 'panel' : 'cash'}
          opd={opd}
        />
      )}
      {convertRow && (
        <ConvertSlipModal
          row={convertRow}
          preview={convertPreview}
          panelCompanies={panelCompanies}
          onCancel={() => { setConvertRow(null); setConvertPreview(null); setShowLookup(true); }}
          onConfirm={async (payload) => {
            try {
              const res = await convertPatientVisitToOpdBill(convertRow.id, { ...payload, createdByName: printedBy });
              setConvertRow(null);
              setConvertPreview(null);
              toast.success(`Slip # ${res.serialNo} is now a real panel OPD slip — OPD Bill opened`);
              const d = await loadDetail(res.id, true);
              if (!d) setShowLookup(true);
            } catch (e) {
              toast.error(e.message || 'Could not make the slip');
            }
          }}
        />
      )}
      {showPatientInfo && detail && <PatientInfoModal detail={detail} onClose={() => setShowPatientInfo(false)} />}
      {wardModal && detail && (
        <WardChangeModal
          mode={wardModal}
          detail={detail}
          roomCategories={roomCategories}
          fetchAvailableBeds={fetchAvailableBeds}
          onSave={handleWardChange}
          onClose={() => setWardModal(null)}
        />
      )}
      {showBalanceInfo && detail && <BalanceInfoModal detail={detail} onClose={() => setShowBalanceInfo(false)} />}

      <div className="adm-page">
        <ClinicMenuBar />

        <div className="aa-toolbar">
          <div className="aa-toolbar-icons">
            <button className="aa-tbtn aa-tbtn--exit" onClick={() => navigate(-1)} title="Exit">
              <DoorOpen size={16} />
            </button>
            <button className="aa-tbtn" onClick={() => {
              setIsDuplicate(true);
              const w = openPrintWindow('width=700,height=900');
              w.document.write(buildProvisionalBillPrintHtml({ detail, isDuplicate: true, printedBy }));
              w.document.close();
            }} disabled={!detail} title="Print">
              <Printer size={16} />
            </button>
          </div>
          <span className="aa-toolbar-title">{opd ? 'OPD Bill' : panel ? 'Panel Provisional Bill' : 'Provisional Bill'}</span>
        </div>

        {loading && <div className="aa-loading">Loading…</div>}

        {!loading && detail && (
          <div className="pb-body">
            <div className="pb-card">
              <div className="pb-hdr-row">
                <label className="pb-hdr-lbl">{opd ? 'Slip #' : 'Admission #'}</label>
                <div className="pb-hdr-value">{detail.admission.admissionNo}</div>
                <button className="pb-lookup-btn" onClick={() => setShowLookup(true)} title={opd ? 'Search slips' : 'Search admissions'}>
                  <Search size={13} />
                </button>
                <span className="pb-inline-patient">{fullPatientName(detail.admission.patientTitle, detail.admission.patientName)}</span>
                <div className="pb-hdr-date">{fmtDate(detail.admission.createdAt)}</div>
              </div>

              <div className="pb-hdr-row">
                <label className="pb-hdr-lbl">Patient ID</label>
                <div className="pb-hdr-value">{detail.admission.mrNo != null ? String(detail.admission.mrNo).padStart(3, '0') : '—'}</div>
                <label className="pb-hdr-lbl">Consultant</label>
                <div className="pb-hdr-value">{detail.consultant?.name || '—'}</div>
                <label className="pb-hdr-lbl">Status</label>
                <span className={`pb-status-badge pb-status-badge--${detail.admission.status}`}>
                  {(opd ? { active: 'Open', closed: 'Closed' } : { active: 'Admit', discharge: 'Discharge', closed: 'Closed', wipeout: 'Wipeout' })[detail.admission.status] || detail.admission.status}
                </span>
                {opd && detail.panelCompanyName && (
                  <>
                    <label className="pb-hdr-lbl">Company</label>
                    <div className="pb-hdr-value">{detail.panelCompanyName}</div>
                  </>
                )}
              </div>

              {opd && (
                <div className="pb-hdr-row">
                  <label className="pb-hdr-lbl">Slips</label>
                  <div className="pb-hdr-value pb-opd-slips">
                    {detail.slips.map((sl) => `${sl.serialNo} (${sl.department}, ${fmtDate(sl.date)})`).join(' · ') || '—'}
                  </div>
                  <button className="pb-info-btn" onClick={() => setShowPatientInfo(true)}>
                    Patient Info. - Received: {fmt2(detail.patientInfo.amountReceived)}
                  </button>
                  <button className="pb-info-btn" onClick={() => setShowBalanceInfo(true)}>Balance Info.</button>
                </div>
              )}

              {!opd && (<>
              <div className="pb-hdr-row">
                <label className="pb-hdr-lbl">Ward</label>
                <div className="pb-hdr-value">{detail.roomCategory?.name || '— (no ward)'}</div>
                <label className="pb-hdr-lbl">Bed</label>
                <div className="pb-hdr-value">{detail.bed?.name || '—'}</div>
                {['active', 'discharge', 'closed'].includes(detail.admission.status) && (
                  <button className="pb-info-btn" onClick={() => setWardModal('correct')}>Correct Ward</button>
                )}
                {detail.admission.status === 'active' && (
                  <button className="pb-info-btn" onClick={() => setWardModal('shift')}>Bed Shift</button>
                )}
              </div>

              <div className="pb-hdr-row pb-hdr-row--surgery">
                <label className="pb-chk-lbl">
                  <input type="checkbox" checked={surgery} onChange={e => setSurgery(e.target.checked)} />
                  Surgery
                </label>
                {surgery && (
                  <SearchableSelect
                    options={surgeryTypes}
                    value={surgeryTypeId}
                    onChange={v => setSurgeryTypeId(v)}
                    placeholder="— Select Surgery Type —"
                    getLabel={s => `${s.code} — ${s.name}`}
                    getKey={s => s.id}
                    size="sm"
                    style={{ width: 'auto', minWidth: 220, maxWidth: '100%' }}
                  />
                )}
                <div className="pb-surgery-date-box">
                  <label className="pb-hdr-lbl">Surgery Date</label>
                  <span className="pb-surgery-date">{surgery ? fmtDateTime(detail.admission.createdAt) : ''}</span>
                </div>
              </div>

              <div className="pb-hdr-row">
                <label className="pb-hdr-lbl">Discharge Type</label>
                <select value={dischargeTypeId} onChange={e => setDischargeTypeId(e.target.value)} className="pb-sel">
                  <option value="">— Select —</option>
                  {dischargeTypes.map(d => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
                </select>
                <button className="pb-save-header-btn" onClick={handleSaveHeader} disabled={savingHeader}>
                  {savingHeader ? 'Saving…' : 'Save'}
                </button>
                <button className="pb-info-btn" onClick={() => setShowPatientInfo(true)}>
                  Patient Info. - Received: {fmt2(detail.patientInfo.amountReceived)}
                </button>
                <button className="pb-info-btn" onClick={() => setShowBalanceInfo(true)}>Balance Info.</button>
              </div>
              </>)}

              {detail.pendingSlips.length > 0 && (
                <div className="pb-pending-box">
                  <div className="pb-pending-title">Pending Slips — more slips found in this patient's name (double-click to add)</div>
                  <table className="pb-pending-tbl">
                    <thead>
                      <tr><th>Department</th><th>Date</th><th className="r">Amount</th></tr>
                    </thead>
                    <tbody>
                      {detail.pendingSlips.map(s => (
                        <tr key={s.id} onDoubleClick={() => openSlipModal(s)} title="Double-click to add">
                          <td>{s.department}</td>
                          <td>{fmtDate(s.date)}</td>
                          <td className="r">{fmt2(s.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="pb-tabs">
                {TABS.map(t => (
                  <button key={t} className={`pb-tab ${tab === t ? 'pb-tab--active' : ''}`} onClick={() => setTab(t)}>{t}</button>
                ))}
              </div>

              {tab === 'Provisional Bill' && (
                <>
                  <div className="pb-add-form">
                    <div className="pb-form-row">
                      <div className="pb-fg">
                        <label>Ward</label>
                        <SearchableSelect
                          options={roomCategories}
                          value={row.roomCategoryId}
                          onChange={v => handleWardOrHeadChange('roomCategoryId', v)}
                          placeholder="— Select Ward —"
                          getLabel={r => r.name}
                          getKey={r => r.id}
                          size="sm"
                        />
                      </div>
                      <div className="pb-fg pb-fg--right">
                        <label>Patient Type</label>
                        <select value={row.patientType} onChange={e => setRow(r => ({ ...r, patientType: e.target.value }))}>
                          {PATIENT_TYPE_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </div>
                    </div>

                    <div className="pb-form-row">
                      <div className="pb-fg pb-fg--full">
                        <label>Heads</label>
                        <SearchableSelect
                          options={provisionalHeads}
                          value={row.billHeadId}
                          onChange={val => handleWardOrHeadChange('billHeadId', val)}
                          placeholder="— Select —"
                          getLabel={h => `${h.headCode} — ${h.description}`}
                          getKey={h => h.id}
                        />
                      </div>
                    </div>

                    <div className="pb-form-row">
                      <div className="pb-fg pb-fg--sm">
                        <label>Quantity</label>
                        <input value={row.qty} onChange={e => setRow(r => ({ ...r, qty: e.target.value }))} />
                      </div>
                      <div className="pb-fg pb-fg--sm">
                        <label>Rate</label>
                        <input value={row.rate} onChange={e => setRow(r => ({ ...r, rate: e.target.value }))} />
                      </div>
                      <div className="pb-fg pb-fg--sm">
                        <label>Amount</label>
                        <input value={fmt2(qty * rate)} readOnly />
                      </div>
                    </div>

                    <div className="pb-form-row">
                      <div className="pb-fg pb-fg--full">
                        <label>Remarks</label>
                        <input value={row.remarks} onChange={e => setRow(r => ({ ...r, remarks: e.target.value }))} />
                      </div>
                      <button className="pb-add-btn" onClick={handleAddRow} disabled={addingRow}>
                        <Plus size={14} /> {editingItemId ? 'Update' : 'Add'}
                      </button>
                      {editingItemId && (
                        <button className="pb-cancel-btn" onClick={handleCancelEdit} type="button">Cancel</button>
                      )}
                    </div>
                  </div>

                  {detail.wardHistory?.length > 0 && (
                    <>
                      {/* Movement record only — room days bill from the Room
                          Charges lines added above, not from these dates. */}
                      <div className="pb-subsection-title">Ward History</div>
                      <table className="pb-table pb-table--readonly">
                        <thead>
                          <tr><th>Ward</th><th>Bed</th><th>Entered</th><th>Transferred</th></tr>
                        </thead>
                        <tbody>
                          {detail.wardHistory.map((seg, i) => (
                            <tr key={i}>
                              <td>{seg.roomCategory?.name || '—'}</td>
                              <td>{seg.bed?.name || '—'}</td>
                              <td>{fmtDateTime(seg.enteredAt)}</td>
                              <td>{seg.transferredAt ? fmtDateTime(seg.transferredAt) : <em>Current</em>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}

                  <div className="pb-subsection-title">Bill Heads</div>
                  <table className="pb-table">
                    <thead>
                      <tr><th>Ward Name</th><th>Heads</th><th className="r">Qty.</th><th className="r">Rate</th><th className="r">Amount</th><th>Remarks</th><th>PatType</th><th></th></tr>
                    </thead>
                    <tbody>
                      {detail.billItems.map(i => (
                        <tr key={i.id} className={editingItemId === i.id ? 'pb-row--editing' : ''}>
                          <td>{i.roomCategory?.name || '—'}</td>
                          <td>{i.billHead?.description || i.billHead?.headCode || '—'}</td>
                          <td className="r">{i.qty}</td>
                          <td className="r">{fmt2(i.rate)}</td>
                          <td className="r">{fmt2(i.amount)}</td>
                          <td>{i.remarks || ''}</td>
                          <td>{i.patientType || ''}</td>
                          <td className="pb-row-actions">
                            <button className="pb-edit" onClick={() => handleEditRow(i)} title="Edit">✎</button>
                            <button className="pb-del" onClick={() => handleDeleteRow(i.id)} title="Delete">✕</button>
                          </td>
                        </tr>
                      ))}
                      {!detail.billItems.length && !detail.pharmacyAmount && !detail.diagnosticAmount && (
                        <tr><td colSpan={8} className="pb-empty">No row added</td></tr>
                      )}
                      {detail.diagnosticAmount > 0 && !detail.diagnosticBillExcluded && (
                        <tr className="pb-row--auto">
                          <td>—</td>
                          <td>Diagnostic</td>
                          <td className="r">1</td>
                          <td className="r">{fmt2(detail.diagnosticAmount)}</td>
                          <td className="r">{fmt2(detail.diagnosticAmount)}</td>
                          <td></td><td></td>
                          <td className="pb-row-actions">
                            <button className="pb-del" onClick={handleExcludeDiagnostic} title="Remove from Bill">✕</button>
                          </td>
                        </tr>
                      )}
                      {detail.diagnosticAmount > 0 && detail.diagnosticBillExcluded && (
                        <tr className="pb-row--auto-excluded">
                          <td colSpan={7}>Diagnostic — excluded from bill</td>
                          <td className="pb-row-actions">
                            <button className="pb-restore-btn" onClick={handleRestoreDiagnostic} title="Add to Bill">+</button>
                          </td>
                        </tr>
                      )}
                      {detail.pharmacyAmount > 0 && !detail.pharmacyBillExcluded && (
                        <tr className="pb-row--auto">
                          <td>—</td>
                          <td>Medicine (Pharmacy)</td>
                          <td className="r">1</td>
                          <td className="r">{fmt2(detail.pharmacyAmount)}</td>
                          <td className="r">{fmt2(detail.pharmacyAmount)}</td>
                          <td></td><td></td>
                          <td className="pb-row-actions">
                            <button className="pb-del" onClick={handleExcludePharmacy} title="Remove from Bill">✕</button>
                          </td>
                        </tr>
                      )}
                      {detail.pharmacyAmount > 0 && detail.pharmacyBillExcluded && (
                        <tr className="pb-row--auto-excluded">
                          <td colSpan={7}>Medicine (Pharmacy) — excluded from bill</td>
                          <td className="pb-row-actions">
                            <button className="pb-restore-btn" onClick={handleRestorePharmacy} title="Add to Bill">+</button>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </>
              )}

              {tab === 'Diagnostic Bill' && (
                <>
                  {detail.pendingDiagnosticSlips?.length > 0 && (
                    <div className="pb-pending-box">
                      <div className="pb-pending-title">Pending Diagnostic Slips — Radiology/Ultrasound/Echo/Doppler (double-click to add)</div>
                      <table className="pb-pending-tbl">
                        <thead>
                          <tr><th>Department</th><th>Date</th><th className="r">Amount</th></tr>
                        </thead>
                        <tbody>
                          {detail.pendingDiagnosticSlips.map(s => (
                            <tr key={s.id} onDoubleClick={() => openSlipModal(s)} title="Double-click to add">
                              <td>{s.department}</td>
                              <td>{fmtDate(s.date)}</td>
                              <td className="r">{fmt2(s.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <table className="pb-table">
                    <thead>
                      <tr><th>Date</th><th>ConCode</th><th>Lab/USound/XRay</th><th>Particulars</th><th className="r">Amount</th></tr>
                    </thead>
                    <tbody>
                      {detail.diagnosticRows.map(r => (
                        <tr key={r.id}>
                          <td>{fmtDate(r.date)}</td>
                          <td>{r.conCode || '—'}</td>
                          <td>{r.department}</td>
                          <td>{r.particulars || '—'}</td>
                          <td className="r">{fmt2(r.amount)}</td>
                        </tr>
                      ))}
                      {!detail.diagnosticRows.length && (
                        <tr><td colSpan={5} className="pb-empty">No diagnostic test is linked to this admit no</td></tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr><td colSpan={4} className="pb-tf-label">Diagnostic Total</td><td className="r">{fmt2(detail.diagnosticRows.reduce((s, r) => s + Number(r.amount || 0), 0))}</td></tr>
                    </tfoot>
                  </table>
                </>
              )}

              {tab === 'Pharmacy Bill' && (
                <>
                  <div className="pb-pharmacy-auto-title">Hospital / In-House Store</div>
                  <table className="pb-table">
                    <thead>
                      <tr><th>Date</th><th>Medicine</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Amount</th></tr>
                    </thead>
                    <tbody>
                      {detail.pharmacyRows.filter(r => r.source === 'hospital').map(r => (
                        <tr key={r.id}>
                          <td>{fmtDate(r.date)}</td>
                          <td>{r.medicine}</td>
                          <td className="r">{r.qty}</td>
                          <td className="r">{fmt2(r.rate)}</td>
                          <td className="r">{fmt2(r.amount)}</td>
                        </tr>
                      ))}
                      {!detail.pharmacyRows.some(r => r.source === 'hospital') && (
                        <tr><td colSpan={5} className="pb-empty">No Sales Invoice found against this admission #</td></tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr><td colSpan={4} className="pb-tf-label">Hospital Store Total</td><td className="r">{fmt2(detail.pharmacyRows.filter(r => r.source === 'hospital').reduce((s, r) => s + Number(r.amount || 0), 0))}</td></tr>
                    </tfoot>
                  </table>

                  <div className="pb-pharmacy-manual-title">Outside Hospital Store</div>
                  <div className="pb-add-form">
                    <div className="pb-form-row">
                      <div className="pb-fg">
                        <label>Med. Date</label>
                        <input type="date" value={pharmRow.medDate} onChange={e => setPharmRow(r => ({ ...r, medDate: e.target.value }))} />
                      </div>
                      <div className="pb-fg pb-fg--right">
                        <label>Store</label>
                        <div className="pb-store-row">
                          <select value={pharmRow.storeId} onChange={e => setPharmRow(r => ({ ...r, storeId: e.target.value }))}>
                            <option value="">— Select Store —</option>
                            {activePharmacyStores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                          <button type="button" className="pb-store-add-btn" title="Add new store" onClick={() => setShowAddStore(true)}>
                            <Plus size={14} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="pb-form-row">
                      <div className="pb-fg pb-fg--full">
                        <label>Medicine</label>
                        <MedicineAutocomplete
                          value={pharmRow.medicine}
                          onTextChange={(text) => setPharmRow(r => ({ ...r, medicine: text }))}
                          onSelect={(m) => setPharmRow(r => ({
                            ...r,
                            medicine: m.name,
                            rate: r.rate ? r.rate : (m.retailPrice ? String(m.retailPrice) : r.rate),
                          }))}
                        />
                      </div>
                    </div>

                    <div className="pb-form-row">
                      <div className="pb-fg">
                        <label>Dosage</label>
                        <input value={pharmRow.dosage} onChange={e => setPharmRow(r => ({ ...r, dosage: e.target.value }))} />
                      </div>
                      <div className="pb-fg pb-fg--sm">
                        <label>Quantity</label>
                        <input value={pharmRow.qty} onChange={e => setPharmRow(r => ({ ...r, qty: e.target.value }))} />
                      </div>
                    </div>

                    <div className="pb-form-row">
                      <div className="pb-fg pb-fg--sm">
                        <label>Rate</label>
                        <input value={pharmRow.rate} onChange={e => setPharmRow(r => ({ ...r, rate: e.target.value }))} />
                      </div>
                      <div className="pb-fg pb-fg--sm">
                        <label>Amount</label>
                        <input value={fmt2(pharmQty * pharmRate)} readOnly />
                      </div>
                      <div className="pb-fg pb-fg--full">
                        <label>Remarks</label>
                        <input value={pharmRow.remarks} onChange={e => setPharmRow(r => ({ ...r, remarks: e.target.value }))} />
                      </div>
                      <button className="pb-add-btn" onClick={handleAddPharmacyItem} disabled={addingPharmRow}>
                        <Plus size={14} /> Add
                      </button>
                    </div>
                  </div>

                  <table className="pb-table">
                    <thead>
                      <tr><th>Date</th><th>Store</th><th>Medicine</th><th>Dosage</th><th className="r">Quantity</th><th className="r">Rate</th><th className="r">Amount</th><th></th></tr>
                    </thead>
                    <tbody>
                      {detail.pharmacyRows.filter(r => r.source === 'outside').map(r => (
                        <tr key={r.id}>
                          <td>{fmtDate(r.date)}</td>
                          <td>{r.storeName || '—'}</td>
                          <td>{r.medicine}{r.fromPharmacy && r.remarks && <span className="pb-gin-tag" title="Came automatically from the Pharmacy module">{r.remarks}</span>}</td>
                          <td>{r.dosage || ''}</td>
                          <td className="r">{r.qty}{r.unit ? ` ${r.unit}` : ''}</td>
                          <td className="r">{fmt2(r.rate)}</td>
                          <td className="r">{fmt2(r.amount)}</td>
                          {/* A live line (Al Shifa Pharmacy GIN / MRN on a panel slip) has no
                              itemId — nothing to delete; it goes with its GIN / MRN. */}
                          <td>{r.itemId ? <button className="pb-del" onClick={() => handleDeletePharmacyItem(r.itemId)}>✕</button> : null}</td>
                        </tr>
                      ))}
                      {!detail.pharmacyRows.some(r => r.source === 'outside') && (
                        <tr><td colSpan={8} className="pb-empty">No outside-store medicine added</td></tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr><td colSpan={6} className="pb-tf-label">Outside Store Total</td><td className="r">{fmt2(detail.pharmacyRows.filter(r => r.source === 'outside').reduce((s, r) => s + Number(r.amount || 0), 0))}</td><td></td></tr>
                    </tfoot>
                  </table>
                </>
              )}
            </div>

            {/* ── Quick-Add Outside Store Modal ── */}
            {showAddStore && (
              <div className="pb-slip-modal-backdrop" onClick={() => !addingStore && setShowAddStore(false)}>
                <div className="pb-slip-modal" onClick={e => e.stopPropagation()}>
                  <div className="pb-slip-modal__header">
                    <span className="pb-slip-modal__dept">Add Outside Store</span>
                    <button className="pb-slip-modal__close" onClick={() => setShowAddStore(false)} disabled={addingStore}>✕</button>
                  </div>
                  <div className="pb-slip-modal__body">
                    <div className="pb-slip-modal__row">
                      <span className="pb-slip-modal__lbl">Name</span>
                      <input
                        className="pb-slip-modal__amt-input"
                        style={{ textAlign: 'left' }}
                        value={newStoreName}
                        onChange={e => setNewStoreName(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleAddStore()}
                        placeholder="e.g. Saboor Medical Store"
                        autoFocus
                      />
                    </div>
                  </div>
                  <div className="pb-slip-modal__footer">
                    <button className="pb-slip-modal__cancel" onClick={() => setShowAddStore(false)} disabled={addingStore}>Cancel</button>
                    <button className="pb-slip-modal__add" onClick={handleAddStore} disabled={addingStore}>
                      {addingStore ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── Pending Slip Modal ── */}
            {slipModal && (
              <div className="pb-slip-modal-backdrop" onClick={() => !addingSlip && setSlipModal(null)}>
                <div className="pb-slip-modal" onClick={e => e.stopPropagation()}>
                  <div className="pb-slip-modal__header">
                    <span className="pb-slip-modal__dept">{slipModal.department}</span>
                    <button className="pb-slip-modal__close" onClick={() => setSlipModal(null)} disabled={addingSlip}>✕</button>
                  </div>
                  <div className="pb-slip-modal__body">
                    <div className="pb-slip-modal__row">
                      <span className="pb-slip-modal__lbl">Patient</span>
                      <span className="pb-slip-modal__val">{slipModal.patientName || detail?.admission?.patientName || '—'}</span>
                    </div>
                    <div className="pb-slip-modal__row">
                      <span className="pb-slip-modal__lbl">Date</span>
                      <span className="pb-slip-modal__val">{fmtDate(slipModal.date)}</span>
                    </div>
                    <div className="pb-slip-modal__row pb-slip-modal__row--amt">
                      <label className="pb-slip-modal__lbl" htmlFor="slip-amt">Amount (PKR)</label>
                      <input
                        id="slip-amt"
                        className="pb-slip-modal__amt-input"
                        type="number"
                        min="0"
                        step="1"
                        value={slipAmount}
                        onChange={e => setSlipAmount(e.target.value)}
                        onFocus={e => e.target.select()}
                        autoFocus
                        disabled={addingSlip}
                      />
                    </div>
                  </div>
                  <div className="pb-slip-modal__footer">
                    <button className="pb-slip-modal__cancel" onClick={() => setSlipModal(null)} disabled={addingSlip}>Cancel</button>
                    <button className="pb-slip-modal__add" onClick={handleAddFromModal} disabled={addingSlip}>
                      {addingSlip ? 'Adding…' : 'Add to Bill'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Panel patients: company pays later, so Balance being non-zero
                never blocks the certificate — everyone else still needs
                Balance cleared to 0 first. Only offered while still admitted
                — an already-discharged/closed file has nothing to discharge. */}
            {/* Cash file (owner, 2026-11-17): "Goes to Cash Pending" — the
                patient pays the balance later. Lets the Discharge Certificate
                be made with a balance; Discharge and Refund opens ticked and
                the file then goes to Cash Pending Transaction. */}
            {!opd && !panel && detail.admission.patientCategory !== 'panel'
              && ['active', 'discharge'].includes(detail.admission.status)
              && (canCashPending || detail.admission.cashPendingMarked) && (
              <div className="pb-cash-pending">
                <label title="Balance to be received later on Clinic → Transactions → Cash Pending Transaction">
                  <input type="checkbox" checked={!!detail.admission.cashPendingMarked} disabled={!canCashPending || markingPending} onChange={(e) => toggleCashPending(e.target.checked)} />
                  Goes to Cash Pending
                </label>
                {detail.admission.cashPendingMarked && (
                  <span className="pb-cash-pending__note">
                    {detail.balanceInfo.balance > 0 ? <>Rs. <b>{fmt2(detail.balanceInfo.balance)}</b> to be received later</> : 'No balance now'}
                    {detail.admission.cashPendingMarkedBy ? ` · marked by ${detail.admission.cashPendingMarkedBy}` : ''}
                  </span>
                )}
              </div>
            )}

            {opd ? (
              detail.admission.status === 'active' && (
                <div className="dc-trigger-row">
                  <button className="dc-trigger-btn" onClick={handleCloseOpdBill}>Close OPD Bill</button>
                </div>
              )
            ) : (
              <DischargeCertificateButton
                admissionId={detail.admission.id}
                visible={detail.admission.status === 'active' && (detail.balanceInfo.balance === 0 || detail.admission.patientCategory === 'panel' || !!detail.admission.cashPendingMarked)}
                onDischarged={() => loadDetail(admissionId)}
              />
            )}

            <div className="pb-footer">
              <div className="pb-footer-amt">Bill Amount <span>{fmt2(detail.balanceInfo.billAmount)}</span></div>
              <div className="pb-footer-amt pb-footer-amt--discount">Discount <span>-{fmt2(detail.balanceInfo.discount)}</span></div>
              <div className="pb-footer-amt pb-footer-amt--refund">Refund <span>{fmt2(detail.balanceInfo.refund)}</span></div>
              <div className="pb-footer-amt pb-footer-amt--balance">Balance <span>{fmt2(detail.balanceInfo.balance)}</span></div>
              <button className="pb-close-btn" onClick={resetToLookup}>{opd ? 'Select Another Slip' : 'Select Another Admission'}</button>
            </div>
          </div>
        )}
      </div>

    </>
  );
}
