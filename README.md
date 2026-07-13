# Writeroom — Real-Time Collaborative Text Editor

A portfolio-grade collaborative editor with real CRDT-based conflict resolution, offline
resilience, and an intentional visual design. Built to demonstrate distributed systems
engineering, not tutorial-level clone work.

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Backend | Node.js + Express | Minimal, well-understood, matches the spec |
| WebSocket | `ws` (raw) | No Socket.IO magic; full control over binary Yjs framing |
| CRDT | **Yjs** | Production-grade, well-tested; hand-rolling a CRDT is where solo implementations silently break |
| Database | PostgreSQL | Document metadata + binary Yjs state snapshots as `bytea` |
| Frontend | React (plain JS/JSX) | No TypeScript, no component library |
| Editor | ProseMirror + `y-prosemirror` | Rich text with proper Yjs bindings and remote cursor rendering |
| Offline | `y-indexeddb` | Buffers local edits while offline; delta-syncs on reconnect |

## Project structure

```
collab-editor/
├── server/
│   ├── src/
│   │   ├── index.js            — Express + HTTP + WS server entrypoint
│   │   ├── api/
│   │   │   ├── auth.js         — register / login / me
│   │   │   └── documents.js    — CRUD + sharing + history
│   │   ├── auth/
│   │   │   ├── jwt.js          — sign / verify JWT
│   │   │   └── middleware.js   — requireAuth / optionalAuth
│   │   ├── db/
│   │   │   ├── pool.js         — pg connection pool
│   │   │   ├── migrate.js      — idempotent schema migrations
│   │   │   └── documents.js    — all DB queries
│   │   ├── ws/
│   │   │   └── wsHandler.js    — WebSocket lifecycle (auth, heartbeat, routing)
│   │   └── yjs/
│   │       └── DocManager.js   — authoritative Y.Doc per docId, broadcast, persist
│   └── src/__tests__/
│       ├── phase1.test.js      — single client, malformed messages
│       ├── phase2.test.js      — 3–5 client CRDT convergence (THE critical test)
│       ├── phase5-auth.test.js — JWT sign/verify/tamper
│       └── phase7-chaos.test.js— 10 clients, duplicates, reordering
├── client/
│   └── src/
│       ├── App.jsx             — root + hash router
│       ├── main.jsx
│       ├── context/AuthContext.jsx
│       ├── hooks/
│       │   ├── useCollabDoc.js — Yjs + WebSocket + IndexedDB + UndoManager
│       │   └── useRoute.js     — hash-based router
│       ├── pages/
│       │   ├── AuthPage.jsx
│       │   ├── Dashboard.jsx
│       │   └── EditorPage.jsx
│       ├── editor/
│       │   ├── Editor.jsx      — ProseMirror view with y-prosemirror
│       │   ├── schema.js       — document schema
│       │   └── plugins.js      — keymaps + input rules
│       ├── components/
│       │   ├── Toolbar.jsx
│       │   ├── ConnectionStatus.jsx
│       │   ├── PresenceBar.jsx
│       │   └── HistoryPanel.jsx
│       └── styles/global.css   — full design system, no component library
├── docs/
│   ├── architecture.md         — Phase 0 design doc
│   ├── design-rationale.md     — Phase 6 UI decisions
│   └── chaos-test-results.md   — Phase 7 results + what to do at 10x scale
└── docker-compose.yml          — Postgres (+ optional Redis)
```

## Local setup

### Prerequisites
- Node.js 18+
- PostgreSQL 14+ (or Docker)

### 1. Start Postgres

```bash
docker-compose up -d
```

Or point `DATABASE_URL` at an existing Postgres instance.

### 2. Configure environment

```bash
cp server/.env.example server/.env
# Edit server/.env — set DATABASE_URL and JWT_SECRET
```

### 3. Run migrations

```bash
cd server
npm install
npm run db:migrate
```

### 4. Start the server

```bash
# In server/
npm run dev
# Runs on http://localhost:3001
```

### 5. Start the client

```bash
# In client/
npm install
npm run dev
# Opens on http://localhost:5173
```

The Vite dev server proxies `/api` and `/ws` to the backend automatically.

## Running tests

```bash
cd server
npm test
```

All 13 tests pass across 4 suites:
- Phase 1: single client, malformed messages, crash resistance
- Phase 2: 3-client and 5-client CRDT convergence
- Phase 5: JWT sign/verify/tamper resistance
- Phase 7: 10-client load, duplicate delivery idempotency, message reordering

## How CRDT convergence works

Every client and the server hold a `Y.Doc`. When a client edits:
1. Yjs produces a binary update (the delta, not the full doc)
2. Client sends it to the server over WebSocket
3. Server applies it to the authoritative `Y.Doc`
4. Server broadcasts to all other connected clients
5. Each client applies the update — Yjs guarantees convergence regardless of order

On reconnect, the client sends its current state vector; the server replies with only
the missing delta. No full-document retransmission.

## Known limitations and what I'd build next

**Limitations:**
- Single server instance — Redis pub/sub is architected (see `docs/architecture.md`)
  but not wired. Running two server instances will desync docs.
- No email verification on registration
- Version history shows auto-saves but no restore-to-snapshot UI (the data is there,
  the UI is read-only for now)
- Mobile layout tested for correctness but not optimised for touch

**What I'd build next:**
1. Redis pub/sub for horizontal scaling (design already done in `docs/architecture.md`)
2. Snapshot restore UI — the API endpoint exists (`GET /api/documents/:id/history/:snapshotId`)
3. Share-by-email invite flow
4. Markdown export
5. Real-time comment threads (Yjs supports this via `Y.XmlFragment`)
