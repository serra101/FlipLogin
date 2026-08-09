'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { UserRepo, LoginEventRepo, DeviceRepo } = require('../db/repository');

const router = express.Router();

router.get('/dashboard', requireAuth, (req, res) => {
  const user = UserRepo.getById(req.session.userId);
  if (!user) {
    return req.session.destroy(() => res.redirect('/login'));
  }

  const recentEvents = LoginEventRepo.recent(user.id, 10).map((e) => ({
    when: new Date(e.created_at).toLocaleString(),
    success: !!e.success,
    ip: e.ip,
    userAgent: e.user_agent,
    reason: e.reason,
  }));

  const devices = DeviceRepo.list(user.id).map((d) => ({
    ip: d.ip,
    userAgent: d.user_agent,
    firstSeen: new Date(d.first_seen_at).toLocaleString(),
    lastSeen: new Date(d.last_seen_at).toLocaleString(),
  }));

  res.render('dashboard', {
    title: 'Dashboard',
    user: {
      username: user.username,
      email: user.email,
      role: user.role,
      twofa: !!user.totp_enabled,
      createdAt: new Date(user.created_at).toLocaleString(),
    },
    recentEvents,
    devices,
    isAdmin: user.role === 'admin',
  });
});

module.exports = router;
