import { useState, useEffect } from 'react';
import { Search } from 'lucide-react';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import useModalKeys from '../../hooks/useModalKeys';
import { RECEIVING_MODES } from './receivingModes';
import './ReceiveBalanceSlip.scss';
import { API_BASE_URL } from '../../config';
import AutoNumberField from '../../components/clinic/AutoNumberField';
import { useAuthStore } from '../../store/useAuthStore';
import { openPrintWindow } from '../../utils/printRelay';
import { buildBalanceReceiptHtml } from './balanceReceiptSlip';
import { fullPatientName } from '../../utils/patientName';

const API = `${API_BASE_URL}/api/clinic`;

function fmtDateTime(d) {
  if (!d) return '';
  const dt = new Date(d);
  const day   = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleString('en-GB', { month: 'short' });
  const year  = dt.getFullYear();
  const time  = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return `${day}-${month}-${year} ${time}`;
}

function fmt2(n) { return Number(n || 0).toFixed(2); }

// ── Lookup Modal ──────────────────────────────────────────────────────────────
function BalanceLookupModal({ onSelect, onClose }) {
  const [slips,   setSlips]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [q,       setQ]       = useState('');

  useModalKeys({ active: true, onEsc: onClose });

  useEffect(() => {
    fetch(`${API}/opd/balance-slips`)
      .then(r => r.json())
      .then(res => setSlips(res.data || []))
      .catch((err) => { setSlips([]); toast.error(err?.message || 'Failed to load balance slips'); })
      .finally(() => setLoading(false));
  }, []);

  const filtered = slips.filter(s =>
    !q.trim() ||
    s.serialNo?.includes(q.trim()) ||
    s.patientName?.toLowerCase().includes(q.trim().toLowerCase())
  );

  return (
    <div className="rbs-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="rbs-modal" role="dialog" aria-modal="true">
        <div className="rbs-modal-hdr">
          <span>Select Slip with Balance</span>
          <button className="rbs-modal-close" onClick={onClose} aria-label="Close" title="Close">✕</button>
        </div>
        <div className="rbs-modal-search">
          <Search size={13} className="rbs-modal-search-icon" />
          <input
            autoFocus
            className="rbs-modal-search-input"
            placeholder="Search by serial # or patient name…"
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <div className="rbs-modal-body">
          {loading ? (
            <div className="rbs-modal-loading">Loading…</div>
          ) : (
            <table className="rbs-modal-tbl">
              <thead>
                <tr>
                  <th>Serial #</th>
                  <th>Patient</th>
                  <th>Total</th>
                  <th>Received</th>
                  <th>Balance</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(s => (
                  <tr key={s.id} onClick={() => onSelect(s)}>
                    <td>{s.serialNo}</td>
                    <td>{fullPatientName(s.patientType, s.patientName)}</td>
                    <td className="rbs-td-r">{fmt2(s.totalAmount)}</td>
                    <td className="rbs-td-r">{fmt2(s.receive)}</td>
                    <td className="rbs-td-r rbs-td-red">{fmt2(s.balance)}</td>
                    <td>{fmtDateTime(s.createdAt)}</td>
                  </tr>
                ))}
                {!filtered.length && (
                  <tr>
                    <td colSpan={6} className="rbs-td-empty">
                      No slips with outstanding balance
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────
export default function ReceiveBalanceSlip() {
  const [serial,      setSerial]      = useState('');
  const [numKey,      setNumKey]      = useState(0); // bumps after a save — the auto Slip # field shows the next number
  const [showLookup,  setShowLookup]  = useState(false);
  const [slip,        setSlip]        = useState(null);
  const [receiveAmt,  setReceiveAmt]  = useState('');
  const [payMode,     setPayMode]     = useState('cash'); // mode of payment (owner, 2026-11-20)
  const [receiveDate, setReceiveDate] = useState('');
  const [saving,      setSaving]      = useState(false);
  const { user } = useAuthStore();
  const printedBy = user?.name || user?.username || user?.email || '';

  useEffect(() => {
    // Serial No auto-fill temporarily disabled (2026-09) — staff are typing
    // it in manually to match the legacy system's numbering while the two
    // systems' sequences are out of sync. Logic kept, not deleted — re-enable
    // once legacy and new system are back on the same numbering.
    // fetch(`${API}/opd/next-serial`)
    //   .then(r => r.json())
    //   .then(res => setSerial(res.data?.serialNo || res.data || ''))
    //   .catch(() => {});
    setReceiveDate(fmtDateTime(new Date()));
  }, []);

  function handleSelect(selected) {
    setSlip(selected);
    setReceiveAmt(String(selected.balance));
    setReceiveDate(fmtDateTime(new Date()));
    setShowLookup(false);
  }

  async function handleAdd() {
    if (!slip) return toast.error('Please select a slip first');
    const amt = parseFloat(receiveAmt);
    if (!amt || amt <= 0)          return toast.error('Enter an amount in Balance Amount (not 0)');
    if (amt > slip.balance + 0.01) return toast.error(`At most ${fmt2(slip.balance)} can be received`);

    // The receipt (owner, 2026-12-03) — its window is opened on the click,
    // before the save (popup blockers); this PC's normal printer when set.
    const w = openPrintWindow('width=420,height=680', { targets: ['normal'] });
    setSaving(true);
    try {
      const res  = await fetch(`${API}/opd/${slip.id}/receive-balance`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        // Blank Slip # = the server gives the next one (auto numbering).
        body:    JSON.stringify({ amount: amt, paymentType: payMode, serialNo: serial }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed');
      toast.success('Balance received successfully');
      // Balance is saved; a receipt that can't be built must not undo that.
      const receiptNo = data.data?.receiptSerialNo;
      try {
        const pr = await fetch(`${API}/opd/balance-payment/${data.data?.paymentId}/print`);
        const pj = await pr.json().catch(() => ({}));
        if (!pr.ok) throw new Error(pj.message || 'Receipt not found');
        const html = buildBalanceReceiptHtml({ payment: pj.data.payment, visit: pj.data.visit, printedBy });
        if (w.isServerPrint) {
          w.serverPrint([{ html, target: 'normal' }]);
        } else {
          w.document.write(html);
          w.document.close();
        }
      } catch (pe) {
        w.close();
        toast.error(`Balance saved, but the receipt was not made (${pe.message}) — print it from Reports → Reprint with Slip # ${receiptNo || ''}`, { duration: 9000 });
      }
      setNumKey((k) => k + 1);
      // reset
      setSlip(null);
      setReceiveAmt('');
      setPayMode('cash');
      setReceiveDate(fmtDateTime(new Date()));
      // Serial No auto-fill temporarily disabled — see note above.
      // const sRes = await fetch(`${API}/opd/next-serial`).then(r => r.json());
      // setSerial(sRes.data?.serialNo || sRes.data || '');
      setSerial('');
    } catch (e) {
      if (!w.filled) w.close();
      toast.error(e.message || 'Error saving');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rbs-page">
      <ClinicMenuBar />

      <div className="rbs-title-bar">
        <span className="rbs-title-text">Receive Balance against Slip</span>
      </div>

      <div className="rbs-content">
        <div className="rbs-form-card">

          {/* Serial # row */}
          <div className="rbs-form-row">
            <label className="rbs-label rbs-label--serial">Serial #</label>
            <AutoNumberField kind="slip" className="rbs-input rbs-input--serial" value={serial} onChange={setSerial} refreshKey={numKey} />
            {slip && (
              <span className="rbs-dept-badge">{(slip.department || 'GENERAL OPD').toUpperCase()}</span>
            )}
          </div>

          <div className="rbs-separator" />

          {/* For Serial # row */}
          <div className="rbs-form-row">
            <label className="rbs-label">For Serial #</label>
            <input
              className="rbs-input rbs-input--serial"
              value={slip?.serialNo || ''}
              readOnly
              placeholder=""
            />
            <button className="rbs-lookup-btn" onClick={() => setShowLookup(true)} title="Search slips with balance">
              <Search size={13} />
            </button>
            {slip && (
              <span className="rbs-inline-patient">{fullPatientName(slip.patientType, slip.patientName)}</span>
            )}
          </div>

          {slip && (
            <>
              <div className="rbs-separator" />

              <div className="rbs-form-row">
                <label className="rbs-label">Patient Name</label>
                <span className="rbs-value">{fullPatientName(slip.patientType, slip.patientName)}</span>
              </div>

              <div className="rbs-form-row">
                <label className="rbs-label">Actual Amount</label>
                <span className="rbs-value">{fmt2(slip.totalAmount)}</span>
              </div>

              <div className="rbs-form-row">
                <label className="rbs-label">Received Amount</label>
                <span className="rbs-value">{fmt2(slip.receive)}</span>
              </div>

              <div className="rbs-form-row rbs-form-row--balance">
                <label className="rbs-label">Balance Amount</label>
                <input
                  className="rbs-input rbs-input--balance"
                  type="number"
                  min="0.01"
                  step="0.01"
                  max={slip.balance}
                  value={receiveAmt}
                  onChange={e => setReceiveAmt(e.target.value)}
                />
                <label className="rbs-label rbs-label--date">Receive Date</label>
                <span className="rbs-date-val">{receiveDate}</span>
              </div>

              <div className="rbs-form-row">
                <label className="rbs-label">Mode of Payment</label>
                <div className="rbs-modes" role="radiogroup" aria-label="Mode of payment">
                  {RECEIVING_MODES.map((m) => (
                    <label key={m.value} className={`rbs-mode${payMode === m.value ? ' rbs-mode--on' : ''}`}>
                      <input type="radio" name="rbs-mode" checked={payMode === m.value} onChange={() => setPayMode(m.value)} /> {m.label}
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}

        </div>

        <div className="rbs-footer">
          <button
            className="rbs-add-btn"
            onClick={handleAdd}
            disabled={saving || !slip}
          >
            {saving ? 'Saving…' : 'Add'}
          </button>
        </div>
      </div>

      {showLookup && (
        <BalanceLookupModal
          onSelect={handleSelect}
          onClose={() => setShowLookup(false)}
        />
      )}
    </div>
  );
}
