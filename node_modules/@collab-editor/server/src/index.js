require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');

const { attachWebSocketServer } = require('./ws/wsHandler');
const authRouter = require('./api/auth');
const documentsRouter = require('./api/documents');

const PORT = parseInt(process.env.PORT ?? '3001', 10);

const app = express();

// ── Security & parsing ────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  credentials: true,
}));
app.use(express.json());

// ── Routes ────────────────────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/documents', documentsRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString() });
});

// ── Global error handler ──────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ── HTTP + WebSocket server ───────────────────────────────────────────────
const httpServer = http.createServer(app);
attachWebSocketServer(httpServer);

httpServer.listen(PORT, () => {
  console.log(`[server] Listening on http://localhost:${PORT}`);
  console.log(`[server] WebSocket: ws://localhost:${PORT}/ws/doc/:docId`);
});

// ── Graceful shutdown ─────────────────────────────────────────────────────
process.on('SIGTERM', () => {
  httpServer.close(() => {
    console.log('[server] Shut down cleanly');
    process.exit(0);
  });
});
process.on('SIGINT', () => {
  httpServer.close(() => {
    console.log('[server] Shut down cleanly');
    process.exit(0);
  });
});

module.exports = { app, httpServer };
