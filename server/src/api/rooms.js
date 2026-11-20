/**
 * Room API — join codes and knock-to-join flow
 *
 * POST   /api/rooms/create           — generate a join code for a doc you own
 * GET    /api/rooms/lookup/:code     — resolve a join code to doc info
 * POST   /api/rooms/knock            — request to join a room (sends owner notification)
 * POST   /api/rooms/knock/:requestId/accept  — owner accepts
 * POST   /api/rooms/knock/:requestId/reject  — owner rejects
 * GET    /api/rooms/:docId/requests  — list pending knock requests for a doc
 */
const { Router } = require('express');
const { requireAuth } = require('../auth/middleware');
const { pool } = require('../db/pool');
const { createNotification } = require('../db/notifications');
const { pushToUser } = require('../ws/notifyRegistry');
const { v4: uuidv4 } = require('uuid');

const router = Router();

// ── Generate / return a join code for a document ───────────────────────────
router.post('/create', requireAuth, async (req, res) => {
  const { docId } = req.body;
  if (!docId) return res.status(400).json({ error: 'docId is required' });

  // Must be owner
  const ownerCheck = await pool.query(
    'SELECT id, title FROM documents WHERE id = $1 AND owner_id = $2',
    [docId, req.user.sub],
  );
  if (!ownerCheck.rows[0]) return res.status(403).json({ error: 'Only the owner can create a room code' });

  // Reuse existing code if present
  const existing = await pool.query('SELECT join_code FROM documents WHERE id = $1', [docId]);
  if (existing.rows[0]?.join_code) {
    return res.json({ code: existing.rows[0].join_code });
  }

  // Generate a readable 8-char uppercase code
  const code = uuidv4().replace(/-/g, '').slice(0, 8).toUpperCase();
  await pool.query('UPDATE documents SET join_code = $1 WHERE id = $2', [code, docId]);
  res.json({ code });
});

// ── Revoke join code ───────────────────────────────────────────────────────
router.delete('/create', requireAuth, async (req, res) => {
  const { docId } = req.body;
  if (!docId) return res.status(400).json({ error: 'docId is required' });
  const ownerCheck = await pool.query(
    'SELECT id FROM documents WHERE id = $1 AND owner_id = $2',
    [docId, req.user.sub],
  );
  if (!ownerCheck.rows[0]) return res.status(403).json({ error: 'Only the owner can revoke the code' });
  await pool.query('UPDATE documents SET join_code = NULL WHERE id = $1', [docId]);
  res.json({ ok: true });
});

// ── Look up a document by join code ───────────────────────────────────────
router.get('/lookup/:code', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT d.id, d.title, d.owner_id,
            u.display_name AS "ownerName", u.color AS "ownerColor"
     FROM documents d
     JOIN users u ON u.id = d.owner_id
     WHERE d.join_code = $1`,
    [req.params.code.toUpperCase()],
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'Invalid room code' });
  res.json({ document: result.rows[0] });
});

// ── Look up the room code for a document (owner only) ─────────────────────
router.get('/lookup-by-doc/:docId', requireAuth, async (req, res) => {
  const result = await pool.query(
    'SELECT join_code FROM documents WHERE id = $1 AND owner_id = $2',
    [req.params.docId, req.user.sub],
  );
  if (!result.rows[0]) return res.status(403).json({ error: 'Not the owner' });
  const code = result.rows[0].join_code;
  if (!code) return res.status(404).json({ error: 'No room code' });
  res.json({ code });
});

// ── Knock: request to join a room ─────────────────────────────────────────
router.post('/knock', requireAuth, async (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ error: 'code is required' });

  // Resolve code → document
  const docResult = await pool.query(
    `SELECT d.id AS doc_id, d.title, d.owner_id,
            u.display_name AS "ownerName"
     FROM documents d
     JOIN users u ON u.id = d.owner_id
     WHERE d.join_code = $1`,
    [code.toUpperCase()],
  );
  if (!docResult.rows[0]) return res.status(404).json({ error: 'Invalid room code' });
  const { doc_id, title, owner_id } = docResult.rows[0];

  // Don't let the owner knock on their own door
  if (owner_id === req.user.sub) {
    return res.status(400).json({ error: 'You are the owner of this room' });
  }

  // Check if already has access
  const hasAccess = await pool.query(
    `SELECT role FROM document_permissions WHERE document_id = $1 AND user_id = $2`,
    [doc_id, req.user.sub],
  );
  const isOwner = await pool.query(
    'SELECT id FROM documents WHERE id = $1 AND owner_id = $2',
    [doc_id, req.user.sub],
  );
  if (hasAccess.rows[0] || isOwner.rows[0]) {
    // Already has access — just navigate them in
    return res.json({ docId: doc_id, alreadyMember: true });
  }

  // Upsert a join request
  const reqResult = await pool.query(
    `INSERT INTO room_join_requests (id, document_id, requester_id, status)
     VALUES ($1, $2, $3, 'pending')
     ON CONFLICT (document_id, requester_id) DO UPDATE SET status = 'pending', created_at = NOW()
     RETURNING id`,
    [uuidv4(), doc_id, req.user.sub],
  );
  const requestId = reqResult.rows[0].id;

  // Create a persistent notification for the owner
  const notif = await createNotification(owner_id, 'JOIN_REQUEST', {
    requestId,
    docId: doc_id,
    docTitle: title,
    requesterId: req.user.sub,
    requesterName: req.user.displayName,
    requesterColor: req.user.color,
  });

  // Push it to the owner in real time if they are online
  pushToUser(owner_id, {
    type: 'NEW_NOTIFICATION',
    notification: notif,
  });

  res.json({ requestId, status: 'pending' });
});

// ── Accept a knock ─────────────────────────────────────────────────────────
router.post('/knock/:requestId/accept', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT rjr.*, d.owner_id, d.title,
            u.display_name AS "requesterName", u.color AS "requesterColor"
     FROM room_join_requests rjr
     JOIN documents d ON d.id = rjr.document_id
     JOIN users u ON u.id = rjr.requester_id
     WHERE rjr.id = $1`,
    [req.params.requestId],
  );
  const request = result.rows[0];
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.owner_id !== req.user.sub) return res.status(403).json({ error: 'Not the owner' });

  // Grant editor access
  await pool.query(
    `INSERT INTO document_permissions (document_id, user_id, role)
     VALUES ($1, $2, 'editor')
     ON CONFLICT (document_id, user_id) DO UPDATE SET role = 'editor'`,
    [request.document_id, request.requester_id],
  );

  // Update request status
  await pool.query(
    'UPDATE room_join_requests SET status = $1 WHERE id = $2',
    ['accepted', req.params.requestId],
  );

  // Notify the requester
  const notif = await createNotification(request.requester_id, 'JOIN_ACCEPTED', {
    docId: request.document_id,
    docTitle: request.title,
    ownerName: req.user.displayName,
  });
  pushToUser(request.requester_id, { type: 'NEW_NOTIFICATION', notification: notif });

  // Also push a REFRESH event so the requester's bell updates
  pushToUser(request.requester_id, { type: 'JOIN_ACCEPTED', docId: request.document_id });

  res.json({ ok: true });
});

// ── Reject a knock ─────────────────────────────────────────────────────────
router.post('/knock/:requestId/reject', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT rjr.*, d.owner_id, d.title,
            u.display_name AS "requesterName"
     FROM room_join_requests rjr
     JOIN documents d ON d.id = rjr.document_id
     JOIN users u ON u.id = rjr.requester_id
     WHERE rjr.id = $1`,
    [req.params.requestId],
  );
  const request = result.rows[0];
  if (!request) return res.status(404).json({ error: 'Request not found' });
  if (request.owner_id !== req.user.sub) return res.status(403).json({ error: 'Not the owner' });

  await pool.query(
    'UPDATE room_join_requests SET status = $1 WHERE id = $2',
    ['rejected', req.params.requestId],
  );

  // Notify requester of rejection
  const notif = await createNotification(request.requester_id, 'JOIN_REJECTED', {
    docId: request.document_id,
    docTitle: request.title,
    ownerName: req.user.displayName,
  });
  pushToUser(request.requester_id, { type: 'NEW_NOTIFICATION', notification: notif });

  res.json({ ok: true });
});

// ── List pending knock requests for a document (owner only) ──────────────
router.get('/:docId/requests', requireAuth, async (req, res) => {
  const ownerCheck = await pool.query(
    'SELECT id FROM documents WHERE id = $1 AND owner_id = $2',
    [req.params.docId, req.user.sub],
  );
  if (!ownerCheck.rows[0]) return res.status(403).json({ error: 'Not the owner' });

  const result = await pool.query(
    `SELECT rjr.id, rjr.status, rjr.created_at,
            u.id AS "requesterId", u.display_name AS "requesterName",
            u.email AS "requesterEmail", u.color AS "requesterColor"
     FROM room_join_requests rjr
     JOIN users u ON u.id = rjr.requester_id
     WHERE rjr.document_id = $1 AND rjr.status = 'pending'
     ORDER BY rjr.created_at ASC`,
    [req.params.docId],
  );
  res.json({ requests: result.rows });
});

// ── Send a document invite notification (owner → another user) ────────────
router.post('/invite', requireAuth, async (req, res) => {
  const { docId, inviteeId, role = 'editor' } = req.body;
  if (!docId || !inviteeId) return res.status(400).json({ error: 'docId and inviteeId required' });

  const ownerCheck = await pool.query(
    'SELECT id, title FROM documents WHERE id = $1 AND owner_id = $2',
    [docId, req.user.sub],
  );
  if (!ownerCheck.rows[0]) return res.status(403).json({ error: 'Not the owner' });

  const docTitle = ownerCheck.rows[0].title;

  // Create persistent notification
  const notif = await createNotification(inviteeId, 'DOC_INVITE', {
    docId,
    docTitle,
    inviterId: req.user.sub,
    inviterName: req.user.displayName,
    inviterColor: req.user.color,
    role,
  });

  // Real-time push if online
  pushToUser(inviteeId, { type: 'NEW_NOTIFICATION', notification: notif });

  res.json({ ok: true });
});

module.exports = router;
