/* Savi Hire Consultancy - public website script */
(function () {
  'use strict';

  var page = document.body.getAttribute('data-page') || '';
  var DEF = {
    site_name: 'Savi Hire Consultancy',
    tagline: 'Free job registration & placement support',
    contact_email: 'pankaj.job@hotmail.com',
    footer_note: 'Savi Hire Consultancy never asks candidates for money.'
  };
  var SITE = Object.assign({}, DEF);
  var PAGES = [];
  var ME = null, authKnown = false;

  /* ---------- tiny helpers (always text, never HTML, so content is safe) ---------- */
  function h(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) {
        c.forEach(function (x) { e.append(x && x.nodeType ? x : document.createTextNode(String(x))); });
      } else {
        e.append(c.nodeType ? c : document.createTextNode(String(c)));
      }
    }
    return e;
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function failWith(r, d) {
    var err = new Error((d && d.error) || 'Something went wrong.');
    err.status = r.status;
    if (d && d.needs) err.needs = d.needs;
    return err;
  }
  function api(path) {
    return fetch(path, { credentials: 'same-origin' }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw failWith(r, d);
        return d;
      });
    });
  }
  function post(path, body) {
    return fetch(path, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw failWith(r, d);
        return d;
      });
    });
  }
  var toastTimer;
  function toast(msg, bad) {
    var t = document.getElementById('toast');
    if (!t) { t = h('div', { id: 'toast', class: 'toast', role: 'status' }); document.body.append(t); }
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, 3800);
  }
  function logout() {
    post('/api/candidate?a=logout', {}).catch(function () {}).then(function () { location.href = '/'; });
  }
  function loginUrl() { return '/login?next=' + encodeURIComponent(location.pathname + location.search); }

  // Simple text format used in admin: blank line = new paragraph, "## " = heading, "- " = bullet.
  function rich(el, text) {
    el.textContent = '';
    var p = null, ul = null;
    String(text || '').replace(/\r/g, '').split('\n').forEach(function (raw) {
      var line = raw.trim(), m;
      if (!line) { p = null; ul = null; return; }
      if ((m = line.match(/^##\s+(.*)$/))) { p = null; ul = null; el.append(h('h3', { text: m[1] })); return; }
      if ((m = line.match(/^[-*]\s+(.*)$/))) {
        p = null;
        if (!ul) { ul = h('ul'); el.append(ul); }
        ul.append(h('li', { text: m[1] }));
        return;
      }
      ul = null;
      if (!p) { p = h('p'); el.append(p); } else { p.append(document.createElement('br')); }
      p.append(document.createTextNode(line));
    });
  }

  function timeAgo(d) {
    var s = (Date.now() - new Date(d).getTime()) / 1000;
    if (isNaN(s)) return '';
    if (s < 3600) return 'Posted just now';
    if (s < 86400) return 'Posted ' + Math.floor(s / 3600) + ' hours ago';
    var days = Math.floor(s / 86400);
    if (days < 30) return 'Posted ' + days + (days === 1 ? ' day ago' : ' days ago');
    return 'Posted ' + new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function tags(job) {
    return [job.category, job.location, job.job_type, job.experience, job.salary]
      .filter(Boolean)
      .map(function (t, i) { return h('span', { class: 'tag' + (i === 4 ? ' green' : ''), text: t }); });
  }

  /* ---------- header and footer ---------- */
  function renderChrome() {
    var hd = $('#site-header');
    if (hd) {
      hd.textContent = '';
      hd.className = 'site-header';
      var items = [['/', 'Home', 'home'], ['/about', 'About', 'about'], ['/jobs', 'Jobs', 'jobs'], ['/contact', 'Contact', 'contact']];
      PAGES.filter(function (p) { return p.show_in_menu; }).forEach(function (p) {
        items.push(['/p/' + p.slug, p.title, 'p:' + p.slug]);
      });
      var words = SITE.site_name.trim().split(/\s+/);
      var mark = ((words[0] || 'S')[0] + (words[1] || 'H')[0]).toUpperCase();
      var ul = h('ul', { id: 'menu' });
      items.forEach(function (it) {
        var cur = page === it[2] || (it[2].indexOf('p:') === 0 && page === 'page' && location.pathname.replace(/\/$/, '') === it[0]);
        ul.append(h('li', null, h('a', { href: it[0], 'aria-current': cur ? 'page' : null, text: it[1] })));
      });
      if (authKnown && ME) {
        ul.append(h('li', null, h('a', { href: '/dashboard', 'aria-current': page === 'dashboard' ? 'page' : null, text: 'My Account' })));
        ul.append(h('li', null, h('button', { class: 'nav-link-btn', type: 'button', onclick: logout, text: 'Logout' })));
      } else {
        if (authKnown) ul.append(h('li', null, h('a', { href: '/login', 'aria-current': page === 'login' ? 'page' : null, text: 'Login' })));
        ul.append(h('li', null, h('a', { class: 'btn btn-primary btn-sm', href: '/register', text: 'Register Free' })));
      }
      var btn = h('button', { class: 'menu-btn', 'aria-label': 'Open menu', 'aria-expanded': 'false', text: '☰' });
      btn.addEventListener('click', function () {
        var open = ul.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      hd.append(h('div', { class: 'container nav' },
        h('a', { class: 'logo', href: '/', 'aria-label': SITE.site_name + ' home' },
          h('span', { class: 'logo-mark', text: mark }), h('span', { text: SITE.site_name })),
        h('nav', { 'aria-label': 'Main navigation' }, btn, ul)));
    }

    var ft = $('#site-footer');
    if (ft) {
      ft.textContent = '';
      var footer = h('footer');
      var links = [['/', 'Home'], ['/about', 'About'], ['/jobs', 'Jobs'], ['/register', 'Register'], ['/login', 'Login'], ['/contact', 'Contact']];
      var more = PAGES.map(function (p) { return h('a', { href: '/p/' + p.slug, text: p.title }); });
      footer.append(h('div', { class: 'container' },
        h('div', { class: 'cols' },
          h('div', null, h('h4', { text: SITE.site_name }), h('p', { text: SITE.tagline })),
          h('div', null, h('h4', { text: 'Quick Links' }), links.map(function (l) { return h('a', { href: l[0], text: l[1] }); }), more),
          h('div', null, h('h4', { text: 'Contact' }), h('a', { href: 'mailto:' + SITE.contact_email, text: SITE.contact_email }), h('a', { href: 'https://savihire.in', text: 'savihire.in' }))),
        h('p', { class: 'copy', text: '© ' + new Date().getFullYear() + ' ' + SITE.site_name + '. ' + (SITE.footer_note || '') })));
      ft.append(footer);
    }
  }

  function applySettings() {
    document.querySelectorAll('[data-s]').forEach(function (el) {
      var v = SITE[el.getAttribute('data-s')];
      if (v) el.textContent = v;
    });
    document.querySelectorAll('[data-s-rich]').forEach(function (el) {
      var v = SITE[el.getAttribute('data-s-rich')];
      if (v) rich(el, v);
    });
    document.querySelectorAll('[data-mail]').forEach(function (el) {
      var sub = el.getAttribute('data-subject');
      el.setAttribute('href', 'mailto:' + SITE.contact_email + (sub ? '?subject=' + encodeURIComponent(sub) : ''));
      if (el.hasAttribute('data-mail-text')) el.textContent = SITE.contact_email;
    });
  }

  /* ---------- jobs ---------- */
  function jobCard(j) {
    return h('article', { class: 'job-card' },
      h('div', null,
        h('h3', null, h('a', { href: '/job?id=' + j.id, text: j.title })),
        h('div', { class: 'co', text: j.company_label + ' · ' + timeAgo(j.created_at) }),
        h('div', { class: 'tags' }, tags(j)),
        j.excerpt ? h('p', { class: 'ex', text: j.excerpt + (j.excerpt.length >= 220 ? '…' : '') }) : null),
      h('div', { class: 'job-actions' },
        applyControl(j.id, 'btn-sm'),
        h('a', { class: 'btn btn-outline btn-sm', href: '/job?id=' + j.id, text: 'View Details' })));
  }

  /* Easy Apply: one click when logged in, otherwise go to login first */
  function applyControl(jobId, size) {
    var cls = 'btn ' + (size || 'btn-sm');
    if (ME && ME.applied_ids && ME.applied_ids.indexOf(jobId) >= 0) {
      return h('span', { class: cls + ' btn-done', text: 'Applied \u2713' });
    }
    var b = h('button', { class: cls + ' btn-primary', type: 'button', text: 'Easy Apply' });
    b.addEventListener('click', function () { easyApply(jobId, b, cls); });
    return b;
  }
  function easyApply(jobId, btn, cls) {
    if (!ME) { location.href = loginUrl(); return; }
    btn.disabled = true;
    btn.textContent = 'Applying...';
    post('/api/candidate?a=apply', { job_id: jobId }).then(function () {
      if (ME.applied_ids.indexOf(jobId) < 0) ME.applied_ids.push(jobId);
      btn.replaceWith(h('span', { class: cls + ' btn-done', text: 'Applied \u2713' }));
      toast('Applied successfully. We will contact you by email if your profile matches.');
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = 'Easy Apply';
      if (e.status === 401) { location.href = loginUrl(); return; }
      toast(e.message, true);
      if (e.needs === 'resume') setTimeout(function () { location.href = '/dashboard?tab=profile'; }, 1800);
    });
  }

  function emptyJobs(msg) {
    return h('div', { class: 'empty' },
      h('b', { text: msg || 'No openings right now' }),
      'New jobs are added regularly. Register once and we will contact you when a suitable job comes up.',
      h('div', { style: 'margin-top:16px' }, h('a', { class: 'btn btn-primary btn-sm', href: '/register', text: 'Register Free' })));
  }

  function initHome() {
    var box = $('#latest-jobs');
    if (!box) return;
    api('/api/public?r=jobs&limit=3').then(function (d) {
      box.textContent = '';
      if (!d.jobs.length) { box.append(emptyJobs()); return; }
      d.jobs.forEach(function (j) { box.append(jobCard(j)); });
    }).catch(function () {
      box.textContent = '';
      box.append(emptyJobs('Jobs will appear here soon'));
    });
  }

  function initJobs() {
    var list = $('#jobs-list'), q = $('#f-q'), cat = $('#f-cat'), loc = $('#f-loc'), count = $('#jobs-count');
    var all = [];
    function fill(sel, vals, label) {
      sel.textContent = '';
      sel.append(h('option', { value: '', text: label }));
      vals.forEach(function (v) { sel.append(h('option', { value: v, text: v })); });
    }
    function uniq(key) {
      var s = {};
      all.forEach(function (j) { if (j[key]) s[j[key]] = 1; });
      return Object.keys(s).sort();
    }
    function draw() {
      var t = q.value.trim().toLowerCase();
      var res = all.filter(function (j) {
        return (!cat.value || j.category === cat.value) &&
          (!loc.value || j.location === loc.value) &&
          (!t || (j.title + ' ' + j.category + ' ' + j.location + ' ' + (j.excerpt || '')).toLowerCase().indexOf(t) >= 0);
      });
      list.textContent = '';
      count.textContent = res.length + (res.length === 1 ? ' job found' : ' jobs found');
      if (!res.length) { list.append(emptyJobs(all.length ? 'No jobs match your search' : 'No openings right now')); return; }
      res.forEach(function (j) { list.append(jobCard(j)); });
    }
    api('/api/public?r=jobs').then(function (d) {
      all = d.jobs;
      fill(cat, uniq('category'), 'All categories');
      fill(loc, uniq('location'), 'All locations');
      draw();
    }).catch(function () {
      list.textContent = '';
      count.textContent = '';
      list.append(emptyJobs('Jobs could not be loaded'));
    });
    [q, cat, loc].forEach(function (el) { el.addEventListener('input', draw); });
  }

  function initJob() {
    var box = $('#job-box');
    var id = new URLSearchParams(location.search).get('id');
    function notFound() {
      box.textContent = '';
      box.append(h('div', { class: 'empty' }, h('b', { text: 'This job is not available' }),
        'It may be closed or removed.',
        h('div', { style: 'margin-top:16px' }, h('a', { class: 'btn btn-primary btn-sm', href: '/jobs', text: 'See all jobs' }))));
    }
    if (!id) return notFound();
    api('/api/public?r=job&id=' + encodeURIComponent(id)).then(function (d) {
      var j = d.job;
      document.title = j.title + ' | ' + SITE.site_name;
      $('#job-title').textContent = j.title;
      $('#job-sub').textContent = j.company_label + ' · ' + timeAgo(j.created_at);
      var desc = h('div', { class: 'prose' }), req = h('div', { class: 'prose' });
      rich(desc, j.description);
      rich(req, j.requirements);
      box.textContent = '';
      box.append(h('div', { class: 'job-detail' },
        h('div', { class: 'panel' },
          h('h3', { text: 'Job Description' }), j.description ? desc : h('p', { text: 'Details will be shared on request.' }),
          j.requirements ? [h('h3', { text: 'Requirements' }), req] : null),
        h('div', { class: 'panel' },
          h('h3', { text: 'Job Overview' }),
          h('div', { class: 'tags' }, tags(j)),
          h('p', { style: 'margin:18px 0 16px;color:#5b6578;font-size:.93rem', text: 'Registration is free. We never charge candidates.' }),
          applyControl(j.id, 'btn-block'))));
    }).catch(notFound);
  }

  /* ---------- custom pages made in admin: /p/<slug> ---------- */
  function initPage() {
    var slug = decodeURIComponent(location.pathname.replace(/\/$/, '').split('/').pop() || '');
    var body = $('#page-body');
    api('/api/public?r=page&slug=' + encodeURIComponent(slug)).then(function (d) {
      document.title = d.page.title + ' | ' + SITE.site_name;
      $('#page-title').textContent = d.page.title;
      $('#page-crumb').textContent = d.page.title;
      rich(body, d.page.body);
      if (!d.page.body) body.append(h('p', { text: 'This page has no content yet.' }));
    }).catch(function () {
      $('#page-title').textContent = 'Page not found';
      body.textContent = '';
      body.append(h('p', { text: 'Sorry, this page does not exist.' }), h('p', null, h('a', { href: '/', text: 'Go to home page' })));
    });
  }

  /* ---------- start ---------- */
  renderChrome();
  applySettings();

  var siteP = api('/api/public?r=site').then(function (d) {
    SITE = Object.assign({}, DEF, d.settings || {});
    PAGES = d.pages || [];
  }).catch(function () { /* keep defaults */ });
  var meP = api('/api/candidate?a=me').then(function (d) {
    ME = d && d.loggedIn ? d : null;
  }).catch(function () { ME = null; });

  var ready = Promise.all([siteP, meP]).then(function () {
    authKnown = true;
    renderChrome();
    applySettings();
  });

  // Small toolkit shared with portal.js (login, register, dashboard pages)
  window.SH = {
    h: h, $: $, api: api, post: post, toast: toast, rich: rich, logout: logout,
    getMe: function () { return ME; }, setMe: function (v) { ME = v; }, ready: ready
  };

  ready.then(function () {
    if (page === 'page') initPage();
    if (page === 'home') initHome();
    if (page === 'jobs') initJobs();
    if (page === 'job') initJob();
  });
})();
