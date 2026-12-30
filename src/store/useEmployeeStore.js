import { create } from 'zustand';
import { API_BASE_URL } from '../config';

const API_URL = `${API_BASE_URL}/api/employees`;

export const useEmployeeStore = create((set, get) => ({
  employees: [],
  loading: false,
  error: null,

  fetchEmployees: async () => {
    set({ loading: true, error: null });
    try {
      const res = await fetch(API_URL);
      const json = await res.json().catch(() => ({}));
      const data = Array.isArray(json.data) ? json.data : [];
      if (!res.ok || json.ok === false) {
        throw new Error(json.message || `Failed to load employees (${res.status})`);
      }
      const formattedData = data.map(e => ({
        ...e,
        empCode: e.empCode || `EMP-${String(e.id).padStart(3, '0')}`,
        department: e.department || e.departmentText || '',
        designation: e.role || e.designation,
        basicSalary: e.basicSalary ?? e.salaryMonthly ?? 0,
        incentive: Number(e.incentive || 0),
        joiningDate: e.createdAt,
        cnicFrontDoc: e.cnicFrontDoc || null,
        cnicBackDoc: e.cnicBackDoc || null,
        cnicExpiryDate: e.cnicExpiryDate || '',
        hasEobi: Boolean(e.hasEobi),
        isContractor: Boolean(e.isContractor),
        hasSocialSecurity: Boolean(e.hasSocialSecurity),
        hasHealthCard: Boolean(e.hasHealthCard),
        hasOtherBenefit: Boolean(e.hasOtherBenefit),
        otherBenefitText: e.otherBenefitText || '',
        incrementMonths: e.incrementMonths ?? null,
        incrementPercentage: e.incrementPercentage ?? null,
        extraAllowances: Array.isArray(e.extraAllowances) ? e.extraAllowances : [],
        educationDocs: Array.isArray(e.educationDocs) ? e.educationDocs : [],
        leaveEncashmentEnabled: Boolean(e.leaveEncashmentEnabled),
        leaveEncashmentRate: e.leaveEncashmentRate != null ? Number(e.leaveEncashmentRate) : 0,
        leaveEncashmentPastLeaves: e.leaveEncashmentPastLeaves != null ? Number(e.leaveEncashmentPastLeaves) : 0,
        leaveEncashmentMonthlyLeaves: e.leaveEncashmentMonthlyLeaves != null ? Number(e.leaveEncashmentMonthlyLeaves) : 2,
        eobiContribution: Number(e.eobiContribution || 0),
        socialSecurityContribution: Number(e.socialSecurityContribution || 0),
        healthCardContribution: Number(e.healthCardContribution || 0),
        otherBenefitContribution: Number(e.otherBenefitContribution || 0),
        late: Boolean(e.late),
        short: Boolean(e.short),
      }));
      set({ employees: formattedData, loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
    }
  },

  getEmployeeById: (id) => get().employees.find((e) => String(e.id) === String(id)),

  getNextEmpCode: () => {
    const list = get().employees;
    const nums = list
      .map((e) => String(e.id || '')) // Let's use database ID for Emp Code as backup
      .map((code) => Number(code) || 0);
    const max = nums.length ? Math.max(...nums) : 0;
    return `EMP-${String(max + 1).padStart(3, '0')}`;
  },

  addEmployee: async (employee) => {
    set({ loading: true, error: null });
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(employee) // Sends all 4-tabs data exactly as collected by react-hook-form
      });
      
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        throw new Error(json?.message || 'Failed to add employee');
      }
      await get().fetchEmployees(); // refetch after adding
      set({ loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
      throw err;
    }
  },

  updateEmployee: async (id, updates) => {
    set({ loading: true, error: null });
    try {
      const payload = {
        empCode: updates.empCode,
        firstName: updates.firstName,
        middleName: updates.middleName,
        lastName: updates.lastName,
        fatherName: updates.fatherName,
        dob: updates.dob,
        gender: updates.gender,
        maritalStatus: updates.maritalStatus,
        spouseName: updates.spouseName,
        nic: updates.nic,
        birthPlace: updates.birthPlace,
        beneficiaryName: updates.beneficiaryName,
        beneficiaryRelation: updates.beneficiaryRelation,
        address: updates.address,
        city: updates.city,
        email: updates.email,
        phone: updates.phone,
        reference1: updates.reference1,
        reference2: updates.reference2,
        department: updates.department,
        salaryMonthly: updates.basicSalary,
        basicSalary: updates.basicSalary,
        role: updates.designation,
        designation: updates.designation,
        status: updates.status,
        appointmentDate: updates.appointmentDate,
        weeklyHoliday: updates.weeklyHoliday,
        workingDays: updates.workingDays,
        disbursement: updates.disbursement,
        isContractor: Boolean(updates.isContractor),
        allowances: updates.allowances,
        incentive: Number(updates.incentive || 0),
        extraAllowances: Array.isArray(updates.extraAllowances) ? updates.extraAllowances : [],
        educationDocs: Array.isArray(updates.educationDocs) ? updates.educationDocs : [],
        rosterEffectiveFrom: updates.rosterEffectiveFrom || undefined,
        dutyType: updates.dutyType,
        dutyRoster: updates.dutyRoster,
  isNightShift: updates.isNightShift,
    late: updates.late,
    short: updates.short,
        photo: updates.photo,
        emergencyContact: updates.emergencyContact,
        emergencyPhone: updates.emergencyPhone,
        emergencyRelation: updates.emergencyRelation,
        notes: updates.notes,
        cnicFrontDoc: updates.cnicFrontDoc,
        cnicBackDoc: updates.cnicBackDoc,
        cnicExpiryDate: updates.cnicExpiryDate,
        hasEobi: updates.hasEobi,
        hasSocialSecurity: updates.hasSocialSecurity,
        hasHealthCard: updates.hasHealthCard,
        hasOtherBenefit: updates.hasOtherBenefit,
        otherBenefitText: updates.otherBenefitText,
        eobiContribution: updates.eobiContribution,
        socialSecurityContribution: updates.socialSecurityContribution,
        healthCardContribution: updates.healthCardContribution,
        otherBenefitContribution: updates.otherBenefitContribution,
        incrementMonths: updates.incrementMonths ?? null,
        incrementPercentage: updates.incrementPercentage ?? null,
        leaveEncashmentEnabled: updates.leaveEncashmentEnabled ?? false,
        leaveEncashmentRate: updates.leaveEncashmentRate ?? 0,
        leaveEncashmentPastLeaves: updates.leaveEncashmentPastLeaves ?? 0,
        leaveEncashmentMonthlyLeaves: updates.leaveEncashmentMonthlyLeaves ?? 2,
      };

      const res = await fetch(`${API_URL}/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.ok === false) {
        throw new Error(json?.message || 'Failed to update employee');
      }
      await get().fetchEmployees();
      set({ loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
      throw err;
    }
  },

  deleteEmployee: async (id) => {
    set({ loading: true, error: null });
    try {
      // First, get the employee to find their empCode
      const empToDelete = get().employees.find(e => e.id === id);
      
      const res = await fetch(`${API_URL}/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete employee');
      
      // Clean up attendance overrides from localStorage for this employee
      if (empToDelete?.empCode) {
        try {
          const overrides = JSON.parse(localStorage.getItem('attendanceOverrides') || '[]');
          const filtered = overrides.filter(o => String(o.empCode) !== String(empToDelete.empCode));
          localStorage.setItem('attendanceOverrides', JSON.stringify(filtered));
        } catch (e) {
          console.warn('Failed to clean up attendance overrides:', e);
        }
      }
      
      await get().fetchEmployees();
      set({ loading: false });
    } catch (err) {
      set({ error: err.message, loading: false });
      throw err;
    }
  },
}));

