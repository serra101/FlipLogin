'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');

const config = require('../config');
const security = require('../services/security');
const twofa = require('../services/twofa');
const { sendMail } = require('../services/mailer');
const { notifyNewDeviceLogin } = require('../services/notifications');
const validate = require('../middleware/validate');
const { redirectIfAuthed } = require('../middleware/auth');
const { UserRepo, LoginEventRepo, DeviceRepo, ResetRepo } = require('../db/repository');

const router = express.Router();

// Rate limiters — a second layer of brute-force protection on top of the
// per-account lockout. Limits by IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many login attempts from this IP. Please try again later.',
});

const forgotLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many password reset requests. Please try again later.',
});

function clientIp(req) {
  return req.ip || req.connection?.remoteAddress || '';
}

function isLocked(user) {
  return user.locked_until && user.locked_until > Date.now();
}

/**
 * Progressive enhancement: the front-end (public/js/fliplogin.js) submits auth
 * forms via fetch so it can play the "fume" reaction before navigating.
 * Those requests set X-Requested-With: fetch (and Accept: application/json),
 * so we answer with JSON. Plain form posts (JS disabled, or the e2e harness)
 * keep the classic server-rendered redirect flow.
 */
function wantsJson(req) {
  return (
    req.get('x-requested-with') === 'fetch' ||
    (req.get('accept') || '').includes('application/json')
  );
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------
router.get('/register', redirectIfAuthed, (req, res) => {
  res.render('register', { title: 'Create account', errors: [], values: {} });
});

router.post('/register', redirectIfAuthed, async (req, res, next) => {
  try {
    const username = validate.sanitizeString(req.body.username, 32);
    const email = validate.sanitizeString(req.body.email, 254).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const confirm = typeof req.body.confirm === 'string' ? req.body.confirm : '';

    const errors = [];
    if (!validate.isValidUsername(username)) {
      errors.push('Username must be 3-32 characters (letters, numbers, . _ -).');
    }
    if (!validate.isValidEmail(email)) errors.push('Please enter a valid email address.');

    const strength = security.validatePasswordStrength(password);
    if (!strength.ok) errors.push(...strength.errors);
    if (password !== confirm) errors.push('Passwords do not match.');

    if (!errors.length) {
      if (UserRepo.getByUsername(username)) errors.push('That username is already taken.');
      else if (UserRepo.getByEmail(email)) errors.push('That email is already registered.');
    }

    if (errors.length) {
      if (wantsJson(req)) return res.status(400).json({ ok: false, errors });
      return res.status(400).render('register', {
        title: 'Create account',
        errors,
        values: { username, email },
      });
    }

    const passwordHash = await security.hashPassword(password);

    // Generate a TOTP secret now; the user confirms it on the 2FA setup page.
    const secret = twofa.generateSecret(username);

    const user = UserRepo.create({
      username,
      email,
      passwordHash,
      totpSecret: secret.base32,
      totpEnabled: 0,
    });

    // Stash setup state and send the user to confirm 2FA.
    req.session.pending2faSetupUserId = user.id;
    if (wantsJson(req)) return res.json({ ok: true, next: '/2fa/setup' });
    return res.redirect('/2fa/setup');
  } catch (err) {
    return next(err);
  }
});

// ---------------------------------------------------------------------------
// 2FA setup (after registration) — user scans QR and confirms a code
// ---------------------------------------------------------------------------
router.get('/2fa/setup', async (req, res, next) => {
  try {
    const userId = req.session.pending2faSetupUserId;
    if (!userId) return res.redirect('/login');
    const user = UserRepo.getById(userId);
    if (!user) return res.redirect('/register');

    const otpauthUrl = require('speakeasy').otpauthURL({
      secret: user.totp_secret,
      label: `${config.appName} (${user.username})`,
      issuer: config.appName,
      encoding: 'base32',
    });
    const qr = await twofa.qrDataUrl(otpauthUrl);

    res.render('twofa-setup', {
      title: 'Set up two-factor authentication',
      qr,
      secret: user.totp_secret,
      errors: [],
    });
  } catch (err) {
    next(err);
  }
});

router.post('/2fa/setup', async (req, res, next) => {
  try {
    const userId = req.session.pending2faSetupUserId;
    if (!userId) return res.redirect('/login');
    const user = UserRepo.getById(userId);
    if (!user) return res.redirect('/register');

    const token = validate.sanitizeString(req.body.token, 10);
    if (!validate.isValidTotp(token) || !twofa.verifyToken(user.totp_secret, token)) {
      if (wantsJson(req)) {
        return res.status(400).json({
          ok: false,
          errors: ['That code was invalid or expired. Please try again.'],
        });
      }
      const otpauthUrl = require('speakeasy').otpauthURL({
        secret: user.totp_secret,
        label: `${config.appName} (${user.username})`,
        issuer: config.appName,
        encoding: 'base32',
      });
      const qr = await twofa.qrDataUrl(otpauthUrl);
      return res.status(400).render('twofa-setup', {
        title: 'Set up two-factor authentication',
        qr,
        secret: user.totp_secret,
        errors: ['That code was invalid or expired. Please try again.'],
      });
    }

    UserRepo.setTotp(user.id, user.totp_secret, true);
    delete req.session.pending2faSetupUserId;

    req.session.flash = 'Two-factor authentication is enabled. Please sign in.';
    if (wantsJson(req)) return res.json({ ok: true, next: '/login' });
    res.redirect('/login');
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Login — step 1: username + password
// ---------------------------------------------------------------------------
router.get('/login', redirectIfAuthed, (req, res) => {
  const flash = req.session.flash;
  delete req.session.flash;
  res.render('login', { title: 'Sign in', errors: [], values: {}, flash });
});

router.post('/login', redirectIfAuthed, loginLimiter, async (req, res, next) => {
  try {
    const identifier = validate.sanitizeString(req.body.identifier, 254);
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    const genericError = 'Invalid credentials, or your account is temporarily locked.';
    const user = UserRepo.getByUsernameOrEmail(identifier);

    // Always run a hash comparison to reduce username-enumeration timing leaks.
    if (!user) {
      await security.verifyPassword(password, '$2a$12$0000000000000000000000000000000000000000000000000000');
      if (wantsJson(req)) return res.status(401).json({ ok: false, errors: [genericError] });
      return res.status(401).render('login', {
        title: 'Sign in',
        errors: [genericError],
        values: { identifier },
        flash: null,
      });
    }

    if (isLocked(user)) {
      LoginEventRepo.add({
        userId: user.id, success: false, ip: clientIp(req),
        userAgent: req.get('user-agent'), reason: 'account_locked',
      });
      const lockedMsg = `Account locked. Try again after ${new Date(user.locked_until).toLocaleTimeString()}.`;
      if (wantsJson(req)) return res.status(423).json({ ok: false, locked: true, errors: [lockedMsg] });
      return res.status(423).render('login', {
        title: 'Sign in',
        errors: [lockedMsg],
        values: { identifier },
        flash: null,
      });
    }

    const passwordOk = await security.verifyPassword(password, user.password_hash);
    if (!passwordOk) {
      registerFailedAttempt(req, user);
      if (wantsJson(req)) return res.status(401).json({ ok: false, errors: [genericError] });
      return res.status(401).render('login', {
        title: 'Sign in',
        errors: [genericError],
        values: { identifier },
        flash: null,
      });
    }

    // Password correct. If 2FA is enabled, move to the 2FA step; the session
    // is NOT authenticated yet.
    if (user.totp_enabled) {
      req.session.pending2fa = { userId: user.id, at: Date.now() };
      if (wantsJson(req)) return res.json({ ok: true, stage: '2fa', next: '/login/2fa' });
      return res.redirect('/login/2fa');
    }

    // No 2FA configured (shouldn't normally happen) — complete login.
    return completeLogin(req, res, user);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Login — step 2: 2FA verification
// ---------------------------------------------------------------------------
router.get('/login/2fa', (req, res) => {
  if (!req.session.pending2fa) return res.redirect('/login');
  res.render('login-2fa', { title: 'Two-factor verification', errors: [] });
});

router.post('/login/2fa', loginLimiter, async (req, res, next) => {
  try {
    const pending = req.session.pending2fa;
    if (!pending) {
      if (wantsJson(req)) return res.status(401).json({ ok: false, errors: ['Session expired.'], next: '/login' });
      return res.redirect('/login');
    }

    // 2FA step must be completed within 5 minutes.
    if (Date.now() - pending.at > 5 * 60 * 1000) {
      delete req.session.pending2fa;
      if (wantsJson(req)) return res.status(401).json({ ok: false, errors: ['Verification timed out.'], next: '/login' });
      return res.redirect('/login');
    }

    const user = UserRepo.getById(pending.userId);
    if (!user) {
      delete req.session.pending2fa;
      if (wantsJson(req)) return res.status(401).json({ ok: false, errors: ['Session expired.'], next: '/login' });
      return res.redirect('/login');
    }

    if (isLocked(user)) {
      delete req.session.pending2fa;
      if (wantsJson(req)) return res.status(423).json({ ok: false, locked: true, errors: ['Account locked. Please try again later.'], next: '/login' });
      return res.status(423).render('login', {
        title: 'Sign in', errors: ['Account locked. Please try again later.'],
        values: {}, flash: null,
      });
    }

    const token = validate.sanitizeString(req.body.token, 10);
    if (!validate.isValidTotp(token) || !twofa.verifyToken(user.totp_secret, token)) {
      registerFailedAttempt(req, user);
      // If the failed attempt locked the account, bounce to login.
      const refreshed = UserRepo.getById(user.id);
      if (isLocked(refreshed)) {
        delete req.session.pending2fa;
        if (wantsJson(req)) return res.status(423).json({ ok: false, locked: true, errors: ['Too many failed attempts. Account locked temporarily.'], next: '/login' });
        return res.status(423).render('login', {
          title: 'Sign in', errors: ['Too many failed attempts. Account locked temporarily.'],
          values: {}, flash: null,
        });
      }
      if (wantsJson(req)) return res.status(401).json({ ok: false, errors: ['Invalid authentication code.'] });
      return res.status(401).render('login-2fa', {
        title: 'Two-factor verification',
        errors: ['Invalid authentication code.'],
      });
    }

    delete req.session.pending2fa;
    return completeLogin(req, res, user);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Logout
// ---------------------------------------------------------------------------
router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('sid');
    res.redirect('/login');
  });
});

// ---------------------------------------------------------------------------
// Password recovery — request a reset link
// ---------------------------------------------------------------------------
router.get('/forgot', (req, res) => {
  res.render('forgot', { title: 'Reset your password', sent: false, errors: [] });
});

router.post('/forgot', forgotLimiter, async (req, res, next) => {
  try {
    const email = validate.sanitizeString(req.body.email, 254).toLowerCase();

    // Always respond the same way to avoid revealing which emails exist.
    const respondOk = () => {
      if (wantsJson(req)) return res.json({ ok: true, sent: true });
      return res.render('forgot', { title: 'Reset your password', sent: true, errors: [] });
    };

    if (!validate.isValidEmail(email)) return respondOk();

    const user = UserRepo.getByEmail(email);
    if (!user) return respondOk();

    // Invalidate any prior tokens, then issue a fresh single-use token.
    ResetRepo.invalidateAllForUser(user.id);
    const rawToken = security.generateToken(32);
    const tokenHash = security.hashToken(rawToken);
    const expiresAt = Date.now() + config.security.resetTokenTtlMinutes * 60 * 1000;
    ResetRepo.create({ userId: user.id, tokenHash, expiresAt });

    const resetUrl = `${config.appUrl}/reset?token=${rawToken}`;
    await sendMail({
      to: user.email,
      subject: `Reset your ${config.appName} password`,
      text: [
        `Hi ${user.username},`,
        '',
        'We received a request to reset your password. Use the link below',
        `(valid for ${config.security.resetTokenTtlMinutes} minutes):`,
        '',
        resetUrl,
        '',
        'If you did not request this, you can safely ignore this email.',
      ].join('\n'),
    });

    return respondOk();
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Password recovery — set a new password
// ---------------------------------------------------------------------------
router.get('/reset', (req, res) => {
  const token = validate.sanitizeString(req.query.token, 128);
  const record = token ? ResetRepo.findByHash(security.hashToken(token)) : null;
  const valid = record && !record.used && record.expires_at > Date.now();

  res.render('reset', {
    title: 'Choose a new password',
    token,
    valid: Boolean(valid),
    errors: [],
  });
});

router.post('/reset', async (req, res, next) => {
  try {
    const token = validate.sanitizeString(req.body.token, 128);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const confirm = typeof req.body.confirm === 'string' ? req.body.confirm : '';

    const record = token ? ResetRepo.findByHash(security.hashToken(token)) : null;
    const valid = record && !record.used && record.expires_at > Date.now();

    if (!valid) {
      const msg = 'This reset link is invalid or has expired. Please request a new one.';
      if (wantsJson(req)) return res.status(400).json({ ok: false, invalid: true, errors: [msg] });
      return res.status(400).render('reset', {
        title: 'Choose a new password',
        token,
        valid: false,
        errors: [msg],
      });
    }

    const errors = [];
    const strength = security.validatePasswordStrength(password);
    if (!strength.ok) errors.push(...strength.errors);
    if (password !== confirm) errors.push('Passwords do not match.');

    if (errors.length) {
      if (wantsJson(req)) return res.status(400).json({ ok: false, errors });
      return res.status(400).render('reset', {
        title: 'Choose a new password', token, valid: true, errors,
      });
    }

    const passwordHash = await security.hashPassword(password);
    UserRepo.updatePassword(record.user_id, passwordHash);
    ResetRepo.markUsed(record.id);
    // Reset lockout state so the user can sign in immediately.
    UserRepo.setFailedAttempts(record.user_id, 0, null);

    req.session.flash = 'Your password has been updated. Please sign in.';
    if (wantsJson(req)) return res.json({ ok: true, next: '/login' });
    return res.redirect('/login');
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function registerFailedAttempt(req, user) {
  const attempts = (user.failed_attempts || 0) + 1;
  let lockedUntil = null;
  let reason = 'bad_password';

  if (attempts >= config.security.maxFailedAttempts) {
    lockedUntil = Date.now() + config.security.lockDurationMinutes * 60 * 1000;
    reason = 'locked_out';
  }
  UserRepo.setFailedAttempts(user.id, attempts, lockedUntil);
  LoginEventRepo.add({
    userId: user.id, success: false, ip: clientIp(req),
    userAgent: req.get('user-agent'), reason,
  });
}

function completeLogin(req, res, user) {
  // Clear lockout counters on success.
  UserRepo.setFailedAttempts(user.id, 0, null);

  const ip = clientIp(req);
  const userAgent = req.get('user-agent') || '';
  const dHash = security.deviceHash(ip, userAgent);

  // New device detection + notification.
  const existing = DeviceRepo.find(user.id, dHash);
  if (existing) {
    DeviceRepo.touch(existing.id, ip);
  } else {
    DeviceRepo.add({ userId: user.id, deviceHash: dHash, ip, userAgent });
    // Don't await — notification must not block or break login.
    notifyNewDeviceLogin(user, { ip, userAgent, when: Date.now() }).catch((e) =>
      console.error('[notify] failed:', e.message)
    );
  }

  LoginEventRepo.add({ userId: user.id, success: true, ip, userAgent, reason: 'login' });

  const asJson = wantsJson(req);

  // Prevent session fixation: regenerate the session on privilege change.
  req.session.regenerate((err) => {
    if (err) {
      console.error('session regenerate failed', err);
    }
    req.session.userId = user.id;
    req.session.username = user.username;
    req.session.role = user.role;
    const dest = req.session.returnTo || '/dashboard';
    delete req.session.returnTo;
    if (asJson) return res.json({ ok: true, granted: true, next: dest });
    res.redirect(dest);
  });
}

module.exports = router;
