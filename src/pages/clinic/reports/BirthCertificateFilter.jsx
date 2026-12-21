import { useNavigate } from 'react-router-dom';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import './ConsultantWiseFilter.scss';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const todayStr = () => new Date().toISOString().split('T')[0];
const firstOfMonthStr = () => { const d = new Date(); d.setDate(1); return d.toISOString().split('T')[0]; };

export default function BirthCertificateFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();
  const [fromDate, setFromDate] = useFilterState('fromDate', firstOfMonthStr());
  const [toDate, setToDate] = useFilterState('toDate', todayStr(), { follows: fromDate });

  const handleOk = () => {
    const params = new URLSearchParams({ fromDate, toDate });
    navigate(`/clinic/reports/birth-certificate/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports</span>
            <span className="cwf-title-right">Birth Certificate Report</span>
          </div>

          <div className="cwf-body">
            <div className="cwf-row">
              <label className="cwf-lbl">Date From :</label>
              <div className="cwf-field-group">
                <input type="date" className="cwf-input" value={fromDate} onChange={e => setFromDate(e.target.value)} />
              </div>
            </div>
            <div className="cwf-row">
              <label className="cwf-lbl">Date To :</label>
              <div className="cwf-field-group">
                <input type="date" className="cwf-input" value={toDate} onChange={e => setToDate(e.target.value)} />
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
