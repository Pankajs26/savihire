'use strict';
// Public read-only data for the website: site settings, jobs, custom pages.

const { query, DEFAULTS } = require('../lib/db');
const { send, qs, toInt, bad, fail, clean } = require('../lib/util');

const CACHE = { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=120' };

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
  try {
    const q = qs(req);
    const r = q.get('r');

    if (r === 'site') {
      const rows = await query('SELECT key, value FROM settings');
      const settings = {};
      rows.forEach(function (x) {
        if (Object.prototype.hasOwnProperty.call(DEFAULTS, x.key)) settings[x.key] = x.value;
      });
      const pages = await query('SELECT slug, title, show_in_menu FROM pages WHERE published = true ORDER BY sort_order, id');
      return send(res, 200, { settings: settings, pages: pages }, CACHE);
    }

    if (r === 'jobs') {
      const limit = Math.min(Math.max(toInt(q.get('limit'), 200), 1), 200);
      const jobs = await query(
        "SELECT id, title, company_label, category, location, job_type, experience, salary, created_at, left(description, 220) AS excerpt " +
        "FROM jobs WHERE status = 'open' ORDER BY created_at DESC LIMIT $1",
        [limit]
      );
      return send(res, 200, { jobs: jobs }, CACHE);
    }

    if (r === 'job') {
      const id = toInt(q.get('id'), 0);
      if (!id) throw bad(400, 'Invalid job');
      const rows = await query(
        "SELECT id, title, company_label, category, location, job_type, experience, salary, description, requirements, created_at " +
        "FROM jobs WHERE id = $1 AND status = 'open'",
        [id]
      );
      if (!rows.length) throw bad(404, 'Job not found or closed');
      return send(res, 200, { job: rows[0] }, CACHE);
    }

    if (r === 'page') {
      const slug = clean(q.get('slug') || '', 60).toLowerCase();
      if (!/^[a-z0-9-]+$/.test(slug)) throw bad(404, 'Page not found');
      const rows = await query('SELECT slug, title, body FROM pages WHERE slug = $1 AND published = true', [slug]);
      if (!rows.length) throw bad(404, 'Page not found');
      return send(res, 200, { page: rows[0] }, CACHE);
    }

    return send(res, 400, { error: 'Unknown request' });
  } catch (err) {
    return fail(res, err);
  }
};
