import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import './ConsultantStatementFilter.scss';
import { todayStr, tomorrowStr } from './reportDates';
import { API_BASE_URL } from '../../../config';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const API = `${API_BASE_URL}/api/clinic`;


export default function ConsultantStatementFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();

  const [doctors,    setDoctors]    = useState([]);
  const [consultant, setConsultant] = useFilterState('consultant', '');
  const [activeOnly, setActiveOnly] = useFilterState('activeOnly', false);
  const [fromDate, setFromDate]   = useFilterState('fromDate', todayStr());
  const [toDate, setToDate]     = useFilterState('toDate', tomorrowStr(), { follows: fromDate });
  const [fromTime, setFromTime]   = useFilterState('fromTime', '08:00');
  const [toTime, setToTime]     = useFilterState('toTime', '07:59');
  const [shift, setShift]      = useFilterState('shift', 'ALL');
  // The configured shifts (Parameters > Shift) — the list used to be a fixed
  // Morning / Evening / Night that matched nothing (owner, 2026-10-29).
  const [shifts,     setShifts]     = useState([]);
  useEffect(() => {
    fetch(`${API}/shifts`).then(r => r.json()).then(j => setShifts(j.data || [])).catch(() => setShifts([]));
  }, []);

  useEffect(() => {
    fetch(`${API}/doctors?minimal=true`)
      .then(r => r.json())
      .then(j => {
        // Every doctor, whatever their Staff Category (owner, 2026-12-03 —
        // Surgeon doctors like DR. YASMEEN ZIA were missing; the 2026-10-23
        // Consultant/Contractor-only rule is dropped). The report itself
        // never looked at the category. The name shows its category instead.
        const list = (j.data || [])
          .filter(d => !activeOnly || d.status === 'active');
        setDoctors(list);
        // First doctor by default — but keep the one already picked (e.g.
        // brought back by useFilterState after the report's Back) if listed.
        if (list.length) setConsultant((v) => (v && list.some((d) => String(d.id) === String(v)) ? v : String(list[0].id)));
      })
      .catch((err) => toast.error(err?.message || 'Failed to load doctors'));
  }, [activeOnly, setConsultant]);

  const handleOk = () => {
    if (!consultant) return;
    const params = new URLSearchParams({ consultant, fromDate, toDate, fromTime, toTime, shift });
    navigate(`/clinic/reports/consultant-statement/view?${params}`);
  };

  return (
    <div className="csf-page">
      <ClinicMenuBar />

      <div className="csf-center">
        <div className="csf-window">

          <div className="csf-titlebar">
            <span className="csf-title-left">Reports — Consultant Statement</span>
            <span className="csf-title-right">Consultant Statement</span>
          </div>

          <div className="csf-body">

            {/* From / To labels */}
            <div className="csf-fromto-labels">
              <span className="csf-fromto-lbl" style={{ marginLeft: 88 }}>From</span>
              <span className="csf-fromto-lbl" style={{ marginLeft: 180 }}>To</span>
            </div>

            {/* Consultant row */}
            <div className="csf-row">
              <label className="csf-lbl">Consultant</label>
              <SearchableSelect
                size="sm"
                style={{ width: 260 }}
                options={doctors}
                value={consultant}
                onChange={v => setConsultant(v)}
                getLabel={d => `${d.id} - ${d.name}${d.staffCategory?.name ? ` (${d.staffCategory.name})` : ''}`}
                placeholder="— Select —"
              />
              <label className="csf-chk-active">
                <input type="checkbox" checked={activeOnly} onChange={e => setActiveOnly(e.target.checked)} />
                Active Consultants
              </label>
            </div>

            {/* Date row */}
            <div className="csf-row">
              <label className="csf-lbl">Date</label>
              <input type="date" className="csf-input" value={fromDate} onChange={e => setFromDate(e.target.value)} />
              <input type="date" className="csf-input csf-input--to" value={toDate} onChange={e => setToDate(e.target.value)} />
            </div>

            {/* Time + Shift row */}
            <div className="csf-row">
              <label className="csf-lbl">Time</label>
              <input type="time" className="csf-input csf-input--time" value={fromTime} onChange={e => setFromTime(e.target.value)} />
              <input type="time" className="csf-input csf-input--time csf-input--to" value={toTime} onChange={e => setToTime(e.target.value)} />
              <div className="csf-shift-group">
                <span className="csf-shift-lbl">Shift</span>
                <select className="csf-input csf-input--shift" value={shift} onChange={e => setShift(e.target.value)}>
                  <option value="ALL">ALL</option>
                  {shifts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            </div>

            {/* Actions */}
            <div className="csf-actions">
              <button className="csf-btn csf-btn--ok" onClick={handleOk}>OK</button>
              <button className="csf-btn" onClick={() => closeReport('/clinic-module')}>Close</button>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}
