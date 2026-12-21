import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import './ConsultantWiseFilter.scss';
import './StatementOfSurgeryFilter.scss';
import { API_BASE_URL } from '../../../config';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const API = `${API_BASE_URL}/api/clinic`;

const todayStr = () => new Date().toISOString().split('T')[0];
const firstOfMonthStr = () => { const d = new Date(); d.setDate(1); return d.toISOString().split('T')[0]; };

export default function StatementOfSurgeryFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();

  const [doctors, setDoctors] = useState([]);
  const [activeOnly, setActiveOnly] = useFilterState('activeOnly', false);
  const [doctorFrom, setDoctorFrom] = useFilterState('doctorFrom', '');
  const [doctorTo, setDoctorTo] = useFilterState('doctorTo', '', { follows: doctorFrom });

  const [fromDate, setFromDate] = useFilterState('fromDate', firstOfMonthStr());
  const [toDate, setToDate] = useFilterState('toDate', todayStr(), { follows: fromDate });
  const [fromTime, setFromTime] = useFilterState('fromTime', '08:00');
  const [toTime, setToTime] = useFilterState('toTime', '07:59');

  // "Statement of Surgery" is IPD-only (admissions) — the legacy screen has
  // no OPD/IPD toggle because OPD surgeries were never in scope, per explicit
  // instruction, so this filter doesn't ask for it either.
  const [patientType, setPatientType] = useFilterState('patientType', 'cash'); // cash | panel

  useEffect(() => {
    // Full Doctors/Consultant parameter list — not narrowed to a "Surgeon"
    // staff category, since real data doesn't reliably tag doctors that way
    // (confirmed 0 rows on that filter against dev data).
    fetch(`${API}/doctors?minimal=true`)
      .then(r => r.json())
      .then(j => {
        const list = (j.data || []).filter(d => !activeOnly || d.status === 'active');
        setDoctors(list);
        if (list.length) {
          // Whole list by default — but keep a range already picked (e.g.
          // brought back by useFilterState after the report's Back) if listed.
          const listed = (v) => v && list.some((d) => String(d.id) === String(v));
          setDoctorFrom((v) => (listed(v) ? v : String(list[0].id)));
          setDoctorTo((v) => (listed(v) ? v : String(list[list.length - 1].id)));
        }
      })
      .catch((err) => toast.error(err?.message || 'Failed to load doctors'));
  }, [activeOnly, setDoctorFrom, setDoctorTo]);

  const handleOk = () => {
    if (!doctorFrom || !doctorTo) return;
    const fromDoc = doctors.find(d => String(d.id) === doctorFrom);
    const toDoc = doctors.find(d => String(d.id) === doctorTo);
    const params = new URLSearchParams({
      doctorFromCode: fromDoc?.code || '',
      doctorToCode: toDoc?.code || '',
      fromDate, toDate, fromTime, toTime, patientType,
    });
    navigate(`/clinic/reports/statement-of-surgery/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window sos-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Statement of Surgery</span>
            <span className="cwf-title-right">Statement of Surgery</span>
          </div>

          <div className="cwf-body">

            <div className="sos-active-row">
              <label className="cwf-chk-active">
                <input type="checkbox" checked={activeOnly} onChange={e => setActiveOnly(e.target.checked)} />
                Active Consultants
              </label>
            </div>

            {/* Doctor From / To */}
            <div className="sos-fromto-labels">
              <span className="sos-fromto-lbl">From</span>
              <span className="sos-fromto-lbl">To</span>
            </div>
            <div className="cwf-row">
              <label className="cwf-lbl">Doctor</label>
              <SearchableSelect
                size="sm"
                wrapperClassName="sos-doctor-select"
                style={{ minWidth: 0 }}
                options={doctors}
                value={doctorFrom}
                onChange={v => setDoctorFrom(v)}
                getLabel={d => `${d.code} - ${d.name}`}
                placeholder="— Select —"
              />
              <SearchableSelect
                size="sm"
                wrapperClassName="sos-doctor-select"
                style={{ minWidth: 0 }}
                options={doctors}
                value={doctorTo}
                onChange={v => setDoctorTo(v)}
                getLabel={d => `${d.code} - ${d.name}`}
                placeholder="— Select —"
              />
            </div>

            {/* Date From / To */}
            <div className="cwf-row">
              <label className="cwf-lbl">Date</label>
              <input type="date" className="cwf-input" value={fromDate} onChange={e => setFromDate(e.target.value)} />
              <input type="date" className="cwf-input" value={toDate} onChange={e => setToDate(e.target.value)} />
            </div>

            {/* Time From / To */}
            <div className="cwf-row">
              <label className="cwf-lbl">Time</label>
              <input type="time" step="1" className="cwf-input cwf-input--time" value={fromTime} onChange={e => setFromTime(e.target.value)} />
              <input type="time" step="1" className="cwf-input cwf-input--time" value={toTime} onChange={e => setToTime(e.target.value)} />
            </div>

            {/* Panel / Cash */}
            <div className="cwf-radios">
              {[['cash', 'Cash'], ['panel', 'Panel']].map(([v, l]) => (
                <label key={v} className="cwf-radio-label">
                  <input type="radio" name="patientType" value={v} checked={patientType === v} onChange={() => setPatientType(v)} />
                  {l}
                </label>
              ))}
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
