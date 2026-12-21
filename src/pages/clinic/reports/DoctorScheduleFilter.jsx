import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import './ConsultantWiseFilter.scss';
import './DoctorScheduleFilter.scss';
import { API_BASE_URL } from '../../../config';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const API = `${API_BASE_URL}/api/clinic`;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
// The From / To ranges run by code, so the lists are in code order and show
// the code (owner, 2026-10-29) — in name order, first → last left out most
// departments (Laboratory, Radiology, Ultrasound, …) and some doctors.
const byCode = (a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
const codeLabel = (x) => (x.code ? `${x.code} - ${x.name}` : x.name);

export default function DoctorScheduleFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();

  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [activeOnly, setActiveOnly] = useFilterState('activeOnly', true);

  const [doctorFrom, setDoctorFrom] = useFilterState('doctorFrom', '');
  const [doctorTo, setDoctorTo] = useFilterState('doctorTo', '', { follows: doctorFrom });
  const [deptFrom, setDeptFrom] = useFilterState('deptFrom', '');
  const [deptTo, setDeptTo] = useFilterState('deptTo', '', { follows: deptFrom });
  const [day, setDay] = useFilterState('day', '');

  useEffect(() => {
    fetch(`${API}/doctors?minimal=true`)
      .then(r => r.json())
      .then(j => setDoctors((j.data || []).filter(d => !activeOnly || d.status === 'active').sort(byCode)))
      .catch((err) => toast.error(err?.message || 'Failed to load doctors'));
  }, [activeOnly]);

  useEffect(() => {
    fetch(`${API}/departments`)
      .then(r => r.json())
      .then(j => setDepartments((j.data || []).slice().sort(byCode)))
      .catch((err) => toast.error(err?.message || 'Failed to load departments'));
  }, []);

  const handlePreview = () => {
    const fromDoc = doctors.find(d => String(d.id) === doctorFrom);
    const toDoc = doctors.find(d => String(d.id) === doctorTo);
    const fromDept = departments.find(d => String(d.id) === deptFrom);
    const toDept = departments.find(d => String(d.id) === deptTo);
    const params = new URLSearchParams({
      doctorFromCode: fromDoc?.code || '',
      doctorToCode: toDoc?.code || '',
      deptFromCode: fromDept?.code || '',
      deptToCode: toDept?.code || '',
      activeOnly: activeOnly ? '1' : '0',
      day,
    });
    navigate(`/clinic/reports/doctor-schedule/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window dsf-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Doctor Schedule</span>
            <span className="cwf-title-right">Doctor Schedule Report</span>
          </div>

          <div className="cwf-body">

            <div className="dsf-active-row">
              <label className="cwf-chk-active">
                <input type="checkbox" checked={activeOnly} onChange={e => setActiveOnly(e.target.checked)} />
                Active Doctors Only
              </label>
            </div>

            <div className="dsf-fromto-labels">
              <span className="dsf-fromto-lbl">From</span>
              <span className="dsf-fromto-lbl">To</span>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Doctor</label>
              <SearchableSelect
                size="sm"
                wrapperClassName="dsf-half"
                options={doctors}
                value={doctorFrom}
                onChange={v => setDoctorFrom(v)}
                getLabel={codeLabel}
                placeholder="(first)"
              />
              <SearchableSelect
                size="sm"
                wrapperClassName="dsf-half"
                options={doctors}
                value={doctorTo}
                onChange={v => setDoctorTo(v)}
                getLabel={codeLabel}
                placeholder="(last)"
              />
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Department</label>
              <SearchableSelect
                size="sm"
                wrapperClassName="dsf-half"
                options={departments}
                value={deptFrom}
                onChange={v => setDeptFrom(v)}
                getLabel={codeLabel}
                placeholder="(first)"
              />
              <SearchableSelect
                size="sm"
                wrapperClassName="dsf-half"
                options={departments}
                value={deptTo}
                onChange={v => setDeptTo(v)}
                getLabel={codeLabel}
                placeholder="(last)"
              />
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Day</label>
              <select className="cwf-input" value={day} onChange={e => setDay(e.target.value)}>
                <option value="">(all days)</option>
                {DAYS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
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
