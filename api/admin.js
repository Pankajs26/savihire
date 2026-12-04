'use strict';
// Admin API: everything behind the login. One endpoint, action chosen with ?a=name.

const { query, DEFAULTS } = require('../lib/db');
const auth = require('../lib/auth');
const { send, sendFile, qs, readBody, clean, isEmail, toInt, bad, fail, sameOrigin } = require('../lib/util');

// Candidate columns the admin may see. password_hash is deliberately NOT listed.
const CAND_COLS =
  'c.id, c.name, c.email, c.phone, c.city, c.qualification, c.experience, c.preferred_role, c.preferred_location, c.skills, ' +
  'c.headline, c.about, c.current_salary, c.expected_salary, c.notice_period, c.resume_link, c.message, c.status, c.notes, ' +
  'c.created_at, c.updated_at, c.last_login, (c.password_hash IS NOT NULL) AS has_account, ' +
  "EXISTS (SELECT 1 FROM candidate_files f WHERE f.candidate_id = c.id AND f.kind = 'resume') AS has_resume, " +
  "EXISTS (SELECT 1 FROM candidate_files f WHERE f.candidate_id = c.id AND f.kind = 'photo') AS has_photo";

const STATUS_C = ['new', 'contacted', 'shortlisted', 'placed', 'rejected'];
const STATUS_A = ['applied', 'shortlisted', 'interview', 'placed', 'rejected'];
const JOB_STATUS = ['open', 'closed'];
const SETTING_KEYS = Object.keys(DEFAULTS);

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

function csvCell(v) {
  var s = String(v == null ? '' : v).replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t]/.test(s)) s = "'" + s;   // stop spreadsheet formula injection
  return '"' + s.replace(/"/g, '""') + '"';
}

const ACTIONS = {
  // ---------- dashboard ----------
  'GET:stats': async function () {
    const t = await query(
      "SELECT " +
      "(SELECT count(*) FROM jobs WHERE status = 'open')::int AS open_jobs, " +
      "(SELECT count(*) FROM jobs)::int AS total_jobs, " +
      "(SELECT count(*) FROM candidates)::int AS candidates, " +
      "(SELECT count(*) FROM candidates WHERE status = 'new')::int AS new_candidates, " +
      "(SELECT count(*) FROM applications)::int AS applications, " +
      "(SELECT count(*) FROM candidates WHERE created_at > now() - interval '7 days')::int AS week_candidates, " +
      "(SELECT count(*) FROM candidates WHERE status = 'placed')::int AS placed"
    );
    const byStatus = await query('SELECT status, count(*)::int AS n FROM candidates GROUP BY status');
    const monthlyCandidates = await query(
      "SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS k, count(*)::int AS n FROM candidates " +
      "WHERE created_at >= date_trunc('month', now()) - interval '5 months' GROUP BY 1 ORDER BY 1"
    );
    const monthlyApplications = await query(
      "SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS k, count(*)::int AS n FROM applications " +
      "WHERE created_at >= date_trunc('month', now()) - interval '5 months' GROUP BY 1 ORDER BY 1"
    );
    const topJobs = await query(
      'SELECT j.id, j.title, j.status, count(a.id)::int AS applicants FROM jobs j LEFT JOIN applications a ON a.job_id = j.id ' +
      'GROUP BY j.id ORDER BY applicants DESC, j.created_at DESC LIMIT 6'
    );
    const recent = await query(
      'SELECT c.id, c.name, c.city, c.created_at, ' +
      "(SELECT j.title FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.candidate_id = c.id ORDER BY a.created_at DESC LIMIT 1) AS job_title " +
      'FROM candidates c ORDER BY c.created_at DESC LIMIT 6'
    );
    return { totals: t[0], byStatus: byStatus, monthlyCandidates: monthlyCandidates, monthlyApplications: monthlyApplications, topJobs: topJobs, recent: recent };
  },

  // ---------- jobs ----------
  'GET:jobs': async function () {
    const jobs = await query(
      'SELECT j.*, (SELECT count(*) FROM applications a WHERE a.job_id = j.id)::int AS applicants FROM jobs j ORDER BY j.created_at DESC'
    );
    return { jobs: jobs };
  },

  'POST:job_save': async function (b) {
    const title = clean(b.title, 120);
    if (title.length < 2) throw bad(400, 'Job title is required.');
    const vals = [
      title,
      clean(b.company_label, 80) || 'A Leading Company',
      clean(b.category, 60),
      clean(b.location, 80),
      clean(b.job_type, 40) || 'Full Time',
      clean(b.experience, 60),
      clean(b.salary, 60),
      clean(b.description, 5000, true),
      clean(b.requirements, 3000, true),
      JOB_STATUS.indexOf(b.status) >= 0 ? b.status : 'open'
    ];
    const id = toInt(b.id, 0);
    if (id) {
      const r = await query(
        'UPDATE jobs SET title=$1, company_label=$2, category=$3, location=$4, job_type=$5, experience=$6, salary=$7, description=$8, requirements=$9, status=$10 WHERE id=$11 RETURNING id',
        vals.concat([id])
      );
      if (!r.length) throw bad(404, 'Job not found.');
      return { ok: true, id: id };
    }
    const r = await query(
      'INSERT INTO jobs (title, company_label, category, location, job_type, experience, salary, description, requirements, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',
      vals
    );
    return { ok: true, id: r[0].id };
  },

  'POST:job_delete': async function (b) {
    const id = toInt(b.id, 0);
    if (!id) throw bad(400, 'Invalid job.');
    await query('DELETE FROM jobs WHERE id = $1', [id]);
    return { ok: true };
  },

  // ---------- candidates ----------
  'GET:candidates': async function (b, req, q) {
    const params = [];
    const where = [];
    const s = clean(q.get('q') || '', 80);
    if (s) {
      params.push('%' + s.replace(/[%_\\]/g, function (m) { return '\\' + m; }) + '%');
      const n = params.length;
      where.push('(c.name ILIKE $' + n + ' OR c.email ILIKE $' + n + ' OR c.city ILIKE $' + n + ' OR c.skills ILIKE $' + n + ' OR c.preferred_role ILIKE $' + n + ')');
    }
    const st = q.get('status');
    if (st && STATUS_C.indexOf(st) >= 0) {
      params.push(st);
      where.push('c.status = $' + params.length);
    }
    const jid = toInt(q.get('job'), 0);
    if (jid) {
      params.push(jid);
      where.push('EXISTS (SELECT 1 FROM applications x WHERE x.candidate_id = c.id AND x.job_id = $' + params.length + ')');
    }
    const sql =
      'SELECT ' + CAND_COLS + ", COALESCE(json_agg(json_build_object('id', j.id, 'title', j.title, 'status', a.status, 'applied_at', a.created_at) ORDER BY a.created_at DESC) FILTER (WHERE j.id IS NOT NULL), '[]'::json) AS jobs " +
      'FROM candidates c LEFT JOIN applications a ON a.candidate_id = c.id LEFT JOIN jobs j ON j.id = a.job_id ' +
      (where.length ? 'WHERE ' + where.join(' AND ') + ' ' : '') +
      'GROUP BY c.id ORDER BY c.created_at DESC LIMIT 500';
    return { candidates: await query(sql, params) };
  },

  'POST:candidate_update': async function (b) {
    const id = toInt(b.id, 0);
    if (!id) throw bad(400, 'Invalid candidate.');
    if (STATUS_C.indexOf(b.status) < 0) throw bad(400, 'Invalid status.');
    const r = await query(
      'UPDATE candidates SET status = $1, notes = $2, updated_at = now() WHERE id = $3 RETURNING id',
      [b.status, clean(b.notes, 2000, true), id]
    );
    if (!r.length) throw bad(404, 'Candidate not found.');
    return { ok: true };
  },

  'POST:candidate_delete': async function (b) {
    const id = toInt(b.id, 0);
    if (!id) throw bad(400, 'Invalid candidate.');
    await query('DELETE FROM candidates WHERE id = $1', [id]);
    return { ok: true };
  },

  'GET:file': async function (b, req, q, res) {
    const id = toInt(q.get('id'), 0);
    const kind = q.get('kind') === 'photo' ? 'photo' : (q.get('kind') === 'resume' ? 'resume' : '');
    if (!id || !kind) throw bad(400, 'Invalid request.');
    const rows = await query('SELECT filename, mime, data FROM candidate_files WHERE candidate_id = $1 AND kind = $2', [id, kind]);
    if (!rows.length) throw bad(404, 'File not found.');
    sendFile(res, rows[0], kind === 'photo' ? 'inline' : 'attachment');
    return null;
  },

  'POST:reset_password': async function (b) {
    const id = toInt(b.id, 0);
    const pw = String(b.password || '');
    if (!id) throw bad(400, 'Invalid candidate.');
    if (pw.length < 8 || pw.length > 100) throw bad(400, 'Password must be 8 to 100 characters.');
    const r = await query('UPDATE candidates SET password_hash = $1, updated_at = now() WHERE id = $2 RETURNING id', [auth.hashPassword(pw), id]);
    if (!r.length) throw bad(404, 'Candidate not found.');
    return { ok: true };
  },

  'GET:export_csv': async function (b, req, q, res) {
    const rows = await query(
      'SELECT ' + CAND_COLS + ", COALESCE(string_agg(j.title, ' | ' ORDER BY a.created_at DESC), '') AS applied_jobs " +
      'FROM candidates c LEFT JOIN applications a ON a.candidate_id = c.id LEFT JOIN jobs j ON j.id = a.job_id GROUP BY c.id ORDER BY c.created_at DESC'
    );
    const head = ['ID', 'Name', 'Email', 'Phone', 'City', 'Qualification', 'Experience', 'Headline', 'Preferred Role', 'Skills', 'Current Salary', 'Expected Salary', 'Notice Period', 'Resume Uploaded', 'Resume Link', 'Applied Jobs', 'Status', 'Notes', 'Registered At'];
    const lines = [head.map(csvCell).join(',')];
    rows.forEach(function (c) {
      lines.push([c.id, c.name, c.email, c.phone, c.city, c.qualification, c.experience, c.headline, c.preferred_role, c.skills, c.current_salary, c.expected_salary, c.notice_period, c.has_resume ? 'Yes' : 'No', c.resume_link, c.applied_jobs, c.status, c.notes, new Date(c.created_at).toISOString()].map(csvCell).join(','));
    });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="candidates.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.end('﻿' + lines.join('\r\n'));
    return null;
  },

  // ---------- applications ----------
  'GET:applications': async function () {
    const rows = await query(
      'SELECT a.id, a.status, a.created_at, c.id AS candidate_id, c.name, c.email, c.phone, c.city, c.experience, j.id AS job_id, j.title AS job_title ' +
      'FROM applications a JOIN candidates c ON c.id = a.candidate_id JOIN jobs j ON j.id = a.job_id ORDER BY a.created_at DESC LIMIT 500'
    );
    return { applications: rows };
  },

  'POST:application_status': async function (b) {
    const id = toInt(b.id, 0);
    if (!id || STATUS_A.indexOf(b.status) < 0) throw bad(400, 'Invalid request.');
    await query('UPDATE applications SET status = $1 WHERE id = $2', [b.status, id]);
    return { ok: true };
  },

  // ---------- pages ----------
  'GET:pages': async function () {
    return { pages: await query('SELECT id, slug, title, body, show_in_menu, published, sort_order, created_at FROM pages ORDER BY sort_order, id') };
  },

  'POST:page_save': async function (b) {
    const title = clean(b.title, 100);
    if (title.length < 2) throw bad(400, 'Page title is required.');
    const slug = slugify(b.slug || title);
    if (!slug) throw bad(400, 'Page address (slug) is required.');
    const body = clean(b.body, 20000, true);
    const menu = b.show_in_menu === true;
    const pub = b.published !== false;
    const sort = Math.min(Math.max(toInt(b.sort_order, 0), -1000), 1000);
    const id = toInt(b.id, 0);
    try {
      if (id) {
        const r = await query(
          'UPDATE pages SET slug=$1, title=$2, body=$3, show_in_menu=$4, published=$5, sort_order=$6 WHERE id=$7 RETURNING id',
          [slug, title, body, menu, pub, sort, id]
        );
        if (!r.length) throw bad(404, 'Page not found.');
        return { ok: true, id: id, slug: slug };
      }
      const r = await query(
        'INSERT INTO pages (slug, title, body, show_in_menu, published, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [slug, title, body, menu, pub, sort]
      );
      return { ok: true, id: r[0].id, slug: slug };
    } catch (e) {
      if (e && e.code === '23505') throw bad(409, 'This page address is already used. Choose another.');
      throw e;
    }
  },

  'POST:page_delete': async function (b) {
    const id = toInt(b.id, 0);
    if (!id) throw bad(400, 'Invalid page.');
    await query('DELETE FROM pages WHERE id = $1', [id]);
    return { ok: true };
  },

  // ---------- site settings ----------
  'GET:settings': async function () {
    const rows = await query('SELECT key, value FROM settings');
    const out = {};
    rows.forEach(function (r) { if (SETTING_KEYS.indexOf(r.key) >= 0) out[r.key] = r.value; });
    return { settings: out };
  },

  'POST:settings_save': async function (b) {
    const v = b.values && typeof b.values === 'object' ? b.values : {};
    if (Object.prototype.hasOwnProperty.call(v, 'contact_email') && !isEmail(clean(v.contact_email, 120))) {
      throw bad(400, 'Please enter a valid contact email.');
    }
    for (var i = 0; i < SETTING_KEYS.length; i++) {
      const k = SETTING_KEYS[i];
      if (!Object.prototype.hasOwnProperty.call(v, k)) continue;
      const multi = k === 'about_body' || k === 'hero_subtitle' || k === 'footer_note' || k === 'fraud_notice';
      const val = clean(v[k], multi ? 6000 : 200, multi);
      await query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, val]);
    }
    return { ok: true };
  },

  // ---------- account ----------
  'POST:change_password': async function (b) {
    const cur = String(b.current || '').slice(0, 200);
    const next = String(b.next || '').slice(0, 200);
    if (next.length < 10) throw bad(400, 'New password must be at least 10 characters.');
    if (!(await auth.verifyAdminPassword(cur))) throw bad(401, 'Current password is wrong.');
    await query(
      'INSERT INTO admin_user (id, pw_hash) VALUES (1, $1) ON CONFLICT (id) DO UPDATE SET pw_hash = EXCLUDED.pw_hash',
      [auth.hashPassword(next)]
    );
    return { ok: true };
  }
};

module.exports = async function handler(req, res) {
  try {
    if (!process.env.SESSION_SECRET) {
      throw Object.assign(new Error('SESSION_SECRET is missing.'), { code: 'SETUP' });
    }
    const session = auth.getSession(req);
    if (!session) return send(res, 401, { error: 'Please log in.' });

    const q = qs(req);
    const a = q.get('a') || '';
    if (req.method === 'POST') {
      if (!sameOrigin(req)) throw bad(403, 'Request not allowed');
      if (!/application\/json/i.test(req.headers['content-type'] || '')) throw bad(415, 'JSON only');
    } else if (req.method !== 'GET') {
      throw bad(405, 'Method not allowed');
    }

    const fn = Object.prototype.hasOwnProperty.call(ACTIONS, req.method + ':' + a) ? ACTIONS[req.method + ':' + a] : null;
    if (!fn) throw bad(404, 'Unknown action');

    const body = req.method === 'POST' ? readBody(req) : {};
    const out = await fn(body, req, q, res);
    if (out === null) return;
    return send(res, 200, out);
  } catch (err) {
    return fail(res, err);
  }
};
