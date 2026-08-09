'use strict';

// Requires a fully authenticated session (password + 2FA complete).
function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  req.session.returnTo = req.originalUrl;
  return res.redirect('/login');
}

// Requires an admin role.
function requireAdmin(req, res, next) {
  if (req.session && req.session.userId && req.session.role === 'admin') return next();
  return res.status(403).render('error', {
    title: 'Forbidden',
    message: 'You do not have permission to view this page.',
  });
}

// Redirect already-authenticated users away from login/register pages.
function redirectIfAuthed(req, res, next) {
  if (req.session && req.session.userId) return res.redirect('/dashboard');
  return next();
}

module.exports = { requireAuth, requireAdmin, redirectIfAuthed };
