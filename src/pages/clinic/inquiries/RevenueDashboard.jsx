import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart, Bar, LineChart, Line, AreaChart, Area,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { RefreshCw, ChevronLeft, ChevronRight, BarChart2, TrendingUp, Activity, Maximize2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuthStore } from '../../../store/useAuthStore';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import useModalKeys from '../../../hooks/useModalKeys';
import './RevenueDashboard.scss';
import { API_BASE_URL } from '../../../config';

const API = `${API_BASE_URL}/api/clinic`;

const MN  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MNF = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DN  = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat','Total'];

const PERIODS = [
  { value: 'monthly_daily',  label: 'One Month (Daily)' },
  { value: 'yearly_monthly', label: 'One Year (Monthly)' },
  { value: 'yearly_daily',   label: 'One Year (Daily & Monthly)' },
  { value: 'multi_year',     label: 'Yearly (Multiple Years)' },
];

const PAY_TYPES = [
  { value: 'ALL',           label: 'All' },
  { value: 'Staff',         label: 'Staff' },
  { value: 'Panel',         label: 'Panel' },
  { value: 'Complementary', label: 'Complementary' },
  { value: 'Cash',          label: 'Cash' },
  { value: 'C Card',        label: 'CC' },
  { value: 'JazzCash',      label: 'JazzCash' },
  { value: 'Online',        label: 'Online' },
  { value: 'Discount',      label: 'Discount' },
];

// Payment type tick boxes (owner, 2026-12-17: "cash or cc ek sath dekhna
// hai"). Any mix of the payment types can be ticked; All ticks every one of
// them and every one ticked is All; Discount stands alone (its amount is the
// discount given, not money in). The filter goes to the server as one
// string: 'ALL', 'Discount' or 'Cash,C Card'.
const SELECTABLE_TYPES = PAY_TYPES.map((p) => p.value).filter((v) => v !== 'ALL' && v !== 'Discount');
const payParamOf = (sel) => {
  if (sel.includes('Discount')) return 'Discount';
  if (SELECTABLE_TYPES.every((v) => sel.includes(v))) return 'ALL';
  return SELECTABLE_TYPES.filter((v) => sel.includes(v)).join(',');
};
const payLabelOf = (param) => (param === 'ALL' ? '' : String(param).split(',').map((v) => PAY_TYPES.find((p) => p.value === v)?.label || v).join(' + '));
// What a Patients List row adds to the dashboard — the same rule as the
// server's revenueRowRule: panel and CC are paid later (company / bank), so
// Received + Balance; every other type Received; Discount its discount.
const isLaterPaidType = (pt) => ['panel', 'cc', 'c card', 'credit card'].includes(String(pt || '').trim().toLowerCase());
const revenueAmountOf = (r, isDiscount) => (isDiscount ? Number(r.discount || 0)
  : isLaterPaidType(r.paymentType) ? Number(r.received || 0) + Number(r.balance || 0)
  : Number(r.received || 0));
// Patients a row stands for: the row + its Administrative Expense line (as
// the Patients List counts them); a CC bank line says its own.
const patientsOf = (r) => (r._patients != null ? Number(r._patients) || 0 : 1 + (Number(r.adminExpense) > 0 ? 1 : 0));
// CC on the day the bank paid (owner, 2026-12-30) — same as the server's
// ccMovesToBankDay / ccSlipKeyOfRow: All or a choice with CC in it (not
// Discount); a Patients List row id → its Credit Pending slip key.
const CC_TYPES = ['cc', 'c card', 'credit card'];
const ccMovesToBankDay = (payType) => {
  const list = String(payType || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (list.includes('discount')) return false;
  return !list.length || list.includes('all') || list.some((t) => CC_TYPES.includes(t));
};
const ccSlipKeyOfRow = (id) => {
  const s = String(id || '');
  let m = /^opd_(\d+)_\d+$/.exec(s);
  if (m) return `opd-${m[1]}`;
  if ((m = /^adm_(\d+)$/.exec(s))) return `adv-${m[1]}`;
  if ((m = /^admpay_(\d+)$/.exec(s))) return `rcv-${m[1]}`;
  if ((m = /^opdbalpay_(\d+)$/.exec(s))) return `bal-${m[1]}`;
  return null;
};

const fmtN = (n) => Number(n || 0).toLocaleString('en', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const fmtA = (n) => Number(n || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Payment modes (owner, 2026-11-20): every slip / receipt lands in exactly
// one, so the badges add up to the Total — JazzCash used to be counted in the
// Total and in no badge. Other = Online, Complementary, Staff, anything else.
const MODES = [
  { key: 'panel',    label: 'Panel',    short: 'P' },
  { key: 'cash',     label: 'Cash',     short: 'C' },
  { key: 'cc',       label: 'CC',       short: 'CC' },
  { key: 'jazzcash', label: 'JazzCash', short: 'JC' },
  { key: 'other',    label: 'Other (Online / Compl. / Staff)', short: 'O' },
];
const modeOf = (pt) => {
  const t = String(pt || '').toLowerCase();
  if (t === 'cash' || t === 'private') return 'cash';
  if (t === 'panel') return 'panel';
  if (['c card', 'cc', 'credit card'].includes(t)) return 'cc';
  if (t === 'jazzcash' || t === 'jazz cash') return 'jazzcash';
  return 'other';
};
const MODE_FIELDS = ['totalPatients', 'totalAmount', ...MODES.flatMap((m) => [`${m.key}Patients`, `${m.key}Amount`])];
const zeroModes = () => Object.fromEntries(MODE_FIELDS.map((f) => [f, 0]));
const addModes = (acc, c) => { MODE_FIELDS.forEach((f) => { acc[f] += Number(c?.[f]) || 0; }); return acc; };
// One badge per mode with patients; hover shows its amount.
const modeBadges = (c, withShort = false) => MODES
  .filter((m) => (c?.[`${m.key}Patients`] || 0) > 0)
  .map((m) => (
    <span key={m.key} className={`rd-badge rd-badge--${m.key}`} title={`${m.label}: ${fmtN(c[`${m.key}Patients`])} · Rs ${fmtN(c[`${m.key}Amount`])}`}>
      {c[`${m.key}Patients`]}{withShort ? m.short : ''}
    </span>
  ));
const modeBreakdown = (c) => MODES
  .filter((m) => (c?.[`${m.key}Patients`] || 0) > 0 || (c?.[`${m.key}Amount`] || 0) !== 0)
  .map((m) => `${m.label}: ${fmtN(c[`${m.key}Patients`])} · Rs ${fmtN(c[`${m.key}Amount`])}`)
  .join('\n');

const todayStr = (() => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`;
})();

const fmtStmtDate = (dateStr) => {
  const [y, m, d] = dateStr.split('-');
  return `${d}-${MN[Number(m) - 1]}-${y}`;
};

// Revenue Trend hover: the bar's amount and its patients.
function TrendTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload || {};
  return (
    <div className="rd-tip">
      <div className="rd-tip-label">{p.tipLabel || label}</div>
      <div>Rs {fmtA(p.totalAmount)}</div>
      <div>{fmtN(p.totalPatients)} {Number(p.totalPatients) === 1 ? 'patient' : 'patients'}</div>
    </div>
  );
}

// Short axis numbers for the narrow sidebar chart: 4.5M, 500K.
const fmtShort = (v) => {
  const n = Math.abs(Number(v) || 0);
  if (n >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${+(v / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K`;
  return String(Math.round(v));
};

const CHART_KINDS = {
  bar:  { Chart: BarChart,  Data: Bar,  props: { fill: '#1a3c6e', radius: [2, 2, 0, 0] } },
  line: { Chart: LineChart, Data: Line, props: { stroke: '#1a3c6e', strokeWidth: 2, dot: { r: 2 } } },
  area: { Chart: AreaChart, Data: Area, props: { stroke: '#1a3c6e', fill: '#c8d8f0', strokeWidth: 2 } },
};

// ── Revenue Trend, expanded (owner, 2026-12-24: "ek expand button bhi") ──────
// The sidebar chart full size. On One Month (Daily) it also shows the month
// day by day (the sidebar keeps the twelve months).
function TrendModal({ chartType, setChartType, monthsData, daysData, daysTitle, monthsTitle, onClose }) {
  useModalKeys({ active: true, onEsc: onClose });
  const [series, setSeries] = useState('months');
  const showDays = !!daysData && series === 'days';
  const data = showDays ? daysData : monthsData;
  const kind = CHART_KINDS[chartType] || CHART_KINDS.bar;
  const { Chart, Data } = kind;
  return (
    <div className="rd-stmt-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="rd-stmt-modal rd-trend-modal" role="dialog" aria-modal="true" aria-label="Revenue Trend" onClick={(e) => e.stopPropagation()}>
        <div className="rd-stmt-hdr">
          <span>Revenue Trend — {showDays ? daysTitle : monthsTitle}</span>
          <button className="rd-stmt-close" onClick={onClose} aria-label="Close" title="Close (Esc)">✕</button>
        </div>
        <div className="rd-trend-bar">
          {daysData ? (
            <div className="rd-trend-switch" role="radiogroup" aria-label="Show">
              {[['months', '12 Months'], ['days', 'This Month\'s Days']].map(([k, label]) => (
                <label key={k} className={series === k ? 'is-on' : ''}>
                  <input type="radio" name="rd-trend-series" checked={series === k} onChange={() => setSeries(k)} />
                  {label}
                </label>
              ))}
            </div>
          ) : <span />}
          <div className="rd-ct-toggle">
            <button className={`rd-ct-btn ${chartType === 'bar' ? '--on' : ''}`} onClick={() => setChartType('bar')} aria-label="Bar chart" title="Bar chart"><BarChart2 size={13} /></button>
            <button className={`rd-ct-btn ${chartType === 'line' ? '--on' : ''}`} onClick={() => setChartType('line')} aria-label="Line chart" title="Line chart"><TrendingUp size={13} /></button>
            <button className={`rd-ct-btn ${chartType === 'area' ? '--on' : ''}`} onClick={() => setChartType('area')} aria-label="Area chart" title="Area chart"><Activity size={13} /></button>
          </div>
        </div>
        <div className="rd-trend-body">
          {data.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <Chart data={data} margin={{ top: 12, right: 16, bottom: 8, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} />
                <YAxis tick={{ fontSize: 11 }} width={70} tickFormatter={(v) => fmtN(v)} />
                <Tooltip content={<TrendTip />} />
                <Data dataKey="totalAmount" {...kind.props} />
              </Chart>
            </ResponsiveContainer>
          ) : (
            <div className="rd-stmt-empty">No data</div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Daily Department Statement Modal (double-click a calendar day) ────────────
// Same underlying data as the "Department wise Patients" report — just this
// one day, grouped by department, so the numbers reconcile with the cell.
function DailyStatementModal({ date, payType, onClose, onDeptClick }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useModalKeys({ active: true, onEsc: onClose });

  useEffect(() => {
    // Same payment type ticks as the calendar (e.g. "Cash,C Card"), so the
    // popup's totals equal the cell that was double-clicked.
    const q = new URLSearchParams({ date, ...(payType !== 'ALL' ? { paymentType: payType } : {}) });
    fetch(`${API}/inquiries/daily-department-statement?${q}`)
      .then(r => r.json())
      .then(json => setData(json.data))
      .catch((err) => { setData(null); toast.error(err?.message || 'Failed to load daily statement'); })
      .finally(() => setLoading(false));
  }, [date, payType]);

  return (
    <div className="rd-stmt-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="rd-stmt-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="rd-stmt-hdr">
          <span>Statement for the Date of {fmtStmtDate(date)}{payType !== 'ALL' ? ` — ${payLabelOf(payType)}` : ''}</span>
          <button className="rd-stmt-close" onClick={onClose} aria-label="Close" title="Close">✕</button>
        </div>
        <div className="rd-stmt-body">
          {loading && <div className="rd-stmt-loading">Loading…</div>}
          {!loading && (!data || data.rows.length === 0) && (
            <div className="rd-stmt-empty">No data for this date.</div>
          )}
          {!loading && data && data.rows.length > 0 && (
            <table className="rd-stmt-tbl">
              <thead>
                <tr>
                  <th>Department</th>
                  <th className="num"># of Patients</th>
                  <th className="num">Amount</th>
                  <th className="num">Discount</th>
                  <th className="num">Cancel</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map(r => (
                  <tr
                    key={r.department}
                    className="rd-stmt-dept-row"
                    onClick={() => onDeptClick(r.department)}
                    title={`Open ${r.department} patients for ${fmtStmtDate(date)}`}
                  >
                    <td>{r.department.toUpperCase()}</td>
                    <td className="td-num">{fmtN(r.count)}</td>
                    <td className="td-num">{fmtA(r.amount)}</td>
                    <td className="td-num">{fmtA(r.discount)}</td>
                    <td className="td-num">{fmtN(r.cancel)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="rd-stmt-total-row">
                  <td>TOTAL</td>
                  <td className="td-num">{fmtN(data.total.count)}</td>
                  <td className="td-num">{fmtA(data.total.amount)}</td>
                  <td className="td-num">{fmtA(data.total.discount)}</td>
                  <td className="td-num">{fmtN(data.total.cancel)}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
        {!loading && data && data.rows.length > 0 && (
          <div className="rd-stmt-net">
            <span>Net Received</span>
            <span>{fmtA(data.netReceived)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function RevenueDashboard() {
  const now = new Date();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [period,     setPeriod]     = useState('monthly_daily');
  const [year,       setYear]       = useState(now.getFullYear());
  const [month,      setMonth]      = useState(now.getMonth() + 1);
  const [dept,       setDept]       = useState('ALL');
  const [subDept,    setSubDept]    = useState('ALL');
  const [consultant, setConsultant] = useState('ALL');
  // Opens on Cash (owner's decision 2026-10-20); All is one click away.
  // paySel = the ticked boxes; payType = the filter string sent everywhere.
  const [paySel,     setPaySel]     = useState(['Cash']);
  const payType = payParamOf(paySel);
  const togglePay = (v) => setPaySel((sel) => {
    if (v === 'ALL') return [...SELECTABLE_TYPES];
    if (v === 'Discount') return sel.includes('Discount') ? [...SELECTABLE_TYPES] : ['Discount'];
    const base = sel.includes('Discount') ? [] : sel;
    const next = base.includes(v) ? base.filter((x) => x !== v) : [...base, v];
    return next.length ? next : [...SELECTABLE_TYPES];   // nothing left ticked → All
  });
  const [chartType,  setChartType]  = useState('bar');
  const [trendOpen,  setTrendOpen]  = useState(false);
  // Latest fetch only — a slower trend reply never lands on another month.
  const fetchSeq = useRef(0);

  const [departments,  setDepartments]  = useState([]);
  const [subDepts,     setSubDepts]     = useState([]);
  const [consultants,  setConsultants]  = useState([]);

  const [dashData, setDashData] = useState(null);
  const [loading,  setLoading]  = useState(false);
  const [lastRun,  setLastRun]  = useState(null);

  const [statementDate, setStatementDate] = useState(null);

  // Load dropdowns on mount
  useEffect(() => {
    fetch(`${API}/departments`).then(r=>r.json()).then(j=>setDepartments(j.data||[])).catch((err) => toast.error(err?.message || 'Failed to load departments'));
    fetch(`${API}/sub-departments`).then(r=>r.json()).then(j=>setSubDepts(j.data||[])).catch((err) => toast.error(err?.message || 'Failed to load sub departments'));
    fetch(`${API}/doctors?minimal=true`).then(r=>r.json()).then(j=>setConsultants(j.data||[])).catch((err) => toast.error(err?.message || 'Failed to load consultants'));
  }, []);

  // monthly_daily reuses Patient List's own endpoint + the same per-row
  // counting as PatientsListReport's uniqueSlips (one count per row — a
  // multi-test visit's extra test-rows each count as their own patient line)
  // instead of the backend's separate SQL aggregation — the two reports
  // previously disagreed because they counted/business-dayed differently even
  // when reading the same underlying data. Yearly/multi-year views get their
  // totals from the backend, built from the same Patients List rows.
  const fetchData = useCallback(async () => {
    setLoading(true);
    const seq = ++fetchSeq.current;
    try {
      if (period === 'monthly_daily') {
        // Revenue Trend (the twelve months) and the same month a year ago
        // come from the server's One Month view — same filters, same
        // Patients List rows (owner, 2026-12-24: the chart had stayed empty
        // here since 2026-10-02). Asked for in parallel; the calendar
        // below doesn't wait for it.
        const trendQ = new URLSearchParams({ period, year, month, department: dept, subDept, consultant, paymentType: payType });
        const trendReq = fetch(`${API}/inquiries/revenue-dashboard?${trendQ}`)
          .then((r) => (r.ok ? r.json() : null)).then((j) => j?.data || null).catch(() => null);
        const daysInMonth = new Date(year, month, 0).getDate();
        const fromDate = `${year}-${String(month).padStart(2,'0')}-01`;
        const nm = month === 12 ? `${year+1}-01` : `${year}-${String(month+1).padStart(2,'0')}`;
        const toDate = `${nm}-01`;
        // Payment type filtered on the server (cash also covers "private",
        // CC its spellings…) — the same filter the day popup and the
        // Department wise Patients report use, so all three agree.
        const params = new URLSearchParams({ fromDate, toDate, fromTime: '08:00:00', toTime: '07:59:59' });
        // Each row by its own type: Panel / CC = Received + Bal. (paid later
        // by the company / bank), others Received; Discount: every row with a
        // discount, amount = Dis. — the same rule as the server's
        // revenueRowRule (owner, 2026-11-17; CC + ticks 2026-12-17).
        const isDiscount = payType === 'Discount';
        if (payType !== 'ALL' && !isDiscount) params.set('paymentTypes', payType);
        const amountOf = (r) => revenueAmountOf(r, isDiscount);
        // CC slips leave their own day and come back on the day the bank
        // paid (Credit Pending → Bank Received), as the server does it.
        const ccOn = ccMovesToBankDay(payType);
        const ccReq = ccOn
          ? fetch(`${API}/inquiries/revenue-dashboard/cc-bank?${new URLSearchParams({ fromDate, toDate })}`)
            .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.message || 'Failed to load CC bank receipts'); return j.data; })
          : Promise.resolve(null);

        const res  = await fetch(`${API}/patient-visits?${params}`);
        const json = await res.json();
        let rows = Array.isArray(json.data) ? json.data : [];
        const cc = await ccReq;
        if (cc) {
          const moved = new Set(cc.movedKeys || []);
          rows = rows.filter((r) => !moved.has(ccSlipKeyOfRow(r.id))).concat(Array.isArray(cc.lines) ? cc.lines : []);
        }

        const filtered = rows.filter(r => {
          if (isDiscount && !(Number(r.discount || 0) > 0)) return false;
          if (dept !== 'ALL' && !(r.department || '').toLowerCase().includes(dept.toLowerCase())) return false;
          if (subDept !== 'ALL' && !(r.subDepartment || '').toLowerCase().includes(subDept.toLowerCase())) return false;
          if (consultant !== 'ALL' && !(r.doctor || '').toLowerCase().includes(consultant.toLowerCase())) return false;
          return true;
        });

        // Business day = 08:00 that day -> 07:59 next day, same convention
        // as everywhere else in this report. Legacy rows (_source:'old')
        // only carry a date + free-text time, not a real timestamp, so they
        // get their own text-based cutoff instead of the millisecond-offset
        // math the new-system rows use.
        // The Patients List sends each row's business day (08:00 PKT →
        // 07:59 next day) — use it so a cell always equals that day's list.
        // The fallback below only covers an older backend without it.
        const bizDay = (r) => {
          if (r.businessDay) return r.businessDay;
          if (r._source === 'old') {
            const datePart = String(r.visitDate).slice(0, 10);
            const [h, m] = String(r.visitTime || '12:00').slice(0, 5).split(':').map(Number);
            if ((h * 60 + m) >= 480) return datePart;
            const d = new Date(datePart + 'T00:00:00Z');
            d.setUTCDate(d.getUTCDate() - 1);
            return d.toISOString().slice(0, 10);
          }
          const t = new Date(new Date(r.visitDate).getTime() - 8 * 3600 * 1000);
          return t.toISOString().slice(0, 10);
        };

        const dayMap = {};
        for (const r of filtered) {
          if (!r.visitDate) continue;
          const day = bizDay(r);
          if (!dayMap[day]) dayMap[day] = { date: day, ...zeroModes() };
          const d   = dayMap[day];
          const amt = amountOf(r);
          const m   = modeOf(r.paymentType);
          // + its Administrative Expense line, same as Patients List's count
          const n   = patientsOf(r);
          d.totalPatients += n;
          d.totalAmount += amt;
          d[`${m}Patients`] += n;
          d[`${m}Amount`] += amt;
        }

        const data = Object.values(dayMap);

        const totalPatients = filtered.reduce((n, r) => n + patientsOf(r), 0);
        const totalAmount   = filtered.reduce((s, r) => s + amountOf(r), 0);
        const daysWithData  = data.filter(d => d.totalAmount > 0).length;
        const dailyAvg      = daysWithData > 0 ? totalAmount / daysWithData : 0;
        const now2          = new Date();
        const dayOfMonth    = (now2.getFullYear() === year && now2.getMonth()+1 === month) ? now2.getDate() : daysInMonth;
        const prognosis     = dayOfMonth > 0 ? (totalAmount / dayOfMonth) * daysInMonth : 0;

        setDashData({ period, year, month, data, summary: { totalPatients, totalAmount, dailyAvg, prognosis, lastYearAmount: 0, daysWithData }, trendData: [] });
        trendReq.then((t) => {
          if (!t || seq !== fetchSeq.current) return;
          // Every one of the twelve months (ending this month, as the server
          // counts them), a month with nothing in it as 0.
          const got = new Map((Array.isArray(t.trendData) ? t.trendData : []).map((x) => [x.label, x]));
          const today = new Date();
          const months = Array.from({ length: 12 }, (_, i) => {
            const at = new Date(today.getFullYear(), today.getMonth() - 11 + i, 1);
            const label = `${MN[at.getMonth()]} ${at.getFullYear()}`;
            return got.get(label) || { label, totalPatients: 0, totalAmount: 0 };
          });
          setDashData((d) => (d && d.period === period && d.year === year && d.month === month
            ? { ...d, trendData: months, summary: { ...d.summary, lastYearAmount: Number(t.summary?.lastYearAmount) || 0 } }
            : d));
        });
      } else {
        const q = new URLSearchParams({ period, year, month, department: dept, subDept, consultant, paymentType: payType });
        const res  = await fetch(`${API}/inquiries/revenue-dashboard?${q}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.message || 'Failed');
        setDashData(json.data);
      }
      setLastRun(new Date());
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [period, year, month, dept, subDept, consultant, payType]);

  // Daily Statement modal row click -> jump straight into the full
  // Department wise Patients report, pre-filtered to that exact department
  // and that single business day, instead of leaving the user to re-enter
  // the same filters manually on the report's own filter screen.
  //
  // toDate must be the NEXT calendar day, not the same day: the business
  // day runs 08:00 that day -> 07:59 the next, so fromDate===toDate would
  // build an inverted (empty) window (e.g. "08:00" to the SAME day's
  // "07:59", which is before it) and silently return zero rows.
  const openDeptReport = (date, deptName) => {
    const next = new Date(`${date}T00:00:00`);
    next.setDate(next.getDate() + 1);
    const nextDateStr = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
    const q = new URLSearchParams({
      fromDate: date, toDate: nextDateStr,
      fromDept: deptName, toDept: deptName,
      fromTime: '08:00', toTime: '07:59',
      reportType: 'detail',
    });
    if (payType !== 'ALL') q.set('types', payType);
    navigate(`/clinic/reports/department-patients/view?${q}`);
  };

  useEffect(() => { fetchData(); }, [fetchData]);

  const fmtLastRun = lastRun
    ? `${String(lastRun.getDate()).padStart(2,'0')} ${MN[lastRun.getMonth()]} ${String(lastRun.getHours()).padStart(2,'0')}:${String(lastRun.getMinutes()).padStart(2,'0')} ${lastRun.getHours()>=12?'PM':'AM'}`
    : '—';

  const prevPeriod = () => {
    if (period === 'monthly_daily') {
      if (month === 1) { setMonth(12); setYear(y => y-1); }
      else setMonth(m => m-1);
    } else if (period === 'yearly_monthly' || period === 'yearly_daily') {
      setYear(y => y-1);
    }
  };
  const nextPeriod = () => {
    if (period === 'monthly_daily') {
      if (month === 12) { setMonth(1); setYear(y => y+1); }
      else setMonth(m => m+1);
    } else if (period === 'yearly_monthly' || period === 'yearly_daily') {
      setYear(y => y+1);
    }
  };

  const summary   = dashData?.summary   || {};
  const trendData = dashData?.trendData || [];
  const rawData   = dashData?.data      || [];

  // ── Calendar (monthly_daily) ──────────────────────────────────────────────
  const renderCalendar = () => {
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstDay    = new Date(year, month-1, 1).getDay();

    const withAmt = rawData.filter(d => d.totalAmount > 0);
    const minAmt  = withAmt.length > 1 ? Math.min(...withAmt.map(d => d.totalAmount)) : -1;
    const maxAmt  = withAmt.length > 1 ? Math.max(...withAmt.map(d => d.totalAmount)) : -1;

    const cells = [];
    for (let i = 0; i < firstDay; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
      const dd = rawData.find(x => x.date === ds) || zeroModes();
      cells.push({ day: d, dateStr: ds, ...dd });
    }
    while (cells.length % 7 !== 0) cells.push(null);

    // Build weeks array (each week = 7 day cells + 1 weekly total)
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) {
      const week = cells.slice(i, i + 7);
      const wTotal = week.reduce((acc, c) => (c ? addModes(acc, c) : acc), zeroModes());
      weeks.push({ days: week, total: wTotal });
    }

    // Column totals: for each day-of-week (0=Sun … 6=Sat)
    const colTotals = Array.from({ length: 7 }, () => zeroModes());
    for (const { days } of weeks) {
      days.forEach((cell, di) => { if (cell) addModes(colTotals[di], cell); });
    }
    const grandColTotal = colTotals.reduce((acc, c) => addModes(acc, c), zeroModes());

    const cellClass = (cell) => {
      if (!cell) return 'rd-cell rd-cell--blank';
      if (cell.totalAmount === 0) return 'rd-cell rd-cell--zero';
      if (cell.dateStr === todayStr) return 'rd-cell rd-cell--today';
      if (maxAmt > 0 && cell.totalAmount === maxAmt) return 'rd-cell rd-cell--max';
      if (minAmt > 0 && cell.totalAmount === minAmt) return 'rd-cell rd-cell--min';
      return 'rd-cell';
    };

    return (
      <div className="rd-calendar">
        <div className="rd-cal-nav">
          <button className="rd-nav-btn" onClick={prevPeriod} aria-label="Previous month" title="Previous month"><ChevronLeft size={16}/></button>
          <span className="rd-cal-title">{MNF[month-1]} {year}</span>
          <button className="rd-nav-btn" onClick={nextPeriod} aria-label="Next month" title="Next month"><ChevronRight size={16}/></button>
        </div>
        <div className="rd-cal-grid">
          <div className="rd-cal-hdr-row">
            {DN.map(d => (
              <div key={d} className={`rd-cal-hdr ${d === 'Total' ? 'rd-cal-hdr--total' : ''}`}>{d}</div>
            ))}
          </div>
          {weeks.map((week, wi) => (
            <div key={wi} className="rd-week-row">
              {week.days.map((cell, di) => (
                <div
                  key={di}
                  className={`${cellClass(cell)}${cell ? ' rd-cell--clickable' : ''}`}
                  onDoubleClick={() => cell && setStatementDate(cell.dateStr)}
                  title={cell ? `${cell.totalPatients > 0 ? `${modeBreakdown(cell)}\n\n` : ''}Double-click for department-wise statement` : undefined}
                >
                  {cell && (
                    <>
                      <div className="rd-cell-day">{cell.day}</div>
                      {cell.totalPatients > 0 && (
                        <>
                          <div className="rd-cell-total">{cell.totalPatients}</div>
                          <div className="rd-cell-amt">{fmtN(cell.totalAmount)}</div>
                          <div className="rd-cell-badges">
                            {modeBadges(cell)}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              ))}
              {/* Weekly Total cell */}
              <div className={`rd-cell rd-cell--week-total ${week.total.totalPatients === 0 ? 'rd-cell--zero' : ''}`}>
                {week.total.totalPatients > 0 && (
                  <>
                    <div className="rd-cell-wk-label">Wk Total</div>
                    <div className="rd-cell-total">{week.total.totalPatients}</div>
                    <div className="rd-cell-amt">{fmtN(week.total.totalAmount)}</div>
                    <div className="rd-cell-badges">
                      {modeBadges(week.total)}
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
          {/* Column (day-of-week) totals row */}
          <div className="rd-week-row rd-col-total-row">
            {colTotals.map((ct, di) => (
              <div key={di} className="rd-cell rd-cell--col-total">
                <div className="rd-cell-wk-label">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][di]}</div>
                <div className="rd-cell-total">{ct.totalPatients}</div>
                <div className="rd-cell-amt">{fmtN(ct.totalAmount)}</div>
                <div className="rd-cell-badges">
                  {modeBadges(ct)}
                </div>
              </div>
            ))}
            {/* Grand total corner */}
            <div className="rd-cell rd-cell--grand-corner">
              <div className="rd-cell-wk-label">Grand</div>
              <div className="rd-cell-total">{grandColTotal.totalPatients}</div>
              <div className="rd-cell-amt">{fmtN(grandColTotal.totalAmount)}</div>
            </div>
          </div>
        </div>
        <div className="rd-cal-legend">
          <span className="rd-leg rd-leg--today">Today</span>
          <span className="rd-leg rd-leg--max">Highest</span>
          <span className="rd-leg rd-leg--min">Lowest</span>
          {MODES.map((m) => <span key={m.key} className={`rd-leg rd-leg--${m.key}`}>{m.label}</span>)}
        </div>
      </div>
    );
  };

  // ── Yearly Monthly Grid ───────────────────────────────────────────────────
  const renderYearlyMonthly = () => {
    const withAmt = rawData.filter(d => d.totalAmount > 0);
    const maxAmt  = withAmt.length > 0 ? Math.max(...withAmt.map(d => d.totalAmount)) : 1;

    return (
      <div className="rd-yearly">
        <div className="rd-cal-nav">
          <button className="rd-nav-btn" onClick={prevPeriod} aria-label="Previous year" title="Previous year"><ChevronLeft size={16}/></button>
          <span className="rd-cal-title">{year}</span>
          <button className="rd-nav-btn" onClick={nextPeriod} aria-label="Next year" title="Next year"><ChevronRight size={16}/></button>
        </div>
        <div className="rd-month-grid">
          {rawData.map(d => (
            <div key={d.month} className={`rd-month-card ${d.totalAmount === maxAmt && maxAmt > 0 ? 'rd-month-card--max' : ''} ${d.totalPatients === 0 ? 'rd-month-card--zero' : ''}`}>
              <div className="rd-mc-name">{MN[d.month-1]}</div>
              <div className="rd-mc-patients">{fmtN(d.totalPatients)}</div>
              <div className="rd-mc-amount">{fmtN(d.totalAmount)}</div>
              <div className="rd-mc-bar-wrap">
                <div className="rd-mc-bar" style={{ width: `${maxAmt > 0 ? (d.totalAmount/maxAmt)*100 : 0}%` }}/>
              </div>
              <div className="rd-mc-sub">
                {modeBadges(d, true)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // ── Multi Year ────────────────────────────────────────────────────────────
  const renderMultiYear = () => {
    const withAmt = rawData.filter(d => d.totalAmount > 0);
    const maxAmt  = withAmt.length > 0 ? Math.max(...withAmt.map(d => d.totalAmount)) : 1;

    return (
      <div className="rd-multiyear">
        <div className="rd-cal-nav">
          <span className="rd-cal-title">All Years</span>
        </div>
        <div className="rd-year-list">
          {rawData.map(d => (
            <div key={d.year} className="rd-year-row">
              <div className="rd-yr-label">{d.year}</div>
              <div className="rd-yr-bar-wrap">
                <div className="rd-yr-bar" style={{ width: `${maxAmt > 0 ? (d.totalAmount/maxAmt)*100 : 0}%` }}/>
              </div>
              <div className="rd-yr-patients">{fmtN(d.totalPatients)} pts</div>
              <div className="rd-yr-amount">{fmtA(d.totalAmount)}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderMain = () => {
    if (loading) return <div className="rd-loading"><RefreshCw size={20} className="rd-spin"/><span>Loading…</span></div>;
    if (period === 'monthly_daily') return renderCalendar();
    if (period === 'yearly_monthly' || period === 'yearly_daily') return renderYearlyMonthly();
    if (period === 'multi_year') return renderMultiYear();
    return null;
  };

  // The expanded chart's "This Month's Days" — every day of the month shown
  // on the calendar, zero where nothing came in.
  const viewYear = dashData?.year || year;
  const viewMonth = dashData?.month || month;
  const daysData = period === 'monthly_daily' && dashData?.period === 'monthly_daily'
    ? Array.from({ length: new Date(viewYear, viewMonth, 0).getDate() }, (_, i) => {
      const ds = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
      const d = rawData.find((x) => x.date === ds);
      return { label: String(i + 1), tipLabel: `${i + 1} ${MN[viewMonth - 1]} ${viewYear}`, totalAmount: d?.totalAmount || 0, totalPatients: d?.totalPatients || 0 };
    })
    : null;
  const monthsTitle = period === 'monthly_daily' ? 'last 12 months'
    : period === 'multi_year' ? 'year by year'
      : `${viewYear}, month by month`;
  const daysTitle = `${MNF[viewMonth - 1]} ${viewYear}, day by day`;

  const ChartComp = chartType === 'line' ? LineChart : chartType === 'area' ? AreaChart : BarChart;
  const DataComp  = chartType === 'line' ? Line       : chartType === 'area' ? Area      : Bar;
  const dataProps = chartType === 'bar'
    ? { fill: '#1a3c6e', radius: [2,2,0,0] }
    : chartType === 'line'
    ? { stroke: '#1a3c6e', strokeWidth: 2, dot: { r:2 } }
    : { stroke: '#1a3c6e', fill: '#c8d8f0', strokeWidth: 2 };

  return (
    <div className="rd-page">
      <ClinicMenuBar />

      <div className="rd-body">
        {/* ─── Left Sidebar ─── */}
        <div className="rd-sidebar">

          <div className="rd-filter-group">
            <label className="rd-flabel">Period Selection</label>
            <select className="rd-select" value={period} onChange={e => { setPeriod(e.target.value); }}>
              {PERIODS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>

          <button className="rd-last-run" onClick={fetchData} disabled={loading}>
            <RefreshCw size={12} className={loading ? 'rd-spin' : ''}/>
            Last Run {fmtLastRun}
          </button>

          <div className="rd-filter-group">
            <label className="rd-flabel">Department</label>
            <SearchableSelect
              options={['ALL', ...departments.map(d => d.name)]}
              value={dept}
              onChange={v => { setDept(v); setSubDept('ALL'); }}
              clearable={false}
              size="sm"
            />
          </div>

          <div className="rd-filter-group">
            <label className="rd-flabel">Sub Dep.</label>
            <SearchableSelect
              options={['ALL', ...subDepts.map(d => d.name)]}
              value={subDept}
              onChange={v => setSubDept(v)}
              clearable={false}
              size="sm"
            />
          </div>

          <div className="rd-filter-group">
            <label className="rd-flabel">RMO / Consultant</label>
            <SearchableSelect
              options={['ALL', ...consultants.map(d => d.name)]}
              value={consultant}
              onChange={v => setConsultant(v)}
              clearable={false}
              size="sm"
            />
          </div>

          <div className="rd-radio-grid" role="group" aria-label="Payment type">
            {PAY_TYPES.map(pt => {
              const on = pt.value === 'ALL' ? payType === 'ALL'
                : pt.value === 'Discount' ? payType === 'Discount'
                : payType !== 'Discount' && paySel.includes(pt.value);
              return (
                <label key={pt.value} className={`rd-radio-item ${on ? 'rd-radio-item--active' : ''}`}>
                  <input type="checkbox" value={pt.value} checked={on} onChange={() => togglePay(pt.value)}/>
                  {pt.label}
                </label>
              );
            })}
          </div>

          <div className="rd-chart-header">
            <span className="rd-chart-title">Revenue Trend</span>
            <div className="rd-ct-toggle">
              <button className={`rd-ct-btn ${chartType==='bar'?'--on':''}`} onClick={()=>setChartType('bar')} aria-label="Bar chart" title="Bar chart"><BarChart2 size={11}/></button>
              <button className={`rd-ct-btn ${chartType==='line'?'--on':''}`} onClick={()=>setChartType('line')} aria-label="Line chart" title="Line chart"><TrendingUp size={11}/></button>
              <button className={`rd-ct-btn ${chartType==='area'?'--on':''}`} onClick={()=>setChartType('area')} aria-label="Area chart" title="Area chart"><Activity size={11}/></button>
              <button className="rd-ct-btn rd-ct-btn--expand" onClick={() => setTrendOpen(true)} aria-label="Expand chart" title="Expand — open the chart full size"><Maximize2 size={11}/></button>
            </div>
          </div>

          <div className="rd-chart-wrap">
            <ResponsiveContainer width="100%" height={150}>
              <ChartComp data={trendData} margin={{ top:4, right:4, bottom:28, left:4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false}/>
                <XAxis dataKey="label" tick={{ fontSize:8 }} angle={-40} textAnchor="end" interval={0}/>
                <YAxis tick={{ fontSize:8 }} width={34} tickFormatter={fmtShort}/>
                <Tooltip content={<TrendTip />}/>
                <DataComp dataKey="totalAmount" {...dataProps}/>
              </ChartComp>
            </ResponsiveContainer>
          </div>

          <div className="rd-prognosis-box">
            <div className="rd-prog-row"><span>Prognosis:</span><strong>{fmtA(summary.prognosis)}</strong></div>
            <div className="rd-prog-row"><span>{MN[(dashData?.month||month)-1]}, {(dashData?.year||year)-1}:</span><strong>{fmtA(summary.lastYearAmount)}</strong></div>
          </div>
        </div>

        {/* ─── Main Content ─── */}
        <div className="rd-main">
          {renderMain()}

          {/* Summary Bar */}
          <div className="rd-summary">
            <div className="rd-sum-left">
              <div className="rd-sum-item">
                <div className="rd-sum-lbl">Daily Avg.</div>
                <div className="rd-sum-val">{fmtA(summary.dailyAvg)}</div>
              </div>
              <div className="rd-sum-sep"/>
              <div className="rd-sum-item">
                <div className="rd-sum-lbl">Prognosis</div>
                <div className="rd-sum-val">{fmtA(summary.prognosis)}</div>
              </div>
              <div className="rd-sum-sep"/>
              <div className="rd-sum-item">
                <div className="rd-sum-lbl">{MN[(dashData?.month||month)-1]}, {(dashData?.year||year)-1}</div>
                <div className="rd-sum-val">{fmtA(summary.lastYearAmount)}</div>
              </div>
            </div>
            <div className="rd-sum-right">
              <div className="rd-sum-big">
                <span className="rd-sum-icon">👥</span>
                <div>
                  <div className="rd-sum-lbl">Total Patients:</div>
                  <div className="rd-sum-big-val rd-sum-big-val--p">{fmtN(summary.totalPatients)}</div>
                </div>
              </div>
              <div className="rd-sum-big">
                <span className="rd-sum-icon">💰</span>
                <div>
                  <div className="rd-sum-lbl">Total Amount:</div>
                  <div className="rd-sum-big-val rd-sum-big-val--a">{fmtA(summary.totalAmount)}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {trendOpen && (
        <TrendModal
          chartType={chartType}
          setChartType={setChartType}
          monthsData={trendData}
          daysData={daysData}
          monthsTitle={monthsTitle}
          daysTitle={daysTitle}
          onClose={() => setTrendOpen(false)}
        />
      )}

      {statementDate && (
        <DailyStatementModal
          date={statementDate}
          payType={payType}
          onClose={() => setStatementDate(null)}
          onDeptClick={(deptName) => openDeptReport(statementDate, deptName)}
        />
      )}
    </div>
  );
}
