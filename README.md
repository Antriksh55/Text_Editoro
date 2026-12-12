# Text_Editoro — Real-Time Collaborative Text Editor

![CI](https://github.com/Antriksh55/Text_Editoro/actions/workflows/ci.yml/badge.svg)

**Text_Editoro (Writeroom)** is a browser-based, full-stack collaborative text editor that allows multiple authenticated users to work on the same document at the same time. It combines a React and ProseMirror editing interface with **Yjs CRDT synchronization**, WebSockets, PostgreSQL persistence, and browser-based offline storage.

The central engineering goal is to keep a shared document consistent when multiple people edit concurrently, while also supporting presence, sharing, document history, and recovery after temporary network interruptions.

---

## Contents

- [Why we built this project](#why-we-built-this-project)
- [The problem it solves](#the-problem-it-solves)
- [How the application works](#how-the-application-works)
- [System architecture](#system-architecture)
- [Key features](#key-features)
- [Technology stack](#technology-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Running the tests](#running-the-tests)
- [Collaboration and synchronization design](#collaboration-and-synchronization-design)
- [Current limitations](#current-limitations)
- [Future improvements](#future-improvements)

---

## Why we built this project

Writing is often collaborative: students prepare reports together, teams draft project documents, and colleagues review shared content. In a traditional workflow, people may pass document files back and forth or take turns editing. That process can create multiple versions of the same document and make it difficult to know which copy is current.

We built Text_Editoro to explore how a shared editing workspace can make this process smoother. Instead of exchanging document copies, collaborators open the same document and see changes propagate while they work.

The project was also an opportunity to apply concepts that go beyond ordinary create-read-update-delete applications:

- Real-time, bidirectional communication using WebSockets.
- Distributed document state and conflict handling using CRDTs.
- Local persistence for offline editing.
- Durable storage of document state and version snapshots.
- Authentication and document-level access control.
- Automated tests for concurrent and reordered updates.

## The problem it solves

The main problem is **concurrent editing of one shared document**.

Imagine two collaborators editing the same document while connected from different browsers. Their changes may overlap or reach the server in a different order from the order in which they were made. A simple implementation that replaces the entire document whenever an update arrives can overwrite another user's valid changes.

Text_Editoro addresses this with **Yjs**, a CRDT (Conflict-free Replicated Data Type) framework. Yjs represents document changes as updates that can be merged. When replicas receive the necessary updates, they converge on a consistent document state without relying on a simple last-write-wins replacement of the entire document.

The application also addresses related collaboration needs:

| Common challenge | How Text_Editoro addresses it |
|---|---|
| Collaborators overwrite each other's edits | Yjs CRDT updates merge concurrent document changes. |
| Users cannot see who else is editing | Awareness data displays collaborator presence and cursor information. |
| Sharing document copies creates confusion | Users can share a document URL and collaborate in the same workspace. |
| A temporary connection loss interrupts editing | `y-indexeddb` persists local Yjs state in the browser for offline continuity. |
| Users need to recover an earlier document state | The application stores versioned document snapshots and provides history/restore functionality. |
| The application needs durable document storage | PostgreSQL stores document metadata and binary Yjs snapshots. |

## How the application works

1. **Sign in or register.** A user authenticates through the React application. The backend uses password hashing and JWT-based authentication.
2. **Create or open a document.** The dashboard lets the user access documents. The document API handles document operations and sharing.
3. **Join the collaboration session.** The browser opens a WebSocket connection for the selected document. The server authenticates the connection and checks access.
4. **Synchronize document state.** The client and server exchange Yjs synchronization messages so the client receives the document state it is missing.
5. **Edit collaboratively.** ProseMirror provides the rich-text editing interface. `y-prosemirror` connects the editor's document model to Yjs.
6. **Distribute updates.** Yjs updates travel through the WebSocket connection. The server applies updates to its in-memory document and broadcasts them to other connected clients for that document.
7. **Display presence.** Yjs Awareness carries collaborator presence and cursor information to connected clients on the same server instance.
8. **Persist changes.** The server saves document state to PostgreSQL and creates versioned snapshots for document history.
9. **Handle temporary disconnections.** `y-indexeddb` keeps local document state in the browser. When connectivity returns, Yjs can synchronize the local state with the server.

---

## System architecture

```text
Text_Editoro/
├── Frontend — React Client
│   ├── React Application
│   │   ├── Authentication pages
│   │   ├── Document dashboard
│   │   ├── Editor page
│   │   └── Sharing and history interfaces
│   ├── ProseMirror Rich-Text Editor
│   ├── Yjs Client
│   │   ├── y-prosemirror — editor synchronization
│   │   ├── y-websocket — real-time transport
│   │   └── y-indexeddb — offline persistence
│   └── Presence and Remote Cursors
│       └── Yjs Awareness
│
├── Communication
│   ├── HTTP / REST
│   │   └── Express REST API
│   └── WebSocket
│       ├── Yjs synchronization
│       └── Presence and awareness
│
├── Backend — Node.js Server
│   ├── Express REST API
│   │   ├── Authentication routes
│   │   ├── Document routes
│   │   └── JWT authentication
│   ├── WebSocket Collaboration Handler
│   │   ├── Connection authentication
│   │   ├── Access control
│   │   ├── Message handling
│   │   └── Heartbeat and rate limiting
│   └── Yjs Document Manager
│       ├── In-memory Y.Doc instances
│       ├── Synchronization state
│       ├── Local client broadcasting
│       └── Snapshot scheduling
│
└── Persistence and Scaling
    ├── PostgreSQL
    │   ├── Users
    │   ├── Documents and permissions
    │   ├── Binary Yjs snapshots
    │   └── Versioned history snapshots
    └── Redis Pub/Sub — Optional
        ├── Document update relay
        └── Cross-instance update propagation
```

### Architecture overview

**Frontend — React**

The client provides the authentication pages, document dashboard, editor page, formatting toolbar, sharing modal, collaborator presence, connection status, and version-history interface.

**Editor and collaboration layer — ProseMirror + Yjs**

ProseMirror manages structured rich-text editing. `y-prosemirror` binds the editor document to Yjs, while `y-websocket` provides the client-side WebSocket integration. `y-indexeddb` stores local Yjs data in the browser.

**Backend — Node.js + Express + WebSocket**

Express exposes the REST API for authentication and document operations. The WebSocket handler manages collaboration connections, authentication, message handling, and connection lifecycle. `DocManager` loads and maintains active Yjs documents, distributes updates, and coordinates persistence.

**Database — PostgreSQL**

PostgreSQL stores user and document information, document permissions, binary Yjs document snapshots, and versioned snapshots.

**Optional scaling layer — Redis Pub/Sub**

When `REDIS_URL` is configured, Redis pub/sub relays document updates between server instances. Redis is used as a message relay; it is not the durable document database. The current Redis relay handles document updates, not cross-instance awareness/cursor presence.

### Collaboration data flow

```text
Collaborative editing session
├── 1. Collaborator A
│   ├── Open a document in the React client
│   └── Connect to /ws/doc/:docId with a JWT
│
├── 2. Node.js / WebSocket Server
│   ├── Authenticate the JWT
│   ├── Check the user's document role
│   ├── Reject viewer edits when required
│   └── Add the client to the Yjs document session
│
├── 3. Yjs Document Manager
│   ├── Load the saved Yjs snapshot from PostgreSQL if needed
│   ├── Maintain the in-memory Y.Doc
│   └── Send sync step 1 and step 2 to Collaborator A
│
├── 4. PostgreSQL
│   ├── Return the stored Yjs snapshot
│   └── Persist updated and versioned snapshots later
│
├── 5. Initial synchronization
│   └── Collaborator A receives the current shared document state
│
├── 6. Editing update
│   ├── Collaborator A sends a binary Yjs update
│   ├── WebSocket server forwards the update to DocManager
│   ├── DocManager applies the update to the shared Y.Doc
│   └── DocManager broadcasts the update to local clients
│
├── 7. Cross-instance relay — Optional
│   └── Redis pub/sub distributes document updates to other server instances
│
├── 8. Collaborator B
│   ├── Receive the Yjs update
│   ├── Apply it to the local Y.Doc
│   └── Render the converged ProseMirror document state
│
└── 9. Persistence
    ├── Schedule a debounced PostgreSQL snapshot
    ├── Save versioned history for changed content
    └── Restore the state after reconnect or server reload
```

---

## Key features

- **Real-time collaborative editing:** Multiple authenticated users can edit the same document.
- **CRDT-based synchronization:** Yjs merges concurrent document updates and helps replicas converge.
- **Rich-text editing:** ProseMirror provides structured editing and formatting functionality.
- **Live collaborator presence:** Awareness data supports collaborator indicators and remote cursor information.
- **Offline continuity:** `y-indexeddb` persists local Yjs state in the browser and supports synchronization after reconnection.
- **Per-user undo and redo:** Collaborative undo/redo is integrated with Yjs so a user's undo manager tracks that user's changes.
- **Document sharing:** Users can share a document URL; the application implements link-based access behaviour.
- **Document history:** Versioned snapshots can be viewed and restored through the history interface.
- **Markdown export:** The current document can be exported as a Markdown file.
- **Connection status:** The interface communicates connected, reconnecting, and offline states.
- **Backend security controls:** JWT authentication, password hashing, HTTP security headers, API rate limiting, and WebSocket message throttling.
- **Automated tests:** Server tests cover document synchronization, multi-client convergence, authentication, and update-ordering scenarios.

## Technology stack

| Layer | Technology | Role in the project |
|---|---|---|
| Frontend | React 18, JavaScript, JSX | Builds the browser application and UI. |
| Frontend tooling | Vite | Runs the development server and builds the client. |
| Rich-text editor | ProseMirror | Provides the structured document editing model. |
| Editor collaboration binding | `y-prosemirror` | Connects ProseMirror with Yjs. |
| CRDT | Yjs | Represents and merges collaborative document updates. |
| WebSocket client | `y-websocket` | Connects the client to the collaboration server. |
| Awareness | `y-protocols` | Encodes synchronization and awareness protocol messages. |
| Offline persistence | `y-indexeddb` | Stores local Yjs document state in IndexedDB. |
| Backend | Node.js, Express.js | Implements REST endpoints and server-side application logic. |
| WebSocket server | `ws` | Handles real-time client connections and messages. |
| Database | PostgreSQL, `pg` | Stores users, documents, permissions, and snapshots. |
| Authentication | JSON Web Tokens, `bcryptjs` | Handles signed tokens and password hashing. |
| Optional message relay | Redis, `ioredis` | Relays document updates between server instances. |
| Security middleware | Helmet, CORS, `express-rate-limit` | Adds HTTP security headers, cross-origin configuration, and rate limits. |
| Testing | Jest | Runs automated server and collaboration tests. |
| Local infrastructure | Docker Compose | Starts PostgreSQL and Redis for local development. |
| CI | GitHub Actions | Runs the server test suite on pushes and pull requests. |

---

## Project structure

```text
Text_Editoro/
├── .github/
│   └── workflows/
│       └── ci.yml                 # GitHub Actions server-test workflow
├── client/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── components/
│       │   ├── ConnectionStatus.jsx
│       │   ├── HistoryPanel.jsx
│       │   ├── PresenceBar.jsx
│       │   ├── ShareModal.jsx
│       │   └── Toolbar.jsx
│       ├── context/
│       │   └── AuthContext.jsx
│       ├── editor/
│       │   ├── Editor.jsx
│       │   ├── exportMarkdown.js
│       │   ├── plugins.js
│       │   └── schema.js
│       ├── hooks/
│       │   ├── useCollabDoc.js
│       │   └── useRoute.js
│       ├── pages/
│       │   ├── AuthPage.jsx
│       │   ├── Dashboard.jsx
│       │   └── EditorPage.jsx
│       ├── styles/
│       │   └── global.css
│       └── theme.js
├── server/
│   ├── .env.example
│   ├── package.json
│   ├── jest.config.js
│   └── src/
│       ├── index.js
│       ├── api/
│       │   ├── auth.js
│       │   └── documents.js
│       ├── auth/
│       │   ├── jwt.js
│       │   └── middleware.js
│       ├── db/
│       │   ├── documents.js
│       │   ├── migrate.js
│       │   └── pool.js
│       ├── ws/
│       │   └── wsHandler.js
│       ├── yjs/
│       │   └── DocManager.js
│       └── __tests__/
│           ├── phase1.test.js
│           ├── phase2.test.js
│           ├── phase5-auth.test.js
│           └── phase7-chaos.test.js
├── docs/
│   ├── architecture.md
│   ├── chaos-test-results.md
│   └── design-rationale.md
├── docker-compose.yml
└── README.md
```

---

## Getting started

### Prerequisites

- Node.js 18 or later.
- npm.
- Docker Desktop with Docker Compose, or a locally installed PostgreSQL instance.
- Git.

### 1. Clone the repository

```bash
git clone https://github.com/Antriksh55/Text_Editoro.git
cd Text_Editoro
```

### 2. Start PostgreSQL and Redis

From the project root, run:

```bash
docker compose up -d
```

The Compose configuration starts:

- PostgreSQL 16 on port `5432`.
- Redis 7 on port `6379`.

Redis is optional for a single-server development setup. PostgreSQL is required.

### 3. Configure the backend environment

Create a `.env` file inside the `server/` directory by copying the example:

**macOS / Linux**

```bash
cp server/.env.example server/.env
```

**Windows PowerShell**

```powershell
Copy-Item server/.env.example server/.env
```

The example configuration is:

```env
PORT=3001
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/collab_editor
JWT_SECRET=change_me_to_a_long_random_string_in_production
CLIENT_ORIGIN=http://localhost:5173
NODE_ENV=development

# Uncomment to enable Redis pub/sub for horizontal scaling
# REDIS_URL=redis://localhost:6379
```

For local development, the values above match the included Docker Compose PostgreSQL configuration. Before using the application outside local development, replace `JWT_SECRET` with a long, randomly generated secret and use appropriately secured database credentials. Do not commit your `.env` file.

### 4. Install backend dependencies

```bash
cd server
npm install
```

### 5. Run database migrations

From the `server/` directory:

```bash
npm run db:migrate
```

### 6. Start the backend server

Still inside `server/`:

```bash
npm run dev
```

The backend runs at:

```text
http://localhost:3001
```

### 7. Install and start the frontend

Open a second terminal at the project root:

```bash
cd client
npm install
npm run dev
```

Vite serves the frontend at:

```text
http://localhost:5173
```

Open that address in your browser to use the application.

---

## Running the tests

The server test suite uses Jest.

From the project root:

```bash
cd server
npm test
```

The test files are organized by test scenario:

| Test file | Focus |
|---|---|
| `phase1.test.js` | Basic synchronization and persistence-related behaviour. |
| `phase2.test.js` | Multi-client CRDT convergence. |
| `phase5-auth.test.js` | Authentication and JWT security scenarios. |
| `phase7-chaos.test.js` | Concurrent clients, duplicate updates, and reordered updates. |

The repository's CI workflow installs server dependencies and runs the server test suite on pushes and pull requests targeting `main` or `master`. The workflow supplies test environment variables; its comments state that the tests mock the database, so a live PostgreSQL service is not required by that CI job.

---

## Collaboration and synchronization design

### Why Yjs and CRDTs?

A collaborative editor must account for updates that are created independently by different users. If the application simply replaces the stored document with the latest full text received, one collaborator's edit can overwrite another's.

Yjs uses CRDT data structures to represent changes in a way that supports merging. The application sends Yjs synchronization updates between clients and the server. When replicas have received the updates they need, they can converge on the same document state.

### Why WebSockets?

HTTP request-response communication is useful for ordinary application operations, but continuous collaboration requires updates to travel in both directions while users are editing. WebSockets provide a persistent, bidirectional communication channel between the browser and server.

### Why IndexedDB?

A browser can temporarily lose network connectivity. `y-indexeddb` persists the local Yjs document state in browser storage, helping retain local edits while disconnected. When the connection is restored, Yjs synchronization can reconcile local and server state.

### Why PostgreSQL?

The application needs durable storage for user accounts, document metadata, permissions, and document snapshots. PostgreSQL stores the binary Yjs document state as well as versioned snapshots used by the history feature.

### Why Redis?

Each Node.js server instance maintains its own in-memory Yjs documents. When Redis is configured, pub/sub relays document updates between instances so clients connected to different instances can receive document changes. Redis is optional and is not used as the permanent document store.

---

## Current limitations

This project demonstrates collaborative application engineering and is not represented as a fully production-hardened document service. The repository documents the following limitations:

- **JWT lifecycle:** Tokens have a seven-day expiry and there is no refresh-token or revocation mechanism. A previously issued token can remain valid until expiry, including after logout or a permission change.
- **Email verification:** Registration does not currently verify ownership of the supplied email address.
- **Redis awareness relay:** Redis pub/sub relays document updates, but awareness/cursor presence is currently local to each server instance. Collaborators connected to different instances will not receive cross-instance cursor presence through Redis.
- **Snapshot restoration:** Snapshot restoration applies a full Yjs update. Very large documents or long histories may need further optimization.
- **Mobile experience:** The mobile layout is functional but is not yet fully optimized for touch-based editing.

## Future improvements

Potential next steps include:

- Add short-lived access tokens and refresh-token rotation, with token revocation.
- Add email verification and account recovery.
- Relay Yjs awareness updates across server instances.
- Improve snapshot compaction, restoration, and large-document performance.
- Add broader load and reliability testing.
- Improve the mobile editing experience.
- Add more detailed operational monitoring and structured logging.

---

## What this project demonstrates

Text_Editoro is not only a rich-text editor UI. It brings together several important areas of software engineering:

- **Frontend engineering:** React, component-based UI, editor integration, and application state.
- **Backend engineering:** Express APIs, authentication, access checks, and persistence.
- **Real-time systems:** WebSocket connections and bidirectional message handling.
- **Distributed data:** CRDT-based synchronization and concurrent update merging.
- **Offline-first behaviour:** Browser persistence and reconnection synchronization.
- **Database design:** PostgreSQL-backed document data and version snapshots.
- **Scalability concepts:** Optional Redis pub/sub for cross-instance document-update delivery.
- **Quality engineering:** Automated tests for authentication and collaboration scenarios.

The project was built to understand how a shared editing application can coordinate multiple users, preserve work during temporary disconnections, and keep collaborative document state consistent.

---

## Repository

**GitHub:** [Antriksh55/Text_Editoro](https://github.com/Antriksh55/Text_Editoro)
