/**
 * WebSocket handler — /ws/doc/:docId
 * Phases covered: 1 (single client), 2 (multi-client), 3 (reconnect/heartbeat), 5 (auth)
 */
const { WebSocketServer, WebSocket } = require('ws');
const { v4: uuidv4 } = require('uuid');
const { docManager } = require('../yjs/DocManager');
const { getDocument, createDocument, getUserDocumentRole } = require('../db/documents');
const { verifyToken, extractToken } = require('../auth/jwt');

const PING_INTERVAL_MS = 15_000;
const PONG_TIMEOUT_MS  = 10_000;

/**
 * Attach the WebSocket server to an existing HTTP server.
 * @param {import('http').Server} httpServer
 * @returns {WebSocketServer}
 */
function attachWebSocketServer(httpServer) {
  // No path filter here — we match /ws/doc/:docId via regex below.
  // The Vite proxy forwards all /ws/* traffic to this server.
  const wss = new WebSocketServer({ server: httpServer });

  wss.on('connection', async (ws, req) => {
    // ── Parse docId from URL: /ws/doc/:docId ──────────────────────────────
    const match = (req.url ?? '').match(/^\/ws\/doc\/([^/?]+)/);
    if (!match) {
      ws.close(4000, 'Missing docId');
      return;
    }
    const docId = decodeURIComponent(match[1]);
    const clientId = uuidv4();

    // ── Phase 5: authenticate ──────────────────────────────────────────────
    let userId = null;
    let userColor = '#4A90D9';
    let userDisplayName = 'Anonymous';

    const token = extractToken(req);
    if (token) {
      try {
        const payload = verifyToken(token);
        userId = payload.sub;
        userColor = payload.color ?? userColor;
        userDisplayName = payload.displayName ?? userDisplayName;
      } catch {
        ws.close(4001, 'Invalid token');
        return;
      }
    }

    // ── Permission check ──────────────────────────────────────────────────
    // Anyone with a valid token and the document URL can join as editor.
    // If they have no explicit permission entry, auto-grant 'editor' so the
    // doc appears in their dashboard and they can collaborate.
    if (userId) {
      const role = await getUserDocumentRole(docId, userId).catch(() => null);
      if (role === null) {
        const doc = await getDocument(docId).catch(() => null);
        if (doc) {
          // Auto-grant editor access — they reached this URL legitimately
          const { grantPermission } = require('../db/documents');
          await grantPermission(docId, userId, 'editor').catch(() => {});
        }
      }
    }

    // ── Ensure document exists ─────────────────────────────────────────────
    try {
      const existing = await getDocument(docId);
      if (!existing) {
        await createDocument(docId, 'Untitled', userId);
        console.log(`[ws] Auto-created document ${docId}`);
      }
    } catch (err) {
      console.error(`[ws] DB error during doc init for ${docId}:`, err.message);
      ws.close(1011, 'Server error');
      return;
    }

    // ── Heartbeat (Phase 3) ───────────────────────────────────────────────
    let isAlive = true;
    let pongTimeoutHandle = null;

    const pingInterval = setInterval(() => {
      if (!isAlive) {
        console.warn(`[ws] Client ${clientId} missed pong — terminating`);
        clearInterval(pingInterval);
        ws.terminate();
        return;
      }
      isAlive = false;
      ws.ping();
      pongTimeoutHandle = setTimeout(() => {
        if (!isAlive) {
          console.warn(`[ws] Client ${clientId} pong timeout — terminating`);
          ws.terminate();
        }
      }, PONG_TIMEOUT_MS);
    }, PING_INTERVAL_MS);

    ws.on('pong', () => {
      isAlive = true;
      if (pongTimeoutHandle) { clearTimeout(pongTimeoutHandle); pongTimeoutHandle = null; }
    });

    // ── Register client with DocManager ───────────────────────────────────
    const client = {
      id: clientId,
      userId,
      userColor,
      userDisplayName,
      send(data) {
        if (ws.readyState === WebSocket.OPEN) ws.send(data);
      },
    };

    await docManager.addClient(docId, client);

    // ── Message handling ───────────────────────────────────────────────────
    ws.on('message', (rawData, isBinary) => {
      if (!isBinary) {
        // All Yjs protocol messages are binary — ignore text frames
        console.warn(`[ws] Non-binary frame from ${clientId} ignored`);
        return;
      }
      try {
        let data;
        if (Buffer.isBuffer(rawData)) {
          data = new Uint8Array(rawData);
        } else if (rawData instanceof ArrayBuffer) {
          data = new Uint8Array(rawData);
        } else {
          data = new Uint8Array(Buffer.concat(rawData));
        }
        if (data.length === 0) return;
        docManager.handleMessage(docId, clientId, data);
      } catch (err) {
        // Catch-all: malformed message — log and discard
        console.error(`[ws] Message handling error from ${clientId}:`, err.message);
      }
    });

    // ── Disconnect ─────────────────────────────────────────────────────────
    ws.on('close', (code, reason) => {
      clearInterval(pingInterval);
      if (pongTimeoutHandle) clearTimeout(pongTimeoutHandle);
      console.log(
        `[ws] Client ${clientId} disconnected from doc ${docId}` +
        ` (code=${code} reason=${reason?.toString() ?? ''})`,
      );
      docManager.removeClient(docId, clientId).catch((err) =>
        console.error(`[ws] removeClient error for ${clientId}:`, err.message),
      );
    });

    ws.on('error', (err) => {
      console.error(`[ws] Client ${clientId} socket error:`, err.message);
    });

    console.log(
      `[ws] Client ${clientId} (user=${userId ?? 'anon'}) connected to doc ${docId}`,
    );
  });

  return wss;
}

module.exports = { attachWebSocketServer };
