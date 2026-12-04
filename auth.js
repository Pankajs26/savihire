'use strict';
// Login helpers: signed cookie sessions + password hashing (Node crypto only).
// Admin and candidate sessions use DIFFERENT signing keys, so a candidate's cookie
// can never be used as an admin cookie.

const crypto = require('crypto');
const { parseCookies } = require('./util');
const { query } = require('./db');

const ADMIN_COOKIE = 'sh_admin';
const CAND_COOKIE = 'sh_cand';

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw Object.assign(new Error('SESSION_SECRET is missing or too short (use 16+ characters).'), { code: 'SETUP' });
  }
  return s;
}

function keyFor(kind) {
  return kind === 'cand' ? secret() + ':candidate-v1' : secret();
}

function b64u(x) { return Buffer.from(x).toString('base64url'); }

function mac(body, kind) {
  return crypto.createHmac('sha256', keyFor(kind)).update(body).digest('base64url');
}

function sign(payload, kind) {
  const body = b64u(JSON.stringify(payload));
  return body + '.' + mac(body, kind);
}

function verify(token, kind) {
  if (!token || token.indexOf('.') < 1) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expected = Buffer.from(mac(parts[0], kind));
  const given = Buffer.from(parts[1]);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!p || !p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) { return null; }
}

function cookieHeader(name, token, maxAgeSeconds) {
  return name + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAgeSeconds;
}

function getSession(req) {
  const p = verify(parseCookies(req.headers.cookie)[ADMIN_COOKIE], 'admin');
  return p && p.u ? p : null;
}

function getCandSession(req) {
  const p = verify(parseCookies(req.headers.cookie)[CAND_COOKIE], 'cand');
  return p && p.c ? p : null;
}

function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return 's1$' + salt.toString('base64url') + '$' + hash.toString('base64url');
}

function verifyHash(pw, stored) {
  const p = String(stored || '').split('$');
  if (p.length !== 3 || p[0] !== 's1') return false;
  const salt = Buffer.from(p[1], 'base64url');
  const want = Buffer.from(p[2], 'base64url');
  const got = crypto.scryptSync(pw, salt, want.length);
  return crypto.timingSafeEqual(got, want);
}

// Short fingerprint of a password hash. Stored in the candidate cookie, so changing the
// password (or an admin reset) signs the candidate out on every other device.
function pwTag(hash) {
  return crypto.createHash('sha256').update(String(hash)).digest('hex').slice(0, 12);
}

// A password saved from the admin panel wins over the ADMIN_PASSWORD setting.
async function verifyAdminPassword(pw) {
  const rows = await query('SELECT pw_hash FROM admin_user WHERE id = 1');
  if (rows.length) return verifyHash(pw, rows[0].pw_hash);
  const envPw = process.env.ADMIN_PASSWORD || '';
  if (!envPw) return false;
  return safeEqual(pw, envPw);
}

module.exports = {
  ADMIN_COOKIE: ADMIN_COOKIE, CAND_COOKIE: CAND_COOKIE,
  sign: sign, verify: verify, cookieHeader: cookieHeader,
  getSession: getSession, getCandSession: getCandSession,
  safeEqual: safeEqual, hashPassword: hashPassword, verifyHash: verifyHash, pwTag: pwTag,
  verifyAdminPassword: verifyAdminPassword
};
