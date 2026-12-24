import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, DoorOpen } from 'lucide-react';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import { useAuthStore, SUPER_ADMIN_EMAIL } from '../../store/useAuthStore';
import { canAdmin } from '../../utils/permissions';
import './CancelSlip.scss';
import { API_BASE_URL } from '../../config';
import { fullPatientName } from '../../utils/patientName';

const API = `${API_BASE_URL}/api/clinic`;

const REASONS = [
  'Wrong Entry',
  'Duplicate Slip',
  'Patient Left',
  'Payment Refunded',
  'Blood Donated',
  'Test Cancelled',
  'Other',
];

function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  const day   = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const year  = dt.getFullYear();
  const time  = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${day}-${month}-${year} ${time}`;
}

function fmt2(n) { return Number(n || 0).toFixed(2); }

// Antenatal registrations come from their own table (row.source), with their
// own cancel endpoint; every other row is an OPD slip.
const cancelUrl = (row) => `${API}/opd/cancel/${row.source === 'antenatal' ? 'antenatal/' : ''}${row.id}`;

export default function CancelSlip() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  // The Super Admin, or Admin → this option (owner, 2026-12-16).
  const isMaster = Boolean(user?.isSuperAdmin) || user?.email === SUPER_ADMIN_EMAIL || canAdmin(user, 'cancel-any-date');

  // Search (nothing loads until the user actually searches)
  const [searchTerm, setSearchTerm] = useState('');
  const [searching,  setSearching]  = useState(false);
  const [searched,   setSearched]   = useState(false);
  const [todaySlips, setTodaySlips] = useState(null); // cached today's active slips
  const [results,    setResults]    = useState([]);

  // Selected slip
  const [visit,   setVisit]   = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving,  setSaving]  = useState(false);

  const [slipCancel, setSlipCancel] = useState(false);
  const [reason,     setReason]     = useState('');
  const [note,       setNote]       = useState('');

  async function handleSearch() {
    setSearching(true);
    try {
      // Superadmin isn't limited to today's business day — searches the
      // whole ClinicOpdVisit table server-side instead of the client-cached
      // today's-list (which would otherwise mean fetching every slip ever
      // created just to filter it in the browser).
      if (isMaster) {
        const res  = await fetch(`${API}/opd/cancel/search?q=${encodeURIComponent(searchTerm.trim())}`);
        const json = await res.json();
        setResults(json.data || []);
        setSearched(true);
        return;
      }

      let list = todaySlips;
      if (!list) {
        const res  = await fetch(`${API}/opd/cancel/today-list`);
        const json = await res.json();
        list = json.data || [];
        setTodaySlips(list);
      }
      const term = searchTerm.trim().toLowerCase();
      const filtered = term
        ? list.filter(s => s.serialNo?.toLowerCase().includes(term) || s.patientName?.toLowerCase().includes(term))
        : list;
      setResults(filtered);
      setSearched(true);
    } catch {
      toast.error('Search failed');
    } finally {
      setSearching(false);
    }
  }

  async function handleSelect(row) {
    setLoading(true);
    try {
      const res  = await fetch(cancelUrl(row));
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Could not load the slip');
      setVisit(json.data);
    } catch (e) {
      toast.error(e.message || 'Error loading slip');
    } finally {
      setLoading(false);
    }
  }

  function handleReasonChange(val) {
    setReason(val);
    if (val !== 'Other') setNote(val);
    else setNote('');
  }

  function resetToSearch() {
    setVisit(null);
    setSlipCancel(false);
    setReason('');
    setNote('');
    setSearchTerm('');
    setSearched(false);
    setResults([]);
    setTodaySlips(null); // force a fresh fetch next time (list changes after a cancel)
  }

  async function handleSave() {
    if (!slipCancel) return toast.error('Tick the "Slip Cancel" checkbox');
    if (!reason)     return toast.error('Select a reason');

    setSaving(true);
    try {
      const res = await fetch(cancelUrl(visit), {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({
          reason,
          note,
          cancelledBy: user?.name || user?.username || user?.email || '',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Could not cancel');
      if (json.data?.voucherWarning) {
        toast('Slip cancelled — ' + json.data.voucherWarning, { icon: '⚠️', duration: 7000 });
      } else if (json.data?.voucherDrafted) {
        toast.success('Slip cancelled — sent to Pending Draft; the voucher is made when Accounts posts it');
      } else {
        toast.success('Slip cancelled');
      }
      resetToSearch();
    } catch (e) {
      toast.error(e.message || 'Error cancelling slip');
    } finally {
      setSaving(false);
    }
  }

  const totalAmount = visit?.totalAmount || 0;

  return (
    <div className="cnsl-page">
      <ClinicMenuBar />

      <div className="cnsl-toolbar">
        <div className="cnsl-toolbar-icons">
          <button className="cnsl-tbtn cnsl-tbtn--exit" onClick={() => navigate(-1)} title="Exit">
            <DoorOpen size={16} />
          </button>
        </div>
        <span className="cnsl-toolbar-title">Cancel Slip</span>
      </div>

      <div className="cnsl-content">
        {!visit && (
          <>
            <div className="cnsl-search-row">
              <label>Serial #</label>
              <div className="cnsl-search-box">
                <input
                  autoFocus
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSearch()}
                  placeholder="Search by Serial # or patient name"
                />
                <button onClick={handleSearch} disabled={searching} title="Search">
                  <Search size={15} />
                </button>
              </div>
            </div>

            {searched && (
              <table className="cnsl-search-tbl">
                <thead>
                  <tr>
                    <th>Serial #</th>
                    <th>Patient</th>
                    <th>Department</th>
                    <th className="cnsl-td-r">Amount</th>
                    <th>Time</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map(s => (
                    <tr key={`${s.source || 'opd'}-${s.id}`} onClick={() => handleSelect(s)} className={s.status === 'cancelled' ? 'cnsl-row-cancelled' : ''}>
                      <td>{s.serialNo}</td>
                      <td>{s.patientName}</td>
                      <td>{s.department}</td>
                      <td className="cnsl-td-r">{fmt2(s.totalAmount)}</td>
                      <td>{fmtDateTime(s.createdAt)}</td>
                      <td>
                        <span className={`cnsl-status-badge cnsl-status-badge--${s.status === 'cancelled' ? 'cancelled' : 'active'}`}>
                          {s.status === 'cancelled' ? 'Cancelled' : 'Active'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {!results.length && (
                    <tr>
                      <td colSpan={6} className="cnsl-td-empty">
                        No match found {isMaster ? '(All Slips — any date)' : '(all of today\'s slips show here)'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </>
        )}

        {loading && <div className="cnsl-loading">Loading…</div>}

        {!loading && visit && (
          <div className="cnsl-form-card">
            <div className="cnsl-form-row">
              <label className="cnsl-label cnsl-label--serial">Serial #</label>
              <input className="cnsl-input cnsl-input--serial" value={visit.serialNo} readOnly />
              {visit.status === 'cancelled' && (
                <span className="cnsl-status-badge cnsl-status-badge--cancelled">Cancelled</span>
              )}
              <span className="cnsl-dept-badge">{(visit.department || '').toUpperCase()}</span>
            </div>

            <div className="cnsl-separator" />

            <div className="cnsl-form-row">
              <label className="cnsl-label">Date &amp; Time</label>
              <span className="cnsl-value">{fmtDateTime(visit.createdAt)}</span>
              <label className="cnsl-label cnsl-label--inline">Patient Name</label>
              <span className="cnsl-value">{fullPatientName(visit.patientType, visit.patientName)}</span>
            </div>

            <div className="cnsl-form-row">
              <label className="cnsl-label">Age</label>
              <span className="cnsl-value">{visit.age ?? '—'}</span>
              <label className="cnsl-label cnsl-label--inline">Gender</label>
              <span className="cnsl-value cnsl-value--cap">{visit.gender}</span>
            </div>

            <div className="cnsl-form-row">
              <label className="cnsl-label">Phone #</label>
              <span className="cnsl-value">{visit.phoneNo || '—'}</span>
              <label className="cnsl-label cnsl-label--inline">Refered By</label>
              <span className="cnsl-value">{visit.referredBy || '—'}</span>
            </div>

            <div className="cnsl-separator" />

            <table className="cnsl-doc-tbl">
              <thead>
                <tr>
                  <th>Sub Dep.</th>
                  <th>Sub Department</th>
                  <th className="cnsl-td-r">Amount</th>
                  <th>Doctor</th>
                  <th>Doctor</th>
                </tr>
              </thead>
              <tbody>
                {(visit.doctors || []).map(d => (
                  <tr key={d.id}>
                    <td>{d.subDept?.code}</td>
                    <td>{d.subDept?.name}</td>
                    <td className="cnsl-td-r">{fmt2(d.amount)}</td>
                    <td>{d.doctor?.code}</td>
                    <td>{d.doctor?.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="cnsl-separator" />

            {visit.status === 'cancelled' ? (
              <div className="cnsl-already-cancelled">
                <div className="cnsl-already-cancelled-title">This slip is already cancelled</div>
                <div className="cnsl-form-row">
                  <label className="cnsl-label">Reason</label>
                  <span className="cnsl-value">{visit.cancelReason || '—'}</span>
                </div>
                {visit.cancelNote && (
                  <div className="cnsl-form-row">
                    <label className="cnsl-label">Note</label>
                    <span className="cnsl-value">{visit.cancelNote}</span>
                  </div>
                )}
                <div className="cnsl-form-row">
                  <label className="cnsl-label">Cancelled By</label>
                  <span className="cnsl-value">{visit.cancelledBy || '—'}</span>
                  <label className="cnsl-label cnsl-label--inline">Cancelled At</label>
                  <span className="cnsl-value">{fmtDateTime(visit.cancelledAt)}</span>
                </div>
              </div>
            ) : (
              <>
                <div className="cnsl-cancel-box">
                  <label className="cnsl-checkbox-row">
                    <input type="checkbox" checked={slipCancel} onChange={e => setSlipCancel(e.target.checked)} />
                    <span>Slip Cancel</span>
                  </label>

                  <div className="cnsl-form-row">
                    <label className="cnsl-label">Reason</label>
                    <select className="cnsl-select" value={reason} onChange={e => handleReasonChange(e.target.value)}>
                      <option value="">— Select Reason —</option>
                      {REASONS.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>

                  <textarea
                    className="cnsl-textarea"
                    placeholder="Reason detail…"
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    rows={3}
                  />
                </div>

                <div className="cnsl-total-box">
                  <span className="cnsl-total-lbl">Total Amount</span>
                  <span className="cnsl-total-val">{fmt2(totalAmount)}</span>
                </div>
              </>
            )}
          </div>
        )}

        {!loading && visit && (
          <div className="cnsl-footer">
            {visit.status !== 'cancelled' && (
              <button className="cnsl-save-btn" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            )}
            <button className="cnsl-close-btn" onClick={resetToSearch} disabled={saving}>Close</button>
          </div>
        )}
      </div>
    </div>
  );
}
