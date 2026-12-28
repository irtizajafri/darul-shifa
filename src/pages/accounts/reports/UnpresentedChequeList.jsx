import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, AlertCircle, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import ReportToolbar from '../../../components/reports/ReportToolbar';
import { API_BASE_URL } from '../../../config';
import { printA4 } from '../bankRecon/bankReconUtils';

const API = `${API_BASE_URL}/api/accounts`;

const fmtDate = (d) =>
  new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const fmt2 = (n) =>
  Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const th = { padding: '0.6rem 0.9rem', textAlign: 'left', fontWeight: 700, color: '#1e293b', borderBottom: '1px solid #d8e2ea', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.03em' };
const td = { padding: '0.55rem 0.9rem', fontSize: '0.85rem', color: '#1e293b' };

// The filter page (UnpresentedChequeFilter, owner 2026-12-28) sends the
// ticked ranges in the address; none = the whole list.
const RANGE_KEYS = ['voucherFrom', 'voucherTo', 'chequeFrom', 'chequeTo'];
const rangeText = (from, to) => (from && to ? `${fmtDate(from)} – ${fmtDate(to)}` : 'All');

export default function UnpresentedChequeList() {
  const { entityType } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const range = Object.fromEntries(RANGE_KEYS.map((k) => [k, searchParams.get(k) || '']));
  const rangeQuery = RANGE_KEYS.filter((k) => range[k]).map((k) => `&${k}=${encodeURIComponent(range[k])}`).join('');
  const filtered = RANGE_KEYS.some((k) => range[k]);
  const filterLine = `Voucher Date: ${rangeText(range.voucherFrom, range.voucherTo)} · Cheque Date: ${rangeText(range.chequeFrom, range.chequeTo)}`;

  const [data, setData] = useState({ unpresented: [], needsReview: [] });
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(null); // `${entryId}-${lineId}` while a confirm is in flight

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${API}/un-presented-cheques?entityType=${entityType}${rangeQuery}`);
      const j = await r.json();
      if (!r.ok || j?.ok === false) throw new Error(j?.message || 'Could not load the list');
      setData(j.data || { unpresented: [], needsReview: [] });
    } catch (err) {
      toast.error(err.message || 'Could not load the list');
    } finally {
      setLoading(false);
    }
  }, [entityType, rangeQuery]);

  useEffect(() => { load(); }, [load]);

  const handleConfirm = async (entryId, lineId) => {
    setConfirming(`${entryId}-${lineId}`);
    try {
      const r = await fetch(`${API}/un-presented-cheques/confirm-match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voucherExpenseEntryId: entryId, statementLineId: lineId }),
      });
      const j = await r.json();
      if (!r.ok || j?.ok === false) throw new Error(j?.message || 'Failed');
      toast.success('Marked presented');
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setConfirming(null);
    }
  };

  const totalUnpresented = data.unpresented.reduce((s, e) => s + e.amount, 0);

  // Print (A4, black & white, like Bank Book / BRS) and Excel (owner,
  // 2026-12-21): the un-presented list as on screen, with its Total. Cheques
  // waiting for confirmation are in this list too.
  const book = entityType === 'corporate' ? 'Corporate' : 'Cash GL';
  const asOn = fmtDate(new Date());
  const descOf = (e) => e.description || e.payeeName || '—';
  const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const handlePrint = () => {
    if (!data.unpresented.length) { toast.error('No un-presented cheques to print'); return; }
    const rows = data.unpresented.map((e) => `<tr>
      <td>${esc(e.voucherNo)}</td><td>${esc(fmtDate(e.voucherDate))}</td><td>${esc(e.chequeNo)}</td>
      <td>${e.chequeDate ? esc(fmtDate(e.chequeDate)) : '—'}</td><td>${esc(descOf(e))}</td><td class="n">${fmt2(e.amount)}</td></tr>`).join('');
    const review = data.needsReview.length
      ? `<p class="brc-print-sub">${data.needsReview.length} cheque group(s) need confirmation on screen.</p>` : '';
    printA4('Un-Presented Cheque List', `
      <h1>Un-Presented Cheque List</h1>
      <p class="brc-print-sub">${book} · As on ${esc(asOn)} · ${data.unpresented.length} cheque(s)</p>
      <p class="brc-print-sub">${esc(filterLine)}</p>
      ${review}
      <table>
        <thead><tr><th>Voucher #</th><th>Voucher Date</th><th>Cheque #</th><th>Cheque Date</th><th>Description</th><th class="n">Amount</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td colspan="5"><b>Total</b></td><td class="n"><b>${fmt2(totalUnpresented)}</b></td></tr></tfoot>
      </table>`);
  };

  const handleExport = () => {
    if (!data.unpresented.length) { toast.error('No un-presented cheques to export'); return; }
    const aoa = [
      ['Un-Presented Cheque List'], [`${book} · As on ${asOn}`], [filterLine], [],
      ['Voucher #', 'Voucher Date', 'Cheque #', 'Cheque Date', 'Description', 'Amount'],
      ...data.unpresented.map((e) => [e.voucherNo, fmtDate(e.voucherDate), e.chequeNo, e.chequeDate ? fmtDate(e.chequeDate) : '', descOf(e), Number(e.amount) || 0]),
      ['', '', '', '', 'Total', Math.round(totalUnpresented * 100) / 100],
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 40 }, { wch: 14 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Un-Presented Cheques');
    const today = new Date();
    const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    XLSX.writeFile(wb, `unpresented_cheques_${book.toLowerCase().replace(/\s+/g, '-')}_${ymd}.xlsx`);
  };

  return (
    <div style={{ padding: '2rem' }}>
      {/* Same toolbar as the Clinic reports (owner, 2026-10-27). */}
      <ReportToolbar menuBar={null} title="Un-Presented Cheque List" onRefresh={load} refreshing={loading} onPrint={handlePrint} onExport={handleExport} />
      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: '#64748b', marginBottom: '1.25rem' }}>
        <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem' }}>
          <ArrowLeft size={13} /> Filters
        </button>
        <span>›</span>
        <span style={{ color: '#1e293b', fontWeight: 600 }}>Un-Presented Cheque List</span>
      </div>

      {/* Title */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: '1.15rem', color: '#1e293b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            Un-Presented Cheque List
          </div>
          <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '0.3rem' }}>{filterLine}</div>
        </div>
        <button
          onClick={load}
          disabled={loading}
          style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: '#fff', color: '#334155', border: '1px solid #94a3b8', borderRadius: 5, padding: '0.4rem 0.9rem', fontWeight: 600, fontSize: '0.78rem', cursor: loading ? 'not-allowed' : 'pointer' }}
        >
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {/* Needs Review — ambiguous matches (same amount + same cheque date, more than one candidate) */}
      {data.needsReview.length > 0 && (
        <div style={{ marginBottom: '1.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#b45309', fontWeight: 700, fontSize: '0.88rem', marginBottom: '0.6rem' }}>
            <AlertCircle size={16} /> Needs Confirmation ({data.needsReview.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {data.needsReview.map((g) => (
              <div key={g.key} style={{ border: '1px solid #fbbf24', background: '#fffbeb', borderRadius: 6, padding: '0.9rem 1.1rem' }}>
                <div style={{ fontSize: '0.78rem', color: '#92400e', marginBottom: '0.6rem' }}>
                  Amount <b>{fmt2(g.candidateEntries[0]?.amount)}</b> has <b>{g.candidateEntries.length}</b> cheque(s), and
                  the bank statement has <b>{g.candidateLines.length}</b> matching debit line(s) — confirm which cheque was presented:
                </div>
                {g.candidateLines.map((line) => (
                  <div key={line.id} style={{ background: '#fff', border: '1px solid #fde68a', borderRadius: 5, padding: '0.5rem 0.75rem', marginBottom: '0.5rem', fontSize: '0.8rem', color: '#334155' }}>
                    Bank: {fmtDate(line.date)} · Instrument #{line.instrumentNo || '—'} · Debit {fmt2(line.debit)} · {line.particulars || ''}
                  </div>
                ))}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.4rem' }}>
                  {g.candidateEntries.map((e) => (
                    <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 5, padding: '0.4rem 0.7rem' }}>
                      <span style={{ fontSize: '0.8rem' }}>{e.voucherNo} · Cheque #{e.chequeNo} · {e.description || e.payeeName || '—'}</span>
                      {g.candidateLines.map((line) => (
                        <button
                          key={line.id}
                          onClick={() => handleConfirm(e.id, line.id)}
                          disabled={confirming === `${e.id}-${line.id}`}
                          style={{ background: '#334155', color: '#fff', border: 'none', borderRadius: 4, padding: '0.3rem 0.6rem', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer' }}
                        >
                          {confirming === `${e.id}-${line.id}` ? '…' : `Confirm — this cheque`}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Un-Presented list */}
      <div style={{ overflowX: 'auto', border: '1px solid #d8e2ea', borderRadius: 6 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#f1f5f9' }}>
              <th style={th}>Voucher #</th>
              <th style={th}>Voucher Date</th>
              <th style={th}>Cheque #</th>
              <th style={th}>Cheque Date</th>
              <th style={th}>Description</th>
              <th style={{ ...th, textAlign: 'right' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: '#64748b' }}>Loading…</td></tr>
            )}
            {!loading && !data.unpresented.length && (
              <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: '#64748b' }}>{filtered ? 'No un-presented cheques in these dates' : 'No un-presented cheques'}</td></tr>
            )}
            {data.unpresented.map((e) => (
              <tr key={e.id} style={{ borderBottom: '1px solid #eef2f6' }}>
                <td style={td}>{e.voucherNo}</td>
                <td style={td}>{fmtDate(e.voucherDate)}</td>
                <td style={td}>{e.chequeNo}</td>
                <td style={td}>{e.chequeDate ? fmtDate(e.chequeDate) : '—'}</td>
                <td style={td}>{e.description || e.payeeName || '—'}</td>
                <td style={{ ...td, textAlign: 'right' }}>{fmt2(e.amount)}</td>
              </tr>
            ))}
          </tbody>
          {data.unpresented.length > 0 && (
            <tfoot>
              <tr style={{ borderTop: '2px solid #1e293b' }}>
                <td colSpan={5} style={{ ...td, fontWeight: 700 }}>Total</td>
                <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{fmt2(totalUnpresented)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
