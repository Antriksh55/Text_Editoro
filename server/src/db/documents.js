const { pool } = require('./pool');

/** Load a document by id. Returns null if not found. */
async function getDocument(docId) {
  const result = await pool.query('SELECT * FROM documents WHERE id = $1', [docId]);
  return result.rows[0] ?? null;
}

/** Create a new document */
async function createDocument(id, title, ownerId) {
  const result = await pool.query(
    `INSERT INTO documents (id, title, owner_id)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [id, title, ownerId ?? null],
  );
  return result.rows[0];
}

/** Persist a Yjs state snapshot (debounced) */
async function saveSnapshot(docId, snapshot) {
  await pool.query(
    `UPDATE documents
     SET content_snapshot = $1, updated_at = NOW()
     WHERE id = $2`,
    [Buffer.from(snapshot), docId],
  );
}

/** Save a versioned snapshot for history */
async function saveVersionedSnapshot(docId, snapshot) {
  await pool.query(
    `INSERT INTO document_snapshots (document_id, snapshot)
     VALUES ($1, $2)`,
    [docId, Buffer.from(snapshot)],
  );
}

/** Get snapshot history (list of ids + timestamps) */
async function getSnapshotHistory(docId, limit = 20) {
  const result = await pool.query(
    `SELECT id, created_at FROM document_snapshots
     WHERE document_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [docId, limit],
  );
  return result.rows;
}

/** Get a specific versioned snapshot's binary content */
async function getVersionedSnapshot(snapshotId) {
  const result = await pool.query(
    'SELECT snapshot FROM document_snapshots WHERE id = $1',
    [snapshotId],
  );
  return result.rows[0]?.snapshot ?? null;
}

/** Update document title */
async function updateDocumentTitle(docId, title) {
  await pool.query(
    'UPDATE documents SET title = $1, updated_at = NOW() WHERE id = $2',
    [title, docId],
  );
}

/** List all docs for a user (owner or has permission) */
async function listDocumentsForUser(userId) {
  const result = await pool.query(
    `SELECT DISTINCT d.id, d.title, d.owner_id, d.created_at, d.updated_at,
       COALESCE(dp.role, 'owner') AS role
     FROM documents d
     LEFT JOIN document_permissions dp ON dp.document_id = d.id AND dp.user_id = $1
     WHERE d.owner_id = $1 OR dp.user_id = $1
     ORDER BY d.updated_at DESC`,
    [userId],
  );
  return result.rows;
}

/** Check if user has a given role (or higher) on a document */
async function getUserDocumentRole(docId, userId) {
  // Owner always has full access
  const ownerCheck = await pool.query(
    'SELECT id FROM documents WHERE id = $1 AND owner_id = $2',
    [docId, userId],
  );
  if (ownerCheck.rowCount > 0) return 'owner';

  const permCheck = await pool.query(
    'SELECT role FROM document_permissions WHERE document_id = $1 AND user_id = $2',
    [docId, userId],
  );
  return permCheck.rows[0]?.role ?? null;
}

/** Grant permission to a user on a document */
async function grantPermission(docId, userId, role) {
  await pool.query(
    `INSERT INTO document_permissions (document_id, user_id, role)
     VALUES ($1, $2, $3)
     ON CONFLICT (document_id, user_id) DO UPDATE SET role = $3`,
    [docId, userId, role],
  );
}

/** Revoke permission */
async function revokePermission(docId, userId) {
  await pool.query(
    'DELETE FROM document_permissions WHERE document_id = $1 AND user_id = $2',
    [docId, userId],
  );
}

module.exports = {
  getDocument,
  createDocument,
  saveSnapshot,
  saveVersionedSnapshot,
  getSnapshotHistory,
  getVersionedSnapshot,
  updateDocumentTitle,
  listDocumentsForUser,
  getUserDocumentRole,
  grantPermission,
  revokePermission,
};
