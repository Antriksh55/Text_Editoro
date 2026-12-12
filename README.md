# Writeroom — Real-Time Collaborative Text Editor

![CI](https://github.com/Antriksh55/Text_Editoro/actions/workflows/ci.yml/badge.svg)

is a full-stack collaborative text editor that allows multiple authenticated users to work on the same document in real time. It is built around Yjs CRDTs, WebSockets, and a ProseMirror-based rich-text editor to keep collaborators' documents consistent—even when edits happen at the same time or a user temporarily loses their internet connection.

The project explores a practical engineering challenge: how can multiple people edit one shared document at the same time without overwriting one another's work?
Why we built this project
Most basic text editors are designed around a single user. When people need to work together, they often exchange document copies, send revised files back and forth, or take turns editing. This creates familiar problems:

- Conflicting changes: two people may edit the same section, making it difficult to decide which version should be kept.
- Slow collaboration: sharing updated files repeatedly interrupts the writing and review process.
- Lost work during connectivity problems: a temporary network interruption can prevent changes from reaching the shared document.
- Limited visibility: collaborators may not know who is currently viewing or editing a document.
- Difficult recovery: users need a way to review earlier saved versions and recover content after an unwanted change.
We built Text_Editoro to bring these collaboration needs into one browser-based workspace. Instead of treating collaboration as a sequence of file uploads, the application synchronizes document changes as users work.
The problem it solves
Text_Editoro addresses the problem of concurrent editing and document synchronization.

When two or more users edit a shared document, their changes can arrive at the server in different orders, overlap, or be sent again after a reconnect. A naïve implementation based on simply replacing the document's text can overwrite valid work.

This project uses a Conflict-free Replicated Data Type (CRDT) through Yjs. CRDT updates are designed to merge consistently, so replicas can converge on the same document state without requiring users to manually resolve every simultaneous edit.

The application also addresses the surrounding workflow: user authentication, document access, collaborator presence, offline persistence, saved snapshots, and document export.
How it works

1. Create or open a document — a signed-in user creates a document or opens one they can access.
2. Connect to the collaboration session — the React client creates a Yjs document and connects to the Node.js server over WebSockets.
3. Edit the document — users write and format content in the ProseMirror rich-text editor.
4. Synchronize changes — Yjs produces document updates; the WebSocket layer distributes updates to connected collaborators.
5. Merge concurrent edits — Yjs applies CRDT conflict-resolution rules so concurrent and reordered updates can converge.
6. Show collaborator presence — awareness information is used to display other users and their cursor positions with names and colors.
7. Persist and recover content — document state is stored in PostgreSQL as binary Yjs snapshots; versioned snapshots support document history and restoration.
8. Continue through temporary disconnections — y-indexeddb stores local document state in the browser, allowing local edits to be retained and synchronized when the connection returns.
                 ┌──────────────────────────────┐
                 │        React Client          │
                 │                              │
                 │ ProseMirror Editor + Yjs     │
                 │ Presence · Toolbar · History│
                 │ Local persistence (IndexedDB)│
                 └──────────────┬───────────────┘
                                │
                         WebSocket / HTTP
                                │
                 ┌──────────────▼───────────────┐
                 │       Node.js Server         │
                 │                              │
                 │ Express REST API             │
                 │ WebSocket collaboration      │
                 │ Authentication & permissions │
                 │ Yjs document manager         │
                 └──────────────┬───────────────┘
                                │
                 ┌──────────────▼───────────────┐
                 │          PostgreSQL          │
                 │ Users · Documents · Access   │
                 │ Binary document snapshots    │
                 │ Version history              │
                 └──────────────────────────────┘

           Optional Redis pub/sub for cross-instance
                  Yjs update distribution

Key features

- Real-time multi-user editing — multiple authenticated users can edit a shared document.
- CRDT-based conflict handling — Yjs merges concurrent updates and supports consistent document state across clients.
- Rich-text editing — ProseMirror supports paragraphs, headings, bold, italic, code, blockquotes, and ordered or bulleted lists.
- Live collaborator presence — users can see collaborators represented by colored avatars and remote cursor labels.
- Offline resilience — Yjs state is persisted locally with IndexedDB and synchronized when connectivity is restored.
- Per-user undo and redo — collaborative undo/redo is integrated with Yjs.
- Document sharing and roles — document owners can share access and manage editor/viewer permissions.
- Version history — versioned snapshots can be listed and restored.
- Markdown export — export the current document as a .md file.
- Connection feedback — the interface indicates connected, reconnecting, and offline states.
- Backend protections — JWT authentication, password hashing, HTTP security headers, API rate limiting, and WebSocket message throttling.
- Automated tests — server tests cover synchronization behaviour, authentication, and concurrent/duplicate/reordered update scenarios.
Technology stack
Area Technologies Purpose
Frontend React 18, JavaScript, JSX, CSS, Vite Application interface and client-side workflows
Rich-text editor ProseMirror, y-prosemirror Structured document editing and Yjs integration
Collaboration Yjs, y-websocket, y-protocols CRDT document state, synchronization, and awareness
Offline storage y-indexeddb Local persistence and reconnect synchronization
Backend Node.js, Express.js REST API and application server
Real-time transport WebSocket (ws) Bidirectional collaboration updates
Database PostgreSQL, pg Users, documents, permissions, and snapshots
Authentication JSON Web Tokens, bcryptjs Authenticated sessions and password hashing
Optional scaling Redis, ioredis Pub/sub relay of document updates between server instances
Security Helmet, CORS, express-rate-limit HTTP security configuration and API request limiting
Testing Jest Server and collaboration behaviour tests
Dev environment Docker Compose, GitHub Actions Local PostgreSQL/Redis services and CI test workflow

Architecture
The application is divided into two main parts:
Client
The React application handles authentication screens, the document dashboard, the editor, formatting controls, sharing, presence, connection status, and version history.

The editor uses ProseMirror for structured rich-text editing. y-prosemirror binds the ProseMirror document to a Yjs XML fragment, while y-websocket transports collaboration updates. y-indexeddb persists the local Yjs document in the browser.
Server
The Node.js/Express server exposes authentication and document APIs. A WebSocket handler authenticates collaboration connections, checks document access, manages connection lifecycle and heartbeats, and limits message rates.

The DocManager maintains an in-memory Yjs document for each active document on a server instance. It loads persisted snapshots from PostgreSQL and saves updated document state and versioned snapshots.
Data storage and optional Redis
PostgreSQL stores application data and binary Yjs snapshots. Redis pub/sub can be enabled with REDIS_URL to relay Yjs document updates between multiple server instances. Redis is optional; without it, the application runs in single-instance mode.
Project structure
Text_Editoro/
├── client/
│   └── src/
│       ├── components/       # Toolbar, presence, sharing, history, status
│       ├── context/           # Authentication context
│       ├── editor/            # ProseMirror editor, schema, plugins, export
│       ├── hooks/             # Collaboration document and routing hooks
│       └── pages/             # Authentication, dashboard, editor pages
├── server/
│   └── src/
│       ├── api/               # Authentication and document REST routes
│       ├── auth/              # JWT and authentication middleware
│       ├── db/                # PostgreSQL access and migrations
│       ├── ws/                # WebSocket connection handling
│       ├── yjs/               # Collaborative document manager
│       └── __tests__/         # Server and collaboration tests
├── docs/
│   ├── architecture.md        # Synchronization and system architecture
│   ├── design-rationale.md    # UI and visual design decisions
│   └── chaos-test-results.md  # Concurrent, duplicate, and reordered update tests
├── .github/workflows/         # GitHub Actions CI
├── docker-compose.yml         # PostgreSQL and Redis services
└── package.json               # Root workspace scripts
Getting started
Prerequisites

- Node.js 18 or later
- npm
- Docker Desktop with Docker Compose, or a locally installed PostgreSQL instance

1. Clone the repository
git clone <https://github.com/Antriksh55/Text_Editoro.git>
cd Text_Editoro
2. Install dependencies
The root project uses npm workspaces for the client and server.
npm install
3. Start the supporting services
docker compose up -d
This starts PostgreSQL and Redis. Redis is optional for the default single-instance setup.
4. Configure the server environment
Create server/.env using server/.env.example as a starting point:
PORT=3001
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/collab_editor
JWT_SECRET=replace_with_a_long_random_secret
CLIENT_ORIGIN=<http://localhost:5173>
NODE_ENV=development

# REDIS_URL=redis://localhost:6379

Use a strong, private JWT_SECRET outside local development. Do not commit your .env file.
5. Run database migrations
npm run db:migrate --workspace=server
6. Start the backend
npm run dev:server
The server runs at <http://localhost:3001>.
7. Start the frontend
Open a second terminal from the project root:
npm run dev:client
Vite serves the client at <http://localhost:5173>.
Tests
Run the server test suite:
npm run test:server
The repository includes tests for document synchronization, multiple-client convergence, authentication, and resilience to duplicate and reordered Yjs updates. The documented chaos-test scenarios include ten simulated clients performing concurrent operations.

The GitHub Actions workflow runs the server test suite for pushes and pull requests targeting main or master.
Design decisions worth exploring

- Why Yjs instead of writing a custom synchronization algorithm? CRDT correctness is subtle. Using Yjs provides a mature foundation for merging distributed edits rather than relying on fragile last-write-wins replacement logic.
- Why WebSockets? Collaborative editing needs low-latency, bidirectional communication while users are actively typing.
- Why ProseMirror? It provides a structured rich-text document model and editing framework that can be integrated with Yjs.
- Why IndexedDB? Browser-local persistence helps preserve edits when a user temporarily loses connectivity.
- Why PostgreSQL? The application needs durable storage for users, document metadata, permissions, and binary snapshots.
- Why Redis pub/sub? It provides a path for relaying document updates between server instances without requiring one shared in-memory Yjs document.
Current limitations and future improvements
This is a learning and portfolio project demonstrating collaborative application engineering; it is not presented as a production-ready document service.

Known limitations documented in the project include:

- JWTs have a seven-day expiry and no refresh or revocation mechanism. A revoked user's previously issued token may remain valid until it expires.
- Registration does not currently include email verification.
- Redis relays document updates between instances, but awareness/cursor presence is not relayed across instances.
- Snapshot restoration and large-document performance need further hardening and testing.
- The mobile interface is functional but is not yet fully touch-optimized.
Potential next steps include short-lived access tokens with refresh/revocation, email verification, cross-instance awareness relay, stronger load testing, snapshot compaction/compression, and improved mobile editing.
What this project demonstrates
Text_Editoro is more than a basic CRUD editor. It brings together frontend engineering, backend APIs, authentication, database persistence, WebSocket communication, distributed state synchronization, offline-first behaviour, and automated testing.

It was built to understand and demonstrate how a real-time collaborative application can coordinate multiple users, preserve edits through connectivity interruptions, and keep shared document state consistent.
