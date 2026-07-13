const { verifyToken, extractToken } = require('./jwt');

/** Require valid JWT — attaches req.user */
function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    req.user = verifyToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/** Attach user if token present, don't require it */
function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      req.user = verifyToken(token);
    } catch {
      // proceed unauthenticated
    }
  }
  next();
}

module.exports = { requireAuth, optionalAuth };
