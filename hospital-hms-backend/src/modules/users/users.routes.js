const express = require('express');
const controller = require('./users.controller');

const router = express.Router();

// Everything that changes a user needs User Management (the Super Admin, or
// a Manager given it — owner, 2026-12-16); the Manager rules themselves are
// in users.service. The list stays open for names (Handover, report
// filters); the activity ping is each user's own.
const guard = controller.requireUserAdmin;
router.get('/', controller.list);
router.get('/history', controller.history);
router.post('/', guard, controller.create);
router.put('/:id', guard, controller.update);
router.delete('/:id', guard, controller.remove);
router.patch('/:id/toggle', guard, controller.toggleActive);
router.patch('/:id/password', guard, controller.changePassword);
router.patch('/:id/activity', controller.pingActivity);

module.exports = router;
