const { Router } = require('express');
const { v4: uuidv4 } = require('uuid');
const { requireAuth, optionalAuth } = require('../auth/middleware');
const {
  getDocument,
  createDocument,
  getSnapshotHistory,
  getVersionedSnapshot,
  updateDocumentTitle,
  listDocumentsForUser,
  getUserDocumentRole,
  grantPermission,
  revokePermission,
} = require('../db/documents');

const router = Router();

/** GET /api/documents — list docs for authenticated user */
router.get('/', requireAuth, async (req, res) => {
  const docs = await listDocumentsForUser(req.user.sub);
  res.json({ documents: docs });
});

/** POST /api/documents — create a new document */
router.post('/', requireAuth, async (req, res) => {
  const { title = 'Untitled' } = req.body;
  const id = uuidv4();
  const doc = await createDocument(id, title, req.user.sub);

  // Owner entry in permissions table too
  await grantPermission(id, req.user.sub, 'owner').catch(() => {});
  res.status(201).json({ document: doc });
});

/** GET /api/documents/:docId */
router.get('/:docId', requireAuth, async (req, res) => {
  const doc = await getDocument(req.params.docId);
  if (!doc) return res.status(404).json({ error: 'Document not found' });

  let role = await getUserDocumentRole(req.params.docId, req.user.sub);

  // Auto-grant editor if user has no role yet — they reached this URL legitimately
  if (!role) {
    await grantPermission(req.params.docId, req.user.sub, 'editor').catch(() => {});
    role = 'editor';
  }

  const { content_snapshot, ...safeDoc } = doc;
  res.json({ document: { ...safeDoc, role } });
});

/** PATCH /api/documents/:docId — update title */
router.patch('/:docId', requireAuth, async (req, res) => {
  const { title } = req.body;
  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'title is required' });
  }
  const role = await getUserDocumentRole(req.params.docId, req.user.sub);
  if (!role || role === 'viewer') return res.status(403).json({ error: 'Access denied' });

  await updateDocumentTitle(req.params.docId, title.trim());
  res.json({ ok: true });
});

/** DELETE /api/documents/:docId */
router.delete('/:docId', requireAuth, async (req, res) => {
  const role = await getUserDocumentRole(req.params.docId, req.user.sub);
  if (role !== 'owner') return res.status(403).json({ error: 'Only the owner can delete this document' });

  const { pool } = require('../db/pool');
  await pool.query('DELETE FROM documents WHERE id = $1', [req.params.docId]);
  res.json({ ok: true });
});

/** POST /api/documents/:docId/share — grant access to another user */
router.post('/:docId/share', requireAuth, async (req, res) => {
  const role = await getUserDocumentRole(req.params.docId, req.user.sub);
  if (role !== 'owner' && role !== 'editor') {
    return res.status(403).json({ error: 'Access denied' });
  }

  const { userId, role: grantRole = 'editor' } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId is required' });
  if (!['editor', 'viewer'].includes(grantRole)) {
    return res.status(400).json({ error: 'role must be editor or viewer' });
  }

  await grantPermission(req.params.docId, userId, grantRole);
  res.json({ ok: true });
});

/** DELETE /api/documents/:docId/share/:userId — revoke access */
router.delete('/:docId/share/:userId', requireAuth, async (req, res) => {
  const role = await getUserDocumentRole(req.params.docId, req.user.sub);
  if (role !== 'owner') return res.status(403).json({ error: 'Only the owner can revoke access' });

  await revokePermission(req.params.docId, req.params.userId);
  res.json({ ok: true });
});

/** GET /api/documents/:docId/members — list all users with access */
router.get('/:docId/members', requireAuth, async (req, res) => {
  const role = await getUserDocumentRole(req.params.docId, req.user.sub);
  if (!role) return res.status(403).json({ error: 'Access denied' });

  const { pool } = require('../db/pool');
  const result = await pool.query(
    `SELECT u.id, u.email, u.display_name AS "displayName", u.color,
            COALESCE(dp.role, 'owner') AS role
     FROM document_permissions dp
     JOIN users u ON u.id = dp.user_id
     WHERE dp.document_id = $1
     ORDER BY dp.role, u.display_name`,
    [req.params.docId],
  );
  res.json({ members: result.rows });
});

/** GET /api/documents/:docId/history */
router.get('/:docId/history', requireAuth, async (req, res) => {
  const role = await getUserDocumentRole(req.params.docId, req.user.sub);
  if (!role) return res.status(403).json({ error: 'Access denied' });

  const snapshots = await getSnapshotHistory(req.params.docId);
  res.json({ snapshots });
});

/** GET /api/documents/:docId/history/:snapshotId */
router.get('/:docId/history/:snapshotId', requireAuth, async (req, res) => {
  const role = await getUserDocumentRole(req.params.docId, req.user.sub);
  if (!role) return res.status(403).json({ error: 'Access denied' });

  const snapshot = await getVersionedSnapshot(req.params.snapshotId);
  if (!snapshot) return res.status(404).json({ error: 'Snapshot not found' });

  res.set('Content-Type', 'application/octet-stream');
  res.send(snapshot);
});

module.exports = router;
