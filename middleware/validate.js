'use strict';

/**
 * Lightweight input validation & sanitization helpers.
 *
 * XSS note: our EJS templates escape output by default (<%= %>), which is
 * the primary XSS defense. These helpers add defense-in-depth by trimming
 * and constraining inputs at the boundary.
 */

function sanitizeString(value, maxLen = 254) {
  if (typeof value !== 'string') return '';
  // Strip control characters and trim, then cap the length.
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOTP_RE = /^[0-9]{6}$/;

function isValidUsername(v) {
  return USERNAME_RE.test(v);
}
function isValidEmail(v) {
  return EMAIL_RE.test(v) && v.length <= 254;
}
function isValidTotp(v) {
  return TOTP_RE.test(String(v || '').replace(/\s+/g, ''));
}

module.exports = {
  sanitizeString,
  isValidUsername,
  isValidEmail,
  isValidTotp,
};
