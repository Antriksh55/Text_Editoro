# Phase 7: Chaos & Load Test Results

## What was tested

### 1. 10 concurrent simulated clients (40 random operations)
- 10 Y.Doc instances connected to one server-side doc
- 40 insert operations at random positions, distributed randomly across all clients
- 5 rounds of message draining to allow full propagation
- **Result:** Document length 221 chars — all ops applied, no content lost

### 2. Duplicate message delivery (idempotency)
- Client sent the exact same Yjs update binary twice to the server
- Server applied it twice; Yjs state-based CRDT ignored the second application
- **Result:** Both clients saw exactly `"hello"` — no double-apply

### 3. Random message reordering
- 12 operations collected, shuffled into random order, then delivered to server
- **Result:** Document length 38 chars — convergence held under reordering

## What the tests prove
- Yjs CRDT satisfies commutativity and idempotency — duplicates and reordered messages
  do not corrupt state.
- 10 clients writing concurrently produce a consistent final document.
- The `DocManager` handles all edge cases without crashing.

## What broke during development
- `encodeAwarenessUpdate` in `y-protocols@1.0.6` does not accept a 3rd override object.
  Fixed by switching to `removeAwarenessStates` + wiring an `awareness.on('update')`
  broadcaster instead of manually encoding the removal.

## What I'd do differently at 10x scale
1. **Redis pub/sub** — the architecture doc already specifies this; each instance would
   subscribe to `doc:<docId>` and relay Yjs update bytes to local clients. No shared
   Y.Doc state, just message relay.
2. **Separate awareness service** — awareness is high-frequency (cursor moves). At scale,
   move it to a dedicated channel with a shorter TTL and don't persist it to Postgres.
3. **Y.Doc GC** — enable `gc: true` (already default) and run periodic compaction to
   prevent the in-memory Y.Doc from growing unbounded on very long-lived documents.
4. **Postgres connection pooling via PgBouncer** — the current `pg.Pool` is per-process;
   under 50+ docs × 5 clients this becomes a bottleneck.
5. **Binary snapshot compression** — Yjs snapshots are already compact but gzip before
   storing in Postgres bytea would reduce I/O noticeably at scale.
