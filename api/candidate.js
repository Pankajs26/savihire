'use strict';
// Candidate portal API: register, login, profile, photo/resume upload, jobs, easy apply.
// One endpoint, action chosen with ?a=name.

const { query } = require('../lib/db');
const auth = require('../lib/auth');
const U = require('../lib/util');
const { send, qs, readBody, clean, isEmail, toInt, bad, fail, sameOrigin, clientIp, rateCheck, rateRecord, sleep } = U;

const SESSION_DAYS = 30;
const MAX_PHOTO = 300 * 1024;
const MAX_RESUME = 2 * 1024 * 1024;
const MAX_B64 = 3200000;     // keeps the request under Vercel's 4.5 MB body limit
const COLS = 'id, name, email, phone, city, qualification, experience, preferred_role, preferred_location, skills, headline, about, ' +
  'current_salary, expected_salary, notice_period, created_at, password_hash';

var dummyHash = null;

function normPhone(s) {
  const d = String(s || '').replace(/[^0-9]/g, '');
  return d.length >= 10 ? d.slice(-10) : '';
}

function pub(c) {
  return {
    id: c.id, name: c.name, email: c.email, phone: c.phone, city: c.city, qualification: c.qualification,
    experience: c.experience, preferred_role: c.preferred_role, preferred_location: c.preferred_location,
    skills: c.skills, headline: c.headline, about: c.about, current_salary: c.current_salary,
    expected_salary: c.expected_salary, notice_period: c.notice_period, created_at: c.created_at
  };
}

function setCookie(c) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const token = auth.sign({ c: c.id, v: auth.pwTag(c.password_hash), exp: Date.now() + maxAge * 1000 }, 'cand');
  return { 'Set-Cookie': auth.cookieHeader(auth.CAND_COOKIE, token, maxAge) };
}

async function loadMe(req) {
  const s = auth.getCandSession(req);
  if (!s) return null;
  const rows = await query('SELECT ' + COLS + ' FROM candidates WHERE id = $1', [toInt(s.c, 0)]);
  if (!rows.length || !rows[0].password_hash) return null;
  if (auth.pwTag(rows[0].password_hash) !== s.v) return null;
  return rows[0];
}

async function needMe(req) {
  const c = await loadMe(req);
  if (!c) throw bad(401, 'Please login first.');
  return c;
}

function completeness(c, hasPhoto, hasResume) {
  const items = [
    [hasPhoto, 10, 'Add a profile photo'],
    [!!c.headline, 10, 'Add a profile headline'],
    [!!c.about, 10, 'Write a short "about me"'],
    [!!c.skills, 15, 'Add your key skills'],
    [hasResume, 25, 'Upload your resume'],
    [!!c.current_salary, 5, 'Add your current salary'],
    [!!c.expected_salary, 5, 'Add your expected salary'],
    [!!c.notice_period, 5, 'Select your notice period'],
    [!!c.preferred_role, 5, 'Add your preferred role'],
    [!!c.phone, 5, 'Add your mobile number']
  ];
  var pct = 5, missing = [];
  items.forEach(function (it) { if (it[0]) pct += it[1]; else missing.push(it[2]); });
  return { pct: pct, missing: missing };
}

async function meResponse(c) {
  const files = await query('SELECT kind, filename, size FROM candidate_files WHERE candidate_id = $1', [c.id]);
  const apps = await query('SELECT job_id FROM applications WHERE candidate_id = $1', [c.id]);
  var photo = false, resume = null;
  files.forEach(function (f) {
    if (f.kind === 'photo') photo = true;
    if (f.kind === 'resume') resume = { name: f.filename, size: f.size };
  });
  const comp = completeness(c, photo, !!resume);
  return {
    loggedIn: true, profile: pub(c), has_photo: photo, resume: resume,
    completeness: comp.pct, missing: comp.missing,
    applied_ids: apps.map(function (a) { return a.job_id; })
  };
}

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw bad(400, 'Password must be at least 8 characters.');
  if (pw.length > 100) throw bad(400, 'Password is too long.');
}

function readProfile(b) {
  return {
    name: clean(b.name, 80),
    city: clean(b.city, 80),
    qualification: clean(b.qualification, 60),
    experience: clean(b.experience, 60),
    preferred_role: clean(b.preferred_role, 80),
    preferred_location: clean(b.preferred_location, 80),
    skills: clean(b.skills, 400),
    headline: clean(b.headline, 120),
    about: clean(b.about, 1000, true),
    current_salary: clean(b.current_salary, 60),
    expected_salary: clean(b.expected_salary, 60),
    notice_period: clean(b.notice_period, 40)
  };
}

function readPhone(raw) {
  const p = clean(raw, 20);
  if (!p) return { phone: '', norm: '' };
  const digits = p.replace(/[^0-9]/g, '');
  if (!/^[0-9+\-\s()]+$/.test(p) || digits.length < 10 || digits.length > 13) {
    throw bad(400, 'Please enter a valid 10 digit mobile number, or leave it empty.');
  }
  return { phone: p, norm: normPhone(p) };
}

function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'jpg';
  if (buf.length > 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) return 'png';
  if (buf.length > 5 && buf.slice(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04) return 'zip';
  if (buf.length > 4 && buf[0] === 0xD0 && buf[1] === 0xCF && buf[2] === 0x11 && buf[3] === 0xE0) return 'ole';
  return '';
}

const MIME = {
  jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword'
};

const ACTIONS = {
  /* ---------- register / login ---------- */
  'POST:register': async function (b, req) {
    if (b.website) return { ok: true };                     // bot trap
    const name = clean(b.name, 80);
    const email = clean(b.email, 120).toLowerCase();
    const city = clean(b.city, 80);
    const qualification = clean(b.qualification, 60);
    const experience = clean(b.experience, 60);
    const ph = readPhone(b.phone);
    if (name.length < 2) throw bad(400, 'Please enter your full name.');
    if (!isEmail(email)) throw bad(400, 'Please enter a valid email address.');
    if (!city) throw bad(400, 'Please enter your city.');
    if (!qualification) throw bad(400, 'Please select your qualification.');
    if (!experience) throw bad(400, 'Please select your experience.');
    checkPassword(b.password);
    if (b.consent !== true && b.consent !== 'true' && b.consent !== 'on') {
      throw bad(400, 'Please tick the consent box to continue.');
    }
    const ip = clientIp(req);
    if (await rateCheck(query, 'register', ip, 10, 60)) throw bad(429, 'Too many attempts. Please try again after some time.');

    const same = await query('SELECT id FROM candidates WHERE lower(email) = $1', [email]);
    if (same.length) throw bad(409, 'This email is already registered. Please login. If you cannot login, email us.');
    if (ph.norm) {
      const sp = await query('SELECT id FROM candidates WHERE phone_norm = $1', [ph.norm]);
      if (sp.length) throw bad(409, 'This mobile number is already registered. Please login.');
    }
    var rows;
    try {
      rows = await query(
        'INSERT INTO candidates (name, email, phone, phone_norm, city, qualification, experience, password_hash, last_login) ' +
        'VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now()) RETURNING ' + COLS,
        [name, email, ph.phone, ph.norm, city, qualification, experience, auth.hashPassword(b.password)]
      );
    } catch (e) {
      if (e && e.code === '23505') throw bad(409, 'This email or mobile number is already registered. Please login.');
      throw e;
    }
    await rateRecord(query, 'register', ip);
    return { ok: true, __headers: setCookie(rows[0]) };
  },

  'POST:login': async function (b, req) {
    const idf = clean(b.identifier, 120).toLowerCase();
    const pw = String(b.password || '').slice(0, 200);
    if (!idf || !pw) throw bad(400, 'Enter your email or mobile number and password.');
    const ip = clientIp(req);
    if (await rateCheck(query, 'cand_fail', ip, 10, 15)) throw bad(429, 'Too many wrong attempts. Please try again after 15 minutes.');

    var rows = [];
    if (idf.indexOf('@') >= 0) {
      rows = await query('SELECT ' + COLS + ' FROM candidates WHERE lower(email) = $1', [idf]);
    } else {
      const n = normPhone(idf);
      if (n) rows = await query('SELECT ' + COLS + ' FROM candidates WHERE phone_norm = $1', [n]);
    }
    const c = rows[0];
    var ok = false;
    if (c && c.password_hash) {
      ok = auth.verifyHash(pw, c.password_hash);
    } else {
      dummyHash = dummyHash || auth.hashPassword('not-a-real-password');
      auth.verifyHash(pw, dummyHash);      // same work whether or not the account exists
    }
    if (!ok) {
      await rateRecord(query, 'cand_fail', ip);
      await sleep(400);
      throw bad(401, 'Wrong email / mobile number or password.');
    }
    await query("DELETE FROM rate_events WHERE kind = 'cand_fail' AND ip = $1", [ip]);
    await query('UPDATE candidates SET last_login = now() WHERE id = $1', [c.id]);
    return { ok: true, __headers: setCookie(c) };
  },

  'POST:logout': async function () {
    return { ok: true, __headers: { 'Set-Cookie': auth.cookieHeader(auth.CAND_COOKIE, '', 0) } };
  },

  /* ---------- me / profile ---------- */
  'GET:me': async function (b, req) {
    const c = await loadMe(req);
    if (!c) return { loggedIn: false };
    return meResponse(c);
  },

  'POST:profile_save': async function (b, req) {
    const c = await needMe(req);
    const p = readProfile(b);
    const ph = readPhone(b.phone);
    if (p.name.length < 2) throw bad(400, 'Please enter your full name.');
    if (!p.city) throw bad(400, 'Please enter your city.');
    try {
      await query(
        'UPDATE candidates SET name=$1, city=$2, qualification=$3, experience=$4, preferred_role=$5, preferred_location=$6, skills=$7, ' +
        'headline=$8, about=$9, current_salary=$10, expected_salary=$11, notice_period=$12, phone=$13, phone_norm=$14, updated_at=now() WHERE id=$15',
        [p.name, p.city, p.qualification, p.experience, p.preferred_role, p.preferred_location, p.skills, p.headline, p.about,
          p.current_salary, p.expected_salary, p.notice_period, ph.phone, ph.norm, c.id]
      );
    } catch (e) {
      if (e && e.code === '23505') throw bad(409, 'This mobile number is already used by another account.');
      throw e;
    }
    const fresh = await loadMe(req);
    return meResponse(fresh);
  },

  'POST:change_password': async function (b, req) {
    const c = await needMe(req);
    checkPassword(b.next);
    if (!auth.verifyHash(String(b.current || '').slice(0, 200), c.password_hash)) throw bad(401, 'Current password is wrong.');
    const hash = auth.hashPassword(b.next);
    await query('UPDATE candidates SET password_hash = $1, updated_at = now() WHERE id = $2', [hash, c.id]);
    return { ok: true, __headers: setCookie({ id: c.id, password_hash: hash }) };
  },

  /* ---------- photo + resume ---------- */
  'POST:upload': async function (b, req) {
    const c = await needMe(req);
    const kind = b.kind === 'photo' ? 'photo' : (b.kind === 'resume' ? 'resume' : '');
    if (!kind) throw bad(400, 'Unknown file type.');
    var raw = typeof b.data === 'string' ? b.data.replace(/^data:[^,]*,/, '') : '';
    if (!raw) throw bad(400, 'No file received.');
    if (raw.length > MAX_B64) throw bad(413, 'File is too large.');
    const buf = Buffer.from(raw, 'base64');
    const t = sniff(buf);
    var mime, filename;
    var orig = clean(b.name, 100).replace(/[^A-Za-z0-9._ -]/g, '_') || kind;

    if (kind === 'photo') {
      if (t !== 'jpg' && t !== 'png') throw bad(400, 'Photo must be a JPG or PNG image.');
      if (buf.length > MAX_PHOTO) throw bad(413, 'Photo is too large. Please use a smaller photo (under 300 KB).');
      mime = MIME[t];
      filename = 'photo.' + t;
    } else {
      if (buf.length < 200) throw bad(400, 'This file looks empty.');
      if (buf.length > MAX_RESUME) throw bad(413, 'Resume is too large. Maximum size is 2 MB.');
      const ext = (orig.match(/\.([A-Za-z0-9]+)$/) || [])[1];
      const e = ext ? ext.toLowerCase() : '';
      var type = '';
      if (t === 'pdf') type = 'pdf';
      else if (t === 'zip' && e === 'docx') type = 'docx';
      else if (t === 'ole' && e === 'doc') type = 'doc';
      if (!type) throw bad(400, 'Resume must be a PDF, DOC or DOCX file.');
      mime = MIME[type];
      filename = orig.replace(/\.[A-Za-z0-9]+$/, '').slice(0, 80) + '.' + type;
    }
    await query(
      'INSERT INTO candidate_files (candidate_id, kind, filename, mime, size, data, updated_at) VALUES ($1,$2,$3,$4,$5,$6, now()) ' +
      'ON CONFLICT (candidate_id, kind) DO UPDATE SET filename = EXCLUDED.filename, mime = EXCLUDED.mime, size = EXCLUDED.size, data = EXCLUDED.data, updated_at = now()',
      [c.id, kind, filename, mime, buf.length, buf]
    );
    return meResponse(c);
  },

  'POST:remove_file': async function (b, req) {
    const c = await needMe(req);
    const kind = b.kind === 'photo' ? 'photo' : (b.kind === 'resume' ? 'resume' : '');
    if (!kind) throw bad(400, 'Unknown file type.');
    await query('DELETE FROM candidate_files WHERE candidate_id = $1 AND kind = $2', [c.id, kind]);
    return meResponse(c);
  },

  'GET:file': async function (b, req, q, res) {
    const c = await needMe(req);
    const kind = q.get('kind') === 'photo' ? 'photo' : (q.get('kind') === 'resume' ? 'resume' : '');
    if (!kind) throw bad(400, 'Unknown file type.');
    const rows = await query('SELECT filename, mime, data FROM candidate_files WHERE candidate_id = $1 AND kind = $2', [c.id, kind]);
    if (!rows.length) throw bad(404, 'File not found.');
    U.sendFile(res, rows[0], kind === 'photo' ? 'inline' : 'attachment');
    return null;
  },

  /* ---------- jobs + easy apply ---------- */
  'GET:jobs': async function (b, req) {
    const c = await needMe(req);
    const jobs = await query(
      "SELECT j.id, j.title, j.company_label, j.category, j.location, j.job_type, j.experience, j.salary, j.created_at, " +
      "left(j.description, 220) AS excerpt, " +
      "EXISTS (SELECT 1 FROM applications a WHERE a.job_id = j.id AND a.candidate_id = $1) AS applied " +
      "FROM jobs j WHERE j.status = 'open' ORDER BY j.created_at DESC LIMIT 200",
      [c.id]
    );
    return { jobs: jobs };
  },

  'GET:applications': async function (b, req) {
    const c = await needMe(req);
    const rows = await query(
      'SELECT a.id, a.status, a.created_at, j.id AS job_id, j.title, j.company_label, j.location, j.status AS job_status ' +
      'FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.candidate_id = $1 ORDER BY a.created_at DESC',
      [c.id]
    );
    return { applications: rows };
  },

  'POST:apply': async function (b, req) {
    const c = await needMe(req);
    const jobId = toInt(b.job_id, 0);
    if (!jobId) throw bad(400, 'Invalid job.');
    const ip = clientIp(req);
    if (await rateCheck(query, 'easy_apply', ip, 60, 60)) throw bad(429, 'Too many applications. Please try again later.');
    const hasResume = await query("SELECT 1 AS x FROM candidate_files WHERE candidate_id = $1 AND kind = 'resume'", [c.id]);
    if (!hasResume.length) throw bad(400, 'Please upload your resume in My Profile before applying.', { needs: 'resume' });
    const job = await query("SELECT id FROM jobs WHERE id = $1 AND status = 'open'", [jobId]);
    if (!job.length) throw bad(400, 'This job is no longer open.');
    const r = await query(
      'INSERT INTO applications (candidate_id, job_id) VALUES ($1, $2) ON CONFLICT (candidate_id, job_id) DO NOTHING RETURNING id',
      [c.id, jobId]
    );
    await rateRecord(query, 'easy_apply', ip);
    return { ok: true, already: r.length === 0 };
  }
};

module.exports = async function handler(req, res) {
  const q = qs(req);
  const a = q.get('a') || 'me';
  try {
    if (req.method === 'POST') {
      if (!sameOrigin(req)) throw bad(403, 'Request not allowed');
      if (!/application\/json/i.test(req.headers['content-type'] || '')) throw bad(415, 'JSON only');
    } else if (req.method !== 'GET') {
      throw bad(405, 'Method not allowed');
    }
    const key = req.method + ':' + a;
    const fn = Object.prototype.hasOwnProperty.call(ACTIONS, key) ? ACTIONS[key] : null;
    if (!fn) throw bad(404, 'Unknown action');

    const body = req.method === 'POST' ? readBody(req) : {};
    const out = await fn(body, req, q, res);
    if (out === null) return;
    const headers = out.__headers;
    if (headers) delete out.__headers;
    return send(res, 200, out, headers);
  } catch (err) {
    if (a === 'me' && err && err.code === 'SETUP') return send(res, 200, { loggedIn: false });
    return fail(res, err);
  }
};
