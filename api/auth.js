'use strict';
// Admin login / logout / session check.

const { query } = require('../lib/db');
const auth = require('../lib/auth');
const { send, qs, readBody, clean, bad, fail, sameOrigin, clientIp, rateCheck, rateRecord, sleep } = require('../lib/util');

function configured() {
  return !!(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD &&
    process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16);
}

module.exports = async function handler(req, res) {
  try {
    const action = qs(req).get('action') || 'me';

    if (req.method === 'GET' && action === 'me') {
      const ok = configured();
      const s = ok ? auth.getSession(req) : null;
      return send(res, 200, { configured: ok, loggedIn: !!s, email: s ? s.u : null });
    }

    if (req.method !== 'POST') throw bad(405, 'Method not allowed');
    if (!sameOrigin(req)) throw bad(403, 'Request not allowed');

    if (action === 'logout') {
      return send(res, 200, { ok: true }, { 'Set-Cookie': auth.cookieHeader(auth.ADMIN_COOKIE, '', 0) });
    }

    if (action === 'login') {
      if (!configured()) {
        throw Object.assign(new Error('Set ADMIN_EMAIL, ADMIN_PASSWORD and SESSION_SECRET in Vercel.'), { code: 'SETUP' });
      }
      const body = readBody(req);
      const email = clean(body.email, 120).toLowerCase();
      const pw = String(body.password || '').slice(0, 200);
      const ip = clientIp(req);

      if (await rateCheck(query, 'login_fail', ip, 8, 15)) {
        throw bad(429, 'Too many wrong attempts. Please try again after 15 minutes.');
      }

      const okEmail = auth.safeEqual(email, String(process.env.ADMIN_EMAIL).trim().toLowerCase());
      const okPw = await auth.verifyAdminPassword(pw);

      if (!(okEmail && okPw)) {
        await rateRecord(query, 'login_fail', ip);
        await sleep(400);
        throw bad(401, 'Wrong email or password.');
      }

      await query("DELETE FROM rate_events WHERE kind = 'login_fail' AND ip = $1", [ip]);
      const maxAge = 8 * 60 * 60;
      const token = auth.sign({ u: email, exp: Date.now() + maxAge * 1000 }, 'admin');
      return send(res, 200, { ok: true }, { 'Set-Cookie': auth.cookieHeader(auth.ADMIN_COOKIE, token, maxAge) });
    }

    throw bad(400, 'Unknown request');
  } catch (err) {
    return fail(res, err);
  }
};
