const { permissionsOf } = require('./accountsBook.middleware');
const { fail } = require('../utils/response');

// Admin powers (owner, 2026-12-16): what used to be the Super Admin's alone
// is now a tick under permissions.admin ({ '<key>': true }), given only by
// the Super Admin (User Management → "Admin — Super Admin ke options"). The
// keys are listed in the website's src/utils/permissions.js ADMIN_POWERS.
// A Manager is an ordinary user holding 'user-management'.
async function hasAdminPower(req, key) {
  if (!req.user?.id) return false;
  if (req.user.isSuperAdmin) return true;
  const a = (await permissionsOf(req.user.id))?.admin;
  return !!a && typeof a === 'object' && !Array.isArray(a) && a[key] === true;
}

// Route guard: the Super Admin or a user holding the power.
const requireAdminPower = (key, label) => async (req, res, next) => {
  try {
    if (await hasAdminPower(req, key)) return next();
    return fail(res, 403, `You may not do this — get the "${label}" permission from the Super Admin`);
  } catch (err) { next(err); }
};

module.exports = { hasAdminPower, requireAdminPower };
