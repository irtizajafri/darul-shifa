import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { useShallow } from 'zustand/react/shallow';
import ReportToolbar from '../../../components/reports/ReportToolbar';
import { useClinicStore } from '../../../store/useClinicStore';
import { printElementInPopup } from '../../../utils/printPopup';
import '../reports/AdmissionStatusChangeHistoryReport.scss';

function fmtDateTime(d) {
  if (!d) return '—';
  const dt = new Date(d);
  const day = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const time = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `${day}-${month}-${dt.getFullYear()} ${time}`;
}

function localYmd(d) {
  if (!d) return '';
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

const STAGE_LABEL = { 'opd-bill': 'OPD Bill', distribution: 'Distribution OPD', billing: 'Billing (OPD)' };
const STATUS_LABEL = { open: 'Open', closed: 'Closed' };
// .aschr-status--active is the green pill, --closed the grey one.
const PILL = { open: 'active', closed: 'closed' };

// Clinic → Panels → Reports → OPD Status History — every close and every
// reopen of a Panel OPD file (OPD Bill, Distribution OPD, Billing slip bill)
// from migration 112 on, with who, when and why. Filters come from
// OpdStatusHistoryFilter via the URL and are applied here.
export default function OpdStatusHistoryReport() {
  const { fetchPanelOpdStatusHistory } = useClinicStore(useShallow((s) => ({ fetchPanelOpdStatusHistory: s.fetchPanelOpdStatusHistory })));
  const [params] = useSearchParams();
  const reportRef = useRef(null);
  const [allRows, setAllRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const stage = params.get('stage') || 'all';
  const toStatus = params.get('toStatus') || 'all';
  const fromDate = params.get('fromDate') || '';
  const toDate = params.get('toDate') || '';
  const search = params.get('search') || '';

  const fetchData = () => {
    setLoading(true);
    fetchPanelOpdStatusHistory()
      .then((d) => setAllRows(Array.isArray(d) ? d : []))
      .catch((err) => { toast.error(err.message || 'Could not load the history'); setAllRows([]); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchData(); }, []); // eslint-disable-line react-hooks/exhaustive-deps, react-hooks/set-state-in-effect

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((r) => {
      if (stage !== 'all' && r.stage !== stage) return false;
      if (toStatus !== 'all' && r.toStatus !== toStatus) return false;
      const ymd = localYmd(r.changedAt);
      if (fromDate && (!ymd || ymd < fromDate)) return false;
      if (toDate && (!ymd || ymd > toDate)) return false;
      if (q && !`${r.serialNo || ''} ${r.patientName || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allRows, stage, toStatus, fromDate, toDate, search]);

  const filterText = [
    stage !== 'all' ? `File Part: ${STAGE_LABEL[stage] || stage}` : '',
    toStatus !== 'all' ? `Change: ${toStatus === 'open' ? 'Reopened' : 'Closed'}` : '',
    fromDate || toDate ? `Changed At: ${fromDate || '…'} to ${toDate || '…'}` : 'All dates',
    search ? `Search: "${search}"` : '',
  ].filter(Boolean).join(' — ');

  const undone = (r) => (r.prevClosedAt ? `${fmtDateTime(r.prevClosedAt)}${r.prevClosedBy ? ` by ${r.prevClosedBy}` : ''}` : '');

  const handlePrint = () => {
    printElementInPopup(reportRef.current, { title: 'OPD Status History', page: 'A4 landscape', margin: '8mm' });
  };

  const handleExportExcel = () => {
    if (!rows.length) { toast.error('No data to export'); return; }
    const aoa = [['OPD Status History'], [filterText], []];
    aoa.push(['Slip #', 'Patient', 'File Part', 'Change', 'Reason', 'Changed By', 'Changed At', 'Close Undone']);
    rows.forEach((r) => aoa.push([
      r.serialNo, r.patientName, STAGE_LABEL[r.stage] || r.stage,
      `${STATUS_LABEL[r.fromStatus] || r.fromStatus} → ${STATUS_LABEL[r.toStatus] || r.toStatus}`,
      r.reason || '', r.changedBy || '—', fmtDateTime(r.changedAt), undone(r),
    ]));
    aoa.push([]);
    aoa.push([`${rows.length} change${rows.length !== 1 ? 's' : ''}`]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'OpdStatusHistory');
    XLSX.writeFile(wb, `opd_status_history_${localYmd(new Date())}.xlsx`);
  };

  return (
    <div className="aschr-page">
      <ReportToolbar onPrint={handlePrint} onExport={handleExportExcel} onRefresh={fetchData} refreshing={loading} />

      <div className="aschr-printable rpt-arial9" ref={reportRef}>
        <div className="aschr-header">
          <div>
            <span className="aschr-title">OPD Status History</span>
            <div className="aschr-filters">{filterText}</div>
          </div>
          <span className="aschr-count">{rows.length} change{rows.length !== 1 ? 's' : ''}</span>
        </div>

        <div className="aschr-body">
          {loading ? (
            <div className="aschr-empty">Loading…</div>
          ) : (
            <table className="aschr-tbl">
              <thead>
                <tr>
                  <th>Slip #</th>
                  <th>Patient</th>
                  <th>File Part</th>
                  <th>Change</th>
                  <th>Reason</th>
                  <th>Changed By</th>
                  <th>Changed At</th>
                  <th>Close Undone</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.serialNo}</td>
                    <td>{r.patientName}</td>
                    <td>{STAGE_LABEL[r.stage] || r.stage}</td>
                    <td>
                      <span className={`aschr-status aschr-status--${PILL[r.fromStatus] || r.fromStatus}`}>{STATUS_LABEL[r.fromStatus] || r.fromStatus}</span>
                      <span className="aschr-arrow">→</span>
                      <span className={`aschr-status aschr-status--${PILL[r.toStatus] || r.toStatus}`}>{STATUS_LABEL[r.toStatus] || r.toStatus}</span>
                    </td>
                    <td>{r.reason || ''}</td>
                    <td>{r.changedBy || '—'}</td>
                    <td>{fmtDateTime(r.changedAt)}</td>
                    <td>{undone(r)}</td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr><td colSpan={8} className="aschr-empty-row">No status changes found</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
