# Writeroom — Real-Time Collaborative Text Editor

![CI](https://github.com/Antriksh55/Text_Editoro/actions/workflows/ci.yml/badge.svg)

A portfolio-grade collaborative editor with CRDT-based conflict resolution, offline resilience, horizontal scaling via Redis pub/sub, and an intentional visual design. Built to demonstrate real distributed systems engineering.

---

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Backend | Node.js + Express | Minimal, well-understood |
| WebSocket | `ws` (raw) | Full control over binary Yjs framing |
| CRDT | **Yjs** | Production-grade; hand-rolling a CRDT is where solo implementations silently break |
| Database | PostgreSQL | Document metadata + binary Yjs snapshots as `bytea` |
| Scaling | Redis pub/sub | Cross-instance update fan-out (optional, set `REDIS_URL`) |
| Frontend | React (plain JS/JSX) | No TypeScript, no component library |
| Editor | ProseMirror + `y-prosemirror` | Rich text with Yjs bindings and remote cursor rendering |
| Offline | `y-indexeddb` | Buffers local edits offline; delta-syncs on reconnect |
| Rate limiting | `express-rate-limit` | Brute-force protection on auth, token-bucket on WS messages |

---

## Project structure

```
collab-editor/
├── server/src/
│   ├── index.js              — Express + rate limiting + WS server
│   ├── api/auth.js           — register / login / me
│   ├── api/documents.js      — CRUD, sharing, history, snapshot restore
│   ├── auth/{jwt,middleware}  — JWT sign/verify, requireAuth middleware
│   ├── db/{pool,migrate,documents}.js — Postgres layer
│   ├── ws/wsHandler.js       — WS lifecycle: auth, rate limiting, heartbeat
│   └── yjs/DocManager.js     — Authoritative Y.Doc, Redis pub/sub bridge
├── server/src/__tests__/
│   ├── phase1.test.js        — single client, crash resistance
│   ├── phase2.test.js        — 3–5 client CRDT convergence (toBe assertions)
│   ├── phase5-auth.test.js   — JWT tamper resistance
│   └── phase7-chaos.test.js  — 10-client load, duplicates, reordering (toBe)
├── client/src/
│   ├── App.jsx + main.jsx
│   ├── context/AuthContext.jsx
│   ├── hooks/{useCollabDoc,useRoute}.js
│   ├── pages/{AuthPage,Dashboard,EditorPage}.jsx
│   ├── editor/{Editor,schema,plugins,exportMarkdown}.js
│   └── components/{Toolbar,ConnectionStatus,PresenceBar,HistoryPanel}.jsx
├── .github/workflows/ci.yml  — GitHub Actions: npm test on every push
├── docker-compose.yml        — Postgres + Redis
└── docs/
    ├── architecture.md       — message protocol, state ownership, sync sequence
    ├── design-rationale.md   — typography, palette, layout decisions
    └── chaos-test-results.md — Phase 7 results and 10x scale notes
```

---

## Local setup

### Prerequisites
- Node.js 18+
- PostgreSQL 14+ (or Docker)

### 1. Start Postgres (and optionally Redis)

```bash
docker-compose up -d
```

### 2. Configure environment

```bash
cp server/.env.example server/.env
# Set DATABASE_URL and JWT_SECRET
# Optionally set REDIS_URL=redis://localhost:6379 for multi-instance mode
```

### 3. Run migrations

```bash
cd server
npm install
npm run db:migrate
```

### 4. Start the server

```bash
cd server && npm run dev   # http://localhost:3001
```

### 5. Start the client

```bash
cd client && npm install && npm run dev   # http://localhost:5173
```

---

## Running tests

```bash
cd server && npm test
```

**13/13 pass** across 4 suites. All multi-client tests assert `texts.forEach(t => expect(t).toBe(first))` — proving identical final state across all clients, not just non-empty content.

---

## Permission model (Option B — link-based sharing)

This is an intentional design choice, documented here:

- **Anonymous connections are rejected** — a valid JWT is required to connect via WebSocket.
- **Any authenticated user who opens a document URL is auto-granted `editor` access** — this is Google-Docs-style link-based sharing.
- The owner can explicitly revoke access via `DELETE /api/documents/:id/share/:userId`.
- To invite a collaborator: click **Share** in the editor topbar — it copies the current URL to clipboard.

---

## Horizontal scaling with Redis

When `REDIS_URL` is set, `DocManager` uses Redis pub/sub to relay Yjs update bytes between server instances:

```
Client A → Instance 1 → publishes to Redis channel doc:<id>
                      ← Instance 2 subscribes, applies update, broadcasts to local clients
```

Each instance maintains its own in-memory `Y.Doc`. Applying the same Yjs update bytes on any instance converges to the same state (CRDT guarantee — no "primary" instance).

To test with two instances:
```bash
# Terminal 1
PORT=3001 node src/index.js

# Terminal 2
PORT=3002 node src/index.js

# Both need REDIS_URL set in .env
```

---

## Features

- Real-time collaborative editing with CRDT conflict resolution
- Remote cursors with user name labels and per-user colors
- Offline editing — edits buffered in IndexedDB, delta-synced on reconnect
- Per-user undo/redo (only undoes your own changes, not collaborators')
- Version history with one-click restore
- Markdown export (downloads `.md` file)
- Link-based sharing — copy URL → collaborator opens it → instant access
- Connection status indicator (connected / reconnecting / offline)

---

## Known limitations

- **JWT has no refresh or revocation** — 7-day expiry. On logout or permission revoke, an old token still works until it expires. For a production system, add a token blacklist or short-lived access tokens with refresh.
- **Snapshot restore uses a full Yjs update apply** — on a very large document with a long history this could cause a brief flash. A proper restore would use `Y.applyUpdateV2` with GC disabled.
- **Redis pub/sub relays updates but not awareness** — cursor positions are per-instance only in multi-instance mode. Awareness relay over Redis is the next step.
- **No email verification on registration** — anyone can register with any email address.
- **Mobile layout** — functional but not touch-optimised.
