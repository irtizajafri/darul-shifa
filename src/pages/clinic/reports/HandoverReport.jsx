import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import ReportToolbar from '../../../components/reports/ReportToolbar';
import { useAuthStore } from '../../../store/useAuthStore';
import { API_BASE_URL } from '../../../config';
import { HANDOVER_PRINT_CSS, PAGE_BREAK, handoverSlipsHtml, handoverSlipArgs, openHandoverPrint } from '../handoverSlip';
import './DepartmentPatientsReport.scss';
import './HandoverReport.scss';

// Clinic → Reports → Handover Report (owner, 2026-12-10): every handover in
// the period, each exactly as History's Print gives it (Shift C's after-08:00
// handover on its two pages) — the slip code is shared (../handoverSlip), so
// the report can never drift from the real print. Filters: business days,
// who handed over, and the shift of the handover's first slip.

const API = `${API_BASE_URL}/api/clinic`;
const PKT = 'Asia/Karachi';
const fmtDay = (d) => (d ? new Date(`${d}T12:00:00+05:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: PKT }) : '—');
const fmtDT = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: PKT }) : '—');
const num = (n) => Math.round((Number(n) || 0) * 100) / 100;

// On screen each printed page sits on its own white A4 sheet; printing
// (Ctrl+P inside the frame) drops the sheet look.
const SCREEN_CSS = `
  html, body { background: #e5e7eb; }
  body { padding: 12px 0; }
  .hor-sheet { background: #fff; width: 210mm; max-width: calc(100% - 24px); margin: 0 auto 14px; padding: 12mm 14mm; box-shadow: 0 1px 4px rgba(0,0,0,.18); }
  .hor-tag { width: 210mm; max-width: calc(100% - 24px); margin: 0 auto 4px; font: 600 11px Arial, sans-serif; color: #334155; }
  @media print {
    html, body { background: #fff; padding: 0; }
    .hor-tag { display: none; }
    .hor-sheet { width: auto; max-width: none; margin: 0; padding: 0; box-shadow: none; }
  }
`;

export default function HandoverReport() {
  const [params] = useSearchParams();
  const { user } = useAuthStore();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const frameRef = useRef(null);

  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const userId = params.get('userId') || 'ALL';
  const userName = params.get('userName') || 'All';
  const shift = params.get('shift') || 'ALL';

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ from, to, userId, shift });
      const res = await fetch(`${API}/reports/handover-report?${q}`).then((r) => r.json());
      if (res.ok === false) { toast.error(res.message || 'Failed to load the report'); setData(null); return; }
      setData(res.data);
    } catch {
      toast.error('Failed to load the report');
    } finally {
      setLoading(false);
    }
  }, [from, to, userId, shift]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const printedBy = user?.name || user?.username || 'User';
  const handovers = useMemo(() => data?.handovers || [], [data]);

  // Each handover's slip HTML, split into its printed pages.
  const slips = useMemo(() => handovers.map((h) => ({
    h,
    pages: handoverSlipsHtml(handoverSlipArgs(h, printedBy)).split(PAGE_BREAK),
  })), [handovers, printedBy]);

  const frameDoc = useMemo(() => {
    const body = slips.map(({ h, pages }) => `
      <div class="hor-tag">#${h.id} · ${fmtDT(h.createdAt)} · ${h.fromUserName}${h.shift ? ` · ${h.shift}` : ''}${pages.length > 1 ? ` · ${pages.length} pages` : ''}</div>
      ${pages.map((p) => `<div class="hor-sheet">${p}</div>`).join(PAGE_BREAK)}`).join(PAGE_BREAK);
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${HANDOVER_PRINT_CSS}${SCREEN_CSS}</style></head><body>${body}</body></html>`;
  }, [slips]);

  // The frame grows to its content, so the page scrolls as one.
  const fitFrame = () => {
    const f = frameRef.current;
    const doc = f?.contentDocument;
    if (doc?.documentElement) f.style.height = `${doc.documentElement.scrollHeight + 4}px`;
  };

  const handlePrint = () => {
    if (!slips.length) return toast.error('No handovers to print');
    // The same print History gives — one after another, each on a new page.
    openHandoverPrint('Handover Report', slips.map(({ pages }) => pages.join(PAGE_BREAK)).join(PAGE_BREAK));
  };

  const handleExportExcel = () => {
    if (!handovers.length) return toast.error('No handovers to export');
    const head = [
      ['Handover Report'],
      [`Period: ${fmtDay(from)} 08:00 to ${fmtDay(to)} (next morning 08:00)`],
      [`User: ${userName} · Shift: ${shift === 'ALL' ? 'All' : shift}`],
      [],
      ['#', 'Business Date', 'Time', 'Shift', 'Handed By', 'Cash To', 'Total Cash', 'Expenses', 'Cancelled Slips', 'Other Exp', 'Net Cash',
        'Counted', 'Short (-) / Excess (+)', 'Petty Cash', 'Temporary Slips', 'Part 1 (night) Net', 'Part 2 (morning) Net', 'Slips', 'From Slip #', 'To Slip #', 'Notes'],
    ];
    const rows = handovers.map((h) => {
      const counts = Array.isArray(h.denominationsJson) ? h.denominationsJson : [];
      const hasCount = counts.some((d) => Number(d?.qty) > 0);
      const counted = num(counts.reduce((s, d) => s + (Number(d?.denomination) || 0) * (Number(d?.qty) || 0), 0));
      const target = h.expectedCash != null ? num(h.expectedCash) : num(h.netCash);
      const parts = h.cashBreakdownJson?.parts;
      const p1 = Array.isArray(parts) && parts.length === 2 ? num(parts[0].netCash) : null;
      return [
        h.id, h.businessDate, fmtDT(h.createdAt), h.shift || '', h.fromUserName, h.cashToUserName || '',
        num(h.totalCash), num(h.draftPaymentsTotal), num(h.cashBreakdownJson?.cancelled?.amount || 0), num(h.otherExpense), num(h.netCash),
        hasCount ? counted : '', hasCount ? num(counted - target) : '',
        h.pettyCash != null ? num(h.pettyCash) : '', h.temporarySlips != null ? num(h.temporarySlips) : '', p1 ?? '', p1 != null ? num(num(h.netCash) - p1) : '',
        h.slipCount ?? 0, h.firstSlipSerial || '', h.lastSlipSerial || '', h.notes || '',
      ];
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([...head, ...rows]), 'Handovers');
    XLSX.writeFile(wb, `handover_report_${from}_${to}.xlsx`);
  };

  return (
    <div className="dpr-page">
      <ReportToolbar onPrint={handlePrint} onExport={handleExportExcel} onRefresh={fetchData} refreshing={loading} />
      <div className="dpr-report-area">
        <div className="dpr-report-page hor-page">
          <h1 className="hor-title">Handover Report</h1>
          <div className="hor-meta">
            <span>Period: <strong>{fmtDay(from)}</strong> 08:00 to <strong>{fmtDay(to)}</strong> (next morning 08:00)</span>
            <span>User: <strong>{userName}</strong> · Shift: <strong>{shift === 'ALL' ? 'All' : shift}</strong></span>
            <span>{loading ? '' : `${handovers.length} handover${handovers.length === 1 ? '' : 's'}`}</span>
          </div>

          {loading && <div className="dpr-empty">Loading…</div>}
          {!loading && !data && <div className="dpr-empty">The report could not be loaded.</div>}
          {!loading && data && handovers.length === 0 && <div className="dpr-empty">No handovers in this period.</div>}
          {!loading && handovers.length > 0 && (
            <iframe
              ref={frameRef}
              className="hor-frame"
              title="Handover slips"
              srcDoc={frameDoc}
              onLoad={fitFrame}
            />
          )}
        </div>
      </div>
    </div>
  );
}
