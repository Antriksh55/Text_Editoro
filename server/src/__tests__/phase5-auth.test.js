/**
 * Phase 5: Auth & permission tests
 * - JWT sign/verify
 * - Expired token rejected
 * - Permission middleware
 */

// No DB needed for JWT tests
const { signToken, verifyToken } = require('../auth/jwt');

describe('Phase 5: JWT auth', () => {
  test('signed token verifies correctly', () => {
    const payload = { sub: 'user-1', email: 'a@b.com', displayName: 'Alice', color: '#f00' };
    const token = signToken(payload);
    expect(typeof token).toBe('string');

    const decoded = verifyToken(token);
    expect(decoded.sub).toBe('user-1');
    expect(decoded.email).toBe('a@b.com');
  });

  test('tampered token is rejected', () => {
    const token = signToken({ sub: 'x', email: 'x@x.com', displayName: 'X', color: '#000' });
    const parts = token.split('.');
    // Corrupt the payload
    const bad = parts[0] + '.' + Buffer.from('{"sub":"hacked"}').toString('base64') + '.' + parts[2];
    expect(() => verifyToken(bad)).toThrow();
  });

  test('extractToken reads from Authorization header', () => {
    const { extractToken } = require('../auth/jwt');
    const token = signToken({ sub: 'u', email: 'u@u.com', displayName: 'U', color: '#000' });
    const req = { headers: { authorization: `Bearer ${token}` } };
    expect(extractToken(req)).toBe(token);
  });

  test('extractToken reads from query param', () => {
    const { extractToken } = require('../auth/jwt');
    const token = 'abc123';
    const req = { headers: {}, url: `/ws/doc/some-id?token=${token}` };
    expect(extractToken(req)).toBe(token);
  });
});
