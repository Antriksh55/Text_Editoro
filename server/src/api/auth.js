const { Router } = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../db/pool');
const { signToken } = require('../auth/jwt');
const { requireAuth } = require('../auth/middleware');

const router = Router();

// ── Colour allocation ──────────────────────────────────────────────────────
// The 20 curated colours. Order here doesn't matter — we always pick randomly
// from whichever ones haven't been used yet, so position ≠ colour.
const CURATED_PALETTE = [
  '#E53935', // red
  '#43A047', // green
  '#FDD835', // yellow
  '#1E88E5', // blue
  '#FB8C00', // orange
  '#8E24AA', // purple
  '#00ACC1', // cyan
  '#D81B60', // magenta
  '#C0CA33', // lime
  '#F06292', // pink
  '#00897B', // teal
  '#7986CB', // lavender
  '#6D4C41', // brown
  '#BCAAA4', // beige
  '#AD1457', // maroon
  '#66BB6A', // mint
  '#827717', // olive
  '#FF7043', // coral
  '#283593', // navy
  '#757575', // grey
];

/**
 * Pick a random colour that no current user has.
 *
 * Strategy:
 *   1. Load all colours already in the users table.
 *   2. Try the 20 curated colours first — pick randomly from the unused ones.
 *   3. If all 20 are taken, generate a unique HSL colour by walking the hue
 *      wheel in 13° steps (gives 27 extra stops before repeating) and picking
 *      the first hue whose derived hex isn't within 15° of any existing colour.
 */
async function pickDistinctColor() {
  const { rows } = await pool.query('SELECT color FROM users');
  const taken = new Set(rows.map(r => (r.color || '').toLowerCase()));

  // 1. Try curated palette
  const available = CURATED_PALETTE.filter(c => !taken.has(c.toLowerCase()));
  if (available.length > 0) {
    return available[Math.floor(Math.random() * available.length)];
  }

  // 2. Generate beyond the 20 — unique HSL colours spaced far apart
  // Convert each taken hex to a hue value for proximity checking
  function hexToHue(hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max === min) return 0;
    const d = max - min;
    let h = max === r ? (g - b) / d + (g < b ? 6 : 0)
           : max === g ? (b - r) / d + 2
           :             (r - g) / d + 4;
    return (h / 6) * 360;
  }

  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const a = s * Math.min(l, 1 - l);
    const f = n => {
      const k = (n + h / 30) % 12;
      const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(255 * c).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }

  const takenHues = [...taken].filter(h => h.startsWith('#')).map(hexToHue);

  // Walk hue wheel; start at a random offset so it isn't always the same
  const startOffset = Math.floor(Math.random() * 360);
  for (let i = 0; i < 360; i += 13) {
    const hue = (startOffset + i) % 360;
    // Keep saturation/lightness in a pleasing range
    const sat = 60 + (i % 3) * 10;   // 60, 70, or 80 %
    const lit = 40 + (i % 2) * 10;   // 40 or 50 %
    const hex = hslToHex(hue, sat, lit);
    if (!taken.has(hex.toLowerCase()) &&
        takenHues.every(th => Math.min(Math.abs(th - hue), 360 - Math.abs(th - hue)) > 15)) {
      return hex;
    }
  }

  // Absolute fallback: random hex (extremely unlikely to be needed)
  return `#${Math.floor(Math.random() * 0xFFFFFF).toString(16).padStart(6, '0')}`;
}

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
  const color = await pickDistinctColor();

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
router.get('/me', requireAuth, async (req, res) => {
  // Always return DB-fresh user data so color/displayName changes are reflected
  // even if the token was issued before the last profile update.
  const result = await pool.query(
    `SELECT id, email, display_name AS "displayName", color
     FROM users WHERE id = $1`,
    [req.user.sub],
  );
  if (!result.rows[0]) return res.status(404).json({ error: 'User not found' });
  res.json({ user: result.rows[0] });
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
