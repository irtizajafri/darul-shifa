import { useEffect, useState, useRef } from 'react';
import { SLIP_DEPARTMENTS } from '../adminExpense';
import { Plus, Pencil, Trash2, Search, PlusCircle, X, Upload, Baby } from 'lucide-react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import ClinicMenuBar from '../../../components/clinic/ClinicMenuBar';
import PageHeader from '../../../components/shared/PageHeader';
import Modal from '../../../components/ui/Modal';
import Button from '../../../components/ui/Button';
import Input from '../../../components/ui/Input';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import { useClinicStore } from '../../../store/useClinicStore';
import './ClinicParameterPage.scss';
import './ClinicDoctorPage.scss';
import { useShallow } from 'zustand/react/shallow';
import { API_BASE_URL } from '../../../config';

const API = `${API_BASE_URL}/api/clinic`;

// Parse Excel in "Sr# | Test Name | Rate (Rs.)" format
// Row 0 may be a department title (e.g. "ULTRA SOUND") or directly headers
function parseRatesExcel(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const wb = XLSX.read(e.target.result, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        if (raw.length < 2) return resolve({ deptTitle: '', rows: [] });

        // Detect if row 0 is a proper column-header row vs a department title.
        // A title like "OUTSIDE TEST" contains the word "test" but is a single cell —
        // a real header has multiple column signals (Sr# + Test Name + Rate).
        const cells0    = raw[0].map((c) => String(c).toLowerCase().replace(/[\s()#.]/g, ''));
        const nonEmpty0 = cells0.filter(Boolean).length;
        const hasSr   = cells0.some((h) => h.startsWith('sr') || h === 'no' || h === 'srno');
        const hasName = cells0.some((h) => h.includes('test') || h.includes('name'));
        const hasRate = cells0.some((h) => h.includes('rate') || h.includes('rs') || h.includes('fee'));
        const isHeader0 =
          (hasSr && hasName) || (hasName && hasRate) || (hasSr && hasRate) ||
          (nonEmpty0 >= 2 && (hasSr || hasName || hasRate));
        const headerRowIdx = isHeader0 ? 0 : 1;
        const deptTitle = !isHeader0 ? String(raw[0][0] || '').trim() : '';
        const dataStart = headerRowIdx + 1;

        // Find columns: Sr#, Test Name, Rate (Rs.)
        const headers = raw[headerRowIdx].map((h) => String(h).toLowerCase().replace(/[\s()#.]/g, ''));
        const srIdx   = headers.findIndex((h) => h.startsWith('sr') || h === 'no');
        const nameIdx = headers.findIndex((h) => h.includes('test') || h.includes('name'));
        const rateIdx = headers.findIndex((h) => h.includes('rate') || h.includes('rs') || h.includes('fee'));

        const rows = [];
        for (let i = dataStart; i < raw.length; i++) {
          const r = raw[i];
          const testName = String(nameIdx >= 0 ? r[nameIdx] : r[1] || '').trim();
          if (!testName) continue;
          const normalFees = rateIdx >= 0 ? Number(r[rateIdx]) || 0 : 0;
          rows.push({ testName, normalFees });
        }
        resolve({ deptTitle, rows });
      } catch (err) { reject(err); }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const EMPTY_FORM = {
  code: '', name: '', speciality: '', qualification: '',
  staffCategoryId: '', status: 'active', consultantDays: [],
  administrativeExpenseEnabled: false, administrativeExpenseRate: '',
  // [] = every department (migration 094)
  adminExpenseDepartments: [],
};

// Panel part's live split under the inputs: 300 at 60% → Doctor 180 ·
// Hospital 120.
const fmtSplit = (n) => (Math.round(n * 100) / 100).toLocaleString('en-PK');
function panelSplitText(f) {
  const rate = Number(f.panelRate) || 0;
  const pct = Number(f.panelPercent) || 0;
  if (rate > 0 && pct > 0 && pct <= 100) return `Doctor ${fmtSplit(rate * pct / 100)} · Hospital ${fmtSplit(rate - rate * pct / 100)}`;
  if (pct > 0 && pct <= 100) return `${pct}% of Normal Charges to the doctor`;
  if (rate > 0) return 'Percentage empty: the Normal Fees rule applies';
  return 'Empty: panel slips use Normal Charges / Normal Fees';
}

const EMPTY_SUBDEPT = {
  departmentId: '', subDeptId: '', consultantDays: [], fromTime: '', toTime: '',
  normalCharges: '', oddCharges: '',
  paymentType: 'amount', normalFees: '', oddFees: '',
  onCall: false,
  priceEditable: false, quantityEditable: false,
  // Panel (owner, 2026-12-16; migration 108): a panel slip's rate and the
  // doctor's share of it in %.
  panelRate: '', panelPercent: '',
};

export default function ClinicDoctorPage() {
  const {
    doctors, departments, subDepartments, staffCategories, loading,
    fetchDoctors, fetchDepartments, fetchSubDepartments, fetchStaffCategories,
    createDoctor, updateDoctor, deleteDoctor, updateDoctorAntenatalRate,
  } = useClinicStore(useShallow((s) => ({ doctors: s.doctors, departments: s.departments, subDepartments: s.subDepartments, staffCategories: s.staffCategories, loading: s.loading, fetchDoctors: s.fetchDoctors, fetchDepartments: s.fetchDepartments, fetchSubDepartments: s.fetchSubDepartments, fetchStaffCategories: s.fetchStaffCategories, createDoctor: s.createDoctor, updateDoctor: s.updateDoctor, deleteDoctor: s.deleteDoctor, updateDoctorAntenatalRate: s.updateDoctorAntenatalRate })));

  const [query, setQuery] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [activeTab, setActiveTab] = useState('main');
  const [form, setForm] = useState(EMPTY_FORM);
  const [subDeptRows, setSubDeptRows] = useState([]);
  const [subDeptForm, setSubDeptForm] = useState(EMPTY_SUBDEPT);
  const [editingRowIdx, setEditingRowIdx] = useState(null); // null = adding new; index = editing that row (double-click)
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [antenatalRateDoctor, setAntenatalRateDoctor] = useState(null);
  const [antenatalRateValue, setAntenatalRateValue] = useState('');
  const [savingAntenatalRate, setSavingAntenatalRate] = useState(false);
  const [bulkRate, setBulkRate] = useState('');
  const [selectedRows, setSelectedRows] = useState([]);

  // Upload Excel states
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadDoctorId, setUploadDoctorId] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadRows, setUploadRows] = useState([]);
  const [uploadDeptTitle, setUploadDeptTitle] = useState('');
  const [detectedTitle, setDetectedTitle] = useState(''); // file ka title row — sirf suggestion, auto-fill nahi
  const [uploadParsing, setUploadParsing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const uploadFileRef = useRef(null);

  useEffect(() => {
    fetchDoctors();
    fetchDepartments();
    fetchSubDepartments();
    fetchStaffCategories();
  }, [fetchDoctors, fetchDepartments, fetchSubDepartments, fetchStaffCategories]);

  const filtered = doctors.filter((d) =>
    d.name.toLowerCase().includes(query.toLowerCase()) ||
    d.code.toLowerCase().includes(query.toLowerCase())
  );

  // Sub-depts filtered by selected department
  const availableSubDepts = subDepartments.filter(
    (sd) => String(sd.departmentId) === String(subDeptForm.departmentId)
  );

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setSubDeptRows([]);
    setSubDeptForm(EMPTY_SUBDEPT);
    setEditingRowIdx(null);
    setActiveTab('main');
    setShowModal(true);
  }

  function openEdit(doc) {
    setEditing(doc);
    setForm({
      code: doc.code,
      name: doc.name,
      speciality: doc.speciality || '',
      qualification: doc.qualification || '',
      staffCategoryId: doc.staffCategoryId ? String(doc.staffCategoryId) : '',
      status: doc.status,
      consultantDays: doc.consultantDays || [],
      administrativeExpenseEnabled: Boolean(doc.administrativeExpenseEnabled),
      administrativeExpenseRate: doc.administrativeExpenseRate ? String(doc.administrativeExpenseRate) : '',
      adminExpenseDepartments: Array.isArray(doc.adminExpenseDepartments) ? doc.adminExpenseDepartments : [],
    });
    setSubDeptRows(
      (doc.subDepts || []).map((s) => ({
        id: s.id,
        departmentId: String(s.subDept.department.id),
        subDeptId: String(s.subDeptId),
        subDeptName: s.subDept.name,
        deptName: s.subDept.department.name,
        consultantDays: s.consultantDays || [],
        fromTime: s.fromTime || '',
        toTime: s.toTime || '',
        normalCharges: String(s.normalCharges),
        oddCharges: String(s.oddCharges),
        paymentType: s.paymentType,
        normalFees: String(s.normalFees),
        oddFees: String(s.oddFees),
        onCall: s.onCall,
        priceEditable: s.priceEditable || false,
        quantityEditable: s.quantityEditable || false,
        panelRate: Number(s.panelRate) ? String(s.panelRate) : '',
        panelPercent: Number(s.panelPercent) ? String(s.panelPercent) : '',
      }))
    );
    setSubDeptForm(EMPTY_SUBDEPT);
    setEditingRowIdx(null);
    setActiveTab('main');
    setShowModal(true);
  }

  function closeModal() {
    setShowModal(false);
    setEditing(null);
    setForm(EMPTY_FORM);
    setSubDeptRows([]);
    setSubDeptForm(EMPTY_SUBDEPT);
    setEditingRowIdx(null);
  }

  function toggleDay(day) {
    setForm((f) => ({
      ...f,
      consultantDays: f.consultantDays.includes(day)
        ? f.consultantDays.filter((d) => d !== day)
        : [...f.consultantDays, day],
    }));
  }

  function addSubDeptRow() {
    if (!subDeptForm.subDeptId) return toast.error('Select a sub department');
    if (Number(subDeptForm.panelPercent) > 100 || Number(subDeptForm.panelPercent) < 0) return toast.error('Panel Percentage must be between 0 and 100');
    const subDept = subDepartments.find((s) => String(s.id) === String(subDeptForm.subDeptId));
    const dept = departments.find((d) => String(d.id) === String(subDeptForm.departmentId));

    // Editing an existing row (double-click) — update it in place instead of adding a new one.
    if (editingRowIdx !== null) {
      const alreadyAdded = subDeptRows.some((r, i) =>
        i !== editingRowIdx && String(r.subDeptId) === String(subDeptForm.subDeptId)
      );
      if (alreadyAdded) return toast.error('Sub department already added');
      setSubDeptRows((rows) => rows.map((r, i) => (
        i === editingRowIdx
          ? { ...subDeptForm, id: r.id, subDeptName: subDept?.name || '', deptName: dept?.name || '', consultantDays: subDeptForm.consultantDays || [] }
          : r
      )));
      setSubDeptForm(EMPTY_SUBDEPT);
      setEditingRowIdx(null);
      toast.success('Row updated');
      return;
    }

    const alreadyAdded = subDeptRows.some((r) => String(r.subDeptId) === String(subDeptForm.subDeptId));
    if (alreadyAdded) return toast.error('Sub department already added');
    setSubDeptRows((rows) => [
      ...rows,
      {
        ...subDeptForm,
        subDeptName: subDept?.name || '',
        deptName: dept?.name || '',
        consultantDays: subDeptForm.consultantDays || [],
      },
    ]);
    setSubDeptForm(EMPTY_SUBDEPT);
  }

  function editSubDeptRow(idx) {
    const row = subDeptRows[idx];
    setSubDeptForm({
      departmentId: row.departmentId,
      subDeptId: row.subDeptId,
      consultantDays: row.consultantDays || [],
      fromTime: row.fromTime || '',
      toTime: row.toTime || '',
      normalCharges: row.normalCharges || '',
      oddCharges: row.oddCharges || '',
      paymentType: row.paymentType || 'amount',
      normalFees: row.normalFees || '',
      oddFees: row.oddFees || '',
      onCall: row.onCall || false,
      priceEditable: row.priceEditable || false,
      quantityEditable: row.quantityEditable || false,
      panelRate: row.panelRate || '',
      panelPercent: row.panelPercent || '',
    });
    setEditingRowIdx(idx);
  }

  function cancelEditSubDeptRow() {
    setSubDeptForm(EMPTY_SUBDEPT);
    setEditingRowIdx(null);
  }

  function removeSubDeptRow(idx) {
    setSubDeptRows((rows) => rows.filter((_, i) => i !== idx));
    setSelectedRows((s) => s.filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i)));
    if (editingRowIdx === idx) { setSubDeptForm(EMPTY_SUBDEPT); setEditingRowIdx(null); }
  }

  const allSelected = subDeptRows.length > 0 && selectedRows.length === subDeptRows.length;

  function toggleSelectAll() {
    setSelectedRows(allSelected ? [] : subDeptRows.map((_, i) => i));
  }

  function toggleSelectRow(idx) {
    setSelectedRows((s) => s.includes(idx) ? s.filter((i) => i !== idx) : [...s, idx]);
  }

  function applyBulkRate() {
    if (!bulkRate && bulkRate !== 0) return toast.error('Enter a rate first');
    if (!selectedRows.length) return toast.error('Select sub-departments first');
    setSubDeptRows((rows) =>
      rows.map((r, i) =>
        selectedRows.includes(i)
          ? { ...r, paymentType: 'percent', normalFees: String(bulkRate), oddFees: String(bulkRate) }
          : r
      )
    );
    toast.success(`${bulkRate}% applied to ${selectedRows.length} sub-dept(s)`);
  }

  // Administrative Expense by department (owner, 2026-12-04; migration 094):
  // an empty saved list means every department — shown with all ticked.
  const norm = (x) => String(x || '').trim().toLowerCase();
  const adminDeptsTicked = () => {
    const saved = form.adminExpenseDepartments || [];
    if (!saved.length) return form.adminExpenseDeptsNone ? [] : [...SLIP_DEPARTMENTS];
    return SLIP_DEPARTMENTS.filter((d) => saved.some((x) => norm(x) === norm(d)));
  };
  const toggleAdminDept = (dept) => {
    const now = adminDeptsTicked();
    const next = now.some((d) => norm(d) === norm(dept)) ? now.filter((d) => norm(d) !== norm(dept)) : [...now, dept];
    setForm((f) => ({
      ...f,
      adminExpenseDepartments: next.length === SLIP_DEPARTMENTS.length ? [] : next,
      // remembers "nothing ticked" (an empty list would mean every department)
      adminExpenseDeptsNone: next.length === 0,
    }));
  };

  async function handleSave() {
    if (!form.code.trim()) return toast.error('Code is required');
    if (!form.name.trim()) return toast.error('Name is required');
    if (form.administrativeExpenseEnabled && adminDeptsTicked().length === 0) {
      return toast.error('Administrative Expenses: tick at least one department (or turn Administrative Expenses off)');
    }
    setSaving(true);
    const payload = {
      ...form,
      staffCategoryId: form.staffCategoryId || null,
      administrativeExpenseRate: parseFloat(form.administrativeExpenseRate) || 0,
      // Every department ticked = [] (any department, incl. ones added later).
      adminExpenseDepartments: adminDeptsTicked().length === SLIP_DEPARTMENTS.length ? [] : adminDeptsTicked(),
      subDepts: subDeptRows.map((r) => ({
        subDeptId: r.subDeptId,
        consultantDays: r.consultantDays || [],
        fromTime: r.fromTime || null,
        toTime: r.toTime || null,
        normalCharges: parseFloat(r.normalCharges) || 0,
        oddCharges: parseFloat(r.oddCharges) || 0,
        paymentType: r.paymentType,
        normalFees: parseFloat(r.normalFees) || 0,
        oddFees: parseFloat(r.oddFees) || 0,
        onCall: r.onCall,
        priceEditable: r.priceEditable || false,
        quantityEditable: r.quantityEditable || false,
        panelRate: parseFloat(r.panelRate) || 0,
        panelPercent: parseFloat(r.panelPercent) || 0,
      })),
    };
    try {
      if (editing) {
        await updateDoctor(editing.id, payload);
        toast.success('Doctor updated');
      } else {
        await createDoctor(payload);
        toast.success('Doctor created');
      }
      closeModal();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Upload Excel handlers
  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadFile(file);
    setUploadParsing(true);
    try {
      const { deptTitle, rows } = await parseRatesExcel(file);
      setUploadRows(rows);
      setDetectedTitle(deptTitle);
      // Sirf jab file ka title kisi EXISTING department se EXACTLY match kare to auto-select
      // (safe — ye real department hai). Warna blank rehta hai, user dropdown se sahi dept chune.
      const match = departments.find(
        (d) => d.name.trim().toLowerCase() === (deptTitle || '').trim().toLowerCase()
      );
      setUploadDeptTitle(match ? match.name : '');
      toast.success(`${rows.length} tests found${match ? ` — Department: ${match.name}` : ' — now choose the Department'}`);
    } catch {
      toast.error('Excel parse failed');
      setUploadRows([]);
    } finally {
      setUploadParsing(false);
    }
  }

  async function handleUploadSubmit() {
    if (!uploadDoctorId) return toast.error('Select a doctor first');
    if (uploadRows.length === 0) return toast.error('No rows found in the Excel file');
    if (!uploadDeptTitle.trim()) return toast.error('Enter the Department name (no title found in the Excel file)');
    setUploading(true);
    try {
      const uploadDoctor = doctors.find((d) => String(d.id) === uploadDoctorId);
      const res = await fetch(`${API}/doctors/${uploadDoctorId}/import-rates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows: uploadRows, deptTitle: uploadDeptTitle, doctorName: uploadDoctor?.name || '' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Upload failed');
      const r = data.data;
      toast.success(`${r.matched} imported (${r.created} new, ${r.updated} updated)`);
      if (r.notFound?.length) toast(`${r.notFound.length} test names did not match`, { icon: '⚠' });
      const savedId = uploadDoctorId;
      const savedName = uploadDoctor?.name || '';
      setShowUploadModal(false);
      setUploadDoctorId('');
      setUploadFile(null);
      setUploadRows([]);
      setUploadDeptTitle('');
      setDetectedTitle('');
      if (uploadFileRef.current) uploadFileRef.current.value = '';
      await fetchDoctors();
      const { doctors: freshDoctors } = useClinicStore.getState();
      const freshDoc = freshDoctors.find((d) => String(d.id) === savedId)
                    || freshDoctors.find((d) => d.name === savedName);
      if (freshDoc) { openEdit(freshDoc); setActiveTab('subdept'); }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  }

  function closeUploadModal() {
    setShowUploadModal(false);
    setUploadDoctorId('');
    setUploadFile(null);
    setUploadRows([]);
    setUploadDeptTitle('');
    setDetectedTitle('');
    if (uploadFileRef.current) uploadFileRef.current.value = '';
  }

  function openUploadForDoctor(doc) {
    setUploadDoctorId(String(doc.id));
    setUploadFile(null);
    setUploadRows([]);
    setUploadDeptTitle('');
    setDetectedTitle('');
    if (uploadFileRef.current) uploadFileRef.current.value = '';
    setShowUploadModal(true);
  }

  async function handleDelete(doc) {
    try {
      await deleteDoctor(doc.id);
      toast.success('Doctor deleted');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setConfirmDelete(null);
    }
  }

  // Quick "Antenatal" rate — a flat per-doctor fee, editable straight from
  // the doctor list instead of the full Sub Dept tab (auto-fills Antenatal
  // registration's amount when this doctor is picked as Under Treatment).
  function openAntenatalRate(doc) {
    setAntenatalRateDoctor(doc);
    setAntenatalRateValue(String(doc.antenatalRate || 0));
  }

  async function saveAntenatalRate() {
    setSavingAntenatalRate(true);
    try {
      await updateDoctorAntenatalRate(antenatalRateDoctor.id, Number(antenatalRateValue) || 0);
      toast.success('Antenatal rate updated');
      setAntenatalRateDoctor(null);
    } catch (err) {
      toast.error(err.message || 'Failed to update rate');
    } finally {
      setSavingAntenatalRate(false);
    }
  }

  return (
    <div className="clinic-parameter-page">
      <ClinicMenuBar />

      <div className="cpp-body">
        <PageHeader
          breadcrumbs={[
            { label: 'Clinic', link: '/clinic-module' },
            { label: 'Parameters' },
            { label: 'Doctors / Consultant' },
          ]}
          title="Doctors / Consultant"
          actionLabel="Add Doctor"
          actionIcon={Plus}
          onAction={openAdd}
        />

        <div className="cpp-toolbar">
          <div className="cpp-search">
            <Search className="cpp-search-icon" />
            <input
              type="text"
              placeholder="Search by name or code..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="cpp-search-input"
            />
          </div>
          <div className="cpp-toolbar-right">
            <span className="cpp-count">{filtered.length} record{filtered.length !== 1 ? 's' : ''}</span>
          </div>
        </div>

        <div className="cpp-table-wrap">
          {loading ? (
            <p className="cpp-empty">Loading...</p>
          ) : filtered.length === 0 ? (
            <p className="cpp-empty">No doctors found.</p>
          ) : (
            <table className="cpp-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Speciality</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Days</th>
                  <th className="cpp-actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((doc, i) => (
                  <tr key={doc.id}>
                    <td className="cpp-num">{i + 1}</td>
                    <td className="font-mono text-xs">{doc.code}</td>
                    <td>{doc.name}</td>
                    <td className="text-slate-500">{doc.speciality || '—'}</td>
                    <td className="text-slate-500">{doc.staffCategory?.name || '—'}</td>
                    <td>
                      <span className={`cdp-badge ${doc.status === 'active' ? 'cdp-badge--active' : 'cdp-badge--inactive'}`}>
                        {doc.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="text-slate-500 text-xs">{[...new Set((doc.subDepts || []).flatMap(s => s.consultantDays || []))].join(', ') || '—'}</td>
                    <td className="cpp-actions">
                      <button className="cpp-btn-icon cpp-edit" onClick={() => openEdit(doc)} title="Edit">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button className="cpp-btn-icon cdp-upload-row-btn" onClick={() => openUploadForDoctor(doc)} title="Upload Excel">
                        <Upload className="w-3.5 h-3.5" />
                      </button>
                      <button className="cpp-btn-icon" onClick={() => openAntenatalRate(doc)} title="Antenatal Rate">
                        <Baby className="w-3.5 h-3.5" />
                      </button>
                      <button className="cpp-btn-icon cpp-delete" onClick={() => setConfirmDelete(doc)} title="Delete">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add / Edit Modal */}
      <Modal isOpen={showModal} onClose={closeModal} title={editing ? 'Edit Doctor' : 'Add Doctor'} size="xl">
        {/* Tabs */}
        <div className="cdp-tabs">
          <button
            className={`cdp-tab ${activeTab === 'main' ? 'cdp-tab--active' : ''}`}
            onClick={() => setActiveTab('main')}
          >
            Main Info
          </button>
          <button
            className={`cdp-tab ${activeTab === 'subdept' ? 'cdp-tab--active' : ''}`}
            onClick={() => setActiveTab('subdept')}
          >
            Sub Dept Info
            {subDeptRows.length > 0 && <span className="cdp-tab-badge">{subDeptRows.length}</span>}
          </button>
        </div>

        {/* Tab 1: Main Info */}
        {activeTab === 'main' && (
          <div className="cdp-tab-content">
            <div className="cdp-grid-2">
              <Input
                label="Doctor Code"
                required
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                placeholder="e.g. DR-001"
              />
              <Input
                label="Doctor Name"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Full name"
              />
              <Input
                label="Speciality"
                value={form.speciality}
                onChange={(e) => setForm((f) => ({ ...f, speciality: e.target.value }))}
                placeholder="e.g. Cardiologist"
              />
              <Input
                label="Qualification"
                value={form.qualification}
                onChange={(e) => setForm((f) => ({ ...f, qualification: e.target.value }))}
                placeholder="e.g. MBBS, FCPS"
              />
            </div>

            <div className="cdp-grid-2 mt-4">
              <div className="cdp-field">
                <label className="cdp-label">Staff Category</label>
                <select
                  className="cdp-select"
                  value={form.staffCategoryId}
                  onChange={(e) => setForm((f) => ({ ...f, staffCategoryId: e.target.value }))}
                >
                  <option value="">— Select Category —</option>
                  {staffCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div className="cdp-field">
                <label className="cdp-label">Status</label>
                <div className="cdp-radio-group">
                  {['active', 'inactive'].map((s) => (
                    <label key={s} className="cdp-radio">
                      <input
                        type="radio"
                        name="status"
                        value={s}
                        checked={form.status === s}
                        onChange={() => setForm((f) => ({ ...f, status: s }))}
                      />
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="cdp-field mt-4">
              <label className="cdp-label">Working Days</label>
              <div className="cdp-days">
                {DAYS.map((day) => (
                  <button
                    key={day}
                    type="button"
                    className={`cdp-day-btn ${form.consultantDays.includes(day) ? 'cdp-day-btn--on' : ''}`}
                    onClick={() => setForm((f) => ({
                      ...f,
                      consultantDays: f.consultantDays.includes(day)
                        ? f.consultantDays.filter((d) => d !== day)
                        : [...f.consultantDays, day],
                    }))}
                  >
                    {day}
                  </button>
                ))}
              </div>
            </div>

            {/* Step 1 of the Administrative Expenses feature — parameter
                only. Slip-side auto-add (when this doctor is picked on an
                OPD visit) is separate, later work. */}
            <div className="cdp-field mt-4">
              <label className="cdp-radio">
                <input
                  type="checkbox"
                  checked={form.administrativeExpenseEnabled}
                  onChange={(e) => setForm((f) => ({ ...f, administrativeExpenseEnabled: e.target.checked }))}
                />
                Administrative Expenses
              </label>
              {form.administrativeExpenseEnabled && (
                <Input
                  label="Rate"
                  type="number"
                  min="0"
                  className="mt-2"
                  value={form.administrativeExpenseRate}
                  onChange={(e) => setForm((f) => ({ ...f, administrativeExpenseRate: e.target.value }))}
                  placeholder="e.g. 500"
                />
              )}
              {form.administrativeExpenseEnabled && (
                <fieldset className="cdp-admin-depts">
                  <legend>Applies to slips of these departments</legend>
                  {SLIP_DEPARTMENTS.map((d) => (
                    <label key={d} className="cdp-radio">
                      <input
                        type="checkbox"
                        checked={adminDeptsTicked().some((x) => norm(x) === norm(d))}
                        onChange={() => toggleAdminDept(d)}
                      />
                      {d}
                    </label>
                  ))}
                  <p className="cdp-admin-depts__hint">
                    Where there is no tick, this doctor's admin charge is not added to that department's slips (e.g. Consultant + Sonologist: tick only Consultant OPD).
                  </p>
                </fieldset>
              )}
            </div>

          </div>
        )}

        {/* Tab 2: Sub Dept Info */}
        {activeTab === 'subdept' && (
          <div className="cdp-tab-content">
            <div className="cdp-subdept-form">
              {/* Row 1: Department | Sub Department */}
              <div className="cdp-grid-2">
                <div className="cdp-field">
                  <label className="cdp-label">Department</label>
                  <SearchableSelect
                    options={departments}
                    value={subDeptForm.departmentId}
                    onChange={(v) =>
                      setSubDeptForm((f) => ({ ...f, departmentId: v, subDeptId: '' }))
                    }
                    getKey={(d) => d.id}
                    getLabel={(d) => d.name}
                    placeholder="— Select Dept —"
                    size="sm"
                  />
                </div>
                <div className="cdp-field">
                  <label className="cdp-label">Sub Department</label>
                  <SearchableSelect
                    options={availableSubDepts}
                    value={subDeptForm.subDeptId}
                    onChange={(v) => setSubDeptForm((f) => ({ ...f, subDeptId: v }))}
                    getKey={(s) => s.id}
                    getLabel={(s) => s.name}
                    placeholder="— Select Sub Dept —"
                    disabled={!subDeptForm.departmentId}
                    size="sm"
                  />
                </div>
              </div>

              {/* Days */}
              <div className="cdp-field mt-3">
                <label className="cdp-label">Consultant Days</label>
                <div className="cdp-days">
                  {DAYS.map((day) => (
                    <button
                      key={day}
                      type="button"
                      className={`cdp-day-btn ${subDeptForm.consultantDays.includes(day) ? 'cdp-day-btn--on' : ''}`}
                      onClick={() => setSubDeptForm(f => ({
                        ...f,
                        consultantDays: f.consultantDays.includes(day)
                          ? f.consultantDays.filter(d => d !== day)
                          : [...f.consultantDays, day],
                      }))}
                    >
                      {day}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 2: Normal Time From | Normal Time To */}
              <div className="cdp-grid-2 mt-3">
                <div className="cdp-field">
                  <label className="cdp-label">Normal Time From</label>
                  <input type="time" className="cdp-input" value={subDeptForm.fromTime}
                    onChange={(e) => setSubDeptForm((f) => ({ ...f, fromTime: e.target.value }))} />
                </div>
                <div className="cdp-field">
                  <label className="cdp-label">Normal Time To</label>
                  <input type="time" className="cdp-input" value={subDeptForm.toTime}
                    onChange={(e) => setSubDeptForm((f) => ({ ...f, toTime: e.target.value }))} />
                </div>
              </div>

              {/* Row 3: Normal Charges | Odd Charges */}
              <div className="cdp-grid-2 mt-3">
                <div className="cdp-field">
                  <label className="cdp-label">Normal Charges</label>
                  <input type="number" className="cdp-input" min="0" placeholder="0"
                    value={subDeptForm.normalCharges}
                    onChange={(e) => setSubDeptForm((f) => ({ ...f, normalCharges: e.target.value }))} />
                </div>
                <div className="cdp-field">
                  <label className="cdp-label">Odd Charges</label>
                  <input type="number" className="cdp-input" min="0" placeholder="0"
                    value={subDeptForm.oddCharges}
                    onChange={(e) => setSubDeptForm((f) => ({ ...f, oddCharges: e.target.value }))} />
                </div>
              </div>

              {/* Miscellaneous-only: editable Quantity/Price at slip time instead of a fixed rate */}
              <div className="cdp-grid-2 mt-3">
                <div className="cdp-field">
                  <label className="cdp-radio">
                    <input type="checkbox" checked={subDeptForm.quantityEditable}
                      onChange={(e) => setSubDeptForm((f) => ({ ...f, quantityEditable: e.target.checked }))} />
                    Quantity (the quantity is asked when making the slip; rate × quantity)
                  </label>
                </div>
                <div className="cdp-field">
                  <label className="cdp-radio">
                    <input type="checkbox" checked={subDeptForm.priceEditable}
                      onChange={(e) => setSubDeptForm((f) => ({ ...f, priceEditable: e.target.checked }))} />
                    Price (a custom rate is asked when making the slip)
                  </label>
                </div>
              </div>

              {/* Row 4: Consultant Payment Type */}
              <div className="cdp-field mt-3">
                <label className="cdp-label">Consultant Payment Type</label>
                <div className="cdp-radio-group">
                  <label className="cdp-radio">
                    <input type="radio" name="payType" value="percent"
                      checked={subDeptForm.paymentType === 'percent'}
                      onChange={() => setSubDeptForm((f) => ({ ...f, paymentType: 'percent' }))} />
                    Percent (%)
                  </label>
                  <label className="cdp-radio">
                    <input type="radio" name="payType" value="amount"
                      checked={subDeptForm.paymentType === 'amount'}
                      onChange={() => setSubDeptForm((f) => ({ ...f, paymentType: 'amount' }))} />
                    Amount
                  </label>
                </div>
              </div>

              {/* Row 5: Normal Fees | Odd Fees | On Call | Add to List */}
              <div className="cdp-grid-4 mt-3">
                <div className="cdp-field">
                  <label className="cdp-label">Normal Fees</label>
                  <input type="number" className="cdp-input" min="0" placeholder="0"
                    value={subDeptForm.normalFees}
                    onChange={(e) => setSubDeptForm((f) => ({ ...f, normalFees: e.target.value }))} />
                </div>
                <div className="cdp-field">
                  <label className="cdp-label">Odd Fees</label>
                  <input type="number" className="cdp-input" min="0" placeholder="0"
                    value={subDeptForm.oddFees}
                    onChange={(e) => setSubDeptForm((f) => ({ ...f, oddFees: e.target.value }))} />
                </div>
                <div className="cdp-field cdp-field--center">
                  <label className="cdp-label">On Call</label>
                  <input type="checkbox" className="cdp-checkbox" checked={subDeptForm.onCall}
                    onChange={(e) => setSubDeptForm((f) => ({ ...f, onCall: e.target.checked }))} />
                </div>
              </div>

              {/* Panel (owner, 2026-12-16; migration 108): a panel slip takes this
                  Rate (empty = Normal Charges) and the doctor gets this % of it,
                  the hospital the rest. Other slips don't use it. */}
              <div className="cdp-panel-box mt-3">
                <div className="cdp-panel-head">Panel</div>
                <div className="cdp-grid-4">
                  <div className="cdp-field">
                    <label className="cdp-label">Rate</label>
                    <input type="number" className="cdp-input" min="0" placeholder="0"
                      value={subDeptForm.panelRate}
                      onChange={(e) => setSubDeptForm((f) => ({ ...f, panelRate: e.target.value }))} />
                  </div>
                  <div className="cdp-field">
                    <label className="cdp-label">Percentage (Doctor %)</label>
                    <input type="number" className="cdp-input" min="0" max="100" placeholder="0"
                      value={subDeptForm.panelPercent}
                      onChange={(e) => setSubDeptForm((f) => ({ ...f, panelPercent: e.target.value }))} />
                  </div>
                  <div className="cdp-field cdp-field--bottom cdp-panel-split">{panelSplitText(subDeptForm)}</div>
                  <div className="cdp-field cdp-field--bottom" style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="cdp-add-row-btn" onClick={addSubDeptRow}>
                      <PlusCircle className="w-4 h-4" /> {editingRowIdx !== null ? 'Update' : 'Add to List'}
                    </button>
                    {editingRowIdx !== null && (
                      <button type="button" className="cdp-add-row-btn" style={{ background: '#e2e8f0', color: '#334155' }} onClick={cancelEditSubDeptRow}>
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
              {editingRowIdx !== null && (
                <p style={{ fontSize: '0.78rem', color: '#b45309', marginTop: 6 }}>
                  ✏️ Editing <strong>{subDeptRows[editingRowIdx]?.subDeptName}</strong> — values change karke "Update" dabao.
                </p>
              )}
            </div>

            {/* Sub dept rows table */}
            {subDeptRows.length > 0 && (
              <div className="cdp-subdept-table-wrap mt-4">

                {/* Bulk Rate Bar */}
                <div className="cdp-bulk-bar">
                  <label className="cdp-bulk-chk-label">
                    <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                    Select All ({subDeptRows.length})
                  </label>
                  <div className="cdp-bulk-rate-group">
                    <span className="cdp-bulk-lbl">Rate %</span>
                    <input
                      type="number" min="0" max="100" step="0.5"
                      className="cdp-bulk-input"
                      placeholder="e.g. 35"
                      value={bulkRate}
                      onChange={e => setBulkRate(e.target.value)}
                    />
                    <span className="cdp-bulk-pct">%</span>
                    <button type="button" className="cdp-bulk-apply-btn" onClick={applyBulkRate}
                      disabled={!selectedRows.length || bulkRate === ''}>
                      Apply to Selected ({selectedRows.length})
                    </button>
                  </div>
                </div>

                <table className="cdp-subdept-table">
                  <thead>
                    <tr>
                      <th style={{width:'32px'}}></th>
                      <th>Sub Dep.</th>
                      <th>Days</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Nor. Charges</th>
                      <th>Odd Charges</th>
                      <th>Pay Type</th>
                      <th>Nor. Fees</th>
                      <th>Odd Fees</th>
                      <th>Panel</th>
                      <th>On Call</th>
                      <th>Qty/Price</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {subDeptRows.map((row, idx) => (
                      <tr
                        key={idx}
                        className={`${selectedRows.includes(idx) ? 'cdp-row-selected' : ''} ${editingRowIdx === idx ? 'cdp-row-editing' : ''}`}
                        onDoubleClick={() => editSubDeptRow(idx)}
                        title="Double-click to edit this row"
                        style={{ cursor: 'pointer' }}
                      >
                        <td style={{textAlign:'center'}} onDoubleClick={(e) => e.stopPropagation()}>
                          <input type="checkbox"
                            checked={selectedRows.includes(idx)}
                            onChange={() => toggleSelectRow(idx)} />
                        </td>
                        <td>
                          <div className="text-xs font-medium">{row.subDeptName}</div>
                          <div className="text-xs text-slate-400">{row.deptName}</div>
                        </td>
                        <td className="text-xs">{(row.consultantDays || []).join(', ') || '—'}</td>
                        <td>{row.fromTime || '—'}</td>
                        <td>{row.toTime || '—'}</td>
                        <td>{row.normalCharges || 0}</td>
                        <td>{row.oddCharges || 0}</td>
                        <td className="capitalize">{row.paymentType === 'percent' ? '%' : 'Amt'}</td>
                        <td>
                          {row.paymentType === 'percent'
                            ? `${row.normalFees || 0}%`
                            : `${row.normalFees || 0}`}
                        </td>
                        <td>
                          {row.paymentType === 'percent'
                            ? `${row.oddFees || 0}%`
                            : `${row.oddFees || 0}`}
                        </td>
                        <td className="text-xs">{Number(row.panelRate) || Number(row.panelPercent) ? `${Number(row.panelRate) || 'Normal'} / ${Number(row.panelPercent) || 0}%` : '—'}</td>
                        <td>{row.onCall ? '✓' : '—'}</td>
                        <td className="text-xs">
                          {[row.quantityEditable && 'Qty', row.priceEditable && 'Price'].filter(Boolean).join(' + ') || '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="cdp-remove-row"
                            onClick={() => removeSubDeptRow(idx)}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 mt-4 border-t pt-4">
          <Button label="Cancel" variant="secondary" onClick={closeModal} />
          <Button label={editing ? 'Update' : 'Save'} onClick={handleSave} loading={saving} />
        </div>
      </Modal>

      {/* Upload Excel Modal */}
      <Modal
        isOpen={showUploadModal}
        onClose={closeUploadModal}
        title={`Import Rates — ${doctors.find((d) => String(d.id) === uploadDoctorId)?.name || ''}`}
        size="lg"
      >
        <div className="cdp-upload-modal">

          {/* File picker */}
          <div className="cdp-field">
            <label className="cdp-label">Select an Excel file (.xlsx / .xls)</label>
            <input
              ref={uploadFileRef}
              type="file"
              accept=".xlsx,.xls"
              className="cdp-upload-file-input"
              onChange={handleFileChange}
            />
          </div>

          {/* Department — strict dropdown of existing departments (phantom dept banne se bachne ke liye) */}
          <div className="cdp-field mt-3">
            <label className="cdp-label">
              Department <span style={{ color: '#ef4444' }}>*</span>
              <span style={{ fontWeight: 400, color: '#888' }}> — the department for these tests (choose from the list)</span>
            </label>
            <SearchableSelect
              options={departments}
              value={uploadDeptTitle}
              onChange={(v) => setUploadDeptTitle(v)}
              getKey={(d) => d.name}
              getLabel={(d) => d.name}
              placeholder="— Choose a Department —"
              size="sm"
              wrapperClassName="mt-1"
            />
            {detectedTitle && !uploadDeptTitle && (
              <p className="cdp-upload-info">
                File title: <strong>{detectedTitle}</strong> — no department has exactly this name; choose the right department from the list above.
              </p>
            )}
            {uploadFile && !uploadDeptTitle && (
              <p className="cdp-upload-info" style={{ color: '#b45309' }}>
                ⚠ Choose a Department, otherwise the tests will not sync to any department.
              </p>
            )}
          </div>

          {/* Parsing indicator */}
          {uploadParsing && <p className="cdp-upload-info">Parsing…</p>}

          {/* Parsed preview table */}
          {!uploadParsing && uploadRows.length > 0 && (
            <div className="cdp-upload-rates mt-3">
              <p className="cdp-upload-rates-title">
                Preview — {uploadRows.length} test{uploadRows.length !== 1 ? 's' : ''} found
              </p>
              <div className="cdp-upload-rates-table-wrap">
                <table className="cdp-upload-rates-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Test Name</th>
                      <th>Rate (Rs.)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {uploadRows.slice(0, 50).map((r, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td>{r.testName}</td>
                        <td className="cdp-upload-fees">{r.normalFees}</td>
                      </tr>
                    ))}
                    {uploadRows.length > 50 && (
                      <tr><td colSpan={3} style={{textAlign:'center', color:'#888', fontStyle:'italic'}}>
                        …and {uploadRows.length - 50} rows
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!uploadParsing && uploadFile && uploadRows.length === 0 && (
            <div className="cdp-upload-preview cdp-upload-preview--warn">
              ⚠ No valid rows found — check the column headers (Sr# | Test Name | Rate (Rs.))
            </div>
          )}

          {/* Format hint */}
          <div className="cdp-upload-hint">
            <strong>Two formats work:</strong><br />
            <u>With a title row</u> (Radiology.xlsx): Row 1 = ULTRA SOUND → a suggestion shows; use it if you like<br />
            <u>Without a title (lab_tests.xlsx):</u> Row 1 = Sr# | Test Name | Rate<br />
            <strong>Always select the Department yourself</strong> — the file title need not be the department.<br />
            Data: 1 &nbsp;|&nbsp; BREAST BOTH &nbsp;|&nbsp; 1600
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-4 border-t pt-4">
          <Button label="Cancel" variant="secondary" onClick={closeUploadModal} />
          <Button
            label={uploading ? 'Uploading…' : `Import ${uploadRows.length > 0 ? uploadRows.length + ' tests' : ''}`}
            onClick={handleUploadSubmit}
            loading={uploading}
            disabled={!uploadDoctorId || uploadRows.length === 0 || !uploadDeptTitle.trim() || uploading}
          />
        </div>
      </Modal>

      {/* Delete confirm */}
      <Modal isOpen={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Delete Doctor" size="sm">
        <p className="text-sm text-gray-600 mb-4">
          Delete <strong>{confirmDelete?.name}</strong>? This will also remove all sub department assignments.
        </p>
        <div className="flex justify-end gap-2">
          <Button label="Cancel" variant="secondary" onClick={() => setConfirmDelete(null)} />
          <Button label="Delete" variant="danger" onClick={() => handleDelete(confirmDelete)} />
        </div>
      </Modal>

      {/* Antenatal rate quick-edit */}
      <Modal isOpen={!!antenatalRateDoctor} onClose={() => setAntenatalRateDoctor(null)} title={`Antenatal Rate — ${antenatalRateDoctor?.name || ''}`} size="sm">
        <Input
          label="Rate"
          type="number"
          min="0"
          value={antenatalRateValue}
          onChange={(e) => setAntenatalRateValue(e.target.value)}
          placeholder="e.g. 2000"
        />
        <div className="flex justify-end gap-2 mt-4">
          <Button label="Cancel" variant="secondary" onClick={() => setAntenatalRateDoctor(null)} />
          <Button label={savingAntenatalRate ? 'Saving...' : 'Save'} onClick={saveAntenatalRate} disabled={savingAntenatalRate} />
        </div>
      </Modal>
    </div>
  );
}
