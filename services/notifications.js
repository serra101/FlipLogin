'use strict';

const { sendMail } = require('./mailer');
const config = require('../config');

function formatWhen(ts) {
  return new Date(ts).toISOString();
}

/**
 * Notify a user that their account was accessed from a new device.
 * Sends an email notification.
 */
async function notifyNewDeviceLogin(user, { ip, userAgent, when }) {
  const subject = `New device sign-in to your ${config.appName} account`;
  const text = [
    `Hi ${user.username},`,
    '',
    'We noticed a sign-in from a device we did not recognize:',
    '',
    `  Time:       ${formatWhen(when)}`,
    `  IP address: ${ip || 'unknown'}`,
    `  Device:     ${userAgent || 'unknown'}`,
    '',
    'If this was you, no action is needed.',
    'If you do NOT recognize this activity, reset your password immediately',
    `at ${config.appUrl}/forgot and review your account security.`,
    '',
    `— The ${config.appName} Security Team`,
  ].join('\n');

  const tasks = [sendMail({ to: user.email, subject, text })];

  // Notifications should never break the login flow.
  const results = await Promise.allSettled(tasks);
  results
    .filter((r) => r.status === 'rejected')
    .forEach((r) => console.error('[notify] delivery failed:', r.reason));
}

module.exports = { notifyNewDeviceLogin };
