/**
 * WebSocket handler — /ws/doc/:docId
 * Attached to the same HTTP server as Express (works on Render out of the box).
 */
const { WebSocketServer, WebSocket } = require('ws');
const { v4: uuidv4 } = require('uuid');
const { docManager } = require('../yjs/DocManager');
const { getDocument, createDocument, getUserDocumentRole, grantPermission } = require('../db/documents');
const { verifyToken, extractToken } = require('../auth/jwt');

const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS  = 10_000;
const RATE_LIMIT_MAX    = 50;
const RATE_LIMIT_WINDOW = 1_000;

function makeRateLimiter() {
  let tokens = RATE_LIMIT_MAX;
  let lastRefill = Date.now();
  return function allow() {
    const now = Date.now();
    if (now - lastRefill >= RATE_LIMIT_WINDOW) { tokens = RATE_LIMIT_MAX; lastRefill = now; }
    if (tokens > 0) { tokens--; return true; }
    return false;
  };
}

function attachWebSocketServer(httpServer) {
  // No path restriction here — all /ws/* traffic is routed by regex below.
  // On Render, the same port serves both HTTP and WS.
  const wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', async (ws, req) => {
    const match = (req.url ?? '').match(/^\/ws\/doc\/([^/?]+)/);
    if (!match) { ws.close(4000, 'Missing docId'); return; }
    const docId    = decodeURIComponent(match[1]);
    const clientId = uuidv4();

    // Require auth
    const token = extractToken(req);
    if (!token) { ws.close(4001, 'Authentication required'); return; }

    let userId, userColor = '#4A90D9', userDisplayName = 'Anonymous';
    try {
      const payload = verifyToken(token);
      userId          = payload.sub;
      userColor       = payload.color       ?? userColor;
      userDisplayName = payload.displayName ?? userDisplayName;
    } catch {
      ws.close(4001, 'Invalid or expired token');
      return;
    }

    // Auto-grant editor if no existing role
    const existingRole = await getUserDocumentRole(docId, userId).catch(() => null);
    let effectiveRole  = existingRole;
    if (!existingRole) {
      const doc = await getDocument(docId).catch(() => null);
      if (doc) {
        await grantPermission(docId, userId, 'editor').catch(() => {});
        effectiveRole = 'editor';
      }
    }
    const isReadOnly = effectiveRole === 'viewer';

    // Ensure doc exists
    try {
      const existing = await getDocument(docId);
      if (!existing) { await createDocument(docId, 'Untitled', userId); }
    } catch (err) {
      console.error(`[ws] DB error for ${docId}:`, err.message);
      ws.close(1011, 'Server error');
      return;
    }

    // Heartbeat
    let isAlive = true;
    let pongHandle = null;
    const pingInterval = setInterval(() => {
      if (!isAlive) { clearInterval(pingInterval); ws.terminate(); return; }
      isAlive = false;
      ws.ping();
      pongHandle = setTimeout(() => { if (!isAlive) ws.terminate(); }, PONG_TIMEOUT_MS);
    }, PING_INTERVAL_MS);
    ws.on('pong', () => { isAlive = true; if (pongHandle) { clearTimeout(pongHandle); pongHandle = null; } });

    const allow = makeRateLimiter();

    const client = {
      id: clientId, userId, userColor, userDisplayName,
      send(data) { if (ws.readyState === WebSocket.OPEN) ws.send(data); },
    };
    await docManager.addClient(docId, client);

    ws.on('message', (rawData, isBinary) => {
      if (!isBinary) return;
      if (!allow()) return;
      try {
        let data;
        if (Buffer.isBuffer(rawData))          data = new Uint8Array(rawData);
        else if (rawData instanceof ArrayBuffer) data = new Uint8Array(rawData);
        else                                     data = new Uint8Array(Buffer.concat(rawData));
        if (data.length === 0) return;
        if (isReadOnly && data[0] === 0) return; // block edits for viewers
        docManager.handleMessage(docId, clientId, data);
      } catch (err) {
        console.error(`[ws] Message error from ${clientId}:`, err.message);
      }
    });

    ws.on('close', (code) => {
      clearInterval(pingInterval);
      if (pongHandle) clearTimeout(pongHandle);
      console.log(`[ws] Client ${clientId} disconnected (code=${code})`);
      docManager.removeClient(docId, clientId).catch(console.error);
    });

    ws.on('error', (err) => console.error(`[ws] Socket error ${clientId}:`, err.message));
    console.log(`[ws] Client ${clientId} (user=${userId}) connected to doc ${docId}`);
  });

  return wss;
}

module.exports = { attachWebSocketServer };
