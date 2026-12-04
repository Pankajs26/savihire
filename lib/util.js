'use strict';

function send(res, status, data, headers) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (headers) {
    Object.keys(headers).forEach(function (k) { res.setHeader(k, headers[k]); });
  }
  res.end(JSON.stringify(data));
}

// Sends a stored file (photo / resume) safely: never rendered as a web page.
function sendFile(res, f, disposition) {
  const safeName = String(f.filename || 'file').replace(/[^A-Za-z0-9._ -]/g, '_');
  res.statusCode = 200;
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  res.setHeader('Content-Length', f.data.length);
  res.setHeader('Content-Disposition', disposition + '; filename="' + safeName + '"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.end(f.data);
}

function qs(req) {
  try { return new URL(req.url, 'http://localhost').searchParams; }
  catch (e) { return new URLSearchParams(); }
}

// Cleans user text. ml = allow multiple lines.
function clean(v, max, ml) {
  var s = String(v == null ? '' : v)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (!ml) s = s.replace(/\s+/g, ' ');
  return s.trim().slice(0, max);
}

function isEmail(s) {
  return typeof s === 'string' && s.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

function parseCookies(header) {
  var out = {};
  String(header || '').split(';').forEach(function (p) {
    var i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}

function clientIp(req) {
  var x = req.headers['x-forwarded-for'];
  if (x) return String(x).split(',')[0].trim().slice(0, 64);
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function sameOrigin(req) {
  var o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; }
  catch (e) { return false; }
}

function readBody(req) {
  var b = req.body;
  if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') {
    try { return JSON.parse(b); } catch (e) { return {}; }
  }
  return {};
}

function toInt(v, d) {
  var n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
}

function bad(status, message, extra) {
  var e = new Error(message);
  e.status = status;
  if (extra) e.extra = extra;
  return e;
}

async function rateCheck(query, kind, ip, max, minutes) {
  var r = await query(
    'SELECT count(*)::int AS n FROM rate_events WHERE kind=$1 AND ip=$2 AND created_at > now() - make_interval(mins => $3::int)',
    [kind, ip, minutes]
  );
  return r[0].n >= max;
}

async function rateRecord(query, kind, ip) {
  await query('INSERT INTO rate_events (kind, ip) VALUES ($1, $2)', [kind, ip]);
  if (Math.random() < 0.05) {
    await query("DELETE FROM rate_events WHERE created_at < now() - interval '1 day'");
  }
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

// Turns an error into a safe HTTP response.
function fail(res, err) {
  if (err && err.status) return send(res, err.status, Object.assign({ error: err.message }, err.extra || {}));
  if (err && err.code === 'SETUP') return send(res, 503, { error: 'setup_needed', detail: err.message });
  console.error(err);
  return send(res, 500, { error: 'Server error. Please try again.' });
}

module.exports = {
  send: send, sendFile: sendFile, qs: qs, clean: clean, isEmail: isEmail, parseCookies: parseCookies,
  clientIp: clientIp, sameOrigin: sameOrigin, readBody: readBody, toInt: toInt,
  bad: bad, rateCheck: rateCheck, rateRecord: rateRecord, sleep: sleep, fail: fail
};
