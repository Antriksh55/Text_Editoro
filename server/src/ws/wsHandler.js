/**
 * WebSocket handler — /ws/doc/:docId
 *
 * Permission model (Option B — link-based sharing, Google-Docs style):
 * - Anonymous (no token) connections are REJECTED — auth is required.
 * - Any authenticated user who reaches the URL gets editor access auto-granted.
 * - This is intentional and documented — share the URL to invite collaborators.
 *
 * Rate limiting: simple token-bucket per WS client — max 50 messages/sec.
 * Exceeding it results in a 1-second pause before the next message is processed.
 */
const { WebSocketServer, WebSocket } = require('ws');
const { v4: uuidv4 } = require('uuid');
const { docManager } = require('../yjs/DocManager');
const { getDocument, createDocument, getUserDocumentRole, grantPermission } = require('../db/documents');
const { verifyToken, extractToken } = require('../auth/jwt');

const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS  = 10_000;

// Token bucket — max 50 messages per second per client
const RATE_LIMIT_MAX    = 50;
const RATE_LIMIT_WINDOW = 1_000; // ms

function makeRateLimiter() {
  let tokens = RATE_LIMIT_MAX;
  let lastRefill = Date.now();
  return function allow() {
    const now = Date.now();
    const elapsed = now - lastRefill;
    if (elapsed >= RATE_LIMIT_WINDOW) {
      tokens = RATE_LIMIT_MAX;
      lastRefill = now;
    }
    if (tokens > 0) { tokens--; return true; }
    return false;
  };
}

function attachWebSocketServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    if (!(req.url ?? '').startsWith('/ws/doc/')) return; // let /ws/notify pass through
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (ws, req) => {
    // Parse docId
    const match = (req.url ?? '').match(/^\/ws\/doc\/([^/?]+)/);
    if (!match) { ws.close(4000, 'Missing docId'); return; }
    const docId = decodeURIComponent(match[1]);
    const clientId = uuidv4();

    // ── Option B: REQUIRE authentication — reject anonymous connections ──
    const token = extractToken(req);
    if (!token) {
      ws.close(4001, 'Authentication required');
      console.warn(`[ws] Rejected anonymous connection to doc ${docId}`);
      return;
    }

    let userId, userColor = '#4A90D9', userDisplayName = 'Anonymous';
    try {
      const payload = verifyToken(token);
      userId = payload.sub;
      userColor = payload.color ?? userColor;
      userDisplayName = payload.displayName ?? userDisplayName;
    } catch {
      ws.close(4001, 'Invalid or expired token');
      return;
    }

    // ── Link-based access: auto-grant editor if no existing role ─────────
    const existingRole = await getUserDocumentRole(docId, userId).catch(() => null);
    let effectiveRole = existingRole;
    if (!existingRole) {
      const doc = await getDocument(docId).catch(() => null);
      if (doc) {
        await grantPermission(docId, userId, 'editor').catch(() => {});
        effectiveRole = 'editor';
        console.log(`[ws] Auto-granted editor to user ${userId} on doc ${docId}`);
      }
    }

    // Viewers get read-only connection — they receive updates but their edits are rejected
    const isReadOnly = effectiveRole === 'viewer';

    // ── Ensure document exists ────────────────────────────────────────────
    try {
      const existing = await getDocument(docId);
      if (!existing) {
        await createDocument(docId, 'Untitled', userId);
        console.log(`[ws] Auto-created document ${docId}`);
      }
    } catch (err) {
      console.error(`[ws] DB error for ${docId}:`, err.message);
      ws.close(1011, 'Server error');
      return;
    }

    // ── Heartbeat ─────────────────────────────────────────────────────────
    let isAlive = true;
    let pongTimeoutHandle = null;
    const pingInterval = setInterval(() => {
      if (!isAlive) { clearInterval(pingInterval); ws.terminate(); return; }
      isAlive = false;
      ws.ping();
      pongTimeoutHandle = setTimeout(() => { if (!isAlive) ws.terminate(); }, PONG_TIMEOUT_MS);
    }, PING_INTERVAL_MS);
    ws.on('pong', () => {
      isAlive = true;
      if (pongTimeoutHandle) { clearTimeout(pongTimeoutHandle); pongTimeoutHandle = null; }
    });

    // ── Rate limiter ──────────────────────────────────────────────────────
    const allow = makeRateLimiter();

    // ── Register with DocManager ──────────────────────────────────────────
    const client = {
      id: clientId, userId, userColor, userDisplayName,
      send(data) { if (ws.readyState === WebSocket.OPEN) ws.send(data); },
    };
    await docManager.addClient(docId, client);

    // ── Message handling ──────────────────────────────────────────────────
    ws.on('message', (rawData, isBinary) => {
      if (!isBinary) return;
      if (!allow()) { console.warn(`[ws] Rate limit hit for client ${clientId}`); return; }
      // Viewers cannot send sync/update messages — only awareness
      try {
        let data;
        if (Buffer.isBuffer(rawData)) data = new Uint8Array(rawData);
        else if (rawData instanceof ArrayBuffer) data = new Uint8Array(rawData);
        else data = new Uint8Array(Buffer.concat(rawData));
        if (data.length === 0) return;

        // If viewer, only allow awareness messages (type 1), drop sync/update (type 0)
        if (isReadOnly && data[0] === 0) {
          console.warn(`[ws] Viewer ${clientId} attempted to send edit — blocked`);
          return;
        }
        docManager.handleMessage(docId, clientId, data);
      } catch (err) {
        console.error(`[ws] Message error from ${clientId}:`, err.message);
      }
    });

    ws.on('close', (code, reason) => {
      clearInterval(pingInterval);
      if (pongTimeoutHandle) clearTimeout(pongTimeoutHandle);
      console.log(`[ws] Client ${clientId} disconnected (code=${code})`);
      docManager.removeClient(docId, clientId).catch(console.error);
    });

    ws.on('error', (err) => console.error(`[ws] Socket error ${clientId}:`, err.message));

    console.log(`[ws] Client ${clientId} (user=${userId}) connected to doc ${docId}`);
  });

  return wss;
}

module.exports = { attachWebSocketServer };
