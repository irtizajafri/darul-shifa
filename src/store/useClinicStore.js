import toast from 'react-hot-toast';
import { create } from 'zustand';
import { useAuthStore } from './useAuthStore';
import { getBackDate } from '../components/clinic/BackDateField';
import API_BASE_URL from '../config';

const API_URL = `${API_BASE_URL}/api/clinic`;

function getToken() {
  return useAuthStore.getState().token;
}

async function request(path, options = {}) {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  const json = await res.json().catch(() => ({}));
  // .status lets a screen tell e.g. "changed since you opened it" (409) apart.
  if (!res.ok) throw Object.assign(new Error(json?.message || `Request failed (${res.status})`), { status: res.status });
  return json?.data;
}

export const useClinicStore = create((set) => ({
  loading: false,
  error: null,

  departments: [],
  subDepartments: [],
  doctors: [],

  // ── Department ──────────────────────────────────────────────────────────────
  fetchDepartments: async () => {
    set({ loading: true, error: null });
    try {
      const departments = await request('/departments');
      set({ departments, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createDepartment: async (payload) => {
    const data = await request('/departments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ departments: [...s.departments, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateDepartment: async (id, payload) => {
    const data = await request(`/departments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({
      departments: s.departments.map((d) => (d.id === id ? data : d)),
    }));
    return data;
  },

  deleteDepartment: async (id) => {
    await request(`/departments/${id}`, { method: 'DELETE' });
    set((s) => ({ departments: s.departments.filter((d) => d.id !== id) }));
  },

  // ── Surgery Type ────────────────────────────────────────────────────────────
  surgeryTypes: [],

  fetchSurgeryTypes: async () => {
    set({ loading: true, error: null });
    try {
      const surgeryTypes = await request('/surgery-types');
      set({ surgeryTypes, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createSurgeryType: async (payload) => {
    const data = await request('/surgery-types', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ surgeryTypes: [...s.surgeryTypes, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateSurgeryType: async (id, payload) => {
    const data = await request(`/surgery-types/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ surgeryTypes: s.surgeryTypes.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteSurgeryType: async (id) => {
    await request(`/surgery-types/${id}`, { method: 'DELETE' });
    set((s) => ({ surgeryTypes: s.surgeryTypes.filter((c) => c.id !== id) }));
  },

  // ── Symptom ──────────────────────────────────────────────────────────────────
  symptoms: [],

  fetchSymptoms: async () => {
    set({ loading: true, error: null });
    try {
      const symptoms = await request('/symptoms');
      set({ symptoms, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createSymptom: async (payload) => {
    const data = await request('/symptoms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ symptoms: [...s.symptoms, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateSymptom: async (id, payload) => {
    const data = await request(`/symptoms/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ symptoms: s.symptoms.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteSymptom: async (id) => {
    await request(`/symptoms/${id}`, { method: 'DELETE' });
    set((s) => ({ symptoms: s.symptoms.filter((c) => c.id !== id) }));
  },

  // ── Reception Assets (Cashier Handover — independent of Inventory) ───────────
  receptionAssets: [],

  fetchReceptionAssets: async () => {
    set({ loading: true, error: null });
    try {
      const receptionAssets = await request('/reception-assets');
      set({ receptionAssets, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createReceptionAsset: async (payload) => {
    const data = await request('/reception-assets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ receptionAssets: [...s.receptionAssets, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateReceptionAsset: async (id, payload) => {
    const data = await request(`/reception-assets/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ receptionAssets: s.receptionAssets.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteReceptionAsset: async (id) => {
    await request(`/reception-assets/${id}`, { method: 'DELETE' });
    set((s) => ({ receptionAssets: s.receptionAssets.filter((c) => c.id !== id) }));
  },

  // ── Cashier Handover ───────────────────────────────────────────────────────
  fetchHandoverSummary: async (userId) => request(`/handover/summary?userId=${encodeURIComponent(userId)}`),

  fetchHandoverStatusToday: async (userId) => request(`/handover/status-today?userId=${encodeURIComponent(userId)}`),

  createHandover: async (payload) => request('/handover', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  fetchHandovers: async ({ fromDate = '', toDate = '', userId = '' } = {}) => {
    const qs = new URLSearchParams();
    if (fromDate) qs.set('fromDate', fromDate);
    if (toDate) qs.set('toDate', toDate);
    if (userId) qs.set('userId', userId);
    return request(`/handover?${qs.toString()}`);
  },

  // ── Disease ──────────────────────────────────────────────────────────────────
  diseases: [],

  fetchDiseases: async () => {
    set({ loading: true, error: null });
    try {
      const diseases = await request('/diseases');
      set({ diseases, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createDisease: async (payload) => {
    const data = await request('/diseases', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ diseases: [...s.diseases, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateDisease: async (id, payload) => {
    const data = await request(`/diseases/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ diseases: s.diseases.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteDisease: async (id) => {
    await request(`/diseases/${id}`, { method: 'DELETE' });
    set((s) => ({ diseases: s.diseases.filter((c) => c.id !== id) }));
  },

  // ── Staff Category ──────────────────────────────────────────────────────────
  staffCategories: [],

  fetchStaffCategories: async () => {
    set({ loading: true, error: null });
    try {
      const staffCategories = await request('/staff-categories');
      set({ staffCategories, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createStaffCategory: async (payload) => {
    const data = await request('/staff-categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ staffCategories: [...s.staffCategories, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateStaffCategory: async (id, payload) => {
    const data = await request(`/staff-categories/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ staffCategories: s.staffCategories.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteStaffCategory: async (id) => {
    await request(`/staff-categories/${id}`, { method: 'DELETE' });
    set((s) => ({ staffCategories: s.staffCategories.filter((c) => c.id !== id) }));
  },

  // ── Sub Department ──────────────────────────────────────────────────────────
  fetchSubDepartments: async () => {
    set({ loading: true, error: null });
    try {
      const subDepartments = await request('/sub-departments');
      set({ subDepartments, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createSubDepartment: async (payload) => {
    const data = await request('/sub-departments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ subDepartments: [...s.subDepartments, data] }));
    return data;
  },

  updateSubDepartment: async (id, payload) => {
    const data = await request(`/sub-departments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({
      subDepartments: s.subDepartments.map((d) => (d.id === id ? data : d)),
    }));
    return data;
  },

  deleteSubDepartment: async (id) => {
    await request(`/sub-departments/${id}`, { method: 'DELETE' });
    set((s) => ({ subDepartments: s.subDepartments.filter((d) => d.id !== id) }));
  },

  // ── OPD ─────────────────────────────────────────────────────────────────────
  fetchAvailableDoctors: async ({ day, time, onCall, departmentName }) => {
    const params = new URLSearchParams({ day, time, onCall: String(onCall) });
    if (departmentName) params.set('departmentName', departmentName);
    return request(`/opd/available-doctors?${params}`);
  },

  fetchNextSerialNo: async () => {
    const data = await request('/opd/next-serial');
    return data?.serialNo || '1';
  },

  fetchNextMrNo: async () => {
    const data = await request('/opd/next-mr');
    return data?.mrNo || 1;
  },

  searchEmployees: async (q) => {
    const params = new URLSearchParams({ q });
    return request(`/opd/employee-search?${params}`);
  },

  createOpdVisit: async (payload) => {
    // Every OPD-creating page (General/Consultant/Emergency OPD, Ambulance
    // Slip) goes through this one function — tagging the logged-in user here
    // means shift/user-wise reports never need each page touched again.
    const user = useAuthStore.getState().user;
    return request('/opd', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        createdByUserId: user?.id != null ? String(user.id) : null,
        createdByName: user?.name || user?.username || user?.email || null,
        backDate: getBackDate(),
      }),
    });
  },

  printOpdVisit: async (id) => {
    return request(`/opd/${id}/print`, { method: 'POST' });
  },

  // ── Room Category ────────────────────────────────────────────────────────────
  roomCategories: [],

  fetchRoomCategories: async () => {
    set({ loading: true, error: null });
    try {
      const roomCategories = await request('/room-categories');
      set({ roomCategories, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createRoomCategory: async (payload) => {
    const data = await request('/room-categories', { method: 'POST', body: JSON.stringify(payload) });
    set((s) => ({ roomCategories: [...s.roomCategories, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateRoomCategory: async (id, payload) => {
    const data = await request(`/room-categories/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    set((s) => ({ roomCategories: s.roomCategories.map((r) => (r.id === id ? data : r)) }));
    return data;
  },

  deleteRoomCategory: async (id) => {
    await request(`/room-categories/${id}`, { method: 'DELETE' });
    set((s) => ({ roomCategories: s.roomCategories.filter((r) => r.id !== id) }));
  },

  // ── Bed ──────────────────────────────────────────────────────────────────────
  beds: [],

  fetchBeds: async () => {
    set({ loading: true, error: null });
    try {
      const beds = await request('/beds');
      set({ beds, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createBed: async (payload) => {
    const data = await request('/beds', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ beds: [...s.beds, data] }));
    return data;
  },

  updateBed: async (id, payload) => {
    const data = await request(`/beds/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ beds: s.beds.map((b) => (b.id === id ? data : b)) }));
    return data;
  },

  deleteBed: async (id) => {
    await request(`/beds/${id}`, { method: 'DELETE' });
    set((s) => ({ beds: s.beds.filter((b) => b.id !== id) }));
  },

  // ── Bill Head ────────────────────────────────────────────────────────────────
  billHeads: [],

  fetchBillHeads: async () => {
    set({ loading: true, error: null });
    try {
      const billHeads = await request('/bill-heads');
      set({ billHeads, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  fetchBillHeadById: async (id) => {
    return request(`/bill-heads/${id}`);
  },

  createBillHead: async (payload) => {
    const data = await request('/bill-heads', { method: 'POST', body: JSON.stringify(payload) });
    set((s) => ({ billHeads: [...s.billHeads, data].sort((a, b) => a.headCode.localeCompare(b.headCode)) }));
    return data;
  },

  updateBillHead: async (id, payload) => {
    const data = await request(`/bill-heads/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    set((s) => ({ billHeads: s.billHeads.map((b) => (b.id === id ? data : b)) }));
    return data;
  },

  deleteBillHead: async (id) => {
    await request(`/bill-heads/${id}`, { method: 'DELETE' });
    set((s) => ({ billHeads: s.billHeads.filter((b) => b.id !== id) }));
  },

  // Bill Heads → Print Order (migration 095): ids in print order.
  saveBillHeadPrintOrder: async (ids) => {
    await request('/bill-heads/print-order', { method: 'PUT', body: JSON.stringify({ ids }) });
    const billHeads = await request('/bill-heads');
    set({ billHeads });
  },

  // ── Doctor ──────────────────────────────────────────────────────────────────
  fetchDoctors: async () => {
    set({ loading: true, error: null });
    try {
      const doctors = await request('/doctors');
      set({ doctors, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
      // 16 pages call this and most don't catch — surface the failure here
      // once instead of letting every doctor dropdown silently come up empty.
      toast.error(err?.message || 'Failed to load doctors');
    }
  },

  createDoctor: async (payload) => {
    const data = await request('/doctors', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ doctors: [...s.doctors, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateDoctor: async (id, payload) => {
    const data = await request(`/doctors/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ doctors: s.doctors.map((d) => (d.id === id ? data : d)) }));
    return data;
  },

  deleteDoctor: async (id) => {
    await request(`/doctors/${id}`, { method: 'DELETE' });
    set((s) => ({ doctors: s.doctors.filter((d) => d.id !== id) }));
  },

  updateDoctorAntenatalRate: async (id, antenatalRate) => {
    const data = await request(`/doctors/${id}/antenatal-rate`, {
      method: 'PATCH',
      body: JSON.stringify({ antenatalRate }),
    });
    set((s) => ({ doctors: s.doctors.map((d) => (d.id === id ? data : d)) }));
    return data;
  },

  // ── Panel Company ────────────────────────────────────────────────────────────
  panelCompanies: [],

  fetchPanelCompanies: async () => {
    set({ loading: true, error: null });
    try {
      const panelCompanies = await request('/panel-companies');
      set({ panelCompanies, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  fetchPanelCompanyById: async (id) => request(`/panel-companies/${id}`),

  createPanelCompany: async (payload) => {
    const data = await request('/panel-companies', { method: 'POST', body: JSON.stringify(payload) });
    set((s) => ({ panelCompanies: [...s.panelCompanies, data].sort((a, b) => a.code.localeCompare(b.code)) }));
    return data;
  },

  updatePanelCompany: async (id, payload) => {
    const data = await request(`/panel-companies/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    set((s) => ({ panelCompanies: s.panelCompanies.map((p) => (p.id === id ? data : p)) }));
    return data;
  },

  deletePanelCompany: async (id) => {
    await request(`/panel-companies/${id}`, { method: 'DELETE' });
    set((s) => ({ panelCompanies: s.panelCompanies.filter((p) => p.id !== id) }));
  },

  // ── Clinic > Parameters > Update Rates ──────────────────────────────────────
  fetchPanelRateCard: async (panelCompanyId) => request(`/panel-companies/${panelCompanyId}/rate-card`),

  savePanelRateCard: async (panelCompanyId, payload) =>
    request(`/panel-companies/${panelCompanyId}/rate-card`, { method: 'PUT', body: JSON.stringify(payload) }),

  // ── Panel Employees ──────────────────────────────────────────────────────────
  panelEmployees: [],

  fetchPanelEmployees: async () => {
    set({ loading: true, error: null });
    try {
      const panelEmployees = await request('/panel-employees');
      set({ panelEmployees, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  fetchPanelEmployeeById: async (id) => request(`/panel-employees/${id}`),

  createPanelEmployee: async (payload) => {
    const data = await request('/panel-employees', { method: 'POST', body: JSON.stringify(payload) });
    set((s) => ({ panelEmployees: [...s.panelEmployees, data] }));
    return data;
  },

  updatePanelEmployee: async (id, payload) => {
    const data = await request(`/panel-employees/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    set((s) => ({ panelEmployees: s.panelEmployees.map((e) => (e.id === id ? data : e)) }));
    return data;
  },

  deletePanelEmployee: async (id) => {
    await request(`/panel-employees/${id}`, { method: 'DELETE' });
    set((s) => ({ panelEmployees: s.panelEmployees.filter((e) => e.id !== id) }));
  },

  // ── Antenatal ────────────────────────────────────────────────────────────────
  createAntenatal: async (payload) => {
    return request('/antenatal', { method: 'POST', body: JSON.stringify(payload) });
  },

  fetchAntenatalList: async () => {
    return request('/antenatal');
  },

  fetchAntenatalByNo: async (no) => {
    return request(`/antenatal/by-no/${encodeURIComponent(no)}`);
  },

  fetchOpdPatientByMrNo: async (mrNo) => {
    return request(`/opd/by-mr/${encodeURIComponent(mrNo)}`);
  },

  fetchOpdPatientsByPhone: async (phone) => {
    return request(`/opd/by-phone/${encodeURIComponent(phone)}`);
  },

  fetchOpdVisitBySerial: async (serialNo) => {
    return request(`/opd/by-serial/${encodeURIComponent(serialNo)}`);
  },

  searchOpdVisitsForAdmission: async (query) => {
    return request(`/opd/search-for-admission?q=${encodeURIComponent(query)}`);
  },

  fetchAvailableBeds: async (roomCategoryId, excludeAdmissionId) => {
    const suffix = excludeAdmissionId ? `&excludeAdmissionId=${excludeAdmissionId}` : '';
    return request(`/admission/available-beds?roomCategoryId=${roomCategoryId}${suffix}`);
  },

  createAdmission: async (payload) => {
    return request('/admission', { method: 'POST', body: JSON.stringify({ ...payload, backDate: getBackDate() }) });
  },

  // Admission form, before save (owner, 2027-01-02): the Arrived Slip #'s
  // panel visit — the only one the save brings, when it is of the admit day.
  // → { admitDay, sameDay, row } (row: status, why, opdBillEntries …).
  fetchArrivedPanelVisit: async ({ patientCategory, panelCompanyId, panelEmployeeId, panelDependentId, patientName, arrivedSlipNo }) => {
    const q = new URLSearchParams();
    Object.entries({ patientCategory, panelCompanyId, panelEmployeeId, panelDependentId, patientName, arrivedSlipNo, backDate: getBackDate() })
      .forEach(([k, v]) => { if (v != null && String(v).trim() !== '') q.set(k, String(v).trim()); });
    return request(`/admission/arrived-visit?${q.toString()}`);
  },

  // Panels → Transaction → Slip Transfer (owner, 2027-01-02): an older panel
  // visit (parent + child slips + medicine) onto a Panel file's bill.
  fetchSlipTransferVisits: async (admissionNo, slipNo = '') => {
    const q = slipNo ? `?slipNo=${encodeURIComponent(slipNo)}` : '';
    return request(`/slip-transfer/admission/${encodeURIComponent(admissionNo)}${q}`);
  },
  fetchSlipTransferPreview: async (admissionNo, slipNo) => request(`/slip-transfer/preview?admissionNo=${encodeURIComponent(admissionNo)}&slipNo=${encodeURIComponent(slipNo)}`),
  transferSlipToAdmission: async (admissionNo, slipNo, clearOpdBillIds = []) => request('/slip-transfer', { method: 'POST', body: JSON.stringify({ admissionNo, slipNo, clearOpdBillIds }) }),

  checkAdmissionNoDuplicate: async (admissionNo) => {
    return request(`/admission/check-duplicate?admissionNo=${encodeURIComponent(admissionNo || '')}`);
  },

  searchAdmissionsForAdjustment: async (q) => {
    return request(`/admission/adjustment/search?q=${encodeURIComponent(q || '')}`);
  },

  searchAdmissionsForProvisionalBill: async (q) => {
    return request(`/provisional-bill/search?q=${encodeURIComponent(q || '')}`);
  },

  // Provisional Bill's own "start/continue a bill" lookup — active-only,
  // unlike searchAdmissionsForProvisionalBill above which stays status-
  // agnostic on purpose for reprinting an already-closed bill.
  // category: 'cash' | 'panel' (or true = 'panel' for older callers); omitted = all.
  searchActiveAdmissionsForProvisionalBill: async (q, category, includeDischarged = false) => {
    const cat = category === true ? 'panel' : category;
    return request(`/provisional-bill/search-active?q=${encodeURIComponent(q || '')}${cat === 'panel' || cat === 'cash' ? `&category=${cat}` : ''}${includeDischarged ? '&includeDischarged=1' : ''}`);
  },

  // Provisional Bill "Ward Theek Karein" — see correctAdmissionWard
  correctAdmissionWard: async (admissionId, payload) => {
    return request(`/admission/${admissionId}/ward-correct`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  fetchAdmissionForAdjustment: async (id) => {
    return request(`/admission/adjustment/${id}`);
  },

  updateAdmissionAdjustment: async (id, payload) => {
    return request(`/admission/adjustment/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  updateAdmissionStatus: async (id, payload) => {
    return request(`/admission/status/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  fetchAdmissionWipeoutReport: async () => {
    return request('/admission/status-change-report');
  },

  // Every non-wipeout status change (Admit/Discharge/Closed, either
  // direction) — wipeout stays in its own report above.
  fetchAdmissionStatusChangeHistory: async () => {
    return request('/admission/status-change-history');
  },

  fetchBedShiftHistory: async (admissionId) => {
    return request(`/admission/${admissionId}/bed-shifts`);
  },

  shiftAdmissionBed: async (admissionId, payload) => {
    return request(`/admission/${admissionId}/bed-shift`, { method: 'POST', body: JSON.stringify(payload) });
  },

  setBedStatus: async (bedId, status) => {
    return request(`/beds/${bedId}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
  },

  // ── Document Type ────────────────────────────────────────────────────────────
  documentTypes: [],

  fetchDocumentTypes: async () => {
    set({ loading: true, error: null });
    try {
      const documentTypes = await request('/document-types');
      set({ documentTypes, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createDocumentType: async (payload) => {
    const data = await request('/document-types', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ documentTypes: [...s.documentTypes, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateDocumentType: async (id, payload) => {
    const data = await request(`/document-types/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ documentTypes: s.documentTypes.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteDocumentType: async (id) => {
    await request(`/document-types/${id}`, { method: 'DELETE' });
    set((s) => ({ documentTypes: s.documentTypes.filter((c) => c.id !== id) }));
  },

  // ── Upload Patient Document ──────────────────────────────────────────────────
  searchAdmissionsForDocuments: async (q) => {
    return request(`/patient-documents/search?q=${encodeURIComponent(q || '')}`);
  },

  fetchPatientDocuments: async (admissionId) => {
    return request(`/patient-documents/by-admission/${admissionId}`);
  },

  uploadPatientDocument: async (formData) => {
    const token = getToken();
    const res = await fetch(`${API_URL}/patient-documents/upload`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.message || `Request failed (${res.status})`);
    return json?.data;
  },

  fetchPatientDocumentsReport: async (params) => {
    const q = new URLSearchParams(params).toString();
    return request(`/patient-documents/report?${q}`);
  },

  // ── Discharge Type ───────────────────────────────────────────────────────────
  dischargeTypes: [],

  fetchDischargeTypes: async () => {
    set({ loading: true, error: null });
    try {
      const dischargeTypes = await request('/discharge-types');
      set({ dischargeTypes, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createDischargeType: async (payload) => {
    const data = await request('/discharge-types', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ dischargeTypes: [...s.dischargeTypes, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateDischargeType: async (id, payload) => {
    const data = await request(`/discharge-types/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    set((s) => ({ dischargeTypes: s.dischargeTypes.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteDischargeType: async (id) => {
    await request(`/discharge-types/${id}`, { method: 'DELETE' });
    set((s) => ({ dischargeTypes: s.dischargeTypes.filter((c) => c.id !== id) }));
  },

  // ── Shift ─────────────────────────────────────────────────────────────────────
  shifts: [],

  fetchShifts: async () => {
    set({ loading: true, error: null });
    try {
      const shifts = await request('/shifts');
      set({ shifts, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createShift: async (payload) => {
    const data = await request('/shifts', { method: 'POST', body: JSON.stringify(payload) });
    set((s) => ({ shifts: [...s.shifts, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updateShift: async (id, payload) => {
    const data = await request(`/shifts/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    set((s) => ({ shifts: s.shifts.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deleteShift: async (id) => {
    await request(`/shifts/${id}`, { method: 'DELETE' });
    set((s) => ({ shifts: s.shifts.filter((c) => c.id !== id) }));
  },

  // ── Credit Card Surcharge Parameter ─────────────────────────────────────────
  ccConfig: { percentage: 0, minAmount: 0 },

  fetchCcConfig: async () => {
    const data = await request('/cc-config');
    set({ ccConfig: data });
    return data;
  },

  updateCcConfig: async (payload) => {
    const data = await request('/cc-config', { method: 'PUT', body: JSON.stringify(payload) });
    set({ ccConfig: data });
    return data;
  },

  // ── Provisional Bill ─────────────────────────────────────────────────────────
  // ── Panels > Transaction > OPD Bill (Provisional Bill for panel OPD) ──
  searchPanelOpdBills: async (q) => request(`/panel-opd-bill/search?q=${encodeURIComponent(q || '')}`),
  openPanelOpdBill: async (serialNo, createdByName) => request('/panel-opd-bill/open', { method: 'POST', body: JSON.stringify({ serialNo, createdByName }) }),
  // Patients List (Excel) slip — what converting it into a real panel OPD slip
  // would do, then doing it. See convertPatientVisitToOpdBill.
  previewPatientVisitAsOpdSlip: async (patientVisitId) => request(`/panel-opd-bill/from-patient-visit/${patientVisitId}`),
  convertPatientVisitToOpdBill: async (patientVisitId, payload) => request(`/panel-opd-bill/from-patient-visit/${patientVisitId}`, { method: 'POST', body: JSON.stringify(payload) }),
  fetchPanelOpdBillDetail: async (billId) => request(`/panel-opd-bill/${billId}`),
  addPanelOpdBillItem: async (billId, payload) => request(`/panel-opd-bill/${billId}/items`, { method: 'POST', body: JSON.stringify(payload) }),
  addPanelOpdBillItemFromVisit: async (billId, opdVisitId, amount) => request(`/panel-opd-bill/${billId}/add-from-visit`, { method: 'POST', body: JSON.stringify({ opdVisitId, ...(amount != null ? { amount } : {}) }) }),
  updatePanelOpdBillItem: async (itemId, payload) => request(`/panel-opd-bill/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deletePanelOpdBillItem: async (itemId) => request(`/panel-opd-bill/items/${itemId}`, { method: 'DELETE' }),
  addPanelOpdBillPharmacyItem: async (billId, payload) => request(`/panel-opd-bill/${billId}/pharmacy-items`, { method: 'POST', body: JSON.stringify(payload) }),
  deletePanelOpdBillPharmacyItem: async (itemId) => request(`/panel-opd-bill/pharmacy-items/${itemId}`, { method: 'DELETE' }),
  setPanelOpdBillExcluded: async (billId, payload) => request(`/panel-opd-bill/${billId}/excluded`, { method: 'PATCH', body: JSON.stringify(payload) }),
  closePanelOpdBill: async (billId, closedBy) => request(`/panel-opd-bill/${billId}/close`, { method: 'POST', body: JSON.stringify({ closedBy }) }),

  fetchProvisionalBillDetail: async (admissionId) => {
    return request(`/provisional-bill/${admissionId}`);
  },

  // ── Panel Billing (Panels > Transaction > Billing) ──────────────────────────
  // report: Reports / Reprint — opens for any status (see getPanelAdmissionBillingForReport).
  fetchPanelAdmissionBilling: async (admissionNo, { report = false } = {}) => {
    return request(`/admission/panel-billing/by-number/${encodeURIComponent(admissionNo)}${report ? '?report=1' : ''}`);
  },

  searchPanelAdmissions: async (q) => {
    return request(`/admission/panel-billing/search?q=${encodeURIComponent(q || '')}`);
  },

  updatePanelBillingItem: async (itemId, payload) => {
    return request(`/admission/panel-billing/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  // Panels > Billing — Company / Employee picked by hand (sourceType 'admission' | 'opd')
  setPanelBillingParty: async (sourceType, id, payload) => {
    return request(`/panel-billing/party/${sourceType}/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  updatePanelBillingHeader: async (admissionId, payload) => {
    return request(`/admission/panel-billing/header/${admissionId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  overrideLiveDetailItem: async (admissionId, payload) => {
    return request(`/admission/panel-billing/${admissionId}/items/override`, { method: 'POST', body: JSON.stringify(payload) });
  },

  excludeLiveDetailItem: async (admissionId, payload) => {
    return request(`/admission/panel-billing/${admissionId}/items/exclude`, { method: 'POST', body: JSON.stringify(payload) });
  },

  addPanelBillingItem: async (admissionId, payload) => {
    return request(`/admission/panel-billing/${admissionId}/items`, { method: 'POST', body: JSON.stringify(payload) });
  },

  deletePanelBillingItem: async (itemId) => {
    return request(`/admission/panel-billing/items/${itemId}`, { method: 'DELETE' });
  },

  addPanelBillingItemsBulk: async (admissionId, items) => {
    return request(`/admission/panel-billing/${admissionId}/items/bulk`, { method: 'POST', body: JSON.stringify({ items }) });
  },

  // ── Panel Billing — OPD (Slip #) side, same "Billing" screen toggled ───────
  fetchPanelOpdVisitBilling: async (serialNo) => {
    return request(`/opd-panel-billing/by-serial/${encodeURIComponent(serialNo)}`);
  },

  searchPanelOpdVisits: async (q) => {
    // billing=1: leave out slips on an admission (Panels → Billing only;
    // the Pharmacy / Inventory pickers call the URL without it).
    return request(`/opd-panel-billing/search?q=${encodeURIComponent(q || '')}&billing=1`);
  },

  updatePanelOpdBillingItem: async (itemId, payload) => {
    return request(`/opd-panel-billing/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  updatePanelOpdBillingHeader: async (opdVisitId, payload) => {
    return request(`/opd-panel-billing/header/${opdVisitId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  addPanelOpdBillingItem: async (opdVisitId, payload) => {
    return request(`/opd-panel-billing/${opdVisitId}/items`, { method: 'POST', body: JSON.stringify(payload) });
  },

  deletePanelOpdBillingItem: async (itemId) => {
    return request(`/opd-panel-billing/items/${itemId}`, { method: 'DELETE' });
  },

  addPanelOpdBillingItemsBulk: async (opdVisitId, items) => {
    return request(`/opd-panel-billing/${opdVisitId}/items/bulk`, { method: 'POST', body: JSON.stringify({ items }) });
  },

  overridePanelOpdLiveDetailItem: async (opdVisitId, payload) => {
    return request(`/opd-panel-billing/${opdVisitId}/items/override`, { method: 'POST', body: JSON.stringify(payload) });
  },

  excludePanelOpdLiveDetailItem: async (opdVisitId, payload) => {
    return request(`/opd-panel-billing/${opdVisitId}/items/exclude`, { method: 'POST', body: JSON.stringify(payload) });
  },

  // Slip bill "Save" → Yes: locks it (Billed), like a closed Admission file.
  closePanelOpdBilling: async (opdVisitId, payload = {}) => {
    return request(`/opd-panel-billing/${opdVisitId}/close`, { method: 'POST', body: JSON.stringify(payload) });
  },

  // ── Panels > Panel Cheque Transaction ────────────────────────────────────────
  fetchPanelChequeSummary: async ({ from, to } = {}) => {
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    const qs = q.toString();
    return request(`/panel-cheque/summary${qs ? `?${qs}` : ''}`);
  },

  fetchPanelChequesReport: async ({ status, from, to, panelCompanyId } = {}) => {
    const q = new URLSearchParams({ status: status || 'both', panelCompanyId: panelCompanyId || 'ALL' });
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    return request(`/panel-cheque/report?${q.toString()}`);
  },

  fetchPanelChequePostingReport: async ({ from, to, basis }) => {
    const q = new URLSearchParams({ from, to, basis: basis || 'posting' });
    return request(`/panel-cheque/posting-report?${q.toString()}`);
  },

  fetchUnpaidPanelAdmissions: async ({ panelCompanyId, month, year }) => {
    const q = new URLSearchParams({ panelCompanyId, month, year });
    return request(`/panel-cheque/unpaid?${q.toString()}`);
  },

  receivePanelCheque: async (payload) => {
    return request('/panel-cheque/receive', { method: 'POST', body: JSON.stringify(payload) });
  },

  previewPanelChequeImport: async (rows) => {
    return request('/panel-cheque/import/preview', { method: 'POST', body: JSON.stringify({ rows }) });
  },

  confirmPanelChequeImport: async (rows, companyNameMap) => {
    return request('/panel-cheque/import/confirm', { method: 'POST', body: JSON.stringify({ rows, companyNameMap }) });
  },

  // ── Panels > Reports > Medicine Report — bulk import ────────────────────────
  previewPanelMedicineIssuanceImport: async (payload) => {
    return request('/panel-medicine-issuance/import/preview', { method: 'POST', body: JSON.stringify(payload) });
  },

  confirmPanelMedicineIssuanceImportBatch: async (admissions, companyNameMap) => {
    return request('/panel-medicine-issuance/import/confirm', { method: 'POST', body: JSON.stringify({ admissions, companyNameMap }) });
  },

  fetchPanelMedicineIssuanceReport: async (params) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return request(`/panel-medicine-issuance/report?${q.toString()}`);
  },

  // ── Panels > Transaction > Medicine Issuance — bulk import (own table,
  // separate from Reports > Medicine Report above) ───────────────────────────
  previewPanelMedicineIssuanceTxnImport: async (payload) => {
    return request('/panel-medicine-issuance-txn/import/preview', { method: 'POST', body: JSON.stringify(payload) });
  },

  confirmPanelMedicineIssuanceTxnImportBatch: async (admissions, companyNameMap) => {
    return request('/panel-medicine-issuance-txn/import/confirm', { method: 'POST', body: JSON.stringify({ admissions, companyNameMap }) });
  },

  fetchPanelMedicineIssuanceTxnReport: async (params) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return request(`/panel-medicine-issuance-txn/report?${q.toString()}`);
  },

  // ── Panels > Reports > OPD Admit Report — bulk import ───────────────────────
  previewPanelAdmitReportImport: async (payload) => {
    return request('/panel-admit-report/import/preview', { method: 'POST', body: JSON.stringify(payload) });
  },

  confirmPanelAdmitReportImportBatch: async (admissions, companyNameMap) => {
    return request('/panel-admit-report/import/confirm', { method: 'POST', body: JSON.stringify({ admissions, companyNameMap }) });
  },

  fetchPanelAdmitReport: async (params) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return request(`/panel-admit-report/report?${q.toString()}`);
  },

  // ── Panels > Reports > Doctor Wise Statement — bulk import ──────────────────
  previewDoctorStatementImport: async (payload) => {
    return request('/doctor-statement/import/preview', { method: 'POST', body: JSON.stringify(payload) });
  },

  confirmDoctorStatementImport: async (payload) => {
    return request('/doctor-statement/import/confirm', { method: 'POST', body: JSON.stringify(payload) });
  },

  fetchDoctorStatement: async (params) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    return request(`/doctor-statement/report?${q.toString()}`);
  },

  // ── Reports > Medicine List (Pharmacy Price List) ───────────────────────────
  fetchMedicineList: async ({ search, status } = {}) => {
    const q = new URLSearchParams();
    if (search) q.set('search', search);
    if (status) q.set('status', status);
    const qs = q.toString();
    return request(`/medicine${qs ? `?${qs}` : ''}`);
  },

  createMedicine: async (payload) => {
    return request('/medicine', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateMedicine: async (id, payload) => {
    return request(`/medicine/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  deleteMedicine: async (id) => {
    return request(`/medicine/${id}`, { method: 'DELETE' });
  },

  previewMedicineImport: async (rows) => {
    return request('/medicine/import/preview', { method: 'POST', body: JSON.stringify({ rows }) });
  },

  confirmMedicineImport: async (rows) => {
    return request('/medicine/import/confirm', { method: 'POST', body: JSON.stringify({ rows }) });
  },

  // ── Panels > Parameter > Bill Head (Panel-only) ─────────────────────────────
  panelBillHeads: [],

  fetchPanelBillHeads: async () => {
    const data = await request('/panel-bill-heads');
    set({ panelBillHeads: data });
    return data;
  },

  searchPanelBillHeads: async (q) => {
    return request(`/panel-bill-heads/search?q=${encodeURIComponent(q || '')}`);
  },

  createPanelBillHead: async (payload) => {
    const data = await request('/panel-bill-heads', { method: 'POST', body: JSON.stringify(payload) });
    set((s) => ({ panelBillHeads: [data, ...s.panelBillHeads] }));
    return data;
  },

  updatePanelBillHead: async (id, payload) => {
    const data = await request(`/panel-bill-heads/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    set((s) => ({ panelBillHeads: s.panelBillHeads.map((h) => (h.id === id ? data : h)) }));
    return data;
  },

  deletePanelBillHead: async (id) => {
    await request(`/panel-bill-heads/${id}`, { method: 'DELETE' });
    set((s) => ({ panelBillHeads: s.panelBillHeads.filter((h) => h.id !== id) }));
  },

  addPanelBillHeadItem: async (headId, payload) => {
    return request(`/panel-bill-heads/${headId}/items`, { method: 'POST', body: JSON.stringify(payload) });
  },

  deletePanelBillHeadItem: async (itemId) => {
    return request(`/panel-bill-head-items/${itemId}`, { method: 'DELETE' });
  },

  updateWardHistoryRate: async (admissionId, enteredAt, rate) => {
    return request(`/provisional-bill/${admissionId}/ward-history-rate`, {
      method: 'PUT',
      body: JSON.stringify({ enteredAt, rate }),
    });
  },

  addProvisionalBillItem: async (admissionId, payload) => {
    return request(`/provisional-bill/${admissionId}/items`, { method: 'POST', body: JSON.stringify(payload) });
  },

  addProvisionalBillItemFromVisit: async (admissionId, opdVisitId, amount) => {
    const body = { opdVisitId };
    if (amount != null) body.amount = amount;
    return request(`/provisional-bill/${admissionId}/add-from-visit`, { method: 'POST', body: JSON.stringify(body) });
  },

  updateProvisionalBillItem: async (itemId, payload) => {
    return request(`/provisional-bill/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  deleteProvisionalBillItem: async (itemId) => {
    return request(`/provisional-bill/items/${itemId}`, { method: 'DELETE' });
  },

  updateProvisionalBillHeader: async (admissionId, payload) => {
    return request(`/provisional-bill/${admissionId}/header`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  // ── Pharmacy Stores (Provisional Bill > Pharmacy > Outside Hospital Store) ──
  pharmacyStores: [],

  fetchPharmacyStores: async () => {
    set({ loading: true, error: null });
    try {
      const pharmacyStores = await request('/pharmacy-stores');
      set({ pharmacyStores, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  createPharmacyStore: async (payload) => {
    const data = await request('/pharmacy-stores', { method: 'POST', body: JSON.stringify(payload) });
    set((s) => ({ pharmacyStores: [...s.pharmacyStores, data].sort((a, b) => a.name.localeCompare(b.name)) }));
    return data;
  },

  updatePharmacyStore: async (id, payload) => {
    const data = await request(`/pharmacy-stores/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    set((s) => ({ pharmacyStores: s.pharmacyStores.map((c) => (c.id === id ? data : c)) }));
    return data;
  },

  deletePharmacyStore: async (id) => {
    await request(`/pharmacy-stores/${id}`, { method: 'DELETE' });
    set((s) => ({ pharmacyStores: s.pharmacyStores.filter((c) => c.id !== id) }));
  },

  fetchProvisionalPharmacyItems: async (admissionId) => {
    return request(`/provisional-bill/${admissionId}/pharmacy-items`);
  },

  addProvisionalPharmacyItem: async (admissionId, payload) => {
    return request(`/provisional-bill/${admissionId}/pharmacy-items`, { method: 'POST', body: JSON.stringify(payload) });
  },

  deleteProvisionalPharmacyItem: async (itemId) => {
    return request(`/provisional-bill/pharmacy-items/${itemId}`, { method: 'DELETE' });
  },

  setPharmacyBillExcluded: async (admissionId, excluded) => {
    return request(`/provisional-bill/${admissionId}/pharmacy-excluded`, {
      method: 'PATCH',
      body: JSON.stringify({ excluded }),
    });
  },

  setDiagnosticBillExcluded: async (admissionId, excluded) => {
    return request(`/provisional-bill/${admissionId}/diagnostic-excluded`, {
      method: 'PATCH',
      body: JSON.stringify({ excluded }),
    });
  },

  // ── Discharge and Refund ─────────────────────────────────────────────────────
  // Only ever operates on admissions already in 'discharge' status — the
  // patient is discharged by saving the Discharge Certificate, not here.
  searchAdmissionsForDischargeRefund: async (q, category) => {
    return request(`/discharge-bill/search?q=${encodeURIComponent(q || '')}${category ? `&category=${category}` : ''}`);
  },

  // ── Panels > Transaction > Distribution OPD (OPD Bill's Discharge and Refund) ──
  searchPanelOpdDistributions: async (q) => request(`/panel-opd-dist/search?q=${encodeURIComponent(q || '')}`),
  fetchPanelOpdDistDetail: async (billId) => request(`/panel-opd-dist/${billId}`),
  addPanelOpdDistItem: async (billId, payload) => request(`/panel-opd-dist/${billId}/items`, { method: 'POST', body: JSON.stringify(payload) }),
  updatePanelOpdDistItem: async (itemId, payload) => request(`/panel-opd-dist/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deletePanelOpdDistItem: async (itemId) => request(`/panel-opd-dist/items/${itemId}`, { method: 'DELETE' }),
  finalizePanelOpdDist: async (billId, payload) => request(`/panel-opd-dist/${billId}/finalize`, { method: 'PUT', body: JSON.stringify(payload) }),
  // Panels > Transaction > OPD File Reopen / Reports > OPD Status History (migration 112)
  searchPanelOpdFilesForReopen: async (q) => request(`/panel-opd-reopen/search?q=${encodeURIComponent(q || '')}`),
  reopenPanelOpdStage: async (payload) => request('/panel-opd-reopen', { method: 'POST', body: JSON.stringify(payload) }),
  fetchPanelOpdStatusHistory: async () => request('/panel-opd-status-history'),

  fetchDischargeBillDetail: async (admissionId) => {
    return request(`/discharge-bill/${admissionId}`);
  },

  // Const Fee/Laboratory/Ultrasound/X-Ray heads split Amount between doctor
  // and hospital — this doctor's own sub-departments within that head's
  // linked department decide the split rate (see ClinicDoctorSubDept).
  fetchDoctorSubDeptsForDepartment: async (doctorId, departmentId) => {
    return request(`/discharge-bill/doctor-sub-depts?doctorId=${doctorId}&departmentId=${departmentId}`);
  },

  addDischargeBillItem: async (admissionId, payload) => {
    return request(`/discharge-bill/${admissionId}/items`, { method: 'POST', body: JSON.stringify(payload) });
  },

  updateDischargeBillItem: async (itemId, payload) => {
    return request(`/discharge-bill/items/${itemId}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  deleteDischargeBillItem: async (itemId) => {
    return request(`/discharge-bill/items/${itemId}`, { method: 'DELETE' });
  },

  finalizeDischarge: async (admissionId, payload) => {
    return request(`/discharge-bill/${admissionId}/finalize`, { method: 'PUT', body: JSON.stringify(payload) });
  },
}));
