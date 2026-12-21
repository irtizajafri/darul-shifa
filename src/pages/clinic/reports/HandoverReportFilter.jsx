import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useShallow } from 'zustand/react/shallow';
import { useClinicStore } from '../../../store/useClinicStore';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import { SUPER_ADMIN_USER } from '../../../store/useAuthStore';
import { todayStr } from './reportDates';
import { API_BASE_URL } from '../../../config';
import '../GeneralOPD.scss';
import './ConsultantWiseFilter.scss';
import './DepartmentDoctorPerformanceFilter.scss';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
// Clinic → Reports → Handover Report (owner, 2026-12-10): every handover in
// the period, each shown as History's Print gives it. Dates are hospital
// business days (08:00 → 08:00); User = who handed over; Shift = the shift
// of the handover's first slip.

const API_USERS = `${API_BASE_URL}/api/users`;


export default function HandoverReportFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();
  const { shifts, fetchShifts } = useClinicStore(useShallow((s) => ({ shifts: s.shifts, fetchShifts: s.fetchShifts })));
  const [users, setUsers] = useState([]);
  const [from, setFrom] = useFilterState('from', todayStr());
  const [to, setTo] = useFilterState('to', todayStr(), { follows: from });
  const [userId, setUserId] = useFilterState('userId', 'ALL');
  const [shift, setShift] = useFilterState('shift', 'ALL');

  useEffect(() => {
    if (shifts.length === 0) fetchShifts().catch((err) => toast.error(err?.message || 'Failed to load shifts'));
    // The Super Admin login isn't in the users table but makes slips too.
    fetch(API_USERS).then((r) => r.json())
      .then((d) => setUsers([SUPER_ADMIN_USER, ...(Array.isArray(d) ? d : (d.data || []))]))
      .catch((err) => toast.error(err?.message || 'Failed to load users'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleOk = () => {
    if (!from || !to) return toast.error('Select both From and To dates');
    if (from > to) return toast.error('From date must be on or before To date');
    const u = users.find((x) => String(x.id) === String(userId));
    const params = new URLSearchParams({
      from, to, userId, userName: u?.name || 'All', shift,
    });
    navigate(`/clinic/reports/handover-report/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />
      <div className="cwf-center">
        <div className="cwf-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Handover Report</span>
            <span className="cwf-title-right">Handover Report</span>
          </div>

          <div className="cwf-body">
            <div className="cwf-row">
              <label className="cwf-lbl">Date</label>
              <div className="cwf-field-group">
                <span className="cwf-sub-lbl">From</span>
                <input type="date" className="cwf-input" value={from} onChange={(e) => setFrom(e.target.value)} />
                <span className="cwf-sub-lbl">To</span>
                <input type="date" className="cwf-input" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">User</label>
              <div className="cwf-field-group">
                <select className="cwf-input" style={{ minWidth: 220 }} value={userId} onChange={(e) => setUserId(e.target.value)}>
                  <option value="ALL">All users</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Shift</label>
              <div className="cwf-field-group">
                <select className="cwf-input" value={shift} onChange={(e) => setShift(e.target.value)}>
                  <option value="ALL">All</option>
                  {shifts.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
                </select>
              </div>
            </div>

            <p className="cwf-hint" style={{ fontSize: '0.75rem', color: '#64748b', margin: '4px 0 0' }}>
              Dates follow the hospital business day: 8:00 AM to 8:00 AM the next morning. User = who handed over; Shift = the shift of the handover's first slip.
            </p>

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
