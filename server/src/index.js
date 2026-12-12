require('dotenv').config();
const express   = require('express');
const http      = require('http');
const cors      = require('cors');
const helmet    = require('helmet');
const rateLimit = require('express-rate-limit');
const { pool }  = require('./db/pool');

const { attachWebSocketServer } = require('./ws/wsHandler');
const authRouter      = require('./api/auth');
const documentsRouter = require('./api/documents');

// ── Environment ────────────────────────────────────────────────────────
const PORT     = process.env.PORT || 3001;
const NODE_ENV = process.env.NODE_ENV || 'development';
const isDev    = NODE_ENV === 'development';

// CLIENT_URL is required in production; fall back to localhost for dev only
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

// ── App ────────────────────────────────────────────────────────────────
const app = express();

app.set('trust proxy', 1); // Required on Render (sits behind a proxy)

// ── Security ───────────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));

app.use(cors({
  origin: CLIENT_URL,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
}));

app.use(express.json());

// ── Rate limiting ──────────────────────────────────────────────────────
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
app.use('/api/auth',      authLimiter, authRouter);
app.use('/api/documents', apiLimiter,  documentsRouter);

// Health check — used by Render and monitoring
app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ── Global error handler ───────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ── HTTP + WebSocket server ────────────────────────────────────────────
const httpServer = http.createServer(app);
const wss        = attachWebSocketServer(httpServer);

httpServer.listen(PORT, () => {
  console.log('='.repeat(50));
  console.log(`Server started`);
  console.log(`Port:     ${PORT}`);
  console.log(`NODE_ENV: ${NODE_ENV}`);
  console.log(`Client:   ${CLIENT_URL}`);
  console.log('='.repeat(50));
});

// ── Database connectivity check on startup ─────────────────────────────
pool.query('SELECT 1')
  .then(() => console.log('Database connected ✓'))
  .catch(err => console.error('Database connection failed:', err.message));

// ── Graceful shutdown ──────────────────────────────────────────────────
function shutdown(signal) {
  console.log(`\n[shutdown] ${signal} received — shutting down gracefully...`);

  // Stop accepting new WebSocket connections
  wss.close(() => console.log('[shutdown] WebSocket server closed'));

  // Stop accepting new HTTP connections
  httpServer.close(async () => {
    console.log('[shutdown] HTTP server closed');

    // Close Postgres pool
    try {
      await pool.end();
      console.log('[shutdown] Database pool closed');
    } catch (err) {
      console.error('[shutdown] Error closing DB pool:', err.message);
    }

    process.exit(0);
  });

  // Force exit after 10s if graceful shutdown hangs
  setTimeout(() => {
    console.error('[shutdown] Forced exit after timeout');
    process.exit(1);
  }, 10_000);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

module.exports = { app, httpServer };
