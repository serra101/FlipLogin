'use strict';

require('dotenv').config();

function bool(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
}

function int(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

const config = {
  env: process.env.NODE_ENV || 'development',
  port: int(process.env.PORT, 3000),
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  appName: process.env.APP_NAME || 'FlipLogin',
  sessionSecret: process.env.SESSION_SECRET || 'insecure-dev-secret-change-me',

  security: {
    maxFailedAttempts: int(process.env.MAX_FAILED_ATTEMPTS, 3),
    lockDurationMinutes: int(process.env.LOCK_DURATION_MINUTES, 15),
    minPasswordLength: int(process.env.MIN_PASSWORD_LENGTH, 10),
    resetTokenTtlMinutes: int(process.env.RESET_TOKEN_TTL_MINUTES, 30),
    bcryptRounds: 12,
  },

  mail: {
    host: process.env.SMTP_HOST || '',
    port: int(process.env.SMTP_PORT, 587),
    secure: bool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'SecureApp <no-reply@secureapp.local>',
  },

  seedAdmin: {
    enabled: bool(process.env.SEED_ADMIN, true),
    username: process.env.SEED_ADMIN_USERNAME || 'admin',
    email: process.env.SEED_ADMIN_EMAIL || 'admin@secureapp.local',
    password: process.env.SEED_ADMIN_PASSWORD || 'Admin!Passw0rd2024',
  },
};

config.isProd = config.env === 'production';

module.exports = config;
