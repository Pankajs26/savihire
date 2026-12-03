'use strict';
// Admin login helpers: signed cookie sessions + password hashing (Node crypto only).

const crypto = require('crypto');
const { parseCookies } = require('./util');
const { query } = require('./db');

const COOKIE = 'sh_admin';

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw Object.assign(new Error('SESSION_SECRET is missing or too short (use 16+ characters).'), { code: 'SETUP' });
  }
  return s;
}

function b64u(x) { return Buffer.from(x).toString('base64url'); }

function mac(body) {
  return crypto.createHmac('sha256', secret()).update(body).digest('base64url');
}

function sign(payload) {
  const body = b64u(JSON.stringify(payload));
  return body + '.' + mac(body);
}

function verify(token) {
  if (!token || token.indexOf('.') < 1) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const expected = Buffer.from(mac(parts[0]));
  const given = Buffer.from(parts[1]);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!p || !p.exp || p.exp < Date.now()) return null;
    return p;
  } catch (e) { return null; }
}

function cookieHeader(token, maxAgeSeconds) {
  return COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + maxAgeSeconds;
}

function getSession(req) {
  return verify(parseCookies(req.headers.cookie)[COOKIE]);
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
  const p = String(stored).split('$');
  if (p.length !== 3 || p[0] !== 's1') return false;
  const salt = Buffer.from(p[1], 'base64url');
  const want = Buffer.from(p[2], 'base64url');
  const got = crypto.scryptSync(pw, salt, want.length);
  return crypto.timingSafeEqual(got, want);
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
  sign: sign, verify: verify, cookieHeader: cookieHeader, getSession: getSession,
  safeEqual: safeEqual, hashPassword: hashPassword, verifyHash: verifyHash,
  verifyAdminPassword: verifyAdminPassword
};
