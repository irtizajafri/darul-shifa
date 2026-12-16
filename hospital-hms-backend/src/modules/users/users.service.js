const prisma = require('../../config/db');
const bcrypt = require('bcryptjs');

// ── Who may change whom (owner, 2026-12-16) ─────────────────────────────────
// `actor` = { id, name, isSuperAdmin } of the logged-in user (null only when
// API_AUTH=off and no token was sent — left unrestricted, as before). The
// Super Admin may change anyone. A Manager (Admin → "User Management") may
// create, edit, switch off, delete or re-password any OTHER user and give
// them any module permission, but:
//   - never their own ID (their permissions come from the Super Admin);
//   - never another Manager (a user holding "User Management");
//   - never the Admin options (permissions.admin) — only the Super Admin
//     gives those; whatever a Manager sends there is replaced by what the
//     user already had.
// Admin / Manager role (owner, 2026-12-16): only the Super Admin gives the
// role "Admin" or "Manager", only those roles may hold Admin options (any
// other role's are removed on save), and a Manager can't touch a user who has
// that role.
const fail = (status, message) => ({ status, message });
const unrestricted = (actor) => !actor || actor.isSuperAdmin;
const adminOf = (perms) => (perms && typeof perms === 'object' && perms.admin && typeof perms.admin === 'object' && !Array.isArray(perms.admin) ? perms.admin : null);
const ADMIN_ROLES = ['admin', 'manager'];
const isAdminRole = (role) => ADMIN_ROLES.includes(String(role || '').trim().toLowerCase());
const isManager = (u) => isAdminRole(u?.role) || adminOf(u?.permissions)?.['user-management'] === true;
function assertCanManage(actor, target) {
  if (unrestricted(actor)) return;
  if (String(target.id) === String(actor.id)) throw fail(403, 'Apni ID ki ijazat / status khud nahi badal sakte — Super Admin se kahein');
  if (isManager(target)) throw fail(403, 'Admin / Manager ko sirf Super Admin badal sakta hai');
}
function assertCanGiveRole(actor, role) {
  if (!unrestricted(actor) && isAdminRole(role)) throw fail(403, 'Admin / Manager role sirf Super Admin de sakta hai');
}
// Admin options only on an Admin / Manager role.
function withoutAdminUnlessAdminRole(perms, role) {
  if (isAdminRole(role) || !perms || typeof perms !== 'object' || !('admin' in perms)) return perms;
  const out = { ...perms };
  delete out.admin;
  return out;
}
// The Admin options a save may set: the Super Admin's as sent; a Manager's
// stay as the user already had them.
function withAdminKept(actor, sent, existingPerms) {
  if (unrestricted(actor) || !sent || typeof sent !== 'object') return sent;
  const out = { ...sent };
  const keep = adminOf(existingPerms);
  if (keep) out.admin = keep; else delete out.admin;
  return out;
}

// ── Permission History (migration 104) ──────────────────────────────────────
const snap = (u) => (u ? { name: u.name, email: u.email, role: u.role, department: u.department ?? null, employeeCode: u.employeeCode ?? null, isActive: u.isActive, expiresAt: u.expiresAt ?? null, permissions: u.permissions ?? {} } : null);
async function log(action, target, actor, before, after) {
  try {
    await prisma.userPermissionLog.create({
      data: {
        action,
        targetUserId: target?.id != null ? String(target.id) : null,
        targetName: target?.name ?? null,
        targetEmail: target?.email ?? null,
        byUserId: actor?.id != null ? String(actor.id) : null,
        byName: actor?.name ?? (actor ? null : '(no login — API_AUTH off)'),
        before: before ?? undefined,
        after: after ?? undefined,
      },
    });
  } catch (err) {
    // The change itself is saved; a history write must never undo it.
    console.error('UserPermissionLog write failed:', err.message);
  }
}

async function history({ limit = 500, userId } = {}) {
  const take = Math.min(Math.max(Number(limit) || 500, 1), 2000);
  return prisma.userPermissionLog.findMany({
    where: userId ? { targetUserId: String(userId) } : {},
    orderBy: { id: 'desc' },
    take,
  });
}

// `withPermissions` false: the list other screens use for names (Handover's
// "Cash To", report filters) — permissions are left out for anyone who can't
// manage users.
async function list({ withPermissions = true } = {}) {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      department: true,
      employeeCode: true,
      permissions: true,
      isActive: true,
      expiresAt: true,
      lastLogin: true,
      lastActivity: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  return withPermissions ? users : users.map(({ permissions, ...u }) => u); // eslint-disable-line no-unused-vars
}

async function create(data, actor = null) {
  const { name, email, password, role, department, employeeCode, isActive, expiresAt } = data;
  assertCanGiveRole(actor, role);
  const permissions = withoutAdminUnlessAdminRole(withAdminKept(actor, data.permissions, null), role);

  if (!name || !email || !password || !role) {
    throw { status: 400, message: 'Name, email, password and role are required' };
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw { status: 409, message: 'A user with this email already exists' };
  }

  const hashed = await bcrypt.hash(password, 10);

  const user = await prisma.user.create({
    data: {
      name,
      email,
      password: hashed,
      role,
      department: department || null,
      employeeCode: employeeCode || null,
      permissions: permissions || {},
      isActive: isActive !== undefined ? isActive : true,
      expiresAt: expiresAt ? new Date(expiresAt) : null,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      department: true,
      employeeCode: true,
      permissions: true,
      isActive: true,
      expiresAt: true,
      createdAt: true,
    },
  });

  await log('create', user, actor, null, snap(user));
  return user;
}

async function update(id, data, actor = null) {
  const { name, email, role, department, employeeCode, isActive, expiresAt, password } = data;

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    throw { status: 404, message: 'User not found' };
  }
  assertCanManage(actor, existing);
  const finalRole = role !== undefined ? role : existing.role;
  assertCanGiveRole(actor, finalRole);
  let permissions = withAdminKept(actor, data.permissions, existing.permissions);
  // A role moved off Admin / Manager loses its Admin options, even when the
  // save didn't send permissions.
  if (!isAdminRole(finalRole) && adminOf(permissions ?? existing.permissions)) {
    permissions = withoutAdminUnlessAdminRole(permissions ?? existing.permissions, finalRole);
  }

  // A new password typed in Edit User (owner, 2026-12-04): it used to be sent
  // but never saved, so the old password kept working. Blank = unchanged.
  const newPassword = typeof password === 'string' ? password : '';
  if (newPassword && newPassword.length < 6) {
    throw { status: 400, message: 'Password must be at least 6 characters' };
  }
  const hashedPassword = newPassword ? await bcrypt.hash(newPassword, 10) : null;

  // Check email uniqueness if changing
  if (email && email !== existing.email) {
    const emailTaken = await prisma.user.findUnique({ where: { email } });
    if (emailTaken) throw { status: 409, message: 'Email already in use by another user' };
  }

  const updated = await prisma.user.update({
    where: { id },
    data: {
      ...(name !== undefined && { name }),
      ...(email !== undefined && { email }),
      ...(role !== undefined && { role }),
      ...(department !== undefined && { department: department || null }),
      ...(employeeCode !== undefined && { employeeCode: employeeCode || null }),
      ...(permissions !== undefined && { permissions }),
      ...(isActive !== undefined && { isActive }),
      ...(hashedPassword && { password: hashedPassword }),
      expiresAt: expiresAt === null ? null : expiresAt ? new Date(expiresAt) : undefined,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      department: true,
      employeeCode: true,
      permissions: true,
      isActive: true,
      expiresAt: true,
      updatedAt: true,
    },
  });

  const before = snap(existing);
  const after = snap(updated);
  const changed = JSON.stringify(before) !== JSON.stringify(after);
  if (changed || hashedPassword) await log('update', updated, actor, before, hashedPassword ? { ...after, passwordChanged: true } : after);
  return updated;
}

async function remove(id, actor = null) {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    throw { status: 404, message: 'User not found' };
  }
  assertCanManage(actor, existing);
  await prisma.user.delete({ where: { id } });
  await log('delete', existing, actor, snap(existing), null);
}

async function toggleActive(id, actor = null) {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    throw { status: 404, message: 'User not found' };
  }
  assertCanManage(actor, existing);
  const updated = await prisma.user.update({
    where: { id },
    data: { isActive: !existing.isActive },
    select: { id: true, isActive: true },
  });
  await log(updated.isActive ? 'activate' : 'deactivate', existing, actor, { isActive: existing.isActive }, { isActive: updated.isActive });
  return updated;
}

async function changePassword(id, newPassword, actor = null) {
  if (!newPassword || newPassword.length < 6) {
    throw { status: 400, message: 'Password must be at least 6 characters' };
  }
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    throw { status: 404, message: 'User not found' };
  }
  assertCanManage(actor, existing);
  const hashed = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id }, data: { password: hashed } });
  await log('password', existing, actor, null, { passwordChanged: true });
}

async function pingActivity(id) {
  await prisma.user.update({
    where: { id },
    data: { lastActivity: new Date() },
  });
}

// A user's permissions as they are now (the activity ping hands them back).
async function permissionsOf(id) {
  const u = await prisma.user.findUnique({ where: { id }, select: { permissions: true } });
  return u && u.permissions && typeof u.permissions === 'object' ? u.permissions : null;
}

module.exports = { list, create, update, remove, toggleActive, changePassword, pingActivity, permissionsOf, history };
