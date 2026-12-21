import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import './ConsultantWiseFilter.scss';
import './WardWisePaymentDistributionFilter.scss';
import { API_BASE_URL } from '../../../config';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
const API = `${API_BASE_URL}/api/clinic`;

const todayStr = () => new Date().toISOString().split('T')[0];
const daysAgoStr = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().split('T')[0]; };

export default function WardWisePaymentDistributionFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();

  const [wards, setWards] = useState([]);
  const [selectedWards, setSelectedWards] = useFilterState('selectedWards', new Set());

  const [admissionFrom, setAdmissionFrom] = useFilterState('admissionFrom', '');
  const [admissionTo, setAdmissionTo] = useFilterState('admissionTo', '', { follows: admissionFrom });

  const [dateFrom, setDateFrom] = useFilterState('dateFrom', daysAgoStr(30));
  const [dateTo, setDateTo] = useFilterState('dateTo', todayStr(), { follows: dateFrom });

  const [salary, setSalary] = useFilterState('salary', '');
  const [sharePercent, setSharePercent] = useFilterState('sharePercent', '');
  const [otherAdd, setOtherAdd] = useFilterState('otherAdd', '');
  const [otherLess, setOtherLess] = useFilterState('otherLess', '');

  // Patient Type (owner, 2026-12-05): this statement is the doctors' payment;
  // panel money comes from the company, so Cash is the default. Cash = every
  // file that is not panel (jazzcash / cc / complementary included).
  const [patientType, setPatientType] = useFilterState('patientType', 'cash');

  const [includeEmergency, setIncludeEmergency] = useFilterState('includeEmergency', false);
  const [includeIndoor, setIncludeIndoor] = useFilterState('includeIndoor', false);

  useEffect(() => {
    fetch(`${API}/room-categories`)
      .then(r => r.json())
      .then(j => {
        const list = j.data || [];
        setWards(list); // none ticked by default — pick the ward(s) to report on
      })
      .catch((err) => toast.error(err?.message || 'Failed to load wards'));
  }, []);

  const toggleWard = (id) => {
    setSelectedWards(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handlePreview = () => {
    if (!selectedWards.size) { toast.error('Tick at least one Ward'); return; }
    const params = new URLSearchParams({
      admissionFrom, admissionTo, dateFrom, dateTo,
      wardIds: [...selectedWards].join(','),
      salary, sharePercent, otherAdd, otherLess,
      patientType,
      includeEmergency: includeEmergency ? '1' : '0',
      includeIndoor: includeIndoor ? '1' : '0',
    });
    navigate(`/clinic/reports/ward-wise-payment-distribution/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window wpd-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Ward Wise Payment Distribution</span>
            <span className="cwf-title-right">Ward Wise Payment Distribution</span>
          </div>

          <div className="cwf-body">

            <div className="wpd-fromto-labels">
              <span className="wpd-fromto-lbl">From</span>
              <span className="wpd-fromto-lbl">To</span>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Admission #</label>
              <input type="text" className="cwf-input wpd-half" placeholder="(first)" value={admissionFrom} onChange={e => setAdmissionFrom(e.target.value)} />
              <input type="text" className="cwf-input wpd-half" placeholder="999999999" value={admissionTo} onChange={e => setAdmissionTo(e.target.value)} />
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Date</label>
              <input type="date" className="cwf-input wpd-half" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
              <input type="date" className="cwf-input wpd-half" value={dateTo} onChange={e => setDateTo(e.target.value)} />
            </div>

            <div className="wpd-wards-block">
              <label className="wpd-wards-lbl">Wards</label>
              <div className="wpd-checklist">
                {wards.map(w => (
                  <label key={w.id} className="wpd-check-row">
                    <input type="checkbox" checked={selectedWards.has(w.id)} onChange={() => toggleWard(w.id)} />
                    {w.code} - {w.name}
                  </label>
                ))}
                {!wards.length && <div className="wpd-empty">Loading wards…</div>}
              </div>
            </div>

            <div className="wpd-calc-grid">
              <div className="cwf-row">
                <label className="cwf-lbl">Salary</label>
                <input type="number" className="cwf-input wpd-calc-input" value={salary} onChange={e => setSalary(e.target.value)} />
                <label className="cwf-lbl wpd-lbl2">Other (Add)</label>
                <input type="number" className="cwf-input wpd-calc-input" value={otherAdd} onChange={e => setOtherAdd(e.target.value)} />
              </div>
              <div className="cwf-row">
                <label className="cwf-lbl">Share %</label>
                <input type="number" className="cwf-input wpd-calc-input" value={sharePercent} onChange={e => setSharePercent(e.target.value)} />
                <label className="cwf-lbl wpd-lbl2">Other (Less)</label>
                <input type="number" className="cwf-input wpd-calc-input" value={otherLess} onChange={e => setOtherLess(e.target.value)} />
              </div>
            </div>

            <div className="wpd-ptype" role="radiogroup" aria-label="Patient Type">
              <span className="cwf-lbl">Patient Type</span>
              {[['cash', 'Cash'], ['panel', 'Panel'], ['both', 'Both (Cash + Panel)']].map(([v, label]) => (
                <label key={v} className="cwf-chk-label">
                  <input type="radio" name="wpd-patient-type" value={v} checked={patientType === v} onChange={() => setPatientType(v)} />
                  {label}
                </label>
              ))}
            </div>

            <div className="wpd-toggles">
              <label className="cwf-chk-label">
                <input type="checkbox" checked={includeEmergency} onChange={e => setIncludeEmergency(e.target.checked)} />
                Include Emergency
              </label>
              <label className="cwf-chk-label">
                <input type="checkbox" checked={includeIndoor} onChange={e => setIncludeIndoor(e.target.checked)} />
                Include Indoor
              </label>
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
