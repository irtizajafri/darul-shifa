import { useState, useEffect, useMemo } from 'react';
import { Search } from 'lucide-react';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { useAuthStore } from '../../store/useAuthStore';
import { useClinicStore } from '../../store/useClinicStore';
import useModalKeys from '../../hooks/useModalKeys';
import './OtRegister.scss';
import { useShallow } from 'zustand/react/shallow';
import { API_BASE_URL } from '../../config';
import { fullPatientName } from '../../utils/patientName';

const API = `${API_BASE_URL}/api/clinic`;

const BLOOD_TYPES = ['Whole Blood', 'Plasma', 'FFP', 'C/S', 'Platlets'];

function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  const day   = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const year  = dt.getFullYear();
  const time  = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${day}/${month}/${year} ${time}`;
}

function toDatetimeLocal(d) {
  const dt = d ? new Date(d) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

// A doctor "is" a given OT role purely by which Staff Category was assigned
// to them in Doctor parameters — matched here by keyword so exact spelling
// of the category name doesn't have to be pinned down ("Anaesthesiologist",
// "Anesthesiologist", etc. all match).
function normCat(s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); }
const ROLE_KEYWORDS = {
  anaesthesiologist: ['anaesth', 'anesth'],
  surgeon: ['surgeon'],
  // Surgeon 2 also lists the RMOs (owner, 2026-11-20) — same "rmo" match as
  // Admission's "Arrived under RMO".
  surgeonOrRmo: ['surgeon', 'rmo'],
  tech: ['tech'],
};
function doctorsForRole(doctors, role) {
  const keywords = ROLE_KEYWORDS[role];
  return doctors.filter(d => {
    const cat = normCat(d.staffCategory?.name);
    return keywords.some(k => cat.includes(k));
  });
}

// ── Admission Lookup Modal ─────────────────────────────────────────────────────
function AdmissionLookupModal({ onSelect, onClose }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  useModalKeys({ active: true, onEsc: onClose });

  useEffect(() => {
    fetch(`${API}/admission/receiving/search?surgeryOnly=1`) // Surgery files only
      .then(r => r.json())
      .then(res => setRows(res.data || []))
      .catch((err) => { setRows([]); toast.error(err?.message || 'Failed to load admissions'); })
      .finally(() => setLoading(false));
  }, []);

  const filtered = rows.filter(r =>
    !q.trim() ||
    r.admissionNo?.toLowerCase().includes(q.trim().toLowerCase()) ||
    r.patientName?.toLowerCase().includes(q.trim().toLowerCase())
  );

  return (
    <div className="otr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="otr-modal" role="dialog" aria-modal="true">
        <div className="otr-modal-hdr">
          <span>Select Admission</span>
          <button className="otr-modal-close" onClick={onClose} aria-label="Close" title="Close">✕</button>
        </div>
        <div className="otr-modal-search">
          <Search size={13} className="otr-modal-search-icon" />
          <input
            autoFocus
            className="otr-modal-search-input"
            placeholder="Search Admission # or Patient Name…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <div className="otr-modal-body">
          {loading ? (
            <div className="otr-modal-loading">Loading…</div>
          ) : (
            <table className="otr-modal-tbl">
              <thead>
                <tr><th>Admission #</th><th>Patient</th><th>Admission Date</th></tr>
              </thead>
              <tbody>
                {filtered.map(r => (
                  <tr key={r.id} onClick={() => onSelect(r)}>
                    <td>{r.admissionNo}</td>
                    <td>{r.patientName}</td>
                    <td>{fmtDateTime(r.createdAt)}</td>
                  </tr>
                ))}
                {!filtered.length && (
                  <tr><td colSpan={3} className="otr-td-empty">No admission found</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Doctor Picker Modal (filtered by role's Staff Category) ───────────────────
function DoctorPickerModal({ title, doctors, onSelect, onClose }) {
  const [q, setQ] = useState('');
  useModalKeys({ active: true, onEsc: onClose });
  const filtered = doctors.filter(d =>
    !q.trim() ||
    d.name?.toLowerCase().includes(q.trim().toLowerCase()) ||
    d.code?.toLowerCase().includes(q.trim().toLowerCase())
  );

  return (
    <div className="otr-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="otr-modal" role="dialog" aria-modal="true">
        <div className="otr-modal-hdr">
          <span>{title}</span>
          <button className="otr-modal-close" onClick={onClose} aria-label="Close" title="Close">✕</button>
        </div>
        <div className="otr-modal-search">
          <Search size={13} className="otr-modal-search-icon" />
          <input
            autoFocus
            className="otr-modal-search-input"
            placeholder="Search doctor name or code…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <div className="otr-modal-body">
          <table className="otr-modal-tbl">
            <thead>
              <tr><th>Code</th><th>Name</th><th>Staff Category</th></tr>
            </thead>
            <tbody>
              {filtered.map(d => (
                <tr key={d.id} onClick={() => onSelect(d)}>
                  <td>{d.code}</td>
                  <td>{d.name}</td>
                  <td>{d.staffCategory?.name || '—'}</td>
                </tr>
              ))}
              {!filtered.length && (
                <tr><td colSpan={3} className="otr-td-empty">
                  No doctor found in this Staff Category — first go to Parameters {'>'} Doctors and set this Staff Category on a doctor of this role.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── Doctor Field (readonly display + search icon + On Call checkbox) ──────────
function DoctorField({ label, doctorId, onCall, doctors, role, onPick, onOnCallChange }) {
  const [showPicker, setShowPicker] = useState(false);
  const selected = doctors.find(d => d.id === doctorId);
  const roleDoctors = useMemo(() => doctorsForRole(doctors, role), [doctors, role]);

  return (
    <div className="otr-form-row">
      <label className="otr-label">{label}</label>
      <input className="otr-input otr-input--doc" value={selected ? `${selected.code} — ${selected.name}` : ''} readOnly />
      <button className="otr-lookup-btn" onClick={() => setShowPicker(true)} title={`Search ${label}`}>
        <Search size={13} />
      </button>
      <label className="otr-check-label">
        <input type="checkbox" checked={onCall} onChange={e => onOnCallChange(e.target.checked)} />
        On Call
      </label>

      {showPicker && (
        <DoctorPickerModal
          title={`Select ${label}`}
          doctors={roleDoctors}
          onSelect={(d) => { onPick(d.id); setShowPicker(false); }}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
}

// Asked once an Anaesthesiologist is picked (owner, 2026-12-12; migration 101).
const ANAESTHESIA_TYPES = ['General', 'Spinal', 'Local'];

const EMPTY_OT = {
  id: null,
  surgeryDateTime: toDatetimeLocal(),
  anaesthesiologistId: null, anaesthesiologistOnCall: false, anaesthesiaType: '',
  surgeon1Id: null, surgeon1OnCall: false,
  surgeon2Id: null, surgeon2OnCall: false,
  tech1Id: null, tech1OnCall: false,
  tech2Id: null, tech2OnCall: false,
  surgeryTypeId: '',
  useBlood: false, bloodType: BLOOD_TYPES[0], bloodQty: '',
};

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function OtRegister() {
  const { user } = useAuthStore();
  const { doctors, fetchDoctors, surgeryTypes, fetchSurgeryTypes } = useClinicStore(useShallow((s) => ({ doctors: s.doctors, fetchDoctors: s.fetchDoctors, surgeryTypes: s.surgeryTypes, fetchSurgeryTypes: s.fetchSurgeryTypes })));

  const [showLookup, setShowLookup] = useState(false);
  const [admission, setAdmission] = useState(null);
  const [form, setForm] = useState(EMPTY_OT);
  // This admission's saved OT entries (newest first) — each can be opened
  // for Edit; with none open, Save adds a new surgery.
  const [otList, setOtList] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchDoctors();
    fetchSurgeryTypes();
  }, [fetchDoctors, fetchSurgeryTypes]);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const doctorName = (id) => doctors.find(d => d.id === Number(id))?.name || '—';
  const surgeryTypeName = (id) => surgeryTypes.find(t => t.id === Number(id))?.name || '—';

  async function loadAdmission(admissionNo) {
    const res = await fetch(`${API}/admission/ot-register/by-number/${encodeURIComponent(admissionNo)}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.message || 'Load failed');
    setAdmission(json.data.admission);
    setOtList(json.data.otRegisters || []);
    setForm(EMPTY_OT);
  }

  async function handleSelect(row) {
    setShowLookup(false);
    try {
      await loadAdmission(row.admissionNo);
    } catch (e) {
      toast.error(e.message || 'Could not load the admission');
    }
  }

  function handleEdit(ot) {
    setForm({
      id: ot.id,
      surgeryDateTime: toDatetimeLocal(ot.surgeryDateTime),
      anaesthesiologistId: ot.anaesthesiologistId, anaesthesiologistOnCall: ot.anaesthesiologistOnCall,
      anaesthesiaType: ot.anaesthesiaType || '',
      surgeon1Id: ot.surgeon1Id, surgeon1OnCall: ot.surgeon1OnCall,
      surgeon2Id: ot.surgeon2Id, surgeon2OnCall: ot.surgeon2OnCall,
      tech1Id: ot.tech1Id, tech1OnCall: ot.tech1OnCall,
      tech2Id: ot.tech2Id, tech2OnCall: ot.tech2OnCall,
      surgeryTypeId: ot.surgeryTypeId || '',
      useBlood: ot.useBlood, bloodType: ot.bloodType || BLOOD_TYPES[0], bloodQty: ot.bloodQty || '',
    });
  }

  async function handleSave() {
    if (!admission) { toast.error('Select an admission first'); return; }
    if (form.anaesthesiologistId && !form.anaesthesiaType) { toast.error('Choose the Anaesthesia Type — General, Spinal or Local'); return; }
    setSaving(true);
    try {
      const res = await fetch(`${API}/admission/ot-register/${admission.id}/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          createdByUserId: user?.id != null ? String(user.id) : null,
          createdByName: user?.name || user?.username || user?.email || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Could not save');
      toast.success(form.id ? 'OT entry updated' : 'OT Register saved');
      // Stay on this admission: refresh its list, form back to a new entry.
      await loadAdmission(admission.admissionNo);
    } catch (e) {
      toast.error(e.message || 'Error saving');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="otr-page">
      <ClinicMenuBar />

      <div className="otr-title-bar">
        <span className="otr-title-text">OT Register</span>
      </div>

      <div className="otr-content">
        <div className="otr-form-card">

          <div className="otr-form-row">
            <label className="otr-label">Admission #</label>
            <input className="otr-input otr-input--serial" value={admission?.admissionNo || ''} readOnly />
            <button className="otr-lookup-btn" onClick={() => setShowLookup(true)} title="Search admissions">
              <Search size={13} />
            </button>
            {admission && (
              <span className="otr-inline-patient">{fullPatientName(admission.patientTitle, admission.patientName)}</span>
            )}
          </div>

          {admission && (
            <>
              <div className="otr-separator" />

              <div className="otr-form-row">
                <label className="otr-label">Surgery Date and Time</label>
                <input
                  className="otr-input"
                  type="datetime-local"
                  value={form.surgeryDateTime}
                  onChange={e => set('surgeryDateTime', e.target.value)}
                />
              </div>

              <div className="otr-separator" />

              <DoctorField
                label="Anaesthesiologist" role="anaesthesiologist" doctors={doctors}
                doctorId={form.anaesthesiologistId} onCall={form.anaesthesiologistOnCall}
                onPick={id => set('anaesthesiologistId', id)}
                onOnCallChange={v => set('anaesthesiologistOnCall', v)}
              />
              {form.anaesthesiologistId && (
                <div className="otr-form-row">
                  <label className="otr-label">Anaesthesia Type</label>
                  <div className="otr-radios" role="radiogroup" aria-label="Anaesthesia Type">
                    {ANAESTHESIA_TYPES.map(t => (
                      <label key={t} className="otr-check-label">
                        <input
                          type="radio"
                          name="anaesthesiaType"
                          value={t}
                          checked={form.anaesthesiaType === t}
                          onChange={() => set('anaesthesiaType', t)}
                        />
                        {t}
                      </label>
                    ))}
                  </div>
                  {!form.anaesthesiaType && <span className="otr-type-hint">required</span>}
                </div>
              )}
              <DoctorField
                label="Surgeon 1" role="surgeon" doctors={doctors}
                doctorId={form.surgeon1Id} onCall={form.surgeon1OnCall}
                onPick={id => set('surgeon1Id', id)}
                onOnCallChange={v => set('surgeon1OnCall', v)}
              />
              <DoctorField
                label="Surgeon 2" role="surgeonOrRmo" doctors={doctors}
                doctorId={form.surgeon2Id} onCall={form.surgeon2OnCall}
                onPick={id => set('surgeon2Id', id)}
                onOnCallChange={v => set('surgeon2OnCall', v)}
              />
              <DoctorField
                label="Tech 1" role="tech" doctors={doctors}
                doctorId={form.tech1Id} onCall={form.tech1OnCall}
                onPick={id => set('tech1Id', id)}
                onOnCallChange={v => set('tech1OnCall', v)}
              />
              <DoctorField
                label="Tech 2" role="tech" doctors={doctors}
                doctorId={form.tech2Id} onCall={form.tech2OnCall}
                onPick={id => set('tech2Id', id)}
                onOnCallChange={v => set('tech2OnCall', v)}
              />

              <div className="otr-form-row">
                <label className="otr-label">Surgery Type</label>
                <SearchableSelect
                  options={surgeryTypes}
                  value={form.surgeryTypeId}
                  onChange={v => set('surgeryTypeId', v)}
                  placeholder="— Select —"
                  getLabel={s => s.code ? `${s.code} — ${s.name}` : s.name}
                  getKey={s => s.id}
                  size="sm"
                  style={{ width: 240 }}
                />
              </div>

              <div className="otr-separator" />

              <div className="otr-form-row">
                <label className="otr-check-label otr-check-label--blood">
                  <input type="checkbox" checked={form.useBlood} onChange={e => set('useBlood', e.target.checked)} />
                  USE ANY KIND OF BLOOD
                </label>
                {form.useBlood && (
                  <>
                    <select className="otr-input" value={form.bloodType} onChange={e => set('bloodType', e.target.value)}>
                      {BLOOD_TYPES.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                    <label className="otr-label otr-label--right">Qty:</label>
                    <input
                      className="otr-input otr-input--amount"
                      type="number"
                      min="0"
                      step="0.5"
                      value={form.bloodQty}
                      onChange={e => set('bloodQty', e.target.value)}
                    />
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {admission && (
          <div className="otr-list">
            <div className="otr-list-title">OT entries of this admission <span>{otList.length}</span></div>
            {otList.length === 0 ? (
              <div className="otr-list-empty">No entries yet — fill in the form above and Save.</div>
            ) : (
              <table className="otr-list-table">
                <thead>
                  <tr><th>Surgery Date &amp; Time</th><th>Surgery Type</th><th>Surgeon</th><th>Anaesthesiologist</th><th>Type</th><th /></tr>
                </thead>
                <tbody>
                  {otList.map(ot => (
                    <tr key={ot.id} className={form.id === ot.id ? 'otr-list-row--editing' : ''}>
                      <td>{fmtDateTime(ot.surgeryDateTime)}</td>
                      <td>{surgeryTypeName(ot.surgeryTypeId)}</td>
                      <td>{doctorName(ot.surgeon1Id)}</td>
                      <td>{doctorName(ot.anaesthesiologistId)}</td>
                      <td>{ot.anaesthesiaType || '—'}</td>
                      <td className="otr-list-act">
                        {form.id === ot.id
                          ? <span className="otr-list-editing">Editing…</span>
                          : <button type="button" className="otr-edit-btn" onClick={() => handleEdit(ot)}>Edit</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        <div className="otr-footer">
          {form.id && (
            <button type="button" className="otr-cancel-btn" onClick={() => setForm(EMPTY_OT)} disabled={saving}>Cancel Edit</button>
          )}
          <button className="otr-save-btn" onClick={handleSave} disabled={saving || !admission}>{form.id ? 'Update' : 'Save'}</button>
        </div>
      </div>

      {showLookup && (
        <AdmissionLookupModal onSelect={handleSelect} onClose={() => setShowLookup(false)} />
      )}
    </div>
  );
}
