const service = require('./users.service');
const { success, fail } = require('../../utils/response');
const { hasAdminPower } = require('../../middleware/adminPower');

// The logged-in user for the Manager rules (users.service assertCanManage);
// null only when API_AUTH=off and no token was sent.
const actorOf = (req) => (req.user?.id ? { id: String(req.user.id), name: req.user.name || req.user.email || null, isSuperAdmin: Boolean(req.user.isSuperAdmin) } : null);
// May open User Management (owner, 2026-12-16): the Super Admin, or a user
// the Super Admin gave Admin → "User Management".
const canManageUsers = async (req) => !req.user?.id || hasAdminPower(req, 'user-management');

// Route guard for every change in User Management.
async function requireUserAdmin(req, res, next) {
  try {
    if (await canManageUsers(req)) return next();
    return fail(res, 403, 'You do not have User Management access — ask the Super Admin');
  } catch (err) { next(err); }
}

async function list(req, res, next) {
  try {
    // Other screens list users for their names only (Handover "Cash To",
    // report filters) — permissions go only to those who manage users.
    const data = await service.list({ withPermissions: await canManageUsers(req) });
    return success(res, data);
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const user = await service.create(req.body, actorOf(req));
    return success(res, user, 'User created successfully');
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const { id } = req.params;
    const user = await service.update(id, req.body, actorOf(req));
    // New permissions take effect on the next request (Accounts book check).
    require('../../middleware/accountsBook.middleware').forgetPermissions(id);
    return success(res, user, 'User updated successfully');
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    const { id } = req.params;
    await service.remove(id, actorOf(req));
    return success(res, null, 'User deleted successfully');
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function toggleActive(req, res, next) {
  try {
    const { id } = req.params;
    const data = await service.toggleActive(id, actorOf(req));
    return success(res, data, `User ${data.isActive ? 'activated' : 'deactivated'} successfully`);
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const { id } = req.params;
    const { password } = req.body;
    await service.changePassword(id, password, actorOf(req));
    return success(res, null, 'Password changed successfully');
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function pingActivity(req, res, next) {
  try {
    const { id } = req.params;
    await service.pingActivity(id);
    // The caller's own permissions as they are now (owner, 2026-12-03): the
    // browser keeps the ones it got at login, so a tick given or removed in
    // User Management never reached an open session until logout/login.
    // Sent only to the user themself.
    const own = req.user?.id != null && String(req.user.id) === String(id);
    const permissions = own ? await service.permissionsOf(id) : null;
    return success(res, permissions ? { permissions } : null, 'Activity updated');
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

// Permission History (migration 104) — the Super Admin only.
async function history(req, res, next) {
  try {
    if (req.user?.id && !req.user.isSuperAdmin) return fail(res, 403, 'Only the Super Admin can see Permission History');
    return success(res, await service.history({ limit: req.query.limit, userId: req.query.userId }));
  } catch (err) { next(err); }
}

module.exports = { list, create, update, remove, toggleActive, changePassword, pingActivity, history, requireUserAdmin };
