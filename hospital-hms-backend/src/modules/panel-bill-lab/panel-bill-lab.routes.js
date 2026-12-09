const express = require('express');
const c = require('./panel-bill-lab.controller');

// Panels → Billing → Laboratory popup → Result / Print (owner, 2026-12-08).
// Its own report — separate from /api/lab (Laboratories) and /api/panel-lab
// (Lab Billing). :sourceType = admission | opd, :day = YYYY-MM-DD.
const router = express.Router();

router.get('/:sourceType/:parentId/:day', c.getReport);
router.put('/:sourceType/:parentId/:day', c.saveReport);
router.post('/:sourceType/:parentId/:day/printed', c.markPrinted);

module.exports = router;
