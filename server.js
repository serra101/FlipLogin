'use strict';

const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const SqliteStore = require('better-sqlite3-session-store')(session);

const config = require('./config');
const db = require('./db');
const { seedAdmin } = require('./db/seed');
const csrf = require('./middleware/csrf');
const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');

const app = express();

// We sit behind a proxy in many deployments; trust it so req.ip and secure
// cookies work correctly. (1 = trust first hop.)
app.set('trust proxy', 1);

// ---- View engine ----
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ---- Security headers (Helmet) ----
// Sets a strict Content-Security-Policy (XSS mitigation), disables sniffing,
// enables HSTS in production, sets X-Frame-Options (clickjacking), etc.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // Self-hosted JS only (public/js/fliplogin.js). No inline, no third-party.
        scriptSrc: ["'self'"],
        // QR codes are inlined as data: URIs; images may also be local.
        imgSrc: ["'self'", 'data:'],
        // Local stylesheet + Google Fonts stylesheet.
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        // Google Fonts serves the woff2 files from fonts.gstatic.com.
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    hsts: config.isProd ? undefined : false,
  })
);

// ---- Global rate limit (basic DoS / abuse protection) ----
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// ---- Body parsing ----
// Limit body size to reduce abuse. urlencoded only (we render server-side).
app.use(express.urlencoded({ extended: false, limit: '32kb' }));

// ---- Static assets ----
app.use('/css', express.static(path.join(__dirname, 'public', 'css')));
app.use('/js', express.static(path.join(__dirname, 'public', 'js')));

// ---- Sessions (persisted in SQLite) ----
app.use(
  session({
    name: 'sid',
    store: new SqliteStore({
      client: db,
      expired: { clear: true, intervalMs: 15 * 60 * 1000 },
    }),
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true, // JS can't read the cookie (XSS mitigation)
      secure: config.isProd, // HTTPS-only in production
      sameSite: 'lax', // CSRF mitigation
      maxAge: 30 * 60 * 1000, // 30-minute idle timeout
    },
  })
);

// ---- CSRF protection (applied after session) ----
app.use(csrf.provideToken);
app.use(csrf.verifyToken);

// Expose session to all views (used by header/nav).
app.use((req, res, next) => {
  res.locals.session = req.session;
  next();
});

// Tag auth pages (login/register/2FA/forgot/reset) with a body class so they
// share the compact full-height layout that fits within one viewport.
const AUTH_PATHS = ['/login', '/register', '/2fa', '/forgot', '/reset'];
app.use((req, res, next) => {
  if (AUTH_PATHS.some((p) => req.path.startsWith(p))) {
    res.locals.bodyClass = 'page-auth';
  }
  next();
});

// ---- Routes ----
app.get('/', (req, res) => {
  res.render('index', { title: config.appName, bodyClass: 'page-landing' });
});

app.use('/', authRoutes);
app.use('/', dashboardRoutes);

// ---- 404 ----
app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Not found',
    message: 'The page you were looking for does not exist.',
  });
});

// ---- Error handler ----
// Never leak stack traces to the client.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(500).render('error', {
    title: 'Server error',
    message: 'Something went wrong. Please try again later.',
  });
});

// ---- Start ----
(async () => {
  try {
    await seedAdmin();
  } catch (e) {
    console.error('Seed failed:', e.message);
  }
  app.listen(config.port, () => {
    console.log(`\n${config.appName} running at ${config.appUrl}`);
    console.log(`Environment: ${config.env}`);
    if (!config.mail.host) console.log('Email: DEV mode (messages printed to console).');
    console.log('');
  });
})();
