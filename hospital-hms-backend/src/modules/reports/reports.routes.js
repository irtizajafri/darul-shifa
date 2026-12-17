const express = require('express');
const controller = require('./reports.controller');

const router = express.Router();

router.get('/ping', controller.ping);
router.get('/summary', controller.summary);
router.get('/salary-status', controller.salaryStatus);

module.exports = router;
