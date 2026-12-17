/* UPLVL landing (Run #020). No dependencies.
   Waitlist: POST /rest/v1/rpc/join_waitlist on the configured Supabase project (env.js).
   Fallback, production only, while the new RPC is not yet migrated there: the legacy direct insert into `waitlist`
   (email + first name), which is exactly what the current live page does.
   Attribution: ?ref, utm_*, and the referring host are kept first-touch in localStorage and sent with the sign-up.
   Each sign-up gets a referral code stored server-side. The confirmation shows it as one quiet "Copy my invite link" row
   (Bradley removed the link on 2026-12-14 and asked for it back on 2026-12-15). No reward is promised.
   Email confirmation (Run #021): the RPC queues a confirmation email; ?confirm=<token> calls confirm_waitlist. */
(function () {
  'use strict';
  var LANES = [['trading', 'Trading'], ['sales', 'Sales'], ['fitness', 'Fitness'], ['running', 'Running'],
    ['business', 'Business'], ['study', 'Study'], ['faith', 'Faith'], ['other', 'Other']];
  var ATTR_KEY = 'uplvl_attr_v1', DONE_KEY = 'uplvl_waitlist_v1', VARIANT = 'v2';

  // ---------- environment guard (mirrors cloud.js: never write production from a local origin) ----------
  var env = window.UPLVL_ENV || {};
  var host = location.hostname;
  var isLocal = location.protocol === 'file:' || /^(localhost|127\.|\[::1\]|0\.0\.0\.0)|\.(localhost|local|test)$/.test(host) ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
  var cfgOk = /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(env.supabaseUrl || '') && /^sb_publishable_/.test(env.supabaseKey || '');
  if (env.name === 'production' && isLocal) cfgOk = false;
  if (env.name === 'staging' && env.stagingHost && env.stagingHost !== host) cfgOk = false;
  var BASE = cfgOk ? env.supabaseUrl.replace(/\/$/, '') : '';

  // ---------- attribution ----------
  function clean(v, re) { v = (v || '').trim().slice(0, 64); return re.test(v) ? v : ''; }
  var attr = {};
  try { attr = JSON.parse(localStorage.getItem(ATTR_KEY) || '{}') || {}; } catch (_) { attr = {}; }
  var q = new URLSearchParams(location.search);
  var fresh = {
    ref: clean(q.get('ref'), /^[A-Za-z0-9_-]{2,32}$/),
    utm_source: clean(q.get('utm_source'), /^[A-Za-z0-9._~ -]{1,64}$/),
    utm_medium: clean(q.get('utm_medium'), /^[A-Za-z0-9._~ -]{1,64}$/),
    utm_campaign: clean(q.get('utm_campaign'), /^[A-Za-z0-9._~ -]{1,64}$/),
    utm_content: clean(q.get('utm_content'), /^[A-Za-z0-9._~ -]{1,64}$/)
  };
  var refHost = '';
  try { if (document.referrer) { var rh = new URL(document.referrer).hostname.toLowerCase(); if (rh && rh !== host) refHost = rh; } } catch (_) {}
  if (!attr.t) { // first touch wins; a later ?ref only fills an empty ref
    attr = { t: Date.now(), ref: fresh.ref, utm_source: fresh.utm_source, utm_medium: fresh.utm_medium,
      utm_campaign: fresh.utm_campaign, utm_content: fresh.utm_content, referrer_host: refHost };
  } else if (!attr.ref && fresh.ref) { attr.ref = fresh.ref; }
  try { localStorage.setItem(ATTR_KEY, JSON.stringify(attr)); } catch (_) {}

  // ---------- lane chips ----------
  var forms = Array.prototype.slice.call(document.querySelectorAll('form.join'));
  forms.forEach(function (form) {
    var box = form.querySelector('[data-lanes]');
    LANES.forEach(function (l) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'lane'; b.textContent = l[1]; b.dataset.lane = l[0]; b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () {
        box.querySelectorAll('.lane').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      });
      box.appendChild(b);
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); submit(form); });
  });

  // ---------- submit ----------
  async function rpc(payload) {
    var res = await fetch(BASE + '/rest/v1/rpc/join_waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: env.supabaseKey, Authorization: 'Bearer ' + env.supabaseKey },
      body: JSON.stringify(payload)
    });
    var text = await res.text(), json = null; try { json = JSON.parse(text); } catch (_) {}
    return { status: res.status, json: json };
  }
  async function legacyInsert(email, first) {
    var body = { email: email }; if (first) body.first_name = first;
    var res = await fetch(BASE + '/rest/v1/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: env.supabaseKey, Authorization: 'Bearer ' + env.supabaseKey, Prefer: 'return=minimal' },
      body: JSON.stringify(body)
    });
    if (res.ok || res.status === 409) return { status: 'ok', code: null };
    var t = await res.text(); if (/duplicate|23505|already/i.test(t)) return { status: 'ok', code: null };
    throw new Error('insert ' + res.status);
  }

  // Optional Instagram: accepts name, @name or a profile link. '' = left blank, null = not a possible username.
  function igHandle(v) {
    v = (v || '').trim(); if (!v) return '';
    v = v.replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '').toLowerCase();
    return /^[a-z0-9._]{1,30}$/.test(v) ? v : null;
  }

  async function submit(form) {
    var err = form.querySelector('[data-err]'), btn = form.querySelector('.btn');
    var email = (form.email.value || '').trim().toLowerCase();
    var first = (form.first_name.value || '').trim().slice(0, 40);
    var ig = igHandle(form.instagram && form.instagram.value);
    var laneBtn = form.querySelector('.lane[aria-pressed="true"]');
    err.textContent = '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { err.textContent = 'Enter a valid email address.'; form.email.focus(); return; }
    if (!laneBtn) { err.textContent = 'Pick what you’re leveling up, so we can invite you to the right crew.'; form.querySelector('.lane').focus(); return; }
    if (ig === null) { err.textContent = 'That Instagram name doesn’t look right. Fix it or leave it blank.'; form.instagram.focus(); return; }
    if (!BASE) { err.textContent = 'Sign-ups are offline on this preview. Nothing was sent.'; return; }
    btn.disabled = true; var label = btn.textContent; btn.textContent = 'Joining…';
    try {
      var payload = { p_email: email, p_first_name: first || null, p_lane: laneBtn.dataset.lane, p_ref: attr.ref || null,
        p_utm_source: attr.utm_source || null, p_utm_medium: attr.utm_medium || null, p_utm_campaign: attr.utm_campaign || null,
        p_utm_content: attr.utm_content || null, p_referrer_host: attr.referrer_host || null, p_variant: VARIANT };
      var r = await rpc(ig ? Object.assign({ p_instagram: ig }, payload) : payload);
      if (ig && r.status === 404) r = await rpc(payload); // database not updated yet: the sign-up still counts, without the Instagram
      var out;
      if (r.status === 200 && r.json && r.json.status === 'ok') out = { status: 'ok', code: r.json.code, already: !!r.json.already, confirm: r.json.confirm || null };
      else if (r.json && r.json.status === 'rate_limited') throw new Error('rate');
      else if (r.json && r.json.status === 'invalid') { err.textContent = 'Enter a valid email address.'; return; }
      else if (r.status === 404 && env.name === 'production') out = await legacyInsert(email, first);
      else throw new Error('rpc ' + r.status);
      try { localStorage.setItem(DONE_KEY, JSON.stringify({ code: out.code || null })); } catch (_) {}
      showDone(form, first, out.code, out.already, out.confirm);
    } catch (e) {
      err.textContent = String(e && e.message) === 'rate'
        ? 'Too many sign-ups from this network right now. Try again in an hour.'
        : 'Couldn’t reach the waitlist. Check your connection and try again.';
    } finally { btn.disabled = false; btn.textContent = label; }
  }

  // ---------- invite link ----------
  var CODE_RE = /^[A-Za-z0-9_-]{2,32}$/;
  // Only known in the browser that signed up. An email link opened elsewhere simply shows no row.
  function savedCode() { try { return (JSON.parse(localStorage.getItem(DONE_KEY) || '{}') || {}).code || ''; } catch (_) { return ''; } }
  function addInvite(box, code) {
    if (!CODE_RE.test(code || '')) return;
    var link = location.origin + '/?ref=' + encodeURIComponent(code);
    var row = document.createElement('div'); row.className = 'invite';
    var t = document.createElement('p'); t.className = 'muted'; t.textContent = 'It’s a race, so bring someone worth beating.';
    var b = document.createElement('button'); b.type = 'button'; b.className = 'invite-btn'; b.textContent = navigator.share ? 'Invite a friend' : 'Copy my invite link';
    var s = document.createElement('p'); s.className = 'fine invite-link'; s.setAttribute('aria-live', 'polite'); s.textContent = link.replace(/^https?:\/\//, '');
    async function copy() {
      try { await navigator.clipboard.writeText(link); s.textContent = 'Link copied.'; }
      catch (_) { s.textContent = link; } // no clipboard here: leave the link on screen to copy by hand
    }
    b.addEventListener('click', function () {
      if (!navigator.share) return copy();
      navigator.share({ text: 'I just joined the UPLVL waitlist. Race me?', url: link }).catch(function (e) { if (!e || e.name !== 'AbortError') copy(); });
    });
    row.appendChild(t); row.appendChild(b); row.appendChild(s); box.appendChild(row);
  }

  function showDone(form, first, code, already, confirm) {
    var box = document.createElement('div');
    box.className = 'join card done'; box.setAttribute('role', 'status');
    var h = document.createElement('h3'); h.textContent = already ? 'You\u2019re already on the list.' : first ? 'You’re on the list, ' + first + '.' : 'You’re on the list.';
    var p = document.createElement('p'); p.className = 'muted';
    p.textContent = confirm === 'confirmed' ? 'Your email is confirmed. We’ll email you when your invite is ready.'
      : (confirm === 'queued' || confirm === 'too_soon') ? 'Check your inbox and tap the link to confirm your email. That locks in your spot.'
      : 'We’ll email you when your invite is ready.';
    box.appendChild(h); box.appendChild(p); addInvite(box, code);
    form.replaceWith(box);
    forms.forEach(function (f) { if (f !== form && f.isConnected) { var note = f.querySelector('.fine'); if (note) note.textContent = 'You’re already on the list.'; } });
  }

  // ---------- email confirmation link (?confirm=<token>) ----------
  var token = (q.get('confirm') || '').toLowerCase();
  if (/^[0-9a-f]{48}$/.test(token)) {
    try { q.delete('confirm'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch (_) {}
    var msg = function (title, body, ok) {
      var target = forms[0]; if (!target || !target.isConnected) return;
      var box = document.createElement('div'); box.className = 'join card done'; box.setAttribute('role', 'status');
      var h = document.createElement('h3'); h.textContent = title; var p = document.createElement('p'); p.className = 'muted'; p.textContent = body;
      box.appendChild(h); box.appendChild(p); if (ok) addInvite(box, savedCode()); target.replaceWith(box);
    };
    if (!BASE) { msg('Confirmation is offline here', 'Open the link from your email on uplvlapp.com.'); }
    else fetch(BASE + '/rest/v1/rpc/confirm_waitlist', {
      method: 'POST', headers: { apikey: env.supabaseKey, Authorization: 'Bearer ' + env.supabaseKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: token })
    }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (j) {
      var st = j && j.status;
      if (st === 'ok') msg('Email confirmed.', 'Your spot is locked in. We’ll email you when your invite is ready.', true);
      else if (st === 'already') msg('Already confirmed.', 'You’re all set. We’ll email you when your invite is ready.', true);
      else if (st === 'expired') msg('That link expired.', 'Sign up again with the same email and we’ll send a fresh link.');
      else msg('That link didn’t work.', 'It may be incomplete. Sign up again with the same email and we’ll send a fresh link.');
    }).catch(function () { msg('Couldn’t confirm right now.', 'Check your connection and open the link again.'); });
  }
})();
