import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, ChevronRight, Printer, Pencil, Lock, Binoculars } from 'lucide-react';
import { useAccountsStore } from '../../../store/useAccountsStore';
import { useAuthStore } from '../../../store/useAuthStore';
import toast from 'react-hot-toast';
import { handleEnterAsTab } from '../../../utils/keyboardNav';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import { confirmDialog } from '../../../components/ui/ConfirmDialog';
import { openPrintWindow } from '../../../utils/printRelay';
import VoucherSearch from '../../../components/accounts/VoucherSearch';
import AdmissionSearchModal from '../../../components/clinic/AdmissionSearchModal';
import { fetchExpenseVoucher } from '../../../components/accounts/voucherSearchApi';
import './VoucherExpenseForm.scss';
import { API_BASE_URL } from '../../../config';
import { canPanelPayment, canAdmin } from '../../../utils/permissions';
import { useTabBack } from '../../../utils/tabHistory';


// IPD / Surgery file picker — oldest file at the top, today's at the bottom
// (owner, 2026-10-26); the search endpoint returns newest first.
// Ordered by Admission # (owner, 2026-10-31): 177345, then 177346 … — the
// same order in the picker, the picked files and the IPD Consultant popup.
// Rows without a number go to the bottom.
const byAdmissionNo = (a, b) => {
  const x = String(a.admissionNo || ''), y = String(b.admissionNo || '');
  if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1);
  return x.localeCompare(y, undefined, { numeric: true });
};
const oldestFirst = (rows) => (Array.isArray(rows) ? [...rows].sort((a, b) => byAdmissionNo(a, b) || new Date(a.createdAt) - new Date(b.createdAt) || a.id - b.id) : []);
const feesByAdmissionNo = (rows) => (Array.isArray(rows) ? [...rows].sort((a, b) => byAdmissionNo(a, b) || new Date(a.date) - new Date(b.date)) : []);

// One row per delivery (Parent GRN #, owner 2026-11-02): a delivery's items
// are picked and paid together, as one line with their total.
function groupGrnDeliveries(rows) {
  const map = new Map();
  for (const g of Array.isArray(rows) ? rows : []) {
    const key = g.parentCode || g.code;
    if (!map.has(key)) map.set(key, { id: key, code: key, grnIds: [], names: [], totalAmount: 0, receivedDate: g.receivedDate });
    const d = map.get(key);
    d.grnIds.push(g.id);
    d.names.push(g.item?.name || '—');
    d.totalAmount += Number(g.totalAmount || 0);
  }
  return [...map.values()];
}
const itemsLabel = (count, names) => `${count > 1 ? `${count} items — ` : ''}${names}`;
const grnNote = (code, count) => `GRN ${code}${count > 1 ? ` (${count} items)` : ''}`;
const API = `${API_BASE_URL}/api/accounts`;
const codeNameLabel = (x) => `${x.code} — ${x.name}`;
const UTIL_API = `${API_BASE_URL}/api/utilities`;
const CLINIC_API = `${API_BASE_URL}/api/clinic`;

// Calendar date (YYYY-MM-DD) in Pakistan time (Asia/Karachi), whatever the
// PC's own timezone setting is. toISOString() is UTC, which in Pakistan
// (UTC+5) still shows the previous day until 5 AM.
const karachiYmd = (d) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(d);
const todayStr = () => karachiYmd(new Date());
// Voucher Date defaults to yesterday, not today — most entries here are for
// the previous business day's expenses, entered the morning after.
const yesterdayStr = () => karachiYmd(new Date(Date.now() - 24 * 60 * 60 * 1000));

// Matches a "Utility provider" payee entry's free-text name (k-electric,
// ssgc, ptcl) to the Utilities Bill module's utility bucket — same matching
// used in Accounts > List Attachments.
function matchUtility(entryName) {
  const n = entryName.toLowerCase();
  if (n.includes('electric') || n.includes('wapda') || n.includes('kesc') || n.includes('lesco')) return 'electricity';
  if (n.includes('gas') || n.includes('ssgc') || n.includes('sngpl') || n.includes('sui')) return 'gas';
  if (n.includes('ptcl')) return 'ptcl';
  return null;
}

// ── Print helpers ─────────────────────────────────────────────────────────────
// Voucher Date / Cheque Date are calendar dates saved as UTC midnight —
// read their Y-M-D as-is (UTC), never through the PC's timezone (which could
// slide them a day). A value that carries a real time (older rows falling
// back to createdAt) is read in Pakistan time instead.
const PK = 'Asia/Karachi';
const dateZone = (d) => {
  const dt = new Date(d);
  return dt.getUTCHours() === 0 && dt.getUTCMinutes() === 0 && dt.getUTCSeconds() === 0 ? 'UTC' : PK;
};
const fmtDate = (d) =>
  new Date(d).toLocaleDateString('en-PK', { timeZone: dateZone(d), day: '2-digit', month: 'short', year: 'numeric' });

// "15-Oct-2026 Thursday 14:32:07" — the voucher's own date, and the time it
// was actually made (createdAt / now) in Pakistan time. The Voucher Date has
// no time of its own, so printing its clock gave a fixed 05:00:00.
const fmtDateLong = (d, at) => {
  const dt  = new Date(d);
  const tz  = { timeZone: dateZone(d) };
  const day  = dt.toLocaleString('en-US', { ...tz, day:     '2-digit' });
  const mon  = dt.toLocaleString('en-US', { ...tz, month:   'short'   });
  const year = dt.toLocaleString('en-US', { ...tz, year:    'numeric' });
  const wday = dt.toLocaleString('en-US', { ...tz, weekday: 'long'    });
  const time = new Date(at || Date.now()).toLocaleString('en-US', { timeZone: PK, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  return `${day}-${mon}-${year} ${wday} ${time}`;
};

const fmt2 = (n) =>
  Number(n).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function amountInWords(amount) {
  const ones = ['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine',
    'Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen',
    'Seventeen','Eighteen','Nineteen'];
  const tens = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  function chunk(n) {
    if (n === 0) return '';
    if (n < 20) return ones[n] + ' ';
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '') + ' ';
    return ones[Math.floor(n / 100)] + ' Hundred ' + chunk(n % 100);
  }
  const signed = Math.round(Number(amount));
  if (signed === 0) return 'Rupees Zero Only';
  // A minus line / voucher (refund, correction) reads "Rupees Minus … Only".
  if (signed < 0) return amountInWords(-signed).replace('Rupees ', 'Rupees Minus ');
  const n = signed;
  const millions  = Math.floor(n / 1000000);
  const thousands = Math.floor((n % 1000000) / 1000);
  const remainder = n % 1000;
  let r = '';
  if (millions)  r += chunk(millions).trim()  + ' Million ';
  if (thousands) r += chunk(thousands).trim() + ' Thousand ';
  if (remainder) r += chunk(remainder).trim();
  return 'Rupees ' + r.trim() + ' Only';
}

const VOUCHER_PRINT_CSS = `
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:Arial,sans-serif; font-size:11px; color:#000; background:#fff; }
  .vr-print-page { page-break-after:always; padding:24px 28px; }
  .vr-print-page:last-child { page-break-after:avoid; }
  .vr-title-box { text-align:center; border:2px solid #000; padding:9px 10px; margin-bottom:10px; }
  .vr-title { font-size:17px; font-weight:900; letter-spacing:0.1em; text-transform:uppercase; }
  .vr-meta { display:grid; grid-template-columns:1fr 1fr; font-size:10.5px; border-bottom:2px solid #000; padding-bottom:6px; margin-bottom:0; }
  .vr-meta-row { display:flex; align-items:baseline; margin-bottom:2px; }
  .vr-meta-label { font-weight:700; white-space:nowrap; min-width:90px; }
  .vr-meta-val { margin-left:4px; }
  table { width:100%; border-collapse:collapse; margin-bottom:0; }
  th { padding:5px 7px; font-size:10.5px; text-align:left; font-weight:700; text-transform:uppercase; border-top:2.5px solid #000; border-bottom:2.5px solid #000; }
  td { padding:7px 7px; font-size:10.5px; text-align:left; }
  .vr-td-r { text-align:right !important; }
  .vr-cell-top { font-size:10.5px; font-weight:700; }
  .vr-cell-sub { font-size:10px; margin-top:2px; }
  tfoot td { border-top:2.5px solid #000; border-bottom:2.5px solid #000; font-weight:700; padding:5px 7px; }
  .vr-tfoot-words { font-size:10px; font-weight:700; text-transform:uppercase; vertical-align:middle; }
  .vr-tfoot-label { text-align:right; font-size:10.5px; font-weight:700; text-transform:uppercase; padding-right:6px !important; }
  .vr-tfoot-amt { font-size:11px; font-weight:900; }
  .vr-sigs { display:flex; justify-content:space-between; margin-top:50px; }
  .vr-sig { text-align:center; font-size:10px; border-top:1.5px solid #000; padding-top:5px; width:140px; font-weight:700; text-transform:uppercase; letter-spacing:0.04em; }
`;

function printExpenseVoucher({ voucherNo, voucherDate, createdAt, mode, entries, printBy, targetWindow }) {
  const total   = entries.reduce((s, e) => s + Number(e.amount), 0);
  const modeStr = mode === 'cheque' ? 'Cheque' : mode === 'online' ? 'Online Transfer' : 'Cash';

  const rowsHTML = entries.map((e) => `
    <tr>
      <td>
        <div class="vr-cell-top">${e.mainGlName || '—'}</div>
        <div class="vr-cell-sub">${e.subGlName  || '—'}</div>
      </td>
      <td>
        <div class="vr-cell-top">${e.mainAccountName || e.accountName || '—'}</div>
        <div class="vr-cell-sub">${e.subAccountName  || '—'}</div>
      </td>
      <td>${e.payeeName || '—'}</td>
      <td>${e.particulars || '—'}</td>
      <td>${e.chequeDate ? fmtDate(e.chequeDate) : '—'}</td>
      <td>${e.chequeNo || '—'}</td>
      <td class="vr-td-r">${fmt2(e.amount)}</td>
    </tr>
  `).join('');

  const html = `
    <div class="vr-print-page">
      <div class="vr-title-box">
        <div class="vr-title">EXPENSE VOUCHER</div>
      </div>
      <div class="vr-meta">
        <div>
          <div class="vr-meta-row">
            <span class="vr-meta-label">VOUCHER#</span>
            <span class="vr-meta-val">${voucherNo}</span>
          </div>
          <div class="vr-meta-row">
            <span class="vr-meta-label">METHOD</span>
            <span class="vr-meta-val">${modeStr}</span>
          </div>
        </div>
        <div>
          <div class="vr-meta-row">
            <span class="vr-meta-label">DATE &amp; TIME:</span>
            <span class="vr-meta-val">${fmtDateLong(voucherDate, createdAt)}</span>
          </div>
          <div class="vr-meta-row">
            <span class="vr-meta-label">GENERATED BY:</span>
            <span class="vr-meta-val">${printBy}</span>
          </div>
        </div>
      </div>
      <table>
        <colgroup>
          <col style="width:12%" />
          <col style="width:13%" />
          <col style="width:14%" />
          <col style="width:32%" />
          <col style="width:7%"  />
          <col style="width:5%"  />
          <col style="width:17%" />
        </colgroup>
        <thead>
          <tr>
            <th>GL</th>
            <th>ACCOUNT</th>
            <th>PAYEE</th>
            <th>PARTICULAR</th>
            <th>CHEQ DT</th>
            <th>CHQ #</th>
            <th class="vr-td-r">AMOUNT</th>
          </tr>
        </thead>
        <tbody>${rowsHTML}</tbody>
        <tfoot>
          <tr>
            <td colspan="5" class="vr-tfoot-words">${amountInWords(total)}</td>
            <td class="vr-tfoot-label">TOTAL</td>
            <td class="vr-td-r vr-tfoot-amt">${fmt2(total)}</td>
          </tr>
        </tfoot>
      </table>
      <div class="vr-sigs">
        <div class="vr-sig">ACCOUNTANT</div>
        <div class="vr-sig">C.E.O.</div>
        <div class="vr-sig">RECIVER'S SIG</div>
      </div>
    </div>
  `;

  const win = targetWindow && !targetWindow.closed ? targetWindow : openPrintWindow('width=1000,height=800');
  win.document.write(
    `<!DOCTYPE html><html><head><title>Expense Voucher</title><style>${VOUCHER_PRINT_CSS}</style></head><body>${html}</body></html>`
  );
  win.document.write('<script>window.onafterprint = () => window.close();</script>');
  win.document.close();
  win.focus();
  win.print();
}

const SLIP_CSS = `
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:Arial,sans-serif; font-size:11px; color:#000; background:#fff; }
  .slip-page { padding:28px 32px; }
  .slip-book { font-size:12px; font-weight:900; letter-spacing:0.08em; margin-bottom:8px; }
  .slip-table { width:100%; border-collapse:collapse; margin-bottom:32px; }
  .slip-table th { font-size:11px; font-weight:700; text-transform:uppercase; border-bottom:2px solid #000; padding:5px 6px; text-align:left; }
  .slip-table td { font-size:11px; padding:8px 6px; vertical-align:top; border-bottom:1px solid #ccc; }
  .slip-amt { text-align:right !important; white-space:nowrap; font-weight:700; }
  .slip-date { white-space:nowrap; }
  .slip-sigs { display:flex; justify-content:space-between; margin-top:48px; }
  .slip-sig { text-align:center; }
  .slip-sig-line { border-top:1.5px solid #000; padding-top:5px; min-width:160px; font-size:10px; font-weight:700; text-transform:uppercase; letter-spacing:0.04em; margin-top:40px; }
`;

// Same doctor + same admission file twice in the list (the server's
// payeeKey: case, spaces, dots / commas / hyphens don't count).
const payeeKeyOf = (v) => String(v || '').replace(/[.,-]/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
const filesOf = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

// One Payment Slip per voucher line. Several lines print as separate slips —
// each on its own page — from ONE print window (one popup, one print dialog;
// browsers block a burst of separate popups).
function entrySlipHtml(entry, voucherDate, printBy) {
  const payDate = new Date(voucherDate).toLocaleDateString('en-US', { timeZone: dateZone(voucherDate), weekday: 'short', month: 'short', day: '2-digit', year: '2-digit' });
  return `
    <table class="slip-table">
      <thead>
        <tr>
          <th style="width:120px">PayDate</th>
          <th>Particulars</th>
          <th style="width:110px;text-align:right">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="slip-date">${payDate}</td>
          <td>${entry.particulars || entry.payeeName || '—'}</td>
          <td class="slip-amt">${Number(entry.amount).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>
      </tbody>
    </table>
    <div class="slip-sigs">
      <div class="slip-sig"><div class="slip-sig-line">${printBy || 'Paid By'}</div><div style="font-size:9px;margin-top:3px;color:#555">Paid By</div></div>
      <div class="slip-sig"><div class="slip-sig-line">${entry.payeeName || 'Received By'}</div><div style="font-size:9px;margin-top:3px;color:#555">Received By</div></div>
    </div>
  `;
}

// `targetWindow`: a print window opened on the click, before the save's
// await (a window opened after an await is blocked as a popup).
// `panel` — Panel Payment slips carry a "PANEL PAYMENT" line on top so the
// paper copy shows which book it went to (Cash slips unchanged).
function printEntrySlips({ entries, voucherDate, printBy, targetWindow, panel = false }) {
  if (!entries?.length) { targetWindow?.close(); return; }
  const panelTag = panel ? '<div class="slip-book">PANEL PAYMENT</div>' : '';
  const pages = entries
    .map((e, i) => `<div class="slip-page"${i < entries.length - 1 ? ' style="page-break-after:always;break-after:page"' : ''}>${panelTag}${entrySlipHtml(e, voucherDate, printBy)}</div>`)
    .join('');
  const win = targetWindow && !targetWindow.closed ? targetWindow : openPrintWindow('width=1000,height=800');
  win.document.write(`<!DOCTYPE html><html><head><title>Payment Slip</title><style>${SLIP_CSS}</style></head><body>${pages}</body></html>`);
  win.document.write('<script>window.onafterprint = () => window.close();</script>');
  win.document.close();
  win.focus();
  win.print();
}

function printEntrySlip({ entry, voucherDate, printBy }) {
  printEntrySlips({ entries: [entry], voucherDate, printBy });
}

const emptyEntry = () => ({
  mainGlId: '', subGlId: '', mainAccountId: '', subAccountId: '',
  accountCode: '', accountName: '',
  payeeName: '', amount: '',
  chequeNo: '', chequeDate: todayStr(), chequeType: 'bearer',
  particulars: '',
  visitIds: [],
  grnIds: [],
  // Inventory Maintenance jobs paid by this line (Vendors popup, Actual Cost).
  maintenanceIds: [],
  consultantFeeItemIds: [],
  salaryEmpCode: '', salaryMonth: '', salaryYear: '',
  utilityBillIds: [],
  admissionNo: '',
  // Set true the moment "Fill Amount" (GRN/Utility Bill/Consultant Visit/
  // Consultant Fee/Salary/pending-queue) writes a number in here — the
  // Amount field goes read-only right after, so the linked module's own
  // figure can never be silently overwritten in Accounts. Clears back to
  // false on the next emptyEntry() (after Add Entry, or starting fresh).
  amountLocked: false,
});

// A voucher opened from the Voucher # search lands on this same route — the
// key gives it a fresh form instead of keeping the one that was open.
export default function VoucherExpenseForm() {
  const { state } = useLocation();
  return <VoucherExpenseFormInner key={state?.editVoucher?.id ?? 'new'} />;
}

function VoucherExpenseFormInner() {
  const { entityType } = useParams();
  const { state } = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { goBack } = useTabBack();
  const { mainGLs, fetchMainGLs, createMainGL, createSubGL, createMainAccount, createSubAccount } = useAccountsStore();
  const { user } = useAuthStore();
  // Line Edit / Print Slip / Remove (owner, 2026-12-23): the Super Admin, or
  // an Admin given that option in User Management.
  const lineActions = canAdmin(user, 'voucher-line-actions');
  // Panel Payment button: Super Admin, Accounts — Corporate, or the
  // "General Payment — Panel" tick (owner, 2026-12-04).
  const panelAllowed = canPanelPayment(user);

  const editingVoucher = state?.editVoucher || null;
  const isEditMode = Boolean(editingVoucher);
  // Clinic's "General Payment" shortcut opens this exact same form — the
  // Pending GRN Queue popup below is an Accounts-only convenience (clearing
  // the Inventory GRN backlog) and makes no sense in that context.
  const skipGrnQueue = searchParams.get('skipGrnQueue') === '1';
  // Opened from Clinic → General Payment (source=clinic; older links only
  // had skipGrnQueue=1). Clinic cashiers work with drafts: Confirm only adds
  // the line to the table, "Save as Draft & Print" saves them (posted by Accounts' Post Now),
  // and the voucher date is always today. Accounts users get the
  // Confirm-creates-voucher + Print flow instead.
  const isClinic = searchParams.get('source') === 'clinic' || skipGrnQueue;

  // Picked on the opening screen, and changeable here too (owner,
  // 2026-11-03) until the voucher has lines.
  const [mode, setMode] = useState(state?.mode || 'cash');
  const bankId = state?.bankId || null;
  const isCheque = mode === 'cheque';
  const isBank   = mode !== 'cash';

  const [date, setDate]       = useState(() => editingVoucher ? editingVoucher.voucherDate.slice(0, 10) : (isClinic ? todayStr() : yesterdayStr()));
  const [entry, setEntry]     = useState(emptyEntry());
  const [entries, setEntries] = useState(() => editingVoucher ? editingVoucher.entries.map((e) => ({ ...e, chequeDate: e.chequeDate ? e.chequeDate.slice(0, 10) : todayStr() })) : []);
  const [saving, setSaving]             = useState(false);
  const [savingDraft, setSavingDraft]   = useState(false);
  const [voucherNo, setVoucherNo]       = useState(editingVoucher?.voucherNo || '');
  // New-voucher flow (not edit mode): the FIRST Confirm creates the voucher
  // and allots its number; every next Confirm adds a line to that same
  // voucher; Print prints it and starts a fresh one. openVoucher = { id,
  // voucherNo } while a voucher is open on this form.
  const [openVoucher, setOpenVoucher]   = useState(null);
  // Edit mode: id of the saved line being corrected in the form (see
  // handleEditEntry / handleAddEntry).
  const editingLineIdRef = useRef(null);
  const [confirming, setConfirming]     = useState(false);
  const [savedVoucherNo, setSavedVoucherNo] = useState(null);

  // ── Quick-add GL/Account modal (super admin only) ────────────────────────
  const [qaModal, setQaModal]   = useState(null); // { level: 'mainGl'|'subGl'|'mainAcc'|'subAcc' }
  const [qaName, setQaName]     = useState('');
  const [qaSaving, setQaSaving] = useState(false);

  const openQa = (level) => { setQaName(''); setQaModal({ level }); };
  const closeQa = () => setQaModal(null);

  const qaLabel = { mainGl: 'Main GL', subGl: 'Sub GL', mainAcc: 'Main Account', subAcc: 'Sub Account' };

  const handleQaSave = async () => {
    if (!qaName.trim()) return toast.error('Name is required');
    setQaSaving(true);
    try {
      if (qaModal.level === 'mainGl') {
        const created = await createMainGL({ name: qaName.trim(), entityType });
        toast.success('Main GL created');
        handleMainGlChange(String(created.id));
      } else if (qaModal.level === 'subGl') {
        const created = await createSubGL({ name: qaName.trim(), entityType, mainGlId: Number(entry.mainGlId) });
        toast.success('Sub GL created');
        // Re-fetch sub GLs and select new one
        const r = await fetch(`${API}/sub-gl?entityType=${entityType}&mainGlId=${entry.mainGlId}`);
        const j = await r.json();
        setSubGLs(Array.isArray(j?.data) ? j.data : []);
        handleSubGlChange(String(created.id));
      } else if (qaModal.level === 'mainAcc') {
        const created = await createMainAccount({ name: qaName.trim(), entityType, subGlId: Number(entry.subGlId) });
        toast.success('Main Account created');
        const r = await fetch(`${API}/main-account?entityType=${entityType}&subGlId=${entry.subGlId}`);
        const j = await r.json();
        setMainAccs(Array.isArray(j?.data) ? j.data : []);
        handleMainAccChange(String(created.id));
      } else if (qaModal.level === 'subAcc') {
        const created = await createSubAccount({ name: qaName.trim(), entityType, mainAccountId: Number(entry.mainAccountId) });
        toast.success('Sub Account created');
        const r = await fetch(`${API}/sub-account?entityType=${entityType}&mainAccountId=${entry.mainAccountId}`);
        const j = await r.json();
        setSubAccs(Array.isArray(j?.data) ? j.data : []);
        setEntry((e) => ({ ...e, subAccountId: String(created.id), accountCode: created.code || e.accountCode, accountName: created.name || e.accountName }));
      }
      closeQa();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setQaSaving(false);
    }
  };

  const [subGLs, setSubGLs]             = useState([]);
  const [mainAccs, setMainAccs]         = useState([]);
  const [subAccs, setSubAccs]           = useState([]);
  const [isInventoryAcc, setIsInventoryAcc] = useState(false);
  // Inventory Sub Account dropdown's controlled value — a prefixed string
  // ("item-15" / "payee-39") since real inventory items and a linked Custom
  // Head's own entries are separate id spaces merged into one list (see
  // getInventoryItemsForHead); kept apart from entry.subAccountId, which
  // stays a plain Int (or null) since that's the real DB column's type.
  const [isSurgeryAcc, setIsSurgeryAcc] = useState(false);
  const [surgeryCategories, setSurgeryCategories] = useState([]); // [{id, name}] linked to the head
  const [surgeryCategoryId, setSurgeryCategoryId] = useState('');
  const [surgeryHeadIdForFetch, setSurgeryHeadIdForFetch] = useState(null);
  const [admissionQuery, setAdmissionQuery] = useState('');
  const [admissionResults, setAdmissionResults] = useState([]);
  const [admissionSearchOpen, setAdmissionSearchOpen] = useState(false);
  // Surgery/Anesthesia — one payment can cover several patients' files at
  // once (e.g. paying a surgeon for a batch of cases together), so multiple
  // admissions can be picked into the same entry. There's no separate DB
  // column for this list — entry.admissionNo stays the single text field it
  // already was, just holding a comma-joined string (kept in sync below),
  // so no schema change was needed.
  // With 2+ files each one carries its own amount (owner, 2026-10-27): the
  // line's Amount becomes their total, and Discharge and Refund shows each
  // file only its own share (entry.admissionAmounts).
  const [selectedAdmissions, setSelectedAdmissions] = useState([]); // [{admissionNo, patientName, panel, amount}]
  // Clinic General Payment: the admission picker lists Cash AND Panel files
  // (owner, 2026-10-24) — a Panel file's payment may only use "Panel
  // Payment", a Cash file's only the Cash button; a line with no file is the
  // user's choice. Elsewhere the list stays this book's files only.
  const admissionBookParam = isClinic ? '' : entityType;
  const admissionSearchTimer = useRef(null);
  // IPD Consultant Fee — payee list loads straight off the Main Account (no
  // Sub Account, no admission picker); the admission(s) instead get picked
  // per-payee from that doctor's own pending Final Bill Const Fee rows via
  // the modal below, same date-filtered-checklist UX as the existing
  // Patient-Visits "Consultant" modal, just sourced from Final Bill instead.
  const [isIpdConsultantAcc, setIsIpdConsultantAcc] = useState(false);
  const [pendingFeesModal, setPendingFeesModal] = useState(null); // { doctorName, doctorId, fees: [...] | null }
  const [pendingFeesLoading, setPendingFeesLoading] = useState(false);
  const [checkedFees, setCheckedFees] = useState({});
  // IPD Consultant Fee popup filter: Admission # range, not dates (owner,
  // 2026-12-17). pfPicker = which box the binocular picker fills.
  const [pfAdmFrom, setPfAdmFrom] = useState('');
  const [pfAdmTo, setPfAdmTo] = useState('');
  const [pfPicker, setPfPicker] = useState(null);
  const [linkedPayees, setLinkedPayees] = useState([]);
  const [linkedHeadName, setLinkedHeadName] = useState('');
  const [linkedHeadType, setLinkedHeadType] = useState('');
  const [payeeSearch, setPayeeSearch]   = useState('');
  // Payee suggestion list: open while the user is searching, closed once a
  // payee is picked (picking used to leave it open, because the picked
  // name stays in the search box).
  const [payeeListOpen, setPayeeListOpen] = useState(false);
  const [salaryModal, setSalaryModal]   = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [grnModal, setGrnModal]         = useState(null);
  const [grnLoading, setGrnLoading]     = useState(false);
  const [checkedGrns, setCheckedGrns]   = useState({});
  const [checkedMaint, setCheckedMaint] = useState({});
  const [consultantModal, setConsultantModal]   = useState(null);
  const [consultantLoading, setConsultantLoading] = useState(false);
  const [checkedVisits, setCheckedVisits]       = useState({});
  const [cvDateFrom, setCvDateFrom]             = useState('');
  const [cvDateTo, setCvDateTo]                 = useState('');
  const [utilBillModal, setUtilBillModal]       = useState(null);
  const [utilBillLoading, setUtilBillLoading]   = useState(false);
  const [checkedUtilBills, setCheckedUtilBills] = useState({});
  const [checkedQueue, setCheckedQueue]         = useState({});
  const [addingSelectedQueue, setAddingSelectedQueue] = useState(false);

  // ── Delete voucher (super admin only) ────────────────────────────────────
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting]                   = useState(false);

  // ── Pending GRN queue (auto-popup) ──────────────────────────────────────
  // Every still-unpaid GRN under a "Vendors / Suppliers" or "Inventory" List
  // Attachment head, fetched once on load and re-offered after every entry
  // that gets added — a quick "clear the backlog" loop that sits alongside
  // the regular manual Sub Account → Payee flow above, not in place of it.
  const [pendingQueue, setPendingQueue]   = useState([]);
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [queueLoading, setQueueLoading]   = useState(false);

  const [bankAccounts, setBankAccounts]   = useState([]);
  const [selectedBankId, setSelectedBankId] = useState(bankId ? String(bankId) : '');
  const [cashSerial, setCashSerial] = useState(1); // fetched from backend on mount

  useEffect(() => { fetchMainGLs(entityType); }, [entityType]);

  // Fetch the pending GRN backlog once on load and auto-open the queue popup
  // if there's anything to clear — editing an already-saved voucher skips
  // this, it's only a quick-entry aid for building new ones.
  const fetchPendingQueue = async () => {
    setQueueLoading(true);
    try {
      const r = await fetch(`${API}/pending-grn-queue?entityType=${entityType}`);
      const j = await r.json();
      setPendingQueue(Array.isArray(j?.data) ? j.data : []);
    } catch {
      setPendingQueue([]);
    } finally {
      setQueueLoading(false);
    }
  };

  useEffect(() => {
    if (isEditMode || skipGrnQueue) return;
    fetchPendingQueue();
  }, [entityType]);

  useEffect(() => {
    if (!isEditMode && !skipGrnQueue && pendingQueue.length > 0 && !queueLoading) setQueueModalOpen(true);
  }, [pendingQueue]);

  // A GRN already staged into the local `entries` list (added but not yet
  // saved) hasn't actually flipped isPaid on the backend, so it has to be
  // hidden client-side or the same row would offer itself again.
  const stagedGrnIds = new Set(entries.flatMap((e) => Array.isArray(e.grnIds) ? e.grnIds : []));
  const queueGrnIds = (q) => (Array.isArray(q.grnIds) ? q.grnIds : [q.grnId]);
  const visibleQueue = pendingQueue.filter((q) => !queueGrnIds(q).some((id) => stagedGrnIds.has(id)));

  // Same narration as the Auto Narration effect below, plus the delivery's
  // Parent GRN # — the effect keeps a particulars that starts with it.
  const queueNarration = (item, mainGl, subGl, mainAcc, subAcc) => {
    const base = subAcc
      ? `Amount paid to ${mainGl?.name || ''} ${item.supplierName} in account of ${subGl?.name || ''} and ${mainAcc?.name || ''} for ${subAcc.name} ${item.supplierName}`
      : `Amount paid to ${mainGl?.name || ''} ${item.supplierName} in account of ${subGl?.name || ''} and ${mainAcc?.name || ''} for ${item.supplierName}`;
    return `${base.trim()} | ${grnNote(item.code, queueGrnIds(item).length)}`;
  };

  // Fills the whole chain the item's head is wired to (Main GL → Sub GL →
  // Main Account → Sub Account) plus payee/amount/GRN in one go. Does its
  // own fetches rather than calling handleMainGlChange &c. in sequence —
  // those read the cascading-select state (subGLs/mainAccs/subAccs) via
  // closures fixed at render time, which stay stale across awaits within
  // one call chain; using each fetch's own response directly avoids that.
  const fillFromQueueItem = async (item) => {
    setQueueModalOpen(false);
    const { chain } = item;
    setIsInventoryAcc(false);
    resetSurgeryState();

    const [subGlJ, mainAccJ, subAccJ, payeeJ] = await Promise.all([
      fetch(`${API}/sub-gl?entityType=${entityType}&mainGlId=${chain.mainGlId}`).then((r) => r.json()),
      fetch(`${API}/main-account?entityType=${entityType}&subGlId=${chain.subGlId}`).then((r) => r.json()),
      fetch(`${API}/sub-account?entityType=${entityType}&mainAccountId=${chain.mainAccountId}`).then((r) => r.json()),
      fetch(`${API}/payee-entries/by-sub-account?subAccountId=${chain.subAccountId}&entityType=${entityType}`).then((r) => r.json()),
    ]);
    const subGlList  = Array.isArray(subGlJ?.data) ? subGlJ.data : [];
    const mainAccList = Array.isArray(mainAccJ?.data) ? mainAccJ.data : [];
    const subAccList = Array.isArray(subAccJ?.data) ? subAccJ.data : [];
    setSubGLs(subGlList);
    setMainAccs(mainAccList);
    setSubAccs(subAccList);
    setLinkedPayees(payeeJ?.data?.entries || []);
    setLinkedHeadName(payeeJ?.data?.headName || '');
    setLinkedHeadType(payeeJ?.data?.type || '');
    setPayeeSearch(item.supplierName);

    const mainAcc = mainAccList.find((a) => String(a.id) === String(chain.mainAccountId));
    const subAcc  = subAccList.find((a) => String(a.id) === String(chain.subAccountId));

    setEntry((e) => ({
      ...e,
      mainGlId: String(chain.mainGlId),
      subGlId: String(chain.subGlId),
      mainAccountId: String(chain.mainAccountId),
      subAccountId: String(chain.subAccountId),
      accountCode: subAcc?.code || mainAcc?.code || '',
      accountName: subAcc?.name || mainAcc?.name || '',
      payeeName: item.supplierName,
      amount: String(item.amount),
      grnIds: queueGrnIds(item),
      amountLocked: true,
      particulars: queueNarration(item, mainGLs.find((g) => String(g.id) === String(chain.mainGlId)), subGlList.find((g) => String(g.id) === String(chain.subGlId)), mainAcc, subAcc),
    }));
  };

  // Batch-add version of the single-item quick-fill above — builds a
  // COMPLETE, ready-to-push entry object straight from the item's own fetch
  // responses (never touching the shared `entry`/subGLs/mainAccs/subAccs
  // component state), so N of these can be resolved and appended to
  // `entries[]` in one go without the staleness risk of looping
  // fillFromQueueItem + handleAddEntry back to back (each read/write
  // component state that only reflects the LAST-filled item until React
  // re-renders in between).
  const buildEntryFromQueueItem = async (item, chequeNo) => {
    const { chain } = item;
    const [subGlJ, mainAccJ, subAccJ] = await Promise.all([
      fetch(`${API}/sub-gl?entityType=${entityType}&mainGlId=${chain.mainGlId}`).then((r) => r.json()),
      fetch(`${API}/main-account?entityType=${entityType}&subGlId=${chain.subGlId}`).then((r) => r.json()),
      fetch(`${API}/sub-account?entityType=${entityType}&mainAccountId=${chain.mainAccountId}`).then((r) => r.json()),
    ]);
    const subGlList   = Array.isArray(subGlJ?.data)   ? subGlJ.data   : [];
    const mainAccList = Array.isArray(mainAccJ?.data) ? mainAccJ.data : [];
    const subAccList  = Array.isArray(subAccJ?.data)  ? subAccJ.data  : [];
    const mainGl  = mainGLs.find((g) => String(g.id) === String(chain.mainGlId));
    const subGl   = subGlList.find((g) => String(g.id) === String(chain.subGlId));
    const mainAcc = mainAccList.find((a) => String(a.id) === String(chain.mainAccountId));
    const subAcc  = subAccList.find((a) => String(a.id) === String(chain.subAccountId));

    // Same narration template as the single-entry auto-narration effect
    // above (entry.admissionNo/subAccount branch) — GRN queue items never
    // carry an admissionNo, so only the subAcc/no-subAcc branches apply.
    const particulars = queueNarration(item, mainGl, subGl, mainAcc, subAcc);

    return {
      ...emptyEntry(),
      mainGlId: String(chain.mainGlId),
      subGlId: String(chain.subGlId),
      mainAccountId: String(chain.mainAccountId),
      subAccountId: String(chain.subAccountId),
      accountCode: subAcc?.code || mainAcc?.code || '',
      accountName: subAcc?.name || mainAcc?.name || '',
      payeeName: item.supplierName,
      amount: String(item.amount),
      grnIds: queueGrnIds(item),
      amountLocked: true,
      chequeNo,
      particulars,
      mainGlName:      mainGl?.name  || '',
      subGlName:       subGl?.name   || '',
      mainAccountName: mainAcc?.name || '',
      subAccountName:  subAcc?.name  || item.supplierName || '',
    };
  };

  // "Add Selected" — Cash Voucher only. Cheque/Bank vouchers need a real,
  // distinct cheque/transfer number per entry that the accountant has to
  // type in themselves, so those still go through the one-row-at-a-time
  // flow (row click -> fill -> Add Entry) instead of this batch path.
  const handleAddSelectedQueueItems = async () => {
    const items = visibleQueue.filter((q) => checkedQueue[q.id]);
    if (!items.length) return;
    setAddingSelectedQueue(true);
    try {
      let serial = cashSerial;
      const built = [];
      for (const item of items) {
        built.push(await buildEntryFromQueueItem(item, String(serial).padStart(2, '0')));
        serial += 1;
      }
      if (isEditMode) {
        setEntries((es) => [...es, ...built]);
      } else {
        // Same path as Confirm: the selected GRNs are saved into the voucher
        // right away (first time creates it and allots the number), so they
        // are marked paid and Print works — never left as unsaved table rows.
        let voucher = openVoucher;
        const saved = [];
        if (!voucher) {
          const res = await fetch(`${API}/voucher-expense`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entityType, mode, bankId: selectedBankId ? Number(selectedBankId) : null, voucherDate: date, entries: built }),
          });
          const json = await res.json();
          if (!res.ok || json?.ok === false) throw new Error(json?.message || 'Could not make the voucher');
          voucher = { id: json.data.id, voucherNo: json.data.voucherNo, createdAt: json.data.createdAt };
          setOpenVoucher(voucher);
          const ids = [...(json.data.entries || [])].sort((a, b) => a.id - b.id).map((e) => e.id);
          built.forEach((b, i) => saved.push({ ...b, _entryId: ids[i] }));
        } else {
          for (const b of built) {
            const res = await fetch(`${API}/voucher-expense/${voucher.id}/entries`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ entry: b }),
            });
            const json = await res.json();
            if (!res.ok || json?.ok === false) {
              if (saved.length) setEntries((es) => [...es, ...saved]);
              throw new Error(json?.message || 'Could not add the line');
            }
            const newId = (json.data.entries || []).reduce((mx, e) => (e.id > mx ? e.id : mx), 0);
            saved.push({ ...b, _entryId: newId });
          }
        }
        setEntries((es) => [...es, ...saved]);
      }
      setCashSerial(serial);
      setCheckedQueue({});
      setQueueModalOpen(false);
      toast.success(isEditMode
        ? `${built.length} ${built.length === 1 ? 'entry' : 'entries'} added`
        : `${built.length} GRN(s) confirmed in the voucher`);
    } catch (err) {
      toast.error(err?.message || 'Some entries could not be added — try again');
    } finally {
      setAddingSelectedQueue(false);
    }
  };

  // Fetch global next cash serial from backend on mount (cash mode only)
  useEffect(() => {
    if (mode !== 'cash' || isEditMode) return;
    fetch(`${API}/cash-serial/next?entityType=${entityType}`)
      .then((r) => r.json())
      .then((j) => { if (j?.data?.nextSerial) setCashSerial(j.data.nextSerial); })
      .catch((err) => toast.error(err?.message || 'Failed to load next cash serial')); // serial stays at fallback 1
  }, [entityType, mode, isEditMode]);

  // ── Auto Narration ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!entry.payeeName) return;
    const mainGl  = mainGLs.find((g) => String(g.id) === String(entry.mainGlId));
    const subGl   = subGLs.find((g)  => String(g.id) === String(entry.subGlId));
    const mainAcc = mainAccs.find((a) => String(a.id) === String(entry.mainAccountId));
    const subAcc  = subAccs.find((a)  => String(a.id) === String(entry.subAccountId));
    if (!mainGl || !subGl || !mainAcc) return;
    const narration = entry.admissionNo
      ? `Amount paid to ${mainGl.name} ${entry.payeeName} in account of ${subGl.name} and ${mainAcc.name} for Admission #${entry.admissionNo}`
      : subAcc
        ? `Amount paid to ${mainGl.name} ${entry.payeeName} in account of ${subGl.name} and ${mainAcc.name} for ${subAcc.name} ${entry.payeeName}`
        : `Amount paid to ${mainGl.name} ${entry.payeeName} in account of ${subGl.name} and ${mainAcc.name} for ${entry.payeeName}`;
    // A particulars already built on this same narration (e.g. "… | GRN
    // 20261102001-grn (10 items)" from the GRN queue) is kept as it is.
    setEntry((e) => (String(e.particulars || '').startsWith(`${narration.trim()} | `) ? e : { ...e, particulars: narration.trim() }));
  }, [entry.mainGlId, entry.subGlId, entry.mainAccountId, entry.subAccountId, entry.payeeName, entry.admissionNo]);

  useEffect(() => {
    if (!isBank) return;
    fetch(`${API}/bank-accounts?entityType=${entityType}`)
      .then((r) => r.json())
      .then((j) => setBankAccounts(Array.isArray(j?.data) ? j.data : []));
  }, [entityType, isBank]);

  const fetchNextVoucherNo = async (d) => {
    try {
      const r = await fetch(`${API}/next-voucher-no?type=expense&entityType=${entityType}&date=${d}`);
      const j = await r.json();
      if (j?.data?.voucherNo) setVoucherNo(j.data.voucherNo);
    } catch { /* ignore */ }
  };

  // Editing an existing voucher keeps its original number — never reassign it.
  useEffect(() => { if (!isEditMode) fetchNextVoucherNo(date); }, [date, entityType]);

  const handleBankSelect = (id) => {
    setSelectedBankId(id);
    setEntry((e) => ({ ...e, chequeNo: '' }));
  };

  useEffect(() => {
    if (!selectedBankId || !isBank) return;
    fetch(`${API}/cheque-serials/next?bankAccountId=${selectedBankId}`)
      .then((r) => r.json())
      .then((j) => { if (j?.data?.nextSerial) setEntry((e) => ({ ...e, chequeNo: j.data.nextSerial })); });
  }, [selectedBankId, isBank]);

  // Voucher # search (components/accounts/VoucherSearch): the picked voucher
  // is loaded in full and opens on this form — same as Voucher Reprint's
  // Edit. Returning false keeps the search list open.
  const openFoundVoucher = async (row) => {
    // Lines not saved yet (an edit in progress) would be lost.
    if (isEditMode || (entries.length && !openVoucher)) {
      const ok = await confirmDialog({
        title: `Open voucher ${row.voucherNo}?`,
        message: 'Unsaved changes on this form will be lost.',
        confirmLabel: 'Yes, open',
      });
      if (!ok) return false;
    }
    try {
      const full = await fetchExpenseVoucher(entityType, row);
      if (!full) { toast.error(`Voucher ${row.voucherNo} not found`); return false; }
      navigate(`/accounts/${entityType}/transactions/voucher-expense/form`, { state: { mode: full.mode, bankId: full.bankId, editVoucher: full } });
      return true;
    } catch {
      toast.error('Could not open the voucher — try again');
      return false;
    }
  };

  // One voucher has one type. A new one can change it only while nothing is
  // on it; an opened (edit-mode) voucher can always change it (owner,
  // 2026-11-03) — its lines' numbers follow, and Update saves the new type.
  const modeLocked = !isEditMode && (Boolean(openVoucher) || entries.length > 0);
  const handleModeChange = async (next) => {
    if (modeLocked || next === mode) return;
    const wasCash = mode === 'cash';
    setMode(next);
    setEntry((e) => ({ ...e, chequeNo: '' }));
    if (!isEditMode || entries.length === 0) return;
    // The lines carry the old type's numbers — a cash serial isn't a cheque
    // number, nor the other way round.
    if (next === 'cash') {
      try {
        const j = await fetch(`${API}/cash-serial/next?entityType=${entityType}`).then((r) => r.json());
        const start = Number(j?.data?.nextSerial) || 1;
        setEntries((es) => es.map((e, i) => ({ ...e, chequeNo: String(start + i).padStart(2, '0') })));
        setCashSerial(start + entries.length);
      } catch {
        toast.error('Could not load the cash serial — try again');
      }
    } else if (wasCash) {
      setEntries((es) => es.map((e) => ({ ...e, chequeNo: '' })));
      toast(`Choose the Bank Account, and edit each line to enter the ${next === 'cheque' ? 'Cheque #' : 'Reference #'}`, { icon: 'ℹ️' });
    }
  };

  const resetSurgeryState = () => {
    setIsSurgeryAcc(false);
    setSurgeryCategories([]); setSurgeryCategoryId(''); setSurgeryHeadIdForFetch(null);
    setAdmissionQuery(''); setAdmissionResults([]); setAdmissionSearchOpen(false); setSelectedAdmissions([]);
    setIsIpdConsultantAcc(false);
  };

  // Changing an Account Allocation level empties everything under it (server
  // finding, 2026-12-21): the Payee row — its head chip, list, search text —
  // and what a payee popup put on the line: slips, IPD fee items, GRNs,
  // utility bills, maintenance jobs, salary, and the amount it locked. Before
  // this a switch from OPD to IPD kept the old head's chip and list, the box
  // still showed the old name, and the line still carried the old doctor's
  // slips — which a save would have marked paid under the new head.
  // An amount typed by hand (not locked) stays.
  const resetPayeeRow = () => {
    setLinkedPayees([]); setLinkedHeadName(''); setLinkedHeadType(''); setPayeeSearch(''); setPayeeListOpen(false);
  };
  const clearPayeeLinks = (e) => ({
    payeeName: '', visitIds: [], grnIds: [], maintenanceIds: [], consultantFeeItemIds: [], utilityBillIds: [],
    salaryEmpCode: '', salaryMonth: '', salaryYear: '', admissionAmounts: undefined, admissionBook: undefined,
    ...(e.amountLocked ? { amount: '', amountLocked: false } : {}),
  });

  const handleMainGlChange = async (v) => {
    resetPayeeRow();
    setEntry((e) => ({ ...e, ...clearPayeeLinks(e), mainGlId: v, subGlId: '', mainAccountId: '', subAccountId: '', accountCode: '', accountName: '', admissionNo: '' }));
    setSubGLs([]); setMainAccs([]); setSubAccs([]); setIsInventoryAcc(false); resetSurgeryState();
    if (!v) return;
    const r = await fetch(`${API}/sub-gl?entityType=${entityType}&mainGlId=${v}`);
    const j = await r.json();
    setSubGLs(Array.isArray(j?.data) ? j.data : []);
  };

  const handleSubGlChange = async (v) => {
    resetPayeeRow();
    setEntry((e) => ({ ...e, ...clearPayeeLinks(e), subGlId: v, mainAccountId: '', subAccountId: '', accountCode: '', accountName: '', admissionNo: '' }));
    setMainAccs([]); setSubAccs([]); setIsInventoryAcc(false); resetSurgeryState();
    if (!v) return;
    const r = await fetch(`${API}/main-account?entityType=${entityType}&subGlId=${v}`);
    const j = await r.json();
    setMainAccs(Array.isArray(j?.data) ? j.data : []);
  };

  const handleMainAccChange = async (v) => {
    setSubAccs([]);
    setIsInventoryAcc(false);
    resetSurgeryState();
    resetPayeeRow();
    if (!v) { setEntry((e) => ({ ...e, ...clearPayeeLinks(e), mainAccountId: '', subAccountId: '', accountCode: '', accountName: '', admissionNo: '' })); return; }
    const acc = mainAccs.find((a) => String(a.id) === v);
    setEntry((e) => ({ ...e, ...clearPayeeLinks(e), mainAccountId: v, subAccountId: '', accountCode: acc?.code || '', accountName: acc?.name || '', admissionNo: '' }));

    // Check if this main account has an inventory head linked
    try {
      const invR = await fetch(`${API}/linked/inventory-head-for-main-account?mainAccountId=${v}`);
      const invJ = await invR.json();
      const invHead = invJ?.data;

      if (invHead?.id) {
        // Sub Account stays real inventory items only. Any Custom Heads
        // linked to this Inventory Head (see getInventoryItemsForHead) feed
        // the separate Payee picker instead — same UI every other linked
        // head type already uses — not mixed into the Sub Account list.
        setIsInventoryAcc(true);
        const iR = await fetch(`${API}/linked/inventory-items-for-head?headId=${invHead.id}`);
        const iJ = await iR.json();
        const merged = Array.isArray(iJ?.data) ? iJ.data : [];
        setSubAccs(merged.filter((m) => m.kind === 'item'));
        const payeeRows = merged.filter((m) => m.kind === 'payee');
        setLinkedPayees(payeeRows);
        setLinkedHeadName(payeeRows.length ? invHead.name : '');
        setLinkedHeadType(payeeRows.length ? 'inventory-custom' : '');
        return;
      }
    } catch { /* inventory check failed — fall through to regular sub accounts */ }

    // Check if this main account has a Surgery/Anesthesia head linked — Sub
    // Account becomes an admission-number picker; the payee list only loads
    // once the user picks WHICH role (Surgeon/Anaesthetic/etc) this specific
    // payment is for, so Surgery payments never show Anesthesia doctors and
    // vice versa even though both roles share the same head/Sub GL.
    try {
      const surgR = await fetch(`${API}/linked/surgery-head-for-main-account?mainAccountId=${v}`);
      const surgJ = await surgR.json();
      const surgHead = surgJ?.data;

      if (surgHead?.id) {
        setIsSurgeryAcc(true);
        setSurgeryHeadIdForFetch(surgHead.id);
        setLinkedHeadName(surgHead.name);
        setLinkedHeadType('surgery');
        const cats = (surgHead.staffCategoryLinks || []).map((l) => l.staffCategory);
        setSurgeryCategories(cats);
        // Show recent admissions immediately so the picker isn't empty —
        // entityType narrows to this book's Cash (non-corporate) or Panel
        // (corporate) files only, same split GRN/Doctor payments already use.
        fetch(`${CLINIC_API}/admission/adjustment/search?q=&entityType=${admissionBookParam}&includeDischarged=1`)
          .then((r) => r.json())
          .then((j) => setAdmissionResults(oldestFirst(j?.data)))
          .catch((err) => toast.error(err?.message || 'Failed to load admissions'));
        // Only one role linked — no need to make the user pick, load it directly
        if (cats.length === 1) {
          setSurgeryCategoryId(String(cats[0].id));
          const pR = await fetch(`${API}/linked/surgery-payees?headId=${surgHead.id}&staffCategoryId=${cats[0].id}`);
          const pJ = await pR.json();
          setLinkedPayees(Array.isArray(pJ?.data) ? pJ.data : []);
        }
        return;
      }
    } catch { /* surgery check failed — fall through to regular sub accounts */ }

    // Check if this main account has an IPD Consultant Fee head linked
    try {
      const ipdR = await fetch(`${API}/linked/ipd-consultant-head-for-main-account?mainAccountId=${v}`);
      const ipdJ = await ipdR.json();
      const ipdHead = ipdJ?.data;

      if (ipdHead?.id) {
        setIsIpdConsultantAcc(true);
        setLinkedHeadName(ipdHead.name);
        setLinkedHeadType('ipd-consultant');
        const pR = await fetch(`${API}/linked/surgery-payees?headId=${ipdHead.id}`);
        const pJ = await pR.json();
        setLinkedPayees(Array.isArray(pJ?.data) ? pJ.data : []);
        return;
      }
    } catch { /* ipd-consultant check failed — fall through to regular sub accounts */ }

    // Load regular sub accounts
    try {
      const r = await fetch(`${API}/sub-account?entityType=${entityType}&mainAccountId=${v}`);
      const j = await r.json();
      setSubAccs(Array.isArray(j?.data) ? j.data : []);
    } catch { setSubAccs([]); }
  };

  const handleSurgeryCategorySelect = async (catId) => {
    setSurgeryCategoryId(String(catId));
    setEntry((f) => ({ ...f, payeeName: '' }));
    setPayeeSearch('');
    if (!surgeryHeadIdForFetch) return;
    const pR = await fetch(`${API}/linked/surgery-payees?headId=${surgeryHeadIdForFetch}&staffCategoryId=${catId}`);
    const pJ = await pR.json();
    setLinkedPayees(Array.isArray(pJ?.data) ? pJ.data : []);
  };

  const handleAdmissionQueryChange = (val) => {
    setAdmissionQuery(val);
    setAdmissionSearchOpen(true);
    clearTimeout(admissionSearchTimer.current);
    admissionSearchTimer.current = setTimeout(async () => {
      try {
        const r = await fetch(`${CLINIC_API}/admission/adjustment/search?q=${encodeURIComponent(val)}&entityType=${admissionBookParam}&includeDischarged=1`);
        const j = await r.json();
        setAdmissionResults(oldestFirst(j?.data));
      } catch { setAdmissionResults([]); }
    }, 300);
  };

  const handleAdmissionSelect = (row) => {
    const panel = row.patientCategory === 'panel';
    if (selectedAdmissions.some((a) => a.panel !== panel)) {
      toast.error('Cash and Panel files cannot be in one payment — make separate payments');
      return;
    }
    setSelectedAdmissions((prev) =>
      prev.some((a) => a.admissionNo === row.admissionNo)
        ? prev // already picked — ignore duplicate click
        : [...prev, { admissionNo: row.admissionNo, patientName: row.patientName, panel, amount: '' }].sort(byAdmissionNo)
    );
    setEntry((e) => ({ ...e, accountName: mainAccs.find((a) => String(a.id) === String(e.mainAccountId))?.name || e.accountName }));
    setAdmissionQuery('');
    setAdmissionSearchOpen(false);
  };

  const handleAdmissionRemove = (admissionNo) => {
    setSelectedAdmissions((prev) => prev.filter((a) => a.admissionNo !== admissionNo));
  };

  const handleAdmissionAmount = (admissionNo, amount) => {
    setSelectedAdmissions((prev) => prev.map((a) => (a.admissionNo === admissionNo ? { ...a, amount } : a)));
  };
  const multiFile = selectedAdmissions.length > 1;

  // Keep entry.admissionNo (the field actually persisted/validated/used in
  // narration) as a comma-joined string of whatever's currently picked.
  // admissionBook ('panel' | 'cash' | '') rides along so the save buttons can
  // check it (never sent to the backend).
  useEffect(() => {
    setEntry((e) => {
      const joined = selectedAdmissions.map((a) => a.admissionNo).join(', ');
      const book = selectedAdmissions.length ? (selectedAdmissions[0].panel ? 'panel' : 'cash') : '';
      if (selectedAdmissions.length > 1) {
        const admissionAmounts = Object.fromEntries(selectedAdmissions.map((a) => [a.admissionNo, Number(a.amount) || 0]));
        const sum = Object.values(admissionAmounts).reduce((t, a) => t + a, 0);
        return { ...e, admissionNo: joined, admissionBook: book, admissionAmounts, amount: sum ? String(sum) : '' };
      }
      const next = { ...e, admissionNo: joined, admissionBook: book, admissionAmounts: null };
      // Back to one file after a split: its own amount becomes the line's.
      if (e.admissionAmounts && selectedAdmissions.length === 1) next.amount = selectedAdmissions[0].amount || e.amount;
      return e.admissionNo === joined && e.admissionBook === book && !e.admissionAmounts ? e : next;
    });
  }, [selectedAdmissions]);

  const handleSubAccChange = async (v) => {
    if (isInventoryAcc) {
      // subAccs here is real inventory items only (see handleMainAccChange)
      // — picking one just fills Account Name/Code. Payee stays whatever's
      // already loaded from this head's linked Custom Heads (if any),
      // untouched by which item gets picked.
      const sub = subAccs.find((s) => String(s.id) === v);
      setEntry((e) => ({
        ...e,
        subAccountId: v,
        accountCode: sub?.code || e.accountCode,
        accountName: sub?.name || e.accountName,
      }));
      return;
    }

    resetPayeeRow();

    const sub = subAccs.find((s) => String(s.id) === v);
    setEntry((e) => ({
      ...e,
      ...clearPayeeLinks(e),
      subAccountId: v,
      accountCode: sub?.code || e.accountCode,
      accountName: sub?.name || e.accountName,
    }));
    if (!v) return;
    const r = await fetch(`${API}/payee-entries/by-sub-account?subAccountId=${v}&entityType=${entityType}`);
    const j = await r.json();
    if (j?.data) {
      setLinkedPayees(j.data.entries || []);
      setLinkedHeadName(j.data.headName || '');
      setLinkedHeadType(j.data.type || '');
    }
  };

  // Entries already added to the table have no inline-edit — this loads one
  // back into the draft form (and repopulates its GL→SubGL→MainAccount cascade
  // so the selects show it correctly) and removes it from the list; the user
  // corrects it and hits Confirm to re-add, same as adding any other entry.
  const handleEditEntry = async (idx) => {
    const e = entries[idx];
    if (isEditMode) editingLineIdRef.current = e?.id ?? null;
    // A line already saved by Confirm is taken off the voucher (and its
    // items unpaid) first; the user corrects it and Confirms again.
    if (e?._entryId && !isEditMode) {
      const okRemove = await removeSavedLine(idx, { silent: true });
      if (!okRemove) return;
    } else {
      setEntries((es) => es.filter((_, i) => i !== idx));
    }
    setEntry({ ...e });
    setSubGLs([]); setMainAccs([]); setSubAccs([]); setIsInventoryAcc(false);
    resetSurgeryState();
    // Patient names aren't stored on the entry itself — re-editing shows just
    // the admission numbers as chips (still fully removable/re-searchable).
    setSelectedAdmissions(
      e.admissionNo ? e.admissionNo.split(',').map((s) => s.trim()).filter(Boolean).map((no) => ({ admissionNo: no, patientName: '', amount: e.admissionAmounts?.[no] != null ? String(e.admissionAmounts[no]) : '' })).sort(byAdmissionNo) : []
    );
    setLinkedPayees([]); setLinkedHeadName(''); setLinkedHeadType(''); setPayeeSearch('');

    if (e.mainGlId) {
      const r1 = await fetch(`${API}/sub-gl?entityType=${entityType}&mainGlId=${e.mainGlId}`);
      const j1 = await r1.json();
      setSubGLs(Array.isArray(j1?.data) ? j1.data : []);
    }
    if (e.subGlId) {
      const r2 = await fetch(`${API}/main-account?entityType=${entityType}&subGlId=${e.subGlId}`);
      const j2 = await r2.json();
      setMainAccs(Array.isArray(j2?.data) ? j2.data : []);
    }
    if (e.mainAccountId) {
      const invR = await fetch(`${API}/linked/inventory-head-for-main-account?mainAccountId=${e.mainAccountId}`);
      const invJ = await invR.json();
      const invHead = invJ?.data;
      if (invHead?.id) {
        setIsInventoryAcc(true);
        const iR = await fetch(`${API}/linked/inventory-items-for-head?headId=${invHead.id}`);
        const iJ = await iR.json();
        const merged = Array.isArray(iJ?.data) ? iJ.data : [];
        setSubAccs(merged.filter((m) => m.kind === 'item'));
        const payeeRows = merged.filter((m) => m.kind === 'payee');
        setLinkedPayees(payeeRows);
        setLinkedHeadName(payeeRows.length ? invHead.name : '');
        setLinkedHeadType(payeeRows.length ? 'inventory-custom' : '');
        return;
      }

      const surgR = await fetch(`${API}/linked/surgery-head-for-main-account?mainAccountId=${e.mainAccountId}`);
      const surgJ = await surgR.json();
      const surgHead = surgJ?.data;
      if (surgHead?.id) {
        setIsSurgeryAcc(true);
        setSurgeryHeadIdForFetch(surgHead.id);
        setLinkedHeadName(surgHead.name);
        setLinkedHeadType('surgery');
        const cats = (surgHead.staffCategoryLinks || []).map((l) => l.staffCategory);
        setSurgeryCategories(cats);
        // Figure out which role this saved payee belongs to so the category
        // selector re-opens already on the right choice instead of blank.
        const pAllR = await fetch(`${API}/linked/surgery-payees?headId=${surgHead.id}`);
        const pAllJ = await pAllR.json();
        const allPayees = Array.isArray(pAllJ?.data) ? pAllJ.data : [];
        const matched = allPayees.find((p) => p.name === e.payeeName);
        const matchedCat = matched ? cats.find((c) => c.name === matched.categoryName) : null;
        if (matchedCat) {
          setSurgeryCategoryId(String(matchedCat.id));
          setLinkedPayees(allPayees.filter((p) => p.categoryName === matchedCat.name));
        } else if (cats.length === 1) {
          setSurgeryCategoryId(String(cats[0].id));
          setLinkedPayees(allPayees);
        }
        return;
      }

      const ipdR = await fetch(`${API}/linked/ipd-consultant-head-for-main-account?mainAccountId=${e.mainAccountId}`);
      const ipdJ = await ipdR.json();
      const ipdHead = ipdJ?.data;
      if (ipdHead?.id) {
        setIsIpdConsultantAcc(true);
        setLinkedHeadName(ipdHead.name);
        setLinkedHeadType('ipd-consultant');
        const pR = await fetch(`${API}/linked/surgery-payees?headId=${ipdHead.id}`);
        const pJ = await pR.json();
        setLinkedPayees(Array.isArray(pJ?.data) ? pJ.data : []);
        return;
      }

      const r3 = await fetch(`${API}/sub-account?entityType=${entityType}&mainAccountId=${e.mainAccountId}`);
      const j3 = await r3.json();
      setSubAccs(Array.isArray(j3?.data) ? j3.data : []);
    }
  };

  // Which month the Employee payee list is actually checking "paid?" against
  // — normally last calendar month, but pinned to the oldest unpaid month
  // while the global salary lock is active (see getSalaryCeilingMonth on the
  // backend). The modal must pay out the SAME month the list filtered on,
  // or a locked (backlogged) employee would get paid for the wrong month.
  const fetchSalaryCeiling = async () => {
    const r = await fetch(`${API}/salary-lock-status`);
    const j = await r.json();
    return j?.data || { month: '', year: '', monthName: '' };
  };

  const openSalaryModal = async (payee) => {
    setEntry((f) => ({ ...f, payeeName: payee.name }));
    setPayeeSearch(payee.name);
    const { month, year, monthName, locked } = await fetchSalaryCeiling();
    setSalaryModal({ empName: payee.name, empCode: payee.code, month, year, monthName, locked, rows: null, savedAt: null });
    setModalLoading(true);
    try {
      const r = await fetch(
        `${API_BASE_URL}/api/payslip-snapshot?empCode=${encodeURIComponent(payee.code)}&month=${month}&year=${year}`
      );
      const j = await r.json();
      setSalaryModal((prev) => ({ ...prev, rows: j?.data?.rows || null, netSalary: j?.data?.netSalary ?? null, savedAt: j?.data?.savedAt || null }));
    } catch {
      setSalaryModal((prev) => ({ ...prev, rows: null }));
    } finally {
      setModalLoading(false);
    }
  };

  const openGrnModal = async (payee) => {
    setEntry((f) => ({ ...f, payeeName: payee.name }));
    setPayeeSearch(payee.name);
    setCheckedGrns({});
    setCheckedMaint({});
    setGrnModal({ supplierName: payee.name, grns: null, maint: [] });
    setGrnLoading(true);
    try {
      // GRNs + (Non-Corporate) Inventory Maintenance jobs back from repair
      // with an Actual Cost — both are this supplier's payables.
      const [r, mr] = await Promise.all([
        fetch(`${API}/supplier-grns?supplierId=${payee.id}&entityType=${entityType}`),
        fetch(`${API}/supplier-maintenance?supplierId=${payee.id}&entityType=${entityType}`),
      ]);
      const [j, mj] = await Promise.all([r.json(), mr.json().catch(() => ({}))]);
      setGrnModal((prev) => ({ ...prev, grns: groupGrnDeliveries(j?.data), maint: Array.isArray(mj?.data) ? mj.data : [] }));
    } catch {
      setGrnModal((prev) => ({ ...prev, grns: [], maint: [] }));
    } finally {
      setGrnLoading(false);
    }
  };

  const grnCheckedTotal = (grnModal?.grns
    ? grnModal.grns.filter((g) => checkedGrns[g.id]).reduce((s, g) => s + Number(g.totalAmount), 0)
    : 0) + (grnModal?.maint || []).filter((m) => checkedMaint[m.id]).reduce((s, m) => s + Number(m.actualCost || 0), 0);

  const openConsultantModal = async (payee) => {
    setEntry((f) => ({ ...f, payeeName: payee.name }));
    setPayeeSearch(payee.name);
    setCheckedVisits({});
    // adminExpense: the "ADMINSTRATIVE EXP" payee — same popup, but it lists
    // every slip's unpaid Administrative Expense (migration 109).
    setConsultantModal({ doctorName: payee.name, visits: null, adminExpense: Boolean(payee.adminExpense) });
    setConsultantLoading(true);
    try {
      const q = new URLSearchParams({ doctorName: payee.name });
      // Each book lists its own slips: Corporate = panel only (owner, 2026-12-16).
      if (entityType) q.set('entityType', entityType);
      if (cvDateFrom) q.set('dateFrom', cvDateFrom);
      if (cvDateTo)   q.set('dateTo',   cvDateTo);
      const r = await fetch(`${API}/consultant-visits?${q}`);
      const j = await r.json();
      setConsultantModal((prev) => ({ ...prev, visits: j?.data || [] }));
    } catch {
      setConsultantModal((prev) => ({ ...prev, visits: [] }));
    } finally {
      setConsultantLoading(false);
    }
  };

  const fetchConsultantVisits = async () => {
    if (!consultantModal) return;
    setConsultantLoading(true);
    try {
      const q = new URLSearchParams({ doctorName: consultantModal.doctorName });
      if (entityType) q.set('entityType', entityType);
      if (cvDateFrom) q.set('dateFrom', cvDateFrom);
      if (cvDateTo)   q.set('dateTo',   cvDateTo);
      const r = await fetch(`${API}/consultant-visits?${q}`);
      const j = await r.json();
      setConsultantModal((prev) => ({ ...prev, visits: j?.data || [] }));
      setCheckedVisits({});
    } catch {
      setConsultantModal((prev) => ({ ...prev, visits: [] }));
    } finally {
      setConsultantLoading(false);
    }
  };

  const cvCheckedTotal = consultantModal?.visits
    ? consultantModal.visits.filter((v) => checkedVisits[v.id]).reduce((s, v) => s + Number(v.payableAmount ?? v.received ?? 0), 0)
    : 0;

  // IPD Consultant Fee — same date-filtered-checklist UX as the Patient
  // Visits consultant modal above, sourced from that doctor's own unpaid
  // Final Bill Const Fee rows instead (see getPendingConsultantFees).
  // Admission From / To as typed (numbers only; either may be blank).
  const pendingFeesQuery = (doctorId) => {
    const q = new URLSearchParams({ doctorId, entityType });
    if (pfAdmFrom.trim()) q.set('admFrom', pfAdmFrom.trim());
    if (pfAdmTo.trim())   q.set('admTo', pfAdmTo.trim());
    return q;
  };
  const admRangeError = () => {
    const f = pfAdmFrom.trim(), t = pfAdmTo.trim();
    if ((f && !/^\d+$/.test(f)) || (t && !/^\d+$/.test(t))) return 'Enter numbers only in Admission #';
    if (f && t && Number(f) > Number(t)) return 'Admission From must be lower than Admission To';
    return '';
  };

  const openPendingFeesModal = async (payee) => {
    setEntry((f) => ({ ...f, payeeName: payee.name }));
    setPayeeSearch(payee.name);
    setCheckedFees({});
    setPendingFeesModal({ doctorName: payee.name, doctorId: payee.id, fees: null });
    setPendingFeesLoading(true);
    try {
      const r = await fetch(`${API}/linked/pending-consultant-fees?${pendingFeesQuery(payee.id)}`);
      const j = await r.json();
      if (!r.ok) toast.error(j?.message || 'Could not load the pending fees');
      setPendingFeesModal((prev) => ({ ...prev, fees: feesByAdmissionNo(j?.data) }));
    } catch {
      setPendingFeesModal((prev) => ({ ...prev, fees: [] }));
    } finally {
      setPendingFeesLoading(false);
    }
  };

  const fetchPendingFees = async () => {
    if (!pendingFeesModal) return;
    const bad = admRangeError();
    if (bad) { toast.error(bad); return; }
    setPendingFeesLoading(true);
    try {
      const r = await fetch(`${API}/linked/pending-consultant-fees?${pendingFeesQuery(pendingFeesModal.doctorId)}`);
      const j = await r.json();
      if (!r.ok) { toast.error(j?.message || 'Could not load the pending fees'); return; }
      setPendingFeesModal((prev) => ({ ...prev, fees: feesByAdmissionNo(j?.data) }));
      setCheckedFees({});
    } catch {
      setPendingFeesModal((prev) => ({ ...prev, fees: [] }));
    } finally {
      setPendingFeesLoading(false);
    }
  };

  const pfCheckedTotal = pendingFeesModal?.fees
    ? Math.round(pendingFeesModal.fees.filter((f) => checkedFees[f.id]).reduce((s, f) => s + Number(f.amount || 0), 0))
    : 0;

  // Utility provider payee (k-electric / ssgc / ptcl) — show that category's
  // meters/lines as a checklist so an unpaid Actual Bill's amount can be
  // pulled straight into the voucher entry, per meter (803, 804, 805 ...).
  const openUtilBillModal = async (payee) => {
    setEntry((f) => ({ ...f, payeeName: payee.name }));
    setPayeeSearch(payee.name);
    setCheckedUtilBills({});
    const utilKey = matchUtility(payee.name);
    setUtilBillModal({ providerName: payee.name, utility: utilKey, meters: null });
    setUtilBillLoading(true);
    try {
      const r = await fetch(`${UTIL_API}/last-bill-summary`);
      const j = await r.json();
      // Only bills not yet paid through a voucher (lastBill.isPaid).
      const meters = (Array.isArray(j?.data) ? j.data : []).filter((m) => m.utility === utilKey && m.lastBill && !m.lastBill.isPaid);
      setUtilBillModal((prev) => ({ ...prev, meters }));
    } catch {
      setUtilBillModal((prev) => ({ ...prev, meters: [] }));
    } finally {
      setUtilBillLoading(false);
    }
  };

  const utilBillCheckedTotal = utilBillModal?.meters
    ? utilBillModal.meters.filter((m) => checkedUtilBills[m.meterId]).reduce((s, m) => s + Number(m.lastBill.amount), 0)
    : 0;

  const upd = (field) => (ev) => setEntry((e) => ({ ...e, [field]: ev.target.value }));

  // Save all confirmed table entries as drafts (not the current form entry).
  // Flow: fill form → Confirm → table mein aaya → Save as Draft → sab drafts save
  // `panel` — Clinic "Panel Payment" button: the same lines go to the Panel
  // (corporate) Pending Draft instead of Cash; the backend re-points them at
  // the Panel book's same-named heads, and they post only on that page's
  // "Post Now" (Day Close posts Cash drafts only).
  const handleSaveDraft = async (withPrint = false, panel = false) => {
    // Confirm now saves straight into a voucher, so a draft is made from the
    // line currently filled in the form (or, in older flows, from unsaved
    // lines still waiting in the table).
    let snapshot = entries.filter((e) => !e._entryId);
    if (snapshot.length === 0) {
      if (!entry.mainGlId || !entry.subGlId || !entry.mainAccountId) { toast.error('Choose the GL / Account first'); return; }
      if (!entry.amount || !(Number(entry.amount) > 0)) { toast.error('Enter the amount'); return; }
      const linkMsg = linkMissingMessage();
      if (linkMsg) { toast.error(linkMsg); return; }
      if (!(await confirmUnlinkedSupplier())) return;
      const mainGl  = mainGLs.find((g) => String(g.id) === String(entry.mainGlId));
      const subGl   = subGLs.find((g)  => String(g.id) === String(entry.subGlId));
      const mainAcc = mainAccs.find((a) => String(a.id) === String(entry.mainAccountId));
      const subAcc  = subAccs.find((a)  => String(a.id) === String(entry.subAccountId));
      snapshot = [{
        ...entry,
        chequeNo: mode === 'cash' ? String(cashSerial).padStart(2, '0') : entry.chequeNo,
        mainGlName: mainGl?.name || '', subGlName: subGl?.name || '',
        mainAccountName: mainAcc?.name || entry.accountName || '',
        subAccountName: subAcc?.name || entry.payeeName || '',
      }];
    }
    // A line paid against a file goes the file's way: Panel file → Panel
    // Payment only, Cash file → Cash only. Lines with no file: user's choice.
    const books = new Set(snapshot.map((e) => e.admissionBook).filter(Boolean));
    if (books.size > 1) { toast.error('Lines for Cash and Panel files cannot be saved together — save them separately'); return; }
    if (books.has('panel') && !panel) {
      toast.error(panelAllowed
        ? 'This is a panel file — save it with the "Panel Payment" button'
        : 'This is a panel file — you may not pay panel files. Get the "General Payment — Panel" permission from the Super Admin');
      return;
    }
    if (panel && !panelAllowed) { toast.error('You may not make Panel Payments — get the "General Payment — Panel" permission from the Super Admin'); return; }
    if (books.has('cash') && panel) { toast.error('This is a cash file — save it with the Cash "Save as Draft & Print"'); return; }
    // Print window opened now (still inside the click / confirm-dialog
    // gesture), before the save's awaits — popup blockers.
    const printWin = withPrint ? openPrintWindow('width=1000,height=800') : null;
    setSavingDraft(true);
    try {
      const draftBook = panel ? 'corporate' : entityType;
      // Cash Serial runs per book — a Panel line takes the Panel book's next
      // serial, not the Cash one the form showed.
      if (panel && mode === 'cash') {
        // No proper reply → stop with the error; never fall back to serial 1.
        let sr = null;
        let ok = false;
        try {
          const r = await fetch(`${API}/cash-serial/next?entityType=corporate`);
          ok = r.ok;
          sr = await r.json().catch(() => null);
        } catch {
          throw new Error('Panel Cash Serial not found — cannot reach the server');
        }
        if (!ok) throw new Error(sr?.message || 'Panel Cash Serial not found');
        const next = Number(sr?.data?.nextSerial);
        if (!Number.isInteger(next) || next < 1) throw new Error('Panel Cash Serial not found — try again');
        snapshot = snapshot.map((e, i) => ({ ...e, chequeNo: String(next + i).padStart(2, '0') }));
      }
      for (const e of snapshot) {
        const r = await fetch(`${API}/expense-drafts?entityType=${draftBook}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode, bankId: selectedBankId || null,
            date, // backdated Date field on the form — draft posts under THIS day (see saveDraftExpenseEntry), not always today
            mainGlId:      e.mainGlId,      mainGlName:    e.mainGlName    || '',
            subGlId:       e.subGlId,       subGlName:     e.subGlName     || '',
            mainAccountId: e.mainAccountId, accountCode:   e.accountCode   || '',
            accountName:   e.accountName   || '',
            subAccountId:  e.subAccountId  || null,
            subAccountName: e.subAccountName || null,
            payeeName:     e.payeeName     || null,
            amount:        e.amount,
            chequeNo:      e.chequeNo      || null,
            chequeDate:    e.chequeDate    || null,
            chequeType:    e.chequeType    || null,
            particulars:   e.particulars   || null,
            admissionNo:   e.admissionNo   || null, // posted onto the voucher line → Discharge and Refund
            admissionAmounts: e.admissionAmounts || null,
            grnIds:        Array.isArray(e.grnIds) ? e.grnIds : [],
            visitIds:      Array.isArray(e.visitIds) ? e.visitIds : [],
            consultantFeeItemIds: Array.isArray(e.consultantFeeItemIds) ? e.consultantFeeItemIds : [],
            salaryEmpCode: e.salaryEmpCode || null,
            salaryMonth:   e.salaryMonth   || null,
            salaryYear:    e.salaryYear    || null,
            createdByUserId: user?.id != null ? String(user.id) : null,
            createdByName:   user?.name || user?.username || user?.email || null,
          }),
        });
        const j = await r.json();
        if (!r.ok) throw new Error(j?.message || 'Failed to save draft');
      }
      toast.success(panel
        ? `${snapshot.length} entr${snapshot.length > 1 ? 'ies' : 'y'} saved to the Panel draft — posts with "Post Now" in Corporate Pending Drafts`
        : `${snapshot.length} entr${snapshot.length > 1 ? 'ies' : 'y'} saved to the draft — Accounts posts it from Pending Drafts`);
      setEntries([]);
      setEntry(emptyEntry());
      setSubGLs([]); setMainAccs([]); setSubAccs([]);
      setLinkedPayees([]); setLinkedHeadName(''); setLinkedHeadType(''); setPayeeSearch('');
      if (withPrint) {
        try {
          // One Payment Slip per line (same slip as the row's Print button),
          // each on its own page.
          printEntrySlips({ entries: snapshot, voucherDate: date || todayStr(), printBy: user?.name || 'Accountant', targetWindow: printWin, panel });
        } catch {
          toast.error('Draft saved, but the print popup was blocked — allow popups in the browser');
        }
      }
    } catch (err) {
      if (!printWin?.filled) printWin?.close();
      toast.error(err.message);
    } finally {
      setSavingDraft(false);
    }
  };

  // Heads whose amount must come from their popup (so the paid item gets
  // recorded and disappears from the list) — typing an amount by hand would
  // pay without marking anything paid.
  const linkMissingMessage = () => {
    if (linkedHeadType === 'employee' && !entry.salaryEmpCode) return 'Salary: choose the employee and fill the amount from Salary Verification';
    if (linkedHeadType === 'doctor' && !(entry.visitIds || []).length) return 'Doctor: pick visits in the visits popup to fill the amount';
    if (linkedHeadType === 'ipd-consultant' && !(entry.consultantFeeItemIds || []).length) return 'IPD Consultant: pick items in the pending fees popup to fill the amount';
    if (linkedHeadType === 'manual' && linkedHeadName.toLowerCase().includes('utility') && matchUtility(entry.payeeName || '') && !(entry.utilityBillIds || []).length) {
      return 'Utility: pick a bill in the bill popup to fill the amount';
    }
    return null;
  };

  // Supplier lines may also be paid by hand (owner's decision 2026-10-13) —
  // an amount typed without picking a GRN / Maintenance from the popup is
  // allowed after a yes, since nothing gets marked paid and those GRNs stay
  // due. Returns false if the user backs out.
  const confirmUnlinkedSupplier = async () => {
    if (linkedHeadType !== 'vendor' || (entry.grnIds || []).length || (entry.maintenanceIds || []).length) return true;
    return confirmDialog({
      title: 'Manual supplier payment?',
      message: `${entry.payeeName || 'Supplier'} — ${Number(entry.amount || 0).toLocaleString()}: this payment is not linked to any GRN / Maintenance, so that supplier's GRNs stay unpaid (they keep showing in the popup). Save anyway?`,
      confirmLabel: 'Yes, save',
    });
  };

  const handleAddEntry = async () => {
    if (confirming) return;
    if (!entry.mainGlId)      { toast.error('Select Main GL'); return; }
    if (!entry.subGlId)       { toast.error('Select Sub GL'); return; }
    if (!entry.mainAccountId) { toast.error('Select Main Account'); return; }
    if (isSurgeryAcc && !entry.admissionNo) { toast.error('Select an Admission'); return; }
    if (isSurgeryAcc && multiFile) {
      const blank = selectedAdmissions.find((a) => !(Number(a.amount) > 0));
      if (blank) { toast.error(`Enter the amount for file ${blank.admissionNo}`); return; }
    }
    // Every line needs the person paid — the slip's Received By and the
    // Particulars come from it (owner, 2026-12-30: a General Payment slip
    // printed with both blank). The server refuses it too.
    if (!String(entry.payeeName || '').trim()) {
      toast.error(isSurgeryAcc && !surgeryCategoryId ? 'Select Surgeon / Anaesthetic, then the Payee' : 'Select the Payee');
      return;
    }
    // One doctor once per admission file (server request, 2026-12-30): stop a
    // second line for the same doctor + file here, before anything is saved —
    // General Payment saves its lines one by one, so the server refusing the
    // second would leave the list half saved.
    const myFiles = filesOf(entry.admissionNo);
    if (myFiles.length) {
      const pk = payeeKeyOf(entry.payeeName);
      const twice = entries.find((x) => payeeKeyOf(x.payeeName) === pk && filesOf(x.admissionNo).some((no) => myFiles.includes(no)));
      if (twice) {
        const no = filesOf(twice.admissionNo).find((n) => myFiles.includes(n));
        toast.error(`${String(entry.payeeName).trim()} for file ${no} is already in this list`);
        return;
      }
    }
    // Minus amounts are allowed (refund / correction lines) — only blank,
    // non-numbers and 0 are refused here; lines tied to a GRN / salary / fee /
    // utility / maintenance always come from their popup as a plus amount.
    if (entry.amount === '' || entry.amount == null || isNaN(Number(entry.amount)) || Number(entry.amount) === 0) { toast.error('Enter the amount (minus is allowed, not 0)'); return; }
    if (isBank && !selectedBankId) { toast.error('Select a Bank Account'); return; }
    if (isCheque && !entry.chequeNo.trim()) { toast.error('Enter cheque number'); return; }

    const serial = mode === 'cash'
      ? String(cashSerial).padStart(2, '0')
      : entry.chequeNo;

    const mainGl  = mainGLs.find((g) => String(g.id) === String(entry.mainGlId));
    const subGl   = subGLs.find((g)  => String(g.id) === String(entry.subGlId));
    const mainAcc = mainAccs.find((a) => String(a.id) === String(entry.mainAccountId));
    const subAcc  = subAccs.find((a)  => String(a.id) === String(entry.subAccountId));

    const line = {
      ...entry,
      chequeNo: serial,
      mainGlName:      mainGl?.name  || '',
      subGlName:       subGl?.name   || '',
      mainAccountName: mainAcc?.name || entry.accountName || '',
      subAccountName:  subAcc?.name || (entry.admissionNo ? `Admission #${entry.admissionNo}` : '') || entry.payeeName || '',
    };

    if (isEditMode || isClinic) {
      // Editing an existing voucher, or Clinic General Payment (draft flow):
      // lines collect in the table — "Update & Print" / "Save as Draft &
      // Print" saves them all together.
      if (isClinic && !isEditMode) {
        const linkMsg = linkMissingMessage();
        if (linkMsg) { toast.error(linkMsg); return; }
        if (!(await confirmUnlinkedSupplier())) return;
      }
      // A corrected saved line keeps its id (Update then edits it in place,
      // its paid links intact); anything else goes in as a new line.
      const { id: _lineId, ...lineFields } = line;
      const keepId = isEditMode ? editingLineIdRef.current : null;
      editingLineIdRef.current = null;
      setEntries((es) => [...es, keepId != null ? { ...lineFields, id: keepId } : lineFields]);
    } else {
      const linkMsg = linkMissingMessage();
      if (linkMsg) { toast.error(linkMsg); return; }
      if (!(await confirmUnlinkedSupplier())) return;
      // Confirm = the line is saved on the server right now: the first one
      // creates the voucher (number allotted), later ones join it. The
      // server also refuses anything already paid / reserved in a draft.
      setConfirming(true);
      try {
        let res;
        if (!openVoucher) {
          res = await fetch(`${API}/voucher-expense`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entityType, mode, bankId: selectedBankId ? Number(selectedBankId) : null, voucherDate: date, entries: [line] }),
          });
        } else {
          res = await fetch(`${API}/voucher-expense/${openVoucher.id}/entries`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entry: line }),
          });
        }
        const json = await res.json();
        if (!res.ok || json?.ok === false) throw new Error(json?.message || 'Could not confirm');
        const v = json.data;
        const savedEntries = Array.isArray(v.entries) ? v.entries : [];
        const newEntryId = savedEntries.reduce((mx, e) => (e.id > mx ? e.id : mx), 0);
        if (!openVoucher) {
          setOpenVoucher({ id: v.id, voucherNo: v.voucherNo, createdAt: v.createdAt });
          toast.success(`Voucher ${v.voucherNo} made — line confirmed`);
        } else {
          toast.success(`Line added to ${openVoucher.voucherNo}`);
        }
        setEntries((es) => [...es, { ...line, _entryId: newEntryId }]);
      } catch (err) {
        toast.error(err.message);
        return;
      } finally {
        setConfirming(false);
      }
    }
    if (mode === 'cash') setCashSerial((s) => s + 1);

    // Next line: keep the Account Allocation (Main GL → Sub Account, their
    // dropdown options and the linked payee list) so another payee under the
    // same account is one pick away — only the payee and what belongs to it
    // (amount, particulars, linked GRN/visit/salary/utility/admission) clear.
    // Changing any allocation level still resets the levels below it as usual.
    setEntry((e) => ({
      ...emptyEntry(),
      mainGlId: e.mainGlId, subGlId: e.subGlId, mainAccountId: e.mainAccountId, subAccountId: e.subAccountId,
      accountCode: e.accountCode, accountName: e.accountName,
      chequeDate: e.chequeDate, chequeType: e.chequeType,
    }));
    if (isBank && selectedBankId) {
      fetch(`${API}/cheque-serials/next?bankAccountId=${selectedBankId}`)
        .then((r) => r.json())
        .then((j) => { if (j?.data?.nextSerial) setEntry((e) => ({ ...e, chequeNo: j.data.nextSerial })); });
    }
    // Surgery: the admission(s) belong to the line just confirmed; the
    // role (Surgeon/Anaesthetic) and its doctor list stay.
    setSelectedAdmissions([]); setAdmissionQuery(''); setAdmissionSearchOpen(false);
    setPayeeSearch(''); setPayeeListOpen(false);

    // Entry's in the list — if any pending GRNs are still uncovered, bring
    // the queue popup back so the next one can be picked straight away.
    const nowStaged = new Set([...stagedGrnIds, ...(entry.grnIds || [])]);
    if (pendingQueue.some((q) => !queueGrnIds(q).some((id) => nowStaged.has(id)))) setQueueModalOpen(true);
  };

  const total = entries.reduce((s, e) => s + Number(e.amount), 0);

  const handleDeleteVoucher = async () => {
    if (!editingVoucher?.id) return;
    setDeleting(true);
    try {
      await fetch(`${API}/voucher-expense/${editingVoucher.id}`, { method: 'DELETE' });
      toast.success(`Voucher ${editingVoucher.voucherNo} deleted`);
      navigate(-1);
    } catch (err) {
      toast.error('Delete failed: ' + (err.message || 'Unknown error'));
    } finally {
      setDeleting(false);
      setDeleteConfirmOpen(false);
    }
  };

  // Remove one confirmed (already saved) line before printing — the server
  // puts its paid items back to unpaid; removing the last line deletes the
  // voucher itself.
  const removeSavedLine = async (idx, { silent = false } = {}) => {
    const e = entries[idx];
    if (!e?._entryId || !openVoucher) { setEntries((es) => es.filter((_, i) => i !== idx)); return true; }
    try {
      const r = await fetch(`${API}/voucher-expense/${openVoucher.id}/entries/${e._entryId}`, { method: 'DELETE' });
      const j = await r.json();
      if (!r.ok || j?.ok === false) throw new Error(j?.message || 'Could not remove the line');
      setEntries((es) => es.filter((_, i) => i !== idx));
      if (j.data?.deleted) {
        setOpenVoucher(null);
        fetchNextVoucherNo(date);
        if (!silent) toast.success(`Last line removed — voucher ${j.data.voucherNo} deleted`);
      } else if (!silent) {
        toast.success('Line removed');
      }
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    }
  };

  const handleRemoveLine = async (idx) => {
    const e = entries[idx];
    if (e?._entryId) {
      const ok = await confirmDialog({
        title: 'Remove the line?',
        message: `${e.accountName || 'Line'} — ${Number(e.amount).toLocaleString()} will be removed from voucher ${openVoucher?.voucherNo || ''}, and its GRN/salary/fee becomes unpaid again.`,
        confirmLabel: 'Remove',
        danger: true,
      });
      if (!ok) return;
    }
    await removeSavedLine(idx);
  };

  const handlePrintOpenVoucher = () => {
    if (!openVoucher || entries.length === 0) return;
    try {
      printExpenseVoucher({ voucherNo: openVoucher.voucherNo, voucherDate: date, createdAt: openVoucher.createdAt, mode, entries, printBy: user?.name || 'System' });
    } catch {
      toast.error('The print popup was blocked — print it from Voucher Reprint. The voucher is saved.');
    }
    toast.success(`Voucher ${openVoucher.voucherNo} complete — new voucher started`);
    setOpenVoucher(null);
    setEntries([]);
    setEntry(emptyEntry());
    fetchNextVoucherNo(date);
    if (!skipGrnQueue) fetchPendingQueue();
  };

  const handleConfirm = async () => {
    if (entries.length === 0) { toast.error('Add at least one entry'); return; }
    // An opened voucher may have just been switched to Cheque / Online.
    if (isBank && !selectedBankId) { toast.error('Select a Bank Account'); return; }
    if (isCheque && entries.some((e) => !String(e.chequeNo || '').trim())) {
      toast.error('Enter the Cheque # of every line — edit the line');
      return;
    }
    // Print window opened on the click, before the save (popup blockers).
    const printWin = openPrintWindow('width=1000,height=800');
    setSaving(true);
    try {
      const url    = isEditMode ? `${API}/voucher-expense/${editingVoucher.id}` : `${API}/voucher-expense`;
      const method = isEditMode ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityType, mode, bankId: selectedBankId ? Number(selectedBankId) : null, voucherDate: date, entries }),
      });
      const json = await res.json();
      if (!res.ok || json?.ok === false) throw new Error(json?.message || 'Failed to save');
      const savedNo = json.data.voucherNo;
      setSavedVoucherNo(savedNo);
      toast.success(isEditMode ? `Voucher ${savedNo} updated` : `Voucher ${savedNo} saved`);
      // Printing is best-effort — a blocked popup must not look like the save
      // itself failed (the voucher is already saved server-side at this point).
      try {
        printExpenseVoucher({
          voucherNo:   savedNo,
          // The form's own Voucher Date field (possibly just backdated/
          // corrected via this edit) — not "now". Printing today's real date
          // here would silently ignore whatever date the user actually set,
          // same bug class as VoucherReprint.jsx's card (see its fix).
          voucherDate: date,
          createdAt:   json.data.createdAt,
          mode,
          entries,
          printBy: user?.name || 'System',
          targetWindow: printWin,
        });
      } catch {
        toast.error('Voucher saved, but the print popup was blocked — reprint it from Voucher Reprint.');
      }
      if (isEditMode) navigate(-1);
    } catch (err) {
      if (!printWin.filled) printWin.close();
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };


  return (
    <div className="ve-form" onKeyDown={handleEnterAsTab}>

      {/* ── Breadcrumb ── */}
      <div className="ve-form__breadcrumb">
        <button className="ve-form__back" onClick={() => navigate(-1)}>
          <ArrowLeft size={14} /> Back
        </button>
        <ChevronRight size={13} className="ve-form__bc-sep" />
        <span>Accounting</span>
        <ChevronRight size={13} className="ve-form__bc-sep" />
        <span>Transaction</span>
        <ChevronRight size={13} className="ve-form__bc-sep" />
        <span className="ve-form__bc-active">{isEditMode ? `Edit Voucher (${editingVoucher.voucherNo})` : 'Voucher Entry (Expense)'}</span>
      </div>

      {/* ── Section 1: Voucher Details ── */}
      <div className="ve-form__section">
        <div className="ve-form__section-body">
          <div className="ve-form__row-2">
            <div className="ve-form__field">
              <label>Voucher Number</label>
              {/* Clinic General Payment makes drafts — no voucher search there */}
              <VoucherSearch entityType={entityType} onSelect={openFoundVoucher} disabled={isClinic}>
                <input
                  value={isClinic && !isEditMode ? 'Draft — given at Post Now' : (openVoucher?.voucherNo || savedVoucherNo || voucherNo || '…')}
                  readOnly
                  title={isClinic && !isEditMode ? 'General Payment makes a draft; the voucher number is given when Accounts posts it (Pending Drafts → Post Now)' : undefined}
                  className={`ve-form__readonly${(savedVoucherNo || openVoucher) ? ' ve-form__readonly--saved' : ''}`}
                />
              </VoucherSearch>
            </div>
            <div className="ve-form__field">
              <label>Voucher Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={Boolean(openVoucher) || (isClinic && !isEditMode)}
                title={isClinic && !isEditMode
                  ? 'Clinic General Payment is always dated today'
                  : openVoucher ? 'The voucher is made — to change the date, Print it and start a new voucher' : undefined}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── Section 2: Account Allocation ── */}
      <div className="ve-form__section">
        <div className="ve-form__alloc-list">
          <div className="ve-form__alloc-row">
            <span className="ve-form__alloc-label">Main GL</span>
            <span className="ve-form__alloc-sep">:</span>
            <SearchableSelect
              options={mainGLs}
              value={entry.mainGlId}
              onChange={(v) => handleMainGlChange(v)}
              getLabel={codeNameLabel}
              placeholder="— Select Main GL —"
              size="sm"
              style={{ flex: 1, minWidth: 0 }}
            />
            {canAdmin(user, 'voucher-quick-add') && (
              <button type="button" className="ve-form__qa-btn" title="Add Main GL" onClick={() => openQa('mainGl')}>
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="ve-form__alloc-row">
            <span className="ve-form__alloc-label">SUB GL</span>
            <span className="ve-form__alloc-sep">:</span>
            <SearchableSelect
              options={subGLs}
              value={entry.subGlId}
              onChange={(v) => handleSubGlChange(v)}
              disabled={!entry.mainGlId}
              getLabel={codeNameLabel}
              placeholder="— Select SUB GL —"
              size="sm"
              style={{ flex: 1, minWidth: 0 }}
            />
            {canAdmin(user, 'voucher-quick-add') && (
              <button type="button" className="ve-form__qa-btn" title="Add Sub GL" disabled={!entry.mainGlId} onClick={() => openQa('subGl')}>
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="ve-form__alloc-row">
            <span className="ve-form__alloc-label">Main Account</span>
            <span className="ve-form__alloc-sep">:</span>
            <SearchableSelect
              options={mainAccs}
              value={entry.mainAccountId}
              onChange={(v) => handleMainAccChange(v)}
              disabled={!entry.subGlId}
              getLabel={codeNameLabel}
              placeholder="— Select Main Account —"
              size="sm"
              style={{ flex: 1, minWidth: 0 }}
            />
            {canAdmin(user, 'voucher-quick-add') && (
              <button type="button" className="ve-form__qa-btn" title="Add Main Account" disabled={!entry.subGlId} onClick={() => openQa('mainAcc')}>
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="ve-form__alloc-row">
            <span className="ve-form__alloc-label">SUB Account</span>
            <span className="ve-form__alloc-sep">:</span>
            {isIpdConsultantAcc ? (
              <input className="ve-form__alloc-input" value="— Select a consultant in Payee; the admission comes from there —" readOnly disabled />
            ) : isSurgeryAcc ? (
              <div className="ve-form__payee-picker" style={{ flex: 1 }}>
                {selectedAdmissions.length > 0 && (
                  <div className="ve-form__admission-chips">
                    {selectedAdmissions.map((a) => (
                      <span key={a.admissionNo} className="ve-form__admission-chip">
                        {a.admissionNo}{a.patientName ? ` — ${a.patientName}` : ''}{isClinic ? ` (${a.panel ? 'Panel' : 'Cash'})` : ''}
                        {multiFile && (
                          <input
                            type="number" step="0.01" min="0"
                            className="ve-form__admission-amt"
                            placeholder="Amount"
                            value={a.amount}
                            onChange={(ev) => handleAdmissionAmount(a.admissionNo, ev.target.value)}
                            title="This file's amount"
                          />
                        )}
                        <button type="button" onMouseDown={(ev) => { ev.preventDefault(); handleAdmissionRemove(a.admissionNo); }}>✕</button>
                      </span>
                    ))}
                  </div>
                )}
                <input
                  className="ve-form__alloc-input"
                  placeholder={selectedAdmissions.length ? 'Search to add another admission…' : 'Search Admission # or Patient Name… (multiple allowed)'}
                  value={admissionQuery}
                  onChange={(e) => handleAdmissionQueryChange(e.target.value)}
                  onFocus={() => setAdmissionSearchOpen(true)}
                  onBlur={() => setTimeout(() => setAdmissionSearchOpen(false), 150)}
                />
                {admissionSearchOpen && (
                  <div className="ve-form__payee-list">
                    {admissionResults.filter((r) => !selectedAdmissions.some((a) => a.admissionNo === r.admissionNo)).length === 0 ? (
                      <div className="ve-form__payee-item" style={{ cursor: 'default', color: '#94a3b8' }}>No admissions found</div>
                    ) : admissionResults
                        .filter((r) => !selectedAdmissions.some((a) => a.admissionNo === r.admissionNo))
                        .slice(0, 8)
                        .map((r) => (
                      <div key={r.id} className="ve-form__payee-item" onMouseDown={() => handleAdmissionSelect(r)}>
                        <span className="ve-form__payee-code">{r.admissionNo}</span>
                        <span>{r.patientName}</span>
                        {isClinic && <span className="ve-form__admission-tag">{r.patientCategory === 'panel' ? 'Panel' : 'Cash'}</span>}
                        {r.status === 'discharge' && <span className="ve-form__admission-tag">Discharged</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <SearchableSelect
                options={subAccs}
                value={entry.subAccountId}
                onChange={(v) => handleSubAccChange(v)}
                disabled={!entry.mainAccountId}
                getLabel={(a) => `${a.code ? `${a.code} — ` : ''}${a.name}`}
                placeholder="None"
                size="sm"
                style={{ flex: 1, minWidth: 0 }}
              />
            )}
            {canAdmin(user, 'voucher-quick-add') && !isIpdConsultantAcc && !isSurgeryAcc && (
              <button type="button" className="ve-form__qa-btn" title="Add Sub Account" disabled={!entry.mainAccountId} onClick={() => openQa('subAcc')}>
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Payee — right below Sub Account, same label:value row style as
            Main GL/Sub GL/Main Account/Sub Account above (not the generic
            label-above-input .ve-form__field style — the two don't line up). */}
        <div className="ve-form__alloc-row ve-form__alloc-row--payee">
          <span className="ve-form__alloc-label">
            Payee
            {linkedHeadName && <span className="ve-form__head-tag">{linkedHeadName}</span>}
          </span>
          <span className="ve-form__alloc-sep">:</span>
          <div className="ve-form__alloc-payee-content">
            {!isSurgeryAcc && !entry.subAccountId && subAccs.length > 0 && !linkedPayees.length && (
              <span className="ve-form__optional">Select Sub Account first</span>
            )}
            {isSurgeryAcc && surgeryCategories.length > 1 && (
              <div className="ve-form__surg-type">
                {surgeryCategories.map((c) => (
                  <label key={c.id} className={`ve-form__surg-type-opt ${String(surgeryCategoryId) === String(c.id) ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="surgery-type"
                      checked={String(surgeryCategoryId) === String(c.id)}
                      onChange={() => handleSurgeryCategorySelect(c.id)}
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            )}
            {isSurgeryAcc && !surgeryCategoryId ? (
              <p className="ve-form__optional">Select the role above (Surgeon/Anaesthetic) to see payees</p>
            ) : linkedPayees.length > 0 ? (
              <div className="ve-form__payee-picker">
                <input
                  className="ve-form__payee-search"
                  placeholder="Search by name or code…"
                  value={payeeSearch}
                  onChange={(e) => { setPayeeSearch(e.target.value); setEntry((f) => ({ ...f, payeeName: '' })); setPayeeListOpen(true); }}
                  onFocus={() => setPayeeListOpen(true)}
                  onClick={() => setPayeeListOpen(true)}
                  // delay so a click on a list item lands before the list hides
                  onBlur={() => setTimeout(() => setPayeeListOpen(false), 150)}
                  onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPayeeListOpen(false); } }}
                />
                {payeeListOpen && (
                  <div className="ve-form__payee-list">
                    {linkedPayees
                      .filter((p) => {
                        const q = payeeSearch.toLowerCase();
                        return p.name.toLowerCase().includes(q) || (p.code || '').toLowerCase().includes(q);
                      })
                      .slice(0, 8)
                      .map((p) => (
                        <div
                          key={p.id}
                          className={`ve-form__payee-item ${entry.payeeName === p.name ? 'active' : ''}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setPayeeListOpen(false);
                            if (linkedHeadType === 'employee') openSalaryModal(p);
                            else if (linkedHeadType === 'vendor') openGrnModal(p);
                            else if (linkedHeadType === 'doctor') openConsultantModal(p);
                            else if (linkedHeadType === 'ipd-consultant') openPendingFeesModal(p);
                            else if (linkedHeadType === 'manual' && linkedHeadName.toLowerCase().includes('utility') && matchUtility(p.name)) openUtilBillModal(p);
                            else { setEntry((f) => ({ ...f, payeeName: p.name })); setPayeeSearch(p.name); }
                          }}
                        >
                          {p.code && <span className="ve-form__payee-code">{p.code}</span>}
                          <span>{p.name}{p.categoryName ? ` (${p.categoryName})` : ''}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ) : (
              <input
                className="ve-form__alloc-input"
                value={entry.payeeName}
                onChange={upd('payeeName')}
                placeholder={entry.subAccountId ? 'No list linked — type manually' : 'Select Sub Account first'}
                disabled={!entry.subAccountId}
              />
            )}
          </div>
        </div>
      </div>

      {/* ── Section 3: Cheque Details + Particulars ── */}
      <div className="ve-form__dual-panels">

        {/* Left: payment details */}
        <div className="ve-form__section ve-form__section--grow">
          <div className="ve-form__section-body">

            {/* Voucher Type — the opening screen's choice, changeable here */}
            <div className="ve-form__row-2">
              <div className="ve-form__field">
                <label>Voucher Type</label>
                <select
                  value={mode}
                  onChange={(e) => handleModeChange(e.target.value)}
                  disabled={modeLocked}
                  title={modeLocked ? 'The voucher already has an entry — start a new voucher to change the type' : undefined}
                >
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="online">Online Transfer</option>
                </select>
              </div>
            </div>

            {/* Bank account (online / cheque) or Cash Serial, side by side with Amount */}
            <div className="ve-form__row-2">
            {isBank && (
              <div className="ve-form__field">
                <label>Bank Account</label>
                <select value={selectedBankId} onChange={(e) => handleBankSelect(e.target.value)} disabled={Boolean(openVoucher)}>
                  <option value="">— Select Bank —</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>{b.bankName} — {b.accountNumber}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Cash serial display */}
            {!isBank && (
              <div className="ve-form__field">
                <label>Cash Serial #</label>
                <input value={String(cashSerial).padStart(2, '0')} readOnly className="ve-form__readonly" />
              </div>
            )}

            {/* Amount (Payee moved below Sub Account, see Section 2) */}
            <div className="ve-form__field">
              <label>
                Amount
                {isSurgeryAcc && multiFile && <span style={{ fontWeight: 400, color: '#64748b' }}> (total of the files)</span>}
                {entry.amountLocked && (
                  <span title="This amount is auto-filled from a linked module (GRN/Consultant/Salary/etc) — it cannot be edited in Accounts.">
                    {' '}<Lock size={11} style={{ display: 'inline', verticalAlign: 'middle', color: '#64748b' }} />
                  </span>
                )}
              </label>
              <input
                type="number" step="0.01"
                value={entry.amount}
                onChange={upd('amount')}
                readOnly={entry.amountLocked || (isSurgeryAcc && multiFile)}
                placeholder="0.00"
                style={entry.amountLocked || (isSurgeryAcc && multiFile) ? { background: '#f1f5f9', color: '#475569', cursor: 'not-allowed' } : undefined}
              />
            </div>
            </div>

            {/* Cheque / Transfer fields */}
            {isBank && (
              <div className="ve-form__row-3">
                <div className="ve-form__field">
                  <label>{isCheque ? 'Cheque #' : 'Reference #'}</label>
                  <input value={entry.chequeNo} onChange={upd('chequeNo')} placeholder={isCheque ? 'e.g. 26848' : 'Transfer ref'} />
                </div>
                <div className="ve-form__field">
                  <label>{isCheque ? 'Cheque Date' : 'Transfer Date'}</label>
                  <input type="date" value={entry.chequeDate} onChange={upd('chequeDate')} />
                </div>
                {isCheque && (
                  <div className="ve-form__field">
                    <label>Cheque Type</label>
                    <select value={entry.chequeType} onChange={upd('chequeType')}>
                      <option value="bearer">Bearer</option>
                      <option value="order">Order</option>
                    </select>
                  </div>
                )}
              </div>
            )}

          </div>
        </div>

        {/* Right: Particulars */}
        <div className="ve-form__section ve-form__section--particulars">
          <textarea
            className="ve-form__particulars-area"
            value={entry.particulars}
            onChange={upd('particulars')}
            placeholder="Particulars — description…"
            aria-label="Particulars"
          />
        </div>

      </div>

      {/* ── Action Row ── */}
      <div className="ve-form__action-row">
        {savedVoucherNo ? (
          <div className="ve-form__saved-strip">
            <span className="ve-form__saved-no">✓ Voucher <strong>{savedVoucherNo}</strong> saved</span>
            <button className="ve-form__submit-btn" onClick={() => goBack(`/accounts/${entityType}/transactions`)}>
              Done
            </button>
            <button className="ve-form__add-btn" onClick={() => { setSavedVoucherNo(null); setEntries([]); setEntry(emptyEntry()); if (!skipGrnQueue) fetchPendingQueue(); }}>
              New Voucher
            </button>
          </div>
        ) : (
          <>
            {isEditMode ? (
              <button
                className="ve-form__submit-btn"
                onClick={handleConfirm}
                disabled={saving || entries.length === 0}
              >
                {saving ? 'Saving…' : 'Update & Print'}
              </button>
            ) : isClinic ? null : (
              <button
                className="ve-form__submit-btn"
                onClick={handlePrintOpenVoucher}
                disabled={!openVoucher || entries.length === 0}
                title={openVoucher ? `Print voucher ${openVoucher.voucherNo} and start a new voucher` : 'Confirm the line first — the voucher is made on Confirm'}
              >
                <Printer size={15} /> Print
              </button>
            )}
            <button className="ve-form__add-btn" data-enter-submit onClick={handleAddEntry} disabled={confirming}>
              <Plus size={15} /> {confirming ? 'Saving…' : 'Confirm'}
            </button>
            {/* Drafts (posted by Post Now) are the Clinic General Payment flow
                only — Accounts users Confirm straight into a voucher. */}
            {!isEditMode && isClinic && (
              <button
                className="ve-form__draft-btn ve-form__draft-btn--print"
                onClick={() => handleSaveDraft(true)}
                disabled={savingDraft}
                title="Save as draft and print"
              >
                {savingDraft ? 'Saving…' : '🖨️ Save as Draft & Print'}
              </button>
            )}
            {!isEditMode && isClinic && entityType === 'non-corporate' && panelAllowed && (
              <button
                className="ve-form__draft-btn ve-form__draft-btn--panel"
                onClick={() => handleSaveDraft(true, true)}
                disabled={savingDraft}
                title="Panel expense — saved to the Panel (Corporate) Pending Drafts and printed. 'Post Now' on the Corporate page makes the Corporate Voucher Expense."
              >
                {savingDraft ? 'Saving…' : '🖨️ Panel Payment — Save Draft & Print'}
              </button>
            )}
            {isEditMode && canAdmin(user, 'voucher-delete') && (
              <button
                className="ve-form__delete-btn"
                onClick={() => setDeleteConfirmOpen(true)}
                disabled={deleting}
                title="Delete this voucher (Super Admin only)"
              >
                <Trash2 size={14} /> Delete Voucher
              </button>
            )}
          </>
        )}
      </div>

      {/* ── Entries Table ── */}
      {entries.length > 0 && (
        <div className="ve-form__table-wrap">
          <table className="ve-form__table">
            <thead>
              <tr>
                <th>Account Code</th>
                <th>Account</th>
                <th>Amount</th>
                <th>Particulars</th>
                <th>{mode === 'cash' ? 'Cash Serial' : isCheque ? 'Cheque #' : 'Ref #'}</th>
                {isCheque && <th>Cheque Type</th>}
                <th>Status</th>
                {lineActions && <th></th>}
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <tr key={i}>
                  <td className="ve-form__td-code">{e.accountCode}</td>
                  <td>{e.accountName}</td>
                  <td className="ve-form__td-amount">{Number(e.amount).toLocaleString()}</td>
                  <td>{e.particulars || '—'}</td>
                  <td>{e.chequeNo || '—'}</td>
                  {isCheque && <td className="ve-form__td-cap">{e.chequeType}</td>}
                  <td><span className="ve-form__status-badge">{e._entryId ? 'Saved' : 'Confirm'}</span></td>
                  {/* Edit / Print Slip / Remove on each line: taken off for
                      everyone on 2026-12-21, back on 2026-12-23 for the Super
                      Admin and an Admin given "Voucher Expense — line Edit /
                      Print Slip / Remove" (owner). */}
                  {lineActions && (
                    <td style={{ display: 'flex', gap: '0.4rem' }}>
                      <button className="ve-form__del-btn" title="Edit" onClick={() => handleEditEntry(i)}><Pencil size={14} /></button>
                      <button className="ve-form__del-btn" title="Print Slip" onClick={() => printEntrySlip({ entry: e, voucherDate: date, printBy: user?.name || 'Accountant' })}><Printer size={14} /></button>
                      <button className="ve-form__del-btn" title="Remove" onClick={() => handleRemoveLine(i)}><Trash2 size={14} /></button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} className="ve-form__total-label">TOTAL</td>
                <td className="ve-form__total-amount">{total.toLocaleString()}</td>
                <td colSpan={(isCheque ? 4 : 3) + (lineActions ? 1 : 0)}></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {/* ── Pending GRN Queue Modal (auto-popup) ── */}
      {queueModalOpen && (
        <div className="ve-sal-modal__backdrop" onClick={() => setQueueModalOpen(false)}>
          <div className="ve-grn-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ve-sal-modal__header">
              <div>
                <div className="ve-sal-modal__title">Pending Payments</div>
                <div className="ve-sal-modal__sub">
                  {visibleQueue.length} unpaid Vendor/Supplier &amp; Inventory GRN{visibleQueue.length === 1 ? '' : 's'} — most recent first
                </div>
              </div>
              <button className="ve-sal-modal__close" onClick={() => setQueueModalOpen(false)}>✕</button>
            </div>

            {queueLoading ? (
              <div className="ve-sal-modal__loading">Loading…</div>
            ) : !visibleQueue.length ? (
              <div className="ve-sal-modal__no-data">All pending GRNs are already in this voucher.</div>
            ) : (
              <div className="ve-grn-modal__table-wrap">
                <table className="ve-grn-modal__table">
                  <thead>
                    <tr>
                      {mode === 'cash' && (
                        <th>
                          <input
                            type="checkbox"
                            checked={visibleQueue.length > 0 && visibleQueue.every((q) => checkedQueue[q.id])}
                            onChange={(e) => {
                              const all = {};
                              if (e.target.checked) visibleQueue.forEach((q) => { all[q.id] = true; });
                              setCheckedQueue(all);
                            }}
                          />
                        </th>
                      )}
                      <th>Date</th>
                      <th>GRN #</th>
                      <th>Item</th>
                      <th>Supplier</th>
                      <th>Head</th>
                      <th>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleQueue.map((q) => (
                      <tr
                        key={q.id}
                        className={checkedQueue[q.id] ? 've-grn-modal__row--checked' : ''}
                        onClick={() => fillFromQueueItem(q)}
                      >
                        {mode === 'cash' && (
                          <td onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={!!checkedQueue[q.id]}
                              onChange={() => setCheckedQueue((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                            />
                          </td>
                        )}
                        <td>{new Date(q.date).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                        <td className="ve-grn-modal__code">{q.code}</td>
                        <td>{itemsLabel(queueGrnIds(q).length, q.itemName)}</td>
                        <td>{q.supplierName}</td>
                        <td>{q.headName}</td>
                        <td className="ve-grn-modal__amount">PKR {Number(q.amount).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="ve-grn-modal__footer">
              {mode === 'cash' ? (
                <>
                  <span className="ve-sal-modal__sub">
                    Tick several to add them together — or click a row to fill them one by one.
                  </span>
                  <div className="ve-grn-modal__total">
                    <span>Selected Total</span>
                    <span className="ve-grn-modal__total-val">
                      PKR {visibleQueue.filter((q) => checkedQueue[q.id]).reduce((s, q) => s + Number(q.amount), 0).toLocaleString()}
                    </span>
                  </div>
                </>
              ) : (
                <span className="ve-sal-modal__sub">Click a row to fill the form, then Confirm below to get the next pending item.</span>
              )}
              <div className="ve-grn-modal__actions">
                <button className="ve-sal-modal__cancel" onClick={() => setQueueModalOpen(false)}>Close</button>
                {mode === 'cash' && (
                  <button
                    className="ve-sal-modal__verify"
                    disabled={addingSelectedQueue || !visibleQueue.some((q) => checkedQueue[q.id])}
                    onClick={handleAddSelectedQueueItems}
                  >
                    {addingSelectedQueue ? 'Adding…' : `Add Selected (${visibleQueue.filter((q) => checkedQueue[q.id]).length})`}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── GRN Modal ── */}
      {grnModal && (
        <div className="ve-sal-modal__backdrop" onClick={() => setGrnModal(null)}>
          <div className={`ve-grn-modal${(grnModal.grns?.length || grnModal.maint?.length) ? ' ve-grn-modal--split' : ''}`} onClick={(e) => e.stopPropagation()}>
            <div className="ve-sal-modal__header">
              <div>
                <div className="ve-sal-modal__title">GRN / Maintenance</div>
                <div className="ve-sal-modal__sub">{grnModal.supplierName}</div>
              </div>
              <button className="ve-sal-modal__close" onClick={() => setGrnModal(null)}>✕</button>
            </div>

            {grnLoading ? (
              <div className="ve-sal-modal__loading">Loading transactions…</div>
            ) : !grnModal.grns?.length && !grnModal.maint?.length ? (
              <div className="ve-sal-modal__no-data">This supplier has no unpaid GRN or Maintenance.</div>
            ) : (
              <>
                {/* GRN on the top half, Maintenance on the bottom half, each
                    with its own scroll (owner's layout, 2026-10-20) — the
                    halves are fixed, so a long GRN list can't squeeze
                    Maintenance. With only one list it takes the whole body. */}
                <div className="ve-grn-modal__split">
                {grnModal.grns?.length > 0 && (
                  <div className="ve-grn-modal__pane">
                  <div className="ve-grn-modal__section">GRN <span>{grnModal.grns.length}</span></div>
                  <div className="ve-grn-modal__pane-scroll">
                  <table className="ve-grn-modal__table">
                    <thead>
                      <tr>
                        <th className="ve-grn-modal__chk">
                          <input
                            type="checkbox"
                            onChange={(e) => {
                              const all = {};
                              if (e.target.checked) grnModal.grns.forEach((g) => { all[g.id] = true; });
                              setCheckedGrns(all);
                            }}
                            checked={grnModal.grns.length > 0 && grnModal.grns.every((g) => checkedGrns[g.id])}
                          />
                        </th>
                        <th>GRN #</th>
                        <th>Item</th>
                        <th>Date</th>
                        <th className="ve-grn-modal__amount">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grnModal.grns.map((g) => (
                        <tr
                          key={g.id}
                          className={checkedGrns[g.id] ? 've-grn-modal__row--checked' : ''}
                          onClick={() => setCheckedGrns((prev) => ({ ...prev, [g.id]: !prev[g.id] }))}
                        >
                          <td className="ve-grn-modal__chk"><input type="checkbox" checked={!!checkedGrns[g.id]} onChange={() => {}} /></td>
                          <td className="ve-grn-modal__code">{g.code}</td>
                          <td>{itemsLabel(g.names.length, g.names.join(', '))}</td>
                          <td className="ve-grn-modal__date">{new Date(g.receivedDate).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                          <td className="ve-grn-modal__amount">PKR {Number(g.totalAmount).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                  </div>
                )}
                {grnModal.maint?.length > 0 && (
                  <div className="ve-grn-modal__pane">
                    <div className="ve-grn-modal__section">Maintenance <span>{grnModal.maint.length}</span></div>
                    <div className="ve-grn-modal__pane-scroll">
                    <table className="ve-grn-modal__table">
                      <thead>
                        <tr>
                          <th className="ve-grn-modal__chk">
                            <input
                              type="checkbox"
                              onChange={(e) => {
                                const all = {};
                                if (e.target.checked) grnModal.maint.forEach((m) => { all[m.id] = true; });
                                setCheckedMaint(all);
                              }}
                              checked={grnModal.maint.length > 0 && grnModal.maint.every((m) => checkedMaint[m.id])}
                            />
                          </th>
                          <th>Maintenance #</th>
                          <th>Item · Nature of Repair</th>
                          <th>Date</th>
                          <th className="ve-grn-modal__amount">Actual Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {grnModal.maint.map((m) => (
                          <tr
                            key={`m-${m.id}`}
                            className={checkedMaint[m.id] ? 've-grn-modal__row--checked' : ''}
                            onClick={() => setCheckedMaint((prev) => ({ ...prev, [m.id]: !prev[m.id] }))}
                          >
                            <td className="ve-grn-modal__chk"><input type="checkbox" checked={!!checkedMaint[m.id]} onChange={() => {}} /></td>
                            <td className="ve-grn-modal__code">{m.moNumber || `MO-${m.id}`}</td>
                            <td>{m.item?.name || '—'} · {m.natureOfRepair}</td>
                            <td className="ve-grn-modal__date">{new Date(m.receivedDate || m.date).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                            <td className="ve-grn-modal__amount">PKR {Number(m.actualCost || 0).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  </div>
                )}
                </div>
                <div className="ve-grn-modal__footer">
                  <div className="ve-grn-modal__total">
                    <span>Selected Total</span>
                    <span className="ve-grn-modal__total-val">PKR {grnCheckedTotal.toLocaleString()}</span>
                  </div>
                  <div className="ve-grn-modal__actions">
                    <button className="ve-sal-modal__cancel" onClick={() => setGrnModal(null)}>Cancel</button>
                    <button
                      className="ve-sal-modal__verify"
                      disabled={grnCheckedTotal === 0}
                      onClick={() => {
                        // Each picked delivery pays all of its items.
                        const pickedGrns = (grnModal.grns || []).filter((g) => checkedGrns[g.id]);
                        const ids = pickedGrns.flatMap((g) => g.grnIds);
                        const grnText = pickedGrns.map((g) => grnNote(g.code, g.grnIds.length)).join(', ');
                        const pickedMaint = (grnModal.maint || []).filter((m) => checkedMaint[m.id]);
                        // Maintenance: its Nature of Repair goes into Particulars.
                        const maintText = pickedMaint
                          .map((m) => `Maintenance ${m.moNumber || `MO-${m.id}`}: ${m.natureOfRepair}${m.item?.name ? ` (${m.item.name})` : ''}`)
                          .join('; ');
                        setEntry((f) => {
                          // the narration, without what an earlier Fill Amount added
                          const base = String(f.particulars || '').split(' | ')[0];
                          return {
                            ...f,
                            amount: String(Math.round(grnCheckedTotal)),
                            grnIds: ids,
                            maintenanceIds: pickedMaint.map((m) => m.id),
                            particulars: ids.length ? [base, grnText, maintText].filter(Boolean).join(' | ') : (maintText || f.particulars),
                            amountLocked: true,
                          };
                        });
                        setGrnModal(null);
                      }}
                    >
                      Fill Amount
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Utility Bill Modal ── */}
      {utilBillModal && (
        <div className="ve-sal-modal__backdrop" onClick={() => setUtilBillModal(null)}>
          <div className="ve-grn-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ve-sal-modal__header">
              <div>
                <div className="ve-sal-modal__title">Actual Bills</div>
                <div className="ve-sal-modal__sub">{utilBillModal.providerName}</div>
              </div>
              <button className="ve-sal-modal__close" onClick={() => setUtilBillModal(null)}>✕</button>
            </div>

            {utilBillLoading ? (
              <div className="ve-sal-modal__loading">Loading bills…</div>
            ) : !utilBillModal.meters?.length ? (
              <div className="ve-sal-modal__no-data">No posted actual bill in the Utilities Bill module.</div>
            ) : (
              <>
                <div className="ve-grn-modal__table-wrap">
                  <table className="ve-grn-modal__table">
                    <thead>
                      <tr>
                        <th>
                          <input
                            type="checkbox"
                            onChange={(e) => {
                              const all = {};
                              if (e.target.checked) utilBillModal.meters.forEach((m) => { all[m.meterId] = true; });
                              setCheckedUtilBills(all);
                            }}
                            checked={utilBillModal.meters.length > 0 && utilBillModal.meters.every((m) => checkedUtilBills[m.meterId])}
                          />
                        </th>
                        <th>Meter</th>
                        <th>Period</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {utilBillModal.meters.map((m) => (
                        <tr
                          key={m.meterId}
                          className={checkedUtilBills[m.meterId] ? 've-grn-modal__row--checked' : ''}
                          onClick={() => setCheckedUtilBills((prev) => ({ ...prev, [m.meterId]: !prev[m.meterId] }))}
                        >
                          <td><input type="checkbox" checked={!!checkedUtilBills[m.meterId]} onChange={() => {}} /></td>
                          <td className="ve-grn-modal__code">{m.meterNo}</td>
                          <td>
                            {new Date(m.lastBill.fromDate).toLocaleDateString('en-PK', { day: '2-digit', month: 'short' })}
                            {' – '}
                            {new Date(m.lastBill.toDate).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' })}
                          </td>
                          <td className="ve-grn-modal__amount">PKR {Number(m.lastBill.amount).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="ve-grn-modal__footer">
                  <div className="ve-grn-modal__total">
                    <span>Selected Total</span>
                    <span className="ve-grn-modal__total-val">PKR {utilBillCheckedTotal.toLocaleString()}</span>
                  </div>
                  <div className="ve-grn-modal__actions">
                    <button className="ve-sal-modal__cancel" onClick={() => setUtilBillModal(null)}>Cancel</button>
                    <button
                      className="ve-sal-modal__verify"
                      disabled={utilBillCheckedTotal === 0}
                      onClick={() => {
                        const billIds = utilBillModal.meters.filter((m) => checkedUtilBills[m.meterId]).map((m) => m.lastBill.id).filter(Boolean);
                        setEntry((f) => ({ ...f, amount: String(Math.round(utilBillCheckedTotal)), utilityBillIds: billIds, amountLocked: true }));
                        setUtilBillModal(null);
                      }}
                    >
                      Fill Amount
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Consultant Visits Modal ── */}
      {consultantModal && (
        <div className="ve-sal-modal__backdrop" onClick={() => setConsultantModal(null)}>
          <div className="ve-grn-modal" style={{ maxWidth: consultantModal.adminExpense ? 860 : 720 }} onClick={(e) => e.stopPropagation()}>
            <div className="ve-sal-modal__header">
              <div>
                <div className="ve-sal-modal__title">
                  {consultantModal.adminExpense
                    ? 'Administrative Expense — Cash GL slips'
                    : `Patient Visits — ${entityType === 'corporate' ? 'Panel slips' : 'Cash GL slips'}`}
                </div>
                <div className="ve-sal-modal__sub">{consultantModal.doctorName}</div>
              </div>
              <button className="ve-sal-modal__close" onClick={() => setConsultantModal(null)}>✕</button>
            </div>

            {/* Date filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 1rem', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
              <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>Date</span>
              <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>From</span>
              <input type="date" value={cvDateFrom} onChange={(e) => setCvDateFrom(e.target.value)}
                style={{ padding: '0.28rem 0.5rem', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.78rem' }} />
              <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>To</span>
              <input type="date" value={cvDateTo} onChange={(e) => setCvDateTo(e.target.value)}
                style={{ padding: '0.28rem 0.5rem', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.78rem' }} />
              <button onClick={fetchConsultantVisits} disabled={consultantLoading}
                style={{ padding: '0.28rem 0.75rem', background: '#334155', color: '#fff', border: 'none', borderRadius: 4, fontSize: '0.75rem', cursor: 'pointer' }}>
                {consultantLoading ? 'Loading…' : 'Search'}
              </button>
            </div>

            {consultantLoading ? (
              <div className="ve-sal-modal__loading">Loading visits…</div>
            ) : !consultantModal.visits?.length ? (
              <div className="ve-sal-modal__no-data">
                {consultantModal.adminExpense
                  ? (entityType === 'corporate'
                    ? 'Administrative Expense is paid from Cash GL only.'
                    : 'No slips left — every Administrative Expense is paid (or in a Draft).')
                  : 'No patient visits found.'}
              </div>
            ) : (
              <>
                <div className="ve-grn-modal__table-wrap">
                  <table className="ve-grn-modal__table">
                    <thead>
                      <tr>
                        <th>
                          <input type="checkbox"
                            onChange={(e) => {
                              const all = {};
                              if (e.target.checked) consultantModal.visits.forEach((v) => { all[v.id] = true; });
                              setCheckedVisits(all);
                            }}
                            checked={consultantModal.visits.length > 0 && consultantModal.visits.every((v) => checkedVisits[v.id])}
                          />
                        </th>
                        <th>{consultantModal.adminExpense ? 'Slip #' : 'S.No'}</th>
                        <th>Date</th>
                        <th>Patient Name</th>
                        <th>{consultantModal.adminExpense ? 'Department' : 'Sub Dept'}</th>
                        {consultantModal.adminExpense && <th>Doctor</th>}
                        <th>Type</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {consultantModal.visits.map((v) => (
                        <tr key={v.id}
                          className={checkedVisits[v.id] ? 've-grn-modal__row--checked' : ''}
                          onClick={() => setCheckedVisits((prev) => ({ ...prev, [v.id]: !prev[v.id] }))}
                        >
                          <td><input type="checkbox" checked={!!checkedVisits[v.id]} onChange={() => {}} /></td>
                          <td className="ve-grn-modal__code">{v.serialNo || '—'}</td>
                          <td>{v.visitDate ? new Date(v.visitDate).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
                          <td>{v.patientName}</td>
                          <td>{v.subDepartment || '—'}</td>
                          {consultantModal.adminExpense && <td>{v.doctorName || '—'}</td>}
                          <td>{v.paymentType || '—'}</td>
                          <td className="ve-grn-modal__amount">
                            PKR {Number(v.payableAmount ?? v.received ?? 0).toLocaleString()}
                            {v.hasRate && Number(v.payableAmount) !== Number(v.received) && (
                              <div style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 400 }}>
                                {v.ratePercent ? `${v.ratePercent}% of ` : 'of '}PKR {Number(v.received || 0).toLocaleString()}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="ve-grn-modal__footer">
                  <div className="ve-grn-modal__total">
                    <span>
                      Selected Total
                      {consultantModal.adminExpense && ` (${consultantModal.visits.filter((v) => checkedVisits[v.id]).length} of ${consultantModal.visits.length} slips)`}
                    </span>
                    <span className="ve-grn-modal__total-val">PKR {cvCheckedTotal.toLocaleString()}</span>
                  </div>
                  <div className="ve-grn-modal__actions">
                    <button className="ve-sal-modal__cancel" onClick={() => setConsultantModal(null)}>Cancel</button>
                    <button className="ve-sal-modal__verify"
                      disabled={cvCheckedTotal === 0}
                      onClick={() => {
                        // New-system OPD visit IDs come prefixed ("opd-15") — Number()
                        // on those silently produces NaN, which JSON.stringify drops
                        // entirely, so the backend never received a valid id and that
                        // visit's isPaid flag never flipped. Legacy (plain numeric) IDs
                        // still convert normally.
                        // "adm-<slip id>" = a slip's Administrative Expense (109).
                        const ids = Object.keys(checkedVisits).filter((k) => checkedVisits[k]).map((k) => (k.startsWith('opd-') || k.startsWith('ant-') || k.startsWith('adm-')) ? k : Number(k));
                        setEntry((f) => ({ ...f, amount: String(Math.round(cvCheckedTotal)), visitIds: ids, amountLocked: true }));
                        setConsultantModal(null);
                      }}
                    >
                      Fill Amount
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── IPD Consultant Fee Modal — pending Final Bill Const Fee rows,
          filtered by Admission # range, multi-select summed into Amount ── */}
      {pendingFeesModal && (
        <div className="ve-sal-modal__backdrop" onClick={() => setPendingFeesModal(null)}>
          <div className="ve-grn-modal" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
            <div className="ve-sal-modal__header">
              <div>
                <div className="ve-sal-modal__title">Pending Consultant Fees</div>
                <div className="ve-sal-modal__sub">{pendingFeesModal.doctorName}</div>
              </div>
              <button className="ve-sal-modal__close" onClick={() => setPendingFeesModal(null)}>✕</button>
            </div>

            {/* Admission # range (owner, 2026-12-17) — type it or pick it with the binocular */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.6rem 1rem', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', flexWrap: 'wrap' }}>
              {[['from', 'Admission From', pfAdmFrom, setPfAdmFrom], ['to', 'Admission To', pfAdmTo, setPfAdmTo]].map(([key, label, val, setVal]) => (
                <div key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 600 }}>{label}</span>
                  <input
                    className={`ve-pf-adm-${key}`}
                    inputMode="numeric"
                    placeholder="Admission #"
                    value={val}
                    onChange={(e) => setVal(e.target.value.replace(/\D/g, ''))}
                    onKeyDown={(e) => { if (e.key === 'Enter') fetchPendingFees(); }}
                    style={{ width: 110, padding: '0.28rem 0.5rem', border: '1px solid #cbd5e1', borderRadius: 4, fontSize: '0.78rem' }}
                  />
                  <button
                    type="button"
                    className={`ve-pf-pick-${key}`}
                    title={`${label} — find and pick an admission`}
                    aria-label={`${label} — find an admission`}
                    onClick={() => setPfPicker(key)}
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 28, border: '1px solid #cbd5e1', borderRadius: 4, background: '#fff', color: '#334155', cursor: 'pointer' }}
                  >
                    <Binoculars size={15} />
                  </button>
                </div>
              ))}
              <button onClick={fetchPendingFees} disabled={pendingFeesLoading}
                style={{ padding: '0.28rem 0.75rem', background: '#334155', color: '#fff', border: 'none', borderRadius: 4, fontSize: '0.75rem', cursor: 'pointer' }}>
                {pendingFeesLoading ? 'Loading…' : 'Search'}
              </button>
            </div>

            {pendingFeesLoading ? (
              <div className="ve-sal-modal__loading">Loading fees…</div>
            ) : !pendingFeesModal.fees?.length ? (
              <div className="ve-sal-modal__no-data">This doctor has no pending Consultant Fee.</div>
            ) : (
              <>
                <div className="ve-grn-modal__table-wrap">
                  <table className="ve-grn-modal__table">
                    <thead>
                      <tr>
                        <th>
                          <input type="checkbox"
                            onChange={(e) => {
                              const all = {};
                              if (e.target.checked) pendingFeesModal.fees.forEach((f) => { all[f.id] = true; });
                              setCheckedFees(all);
                            }}
                            checked={pendingFeesModal.fees.length > 0 && pendingFeesModal.fees.every((f) => checkedFees[f.id])}
                          />
                        </th>
                        <th>Admission #</th>
                        <th>Date</th>
                        <th>Discharge Date</th>
                        <th>Patient Name</th>
                        <th>Sub Department</th>
                        <th>Rate</th>
                        <th>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingFeesModal.fees.map((f) => (
                        <tr key={f.id}
                          className={checkedFees[f.id] ? 've-grn-modal__row--checked' : ''}
                          onClick={() => setCheckedFees((prev) => ({ ...prev, [f.id]: !prev[f.id] }))}
                        >
                          <td><input type="checkbox" checked={!!checkedFees[f.id]} onChange={() => {}} /></td>
                          <td className="ve-grn-modal__code">{f.admissionNo || '—'}</td>
                          <td>{f.date ? new Date(f.date).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
                          <td>{f.dischargeDate ? new Date(f.dischargeDate).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
                          <td>{f.patientName}</td>
                          <td>{f.subDeptName || '—'}</td>
                          <td>PKR {Math.round(Number(f.rate || 0)).toLocaleString()}</td>
                          <td className="ve-grn-modal__amount">PKR {Math.round(Number(f.amount || 0)).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="ve-grn-modal__footer">
                  <div className="ve-grn-modal__total">
                    <span>Selected Total</span>
                    <span className="ve-grn-modal__total-val">PKR {pfCheckedTotal.toLocaleString()}</span>
                  </div>
                  <div className="ve-grn-modal__actions">
                    <button className="ve-sal-modal__cancel" onClick={() => setPendingFeesModal(null)}>Cancel</button>
                    <button className="ve-sal-modal__verify"
                      disabled={pfCheckedTotal === 0}
                      onClick={() => {
                        // ids come prefixed ("dbi-123" / "opdv-45") — two
                        // different source tables get merged into one list
                        // (see getPendingConsultantFees), so keep them as
                        // strings rather than coercing to Number.
                        const ids = Object.keys(checkedFees).filter((k) => checkedFees[k]);
                        setEntry((f) => ({ ...f, amount: String(pfCheckedTotal), consultantFeeItemIds: ids, amountLocked: true }));
                        setPendingFeesModal(null);
                      }}
                    >
                      Fill Amount
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Binocular for Admission From / To — the shared admission picker,
          drawn after the fee popup so it sits on top of it. */}
      {pendingFeesModal && pfPicker && (
        <AdmissionSearchModal
          title={pfPicker === 'from' ? 'Admission From' : 'Admission To'}
          onClose={() => setPfPicker(null)}
          onSelect={(a) => {
            const no = String(a?.admissionNo || '').trim();
            if (pfPicker === 'from') setPfAdmFrom(no); else setPfAdmTo(no);
            setPfPicker(null);
          }}
        />
      )}

      {/* ── Salary Modal ── */}
      {salaryModal && (
        <div className="ve-sal-modal__backdrop" onClick={() => setSalaryModal(null)}>
          <div className="ve-sal-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ve-sal-modal__header">
              <div>
                <div className="ve-sal-modal__title">Salary Verification</div>
                <div className="ve-sal-modal__sub">{salaryModal.empName} · {salaryModal.empCode}</div>
              </div>
              <button className="ve-sal-modal__close" onClick={() => setSalaryModal(null)}>✕</button>
            </div>

            <div className="ve-sal-modal__month-badge">
              {salaryModal.monthName} {salaryModal.year}
              {salaryModal.locked && (
                <span title="Global salary lock active — not every active employee is paid through this month yet, so the system hasn't moved forward.">
                  {' '}🔒 Backlog
                </span>
              )}
            </div>

            {modalLoading ? (
              <div className="ve-sal-modal__loading">Loading payslip…</div>
            ) : salaryModal.rows ? (
              <>
                {salaryModal.savedAt && (
                  <div className="ve-sal-modal__saved-at">
                    Saved: {new Date(salaryModal.savedAt).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </div>
                )}
                <div className="ve-sal-modal__rows">
                  <div className="ve-sal-modal__row ve-sal-modal__row--net">
                    <span>Net Payable</span>
                    <span>PKR {(salaryModal.netSalary ?? 0).toLocaleString()}</span>
                  </div>
                </div>
                <div className="ve-sal-modal__footer">
                  <button className="ve-sal-modal__cancel" onClick={() => setSalaryModal(null)}>Cancel</button>
                  <button
                    className="ve-sal-modal__verify"
                    onClick={() => {
                      setEntry((f) => ({ ...f, amount: String(Math.round(salaryModal.netSalary ?? 0)), salaryEmpCode: salaryModal.empCode, salaryMonth: salaryModal.month, salaryYear: salaryModal.year, amountLocked: true }));
                      setSalaryModal(null);
                    }}
                  >
                    Verify &amp; Fill Amount
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="ve-sal-modal__no-data">
                  No payslip snapshot found for {salaryModal.monthName} {salaryModal.year}.<br />
                  Please save the payslip from Reports first, or enter amount manually.
                </div>
                <div className="ve-sal-modal__footer">
                  <button className="ve-sal-modal__cancel" onClick={() => setSalaryModal(null)}>Close</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Quick-Add GL/Account Modal (super admin only) ── */}
      {qaModal && (
        <div className="ve-form__overlay" onClick={closeQa}>
          <div className="ve-form__qa-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ve-form__qa-modal-hdr">
              <Plus size={15} /> Add {qaLabel[qaModal.level]}
            </div>
            <div className="ve-form__qa-modal-body">
              <label>Name</label>
              <input
                autoFocus
                value={qaName}
                onChange={(e) => setQaName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleQaSave(); if (e.key === 'Escape') closeQa(); }}
                placeholder={`Enter ${qaLabel[qaModal.level]} name…`}
              />
            </div>
            <div className="ve-form__qa-modal-footer">
              <button className="ve-form__qa-modal-save" onClick={handleQaSave} disabled={qaSaving}>
                {qaSaving ? 'Saving…' : 'Save'}
              </button>
              <button className="ve-form__qa-modal-cancel" onClick={closeQa} disabled={qaSaving}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Confirm Modal (super admin only) ── */}
      {deleteConfirmOpen && (
        <div className="ve-form__overlay" onClick={() => !deleting && setDeleteConfirmOpen(false)}>
          <div className="ve-form__del-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ve-form__del-modal-hdr">
              <Trash2 size={16} /> Delete Voucher
            </div>
            <div className="ve-form__del-modal-body">
              <p>
                Do you really want to delete <strong>{editingVoucher?.voucherNo}</strong>?
              </p>
              <p className="ve-form__del-modal-warn">
                ⚠️ This cannot be undone. If this voucher paid consultant fees, those entries become unpaid too.
              </p>
            </div>
            <div className="ve-form__del-modal-footer">
              <button
                className="ve-form__del-modal-confirm"
                onClick={handleDeleteVoucher}
                disabled={deleting}
              >
                {deleting ? 'Deleting…' : 'Yes, Delete'}
              </button>
              <button
                className="ve-form__del-modal-cancel"
                onClick={() => setDeleteConfirmOpen(false)}
                disabled={deleting}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
