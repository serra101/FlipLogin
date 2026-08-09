'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config');

const { minPasswordLength, bcryptRounds } = config.security;

// A small blocklist of extremely common passwords. In production you would
// use a much larger list (e.g. the "Have I Been Pwned" k-anonymity API).
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', '12345678', '123456789',
  'qwerty123', 'letmein', 'welcome1', 'admin123', 'iloveyou',
  'changeme', 'p@ssw0rd', 'passw0rd', 'football', 'monkey123',
]);

/**
 * Validate password strength.
 * @returns {{ok: boolean, errors: string[]}}
 */
function validatePasswordStrength(password) {
  const errors = [];
  if (typeof password !== 'string' || password.length < minPasswordLength) {
    errors.push(`Password must be at least ${minPasswordLength} characters long.`);
  }
  if (!/[a-z]/.test(password)) errors.push('Password must contain a lowercase letter.');
  if (!/[A-Z]/.test(password)) errors.push('Password must contain an uppercase letter.');
  if (!/[0-9]/.test(password)) errors.push('Password must contain a number.');
  if (!/[^A-Za-z0-9]/.test(password)) errors.push('Password must contain a special character.');
  if (password && COMMON_PASSWORDS.has(password.toLowerCase())) {
    errors.push('That password is too common. Please choose a stronger one.');
  }
  return { ok: errors.length === 0, errors };
}

async function hashPassword(password) {
  return bcrypt.hash(password, bcryptRounds);
}

async function verifyPassword(password, hash) {
  if (!hash) return false;
  return bcrypt.compare(password, hash);
}

/**
 * Build a stable, privacy-preserving device fingerprint from the request.
 * We hash IP + user-agent so we never store raw identifiers as the key.
 */
function deviceHash(ip, userAgent) {
  return crypto
    .createHash('sha256')
    .update(`${ip || ''}|${userAgent || ''}`)
    .digest('hex');
}

/** Generate a cryptographically strong random token (raw value). */
function generateToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

/** Hash a token for at-rest storage (so a DB leak can't be used directly). */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** Constant-time string comparison to avoid timing attacks. */
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = {
  validatePasswordStrength,
  hashPassword,
  verifyPassword,
  deviceHash,
  generateToken,
  hashToken,
  safeEqual,
};
