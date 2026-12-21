import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import './ConsultantWiseFilter.scss';
import './PendingReports.scss';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
// Clinic → Reports → Cash Pending Report (owner, 2026-11-18): the files closed
// with "Goes to Cash Pending", with the Provisional Bill's Bill Amount /
// Discount / Received / Balance — same figures as Transactions → Cash
// Pending Transaction. OK opens the report (A4 portrait, Arial 9pt).

const PKT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' });
const pktToday = () => PKT_DAY.format(new Date());
const SHOW = [['pending', 'Pending'], ['cleared', 'Cleared'], ['all', 'All']];

const blank = () => ({ allDates: true, from: `${pktToday().slice(0, 8)}01`, to: pktToday(), show: 'pending', q: '', receipts: true });

export default function CashPendingReportFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();
  const [f, setF] = useFilterState('f', blank);
  // The To date takes the From date whenever From is picked (owner,
  // 2026-12-14); it can still be changed after.
  const set = (k, v) => setF((x) => ({ ...x, [k]: v, ...(k === 'from' ? { to: v } : {}) }));

  const preview = () => {
    if (!f.allDates) {
      if (!f.from || !f.to) { toast.error('Select the Closed On dates'); return; }
      if (f.from > f.to) { toast.error('From date is after To date'); return; }
    }
    const p = new URLSearchParams({ show: f.show });
    if (!f.allDates) { p.set('from', f.from); p.set('to', f.to); }
    if (f.q.trim()) p.set('q', f.q.trim());
    if (f.receipts) p.set('receipts', '1');
    navigate(`/clinic/reports/cash-pending/view?${p}`);
  };
  const onKey = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); preview(); } };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />
      <div className="cwf-center">
        <div className="cwf-window pdf-window" onKeyDown={onKey}>
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Cash Pending</span>
            <span className="cwf-title-right">Cash Pending Report</span>
          </div>
          <div className="cwf-body">
            <fieldset className="cwf-fieldset pdf-criteria">
              <legend className="cwf-legend">Selection Criteria</legend>

              <div className="cwf-row pdf-dates">
                <label className="cwf-lbl">Closed On</label>
                <input type="date" className="cwf-input" aria-label="Closed on from" value={f.from} disabled={f.allDates} onChange={(e) => set('from', e.target.value)} />
                <span className="pdf-to">to</span>
                <input type="date" className="cwf-input" aria-label="Closed on to" value={f.to} min={f.from} disabled={f.allDates} onChange={(e) => set('to', e.target.value)} />
                <label className="pdf-check"><input type="checkbox" checked={f.allDates} onChange={(e) => set('allDates', e.target.checked)} /> All dates</label>
              </div>

              <div className="cwf-row">
                <label className="cwf-lbl">Show</label>
                <div className="cwf-radios pdf-radios">
                  {SHOW.map(([v, l]) => (
                    <label key={v} className="cwf-radio-label">
                      <input type="radio" name="cpr-show" checked={f.show === v} onChange={() => set('show', v)} /> {l}
                    </label>
                  ))}
                </div>
              </div>

              <div className="cwf-row">
                <label className="cwf-lbl" htmlFor="cpr-q">Search</label>
                <input id="cpr-q" className="cwf-input pdf-wide" value={f.q} onChange={(e) => set('q', e.target.value)} placeholder="Admission #, patient name or phone (blank = all)" autoFocus />
              </div>

              <div className="cwf-row">
                <label className="cwf-lbl" />
                <label className="pdf-check"><input type="checkbox" checked={f.receipts} onChange={(e) => set('receipts', e.target.checked)} /> Show the receipts under each file</label>
              </div>
            </fieldset>

            <div className="cwf-actions">
              <button type="button" className="cwf-btn cwf-btn--ok" onClick={preview}>OK</button>
              <button type="button" className="cwf-btn" onClick={() => setF(blank())}>Clear</button>
              <button type="button" className="cwf-btn" onClick={() => closeReport('/clinic-module')}>Close</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
