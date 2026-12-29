import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search, DoorOpen, Save, User, Building2, X, ClipboardList } from 'lucide-react';
import toast from 'react-hot-toast';
import { arrivedSlipsNotes } from '../../utils/pharmacyMoveNote';
import PanelVisitsModal from '../../components/clinic/PanelVisitsModal';
import { useClinicStore } from '../../store/useClinicStore';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { panelRelation } from './panelRelation';
import { panelPatient } from './panelPatientName';
import useModalKeys from '../../hooks/useModalKeys';
import './Admission.scss';
import './Antenatal.scss';
import './AdmissionAdjustment.scss';
import { useShallow } from 'zustand/react/shallow';
import { useAuthStore } from '../../store/useAuthStore';
import { isSuperAdminUser } from '../../components/clinic/BackDateField';
import { canAdmin } from '../../utils/permissions';
import { fullPatientName, moveTitleOutOfName } from '../../utils/patientName';
import { ADMISSION_CATEGORIES as CATEGORIES } from './admissionCategories';

function fullName(emp) {
  return [emp.firstName, emp.middleName, emp.lastName].filter(Boolean).join(' ');
}

function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  const day   = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const year  = dt.getFullYear();
  const time  = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${day}-${month}-${year} ${time}`;
}

// Same "Code / Code" label PanelModal builds when you pick fresh — resolved
// from whatever's already saved on the admission, so re-opening one for edit
// shows its existing Panel selection instead of a blank picker.
function resolvePanelLabel(panelCompanyId, panelEmployeeId, panelCompanies, panelEmployees) {
  if (!panelCompanyId) return '';
  const company = panelCompanies.find(c => c.id === panelCompanyId);
  const employee = panelEmployeeId ? panelEmployees.find(e => e.id === panelEmployeeId) : null;
  return [company?.code, employee?.empCode].filter(Boolean).join(' / ');
}

// ── Employee Modal (identical to Admission.jsx) ────────────────────────────────
function EmployeeModal({ onSelect, onClose, searchEmployees }) {
  const [step, setStep] = useState(1);
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [dependentIdx, setDependentIdx] = useState('');
  const timer = useRef(null);
  const inputRef = useRef(null);

  useModalKeys({ active: true, onEsc: onClose });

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

// ── Panel Modal (identical to Admission.jsx) ───────────────────────────────────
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

// ── Admission Lookup Modal — active/admitted patients only ────────────────────
function AdmissionLookupModal({ onSelect, onClose, searchAdmissionsForAdjustment }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const timer = useRef(null);

  useModalKeys({ active: true, onEsc: onClose });

  useEffect(() => {
    searchAdmissionsForAdjustment('')
      .then((data) => setRows(data || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [searchAdmissionsForAdjustment]);

  function handleQueryChange(val) {
    setQ(val);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setLoading(true);
      searchAdmissionsForAdjustment(val)
        .then((data) => setRows(data || []))
        .catch(() => setRows([]))
        .finally(() => setLoading(false));
    }, 300);
  }

  return (
    <div className="aa-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="aa-modal" role="dialog" aria-modal="true">
        <div className="aa-modal-hdr">
          <span>Select Admitted Patient</span>
          <button className="aa-modal-close" onClick={onClose} aria-label="Close" title="Close"><X size={14} /></button>
        </div>
        <div className="aa-modal-search">
          <Search size={13} className="aa-modal-search-icon" />
          <input
            autoFocus
            className="aa-modal-search-input"
            placeholder="Search Admission # or Patient Name…"
            value={q}
            onChange={e => handleQueryChange(e.target.value)}
          />
        </div>
        <div className="aa-modal-body">
          {loading ? (
            <div className="aa-modal-loading">Loading…</div>
          ) : (
            <table className="aa-modal-tbl">
              <thead>
                <tr>
                  <th>Admission #</th>
                  <th>Patient</th>
                  <th>Admission Date</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} onClick={() => onSelect(r)}>
                    <td>{r.admissionNo}</td>
                    <td>{r.patientName}</td>
                    <td>{fmtDateTime(r.createdAt)}</td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr><td colSpan={3} className="aa-td-empty">No admitted patient found</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

const TITLES = ['Mr', 'Ms', 'Mrs', 'Master', 'Baby'];
// Picking the title sets Sex (owner, 2026-10-21): Mr / Master → Male, every
// other title → Female; Sex can still be changed by hand afterwards.
const genderForTitle = (t) => (t === 'Mr' || t === 'Master' ? 'male' : 'female');
// Patient Category list: admissionCategories.js (same as the Admission form,
// JazzCash included).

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
  surgery: false,
  surgeryTypeId: '',
  referralPatient: 'no',
  referralNote: '',
  antenatal: false,
  antenatalNo: '',
  panelLabel: '',
};

const RELATION_TYPES = ['W/o', 'S/o', 'D/o', 'M/o', 'F/o', 'Self'];
function normCat(s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); }

// ── Main Component ─────────────────────────────────────────────────────────────
export default function AdmissionAdjustment() {
  // Advance Payment edit: the Super Admin, or Admin → "Advance Payment edit".
  const adjUser = useAuthStore((st) => st.user);
  const superAdmin = isSuperAdminUser(adjUser) || canAdmin(adjUser, 'advance-edit');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    doctors, fetchDoctors,
    roomCategories, fetchRoomCategories,
    surgeryTypes, fetchSurgeryTypes,
    searchEmployees,
    fetchAvailableBeds,
    searchAdmissionsForAdjustment,
    fetchAdmissionForAdjustment,
    updateAdmissionAdjustment,
    fetchAdmissionPanelVisits,
    linkAdmissionPanelVisits,
    panelCompanies, panelEmployees, fetchPanelCompanies, fetchPanelEmployees,
  } = useClinicStore(useShallow((s) => ({ doctors: s.doctors, fetchDoctors: s.fetchDoctors, roomCategories: s.roomCategories, fetchRoomCategories: s.fetchRoomCategories, surgeryTypes: s.surgeryTypes, fetchSurgeryTypes: s.fetchSurgeryTypes, searchEmployees: s.searchEmployees, fetchAvailableBeds: s.fetchAvailableBeds, searchAdmissionsForAdjustment: s.searchAdmissionsForAdjustment, fetchAdmissionForAdjustment: s.fetchAdmissionForAdjustment, updateAdmissionAdjustment: s.updateAdmissionAdjustment, fetchAdmissionPanelVisits: s.fetchAdmissionPanelVisits, linkAdmissionPanelVisits: s.linkAdmissionPanelVisits, panelCompanies: s.panelCompanies, panelEmployees: s.panelEmployees, fetchPanelCompanies: s.fetchPanelCompanies, fetchPanelEmployees: s.fetchPanelEmployees })));

  useEffect(() => { fetchPanelCompanies(); fetchPanelEmployees(); }, [fetchPanelCompanies, fetchPanelEmployees]);

  const [admissionId, setAdmissionId] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [availableBeds, setAvailableBeds] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  // OPD Visits popup (owner, 2026-12-28): the panel patient's visits from 7
  // days before this admission; the ticked ones come onto its bill.
  const [visitRows, setVisitRows] = useState(null);
  const [visitBusy, setVisitBusy] = useState(false);

  async function openPanelVisits() {
    setVisitBusy(true);
    try {
      const rows = (await fetchAdmissionPanelVisits(admissionId)) || [];
      if (!rows.length) toast('No panel OPD visits of this patient from 7 days before this admission', { icon: 'ℹ️' });
      else setVisitRows(rows);
    } catch (err) {
      toast.error(err.message || 'OPD visits could not be loaded');
    } finally {
      setVisitBusy(false);
    }
  }

  async function addPanelVisits(slipNos) {
    if (!slipNos.length) { setVisitRows(null); return; }
    setVisitBusy(true);
    try {
      const result = await linkAdmissionPanelVisits(admissionId, slipNos);
      const notes = arrivedSlipsNotes(result);
      if (!notes.length) toast('Nothing changed', { icon: 'ℹ️' });
      notes.forEach((n) => toast(n.text, { icon: n.warn ? '⚠️' : 'ℹ️', duration: 9000 }));
      setVisitRows(null);
    } catch (err) {
      toast.error(err.message || 'OPD visits could not be added');
    } finally {
      setVisitBusy(false);
    }
  }
  const [showLookup, setShowLookup] = useState(true);
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [showPanelModal, setShowPanelModal] = useState(false);

  // Same RMO list as the Admission form (doctors whose Staff Category name
  // contains "rmo"); a name saved before that isn't in it stays selectable.
  const rmoOptions = useMemo(() => {
    const list = doctors.filter(d => d.status === 'active' && normCat(d.staffCategory?.name).includes('rmo'));
    const cur = form.arrivedUnderRmo;
    return cur && !list.some(d => d.name === cur) ? [{ id: `cur-${cur}`, name: cur }, ...list] : list;
  }, [doctors, form.arrivedUnderRmo]);

  useEffect(() => {
    fetchDoctors();
    fetchRoomCategories();
    fetchSurgeryTypes();
  }, [fetchDoctors, fetchRoomCategories, fetchSurgeryTypes]);

  // Deep-link from Bed parameter page (or anywhere else): ?admissionNo=... skips
  // the lookup and jumps straight to this admission's adjustment screen.
  useEffect(() => {
    const admissionNo = searchParams.get('admissionNo');
    if (!admissionNo) return;
    (async () => {
      try {
        const rows = await searchAdmissionsForAdjustment(admissionNo);
        const match = rows.find(r => r.admissionNo === admissionNo) || rows[0];
        if (match) await handleSelect(match);
      } catch { /* deep-link is best-effort */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  async function handleSelect(row) {
    setLoading(true);
    setShowLookup(false);
    try {
      const rec = await fetchAdmissionForAdjustment(row.id);
      setAdmissionId(rec.id);
      setForm({
        serialNo:          rec.serialNo || '',
        admissionNo:       rec.admissionNo || '',
        mrNo:              rec.mrNo != null ? String(rec.mrNo) : '',
        arrivedSlipNo:     rec.arrivedSlipNo || '',
        patientTitle:      rec.patientTitle || 'Mr',
        patientCategory:   rec.patientCategory || 'private',
        patientName:       rec.patientName || '',
        // Loaded and sent back — the save writes these columns, so leaving
        // them off blanked the admission's relation on every adjustment.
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
        panelCompanyId:    rec.panelCompanyId || null,
        panelEmployeeId:   rec.panelEmployeeId || null,
        panelDependentId:  rec.panelDependentId || null,
        panelLabel:        resolvePanelLabel(rec.panelCompanyId, rec.panelEmployeeId, panelCompanies, panelEmployees),
      });
      if (rec.roomCategoryId) {
        try { setAvailableBeds(await fetchAvailableBeds(rec.roomCategoryId, rec.id)); } catch { setAvailableBeds([]); }
      } else {
        setAvailableBeds([]);
      }
    } catch (e) {
      toast.error(e.message || 'Could not load the admission');
      setShowLookup(true);
    } finally {
      setLoading(false);
    }
  }

  function set(field, value) {
    setForm(f => ({ ...f, [field]: value }));
  }

  function handleCategoryChange(v) {
    if (v === 'staff') {
      setForm(f => ({ ...f, patientCategory: v, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '' }));
      setShowEmpModal(true);
    } else if (v === 'panel') {
      setForm(f => ({ ...f, patientCategory: v, employeeId: null }));
      setShowPanelModal(true);
    } else {
      setForm(f => ({ ...f, patientCategory: v, employeeId: null, panelCompanyId: null, panelEmployeeId: null, panelDependentId: null, panelLabel: '' }));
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

  async function handleRoomChange(roomCategoryId) {
    setForm(f => ({ ...f, roomCategoryId, bedId: '' }));
    if (!roomCategoryId) { setAvailableBeds([]); return; }
    try {
      const beds = await fetchAvailableBeds(roomCategoryId, admissionId);
      setAvailableBeds(beds);
    } catch {
      setAvailableBeds([]);
    }
  }

  function resetToLookup() {
    setAdmissionId(null);
    setForm(EMPTY);
    setAvailableBeds([]);
    setShowLookup(true);
  }

  async function handleSave() {
    if (!form.admissionNo.trim()) return toast.error('Admission # is required');
    if (!form.patientName.trim()) return toast.error('Patient Name is required');
    if (form.surgery == null) return toast.error('Select General Admission or Surgery');
    if (form.surgery && !form.surgeryTypeId) return toast.error('Select the Surgery Type');
    setSaving(true);
    try {
      const updated = await updateAdmissionAdjustment(admissionId, { ...form, referralPatient: form.referralPatient === 'yes' });
      toast.success('Admission updated');
      setForm(f => ({ ...f, advancePayment: updated.advancePayment != null ? String(updated.advancePayment) : f.advancePayment }));
    } catch (err) {
      toast.error(err.message || 'Failed to update admission');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {showLookup && (
        <AdmissionLookupModal
          onSelect={handleSelect}
          onClose={() => navigate(-1)}
          searchAdmissionsForAdjustment={searchAdmissionsForAdjustment}
        />
      )}
      {showEmpModal && (
        <EmployeeModal searchEmployees={searchEmployees} onSelect={handleEmpSelect} onClose={() => setShowEmpModal(false)} />
      )}
      {visitRows && (
        <PanelVisitsModal
          patientName={fullPatientName(form.patientTitle, form.patientName)}
          rows={visitRows}
          confirmLabel="Add to admission"
          busy={visitBusy}
          onConfirm={addPanelVisits}
          onCancel={() => setVisitRows(null)}
        />
      )}
      {showPanelModal && (
        <PanelModal onSelect={handlePanelSelect} onClose={() => setShowPanelModal(false)} />
      )}

      <div className="adm-page">
        <ClinicMenuBar />

        <div className="aa-toolbar">
          <div className="aa-toolbar-icons">
            <button className="aa-tbtn aa-tbtn--exit" onClick={() => navigate(-1)} title="Exit">
              <DoorOpen size={16} />
            </button>
          </div>
          <span className="aa-toolbar-title">Admission Adjustment</span>
        </div>

        {loading && <div className="aa-loading">Loading…</div>}

        {!loading && admissionId && (
          <div className="adm-body">
            <div className="adm-form">

              {/* ── Section: Identification ── */}
              <div className="adm-section">
                <h3 className="adm-section-title">Identification</h3>

                <div className="adm-row">
                  <div className="adm-field">
                    <label>Serial #</label>
                    <input type="text" value={form.serialNo} onChange={e => set('serialNo', e.target.value)} />
                  </div>
                  <div className="adm-field">
                    <label>Admission #</label>
                    <input type="text" value={form.admissionNo} onChange={e => set('admissionNo', e.target.value)} />
                  </div>
                </div>

                <div className="adm-row">
                  <div className="adm-field">
                    <label>MR #</label>
                    <input type="text" value={form.mrNo} onChange={e => set('mrNo', e.target.value)} placeholder="MR number" />
                  </div>
                  <div className="adm-field">
                    <label>Arrived Slip #</label>
                    <input type="text" value={form.arrivedSlipNo} onChange={e => set('arrivedSlipNo', e.target.value)} placeholder="OPD or Patients List serial number" />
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
                  {form.patientCategory === 'panel' && (
                    <>
                      {form.panelLabel && <span className="adm-panel-badge">{form.panelLabel}</span>}
                      <button type="button" className="adm-panel-change-btn" onClick={() => setShowPanelModal(true)}>
                        {form.panelLabel ? 'Change panel' : 'Select panel…'}
                      </button>
                    </>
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
                      options={rmoOptions}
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
                    {/* Super Admin only (owner, 2026-11-27); locked for everyone else. */}
                    {superAdmin ? (
                      <>
                        <input type="number" min="0" step="0.01" value={form.advancePayment} onChange={e => set('advancePayment', e.target.value)} title="Only the Super Admin can change this" />
                        <span className="aa-locked-note">Super Admin only — reports use this amount</span>
                      </>
                    ) : (
                      <>
                        <input type="number" value={form.advancePayment} readOnly disabled className="aa-locked-input" title="Advance Payment is not editable here" />
                        <span className="aa-locked-note">Cannot be edited here</span>
                      </>
                    )}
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
                <button className="adm-btn adm-btn--save" onClick={handleSave} disabled={saving}>
                  <Save size={16} />
                  {saving ? 'Saving...' : 'Save'}
                </button>
                {form.patientCategory === 'panel' && (
                  <button className="adm-btn" onClick={openPanelVisits} disabled={saving || visitBusy} title="Bring this panel patient's OPD visits onto the admission's bill">
                    <ClipboardList size={16} />
                    {visitBusy && !visitRows ? 'Loading...' : 'OPD Visits'}
                  </button>
                )}
                <button className="adm-btn" onClick={resetToLookup} disabled={saving}>
                  Select Another Admission
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
