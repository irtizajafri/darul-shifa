import { useState, useEffect, useRef, useCallback } from 'react';
import { adminExpenseApplies } from './adminExpense';
import { Printer, Search, X, User, Building2 } from 'lucide-react';
import toast from 'react-hot-toast';
import JsBarcode from 'jsbarcode';
import { useClinicStore } from '../../store/useClinicStore';
import SearchableSelect from '../../components/ui/SearchableSelect';
import OpdPanelModal from '../../components/clinic/OpdPanelModal';
import { buildReceiptHtml } from './receiptUtils';
import { buildThermalReceiptHtml } from './thermalReceiptUtils';
import { buildCrfPrintDocument, buildEcgPrintDocument, buildSequentialPrintHtml } from './clinicalRecordPrintUtils';
import { validatePhoneNo, validateAge, genderForPatientType } from './opdValidation';
import { withSlipRate, repriceLine } from './slipCharges';
import { useAuthStore } from '../../store/useAuthStore';
import { handleSlipKeys } from '../../utils/keyboardNav';
import { useOpdKeyboard, useFocusAfterClose, useListKeys } from './useOpdKeyboard';
import './GeneralOPD.scss';
import { openPrintWindow, refreshPrintConfig } from '../../utils/printRelay';
import PrintStatus from '../../components/clinic/PrintStatus';
import { useShallow } from 'zustand/react/shallow';
import BackDateField from '../../components/clinic/BackDateField';
import AutoNumberField from '../../components/clinic/AutoNumberField';
import { moveTitleOutOfName } from '../../utils/patientName';
import { admitPanelFields, leavePanelFile, PANEL_FILE_NOTE } from './admitPanelFile';

// Only these two departments (of the many GeneralOPD.jsx serves) also print the
// A4 Clinical Record Form after the slip — same form Consultant OPD uses.
const CRF_DEPTS = ['General OPD', 'Dental OPD'];

// Miscellaneous-only: collects Quantity and/or Price for an item flagged
// quantityEditable/priceEditable (set in Doctor Parameters > Sub Dept Info).
function MiscQtyPriceModal({ item, onConfirm, onClose }) {
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState(item.priceEditable ? '' : String(item.normalCharges || 0));

  function handleConfirm() {
    if (item.priceEditable && !(Number(price) > 0)) { toast.error('Enter a rate'); return; }
    if (item.quantityEditable && !(Number(quantity) > 0)) { toast.error('Enter the quantity'); return; }
    onConfirm({ quantity, price });
  }

  return (
    <div className="gopd-overlay">
      <div className="gopd-mr-confirm">
        <div className="gopd-mr-confirm-title">{item.subDept?.name}</div>
        <div className="gopd-mr-confirm-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {item.quantityEditable && (
            <div>
              <span className="gopd-total-lbl">Quantity</span>
              <input type="number" className="gopd-total-inp" min="1" autoFocus
                style={{ width: '100%' }}
                value={quantity} onChange={e => setQuantity(e.target.value)} />
            </div>
          )}
          {item.priceEditable ? (
            <div>
              <span className="gopd-total-lbl">Rate</span>
              <input type="number" className="gopd-total-inp" min="0" placeholder="0"
                style={{ width: '100%' }}
                autoFocus={!item.quantityEditable}
                value={price} onChange={e => setPrice(e.target.value)} />
            </div>
          ) : (
            <div>
              <span className="gopd-total-lbl">Rate</span>
              <div>{item.normalCharges || 0}</div>
            </div>
          )}
        </div>
        <div className="gopd-mr-confirm-actions">
          <button className="gopd-mr-confirm-btn gopd-mr-confirm-btn--cancel" onClick={onClose}>Cancel</button>
          <button className="gopd-mr-confirm-btn gopd-mr-confirm-btn--use" onClick={handleConfirm}>Add</button>
        </div>
      </div>
    </div>
  );
}

// Normalize a sub-department name for matching (case/space/punctuation-insensitive) —
// the "E C G" item under Miscellaneous is stored with spaces between letters.
const normDeptName = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const PATIENT_TYPES = ['MAST', 'MR', 'MRS', 'MISS', 'MS', 'BABY', 'BABY OF', 'INFANT'];
// Admission form uses a different title vocabulary (Mr/Mrs/Ms/Master/Baby) —
// map it onto the OPD slip's patientType options when auto-filling from an
// admitted patient's record.
const ADMISSION_TITLE_MAP = { Mr: 'MR', Mrs: 'MRS', Ms: 'MS', Master: 'MAST', Baby: 'BABY' };
const DAY_MAP = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function todayDay() { return DAY_MAP[new Date().getDay()]; }
function currentTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
}
function fullName(emp) {
  return [emp.firstName, emp.middleName, emp.lastName].filter(Boolean).join(' ');
}
function formatDob(val) {
  if (!val) return '';
  try { return new Date(val).toISOString().slice(0, 10); } catch { return ''; }
}
function dobToAge(dobStr) {
  if (!dobStr) return { age: '', ageMonths: 0, ageDays: 0 };
  const today = new Date();
  const birth = new Date(dobStr);
  let years  = today.getFullYear() - birth.getFullYear();
  let months = today.getMonth()    - birth.getMonth();
  let days   = today.getDate()     - birth.getDate();
  if (days < 0) {
    months--;
    days += new Date(today.getFullYear(), today.getMonth(), 0).getDate();
  }
  if (months < 0) { years--; months += 12; }
  return { age: String(Math.max(0, years)), ageMonths: Math.max(0, months), ageDays: Math.max(0, days) };
}

const EMPTY = {
  mrNo: '', serialNo: '', patientType: 'MAST', patientName: '',
  admitPatient: false, admitNo: '', adjustPayment: false, antenatal: false, antenatalNo: 'NA',
  age: '', ageMonths: 0, ageDays: 0, dob: '', gender: 'male',
  phoneNo: '', referredBy: '',
  patientCategory: 'normal',
  paymentMethod: 'cash',
  visitType: 'opd', onCall: false,
  employeeId: null,
  panelCompanyId: null, panelEmployeeId: null, panelDependentId: null,
  panelLabel: '',
};

// ── Employee Select Modal ─────────────────────────────────────────────────────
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

  const handleSearch = useCallback((val) => {
    setQ(val);
    clearTimeout(timer.current);
    if (!val.trim()) { setResults([]); return; }
    timer.current = setTimeout(async () => {
      setLoading(true);
      try { setResults((await searchEmployees(val)) || []); }
      catch { setResults([]); }
      finally { setLoading(false); }
    }, 300);
  }, [searchEmployees]);

  function handleEmpClick(emp) {
    if (emp.dependents?.length > 0) {
      setSelectedEmp(emp);
      setDependentIdx('');
      setStep(2);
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
      <div className="gopd-modal-overlay" onMouseDown={onClose}>
        <div className="gopd-modal gopd-modal--panel" onMouseDown={e => e.stopPropagation()}>
          <div className="gopd-modal-header">
            <div className="gopd-modal-title"><User size={16} /> Select Patient</div>
            <button className="gopd-modal-close" onClick={onClose}><X size={16} /></button>
          </div>
          <div className="gopd-panel-modal-body">
            <div className="gopd-panel-field">
              <label className="gopd-panel-label">Employee</label>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, padding: '0.4rem 0', color: '#1e293b' }}>
                {fullName(selectedEmp)} ({selectedEmp.empCode || '–'})
              </div>
            </div>
            <div className="gopd-panel-field">
              <label className="gopd-panel-label">Patient</label>
              <select
                className="gopd-panel-select"
                value={dependentIdx}
                onChange={e => setDependentIdx(e.target.value)}
              >
                <option value="">— Employee (Self) —</option>
                {selectedEmp.dependents.map((d, i) => (
                  <option key={i} value={i}>{d.code} — {d.name} ({d.relation})</option>
                ))}
              </select>
            </div>
            <div className="gopd-panel-actions">
              <button className="gopd-panel-cancel" onClick={() => setStep(1)}>Back</button>
              <button className="gopd-panel-confirm" onClick={handleConfirm}>Confirm</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="gopd-modal-overlay" onMouseDown={onClose}>
      <div className="gopd-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="gopd-modal-header">
          <div className="gopd-modal-title">
            <User size={16} />
            Select Employee
          </div>
          <button className="gopd-modal-close" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="gopd-modal-search">
          <Search size={14} className="gopd-modal-search-icon" />
          <input
            ref={inputRef}
            className="gopd-modal-search-input"
            placeholder="Search by name or employee code..."
            value={q}
            onChange={e => handleSearch(e.target.value)}
          />
          {loading && <span className="gopd-emp-spinner" />}
        </div>

        <div className="gopd-modal-body">
          {results.length === 0 && !loading && (
            <div className="gopd-modal-empty">
              {q.trim() ? 'No employees found' : 'Type to search employees'}
            </div>
          )}
          {results.length > 0 && (
            <table className="gopd-modal-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Phone</th>
                </tr>
              </thead>
              <tbody>
                {results.map(emp => (
                  <tr key={emp.id} onClick={() => handleEmpClick(emp)} className="gopd-modal-row">
                    <td>
                      <span className="gopd-emp-code">{emp.empCode || '–'}</span>
                    </td>
                    <td>
                      {fullName(emp)}
                      {emp.dependents?.length > 0 && (
                        <span style={{ marginLeft: 6, fontSize: '0.7rem', color: '#64748b', background: '#f1f5f9', padding: '1px 5px', borderRadius: 4 }}>
                          +{emp.dependents.length} dep
                        </span>
                      )}
                    </td>
                    <td className="gopd-modal-phone">{emp.phone || '–'}</td>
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

// ── Admit Patient Lookup Modal — pick an admitted patient to fill Admit No ────
function AdmitPatientLookupModal({ onSelect, onClose, searchAdmissionsForAdjustment }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const timer = useRef(null);

  useEffect(() => {
    searchAdmissionsForAdjustment('')
      .then(data => setResults(data || []))
      .catch(() => setResults([]))
      .finally(() => setLoading(false));
  }, [searchAdmissionsForAdjustment]);

  function handleSearch(val) {
    setQ(val);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setLoading(true);
      searchAdmissionsForAdjustment(val)
        .then(data => setResults(data || []))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 300);
  }

  return (
    <div className="gopd-modal-overlay" onMouseDown={onClose}>
      <div className="gopd-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="gopd-modal-header">
          <div className="gopd-modal-title"><User size={16} /> Select Admitted Patient</div>
          <button className="gopd-modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="gopd-modal-body">
          <input
            autoFocus
            className="gopd-modal-search"
            placeholder="Admission # or patient name…"
            value={q}
            onChange={e => handleSearch(e.target.value)}
          />
          {loading && <div className="gopd-modal-loading">Loading…</div>}
          {!loading && (
            <table className="gopd-modal-table">
              <thead>
                <tr>
                  <th>Admission #</th>
                  <th>Patient</th>
                </tr>
              </thead>
              <tbody>
                {results.map(r => (
                  <tr key={r.id} onClick={() => onSelect(r)} className="gopd-modal-row">
                    <td>{r.admissionNo}</td>
                    <td>{r.patientName}</td>
                  </tr>
                ))}
                {!results.length && (
                  <tr><td colSpan={2} className="gopd-modal-empty">No admitted patient found</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Doctor Search Input (Referred By) ─────────────────────────────────────────
function DoctorSearchInput({ value, onChange }) {
  const { doctors, fetchDoctors } = useClinicStore(useShallow((s) => ({ doctors: s.doctors, fetchDoctors: s.fetchDoctors })));
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(value || '');
  const inputRef = useRef(null);
  const dropRef = useRef(null);

  useEffect(() => { if (doctors.length === 0) fetchDoctors().catch((err) => toast.error(err?.message || 'Failed to load doctors')); }, []);
  useEffect(() => { setQ(value || ''); }, [value]);

  useEffect(() => {
    const handler = (e) => {
      if (
        inputRef.current && !inputRef.current.contains(e.target) &&
        dropRef.current && !dropRef.current.contains(e.target)
      ) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = q.trim()
    ? doctors.filter(d =>
        d.name?.toLowerCase().includes(q.toLowerCase()) ||
        d.code?.toLowerCase().includes(q.toLowerCase())
      )
    : doctors.filter(d => d.status === 'active');

  function handleSelect(doc) {
    onChange(doc.name);
    setQ(doc.name);
    setOpen(false);
  }

  return (
    <div className="gopd-ref-wrap" ref={inputRef}>
      <input
        className="gopd-inp-ref"
        value={q}
        onChange={e => { setQ(e.target.value); onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="Search doctor..."
        autoComplete="off"
      />
      {open && (
        <div className="gopd-ref-dropdown" ref={dropRef}>
          {filtered.length === 0 ? (
            <div className="gopd-ref-empty">{doctors.length === 0 ? 'Loading...' : 'No doctors found'}</div>
          ) : (
            filtered.slice(0, 20).map(d => (
              <div
                key={d.id}
                className="gopd-ref-option"
                onMouseDown={e => { e.preventDefault(); handleSelect(d); }}
              >
                <span className="gopd-ref-code">{d.code}</span>
                <span>{d.name}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function GeneralOPD({ departmentName = 'General OPD', layout = 'doctor', showDoctorColumn = true }) {
  const { fetchAvailableDoctors, fetchNextSerialNo, fetchNextMrNo, searchEmployees, createOpdVisit, printOpdVisit, fetchAntenatalByNo, fetchOpdPatientByMrNo, fetchOpdPatientsByPhone, searchAdmissionsForAdjustment, fetchAdmissionForAdjustment, ccConfig, fetchCcConfig } = useClinicStore(useShallow((s) => ({ fetchAvailableDoctors: s.fetchAvailableDoctors, fetchNextSerialNo: s.fetchNextSerialNo, fetchNextMrNo: s.fetchNextMrNo, searchEmployees: s.searchEmployees, createOpdVisit: s.createOpdVisit, printOpdVisit: s.printOpdVisit, fetchAntenatalByNo: s.fetchAntenatalByNo, fetchOpdPatientByMrNo: s.fetchOpdPatientByMrNo, fetchOpdPatientsByPhone: s.fetchOpdPatientsByPhone, searchAdmissionsForAdjustment: s.searchAdmissionsForAdjustment, fetchAdmissionForAdjustment: s.fetchAdmissionForAdjustment, ccConfig: s.ccConfig, fetchCcConfig: s.fetchCcConfig }))); // eslint-disable-line no-unused-vars -- fetchNextSerialNo kept for when Serial No auto-fill is re-enabled
  const { user } = useAuthStore();
  // Refered By is asked on every department except General OPD and Therapy
  // (owner, 2026-10-31) — a Therapy slip never carries one.
  const isTherapy = departmentName === 'Therapy';
  const askReferredBy = departmentName !== 'General OPD' && !isTherapy;

  const [form, setForm] = useState(EMPTY);
  // Which of this PC's printers the server prints on (direct printing).
  useEffect(() => { refreshPrintConfig(); }, []);
  const [numKey, setNumKey] = useState(0); // bumps after a save — the auto Slip # field shows the next number
  const [leftDoctors, setLeftDoctors] = useState([]);
  const [loadingDoctors, setLoadingDoctors] = useState(false);
  const [checkedLeft, setCheckedLeft] = useState([]);
  const [rightDoctors, setRightDoctors] = useState([]);
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  // Free-text filter over the left-panel picker (Doctor/Sub Department name
  // or code) — some departments (Laboratory, Ultrasound, Radiology…) list
  // dozens of sub-departments, too many to scan by eye.
  const [leftSearch, setLeftSearch] = useState('');
  const [receive, setReceive] = useState('');
  const [discount, setDiscount] = useState('');
  const [discountType, setDiscountType] = useState('amount');
  const [busy, setBusy] = useState(false);
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [showPanelModal, setShowPanelModal] = useState(false);
  const [showAdmitModal, setShowAdmitModal] = useState(false);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [phoneResults, setPhoneResults] = useState([]);
  const [mrConfirm, setMrConfirm] = useState(null);
  const [mrLookupLoading, setMrLookupLoading] = useState(false);
  const [phoneLookupLoading, setPhoneLookupLoading] = useState(false);

  // Temporary manual switch until QZ Tray auto-routing is wired up — staff
  // picks which slip format to print, then picks the matching printer
  // themselves in the OS print dialog.

  // Miscellaneous-only: items flagged Quantity/Price-editable open this modal
  // instead of the normal checkbox+transfer flow — the entered value(s)
  // compute the final amount right away.
  const [miscModalItem, setMiscModalItem] = useState(null);

  function handleMiscModalConfirm({ quantity, price }) {
    const item = miscModalItem;
    const rate = item.priceEditable ? Number(price) || 0 : (item.normalCharges || 0);
    const qty = item.quantityEditable ? Number(quantity) || 1 : 1;
    setRightDoctors(prev => [...prev, { ...item, normalCharges: rate * qty, quantity: qty, ...(item.priceEditable ? { typedPrice: rate } : {}) }]);
    setMiscModalItem(null);
  }

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    // Serial No auto-fill temporarily disabled (2026-09) — staff are typing
    // it in manually to match the legacy system's numbering while the two
    // systems' sequences are out of sync. Logic kept, not deleted — re-enable
    // this line once legacy and new system are back on the same numbering.
    // fetchNextSerialNo().then(s => set('serialNo', s)).catch(() => {});
    fetchNextMrNo().then(n => set('mrNo', String(n).padStart(3, '0'))).catch((err) => toast.error(err?.message || 'Failed to load next MR No'));
    loadDoctors(false);
    fetchCcConfig().catch((err) => toast.error(err?.message || 'Failed to load credit card surcharge config'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Panel slip → Panel Rate (Doctor Parameters → Sub Dept Info → Panel;
  // migration 108). Kept in a ref too, so a doctor list still loading takes
  // the slip's category at the moment it arrives.
  const panelSlip = form.patientCategory === 'panel';
  const panelSlipRef = useRef(panelSlip);

  useEffect(() => {
    loadDoctors(form.onCall);
    setCheckedLeft([]);
    // On Call slip → Odd Charges; lines already picked take the new rate too.
    setRightDoctors(prev => prev.map(l => repriceLine(l, form.onCall, panelSlipRef.current)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.onCall]);

  // Turning the slip panel / not panel reprices the list and the lines picked.
  useEffect(() => {
    if (panelSlipRef.current === panelSlip) return;
    panelSlipRef.current = panelSlip;
    setLeftDoctors(prev => prev.map(r => withSlipRate(r, form.onCall, panelSlip)));
    setRightDoctors(prev => prev.map(l => repriceLine(l, form.onCall, panelSlip)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelSlip]);

  async function loadDoctors(onCall) {
    setLoadingDoctors(true);
    setLeftSearch('');
    try {
      const rows = await fetchAvailableDoctors({ day: todayDay(), time: currentTime(), onCall, departmentName });
      setLeftDoctors((rows || []).map(r => withSlipRate(r, onCall, panelSlipRef.current)));
    } catch { setLeftDoctors([]); }
    finally { setLoadingDoctors(false); }
  }

  // Matches by Doctor name/code or Sub Department name/code — whichever of
  // those columns is actually showing for this department's layout.
  function matchesLeftSearch(r) {
    const q = leftSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (r.doctor?.name || '').toLowerCase().includes(q) ||
      (r.doctor?.code || '').toLowerCase().includes(q) ||
      (r.subDept?.name || '').toLowerCase().includes(q) ||
      (r.subDept?.code || '').toLowerCase().includes(q)
    );
  }

  function handleCategoryChange(v) {
    if (form.admitPanelFile) return; // Panel admission file picked: the slip stays Panel
    if (v === 'staff') {
      setForm(f => ({ ...f, patientCategory: v, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '' }));
      setShowEmpModal(true);
    } else if (v === 'panel') {
      setForm(f => ({ ...f, patientCategory: v, employeeId: null }));
      setShowPanelModal(true);
    } else {
      setForm(f => ({ ...f, patientCategory: v, employeeId: null, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '', patientName: v === 'normal' ? '' : f.patientName }));
    }
  }

  function handleMethodChange(v) {
    set('paymentMethod', v);
  }

  function handleEmpSelect({ emp, dependent }) {
    const dob = dependent ? formatDob(dependent.dob) : formatDob(emp.dob);
    const patientName = dependent ? dependent.name : fullName(emp);
    setForm(f => ({ ...f, employeeId: emp.id, patientName, dob, phoneNo: emp.phone || f.phoneNo, ...dobToAge(dob) }));
    setShowEmpModal(false);
  }

  function handlePanelSelect({ panelCompanyId, panelEmployeeId, panelDependentId, patientName, patientTitle, gender, checkGender, panelLabel, dob }) {
    const dobVal = dob || '';
    // The panel title fills Patient Type; the name comes without it.
    const patientType = ADMISSION_TITLE_MAP[patientTitle];
    setForm(f => ({ ...f, panelCompanyId, panelEmployeeId, panelDependentId, patientName, panelLabel, dob: dobVal, ...dobToAge(dobVal), ...(patientType ? { patientType } : {}), ...(gender ? { gender } : {}) }));
    setShowPanelModal(false);
    // "Baby" doesn't say boy or girl, and panel records mostly keep "male".
    if (checkGender) toast(`Baby — check the Sex (panel record: ${gender === 'female' ? 'Female' : 'Male'})`, { icon: '⚠️', duration: 6000 });
  }

  function toggleLeft(rowId) {
    setCheckedLeft(p => p.includes(rowId) ? p.filter(id => id !== rowId) : [...p, rowId]);
  }

  function moveRight() {
    if (!checkedLeft.length) return;
    const selected = leftDoctors.filter(r => checkedLeft.includes(r.id));
    setRightDoctors(prev => [...prev, ...selected.filter(s => !prev.some(p => p.id === s.id))]);
    setCheckedLeft([]);
  }

  function moveLeft() { setRightDoctors([]); setCheckedLeft([]); }

  // Keyboard path (owner, 2026-11-27; useOpdKeyboard.js): Phone # → MAST/MRS
  // → Patient Name → Age → (Doctor) → Search; Enter in Search sends the
  // highlighted row straight to the right side.
  const kb = useOpdKeyboard(departmentName);
  useFocusAfterClose(!!mrConfirm || showPhoneModal, kb.focus, 'ptype');
  useFocusAfterClose(!!miscModalItem, kb.focus, 'search');
  const leftRows = layout === 'subdept'
    ? (selectedDoctorId ? leftDoctors.filter(r => r.doctor?.id === Number(selectedDoctorId)) : []).filter(matchesLeftSearch)
    : leftDoctors.filter(matchesLeftSearch);
  // Miscellaneous items with Qty / Price still open their pop-up first.
  function pickLeft(r) {
    if (departmentName === 'Miscellaneous' && (r.quantityEditable || r.priceEditable)) { setMiscModalItem(r); return; }
    setRightDoctors(prev => (prev.some(p => p.id === r.id) ? prev : [...prev, r]));
    setCheckedLeft(p => p.filter(id => id !== r.id));
    setLeftSearch('');
  }
  const listKeys = useListKeys(leftRows, pickLeft);

  async function handleAntenatalLookup() {
    const no = form.antenatalNo?.trim();
    if (!no || no === 'NA') return;
    try {
      const rec = await fetchAntenatalByNo(no);
      setForm(f => ({
        ...f,
        patientName: rec.patientName || f.patientName,
        age: rec.age != null ? String(rec.age) : f.age,
        phoneNo: rec.phoneNo || f.phoneNo,
        mrNo: rec.mrNo || f.mrNo,
      }));
    } catch {
      toast.error('No antenatal found');
    }
  }

  const isComplementary = form.patientCategory === 'complementary';
  const isPanel = form.patientCategory === 'panel';
  const paymentMethodDisabled = isPanel || isComplementary;
  const effectivePaymentType = form.patientCategory === 'panel' ? 'panel'
    : isComplementary ? 'complementary'
    : form.paymentMethod;

  const grossAmount = rightDoctors.reduce((s, r) => s + (r.normalCharges || 0), 0);
  const discountAmt = discountType === 'percent'
    ? Math.round((grossAmount * (Number(discount) || 0)) / 100)
    : (Number(discount) || 0);
  const totalAmount = isComplementary ? 0 : Math.max(0, grossAmount - discountAmt);

  // Administrative Expenses — Doctor Parameter's own toggle+rate, added
  // automatically once per unique doctor actually picked (not once per
  // sub-dept/service that doctor has selected), silently folded into the
  // total — no separate line item, and it doesn't touch any individual
  // ClinicOpdVisitDoctor row's amount (those still submit as just the
  // consultation/service fee — see the doctors: rightDoctors.map below —
  // so it never leaks into the doctor-fee-split/IPD Consultant Fee
  // reporting those rows feed). Not charged on a complementary slip.
  const adminExpenseTotal = isComplementary ? 0 : [...new Map(
    // only where this doctor's admin charge applies in this department (094)
    rightDoctors.filter(r => adminExpenseApplies(r.doctor, departmentName)).map(r => [r.doctor.id, r.doctor.administrativeExpenseRate || 0])
  ).values()].reduce((s, rate) => s + rate, 0);

  // Credit Card surcharge — if paying by CC and the slip amount is >= the
  // configured min amount, add the configured percentage on top.
  const isCcMethod = effectivePaymentType === 'cc';
  const ccPercentage = ccConfig?.percentage || 0;
  const ccMinAmount = ccConfig?.minAmount || 0;
  const ccApplicable = !isComplementary && isCcMethod && ccPercentage > 0 && totalAmount >= ccMinAmount;
  const ccCharge = ccApplicable ? Math.round((totalAmount * ccPercentage) / 100) : 0;
  const grandTotal = totalAmount + ccCharge + adminExpenseTotal;

  const refundAmt  = Math.max(0, (Number(receive) || 0) - grandTotal);
  const balanceAmt = Math.max(0, grandTotal - (Number(receive) || 0));

  // Admit Patient + Adjust Payment — this slip's amount isn't collected at
  // the OPD counter at all, it flows straight into the linked admission's
  // own Provisional/Final Bill (see addProvisionalBillItemFromVisit) to be
  // settled later — same "nothing received here" treatment as Panel below.
  const isAdjustPayment = form.admitPatient && form.adjustPayment;

  // Received amount auto-follows the selected slip amount (doctor/item +
  // discount + CC surcharge) so it never has to be typed manually. Panel
  // patients don't pay cash at the counter — the company settles later via
  // Panel Cheque Transaction — so Received always stays 0 for them even
  // though the slip's own Amount/Total keep showing the real charge.
  useEffect(() => {
    setReceive((isPanel || isAdjustPayment) ? '0' : (isComplementary ? '' : String(grandTotal)));
  }, [grandTotal, isComplementary, isPanel, isAdjustPayment]);

  function applyPatientData(patient, useNewMr) {
    if (useNewMr) {
      // New MR: just close modal, keep form as-is (phone stays, rest is blank)
      setMrConfirm(null);
      setShowPhoneModal(false);
      setPhoneResults([]);
      return;
    }
    setForm(f => ({
      ...f,
      patientName: patient.patientName || '',
      patientType: patient.patientType || 'MAST',
      age: patient.age != null ? String(patient.age) : '',
      ageMonths: Number(patient.ageMonths) || 0,
      ageDays: Number(patient.ageDays) || 0,
      gender: patient.gender || 'male',
      phoneNo: patient.phoneNo || f.phoneNo,
      referredBy: patient.referredBy || '',
      mrNo: patient.mrNo != null ? String(patient.mrNo).padStart(3, '0') : f.mrNo,
    }));
    setMrConfirm(null);
    setShowPhoneModal(false);
    setPhoneResults([]);
  }

  async function handleMrLookup() {
    const mr = form.mrNo?.trim();
    if (!mr) return;
    setMrLookupLoading(true);
    try {
      const patient = await fetchOpdPatientByMrNo(mr);
      applyPatientData(patient, false);
      toast.success(`Patient found: ${patient.patientName}`);
    } catch {
      toast.error('No patient found with MR# ' + mr);
    } finally {
      setMrLookupLoading(false);
    }
  }

  async function handlePhoneLookup() {
    const phone = form.phoneNo?.trim();
    if (!phone || phone.length < 7) return;
    setPhoneLookupLoading(true);
    try {
      const results = await fetchOpdPatientsByPhone(phone);
      if (results.length === 0) return;
      if (results.length === 1) {
        setMrConfirm({ patient: results[0] });
      } else {
        setPhoneResults(results);
        setShowPhoneModal(true);
      }
    } catch {
      // silent — no match is fine
    } finally {
      setPhoneLookupLoading(false);
    }
  }

  // Auto-fill the slip from the admitted patient's own record — the data
  // already exists on their admission, no need to retype it.
  async function handleAdmitSelect(row) {
    set('admitNo', row.admissionNo);
    setShowAdmitModal(false);
    try {
      const adm = await fetchAdmissionForAdjustment(row.id);
      setForm(f => ({
        ...f,
        patientName: adm.patientName || f.patientName,
        patientType: ADMISSION_TITLE_MAP[adm.patientTitle] || f.patientType,
        age: adm.ageYears != null ? String(adm.ageYears) : f.age,
        ageMonths: adm.ageMonths != null ? Number(adm.ageMonths) : f.ageMonths,
        ageDays: adm.ageDays != null ? Number(adm.ageDays) : f.ageDays,
        gender: adm.gender || f.gender,
        phoneNo: adm.phoneNo || f.phoneNo,
        mrNo: adm.mrNo != null ? String(adm.mrNo) : f.mrNo,
        ...admitPanelFields(adm, f, 'patientCategory', 'normal'),
      }));
    } catch {
      // admitNo is already set; auto-fill is best-effort
    }
  }

  // Escape (advanced keyboard mode) — back out of whichever lookup/confirm
  // popup happens to be open, without the user needing to know which one.
  function closeAllPopups() {
    setShowEmpModal(false);
    setShowPanelModal(false);
    setShowAdmitModal(false);
    setShowPhoneModal(false);
    setMrConfirm(null);
    setMiscModalItem(null);
  }

  // `thermal` — "Thermal & Save" button: same save, 80mm thermal receipt
  // instead of the A6 slip (owner, 2026-10-23; was a checkbox).
  async function handleSaveAndPrint(thermal = false) {
    if (!form.patientName.trim()) { toast.error('Patient Name is required'); return; }
    const phoneErr = validatePhoneNo(form.phoneNo);
    if (phoneErr) { toast.error(phoneErr); return; }
    const ageErr = validateAge(form.age, form.ageMonths, form.ageDays);
    if (ageErr) { toast.error(ageErr); return; }
    if (askReferredBy && !form.referredBy?.trim()) { toast.error('Select Refered By (referral doctor) — the slip cannot be made without it'); return; }
    if (rightDoctors.length === 0) { toast.error('Select at least one doctor/test — a slip cannot be made without one'); return; }
    // Direct printing: the slip to this PC's thermal / normal printer, an
    // ECG / CRF form to the normal one (printRelay — dialog if not set up).
    // "Thermal & Save" prints the thermal slip only — no A4 form (owner,
    // 2026-12-02); the form is printed from Reports → Form Reprint.
    const needsForm = !thermal && ((departmentName === 'Miscellaneous' && rightDoctors.some(r => normDeptName(r.subDept?.name) === 'ecg'))
      || CRF_DEPTS.includes(departmentName));
    const slipTarget = thermal ? 'thermal' : 'normal';
    const w = openPrintWindow('width=420,height=680', { targets: [slipTarget, needsForm && 'normal'] });
    setBusy(true);
    try {
      const created = await createOpdVisit({
        ...form,
        // a returning patient's old Refered By isn't carried onto a Therapy slip
        ...(isTherapy ? { referredBy: '' } : {}),
        department: departmentName,
        paymentType: effectivePaymentType,
        totalAmount: grandTotal,
        discount: discountAmt,
        receive: Number(receive) || 0,
        refund: refundAmt,
        ccPercentage: isCcMethod && !isComplementary ? ccPercentage : 0,
        ccMinAmount: isCcMethod && !isComplementary ? ccMinAmount : 0,
        ccCharge,
        doctors: rightDoctors.map(r => ({
          doctorId: r.doctorId,
          subDeptId: r.subDeptId,
          amount: isComplementary ? 0 : (r.normalCharges || 0),
          extAmount: 0,
          quantity: r.quantity || 1,
        })),
      });
      const newId = created?.id;
      toast.success('OPD Visit saved');
      setNumKey((k) => k + 1);
      const consultantName = rightDoctors[0]?.doctor?.name || '';
      setForm(EMPTY);
      kb.focus('phone');
      setRightDoctors([]);
      setCheckedLeft([]);
      setReceive('');
      setDiscount('');
      setDiscountType('amount');
      // Serial No auto-fill temporarily disabled — see note above.
      // const next = await fetchNextSerialNo();
      // set('serialNo', next);
      const nextMr = await fetchNextMrNo();
      set('mrNo', String(nextMr).padStart(3, '0'));
      loadDoctors(false);
      if (newId) {
        const { visit, tokenNo, isDuplicate } = await printOpdVisit(newId);
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, visit.serialNo, {
          format: 'CODE128', width: 2, height: 48,
          displayValue: true, fontSize: 11, margin: 4,
        });
        const barcodeDataUrl = canvas.toDataURL('image/png');
        const printedBy = user?.name || user?.username || user?.email || '';
        const html = thermal
          ? buildThermalReceiptHtml({ visit, tokenNo, isDuplicate, barcodeDataUrl, printedBy })
          : buildReceiptHtml({ visit, tokenNo, isDuplicate, barcodeDataUrl, printedBy });

        const isEcg = departmentName === 'Miscellaneous' &&
          rightDoctors.some(r => normDeptName(r.subDept?.name) === 'ecg');

        // CRF/ECG print as a second, separate print job in this SAME popup —
        // see clinicalRecordPrintUtils (buildSequentialPrintHtml) for why:
        // two distinct prints/dialogs like before, but never a second popup,
        // never a window.print() on the main window, and the window stays
        // open afterward instead of closing itself.
        // Thermal: the slip alone (no A4 form, see needsForm above).
        let extraDoc = null;
        if (thermal) {
          extraDoc = null;
        } else if (isEcg) {
          extraDoc = buildEcgPrintDocument({ visit, barcodeDataUrl, printedBy });
        } else if (CRF_DEPTS.includes(departmentName)) {
          extraDoc = buildCrfPrintDocument({ visit, consultantName, barcodeDataUrl, formTitle: `${departmentName.toUpperCase()} FORM` });
        }
        if (w.isServerPrint) {
          w.serverPrint([{ html, target: slipTarget }, extraDoc && { html: extraDoc, target: 'normal' }], { fallbackHtml: buildSequentialPrintHtml(html, extraDoc) });
        } else {
          w.document.write(buildSequentialPrintHtml(html, extraDoc));
          w.document.close();
        }
      } else {
        w.close();
      }
    } catch (err) {
      w.close();
      toast.error(err.message || 'Failed to save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {showEmpModal && (
        <EmployeeModal
          searchEmployees={searchEmployees}
          onSelect={handleEmpSelect}
          onClose={() => setShowEmpModal(false)}
        />
      )}
      {showPanelModal && (
        <OpdPanelModal
          onSelect={handlePanelSelect}
          onClose={() => setShowPanelModal(false)}
        />
      )}
      {showAdmitModal && (
        <AdmitPatientLookupModal
          searchAdmissionsForAdjustment={searchAdmissionsForAdjustment}
          onSelect={handleAdmitSelect}
          onClose={() => setShowAdmitModal(false)}
        />
      )}

      {/* ── MR Confirm Dialog (1 phone match) ─────────────────────────── */}
      {mrConfirm && (
        <div className="gopd-overlay">
          <div className="gopd-mr-confirm">
            <div className="gopd-mr-confirm-title">Patient Found</div>
            <div className="gopd-mr-confirm-body">
              <strong>{mrConfirm.patient.patientName}</strong>
              {mrConfirm.patient.mrNo != null && (
                <span className="gopd-mr-confirm-mr"> — MR# {String(mrConfirm.patient.mrNo).padStart(3, '0')}</span>
              )}
              {mrConfirm.patient.age != null && (
                <span className="gopd-mr-confirm-age"> | Age: {mrConfirm.patient.age}</span>
              )}
              <span className="gopd-mr-confirm-gender"> | {mrConfirm.patient.gender}</span>
            </div>
            <div className="gopd-mr-confirm-q">Do you want to use the existing MR# or allot a new one?</div>
            <div className="gopd-mr-confirm-actions">
              {mrConfirm.patient.mrNo != null && (
                <button className="gopd-mr-confirm-btn gopd-mr-confirm-btn--use" autoFocus onClick={() => applyPatientData(mrConfirm.patient, false)}>
                  Use MR# {String(mrConfirm.patient.mrNo).padStart(3, '0')}
                </button>
              )}
              <button className="gopd-mr-confirm-btn gopd-mr-confirm-btn--new" autoFocus={mrConfirm.patient.mrNo == null} onClick={() => applyPatientData(mrConfirm.patient, true)}>
                Allot New MR
              </button>
              <button className="gopd-mr-confirm-btn gopd-mr-confirm-btn--cancel" onClick={() => setMrConfirm(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {miscModalItem && (
        <MiscQtyPriceModal
          item={miscModalItem}
          onConfirm={handleMiscModalConfirm}
          onClose={() => setMiscModalItem(null)}
        />
      )}

      {/* ── Phone Results Modal (multiple matches) ─────────────────────── */}
      {showPhoneModal && (
        <div className="gopd-overlay">
          <div className="gopd-phone-modal">
            <div className="gopd-phone-modal-title">
              Patients with this Phone Number
              <button className="gopd-phone-modal-close" onClick={() => setShowPhoneModal(false)}><X size={14} /></button>
            </div>
            <table className="gopd-phone-modal-table">
              <thead>
                <tr>
                  <th>MR#</th>
                  <th>Name</th>
                  <th>Age</th>
                  <th>Gender</th>
                  <th>Phone</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {phoneResults.map((p, i) => (
                  <tr key={i}>
                    <td>{p.mrNo != null ? String(p.mrNo).padStart(3, '0') : '—'}</td>
                    <td>{p.patientName}</td>
                    <td>{p.age != null ? p.age : '—'}</td>
                    <td>{p.gender}</td>
                    <td>{p.phoneNo}</td>
                    <td className="gopd-phone-modal-actions-cell">
                      {p.mrNo != null && (
                        <button
                          className="gopd-phone-modal-sel"
                          autoFocus={i === 0}
                          onClick={() => applyPatientData(p, false)}
                        >
                          Use MR# {String(p.mrNo).padStart(3, '0')}
                        </button>
                      )}
                      <button
                        className="gopd-phone-modal-sel gopd-phone-modal-sel--new"
                        autoFocus={i === 0 && p.mrNo == null}
                        onClick={() => applyPatientData(p, true)}
                      >
                        New MR
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="gopd" ref={kb.boxRef} onKeyDown={(e) => handleSlipKeys(e, { onEscape: closeAllPopups })}>
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div className="gopd-header">
          <div className="gopd-serial-wrap">
            <span className="gopd-serial-lbl">MR #</span>
            <input
              className="gopd-serial-input gopd-mr-input"
              value={form.mrNo}
              onChange={e => set('mrNo', e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleMrLookup()}
            />
            <button
              className="gopd-mr-lookup-btn"
              onClick={handleMrLookup}
              disabled={mrLookupLoading}
              title="Search patient by MR#"
            >
              {mrLookupLoading ? '…' : <Search size={12} />}
            </button>
            <span className="gopd-serial-lbl" style={{ marginLeft: '0.75rem' }}>Serial #</span>
            <AutoNumberField kind="slip" className="gopd-serial-input gopd-mr-input" value={form.serialNo} onChange={v => set('serialNo', v)} refreshKey={numKey} />
            <BackDateField style={{ marginLeft: '0.75rem' }} />
            <span className="gopd-serial-lbl" style={{ marginLeft: '0.75rem' }}>Phone #</span>
            <input
              className="gopd-serial-input gopd-mr-input"
              value={form.phoneNo}
              onChange={e => set('phoneNo', e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handlePhoneLookup()}
              data-kf="phone"
            />
            <button
              className="gopd-mr-lookup-btn"
              onClick={handlePhoneLookup}
              disabled={phoneLookupLoading}
              title="Search patient by Phone#"
            >
              {phoneLookupLoading ? '…' : <Search size={12} />}
            </button>
          </div>
          <div className="gopd-title">{departmentName}</div>
        </div>

        {/* ── Patient section ─────────────────────────────────────────────── */}
        <div className="gopd-patient">
          {/* Row 1 */}
          <div className="gopd-row gopd-row-1">
            <div className="gopd-name-grp">
              <span className="gopd-lbl">Patient Name</span>
              <select className="gopd-sel-type" data-kf="ptype" value={form.patientType} onChange={e => {
                const v = e.target.value;
                const g = genderForPatientType(v);
                setForm(f => ({ ...f, patientType: v, ...(g ? { gender: g } : {}) }));
              }}>
                {PATIENT_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
              <input
                className="gopd-inp-name"
                data-kf="name"
                value={form.patientName}
                onChange={e => set('patientName', e.target.value)}
                onBlur={() => setForm(f => moveTitleOutOfName(f, { options: PATIENT_TYPES, titleKey: 'patientType', genderFor: genderForPatientType }))}
                placeholder={
                  form.patientCategory === 'staff' ? 'Select employee to fill…' :
                  form.patientCategory === 'panel' ? 'Select panel to fill…' : ''
                }
                readOnly={form.patientCategory === 'staff' || form.patientCategory === 'panel'}
              />
              {form.patientCategory === 'staff' && (
                <button className="gopd-emp-change-btn" onClick={() => setShowEmpModal(true)} title="Change employee">
                  <Search size={13} />
                </button>
              )}
              {form.patientCategory === 'panel' && (
                <button className="gopd-emp-change-btn" onClick={() => setShowPanelModal(true)} disabled={!!form.admitPanelFile} title="Change panel">
                  <Search size={13} />
                </button>
              )}
              {form.patientCategory === 'panel' && form.panelLabel && (
                <span className="gopd-panel-badge">{form.panelLabel}</span>
              )}
              {form.admitPanelFile && <span style={{ marginLeft: 6, fontSize: 11, fontWeight: 600, color: '#1d4ed8', whiteSpace: 'nowrap' }}>{PANEL_FILE_NOTE}</span>}
            </div>

            <div className="gopd-admit-grp">
              <label className="gopd-chk-lbl">
                <input type="checkbox" checked={form.admitPatient} onChange={e => { const on = e.target.checked; setForm(f => ({ ...f, admitPatient: on, ...(!on && f.admitPanelFile ? leavePanelFile('patientCategory', 'normal') : {}) })); }} />
                Admit Patient
              </label>
              {form.admitPatient && (
                <>
                  <input
                    className="gopd-inp-antenatal"
                    value={form.admitNo}
                    readOnly
                    placeholder="Admit No"
                  />
                  <button className="gopd-browse-btn" onClick={() => setShowAdmitModal(true)} title="Select admitted patient">···</button>
                </>
              )}
              <label className="gopd-chk-lbl">
                <input type="checkbox" checked={form.antenatal} onChange={e => set('antenatal', e.target.checked)} />
                Antenatal #
              </label>
              <input
                className="gopd-inp-antenatal"
                value={form.antenatalNo}
                onChange={e => set('antenatalNo', e.target.value)}
                onBlur={handleAntenatalLookup}
                onKeyDown={e => e.key === 'Enter' && handleAntenatalLookup()}
                disabled={!form.antenatal}
              />
              <button className="gopd-browse-btn" disabled={!form.antenatal} onClick={handleAntenatalLookup}>···</button>
            </div>

            {form.admitPatient && form.admitNo && (
              <div className="gopd-admit-grp">
                <label className="gopd-chk-lbl">
                  <input type="checkbox" checked={form.adjustPayment} onChange={e => set('adjustPayment', e.target.checked)} />
                  Adjust Payment
                </label>
              </div>
            )}
          </div>

          {/* Row 2 */}
          <div className="gopd-row gopd-row-2">
            <div className="gopd-age-grp">
              <span className="gopd-lbl">Age</span>
              <input className="gopd-inp-age" data-kf="age" value={form.age} onChange={e => set('age', e.target.value)} />
              <span className="gopd-lbl">Month(s)</span>
              <select className="gopd-sel-sm" value={form.ageMonths} onChange={e => set('ageMonths', e.target.value)}>
                {Array.from({ length: 13 }, (_, i) => i).map(m => <option key={m}>{m}</option>)}
              </select>
              <span className="gopd-lbl">Days</span>
              <select className="gopd-sel-sm" value={form.ageDays} onChange={e => set('ageDays', e.target.value)}>
                {Array.from({ length: 32 }, (_, i) => i).map(d => <option key={d}>{d}</option>)}
              </select>
              <span className="gopd-lbl" style={{ marginLeft: 8 }}>DOB</span>
              <input
                className="gopd-inp-dob"
                type="date"
                value={form.dob}
                onChange={e => { const v = e.target.value; setForm(f => ({ ...f, dob: v, ...dobToAge(v) })); }}
              />
            </div>
            <div className="gopd-gender-grp">
              <label className="gopd-radio-lbl">
                <input type="radio" name="gender" checked={form.gender === 'male'} onChange={() => set('gender', 'male')} />
                Male
              </label>
              <label className="gopd-radio-lbl">
                <input type="radio" name="gender" checked={form.gender === 'female'} onChange={() => set('gender', 'female')} />
                Female
              </label>
            </div>
            {askReferredBy && (
              <div className="gopd-contact-grp">
                <span className="gopd-lbl">Refered By</span>
                <DoctorSearchInput
                  value={form.referredBy}
                  onChange={v => set('referredBy', v)}
                />
              </div>
            )}
          </div>

          {/* Row 3 – Patient Category */}
          <div className="gopd-row gopd-row-radio">
            {[['normal','Normal'],['staff','Staff'],['panel','Panel'],['complementary','Complementary']].map(([v,l]) => (
              <label key={v} className="gopd-radio-lbl">
                <input type="radio" name="patientCategory" value={v} checked={form.patientCategory === v} onChange={() => handleCategoryChange(v)} disabled={!!form.admitPanelFile && v !== 'panel'} />
                {l}
              </label>
            ))}
          </div>

          {/* Row 4 – Payment Method */}
          <div className="gopd-row gopd-row-radio">
            {[['cash','Cash'],['jazzcash','JazzCash'],['online','Online'],['cc','CC']].map(([v,l]) => (
              <label key={v} className={`gopd-radio-lbl${paymentMethodDisabled ? ' gopd-radio-lbl--dim' : ''}`}>
                <input
                  type="radio"
                  name="paymentMethod"
                  value={v}
                  checked={form.paymentMethod === v}
                  onChange={() => handleMethodChange(v)}
                  disabled={paymentMethodDisabled}
                />
                {l}
              </label>
            ))}
          </div>

          {/* Row 5 – Visit type */}
          <div className="gopd-row gopd-row-radio">
            {[['procedure','Procedure'],['vaccination','Vaccination'],['opd','OPD']].map(([v,l]) => (
              <label key={v} className="gopd-radio-lbl">
                <input type="radio" name="visitType" value={v} checked={form.visitType === v} onChange={() => set('visitType', v)} />
                {l}
              </label>
            ))}
          </div>
        </div>

        {/* ── ON CALL ─────────────────────────────────────────────────────── */}
        <div className="gopd-oncall-row">
          <label className="gopd-oncall-lbl">
            <input type="checkbox" checked={form.onCall} onChange={e => set('onCall', e.target.checked)} />
            ON CALL
          </label>
        </div>

        {/* ── Two-panel ──────────────────────────────────────────────────── */}
        <div className="gopd-main">
          <div className="gopd-left-panel">
            {layout === 'subdept' && (() => {
              const uniqueDoctors = leftDoctors.reduce((acc, r) => {
                if (r.doctor && !acc.find(d => d.id === r.doctor.id)) acc.push(r.doctor);
                return acc;
              }, []);
              // No doctor picked yet → show nothing rather than every doctor's
              // tests flattened together (same sub-department name would repeat
              // once per doctor who offers it — confusing before a doctor is chosen).
              const visibleRows = leftRows;
              return (
                <>
                  <div className="gopd-doctor-dropdown-row">
                    <span className="gopd-lbl">Doctor</span>
                    <div data-kf="doctor" className="flex-1 min-w-0">
                      <SearchableSelect
                        options={uniqueDoctors}
                        value={selectedDoctorId}
                        onChange={v => { setSelectedDoctorId(v); setCheckedLeft([]); if (v) kb.focus('search', 50); }}
                        placeholder="— Select Doctor —"
                        getLabel={d => `${d.code} — ${d.name}`}
                        getKey={d => d.id}
                        size="sm"
                        enterAdvances
                        wrapperClassName="w-full"
                      />
                    </div>
                  </div>
                  <div className="gopd-left-search-row">
                    <input
                      className="gopd-left-search-input"
                      value={leftSearch}
                      onChange={e => { setLeftSearch(e.target.value); listKeys.reset(); }}
                      {...listKeys.inputProps}
                      placeholder="Search Sub Department name/code…"
                    />
                  </div>
                  <div className="gopd-table-wrap">
                    {loadingDoctors ? (
                      <div className="gopd-loading">Loading...</div>
                    ) : (
                      <table className="gopd-table">
                        <thead>
                          <tr>
                            <th style={{ width: 28 }}></th>
                            <th style={{ width: 70 }}>Code</th>
                            <th>Sub Department</th>
                            <th style={{ width: 80 }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody ref={listKeys.bodyRef}>
                          {visibleRows.length === 0 ? (
                            <tr><td colSpan={4} className="gopd-empty-cell">
                              {!selectedDoctorId ? 'Select a doctor to view sub-departments' : leftSearch ? 'No match' : 'No sub-departments for this doctor'}
                            </td></tr>
                          ) : visibleRows.map((r, i) => (
                            <tr key={r.id} className={(checkedLeft.includes(r.id) ? 'gopd-tr--sel' : '') + listKeys.rowClass(i)} onClick={() => toggleLeft(r.id)}>
                              <td><input type="checkbox" checked={checkedLeft.includes(r.id)} onChange={() => toggleLeft(r.id)} onClick={e => e.stopPropagation()} /></td>
                              <td>{r.subDept?.code}</td>
                              <td>{r.subDept?.name}</td>
                              <td>{r.normalCharges}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </>
              );
            })()}

            {layout === 'doctor' && (
              <div className="gopd-table-wrap">
                <div className="gopd-left-search-row">
                  <input
                    className="gopd-left-search-input"
                    value={leftSearch}
                    onChange={e => { setLeftSearch(e.target.value); listKeys.reset(); }}
                      {...listKeys.inputProps}
                    placeholder={showDoctorColumn ? 'Search Doctor or Sub Department…' : 'Search Sub Department…'}
                  />
                </div>
                {loadingDoctors ? (
                  <div className="gopd-loading">Loading doctors...</div>
                ) : (
                  <table className="gopd-table">
                    <thead>
                      <tr>
                        <th style={{ width: 28 }}></th>
                        {showDoctorColumn && <th style={{ width: 52 }}>Code</th>}
                        {showDoctorColumn && <th>Doctor</th>}
                        <th>Sub Department</th>
                        <th style={{ width: 80 }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody ref={listKeys.bodyRef}>
                      {leftRows.length === 0 ? (
                        <tr><td colSpan={showDoctorColumn ? 5 : 3} className="gopd-empty-cell">
                          {leftDoctors.length === 0 ? (form.onCall ? 'No active doctors found' : 'No doctors scheduled for today at this time') : 'No match'}
                        </td></tr>
                      ) : leftRows.map((r, i) => {
                        const needsModal = departmentName === 'Miscellaneous' && (r.quantityEditable || r.priceEditable);
                        const rowClick = () => (needsModal ? setMiscModalItem(r) : toggleLeft(r.id));
                        return (
                          <tr key={r.id} className={(checkedLeft.includes(r.id) ? 'gopd-tr--sel' : '') + listKeys.rowClass(i)} onClick={rowClick}>
                            <td>
                              {needsModal
                                ? <span className="gopd-misc-tag" title="Quantity/Price is set when adding">{[r.quantityEditable && 'Qty', r.priceEditable && 'Price'].filter(Boolean).join('+')}</span>
                                : <input type="checkbox" checked={checkedLeft.includes(r.id)} onChange={() => toggleLeft(r.id)} onClick={e => e.stopPropagation()} />}
                            </td>
                            {showDoctorColumn && <td>{r.doctor?.code}</td>}
                            {showDoctorColumn && <td>{r.doctor?.name}</td>}
                            <td>{r.subDept?.name}</td>
                            <td>{r.normalCharges}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>

          <div className="gopd-transfer">
            <button className="gopd-xfer-btn" onClick={moveRight}>&gt;&gt;</button>
            <button className="gopd-xfer-btn" onClick={moveLeft}>&lt;&lt;</button>
          </div>

          <div className="gopd-right-panel">
            <div className="gopd-table-wrap gopd-table-wrap--right">
              <table className="gopd-table">
                <thead>
                  <tr>
                    {showDoctorColumn && <th>Doctor Name</th>}
                    <th>Sub Department</th>
                    <th style={{ width: 72 }}>Amount</th>
                    <th style={{ width: 48 }}>Ext.</th>
                  </tr>
                </thead>
                <tbody>
                  {rightDoctors.length === 0 ? (
                    <tr><td colSpan={showDoctorColumn ? 4 : 3} className="gopd-empty-cell">No doctors selected</td></tr>
                  ) : rightDoctors.map(r => (
                    <tr key={r.id}>
                      {showDoctorColumn && <td>{r.doctor?.name}</td>}
                      <td>{r.subDept?.name}</td>
                      <td>{r.normalCharges}</td>
                      <td></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="gopd-total">
              <div className="gopd-total-title">Total Amount</div>
              <div className="gopd-total-body">
                <div className="gopd-total-fields">
                  {!isComplementary && (
                    <div className="gopd-total-row">
                      <span className="gopd-total-lbl">Discount</span>
                      <div className="gopd-discount-wrap">
                        <input
                          className="gopd-total-inp"
                          type="number"
                          min={0}
                          max={discountType === 'percent' ? 100 : undefined}
                          value={discount}
                          onChange={e => setDiscount(e.target.value)}
                          placeholder="0"
                        />
                        <div className="gopd-discount-toggle">
                          <button
                            className={`gopd-disc-btn ${discountType === 'amount' ? 'gopd-disc-btn--active' : ''}`}
                            onClick={() => { setDiscountType('amount'); setDiscount(''); }}
                            type="button"
                          >PKR</button>
                          <button
                            className={`gopd-disc-btn ${discountType === 'percent' ? 'gopd-disc-btn--active' : ''}`}
                            onClick={() => { setDiscountType('percent'); setDiscount(''); }}
                            type="button"
                          >%</button>
                        </div>
                      </div>
                      {discountType === 'percent' && discount && (
                        <span className="gopd-disc-calc">= {discountAmt}</span>
                      )}
                    </div>
                  )}
                  <div className="gopd-total-row">
                    <span className="gopd-total-lbl">Receive</span>
                    <input className="gopd-total-inp" value={receive} onChange={e => setReceive(e.target.value)} disabled={isComplementary || isPanel || isAdjustPayment} />
                  </div>
                  <div className="gopd-total-row">
                    <span className="gopd-total-lbl">Refund</span>
                    <span className="gopd-refund-val">{refundAmt > 0 ? refundAmt : '–'}</span>
                  </div>
                  <div className="gopd-total-row">
                    <span className="gopd-total-lbl">Balance</span>
                    <span className="gopd-balance-val" style={{ color: balanceAmt > 0 ? '#dc2626' : '#16a34a', fontWeight: 700 }}>
                      {balanceAmt > 0 ? balanceAmt : '–'}
                    </span>
                  </div>
                </div>
                <div className="gopd-total-amount">
                  {isComplementary ? (
                    <span style={{ color: '#16a34a', fontSize: '0.78rem', fontWeight: 700 }}>Complementary</span>
                  ) : (
                    <>
                      {discountAmt > 0 && <div style={{ fontSize: '0.7rem', color: '#94a3b8', textDecoration: 'line-through' }}>{grossAmount}</div>}
                      {grandTotal}
                      {ccCharge > 0 && (
                        <div style={{ fontSize: '0.7rem', color: '#2563eb', fontWeight: 600 }}>
                          + CC {ccPercentage}% = {ccCharge}
                        </div>
                      )}
                      {!ccCharge && isCcMethod && ccMinAmount > 0 && (
                        <div style={{ fontSize: '0.65rem', color: '#94a3b8', fontWeight: 500 }}>
                          CC {ccPercentage}% not applied (min Rs.{ccMinAmount})
                        </div>
                      )}
                    </>
                  )}
                </div>
                <PrintStatus />
                <div className="gopd-action-btns">
                  <button
                    className="gopd-print-btn" data-enter-submit onClick={() => handleSaveAndPrint(false)} disabled={busy}
                    title="Save + A6 slip · Ctrl+Enter = Save & Print from anywhere · Esc = close popup"
                  >
                    <Printer size={16} />
                    {busy ? 'Please wait...' : 'Save & Print'}
                  </button>
                  <button
                    className="gopd-print-btn gopd-print-btn--thermal" onClick={() => handleSaveAndPrint(true)} disabled={busy}
                    title="Save + thermal (80mm) slip"
                  >
                    <Printer size={16} />
                    {busy ? 'Please wait...' : 'Thermal & Save'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

    </>
  );
}
