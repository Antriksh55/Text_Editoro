require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const { attachWebSocketServer } = require('./ws/wsHandler');
const { attachNotifyServer } = require('./ws/notifyHandler');
const authRouter = require('./api/auth');
const documentsRouter = require('./api/documents');
const notificationsRouter = require('./api/notifications');
const roomsRouter = require('./api/rooms');

const PORT = parseInt(process.env.PORT ?? '3001', 10);
const app = express();

// ── Security & parsing ─────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  credentials: true,
}));
app.use(express.json());

// ── Rate limiting ──────────────────────────────────────────────────────
const isDev = (process.env.NODE_ENV ?? 'development') === 'development';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isDev ? 500 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isDev,
  message: { error: 'Too many requests, please try again later.' },
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: isDev ? 2000 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isDev,
  message: { error: 'Too many requests, please try again later.' },
});

// ── Routes ─────────────────────────────────────────────────────────────
app.use('/api/auth', authLimiter, authRouter);
app.use('/api/documents', apiLimiter, documentsRouter);
app.use('/api/notifications', apiLimiter, notificationsRouter);
app.use('/api/rooms', apiLimiter, roomsRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString() });
});

// ── Global error handler ───────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ── HTTP + WebSocket servers ───────────────────────────────────────────
const httpServer = http.createServer(app);

// Doc collaboration WebSocket (/ws/doc/:docId)
attachWebSocketServer(httpServer);
// Notification push WebSocket (/ws/notify) — must be after wsHandler so
// the upgrade event listener added here fires first (checked by path prefix)
attachNotifyServer(httpServer);

httpServer.listen(PORT, () => {
  console.log(`[server] Listening on http://localhost:${PORT}`);
  console.log(`[server] WebSocket: ws://localhost:${PORT}/ws/doc/:docId`);
  console.log(`[server] Notify WS: ws://localhost:${PORT}/ws/notify`);
});

process.on('SIGTERM', () => httpServer.close(() => process.exit(0)));
process.on('SIGINT',  () => httpServer.close(() => process.exit(0)));

module.exports = { app, httpServer };
