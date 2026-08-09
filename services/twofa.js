'use strict';

const speakeasy = require('speakeasy');
const qrcode = require('qrcode');
const config = require('../config');

/** Create a new TOTP secret for a user. */
function generateSecret(username) {
  return speakeasy.generateSecret({
    length: 20,
    name: `${config.appName} (${username})`,
    issuer: config.appName,
  });
}

/** Build a data-URL QR image the user can scan with an authenticator app. */
async function qrDataUrl(otpauthUrl) {
  return qrcode.toDataURL(otpauthUrl);
}

/**
 * Verify a 6-digit TOTP token against the stored base32 secret.
 * `window: 1` allows for slight clock drift between server and device.
 */
function verifyToken(secretBase32, token) {
  if (!secretBase32 || !token) return false;
  return speakeasy.totp.verify({
    secret: secretBase32,
    encoding: 'base32',
    token: String(token).replace(/\s+/g, ''),
    window: 1,
  });
}

module.exports = { generateSecret, qrDataUrl, verifyToken };
