import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom';
import useModalKeys from '../../hooks/useModalKeys';
import useDropdownFollow from '../../hooks/useDropdownFollow';
import FloatingList from '../../components/ui/FloatingList';
import useFocusTrap from '../../hooks/useFocusTrap';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import SearchableSelect from '../../components/ui/SearchableSelect';
import { ArrowLeftRight, ChevronDown, ChevronUp, ClipboardList, Download, Eye, EyeOff, FileText, PackageCheck, Pencil, Pill, Plus, Printer, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useInventoryStore } from '../../store/useInventoryStore';
import { exportRowsToExcel, exportRowsToPdf } from '../../utils/exportInventoryReports';
import { printGINDocument, printAllGINs, printGDDocument } from '../../utils/printPO';
import { openPrintWindow } from '../../utils/printRelay';
import { openThermalWindow } from '../../utils/thermalDoc';
import { useAuthStore } from '../../store/useAuthStore';
import { hasPermission, canBackDate } from '../../utils/permissions';
import { useEmployeeStore } from '../../store/useEmployeeStore';
import { formatDate } from '../../utils/helpers';
import { confirmDialog } from '../../components/ui/ConfirmDialog';
import { API_BASE_URL } from '../../config';

const CLINIC_API = `${API_BASE_URL}/api/clinic`;

// ── Admission Lookup Modal — pick an admitted patient to fill Admission Number ─
// mode 'slip' — same picker for the GD's "Panel Slip": one row per panel
// visit, its parent slip (the day's first General / Consultant OPD slip;
// owner, 2026-12-28), the visit's other slips shown under it, newest first.
function AdmissionSearchModal({ onSelect, onClose, mode = 'admission' }) {
  const isSlip = mode === 'slip';
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const timer = useRef(null);

  function runSearch(term) {
    fetch(isSlip
      ? `${API_BASE_URL}/api/inventory/panel-slips/search?q=${encodeURIComponent(term)}`
      : `${CLINIC_API}/admission/adjustment/search?q=${encodeURIComponent(term)}`)
      .then((r) => r.json())
      .then((j) => setRows(j.data || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }

  useEffect(() => { runSearch(''); }, []);

  function handleChange(val) {
    setQ(val);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { setLoading(true); runSearch(val); }, 300);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white w-full max-w-lg rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
        <div className="bg-blue-50 border-b border-blue-100 px-5 py-3 flex items-center justify-between shrink-0">
          <h2 className="text-sm font-bold text-blue-800">{isSlip ? 'Select Panel OPD Slip' : 'Select Admitted Patient'}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
        </div>
        <div className="px-5 py-3 border-b border-slate-100 shrink-0">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={q}
              onChange={(e) => handleChange(e.target.value)}
              placeholder={isSlip ? 'Search by Slip # or Patient Name…' : 'Search by Admission # or Patient Name…'}
              className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-md text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>
        <div className="overflow-y-auto">
          {loading ? (
            <div className="text-center text-sm text-slate-400 py-8">Loading…</div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                  <th className="px-4 py-2 text-left">{isSlip ? 'Slip #' : 'Admission #'}</th>
                  <th className="px-4 py-2 text-left">Patient</th>
                  {isSlip && <th className="px-4 py-2 text-left">Date</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} onClick={() => onSelect(r)} className="cursor-pointer hover:bg-blue-50">
                    <td className="px-4 py-2 font-medium align-top">
                      {r.admissionNo}
                      {isSlip && r.department && <div className="text-[11px] font-normal text-slate-500">{r.department}</div>}
                    </td>
                    <td className="px-4 py-2 align-top">
                      {r.patientName}
                      {isSlip && r.slips?.length > 0 && (
                        <div className="text-[11px] text-slate-500">
                          Also on this visit: {r.slips.map((x) => `${x.serialNo}${x.department ? ` (${x.department})` : ''}`).join(', ')}
                        </div>
                      )}
                    </td>
                    {isSlip && <td className="px-4 py-2 text-slate-500 align-top">{r.createdAt ? formatDate(r.createdAt) : ''}</td>}
                  </tr>
                ))}
                {!rows.length && (
                  <tr><td colSpan={isSlip ? 3 : 2} className="text-center text-slate-400 py-6">{isSlip ? 'No panel slip found' : 'No admitted patient found'}</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function GoodsIssue() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const { user } = useAuthStore();
  const canGD     = hasPermission(user, 'inventory', 'gd');
  const canGIN    = hasPermission(user, 'inventory', 'gin');
  const canEditGIN = hasPermission(user, 'inventory', 'gin', 'edit');
  const canGinTransfer = hasPermission(user, 'inventory', 'gin', 'transfer');
  // Card that opens Al Shifa Hospital Pharmacy's GD / GIN (owner, 2026-11-18).
  const canPharmacyGD  = hasPermission(user, 'inventory', 'pharmacy', 'gd');
  const canPharmacyGIN = hasPermission(user, 'inventory', 'pharmacy', 'gin');
  const navigate = useNavigate();
  const allowBackDating = canBackDate(user);
  const today = new Date().toISOString().slice(0, 10);

  const { employees, fetchEmployees } = useEmployeeStore();
  const [ginIssuedById, setGinIssuedById] = useState('');
  const [ginIssuedBySearch, setGinIssuedBySearch] = useState('');
  const [ginIssuedByOpen, setGinIssuedByOpen] = useState(false);
  const [ginIssuedByHighlight, setGinIssuedByHighlight] = useState(-1);
  const ginIssuedByRef = useRef(null);
  const ginIssuedByListRef = useRef(null);
  // Issued To lists are drawn over the page (FloatingList) — inside the Card
  // they were cut to one or two rows (owner, 2026-12-14).
  const [ginIssuedByRect, setGinIssuedByRect] = useState(null);
  const editGINIssuedByInputRef = useRef(null);
  const editGINIssuedByListRef = useRef(null);
  const [editGINIssuedByRect, setEditGINIssuedByRect] = useState(null);

  const [ginQuery, setGinQuery] = useState('');
  const [gdQuery, setGdQuery] = useState('');
  const [showReprint, setShowReprint] = useState(false);
  const [reprintTab, setReprintTab] = useState('GD');
  const [reprintQuery, setReprintQuery] = useState('');
  const [showGDForm, setShowGDForm] = useState(false);
  const [showGINForm, setShowGINForm] = useState(false);
  const [showGDTable, setShowGDTable] = useState(false);
  const [showGINTable, setShowGINTable] = useState(false);
  const [gdFilters, setGdFilters] = useState({
    status: '',
    departmentId: '',
    categoryId: '',
    subcategoryId: '',
    dateFrom: '',
    dateTo: '',
  });
  const [ginFilters, setGinFilters] = useState({
    departmentId: '',
    categoryId: '',
    subcategoryId: '',
    dateFrom: '',
    dateTo: '',
  });

  const gdItemSearchRef = useRef(null);
  const gdDropdownListRef = useRef(null);
  const gdQtyRefs = useRef({});
  const gdFormRef = useRef(null);
  const ginFormRef = useRef(null);
  const successModalRef = useRef(null);
  const [gdDepartmentId, setGdDepartmentId] = useState('');
  const [gdRequestDate, setGdRequestDate] = useState(new Date().toISOString().slice(0, 10));
  const [gdItemSearch, setGdItemSearch] = useState('');
  const [gdItemDropdownOpen, setGdItemDropdownOpen] = useState(false);
  const [gdItemHighlightedIndex, setGdItemHighlightedIndex] = useState(-1);
  const [gdDropdownRect, setGdDropdownRect] = useState(null);
  const [gdSelectedItems, setGdSelectedItems] = useState([]);
  const [gdAdmissionEnabled, setGdAdmissionEnabled] = useState(false);
  const [gdAdmissionNumber, setGdAdmissionNumber] = useState('');
  const [gdPatientName, setGdPatientName] = useState('');
  const [showGdAdmitModal, setShowGdAdmitModal] = useState(false);
  // The picked admission's patient — name, MR #, ward / bed, admit date —
  // shown under the field and confirmed before the GD is saved, since every
  // GIN of the GD bills this patient (owner, 2026-12-12: medicine went to the
  // wrong patient's bill).
  const [gdAdmCard, setGdAdmCard] = useState({ no: '', card: null, loading: false });
  // "Panel Slip" — the GD is for a panel OPD slip instead of an admission
  // (one or the other); its medicine bills to that slip's Panel Billing.
  const [gdSlipEnabled, setGdSlipEnabled] = useState(false);
  const [gdSlipNo, setGdSlipNo] = useState('');
  const [showGdSlipModal, setShowGdSlipModal] = useState(false);
  const [gdCommentEnabled, setGdCommentEnabled] = useState(false);
  const [gdComment, setGdComment] = useState('');

  const [selectedGDHeaderId, setSelectedGDHeaderId] = useState('');
  const [ginIssueDate, setGinIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [ginIssuedQtys, setGinIssuedQtys] = useState({});
  const [createdGDHeader, setCreatedGDHeader] = useState(null);

  // GIN — fixed-asset lines need specific serial units picked (so the GD's
  // Location actually lands on the right physical unit, not just the item
  // in general). { [gdItemId]: AssetInstance[] } / { [gdItemId]: number[] }
  const [ginUnitOptions, setGinUnitOptions] = useState({});
  const [ginSelectedUnits, setGinSelectedUnits] = useState({});
  const [ginUnitPickerFor, setGinUnitPickerFor] = useState(null); // gdItem | null
  const [ginUnitLoading, setGinUnitLoading] = useState(false);

  const [ignoringGDId, setIgnoringGDId] = useState(null); // tracks which GD is being toggled
  const [editingGIN, setEditingGIN] = useState(null);
  const [editGINForm, setEditGINForm] = useState({});
  const [editGINQtys, setEditGINQtys] = useState({});
  const [editGINSaving, setEditGINSaving] = useState(false);
  const [editGINIssuedBySearch, setEditGINIssuedBySearch] = useState('');
  const [editGINIssuedByOpen, setEditGINIssuedByOpen] = useState(false);

  const {
    loading,
    gds,
    gdHeaders,
    gins,
    items,
    masterOptions,
    fetchItems,
    fetchMastersOptions,
    fetchGDs,
    fetchGDHeaders,
    fetchGINs,
    createGDBatch,
    createGIN,
    updateGIN,
    fetchAssetInstances,
    ignoreGDHeader,
  } = useInventoryStore();

  useEffect(() => {
    Promise.all([
      fetchItems({ status: 'active' }),
      fetchMastersOptions(),
      fetchGDs(),
      fetchGDHeaders(),
      fetchGINs(),
      fetchEmployees(),
    ]).catch((err) => toast.error(err.message || 'Failed to load issuance data'));
  }, [fetchItems, fetchMastersOptions, fetchGDs, fetchGINs, fetchEmployees]);

  useEffect(() => {
    const gdHeaderId = searchParams.get('gdHeaderId');
    if (gdHeaderId && canGIN) {
      setSelectedGDHeaderId(gdHeaderId);
      setShowGINForm(true);
      setShowGDForm(false);
    }
  }, [searchParams, canGIN]);

  useEffect(() => {
    if (location.state?.openGD && canGD) { setShowGDForm(true); setShowGINForm(false); setShowReprint(false); }
    if (location.state?.openGIN && canGIN) { setShowGINForm(true); setShowGDForm(false); setShowReprint(false); }
  }, [location.state, canGD, canGIN]);

  // Portal-rendered item dropdown (createPortal to document.body) only closed
  // on the input's own onBlur — if the window itself loses focus, or the page
  // scrolls, while a re-render (e.g. an API response) swaps it out from under
  // a stray mousedown, the portal can get stuck open and eat clicks.
  useEffect(() => {
    if (!gdItemDropdownOpen) return;
    const closeDropdown = () => { setGdItemDropdownOpen(false); setGdItemHighlightedIndex(-1); };
    window.addEventListener('blur', closeDropdown);
    return () => window.removeEventListener('blur', closeDropdown);
  }, [gdItemDropdownOpen]);
  // It also closed on ANY scroll — one mouse-wheel step inside its own list
  // shut it (owner, 2026-12-14). Now a scroll inside the list is left alone
  // and a page scroll moves the list along with the search box.
  useDropdownFollow({
    open: gdItemDropdownOpen,
    anchorRef: gdItemSearchRef,
    listRef: gdDropdownListRef,
    reposition: (r) => setGdDropdownRect(r),
    close: () => { setGdItemDropdownOpen(false); setGdItemHighlightedIndex(-1); },
  });

  const fakeEvent = { preventDefault: () => {} };

  useModalKeys({
    active: showGDForm,
    onEsc: () => {
      if (showGdAdmitModal) { setShowGdAdmitModal(false); return; }
      if (showGdSlipModal) { setShowGdSlipModal(false); return; }
      setShowGDForm(false); setGdDepartmentId(''); setGdSelectedItems([]); setGdItemSearch(''); setGdAdmissionEnabled(false); setGdAdmissionNumber(''); setGdSlipEnabled(false); setGdSlipNo(''); setGdCommentEnabled(false); setGdComment('');
    },
    onCtrlS: () => handleCreateGD(fakeEvent, false),
    onCtrlP: () => handleCreateGD(fakeEvent, true),
  });

  useModalKeys({
    active: showGINForm,
    onEsc: () => { setShowGINForm(false); setSelectedGDHeaderId(''); setGinIssuedQtys({}); setGinIssuedById(''); setGinIssuedBySearch(''); setGinUnitOptions({}); setGinSelectedUnits({}); },
    onCtrlS: () => handleCreateGIN(fakeEvent, false),
    onCtrlP: () => handleCreateGIN(fakeEvent, true),
  });

  useModalKeys({
    active: showReprint,
    onEsc: () => setShowReprint(false),
  });

  useModalKeys({
    active: !!createdGDHeader,
    onEsc: () => setCreatedGDHeader(null),
  });

  useModalKeys({
    active: !showGDForm && !showGINForm && !showReprint && !createdGDHeader,
    onCtrlN: () => {
      if (canGD) { setShowGDForm(true); setShowGINForm(false); setShowReprint(false); }
      else if (canGIN) { setShowGINForm(true); setShowGDForm(false); setShowReprint(false); }
    },
  });

  useFocusTrap(gdFormRef, showGDForm);
  useFocusTrap(ginFormRef, showGINForm);
  useFocusTrap(successModalRef, !!createdGDHeader);

  const filteredGINRows = useMemo(() => {
    const q = ginQuery.trim().toLowerCase();
    const rows = gins || [];
    if (!q) return rows;
    return rows.filter((r) => [
      r.code,
      r.department?.name,
      r.item?.name,
      r.gd?.code,
    ].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [gins, ginQuery]);

  const filteredGDRows = useMemo(() => {
    const q = gdQuery.trim().toLowerCase();
    const rows = gds || [];
    if (!q) return rows;
    return rows.filter((r) => [
      r.code,
      r.item?.name,
      r.department?.name,
      r.demandCategoryType?.name,
      r.status,
    ].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [gds, gdQuery]);

  const filteredGdSubcategories = useMemo(() => {
    const catId = Number(gdFilters.categoryId);
    if (!catId) return masterOptions.subcategories || [];
    return (masterOptions.subcategories || []).filter((sub) => Number(sub.categoryId) === catId);
  }, [gdFilters.categoryId, masterOptions.subcategories]);

  const filteredGinSubcategories = useMemo(() => {
    const catId = Number(ginFilters.categoryId);
    if (!catId) return masterOptions.subcategories || [];
    return (masterOptions.subcategories || []).filter((sub) => Number(sub.categoryId) === catId);
  }, [ginFilters.categoryId, masterOptions.subcategories]);

  const filteredIssuedByEmployees = useMemo(() => {
    const q = ginIssuedBySearch.trim().toLowerCase();
    const list = employees || [];
    if (!q) return list.slice(0, 20);
    return list.filter((e) =>
      `${e.firstName} ${e.lastName}`.toLowerCase().includes(q) ||
      (e.empCode || '').toLowerCase().includes(q)
    ).slice(0, 20);
  }, [employees, ginIssuedBySearch]);

  useEffect(() => {
    if (ginIssuedByListRef.current && ginIssuedByHighlight >= 0) {
      const el = ginIssuedByListRef.current.children[ginIssuedByHighlight];
      if (el) el.scrollIntoView({ block: 'nearest' });
    }
  }, [ginIssuedByHighlight]);

  useEffect(() => {
    if (gdDropdownListRef.current && gdItemHighlightedIndex >= 0) {
      const el = gdDropdownListRef.current.children[gdItemHighlightedIndex];
      if (el) el.scrollIntoView({ block: 'nearest' });
    }
  }, [gdItemHighlightedIndex]);

  const gdItemSearchResults = useMemo(() => {
    const q = gdItemSearch.trim().toLowerCase();
    if (!q) return (items || []).slice(0, 20);
    return (items || []).filter((it) =>
      String(it.name || '').toLowerCase().includes(q) ||
      String(it.code || '').toLowerCase().includes(q)
    ).slice(0, 20);
  }, [items, gdItemSearch]);

  const addGdItem = (item) => {
    if (gdSelectedItems.find((i) => i.itemId === item.id)) {
      toast.error('Item already added');
      return;
    }
    setGdSelectedItems((prev) => [...prev, {
      itemId: item.id, itemName: item.name, itemCode: item.code, itemType: item.itemType,
      quantityRequested: '',
      locationEnabled: false, location: '',
    }]);
    setGdItemSearch('');
    setGdItemDropdownOpen(false);
    setTimeout(() => gdQtyRefs.current[item.id]?.focus(), 0);
  };

  const removeGdItem = (itemId) => setGdSelectedItems((prev) => prev.filter((i) => i.itemId !== itemId));

  const updateGdItemQty = (itemId, qty) =>
    setGdSelectedItems((prev) => prev.map((i) => i.itemId === itemId ? { ...i, quantityRequested: qty } : i));

  const toggleGdItemLocation = (itemId, checked) =>
    setGdSelectedItems((prev) => prev.map((i) => i.itemId === itemId
      ? { ...i, locationEnabled: checked, location: checked ? i.location : '' }
      : i));

  const updateGdItemLocation = (itemId, val) =>
    setGdSelectedItems((prev) => prev.map((i) => i.itemId === itemId ? { ...i, location: val } : i));

  const fetchAdmissionCard = (no) => fetch(`${API_BASE_URL}/api/inventory/admission-card/${encodeURIComponent(no)}`)
    .then((r) => r.json())
    .then((j) => (j?.success === false ? null : j?.data || null))
    .catch(() => null);

  useEffect(() => {
    const no = gdAdmissionEnabled ? gdAdmissionNumber.trim() : '';
    if (!no) { setGdAdmCard({ no: '', card: null, loading: false }); return undefined; }
    setGdAdmCard({ no, card: null, loading: true });
    const t = setTimeout(() => {
      fetchAdmissionCard(no).then((card) => setGdAdmCard((cur) => (cur.no === no ? { no, card, loading: false } : cur)));
    }, 350);
    return () => clearTimeout(t);
  }, [gdAdmissionEnabled, gdAdmissionNumber]);

  const handleCreateGD = async (e, andPrint = false) => {
    e.preventDefault();
    if (!gdDepartmentId) { toast.error('Please select a department'); return; }
    if (gdSelectedItems.length === 0) { toast.error('Please add at least one item'); return; }
    const badQty = gdSelectedItems.find((i) => !i.quantityRequested || Number(i.quantityRequested) <= 0);
    if (badQty) { toast.error(`Enter quantity for: ${badQty.itemName}`); return; }
    if (gdAdmissionEnabled && !gdAdmissionNumber.trim()) { toast.error('Please enter admission number'); return; }
    if (gdSlipEnabled && !gdSlipNo.trim()) { toast.error('Enter or choose a Panel Slip #'); return; }
    // Print window opened on the click, before the save (popup blockers) —
    // the GD is a thermal parcha (owner, 2026-12-17).
    const printWin = andPrint ? openThermalWindow() : null;
    if (gdAdmissionEnabled) {
      const no = gdAdmissionNumber.trim();
      const card = gdAdmCard.no === no && gdAdmCard.card ? gdAdmCard.card : await fetchAdmissionCard(no);
      if (!card) { printWin?.close(); toast.error(`Admission # ${no} not found — choose a valid admission number`); return; }
      const where = [card.ward, card.bed].filter(Boolean).join(' / ');
      const ok = await confirmDialog({
        title: 'Which patient\'s bill gets this medicine?',
        message: `This GD's medicine goes on the bill of ${card.patientName} (Adm # ${card.admissionNo}${card.mrNo != null ? `, MR # ${card.mrNo}` : ''}${where ? `, ${where}` : ''}). OK?`,
        confirmLabel: 'Yes, save',
      });
      if (!ok) { printWin?.close(); return; }
    }
    try {
      const result = await createGDBatch({
        departmentId: Number(gdDepartmentId),
        requestDate: new Date(gdRequestDate).toISOString(),
        items: gdSelectedItems.map((i) => ({
          itemId: i.itemId,
          quantityRequested: Number(i.quantityRequested),
          ...(i.locationEnabled && i.location.trim() ? { location: i.location.trim() } : {}),
        })),
        admissionNumber: gdAdmissionEnabled ? gdAdmissionNumber.trim() : undefined,
        opdSlipNo: gdSlipEnabled ? gdSlipNo.trim() : undefined,
        patientName: (gdAdmissionEnabled || gdSlipEnabled) ? gdPatientName.trim() : undefined,
        comment: gdCommentEnabled ? gdComment.trim() : undefined,
        // Stored once at creation (User ID Management's logged-in name) — print's
        // "Generated by" always reads this back, not whoever is printing right now.
        createdByName: user?.name || user?.email || '',
      });
      await Promise.all([fetchGDs(gdFilters), fetchGDHeaders()]);
      setGdDepartmentId('');
      setGdRequestDate(new Date().toISOString().slice(0, 10));
      setGdSelectedItems([]);
      setGdItemSearch('');
      setGdAdmissionEnabled(false);
      setGdAdmissionNumber('');
      setGdSlipEnabled(false);
      setGdSlipNo('');
      setGdPatientName('');
      setGdCommentEnabled(false);
      setGdComment('');
      setShowGDForm(false);
      setCreatedGDHeader(result);
      // Typed a slip that isn't its visit's parent → where the GD went.
      if (result?.note) toast(result.note, { icon: 'ℹ️', duration: 8000 });
      if (andPrint && result) printGDDocument(result, { printedBy: result.createdByName || user?.name || user?.email || '', generatedAt: new Date().toLocaleString('en-PK', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }), targetWindow: printWin });
      else printWin?.close();
    } catch (err) {
      if (!printWin?.filled) printWin?.close();
      toast.error(err.message || 'Failed to create GD');
    }
  };

  const selectedGDHeader = useMemo(
    () => (gdHeaders || []).find((h) => h.id === Number(selectedGDHeaderId)) || null,
    [gdHeaders, selectedGDHeaderId]
  );

  // Opens the unit-picker for one fixed-asset GD line — fetches its
  // currently-"working" (available) units lazily, on first open only.
  const openGinUnitPicker = async (gdItem) => {
    setGinUnitPickerFor(gdItem);
    if (ginUnitOptions[gdItem.id]) return;
    setGinUnitLoading(true);
    try {
      const rows = await fetchAssetInstances({ itemId: gdItem.itemId, condition: 'working', availableOnly: true });
      setGinUnitOptions((prev) => ({ ...prev, [gdItem.id]: Array.isArray(rows) ? rows : [] }));
    } catch {
      setGinUnitOptions((prev) => ({ ...prev, [gdItem.id]: [] }));
    } finally {
      setGinUnitLoading(false);
    }
  };

  const toggleGinUnit = (gdItemId, instanceId) => {
    setGinSelectedUnits((prev) => {
      const current = prev[gdItemId] || [];
      const next = current.includes(instanceId) ? current.filter((id) => id !== instanceId) : [...current, instanceId];
      return { ...prev, [gdItemId]: next };
    });
  };

  const handleCreateGIN = async (e, andPrint = false) => {
    e.preventDefault();
    if (!selectedGDHeaderId) { toast.error('Please select a GD'); return; }
    for (const gdItem of (selectedGDHeader?.gdItems || [])) {
      if (gdItem.item?.itemType !== 'fixed asset') continue;
      const qty = Number(ginIssuedQtys[gdItem.id] ?? gdItem.quantityRequested);
      const picked = (ginSelectedUnits[gdItem.id] || []).length;
      if (qty > 0 && picked !== qty) {
        toast.error(`${gdItem.item?.name || 'Item'}: select exactly ${qty} asset unit(s) (${picked} selected)`);
        return;
      }
    }
    const items = (selectedGDHeader?.gdItems || []).map((gdItem) => ({
      gdItemId: gdItem.id,
      issuedQuantity: Number(ginIssuedQtys[gdItem.id] ?? gdItem.quantityRequested),
      ...(ginSelectedUnits[gdItem.id]?.length ? { assetInstanceIds: ginSelectedUnits[gdItem.id] } : {}),
    }));
    // Print window opened on the click, before the save (popup blockers).
    const printWin = andPrint ? openPrintWindow() : null;
    try {
      const newGIN = await createGIN({
        gdHeaderId: Number(selectedGDHeaderId),
        items,
        issueDate: new Date(ginIssueDate).toISOString(),
        issuedById: ginIssuedById || undefined,
        // Stored once at creation — same "Generated by" fix as GD, see above.
        createdByName: user?.name || user?.email || '',
      });
      await Promise.all([fetchGINs(ginFilters), fetchGDHeaders(), fetchGDs(gdFilters), fetchItems()]);
      setSelectedGDHeaderId('');
      setGinIssueDate(new Date().toISOString().slice(0, 10));
      setGinIssuedQtys({});
      setGinIssuedById('');
      setGinIssuedBySearch('');
      setGinUnitOptions({});
      setGinSelectedUnits({});
      setShowGINForm(false);
      // An admission GIN bills itself (server-side) — say so, so nobody goes
      // looking for a Save Invoice step.
      toast.success(newGIN?.admissionNumber
        ? `GIN created — added to the bill of Admission # ${newGIN.admissionNumber}`
        : newGIN?.opdSlipNo
          ? `GIN created — added to the Panel Billing of Panel Slip # ${newGIN.opdSlipNo}`
          : 'GIN created');
      if (andPrint && newGIN) printGINDocument(newGIN, { printedBy: newGIN.createdByName || user?.name || user?.email || '', generatedAt: new Date().toLocaleString('en-PK', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }), targetWindow: printWin });
      else printWin?.close();
    } catch (err) {
      if (!printWin?.filled) printWin?.close();
      toast.error(err.message || 'Failed to create GIN');
    }
  };

  const applyGDFilters = async () => {
    try {
      await fetchGDs(gdFilters);
    } catch (err) {
      toast.error(err.message || 'Failed to apply GD filters');
    }
  };

  const resetGDFilters = async () => {
    const empty = {
      status: '', departmentId: '', categoryId: '', subcategoryId: '', dateFrom: '', dateTo: '',
    };
    setGdFilters(empty);
    try {
      await fetchGDs(empty);
    } catch (err) {
      toast.error(err.message || 'Failed to reset GD filters');
    }
  };

  const applyGINFilters = async () => {
    try {
      await fetchGINs(ginFilters);
    } catch (err) {
      toast.error(err.message || 'Failed to apply GIN filters');
    }
  };

  const resetGINFilters = async () => {
    const empty = { departmentId: '', categoryId: '', subcategoryId: '', dateFrom: '', dateTo: '' };
    setGinFilters(empty);
    try {
      await fetchGINs(empty);
    } catch (err) {
      toast.error(err.message || 'Failed to reset GIN filters');
    }
  };

  const openEditGIN = (gin) => {
    setEditingGIN(gin);
    const empId = gin.issuedById || gin.issuedBy?.id || '';
    const empName = gin.issuedBy ? `${gin.issuedBy.firstName} ${gin.issuedBy.lastName}` : '';
    setEditGINForm({
      departmentId: gin.departmentId ? String(gin.departmentId) : '',
      issueDate: gin.issueDate ? new Date(gin.issueDate).toISOString().slice(0, 10) : '',
      issuedById: empId ? String(empId) : '',
    });
    const qtys = {};
    for (const gi of (gin.ginItems || [])) {
      qtys[gi.id] = String(gi.issuedQuantity ?? '');
    }
    setEditGINQtys(qtys);
    setEditGINIssuedBySearch(empName);
    setEditGINIssuedByOpen(false);
  };

  const handleSaveEditGIN = async () => {
    if (!editingGIN) return;
    setEditGINSaving(true);
    try {
      const ginItemsPayload = Object.entries(editGINQtys)
        .map(([id, qty]) => ({ id: Number(id), issuedQuantity: Number(qty) }))
        .filter((x) => Number.isFinite(x.issuedQuantity) && x.issuedQuantity >= 0);

      await updateGIN(editingGIN.id, {
        departmentId: editGINForm.departmentId ? Number(editGINForm.departmentId) : undefined,
        issueDate: editGINForm.issueDate || undefined,
        issuedById: editGINForm.issuedById ? Number(editGINForm.issuedById) : null,
        ginItems: ginItemsPayload,
      });
      await fetchGINs();
      setEditingGIN(null);
      toast.success('GIN updated');
    } catch (err) {
      toast.error(err.message || 'Failed to update GIN');
    } finally {
      setEditGINSaving(false);
    }
  };

  const editGINFilteredEmployees = useMemo(() => {
    const q = editGINIssuedBySearch.trim().toLowerCase();
    const list = employees || [];
    if (!q) return list.slice(0, 20);
    return list.filter((e) =>
      `${e.firstName} ${e.lastName}`.toLowerCase().includes(q) ||
      (e.empCode || '').toLowerCase().includes(q)
    ).slice(0, 20);
  }, [employees, editGINIssuedBySearch]);

  const gdExportRows = useMemo(() => filteredGDRows.map((row) => ({
    gdCode: row.code,
    item: row.item?.name || '-',
    category: row.item?.category?.name || '-',
    subcategory: row.item?.subcategory?.name || '-',
    department: row.department?.name || '-',
    demandCategoryType: row.demandCategoryType?.name || '-',
    quantityRequested: row.quantityRequested,
    status: row.status,
    requestDate: formatDate(row.requestDate),
  })), [filteredGDRows]);

  const ginExportRows = useMemo(() => {
    const rows = [];
    for (const row of filteredGINRows) {
      const ginCode = row.code;
      const gdRef = row.gdHeader?.code || row.gd?.code || '-';
      const dept = row.department?.name || row.gdHeader?.department?.name || '-';
      const date = formatDate(row.issueDate);
      if (row.ginItems && row.ginItems.length > 0) {
        for (const gi of row.ginItems) {
          rows.push({ ginCode, gdRef, department: dept, item: gi.item?.name || '-', issuedQuantity: gi.issuedQuantity, issueDate: date });
        }
      } else {
        rows.push({ ginCode, gdRef, department: dept, item: row.item?.name || '-', issuedQuantity: row.issuedQuantity ?? '-', issueDate: date });
      }
    }
    return rows;
  }, [filteredGINRows]);

  return (
    <div className="p-6">

      {showGdAdmitModal && (
        <AdmissionSearchModal
          onClose={() => setShowGdAdmitModal(false)}
          onSelect={(row) => { setGdAdmissionNumber(row.admissionNo); setGdPatientName(row.patientName || ''); setShowGdAdmitModal(false); }}
        />
      )}

      {showGdSlipModal && (
        <AdmissionSearchModal
          mode="slip"
          onClose={() => setShowGdSlipModal(false)}
          onSelect={(row) => { setGdSlipNo(row.admissionNo); setGdPatientName(row.patientName || ''); setShowGdSlipModal(false); }}
        />
      )}

      {createdGDHeader && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4">
          <div ref={successModalRef} className="bg-white w-full sm:rounded-xl sm:max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">

            {/* Header */}
            <div className="bg-green-50 border-b border-green-100 px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-green-800">GD Created Successfully</h2>
                <p className="text-xs sm:text-sm text-green-600 mt-0.5">Code: <span className="font-semibold">{createdGDHeader.code}</span></p>
              </div>
              <span className="text-xl sm:text-2xl">✓</span>
            </div>

            {/* Meta row */}
            <div className="px-4 sm:px-6 pt-3 pb-2 shrink-0">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-500">
                <span>Dept: <span className="font-medium text-slate-800">{createdGDHeader.department?.name || '-'}</span></span>
                <span>Date: <span className="font-medium text-slate-800">{formatDate(createdGDHeader.requestDate)}</span></span>
              </div>
            </div>

            {/* Items table — scrollable on small screens */}
            <div className="px-4 sm:px-6 pb-3 overflow-y-auto">
              <table className="w-full text-xs sm:text-sm border border-slate-200 rounded-md overflow-hidden">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                    <th className="px-3 sm:px-4 py-2 text-left">#</th>
                    <th className="px-3 sm:px-4 py-2 text-left">Item</th>
                    <th className="px-3 sm:px-4 py-2 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(createdGDHeader.gdItems || []).map((item, idx) => (
                    <tr key={item.id}>
                      <td className="px-3 sm:px-4 py-2 text-slate-400">{idx + 1}</td>
                      <td className="px-3 sm:px-4 py-2 font-medium">{item.item?.name || '-'}</td>
                      <td className="px-3 sm:px-4 py-2 text-right">{item.quantityRequested}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-6 py-3 sm:py-4 bg-slate-50 border-t border-slate-100 flex gap-2 justify-end shrink-0">
              <Button label="Print" icon={Printer} onClick={() => printGDDocument(createdGDHeader, { printedBy: createdGDHeader.createdByName || user?.name || user?.email || '', generatedAt: new Date().toLocaleString('en-PK', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) })} />
              <Button variant="outline" label="Close" onClick={() => setCreatedGDHeader(null)} />
            </div>
          </div>
        </div>
      )}

      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 mb-1">Goods Issuance Note (GIN)</h1>
        <p className="text-slate-500 text-sm mb-5">Issue stock to hospital departments</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {canGD && (
          <button
            onClick={() => { setShowGDForm((s) => !s); setShowGINForm(false); }}
            className={`flex items-center gap-4 p-5 rounded-xl border-2 text-left transition-all ${
              showGDForm
                ? 'border-blue-500 bg-blue-50'
                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50'
            }`}
          >
            <div className="w-12 h-12 rounded-lg bg-blue-100 flex items-center justify-center flex-shrink-0">
              <ClipboardList className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <p className="font-semibold text-slate-800 text-base">New GD</p>
              <p className="text-slate-500 text-sm">Create Goods Demand request</p>
            </div>
            <Plus className="w-5 h-5 text-slate-400 ml-auto" />
          </button>
          )}

          {canGIN && (
          <button
            onClick={() => { setShowGINForm((s) => !s); setShowGDForm(false); }}
            className={`flex items-center gap-4 p-5 rounded-xl border-2 text-left transition-all ${
              showGINForm
                ? 'border-green-500 bg-green-50'
                : 'border-slate-200 bg-white hover:border-green-300 hover:bg-green-50'
            }`}
          >
            <div className="w-12 h-12 rounded-lg bg-green-100 flex items-center justify-center flex-shrink-0">
              <PackageCheck className="w-6 h-6 text-green-600" />
            </div>
            <div>
              <p className="font-semibold text-slate-800 text-base">Issue Goods (GIN)</p>
              <p className="text-slate-500 text-sm">Issue stock to department</p>
            </div>
            <Plus className="w-5 h-5 text-slate-400 ml-auto" />
          </button>
          )}

          {canGinTransfer && (
          <button
            type="button"
            onClick={() => navigate('/inventory/gin-transfer')}
            className="flex items-center gap-4 p-5 rounded-xl border-2 text-left transition-all border-slate-200 bg-white hover:border-amber-300 hover:bg-amber-50"
          >
            <div className="w-12 h-12 rounded-lg bg-amber-100 flex items-center justify-center flex-shrink-0">
              <ArrowLeftRight className="w-6 h-6 text-amber-600" />
            </div>
            <div>
              <p className="font-semibold text-slate-800 text-base">GIN Transfer</p>
              <p className="text-slate-500 text-sm">Move a GIN with a wrong Admission # to the right patient</p>
            </div>
          </button>
          )}

          {(canPharmacyGD || canPharmacyGIN) && (
          <div className="flex flex-wrap items-center gap-4 p-5 rounded-xl border-2 border-slate-200 bg-white sm:col-span-2">
            <div className="w-12 h-12 rounded-lg bg-teal-100 flex items-center justify-center flex-shrink-0">
              <Pill className="w-6 h-6 text-teal-600" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-slate-800 text-base">Al Shifa Hospital Pharmacy</p>
              <p className="text-slate-500 text-sm">Medicines — Goods Demand and Goods Issuance</p>
            </div>
            <div className="flex flex-wrap gap-2 ml-auto">
              {canPharmacyGD && (
                <button type="button" onClick={() => navigate('/pharmacy/gd?from=inventory')}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 text-sm font-semibold hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400">
                  <ClipboardList className="w-4 h-4" /> Pharmacy GD
                </button>
              )}
              {canPharmacyGIN && (
                <button type="button" onClick={() => navigate('/pharmacy/gin?from=inventory')}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 text-sm font-semibold hover:bg-teal-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400">
                  <PackageCheck className="w-4 h-4" /> Pharmacy GIN
                </button>
              )}
            </div>
          </div>
          )}
        </div>

        <div className="mt-3">
          <button
            onClick={() => { setShowReprint((s) => !s); setShowGDForm(false); setShowGINForm(false); setReprintQuery(''); }}
            className={`flex items-center gap-4 p-5 rounded-xl border-2 text-left transition-all w-full ${
              showReprint
                ? 'border-red-400 bg-red-50'
                : 'border-slate-200 bg-white hover:border-red-300 hover:bg-red-50'
            }`}
          >
            <div className="w-12 h-12 rounded-lg bg-red-100 flex items-center justify-center flex-shrink-0">
              <Printer className="w-6 h-6 text-red-500" />
            </div>
            <div>
              <p className="font-semibold text-slate-800 text-base">Reprint Document</p>
              <p className="text-slate-500 text-sm">Reprint existing GD or GIN with DUPLICATE watermark</p>
            </div>
          </button>
        </div>
      </div>

      {showReprint && (
        <Card className="mb-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex gap-2">
              {['GD', 'GIN'].map((tab) => (
                <button
                  key={tab}
                  onClick={() => { setReprintTab(tab); setReprintQuery(''); }}
                  className={`px-4 py-1.5 text-sm font-medium rounded-md border transition-colors ${
                    reprintTab === tab
                      ? 'bg-red-600 text-white border-red-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-red-300'
                  }`}
                >
                  Reprint {tab}
                </button>
              ))}
            </div>
            <button onClick={() => setShowReprint(false)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
          </div>

          <div className="relative mb-3">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={reprintTab === 'GD' ? 'Search by GD code or department...' : 'Search by GIN code or department...'}
              value={reprintQuery}
              onChange={(e) => setReprintQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:border-blue-500"
              autoFocus
            />
          </div>

          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {reprintTab === 'GD' ? (
              (gdHeaders || [])
                .filter((r) => {
                  const q = reprintQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [r.code, r.department?.name].some((v) => String(v || '').toLowerCase().includes(q));
                })
                .slice(0, 15)
                .map((gd) => (
                  <div key={gd.id} className={`flex items-center justify-between py-2.5 px-1 ${gd.isIgnored ? 'opacity-60' : ''}`}>
                    <div className="flex items-center gap-2 flex-1 min-w-0 flex-wrap">
                      <span className="font-medium text-sm text-slate-800">{gd.code}</span>
                      <span className="text-slate-400 text-xs">|</span>
                      <span className="text-xs text-slate-500">{gd.department?.name || '-'}</span>
                      <span className="text-slate-400 text-xs">|</span>
                      <span className="text-xs text-slate-500">{(gd.gdItems || []).length} item(s)</span>
                      {gd.requestDate && <span className="text-slate-400 text-xs">({formatDate(gd.requestDate)})</span>}
                      {gd.isIgnored && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-orange-600 bg-orange-50 border border-orange-200 rounded">
                          <EyeOff className="w-2.5 h-2.5" /> Ignored
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 ml-2">
                      {/* Ignore / Restore — hides or shows this GD in the GIN dropdown */}
                      <button
                        onClick={async () => {
                          setIgnoringGDId(gd.id);
                          try {
                            await ignoreGDHeader(gd.id, !gd.isIgnored);
                            toast.success(gd.isIgnored ? 'GD restored — it now shows in GIN' : 'GD ignored — it no longer shows in GIN');
                          } catch (err) {
                            toast.error(err.message || 'Failed');
                          } finally {
                            setIgnoringGDId(null);
                          }
                        }}
                        disabled={ignoringGDId === gd.id}
                        title={gd.isIgnored ? 'Show in GIN again' : 'Hide from GIN'}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap disabled:opacity-50 ${
                          gd.isIgnored
                            ? 'text-emerald-600 border-emerald-200 hover:bg-emerald-50'
                            : 'text-orange-600 border-orange-200 hover:bg-orange-50'
                        }`}
                      >
                        {gd.isIgnored ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        {ignoringGDId === gd.id ? '...' : gd.isIgnored ? 'Restore' : 'Ignore'}
                      </button>
                      <button
                        onClick={() => printGDDocument(gd, {
                          printedBy: gd.createdByName || '-',
                          generatedAt: gd.requestDate ? new Date(gd.requestDate).toLocaleDateString('en-PK', { day: '2-digit', month: 'long', year: 'numeric' }) : '',
                          isReprint: true,
                          reprintedBy: user?.name || user?.email || '',
                          reprintedAt: new Date().toLocaleString('en-PK', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
                        })}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 rounded-md hover:bg-red-50 transition-colors whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Reprint
                      </button>
                    </div>
                  </div>
                ))
            ) : (
              (gins || [])
                .filter((r) => {
                  const q = reprintQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [r.code, r.department?.name, r.gdHeader?.code].some((v) => String(v || '').toLowerCase().includes(q));
                })
                .slice(0, 15)
                .map((gin) => (
                  <div key={gin.id} className="py-2.5 px-1">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-medium text-sm text-slate-800">{gin.code}</span>
                        <span className="text-slate-400 text-xs mx-2">|</span>
                        <span className="text-xs text-slate-500">{gin.department?.name || gin.gdHeader?.department?.name || '-'}</span>
                        {gin.gdHeader?.code && <><span className="text-slate-400 text-xs mx-2">|</span><span className="text-xs text-slate-400">GD: {gin.gdHeader.code}</span></>}
                        {gin.issueDate && <span className="text-slate-400 text-xs ml-2">({formatDate(gin.issueDate)})</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {canEditGIN && (
                          <button
                            onClick={() => openEditGIN(gin)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-600 border border-blue-200 rounded-md hover:bg-blue-50 transition-colors whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                        )}
                        <button
                          onClick={() => printGINDocument(gin, {
                            // Same fix as GD reprint above — "Generated by" is
                            // the actual creator (stored at creation), not the
                            // current session.
                            printedBy: gin.createdByName || '-',
                            generatedAt: gin.issueDate ? new Date(gin.issueDate).toLocaleDateString('en-PK', { day: '2-digit', month: 'long', year: 'numeric' }) : '',
                            isReprint: true,
                            reprintedBy: user?.name || user?.email || '',
                            reprintedAt: new Date().toLocaleString('en-PK', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }),
                          })}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 border border-red-200 rounded-md hover:bg-red-50 transition-colors whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Reprint
                        </button>
                      </div>
                    </div>
                    {editingGIN?.id === gin.id && (
                      <div className="mt-2 p-3 bg-blue-50 border border-blue-200 rounded-lg space-y-3">
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Department</label>
                          <SearchableSelect
                            options={masterOptions.departments || []}
                            value={editGINForm.departmentId}
                            onChange={(v) => setEditGINForm((f) => ({ ...f, departmentId: v }))}
                            placeholder="— Select Department —"
                            getLabel={(d) => d.name}
                            getKey={(d) => d.id}
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-slate-500 mb-1">Issue Date</label>
                          <input type="date" value={editGINForm.issueDate}
                            onChange={(e) => setEditGINForm((f) => ({ ...f, issueDate: e.target.value }))}
                            min={allowBackDating ? undefined : today}
                            max={allowBackDating ? undefined : today}
                            className="w-full px-2 py-1.5 border border-slate-300 rounded-md text-sm focus:outline-none focus:border-blue-500" />
                        </div>
                        <div className="relative">
                          <label className="block text-xs text-slate-500 mb-1">Issued To</label>
                          <div className="relative">
                            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                            <input
                              ref={editGINIssuedByInputRef}
                              type="text"
                              placeholder="Search employee..."
                              value={editGINIssuedBySearch}
                              onChange={(e) => { setEditGINIssuedBySearch(e.target.value); setEditGINIssuedByOpen(true); setEditGINIssuedByRect(e.target.getBoundingClientRect()); if (!e.target.value) setEditGINForm((f) => ({ ...f, issuedById: '' })); }}
                              onFocus={(e) => { setEditGINIssuedByOpen(true); setEditGINIssuedByRect(e.target.getBoundingClientRect()); }}
                              onBlur={() => setTimeout(() => setEditGINIssuedByOpen(false), 150)}
                              className="pl-9 pr-4 py-1.5 border border-slate-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500"
                            />
                            {editGINForm.issuedById && <span className="absolute right-2 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-green-500" />}
                          </div>
                          <FloatingList
                            open={editGINIssuedByOpen && editGINFilteredEmployees.length > 0}
                            rect={editGINIssuedByRect}
                            anchorRef={editGINIssuedByInputRef}
                            listRef={editGINIssuedByListRef}
                            maxHeight={160}
                            onMove={setEditGINIssuedByRect}
                            onClose={() => setEditGINIssuedByOpen(false)}
                          >
                              {editGINFilteredEmployees.map((emp) => (
                                <div key={emp.id}
                                  onMouseDown={() => { setEditGINForm((f) => ({ ...f, issuedById: String(emp.id) })); setEditGINIssuedBySearch(`${emp.firstName} ${emp.lastName}`); setEditGINIssuedByOpen(false); }}
                                  className="px-3 py-2 text-sm cursor-pointer flex justify-between items-center hover:bg-blue-50">
                                  <span className="font-medium">{emp.firstName} {emp.lastName}</span>
                                  <span className="text-slate-400 text-xs">{emp.empCode || ''}</span>
                                </div>
                              ))}
                          </FloatingList>
                        </div>
                        {(editingGIN?.ginItems || []).length > 0 && (
                          <div>
                            <label className="block text-xs text-slate-500 mb-1">Issued Quantities</label>
                            <div className="border border-slate-200 rounded-md overflow-hidden bg-white">
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                                    <th className="px-3 py-1.5 text-left font-semibold">Item</th>
                                    <th className="px-3 py-1.5 text-left font-semibold">Location</th>
                                    <th className="px-3 py-1.5 text-center font-semibold w-28">Issued Qty</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(editingGIN.ginItems || []).map((gi) => (
                                    <tr key={gi.id}>
                                      <td className="px-3 py-1.5 font-medium text-slate-800">{gi.item?.name || '-'}</td>
                                      <td className="px-3 py-1.5 text-slate-500">{gi.gdItem?.location || '-'}</td>
                                      <td className="px-3 py-1.5 text-center">
                                        <input
                                          type="number"
                                          min="0"
                                          step="1"
                                          value={editGINQtys[gi.id] ?? ''}
                                          onChange={(e) => setEditGINQtys((prev) => ({ ...prev, [gi.id]: e.target.value }))}
                                          className="w-20 px-2 py-1 border border-slate-300 rounded text-xs text-center focus:outline-none focus:border-blue-500"
                                        />
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                        <div className="flex gap-2 justify-end">
                          <button onClick={() => setEditingGIN(null)}
                            className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50">
                            Cancel
                          </button>
                          <button onClick={handleSaveEditGIN} disabled={editGINSaving}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50">
                            {editGINSaving ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
            )}
            {((reprintTab === 'GD' ? gdHeaders : gins) || []).length === 0 && (
              <p className="text-center text-slate-400 text-sm py-6">No records found.</p>
            )}
          </div>
        </Card>
      )}

      {canGD && showGDForm && (
        <Card className="mb-4" title="Create Goods Demand (GD)">
          <form ref={gdFormRef} onSubmit={handleCreateGD} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <SearchableSelect
                options={masterOptions.departments || []}
                value={gdDepartmentId}
                onChange={(v) => setGdDepartmentId(v)}
                placeholder="Select Department"
                getLabel={(dep) => `${dep.name} (${dep.code})`}
                getKey={(dep) => dep.id}
                required
              />
              <div>
                <label className="block text-xs text-slate-500 mb-1">Request Date</label>
                <input
                  type="date"
                  value={gdRequestDate}
                  onChange={(e) => setGdRequestDate(e.target.value)}
                  min={allowBackDating ? undefined : today}
                  max={allowBackDating ? undefined : today}
                  className="px-3 py-2 border border-slate-300 rounded-md text-sm w-full"
                  required
                />
              </div>

              <div className="relative">
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    ref={gdItemSearchRef}
                    type="text"
                    placeholder="Search and add item..."
                    value={gdItemSearch}
                    onChange={(e) => { setGdItemSearch(e.target.value); setGdItemDropdownOpen(true); setGdItemHighlightedIndex(-1); if (gdItemSearchRef.current) setGdDropdownRect(gdItemSearchRef.current.getBoundingClientRect()); }}
                    onFocus={() => { setGdItemDropdownOpen(true); if (gdItemSearchRef.current) setGdDropdownRect(gdItemSearchRef.current.getBoundingClientRect()); }}
                    onBlur={() => setTimeout(() => { setGdItemDropdownOpen(false); setGdItemHighlightedIndex(-1); }, 150)}
                    onKeyDown={(e) => {
                      if (!gdItemDropdownOpen) {
                        if (e.key === 'ArrowDown') { e.preventDefault(); setGdItemDropdownOpen(true); setGdItemHighlightedIndex(0); }
                        return;
                      }
                      if (e.key === 'ArrowDown') { e.preventDefault(); setGdItemHighlightedIndex((p) => Math.min(p + 1, gdItemSearchResults.length - 1)); }
                      else if (e.key === 'ArrowUp') { e.preventDefault(); setGdItemHighlightedIndex((p) => Math.max(p - 1, 0)); }
                      else if (e.key === 'Enter') { e.preventDefault(); if (gdItemHighlightedIndex >= 0 && gdItemSearchResults[gdItemHighlightedIndex]) { addGdItem(gdItemSearchResults[gdItemHighlightedIndex]); setGdItemHighlightedIndex(-1); } }
                      else if (e.key === 'Tab') { e.preventDefault(); setGdItemHighlightedIndex((p) => Math.min(p + 1, gdItemSearchResults.length - 1)); }
                      else if (e.key === 'Escape') { setGdItemDropdownOpen(false); setGdItemHighlightedIndex(-1); }
                    }}
                    className="pl-9 pr-4 py-2 border border-slate-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500"
                  />
                </div>
                {gdItemDropdownOpen && gdItemSearchResults.length > 0 && gdDropdownRect && createPortal(
                  <div
                    style={{
                      position: 'fixed',
                      left: gdDropdownRect.left,
                      width: gdDropdownRect.width,
                      zIndex: 9999,
                      ...(window.innerHeight - gdDropdownRect.bottom < 244
                        ? { bottom: window.innerHeight - gdDropdownRect.top + 4 }
                        : { top: gdDropdownRect.bottom + 4 }),
                    }}
                    className="bg-white border border-slate-200 rounded-md shadow-lg max-h-60 overflow-y-auto overscroll-contain"
                    ref={gdDropdownListRef}
                    // Keeps the focus in the search box, so dragging the
                    // list's scrollbar doesn't blur (and close) it.
                    onMouseDown={(e) => e.preventDefault()}
                  >
                    {gdItemSearchResults.map((item, idx) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => addGdItem(item)}
                        className={`w-full text-left px-4 py-2 text-sm border-b border-slate-100 last:border-0 ${idx === gdItemHighlightedIndex ? 'bg-blue-100 text-blue-900' : 'hover:bg-slate-50'}`}
                      >
                        <span className="font-medium">{item.name}</span>
                        <span className="text-slate-400 ml-2 text-xs">({item.code})</span>
                      </button>
                    ))}
                  </div>,
                  document.body
                )}
              </div>
            </div>

            {gdSelectedItems.length > 0 && (
              <div className="border border-slate-200 rounded-md overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                      <th className="px-4 py-2 text-left font-semibold">#</th>
                      <th className="px-4 py-2 text-left font-semibold">Item</th>
                      <th className="px-4 py-2 text-left font-semibold">Code</th>
                      <th className="px-4 py-2 text-left font-semibold">Qty Requested</th>
                      <th className="px-4 py-2 text-left font-semibold">Location</th>
                      <th className="px-4 py-2 text-left font-semibold"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {gdSelectedItems.map((row, idx) => (
                      <tr key={row.itemId}>
                        <td className="px-4 py-2 text-slate-500">{idx + 1}</td>
                        <td className="px-4 py-2 font-medium">{row.itemName}</td>
                        <td className="px-4 py-2 text-slate-500">{row.itemCode}</td>
                        <td className="px-4 py-2">
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            placeholder="Qty"
                            value={row.quantityRequested}
                            onChange={(e) => updateGdItemQty(row.itemId, e.target.value)}
                            ref={(el) => { if (el) gdQtyRefs.current[row.itemId] = el; }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                gdItemSearchRef.current?.focus();
                              }
                            }}
                            className="px-2 py-1 border border-slate-300 rounded text-sm w-24 focus:outline-none focus:border-blue-500"
                          />
                        </td>
                        <td className="px-4 py-2">
                          {row.itemType === 'fixed asset' ? (
                            <>
                              <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none text-slate-500 whitespace-nowrap">
                                <input
                                  type="checkbox"
                                  checked={row.locationEnabled}
                                  onChange={(e) => toggleGdItemLocation(row.itemId, e.target.checked)}
                                  className="w-3.5 h-3.5 accent-blue-600"
                                />
                                Add Location
                              </label>
                              {row.locationEnabled && (
                                <div className="mt-1.5 w-36 [&_[role=combobox]]:py-1 [&_[role=combobox]]:px-2 [&_[role=combobox]]:text-xs">
                                  <SearchableSelect
                                    options={masterOptions.locations || []}
                                    value={row.location}
                                    onChange={(name) => updateGdItemLocation(row.itemId, name)}
                                    getKey={(loc) => loc.name}
                                    getLabel={(loc) => loc.name}
                                    placeholder="Select Location…"
                                  />
                                </div>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <button
                            type="button"
                            onClick={() => removeGdItem(row.itemId)}
                            className="text-red-500 hover:text-red-700 text-xs font-medium"
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={gdAdmissionEnabled}
                    onChange={(e) => {
                      setGdAdmissionEnabled(e.target.checked);
                      if (e.target.checked) { setGdSlipEnabled(false); setGdSlipNo(''); setGdPatientName(''); setShowGdAdmitModal(true); }
                      else { setGdAdmissionNumber(''); setGdPatientName(''); }
                    }}
                    className="w-4 h-4 accent-blue-600"
                  />
                  Admission Number
                </label>
                {gdAdmissionEnabled && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Enter admission number"
                        value={gdAdmissionNumber}
                        onChange={(e) => setGdAdmissionNumber(e.target.value)}
                        className="px-3 py-2 border border-blue-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGdAdmitModal(true)}
                        title="Search admitted patients"
                        className="shrink-0 p-2 border border-blue-300 rounded-md text-blue-600 hover:bg-blue-50"
                      >
                        <Search size={14} />
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="Patient name"
                      value={gdPatientName}
                      onChange={(e) => setGdPatientName(e.target.value)}
                      className="px-3 py-2 border border-blue-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500"
                    />
                    {gdAdmCard.no && !gdAdmCard.loading && (gdAdmCard.card ? (
                      <div className="text-xs rounded-md border border-blue-200 border-l-4 border-l-blue-600 bg-blue-50 px-3 py-2 text-slate-700">
                        <div className="font-semibold text-slate-900">{gdAdmCard.card.patientName}</div>
                        <div className="flex flex-wrap gap-x-3">
                          <span>Adm # <b>{gdAdmCard.card.admissionNo}</b></span>
                          {gdAdmCard.card.mrNo != null && <span>MR # <b>{gdAdmCard.card.mrNo}</b></span>}
                          {(gdAdmCard.card.ward || gdAdmCard.card.bed) && <span>Ward/Bed <b>{[gdAdmCard.card.ward, gdAdmCard.card.bed].filter(Boolean).join(' / ')}</b></span>}
                          <span>Admit <b>{formatDate(gdAdmCard.card.admitDate)}</b></span>
                          <span className={['closed', 'wipeout'].includes(gdAdmCard.card.status) ? 'font-semibold text-red-600' : 'font-semibold text-blue-700'}>
                            {{ active: 'Admitted', discharge: 'Discharged', closed: 'Closed', wipeout: 'Wiped out' }[gdAdmCard.card.status] || gdAdmCard.card.status}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs font-semibold text-red-600">Admission # {gdAdmCard.no} not found</div>
                    ))}
                  </div>
                )}

                <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={gdSlipEnabled}
                    onChange={(e) => {
                      setGdSlipEnabled(e.target.checked);
                      if (e.target.checked) { setGdAdmissionEnabled(false); setGdAdmissionNumber(''); setGdPatientName(''); setShowGdSlipModal(true); }
                      else { setGdSlipNo(''); setGdPatientName(''); }
                    }}
                    className="w-4 h-4 accent-blue-600"
                  />
                  Panel Slip
                </label>
                {gdSlipEnabled && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Enter panel slip #"
                        value={gdSlipNo}
                        onChange={(e) => setGdSlipNo(e.target.value)}
                        className="px-3 py-2 border border-blue-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowGdSlipModal(true)}
                        title="Search panel OPD slips"
                        className="shrink-0 p-2 border border-blue-300 rounded-md text-blue-600 hover:bg-blue-50"
                      >
                        <Search size={14} />
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="Patient name"
                      value={gdPatientName}
                      onChange={(e) => setGdPatientName(e.target.value)}
                      className="px-3 py-2 border border-blue-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={gdCommentEnabled}
                    onChange={(e) => { setGdCommentEnabled(e.target.checked); if (!e.target.checked) setGdComment(''); }}
                    className="w-4 h-4 accent-blue-600"
                  />
                  Comment
                </label>
                {gdCommentEnabled && (
                  <textarea
                    placeholder="Enter comment..."
                    value={gdComment}
                    onChange={(e) => setGdComment(e.target.value)}
                    rows={2}
                    className="px-3 py-2 border border-blue-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500 resize-none"
                  />
                )}
              </div>
            </div>

            <div className="flex gap-2">
              <Button type="submit" label={loading ? 'Saving...' : `Save GD (${gdSelectedItems.length} item${gdSelectedItems.length !== 1 ? 's' : ''})`} disabled={loading || gdSelectedItems.length === 0} />
              <Button type="button" label={loading ? 'Saving...' : 'Save & Print'} disabled={loading || gdSelectedItems.length === 0} onClick={(e) => handleCreateGD(e, true)} />
              <Button type="button" variant="secondary" label="Cancel" onClick={() => { setShowGDForm(false); setGdDepartmentId(''); setGdSelectedItems([]); setGdItemSearch(''); setGdAdmissionEnabled(false); setGdAdmissionNumber(''); setGdSlipEnabled(false); setGdSlipNo(''); setGdPatientName(''); setGdCommentEnabled(false); setGdComment(''); }} />
            </div>
          </form>
        </Card>
      )}

      {canGIN && showGINForm && (
        <Card className="mb-4" title="Create Goods Issuance (GIN)">
          <form ref={ginFormRef} onSubmit={handleCreateGIN} className="space-y-4">
            <div className="flex flex-wrap gap-3 items-end">
              <SearchableSelect
                options={(gdHeaders || []).filter((h) => h.status === 'open' && !h.isIgnored)}
                value={selectedGDHeaderId}
                onChange={(v) => { setSelectedGDHeaderId(v); setGinIssuedQtys({}); setGinUnitOptions({}); setGinSelectedUnits({}); }}
                placeholder="Select GD (by header code)"
                getLabel={(h) => `${h.code} — ${h.department?.name || '-'} [${h.status}] (${h.gdItems?.length || 0} items)${h.admissionNumber ? ` — Adm# ${h.admissionNumber}` : ''}${h.opdSlipNo ? ` — Slip# ${h.opdSlipNo}` : ''}${h.patientName ? ` (${h.patientName})` : ''}${h.createdByName ? ` — by ${h.createdByName}` : ''}`}
                getKey={(h) => h.id}
                wrapperClassName="flex-1 min-w-[220px]"
                required
              />
              <div>
                <label className="block text-xs text-slate-500 mb-1">Issue Date</label>
                <input
                  type="date"
                  value={ginIssueDate}
                  onChange={(e) => setGinIssueDate(e.target.value)}
                  min={allowBackDating ? undefined : today}
                  max={allowBackDating ? undefined : today}
                  className="px-3 py-2 border border-slate-300 rounded-md text-sm"
                  required
                />
              </div>
              <div className="relative min-w-[220px]">
                <label className="block text-xs text-slate-500 mb-1">Issued To</label>
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    ref={ginIssuedByRef}
                    type="text"
                    placeholder="Search employee..."
                    value={ginIssuedBySearch}
                    onChange={(e) => { setGinIssuedBySearch(e.target.value); setGinIssuedByOpen(true); setGinIssuedByRect(e.target.getBoundingClientRect()); setGinIssuedByHighlight(-1); if (!e.target.value) setGinIssuedById(''); }}
                    onFocus={(e) => { setGinIssuedByOpen(true); setGinIssuedByRect(e.target.getBoundingClientRect()); }}
                    onBlur={() => setTimeout(() => { setGinIssuedByOpen(false); setGinIssuedByHighlight(-1); }, 150)}
                    onKeyDown={(e) => {
                      if (!ginIssuedByOpen) { if (e.key === 'ArrowDown') { e.preventDefault(); setGinIssuedByOpen(true); setGinIssuedByRect(e.currentTarget.getBoundingClientRect()); setGinIssuedByHighlight(0); } return; }
                      if (e.key === 'ArrowDown' || e.key === 'Tab') { e.preventDefault(); setGinIssuedByHighlight((p) => Math.min(p + 1, filteredIssuedByEmployees.length - 1)); }
                      else if (e.key === 'ArrowUp') { e.preventDefault(); setGinIssuedByHighlight((p) => Math.max(p - 1, 0)); }
                      else if (e.key === 'Enter') {
                        e.preventDefault();
                        const emp = filteredIssuedByEmployees[ginIssuedByHighlight];
                        if (emp) { setGinIssuedById(String(emp.id)); setGinIssuedBySearch(`${emp.firstName} ${emp.lastName}`); setGinIssuedByOpen(false); setGinIssuedByHighlight(-1); }
                      }
                      else if (e.key === 'Escape') { setGinIssuedByOpen(false); setGinIssuedByHighlight(-1); }
                    }}
                    className="pl-9 pr-4 py-2 border border-slate-300 rounded-md text-sm w-full focus:outline-none focus:border-blue-500"
                  />
                  {ginIssuedById && <span className="absolute right-2 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-green-500" />}
                </div>
                <FloatingList
                  open={ginIssuedByOpen && filteredIssuedByEmployees.length > 0}
                  rect={ginIssuedByRect}
                  anchorRef={ginIssuedByRef}
                  listRef={ginIssuedByListRef}
                  maxHeight={300}
                  onMove={setGinIssuedByRect}
                  onClose={() => { setGinIssuedByOpen(false); setGinIssuedByHighlight(-1); }}
                >
                    {filteredIssuedByEmployees.map((emp, idx) => (
                      <div
                        key={emp.id}
                        onMouseDown={() => { setGinIssuedById(String(emp.id)); setGinIssuedBySearch(`${emp.firstName} ${emp.lastName}`); setGinIssuedByOpen(false); setGinIssuedByHighlight(-1); }}
                        className={`px-3 py-2 text-sm cursor-pointer flex justify-between items-center ${idx === ginIssuedByHighlight ? 'bg-blue-100 text-blue-900' : 'hover:bg-blue-50'}`}
                      >
                        <span className="font-medium">{emp.firstName} {emp.lastName}</span>
                        <span className="text-slate-400 text-xs">{emp.empCode || ''}</span>
                      </div>
                    ))}
                </FloatingList>
              </div>
            </div>

            {(selectedGDHeader?.admissionNumber || selectedGDHeader?.opdSlipNo) && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-50 border border-blue-200 text-xs font-medium text-blue-700 w-fit">
                  {selectedGDHeader.opdSlipNo ? 'Panel Slip #' : 'Admission #'}: <span className="font-mono">{selectedGDHeader.opdSlipNo || selectedGDHeader.admissionNumber}</span>
                </div>
                {selectedGDHeader.patientName && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-50 border border-blue-200 text-xs font-medium text-blue-700 w-fit">
                    Patient: <span>{selectedGDHeader.patientName}</span>
                  </div>
                )}
              </div>
            )}

            {selectedGDHeader && (
              <div className="border border-slate-200 rounded-md overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                      <th className="px-4 py-2 text-left font-semibold">#</th>
                      <th className="px-4 py-2 text-left font-semibold">Item</th>
                      <th className="px-4 py-2 text-left font-semibold">Stock</th>
                      <th className="px-4 py-2 text-left font-semibold">Demanded</th>
                      <th className="px-4 py-2 text-left font-semibold">Issue Qty</th>
                      <th className="px-4 py-2 text-left font-semibold">Location</th>
                      <th className="px-4 py-2 text-left font-semibold">Asset Units</th>
                      <th className="px-4 py-2 text-left font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(selectedGDHeader.gdItems || []).map((gdItem, idx) => {
                      const stock = Number(gdItem.item?.currentStock || 0);
                      const stockColor = stock <= 0 ? 'text-red-500 bg-red-50' : stock <= 10 ? 'text-orange-500 bg-orange-50' : 'text-green-600 bg-green-50';
                      const isFixedAsset = gdItem.item?.itemType === 'fixed asset';
                      const qty = Number(ginIssuedQtys[gdItem.id] ?? gdItem.quantityRequested) || 0;
                      const pickedCount = (ginSelectedUnits[gdItem.id] || []).length;
                      return (
                      <tr key={gdItem.id} className={gdItem.status === 'closed' ? 'opacity-40' : ''}>
                        <td className="px-4 py-2 text-slate-500">{idx + 1}</td>
                        <td className="px-4 py-2 font-medium">{gdItem.item?.name || '-'}</td>
                        <td className="px-4 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${stockColor}`}>{stock}</span>
                        </td>
                        <td className="px-4 py-2 text-slate-600">{gdItem.quantityRequested}</td>
                        <td className="px-4 py-2">
                          <input
                            type="number"
                            min="0"
                            placeholder={gdItem.quantityRequested}
                            value={ginIssuedQtys[gdItem.id] ?? ''}
                            onChange={(e) => {
                              setGinIssuedQtys((prev) => ({ ...prev, [gdItem.id]: e.target.value }));
                              setGinSelectedUnits((prev) => ({ ...prev, [gdItem.id]: [] }));
                            }}
                            disabled={gdItem.status === 'closed'}
                            className="px-2 py-1 border border-slate-300 rounded text-sm w-24 focus:outline-none focus:border-blue-500 disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-4 py-2 text-slate-600">{gdItem.location || '—'}</td>
                        <td className="px-4 py-2">
                          {isFixedAsset ? (
                            <button
                              type="button"
                              onClick={() => openGinUnitPicker(gdItem)}
                              disabled={gdItem.status === 'closed' || qty <= 0}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                pickedCount === qty && qty > 0
                                  ? 'text-green-700 border-green-300 bg-green-50 hover:bg-green-100'
                                  : 'text-blue-600 border-blue-200 hover:bg-blue-50'
                              }`}
                            >
                              Select ({pickedCount}/{qty})
                            </button>
                          ) : (
                            <span className="text-xs text-slate-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2 capitalize text-xs">
                          <span className={`px-2 py-0.5 rounded-full font-medium ${gdItem.status === 'closed' ? 'bg-green-100 text-green-700' : gdItem.status === 'partial' ? 'bg-yellow-100 text-yellow-700' : 'bg-blue-100 text-blue-700'}`}>
                            {gdItem.status}
                          </span>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex gap-2">
              <Button type="submit" label={loading ? 'Saving...' : 'Save GIN'} disabled={loading || !selectedGDHeaderId} />
              <Button type="button" label={loading ? 'Saving...' : 'Save & Print'} disabled={loading || !selectedGDHeaderId} onClick={(e) => handleCreateGIN(e, true)} />
              <Button type="button" variant="secondary" label="Cancel" onClick={() => { setShowGINForm(false); setSelectedGDHeaderId(''); setGinIssuedQtys({}); setGinIssuedById(''); setGinIssuedBySearch(''); setGinUnitOptions({}); setGinSelectedUnits({}); }} />
            </div>
          </form>
        </Card>
      )}

      {/* GIN — Select Asset Units (fixed-asset lines only) */}
      {ginUnitPickerFor && (() => {
        const gdItem = ginUnitPickerFor;
        const qty = Number(ginIssuedQtys[gdItem.id] ?? gdItem.quantityRequested) || 0;
        const options = ginUnitOptions[gdItem.id] || [];
        const selected = ginSelectedUnits[gdItem.id] || [];
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="bg-white w-full max-w-lg rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]">
              <div className="bg-blue-50 border-b border-blue-100 px-5 py-3 flex items-center justify-between shrink-0">
                <h2 className="text-sm font-bold text-blue-800">Select Asset Units — {gdItem.item?.name}</h2>
                <button onClick={() => setGinUnitPickerFor(null)} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
              </div>
              <div className="px-5 py-3 border-b border-slate-100 text-xs text-slate-500 shrink-0">
                {selected.length} / {qty} selected — only "working" units show here
              </div>
              <div className="overflow-y-auto px-5 py-3">
                {ginUnitLoading ? (
                  <div className="text-center text-sm text-slate-400 py-8">Loading…</div>
                ) : options.length === 0 ? (
                  <div className="text-center text-sm text-slate-400 py-8">No available (working) unit found</div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {options.map((inst) => {
                      const checked = selected.includes(inst.id);
                      const disabled = !checked && selected.length >= qty;
                      return (
                        <label key={inst.id} className={`flex items-center gap-2 text-sm px-2 py-1.5 border rounded-md ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:bg-slate-50'} ${checked ? 'border-blue-300 bg-blue-50' : 'border-slate-200'}`}>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggleGinUnit(gdItem.id, inst.id)}
                          />
                          <span className="font-mono text-xs">{inst.assetTag}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 px-5 py-3 border-t border-slate-100 shrink-0">
                <Button type="button" variant="secondary" size="sm" label="Cancel" onClick={() => setGinUnitPickerFor(null)} />
                <Button
                  type="button"
                  size="sm"
                  label="Done"
                  disabled={selected.length !== qty}
                  onClick={() => setGinUnitPickerFor(null)}
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* {canGD && (
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-semibold text-slate-700">📋 GD Records</p>
        <button
          onClick={() => setShowGDTable((prev) => !prev)}
          className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
        >
          {showGDTable ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showGDTable ? 'Hide' : 'Show'}
        </button>
      </div>
      )} */}

      {/* {canGD && showGDTable && (
      <Card className="p-0 overflow-hidden mb-6">
        <div className="p-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search GD..."
                value={gdQuery}
                onChange={(e) => setGdQuery(e.target.value)}
                className="pl-9 pr-4 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:border-blue-500 w-56"
              />
            </div>

            <select
              value={gdFilters.status}
              onChange={(e) => setGdFilters((p) => ({ ...p, status: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              <option value="">All Status</option>
              <option value="open">Open</option>
              <option value="partial">Partial</option>
              <option value="closed">Closed</option>
            </select>

            <select
              value={gdFilters.departmentId}
              onChange={(e) => setGdFilters((p) => ({ ...p, departmentId: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              <option value="">All Departments</option>
              {(masterOptions.departments || []).map((dep) => (
                <option key={dep.id} value={dep.id}>{dep.name}</option>
              ))}
            </select>

            <select
              value={gdFilters.categoryId}
              onChange={(e) => setGdFilters((p) => ({ ...p, categoryId: e.target.value, subcategoryId: '' }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              <option value="">All Categories</option>
              {(masterOptions.categories || []).map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>

            <select
              value={gdFilters.subcategoryId}
              onChange={(e) => setGdFilters((p) => ({ ...p, subcategoryId: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              <option value="">All Subcategories</option>
              {filteredGdSubcategories.map((sub) => (
                <option key={sub.id} value={sub.id}>{sub.name}</option>
              ))}
            </select>

            <input
              type="date"
              value={gdFilters.dateFrom}
              onChange={(e) => setGdFilters((p) => ({ ...p, dateFrom: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
            <input
              type="date"
              value={gdFilters.dateTo}
              onChange={(e) => setGdFilters((p) => ({ ...p, dateTo: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            />

            <Button label="Apply" size="sm" variant="outline" onClick={applyGDFilters} />
            <Button label="Reset" size="sm" variant="secondary" onClick={resetGDFilters} />
          </div>

          <div className="flex items-center gap-2">
            <p className="text-xs text-slate-500">{filteredGDRows.length} GD(s)</p>
            <Button
              label="Excel"
              icon={Download}
              size="sm"
              variant="outline"
              onClick={() => exportRowsToExcel({ fileName: 'inventory-gd-report', sheetName: 'GD', rows: gdExportRows })}
            />
            <Button
              label="PDF"
              icon={FileText}
              size="sm"
              variant="outline"
              onClick={() => exportRowsToPdf({ fileName: 'inventory-gd-report', title: 'GD Report', rows: gdExportRows })}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                <th className="px-6 py-4 font-semibold">GD No</th>
                <th className="px-6 py-4 font-semibold">Item</th>
                <th className="px-6 py-4 font-semibold">Department</th>
                <th className="px-6 py-4 font-semibold">Qty Requested</th>
                <th className="px-6 py-4 font-semibold">Request Date</th>
                <th className="px-6 py-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredGDRows.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-6 py-12 text-center text-slate-500">No GD records found.</td>
                </tr>
              ) : (
                filteredGDRows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-6 py-4">{row.code}</td>
                    <td className="px-6 py-4">{row.item?.name || '-'}</td>
                    <td className="px-6 py-4">{row.department?.name || '-'}</td>
                    <td className="px-6 py-4">{row.quantityRequested}</td>
                    <td className="px-6 py-4">{formatDate(row.requestDate)}</td>
                    <td className="px-6 py-4 capitalize">{row.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
      )} */}

      {/* {canGIN && (
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-semibold text-slate-700">📦 GIN Records</p>
        <button
          onClick={() => setShowGINTable((prev) => !prev)}
          className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
        >
          {showGINTable ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {showGINTable ? 'Hide' : 'Show'}
        </button>
      </div>
      )}

      {canGIN && showGINTable && (
      <Card className="p-0 overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex justify-between items-center bg-slate-50">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input 
                type="text" 
                placeholder="Search Issue Notes..." 
                value={ginQuery}
                onChange={(e) => setGinQuery(e.target.value)}
                className="pl-9 pr-4 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:border-blue-500 w-56"
              />
            </div>

            <select
              value={ginFilters.departmentId}
              onChange={(e) => setGinFilters((p) => ({ ...p, departmentId: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              <option value="">All Departments</option>
              {(masterOptions.departments || []).map((dep) => (
                <option key={dep.id} value={dep.id}>{dep.name}</option>
              ))}
            </select>

            <select
              value={ginFilters.categoryId}
              onChange={(e) => setGinFilters((p) => ({ ...p, categoryId: e.target.value, subcategoryId: '' }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              <option value="">All Categories</option>
              {(masterOptions.categories || []).map((cat) => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </select>

            <select
              value={ginFilters.subcategoryId}
              onChange={(e) => setGinFilters((p) => ({ ...p, subcategoryId: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            >
              <option value="">All Subcategories</option>
              {filteredGinSubcategories.map((sub) => (
                <option key={sub.id} value={sub.id}>{sub.name}</option>
              ))}
            </select>

            <input
              type="date"
              value={ginFilters.dateFrom}
              onChange={(e) => setGinFilters((p) => ({ ...p, dateFrom: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
            <input
              type="date"
              value={ginFilters.dateTo}
              onChange={(e) => setGinFilters((p) => ({ ...p, dateTo: e.target.value }))}
              className="px-3 py-2 border border-slate-300 rounded-md text-sm"
            />

            <Button label="Apply" size="sm" variant="outline" onClick={applyGINFilters} />
            <Button label="Reset" size="sm" variant="secondary" onClick={resetGINFilters} />
          </div>

          <div className="flex items-center gap-2">
            <p className="text-xs text-slate-500">{filteredGINRows.length} GIN(s)</p>
            <Button
              label="Excel"
              icon={Download}
              size="sm"
              variant="outline"
              onClick={() => exportRowsToExcel({ fileName: 'inventory-gin-report', sheetName: 'GIN', rows: ginExportRows })}
            />
            <Button
              label="PDF"
              icon={FileText}
              size="sm"
              variant="outline"
              onClick={() => exportRowsToPdf({ fileName: 'inventory-gin-report', title: 'GIN Report', rows: ginExportRows })}
            />
            <Button
              label="Print All"
              icon={Printer}
              size="sm"
              variant="outline"
              onClick={() => printAllGINs(filteredGINRows)}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider border-b border-slate-200">
                <th className="px-6 py-4 font-semibold">GIN No</th>
                <th className="px-6 py-4 font-semibold">GD Ref</th>
                <th className="px-6 py-4 font-semibold">Department</th>
                <th className="px-6 py-4 font-semibold">Items Issued</th>
                <th className="px-6 py-4 font-semibold">Issue Date</th>
                <th className="px-6 py-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredGINRows.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-6 py-12 text-center text-slate-500">
                    No Issuance Note (GIN) records found.
                  </td>
                </tr>
              ) : (
                filteredGINRows.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="px-6 py-4 font-medium">{row.code}</td>
                    <td className="px-6 py-4 text-slate-500">{row.gdHeader?.code || row.gd?.code || '-'}</td>
                    <td className="px-6 py-4">{row.department?.name || row.gdHeader?.department?.name || '-'}</td>
                    <td className="px-6 py-4">
                      {row.ginItems && row.ginItems.length > 0 ? (
                        <ul className="space-y-0.5">
                          {row.ginItems.map((gi) => (
                            <li key={gi.id} className="text-sm">
                              {gi.item?.name || '-'} <span className="text-slate-400">× {gi.issuedQuantity}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-sm">{row.item?.name || '-'} × {row.issuedQuantity ?? '-'}</span>
                      )}
                    </td>
                    <td className="px-6 py-4">{formatDate(row.issueDate)}</td>
                    <td className="px-6 py-4 text-right">
                      <button
                        title="Print GIN"
                        onClick={() => printGINDocument(row)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded-md hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
      )} */}
    </div>
  );
}
