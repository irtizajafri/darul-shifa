import { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Trash2, RefreshCw, FileText, Zap, ArrowRightLeft, Landmark, Banknote } from 'lucide-react';
import toast from 'react-hot-toast';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import useModalKeys from '../../../hooks/useModalKeys';
import PendingIncomeDrafts from './PendingIncomeDrafts';
import './DraftExpenses.scss';
import { API_BASE_URL } from '../../../config';
import { useTabBack } from '../../../utils/tabHistory';

const API = `${API_BASE_URL}/api/accounts`;

const fmtAmt = (n) =>
  Number(n).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtTime = (d) =>
  new Date(d).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit', hour12: true });

const fmtDate = (d) =>
  new Date(d).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' });

// How a draft is paid — the same rule flashDraftsToVouchers groups by.
const modeOf = (d) => (d.mode === 'cheque' || d.mode === 'online' ? d.mode : 'cash');
const MODE_LABEL = { cash: 'Cash', cheque: 'Cheque', online: 'Online' };
const bankText = (b) => (b ? `${b.bankName}${b.accountNumber ? ` (${b.accountNumber})` : ''}` : 'Bank');
const paidByText = (d) => {
  const m = modeOf(d);
  if (m === 'cash') return 'Cash';
  return `${MODE_LABEL[m]} — ${d.bank?.bankName || 'Bank'}${d.chequeNo ? ` # ${d.chequeNo}` : ''}`;
};
// A draft that can be put on a bank (not a Refund / Cancel Slip line).
const canBank = (d) => !d.clinicRefundKind;
// "000102" + 2 → "000104", as wide as the first; '' when it isn't a number.
const plusCheque = (no, k) => (/^\d+$/.test(String(no || '')) ? String(Number(no) + k).padStart(String(no).length, '0') : '');
const fillEach = (list, first) => Object.fromEntries(list.map((d, i) => [d.id, first ? plusCheque(first, i) : '']));
const whoOf = (d) => d.payeeName || d.subAccountName || d.accountName || 'Draft';
// Local business day (8 AM to 7:59 AM next day).
const businessToday = () => {
  const n = new Date();
  if (n.getHours() < 8) n.setDate(n.getDate() - 1);
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};

export default function DraftExpenses() {
  const { entityType } = useParams();
  const { goBack } = useTabBack();

  const [drafts,   setDrafts]   = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [deleting, setDeleting] = useState({});
  const [posting,  setPosting]  = useState(false);
  const [moving,   setMoving]   = useState({});
  const [cashing,  setCashing]  = useState({});

  // "Bank" popup (owner, 2026-12-23, migration 111): the drafts were paid
  // from a bank. The book's Default bank (Bank Accounts → Set as Default) and
  // its next Cheque # come filled in. Several ticked drafts go together: one
  // cheque for all, or a cheque each (numbered in order).
  const [selected, setSelected] = useState(() => new Set());
  const [bankFor,  setBankFor]  = useState(null);  // the drafts in the popup
  const [banks,    setBanks]    = useState([]);
  const EMPTY_BANK = { mode: 'cheque', bankId: '', split: 'one', chequeNo: '', each: {}, chequeDate: businessToday(), chequeType: 'bearer' };
  const [bankForm, setBankForm] = useState(EMPTY_BANK);
  const [bankBusy, setBankBusy] = useState(false);
  const [chequeLoading, setChequeLoading] = useState(false);
  const [cashBusy, setCashBusy] = useState(false);

  // Cash page moves a draft to Panel, Panel page moves it back to Cash.
  const isPanel    = entityType === 'corporate';
  const moveTo     = isPanel ? 'non-corporate' : 'corporate';
  const moveLabel  = isPanel ? 'Cash' : 'Panel';

  const fetchDrafts = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${API}/expense-drafts?entityType=${entityType}`);
      const j = await r.json();
      const list = Array.isArray(j?.data) ? j.data : [];
      setDrafts(list);
      // Ticks stay only on drafts still pending here.
      setSelected((prev) => new Set([...prev].filter((id) => list.some((d) => d.id === id))));
    } catch {
      toast.error('Could not load the drafts');
    } finally {
      setLoading(false);
    }
  }, [entityType]);

  useEffect(() => { fetchDrafts(); }, [fetchDrafts]);

  const handleFlashNow = async () => {
    if (!drafts.length) { toast.error('No pending drafts'); return; }
    const bankCount = drafts.filter((d) => modeOf(d) !== 'cash').length;
    const message = `Post ${drafts.length} draft(s) now? Each date + Main GL becomes a voucher on its own date${bankCount ? ` — the ${bankCount} bank draft(s) become Bank vouchers, one per bank` : ''}. This cannot be undone here.`;
    if (!(await confirmDialog({ title: 'Post drafts', message, confirmLabel: 'Post' }))) return;
    setPosting(true);
    try {
      const r = await fetch(`${API}/expense-drafts/flash-now?entityType=${entityType}`, { method: 'POST' });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.message || 'Flash failed');
      const v = j?.data?.vouchersCreated ?? 0;
      if (v > 0) {
        const list = j.data.vouchers.map((x) => `• ${x.voucherNo} — ${x.mainGlName} (${x.entriesCount} entries, PKR ${Number(x.totalAmount).toLocaleString()})`).join('\n');
        toast.success(`${v} voucher${v > 1 ? 's' : ''} created!\n\n${list}`, { duration: 6000 });
      } else {
        toast('There were no pending drafts', { icon: 'ℹ️' });
      }
      fetchDrafts();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPosting(false);
    }
  };

  const handleDelete = async (id) => {
    setDeleting((p) => ({ ...p, [id]: true }));
    try {
      const r = await fetch(`${API}/expense-drafts/${id}`, { method: 'DELETE' });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.message || 'Delete failed');
      toast.success('Draft deleted');
      setDrafts((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting((p) => ({ ...p, [id]: false }));
    }
  };

  // Next Cheque # of a bank — its cheque book, after the posted vouchers and
  // the bank drafts still waiting here.
  const loadNextCheque = async (bankId) => {
    if (!bankId) return '';
    setChequeLoading(true);
    try {
      const j = await fetch(`${API}/cheque-serials/next?bankAccountId=${bankId}`).then((r) => r.json());
      return j?.data?.nextSerial ? String(j.data.nextSerial) : '';
    } catch {
      return '';
    } finally {
      setChequeLoading(false);
    }
  };

  const openBank = async (list) => {
    if (!list.length) return;
    setBankFor(list);
    setBankForm(EMPTY_BANK);
    try {
      const j = await fetch(`${API}/bank-accounts?entityType=${entityType}`).then((r) => r.json());
      const active = (Array.isArray(j?.data) ? j.data : []).filter((b) => b.isActive !== false);
      setBanks(active);
      const def = active.find((b) => b.isDefault);
      if (!def) {
        if (!active.length) toast.error('No bank accounts in this book — add one in Parameters → Bank Accounts');
        return;
      }
      const next = await loadNextCheque(def.id);
      setBankForm((f) => (f.bankId ? f : { ...f, bankId: String(def.id), chequeNo: next, each: fillEach(list, next) }));
    } catch {
      toast.error('Could not load the bank accounts');
    }
  };
  const closeBank = () => { if (!bankBusy) setBankFor(null); };
  useModalKeys({ active: !!bankFor, onEsc: closeBank });

  // A new bank or mode starts the numbers again (Cheque: the bank's next one).
  const refill = async (bankId, mode) => {
    setBankForm((f) => ({ ...f, bankId, mode, chequeNo: '', each: {} }));
    if (mode !== 'cheque' || !bankId) return;
    const next = await loadNextCheque(bankId);
    setBankForm((f) => (f.bankId === bankId && f.mode === mode ? { ...f, chequeNo: next, each: fillEach(bankFor || [], next) } : f));
  };

  const many = (bankFor?.length || 0) > 1;
  const oneNumber = !many || bankForm.split === 'one';
  const noLabel = bankForm.mode === 'cheque' ? 'Cheque #' : 'Reference #';

  const saveBank = async (confirmDuplicate = false) => {
    const list = bankFor;
    if (!list?.length) return;
    if (!bankForm.bankId) { toast.error('Choose the bank'); return; }
    if (!bankForm.chequeDate) { toast.error(`Enter the ${bankForm.mode === 'cheque' ? 'Cheque Date' : 'Transfer Date'}`); return; }
    const lines = list.map((d) => ({ id: d.id, chequeNo: String(oneNumber ? bankForm.chequeNo : bankForm.each[d.id] || '').trim() }));
    const blank = lines.find((l) => !l.chequeNo);
    if (blank) {
      toast.error(oneNumber ? `Enter the ${noLabel}` : `Enter the ${noLabel} of ${whoOf(list.find((d) => d.id === blank.id))}`);
      return;
    }
    // A cheque each, but the same number typed twice — asked once.
    if (!confirmDuplicate && !oneNumber && bankForm.mode === 'cheque') {
      const seen = new Set();
      const twice = lines.find((l) => (seen.has(l.chequeNo) ? true : (seen.add(l.chequeNo), false)));
      if (twice && !(await confirmDialog({ title: 'Same Cheque # twice', message: `Cheque # ${twice.chequeNo} is on more than one payment here. Keep them on the same cheque?`, confirmLabel: 'Keep it' }))) return;
    }
    setBankBusy(true);
    try {
      const r = await fetch(`${API}/expense-drafts/bank?entityType=${entityType}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: bankForm.mode, bankId: Number(bankForm.bankId), lines,
          chequeDate: bankForm.chequeDate, chequeType: bankForm.mode === 'cheque' ? bankForm.chequeType : null,
          confirmDuplicate,
        }),
      });
      const j = await r.json().catch(() => null);
      if (r.status === 409 && j?.code === 'CHEQUE_USED') {
        setBankBusy(false);
        const ok = await confirmDialog({ title: 'Cheque # already used', message: `${j.message}. Use ${lines.length > 1 ? 'these cheques' : 'this cheque'} anyway?`, confirmLabel: 'Use it' });
        if (ok) await saveBank(true);
        return;
      }
      if (!r.ok) throw new Error(j?.message || 'Could not put the drafts on the bank');
      toast.success(`${lines.length > 1 ? `${lines.length} drafts are` : 'Draft is'} now ${MODE_LABEL[bankForm.mode]} — Bank voucher${lines.length > 1 ? 's' : ''} on Post Now`);
      setBankFor(null);
      setSelected(new Set());
      fetchDrafts();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBankBusy(false);
    }
  };

  // One draft's button or the ticked ones — bank drafts only.
  const handleBackToCash = async (list) => {
    const onBank = list.filter((d) => modeOf(d) !== 'cash');
    if (!onBank.length) { toast.error('None of the ticked drafts is on a bank'); return; }
    const total = onBank.reduce((sum, d) => sum + Number(d.amount), 0);
    const ok = await confirmDialog({
      title: 'Back to Cash?',
      message: onBank.length === 1
        ? `${whoOf(onBank[0])} — PKR ${fmtAmt(onBank[0].amount)}: this draft is paid in Cash again (${paidByText(onBank[0])} is taken off). It posts as a Cash voucher on Post Now.`
        : `${onBank.length} drafts — PKR ${fmtAmt(total)}: they are paid in Cash again (the bank and cheque numbers are taken off). They post as Cash vouchers on Post Now.`,
      confirmLabel: 'Yes, back to Cash',
    });
    if (!ok) return;
    const single = onBank.length === 1 ? onBank[0].id : null;
    if (single) setCashing((p) => ({ ...p, [single]: true })); else setCashBusy(true);
    try {
      const r = await fetch(`${API}/expense-drafts/cash?entityType=${entityType}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: onBank.map((d) => d.id) }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.message || 'Could not change the drafts');
      toast.success(onBank.length === 1 ? 'Draft is Cash again' : `${onBank.length} drafts are Cash again`);
      setSelected(new Set());
      fetchDrafts();
    } catch (err) {
      toast.error(err.message);
    } finally {
      if (single) setCashing((p) => ({ ...p, [single]: false })); else setCashBusy(false);
    }
  };

  const toggleOne = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleGroup = (items) => setSelected((prev) => {
    const ids = items.filter(canBank).map((d) => d.id);
    const allOn = ids.length > 0 && ids.every((id) => prev.has(id));
    const next = new Set(prev);
    ids.forEach((id) => (allOn ? next.delete(id) : next.add(id)));
    return next;
  });
  const picked = drafts.filter((d) => selected.has(d.id));
  const pickedTotal = picked.reduce((sum, d) => sum + Number(d.amount), 0);
  const pickedOnBank = picked.filter((d) => modeOf(d) !== 'cash').length;

  // Moves one pending draft to the other book's Pending Draft (same date,
  // same Payee / amount — heads re-pointed to that book's same-named heads
  // by the backend, which refuses with a reason if it can't).
  const handleMove = async (d) => {
    const ok = await confirmDialog({
      title: isPanel ? 'Send back to Cash?' : 'Panel payment?',
      message: isPanel
        ? `${d.payeeName || d.subAccountName || d.accountName || 'Draft'} — PKR ${fmtAmt(d.amount)}: this draft goes back to the Cash (Non-Corporate) Pending Drafts and becomes a Cash GL voucher when "Post Now" is pressed there.`
        : `${d.payeeName || d.subAccountName || d.accountName || 'Draft'} — PKR ${fmtAmt(d.amount)}: is this a Panel expense? The draft goes to the Panel (Corporate) Pending Drafts — it will not post to Cash GL; "Post Now" on the Corporate page makes a Corporate Voucher Expense.`,
      confirmLabel: isPanel ? 'Yes, send to Cash' : 'Yes, send to Panel',
    });
    if (!ok) return;
    setMoving((p) => ({ ...p, [d.id]: true }));
    try {
      const r = await fetch(`${API}/expense-drafts/${d.id}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType: moveTo }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.message || 'Move failed');
      toast.success(isPanel ? 'Draft moved to Cash' : 'Draft moved to Panel (Corporate)');
      setDrafts((prev) => prev.filter((x) => x.id !== d.id));
    } catch (err) {
      toast.error(err.message);
    } finally {
      setMoving((p) => ({ ...p, [d.id]: false }));
    }
  };

  // Group by (businessDate + Main GL + Cash / bank) — matches
  // flashDraftsToVouchers exactly, so "N vouchers will create" here is never
  // wrong: a backdated draft (Date field earlier than today) becomes its own
  // group/voucher, dated correctly, and a bank draft its bank's own voucher.
  const groups = drafts.reduce((acc, d) => {
    const m = modeOf(d);
    const key = `${d.businessDate}|${d.mainGlName || `GL-${d.mainGlId}`}|${m}|${m === 'cash' ? '' : d.bankId || ''}`;
    if (!acc[key]) acc[key] = { key, businessDate: d.businessDate, mainGlName: d.mainGlName || `GL-${d.mainGlId}`, mode: m, bank: d.bank || null, items: [], total: 0 };
    acc[key].items.push(d);
    acc[key].total += Number(d.amount);
    return acc;
  }, {});

  const todayBiz = businessToday();

  const grandTotal = drafts.reduce((s, d) => s + Number(d.amount), 0);

  return (
    <div className="drafts">
      {/* ── Breadcrumb ── */}
      <div className="drafts__breadcrumb">
        <button className="drafts__back" onClick={() => goBack(`/accounts/${entityType}/transactions`)}>
          <ArrowLeft size={14} /> Back
        </button>
        <ChevronRight size={13} className="drafts__bc-sep" />
        <span>Transactions</span>
        <ChevronRight size={13} className="drafts__bc-sep" />
        <span className="drafts__bc-active">Pending Drafts</span>
      </div>

      {/* ── Pending Income Vouchers (Day Close; posted by hand) ── */}
      <PendingIncomeDrafts entityType={entityType} />

      {/* ── Header ── */}
      <div className="drafts__header">
        <div className="drafts__header-left">
          <h2 className="drafts__title">
            <FileText size={18} />
            Pending Expense Drafts
          </h2>
          <p className="drafts__sub">
            {isPanel
              ? 'Panel payments (backdated too) — not posted automatically; "Post Now" makes Corporate vouchers on their own dates (grouped by Date + Main GL, bank drafts by their bank)'
              : 'All pending drafts (backdated too) — not posted automatically; "Post Now" makes the vouchers on their own dates (grouped by Date + Main GL, bank drafts by their bank). Paid from a bank? Press "Bank" on the draft first.'}
          </p>
        </div>
        <div className="drafts__header-right">
          {drafts.length > 0 && (
            <button
              className="drafts__flash-btn"
              onClick={handleFlashNow}
              disabled={posting}
              title="Post every pending draft as vouchers now"
            >
              <Zap size={14} />
              {posting ? 'Posting…' : 'Post Now'}
            </button>
          )}
          <button className="drafts__refresh" onClick={fetchDrafts} title="Refresh">
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {/* ── Summary bar ── */}
      {!loading && drafts.length > 0 && (
        <div className="drafts__summary">
          <div className="drafts__summary-item">
            <span className="drafts__summary-label">Total Entries</span>
            <span className="drafts__summary-val">{drafts.length}</span>
          </div>
          <div className="drafts__summary-item">
            <span className="drafts__summary-label">Main GL Groups</span>
            <span className="drafts__summary-val">{Object.keys(groups).length}</span>
          </div>
          <div className="drafts__summary-item">
            <span className="drafts__summary-label">Vouchers will create</span>
            <span className="drafts__summary-val">{Object.keys(groups).length}</span>
          </div>
          <div className="drafts__summary-item drafts__summary-item--total">
            <span className="drafts__summary-label">Grand Total</span>
            <span className="drafts__summary-val">PKR {fmtAmt(grandTotal)}</span>
          </div>
        </div>
      )}

      {/* ── Ticked drafts ── */}
      {picked.length > 0 && (
        <div className="drafts__select-bar" role="region" aria-label="Ticked drafts">
          <span><strong>{picked.length}</strong> selected — PKR {fmtAmt(pickedTotal)}</span>
          <button type="button" className="drafts__bank" onClick={() => openBank(picked)}>
            <Landmark size={12} /> Bank
          </button>
          <button type="button" className="drafts__bank drafts__bank--cash" onClick={() => handleBackToCash(picked)} disabled={!pickedOnBank || cashBusy}>
            {cashBusy ? '…' : <><Banknote size={12} /> Back to Cash</>}
          </button>
          <button type="button" className="drafts__select-clear" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {/* ── Content ── */}
      {loading ? (
        <div className="drafts__loading">Loading drafts…</div>
      ) : drafts.length === 0 ? (
        <div className="drafts__empty">
          <FileText size={36} />
          <p>No pending drafts</p>
          <span>Use "Save as Draft" in the Voucher Expense form</span>
        </div>
      ) : (
        <div className="drafts__groups">
          {Object.values(groups).map((group) => (
            <div key={group.key} className="drafts__group">
              {/* Group header */}
              <div className="drafts__group-head">
                <div className="drafts__group-title">
                  <span className="drafts__group-badge">GL</span>
                  {group.mainGlName}
                  {group.mode !== 'cash' && (
                    <span className="drafts__group-bank" title="Posts as a Bank voucher of this bank">
                      <Landmark size={12} /> {MODE_LABEL[group.mode]} — {bankText(group.bank)}
                    </span>
                  )}
                  {group.businessDate !== todayBiz && (
                    <span className="drafts__group-backdated" title="Not today's date — a backdated entry posts on its own date">
                      📅 {fmtDate(group.businessDate)}
                    </span>
                  )}
                </div>
                <div className="drafts__group-meta">
                  <span>{group.items.length} entr{group.items.length > 1 ? 'ies' : 'y'}</span>
                  <span className="drafts__group-total">PKR {fmtAmt(group.total)}</span>
                  <span className="drafts__group-voucher-hint">→ 1 Voucher</span>
                </div>
              </div>

              {/* Entries table */}
              <div className="drafts__table-wrap">
                <table className="drafts__table">
                  <thead>
                    <tr>
                      <th className="drafts__th-tick">
                        <input
                          type="checkbox"
                          aria-label="Tick every draft of this group"
                          checked={group.items.some(canBank) && group.items.filter(canBank).every((d) => selected.has(d.id))}
                          disabled={!group.items.some(canBank)}
                          onChange={() => toggleGroup(group.items)}
                        />
                      </th>
                      <th>Time</th>
                      <th>Sub GL</th>
                      <th>Account</th>
                      <th>Sub Account</th>
                      <th>Payee</th>
                      <th>Particulars</th>
                      <th>Paid By</th>
                      <th className="drafts__th-r">Amount</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.items.map((d) => (
                      <tr key={d.id} className={selected.has(d.id) ? 'is-ticked' : undefined}>
                        <td className="drafts__td-tick">
                          <input
                            type="checkbox"
                            aria-label={`Tick ${whoOf(d)}`}
                            checked={selected.has(d.id)}
                            disabled={!canBank(d)}
                            onChange={() => toggleOne(d.id)}
                          />
                        </td>
                        <td className="drafts__td-time">{fmtTime(d.createdAt)}</td>
                        <td>{d.subGlName || '—'}</td>
                        <td>{d.accountName || '—'}</td>
                        <td>{d.subAccountName || '—'}</td>
                        <td>{d.payeeName || '—'}</td>
                        <td className="drafts__td-particulars">{d.particulars || '—'}</td>
                        <td className={`drafts__td-paid${modeOf(d) !== 'cash' ? ' is-bank' : ''}`}>{paidByText(d)}</td>
                        <td className="drafts__td-amt">PKR {fmtAmt(d.amount)}</td>
                        <td>
                          <div className="drafts__actions">
                            {canBank(d) && (modeOf(d) === 'cash' ? (
                              <button
                                className="drafts__bank"
                                onClick={() => openBank([d])}
                                title="Paid from a bank (Cheque / Online) — posts as a Bank voucher"
                              >
                                <Landmark size={12} /> Bank
                              </button>
                            ) : (
                              <button
                                className="drafts__bank drafts__bank--cash"
                                onClick={() => handleBackToCash([d])}
                                disabled={cashing[d.id]}
                                title="Paid in cash after all — take the bank off"
                              >
                                {cashing[d.id] ? '…' : <><Banknote size={12} /> Back to Cash</>}
                              </button>
                            ))}
                            {!d.clinicRefundKind && (
                              <button
                                className="drafts__move"
                                onClick={() => handleMove(d)}
                                disabled={moving[d.id]}
                                title={isPanel ? 'In Panel by mistake? Send it back to the Cash Pending Drafts' : 'It is a Panel expense — send it to the Panel (Corporate) Pending Drafts'}
                              >
                                {moving[d.id] ? '…' : <><ArrowRightLeft size={12} /> {moveLabel}</>}
                              </button>
                            )}
                            <button
                              className="drafts__del"
                              onClick={() => handleDelete(d.id)}
                              disabled={deleting[d.id]}
                              title="Delete draft"
                            >
                              {deleting[d.id] ? '…' : <Trash2 size={13} />}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={8} className="drafts__tfoot-label">Group Total</td>
                      <td className="drafts__tfoot-amt">PKR {fmtAmt(group.total)}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {bankFor && (
        <div className="drafts-bank__overlay" onClick={closeBank}>
          <div className={`drafts-bank__modal${many && !oneNumber ? ' drafts-bank__modal--wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="drafts-bank-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="drafts-bank-title"><Landmark size={16} /> Paid from a bank{many ? ` — ${bankFor.length} payments` : ''}</h3>
            <p className="drafts-bank__who">
              {many
                ? <>{bankFor.length} payments — <strong>PKR {fmtAmt(bankFor.reduce((sum, d) => sum + Number(d.amount), 0))}</strong></>
                : <>{whoOf(bankFor[0])} — <strong>PKR {fmtAmt(bankFor[0].amount)}</strong></>}
            </p>
            <div className="drafts-bank__field">
              <span>Mode</span>
              <div className="drafts-bank__modes" role="radiogroup" aria-label="Mode">
                {['cheque', 'online'].map((m) => (
                  <label key={m} className={bankForm.mode === m ? 'is-on' : ''}>
                    <input type="radio" name="drafts-bank-mode" checked={bankForm.mode === m} onChange={() => refill(bankForm.bankId, m)} />
                    {MODE_LABEL[m]}
                  </label>
                ))}
              </div>
            </div>
            <label className="drafts-bank__field">
              <span>Bank</span>
              <select value={bankForm.bankId} onChange={(e) => refill(e.target.value, bankForm.mode)}>
                <option value="">— Choose the bank —</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>{bankText(b)}{b.isDefault ? ' — Default' : ''}</option>
                ))}
              </select>
            </label>
            <div className="drafts-bank__row">
              <label className="drafts-bank__field">
                <span>{bankForm.mode === 'cheque' ? 'Cheque Date' : 'Transfer Date'}</span>
                <input type="date" value={bankForm.chequeDate} onChange={(e) => setBankForm((f) => ({ ...f, chequeDate: e.target.value }))} />
              </label>
              {bankForm.mode === 'cheque' && (
                <label className="drafts-bank__field">
                  <span>Cheque Type</span>
                  <select value={bankForm.chequeType} onChange={(e) => setBankForm((f) => ({ ...f, chequeType: e.target.value }))}>
                    <option value="bearer">Bearer</option>
                    <option value="order">Order</option>
                  </select>
                </label>
              )}
            </div>
            {many && (
              <div className="drafts-bank__field">
                <span>{bankForm.mode === 'cheque' ? 'Cheques' : 'References'}</span>
                <div className="drafts-bank__modes" role="radiogroup" aria-label="One or each">
                  {[['one', bankForm.mode === 'cheque' ? 'One cheque for all' : 'One reference for all'], ['each', bankForm.mode === 'cheque' ? 'A cheque for each' : 'A reference for each']].map(([k, label]) => (
                    <label key={k} className={bankForm.split === k ? 'is-on' : ''}>
                      <input type="radio" name="drafts-bank-split" checked={bankForm.split === k} onChange={() => setBankForm((f) => ({
                        ...f,
                        split: k,
                        // A cheque each starts from the number in the box, in order.
                        each: k === 'each' && (f.each[bankFor[0].id] || '') !== f.chequeNo ? fillEach(bankFor, f.chequeNo) : f.each,
                      }))} />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            )}
            {oneNumber ? (
              <label className="drafts-bank__field">
                <span>{noLabel}{many ? ' (on every payment)' : ''}</span>
                <input
                  value={bankForm.chequeNo}
                  onChange={(e) => setBankForm((f) => ({ ...f, chequeNo: e.target.value }))}
                  placeholder={chequeLoading ? 'Loading…' : bankForm.mode === 'cheque' ? 'Cheque number' : 'Transfer reference'}
                />
              </label>
            ) : (
              <div className="drafts-bank__field">
                <span>{noLabel} of each payment</span>
                <div className="drafts-bank__list">
                  {bankFor.map((d, i) => (
                    <div key={d.id} className="drafts-bank__line">
                      <span className="drafts-bank__line-who" title={d.particulars || ''}>{whoOf(d)}</span>
                      <span className="drafts-bank__line-amt">PKR {fmtAmt(d.amount)}</span>
                      <input
                        aria-label={`${noLabel} of ${whoOf(d)}`}
                        value={bankForm.each[d.id] || ''}
                        onChange={(e) => setBankForm((f) => ({ ...f, each: { ...f.each, [d.id]: e.target.value } }))}
                        placeholder={chequeLoading ? 'Loading…' : noLabel}
                      />
                      {i === 0 && bankFor.length > 1 && (
                        <button type="button" className="drafts-bank__fill" onClick={() => setBankForm((f) => ({ ...f, each: fillEach(bankFor, f.each[d.id]) }))} disabled={!plusCheque(bankForm.each[d.id], 0)} title="Number the others in order from this one">
                          Fill in order
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {bankForm.mode === 'cheque' && bankForm.bankId && !chequeLoading && !bankForm.chequeNo && (
              <small className="drafts-bank__warn">This bank has no cheque book in Parameters → Cheque Serial — type the Cheque #.</small>
            )}
            <p className="drafts-bank__note">It posts as a Bank voucher on &quot;Post Now&quot;. The Cashier Handover does not count it as cash paid.</p>
            <div className="drafts-bank__actions">
              <button type="button" className="drafts-bank__cancel" onClick={closeBank} disabled={bankBusy}>Cancel</button>
              <button type="button" className="drafts-bank__save" onClick={() => saveBank(false)} disabled={bankBusy || chequeLoading}>{bankBusy ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
