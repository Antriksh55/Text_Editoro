/**
 * Notification WebSocket — /ws/notify
 * Each authenticated user opens one persistent connection here.
 * The server pushes JSON events down this socket whenever:
 *   - someone invites them to a document
 *   - someone requests to join their room
 *   - a join request they sent is accepted/rejected
 */
const { WebSocketServer, WebSocket } = require('ws');
const { verifyToken, extractToken } = require('../auth/jwt');
const { register, unregister } = require('./notifyRegistry');
const { getNotifications, countUnread } = require('../db/notifications');

const PING_INTERVAL_MS = 20_000;

function attachNotifyServer(httpServer) {
  const wss = new WebSocketServer({ noServer: true });

  // The main http server routes upgrade events by path
  httpServer.on('upgrade', (req, socket, head) => {
    if (!(req.url ?? '').startsWith('/ws/notify')) return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', async (ws, req) => {
    const token = extractToken(req);
    if (!token) { ws.close(4001, 'Authentication required'); return; }

    let userId;
    try {
      const payload = verifyToken(token);
      userId = payload.sub;
    } catch {
      ws.close(4001, 'Invalid token');
      return;
    }

    register(userId, ws);

    // Send current unread count + recent notifications on connect
    try {
      const [notifications, unread] = await Promise.all([
        getNotifications(userId, 30),
        countUnread(userId),
      ]);
      ws.send(JSON.stringify({ type: 'INIT', notifications, unread }));
    } catch (e) {
      console.error('[notifyWS] Init error:', e.message);
    }

    // Heartbeat
    let isAlive = true;
    const ping = setInterval(() => {
      if (!isAlive) { clearInterval(ping); ws.terminate(); return; }
      isAlive = false;
      ws.ping();
    }, PING_INTERVAL_MS);
    ws.on('pong', () => { isAlive = true; });

    ws.on('close', () => {
      clearInterval(ping);
      unregister(userId, ws);
    });
    ws.on('error', (err) => {
      console.error('[notifyWS] Error:', err.message);
      unregister(userId, ws);
    });
  });
}

module.exports = { attachNotifyServer };
