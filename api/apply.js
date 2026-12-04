'use strict';
// Candidate registration / job application (public form).

const { query } = require('../lib/db');
const { send, readBody, clean, isEmail, toInt, bad, fail, sameOrigin, clientIp, rateCheck, rateRecord } = require('../lib/util');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  try {
    if (!sameOrigin(req)) throw bad(403, 'Request not allowed');
    const b = readBody(req);

    // Hidden field that only bots fill in: pretend success, save nothing.
    if (b.website) return send(res, 200, { ok: true });

    const name = clean(b.name, 80);
    const email = clean(b.email, 120).toLowerCase();
    const phoneRaw = clean(b.phone, 20);
    const city = clean(b.city, 80);
    const qualification = clean(b.qualification, 60);
    const experience = clean(b.experience, 60);
    const preferredRole = clean(b.preferred_role, 80);
    const skills = clean(b.skills, 400);
    const expectedSalary = clean(b.expected_salary, 60);
    const resumeLink = clean(b.resume_link, 300);
    const message = clean(b.message, 1000, true);
    const jobId = toInt(b.job_id, 0);

    if (name.length < 2) throw bad(400, 'Please enter your full name.');
    if (!isEmail(email)) throw bad(400, 'Please enter a valid email address.');
    if (!city) throw bad(400, 'Please enter your city.');
    if (!qualification) throw bad(400, 'Please select your qualification.');
    if (!experience) throw bad(400, 'Please select your experience.');
    if (b.consent !== true && b.consent !== 'true' && b.consent !== 'on') {
      throw bad(400, 'Please tick the consent box to continue.');
    }
    var phone = '';
    if (phoneRaw) {
      const digits = phoneRaw.replace(/[^0-9]/g, '');
      if (digits.length < 7 || digits.length > 15 || !/^[0-9+\-\s()]+$/.test(phoneRaw)) {
        throw bad(400, 'Please enter a valid phone number or leave it empty.');
      }
      phone = phoneRaw;
    }
    if (resumeLink && !/^https?:\/\/\S+$/i.test(resumeLink)) {
      throw bad(400, 'Resume link must start with http:// or https://');
    }

    const ip = clientIp(req);
    if (await rateCheck(query, 'apply', ip, 8, 60)) {
      throw bad(429, 'Too many submissions. Please try again after some time.');
    }

    if (jobId) {
      const j = await query("SELECT id FROM jobs WHERE id = $1 AND status = 'open'", [jobId]);
      if (!j.length) throw bad(400, 'This job is no longer open.');
    }

    const rows = await query(
      'INSERT INTO candidates (name, email, phone, city, qualification, experience, preferred_role, skills, expected_salary, resume_link, message) ' +
      'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ' +
      'ON CONFLICT (lower(email)) DO UPDATE SET ' +
      'name = EXCLUDED.name, phone = EXCLUDED.phone, city = EXCLUDED.city, qualification = EXCLUDED.qualification, ' +
      'experience = EXCLUDED.experience, preferred_role = EXCLUDED.preferred_role, skills = EXCLUDED.skills, ' +
      'expected_salary = EXCLUDED.expected_salary, resume_link = EXCLUDED.resume_link, ' +
      "message = CASE WHEN EXCLUDED.message = '' THEN candidates.message ELSE EXCLUDED.message END, updated_at = now() " +
      'RETURNING id',
      [name, email, phone, city, qualification, experience, preferredRole, skills, expectedSalary, resumeLink, message]
    );
    const candidateId = rows[0].id;

    var already = false;
    if (jobId) {
      const a = await query(
        'INSERT INTO applications (candidate_id, job_id) VALUES ($1, $2) ON CONFLICT (candidate_id, job_id) DO NOTHING RETURNING id',
        [candidateId, jobId]
      );
      already = a.length === 0;
    }

    await rateRecord(query, 'apply', ip);
    return send(res, 200, { ok: true, applied: !!jobId, already: already });
  } catch (err) {
    return fail(res, err);
  }
};
