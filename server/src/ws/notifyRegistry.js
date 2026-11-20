/**
 * notifyRegistry — in-memory map of userId → Set of active notify WebSocket sockets.
 * Used to push real-time notification events to all browser tabs of a user.
 */

const { WebSocket } = require('ws');

// Map<userId, Set<ws>>
const registry = new Map();

function register(userId, ws) {
  if (!registry.has(userId)) registry.set(userId, new Set());
  registry.get(userId).add(ws);
}

function unregister(userId, ws) {
  const set = registry.get(userId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) registry.delete(userId);
}

/** Push a JSON event to all open sockets for a user. Fire-and-forget. */
function pushToUser(userId, event) {
  const set = registry.get(userId);
  if (!set) return;
  const data = JSON.stringify(event);
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(data); } catch (_) {}
    }
  }
}

/** Returns true if user has at least one active socket */
function isOnline(userId) {
  const set = registry.get(userId);
  return !!(set && set.size > 0);
}

module.exports = { register, unregister, pushToUser, isOnline };
