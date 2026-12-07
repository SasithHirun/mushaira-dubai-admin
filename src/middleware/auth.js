const jwt = require('jsonwebtoken');

const COOKIE_NAME = 'mushaira_admin_token';

function getSecret() {
  return process.env.JWT_SECRET || 'mushaira-dubai-gallery-admin-secret-2026';
}

function isSecureRequest(req) {
  if (!req) return process.env.NODE_ENV === 'production';
  if (req.secure) return true;
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function signToken(admin) {
  return jwt.sign(
    {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role || 'admin'
    },
    getSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
  );
}

function extractToken(req) {
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  try {
    req.admin = jwt.verify(token, getSecret());
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

function setAuthCookie(res, token, req) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    maxAge: 12 * 60 * 60 * 1000
  });
}

function clearAuthCookie(res, req) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req)
  });
}

module.exports = {
  COOKIE_NAME,
  signToken,
  requireAuth,
  setAuthCookie,
  clearAuthCookie
};
