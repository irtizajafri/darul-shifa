import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../components/clinic/ClinicMenuBar';
import PageHeader from '../../components/shared/PageHeader';
import Button from '../../components/ui/Button';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { useAuthStore } from '../../store/useAuthStore';
import { useClinicStore } from '../../store/useClinicStore';
import { useUserManagementStore } from '../../store/useUserManagementStore';
import './Handover.scss';
import { openPrintWindow } from '../../utils/printRelay';
import { fmt2, CONDITIONS, DENOMINATIONS, CASH_SOURCES, NON_CASH, openHandoverPrint, handoverSlipsHtml, printCashHandoverSlip, handoverSlipArgs } from './handoverSlip';
import { useShallow } from 'zustand/react/shallow';

// Cashier Handover — Asset section (Reception items reference + petty cash)
// and Cash section (Total Cash from today's own cash slips, minus today's
// own cash Voucher Expense / refund drafts, pending or already posted by Day
// Close = Net Cash) submitted together to
// whichever employee is receiving the shift. The Reception Assets list
// itself is managed on its own separate page (Clinic → Transactions →
// Reception Assets) — this page only ever reads/snapshots it.
export default function Handover() {
  const { user } = useAuthStore();
  const { fetchHandoverSummary, fetchHandoverStatusToday, createHandover, fetchHandovers } = useClinicStore(useShallow((s) => ({ fetchHandoverSummary: s.fetchHandoverSummary, fetchHandoverStatusToday: s.fetchHandoverStatusToday, createHandover: s.createHandover, fetchHandovers: s.fetchHandovers })));
  const { users, fetchUsers } = useUserManagementStore();

  const [activeTab, setActiveTab] = useState('new');
  const [summary, setSummary] = useState(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [statusToday, setStatusToday] = useState(null);
  const [assetToUserId, setAssetToUserId] = useState('');
  const [cashToUserId, setCashToUserId] = useState('');
  // Per-item condition AT HANDOVER TIME (id -> condition) — defaults to
  // whatever the master Reception Assets list currently says, but the
  // cashier can override it right here (e.g. master list says "working"
  // but this particular computer stopped working since). Only affects
  // THIS handover's own snapshot (assetsJson) — never writes back to the
  // master list itself.
  const [assetConditions, setAssetConditions] = useState({});
  const [pettyCash, setPettyCash] = useState('');
  // Temporary Slips under Petty Cash (owner, 2026-12-10) — optional amount.
  const [tempSlips, setTempSlips] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Physical note count (denomination -> qty), entered by the cashier at
  // handover time — printed on the slip, saved into the record, never
  // derived/auto-filled from netCash.
  const [denomQty, setDenomQty] = useState(() => Object.fromEntries(DENOMINATIONS.map((d) => [d, ''])));
  // Manual amount for anything not already tracked as a Voucher Expense
  // draft (the paper sheet's separate "Other Exp" line).
  // Other expenses one by one — a name and an amount each, as many as needed
  // (owner, 2026-12-04); their total is the Other Expense.
  const blankExpense = () => ({ name: '', amount: '' });
  const [otherExpenses, setOtherExpenses] = useState(() => [blankExpense()]);
  const setExpense = (i, k, v) => setOtherExpenses((list) => list.map((e, j) => (j === i ? { ...e, [k]: v } : e)));
  const addExpense = () => setOtherExpenses((list) => [...list, blankExpense()]);
  const removeExpense = (i) => setOtherExpenses((list) => (list.length > 1 ? list.filter((_, j) => j !== i) : [blankExpense()]));
  const filledExpenses = otherExpenses.filter((e) => String(e.name).trim() || Number(e.amount) > 0);
  const otherExpense = filledExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  // Slip serial range — pre-filled from the auto-detected first/last cash
  // slip, but editable: the auto-detection can be wrong (e.g. a slip typed
  // in manually with an out-of-sequence serial), so the cashier can correct
  // it here before it goes on the printed/saved record.
  const [firstSlipSerial, setFirstSlipSerial] = useState('');
  const [lastSlipSerial, setLastSlipSerial] = useState('');

  const [history, setHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadSummary = async () => {
    if (!user?.id) return;
    setLoadingSummary(true);
    try {
      const [data, status] = await Promise.all([
        fetchHandoverSummary(user.id),
        fetchHandoverStatusToday(user.id),
      ]);
      setSummary(data);
      setStatusToday(status);
      setAssetConditions(Object.fromEntries((data?.assets || []).map((a) => [a.id, a.condition])));
      setFirstSlipSerial(data?.firstSlipSerial || '');
      setLastSlipSerial(data?.lastSlipSerial || '');
    } catch (e) {
      toast.error(e.message || 'Could not load the handover summary');
    } finally {
      setLoadingSummary(false);
    }
  };

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const rows = await fetchHandovers({ userId: user?.id });
      setHistory(rows || []);
    } catch {
      toast.error('Could not load the history');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadSummary();
    fetchUsers();
    // eslint-disable-next-line
  }, [user?.id]);

  useEffect(() => {
    if (activeTab === 'history') loadHistory();
    // eslint-disable-next-line
  }, [activeTab]);

  const otherUsers = (users || []).filter((u) => u.id !== user?.id);

  const denominations = DENOMINATIONS.map((d) => ({ denomination: d, qty: Number(denomQty[d]) || 0, amount: (Number(denomQty[d]) || 0) * d }));
  const denomTotal = denominations.reduce((s, d) => s + d.amount, 0);
  const finalNetCash = (summary?.netCash ?? 0) - otherExpense;
  // Note count is required, and a short / extra of a rupee or more against
  // Net Cash needs a reason in Notes (owner, 2026-12-09) — the server checks
  // the same. Petty Cash is handed over as an asset, not counted here (owner,
  // 2026-12-10: the shift Opening Balance was removed in its favour).
  const denomCounted = denominations.some((d) => d.qty > 0);
  const denomDiff = Math.round((denomTotal - finalNetCash) * 100) / 100;
  const denomMismatch = Math.abs(denomDiff) >= 1;

  const handleSubmit = async (andPrint = false) => {
    if (!assetToUserId) return toast.error('Select the employee you are handing the assets over to');
    if (!cashToUserId) return toast.error('Select the employee you are handing the cash over to');
    for (const e of filledExpenses) {
      if (!String(e.name).trim()) return toast.error('Other Expense: enter a name with each amount');
      if (!(Number(e.amount) > 0)) return toast.error(`Other Expense "${String(e.name).trim()}": enter the amount`);
    }
    if (pettyCash === '' || !(Number(pettyCash) >= 0)) return toast.error('Enter Petty Cash (0 or more)');
    if (tempSlips !== '' && !(Number(tempSlips) >= 0)) return toast.error('Enter a valid Temporary Slips amount (0 or more)');
    if (finalNetCash > 0 && !denomCounted) return toast.error('Fill in the Cash Denomination Count — the handover cannot be saved without it');
    if (denomMismatch && !notes.trim()) {
      return toast.error(`Counted Rs ${fmt2(denomTotal)} vs Net Cash Rs ${fmt2(finalNetCash)} — Rs ${fmt2(Math.abs(denomDiff))} ${denomDiff < 0 ? 'short' : 'over'}; write the reason in Notes`, { duration: 7000 });
    }
    const otherList = filledExpenses.map((e) => ({ name: String(e.name).trim(), amount: Number(e.amount) }));
    const assetToUser = otherUsers.find((u) => u.id === assetToUserId);
    const cashToUser = otherUsers.find((u) => u.id === cashToUserId);
    // Print window opened on the click, before the submit (popup blockers).
    // Both slips print from this ONE window, each on its own page — a second
    // window opened from the same click would be blocked.
    const printWin = andPrint ? openPrintWindow() : null;
    setSubmitting(true);
    try {
      const saved = await createHandover({
        fromUserId: user.id,
        fromUserName: user.name || user.username || user.email || 'User',
        assetToUserId, assetToUserName: assetToUser?.name || '',
        cashToUserId, cashToUserName: cashToUser?.name || '',
        pettyCash: Number(pettyCash),
        temporarySlips: tempSlips === '' ? null : Number(tempSlips),
        assets: (summary?.assets || []).map((a) => ({ ...a, condition: assetConditions[a.id] ?? a.condition })),
        totalCash: summary?.totalCash ?? 0,
        cashBreakdown: summary?.cashBreakdown || null,
        draftPaymentsTotal: summary?.draftPaymentsTotal ?? 0,
        drafts: summary?.drafts || [],
        cancelledTotal: summary?.cancelled?.amount ?? 0,
        otherExpense: otherList.length ? otherExpense : null,
        otherExpenses: otherList,
        denominations,
        slipCount: summary?.slipCount ?? 0,
        firstSlipSerial: firstSlipSerial || null,
        firstSlipTime: summary?.firstSlipTime ?? null,
        lastSlipSerial: lastSlipSerial || null,
        lastSlipTime: summary?.lastSlipTime ?? null,
        netCash: finalNetCash,
        notes: notes.trim() || null,
      });
      toast.success('Handover submitted');
      if (andPrint) {
        const printedByName = user.name || user.username || user.email || 'User';
        const cashHtml = handoverSlipsHtml({
          parts: saved?.cashBreakdownJson?.parts || null,
          fromUserName: printedByName,
          cashToUserName: cashToUser?.name || '',
          assetToUserName: assetToUser?.name || '',
          pettyCash: Number(pettyCash),
          temporarySlips: tempSlips === '' ? null : Number(tempSlips),
          assets: (summary?.assets || []).map((a) => ({ ...a, condition: assetConditions[a.id] ?? a.condition })),
          businessDate: summary?.businessDate,
          slipCount: summary?.slipCount ?? 0,
          firstSlipSerial,
          firstSlipTime: summary?.firstSlipTime,
          lastSlipSerial,
          lastSlipTime: summary?.lastSlipTime,
          totalCash: summary?.totalCash ?? 0,
          cashBreakdown: summary?.cashBreakdown || null,
          draftPaymentsTotal: summary?.draftPaymentsTotal ?? 0,
          drafts: summary?.drafts || [],
          cancelled: summary?.cancelled || null,
          otherExpense,
          otherExpenses: otherList,
          netCash: finalNetCash,
          denominations,
          notes: notes.trim() || null,
          nonCash: summary?.nonCash || null,
          printBy: printedByName,
        });
        openHandoverPrint('Cash Handover Slip', cashHtml, printWin);
      }
      setAssetToUserId(''); setCashToUserId(''); setPettyCash(''); setTempSlips(''); setNotes(''); setOtherExpenses([blankExpense()]);
      setDenomQty(Object.fromEntries(DENOMINATIONS.map((d) => [d, ''])));
      loadSummary();
      if (activeTab === 'history') loadHistory();
    } catch (e) {
      if (!printWin?.filled) printWin?.close();
      // 409: cash came in after this screen loaded (the server works the
      // totals out again on Save) — show the new figures; the cashier counts
      // again and saves once more. Typed fields stay as they are.
      if (e.status === 409) {
        toast.error(e.message, { duration: 10000 });
        loadSummary();
      } else {
        toast.error(e.message || 'Could not submit the handover');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="ho-page">
      <ClinicMenuBar />
      <div className="ho-body">
        <PageHeader
          breadcrumbs={[
            { label: 'Clinic', link: '/clinic-module' },
            { label: 'Transactions' },
            { label: 'Handover' },
          ]}
          title="Cashier Handover"
        />

        <div className="ho-tabs">
          <button className={activeTab === 'new' ? 'active' : ''} onClick={() => setActiveTab('new')}>New Handover</button>
          <button className={activeTab === 'history' ? 'active' : ''} onClick={() => setActiveTab('history')}>History</button>
        </div>

        {activeTab === 'new' && (
          loadingSummary ? <p className="ho-empty">Loading...</p> : (
            <>
              {statusToday && (
                <div className={`ho-status-banner ${statusToday.done ? 'done' : 'pending'}`}>
                  {statusToday.done
                    ? `Today's (${statusToday.businessDate}) handover is already submitted — you do not need to submit again, but you can.`
                    : `Today's (${statusToday.businessDate}) handover is not submitted yet.`}
                </div>
              )}

              <div className="ho-grid">
                <div className="ho-card">
                  <h3>Asset Handover — Reception Items</h3>
                  <table className="ho-table">
                    <thead>
                      <tr><th>Item</th><th>Qty</th><th>Condition (as of now)</th></tr>
                    </thead>
                    <tbody>
                      {(summary?.assets || []).length === 0 ? (
                        <tr><td colSpan={3} className="ho-empty-row">No Reception items found — add them in "Reception Assets" first.</td></tr>
                      ) : summary.assets.map((a) => (
                        <tr key={a.id}>
                          <td>{a.name}</td>
                          <td>{a.quantity}</td>
                          <td>
                            <select
                              className="ho-condition-select"
                              value={assetConditions[a.id] ?? a.condition}
                              onChange={(e) => setAssetConditions((prev) => ({ ...prev, [a.id]: e.target.value }))}
                            >
                              {CONDITIONS.map((c) => <option key={c} value={c} style={{ textTransform: 'capitalize' }}>{c}</option>)}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="ho-hint">The master list condition stays the same until you update it on the "Reception Assets" page — this is saved only in this handover's record.</p>
                  <div className="ho-field">
                    <label>Petty Cash (Rs) *</label>
                    <input
                      type="number" min="0" step="0.01" required
                      value={pettyCash}
                      onChange={(e) => setPettyCash(e.target.value)}
                      placeholder="0.00"
                    />
                    <p className="ho-hint">Amount handed to the next cashier (cash + slips) — required; enter 0 if none. Not part of the note count.</p>
                  </div>
                  <div className="ho-field">
                    <label>Temporary Slips (Rs)</label>
                    <input
                      type="number" min="0" step="0.01"
                      value={tempSlips}
                      onChange={(e) => setTempSlips(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>
                  <div className="ho-field">
                    <label>Asset Handover To</label>
                    <SearchableSelect
                      options={otherUsers}
                      value={assetToUserId}
                      onChange={(v) => setAssetToUserId(v)}
                      placeholder="— Select Employee —"
                      getLabel={(u) => `${u.name}${u.role ? ` (${u.role})` : ''}`}
                      getKey={(u) => u.id}
                    />
                  </div>
                </div>

                <div className="ho-card">
                  <h3>Cash Handover</h3>
                  {/* Every cash this cashier took since their last handover —
                      five parts (owner, 2026-12-03), then their total. */}
                  {CASH_SOURCES.map(([k, label]) => (
                    <div key={k} className="ho-summary-row ho-summary-row--part">
                      <span>{label} ({summary?.cashBreakdown?.[k]?.count || 0})</span>
                      <span>Rs {fmt2(summary?.cashBreakdown?.[k]?.amount || 0)}</span>
                    </div>
                  ))}
                  <div className="ho-summary-row ho-summary-row--total">
                    <span>Total Cash ({summary?.slipCount || 0} slip{summary?.slipCount === 1 ? '' : 's'})</span>
                    <span>Rs {fmt2(summary?.totalCash)}</span>
                  </div>
                  {(summary?.unattributedCash?.amount || 0) > 0 && (
                    <p className="ho-hint ho-hint--warn">
                      Cash without a name (old entries): Rs {fmt2(summary.unattributedCash.amount)} ({summary.unattributedCash.count}) — who took it was not recorded, so it is not in any cashier's total.
                    </p>
                  )}
                  {/* Shift C past 08:00 — one handover, two printed pages (owner, 2026-12-10). */}
                  {summary?.parts && (
                    <div className="ho-noncash ho-parts">
                      <div className="ho-noncash__title">{summary.parts[0].shiftName || 'Shift C'} — prints on 2 pages</div>
                      {summary.parts.map((p) => (
                        <div key={p.part} className="ho-summary-row ho-summary-row--part">
                          <span>
                            Part {p.part} — {p.part === 1 ? `Night (${p.businessDate}, up to 7:59:59 AM)` : `Morning (${p.businessDate}, from 8:00 AM)`}
                            {' '}· Cash {fmt2(p.totalCash)} ({p.slipCount}){p.draftPaymentsTotal ? ` − Exp ${fmt2(p.draftPaymentsTotal)}` : ''}{p.cancelled?.amount ? ` − Cancel ${fmt2(p.cancelled.amount)}` : ''}
                          </span>
                          <span>Rs {fmt2(p.netCash)}</span>
                        </div>
                      ))}
                      <p className="ho-hint">Other Expense goes in Part 2. The note count is for the whole drawer — the Net Cash of both parts.</p>
                    </div>
                  )}
                  {/* CC / JazzCash / Online — shown, never added to cash (owner, 2026-12-09). */}
                  <div className="ho-noncash">
                    <div className="ho-noncash__title">Non-cash (not in the drawer)</div>
                    {NON_CASH.map(([k, label]) => (
                      <div key={k} className="ho-summary-row ho-summary-row--part">
                        <span>{label} ({summary?.nonCash?.[k]?.count || 0})</span>
                        <span>Rs {fmt2(summary?.nonCash?.[k]?.amount || 0)}</span>
                      </div>
                    ))}
                  </div>
                  {(summary?.slipCount || 0) > 0 && (
                    <div className="ho-field ho-field--split">
                      <div>
                        <label>From Slip #</label>
                        <input type="text" value={firstSlipSerial} onChange={(e) => setFirstSlipSerial(e.target.value)} />
                      </div>
                      <div>
                        <label>To Slip #</label>
                        <input type="text" value={lastSlipSerial} onChange={(e) => setLastSlipSerial(e.target.value)} />
                      </div>
                    </div>
                  )}
                  <div className="ho-summary-row">
                    <span>Draft Payments (General Payment / Refund)</span>
                    <span>− Rs {fmt2(summary?.draftPaymentsTotal)}</span>
                  </div>
                  {(summary?.drafts || []).length > 0 && (
                    <ul className="ho-draft-list">
                      {summary.drafts.map((d) => (
                        <li key={d.id}>
                          {d.clinicRefundKind
                            ? `${d.clinicRefundKind === 'admission' ? 'Admission' : 'Slip'} # ${d.clinicRefundRef || ''} refund${d.payeeName ? ` — ${d.payeeName}` : ''}`
                            : (d.payeeName || d.mainGlName || 'Payment')} — Rs {fmt2(d.amount)}
                        </li>
                      ))}
                    </ul>
                  )}
                  {/* Slips this cashier cancelled — the money paid back from
                      the drawer, at the cancel time (owner, 2026-12-16). */}
                  {(summary?.cancelled?.count || 0) > 0 && (
                    <>
                      <div className="ho-summary-row">
                        <span>Cancelled Slips — money returned ({summary.cancelled.count})</span>
                        <span>− Rs {fmt2(summary.cancelled.amount)}</span>
                      </div>
                      <ul className="ho-draft-list">
                        {summary.cancelled.rows.map((r) => (
                          <li key={`${r.source}-${r.serialNo}-${r.at}`}>
                            {r.source === 'antenatal' ? 'Antenatal' : 'Slip'} # {r.serialNo} cancel{r.patientName ? ` — ${r.patientName}` : ''} — Rs {fmt2(r.amount)}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <div className="ho-field">
                    <label>Other Expense — anything else not in a draft (each expense on its own line)</label>
                    <table className="ho-oexp">
                      <thead>
                        <tr><th>Name / what for</th><th className="ho-oexp__amt">Amount (Rs)</th><th aria-label="Remove" /></tr>
                      </thead>
                      <tbody>
                        {otherExpenses.map((e, i) => (
                          <tr key={i}>
                            <td>
                              <input
                                value={e.name}
                                onChange={(ev) => setExpense(i, 'name', ev.target.value)}
                                placeholder="e.g. Chai, Photocopy"
                                maxLength={120}
                              />
                            </td>
                            <td className="ho-oexp__amt">
                              <input
                                type="number" min="0" step="0.01"
                                value={e.amount}
                                onChange={(ev) => setExpense(i, 'amount', ev.target.value)}
                                placeholder="0.00"
                              />
                            </td>
                            <td>
                              <button type="button" className="ho-oexp__x" onClick={() => removeExpense(i)} title="Remove this line" aria-label="Remove this line">✕</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="ho-oexp__foot">
                      <button type="button" className="ho-oexp__add" onClick={addExpense}>+ Add expense</button>
                      <span>Other Expense: <b>Rs {fmt2(otherExpense)}</b>{filledExpenses.length > 1 ? ` (${filledExpenses.length} expenses)` : ''}</span>
                    </div>
                  </div>
                  <div className="ho-summary-row ho-net">
                    <span>Net Cash to Head Cashier</span>
                    <span>Rs {fmt2(finalNetCash)}</span>
                  </div>
                  <div className="ho-field">
                    <label>Cash Handover To</label>
                    <SearchableSelect
                      options={otherUsers}
                      value={cashToUserId}
                      onChange={(v) => setCashToUserId(v)}
                      placeholder="— Select Employee —"
                      getLabel={(u) => `${u.name}${u.role ? ` (${u.role})` : ''}`}
                      getKey={(u) => u.id}
                    />
                  </div>
                </div>

                <div className="ho-card ho-card--full">
                  <h3>Cash Denomination Count</h3>
                  <table className="ho-table ho-denom-table">
                    <thead>
                      <tr><th>Note</th><th>Qty</th><th>Amount</th></tr>
                    </thead>
                    <tbody>
                      {DENOMINATIONS.map((d) => (
                        <tr key={d}>
                          <td>Rs {d}</td>
                          <td>
                            <input
                              type="number" min="0" step="1"
                              value={denomQty[d]}
                              onChange={(e) => setDenomQty((prev) => ({ ...prev, [d]: e.target.value }))}
                              placeholder="0"
                            />
                          </td>
                          <td>Rs {fmt2((Number(denomQty[d]) || 0) * d)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="ho-summary-row ho-net">
                    <span>Counted Total</span>
                    <span>Rs {fmt2(denomTotal)}</span>
                  </div>
                  {!denomCounted && finalNetCash > 0 && (
                    <p className="ho-hint ho-hint--warn">The note count is required — the handover cannot be saved without it.</p>
                  )}
                  {denomCounted && denomMismatch && (
                    <p className="ho-hint ho-hint--danger">
                      {denomDiff < 0 ? 'Short' : 'Over'}: Rs {fmt2(Math.abs(denomDiff))} — the count does not match Net Cash (Rs {fmt2(finalNetCash)}).
                      Count again, or write the reason in Notes (required).
                    </p>
                  )}
                  {denomCounted && !denomMismatch && (
                    <p className="ho-hint ho-hint--ok">Count matches Net Cash ✓</p>
                  )}
                </div>

                <div className="ho-card ho-card--full">
                  <h3>Notes &amp; Submit</h3>
                  <div className="ho-field">
                    <label>Notes</label>
                    <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)}
                      placeholder={denomCounted && denomMismatch ? 'Write the reason for the short / over amount (required)' : 'Optional'} />
                  </div>
                  <div style={{ marginTop: '1rem' }}>
                    <Button label={submitting ? 'Submitting…' : 'Save'} onClick={() => handleSubmit(true)} loading={submitting} />
                  </div>
                </div>
              </div>
            </>
          )
        )}

        {activeTab === 'history' && (
          <div className="ho-table-wrap">
            {loadingHistory ? (
              <p className="ho-empty">Loading...</p>
            ) : history.length === 0 ? (
              <p className="ho-empty">No handover records found.</p>
            ) : (
              <table className="ho-table">
                <thead>
                  <tr>
                    <th>Date</th><th>From</th><th>Asset To</th><th>Cash To</th>
                    <th>Petty Cash</th><th>Temp. Slips</th><th>Total Cash</th><th>Draft Payments</th><th>Cancelled</th><th>Net Cash</th><th></th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.id}>
                      <td>{h.businessDate}</td>
                      <td>{h.fromUserName}</td>
                      <td>{h.assetToUserName || '—'}</td>
                      <td>{h.cashToUserName || '—'}</td>
                      <td>{h.pettyCash != null ? fmt2(h.pettyCash) : '—'}</td>
                      <td>{h.temporarySlips != null ? fmt2(h.temporarySlips) : '—'}</td>
                      <td>{h.totalCash != null ? fmt2(h.totalCash) : '—'}</td>
                      <td>{h.draftPaymentsTotal != null ? fmt2(h.draftPaymentsTotal) : '—'}</td>
                      <td>{h.cashBreakdownJson?.cancelled ? fmt2(h.cashBreakdownJson.cancelled.amount) : '—'}</td>
                      <td>{h.netCash != null ? fmt2(h.netCash) : '—'}</td>
                      <td style={{ display: 'flex', gap: '0.4rem' }}>
                        <button
                          className="ho-reprint-btn"
                          onClick={() => printCashHandoverSlip(handoverSlipArgs(h, user.name || 'Cashier'))}
                        >
                          Print
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
