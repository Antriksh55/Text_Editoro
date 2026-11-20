/**
 * Notifications API
 * GET    /api/notifications          — list (last 30)
 * PATCH  /api/notifications/read     — mark all read
 * PATCH  /api/notifications/:id/read — mark one read
 * DELETE /api/notifications/:id      — delete one
 */
const { Router } = require('express');
const { requireAuth } = require('../auth/middleware');
const {
  getNotifications, markRead, countUnread, deleteNotification,
} = require('../db/notifications');

const router = Router();

router.get('/', requireAuth, async (req, res) => {
  const notifications = await getNotifications(req.user.sub);
  const unread = await countUnread(req.user.sub);
  res.json({ notifications, unread });
});

router.patch('/read', requireAuth, async (req, res) => {
  await markRead(req.user.sub);
  res.json({ ok: true });
});

router.patch('/:id/read', requireAuth, async (req, res) => {
  await markRead(req.user.sub, req.params.id);
  res.json({ ok: true });
});

router.delete('/:id', requireAuth, async (req, res) => {
  await deleteNotification(req.params.id, req.user.sub);
  res.json({ ok: true });
});

module.exports = router;
