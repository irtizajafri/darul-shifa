const service = require('./panel-bill-lab.service');
const { success } = require('../../utils/response');

const wrap = (fn) => async (req, res, next) => {
  try { success(res, await fn(req)); } catch (err) { next(err); }
};
const at = (req) => [req.params.sourceType, req.params.parentId, req.params.day];

module.exports = {
  getReport:   wrap((req) => service.getReport(...at(req))),
  saveReport:  wrap((req) => service.saveReport(...at(req), req.body || {})),
  markPrinted: wrap((req) => service.markPrinted(...at(req))),
};
