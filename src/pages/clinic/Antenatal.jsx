import { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X, User, Building2 } from 'lucide-react';
import toast from 'react-hot-toast';
import JsBarcode from 'jsbarcode';
import { useClinicStore } from '../../store/useClinicStore';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { useAuthStore } from '../../store/useAuthStore';
import useModalKeys from '../../hooks/useModalKeys';
import { buildAntenatalReceiptHtml, buildAntenatalCardHtml } from './antenatalReceiptUtils';
import { buildSequentialPrintHtml } from './clinicalRecordPrintUtils';
import './Antenatal.scss';
import { openPrintWindow } from '../../utils/printRelay';
import AutoNumberField from '../../components/clinic/AutoNumberField';
import AntenatalNoField from '../../components/clinic/AntenatalNoField';
import { useShallow } from 'zustand/react/shallow';
import { fullPatientName } from '../../utils/patientName';

function fullName(emp) {
  return [emp.firstName, emp.middleName, emp.lastName].filter(Boolean).join(' ');
}
function formatDob(val) {
  if (!val) return '';
  try { return new Date(val).toISOString().slice(0, 10); } catch { return ''; }
}
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}
// Naegele's rule: EDD = LMP + 9 months + 7 days.
function calcEdd(lmpDateStr) {
  if (!lmpDateStr) return '';
  const d = new Date(lmpDateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return '';
  d.setMonth(d.getMonth() + 9);
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
}

// ── Employee Modal ─────────────────────────────────────────────────────────────
function EmployeeModal({ onSelect, onClose, searchEmployees }) {
  const [step, setStep] = useState(1);
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [dependentIdx, setDependentIdx] = useState('');
  const timer = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { if (step === 1) inputRef.current?.focus(); }, [step]);

  useModalKeys({ active: true, onEsc: onClose });

  const handleSearch = useCallback((val) => {
    setQ(val);
    clearTimeout(timer.current);
    if (!val.trim()) { setResults([]); return; }
    timer.current = setTimeout(async () => {
      setLoading(true);
      try { setResults((await searchEmployees(val)) || []); }
      catch (err) { setResults([]); toast.error(err?.message || 'Failed to search employees'); }
      finally { setLoading(false); }
    }, 300);
  }, [searchEmployees]);

  function handleEmpClick(emp) {
    if (emp.dependents?.length > 0) {
      setSelectedEmp(emp); setDependentIdx(''); setStep(2);
    } else {
      onSelect({ emp, dependent: null });
    }
  }

  function handleConfirm() {
    const dep = dependentIdx !== '' ? selectedEmp.dependents[Number(dependentIdx)] : null;
    onSelect({ emp: selectedEmp, dependent: dep });
  }

  if (step === 2 && selectedEmp) {
    return (
      <div className="ant-modal-overlay" onMouseDown={onClose}>
        <div className="ant-modal ant-modal--panel" role="dialog" aria-modal="true" onMouseDown={e => e.stopPropagation()}>
          <div className="ant-modal-header">
            <div className="ant-modal-title"><User size={16}/> Select Patient</div>
            <button className="ant-modal-close" onClick={onClose} aria-label="Close" title="Close"><X size={16}/></button>
          </div>
          <div className="ant-panel-body">
            <div className="ant-panel-field">
              <label>Employee</label>
              <div className="ant-panel-static">{fullName(selectedEmp)} ({selectedEmp.empCode || '–'})</div>
            </div>
            <div className="ant-panel-field">
              <label>Patient</label>
              <select value={dependentIdx} onChange={e => setDependentIdx(e.target.value)}>
                <option value="">— Employee (Self) —</option>
                {selectedEmp.dependents.map((d, i) => (
                  <option key={i} value={i}>{d.code} — {d.name} ({d.relation})</option>
                ))}
              </select>
            </div>
            <div className="ant-panel-actions">
              <button className="ant-btn-cancel" onClick={() => setStep(1)}>Back</button>
              <button className="ant-btn-confirm" onClick={handleConfirm}>Confirm</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ant-modal-overlay" onMouseDown={onClose}>
      <div className="ant-modal" role="dialog" aria-modal="true" onMouseDown={e => e.stopPropagation()}>
        <div className="ant-modal-header">
          <div className="ant-modal-title"><User size={16}/> Select Employee</div>
          <button className="ant-modal-close" onClick={onClose} aria-label="Close" title="Close"><X size={16}/></button>
        </div>
        <div className="ant-modal-search">
          <Search size={14} className="ant-modal-search-icon"/>
          <input ref={inputRef} placeholder="Search by name or code..." value={q} onChange={e => handleSearch(e.target.value)}/>
          {loading && <span className="ant-spinner"/>}
        </div>
        <div className="ant-modal-body">
          {results.length === 0 && !loading && (
            <div className="ant-modal-empty">{q.trim() ? 'No employees found' : 'Type to search employees'}</div>
          )}
          {results.length > 0 && (
            <table className="ant-modal-table">
              <thead><tr><th>Code</th><th>Name</th><th>Phone</th></tr></thead>
              <tbody>
                {results.map(emp => (
                  <tr key={emp.id} onClick={() => handleEmpClick(emp)}>
                    <td>{emp.empCode || '–'}</td>
                    <td>
                      {fullName(emp)}
                      {emp.dependents?.length > 0 && (
                        <span className="ant-dep-badge">+{emp.dependents.length} dep</span>
                      )}
                    </td>
                    <td>{emp.phone || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Panel Modal ────────────────────────────────────────────────────────────────
function PanelModal({ onSelect, onClose }) {
  const { panelCompanies, panelEmployees, fetchPanelCompanies, fetchPanelEmployees } = useClinicStore(useShallow((s) => ({ panelCompanies: s.panelCompanies, panelEmployees: s.panelEmployees, fetchPanelCompanies: s.fetchPanelCompanies, fetchPanelEmployees: s.fetchPanelEmployees })));
  const [companyId, setCompanyId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [dependentIdx, setDependentIdx] = useState('');
  const [loading, setLoading] = useState(true);

  useModalKeys({ active: true, onEsc: onClose });

  useEffect(() => {
    Promise.all([fetchPanelCompanies(), fetchPanelEmployees()]).finally(() => setLoading(false));
  }, [fetchPanelCompanies, fetchPanelEmployees]);

  const companyEmps = panelEmployees.filter(e => e.companyId === Number(companyId) && e.status === 'active');
  const selEmp = panelEmployees.find(e => e.id === Number(employeeId));
  const deps = selEmp?.dependents || [];

  function handleConfirm() {
    if (!companyId) return toast.error('Select a company');
    if (!employeeId) return toast.error('Select an employee');
    const dep = dependentIdx !== '' ? deps[Number(dependentIdx)] : null;
    const company = panelCompanies.find(c => c.id === Number(companyId));
    onSelect({
      panelCompanyId: Number(companyId),
      panelEmployeeId: Number(employeeId),
      panelDependentId: dep?.id || null,
      patientName: dep ? fullPatientName(dep.title, dep.name) : fullPatientName(selEmp.title, selEmp.name),
      panelLabel: `${company?.code} / ${selEmp.empCode}${dep ? ` / ${dep.code}` : ''}`,
      panelCompanyName: company?.name || '',
      panelEmployeeName: fullPatientName(selEmp.title, selEmp.name),
      dob: dep ? formatDob(dep.dob) : formatDob(selEmp.dob),
    });
  }

  return (
    <div className="ant-modal-overlay" onMouseDown={onClose}>
      <div className="ant-modal ant-modal--panel" role="dialog" aria-modal="true" onMouseDown={e => e.stopPropagation()}>
        <div className="ant-modal-header">
          <div className="ant-modal-title"><Building2 size={16}/> Select Panel</div>
          <button className="ant-modal-close" onClick={onClose} aria-label="Close" title="Close"><X size={16}/></button>
        </div>
        {loading ? <div className="ant-modal-empty" style={{ padding: '2rem' }}>Loading...</div> : (
          <div className="ant-panel-body">
            <div className="ant-panel-field">
              <label>Company</label>
              <SearchableSelect
                options={panelCompanies.filter(c => c.status === 'active')}
                value={companyId}
                onChange={v => { setCompanyId(v); setEmployeeId(''); setDependentIdx(''); }}
                getKey={c => c.id}
                getLabel={c => `${c.code} — ${c.name}`}
                placeholder="Select Company"
              />
            </div>
            <div className="ant-panel-field">
              <label>Employee</label>
              <SearchableSelect
                options={companyEmps}
                value={employeeId}
                onChange={v => { setEmployeeId(v); setDependentIdx(''); }}
                getKey={e => e.id}
                getLabel={e => `${e.empCode} — ${fullPatientName(e.title, e.name)}`}
                placeholder="Select Employee"
                disabled={!companyId}
              />
            </div>
            {selEmp && deps.length > 0 && (
              <div className="ant-panel-field">
                <label>Dependent (optional)</label>
                <select value={dependentIdx} onChange={e => setDependentIdx(e.target.value)}>
                  <option value="">— Employee (self) —</option>
                  {deps.map((d, i) => <option key={i} value={i}>{d.code} — {fullPatientName(d.title, d.name)} ({d.relation})</option>)}
                </select>
              </div>
            )}
            <div className="ant-panel-actions">
              <button className="ant-btn-cancel" onClick={onClose}>Cancel</button>
              <button className="ant-btn-confirm" onClick={handleConfirm}>Confirm</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────────
const EMPTY = {
  serialNo: '',
  mrNo: '',
  antenatalNo: '',
  registrationDate: todayStr(),
  patientCategory: 'private',
  paymentMethod: 'private',
  patientName: '',
  age: '',
  husbandName: '',
  phoneNo: '',
  address: '',
  lmpDate: '',
  edd: '',
  underTreatmentId: '',
  para: '',
  gravidia: '',
  amount: '',
  employeeId: null,
  panelCompanyId: null, panelEmployeeId: null, panelDependentId: null,
  panelLabel: '', panelCompanyName: '', panelEmployeeName: '',
};

export default function Antenatal() {
  const { doctors, fetchDoctors, searchEmployees, createAntenatal, fetchOpdPatientByMrNo, fetchNextSerialNo, fetchAntenatalByNo } = useClinicStore(useShallow((s) => ({ doctors: s.doctors, fetchDoctors: s.fetchDoctors, searchEmployees: s.searchEmployees, createAntenatal: s.createAntenatal, fetchOpdPatientByMrNo: s.fetchOpdPatientByMrNo, fetchNextSerialNo: s.fetchNextSerialNo, fetchAntenatalByNo: s.fetchAntenatalByNo }))); // eslint-disable-line no-unused-vars -- fetchNextSerialNo kept for when Serial No auto-fill is re-enabled
  const { user } = useAuthStore();
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState(EMPTY);
  const [numKey, setNumKey] = useState(0); // bumps after a save — the auto Slip # field shows the next number
  const [saving, setSaving] = useState(false);
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [showPanelModal, setShowPanelModal] = useState(false);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    if (doctors.length === 0) fetchDoctors().catch((err) => toast.error(err?.message || 'Failed to load doctors'));
    // Serial No auto-fill temporarily disabled (2026-09) — staff are typing
    // it in manually to match the legacy system's numbering while the two
    // systems' sequences are out of sync. Logic kept, not deleted — re-enable
    // this line once legacy and new system are back on the same numbering.
    // fetchNextSerialNo().then(s => set('serialNo', s)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Under Treatment" shows doctors linked to the Antenatal department via
  // the Sub Dept tab (older setup) OR who have the newer, quicker per-doctor
  // "Antenatal Rate" set from Doctor Parameters' doctor-list button (no Sub
  // Dept assignment needed for that one).
  const antenatalDoctors = doctors.filter(d =>
    d.status === 'active' &&
    (d.subDepts?.some(s => s.subDept?.department?.name?.trim().toLowerCase() === 'antenatal') || d.antenatalRate > 0)
  );

  function handleUnderTreatmentChange(doctorId) {
    const doc = antenatalDoctors.find(d => String(d.id) === String(doctorId));
    const sd = doc?.subDepts?.find(s => s.subDept?.department?.name?.trim().toLowerCase() === 'antenatal');
    // The doctor-list "Antenatal Rate" quick-set takes priority when present;
    // otherwise fall back to the Sub Dept tab's Antenatal rate (older setup).
    const rate = doc?.antenatalRate > 0 ? doc.antenatalRate : (sd ? sd.normalCharges : null);
    setForm(f => ({
      ...f,
      underTreatmentId: doctorId,
      // Selecting a doctor loads their Antenatal rate as the default Amount
      // — staff can still adjust it manually afterward if needed.
      amount: rate != null ? String(rate || 0) : f.amount,
    }));
  }

  // EDD auto-calculates from LMP Date (Naegele's rule) every time LMP
  // changes — still a normal editable date field afterward, so the doctor
  // can correct it manually (e.g. ultrasound-dated pregnancies).
  function handleLmpChange(val) {
    setForm(f => ({ ...f, lmpDate: val, edd: calcEdd(val) }));
  }

  // Reprint (Report > Reprint > Antenatal): ?antenatalNo=...&autoprint=1 —
  // same query-param pattern as Provisional Bill / Discharge Certificate
  // reprint. Both slips go into ONE print-relay window (receipt first, then
  // the card from that window's own "Print Form" bar — see
  // buildSequentialPrintHtml). Hidden iframes were used before, but an
  // iframe's print dialog is modal to the app window and froze it. This runs
  // from a mount effect (no user gesture), so a strict popup blocker may
  // block the window — openPrintWindow then shows its own error toast.
  useEffect(() => {
    const antenatalNo = searchParams.get('antenatalNo');
    const autoprint = searchParams.get('autoprint');
    if (!antenatalNo) return;
    (async () => {
      try {
        const record = await fetchAntenatalByNo(antenatalNo);
        if (!record) { toast.error('No record found for this Antenatal #'); return; }
        // fetchDoctors() fills the store but returns nothing — read the list
        // back from the store (a fresh tab opened with ?autoprint used to crash here).
        if (!doctors.length) await fetchDoctors();
        const doctorList = doctors.length ? doctors : (useClinicStore.getState().doctors || []);
        const doctor = doctorList.find(d => String(d.id) === String(record.underTreatmentId));
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, record.serialNo || '', { format: 'CODE128', width: 2, height: 48, displayValue: true, fontSize: 11, margin: 4 });
        const barcodeDataUrl = canvas.toDataURL('image/png');
        const printedBy = user?.name || user?.username || user?.email || '';
        if (autoprint) {
          const w = openPrintWindow('width=420,height=680,left=60,top=60');
          w.document.write(buildSequentialPrintHtml(
            buildAntenatalReceiptHtml({ antenatal: record, doctor, isDuplicate: true, barcodeDataUrl, printedBy }),
            buildAntenatalCardHtml({ antenatal: record, doctor, barcodeDataUrl }),
          ));
          w.document.close();
        }
      } catch (e) {
        toast.error(e.message || 'Antenatal reprint lookup failed');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const isComplementary = form.patientCategory === 'complementary';
  const paymentMethodDisabled = form.patientCategory === 'panel' || isComplementary;

  async function handleMrLookup() {
    const mrNo = form.mrNo?.trim();
    if (!mrNo) return;
    try {
      const rec = await fetchOpdPatientByMrNo(mrNo);
      setForm(f => ({
        ...f,
        patientName: rec.patientName || f.patientName,
        age: rec.age != null ? String(rec.age) : f.age,
        phoneNo: rec.phoneNo || f.phoneNo,
      }));
    } catch {
      toast.error('No patient found with this MR number');
    }
  }

  function handleCategoryChange(v) {
    if (v === 'staff') {
      setForm(f => ({ ...f, patientCategory: v, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '', panelCompanyName: '', panelEmployeeName: '' }));
      setShowEmpModal(true);
    } else if (v === 'panel') {
      setForm(f => ({ ...f, patientCategory: v, employeeId: null }));
      setShowPanelModal(true);
    } else {
      setForm(f => ({ ...f, patientCategory: v, employeeId: null, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '', panelCompanyName: '', panelEmployeeName: '', patientName: v === 'private' ? '' : f.patientName }));
    }
  }

  function handleEmpSelect({ emp, dependent }) {
    const patientName = dependent ? dependent.name : fullName(emp);
    setForm(f => ({ ...f, employeeId: emp.id, patientName, phoneNo: emp.phone || f.phoneNo }));
    setShowEmpModal(false);
  }

  function handlePanelSelect({ panelCompanyId, panelEmployeeId, panelDependentId, patientName, panelLabel, panelCompanyName, panelEmployeeName }) {
    setForm(f => ({ ...f, panelCompanyId, panelEmployeeId, panelDependentId, patientName, panelLabel, panelCompanyName, panelEmployeeName }));
    setShowPanelModal(false);
  }

  // Returns the first validation error message, or null if the form is
  // valid. Checked in the order fields appear on the page.
  function validate() {
    // Antenatal # is given on save (blank = automatic; only the Super Admin types one).
    if (!form.registrationDate) return 'Date is required';
    if (!form.patientName.trim()) return 'Patient Name is required';
    if (!form.husbandName.trim()) return 'Husband Name is required';
    if (!form.address.trim()) return 'Address is required';
    if (!form.underTreatmentId) return 'Under Treatment (Doctor) is required';
    if (form.para === '' || !/^\d+$/.test(String(form.para)) || Number(form.para) > 20) return 'Para must be a valid number (0–20)';
    if (form.gravidia === '' || !/^\d+$/.test(String(form.gravidia)) || Number(form.gravidia) > 20) return 'Gravida must be a valid number (0–20)';
    if (!form.age || !/^\d+$/.test(String(form.age)) || Number(form.age) < 10 || Number(form.age) > 60) return 'Age must be a valid number between 10 and 60';
    if (!form.phoneNo.trim()) return 'Phone # is required';
    if (!/^[0-9+\-\s]{7,15}$/.test(form.phoneNo.trim())) return 'Phone # format is invalid';
    if (!form.lmpDate) return 'LMP Date is required';
    if (form.lmpDate > todayStr()) return 'LMP Date cannot be in the future';
    if (!form.edd) return 'EDD is required';
    if (form.edd <= form.lmpDate) return 'EDD must be after LMP Date';
    if (!isComplementary && (form.amount === '' || Number(form.amount) < 0)) return 'Amount is required';
    return null;
  }

  async function handleSave() {
    const error = validate();
    if (error) { toast.error(error); return; }
    // Popup must open synchronously on the click, before any await — Chrome
    // blocks a popup opened later as spam (same reason ConsultantOPD does this).
    const w = openPrintWindow('width=420,height=680,left=60,top=60');
    setSaving(true);
    try {
      const paymentType = form.patientCategory === 'panel' ? 'panel'
        : form.patientCategory === 'complementary' ? 'complementary'
        : form.patientCategory === 'staff' ? 'staff'
        : 'private';
      const doctor = antenatalDoctors.find(d => String(d.id) === String(form.underTreatmentId));
      // Slip # is given by the server on save (auto numbering) — print that one.
      const saved = await createAntenatal({ ...form, paymentType, mrNo: form.mrNo || '' });
      const serialNo = saved?.serialNo || form.serialNo;
      toast.success('Antenatal registration saved');
      setNumKey((k) => k + 1);

      const canvas = document.createElement('canvas');
      JsBarcode(canvas, serialNo, { format: 'CODE128', width: 2, height: 48, displayValue: true, fontSize: 11, margin: 4 });
      const barcodeDataUrl = canvas.toDataURL('image/png');
      const printedBy = user?.name || user?.username || user?.email || '';
      // The Antenatal # the server gave on save (blank on the form = automatic).
      const antenatalForPrint = { ...form, serialNo, antenatalNo: saved?.antenatalNo || form.antenatalNo, paymentType };

      const html = buildAntenatalReceiptHtml({ antenatal: antenatalForPrint, doctor, isDuplicate: false, barcodeDataUrl, printedBy });
      // Slip 2 (Antenatal Card, no Amount) goes in the SAME window, printed
      // after the receipt (buildSequentialPrintHtml) — it used to print from
      // a hidden iframe, whose print dialog is modal to the app and froze it.
      w.document.write(buildSequentialPrintHtml(html, buildAntenatalCardHtml({ antenatal: antenatalForPrint, doctor, barcodeDataUrl })));
      w.document.close();

      setForm({ ...EMPTY, registrationDate: todayStr() });
      // Serial No auto-fill temporarily disabled — see note above.
      // fetchNextSerialNo().then(s => set('serialNo', s)).catch(() => {});
    } catch (err) {
      w.close();
      toast.error(err.message || 'Failed to save');
    } finally { setSaving(false); }
  }

  return (
    <>
      {showEmpModal && (
        <EmployeeModal searchEmployees={searchEmployees} onSelect={handleEmpSelect} onClose={() => setShowEmpModal(false)} />
      )}
      {showPanelModal && (
        <PanelModal onSelect={handlePanelSelect} onClose={() => setShowPanelModal(false)} />
      )}

      <div className="ant">
        {/* Header */}
        <div className="ant-header">
          <div className="ant-header-left">
            <span className="ant-lbl">MR #</span>
            <input
              className="ant-inp ant-inp--no"
              value={form.mrNo}
              onChange={e => set('mrNo', e.target.value)}
              onBlur={handleMrLookup}
              onKeyDown={e => e.key === 'Enter' && handleMrLookup()}
              placeholder="Enter MR number"
            />
            <span className="ant-lbl" style={{ marginLeft: '1rem' }}>Antenatal #</span>
            <AntenatalNoField className="ant-inp ant-inp--no" value={form.antenatalNo} onChange={v => set('antenatalNo', v)} date={form.registrationDate} refreshKey={numKey} />
            <span className="ant-lbl" style={{ marginLeft: '1rem' }}>Date</span>
            <input className="ant-inp ant-inp--date" type="date" value={form.registrationDate} onChange={e => set('registrationDate', e.target.value)} />
            <span className="ant-lbl" style={{ marginLeft: '1rem' }}>Slip #</span>
            <AutoNumberField kind="slip" className="ant-inp ant-inp--no" value={form.serialNo} onChange={v => set('serialNo', v)} refreshKey={numKey} />
          </div>
          <div className="ant-title">Antenatal Registration</div>
        </div>

        {/* Payment type row */}
        <div className="ant-pay-row">
          {[['staff','Staff'],['panel','Panel'],['complementary','Complementary'],['private','Private']].map(([v,l]) => (
            <label key={v} className="ant-radio-lbl">
              <input type="radio" name="patientCategory" value={v} checked={form.patientCategory === v} onChange={() => handleCategoryChange(v)} />
              {l}
            </label>
          ))}

          {form.patientCategory === 'staff' && (
            <button className="ant-change-btn" onClick={() => setShowEmpModal(true)}>
              <Search size={13} /> Change
            </button>
          )}
          {form.patientCategory === 'panel' && (
            <button className="ant-change-btn" onClick={() => setShowPanelModal(true)}>
              <Search size={13} /> Change
            </button>
          )}
          {form.patientCategory === 'panel' && form.panelLabel && (
            <span className="ant-panel-badge">{form.panelLabel}</span>
          )}
        </div>

        {/* Main form grid */}
        <div className="ant-form">
          {/* Left column */}
          <div className="ant-col">
            <div className="ant-field">
              <label>Patient Name</label>
              <input
                className="ant-inp"
                value={form.patientName}
                onChange={e => set('patientName', e.target.value)}
                readOnly={form.patientCategory === 'staff' || form.patientCategory === 'panel'}
                placeholder={form.patientCategory === 'staff' ? 'Select employee…' : form.patientCategory === 'panel' ? 'Select panel…' : ''}
              />
            </div>
            <div className="ant-field">
              <label>Husband Name</label>
              <input className="ant-inp" value={form.husbandName} onChange={e => set('husbandName', e.target.value)} />
            </div>
            <div className="ant-field ant-field--address">
              <label>Address</label>
              <textarea className="ant-textarea" value={form.address} onChange={e => set('address', e.target.value)} rows={3} />
            </div>
            <div className="ant-field">
              <label>Under Treatment</label>
              <SearchableSelect
                options={antenatalDoctors}
                value={form.underTreatmentId}
                onChange={v => handleUnderTreatmentChange(v)}
                placeholder="— Select Doctor —"
                getLabel={d => `${d.code} — ${d.name}`}
                getKey={d => d.id}
                emptyText={antenatalDoctors.length === 0 && doctors.length > 0 ? 'No Antenatal doctors found' : 'No results found'}
                size="sm"
                wrapperClassName="flex-1 min-w-0"
              />
            </div>
            <div className="ant-inline-row">
              <div className="ant-field ant-field--sm">
                <label>Para</label>
                <input className="ant-inp ant-inp--sm" type="number" min={0} value={form.para} onChange={e => set('para', e.target.value)} />
              </div>
              <div className="ant-field ant-field--sm">
                <label>Gravidia</label>
                <input className="ant-inp ant-inp--sm" type="number" min={0} value={form.gravidia} onChange={e => set('gravidia', e.target.value)} />
              </div>
            </div>
          </div>

          {/* Right column */}
          <div className="ant-col">
            <div className="ant-field">
              <label>Age</label>
              <input className="ant-inp ant-inp--sm" type="number" min={0} value={form.age} onChange={e => set('age', e.target.value)} />
            </div>
            <div className="ant-field">
              <label>Phone #</label>
              <input className="ant-inp" value={form.phoneNo} onChange={e => set('phoneNo', e.target.value)} />
            </div>
            <div className="ant-field">
              <label>LMP Date</label>
              <input className="ant-inp ant-inp--date" type="date" value={form.lmpDate} max={todayStr()} onChange={e => handleLmpChange(e.target.value)} />
            </div>
            <div className="ant-field">
              <label>EDD</label>
              <input className="ant-inp ant-inp--date" type="date" value={form.edd} onChange={e => set('edd', e.target.value)} />
            </div>
            <div className="ant-field">
              <label>Amount</label>
              <input className="ant-inp ant-inp--sm" type="number" min={0} value={form.amount} onChange={e => set('amount', e.target.value)} disabled={isComplementary} />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="ant-footer">
          <button className="ant-save-btn" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Add'}
          </button>
        </div>
      </div>
    </>
  );
}
