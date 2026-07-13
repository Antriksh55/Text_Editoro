const { Router } = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../db/pool');
const { signToken } = require('../auth/jwt');
const { requireAuth } = require('../auth/middleware');

const router = Router();

// Curated palette — assigned randomly at registration
const USER_COLORS = [
  '#C0392B', '#2980B9', '#27AE60', '#8E44AD',
  '#E67E22', '#16A085', '#D35400', '#1A5276',
];

/** POST /api/auth/register */
router.post('/register', async (req, res) => {
  const { email, password, displayName } = req.body;

  if (!email || !password || !displayName) {
    return res.status(400).json({ error: 'email, password, and displayName are required' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
  if (existing.rowCount > 0) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];

  const result = await pool.query(
    `INSERT INTO users (email, password_hash, display_name, color)
     VALUES ($1, $2, $3, $4)
     RETURNING id, email, display_name AS "displayName", color`,
    [email.toLowerCase(), passwordHash, displayName, color],
  );
  const user = result.rows[0];

  const token = signToken({ sub: user.id, email: user.email, displayName: user.displayName, color: user.color });
  res.status(201).json({ token, user });
});

/** POST /api/auth/login */
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  const result = await pool.query(
    `SELECT id, email, password_hash, display_name AS "displayName", color
     FROM users WHERE email = $1`,
    [email.toLowerCase()],
  );
  const user = result.rows[0];
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

  const token = signToken({ sub: user.id, email: user.email, displayName: user.displayName, color: user.color });
  const { password_hash, ...safeUser } = user;
  res.json({ token, user: safeUser });
});

/** GET /api/auth/me */
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/** GET /api/auth/lookup?email=... — find user by email for invite flow */
router.get('/lookup', requireAuth, async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ error: 'email is required' });
  const result = await pool.query(
    `SELECT id, email, display_name AS "displayName", color FROM users WHERE email = $1`,
    [email.toLowerCase()],
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'User not found' });
  res.json({ user: result.rows[0] });
});

module.exports = router;
