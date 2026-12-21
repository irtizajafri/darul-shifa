import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useClinicStore } from '../../../store/useClinicStore';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import useModalKeys from '../../../hooks/useModalKeys';
import '../GeneralOPD.scss';
import './ConsultantWiseFilter.scss';
import './DepartmentDoctorPerformanceFilter.scss';
import { useShallow } from 'zustand/react/shallow';
import { SUPER_ADMIN_USER } from '../../../store/useAuthStore';
import { todayStr } from './reportDates';
import { API_BASE_URL } from '../../../config';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const API_USERS = `${API_BASE_URL}/api/users`;

function UserLookupModal({ onSelect, onClose }) {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const inputRef = useRef(null);

  useModalKeys({ active: true, onEsc: onClose });

  useEffect(() => {
    inputRef.current?.focus();
    // The Super Admin login isn't in the users table but makes slips too.
    fetch(API_USERS).then(r => r.json()).then(d => setUsers([SUPER_ADMIN_USER, ...(Array.isArray(d) ? d : (d.data || []))])).catch((err) => toast.error(err?.message || 'Failed to load users'));
  }, []);

  const filtered = q.trim()
    ? users.filter(u => u.name?.toLowerCase().includes(q.toLowerCase()) || u.email?.toLowerCase().includes(q.toLowerCase()))
    : users;

  return (
    <div className="gopd-modal-overlay" onMouseDown={onClose}>
      <div className="gopd-modal" role="dialog" aria-modal="true" onMouseDown={e => e.stopPropagation()}>
        <div className="gopd-modal-header">
          <div className="gopd-modal-title">Select User</div>
          <button className="gopd-modal-close" onClick={onClose} aria-label="Close" title="Close">×</button>
        </div>
        <div className="gopd-modal-body">
          <input ref={inputRef} className="gopd-modal-search" placeholder="Name / Email…" value={q} onChange={e => setQ(e.target.value)} />
          <table className="gopd-modal-table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
            <tbody>
              {filtered.map(u => (
                <tr key={u.id} className="gopd-modal-row" onClick={() => onSelect(u)}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>{u.role}</td>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={3} className="gopd-modal-empty">No users found</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function UserDateSummaryFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();
  const { shifts, fetchShifts } = useClinicStore(useShallow((s) => ({ shifts: s.shifts, fetchShifts: s.fetchShifts })));

  const [userId, setUserId] = useFilterState('userId', '');
  const [userName, setUserName] = useFilterState('userName', '');
  const [date, setDate] = useFilterState('date', todayStr());
  const [shift, setShift] = useFilterState('shift', 'ALL');
  const [showLookup, setShowLookup] = useState(false);

  useEffect(() => { if (shifts.length === 0) fetchShifts().catch((err) => toast.error(err?.message || 'Failed to load shifts')); }, []);

  function handleSelect(u) {
    setUserId(u.id);
    setUserName(u.name);
    setShowLookup(false);
  }

  const handleOk = () => {
    if (!userId) return;
    const params = new URLSearchParams({ userId, userName, date, shift });
    navigate(`/clinic/reports/user-date-summary/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      {showLookup && <UserLookupModal onSelect={handleSelect} onClose={() => setShowLookup(false)} />}

      <div className="cwf-center">
        <div className="cwf-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Date wise Summary</span>
            <span className="cwf-title-right">Date wise Summary</span>
          </div>

          <div className="cwf-body">
            <div className="cwf-row">
              <label className="cwf-lbl">User ID</label>
              <div className="cwf-field-group">
                <input className="cwf-input" style={{ width: 200 }} value={userName} readOnly placeholder="Select user…" />
                <button type="button" className="ddp-lookup-btn" onClick={() => setShowLookup(true)} aria-label="Select user" title="Select user">…</button>
              </div>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Date</label>
              <div className="cwf-field-group">
                <input type="date" className="cwf-input" value={date} onChange={e => setDate(e.target.value)} />
              </div>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Shift</label>
              <div className="cwf-field-group">
                <select className="cwf-input" value={shift} onChange={e => setShift(e.target.value)}>
                  <option value="ALL">ALL</option>
                  {shifts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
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
