import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Printer, Save, Search, X, User, Building2 } from 'lucide-react';
import toast from 'react-hot-toast';
import JsBarcode from 'jsbarcode';
import { useClinicStore } from '../../store/useClinicStore';
import { useAuthStore } from '../../store/useAuthStore';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { panelRelation } from './panelRelation';
import { panelPatient } from './panelPatientName';
import { buildAdmissionFormPrintHtml } from './admissionFormPrintUtils';
import { buildAdmissionDepositSlipHtml } from './admissionDepositSlip';
import AdmissionPrintViewer from './AdmissionPrintViewer';
import { validatePhoneNo, validateAge, validateAdmissionNo } from './opdValidation';
import { handleSlipKeys } from '../../utils/keyboardNav';
import './Admission.scss';
import './Antenatal.scss';
import { openPrintWindow } from '../../utils/printRelay';
import { useShallow } from 'zustand/react/shallow';
import BackDateField, { isSuperAdminUser } from '../../components/clinic/BackDateField';
import { canAdmin } from '../../utils/permissions';
import AutoNumberField from '../../components/clinic/AutoNumberField';
import { API_BASE_URL } from '../../config';
import { fullPatientName, moveTitleOutOfName } from '../../utils/patientName';
import { ADMISSION_CATEGORIES as CATEGORIES } from './admissionCategories';
import { arrivedSlipsNotes } from '../../utils/pharmacyMoveNote';
import { chooseOpdBillClearOnSave } from '../../utils/opdBillClear';

// Panel OPD visits the server put on this admission's bill (the ones ticked
// in the OPD Visits popup), and the slips it left off, with why.
function showArrivedSlips(arrived) {
  arrivedSlipsNotes(arrived).forEach((n) => toast(n.text, { icon: n.warn ? '⚠️' : 'ℹ️', duration: 9000 }));
}

function fullName(emp) {
  return [emp.firstName, emp.middleName, emp.lastName].filter(Boolean).join(' ');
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
        <div className="ant-modal ant-modal--panel" onMouseDown={e => e.stopPropagation()}>
          <div className="ant-modal-header">
            <div className="ant-modal-title"><User size={16}/> Select Patient</div>
            <button className="ant-modal-close" onClick={onClose}><X size={16}/></button>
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
      <div className="ant-modal" onMouseDown={e => e.stopPropagation()}>
        <div className="ant-modal-header">
          <div className="ant-modal-title"><User size={16}/> Select Employee</div>
          <button className="ant-modal-close" onClick={onClose}><X size={16}/></button>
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

// ── Arrived Slip Lookup Modal ──────────────────────────────────────────────────
// Search recent OPD visits by patient name or phone and pick one — instead of
// having to already know the exact slip serial number.
function ArrivedSlipModal({ onSelect, onClose, searchOpdVisitsForAdmission }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const handleSearch = useCallback((val) => {
    setQ(val);
    clearTimeout(timer.current);
    if (!val.trim()) { setResults([]); return; }
    timer.current = setTimeout(async () => {
      setLoading(true);
      try { setResults((await searchOpdVisitsForAdmission(val)) || []); }
      catch { setResults([]); }
      finally { setLoading(false); }
    }, 300);
  }, [searchOpdVisitsForAdmission]);

  return (
    <div className="ant-modal-overlay" onMouseDown={onClose}>
      <div className="ant-modal ant-modal--wide" onMouseDown={e => e.stopPropagation()}>
        <div className="ant-modal-header">
          <div className="ant-modal-title"><Search size={16}/> Find Arrived Slip</div>
          <button className="ant-modal-close" onClick={onClose}><X size={16}/></button>
        </div>
        <div className="ant-modal-search">
          <Search size={14} className="ant-modal-search-icon"/>
          <input ref={inputRef} placeholder="Search by patient name, phone, MR # or Slip #..." value={q} onChange={e => handleSearch(e.target.value)}/>
          {loading && <span className="ant-spinner"/>}
        </div>
        <div className="ant-modal-body">
          {results.length === 0 && !loading && (
            <div className="ant-modal-empty">{q.trim() ? 'No matching OPD slips found' : 'Type patient name or phone to search'}</div>
          )}
          {results.length > 0 && (
            <table className="ant-modal-table ant-modal-table--slip">
              <thead><tr><th>Slip #</th><th>Patient</th><th>Department</th><th>Phone</th><th>Date</th></tr></thead>
              <tbody>
                {results.map(r => (
                  <tr key={r.serialNo} onClick={() => onSelect(r)}>
                    <td>{r.serialNo}</td>
                    <td>{fullPatientName(r.patientType, r.patientName)}</td>
                    <td>{r.department || '–'}</td>
                    <td>{r.phoneNo || '–'}</td>
                    <td>{r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '–'}</td>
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
    // Title in the Title dropdown, not inside the name (owner, 2026-12-05).
    const who = panelPatient(dep || selEmp);
    onSelect({
      panelCompanyId:   Number(companyId),
      panelEmployeeId:  Number(employeeId),
      panelDependentId: dep?.id || null,
      patientName:      who.patientName,
      patientTitle:     who.patientTitle,
      gender:           who.gender,
      checkGender:      who.checkGender,
      panelLabel:       `${panelCompanies.find(c => c.id === Number(companyId))?.code} / ${selEmp.empCode}${dep ? ` / ${dep.code}` : ''}`,
      employeeName:     selEmp.name,
      isSelf:           !dep,
      dependentRelation: dep?.relation || '',
    });
  }

  return (
    <div className="ant-modal-overlay" onMouseDown={onClose}>
      <div className="ant-modal ant-modal--panel" onMouseDown={e => e.stopPropagation()}>
        <div className="ant-modal-header">
          <div className="ant-modal-title"><Building2 size={16}/> Select Panel</div>
          <button className="ant-modal-close" onClick={onClose}><X size={16}/></button>
        </div>
        {loading ? <div className="ant-modal-empty" style={{ padding: '2rem' }}>Loading...</div> : (
          <div className="ant-panel-body">
            <div className="ant-panel-field">
              <label>Company</label>
              <SearchableSelect
                options={panelCompanies.filter(c => c.status === 'active')}
                value={companyId}
                onChange={val => { setCompanyId(val); setEmployeeId(''); setDependentIdx(''); }}
                placeholder="— Select Company —"
                getLabel={c => `${c.code} — ${c.name}`}
                getKey={c => c.id}
              />
            </div>
            <div className="ant-panel-field">
              <label>Employee</label>
              <SearchableSelect
                options={companyEmps}
                value={employeeId}
                onChange={val => { setEmployeeId(val); setDependentIdx(''); }}
                placeholder={companyId ? '— Select Employee —' : '— Select Company First —'}
                getLabel={e => `${e.empCode} — ${fullPatientName(e.title, e.name)}`}
                getKey={e => e.id}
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

const API = `${API_BASE_URL}/api/clinic`;

const PAYMENT_TYPE_MAP = {
  'cash':    'private',
  'Cash':    'private',
  'staff':   'staff',
  'Staff':   'staff',
  'panel':   'panel',
  'Panel':   'panel',
  'cc':      'cc',
  'CC':      'cc',
  'Complem.':'complementary',
  'complem.':'complementary',
  'jazzcash':'private',
  'JazzCash':'private',
};

// ── Constants ──────────────────────────────────────────────────────────────────
const TITLES = ['Mr', 'Ms', 'Mrs', 'Master', 'Baby'];
// Picking the title sets Sex (owner, 2026-10-21): Mr / Master → Male, every
// other title → Female; Sex can still be changed by hand afterwards.
const genderForTitle = (t) => (t === 'Mr' || t === 'Master' ? 'male' : 'female');
const RELATION_TYPES = ['W/o', 'S/o', 'D/o', 'M/o', 'F/o', 'Self'];

// Patient Category list: admissionCategories.js (shared with Admission Adjustment).
// No advance at admission (owner, 2026-12-09): Panel — the company pays later;
// Staff and Compl. — they pay nothing. Advance stays 0 and its box is locked,
// so nobody types a fake Rs. 1 just to get past the minimum. Handover counts
// Private advance only, so nothing changes there.
const NO_ADVANCE_CATEGORIES = ['panel', 'staff', 'complementary'];

const EMPTY = {
  serialNo: '',
  admissionNo: '',
  mrNo: '',
  arrivedSlipNo: '',
  patientTitle: 'Mr',
  patientCategory: 'private',
  patientName: '',
  relationType: 'W/o',
  relationName: '',
  ageYears: '',
  ageMonths: '',
  ageDays: '',
  gender: 'male',
  address: '',
  phoneNo: '',
  arrivedUnderRmo: '',
  consultantId: '',
  referredBy: '',
  authorityLetter: false,
  responsibleParty: '',
  previousAdmission: '',
  advancePayment: '',
  roomCategoryId: '',
  bedId: '',
  surgery: null, // General Admission / Surgery — must be picked
  surgeryTypeId: '',
  referralPatient: 'no',
  referralNote: '',
  antenatal: false,
  antenatalNo: '',
  employeeId: null,
  panelCompanyId: null,
  panelEmployeeId: null,
  panelDependentId: null,
  panelLabel: '',
};

// Every field is required except Referred By and Previous Admission.
// Age/Phone reuse the same rules as the OPD slips (opdValidation.js) for
// consistent messaging across the app.
// Panel is picked by hand, with its company, so a looked-up record doesn't undo
// it: old Excel slips carry no category (they come back as 'private'), and a
// cash OPD slip can still lead to a panel admission.
function categoryAfterLookup(current, found) {
  return current === 'panel' ? 'panel' : found || current;
}

function validateAdmissionForm(form) {
  const required = [
    ['mrNo', 'MR #'],
    ['arrivedSlipNo', 'Arrived Slip #'],
    ['address', 'Address'],
    ['arrivedUnderRmo', 'Arrived under RMO'],
    ['consultantId', 'Consultant'],
    ['responsibleParty', 'Responsible Party'],
    ['roomCategoryId', 'Ward (Room Category)'],
    ['bedId', 'Bed #'],
  ];
  for (const [key, label] of required) {
    if (!String(form[key] || '').trim()) return `${label} is required`;
  }

  // Blank Admission # = the server gives the next one (auto numbering) — only
  // a typed one is checked (owner's server, 2026-11-27: every admission
  // stopped at "Admission # is required").
  const admissionNoErr = String(form.admissionNo || '').trim() ? validateAdmissionNo(form.admissionNo) : null;
  if (admissionNoErr) return admissionNoErr;

  const phoneErr = validatePhoneNo(form.phoneNo);
  if (phoneErr) return phoneErr;

  const ageErr = validateAge(form.ageYears, form.ageMonths, form.ageDays);
  if (ageErr) return ageErr;

  // Panel / Staff / Compl. never pay an advance — 0 is correct, not a missing
  // value (NO_ADVANCE_CATEGORIES). Every other category still requires a real advance.
  if (!NO_ADVANCE_CATEGORIES.includes(form.patientCategory)) {
    if (form.advancePayment === '' || form.advancePayment == null || Number(form.advancePayment) < 1) {
      return 'Advance Payment must be at least Rs. 1';
    }
  }

  if (form.surgery == null) return 'Select General Admission or Surgery';
  if (form.surgery && !form.surgeryTypeId) return 'Select the Surgery Type';
  if (form.referralPatient === 'yes' && !form.referralNote.trim()) return 'Enter a referral note (referred by name/hospital)';
  if (form.antenatal && !form.antenatalNo.trim()) return 'Enter the Antenatal number';

  return null;
}

// "Arrived under RMO" ke liye doctors list ko unki Staff Category se RMO
// tak narrow karna — SurgeryInformation.jsx me already isi tarah ka matching
// use ho raha hai (category name me "rmo" substring dhoondhna, punctuation/
// case ignore karke), yahan wahi convention follow kiya hai taky dono
// screens same Doctor Parameters data ko ek hi tarah samjhein.
function normCat(s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); }

// ── Main Component ─────────────────────────────────────────────────────────────
export default function Admission() {
  const {
    doctors, fetchDoctors,
    roomCategories, fetchRoomCategories,
    surgeryTypes, fetchSurgeryTypes,
    searchEmployees,
    fetchOpdPatientByMrNo,
    fetchOpdVisitBySerial,
    searchOpdVisitsForAdmission,
    fetchAvailableBeds,
    fetchNextSerialNo,
    createAdmission,
    fetchArrivedPanelVisit,
    checkAdmissionNoDuplicate,
  } = useClinicStore(useShallow((s) => ({ doctors: s.doctors, fetchDoctors: s.fetchDoctors, roomCategories: s.roomCategories, fetchRoomCategories: s.fetchRoomCategories, surgeryTypes: s.surgeryTypes, fetchSurgeryTypes: s.fetchSurgeryTypes, searchEmployees: s.searchEmployees, fetchOpdPatientByMrNo: s.fetchOpdPatientByMrNo, fetchOpdVisitBySerial: s.fetchOpdVisitBySerial, searchOpdVisitsForAdmission: s.searchOpdVisitsForAdmission, fetchAvailableBeds: s.fetchAvailableBeds, fetchNextSerialNo: s.fetchNextSerialNo, createAdmission: s.createAdmission, checkAdmissionNoDuplicate: s.checkAdmissionNoDuplicate, fetchArrivedPanelVisit: s.fetchArrivedPanelVisit })));
  const { user } = useAuthStore();
  const printedBy = user?.name || user?.username || user?.email || '';

  const [form, setForm] = useState(EMPTY);
  const [numKey, setNumKey] = useState(0); // bumps after a save — the auto Slip # / Admission # fields show the next numbers
  const [availableBeds, setAvailableBeds] = useState([]);
  const [saving, setSaving] = useState(false);
  // OPD Visits popup on save (owner, 2026-12-28): { rows, resolve }.
  const pickingRef = useRef(false); // one check at a time (double-click on Save)

  // Panel file (owner, 2027-01-02): the save brings only the Arrived Slip #'s
  // visit — its parent + child slips (tests, X-ray, ultrasound …) and both
  // stores' medicine — and only when it is of the admission's own day; an
  // older visit comes with Panels → Transaction → Slip Transfer (the server
  // says so after the save). An open OPD Bill with entries on that visit is
  // cleared only if the staff confirm here. Resolves { slipNos,
  // clearOpdBillIds } (empty = nothing to bring), null = don't save.
  async function pickPanelVisits() {
    const none = { slipNos: [], clearOpdBillIds: [] };
    const arrivedNo = String(form.arrivedSlipNo || '').trim();
    if (form.patientCategory !== 'panel' || !arrivedNo) return none;
    if (pickingRef.current) return null;
    pickingRef.current = true;
    try {
      let info;
      try {
        info = await fetchArrivedPanelVisit(form);
      } catch (err) {
        // The server still checks on save; an OPD Bill with entries then keeps the visit.
        toast.error(`The Arrived Slip's visit could not be checked (${err.message})`, { duration: 6000 });
        return { slipNos: [arrivedNo], clearOpdBillIds: [] };
      }
      const row = info?.row;
      if (!row) return none;
      const bills = info.sameDay && row.status === 'ok' ? (row.opdBillEntries || []) : [];
      if (!bills.length) return { slipNos: [row.parentSlipNo || arrivedNo], clearOpdBillIds: [] };
      const choice = await chooseOpdBillClearOnSave(bills);
      if (choice === 'clear') return { slipNos: [row.parentSlipNo], clearOpdBillIds: bills.map((b) => b.billId) };
      if (choice === 'skip') return none;
      return null;
    } finally {
      pickingRef.current = false;
    }
  }
  // After save: the deposit slip (A6) + Admission Form (A4) viewer.
  const [printViewer, setPrintViewer] = useState(null);
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [showPanelModal, setShowPanelModal] = useState(false);
  const [showArrivedSlipModal, setShowArrivedSlipModal] = useState(false);
  const [admissionNoDup, setAdmissionNoDup] = useState(null); // { patientName } | null
  const [reprintReady, setReprintReady] = useState(false);
  // Saved admission data for the reprinted Admission Form (see
  // getAdmissionFormPrintData) — creator, admit time, room, shifts, payments.
  const [reprintRecord, setReprintRecord] = useState(null);
  const [barcodeDataUrl, setBarcodeDataUrl] = useState('');
  const mrRef = useRef(null);
  const [searchParams] = useSearchParams();

  // Doctor Parameters me jis doctor ki Staff Category ke naam me "rmo"
  // aata ho, wahi is dropdown me dikhta hai.
  const rmoDoctors = useMemo(
    () => doctors.filter(d => d.status === 'active' && normCat(d.staffCategory?.name).includes('rmo')),
    [doctors]
  );

  useEffect(() => {
    fetchDoctors();
    fetchRoomCategories();
    fetchSurgeryTypes();
    // Serial No auto-fill temporarily disabled (2026-09) — staff are typing
    // it in manually to match the legacy system's numbering while the two
    // systems' sequences are out of sync. Logic kept, not deleted — re-enable
    // this line once legacy and new system are back on the same numbering.
    // fetchNextSerialNo().then(s => setForm(f => ({ ...f, serialNo: s }))).catch(() => {});
    mrRef.current?.focus();
  }, [fetchDoctors, fetchRoomCategories, fetchSurgeryTypes, fetchNextSerialNo]);

  // Barcode on the printed form encodes the Admission # zero-padded to 8 digits
  // (matches the legacy paper form's "*00175640*" style Code 39 barcode).
  useEffect(() => {
    const admNo = form.admissionNo?.trim();
    if (!admNo) { setBarcodeDataUrl(''); return; }
    try {
      const canvas = document.createElement('canvas');
      JsBarcode(canvas, admNo.padStart(8, '0'), { format: 'CODE39', width: 1.5, height: 32, displayValue: true, fontSize: 10, margin: 2 });
      setBarcodeDataUrl(canvas.toDataURL('image/png'));
    } catch {
      setBarcodeDataUrl('');
    }
  }, [form.admissionNo]);

  // Real-time "this admission # is already used" warning as the user types —
  // createAdmission itself also rejects the duplicate at save time, this is
  // just the early heads-up so staff don't fill the whole form first.
  useEffect(() => {
    const no = form.admissionNo?.trim();
    if (!no) { setAdmissionNoDup(null); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await checkAdmissionNoDuplicate(no);
        if (!cancelled) setAdmissionNoDup(res?.exists ? { patientName: res.patientName } : null);
      } catch {
        if (!cancelled) setAdmissionNoDup(null);
      }
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [form.admissionNo, checkAdmissionNoDuplicate]);

  // Reprint (Report > Reprint > Admission): reload an existing admission by its
  // number and print it — does NOT call createAdmission, so no duplicate record.
  useEffect(() => {
    const reprintNo = searchParams.get('reprintNo');
    if (!reprintNo) return;
    (async () => {
      try {
        const res = await fetch(`${API}/admission/by-number/${encodeURIComponent(reprintNo)}`);
        const json = await res.json();
        if (!res.ok) { toast.error(json.message || 'Admission not found'); return; }
        const rec = json.data;
        setForm(f => ({
          ...f,
          serialNo:          rec.serialNo || '',
          admissionNo:       rec.admissionNo || '',
          mrNo:              rec.mrNo != null ? String(rec.mrNo) : '',
          arrivedSlipNo:     rec.arrivedSlipNo || '',
          patientTitle:      rec.patientTitle || 'Mr',
          patientCategory:   rec.patientCategory || 'private',
          patientName:       rec.patientName || '',
          relationType:      rec.relationType || 'W/o',
          relationName:      rec.relationName || '',
          ageYears:          rec.ageYears != null ? String(rec.ageYears) : '',
          ageMonths:         rec.ageMonths != null ? String(rec.ageMonths) : '',
          ageDays:           rec.ageDays != null ? String(rec.ageDays) : '',
          gender:            rec.gender || 'male',
          address:           rec.address || '',
          phoneNo:           rec.phoneNo || '',
          arrivedUnderRmo:   rec.arrivedUnderRmo || '',
          consultantId:      rec.consultantId != null ? String(rec.consultantId) : '',
          referredBy:        rec.referredBy || '',
          authorityLetter:   !!rec.authorityLetter,
          responsibleParty:  rec.responsibleParty || '',
          previousAdmission: rec.previousAdmission || '',
          advancePayment:    rec.advancePayment != null ? String(rec.advancePayment) : '',
          roomCategoryId:    rec.roomCategoryId != null ? String(rec.roomCategoryId) : '',
          bedId:             rec.bedId != null ? String(rec.bedId) : '',
          surgery:           !!rec.surgery,
          surgeryTypeId:     rec.surgeryTypeId != null ? String(rec.surgeryTypeId) : '',
          referralPatient:   rec.referralPatient ? 'yes' : 'no',
          referralNote:      rec.referralNote || '',
          antenatal:         !!rec.antenatal,
          antenatalNo:       rec.antenatalNo || '',
        }));
        if (rec.roomCategoryId) {
          try { setAvailableBeds(await fetchAvailableBeds(rec.roomCategoryId)); } catch { /* ignore */ }
        }
        try {
          const pr = await fetch(`${API}/admission/form-print/by-number/${encodeURIComponent(reprintNo)}`);
          const pj = await pr.json();
          setReprintRecord(pr.ok ? pj.data : null);
        } catch { setReprintRecord(null); }
        setReprintReady(true);
      } catch {
        toast.error('Admission reprint lookup failed');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (!reprintReady) return;
    const t = setTimeout(() => {
      const w = openPrintWindow('width=900,height=1000');
      const html = buildAdmissionFormPrintHtml({ form, doctors, roomCategories, availableBeds, isDuplicate: true, barcodeDataUrl, record: reprintRecord || {}, printedBy });
      w.document.write(html);
      w.document.close();
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reprintReady]);

  function set(field, value) {
    setForm(f => ({ ...f, [field]: value }));
  }

  function handleCategoryChange(v) {
    if (v === 'staff') {
      setForm(f => ({ ...f, patientCategory: v, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '', advancePayment: '0' }));
      setShowEmpModal(true);
    } else if (v === 'panel') {
      // Panel company pays later, so nothing is ever collected as an advance
      // at admission time — force 0 here instead of letting the Rs. 1 minimum
      // force staff to type a fake amount just to get past validation.
      setForm(f => ({ ...f, patientCategory: v, employeeId: null, advancePayment: '0' }));
      setShowPanelModal(true);
    } else {
      setForm(f => ({
        ...f, patientCategory: v, employeeId: null, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '',
        ...(v === 'complementary' ? { advancePayment: '0' } : {}),
      }));
    }
  }

  function handleEmpSelect({ emp, dependent }) {
    const patientName = dependent ? dependent.name : fullName(emp);
    setForm(f => ({ ...f, employeeId: emp.id, patientName, phoneNo: emp.phone || f.phoneNo }));
    setShowEmpModal(false);
  }

  function handlePanelSelect({ panelCompanyId, panelEmployeeId, panelDependentId, patientName, patientTitle, gender, checkGender, panelLabel, ...pick }) {
    setForm(f => ({ ...f, panelCompanyId, panelEmployeeId, panelDependentId, patientName, panelLabel, ...panelRelation(pick, f.relationType), ...(patientTitle ? { patientTitle } : {}), ...(gender ? { gender } : {}) }));
    setShowPanelModal(false);
    // "Baby" doesn't say boy or girl, and panel records mostly keep "male".
    if (checkGender) toast(`Baby — check the Sex (panel record: ${gender === 'female' ? 'Female' : 'Male'})`, { icon: '⚠️', duration: 6000 });
  }

  async function handleAdmissionLookup() {
    const admitNo = form.admissionNo?.trim();
    if (!admitNo) return;
    try {
      const res = await fetch(`${API}/patient-visits/by-admit/${admitNo}`);
      if (!res.ok) { toast.error('No patient found with this Admission #'); return; }
      const json = await res.json();
      const rec = json.data;
      const category = PAYMENT_TYPE_MAP[rec.paymentType] || 'private';
      const matchedDoctor = doctors.find(
        d => d.name?.toLowerCase() === rec.doctor?.toLowerCase()
      );
      setForm(f => ({
        ...f,
        patientName:     rec.patientName     || f.patientName,
        patientCategory: categoryAfterLookup(f.patientCategory, category),
        consultantId:    matchedDoctor ? String(matchedDoctor.id) : f.consultantId,
      }));
      toast.success('Patient data loaded from visit record');
    } catch {
      toast.error('Lookup failed');
    }
  }

  async function handleMrLookup() {
    const mrNo = form.mrNo?.trim();
    if (!mrNo) return;
    try {
      const rec = await fetchOpdPatientByMrNo(mrNo);
      setForm(f => ({
        ...f,
        arrivedSlipNo:    rec.serialNo       || f.arrivedSlipNo,
        patientName:      rec.patientName    || f.patientName,
        ageYears:         rec.age != null       ? String(rec.age)       : f.ageYears,
        ageMonths:        rec.ageMonths != null  ? String(rec.ageMonths) : f.ageMonths,
        ageDays:          rec.ageDays != null    ? String(rec.ageDays)   : f.ageDays,
        gender:           rec.gender         || f.gender,
        phoneNo:          rec.phoneNo        || f.phoneNo,
        referredBy:       rec.referredBy     || f.referredBy,
        patientCategory:  categoryAfterLookup(f.patientCategory, rec.patientCategory),
        employeeId:       rec.employeeId     || f.employeeId,
        panelCompanyId:   rec.panelCompanyId  || f.panelCompanyId,
        panelEmployeeId:  rec.panelEmployeeId || f.panelEmployeeId,
        panelDependentId: rec.panelDependentId || f.panelDependentId,
        panelLabel:       rec.panelLabel      || f.panelLabel,
      }));
    } catch {
      toast.error('No patient found with this MR number');
    }
  }

  // Shared by both the typed-serial lookup and the search modal's row click —
  // fills the form from whatever OPD visit record was resolved.
  function applyArrivedSlip(rec, serialNo) {
    setForm(f => ({
      ...f,
      arrivedSlipNo:    serialNo || rec.serialNo || f.arrivedSlipNo,
      mrNo:             rec.mrNo != null ? String(rec.mrNo) : f.mrNo,
      patientName:      rec.patientName   || f.patientName,
      ageYears:         rec.age != null       ? String(rec.age)       : f.ageYears,
      ageMonths:        rec.ageMonths != null  ? String(rec.ageMonths) : f.ageMonths,
      ageDays:          rec.ageDays != null    ? String(rec.ageDays)   : f.ageDays,
      gender:           rec.gender        || f.gender,
      phoneNo:          rec.phoneNo       || f.phoneNo,
      referredBy:       rec.referredBy    || f.referredBy,
      patientCategory:  categoryAfterLookup(f.patientCategory, rec.patientCategory),
      employeeId:       rec.employeeId     || f.employeeId,
      panelCompanyId:   rec.panelCompanyId  || f.panelCompanyId,
      panelEmployeeId:  rec.panelEmployeeId || f.panelEmployeeId,
      panelDependentId: rec.panelDependentId || f.panelDependentId,
      panelLabel:       rec.panelLabel      || f.panelLabel,
      // Slip pe SIRF EK doctor attached tha tw backend uski Staff Category
      // dekh ke bata deta hai RMO tha ya Consultant (dono ek sath kabhi
      // nahi aate) — jo mila wahi field fill hoti hai, doosri khaali hi
      // rehti hai taky user khud select kar sake. 0 ya 2+ doctors (jaisa
      // Laboratory/Ultrasound slips) attached hon tw dono null aate hain —
      // is case me kuch bhi nahi badalte.
      arrivedUnderRmo:  rec.arrivedUnderRmo || f.arrivedUnderRmo,
      consultantId:     rec.arrivedConsultantId != null ? String(rec.arrivedConsultantId) : f.consultantId,
    }));
  }

  async function handleSlipLookup() {
    const slip = form.arrivedSlipNo?.trim();
    if (!slip) return;
    try {
      const rec = await fetchOpdVisitBySerial(slip);
      applyArrivedSlip(rec, slip);
    } catch {
      toast.error('No OPD visit found with this slip number');
    }
  }

  function handleArrivedSlipSelect(rec) {
    applyArrivedSlip(rec, rec.serialNo);
    setShowArrivedSlipModal(false);
  }

  async function handleRoomChange(roomCategoryId) {
    setForm(f => ({ ...f, roomCategoryId, bedId: '' }));
    if (!roomCategoryId) { setAvailableBeds([]); return; }
    try {
      const beds = await fetchAvailableBeds(roomCategoryId);
      setAvailableBeds(beds);
    } catch {
      setAvailableBeds([]);
    }
  }

  // Escape (advanced keyboard mode) — back out of whichever lookup/confirm
  // popup happens to be open, without the user needing to know which one.
  function closeAllPopups() {
    setShowEmpModal(false);
    setShowPanelModal(false);
    setShowArrivedSlipModal(false);
  }

  async function handleSave() {
    // Blank Admission # = the server gives the next one (auto numbering);
    // only the Super Admin can type one.
    const admissionNoErr = form.admissionNo.trim() ? validateAdmissionNo(form.admissionNo) : null;
    if (admissionNoErr) return toast.error(admissionNoErr);
    if (admissionNoDup) return toast.error(`Admission # ${form.admissionNo.trim()} already exists (Patient: ${admissionNoDup.patientName})`);
    if (!form.patientName.trim()) return toast.error('Patient Name is required');
    const formErr = validateAdmissionForm(form);
    if (formErr) return toast.error(formErr);
    const picked = await pickPanelVisits();
    if (picked === null) return; // Cancel on the OPD Bill entries confirm — nothing saved
    setSaving(true);
    try {
      const created = await createAdmission({ ...form, linkVisitSlips: picked.slipNos, clearOpdBillIds: picked.clearOpdBillIds, referralPatient: form.referralPatient === 'yes', createdByUserId: user?.id ?? null, createdByName: printedBy });
      toast.success('Admission saved successfully');
      showArrivedSlips(created?.arrivedSlips);
      setNumKey((k) => k + 1);
      setForm(EMPTY);
      setAvailableBeds([]);
      // Serial No auto-fill temporarily disabled — see note above.
      // fetchNextSerialNo().then(s => setForm(f => ({ ...f, serialNo: s }))).catch(() => {});
    } catch (err) {
      toast.error(err.message || 'Failed to save admission');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndPrint() {
    // Blank Admission # = the server gives the next one (auto numbering);
    // only the Super Admin can type one.
    const admissionNoErr = form.admissionNo.trim() ? validateAdmissionNo(form.admissionNo) : null;
    if (admissionNoErr) return toast.error(admissionNoErr);
    if (admissionNoDup) return toast.error(`Admission # ${form.admissionNo.trim()} already exists (Patient: ${admissionNoDup.patientName})`);
    if (!form.patientName.trim()) return toast.error('Patient Name is required');
    const formErr = validateAdmissionForm(form);
    if (formErr) return toast.error(formErr);
    const picked = await pickPanelVisits();
    if (picked === null) return; // Cancel on the OPD Bill entries confirm — nothing saved
    setSaving(true);
    try {
      const created = await createAdmission({ ...form, linkVisitSlips: picked.slipNos, clearOpdBillIds: picked.clearOpdBillIds, referralPatient: form.referralPatient === 'yes', createdByUserId: user?.id ?? null, createdByName: printedBy });
      toast.success('Admission saved');
      showArrivedSlips(created?.arrivedSlips);
      setNumKey((k) => k + 1);
      // The numbers the server gave on save (auto numbering) go on the prints.
      const savedForm = { ...form, admissionNo: created.admissionNo || form.admissionNo, serialNo: created.serialNo || form.serialNo };
      let savedBarcode = barcodeDataUrl;
      if (savedForm.admissionNo && savedForm.admissionNo !== form.admissionNo) {
        try {
          const canvas = document.createElement('canvas');
          JsBarcode(canvas, String(savedForm.admissionNo).padStart(8, '0'), { format: 'CODE39', width: 1.5, height: 32, displayValue: true, fontSize: 10, margin: 2 });
          savedBarcode = canvas.toDataURL('image/png');
        } catch { savedBarcode = ''; }
      }

      // Deposit slip (A6, OPD slip design — even when the advance is 0) and
      // the Admission Form open together in the print viewer; each prints on
      // its own from there (owner, 2026-12-02). The advance itself is not a
      // separate payment row (it counts once via ClinicAdmission.advancePayment
      // in Revenue Dashboard / Patients List — a duplicate row would double it).
      const consultant = doctors.find((d) => String(d.id) === String(form.consultantId)) || null;
      const slipHtml = buildAdmissionDepositSlipHtml({ created, form: savedForm, consultant, printedBy });
      // Just saved — the user printing IS the one who generated it; the only
      // payment so far is the advance, under its own Slip #.
      const advAmt = parseFloat(form.advancePayment || 0) || 0;
      let record = {
        admittedAt: created.createdAt || new Date(),
        admittedBy: created.createdByName || printedBy,
        // The admission's own line, even at 0, as the old form (owner, 2026-12-21).
        payments: [{ date: created.createdAt || new Date(), amount: advAmt, slipNo: created.serialNo || form.serialNo || '' }],
      };
      // The saved file's print data, same as a reprint: a panel file's company
      // (Referred By) and employee code (Responsible Party). If it can't be read,
      // the form prints from what was just saved.
      try {
        const pr = await fetch(`${API}/admission/form-print/by-number/${encodeURIComponent(savedForm.admissionNo)}`);
        if (pr.ok) record = { ...record, ...((await pr.json()).data || {}) };
      } catch { /* prints from the local record */ }
      const admissionHtml = buildAdmissionFormPrintHtml({ form: savedForm, doctors, roomCategories, availableBeds, isDuplicate: false, barcodeDataUrl: savedBarcode, record, printedBy });
      setPrintViewer({
        title: `Admission # ${savedForm.admissionNo || ''} — ${savedForm.patientName || ''}`,
        docs: [
          { key: 'slip', label: 'Deposit Slip (A6)', short: 'Slip', size: 'a6', html: slipHtml },
          { key: 'form', label: 'Admission Form (A4)', short: 'Form', size: 'a4', html: admissionHtml },
        ],
      });

      setForm(EMPTY);
      setAvailableBeds([]);
      // Serial No auto-fill temporarily disabled — see note above.
      // fetchNextSerialNo().then(s => setForm(f => ({ ...f, serialNo: s }))).catch(() => {});
    } catch (err) {
      toast.error(err.message || 'Failed to save admission');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {printViewer && (
        <AdmissionPrintViewer title={printViewer.title} docs={printViewer.docs} onClose={() => setPrintViewer(null)} />
      )}
      {showEmpModal && (
        <EmployeeModal searchEmployees={searchEmployees} onSelect={handleEmpSelect} onClose={() => setShowEmpModal(false)} />
      )}
      {showPanelModal && (
        <PanelModal onSelect={handlePanelSelect} onClose={() => setShowPanelModal(false)} />
      )}
      {showArrivedSlipModal && (
        <ArrivedSlipModal
          searchOpdVisitsForAdmission={searchOpdVisitsForAdmission}
          onSelect={handleArrivedSlipSelect}
          onClose={() => setShowArrivedSlipModal(false)}
        />
      )}

      <div className="adm-page" onKeyDown={(e) => handleSlipKeys(e, { onEscape: closeAllPopups })}>
        <ClinicMenuBar />

        <div className="adm-body">
          <div className="adm-header-bar">
            <span className="adm-title">Admission</span>
          </div>

          <div className="adm-form">

            {/* ── Section: Identification ── */}
            <div className="adm-section">
              <h3 className="adm-section-title">Identification</h3>

              <div className="adm-row">
                <div className="adm-field">
                  <label>Serial #</label>
                  <AutoNumberField kind="slip" value={form.serialNo} onChange={v => setForm(f => ({ ...f, serialNo: v }))} className="adm-serial-input" refreshKey={numKey} inputProps={{ type: 'text' }} />
                </div>
                <BackDateField style={{ alignSelf: 'flex-end', marginBottom: 2 }} />
                <div className="adm-field">
                  <label>Admission #</label>
                  <div className="adm-lookup-row">
                    <AutoNumberField
                      kind="admission"
                      value={form.admissionNo}
                      onChange={v => set('admissionNo', v)}
                      refreshKey={numKey}
                      inputProps={{ type: 'text', onKeyDown: e => e.key === 'Enter' && handleAdmissionLookup() }}
                    />
                    {(isSuperAdminUser(user) || canAdmin(user, 'admission-lookup')) && <button className="adm-lookup-btn" onClick={handleAdmissionLookup} title="Lookup">↵</button>}
                  </div>
                  {admissionNoDup && (
                    <span className="adm-dup-warning">
                      Admission # {form.admissionNo.trim()} already exists (Patient: {admissionNoDup.patientName})
                    </span>
                  )}
                </div>
              </div>

              <div className="adm-row">
                <div className="adm-field">
                  <label>MR #</label>
                  <div className="adm-lookup-row">
                    <input
                      ref={mrRef}
                      type="text"
                      value={form.mrNo}
                      onChange={e => set('mrNo', e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleMrLookup()}
                      placeholder="Enter MR number"
                    />
                    <button className="adm-lookup-btn" onClick={handleMrLookup} title="Lookup">↵</button>
                  </div>
                </div>
                <div className="adm-field">
                  <label>Arrived Slip #</label>
                  <div className="adm-lookup-row">
                    <input
                      type="text"
                      value={form.arrivedSlipNo}
                      onChange={e => set('arrivedSlipNo', e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleSlipLookup()}
                      placeholder="OPD or Patients List serial number"
                    />
                    <button className="adm-lookup-btn" onClick={() => setShowArrivedSlipModal(true)} title="Search arrived slips">
                      <Search size={14} />
                    </button>
                  </div>
                </div>
              </div>

              <div className="adm-row">
                <div className="adm-field adm-field--antenatal">
                  <label className="adm-check-label">
                    <input
                      type="checkbox"
                      checked={form.antenatal}
                      onChange={e => set('antenatal', e.target.checked)}
                    />
                    Antenatal #
                  </label>
                  {form.antenatal && (
                    <input
                      type="text"
                      value={form.antenatalNo}
                      onChange={e => set('antenatalNo', e.target.value)}
                      placeholder="Antenatal number"
                      className="adm-antenatal-input"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* ── Section: Patient & Admission Details ── */}
            <div className="adm-section">
              <h3 className="adm-section-title">Patient &amp; Admission Details</h3>

              <div className="adm-row adm-row--category">
                <label className="adm-category-label">Patient Category</label>
                <div className="adm-radio-group">
                  {CATEGORIES.map(c => (
                    <label key={c.value} className={`adm-radio-btn ${form.patientCategory === c.value ? 'adm-radio-btn--active' : ''}`}>
                      <input
                        type="radio"
                        name="patientCategory"
                        value={c.value}
                        checked={form.patientCategory === c.value}
                        onChange={() => handleCategoryChange(c.value)}
                      />
                      {c.label}
                    </label>
                  ))}
                </div>
                {form.panelLabel && (
                  <span className="adm-panel-badge">{form.panelLabel}</span>
                )}
              </div>

              <div className="adm-row">
                <div className="adm-field adm-field--name">
                  <label>Patient Name</label>
                  <div className="adm-name-row">
                    <select
                      value={form.patientTitle}
                      onChange={e => { const t = e.target.value; setForm(f => ({ ...f, patientTitle: t, gender: genderForTitle(t) })); }}
                      className="adm-title-select"
                    >
                      {TITLES.map(t => <option key={t} value={t}>{t}.</option>)}
                    </select>
                    <input
                      type="text"
                      value={form.patientName}
                      onChange={e => set('patientName', e.target.value)}
                      onBlur={() => setForm(f => moveTitleOutOfName(f, { options: TITLES, titleKey: 'patientTitle', genderFor: genderForTitle }))}
                      placeholder="Full name"
                      className="adm-name-input"
                    />
                  </div>
                </div>
                <div className="adm-field">
                  <label>Ward (Room Category)</label>
                  <SearchableSelect
                    options={roomCategories}
                    value={form.roomCategoryId}
                    onChange={val => handleRoomChange(val)}
                    placeholder="— Select Ward —"
                    getLabel={r => r.name}
                    getKey={r => r.id}
                  />
                </div>
              </div>

              <div className="adm-row">
                <div className="adm-field">
                  <label>Age</label>
                  <div className="adm-age-row">
                    <input type="number" min="0" value={form.ageYears}  onChange={e => set('ageYears',  e.target.value)} placeholder="Yrs" />
                    <span>Yr</span>
                    <input type="number" min="0" value={form.ageMonths} onChange={e => set('ageMonths', e.target.value)} placeholder="Mo" />
                    <span>Mo</span>
                    <input type="number" min="0" value={form.ageDays}   onChange={e => set('ageDays',   e.target.value)} placeholder="D" />
                    <span>Days</span>
                  </div>
                </div>
                <div className="adm-field">
                  <label>Bed #</label>
                  <SearchableSelect
                    options={availableBeds}
                    value={form.bedId}
                    onChange={val => set('bedId', val)}
                    placeholder="— Select Bed —"
                    getLabel={b => b.name}
                    getKey={b => b.id}
                    disabled={!form.roomCategoryId}
                  />
                  {form.roomCategoryId && availableBeds.length === 0 && (
                    <span className="adm-no-beds">No available beds</span>
                  )}
                </div>
              </div>

              <div className="adm-row">
                <div className="adm-field adm-field--name">
                  <label>Relation</label>
                  <div className="adm-name-row">
                    <select
                      value={form.relationType}
                      onChange={e => set('relationType', e.target.value)}
                      className="adm-title-select"
                    >
                      {RELATION_TYPES.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <input
                      type="text"
                      value={form.relationName}
                      onChange={e => set('relationName', e.target.value)}
                      placeholder="Name"
                      className="adm-name-input"
                      disabled={form.relationType === 'Self'}
                    />
                  </div>
                </div>
              </div>

              <div className="adm-row">
                <div className="adm-field">
                  <label>Address</label>
                  <textarea
                    value={form.address}
                    onChange={e => set('address', e.target.value)}
                    rows={3}
                    placeholder="Patient address"
                  />
                </div>
                <div className="adm-field adm-field--right-col">
                  <div className="adm-field">
                    <label>Sex</label>
                    <div className="adm-radio-group">
                      <label className={`adm-radio-btn ${form.gender === 'male' ? 'adm-radio-btn--active' : ''}`}>
                        <input type="radio" name="gender" value="male" checked={form.gender === 'male'} onChange={() => set('gender', 'male')} />
                        Male
                      </label>
                      <label className={`adm-radio-btn ${form.gender === 'female' ? 'adm-radio-btn--active' : ''}`}>
                        <input type="radio" name="gender" value="female" checked={form.gender === 'female'} onChange={() => set('gender', 'female')} />
                        Female
                      </label>
                    </div>
                  </div>
                  <div className="adm-field">
                    <label>Phone #</label>
                    <input type="text" value={form.phoneNo} onChange={e => set('phoneNo', e.target.value)} placeholder="Phone number" />
                  </div>
                  <div className="adm-field">
                    <label>Consultant</label>
                    <SearchableSelect
                      options={doctors.filter(d => d.status === 'active')}
                      value={form.consultantId}
                      onChange={val => set('consultantId', val)}
                      placeholder="— Select Consultant —"
                      getLabel={d => d.name}
                      getKey={d => d.id}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* ── Section: Referral & Care Team ── */}
            <div className="adm-section">
              <h3 className="adm-section-title">Referral &amp; Care Team</h3>

              <div className="adm-row">
                <div className="adm-field">
                  <label>Arrived under RMO</label>
                  <SearchableSelect
                    options={rmoDoctors}
                    value={form.arrivedUnderRmo}
                    onChange={val => set('arrivedUnderRmo', val)}
                    placeholder="NA - Not Applicable"
                    getLabel={d => d.name}
                    getKey={d => d.name}
                  />
                </div>
                <div className="adm-field">
                  <label>Referred By</label>
                  <input type="text" value={form.referredBy} onChange={e => set('referredBy', e.target.value)} placeholder="Referral source" />
                </div>
              </div>
            </div>

            {/* ── Section: Billing & Authorization ── */}
            <div className="adm-section">
              <h3 className="adm-section-title">Billing &amp; Authorization</h3>

              <div className="adm-row">
                <div className="adm-field">
                  <label>Responsible Party</label>
                  <input type="text" value={form.responsibleParty} onChange={e => set('responsibleParty', e.target.value)} placeholder="Responsible person" />
                </div>
                <div className="adm-field adm-field--check-inline">
                  <label className="adm-check-label">
                    <input type="checkbox" checked={form.authorityLetter} onChange={e => set('authorityLetter', e.target.checked)} />
                    Authority Letter
                  </label>
                </div>
              </div>

              <div className="adm-row">
                <div className="adm-field">
                  <label>Previous Admission</label>
                  <input type="text" value={form.previousAdmission} onChange={e => set('previousAdmission', e.target.value)} placeholder="Previous admission #" />
                </div>
                <div className="adm-field">
                  <label>Advance Payment</label>
                  <input type="number" min="0" value={form.advancePayment} onChange={e => set('advancePayment', e.target.value)} placeholder="0.00" disabled={NO_ADVANCE_CATEGORIES.includes(form.patientCategory)} />
                </div>
              </div>
            </div>

            {/* ── Section: Additional Flags ── */}
            <div className="adm-section adm-section--last">
              <h3 className="adm-section-title">Additional Flags</h3>

              <div className="adm-row adm-row--flags">
                {/* General Admission / Surgery — one must be picked (owner, 2026-10-23);
                    only Surgery files open in Surgery Information and OT Register.
                    form.surgery: null = not picked yet, false = General, true = Surgery. */}
                <label className={`adm-flag-btn ${form.surgery === false ? 'adm-flag-btn--active' : ''}`}>
                  <input type="radio" name="admissionKind" checked={form.surgery === false} onChange={() => setForm(f => ({ ...f, surgery: false, surgeryTypeId: '' }))} />
                  General Admission
                </label>
                <label className={`adm-flag-btn ${form.surgery === true ? 'adm-flag-btn--active' : ''}`}>
                  <input type="radio" name="admissionKind" checked={form.surgery === true} onChange={() => set('surgery', true)} />
                  Surgery
                </label>
                {form.surgery && (
                  <SearchableSelect
                    options={surgeryTypes}
                    value={form.surgeryTypeId}
                    onChange={val => set('surgeryTypeId', val)}
                    placeholder="— Select Surgery Type —"
                    getLabel={s => `${s.code} — ${s.name}`}
                    getKey={s => s.id}
                    style={{ width: 'auto', minWidth: 220, maxWidth: '100%' }}
                  />
                )}
                <div className="adm-referral-group">
                  <span className="adm-referral-label">Referral Patient</span>
                  <label className={`adm-radio-btn ${form.referralPatient === 'yes' ? 'adm-radio-btn--active' : ''}`}>
                    <input type="radio" name="referralPatient" value="yes" checked={form.referralPatient === 'yes'} onChange={() => set('referralPatient', 'yes')} />
                    Yes
                  </label>
                  <label className={`adm-radio-btn ${form.referralPatient === 'no' ? 'adm-radio-btn--active' : ''}`}>
                    <input type="radio" name="referralPatient" value="no" checked={form.referralPatient === 'no'} onChange={() => set('referralPatient', 'no')} />
                    No
                  </label>
                  {form.referralPatient === 'yes' && (
                    <input
                      type="text"
                      className="adm-referral-input"
                      value={form.referralNote}
                      onChange={e => set('referralNote', e.target.value)}
                      placeholder="Referred by (name / hospital)"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="adm-actions">
              <button
                className="adm-btn adm-btn--save-print" data-enter-submit onClick={handleSaveAndPrint} disabled={saving || !!admissionNoDup}
                title="Ctrl+Enter = Save & Print from anywhere · Esc = close popup"
              >
                <Printer size={16} />
                {saving ? 'Saving...' : 'Save & Print'}
              </button>
              <button className="adm-btn adm-btn--save" onClick={handleSave} disabled={saving || !!admissionNoDup}>
                <Save size={16} />
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      </div>

    </>
  );
}
