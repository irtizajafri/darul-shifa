import { useNavigate } from 'react-router-dom';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import '../reports/ConsultantWiseFilter.scss';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';

const STAGES = [
  ['all', 'All'],
  ['opd-bill', 'OPD Bill'],
  ['distribution', 'Distribution OPD'],
  ['billing', 'Billing (OPD)'],
];
const CHANGES = [
  ['all', 'All'],
  ['open', 'Reopened'],
  ['closed', 'Closed'],
];

// Clinic → Panels → Reports → OPD Status History (migration 112): every
// close / reopen of a Panel OPD file. Same filters as the IPD Status Change
// History Report; the endpoint has no params, the View page filters.
export default function OpdStatusHistoryFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();

  const [stage, setStage] = useFilterState('stage', 'all');
  const [toStatus, setToStatus] = useFilterState('toStatus', 'all');
  const [fromDate, setFromDate] = useFilterState('fromDate', '');
  const [toDate, setToDate] = useFilterState('toDate', '', { follows: fromDate });
  const [search, setSearch] = useFilterState('search', '');

  const handlePreview = () => {
    const params = new URLSearchParams({ stage, toStatus, fromDate, toDate, search: search.trim() });
    navigate(`/clinic/panels/opd-status-history/view?${params}`);
  };

  const radios = (name, list, value, set) => (
    <div className="cwf-radios">
      {list.map(([v, l]) => (
        <label key={v} className="cwf-radio-label">
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => set(v)} />
          {l}
        </label>
      ))}
    </div>
  );

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Panels — OPD Status History</span>
            <span className="cwf-title-right">OPD Status History</span>
          </div>

          <div className="cwf-body">
            <div className="cwf-row">
              <label className="cwf-lbl">File Part</label>
              {radios('stage', STAGES, stage, setStage)}
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Change</label>
              {radios('toStatus', CHANGES, toStatus, setToStatus)}
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Changed At</label>
              <div className="cwf-field-group">
                <span className="cwf-sub-lbl">From</span>
                <input type="date" className="cwf-input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="cwf-field-group">
                <span className="cwf-sub-lbl">To</span>
                <input type="date" className="cwf-input" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
              <span className="cwf-sub-lbl">(blank = all)</span>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Search</label>
              <input
                type="text"
                className="cwf-input"
                style={{ width: 260 }}
                placeholder="Slip # or Patient"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handlePreview(); }}
              />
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
