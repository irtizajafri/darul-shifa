import { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Printer, RefreshCw } from 'lucide-react';
import { useAuthStore } from '../../../store/useAuthStore';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import './ConsultantStatementReport.scss';
import { openPrintWindow } from '../../../utils/printRelay';
import { API_BASE_URL } from '../../../config';

const API = `${API_BASE_URL}/api/clinic`;
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const fmtDate = (s) => {
  if (!s) return '—';
  const d = new Date(s + 'T00:00:00Z');
  return `${String(d.getUTCDate()).padStart(2,'0')}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
};

const fmtNum = (n) =>
  Number(n || 0).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// The statement in pages (owner, 2026-12-16), each printed on its own sheet:
//   Admission    — slips with "Admit Patient" ticked; Cash and Panel under
//                  their own headings; the number column is the Adm #.
//   OPD — Cash   — every other non-panel slip ("Other then Panel" before).
//   OPD — Panel  — panel slips.
// A page with no rows is left out. Inside a page: sub-department → rows.
const isPanelRow = (v) => String(v.paymentType || '').toLowerCase() === 'panel';

function deptsOf(rows) {
  const deptMap = new Map();
  for (const v of rows) {
    const dk = v.subDepartment || v.department || '—';
    if (!deptMap.has(dk)) deptMap.set(dk, []);
    deptMap.get(dk).push(v);
  }
  return [...deptMap].map(([deptLabel, deptRows]) => ({ deptLabel, rows: deptRows }));
}

function buildPages(visits) {
  const admission = visits.filter((v) => v.admitPatient);
  const opd = visits.filter((v) => !v.admitPatient);
  const pages = [
    {
      key: 'admission', title: 'Admission', numberLabel: 'Adm #', numberOf: (v) => v.admitNo,
      groups: [
        { label: 'Cash', depts: deptsOf(admission.filter((v) => !isPanelRow(v))) },
        { label: 'Panel', depts: deptsOf(admission.filter(isPanelRow)) },
      ],
    },
    // OPD pages carry no number column (owner, 2026-12-17: "mr wala hatao",
    // preview and print alike); only Admission keeps its Adm # column.
    { key: 'opd-cash', title: 'OPD — Cash', numberLabel: null, numberOf: null, groups: [{ label: null, depts: deptsOf(opd.filter((v) => !isPanelRow(v))) }] },
    { key: 'opd-panel', title: 'OPD — Panel', numberLabel: null, numberOf: null, groups: [{ label: null, depts: deptsOf(opd.filter(isPanelRow)) }] },
  ];
  return pages
    .map((pg) => ({ ...pg, groups: pg.groups.filter((g) => g.depts.length) }))
    .filter((pg) => pg.groups.length)
    .map((pg) => ({ ...pg, rows: pg.groups.flatMap((g) => g.depts.flatMap((d) => d.rows)) }));
}

// hasNo: the section has its number column (Adm #) after S. No.
const cols = (hasNo) => (
  <colgroup>
    <col style={{ width: 90 }} />
    {hasNo && <col style={{ width: 70 }} />}
    <col style={{ width: 55 }} />
    <col />
    <col style={{ width: 95 }} />
    <col style={{ width: 85 }} />
  </colgroup>
);

// A4 pages (owner, 2026-12-16: "pagination wala hisab"). Each section
// (Admission / OPD — Cash / OPD — Panel) starts a new sheet; a long one runs
// on to the next sheet, which repeats the header, the column headings, the
// consultant and the section / sub-department it continues ("(jaari)").
// Every line on a sheet is one line high (the patient name is cut with "…",
// never wrapped), so a fixed budget per sheet keeps print and screen alike and
// "Page x of N" right. 46 lines fit an A4 portrait sheet with room to spare.
const LINES_PER_SHEET = 46;

function paginate(sections) {
  const sheets = [];
  sections.forEach((sec, si) => {
    let sheet = null;
    let group = null;
    let dept = null;
    const open = (cont) => {
      sheet = { section: sec, cont, items: [], used: 0 };
      sheets.push(sheet);
      if (cont && group?.label) add({ kind: 'group', label: group.label, cont: true });
      if (cont && dept) add({ kind: 'dept', label: dept.deptLabel, cont: true });
    };
    const fits = (n) => sheet.used + n <= LINES_PER_SHEET;
    function add(item) { sheet.items.push(item); sheet.used += 1; }
    open(false);
    for (const g of sec.groups) {
      group = g; dept = null;
      if (g.label) {
        if (!fits(3)) open(true); // the heading never sits alone at a sheet's foot
        add({ kind: 'group', label: g.label });
      }
      for (const d of g.depts) {
        dept = null;
        if (!fits(3)) open(true);
        dept = d;
        add({ kind: 'dept', label: d.deptLabel });
        d.rows.forEach((v, i) => {
          // the last row goes with its department total
          if (!fits(i === d.rows.length - 1 ? 2 : 1)) open(true);
          add({ kind: 'row', v });
        });
        add({ kind: 'deptTotal', rows: d.rows });
      }
    }
    group = null; dept = null;
    const withGrand = si === sections.length - 1 && sections.length > 1;
    if (!fits(withGrand ? 2 : 1)) open(true);
    add({ kind: 'secTotal' });
    if (withGrand) add({ kind: 'grand' });
  });
  return sheets;
}

export default function ConsultantStatementReport() {
  const [params]       = useSearchParams();
  const navigate       = useNavigate();
  const { user }       = useAuthStore();
  const printRef       = useRef(null);

  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  const consultantId = params.get('consultant') || '';
  const fromDate     = params.get('fromDate')   || '';
  const toDate       = params.get('toDate')     || '';
  const fromTime     = params.get('fromTime')   || '';
  const toTime       = params.get('toTime')     || '';
  const shift        = params.get('shift')      || 'ALL';

  const fetchData = async () => {
    if (!consultantId) return;
    setLoading(true);
    setError('');
    try {
      const q = new URLSearchParams({ consultantId, fromDate, toDate, fromTime, toTime, shift });
      const res = await fetch(`${API}/consultant-statement?${q}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed');
      setData(json.data);
    } catch (e) {
      setError(e.message || 'Load failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const now = new Date();
  const printedAt = `${String(now.getDate()).padStart(2,'0')}-${MONTHS[now.getMonth()]}-${now.getFullYear()} ` +
    `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
  const printedBy = user?.name || 'User';

  const handlePrint = () => {
    const win = openPrintWindow();
    const content = printRef.current?.innerHTML || '';
    win.document.write(`<!DOCTYPE html><html><head><title>Consultant Statement</title>
<style>
*{box-sizing:border-box;margin:0;padding:0;}
body{font-family:Tahoma,Arial,sans-serif;font-size:10.5px;padding:0;color:#111;}
.csr-print-header{margin-bottom:6px;}
.csr-main-title{font-size:13px;font-weight:700;text-align:center;margin-bottom:4px;}
.csr-info-bar{display:flex;justify-content:space-between;font-size:10px;border-top:1px solid #aaa;border-bottom:1px solid #aaa;padding:2px 0;margin-bottom:4px;}
.csr-col-hdr{background:#e8c8c8;font-size:10px;font-weight:700;padding:2px 5px;border-bottom:1px solid #aaa;}
table{width:100%;border-collapse:collapse;}
th,td{padding:2px 5px;font-size:10px;}
.csr-cat-row{background:#f5f5f5;font-weight:700;font-style:italic;font-size:10.5px;padding:3px 5px;border-top:1px solid #aaa;border-bottom:1px solid #aaa;}
.csr-con-row{display:flex;justify-content:space-between;font-weight:700;font-size:11px;padding:3px 5px;border-bottom:1px solid #ddd;}
.csr-con-spec{font-style:italic;}
.csr-sec-row{font-weight:700;padding:2px 8px;background:#f0f0f0;border-bottom:1px solid #ddd;}
.csr-dept-row{font-size:10px;color:#444;padding:1px 14px;border-bottom:1px solid #eee;}
.csr-data-row td{border-bottom:1px solid #eee;}
.csr-data-row:nth-child(even) td{background:#fafafa;}
.csr-total-row td{background:#f0f8e8!important;font-weight:700;border-top:1px solid #aaa;border-bottom:2px solid #aaa;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.csr-grand-row td{background:#e8eef8!important;font-weight:700;border-top:2px solid #333;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.td-r{text-align:right;}
.td-c{text-align:center;}
@page{size:A4 portrait;margin:10mm;}
.csr-sheet{break-after:page;page-break-after:always;}
.csr-sheet:last-child{break-after:auto;page-break-after:auto;}
.csr-sheet-title{font-size:12px;font-weight:700;padding:3px 5px;background:#dde5f2;border-top:1px solid #8a9bb8;border-bottom:1px solid #8a9bb8;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.csr-page-total-row td{background:#eef2e4!important;font-weight:700;border-top:1px solid #888;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.csr-ptable{table-layout:fixed;}
.csr-ptable thead th{background:#e8c8c8;font-weight:700;text-align:left;border-bottom:1px solid #aaa;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.csr-ptable thead th.td-r{text-align:right;}
.csr-ptable td{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.csr-con-tr td{font-weight:700;font-size:11px;padding:3px 5px;border-bottom:1px solid #ddd;}
.csr-sec-tr td{font-weight:700;padding:2px 8px;background:#f0f0f0;border-bottom:1px solid #ddd;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
.csr-dept-tr td{color:#444;padding:1px 14px;border-bottom:1px solid #eee;}
</style></head><body>${content}</body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 400);
  };

  const visits = data?.visits || [];
  const consultant = data?.consultant;
  const pages = buildPages(visits);
  const sheets = paginate(pages);

  const grandAmt  = visits.reduce((s, v) => s + Number(v.amount  || 0), 0);
  const grandCons = visits.reduce((s, v) => s + Number(v.consAmt || 0), 0);

  return (
    <div className="csr-page">
      <ClinicMenuBar />

      {/* Toolbar */}
      <div className="csr-toolbar no-print">
        <button className="csr-btn-back" onClick={() => navigate(-1)}>
          <ArrowLeft size={14} /> Back
        </button>
        <div className="csr-tool-sep" />
        <button className="csr-btn-tool" onClick={handlePrint} disabled={loading || !data}>
          <Printer size={14} /> Print / PDF
        </button>
        <button className="csr-btn-tool" onClick={fetchData} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'csr-spin' : ''} /> Refresh
        </button>
      </div>

      {/* Report Area */}
      <div className="csr-report-area">
        <div className="csr-report-page" ref={printRef}>

          {/* ─── Loading / Error ─── */}
          {loading && <div className="csr-empty">Loading…</div>}
          {error   && <div className="csr-empty csr-empty--err">{error}</div>}
          {!loading && !error && visits.length === 0 && (
            <div className="csr-empty">No records found for the selected filters.</div>
          )}

          {/* ─── A4 sheets (see paginate) ─── */}
          {!loading && !error && sheets.map((sh, i) => {
            const sec = sh.section;
            // No number column (OPD pages) → every span before Amount is one less.
            const hasNo = Boolean(sec.numberOf);
            const pad = hasNo ? 3 : 2;
            const sum = (rows, k) => rows.reduce((t, v) => t + Number(v[k] || 0), 0);
            return (
              <div key={i} className="csr-sheet">
                <div className="csr-print-header">
                  <div className="csr-main-title">Consultant wise Patients</div>
                  <div className="csr-info-bar">
                    <span>Date &amp; Time: {printedAt}</span>
                    <span>Printed By: {printedBy}</span>
                    <span>Page: {i + 1} of {sheets.length}</span>
                  </div>
                  <div className="csr-filter-bar">
                    <span>Date: {fmtDate(fromDate)} To {fmtDate(toDate)}</span>
                    {shift !== 'ALL' && <span>Shift: {data?.shiftName || shift}</span>}
                    {fromTime && <span>Time: {fromTime} — {toTime}</span>}
                  </div>
                </div>

                <div className="csr-sheet-title">{sec.title}{sh.cont ? ' (jaari)' : ''}</div>

                <table className="csr-table csr-ptable">
                  {cols(hasNo)}
                  <thead>
                    <tr>
                      <th>S. No.</th>
                      {hasNo && <th>{sec.numberLabel}</th>}
                      <th>Time</th>
                      <th>Patient</th>
                      <th className="td-r">Amount</th>
                      <th className="td-r">Cons. Amt.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {consultant && (
                      <tr className="csr-con-tr">
                        <td colSpan={pad + 1}><strong>{consultant.code}</strong>&nbsp;&nbsp;<strong>{consultant.name}</strong></td>
                        <td colSpan={2} className="td-r csr-con-spec">{consultant.speciality || ''}</td>
                      </tr>
                    )}
                    {sh.items.map((it, k) => {
                      if (it.kind === 'group') return <tr key={k} className="csr-sec-tr"><td colSpan={pad + 3}>{it.label}{it.cont ? ' (jaari)' : ''}</td></tr>;
                      if (it.kind === 'dept') return <tr key={k} className="csr-dept-tr"><td colSpan={pad + 3}>{it.label}{it.cont ? ' (jaari)' : ''}</td></tr>;
                      if (it.kind === 'row') {
                        const v = it.v;
                        return (
                          <tr key={k} className="csr-data-row">
                            <td>{v.serialNo}</td>
                            {hasNo && <td className="td-c">{sec.numberOf(v) || '—'}</td>}
                            <td className="td-c">{v.visitTime}</td>
                            <td title={v.patientName}>{v.patientName}</td>
                            <td className="td-r">{fmtNum(v.amount)}</td>
                            <td className="td-r">{fmtNum(v.consAmt)}</td>
                          </tr>
                        );
                      }
                      if (it.kind === 'deptTotal') {
                        return (
                          <tr key={k} className="csr-total-row">
                            <td colSpan={pad} />
                            <td className="csr-total-label">Total For This Department &nbsp;&nbsp; {it.rows.length}</td>
                            <td className="td-r">{fmtNum(sum(it.rows, 'amount'))}</td>
                            <td className="td-r">{fmtNum(sum(it.rows, 'consAmt'))}</td>
                          </tr>
                        );
                      }
                      if (it.kind === 'secTotal') {
                        return (
                          <tr key={k} className="csr-page-total-row">
                            <td colSpan={pad} />
                            <td>{sec.title} — Patients: &nbsp;<strong>{sec.rows.length}</strong></td>
                            <td className="td-r"><strong>{fmtNum(sum(sec.rows, 'amount'))}</strong></td>
                            <td className="td-r"><strong>{fmtNum(sum(sec.rows, 'consAmt'))}</strong></td>
                          </tr>
                        );
                      }
                      return (
                        <tr key={k} className="csr-grand-row">
                          <td colSpan={pad} />
                          <td>Total Patients: &nbsp;<strong>{visits.length}</strong>&nbsp;&nbsp;&nbsp; Total Amount:</td>
                          <td className="td-r"><strong>{fmtNum(grandAmt)}</strong></td>
                          <td className="td-r"><strong>{fmtNum(grandCons)}</strong></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}

        </div>
      </div>
    </div>
  );
}
