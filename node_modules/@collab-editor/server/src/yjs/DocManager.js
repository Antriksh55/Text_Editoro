/**
 * DocManager — authoritative Y.Doc per docId, in-memory per server instance.
 *
 * Horizontal scaling (Redis pub/sub):
 * When REDIS_URL is set, each instance subscribes to doc:<docId> channels.
 * On receiving a remote Yjs update it applies it locally and broadcasts to
 * all local WS clients. This means two server instances behind a load balancer
 * stay in sync without sharing memory.
 *
 * When REDIS_URL is not set, the server runs in single-instance mode (local dev).
 */
const Y = require('yjs');
const syncProtocol = require('y-protocols/sync');
const awarenessProtocol = require('y-protocols/awareness');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');
const { getDocument, saveSnapshot, saveVersionedSnapshot } = require('../db/documents');

const MSG_SYNC      = 0;
const MSG_AWARENESS = 1;

const DEBOUNCE_MS       = 2_000;
const EVICTION_GRACE    = 30_000;

// ── Redis setup (optional) ──────────────────────────────────────────────────
let redisPub = null;
let redisSub = null;

if (process.env.REDIS_URL) {
  const Redis = require('ioredis');
  redisPub = new Redis(process.env.REDIS_URL);
  redisSub = new Redis(process.env.REDIS_URL);
  redisPub.on('error', (e) => console.error('[redis pub]', e.message));
  redisSub.on('error', (e) => console.error('[redis sub]', e.message));
  console.log('[DocManager] Redis pub/sub enabled for horizontal scaling');
} else {
  console.log('[DocManager] Running in single-instance mode (no REDIS_URL)');
}

class DocManager {
  constructor() {
    this.docs = new Map();
  }

  async getOrLoad(docId) {
    if (this.docs.has(docId)) return this.docs.get(docId);

    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);

    const row = await getDocument(docId);
    if (row?.content_snapshot) {
      Y.applyUpdate(doc, new Uint8Array(row.content_snapshot));
    }

    const entry = {
      doc,
      awareness,
      clients: new Map(),
      saveTimer: null,
      snapshotTimer: null,
      lastSnapshotState: null, // track last snapshotted state vector
    };

    // Save a versioned snapshot only when content actually changes,
    // debounced 5 seconds after the last edit (not every 60s regardless).
    doc.on('update', () => {
      if (entry.snapshotTimer) clearTimeout(entry.snapshotTimer);
      entry.snapshotTimer = setTimeout(async () => {
        if (entry.clients.size === 0) return; // no one editing, skip
        const currentState = Y.encodeStateVector(doc);
        // Only snapshot if content changed since last snapshot
        if (
          entry.lastSnapshotState &&
          Buffer.from(currentState).equals(Buffer.from(entry.lastSnapshotState))
        ) return;
        const snap = Y.encodeStateAsUpdate(doc);
        await saveVersionedSnapshot(docId, snap).catch(e =>
          console.error(`[DocManager] Snapshot error ${docId}:`, e.message),
        );
        entry.lastSnapshotState = currentState;
        console.log(`[DocManager] Versioned snapshot saved for ${docId}`);
      }, 5_000); // 5s debounce after last change
    });

    // Broadcast awareness changes to all local WS clients
    awareness.on('update', ({ added, updated, removed }) => {
      const changed = [...added, ...updated, ...removed];
      if (changed.length === 0) return;
      try {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_AWARENESS);
        encoding.writeVarUint8Array(
          enc,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changed),
        );
        const msg = encoding.toUint8Array(enc);
        for (const c of entry.clients.values()) {
          try { c.send(msg); } catch (_) {}
        }
      } catch (e) {
        console.warn('[DocManager] Awareness broadcast error:', e.message);
      }
    });

    this.docs.set(docId, entry);

    // ── Redis: subscribe to remote updates for this doc ───────────────────
    if (redisSub) {
      const channel = `doc:${docId}`;
      redisSub.subscribe(channel, (err) => {
        if (err) console.error(`[redis] Subscribe error for ${channel}:`, err.message);
        else console.log(`[DocManager] Subscribed to Redis channel ${channel}`);
      });
    }

    console.log(`[DocManager] Loaded doc ${docId}`);
    return entry;
  }

  async addClient(docId, client) {
    const entry = await this.getOrLoad(docId);

    // ── Remove stale connections for the same userId ──────────────────────
    // When a user refreshes, their old WS connection may still be in the map
    // (disconnect hasn't fired yet). Find and evict it so "2 total" never shows.
    if (client.userId) {
      for (const [existingId, existingClient] of entry.clients) {
        if (existingClient.userId === client.userId && existingId !== client.id) {
          console.log(`[DocManager] Evicting stale connection ${existingId} for user ${client.userId}`);
          entry.clients.delete(existingId);
          // Remove their awareness state
          if (existingClient.awarenessClientId != null) {
            try {
              awarenessProtocol.removeAwarenessStates(
                entry.awareness,
                [existingClient.awarenessClientId],
                'disconnect',
              );
            } catch (_) {}
          }
        }
      }
    }

    entry.clients.set(client.id, client);

    // Sync step 1
    { const enc = encoding.createEncoder(); encoding.writeVarUint(enc, MSG_SYNC); syncProtocol.writeSyncStep1(enc, entry.doc); client.send(encoding.toUint8Array(enc)); }
    // Sync step 2 — full state
    { const enc = encoding.createEncoder(); encoding.writeVarUint(enc, MSG_SYNC); syncProtocol.writeSyncStep2(enc, entry.doc, Y.encodeStateVector(entry.doc)); client.send(encoding.toUint8Array(enc)); }

    // Send existing awareness
    const states = entry.awareness.getStates();
    if (states.size > 0) {
      try {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_AWARENESS);
        encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(entry.awareness, Array.from(states.keys())));
        client.send(encoding.toUint8Array(enc));
      } catch (e) { console.warn('[DocManager] Awareness send error:', e.message); }
    }

    console.log(`[DocManager] Client ${client.id} joined doc ${docId} (${entry.clients.size} total)`);
  }

  async removeClient(docId, clientId) {
    const entry = this.docs.get(docId);
    if (!entry) return;

    const client = entry.clients.get(clientId);
    entry.clients.delete(clientId);

    if (client?.awarenessClientId != null) {
      try {
        awarenessProtocol.removeAwarenessStates(entry.awareness, [client.awarenessClientId], 'disconnect');
      } catch (e) { console.warn('[DocManager] removeAwarenessStates error:', e.message); }
    }

    console.log(`[DocManager] Client ${clientId} left doc ${docId} (${entry.clients.size} remaining)`);

    if (entry.clients.size === 0) {
      await this._persistNow(docId, entry);
      this._scheduleEviction(docId);
    }
  }

  handleMessage(docId, clientId, data) {
    const entry = this.docs.get(docId);
    if (!entry || !data || data.length === 0) return;

    try {
      const decoder = decoding.createDecoder(data);
      const messageType = decoding.readVarUint(decoder);

      if (messageType === MSG_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        const syncType = syncProtocol.readSyncMessage(decoder, encoder, entry.doc, null);

        if (syncType === syncProtocol.messageYjsSyncStep2 || syncType === syncProtocol.messageYjsUpdate) {
          this._broadcastExcept(docId, clientId, data);
          this._scheduleSave(docId, entry);

          // ── Redis: publish this update to other server instances ─────────
          if (redisPub) {
            const channel = `doc:${docId}`;
            // Encode: 1 byte instance marker + raw update bytes
            redisPub.publishBuffer(channel, Buffer.from(data)).catch((e) =>
              console.error('[redis] Publish error:', e.message),
            );
          }
        }

        if (encoding.length(encoder) > 1) {
          entry.clients.get(clientId)?.send(encoding.toUint8Array(encoder));
        }

      } else if (messageType === MSG_AWARENESS) {
        const awarenessUpdate = decoding.readVarUint8Array(decoder);

        // Track awareness clientID via state key diff
        const keysBefore = new Set(entry.awareness.getStates().keys());
        awarenessProtocol.applyAwarenessUpdate(entry.awareness, awarenessUpdate, clientId);
        const client = entry.clients.get(clientId);
        if (client && client.awarenessClientId == null) {
          for (const k of entry.awareness.getStates().keys()) {
            if (!keysBefore.has(k)) { client.awarenessClientId = k; break; }
          }
        }
      } else {
        console.warn(`[DocManager] Unknown msg type ${messageType} from ${clientId}`);
      }
    } catch (err) {
      console.error(`[DocManager] Malformed message from ${clientId}:`, err.message);
    }
  }

  // ── Redis: handle update received from another server instance ───────────
  handleRedisUpdate(docId, data) {
    const entry = this.docs.get(docId);
    if (!entry) return;
    try {
      const decoder = decoding.createDecoder(data);
      const messageType = decoding.readVarUint(decoder);
      if (messageType === MSG_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        const syncType = syncProtocol.readSyncMessage(decoder, encoder, entry.doc, null);
        if (syncType === syncProtocol.messageYjsSyncStep2 || syncType === syncProtocol.messageYjsUpdate) {
          // Broadcast the update to all local clients
          this._broadcastAll(docId, data);
          this._scheduleSave(docId, entry);
        }
      }
    } catch (err) {
      console.error(`[DocManager] Redis update error for ${docId}:`, err.message);
    }
  }

  _broadcastAll(docId, data) {
    const entry = this.docs.get(docId);
    if (!entry) return;
    for (const c of entry.clients.values()) try { c.send(data); } catch (_) {}
  }

  _broadcastExcept(docId, excludeId, data) {
    const entry = this.docs.get(docId);
    if (!entry) return;
    for (const [id, c] of entry.clients) {
      if (id !== excludeId) try { c.send(data); } catch (_) {}
    }
  }

  _scheduleSave(docId, entry) {
    if (entry.saveTimer) clearTimeout(entry.saveTimer);
    entry.saveTimer = setTimeout(() => {
      this._persistNow(docId, entry).catch((e) =>
        console.error(`[DocManager] Persist failed ${docId}:`, e.message),
      );
    }, DEBOUNCE_MS);
  }

  async _persistNow(docId, entry) {
    if (entry.saveTimer) { clearTimeout(entry.saveTimer); entry.saveTimer = null; }
    const snap = Y.encodeStateAsUpdate(entry.doc);
    await saveSnapshot(docId, snap);
    console.log(`[DocManager] Persisted doc ${docId} (${snap.length} bytes)`);
  }

  _scheduleEviction(docId) {
    setTimeout(() => {
      const entry = this.docs.get(docId);
      if (entry && entry.clients.size === 0) {
        if (entry.snapshotTimer) clearTimeout(entry.snapshotTimer); // was timeout
        if (entry.saveTimer)     clearTimeout(entry.saveTimer);
        // Unsubscribe from Redis
        if (redisSub) redisSub.unsubscribe(`doc:${docId}`).catch(() => {});
        this.docs.delete(docId);
        console.log(`[DocManager] Evicted doc ${docId}`);
      }
    }, EVICTION_GRACE);
  }

  getClientCount(docId) { return this.docs.get(docId)?.clients.size ?? 0; }
  getDoc(docId)         { return this.docs.get(docId)?.doc ?? null; }
}

const docManager = new DocManager();

// Wire up Redis subscription message handler
if (redisSub) {
  redisSub.on('messageBuffer', (channelBuf, messageBuf) => {
    const channel = channelBuf.toString();
    const match = channel.match(/^doc:(.+)$/);
    if (!match) return;
    const docId = match[1];
    docManager.handleRedisUpdate(docId, new Uint8Array(messageBuf));
  });
}

module.exports = { docManager, MSG_SYNC, MSG_AWARENESS };
