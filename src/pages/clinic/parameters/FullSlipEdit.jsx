import { useEffect, useMemo, useState } from 'react';
import { adminExpenseApplies } from '../adminExpense';
import toast from 'react-hot-toast';
import JsBarcode from 'jsbarcode';
import { Search, Trash2, Plus, Printer, AlertTriangle, History } from 'lucide-react';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import { useAuthStore } from '../../../store/useAuthStore';
import { canAdmin } from '../../../utils/permissions';
import { buildReceiptHtml } from '../receiptUtils';
import { buildEmergencyReceiptHtml } from '../emergencyReceiptUtils';
import { buildConsultantReceiptHtml } from '../consultantReceiptUtils';
import ShowMoreFooter from '../../../components/reports/ShowMoreFooter';
import usePagedList from '../../../hooks/usePagedList';
import OtherSlipEdit from './OtherSlipEdit';
import { api, fmt, fmtDate, fmtDateTime } from './fullSlipEditUtils';
import { slipRate } from '../slipCharges';
import './FullSlipEdit.scss';
import { openPrintWindow } from '../../../utils/printRelay';
import { medicineMoveNotes } from '../../../utils/pharmacyMoveNote';

// Clinic > Transactions > Full Slip Edit — superadmin only (route is wrapped in
// SuperAdminRoute). Edits an entire OPD slip of any department (General OPD,
// Emergency, Consultant, Laboratory, Radiology, Ultrasound, Miscellaneous,
// Ambulance…). Slips with no test lines (Ambulance) are edited by amount. Risky
// situations (doctor fee paid, day closed, cash handed over, admission/panel
// bill, cancelled) are shown as warnings, never blocked; totals follow the
// same rules as the OPD screens and are re-computed by the backend on save.
// The search also finds Excel Patients List rows, admission receipts and
// Antenatal, which open in OtherSlipEdit (owner, 2026-11-04).

const SOURCE_LABELS = {
  opd: 'OPD', pv: 'Excel', admission: 'Admission', 'admission-payment': 'Admission Payment', antenatal: 'Antenatal',
};

const PAYMENT_TYPES = [
  { value: 'cash', label: 'Cash' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'online', label: 'Online' },
  { value: 'cc', label: 'Credit Card' },
  { value: 'complementary', label: 'Complementary' },
  { value: 'panel', label: 'Panel' },
];
const PATIENT_TYPES = ['MAST', 'MR', 'MRS', 'MS', 'BABY', 'BABY OF'];
// A stored time as the "YYYY-MM-DDTHH:mm" a datetime-local box shows, in PKT.
const toPktInput = (d) => (d ? new Date(new Date(d).getTime() + 5 * 3600 * 1000).toISOString().slice(0, 16) : '');
const fmtPktInput = (v) => (v ? `${v.slice(8, 10)}-${v.slice(5, 7)}-${v.slice(0, 4)} ${v.slice(11, 16)}` : '');

export default function FullSlipEdit() {
  const { user } = useAuthStore();
  const editedBy = user?.name || user?.username || user?.email || 'Super Admin';
  // Slip date & time: the Super Admin, or Admin → "Full Slip Edit" (owner,
  // 2026-11-21 / 2026-12-16); the server checks it too.
  const isSuperAdmin = canAdmin(user, 'full-slip-edit');

  // search
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null);
  const page = usePagedList(results?.length || 0, results);
  // a non-OPD record open in OtherSlipEdit: { source, id }
  const [other, setOther] = useState(null);

  // loaded slip
  const [loading, setLoading] = useState(false);
  const [original, setOriginal] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [ccConfig, setCcConfig] = useState({ percentage: 0, minAmount: 0 });
  const [catalog, setCatalog] = useState([]);
  const [logs, setLogs] = useState([]);
  const [showLogs, setShowLogs] = useState(false);

  // editable state
  const [form, setForm] = useState(null);
  const [rows, setRows] = useState([]);
  const [discount, setDiscount] = useState('');
  const [discountType, setDiscountType] = useState('amount');
  const [receive, setReceive] = useState('');
  // Slips saved without test lines (Ambulance, older slips): their amount.
  const [baseAmount, setBaseAmount] = useState('');
  const [addPick, setAddPick] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);

  const setF = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  async function handleSearch(e) {
    e?.preventDefault();
    const term = q.trim();
    if (!term) return toast.error('Enter a Slip #, MR #, Admission # or patient name');
    setSearching(true);
    try {
      const data = await api(`/slip-edit/search?q=${encodeURIComponent(term)}`);
      const list = Array.isArray(data) ? data : [];
      setResults(list);
      if (list.length === 1) openSlip(list[0]);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSearching(false);
    }
  }

  function openSlip(row) {
    setResults(null);
    if (row.source === 'opd') {
      setOther(null);
      loadSlip(row.id);
    } else {
      setOriginal(null);
      setForm(null);
      setOther({ source: row.source, id: row.id });
    }
  }

  async function loadSlip(id) {
    setLoading(true);
    try {
      const data = await api(`/opd/full-edit/${id}`);
      const v = data.visit;
      setOriginal(v);
      setWarnings(data.warnings || []);
      setCcConfig(data.ccConfig || { percentage: 0, minAmount: 0 });
      setForm({
        serialNo: v.serialNo || '', mrNo: v.mrNo ?? '', patientType: v.patientType || 'MAST',
        patientName: v.patientName || '', age: v.age ?? '', ageMonths: v.ageMonths ?? 0, ageDays: v.ageDays ?? 0,
        gender: v.gender || 'male', phoneNo: v.phoneNo || '', referredBy: v.referredBy || '',
        visitType: v.visitType || 'opd', admitNo: v.admitNo || '', adjustPayment: Boolean(v.adjustPayment),
        paymentType: v.paymentType || 'cash',
        slipDateTime: toPktInput(v.createdAt),
      });
      setRows(v.doctors.map((d) => ({
        key: `r${d.id}`, id: d.id, doctorId: d.doctorId, subDeptId: d.subDeptId,
        doctorName: d.doctor?.name, subDeptName: d.subDept?.name,
        // Admin charge only where it applies in this slip's department (094).
        adminEnabled: adminExpenseApplies(d.doctor, v.department), adminRate: d.doctor?.administrativeExpenseRate,
        amount: String(d.amount ?? 0), quantity: d.quantity || 1, isPaid: d.isPaid,
      })));
      setDiscount(String(v.discount || ''));
      setDiscountType('amount');
      setReceive(String(v.receive ?? ''));
      setBaseAmount(String(Math.max(0, Number(v.totalAmount || 0) - Number(v.ccCharge || 0) + Number(v.discount || 0))));
      setAddPick('');
      setSavedOnce(false);
      setResults(null);
      const [cat, hist] = await Promise.all([
        api(`/opd/available-doctors?onCall=true&departmentName=${encodeURIComponent(v.department)}`).catch(() => []),
        api(`/opd/full-edit/${id}/logs`).catch(() => []),
      ]);
      setCatalog(Array.isArray(cat) ? cat : []);
      setLogs(Array.isArray(hist) ? hist : []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  }

  function addRow(catalogId) {
    const item = catalog.find((c) => String(c.id) === String(catalogId));
    if (!item) return;
    setRows((rs) => [...rs, {
      key: `n${Date.now()}`, id: null, doctorId: item.doctorId, subDeptId: item.subDeptId,
      doctorName: item.doctor?.name, subDeptName: item.subDept?.name,
      adminEnabled: adminExpenseApplies(item.doctor, original?.department), adminRate: item.doctor?.administrativeExpenseRate,
      // An On Call slip's new line takes Odd Charges and a panel slip's the
      // Panel Rate, like at slip creation.
      amount: String(slipRate(item, original?.onCall, form?.paymentType === 'panel')), quantity: 1, isPaid: false,
    }]);
    setAddPick('');
  }

  function removeRow(row) {
    if (row.isPaid) {
      toast.error('This line\'s doctor fee has been paid by voucher — the line cannot be removed (the amount can be changed)');
      return;
    }
    setRows((rs) => rs.filter((r) => r.key !== row.key));
  }

  // Preview of the same totals the backend will store.
  const totals = useMemo(() => {
    if (!form) return null;
    const isComplementary = form.paymentType === 'complementary';
    const gross = rows.length
      ? rows.reduce((s, r) => s + (Number(r.amount) || 0), 0)
      : Math.max(0, Number(baseAmount) || 0);
    const rawDisc = discountType === 'percent' ? Math.round((gross * (Number(discount) || 0)) / 100) : (Number(discount) || 0);
    const disc = isComplementary ? 0 : Math.min(Math.max(0, rawDisc), gross);
    const net = isComplementary ? 0 : Math.max(0, gross - disc);
    const adminByDoctor = new Map(rows.filter((r) => r.adminEnabled).map((r) => [r.doctorId, Number(r.adminRate) || 0]));
    const admin = isComplementary ? 0 : [...adminByDoctor.values()].reduce((s, x) => s + x, 0);
    const isCc = form.paymentType === 'cc';
    // keep the slip's own CC snapshot if it was already a CC slip
    const pct = isCc && !isComplementary ? (original?.paymentType === 'cc' ? Number(original.ccPercentage) : ccConfig.percentage) : 0;
    const min = isCc && !isComplementary ? (original?.paymentType === 'cc' ? Number(original.ccMinAmount) : ccConfig.minAmount) : 0;
    const cc = pct > 0 && net >= min ? Math.round((net * pct) / 100) : 0;
    const total = net + cc + admin;
    const rec = Number(receive) || 0;
    return { gross, disc, net, admin, cc, pct, min, total, refund: Math.max(0, rec - total), balance: Math.max(0, total - rec) };
  }, [form, rows, discount, discountType, receive, original, ccConfig, baseAmount]);

  // Slip that was saved without any test line — edited by its amount.
  const amountOnly = Boolean(original) && original.doctors.length === 0 && rows.length === 0;

  async function handleSave() {
    if (!form.patientName.trim()) return toast.error('Patient name is required');
    if (!form.serialNo.trim()) return toast.error('Slip # is required');
    if (!rows.length && !amountOnly) return toast.error('At least one test/doctor is required');
    if (amountOnly && (baseAmount === '' || !(Number(baseAmount) >= 0))) return toast.error('Enter a valid amount');
    const bad = rows.find((r) => !(Number(r.amount) >= 0) || r.amount === '');
    if (bad) return toast.error(`${bad.subDeptName}: enter a valid amount`);

    if (dateChanged && !form.slipDateTime) return toast.error('Enter the slip date / time');
    const changeLine = `Total ${fmt(original.totalAmount)} → ${fmt(totals.total)},  Received ${fmt(original.receive)} → ${fmt(receive)}`;
    const dateLines = dateChanged
      ? [`Date / Time: ${fmtPktInput(toPktInput(original.createdAt))} → ${fmtPktInput(form.slipDateTime)}`,
        'The slip moves to the new day\'s reports. An income voucher already posted for a day does not change by itself.']
      : [];
    const ok = await confirmDialog({
      title: warnings.length ? 'Save with these warnings?' : 'Save the slip?',
      message: [...warnings.map((w) => `• ${w.message}`), '', changeLine, ...dateLines].join('\n').trim(),
      confirmLabel: 'Save',
      danger: warnings.length > 0,
    });
    if (!ok) return;

    setSaving(true);
    try {
      const data = await api(`/opd/full-edit/${original.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          discount: totals.disc,
          receive: Number(receive) || 0,
          ccPercentage: totals.pct,
          ccMinAmount: totals.min,
          baseAmount: amountOnly ? Number(baseAmount) || 0 : undefined,
          createdAt: isSuperAdmin && dateChanged ? form.slipDateTime : undefined,
          editedBy,
          doctors: rows.map((r) => ({ id: r.id, doctorId: r.doctorId, subDeptId: r.subDeptId, amount: Number(r.amount) || 0, quantity: r.quantity })),
        }),
      });
      toast.success('Slip updated');
      medicineMoveNotes(data).forEach((note) => toast(note.text, { icon: note.warn ? '⚠️' : 'ℹ️', duration: 8000 }));
      await loadSlip(data.visit.id);
      setSavedOnce(true);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handlePrint() {
    // Print window opened on the click, before the fetch (popup blockers) —
    // sized from the slip already on screen (same department as the reprint).
    const curDept = String(original?.department || '').trim().toLowerCase();
    const w = openPrintWindow(curDept === 'emergency' ? 'width=740,height=900' : 'width=420,height=680');
    try {
      const { visit, tokenNo, isDuplicate } = await api(`/opd/reprint/${encodeURIComponent(original.serialNo)}`);
      const dept = String(visit.department || '').trim().toLowerCase();
      let html;
      if (dept === 'emergency') {
        html = buildEmergencyReceiptHtml({ visit, isDuplicate, printedBy: editedBy });
      } else {
        const canvas = document.createElement('canvas');
        JsBarcode(canvas, visit.serialNo, { format: 'CODE128', width: 2, height: 48, displayValue: true, fontSize: 11, margin: 4 });
        const args = { visit, tokenNo, isDuplicate, barcodeDataUrl: canvas.toDataURL('image/png'), printedBy: editedBy };
        // Each department prints on its own slip layout, same as Reprint.
        html = dept === 'consultant opd' ? buildConsultantReceiptHtml(args) : buildReceiptHtml(args);
      }
      w.document.write(html);
      w.document.close();
    } catch (err) {
      if (!w.filled) w.close();
      toast.error(err.message);
    }
  }

  // Catalog items not already on the slip (same doctor+test pair).
  const addOptions = useMemo(() => {
    const taken = new Set(rows.map((r) => `${r.doctorId}:${r.subDeptId}`));
    return catalog.filter((c) => !taken.has(`${c.doctorId}:${c.subDeptId}`));
  }, [catalog, rows]);

  useEffect(() => { setShowLogs(false); }, [original?.id]);

  const isPanel = form?.paymentType === 'panel';
  const dateChanged = Boolean(form && original) && form.slipDateTime !== toPktInput(original.createdAt);

  return (
    <div className="fse-page">
      <ClinicMenuBar />
      <div className="fse-body">
        <div className="fse-head">
          <div>
            <h1 className="fse-title">Full Slip Edit</h1>
            <p className="fse-sub">Slips of every department, old Excel slips, Admission receipts and Antenatal — Super Admin only. Every save is kept in the history.</p>
          </div>
        </div>

        <form className="fse-search" onSubmit={handleSearch}>
          <Search size={16} className="fse-search__icon" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Slip #, MR #, Admission # or patient name…" />
          <button type="submit" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
        </form>

        {results && (
          <div className="fse-card">
            {results.length === 0 ? (
              <p className="fse-empty">No slip found.</p>
            ) : (
              <div className="table-wrap">
                <table className="fse-table">
                  <thead><tr><th>Slip #</th><th>Type</th><th>Patient</th><th>Department</th><th>Date</th><th className="r">Received</th><th /></tr></thead>
                  <tbody>
                    {results.slice(0, page.limit).map((r) => (
                      <tr key={`${r.source}-${r.id}`}>
                        <td>{r.serialNo || '—'}</td><td>{SOURCE_LABELS[r.source]}</td><td>{r.patientName}</td><td>{r.department}</td>
                        <td>{r.source === 'pv' ? fmtDate(r.createdAt) : fmtDateTime(r.createdAt)}</td>
                        <td className="r">{fmt(r.receive)}</td>
                        <td className="r"><button type="button" className="fse-btn fse-btn--sm" onClick={() => openSlip(r)}>Edit</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ShowMoreFooter {...page} noun="slips" />
              </div>
            )}
          </div>
        )}

        {loading && <p className="fse-empty">Loading…</p>}

        {other && <OtherSlipEdit key={`${other.source}-${other.id}`} source={other.source} id={other.id} editedBy={editedBy} />}

        {form && original && !loading && (
          <>
            <div className="fse-card fse-meta">
              <span><b>{original.department}</b> · Slip {original.serialNo}</span>
              <span>Created: {fmtDateTime(original.createdAt)} · {original.createdByName || '-'}</span>
              {original.adjustedAt && <span className="fse-chip">Adjusted before: {fmtDateTime(original.adjustedAt)}</span>}
              {String(original.status).toLowerCase().startsWith('cancel') && <span className="fse-chip fse-chip--red">Cancelled</span>}
            </div>

            {warnings.length > 0 && (
              <div className="fse-warn" role="alert">
                <div className="fse-warn__title"><AlertTriangle size={16} /> Note — it can be saved, but:</div>
                <ul>{warnings.map((w) => <li key={w.code}>{w.message}</li>)}</ul>
              </div>
            )}

            <div className="fse-card">
              <h2 className="fse-h2">Patient</h2>
              <div className="fse-grid">
                <label>Slip #<input value={form.serialNo} onChange={setF('serialNo')} /></label>
                {isSuperAdmin && (
                  <label>Slip Date &amp; Time
                    <input type="datetime-local" value={form.slipDateTime} max={toPktInput(new Date())} onChange={setF('slipDateTime')} />
                    {dateChanged && <span className="fse-date-was">was {fmtPktInput(toPktInput(original.createdAt))}</span>}
                  </label>
                )}
                <label>MR #<input value={form.mrNo} onChange={setF('mrNo')} inputMode="numeric" /></label>
                <label>Title
                  <select value={form.patientType} onChange={setF('patientType')}>
                    {[...new Set([form.patientType, ...PATIENT_TYPES])].map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <label className="fse-span2">Patient Name<input value={form.patientName} onChange={setF('patientName')} /></label>
                <label>Gender
                  <select value={form.gender} onChange={setF('gender')}>
                    <option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
                  </select>
                </label>
                <label>Age (Years)<input type="number" min="0" value={form.age} onChange={setF('age')} /></label>
                <label>Months<input type="number" min="0" max="11" value={form.ageMonths} onChange={setF('ageMonths')} /></label>
                <label>Days<input type="number" min="0" max="31" value={form.ageDays} onChange={setF('ageDays')} /></label>
                <label>Phone<input value={form.phoneNo} onChange={setF('phoneNo')} /></label>
                <label>Referred By<input value={form.referredBy} onChange={setF('referredBy')} /></label>
                {original.department === 'General OPD' && (
                  <label>Visit Type
                    <select value={form.visitType} onChange={setF('visitType')}>
                      <option value="opd">OPD</option><option value="procedure">Procedure</option><option value="vaccination">Vaccination</option>
                    </select>
                  </label>
                )}
                <label>Admission #<input value={form.admitNo} onChange={setF('admitNo')} placeholder="(empty = no admission)" /></label>
                <label className="fse-check">
                  <input type="checkbox" checked={form.adjustPayment} disabled={!form.admitNo} onChange={(e) => setForm((f) => ({ ...f, adjustPayment: e.target.checked }))} />
                  Adjust Payment (admission bill)
                </label>
              </div>
              {(original.panelCompanyName || original.employeeName) && (
                <p className="fse-note">
                  {original.panelCompanyName && <>Panel: <b>{original.panelCompanyName}</b>{original.panelEmployeeName ? ` / ${original.panelEmployeeName}` : ''}. </>}
                  {original.employeeName && <>Staff: <b>{original.employeeName}</b>. </>}
                  The Panel/Staff link cannot be changed here.
                </p>
              )}
            </div>

            <div className="fse-card">
              <h2 className="fse-h2">{amountOnly ? 'Amount' : 'Tests / Doctors'}</h2>
              {amountOnly && (
                <div className="fse-grid">
                  <label>Slip Amount
                    <input type="number" min="0" step="0.01" value={baseAmount} onChange={(e) => setBaseAmount(e.target.value)} />
                  </label>
                </div>
              )}
              {!amountOnly && (
              <div className="table-wrap">
                <table className="fse-table">
                  <thead><tr><th>Test / Service</th><th>Doctor</th><th className="r">Qty</th><th className="r">Amount</th><th /></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key}>
                        <td>{r.subDeptName}{r.isPaid && <span className="fse-chip fse-chip--amber">Fee paid</span>}{!r.id && <span className="fse-chip">New</span>}</td>
                        <td>{r.doctorName}{r.adminEnabled ? <span className="fse-muted"> (+admin {fmt(r.adminRate)})</span> : null}</td>
                        <td className="r">
                          <input className="fse-num" type="number" min="1" value={r.quantity}
                            onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x)))} />
                        </td>
                        <td className="r">
                          <input className="fse-num" type="number" min="0" step="0.01" value={r.amount}
                            onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, amount: e.target.value } : x)))} />
                        </td>
                        <td className="r">
                          <button type="button" className="fse-icon-btn" onClick={() => removeRow(r)} aria-label={`Remove ${r.subDeptName}`} title={r.isPaid ? 'Fee paid — cannot be removed' : 'Remove'} disabled={r.isPaid}>
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              )}
              {catalog.length > 0 && (
              <div className="fse-add">
                <Plus size={16} />
                <SearchableSelect
                  options={addOptions}
                  value={addPick}
                  onChange={(v) => addRow(v)}
                  getKey={(c) => c.id}
                  getLabel={(c) => `${c.subDept?.name || ''} — ${c.doctor?.name || ''} (${fmt(slipRate(c, original?.onCall, form?.paymentType === 'panel'))})`}
                  placeholder={`Add a ${original.department} test / doctor…`}
                  emptyText="No test found"
                />
              </div>
              )}
              <p className="fse-note">
                {amountOnly
                  ? 'This slip has no test lines (e.g. Ambulance) — the total comes from the Slip Amount.'
                  : 'Amount is the line\'s full total (including quantity), as when making a slip.'}
              </p>
            </div>

            <div className="fse-card">
              <h2 className="fse-h2">Payment</h2>
              <div className="fse-grid">
                <label>Payment Type
                  <select value={form.paymentType} onChange={setF('paymentType')} disabled={isPanel && original.paymentType === 'panel'}>
                    {/* A value outside the list (13 old LEGACY slips say "canceled") still shows, not a blank box. */}
                    {form.paymentType && !PAYMENT_TYPES.some((p) => p.value === form.paymentType) && (
                      <option value={form.paymentType}>{form.paymentType === 'canceled' ? 'Canceled (old slip)' : form.paymentType}</option>
                    )}
                    {PAYMENT_TYPES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </label>
                <label>Discount
                  <div className="fse-inline">
                    <input type="number" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
                    <div className="fse-toggle">
                      <button type="button" className={discountType === 'amount' ? 'on' : ''} onClick={() => setDiscountType('amount')}>PKR</button>
                      <button type="button" className={discountType === 'percent' ? 'on' : ''} onClick={() => setDiscountType('percent')}>%</button>
                    </div>
                  </div>
                </label>
                <label>Received<input type="number" min="0" value={receive} onChange={(e) => setReceive(e.target.value)} /></label>
              </div>

              <div className="fse-totals">
                <div><span>Tests total</span><b>{fmt(totals.gross)}</b></div>
                <div><span>Discount</span><b>− {fmt(totals.disc)}</b></div>
                {totals.admin > 0 && <div><span>Administrative Expense</span><b>+ {fmt(totals.admin)}</b></div>}
                {totals.cc > 0 && <div><span>Credit Card ({totals.pct}%)</span><b>+ {fmt(totals.cc)}</b></div>}
                <div className="fse-totals__grand"><span>Slip Total</span><b>{fmt(totals.total)}</b><em>was {fmt(original.totalAmount)}</em></div>
                <div><span>Received</span><b>{fmt(receive)}</b><em>was {fmt(original.receive)}</em></div>
                {totals.refund > 0 && <div><span>Refund</span><b>{fmt(totals.refund)}</b></div>}
                {totals.balance > 0 && <div><span>Balance</span><b>{fmt(totals.balance)}</b></div>}
              </div>
            </div>

            <div className="fse-actions">
              <button type="button" className="fse-btn fse-btn--ghost" onClick={() => setShowLogs((s) => !s)}>
                <History size={15} /> History ({logs.length})
              </button>
              <button type="button" className="fse-btn fse-btn--ghost" onClick={handlePrint}>
                <Printer size={15} /> {savedOnce ? 'Print the new slip' : 'Print'}
              </button>
              <button type="button" className="fse-btn" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save Slip'}
              </button>
            </div>

            {showLogs && (
              <div className="fse-card">
                <h2 className="fse-h2">Edit History</h2>
                {logs.length === 0 ? <p className="fse-empty">This slip has no edit history.</p> : (
                  <div className="table-wrap">
                    <table className="fse-table">
                      <thead><tr><th>When</th><th>By</th><th className="r">Total</th><th className="r">Received</th><th>Slip Date</th><th>Tests</th></tr></thead>
                      <tbody>
                        {logs.map((l) => (
                          <tr key={l.id}>
                            <td>{fmtDateTime(l.editedAt)}</td>
                            <td>{l.editedBy || '-'}</td>
                            <td className="r">{fmt(l.before?.totalAmount)} → {fmt(l.after?.totalAmount)}</td>
                            <td className="r">{fmt(l.before?.receive)} → {fmt(l.after?.receive)}</td>
                            <td>{l.before?.createdAt && l.after?.createdAt && l.before.createdAt !== l.after.createdAt ? `${fmtDateTime(l.before.createdAt)} → ${fmtDateTime(l.after.createdAt)}` : ''}</td>
                            <td>{(l.after?.doctors || []).map((d) => d.subDept).join(', ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
