'use strict';
// Database helper (Postgres via the "pg" package, works with Neon on Vercel).
// Tables are created automatically on the first request.

const { Pool } = require('pg');

const DEFAULTS = {
  site_name: 'Savi Hire Consultancy',
  tagline: 'Free job registration & placement support',
  contact_email: 'pankaj.job@hotmail.com',
  hero_title: 'Find the right job. Register free, pay nothing.',
  hero_subtitle: 'Savi Hire Consultancy connects job seekers with genuine hiring opportunities. Freshers and experienced candidates are welcome. We never charge candidates for registration or job support.',
  about_title: 'About Savi Hire Consultancy',
  about_body: 'Savi Hire Consultancy is a small, people-first hiring consultancy.\n\nWe connect job seekers with employers who are looking for reliable people. Registration is completely free for job seekers.\n\n## What we do\n- Collect candidate profiles\n- Share suitable job openings\n- Coordinate with employers\n\n## Our promise\nNo fees from candidates, honest guidance and no false promises.',
  footer_note: 'Savi Hire Consultancy never asks candidates for money.',
  fraud_notice: 'We never ask for registration fees, security deposits or payment of any kind. If anyone claims to represent us and asks for money, do not pay and email us to report it.'
};

const PRIVACY_BODY = 'This page explains how Savi Hire Consultancy uses the details you submit.\n\n## What we collect\n- Name, email, city, qualification, experience and skills\n- Phone number and resume link, only if you choose to share them\n\n## How we use it\n- To match you with suitable job openings\n- To contact you about relevant vacancies\n\n## What we do not do\n- We do not sell your details\n- We never charge candidates any fee\n\n## Your choices\nEmail us any time to correct or delete your details.';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS jobs (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  company_label TEXT NOT NULL DEFAULT 'A Leading Company',
  category TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  job_type TEXT NOT NULL DEFAULT 'Full Time',
  experience TEXT NOT NULL DEFAULT '',
  salary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  requirements TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS candidates (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  qualification TEXT NOT NULL DEFAULT '',
  experience TEXT NOT NULL DEFAULT '',
  preferred_role TEXT NOT NULL DEFAULT '',
  skills TEXT NOT NULL DEFAULT '',
  expected_salary TEXT NOT NULL DEFAULT '',
  resume_link TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS candidates_email_idx ON candidates (lower(email));
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS phone_norm TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS headline TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS about TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS current_salary TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS notice_period TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS preferred_location TEXT NOT NULL DEFAULT '';
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS last_login TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS candidates_phone_idx ON candidates (phone_norm) WHERE phone_norm <> '';
CREATE TABLE IF NOT EXISTS candidate_files (
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  data BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (candidate_id, kind)
);
CREATE TABLE IF NOT EXISTS applications (
  id SERIAL PRIMARY KEY,
  candidate_id INTEGER NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'applied',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (candidate_id, job_id)
);
CREATE TABLE IF NOT EXISTS pages (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  show_in_menu BOOLEAN NOT NULL DEFAULT false,
  published BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS admin_user (id INTEGER PRIMARY KEY, pw_hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rate_events (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  ip TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rate_events_idx ON rate_events (kind, ip, created_at);
`;

let pool = null;
let ready = null;

function getPool() {
  if (!pool) {
    const cs = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!cs) {
      throw Object.assign(new Error('DATABASE_URL is missing. Connect a database in Vercel Storage.'), { code: 'SETUP' });
    }
    const opts = { connectionString: cs, max: 1, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 };
    if (!/sslmode=/.test(cs)) opts.ssl = { rejectUnauthorized: false };
    pool = new Pool(opts);
    pool.on('error', function (e) { console.error('pg pool error', e.message); });
  }
  return pool;
}

async function build() {
  const p = getPool();
  await p.query(SCHEMA);

  const keys = Object.keys(DEFAULTS);
  const vals = [];
  const ph = keys.map(function (k, i) {
    vals.push(k, DEFAULTS[k]);
    return '($' + (i * 2 + 1) + ',$' + (i * 2 + 2) + ')';
  }).join(',');
  await p.query('INSERT INTO settings (key, value) VALUES ' + ph + ' ON CONFLICT (key) DO NOTHING', vals);

  const s = await p.query("INSERT INTO settings (key, value) VALUES ('seeded', '1') ON CONFLICT (key) DO NOTHING RETURNING key");
  if (s.rows.length) {
    await p.query(
      'INSERT INTO pages (slug, title, body, show_in_menu, published, sort_order) VALUES ($1,$2,$3,false,true,100) ON CONFLICT (slug) DO NOTHING',
      ['privacy-policy', 'Privacy Policy', PRIVACY_BODY]
    );
  }
}

function ensureSchema() {
  if (!ready) {
    ready = build().catch(function (e) { ready = null; throw e; });
  }
  return ready;
}

async function query(text, params) {
  try {
    await ensureSchema();
  } catch (e) {
    if (e && e.code === 'SETUP') throw e;
    // one retry (two cold starts can race while creating tables)
    await new Promise(function (r) { setTimeout(r, 400); });
    await ensureSchema();
  }
  const r = await getPool().query(text, params || []);
  return r.rows;
}

module.exports = { query: query, DEFAULTS: DEFAULTS };
