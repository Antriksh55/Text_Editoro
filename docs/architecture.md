# Architecture: Real-Time Collaborative Text Editor

## 1. Client-Server Message Protocol

All WebSocket messages are binary (Uint8Array) for Yjs sync messages, and JSON-encoded strings for control/signaling messages. The envelope for JSON messages:

```typescript
// ---- Shared message types ----

type MessageType =
  | 'sync-step-1'       // client → server: send state vector
  | 'sync-step-2'       // server → client: send full diff
  | 'update'            // bidirectional: incremental Yjs update
  | 'awareness'         // bidirectional: presence/cursor data
  | 'error'             // server → client: error notice
  | 'ping'              // server → client: heartbeat
  | 'pong';             // client → server: heartbeat ack

interface BaseMessage {
  type: MessageType;
  docId: string;
}

/** client → server on connect: start state-vector sync */
interface SyncStep1Message extends BaseMessage {
  type: 'sync-step-1';
  stateVector: number[]; // Uint8Array serialised as number[]
}

/** server → client: the diff the client is missing */
interface SyncStep2Message extends BaseMessage {
  type: 'sync-step-2';
  update: number[];      // Yjs binary update as number[]
}

/** incremental update after initial sync (both directions) */
interface UpdateMessage extends BaseMessage {
  type: 'update';
  update: number[];      // Yjs binary update
}

/** Yjs awareness state (cursors, user info) */
interface AwarenessMessage extends BaseMessage {
  type: 'awareness';
  update: number[];      // encoded awareness update
}

/** server-sent error */
interface ErrorMessage extends BaseMessage {
  type: 'error';
  code: 'UNAUTHORIZED' | 'DOC_NOT_FOUND' | 'INVALID_MESSAGE' | 'PERMISSION_DENIED';
  message: string;
}

/** heartbeat */
interface PingMessage extends BaseMessage { type: 'ping'; }
interface PongMessage extends BaseMessage { type: 'pong'; }
```

**Binary framing rule:** The first byte of every WebSocket frame is a `MessageType` tag (0=sync1, 1=sync2, 2=update, 3=awareness) for pure binary frames, following the y-protocols convention. JSON control frames are sent as text frames.

---

## 2. State Ownership

| Layer | What lives there | Source of truth? |
|---|---|---|
| **Client (in-memory)** | Local `Y.Doc` instance, `UndoManager`, awareness state, pending offline buffer | No — derived |
| **Client (IndexedDB)** | `y-indexeddb` persistence of the local Y.Doc for offline continuity | No — local cache |
| **Server (in-memory)** | Authoritative `Y.Doc` per `docId`, connected WebSocket set per doc, awareness states | **Yes — live state** |
| **PostgreSQL** | `documents` table: id, title, owner\_id, content\_snapshot (bytea = Yjs full state), created\_at, updated\_at. `document_snapshots` table for versioned history. `users`, `document_permissions` tables | **Yes — durable state** |
| **Redis (Phase 5+)** | Pub/sub channels per `docId` for cross-instance update fan-out. No document state stored here. | No — message bus |

---

## 3. New Client Join: Initial Sync Sequence

```
Client                                  Server
  |                                        |
  |──── WS connect /ws/doc/:docId ────────>|
  |     (JWT in query param or header)     |
  |                                        |  1. Authenticate token
  |                                        |  2. Load Y.Doc from memory or
  |                                        |     restore from Postgres snapshot
  |<─── sync-step-2 (full state diff) ─────|  3. Send Y.encodeStateAsUpdate(doc)
  |                                        |     as sync-step-2 immediately
  |──── sync-step-1 (client SV) ──────────>|  4. Client sends its state vector
  |<─── sync-step-2 (delta only) ──────────|  5. Server sends only what client lacks
  |                                        |
  |──── awareness update ─────────────────>|  6. Client announces presence
  |<─── awareness update (all peers) ──────|  7. Server broadcasts existing awareness
  |                                        |
  |  [editing begins — incremental updates]|
  |──── update ───────────────────────────>|
  |<─── update (broadcast to other peers) ─|
```

The double sync-step ensures correctness even if the client has local IndexedDB state that partially overlaps the server.

---

## 4. Reconnection / Resync (Step by Step)

1. Client WebSocket fires `close` or heartbeat times out (no pong in 10 s).
2. Client sets UI status → `reconnecting`.
3. Client enters exponential back-off retry loop (1 s, 2 s, 4 s… cap 30 s).
4. While offline, all local edits are applied to the local `Y.Doc` only, persisted to IndexedDB automatically by `y-indexeddb`.
5. On new WS connection established:
   a. Client sends `sync-step-1` with its *current* state vector (which includes offline edits).
   b. Server responds with `sync-step-2` containing only the delta the client is missing (edits made by other users during the outage).
   c. Client applies that delta — Yjs CRDT merges both sides automatically.
   d. Client sends its own offline edits back as a single `update` message.
6. Server applies client's offline edits, broadcasts to all other connected peers.
7. Client sets UI status → `connected`.

**Duplicate delivery:** Yjs updates are idempotent — applying the same update twice produces the same state. No deduplication layer needed at the CRDT level.

---

## 5. Horizontal Scaling (Redis Pub/Sub Design)

When running multiple server instances behind a load balancer:

```
[Client A] ──WS──> [Server Instance 1]
[Client B] ──WS──> [Server Instance 2]
[Client C] ──WS──> [Server Instance 1]
```

Without Redis, B's edits never reach A or C. With Redis:

```
Instance 1 receives update from Client A
  → applies to local Y.Doc copy
  → publishes {docId, update} to Redis channel "doc:<docId>"

Instance 2 is subscribed to "doc:<docId>"
  → receives the message
  → applies update to its local Y.Doc copy
  → broadcasts to Clients B on instance 2

Postgres snapshot write is done by whichever instance triggers the debounce.
```

**Awareness** is also relayed over Redis channel `awareness:<docId>`.

**Y.Doc consistency:** Each server instance maintains its own in-memory Y.Doc. Redis delivers the binary Yjs update bytes; applying them to any Y.Doc converges to the same state (CRDT guarantee). No instance is "primary" — all are equal.

**Implementation note:** `y-redis` library can replace the custom Redis wiring if needed in production.

---

## 6. Edge Cases — Phase Mapping

| Edge Case | Handled In |
|---|---|
| Malformed WS message → server drops, logs, doesn't crash | Phase 1 |
| Client disconnects mid-send → server ignores partial frame | Phase 1 |
| Server restart → reload from last Postgres snapshot | Phase 1 |
| Two clients type at same position simultaneously → Yjs CRDT convergence | Phase 2 |
| 3+ clients editing overlapping ranges rapidly | Phase 2 |
| Cursor position transforms correctly as remote edits land | Phase 2 |
| Disconnected client's cursor disappears (5 s awareness timeout) | Phase 2 |
| Client offline 5 s / 5 min / 1 hr → all resync correctly | Phase 3 |
| Client edits offline while others edit → correct merge on reconnect | Phase 3 |
| Server crashes while client "connected" → client detects, reconnects | Phase 3 |
| Duplicate update delivery → idempotent, no double-apply | Phase 3 |
| User A undoes after User B edited on top → only A's change reverted | Phase 4 |
| Rapid undo/redo racing against incoming remote operations | Phase 4 |
| Permission revoked mid-session → edits rejected server-side | Phase 5 |
| User connects to doc they can't access → clean rejection, no data leak | Phase 5 |
| Anonymous escalation to editor without invite | Phase 5 |
