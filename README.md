# FlipLogin — Secure Login & Admin Dashboard

A Node.js/Express web application demonstrating a hardened login flow and a
protected admin/landing dashboard. Built as a **team of 2** (each member
receives the same team mark — add your names below).

> **Team members**
> - Member 1: _Your Name_
> - Member 2: _Your Name_

---

## Features at a glance

- Username/email + password login
- Two-factor authentication (TOTP — works with Google Authenticator, Authy, etc.)
- bcrypt password hashing (salted, cost factor 12)
- Password strength enforcement (min length, complexity, common-password blocklist)
- Account lockout after repeated failed attempts
- Email-based password recovery (single-use, time-limited tokens)
- New-device sign-in notifications via email
- Defenses against SQL injection, XSS, and CSRF
- Session hardening, security headers, and rate limiting

---

## Quick start

```bash
# 1. Install dependencies
npm install

# 2. Create your environment file
copy .env.example .env      # Windows
# cp .env.example .env      # macOS/Linux

# 3. (Recommended) set a strong session secret in .env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

# 4. Run the app
npm start
```

Then open http://localhost:3000

By default the app runs in **dev mode** for notifications: emails are
printed to the server console (no external accounts required). Wire in real
SMTP credentials via `.env` when you're ready.

### Default admin (dev convenience)

On first run a seed admin is created and its TOTP secret is printed to the
console. Add that secret to your authenticator app, then sign in with:

- Username: `admin`
- Password: `Admin!Passw0rd2024` (change via `.env`)

Set `SEED_ADMIN=false` in `.env` to disable seeding.

---

## How each security requirement is met

| Requirement | Where | How |
| --- | --- | --- |
| **Username & password** | `routes/auth.js`, `views/login.ejs` | Login accepts username *or* email plus a password. |
| **Hashed passwords** | `services/security.js` | `bcrypt` with cost factor 12. Plaintext is never stored. |
| **Minimum password length / strength** | `services/security.js` (`validatePasswordStrength`) | ≥10 chars, upper+lower+digit+symbol, common-password blocklist. |
| **Two-factor authentication** | `services/twofa.js`, `routes/auth.js` | TOTP via `speakeasy`; QR provisioning via `qrcode`; verified at setup and on every login. |
| **Lockout after ≥3 failed attempts** | `routes/auth.js` (`registerFailedAttempt`) | Failed attempts counted per account; locked for `LOCK_DURATION_MINUTES` after `MAX_FAILED_ATTEMPTS`. Also IP rate-limited. |
| **Password recovery** | `routes/auth.js` (`/forgot`, `/reset`) | Emailed single-use token; only its SHA-256 hash is stored; expires after `RESET_TOKEN_TTL_MINUTES`. |
| **New-device login notification** | `services/notifications.js` | Device fingerprint (hashed IP+UA); unknown device triggers an email notification. |
| **SQL injection protection** | `db/repository.js` | All queries use `better-sqlite3` prepared statements with bound parameters. No string concatenation. |
| **XSS protection** | EJS templates + `server.js` | EJS auto-escapes `<%= %>`; strict Content-Security-Policy via Helmet; input sanitization in `middleware/validate.js`; `httpOnly` cookies. |
| **CSRF protection** | `middleware/csrf.js` | Synchronizer-token pattern; per-session token required on all state-changing requests; `SameSite=Lax` cookie. |

### Extra hardening

- **Security headers** via Helmet (CSP, `X-Content-Type-Options`, `X-Frame-Options`/`frameAncestors: none`, HSTS in production).
- **Rate limiting** globally and specifically on login and password-reset endpoints (`express-rate-limit`).
- **Session hardening**: `httpOnly`, `SameSite=Lax`, `secure` in production, 30-minute rolling idle timeout, session ID regenerated on login to prevent session fixation.
- **Timing-safe comparisons** for tokens/CSRF (`crypto.timingSafeEqual`).
- **Username enumeration resistance**: uniform responses and a dummy hash comparison on unknown users; password reset always returns the same message.
- **No stack traces leaked**: central error handler renders a generic page.

---

## Project structure

```
sdp4/
├─ server.js               # App entry: middleware, security headers, routes
├─ config.js               # Central config from environment variables
├─ .env.example            # Copy to .env
├─ db/
│  ├─ index.js             # SQLite connection + schema
│  ├─ repository.js        # Parameterized data-access layer
│  └─ seed.js              # Seed admin (dev)
├─ services/
│  ├─ security.js          # Hashing, password rules, tokens, fingerprints
│  ├─ twofa.js             # TOTP secret + QR + verification
│  ├─ mailer.js            # Email (SMTP or dev console)
│  └─ notifications.js     # New-device alerts
├─ middleware/
│  ├─ auth.js              # requireAuth / requireAdmin / redirectIfAuthed
│  ├─ csrf.js              # CSRF token issue + verify
│  └─ validate.js          # Input validation & sanitization
├─ routes/
│  ├─ auth.js              # register, 2FA setup, login (+2FA), forgot/reset, logout
│  └─ dashboard.js         # protected dashboard
├─ views/                  # EJS templates (auto-escaped output)
└─ public/css/styles.css   # Styling
```

---

## Try the security features

1. **Register** a new account → scan the QR code with an authenticator app → confirm the code.
2. **Sign in** with your password, then enter the 6-digit 2FA code.
3. **Trigger lockout**: enter a wrong password 3 times → account locks for 15 minutes.
4. **Password recovery**: go to *Forgot password* → the reset link is printed to the console (dev mode) → set a new password.
5. **New-device alert**: sign in from a different browser/IP → a "new device" email is printed to the console.

---

## Production notes

This is a teaching/demo project. Before any real deployment you should:

- Serve over HTTPS and set `NODE_ENV=production` (enables secure cookies + HSTS).
- Use a strong, secret `SESSION_SECRET` and real SMTP credentials.
- Replace the small common-password list with a real breached-password check (e.g. HaveIBeenPwned k-anonymity API).
- Add TOTP recovery/backup codes and consider re-prompting 2FA on new devices.
- Add monitoring/alerting and consider a WAF in front of the app.

## License

MIT
