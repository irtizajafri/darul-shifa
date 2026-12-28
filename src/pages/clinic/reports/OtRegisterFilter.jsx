import { useState, useEffect, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import { useClinicStore } from '../../../store/useClinicStore';
import './ConsultantWiseFilter.scss';
import './OtRegisterFilter.scss';
import { useShallow } from 'zustand/react/shallow';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const todayStr = () => new Date().toISOString().split('T')[0];
const firstOfMonthStr = () => { const d = new Date(); d.setDate(1); return d.toISOString().split('T')[0]; };

const PATIENT_TYPES = [
  ['ALL', 'All'], ['private', 'Cash'], ['panel', 'Panel'], ['staff', 'Staff'], ['cc', 'CC'], ['complementary', 'Complementary'],
  ['online', 'Online'],
];
const ANAESTHESIA_TYPES = [['ALL', 'All'], ['General', 'General'], ['Spinal', 'Spinal'], ['Local', 'Local']];

// Radio group in a box (owner, 2026-12-16: radio buttons instead of dropdowns).
// The name is per screen (useId) so the same filter open in two tabs keeps
// its own selection.
function RadioBox({ legend, options, value, onChange }) {
  const name = useId();
  return (
    <fieldset className="cwf-fieldset otrf-radio-box">
      <legend className="cwf-legend">{legend}</legend>
      <div className="otrf-radio-grid">
        {options.map(([v, l]) => (
          <label key={v} className="cwf-radio-label">
            <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
            {l}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// A doctor "is" a given OT role purely by which Staff Category was assigned
// to them in Doctor parameters — matched by keyword (same logic as the OT
// Register entry screen) so spelling variants ("Anaesthetic" etc.) still work.
function normCat(s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); }
// Surgeon filter also lists RMOs — an RMO can be Surgeon 2 (owner, 2026-11-20).
const ROLE_KEYWORDS = { anaesthesiologist: ['anaesth', 'anesth'], surgeon: ['surgeon'], surgeonOrRmo: ['surgeon', 'rmo'], tech: ['tech'] };
function doctorsForRole(doctors, role) {
  return doctors.filter(d => ROLE_KEYWORDS[role].some(k => normCat(d.staffCategory?.name).includes(k)));
}

// ── Generic search/select popup used by every lookup field below ─────────────
function PickerModal({ title, rows, onSelect, onClose }) {
  const [q, setQ] = useState('');
  const filtered = rows.filter(r => !q.trim() || r.label.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="otrf-overlay">
      <div className="otrf-modal">
        <div className="otrf-modal-hdr">
          <span>{title}</span>
          <button className="otrf-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="otrf-modal-search">
          <Search size={13} className="otrf-modal-search-icon" />
          <input autoFocus className="otrf-modal-search-input" placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} />
        </div>
        <div className="otrf-modal-body">
          <table className="otrf-modal-tbl">
            <tbody>
              {filtered.map(r => (
                <tr key={r.id} onClick={() => onSelect(r)}><td>{r.label}</td></tr>
              ))}
              {!filtered.length && <tr><td className="otrf-td-empty">No records found</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── Lookup field: readonly text + search button, opens a PickerModal ─────────
function LookupField({ label, valueLabel, rows, onPick, onClear }) {
  const [showPicker, setShowPicker] = useState(false);
  return (
    <div className="cwf-row">
      <label className="cwf-lbl otrf-lbl">{label}</label>
      <div className="cwf-field-group">
        <input className="cwf-input otrf-lookup-inp" value={valueLabel || ''} readOnly />
        <button className="otrf-lookup-btn" onClick={() => setShowPicker(true)} title={`Search ${label}`}>
          <Search size={12} />
        </button>
        {valueLabel && (
          <button className="otrf-clear-btn" onClick={onClear} title="Clear">✕</button>
        )}
      </div>

      {showPicker && (
        <PickerModal
          title={`Select ${label}`}
          rows={rows}
          onSelect={(r) => { onPick(r); setShowPicker(false); }}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
}

export default function OtRegisterFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();
  const { doctors, fetchDoctors, surgeryTypes, fetchSurgeryTypes } = useClinicStore(useShallow((s) => ({ doctors: s.doctors, fetchDoctors: s.fetchDoctors, surgeryTypes: s.surgeryTypes, fetchSurgeryTypes: s.fetchSurgeryTypes })));

  const [fromDate, setFromDate] = useFilterState('fromDate', firstOfMonthStr());
  const [toDate, setToDate] = useFilterState('toDate', todayStr(), { follows: fromDate });
  const [patientType, setPatientType] = useFilterState('patientType', 'ALL');

  const [anaesthesiologist, setAnaesthesiologist] = useFilterState('anaesthesiologist', null);
  const [surgeon, setSurgeon] = useFilterState('surgeon', null);
  const [tech, setTech] = useFilterState('tech', null);
  const [surgeryType, setSurgeryType] = useFilterState('surgeryType', null);
  // General / Spinal / Local (owner, 2026-12-12).
  const [anaesthesiaType, setAnaesthesiaType] = useFilterState('anaesthesiaType', 'ALL');

  useEffect(() => { fetchDoctors(); fetchSurgeryTypes(); }, [fetchDoctors, fetchSurgeryTypes]);

  const anaesthesiologistRows = doctorsForRole(doctors, 'anaesthesiologist').map(d => ({ id: d.id, label: `${d.code} — ${d.name}` }));
  const surgeonRows           = doctorsForRole(doctors, 'surgeonOrRmo').map(d => ({ id: d.id, label: `${d.code} — ${d.name}` }));
  const techRows              = doctorsForRole(doctors, 'tech').map(d => ({ id: d.id, label: `${d.code} — ${d.name}` }));
  const surgeryTypeRows       = surgeryTypes.map(s => ({ id: s.id, label: s.code ? `${s.code} — ${s.name}` : s.name }));

  const handleOk = () => {
    const params = new URLSearchParams({ fromDate, toDate, patientType });
    if (anaesthesiologist) params.set('anaesthesiologistId', anaesthesiologist.id);
    if (surgeon) params.set('surgeonId', surgeon.id);
    if (tech) params.set('techId', tech.id);
    if (surgeryType) params.set('surgeryTypeId', surgeryType.id);
    if (anaesthesiaType !== 'ALL') params.set('anaesthesiaType', anaesthesiaType);
    navigate(`/clinic/reports/ot-register/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — OT Register</span>
            <span className="cwf-title-right">Report</span>
          </div>

          <div className="cwf-body">
            <div className="cwf-row">
              <select className="cwf-input otrf-date-lbl" disabled>
                <option>Surg. Date</option>
              </select>
              <div className="cwf-field-group">
                <input type="date" className="cwf-input" value={fromDate} onChange={e => setFromDate(e.target.value)} />
              </div>
              <span className="cwf-sub-lbl">To :</span>
              <div className="cwf-field-group">
                <input type="date" className="cwf-input" value={toDate} onChange={e => setToDate(e.target.value)} />
              </div>
            </div>

            <div className="otrf-two-col">
              <div className="otrf-col-left">
                <LookupField
                  label="Anaesthesiologist:" valueLabel={anaesthesiologist?.label}
                  rows={anaesthesiologistRows}
                  onPick={setAnaesthesiologist} onClear={() => setAnaesthesiologist(null)}
                />
                <LookupField
                  label="Surgeon :" valueLabel={surgeon?.label}
                  rows={surgeonRows}
                  onPick={setSurgeon} onClear={() => setSurgeon(null)}
                />
                <LookupField
                  label="Tech :" valueLabel={tech?.label}
                  rows={techRows}
                  onPick={setTech} onClear={() => setTech(null)}
                />
                <LookupField
                  label="Surgery Type" valueLabel={surgeryType?.label}
                  rows={surgeryTypeRows}
                  onPick={setSurgeryType} onClear={() => setSurgeryType(null)}
                />
              </div>

              <div className="otrf-col-right">
                <RadioBox legend="Report Type" options={PATIENT_TYPES} value={patientType} onChange={setPatientType} />
                <RadioBox legend="Anaesthesia Type" options={ANAESTHESIA_TYPES} value={anaesthesiaType} onChange={setAnaesthesiaType} />
              </div>
            </div>

            <div className="cwf-actions">
              <button className="cwf-btn cwf-btn--ok" onClick={handleOk}>OK</button>
              <button className="cwf-btn" onClick={() => closeReport('/clinic-module')}>Close</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
