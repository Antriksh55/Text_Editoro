const Y = require('yjs');
const syncProtocol = require('y-protocols/sync');
const awarenessProtocol = require('y-protocols/awareness');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');
const { getDocument, saveSnapshot, saveVersionedSnapshot } = require('../db/documents');

const MSG_SYNC      = 0;
const MSG_AWARENESS = 1;

const DEBOUNCE_MS       = 2_000;
const SNAPSHOT_INTERVAL = 60_000;
const EVICTION_GRACE    = 30_000;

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
      clients: new Map(), // wsClientId → { id, send, userId, awarenessClientId }
      saveTimer: null,
      snapshotTimer: null,
    };

    entry.snapshotTimer = setInterval(async () => {
      if (entry.clients.size > 0) {
        const snap = Y.encodeStateAsUpdate(doc);
        await saveVersionedSnapshot(docId, snap).catch((e) =>
          console.error(`[DocManager] Snapshot error ${docId}:`, e.message),
        );
      }
    }, SNAPSHOT_INTERVAL);

    // Broadcast awareness changes to all connected WS clients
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
    console.log(`[DocManager] Loaded doc ${docId}`);
    return entry;
  }

  async addClient(docId, client) {
    const entry = await this.getOrLoad(docId);
    entry.clients.set(client.id, client);

    // Sync step 1
    {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(enc, entry.doc);
      client.send(encoding.toUint8Array(enc));
    }

    // Sync step 2 — full current state
    {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep2(enc, entry.doc, Y.encodeStateVector(entry.doc));
      client.send(encoding.toUint8Array(enc));
    }

    // Send existing awareness states to new client
    const states = entry.awareness.getStates();
    if (states.size > 0) {
      try {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_AWARENESS);
        encoding.writeVarUint8Array(
          enc,
          awarenessProtocol.encodeAwarenessUpdate(entry.awareness, Array.from(states.keys())),
        );
        client.send(encoding.toUint8Array(enc));
      } catch (e) {
        console.warn('[DocManager] Error sending awareness to new client:', e.message);
      }
    }

    console.log(`[DocManager] Client ${client.id} joined doc ${docId} (${entry.clients.size} total)`);
  }

  async removeClient(docId, clientId) {
    const entry = this.docs.get(docId);
    if (!entry) return;

    const client = entry.clients.get(clientId);
    entry.clients.delete(clientId);

    // Remove awareness for this WS client using tracked awarenessClientId
    if (client?.awarenessClientId != null) {
      try {
        awarenessProtocol.removeAwarenessStates(
          entry.awareness,
          [client.awarenessClientId],
          'disconnect',
        );
      } catch (e) {
        console.warn('[DocManager] removeAwarenessStates error:', e.message);
      }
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

        if (
          syncType === syncProtocol.messageYjsSyncStep2 ||
          syncType === syncProtocol.messageYjsUpdate
        ) {
          this._broadcastExcept(docId, clientId, data);
          this._scheduleSave(docId, entry);
        }

        if (encoding.length(encoder) > 1) {
          entry.clients.get(clientId)?.send(encoding.toUint8Array(encoder));
        }

      } else if (messageType === MSG_AWARENESS) {
        const awarenessUpdate = decoding.readVarUint8Array(decoder);

        // Track awareness clientID by diffing state keys before/after apply
        // This avoids calling the non-existent decodeAwarenessUpdate
        const keysBefore = new Set(entry.awareness.getStates().keys());
        awarenessProtocol.applyAwarenessUpdate(entry.awareness, awarenessUpdate, clientId);
        const keysAfter = entry.awareness.getStates().keys();

        const client = entry.clients.get(clientId);
        if (client && client.awarenessClientId == null) {
          for (const k of keysAfter) {
            if (!keysBefore.has(k)) {
              client.awarenessClientId = k;
              break;
            }
          }
        }
        // Broadcast handled by awareness 'update' event

      } else {
        console.warn(`[DocManager] Unknown msg type ${messageType} from ${clientId}`);
      }
    } catch (err) {
      console.error(`[DocManager] Malformed message from ${clientId}:`, err.message);
    }
  }

  _broadcastExcept(docId, excludeId, data) {
    const entry = this.docs.get(docId);
    if (!entry) return;
    for (const [id, client] of entry.clients) {
      if (id !== excludeId) {
        try { client.send(data); } catch (_) {}
      }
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
        if (entry.snapshotTimer) clearInterval(entry.snapshotTimer);
        if (entry.saveTimer)     clearTimeout(entry.saveTimer);
        this.docs.delete(docId);
        console.log(`[DocManager] Evicted doc ${docId}`);
      }
    }, EVICTION_GRACE);
  }

  getClientCount(docId) { return this.docs.get(docId)?.clients.size ?? 0; }
  getDoc(docId)         { return this.docs.get(docId)?.doc ?? null; }
}

const docManager = new DocManager();
module.exports = { docManager, MSG_SYNC, MSG_AWARENESS };
