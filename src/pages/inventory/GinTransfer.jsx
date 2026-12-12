import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, DoorOpen } from 'lucide-react';
import toast from 'react-hot-toast';
import AdmissionPickerModal from '../../components/inventory/AdmissionPickerModal';
import { confirmDialog } from '../../components/ui/ConfirmDialog';
import { API_BASE_URL } from '../../config';
import '../clinic/SlipAdjustment.scss';
import '../clinic/SlipTransfer.scss';
import './GinTransfer.scss';

// Inventory → GIN Transfer (owner, 2026-12-12) — laid out like Clinic's Slip
// Transfer. A GIN issued on the wrong Admission # moves to the right one: the
// GIN (and, ticked, the other GINs of its GD on the same patient), its bill
// lines and any return lines leave the wrong patient's bill and land on the
// right one at the same rate. Stock does not move. Every transfer is listed
// below with who, when, from → to and why.

const API = `${API_BASE_URL}/api/inventory/gin-transfer`;
const PKT = 'Asia/Karachi';
const fmt2 = (n) => Number(n || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: PKT }) : '—');
const fmtDT = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: PKT }) : '—');
const STATUS = { active: 'Admitted', discharge: 'Discharged', closed: 'Closed', wipeout: 'Wiped out' };

async function getJson(url, options) {
  const res = await fetch(url, options);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) throw new Error(json.message || `Request failed (${res.status})`);
  return json.data;
}

// The admission as a short card — name, MR #, ward / bed, admit date, status —
// so the right patient is plain to see before anything moves.
function AdmissionCard({ card }) {
  if (!card) return null;
  return (
    <div className={`gt-adm-card gt-adm-card--${card.status}`}>
      <div className="gt-adm-card__name">{card.patientName || '—'}</div>
      <div className="gt-adm-card__meta">
        <span>Adm # <b>{card.admissionNo}</b></span>
        {card.mrNo != null && <span>MR # <b>{card.mrNo}</b></span>}
        <span>{card.ward || card.bed ? <>Ward/Bed <b>{[card.ward, card.bed].filter(Boolean).join(' / ')}</b></> : 'No bed'}</span>
        <span>Admit <b>{fmtDate(card.admitDate)}</b></span>
        <span className="gt-adm-card__status">{STATUS[card.status] || card.status}</span>
      </div>
    </div>
  );
}

export default function GinTransfer() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [data, setData] = useState(null); // { gin, siblings, admission, blocked, warnings }
  const [loading, setLoading] = useState(false);
  const [toNo, setToNo] = useState('');
  const [toCard, setToCard] = useState(null);
  const [toError, setToError] = useState('');
  const [withSiblings, setWithSiblings] = useState(true);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [history, setHistory] = useState([]);
  const timer = useRef(null);

  const loadHistory = () => getJson(API).then(setHistory).catch(() => setHistory([]));
  useEffect(() => { loadHistory(); }, []);

  // GINs on an admission, by GIN #, Admission # or patient name.
  useEffect(() => {
    if (data) return undefined;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setSearching(true);
      getJson(`${API}/search?q=${encodeURIComponent(query.trim())}`)
        .then(setResults)
        .catch((e) => { setResults([]); toast.error(e.message); })
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(timer.current);
  }, [query, data]);

  const openGin = async (code) => {
    setLoading(true);
    try {
      const d = await getJson(`${API}/lookup?code=${encodeURIComponent(code)}`);
      setData(d);
      setToNo(''); setToCard(null); setToError(''); setReason(''); setWithSiblings(true);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const pickAdmission = async (no) => {
    const n = String(no || '').trim();
    setToNo(n); setToCard(null); setToError('');
    if (!n) return;
    try {
      setToCard(await getJson(`${API}/admission/${encodeURIComponent(n)}`));
    } catch (e) {
      setToError(e.message);
    }
  };

  const reset = () => { setData(null); setQuery(''); setToNo(''); setToCard(null); setToError(''); setReason(''); };

  const gin = data?.gin;
  const siblings = data?.siblings || [];
  const moving = [gin, ...(withSiblings ? siblings : [])].filter(Boolean);
  const movingTotal = moving.reduce((s, g) => s + Number(g.total || 0), 0);
  const toClosed = toCard && ['closed', 'wipeout'].includes(toCard.status);

  const handleTransfer = async () => {
    if (!gin) return;
    if (data.blocked) return toast.error(data.blocked);
    if (!toNo) return toast.error('Correct Admission # chunein');
    if (!toCard) return toast.error(toError || 'Correct Admission # sahi nahi');
    if (toNo === gin.admissionNumber) return toast.error('Yeh GIN pehle hi isi Admission # pe hai');
    if (toClosed) return toast.error(`Admission # ${toNo} ki file ${STATUS[toCard.status]} hai — is par medicine nahi ja sakti`);
    if (!reason.trim()) return toast.error('Transfer ki wajah likhein');
    const ok = await confirmDialog({
      title: 'GIN Transfer',
      message: `${moving.length > 1 ? `${moving.length} GIN (${moving.map((g) => g.code).join(', ')})` : `GIN # ${gin.code}`} ki medicine — Rs ${fmt2(movingTotal)} — `
        + `Admission # ${gin.admissionNumber} (${data.admission?.patientName || gin.patientName || ''}) ke bill se hat kar `
        + `Admission # ${toNo} (${toCard.patientName}${toCard.bed ? `, Bed ${toCard.bed}` : ''}) ke bill pe jayegi. Theek hai?`,
      confirmLabel: 'Transfer',
    });
    if (!ok) return;
    setSaving(true);
    try {
      const r = await getJson(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ginId: gin.id, toAdmissionNumber: toNo, reason: reason.trim(), includeSiblings: withSiblings && siblings.length > 0 }),
      });
      toast.success(`GIN transfer ho gaya — Admission # ${r.toAdmissionNumber}`);
      (r.warnings || []).forEach((w) => toast(w, { icon: '⚠️', duration: 6000 }));
      loadHistory();
      await openGin(gin.code);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sadj-page gt-page">
      {showPicker && (
        <AdmissionPickerModal
          onSelect={(row) => { setShowPicker(false); pickAdmission(row.admissionNo); }}
          onClose={() => setShowPicker(false)}
        />
      )}

      <div className="sadj-toolbar">
        <div className="sadj-toolbar-icons">
          <button className="sadj-tbtn sadj-tbtn--exit" onClick={() => navigate('/inventory/gin')} title="Exit">
            <DoorOpen size={16} />
          </button>
        </div>
        <span className="sadj-toolbar-title">GIN Transfer</span>
      </div>

      <div className="sadj-content">
        {!data && (
          <>
            <div className="sadj-search-row">
              <label>GIN #</label>
              <div className="sadj-search-box">
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && query.trim()) openGin(query.trim()); }}
                  placeholder="GIN #, Admission # ya patient ka naam…"
                />
                <Search size={14} />
              </div>
            </div>
            {searching && <div className="sadj-loading">Searching…</div>}
            {!searching && (
              <table className="sadj-search-tbl">
                <thead>
                  <tr><th>GIN #</th><th>Date</th><th>Admission #</th><th>Patient</th><th>Department</th></tr>
                </thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.id} onClick={() => openGin(r.code)}>
                      <td>{r.code}</td>
                      <td>{fmtDate(r.issueDate)}</td>
                      <td>{r.admissionNumber}</td>
                      <td>{r.patientName || '—'}</td>
                      <td>{r.department || '—'}</td>
                    </tr>
                  ))}
                  {!results.length && <tr><td colSpan={5} className="sadj-td-empty">Admission # wala koi GIN nahi mila</td></tr>}
                </tbody>
              </table>
            )}
          </>
        )}

        {loading && <div className="sadj-loading">Loading…</div>}

        {!loading && gin && (
          <div className="sadj-form-card">
            <div className="sadj-form-row">
              <label className="sadj-label sadj-label--serial">GIN #</label>
              <input className="sadj-input sadj-input--serial" value={gin.code} readOnly />
              <span className="sadj-value">{fmtDate(gin.issueDate)}</span>
              {gin.department && <span className="sadj-dept-badge">{gin.department.toUpperCase()}</span>}
            </div>
            <div className="sadj-separator" />
            <div className="sadj-form-row">
              <label className="sadj-label">GD #</label>
              <span className="sadj-value">{gin.gdCode || '—'}</span>
              <label className="sadj-label sadj-label--inline">Patient Name</label>
              <span className="sadj-value">{gin.patientName || '—'}</span>
            </div>
            <div className="sadj-separator" />

            <div className="sadj-readonly-note">Sirf Admission # transfer hota hai — medicine, qty aur rate wahi rehte hain; stock nahi badalta. Bill ki lines purane patient se hat kar naye patient pe jati hain.</div>
            {data.blocked && <div className="gt-alert gt-alert--danger">{data.blocked}</div>}
            {(data.warnings || []).map((w) => <div key={w} className="gt-alert gt-alert--warn">{w}</div>)}

            <div className="st-transfer-row">
              <div className="st-transfer-field">
                <label>Current Admission #</label>
                <div className="st-current-value">{gin.admissionNumber}</div>
                <AdmissionCard card={data.admission} />
              </div>
              <div className="st-transfer-field">
                <label>Correct Admission #</label>
                <div className="st-transfer-input-wrap">
                  <input
                    value={toNo}
                    onChange={(e) => { setToNo(e.target.value); setToCard(null); setToError(''); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') pickAdmission(toNo); }}
                    onBlur={() => { if (toNo && !toCard) pickAdmission(toNo); }}
                    placeholder="Admission # likhein ya chunein…"
                    disabled={!!data.blocked}
                  />
                  <button onClick={() => setShowPicker(true)} title="Select admitted patient" disabled={!!data.blocked}>
                    <Search size={13} />
                  </button>
                  {toNo && (
                    <button className="st-clear-btn" onClick={() => pickAdmission('')} title="Clear">✕</button>
                  )}
                </div>
                {toError && <div className="gt-field-error">{toError}</div>}
                <AdmissionCard card={toCard} />
                {toClosed && <div className="gt-field-error">Is file pe medicine nahi ja sakti ({STATUS[toCard.status]}).</div>}
              </div>
            </div>

            <table className="sadj-doc-tbl">
              <thead>
                <tr><th>Medicine</th><th className="sadj-td-r">Qty</th><th className="sadj-td-r">Wapsi</th><th className="sadj-td-r">Rate</th><th className="sadj-td-r">Amount</th></tr>
              </thead>
              <tbody>
                {gin.lines.map((l, i) => (
                  <tr key={`${l.itemName}-${i}`}>
                    <td>{l.itemName}</td>
                    <td className="sadj-td-r">{l.qty}</td>
                    <td className="sadj-td-r">{l.returned || ''}</td>
                    <td className="sadj-td-r">{fmt2(l.rate)}</td>
                    <td className="sadj-td-r">{fmt2(l.amount)}</td>
                  </tr>
                ))}
                <tr className="gt-total-row"><td colSpan={4}>Total</td><td className="sadj-td-r">{fmt2(gin.total)}</td></tr>
              </tbody>
            </table>
            {gin.billState === 'none' && <div className="gt-note">Is GIN ki koi bill line nahi thi — sirf GIN ka patient badlega.</div>}

            {siblings.length > 0 && (
              <div className="gt-siblings">
                <div>Is GD ({gin.gdCode}) ke aur GIN bhi isi patient pe hain:</div>
                <ul>
                  {siblings.map((g) => <li key={g.id}>{g.code} — {fmtDate(g.issueDate)} — Rs {fmt2(g.total)}</li>)}
                </ul>
                <label className="gt-check">
                  <input type="checkbox" checked={withSiblings} onChange={(e) => setWithSiblings(e.target.checked)} />
                  Inko bhi saath transfer karein
                </label>
              </div>
            )}

            <div className="gt-reason">
              <label>Wajah (zaroori)</label>
              <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Masalan: ghalat Admission # chun liya tha" maxLength={300} disabled={!!data.blocked} />
            </div>
          </div>
        )}

        {!loading && gin && (
          <div className="sadj-footer">
            <button className="sadj-save-btn" onClick={handleTransfer} disabled={saving || !!data.blocked}>
              {saving ? 'Transferring…' : 'Transfer'}
            </button>
            <button className="sadj-close-btn" onClick={reset} disabled={saving}>Close</button>
          </div>
        )}

        <div className="gt-history">
          <div className="gt-history__title">Pichle transfers</div>
          <div className="table-wrap">
            <table className="sadj-search-tbl gt-history__tbl">
              <thead>
                <tr><th>Date &amp; Time</th><th>GIN #</th><th>From</th><th>To</th><th className="sadj-td-r">Amount</th><th>Wajah</th><th>By</th></tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id} className="gt-history__row">
                    <td>{fmtDT(h.createdAt)}</td>
                    <td>{(h.ginsJson || [{ code: h.ginCode }]).map((g) => g.code).join(', ')}</td>
                    <td>{h.fromAdmissionNumber} — {h.fromPatientName || ''}</td>
                    <td>{h.toAdmissionNumber} — {h.toPatientName || ''}</td>
                    <td className="sadj-td-r">{fmt2(h.amount)}</td>
                    <td>{h.reason}</td>
                    <td>{h.createdByName || '—'}</td>
                  </tr>
                ))}
                {!history.length && <tr><td colSpan={7} className="sadj-td-empty">Abhi koi transfer nahi hua</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
