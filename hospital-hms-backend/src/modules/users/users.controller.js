const service = require('./users.service');
const { success, fail } = require('../../utils/response');

async function list(_req, res, next) {
  try {
    const data = await service.list();
    return success(res, data);
  } catch (err) {
    next(err);
  }
}

async function create(req, res, next) {
  try {
    const user = await service.create(req.body);
    return success(res, user, 'User created successfully');
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const { id } = req.params;
    const user = await service.update(id, req.body);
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
    await service.remove(id);
    return success(res, null, 'User deleted successfully');
  } catch (err) {
    if (err?.status) return fail(res, err.status, err.message);
    next(err);
  }
}

async function toggleActive(req, res, next) {
  try {
    const { id } = req.params;
    const data = await service.toggleActive(id);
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
    await service.changePassword(id, password);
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

module.exports = { list, create, update, remove, toggleActive, changePassword, pingActivity };
