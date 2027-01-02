import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DoorOpen, Search, ArrowRightLeft } from 'lucide-react';
import toast from 'react-hot-toast';
import { useShallow } from 'zustand/react/shallow';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import AdmissionSearchModal from '../../../components/clinic/AdmissionSearchModal';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import { useClinicStore } from '../../../store/useClinicStore';
import { useTabBack } from '../../../utils/tabHistory';
import { arrivedSlipsNotes } from '../../../utils/pharmacyMoveNote';
import { confirmOpdBillClear } from '../../../utils/opdBillClear';
import '../Admission.scss';
import '../AdmissionAdjustment.scss';
import './PanelSlipTransfer.scss';

// Clinic → Panels → Transaction → Slip Transfer (owner, 2027-01-02).
// The admission save brings only the Arrived Slip #'s visit of the admission's
// own day. An older visit of the same panel patient comes here: pick the
// Panel file, pick the visit (its parent slip), Transfer — the parent slip
// and its child slips (tests, X-ray, ultrasound …) get the Admit # with Adjust
// Payment and their medicine (Al Shifa Pharmacy + Hospital Store) moves onto
// the file's bill. The server checks the same blocks as the admission save.
// Admission Adjustment → OPD Visits opens this screen with the file filled in.

const money = (n) => Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayLabel = (d) => {
  const [y, m, dd] = String(d || '').split('-').map(Number);
  if (!y) return d || '–';
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/ /g, '-');
};
function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const day = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const time = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  return `${day}-${month}-${dt.getFullYear()} ${time}`;
}
const fmtDate = (d) => (d ? fmtDateTime(d).split(' ')[0] : '');

const STATUS_LABEL = { ok: 'Can transfer', linked: 'On this file', blocked: 'Blocked' };
function StatusPill({ status }) {
  return <span className={`pst-pill pst-pill--${status}`}>{STATUS_LABEL[status] || status}</span>;
}

export default function PanelSlipTransfer() {
  const { fetchSlipTransferVisits, fetchSlipTransferPreview, transferSlipToAdmission } = useClinicStore(useShallow((s) => ({
    fetchSlipTransferVisits: s.fetchSlipTransferVisits,
    fetchSlipTransferPreview: s.fetchSlipTransferPreview,
    transferSlipToAdmission: s.transferSlipToAdmission,
  })));
  const { goBack } = useTabBack();
  const [searchParams] = useSearchParams();

  const [admNo, setAdmNo] = useState(searchParams.get('admissionNo') || '');
  const [showPicker, setShowPicker] = useState(false);
  const [data, setData] = useState(null); // { admission, block, visits }
  const [loading, setLoading] = useState(false);
  const [slipSearch, setSlipSearch] = useState('');
  const [selected, setSelected] = useState(null); // parent slip #
  const [preview, setPreview] = useState(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const previewSeq = useRef(0);

  const loadVisits = useCallback(async (no, slipNo = '') => {
    const n = String(no || '').trim();
    if (!n) { toast.error('Enter the Admission #'); return null; }
    setLoading(true);
    try {
      const d = await fetchSlipTransferVisits(n, slipNo);
      setData(d);
      return d;
    } catch (err) {
      toast.error(err.message || 'Could not load the admission');
      setData(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [fetchSlipTransferVisits]);

  const loadPreview = useCallback(async (no, slipNo) => {
    const seq = ++previewSeq.current;
    setSelected(slipNo);
    setPreview(null);
    setPreviewBusy(true);
    try {
      const p = await fetchSlipTransferPreview(no, slipNo);
      if (seq === previewSeq.current) setPreview(p);
    } catch (err) {
      if (seq === previewSeq.current) toast.error(err.message || 'Could not load the visit');
    } finally {
      if (seq === previewSeq.current) setPreviewBusy(false);
    }
  }, [fetchSlipTransferPreview]);

  // Opened from Admission Adjustment → OPD Visits with ?admissionNo=
  useEffect(() => {
    const no = searchParams.get('admissionNo');
    if (no) { setAdmNo(no); loadVisits(no); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const openAdmission = async (no) => {
    setSelected(null);
    setPreview(null);
    setSlipSearch('');
    await loadVisits(no);
  };

  const findSlip = async () => {
    const s = slipSearch.trim();
    if (!s || !data?.admission) return;
    const d = await loadVisits(data.admission.admissionNo, s);
    const row = d?.visits?.find((v) => v.slips.some((x) => x.serialNo === s));
    if (row) loadPreview(d.admission.admissionNo, row.parentSlipNo);
    else toast.error(`Slip # ${s} is not an active panel slip of this patient up to the admission day`);
  };

  const handleTransfer = async () => {
    if (!preview || preview.status !== 'ok' || !data?.admission) return;
    const file = data.admission.admissionNo;
    const bills = preview.opdBillEntries || [];
    const children = preview.slips.length - 1;
    if (bills.length) {
      if (!(await confirmOpdBillClear(bills))) return;
    } else {
      const ok = await confirmDialog({
        title: `Transfer to Admission # ${file}`,
        message: [
          `Visit of ${dayLabel(preview.day)}: parent Slip # ${preview.parentSlipNo}${children ? ` + ${children} child slip${children === 1 ? '' : 's'}` : ''} (Rs ${money(preview.fees)})`,
          preview.medicine.length ? `and its medicine (Rs ${money(preview.medicineTotal)})` : '',
          `come onto Admission # ${file}'s bill. Go ahead?`,
        ].filter(Boolean).join('\n'),
        confirmLabel: 'Transfer',
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const result = await transferSlipToAdmission(file, preview.parentSlipNo, bills.map((b) => b.billId));
      const notes = arrivedSlipsNotes(result);
      if (result?.linked?.length) toast.success(`Transferred to Admission # ${file}`);
      if (!notes.length) toast('Nothing changed', { icon: 'ℹ️' });
      notes.forEach((n) => toast(n.text, { icon: n.warn ? '⚠️' : 'ℹ️', duration: 9000 }));
      await loadVisits(file);
      await loadPreview(file, preview.parentSlipNo);
    } catch (err) {
      toast.error(err.message || 'Could not transfer');
    } finally {
      setSaving(false);
    }
  };

  const adm = data?.admission;
  const visits = data?.visits || [];

  return (
    <div className="adm-page">
      {showPicker && (
        <AdmissionSearchModal
          title="Select Panel Admission"
          panelOnly
          onSelect={(r) => { setShowPicker(false); setAdmNo(r.admissionNo); openAdmission(r.admissionNo); }}
          onClose={() => setShowPicker(false)}
        />
      )}
      <ClinicMenuBar />

      <div className="aa-toolbar">
        <div className="aa-toolbar-icons">
          <button className="aa-tbtn aa-tbtn--exit" onClick={() => goBack('/clinic-module')} title="Exit">
            <DoorOpen size={16} />
          </button>
        </div>
        <span className="aa-toolbar-title">Panel Slip Transfer</span>
      </div>

      <div className="pst-body">
        <div className="pst-card">
          <div className="pst-row">
            <label className="pst-label" htmlFor="pst-adm">Admission #</label>
            <input
              id="pst-adm"
              className="pst-input"
              value={admNo}
              placeholder="Panel file"
              onChange={(e) => setAdmNo(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') openAdmission(admNo); }}
            />
            <button className="pst-btn" onClick={() => setShowPicker(true)} title="Select a Panel admission">
              <Search size={14} /> Select
            </button>
            <button className="pst-btn" onClick={() => openAdmission(admNo)} disabled={loading}>
              {loading && !data ? 'Loading…' : 'Open'}
            </button>
            <span className="pst-hint">
              An older OPD visit of the panel patient onto the file&apos;s bill: the parent slip, its child slips (tests, X-ray, ultrasound …) and their medicine.
            </span>
          </div>

          {adm && (
            <div className="pst-info">
              <div><span>Patient</span>{adm.patientName}</div>
              <div><span>Panel</span>{adm.companyName || '–'}</div>
              <div><span>Employee</span>{adm.employee || '–'}{adm.dependent ? ` — ${adm.dependent}` : ''}</div>
              <div><span>Admitted</span>{fmtDateTime(adm.createdAt)}</div>
              <div><span>Status</span>{adm.status}</div>
              <div><span>Arrived Slip #</span>{adm.arrivedSlipNo || '–'}</div>
            </div>
          )}
          {data?.block && <div className="pst-warn">{data.block}</div>}
        </div>

        {adm && !data.block && (
          <div className="pst-card">
            <div className="pst-row">
              <span className="pst-section-title">OPD visits up to {dayLabel(adm.admitDay)}</span>
              <input
                className="pst-input"
                value={slipSearch}
                placeholder="Find by Slip #"
                onChange={(e) => setSlipSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') findSlip(); }}
              />
              <button className="pst-btn" onClick={findSlip} disabled={loading || !slipSearch.trim()}>
                <Search size={14} /> Find
              </button>
              <span className="pst-hint">Newest first. Click a visit to see its slips and medicine.</span>
            </div>
            <div className="pst-table-wrap">
              <table className="pst-table">
                <thead>
                  <tr>
                    <th>Day</th><th>Parent Slip #</th><th>Department</th><th>Child Slips</th>
                    <th className="pst-r">Fees</th><th className="pst-r">Medicine</th><th>OPD Bill</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visits.map((v) => {
                    const kids = v.slips.filter((x) => x.serialNo !== v.parentSlipNo);
                    return (
                      <tr key={v.key} className={v.parentSlipNo === selected ? 'is-selected' : ''} onClick={() => loadPreview(adm.admissionNo, v.parentSlipNo)}>
                        <td>{dayLabel(v.day)}</td>
                        <td><b>{v.parentSlipNo}</b></td>
                        <td>{v.parentDepartment}</td>
                        <td className="pst-kids">{kids.length ? kids.map((x) => `${x.serialNo} ${x.department}`).join(', ') : '–'}</td>
                        <td className="pst-r">{money(v.fees)}</td>
                        <td className="pst-r">{v.medicine ? money(v.medicine) : '–'}</td>
                        <td>{v.opdBill}</td>
                        <td>
                          <StatusPill status={v.status} />
                          {v.status !== 'ok' && v.why && <div className="pst-why">{v.why}</div>}
                        </td>
                      </tr>
                    );
                  })}
                  {!visits.length && (
                    <tr><td colSpan={8} className="pst-empty">{loading ? 'Loading…' : 'No panel OPD visits of this patient up to the admission day'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {adm && !data.block && (selected || previewBusy) && (
          <div className="pst-card">
            {previewBusy && !preview && <div className="pst-hint">Loading the visit…</div>}
            {preview && (
              <>
                <div className="pst-section-title">
                  Visit of {dayLabel(preview.day)} — Parent Slip # {preview.parentSlipNo} <StatusPill status={preview.status} />
                </div>
                {preview.why && preview.status !== 'ok' && <div className="pst-warn">{preview.why}</div>}

                <div className="pst-sub">Slips</div>
                <div className="pst-table-wrap">
                  <table className="pst-table pst-table--static">
                    <thead>
                      <tr><th>Slip #</th><th>Date</th><th>Department</th><th>Particulars</th><th className="pst-r">Amount</th><th>Note</th></tr>
                    </thead>
                    <tbody>
                      {preview.slips.map((s) => (
                        <tr key={s.serialNo}>
                          <td><b>{s.serialNo}</b>{s.isParent && <span className="pst-tag">Parent</span>}</td>
                          <td>{fmtDateTime(s.createdAt)}</td>
                          <td>{s.department}</td>
                          <td className="pst-kids">
                            {s.lines.map((l, i) => (
                              <div key={i}>{l.particulars}{l.qty > 1 ? ` × ${l.qty}` : ''}{l.doctor ? <span className="pst-muted"> — {l.doctor}</span> : null}</div>
                            ))}
                          </td>
                          <td className="pst-r">{money(s.amount)}</td>
                          <td className="pst-why">{s.note || (s.admitNo ? `On Admission # ${s.admitNo}` : '')}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr><td colSpan={4} className="pst-r">Fees</td><td className="pst-r">{money(preview.fees)}</td><td /></tr>
                    </tfoot>
                  </table>
                </div>

                <div className="pst-sub">Medicine</div>
                {preview.medicine.length ? (
                  <div className="pst-table-wrap">
                    <table className="pst-table pst-table--static">
                      <thead>
                        <tr><th>Date</th><th>Store</th><th>Slip #</th><th>GIN / Ref</th><th>Medicine</th><th className="pst-r">Qty</th><th className="pst-r">Rate</th><th className="pst-r">Amount</th></tr>
                      </thead>
                      <tbody>
                        {preview.medicine.map((m, i) => (
                          <tr key={i}>
                            <td>{fmtDate(m.date)}</td><td>{m.store}</td><td>{m.slipNo}</td><td>{m.ref}</td><td>{m.medicine}</td>
                            <td className="pst-r">{m.qty}</td><td className="pst-r">{money(m.rate)}</td><td className="pst-r">{money(m.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr><td colSpan={7} className="pst-r">Medicine</td><td className="pst-r">{money(preview.medicineTotal)}</td></tr>
                      </tfoot>
                    </table>
                  </div>
                ) : <div className="pst-hint">No medicine on this visit.</div>}

                {preview.opdBillEntries?.length > 0 && (
                  <div className="pst-warn">
                    {preview.opdBillEntries.map((b) => <div key={b.billId}>{b.text} — if you go ahead</div>)}
                  </div>
                )}

                <div className="pst-actions">
                  <button className="pst-btn pst-btn--go" onClick={handleTransfer} disabled={saving || preview.status !== 'ok'}>
                    <ArrowRightLeft size={14} /> {saving ? 'Transferring…' : `Transfer to Admission # ${adm.admissionNo}`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
