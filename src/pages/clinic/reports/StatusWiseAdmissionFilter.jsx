import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import './ConsultantWiseFilter.scss';
import './StatusWiseAdmissionFilter.scss';
import { API_BASE_URL } from '../../../config';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const API = `${API_BASE_URL}/api/clinic`;

// Local date — toISOString() gave yesterday's date before 05:00 PKT. The
// report reads dates as business days (08:00 → 07:59), so To = today
// already runs to 07:59 tomorrow.
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayStr = () => ymd(new Date());
const byCode = (a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

const PATIENT_TYPES = [
  ['staff', 'Staff'], ['panel', 'Panel'], ['complementary', 'Complementary'], ['private', 'Cash'], ['cc', 'CC'],
  ['online', 'Online'],
];
const ADMISSION_TYPES = [
  ['active', 'Admit'], ['discharge', 'Discharge'], ['closed', 'Closed'],
];

export default function StatusWiseAdmissionFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();

  const [doctors, setDoctors] = useState([]);
  const [surgeryTypes, setSurgeryTypes] = useState([]);
  const [activeOnly, setActiveOnly] = useFilterState('activeOnly', false);

  const [dateFrom, setDateFrom] = useFilterState('dateFrom', todayStr());
  const [dateTo, setDateTo] = useFilterState('dateTo', todayStr(), { follows: dateFrom });

  const [admissionFrom, setAdmissionFrom] = useFilterState('admissionFrom', '');
  const [admissionTo, setAdmissionTo] = useFilterState('admissionTo', '', { follows: admissionFrom });

  const [doctorFrom, setDoctorFrom] = useFilterState('doctorFrom', '');
  const [doctorTo, setDoctorTo] = useFilterState('doctorTo', '', { follows: doctorFrom });

  const [surgeryFrom, setSurgeryFrom] = useFilterState('surgeryFrom', '');
  const [surgeryTo, setSurgeryTo] = useFilterState('surgeryTo', '', { follows: surgeryFrom });

  const [patientTypes, setPatientTypes] = useFilterState('patientTypes', ['private']);
  const [admissionTypes, setAdmissionTypes] = useFilterState('admissionTypes', ['active']);
  const [groupMode, setGroupMode] = useFilterState('groupMode', 'normal'); // normal | group

  useEffect(() => {
    fetch(`${API}/doctors?minimal=true`)
      .then(r => r.json())
      // In code order — the From / To range runs by code (owner, 2026-10-29);
      // in name order picking first → last dropped some doctors.
      .then(j => setDoctors((j.data || []).filter(d => !activeOnly || d.status === 'active').sort(byCode)))
      .catch((err) => toast.error(err?.message || 'Failed to load doctors'));
  }, [activeOnly]);

  useEffect(() => {
    fetch(`${API}/surgery-types`)
      .then(r => r.json())
      .then(j => setSurgeryTypes((j.data || []).slice().sort(byCode)))
      .catch((err) => toast.error(err?.message || 'Failed to load surgery types'));
  }, []);

  const togglePatientType = (v) => {
    setPatientTypes(prev => (prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]));
  };
  const toggleAdmissionType = (v) => {
    setAdmissionTypes(prev => (prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]));
  };

  const handlePreview = () => {
    const fromDoc = doctors.find(d => String(d.id) === doctorFrom);
    const toDoc = doctors.find(d => String(d.id) === doctorTo);
    const fromSurg = surgeryTypes.find(s => String(s.id) === surgeryFrom);
    const toSurg = surgeryTypes.find(s => String(s.id) === surgeryTo);

    const params = new URLSearchParams({
      dateFrom, dateTo,
      admissionFrom, admissionTo,
      doctorFromCode: fromDoc?.code || '',
      doctorToCode: toDoc?.code || '',
      surgeryFromCode: fromSurg?.code || '',
      surgeryToCode: toSurg?.code || '',
      patientTypes: patientTypes.join(','),
      admissionTypes: admissionTypes.join(','),
      groupMode,
    });
    navigate(`/clinic/reports/status-wise-admission/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window swa-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Status Wise Admission</span>
            <span className="cwf-title-right">Status Wise Admission</span>
          </div>

          <div className="cwf-body">

            <div className="swa-active-row">
              <label className="cwf-chk-active">
                <input type="checkbox" checked={activeOnly} onChange={e => setActiveOnly(e.target.checked)} />
                Active Consultants
              </label>
            </div>

            <div className="swa-fromto-labels">
              <span className="swa-fromto-lbl">From</span>
              <span className="swa-fromto-lbl">To</span>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Date</label>
              <input type="date" className="cwf-input swa-half" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
              <input type="date" className="cwf-input swa-half" value={dateTo} onChange={e => setDateTo(e.target.value)} />
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Admission #</label>
              <input type="text" className="cwf-input swa-half" placeholder="(first)" value={admissionFrom} onChange={e => setAdmissionFrom(e.target.value)} />
              <input type="text" className="cwf-input swa-half" placeholder="(last)" value={admissionTo} onChange={e => setAdmissionTo(e.target.value)} />
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Doctor</label>
              <SearchableSelect
                size="sm"
                wrapperClassName="swa-half"
                options={doctors}
                value={doctorFrom}
                onChange={v => setDoctorFrom(v)}
                getLabel={d => `${d.code} - ${d.name}`}
                placeholder="(first)"
              />
              <SearchableSelect
                size="sm"
                wrapperClassName="swa-half"
                options={doctors}
                value={doctorTo}
                onChange={v => setDoctorTo(v)}
                getLabel={d => `${d.code} - ${d.name}`}
                placeholder="(last)"
              />
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Surgery Type</label>
              <SearchableSelect
                size="sm"
                wrapperClassName="swa-half"
                options={surgeryTypes}
                value={surgeryFrom}
                onChange={v => setSurgeryFrom(v)}
                getLabel={s => `${s.code} - ${s.name}`}
                placeholder="(first)"
              />
              <SearchableSelect
                size="sm"
                wrapperClassName="swa-half"
                options={surgeryTypes}
                value={surgeryTo}
                onChange={v => setSurgeryTo(v)}
                getLabel={s => `${s.code} - ${s.name}`}
                placeholder="(last)"
              />
            </div>

            <fieldset className="cwf-fieldset">
              <legend className="cwf-legend">Patient Type</legend>
              <div className="cwf-checkboxes">
                {PATIENT_TYPES.map(([v, l]) => (
                  <label key={v} className="cwf-chk-label">
                    <input type="checkbox" checked={patientTypes.includes(v)} onChange={() => togglePatientType(v)} />
                    {l}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="cwf-fieldset">
              <legend className="cwf-legend">Admission Type</legend>
              <div className="cwf-checkboxes">
                {ADMISSION_TYPES.map(([v, l]) => (
                  <label key={v} className="cwf-chk-label">
                    <input type="checkbox" checked={admissionTypes.includes(v)} onChange={() => toggleAdmissionType(v)} />
                    {l}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="cwf-radios">
              {[['group', 'Group wise'], ['normal', 'Normal']].map(([v, l]) => (
                <label key={v} className="cwf-radio-label">
                  <input type="radio" name="groupMode" value={v} checked={groupMode === v} onChange={() => setGroupMode(v)} />
                  {l}
                </label>
              ))}
            </div>

            <div className="cwf-actions">
              <button className="cwf-btn cwf-btn--ok" onClick={handlePreview}>OK</button>
              <button className="cwf-btn" onClick={() => closeReport('/clinic-module')}>Close</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
