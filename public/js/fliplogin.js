'use strict';

/* =====================================================================
   FlipLogin front-end choreography
   - A lightweight canvas "fume" particle system layered behind the UI.
   - Progressive enhancement: auth forms submit via fetch so we can play
     a reaction (red recoil on deny, green exhale + iris on grant) before
     navigating. With JS off, forms post normally and the server renders.
   - Honors prefers-reduced-motion.
   ===================================================================== */

(function () {
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------
     Particle fume field
     ------------------------------------------------------------------ */
  var canvas = document.getElementById('fume-canvas');
  var ctx = canvas ? canvas.getContext('2d') : null;
  var particles = [];
  var W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Current emission color (rgb triplet). Idle = amber.
  var emit = { r: 233, g: 161, b: 59 };
  var ambient = true; // slow idle embers

  function resize() {
    if (!canvas) return;
    W = canvas.width = Math.floor(window.innerWidth * dpr);
    H = canvas.height = Math.floor(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';
  }

  function spawn(x, y, count, opts) {
    opts = opts || {};
    for (var i = 0; i < count; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * (opts.spread || 60) * dpr,
        y: y + (Math.random() - 0.5) * 20 * dpr,
        vx: (Math.random() - 0.5) * (opts.vx || 0.6) * dpr,
        vy: (-(Math.random() * (opts.vy || 1.4) + 0.3)) * dpr,
        life: 1,
        decay: 0.006 + Math.random() * (opts.decay || 0.012),
        size: (opts.size || 26) * (0.5 + Math.random()) * dpr,
        r: opts.r, g: opts.g, b: opts.b
      });
    }
  }

  function burst(color, intensity) {
    // A plume rising from just below the panel center.
    var cx = W * 0.5, cy = H * 0.62;
    var panel = document.querySelector('.panel');
    if (panel) {
      var rect = panel.getBoundingClientRect();
      cx = (rect.left + rect.width / 2) * dpr;
      cy = (rect.top + rect.height * 0.62) * dpr;
    }
    var n = reduceMotion ? Math.floor(intensity * 0.3) : intensity;
    spawn(cx, cy, n, {
      r: color.r, g: color.g, b: color.b,
      spread: 120, vx: 1.6, vy: 3.4, size: 40, decay: 0.010
    });
  }

  function tick() {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    // Idle embers
    if (ambient && !reduceMotion && Math.random() < 0.25) {
      spawn(Math.random() * W, H * 0.72, 1, {
        r: emit.r, g: emit.g, b: emit.b,
        spread: W / dpr, vx: 0.3, vy: 0.7, size: 18, decay: 0.006
      });
    }

    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy -= 0.006 * dpr;      // buoyancy
      p.vx *= 0.99;
      p.life -= p.decay;
      if (p.life <= 0) { particles.splice(i, 1); continue; }

      var alpha = Math.max(0, p.life) * 0.42;
      var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
      var col = (p.r != null ? p.r : emit.r) + ',' + (p.g != null ? p.g : emit.g) + ',' + (p.b != null ? p.b : emit.b);
      g.addColorStop(0, 'rgba(' + col + ',' + alpha + ')');
      g.addColorStop(1, 'rgba(' + col + ',0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cap particle count for perf
    if (particles.length > 900) particles.splice(0, particles.length - 900);

    requestAnimationFrame(tick);
  }

  if (canvas && ctx) {
    resize();
    window.addEventListener('resize', resize);
    requestAnimationFrame(tick);
  }

  /* ------------------------------------------------------------------
     Reaction orchestration
     ------------------------------------------------------------------ */
  var body = document.body;

  function setState(state) {
    body.classList.remove('state-deny', 'state-grant');
    if (state === 'deny') { body.classList.add('state-deny'); emit = { r: 255, g: 77, b: 77 }; }
    else if (state === 'grant') { body.classList.add('state-grant'); emit = { r: 53, g: 210, b: 154 }; }
    else { emit = { r: 233, g: 161, b: 59 }; }
  }

  function flashReacting() {
    body.classList.add('reacting');
    setTimeout(function () { body.classList.remove('reacting'); }, 900);
  }

  function deny(panel) {
    setState('deny');
    flashReacting();
    if (panel) {
      panel.classList.remove('deny'); void panel.offsetWidth; panel.classList.add('deny');
    }
    burst({ r: 255, g: 77, b: 77 }, 90);
    if (window.navigator.vibrate && !reduceMotion) window.navigator.vibrate([40, 30, 40]);
    // Return to idle amber after the moment passes.
    setTimeout(function () { setState('idle'); }, 2200);
  }

  function grant(panel, next) {
    setState('grant');
    flashReacting();
    if (panel) {
      panel.classList.remove('grant'); void panel.offsetWidth; panel.classList.add('grant');
    }
    burst({ r: 53, g: 210, b: 154 }, 140);
    // secondary bloom for a joyful "release"
    setTimeout(function () { burst({ r: 120, g: 240, b: 190 }, 90); }, 160);
    if (window.navigator.vibrate && !reduceMotion) window.navigator.vibrate(60);

    var delay = reduceMotion ? 350 : 780;
    var iris = document.getElementById('iris');
    setTimeout(function () {
      if (iris) iris.classList.add('open');
      setTimeout(function () { window.location.assign(next || '/dashboard'); }, reduceMotion ? 250 : 640);
    }, delay);
  }

  /* ------------------------------------------------------------------
     Console (inline feedback) helpers
     ------------------------------------------------------------------ */
  function renderConsole(el, kind, messages) {
    if (!el) return;
    el.className = 'console ' + (kind === 'err' ? 'err' : 'ok');
    var tag = kind === 'err' ? 'Rejected' : 'Accepted';
    var items = (messages || []).map(function (m) { return '<li>' + escapeHtml(m) + '</li>'; }).join('');
    el.innerHTML = '<span class="tag">' + tag + '</span><ul>' + items + '</ul>';
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ------------------------------------------------------------------
     Hijack auth forms for AJAX + reaction
     ------------------------------------------------------------------ */
  var forms = document.querySelectorAll('form[data-flip]');
  Array.prototype.forEach.call(forms, function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var panel = form.closest('.panel');
      var cons = form.querySelector('[data-console]') || document.querySelector('[data-console]');
      var btn = form.querySelector('.act');
      var mode = form.getAttribute('data-flip'); // 'grant-capable' | 'stage'

      if (btn) { btn.setAttribute('disabled', 'disabled'); }

      var token = form.querySelector('input[name="_csrf"]');
      var bodyData = new URLSearchParams(new FormData(form)).toString();

      fetch(form.action, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Requested-With': 'fetch',
          'Accept': 'application/json',
          'X-CSRF-Token': token ? token.value : ''
        },
        body: bodyData,
        credentials: 'same-origin'
      }).then(function (res) {
        return res.json().then(function (data) { return { status: res.status, data: data }; });
      }).then(function (r) {
        var data = r.data || {};
        if (data.ok && data.granted) {
          // Fully authenticated — the joyful path.
          grant(panel, data.next);
          return;
        }
        if (data.ok && data.next) {
          // A successful intermediate step (password ok → 2FA, register → setup).
          // Small positive pulse, then navigate.
          setState('grant');
          flashReacting();
          burst({ r: 53, g: 210, b: 154 }, 70);
          setTimeout(function () { window.location.assign(data.next); }, reduceMotion ? 200 : 520);
          return;
        }
        if (data.ok && data.sent) {
          // forgot-password acknowledgement
          setState('grant');
          renderConsole(cons, 'ok', ['Transmission sent. Check your inbox (or the server console in dev mode).']);
          if (btn) btn.removeAttribute('disabled');
          burst({ r: 53, g: 210, b: 154 }, 50);
          return;
        }
        // Denied.
        deny(panel);
        renderConsole(cons, 'err', data.errors && data.errors.length ? data.errors : ['Request rejected.']);
        if (btn) btn.removeAttribute('disabled');
        // If the server says the session is gone, bounce after showing the message.
        if (data.next) {
          setTimeout(function () { window.location.assign(data.next); }, 1800);
        }
      }).catch(function () {
        // Network / parsing failure — fall back to a normal submit.
        form.submit();
      });
    });
  });

  /* ------------------------------------------------------------------
     Showcase — a single rotating feature line. For each item, in order:
       1. the title types in, character by character (blinking caret)
       2. its one-liner description fades in beneath it
       3. it holds so the reader can absorb it
       4. the description fades out
       5. the title backspaces away, character by character
       6. the next item begins — looping forever
     The full list lives in the HTML (works with JS off / screen readers).
     Reduced-motion users get a calm cross-fade with no typing/backspacing.
     ------------------------------------------------------------------ */
  function initShowcase(root) {
    var source = root.querySelector('[data-showcase-source]');
    var stage = root.querySelector('[data-showcase-stage]');
    if (!source || !stage) return;

    var items = Array.prototype.slice.call(source.querySelectorAll('li')).map(function (li) {
      return { title: li.getAttribute('data-title') || '', line: li.textContent.trim() };
    });
    if (!items.length) return;

    var titleEl = stage.querySelector('[data-sc-title]');
    var lineEl = stage.querySelector('[data-sc-line]');
    var caret = stage.querySelector('.sc-caret');

    // Hide the source list once JS takes over; reveal the animated stage.
    source.setAttribute('hidden', 'hidden');
    stage.classList.add('live');

    // Timing (ms).
    var TYPE = 55;        // per character while typing the title
    var BACK = 34;        // per character while backspacing the title
    var LINE_FADE = 450;  // fade duration for the one-liner
    var HOLD = 2200;      // how long the full line stays on screen
    var BETWEEN = 420;    // pause after backspacing before next title

    function setCaret(on) {
      if (!caret) return;
      caret.style.opacity = on ? '' : '0';
      caret.classList.toggle('steady', !on);
    }

    // Reduced motion: simple cross-fade of the whole item, no typing.
    if (reduceMotion) {
      var idx = 0;
      if (caret) caret.style.display = 'none';
      function showCalm() {
        var it = items[idx];
        titleEl.textContent = it.title;
        lineEl.textContent = it.line;
        stage.classList.add('shown');
        setTimeout(function () {
          stage.classList.remove('shown');
          setTimeout(function () {
            idx = (idx + 1) % items.length;
            showCalm();
          }, LINE_FADE);
        }, HOLD);
      }
      showCalm();
      return;
    }

    function typeTitle(text, done) {
      var i = 0;
      caret.classList.add('blinking');
      (function step() {
        titleEl.textContent = text.slice(0, i);
        i++;
        if (i <= text.length) {
          setTimeout(step, TYPE + Math.random() * TYPE * 0.5);
        } else {
          caret.classList.remove('blinking'); // solid while "resting"
          if (done) done();
        }
      })();
    }

    function backspaceTitle(done) {
      var text = titleEl.textContent;
      var i = text.length;
      caret.classList.remove('blinking');
      (function step() {
        titleEl.textContent = text.slice(0, i);
        i--;
        if (i >= 0) {
          setTimeout(step, BACK + Math.random() * BACK * 0.4);
        } else if (done) {
          done();
        }
      })();
    }

    function runItem(idx) {
      var it = items[idx];
      // 1. type the title
      typeTitle(it.title, function () {
        // 2. fade the one-liner in
        lineEl.textContent = it.line;
        lineEl.classList.add('visible');
        // 3. hold
        setTimeout(function () {
          // 4. fade the one-liner out
          lineEl.classList.remove('visible');
          setTimeout(function () {
            // 5. backspace the title away
            backspaceTitle(function () {
              // 6. brief pause, then next item (loop)
              setTimeout(function () {
                runItem((idx + 1) % items.length);
              }, BETWEEN);
            });
          }, LINE_FADE);
        }, HOLD);
      });
    }

    // Start when the showcase scrolls into view.
    var started = false;
    function start() {
      if (started) return;
      started = true;
      runItem(0);
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { start(); io.disconnect(); }
        });
      }, { threshold: 0.3 });
      io.observe(root);
    } else {
      start();
    }
  }

  var showcase = document.querySelector('[data-showcase]');
  if (showcase) initShowcase(showcase);


  // Landing "enter" buttons can trigger a gentle amber puff on hover.
  var enters = document.querySelectorAll('[data-puff]');
  Array.prototype.forEach.call(enters, function (el) {
    el.addEventListener('mouseenter', function () {
      if (reduceMotion) return;
      var rect = el.getBoundingClientRect();
      spawn((rect.left + rect.width / 2) * dpr, (rect.top + rect.height / 2) * dpr, 8, {
        r: emit.r, g: emit.g, b: emit.b, spread: 40, vx: 0.8, vy: 1.2, size: 20, decay: 0.02
      });
    });
  });
})();
