'use strict';

const config = require('../config');
const security = require('../services/security');
const twofa = require('../services/twofa');
const { UserRepo } = require('./repository');

/**
 * Seed a default admin account on first run (dev convenience only).
 * The admin is created with 2FA already enabled; the TOTP secret is printed
 * to the console so you can add it to an authenticator app.
 */
async function seedAdmin() {
  if (!config.seedAdmin.enabled) return;

  const existing = UserRepo.getByUsername(config.seedAdmin.username);
  if (existing) return;

  const passwordHash = await security.hashPassword(config.seedAdmin.password);
  const secret = twofa.generateSecret(config.seedAdmin.username);

  UserRepo.create({
    username: config.seedAdmin.username,
    email: config.seedAdmin.email,
    passwordHash,
    role: 'admin',
    totpSecret: secret.base32,
    totpEnabled: 1,
  });

  console.log('\n================= [SEED ADMIN CREATED] =================');
  console.log(`Username: ${config.seedAdmin.username}`);
  console.log(`Password: ${config.seedAdmin.password}`);
  console.log('Add this TOTP secret to your authenticator app (base32):');
  console.log(`  ${secret.base32}`);
  console.log('Or use otpauth URL:');
  console.log(`  ${secret.otpauth_url}`);
  console.log('=======================================================\n');
}

module.exports = { seedAdmin };
