import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { DEPARTMENTS } from './departmentNames';
import { monthStr } from './reportDates';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import './ConsultantWiseFilter.scss';
import './DepartmentMonthlyComparisonFilter.scss';

import useFilterState from '../../../hooks/useFilterState';
import { useTabBack } from '../../../utils/tabHistory';
// Same department list as Department wise Patients (owner, 2026-10-29); the
// report counts every spelling of a department under that one name.
const DEPT_OPTIONS = DEPARTMENTS.map((name) => ({ id: name, name }));

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_SHORT[m - 1]}, ${y}`;
};

export default function DepartmentMonthlyComparisonFilter() {
  const navigate = useNavigate();
  const { closeReport } = useTabBack();

  // Whole list by default — first to last.
  const [deptFrom, setDeptFrom] = useFilterState('deptFrom', DEPARTMENTS[0]);
  const [deptTo, setDeptTo] = useFilterState('deptTo', DEPARTMENTS[DEPARTMENTS.length - 1], { follows: deptFrom });

  const [monthPicker, setMonthPicker] = useFilterState('monthPicker', monthStr());
  const [months, setMonths] = useFilterState('months', []); // list of 'YYYY-MM', accumulated via >>

  const addMonth = () => {
    if (!monthPicker) return;
    setMonths(prev => (prev.includes(monthPicker) ? prev : [...prev, monthPicker].sort()));
  };
  const removeMonth = (ym) => setMonths(prev => prev.filter(m => m !== ym));

  const handlePreview = () => {
    if (!months.length) { toast.error('Add at least one Month (with the >> button)'); return; }
    const params = new URLSearchParams({
      deptFrom,
      deptTo,
      months: months.join(','),
    });
    navigate(`/clinic/reports/department-monthly-comparison/view?${params}`);
  };

  return (
    <div className="cwf-page">
      <ClinicMenuBar />

      <div className="cwf-center">
        <div className="cwf-window dmc-window">
          <div className="cwf-titlebar">
            <span className="cwf-title-left">Reports — Department wise Monthly Comparison</span>
            <span className="cwf-title-right">Department wise Monthly Comparison</span>
          </div>

          <div className="cwf-body">

            <div className="dmc-fromto-labels">
              <span className="dmc-fromto-lbl">From</span>
              <span className="dmc-fromto-lbl">To</span>
            </div>

            <div className="cwf-row">
              <label className="cwf-lbl">Department</label>
              <SearchableSelect
                size="sm"
                wrapperClassName="dmc-half"
                options={DEPT_OPTIONS}
                value={deptFrom}
                onChange={v => setDeptFrom(v)}
                getLabel={d => d.name}
                clearable={false}
              />
              <SearchableSelect
                size="sm"
                wrapperClassName="dmc-half"
                options={DEPT_OPTIONS}
                value={deptTo}
                onChange={v => setDeptTo(v)}
                getLabel={d => d.name}
                clearable={false}
              />
            </div>

            <div className="dmc-month-row">
              <label className="cwf-lbl">Month</label>
              <input type="month" className="cwf-input dmc-month-input" value={monthPicker} onChange={e => setMonthPicker(e.target.value)} />
              <button type="button" className="cwf-btn dmc-add-btn" onClick={addMonth}>&gt;&gt;</button>
              <div className="dmc-month-list">
                {months.map(m => (
                  <div key={m} className="dmc-month-item" onClick={() => removeMonth(m)} title="Click to remove">
                    {monthLabel(m)}
                  </div>
                ))}
                {!months.length && <div className="dmc-month-empty">No month added</div>}
              </div>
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
