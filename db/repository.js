'use strict';

const db = require('./index');

const now = () => Date.now();

/**
 * All statements below use bound parameters (?), so user input is passed
 * as data, never as SQL. This is the primary defense against SQL injection.
 */

// ---- Users ----
const stmtInsertUser = db.prepare(`
  INSERT INTO users (username, email, password_hash, role, totp_secret, totp_enabled, created_at, updated_at)
  VALUES (@username, @email, @password_hash, @role, @totp_secret, @totp_enabled, @created_at, @updated_at)
`);

const stmtGetUserById = db.prepare('SELECT * FROM users WHERE id = ?');
const stmtGetUserByUsername = db.prepare('SELECT * FROM users WHERE username = ?');
const stmtGetUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
const stmtGetUserByUsernameOrEmail = db.prepare(
  'SELECT * FROM users WHERE username = ? OR email = ?'
);

const stmtUpdatePassword = db.prepare(
  'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?'
);
const stmtSetTotp = db.prepare(
  'UPDATE users SET totp_secret = ?, totp_enabled = ?, updated_at = ? WHERE id = ?'
);
const stmtSetFailedAttempts = db.prepare(
  'UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?'
);

const UserRepo = {
  create({ username, email, passwordHash, role = 'user', totpSecret = null, totpEnabled = 0 }) {
    const ts = now();
    const info = stmtInsertUser.run({
      username,
      email,
      password_hash: passwordHash,
      role,
      totp_secret: totpSecret,
      totp_enabled: totpEnabled,
      created_at: ts,
      updated_at: ts,
    });
    return UserRepo.getById(info.lastInsertRowid);
  },
  getById: (id) => stmtGetUserById.get(id),
  getByUsername: (username) => stmtGetUserByUsername.get(username),
  getByEmail: (email) => stmtGetUserByEmail.get(email),
  getByUsernameOrEmail: (identifier) => stmtGetUserByUsernameOrEmail.get(identifier, identifier),
  updatePassword: (id, passwordHash) => stmtUpdatePassword.run(passwordHash, now(), id),
  setTotp: (id, secret, enabled) => stmtSetTotp.run(secret, enabled ? 1 : 0, now(), id),
  setFailedAttempts: (id, attempts, lockedUntil) =>
    stmtSetFailedAttempts.run(attempts, lockedUntil, now(), id),
};

// ---- Login events ----
const stmtInsertLoginEvent = db.prepare(`
  INSERT INTO login_events (user_id, success, ip, user_agent, reason, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtRecentLoginEvents = db.prepare(`
  SELECT * FROM login_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
`);

const LoginEventRepo = {
  add: ({ userId, success, ip, userAgent, reason = null }) =>
    stmtInsertLoginEvent.run(userId, success ? 1 : 0, ip || null, userAgent || null, reason, now()),
  recent: (userId, limit = 10) => stmtRecentLoginEvents.all(userId, limit),
};

// ---- Known devices ----
const stmtGetDevice = db.prepare(
  'SELECT * FROM known_devices WHERE user_id = ? AND device_hash = ?'
);
const stmtInsertDevice = db.prepare(`
  INSERT INTO known_devices (user_id, device_hash, ip, user_agent, first_seen_at, last_seen_at)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const stmtTouchDevice = db.prepare(
  'UPDATE known_devices SET last_seen_at = ?, ip = ? WHERE id = ?'
);
const stmtListDevices = db.prepare(
  'SELECT * FROM known_devices WHERE user_id = ? ORDER BY last_seen_at DESC'
);

const DeviceRepo = {
  find: (userId, deviceHash) => stmtGetDevice.get(userId, deviceHash),
  add: ({ userId, deviceHash, ip, userAgent }) => {
    const ts = now();
    return stmtInsertDevice.run(userId, deviceHash, ip || null, userAgent || null, ts, ts);
  },
  touch: (id, ip) => stmtTouchDevice.run(now(), ip || null, id),
  list: (userId) => stmtListDevices.all(userId),
};

// ---- Password resets ----
const stmtInsertReset = db.prepare(`
  INSERT INTO password_resets (user_id, token_hash, expires_at, used, created_at)
  VALUES (?, ?, ?, 0, ?)
`);
const stmtGetResetByHash = db.prepare(
  'SELECT * FROM password_resets WHERE token_hash = ?'
);
const stmtMarkResetUsed = db.prepare('UPDATE password_resets SET used = 1 WHERE id = ?');
const stmtInvalidateUserResets = db.prepare(
  'UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0'
);

const ResetRepo = {
  create: ({ userId, tokenHash, expiresAt }) =>
    stmtInsertReset.run(userId, tokenHash, expiresAt, now()),
  findByHash: (tokenHash) => stmtGetResetByHash.get(tokenHash),
  markUsed: (id) => stmtMarkResetUsed.run(id),
  invalidateAllForUser: (userId) => stmtInvalidateUserResets.run(userId),
};

module.exports = { UserRepo, LoginEventRepo, DeviceRepo, ResetRepo };
