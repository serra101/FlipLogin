'use strict';

const nodemailer = require('nodemailer');
const config = require('../config');

let transporterPromise = null;

/**
 * Lazily create a transporter.
 * - If SMTP_HOST is configured, use real SMTP.
 * - Otherwise fall back to a "dev" transport that prints messages to the
 *   console so the app runs with zero email configuration.
 */
async function getTransporter() {
  if (transporterPromise) return transporterPromise;

  if (config.mail.host) {
    transporterPromise = Promise.resolve(
      nodemailer.createTransport({
        host: config.mail.host,
        port: config.mail.port,
        secure: config.mail.secure,
        auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
      })
    );
  } else {
    // jsonTransport just returns the message; we log it ourselves.
    transporterPromise = Promise.resolve(
      nodemailer.createTransport({ jsonTransport: true })
    );
  }
  return transporterPromise;
}

async function sendMail({ to, subject, text, html }) {
  const transporter = await getTransporter();
  const message = { from: config.mail.from, to, subject, text, html };

  const info = await transporter.sendMail(message);

  if (!config.mail.host) {
    // Dev mode: surface the email in the server console.
    console.log('\n==================== [DEV EMAIL] ====================');
    console.log(`To:      ${to}`);
    console.log(`Subject: ${subject}`);
    console.log('---------------------------------------------------');
    console.log(text || '(no text body)');
    console.log('====================================================\n');
  }
  return info;
}

module.exports = { sendMail };
