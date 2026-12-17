const service = require('./reports.service');
const { success } = require('../../utils/response');

async function ping(_req, res, next) {
  try {
    res.json({ module: 'reports', ok: true });
  } catch (err) {
    next(err);
  }
}

async function summary(_req, res, next) {
  try {
    const data = await service.summary();
    return success(res, data);
  } catch (err) {
    next(err);
  }
}

// Missing Salary report — Employee Database → Reports (owner, 2026-12-17).
async function salaryStatus(req, res, next) {
  try {
    return success(res, await service.salaryStatus(req.query.month, req.query.year));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ ok: false, message: err.message });
    next(err);
  }
}

module.exports = { ping, summary, salaryStatus };
