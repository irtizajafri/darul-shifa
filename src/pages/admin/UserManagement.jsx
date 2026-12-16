import { useEffect, useMemo, useRef, useState } from 'react';
import { Edit2, Trash2, ToggleLeft, ToggleRight, ShieldCheck, AlertTriangle, Search, Lock, History, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useUserManagementStore } from '../../store/useUserManagementStore';
import { useAuthStore } from '../../store/useAuthStore';
import { PERMISSIONS_MAP, normalizePermissions, ADMIN_POWERS } from '../../utils/permissions';
import PageHeader from '../../components/shared/PageHeader';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Input from '../../components/ui/Input';
import { confirmDialog } from '../../components/ui/ConfirmDialog';
import { useEmployeeStore } from '../../store/useEmployeeStore';
import { useInventoryStore } from '../../store/useInventoryStore';

// ─── Helpers ─────────────────────────────────────────────────────────────────
function isExpired(expiresAt) {
  if (!expiresAt) return false;
  return new Date(expiresAt) < new Date();
}

function formatExpiry(expiresAt) {
  if (!expiresAt) return 'No Expiry';
  const d = new Date(expiresAt);
  return d.toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' });
}

function isOnline(lastActivity) {
  if (!lastActivity) return false;
  return Date.now() - new Date(lastActivity).getTime() < 30 * 60 * 1000;
}

function formatRelativeTime(dt) {
  if (!dt) return 'Never';
  const diffMs = Date.now() - new Date(dt).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(dt).toLocaleDateString('en-PK', { day: '2-digit', month: 'short' });
}

function formatDateTime(dt) {
  if (!dt) return '—';
  return new Date(dt).toLocaleString('en-PK', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

// ─── Permission Checkbox Tree ─────────────────────────────────────────────────
// permissions format: { employee: { gatepass: true, attendance: ['daily-view', ...] }, ... }
function PermissionTree({ permissions, onChange }) {
  const moduleKeys = Object.keys(PERMISSIONS_MAP);

  // ── Helpers ──────────────────────────────────────────────────────────────
  const isSubEnabled = (modKey, subKey) => {
    const modPerms = permissions[modKey];
    if (!modPerms || typeof modPerms !== 'object' || Array.isArray(modPerms)) return false;
    return subKey in modPerms;
  };

  const isTabEnabled = (modKey, subKey, tabKey) => {
    const modPerms = permissions[modKey];
    if (!modPerms) return false;
    const val = modPerms[subKey];
    if (val === true) return true;
    if (Array.isArray(val)) return val.includes(tabKey);
    return false;
  };

  const setModPerm = (modKey, newModPerms) =>
    onChange({ ...permissions, [modKey]: newModPerms });

  // ── Toggle handlers ───────────────────────────────────────────────────────
  const toggleModule = (modKey) => {
    const mod = PERMISSIONS_MAP[modKey];
    const modPerms = permissions[modKey] || {};
    const allOn = mod.subModules.every((s) => s.key in modPerms);
    if (allOn) {
      setModPerm(modKey, {});
    } else {
      const next = {};
      for (const s of mod.subModules) {
        next[s.key] = s.tabs ? s.tabs.map((t) => t.key) : true;
      }
      setModPerm(modKey, next);
    }
  };

  const toggleSub = (modKey, subKey) => {
    const subDef = PERMISSIONS_MAP[modKey].subModules.find((s) => s.key === subKey);
    const modPerms = { ...(permissions[modKey] || {}) };
    if (subKey in modPerms) {
      delete modPerms[subKey];
    } else {
      modPerms[subKey] = subDef.tabs ? subDef.tabs.map((t) => t.key) : true;
    }
    setModPerm(modKey, modPerms);
  };

  const toggleTab = (modKey, subKey, tabKey) => {
    const modPerms = { ...(permissions[modKey] || {}) };
    const current = Array.isArray(modPerms[subKey]) ? [...modPerms[subKey]] : [];
    modPerms[subKey] = current.includes(tabKey)
      ? current.filter((t) => t !== tabKey)
      : [...current, tabKey];
    setModPerm(modKey, modPerms);
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4 mt-2">
      {moduleKeys.map((moduleKey) => {
        const mod = PERMISSIONS_MAP[moduleKey];
        const modPerms = permissions[moduleKey] || {};
        const enabledCount = Object.keys(modPerms).length;
        const totalSubs = mod.subModules.length;
        const allChecked = enabledCount === totalSubs;
        const someChecked = enabledCount > 0;

        return (
          <div key={moduleKey} className="border border-gray-200 rounded-lg overflow-hidden">
            {/* Module header */}
            <label className="flex items-center gap-3 px-4 py-3 bg-gray-50 cursor-pointer hover:bg-blue-50 transition-colors">
              <input
                type="checkbox"
                checked={allChecked}
                ref={(el) => { if (el) el.indeterminate = someChecked && !allChecked; }}
                onChange={() => toggleModule(moduleKey)}
                className="w-4 h-4 accent-blue-600 cursor-pointer"
              />
              <span className="font-semibold text-gray-800 text-sm">{mod.label}</span>
              {someChecked && (
                <span className="ml-auto text-xs text-blue-600 font-medium">
                  {enabledCount}/{totalSubs} selected
                </span>
              )}
            </label>

            {/* Sub-modules */}
            <div className="px-4 py-3 space-y-1">
              {mod.subModules.map((sub) => {
                const subOn = isSubEnabled(moduleKey, sub.key);
                return (
                  <div key={sub.key}>
                    {/* Sub-module row */}
                    <label className="flex items-center gap-2 cursor-pointer py-1">
                      <input
                        type="checkbox"
                        checked={subOn}
                        onChange={() => toggleSub(moduleKey, sub.key)}
                        className="w-4 h-4 accent-blue-600 cursor-pointer"
                      />
                      <span className="text-sm font-medium text-gray-700">{sub.label}</span>
                      {sub.tabs && subOn && (
                        <span className="ml-auto text-xs text-gray-400">
                          {Array.isArray(modPerms[sub.key]) ? modPerms[sub.key].length : sub.tabs.length}/{sub.tabs.length} tabs
                        </span>
                      )}
                    </label>

                    {/* Tab checkboxes — only when sub-module has tabs AND is enabled */}
                    {sub.tabs && subOn && (
                      <div className="ml-6 grid grid-cols-2 gap-x-4 gap-y-0 pb-2 pt-0.5">
                        {sub.tabs.map((tab) => (
                          <label key={tab.key} className="flex items-center gap-2 cursor-pointer py-0.5">
                            <input
                              type="checkbox"
                              checked={isTabEnabled(moduleKey, sub.key, tab.key)}
                              onChange={() => toggleTab(moduleKey, sub.key, tab.key)}
                              className="w-3.5 h-3.5 accent-blue-500 cursor-pointer"
                            />
                            <span className="text-xs text-gray-600">{tab.label}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── Manager / Admin options (owner, 2026-12-16) ─────────────────────────────
// A Manager is a user the Super Admin gave Admin → "User Management". A
// Manager can't change their own ID or another Manager (the server refuses
// too), and only the Super Admin can tick the Admin options.
const adminOf = (perms) => (perms && typeof perms.admin === 'object' && !Array.isArray(perms.admin) ? perms.admin : {});
// Admin / Manager role (owner, 2026-12-16): only the Super Admin gives it,
// only it can hold the Admin options, and a Manager can't touch such a user.
// Same rule on the server (users.service).
const ADMIN_ROLES = ['Admin', 'Manager'];
const isAdminRole = (role) => ADMIN_ROLES.some((r) => r.toLowerCase() === String(role || '').trim().toLowerCase());
const isManagerUser = (u) => isAdminRole(u?.role) || adminOf(u?.permissions)['user-management'] === true;
const ADMIN_LABEL = Object.fromEntries(ADMIN_POWERS.map((a) => [a.key, a.label]));

// Every permission a user holds, as readable lines — for the History diff.
function permissionLines(perms) {
  const out = [];
  if (!perms || typeof perms !== 'object') return out;
  if (perms.allowBackDating === true) out.push('Allow Back Dating');
  if (perms.requiresHandover === true) out.push('Requires Handover');
  for (const [k, v] of Object.entries(adminOf(perms))) if (v === true) out.push(`Admin › ${ADMIN_LABEL[k] || k}`);
  for (const [modKey, modPerms] of Object.entries(perms)) {
    const mod = PERMISSIONS_MAP[modKey];
    if (!mod) continue;
    const subLabel = (k) => mod.subModules.find((x) => x.key === k)?.label || k;
    if (Array.isArray(modPerms)) { modPerms.forEach((k) => out.push(`${mod.label} › ${subLabel(k)}`)); continue; }
    for (const [subKey, val] of Object.entries(modPerms || {})) {
      const sub = mod.subModules.find((x) => x.key === subKey);
      if (val === true || !Array.isArray(val) || !val.length) { if (val) out.push(`${mod.label} › ${subLabel(subKey)}`); continue; }
      val.forEach((t) => out.push(`${mod.label} › ${subLabel(subKey)} › ${sub?.tabs?.find((x) => x.key === t)?.label || t}`));
    }
  }
  return out;
}

const FIELD_LABEL = { name: 'Name', email: 'Email', role: 'Role', department: 'Department', employeeCode: 'Employee Code', isActive: 'Active', expiresAt: 'Expiry' };
const ACTION_LABEL = { create: 'Banaya', update: 'Badla', delete: 'Delete kiya', activate: 'Active kiya', deactivate: 'Band kiya', password: 'Password badla' };
function historyChanges(h) {
  const b = h.before || {}, a = h.after || {};
  const fields = Object.keys(FIELD_LABEL)
    .filter((k) => h.action === 'update' && JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null))
    .map((k) => `${FIELD_LABEL[k]}: ${b[k] ?? '—'} → ${a[k] ?? '—'}`);
  const before = new Set(permissionLines(b.permissions)), after = new Set(permissionLines(a.permissions));
  const added = h.action === 'delete' ? [] : [...after].filter((x) => !before.has(x));
  const removed = h.action === 'delete' ? [] : [...before].filter((x) => !after.has(x));
  return { fields, added, removed, password: a.passwordChanged === true };
}

function PermissionHistory() {
  const { fetchHistory } = useUserManagementStore();
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(false);
  const load = async () => {
    setLoading(true);
    try { setRows(await fetchHistory()); } catch (e) { toast.error(e.message); setRows([]); } finally { setLoading(false); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);
  return (
    <div className="mt-6">
      <div className="flex items-center gap-3 mb-3">
        <p className="text-sm text-gray-500">User Management mein har tabdeeli — kis ne, kab, kis user ki, kya badla (password kabhi nahi dikhaya jata).</p>
        <button type="button" onClick={load} disabled={loading} className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>
      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left px-4 py-3 font-semibold text-gray-600">Kab</th>
              <th className="text-left px-4 py-3 font-semibold text-gray-600">Kis ne</th>
              <th className="text-left px-4 py-3 font-semibold text-gray-600">Kya</th>
              <th className="text-left px-4 py-3 font-semibold text-gray-600">User</th>
              <th className="text-left px-4 py-3 font-semibold text-gray-600">Tabdeeli</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading && rows === null && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">Loading…</td></tr>}
            {rows && !rows.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">Abhi koi tabdeeli darj nahi.</td></tr>}
            {(rows || []).map((h) => {
              const c = historyChanges(h);
              return (
                <tr key={h.id} className="align-top">
                  <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{formatDateTime(h.createdAt)}</td>
                  <td className="px-4 py-2.5 text-gray-700 whitespace-nowrap">{h.byName || (h.byUserId === 'super-admin' ? 'Super Admin' : '—')}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap"><span className="inline-flex px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-700">{ACTION_LABEL[h.action] || h.action}</span></td>
                  <td className="px-4 py-2.5 text-gray-700">{h.targetName || '—'}<div className="text-xs text-gray-400">{h.targetEmail || ''}</div></td>
                  <td className="px-4 py-2.5 text-xs leading-relaxed">
                    {c.fields.map((f) => <div key={f} className="text-gray-600">{f}</div>)}
                    {c.added.map((x) => <div key={`+${x}`} className="text-green-700">+ {x}</div>)}
                    {c.removed.map((x) => <div key={`-${x}`} className="text-red-600">− {x}</div>)}
                    {c.password && <div className="text-amber-700">Password badla</div>}
                    {!c.fields.length && !c.added.length && !c.removed.length && !c.password && <span className="text-gray-400">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── User Form Modal ──────────────────────────────────────────────────────────
function UserFormModal({ isOpen, onClose, editUser, onSave, isSA }) {
  const isEdit = !!editUser;
  const [saving, setSaving] = useState(false);

  const { employees, fetchEmployees } = useEmployeeStore();
  const { fetchDepartments, departments } = useInventoryStore();

  const [nameSearch, setNameSearch] = useState('');
  const [nameDropdownOpen, setNameDropdownOpen] = useState(false);
  const [deptSearch, setDeptSearch] = useState('');
  const [deptDropdownOpen, setDeptDropdownOpen] = useState(false);
  const nameRef = useRef(null);
  const deptRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      fetchEmployees();
      fetchDepartments();
    }
  }, [isOpen, fetchEmployees, fetchDepartments]);

  const filteredEmployees = useMemo(() => {
    const q = nameSearch.trim().toLowerCase();
    const list = employees || [];
    if (!q) return list.slice(0, 10);
    return list.filter((e) =>
      `${e.firstName || ''} ${e.lastName || ''}`.toLowerCase().includes(q) ||
      String(e.empCode || '').toLowerCase().includes(q)
    ).slice(0, 10);
  }, [employees, nameSearch]);

  const filteredDepts = useMemo(() => {
    const q = deptSearch.trim().toLowerCase();
    const list = departments || [];
    if (!q) return list.slice(0, 10);
    return list.filter((d) => d.name.toLowerCase().includes(q)).slice(0, 10);
  }, [departments, deptSearch]);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    role: '',
    department: '',
    employeeCode: '',
    hasExpiry: false,
    expiresAt: '',
    allowBackDating: false,
    requiresHandover: false,
    permissions: {},
    admin: {},
  });

  // Populate form when editing — normalize old-format permissions to new format
  useEffect(() => {
    if (editUser) {
      setForm({
        name: editUser.name || '',
        email: editUser.email || '',
        password: '',
        confirmPassword: '',
        role: editUser.role || '',
        department: editUser.department || '',
        employeeCode: editUser.employeeCode || '',
        hasExpiry: !!editUser.expiresAt,
        expiresAt: editUser.expiresAt ? editUser.expiresAt.slice(0, 10) : '',
        allowBackDating: editUser.permissions?.allowBackDating === true,
        requiresHandover: editUser.permissions?.requiresHandover === true,
        permissions: normalizePermissions(editUser.permissions || {}),
        admin: { ...adminOf(editUser.permissions) },
      });
      setNameSearch(editUser.name || '');
      setDeptSearch(editUser.department || '');
    } else {
      setForm({ name: '', email: '', password: '', confirmPassword: '', role: '', department: '', employeeCode: '', hasExpiry: false, expiresAt: '', allowBackDating: false, requiresHandover: false, permissions: {}, admin: {} });
      setNameSearch('');
      setDeptSearch('');
    }
  }, [editUser, isOpen]);

  const set = (field, value) => setForm((f) => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isSA && isAdminRole(form.role)) {
      toast.error('Admin / Manager role sirf Super Admin de sakta hai');
      return;
    }
    if (!form.name.trim() || !form.email.trim() || !form.role.trim()) {
      toast.error('Name, email and role are required');
      return;
    }
    if (!isEdit && !form.password) {
      toast.error('Password is required for new users');
      return;
    }
    if (form.password && form.password !== form.confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }
    if (form.password && form.password.length < 6) {
      toast.error('Password must be at least 6 characters');
      return;
    }

    const payload = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      role: form.role.trim(),
      department: form.department.trim() || null,
      employeeCode: form.employeeCode || null,
      permissions: {
        ...form.permissions, allowBackDating: form.allowBackDating, requiresHandover: form.requiresHandover,
        // Admin options: only the Super Admin sets them (a Manager's save
        // keeps what the user already had — the server does the same).
        ...(() => {
          // Only an Admin / Manager role keeps them.
          const src = !isAdminRole(form.role) ? {} : isSA ? form.admin : adminOf(editUser?.permissions);
          const admin = Object.fromEntries(Object.entries(src).filter(([, v]) => v === true));
          return Object.keys(admin).length ? { admin } : {};
        })(),
      },
      expiresAt: form.hasExpiry && form.expiresAt ? form.expiresAt : null,
    };
    if (!isEdit || form.password) payload.password = form.password;

    setSaving(true);
    try {
      await onSave(payload);
      onClose();
    } catch (err) {
      toast.error(err.message || 'Failed to save user');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isEdit ? 'Edit User' : 'Create New User'} size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Basic info */}
        <div className="grid grid-cols-2 gap-4">
          {/* Name — searchable from Employee Database */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Full Name *</label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                ref={nameRef}
                type="text"
                placeholder="Search employee..."
                value={nameSearch}
                // Typing a name by hand unlinks the employee (its code would
                // no longer match the name).
                onChange={(e) => { setNameSearch(e.target.value); setForm((f) => ({ ...f, name: e.target.value, employeeCode: '' })); setNameDropdownOpen(true); }}
                onFocus={() => setNameDropdownOpen(true)}
                onBlur={() => setTimeout(() => setNameDropdownOpen(false), 150)}
                className="pl-9 pr-4 py-2 border border-gray-300 rounded-md text-sm w-full focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
              />
              {nameDropdownOpen && filteredEmployees.length > 0 && (
                <div className="absolute z-30 top-full left-0 right-0 bg-white border border-slate-200 rounded-md shadow-lg max-h-48 overflow-y-auto">
                  {filteredEmployees.map((emp) => (
                    <button
                      key={emp.id}
                      type="button"
                      onMouseDown={() => {
                        const fullName = `${emp.firstName || ''} ${emp.lastName || ''}`.trim();
                        // Employee code goes on prints as "Printed by".
                        setForm((f) => ({ ...f, name: fullName, employeeCode: emp.empCode || '' }));
                        setNameSearch(fullName);
                        setNameDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 text-sm hover:bg-slate-50 border-b border-slate-100 last:border-0"
                    >
                      <span className="font-medium">{emp.firstName} {emp.lastName}</span>
                      <span className="text-slate-400 ml-2 text-xs">({emp.empCode})</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="text-xs mt-1 text-slate-500">
              {form.employeeCode ? `Employee Code: ${form.employeeCode} (prints par "Printed by")` : 'List se employee chunein — us ka code prints par aayega'}
            </p>
          </div>

          <div>
            <Input
              label="Role / Designation *"
              placeholder="Receptionist"
              value={form.role}
              onChange={(e) => set('role', e.target.value)}
            />
            {/* Admin / Manager — given by the Super Admin only. */}
            {isSA ? (
              <div className="flex items-center gap-2 mt-1.5">
                {ADMIN_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => set('role', r)}
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border transition-colors ${form.role.trim().toLowerCase() === r.toLowerCase() ? 'bg-amber-500 border-amber-500 text-white' : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'}`}
                  >
                    {r}
                  </button>
                ))}
                <span className="text-xs text-gray-400">— Admin options sirf in roles pe</span>
              </div>
            ) : isAdminRole(form.role) ? (
              <p className="text-xs text-red-600 mt-1">Admin / Manager role sirf Super Admin de sakta hai</p>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <Input
            label="Email Address *"
            type="email"
            placeholder="ahmed@hospital.com"
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
          />

          {/* Department — searchable from Inventory Departments */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Department</label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                ref={deptRef}
                type="text"
                placeholder="Search department..."
                value={deptSearch}
                onChange={(e) => { setDeptSearch(e.target.value); set('department', e.target.value); setDeptDropdownOpen(true); }}
                onFocus={() => setDeptDropdownOpen(true)}
                onBlur={() => setTimeout(() => setDeptDropdownOpen(false), 150)}
                className="pl-9 pr-4 py-2 border border-gray-300 rounded-md text-sm w-full focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {deptDropdownOpen && filteredDepts.length > 0 && (
                <div className="absolute z-30 top-full left-0 right-0 bg-white border border-slate-200 rounded-md shadow-lg max-h-48 overflow-y-auto">
                  {filteredDepts.map((dept) => (
                    <button
                      key={dept.id}
                      type="button"
                      onMouseDown={() => {
                        set('department', dept.name);
                        setDeptSearch(dept.name);
                        setDeptDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-2 text-sm hover:bg-slate-50 border-b border-slate-100 last:border-0"
                    >
                      {dept.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Password */}
        <div className="border border-gray-200 rounded-lg p-4 space-y-3">
          <p className="text-sm font-semibold text-gray-700">
            {isEdit ? 'Change Password (leave blank to keep current)' : 'Set Password *'}
          </p>
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="New Password"
              type="password"
              placeholder="Min 6 characters"
              value={form.password}
              onChange={(e) => set('password', e.target.value)}
            />
            <Input
              label="Confirm Password"
              type="password"
              placeholder="Re-enter password"
              value={form.confirmPassword}
              onChange={(e) => set('confirmPassword', e.target.value)}
            />
          </div>
        </div>

        {/* Account expiry */}
        <div className="border border-gray-200 rounded-lg p-4 space-y-3">
          <p className="text-sm font-semibold text-gray-700">Account Expiry</p>
          <div className="flex items-center gap-6">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                checked={!form.hasExpiry}
                onChange={() => set('hasExpiry', false)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">No Expiry</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                checked={form.hasExpiry}
                onChange={() => set('hasExpiry', true)}
                className="accent-blue-600"
              />
              <span className="text-sm text-gray-700">Set Expiry Date</span>
            </label>
            {form.hasExpiry && (
              <input
                type="date"
                value={form.expiresAt}
                onChange={(e) => set('expiresAt', e.target.value)}
                min={new Date().toISOString().slice(0, 10)}
                className="border border-gray-300 rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            )}
          </div>
        </div>

        {/* Back Dating Permission */}
        <div className="border border-gray-200 rounded-lg p-4">
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.allowBackDating}
              onChange={(e) => set('allowBackDating', e.target.checked)}
              className="w-4 h-4 accent-blue-600 cursor-pointer"
            />
            <div>
              <p className="text-sm font-semibold text-gray-700">Allow Back Dating</p>
              <p className="text-xs text-gray-400 mt-0.5">Agar enable karo toh yeh user GRN, GIN, GD aur PO mein past dates enter kar sakta hai. Disable hone par sirf aaj ki date select ho sakti hai.</p>
            </div>
          </label>
        </div>

        {/* Requires Handover */}
        <div className="border border-gray-200 rounded-lg p-4">
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.requiresHandover}
              onChange={(e) => set('requiresHandover', e.target.checked)}
              className="w-4 h-4 accent-blue-600 cursor-pointer"
            />
            <div>
              <p className="text-sm font-semibold text-gray-700">Requires Handover</p>
              <p className="text-xs text-gray-400 mt-0.5">Agar enable karo toh yeh user (jaise Cashier) tab tak apni ID se logout nahi kar sakta jab tak us din ka Handover (Clinic → Transactions → Handover) submit na kar de.</p>
            </div>
          </label>
        </div>

        {/* Admin — the Super Admin's own options (owner, 2026-12-16) */}
        <div className="border border-amber-200 rounded-lg overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 bg-amber-50">
            <ShieldCheck className="w-4 h-4 text-amber-700" />
            <span className="font-semibold text-gray-800 text-sm">Admin — Super Admin ke options</span>
            {!isSA
              ? <span className="ml-auto inline-flex items-center gap-1 text-xs text-amber-800"><Lock className="w-3.5 h-3.5" /> Sirf Super Admin badal sakta hai</span>
              : !isAdminRole(form.role) && <span className="ml-auto inline-flex items-center gap-1 text-xs text-amber-800"><Lock className="w-3.5 h-3.5" /> Role &quot;Admin&quot; ya &quot;Manager&quot; rakhein to yeh options khulenge</span>}
          </div>
          <div className="px-4 py-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            {ADMIN_POWERS.map((a) => (
              <label key={a.key} className={`flex items-start gap-2 py-1 ${isSA && isAdminRole(form.role) ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`} title={a.hint || ''}>
                <input
                  type="checkbox"
                  checked={isAdminRole(form.role) && form.admin[a.key] === true}
                  disabled={!isSA || !isAdminRole(form.role)}
                  onChange={(e) => set('admin', { ...form.admin, [a.key]: e.target.checked })}
                  className="w-4 h-4 mt-0.5 accent-amber-600 cursor-pointer disabled:cursor-not-allowed"
                />
                <span>
                  <span className="text-sm text-gray-700">{a.label}</span>
                  {a.hint && <span className="block text-xs text-gray-400">{a.hint}</span>}
                </span>
              </label>
            ))}
          </div>
        </div>

        {/* Permissions */}
        <div>
          <p className="text-sm font-semibold text-gray-700 mb-1">Module Permissions</p>
          <PermissionTree
            permissions={form.permissions}
            onChange={(p) => set('permissions', p)}
          />
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-3 pt-2 border-t border-gray-100">
          <Button label="Cancel" variant="secondary" type="button" onClick={onClose} />
          <Button label={isEdit ? 'Save Changes' : 'Create User'} variant="primary" type="submit" loading={saving} />
        </div>
      </form>
    </Modal>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function UserManagement() {
  const { users, loading, error, fetchUsers, createUser, updateUser, deleteUser, toggleActive } = useUserManagementStore();
  const me = useAuthStore((s) => s.user);
  const isSA = Boolean(me?.isSuperAdmin);
  const [tab, setTab] = useState('users');
  // A Manager can't change their own ID or another Manager (owner, 2026-12-16).
  const lockedReason = (u) => {
    if (isSA) return null;
    if (String(u.id) === String(me?.id)) return 'Aap ki apni ID — Super Admin hi badal sakta hai';
    if (isManagerUser(u)) return 'Admin / Manager — sirf Super Admin badal sakta hai';
    return null;
  };
  const [modalOpen, setModalOpen] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      u.name?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q) ||
      u.role?.toLowerCase().includes(q) ||
      u.department?.toLowerCase().includes(q)
    );
  }, [users, search]);

  const openCreate = () => { setEditUser(null); setModalOpen(true); };
  const openEdit = (user) => { setEditUser(user); setModalOpen(true); };
  const closeModal = () => { setModalOpen(false); setEditUser(null); };

  const handleSave = async (payload) => {
    if (editUser) {
      await updateUser(editUser.id, payload);
      toast.success('User updated successfully');
    } else {
      await createUser(payload);
      toast.success('User created successfully');
    }
  };

  const handleDelete = async (id) => {
    if (!(await confirmDialog({ title: 'Delete user', message: 'Delete this user? This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    setDeletingId(id);
    try {
      await deleteUser(id);
      toast.success('User deleted');
    } catch (err) {
      toast.error(err.message || 'Failed to delete user');
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggle = async (user) => {
    try {
      const result = await toggleActive(user.id);
      toast.success(`${user.name} ${result.isActive ? 'activated' : 'deactivated'}`);
    } catch (err) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  // Count enabled sub-modules for display
  const countPermissions = (permissions) => {
    if (!permissions) return 0;
    let count = 0;
    for (const modPerms of Object.values(permissions)) {
      if (Array.isArray(modPerms)) count += modPerms.length;         // legacy
      else if (typeof modPerms === 'object') count += Object.keys(modPerms).length; // new
    }
    return count;
  };

  return (
    <div className="p-6">
      <PageHeader
        title="User Management"
        subtitle="Create sub-users and control their module access"
        action={
          <Button
            label="+ Create User"
            variant="primary"
            onClick={openCreate}
          />
        }
      />

      {isSA && (
        <div className="mt-4 inline-flex rounded-lg border border-gray-200 overflow-hidden text-sm">
          <button type="button" onClick={() => setTab('users')} className={`px-4 py-1.5 font-medium ${tab === 'users' ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>Users</button>
          <button type="button" onClick={() => setTab('history')} className={`px-4 py-1.5 font-medium inline-flex items-center gap-1.5 ${tab === 'history' ? 'bg-blue-600 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}><History className="w-3.5 h-3.5" /> Permission History</button>
        </div>
      )}

      {tab === 'history' && isSA ? <PermissionHistory /> : loading ? (
        <div className="flex items-center justify-center py-16">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-20 text-red-400">
          <AlertTriangle className="w-12 h-12 mb-3 opacity-60" />
          <p className="text-base font-medium text-red-600">Could not load users</p>
          <p className="text-sm mt-1 text-gray-500 max-w-md text-center">{error}</p>
          <button
            onClick={fetchUsers}
            className="mt-4 px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 transition-colors"
          >
            Retry
          </button>
        </div>
      ) : users.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <ShieldCheck className="w-16 h-16 mb-4 opacity-30" />
          <p className="text-lg font-medium">No sub-users yet</p>
          <p className="text-sm mt-1">Click "Create User" to add your first staff account</p>
        </div>
      ) : (
        <>
        {/* Search — filters the table below by name/email/role/department */}
        <div className="mt-6 relative max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, role, department..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-200 focus:border-blue-500"
          />
        </div>

        {/* Online Users Summary */}
        {users.length > 0 && (() => {
          const onlineUsers = users.filter(u => isOnline(u.lastActivity));
          return onlineUsers.length > 0 ? (
            <div className="mt-6 bg-green-50 border border-green-200 rounded-xl px-5 py-4 flex items-center gap-3 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse flex-shrink-0" />
              <span className="text-sm font-semibold text-green-700">{onlineUsers.length} user{onlineUsers.length > 1 ? 's' : ''} online now:</span>
              <div className="flex flex-wrap gap-2">
                {onlineUsers.map(u => (
                  <span key={u.id} className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-white border border-green-200 rounded-full text-xs font-medium text-green-700">
                    {u.name}
                    <span className="text-green-400">·</span>
                    <span className="text-green-500">{formatRelativeTime(u.lastActivity)}</span>
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="mt-6 bg-gray-50 border border-gray-200 rounded-xl px-5 py-3 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-gray-300 flex-shrink-0" />
              <span className="text-sm text-gray-500">No users currently online</span>
            </div>
          );
        })()}
        <div className="mt-4 bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Name</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Email</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Role</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Department</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Permissions</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Expiry</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Last Login</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Last Seen</th>
                <th className="text-left px-5 py-3.5 font-semibold text-gray-600">Status</th>
                <th className="text-right px-5 py-3.5 font-semibold text-gray-600">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-5 py-10 text-center text-gray-400">
                    No users match "{search}"
                  </td>
                </tr>
              )}
              {filteredUsers.map((user) => {
                const expired = isExpired(user.expiresAt);
                return (
                  <tr key={user.id} className={`hover:bg-gray-50 transition-colors ${expired ? 'opacity-70' : ''}`}>
                    <td className="px-5 py-3.5 font-medium text-gray-800">
                      {user.name}
                      {isManagerUser(user) && <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200 align-middle">{isAdminRole(user.role) ? String(user.role).trim().toUpperCase() : 'MANAGER'}</span>}
                    </td>
                    <td className="px-5 py-3.5 text-gray-500">{user.email}</td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-100">
                        {user.role}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-gray-500">{user.department || '-'}</td>
                    <td className="px-5 py-3.5 text-gray-500">
                      {countPermissions(user.permissions) > 0
                        ? `${countPermissions(user.permissions)} access${countPermissions(user.permissions) > 1 ? 'es' : ''}`
                        : <span className="text-gray-400 italic">None</span>
                      }
                    </td>
                    <td className="px-5 py-3.5">
                      {expired ? (
                        <span className="inline-flex items-center gap-1 text-amber-600 font-medium text-xs">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Expired {formatExpiry(user.expiresAt)}
                        </span>
                      ) : (
                        <span className="text-gray-500 text-xs">{formatExpiry(user.expiresAt)}</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-gray-500 text-xs">{formatDateTime(user.lastLogin)}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isOnline(user.lastActivity) ? 'bg-green-500' : 'bg-gray-300'}`} />
                        <span className="text-xs text-gray-500">{formatRelativeTime(user.lastActivity)}</span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <button
                        onClick={() => handleToggle(user)}
                        disabled={!!lockedReason(user)}
                        className="flex items-center gap-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed"
                        title={lockedReason(user) || (user.isActive ? 'Click to deactivate' : 'Click to activate')}
                      >
                        {user.isActive ? (
                          <>
                            <ToggleRight className="w-5 h-5 text-green-500" />
                            <span className="text-green-600">Active</span>
                          </>
                        ) : (
                          <>
                            <ToggleLeft className="w-5 h-5 text-gray-400" />
                            <span className="text-gray-400">Inactive</span>
                          </>
                        )}
                      </button>
                    </td>
                    <td className="px-5 py-3.5">
                      {lockedReason(user) ? (
                        <div className="flex items-center justify-end" title={lockedReason(user)}>
                          <Lock className="w-4 h-4 text-gray-300" aria-label={lockedReason(user)} />
                        </div>
                      ) : (
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => openEdit(user)}
                          className="p-1.5 rounded-md text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                          title="Edit user"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(user.id)}
                          disabled={deletingId === user.id}
                          className="p-1.5 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-40"
                          title="Delete user"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      <UserFormModal
        isOpen={modalOpen}
        onClose={closeModal}
        editUser={editUser}
        onSave={handleSave}
        isSA={isSA}
      />
    </div>
  );
}
