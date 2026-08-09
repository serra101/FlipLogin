'use strict';

/*
 * End-to-end flow test (no external test framework).
 * Spawns the server, then walks through the full auth lifecycle using a
 * simple cookie jar and CSRF-token extraction. Prints PASS/FAIL per step.
 */

const cp = require('child_process');
const speakeasy = require('speakeasy');

const BASE = 'http://localhost:3000';
let cookie = '';
let passed = 0;
let failed = 0;

function check(name, ok) {
  if (ok) { passed++; console.log(`  PASS: ${name}`); }
  else { failed++; console.log(`  FAIL: ${name}`); }
}

function saveCookies(res) {
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const c of set) {
    const pair = c.split(';')[0];
    // keep the "sid" cookie
    if (pair.startsWith('sid=')) cookie = pair;
  }
}

async function get(path) {
  const res = await fetch(BASE + path, {
    redirect: 'manual',
    headers: cookie ? { cookie } : {},
  });
  saveCookies(res);
  const body = await res.text();
  return { res, body };
}

async function post(path, form) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {}),
    },
    body: new URLSearchParams(form).toString(),
  });
  saveCookies(res);
  const body = await res.text();
  return { res, body };
}

function csrfFrom(html) {
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  return m ? m[1] : null;
}

function secretFrom(html) {
  const m = html.match(/<code>([A-Z2-7]+)<\/code>/);
  return m ? m[1] : null;
}

async function run() {
  const user = `tester_${Date.now()}`;
  const email = `${user}@example.com`;
  const password = 'Str0ng!Passw0rd';

  // 1. Load register page, grab CSRF
  let r = await get('/register');
  const regCsrf = csrfFrom(r.body);
  check('register page returns CSRF token', !!regCsrf);

  // 2. Register (should redirect to /2fa/setup)
  r = await post('/register', {
    _csrf: regCsrf, username: user, email, password, confirm: password,
  });
  check('register redirects to 2FA setup', r.res.status === 302 && r.res.headers.get('location') === '/2fa/setup');

  // 3. Load 2FA setup, extract secret
  r = await get('/2fa/setup');
  const secret = secretFrom(r.body);
  const setupCsrf = csrfFrom(r.body);
  check('2FA setup shows secret + CSRF', !!secret && !!setupCsrf);

  // 4. Confirm 2FA with a valid TOTP
  let token = speakeasy.totp({ secret, encoding: 'base32' });
  r = await post('/2fa/setup', { _csrf: setupCsrf, token });
  check('2FA setup confirms and redirects to login', r.res.status === 302 && r.res.headers.get('location') === '/login');

  // 5. Login step 1 (password)
  r = await get('/login');
  let loginCsrf = csrfFrom(r.body);
  r = await post('/login', { _csrf: loginCsrf, identifier: user, password });
  check('password step redirects to /login/2fa', r.res.status === 302 && r.res.headers.get('location') === '/login/2fa');

  // 6. Login step 2 (2FA)
  r = await get('/login/2fa');
  const twoFaCsrf = csrfFrom(r.body);
  token = speakeasy.totp({ secret, encoding: 'base32' });
  r = await post('/login/2fa', { _csrf: twoFaCsrf, token });
  check('2FA step completes login -> /dashboard', r.res.status === 302 && r.res.headers.get('location') === '/dashboard');

  // 7. Dashboard is now accessible
  r = await get('/dashboard');
  check('dashboard loads when authenticated (200)', r.res.status === 200 && r.body.includes('Welcome'));

  // 8. Logout
  const dashCsrf = csrfFrom(r.body);
  r = await post('/logout', { _csrf: dashCsrf });
  check('logout redirects to /login', r.res.status === 302);

  // 9. Lockout after 3 bad passwords (fresh session)
  cookie = '';
  r = await get('/login');
  for (let i = 0; i < 3; i++) {
    loginCsrf = csrfFrom(r.body);
    r = await post('/login', { _csrf: loginCsrf, identifier: user, password: 'wrong-pass!' });
    r = await get('/login');
  }
  // Next attempt with correct password should be blocked (423 locked)
  loginCsrf = csrfFrom(r.body);
  r = await post('/login', { _csrf: loginCsrf, identifier: user, password });
  check('account locked after 3 failed attempts (423)', r.res.status === 423);

  // 10. CSRF rejection
  cookie = '';
  r = await post('/login', { identifier: 'x', password: 'y' });
  check('missing CSRF token is rejected (403)', r.res.status === 403);

  console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
  return failed === 0;
}

// ---- Boot server, run tests, tear down ----
const server = cp.spawn('node', ['server.js'], { cwd: process.cwd() });
server.stdout.on('data', () => {});
server.stderr.on('data', (d) => process.stderr.write(d));

setTimeout(async () => {
  let ok = false;
  try {
    ok = await run();
  } catch (e) {
    console.error('TEST HARNESS ERROR:', e);
  } finally {
    server.kill();
    setTimeout(() => process.exit(ok ? 0 : 1), 400);
  }
}, 2500);
