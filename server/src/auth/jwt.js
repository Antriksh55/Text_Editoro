const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';
const JWT_EXPIRES_IN = '7d';

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

/**
 * Extract token from:
 *   - Authorization: Bearer <token>
 *   - ?token= query param (for WebSocket connections)
 */
function extractToken(req) {
  const auth = req.headers?.authorization || req.headers?.Authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7);
  }
  if (req.url) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const t = url.searchParams.get('token');
      if (t) return t;
    } catch {
      // invalid url
    }
  }
  return null;
}

module.exports = { signToken, verifyToken, extractToken };
