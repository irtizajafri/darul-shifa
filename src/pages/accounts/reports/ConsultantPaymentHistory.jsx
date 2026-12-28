import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import { useAuthStore } from '../../../store/useAuthStore';
import { openPrintWindow } from '../../../utils/printRelay';
import { openReportPreview } from './reportPreview';
import VoucherSearch from '../../../components/accounts/VoucherSearch';
import { API_BASE_URL } from '../../../config';

import useFilterState from '../../../hooks/useFilterState';
const CLINIC_API = `${API_BASE_URL}/api/clinic`;
const ACCOUNTS_API = `${API_BASE_URL}/api/accounts`;

const todayStr = () => new Date().toISOString().slice(0, 10);
const firstOfMonth = () => `${todayStr().slice(0, 8)}01`;

const fmtDateShort = (d) => {
  if (!d) return '';
  const dt = new Date(d);
  return `${String(dt.getDate()).padStart(2, '0')}-${String(dt.getMonth() + 1).padStart(2, '0')}-${dt.getFullYear()}`;
};
const fmt2 = (n) =>
  Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// 'YYYY-MM-DD' → "01-December-2026 Tuesday" (same as the Clinic Date Wise Summary).
const fmtDayWithName = (key) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return '—';
  const d = new Date(`${key}T00:00:00Z`);
  return `${String(d.getUTCDate()).padStart(2, '0')}-${MONTHS_LONG[d.getUTCMonth()]}-${d.getUTCFullYear()} ${DAYS[d.getUTCDay()]}`;
};
// 'YYYY-MM-DD' → "01-Dec-2026"
const fmtDayShort = (key) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return 'All';
  const [y, m, d] = key.split('-');
  return `${d}-${MONTHS_SHORT[Number(m) - 1]}-${y}`;
};
const printedAtText = (dt = new Date()) => {
  const h = dt.getHours();
  return `${String(dt.getDate()).padStart(2, '0')}-${MONTHS_SHORT[dt.getMonth()]}-${dt.getFullYear()} `
    + `${String(h % 12 || 12).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}:${String(dt.getSeconds()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

// Date Wise Summary — laid out like Clinic → Consultant Wise → Date Wise Summary.
const DWS_CSS = `
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:Tahoma,Arial,sans-serif; font-size:11px; color:#000; background:#fff; padding:20px 26px; }
  table { width:100%; border-collapse:collapse; }
  table.dws-head td { padding:3px 6px; font-size:10.5px; }
  table.dws-head .dws-title td { font-size:14px; font-weight:700; text-align:center; text-decoration:underline; padding-bottom:8px; }
  table.dws-head .dws-info td { border-top:1px solid #bbb; border-bottom:1px solid #bbb; font-weight:700; }
  table.dws-head .dws-range td { background:#f8e8e8; font-weight:700; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  table.dws-head .c { text-align:center; } table.dws-head .r { text-align:right; }
  table.dws-table { margin-top:10px; }
  .dws-table th { background:#1a3c6e; color:#fff; padding:5px 8px; text-align:left; font-size:10.5px; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .dws-table th.num, .dws-table td.num { text-align:right; }
  .dws-table td { padding:4px 8px; border-bottom:1px solid #ddd; font-size:10.5px; font-weight:700; }
  .dws-table td.num { font-variant-numeric:tabular-nums; }
  .dws-table tr.dws-status td { background:#c7c7c7; padding:5px 8px; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .dws-table tr.dws-empty td { font-weight:400; color:#555; font-style:italic; }
  .dws-table tr.dws-sub td { background:#dce8d4; border-top:1px solid #5a8a4a; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .dws-table tr.dws-grand td { background:#eef2f8; border-top:2px solid #1a3c6e; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .dws-sign { display:flex; justify-content:space-between; margin-top:40px; font-size:10.5px; }
  .dws-sign div { text-align:center; min-width:140px; }
  .dws-sign .line { border-top:1px solid #333; padding-top:2px; margin-bottom:2px; min-height:14px; }
`;

function dateWiseSummaryHtml({ data, printBy, meta }) {
  const groups = data.statusGroups || [];
  const dateBasis = { N: 'by slip date', Y: 'by voucher date' };
  let body = '';
  groups.forEach((g) => {
    body += `<tr class="dws-status"><td colspan="3">${esc(g.label)} <span style="font-weight:400">(${dateBasis[g.status] || ''})</span></td></tr>`;
    const days = g.days || [];
    if (!days.length) body += `<tr class="dws-empty"><td colspan="3">No ${g.status === 'N' ? 'un-paid' : 'paid'} fees in these dates</td></tr>`;
    days.forEach((d) => {
      body += `<tr><td>${fmtDayWithName(d.date)}</td><td class="num">${d.count}</td><td class="num">${fmt2(d.total)}</td></tr>`;
    });
    if (groups.length > 1) body += `<tr class="dws-sub"><td>${esc(g.label)} Total</td><td class="num">${g.count || 0}</td><td class="num">${fmt2(g.total)}</td></tr>`;
  });
  const grandCount = groups.reduce((s, g) => s + (g.count || 0), 0);
  return `<!DOCTYPE html><html><head><title>Consultant Date Wise Summary</title><style>${DWS_CSS}</style></head><body>
    <table class="dws-head">
      <tr class="dws-title"><td colspan="3">Consultant Date wise Summary</td></tr>
      <tr class="dws-info"><td>Date &amp; Time: ${esc(printedAtText())}</td><td class="c">Printed By: ${esc(printBy || '')}</td><td class="r">${esc(meta.opdIndoor)} · ${esc(meta.paymentType)}</td></tr>
      <tr class="dws-range"><td>Voucher Date: ${fmtDayShort(meta.dateFrom)}</td><td class="c">To:</td><td class="r">${fmtDayShort(meta.dateTo)}</td></tr>
      <tr><td colspan="3">Consultant: ${esc(meta.consultantText)}</td></tr>
    </table>
    <table class="dws-table">
      <thead><tr><th>Date</th><th class="num">Patients</th><th class="num">Amount</th></tr></thead>
      <tbody>
        ${body}
        <tr class="dws-grand"><td>Grand Total</td><td class="num">${grandCount}</td><td class="num">${fmt2(data.grandTotal)}</td></tr>
      </tbody>
    </table>
    <div class="dws-sign">
      <div><div class="line">${esc(printBy || '')}</div>Prepared By:</div>
      <div><div class="line">&nbsp;</div>Administrator</div>
      <div><div class="line">&nbsp;</div>Receive By:</div>
    </div>
  </body></html>`;
}

const CPH_CSS = `
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:Arial,sans-serif; font-size:10.5px; color:#000; background:#fff; padding:24px 28px; }
  .hdr { display:flex; justify-content:space-between; margin-bottom:10px; }
  .hdr b { font-size:13px; }
  .hdr .sub { font-size:10px; color:#333; }
  table { width:100%; border-collapse:collapse; }
  th { text-align:left; font-size:9.5px; text-decoration:underline; padding:3px 6px; }
  th.amt, td.amt { text-align:right; }
  td { padding:2.5px 6px; font-size:10px; }
  tr.status-row td { background:#c7c7c7; font-weight:700; padding:4px 6px; }
  tr.consultant-row td { font-weight:700; padding-top:6px; }
  tr.sub-total-row td { border-top:1px solid #000; padding-left:22px; }
  tr.grand-total-row td { border-top:1px solid #000; font-weight:700; }
  .footer { margin-top:24px; display:flex; justify-content:space-between; font-size:10px; }
`;

function printConsultantPaymentHistory({ data, printBy, targetWindow, meta }) {
  if (!data || !data.statusGroups.length) { targetWindow?.close(); toast.error('No data to print'); return; }
  const { reportType, statusGroups, grandTotal } = data;
  if (reportType === 'Date Wise') {
    const w = targetWindow && !targetWindow.closed ? targetWindow : openPrintWindow('width=1000,height=800');
    w.document.write(dateWiseSummaryHtml({ data, printBy, meta }));
    w.document.write('<script>window.onafterprint = () => window.close();</script>');
    w.document.close();
    w.focus();
    w.print();
    return;
  }
  const isDetail = reportType === 'Detail';
  // OPD rows have no Admit # — their first column shows the Slip # instead.
  const isOpd = meta?.opdIndoor !== 'IPD';

  let bodyHTML = '';
  statusGroups.forEach((g) => {
    bodyHTML += `<tr class="status-row"><td colspan="${isDetail ? 5 : 5}">${g.label}</td></tr>`;
    g.consultants.forEach((c) => {
      if (isDetail) {
        bodyHTML += `
          <tr class="consultant-row">
            <td>${c.code}</td><td>${c.name}</td><td></td><td class="amt">${fmt2(c.total)}</td><td></td>
          </tr>`;
        c.rows.forEach((r) => {
          bodyHTML += `
            <tr>
              <td>${isOpd ? (r.slipNo || '') : r.admitNo}</td>
              <td>${r.patName}</td>
              <td>${fmtDateShort(r.opDate)}</td>
              <td class="amt">${fmt2(r.amount)}</td>
              <td>${r.voucherNo}</td>
            </tr>`;
        });
      } else {
        bodyHTML += `
          <tr class="consultant-row">
            <td>${c.code}</td><td>${c.name}</td><td>${c.count}</td><td class="amt">${fmt2(c.total)}</td><td></td>
          </tr>
          <tr class="sub-total-row">
            <td></td><td>${c.count}</td><td></td><td class="amt">${fmt2(c.total)}</td><td></td>
          </tr>`;
      }
    });
  });

  const cols = isDetail
    ? [isOpd ? 'Slip #' : 'AdmitNo', 'PatName', 'OpDate', 'Amount', 'VOUNO']
    : ['Con Code', 'Cons Name', '# of Files', 'Amount', 'VOUNO'];

  const html = `<!DOCTYPE html><html><head><title>Consultant Payment History</title><style>${CPH_CSS}</style></head><body>
    <div class="hdr">
      <div>
        <b>Consultant Payments</b>
        <div class="sub">${reportType}</div>
      </div>
    </div>
    <table>
      <thead><tr>${cols.map((c, i) => `<th${i >= 3 ? ' class="amt"' : ''}>${c}</th>`).join('')}</tr></thead>
      <tbody>
        ${bodyHTML}
        <tr class="grand-total-row"><td colspan="3"></td><td class="amt">${fmt2(grandTotal)}</td><td></td></tr>
      </tbody>
    </table>
    <div class="footer"><span>${printBy || ''}</span><span>${new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}</span></div>
  </body></html>`;

  const win = targetWindow && !targetWindow.closed ? targetWindow : openPrintWindow('width=1000,height=800');
  win.document.write(html);
  win.document.write('<script>window.onafterprint = () => window.close();</script>');
  win.document.close();
  win.focus();
  win.print();
}

// value sent to the server → radio label
const REPORT_TYPES = [
  { value: 'Detail', label: 'Detail' },
  { value: 'Summary', label: 'Summary' },
  { value: 'Date Wise', label: 'Date Wise Summary' },
];
const OPD_INDOOR = ['OPD', 'IPD'];
const PAYMENT_TYPES = ['Paid', 'Payable', 'Both'];

const fieldLabelStyle = { fontSize: '0.82rem', fontWeight: 600, color: '#334155', minWidth: 120 };
const rowStyle = { display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '0.85rem' };
const dateInputStyle = { width: '100%', padding: '0.4rem 0.6rem', border: '1px solid #94a3b8', borderRadius: 4, fontSize: '0.82rem', color: '#1e293b', background: '#fff' };
const radioGroupStyle = { display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1.4rem' };
const radioLabelStyle = { display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', color: '#334155', cursor: 'pointer' };

export default function ConsultantPaymentHistory() {
  const { entityType } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [doctors, setDoctors] = useState([]);
  const [consultantFromId, setConsultantFromId] = useFilterState('consultantFromId', '');
  const [consultantToId, setConsultantToId] = useFilterState('consultantToId', '', { follows: consultantFromId });

  const [dateFrom, setDateFrom] = useFilterState('dateFrom', firstOfMonth());
  const [dateTo, setDateTo] = useFilterState('dateTo', todayStr(), { follows: dateFrom });
  const [voucherFrom, setVoucherFrom] = useFilterState('voucherFrom', '');
  const [voucherTo, setVoucherTo] = useFilterState('voucherTo', '', { follows: voucherFrom });

  const [reportType, setReportType] = useFilterState('reportType', 'Summary');
  const [opdIndoor, setOpdIndoor] = useFilterState('opdIndoor', 'OPD');
  const [paymentType, setPaymentType] = useFilterState('paymentType', 'Both');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch(`${CLINIC_API}/doctors?minimal=true`)
      .then((r) => r.json())
      .then((j) => setDoctors(j.data || []))
      .catch((err) => toast.error(err?.message || 'Failed to load doctors'));
  }, [entityType]);

  const handleGenerate = async () => {
    setLoading(true);
    // Opens the report's preview (toolbar: Print, Excel, Refresh…) once it's built.
    const printWin = openReportPreview({ navigate, entityType, reportKey: 'consultant-payment-history', title: 'Consultant Payment History', regenerate: () => handleGenerate() });
    try {
      const from = doctors.find((d) => String(d.id) === String(consultantFromId));
      const to = doctors.find((d) => String(d.id) === String(consultantToId));

      const params = new URLSearchParams({ entityType, dateFrom, dateTo, reportType, opdIndoor, paymentType });
      if (from) params.set('consultantFrom', from.code);
      if (to) params.set('consultantTo', to.code);
      if (voucherFrom) params.set('voucherFrom', voucherFrom);
      if (voucherTo) params.set('voucherTo', voucherTo);

      const r = await fetch(`${ACCOUNTS_API}/consultant-payment-history?${params}`);
      const j = await r.json();
      if (!r.ok || j?.ok === false) throw new Error(j?.message || 'Failed');
      const docText = (d) => (d ? `${d.code} — ${d.name}` : '');
      const consultantText = !from && !to ? 'All'
        : from && to && from.id === to.id ? docText(from)
          : `${docText(from) || '(first)'}  To  ${docText(to) || '(last)'}`;
      printConsultantPaymentHistory({
        data: j.data, printBy: user?.name || '', targetWindow: printWin,
        meta: { dateFrom, dateTo, opdIndoor, paymentType, consultantText },
      });
    } catch (err) {
      if (!printWin.filled) printWin.close();
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ padding: '2rem' }}>
      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: '#64748b', marginBottom: '1.25rem' }}>
        <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}>
          <ArrowLeft size={13} /> Reports
        </button>
        <span>›</span>
        <span style={{ color: '#1e293b', fontWeight: 600 }}>Consultant Payment History</span>
      </div>

      {/* Title */}
      <div style={{ fontWeight: 800, fontSize: '1.15rem', color: '#1e293b', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '1.5rem' }}>
        Consultant Payment History
      </div>

      {/* Main box — Crystal Reports style, mirrors GL Balance Report */}
      <div style={{ border: '2px solid #94a3b8', borderRadius: 6, overflow: 'hidden', maxWidth: 640, background: '#fff' }}>

        <div style={{ background: '#e2e8f0', borderBottom: '1px solid #94a3b8', padding: '0.4rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <UserCheck size={14} color="#475569" />
          <span style={{ fontSize: '0.78rem', color: '#334155', fontWeight: 600 }}>Reports › Consultant Payments</span>
        </div>

        <div style={{ padding: '1.25rem 1.5rem 1rem' }}>

          {/* Consultant code range */}
          <div style={rowStyle}>
            <span style={fieldLabelStyle}>Consultant Code</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>From</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <SearchableSelect
                  options={doctors} value={consultantFromId} onChange={setConsultantFromId}
                  placeholder="(first)" getLabel={(d) => `${d.code} — ${d.name}`} getKey={(d) => d.id}
                />
              </div>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>To</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <SearchableSelect
                  options={doctors} value={consultantToId} onChange={setConsultantToId}
                  placeholder="(last)" getLabel={(d) => `${d.code} — ${d.name}`} getKey={(d) => d.id}
                />
              </div>
            </div>
          </div>

          {/* Voucher Date range */}
          <div style={rowStyle}>
            <span style={fieldLabelStyle}>Voucher Date</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>From</span>
              <div style={{ flex: 1 }}>
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} style={dateInputStyle} />
              </div>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>To</span>
              <div style={{ flex: 1 }}>
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} style={dateInputStyle} />
              </div>
            </div>
          </div>

          {/* Voucher # range */}
          <div style={rowStyle}>
            <span style={fieldLabelStyle}>Voucher #</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>From</span>
              <div style={{ flex: 1 }}>
                {/* Binoculars: pick a saved voucher into the field */}
                <VoucherSearch entityType={entityType} onSelect={(v) => setVoucherFrom(v.voucherNo)}>
                  <input value={voucherFrom} onChange={(e) => setVoucherFrom(e.target.value)} placeholder="(all)" style={dateInputStyle} />
                </VoucherSearch>
              </div>
              <span style={{ fontSize: '0.75rem', color: '#64748b' }}>To</span>
              <div style={{ flex: 1 }}>
                <VoucherSearch entityType={entityType} onSelect={(v) => setVoucherTo(v.voucherNo)}>
                  <input value={voucherTo} onChange={(e) => setVoucherTo(e.target.value)} placeholder="(all)" style={dateInputStyle} />
                </VoucherSearch>
              </div>
            </div>
          </div>

          {/* Report Type / OPD-Indoor / Payment Type */}
          <div style={{ display: 'flex', gap: '2rem', marginTop: '0.5rem', paddingTop: '0.9rem', borderTop: '1px solid #e2e8f0' }}>
            <div>
              <div style={{ ...fieldLabelStyle, marginBottom: '0.6rem' }}>Report Type</div>
              <div style={radioGroupStyle}>
                {REPORT_TYPES.map((t) => (
                  <label key={t.value} style={radioLabelStyle}>
                    <input type="radio" name="reportType" checked={reportType === t.value} onChange={() => setReportType(t.value)} />
                    {t.label}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <div style={{ ...fieldLabelStyle, marginBottom: '0.6rem' }}>OPD / IPD</div>
              <div style={radioGroupStyle}>
                {OPD_INDOOR.map((t) => (
                  <label key={t} style={radioLabelStyle}>
                    <input type="radio" name="opdIndoor" checked={opdIndoor === t} onChange={() => setOpdIndoor(t)} />
                    {t}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div style={{ marginTop: '0.9rem', paddingTop: '0.9rem', borderTop: '1px solid #e2e8f0' }}>
            <div style={{ ...fieldLabelStyle, marginBottom: '0.6rem' }}>Payment Type</div>
            <div style={radioGroupStyle}>
              {PAYMENT_TYPES.map((t) => (
                <label key={t} style={radioLabelStyle}>
                  <input type="radio" name="paymentType" checked={paymentType === t} onChange={() => setPaymentType(t)} />
                  {t}
                </label>
              ))}
            </div>
          </div>

          {/* Footer row — button right-aligned */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid #e2e8f0', paddingTop: '0.85rem', marginTop: '1rem' }}>
            <button
              onClick={handleGenerate}
              disabled={loading}
              style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', background: '#334155', color: '#fff', border: 'none', borderRadius: 5, padding: '0.45rem 1.1rem', fontWeight: 700, fontSize: '0.8rem', cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1, letterSpacing: '0.03em' }}
            >
              <UserCheck size={13} /> {loading ? 'Loading…' : 'Consultant Payment History'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
