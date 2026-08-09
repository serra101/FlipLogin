'use strict';

const crypto = require('crypto');

/**
 * Minimal, dependency-free CSRF protection using the synchronizer token
 * pattern. A per-session secret token is compared (in constant time)
 * against the token submitted with each state-changing request.
 *
 * We implement this directly because the popular `csurf` package is
 * deprecated; this keeps the protection explicit and auditable.
 */

function ensureToken(req) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return req.session.csrfToken;
}

function constantTimeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Exposes res.locals.csrfToken to every view and req.csrfToken().
function provideToken(req, res, next) {
  const token = ensureToken(req);
  res.locals.csrfToken = token;
  req.csrfToken = () => token;
  next();
}

// Rejects unsafe requests whose token is missing or does not match.
function verifyToken(req, res, next) {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) return next();

  const submitted =
    (req.body && req.body._csrf) ||
    req.headers['x-csrf-token'] ||
    req.headers['x-xsrf-token'];

  if (!submitted || !constantTimeEqual(submitted, req.session.csrfToken)) {
    return res.status(403).render('error', {
      title: 'Request blocked',
      message: 'Invalid or missing CSRF token. Please reload the page and try again.',
    });
  }
  return next();
}

module.exports = { provideToken, verifyToken };
