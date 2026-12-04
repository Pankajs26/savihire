/* Savi Hire Consultancy - admin panel */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------- helpers (text only, nothing is inserted as HTML) ---------- */
  function h(tag, attrs) {
    var e = document.createElement(tag), val;
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k === 'class') e.className = v;
        else if (k === 'text') e.textContent = v;
        else if (k === 'value') val = v;
        else if (k === 'checked') e.checked = true;
        else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
      });
    }
    kids(e, Array.prototype.slice.call(arguments, 2));
    if (val !== undefined) e.value = val;
    return e;
  }
  function kids(e, list) {
    list.forEach(function (c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) kids(e, c);
      else e.append(c && c.nodeType ? c : document.createTextNode(String(c)));
    });
  }
  function s(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    kids(e, Array.prototype.slice.call(arguments, 2));
    return e;
  }
  function fmt(d) {
    try { return new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); }
    catch (e) { return String(d); }
  }
  function fmtDate(d) {
    try { return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return String(d); }
  }
  function toast(msg, bad) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { t.className = 'toast'; }, 3200);
  }

  function call(a, opts) {
    opts = opts || {};
    var query = new URLSearchParams(Object.assign({ a: a }, opts.query || {}));
    return fetch('/api/admin?' + query.toString(), {
      method: opts.body ? 'POST' : 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin'
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401) { showLogin(); throw new Error('Please log in again.'); }
        if (r.status === 503) throw new Error('Setup not finished: ' + (d.detail || 'database or login settings missing') + ' (see setup guide).');
        if (!r.ok) throw new Error(d.error || 'Something went wrong.');
        return d;
      });
    });
  }

  var V = function () { return $('#view'); };
  function setView() {
    var v = V();
    v.textContent = '';
    kids(v, Array.prototype.slice.call(arguments));
  }
  function loading() { return h('div', { class: 'loading', text: 'Loading...' }); }
  function showError(err) { setView(h('div', { class: 'err-box', text: err.message || 'Error' })); }
  function pageHead(title, sub, actions) {
    return h('div', { class: 'page-head' },
      h('div', null, h('h1', { text: title }), sub ? h('p', { text: sub }) : null),
      actions ? h('div', { class: 'head-actions' }, actions) : null);
  }
  function badge(st) { return h('span', { class: 'badge b-' + st, text: st }); }
  function sel(options, value, attrs) {
    var e = h('select', attrs);
    options.forEach(function (o) {
      var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
      e.append(h('option', { value: v, text: l }));
    });
    e.value = value == null ? '' : value;
    return e;
  }
  function table(headers, rows, emptyText) {
    var tb = h('tbody');
    if (!rows.length) tb.append(h('tr', null, h('td', { class: 'empty-row', colspan: String(headers.length), text: emptyText || 'Nothing here yet.' })));
    rows.forEach(function (r) { tb.append(h('tr', null, r.map(function (c) { return h('td', null, c); }))); });
    return h('div', { class: 'table-wrap' }, h('table', null,
      h('thead', null, h('tr', null, headers.map(function (x) { return h('th', { text: x }); }))), tb));
  }

  /* ---------- modal ---------- */
  function openModal(title, content) {
    var m = $('#modal');
    m.textContent = '';
    m.append(h('div', { class: 'modal-box' },
      h('div', { class: 'modal-head' }, h('h2', { text: title }), h('button', { class: 'modal-x', 'aria-label': 'Close', onclick: closeModal, text: '×' })),
      content));
    m.classList.remove('hidden');
  }
  function closeModal() { $('#modal').classList.add('hidden'); }
  $('#modal').addEventListener('click', function (e) { if (e.target === this) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

  /* ---------- charts (plain SVG) ---------- */
  var STATUS_COLORS = { new: '#3b6cf6', contacted: '#ff8a2a', shortlisted: '#7c5cf0', placed: '#2bb673', rejected: '#e5484d' };

  function lastMonths() {
    var out = [], now = new Date();
    for (var i = 5; i >= 0; i--) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push({ key: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), label: d.toLocaleString('en-IN', { month: 'short' }) });
    }
    return out;
  }
  function series(months, rows) {
    var map = {};
    rows.forEach(function (r) { map[r.k] = r.n; });
    return months.map(function (m) { return map[m.key] || 0; });
  }
  function niceMax(v) { return v <= 4 ? 4 : Math.ceil(v / 4) * 4; }

  function ring(pct, color) {
    var R = 24, C = 2 * Math.PI * R, len = C * Math.min(Math.max(pct, 0), 100) / 100;
    return s('svg', { viewBox: '0 0 60 60', width: '62', height: '62', role: 'img', 'aria-label': pct + ' percent' },
      s('circle', { cx: 30, cy: 30, r: R, fill: 'none', stroke: '#eef2fb', 'stroke-width': 7 }),
      s('circle', { cx: 30, cy: 30, r: R, fill: 'none', stroke: color, 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-dasharray': len + ' ' + (C - len), transform: 'rotate(-90 30 30)' }),
      s('text', { x: 30, y: 34, 'text-anchor': 'middle', 'font-size': 12, 'font-weight': 700, fill: '#1c2340' }, pct + '%'));
  }

  function donut(parts, total) {
    var R = 62, C = 2 * Math.PI * R, off = 0;
    var svg = s('svg', { viewBox: '0 0 180 180', width: '190', height: '190', role: 'img', 'aria-label': 'Candidates by status' },
      s('circle', { cx: 90, cy: 90, r: R, fill: 'none', stroke: '#eef2fb', 'stroke-width': 22 }));
    if (total > 0) {
      parts.forEach(function (p) {
        if (!p.n) return;
        var len = C * p.n / total;
        svg.append(s('circle', { cx: 90, cy: 90, r: R, fill: 'none', stroke: p.color, 'stroke-width': 22, 'stroke-dasharray': len + ' ' + (C - len), 'stroke-dashoffset': -off, transform: 'rotate(-90 90 90)' }));
        off += len;
      });
    }
    svg.append(s('text', { x: 90, y: 90, 'text-anchor': 'middle', 'font-size': 28, 'font-weight': 700, fill: '#1c2340' }, String(total)));
    svg.append(s('text', { x: 90, y: 110, 'text-anchor': 'middle', 'font-size': 11, fill: '#6b7894' }, 'Candidates'));
    return svg;
  }

  function chartFrame(W, H, padL, padB, padT, max) {
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    for (var i = 0; i <= 4; i++) {
      var y = padT + (H - padB - padT) * i / 4;
      svg.append(s('line', { x1: padL, x2: W - 8, y1: y, y2: y, stroke: '#e9edf6', 'stroke-width': 1 }));
      svg.append(s('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', 'font-size': 10, fill: '#8a95ad' }, String(Math.round(max - max * i / 4))));
    }
    return svg;
  }

  function barChart(labels, vals, color) {
    var W = 460, H = 220, padL = 30, padB = 26, padT = 10, max = niceMax(Math.max.apply(null, vals.concat([1])));
    var svg = chartFrame(W, H, padL, padB, padT, max);
    var slot = (W - padL - 8) / vals.length, bw = Math.min(34, slot * 0.55);
    vals.forEach(function (v, i) {
      var bh = (H - padB - padT) * v / max, x = padL + slot * i + (slot - bw) / 2, y = H - padB - bh;
      svg.append(s('rect', { x: x, y: y, width: bw, height: Math.max(bh, 0), rx: 5, fill: color }));
      if (v) svg.append(s('text', { x: x + bw / 2, y: y - 4, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: '#44506e' }, String(v)));
      svg.append(s('text', { x: x + bw / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': 10, fill: '#8a95ad' }, labels[i]));
    });
    return svg;
  }

  function areaChart(labels, vals, color) {
    var W = 460, H = 220, padL = 30, padB = 26, padT = 10, max = niceMax(Math.max.apply(null, vals.concat([1])));
    var svg = chartFrame(W, H, padL, padB, padT, max);
    var step = (W - padL - 16) / Math.max(vals.length - 1, 1);
    var pts = vals.map(function (v, i) { return [padL + 8 + step * i, H - padB - (H - padB - padT) * v / max]; });
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    svg.append(s('path', { d: line + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + (H - padB) + ' L' + pts[0][0].toFixed(1) + ' ' + (H - padB) + ' Z', fill: color, 'fill-opacity': 0.16 }));
    svg.append(s('path', { d: line, fill: 'none', stroke: color, 'stroke-width': 3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    pts.forEach(function (p, i) {
      svg.append(s('circle', { cx: p[0], cy: p[1], r: 4, fill: '#fff', stroke: color, 'stroke-width': 2.5 }));
      svg.append(s('text', { x: p[0], y: H - 8, 'text-anchor': 'middle', 'font-size': 10, fill: '#8a95ad' }, labels[i]));
    });
    return svg;
  }

  /* ---------- views ---------- */
  var TABS = [
    ['dashboard', 'Dashboard', '📊'],
    ['jobs', 'Jobs', '💼'],
    ['candidates', 'Candidates', '👥'],
    ['applications', 'Applications', '📨'],
    ['pages', 'Pages', '📄'],
    ['settings', 'Site Settings', '⚙️'],
    ['account', 'Account', '🔐']
  ];
  var VIEWS = {};
  var cf = { q: '', status: '', job: '' };   // candidate filters

  function setActive(tab) {
    history.replaceState(null, '', '#' + tab);
    document.querySelectorAll('#side-nav button').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tab);
    });
    $('#sidebar').classList.remove('open');
  }

  function go(tab) {
    if (!VIEWS[tab]) tab = 'dashboard';
    setActive(tab);
    setView(loading());
    Promise.resolve().then(function () { return VIEWS[tab](); }).catch(showError);
  }

  /* ----- dashboard ----- */
  VIEWS.dashboard = function () {
    return call('stats').then(function (d) {
      var t = d.totals, months = lastMonths();
      var labels = months.map(function (m) { return m.label; });
      var byStatus = {};
      d.byStatus.forEach(function (x) { byStatus[x.status] = x.n; });
      var total = t.candidates || 0;
      function pct(k) { return total ? Math.round((byStatus[k] || 0) * 100 / total) : 0; }

      function stat(icon, bg, num, label, tab, filter) {
        return h('div', { class: 'card stat', onclick: function () { if (filter) Object.assign(cf, filter); go(tab); } },
          h('div', { class: 'ic', style: 'background:' + bg, text: icon }),
          h('div', null, h('b', { text: String(num) }), h('span', { text: label })));
      }
      var parts = ['new', 'contacted', 'shortlisted', 'placed', 'rejected'].map(function (k) {
        return { label: k, n: byStatus[k] || 0, color: STATUS_COLORS[k] };
      });

      setView(
        pageHead('Dashboard', 'A quick look at your consultancy', [
          h('button', { class: 'btn btn-light btn-sm', onclick: function () { go('dashboard'); }, text: 'Refresh' })]),
        h('div', { class: 'grid4' },
          stat('👥', '#e6eeff', t.candidates, 'Total candidates', 'candidates', { q: '', status: '', job: '' }),
          stat('🆕', '#fff1e0', t.new_candidates, 'New, not yet reviewed', 'candidates', { q: '', status: 'new', job: '' }),
          stat('💼', '#e1f6ec', t.open_jobs, 'Open jobs (of ' + t.total_jobs + ')', 'jobs'),
          stat('📨', '#efe9ff', t.applications, 'Job applications', 'applications')),
        h('div', { class: 'grid2' },
          h('div', { class: 'card chart' }, h('h3', null, 'New registrations', h('small', { text: 'last 6 months' })),
            barChart(labels, series(months, d.monthlyCandidates), '#3b6cf6')),
          h('div', { class: 'card' }, h('h3', null, 'Candidates by status'),
            h('div', { class: 'donut-wrap' }, donut(parts, total),
              h('div', { class: 'legend' }, parts.map(function (p) {
                return h('span', null, h('i', { style: 'background:' + p.color }), p.label + ' (' + p.n + ')');
              }))))),
        h('div', { class: 'grid3' },
          h('div', { class: 'card ring-card' }, ring(pct('shortlisted'), '#7c5cf0'), h('div', null, h('b', { text: String(byStatus.shortlisted || 0) }), h('span', { text: 'Shortlisted' }))),
          h('div', { class: 'card ring-card' }, ring(pct('contacted'), '#ff8a2a'), h('div', null, h('b', { text: String(byStatus.contacted || 0) }), h('span', { text: 'Contacted' }))),
          h('div', { class: 'card ring-card' }, ring(pct('placed'), '#2bb673'), h('div', null, h('b', { text: String(byStatus.placed || 0) }), h('span', { text: 'Placed' })))),
        h('div', { class: 'grid2' },
          h('div', { class: 'card chart' }, h('h3', null, 'Job applications', h('small', { text: 'last 6 months' })),
            areaChart(labels, series(months, d.monthlyApplications), '#2bb673')),
          h('div', { class: 'card' }, h('h3', null, 'Top jobs by applicants'),
            d.topJobs.length ? h('ul', { class: 'mini-list' }, d.topJobs.map(function (j) {
              return h('li', null, h('div', null, j.title, h('small', { text: j.status })), h('b', { text: String(j.applicants) }));
            })) : h('p', { class: 'muted', text: 'No jobs yet. Post your first job.' }))),
        h('div', { class: 'card' }, h('h3', null, 'Latest registrations'),
          d.recent.length ? h('ul', { class: 'mini-list' }, d.recent.map(function (c) {
            return h('li', null,
              h('div', null, c.name, h('small', { text: (c.city || '') + (c.job_title ? ' · applied: ' + c.job_title : ' · general registration') })),
              h('span', { class: 'muted', text: fmt(c.created_at) }));
          })) : h('p', { class: 'muted', text: 'No registrations yet. They will appear here.' })));
    });
  };

  /* ----- jobs ----- */
  VIEWS.jobs = function () {
    return call('jobs').then(function (d) {
      var rows = d.jobs.map(function (j) {
        return [
          h('div', null, h('b', { text: j.title }), h('small', { text: j.company_label })),
          j.category || '-', j.location || '-',
          h('a', { href: '#candidates', onclick: function (e) { e.preventDefault(); cf = { q: '', status: '', job: String(j.id) }; go('candidates'); }, text: String(j.applicants) }),
          badge(j.status), fmtDate(j.created_at),
          h('div', { class: 'actions' },
            h('button', { class: 'btn btn-light btn-sm', onclick: function () { jobForm(j); }, text: 'Edit' }),
            h('button', { class: 'btn btn-light btn-sm', onclick: function () { toggleJob(j); }, text: j.status === 'open' ? 'Close' : 'Reopen' }),
            h('button', { class: 'btn btn-danger btn-sm', onclick: function () { delJob(j); }, text: 'Delete' }))
        ];
      });
      setView(pageHead('Jobs', 'Jobs you post here appear on the website. Company name stays hidden.', [
        h('button', { class: 'btn btn-primary', onclick: function () { jobForm(null); }, text: '+ Post New Job' })]),
        table(['Job', 'Category', 'Location', 'Applicants', 'Status', 'Posted', 'Actions'], rows, 'No jobs yet. Click "Post New Job".'));
    });
  };
  function toggleJob(j) {
    var body = Object.assign({}, j, { status: j.status === 'open' ? 'closed' : 'open' });
    call('job_save', { body: body }).then(function () { toast('Job updated'); go('jobs'); }).catch(function (e) { toast(e.message, true); });
  }
  function delJob(j) {
    if (!confirm('Delete "' + j.title + '"? Its applications will also be removed.')) return;
    call('job_delete', { body: { id: j.id } }).then(function () { toast('Job deleted'); go('jobs'); }).catch(function (e) { toast(e.message, true); });
  }
  function jobForm(job) {
    job = job || { title: '', company_label: 'A Leading Company', category: '', location: '', job_type: 'Full Time', experience: '', salary: '', description: '', requirements: '', status: 'open' };
    var f = {};
    function fld(label, key, el, help) {
      f[key] = el;
      return h('label', null, label, el, help ? h('small', { text: help }) : null);
    }
    var form = h('form', { class: 'card form-card', onsubmit: function (e) {
      e.preventDefault();
      var body = { id: job.id };
      Object.keys(f).forEach(function (k) { body[k] = f[k].value; });
      var btn = form.querySelector('button[type=submit]'); btn.disabled = true;
      call('job_save', { body: body }).then(function () { toast('Job saved'); go('jobs'); })
        .catch(function (err) { toast(err.message, true); btn.disabled = false; });
    } },
      h('div', { class: 'form-grid' },
        fld('Job Title *', 'title', h('input', { value: job.title, required: true, maxlength: '120', placeholder: 'e.g. Sales Executive' })),
        fld('Company shown on website', 'company_label', h('input', { value: job.company_label, maxlength: '80', placeholder: 'A Leading Company' }), 'Keep it general to hide the real company name.'),
        fld('Category', 'category', h('input', { value: job.category, maxlength: '60', placeholder: 'e.g. Sales, IT, Accounts' })),
        fld('Location', 'location', h('input', { value: job.location, maxlength: '80', placeholder: 'e.g. Gurgaon' })),
        fld('Job Type', 'job_type', sel(['Full Time', 'Part Time', 'Contract', 'Internship', 'Work From Home'], job.job_type)),
        fld('Experience', 'experience', h('input', { value: job.experience, maxlength: '60', placeholder: 'e.g. 1-3 years or Fresher' })),
        fld('Salary', 'salary', h('input', { value: job.salary, maxlength: '60', placeholder: 'e.g. 20,000 - 30,000 per month' })),
        fld('Status', 'status', sel([['open', 'Open (visible on website)'], ['closed', 'Closed (hidden)']], job.status))),
      fld('Job Description', 'description', h('textarea', { value: job.description, rows: '6', maxlength: '5000' }), 'Use a new line with "- " for bullet points and "## " for headings.'),
      fld('Requirements', 'requirements', h('textarea', { value: job.requirements, rows: '4', maxlength: '3000' })),
      h('div', { class: 'form-actions' },
        h('button', { class: 'btn btn-primary', type: 'submit', text: job.id ? 'Save Changes' : 'Post Job' }),
        h('button', { class: 'btn btn-light', type: 'button', onclick: function () { go('jobs'); }, text: 'Cancel' })));
    setView(pageHead(job.id ? 'Edit Job' : 'Post New Job'), form);
  }

  /* ----- candidates ----- */
  var STATUS_C = ['new', 'contacted', 'shortlisted', 'placed', 'rejected'];
  var STATUS_A = ['applied', 'shortlisted', 'interview', 'placed', 'rejected'];

  VIEWS.candidates = function () {
    return Promise.all([call('jobs'), call('candidates', { query: cf })]).then(function (res) {
      var jobs = res[0].jobs, list = res[1].candidates;
      var q = h('input', { type: 'search', value: cf.q, placeholder: 'Search name, email, city, skill' });
      var st = sel([['', 'All statuses']].concat(STATUS_C.map(function (x) { return [x, x]; })), cf.status);
      var jb = sel([['', 'All jobs']].concat(jobs.map(function (j) { return [String(j.id), j.title]; })), cf.job);
      function apply() { cf = { q: q.value.trim(), status: st.value, job: jb.value }; go('candidates'); }
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') apply(); });
      st.addEventListener('change', apply);
      jb.addEventListener('change', apply);

      var rows = list.map(function (c) {
        return [
          h('div', null, h('b', { text: c.name }), h('small', { text: fmtDate(c.created_at) })),
          h('div', null, c.email, c.phone ? h('small', { text: c.phone }) : null),
          c.city || '-',
          h('div', null, c.qualification || '-', h('small', { text: c.experience || '' })),
          c.jobs.length ? h('div', null, c.jobs.map(function (j) { return h('small', { text: '• ' + j.title }); })) : h('span', { class: 'muted', text: 'General' }),
          c.has_resume ? h('span', { class: 'badge b-open', text: 'Resume' }) : h('span', { class: 'muted', text: '-' }),
          badge(c.status),
          h('button', { class: 'btn btn-light btn-sm', onclick: function () { candidateModal(c); }, text: 'View' })
        ];
      });
      setView(
        pageHead('Candidates', list.length + ' shown (latest 500)', [
          h('button', { class: 'btn btn-light', onclick: function () { window.location.href = '/api/admin?a=export_csv'; }, text: 'Download CSV' })]),
        h('div', { class: 'filters' }, q, st, jb, h('button', { class: 'btn btn-primary', onclick: apply, text: 'Search' })),
        table(['Candidate', 'Contact', 'City', 'Education / Exp.', 'Applied for', 'Resume', 'Status', ''], rows, 'No candidates found.'));
    });
  };

  function candidateModal(c) {
    function row(k, v) { return [h('dt', { text: k }), h('dd', null, v || '-')]; }
    var resume = '-';
    if (c.has_resume) resume = h('a', { href: '/api/admin?a=file&id=' + c.id + '&kind=resume', text: 'Download uploaded resume' });
    else if (/^https?:\/\//i.test(c.resume_link || '')) resume = h('a', { href: c.resume_link, target: '_blank', rel: 'noopener noreferrer', text: 'Open resume link' });
    var newPw = h('input', { type: 'text', placeholder: 'New password (min 8 characters)', maxlength: '100', autocomplete: 'off' });
    var status = sel(STATUS_C.map(function (x) { return [x, x]; }), c.status);
    var notes = h('textarea', { value: c.notes || '', rows: '3', maxlength: '2000', placeholder: 'Your private notes (not visible to the candidate)' });
    var body = h('div', null,
      c.has_photo ? h('img', { class: 'cand-photo', alt: '', src: '/api/admin?a=file&id=' + c.id + '&kind=photo' }) : null,
      h('dl', { class: 'detail-grid' },
        row('Name', c.name),
        row('Headline', c.headline), row('About', c.about),
        row('Email', h('a', { href: 'mailto:' + c.email, text: c.email })),
        row('Phone', c.phone), row('City', c.city), row('Qualification', c.qualification), row('Experience', c.experience),
        row('Preferred role', c.preferred_role), row('Preferred location', c.preferred_location), row('Skills', c.skills),
        row('Current salary', c.current_salary), row('Expected salary', c.expected_salary), row('Notice period', c.notice_period),
        row('Resume', resume), row('Message', c.message), row('Registered', fmt(c.created_at)),
        row('Portal account', c.has_account ? 'Yes, can login' + (c.last_login ? ' (last login ' + fmt(c.last_login) + ')' : '') : 'No (old form entry, no login)'),
        row('Applied jobs', c.jobs.length ? h('div', null, c.jobs.map(function (j) { return h('div', null, j.title + ' ', badge(j.status), ' ', h('small', { text: fmtDate(j.applied_at) })); })) : 'General registration only')),
      h('label', null, 'Status', status),
      h('label', null, 'Notes', notes),
      c.has_account ? h('label', null, 'Reset candidate password',
        newPw,
        h('small', { text: 'Candidate forgot the password? Set a new one here and tell them by email. They can change it after login.' }),
        h('button', { class: 'btn btn-light btn-sm', type: 'button', style: 'margin-top:8px', text: 'Set new password', onclick: function () {
          if (newPw.value.length < 8) { toast('Password must be at least 8 characters', true); return; }
          call('reset_password', { body: { id: c.id, password: newPw.value } })
            .then(function () { newPw.value = ''; toast('Password changed. Tell the candidate the new password.'); })
            .catch(function (e) { toast(e.message, true); });
        } })) : null,
      h('div', { class: 'form-actions' },
        h('button', { class: 'btn btn-primary', text: 'Save', onclick: function () {
          call('candidate_update', { body: { id: c.id, status: status.value, notes: notes.value } })
            .then(function () { toast('Saved'); closeModal(); go('candidates'); })
            .catch(function (e) { toast(e.message, true); });
        } }),
        h('button', { class: 'btn btn-danger', text: 'Delete', onclick: function () {
          if (!confirm('Delete ' + c.name + ' permanently?')) return;
          call('candidate_delete', { body: { id: c.id } })
            .then(function () { toast('Deleted'); closeModal(); go('candidates'); })
            .catch(function (e) { toast(e.message, true); });
        } })));
    openModal(c.name, body);
  }

  /* ----- applications ----- */
  VIEWS.applications = function () {
    return call('applications').then(function (d) {
      var all = d.applications;
      var jobNames = {};
      all.forEach(function (a) { jobNames[a.job_id] = a.job_title; });
      var jb = sel([['', 'All jobs']].concat(Object.keys(jobNames).map(function (id) { return [id, jobNames[id]]; })), '');
      var st = sel([['', 'All statuses']].concat(STATUS_A.map(function (x) { return [x, x]; })), '');
      var holder = h('div');
      function draw() {
        var rows = all.filter(function (a) {
          return (!jb.value || String(a.job_id) === jb.value) && (!st.value || a.status === st.value);
        }).map(function (a) {
          var s2 = sel(STATUS_A.map(function (x) { return [x, x]; }), a.status);
          s2.addEventListener('change', function () {
            call('application_status', { body: { id: a.id, status: s2.value } })
              .then(function () { a.status = s2.value; toast('Status updated'); })
              .catch(function (e) { toast(e.message, true); });
          });
          return [
            fmt(a.created_at),
            h('div', null, h('b', { text: a.name }), h('small', { text: a.email + (a.phone ? ' · ' + a.phone : '') })),
            a.city || '-',
            h('b', { text: a.job_title }),
            s2
          ];
        });
        holder.textContent = '';
        holder.append(table(['Applied on', 'Candidate', 'City', 'Applied for', 'Status'], rows, 'No applications yet.'));
      }
      jb.addEventListener('change', draw);
      st.addEventListener('change', draw);
      setView(pageHead('Applications', 'Which candidate applied for which job'), h('div', { class: 'filters' }, jb, st), holder);
      draw();
    });
  };

  /* ----- pages ----- */
  VIEWS.pages = function () {
    return call('pages').then(function (d) {
      var rows = d.pages.map(function (p) {
        return [
          h('div', null, h('b', { text: p.title }), h('small', { text: '/p/' + p.slug })),
          p.show_in_menu ? 'Yes' : 'No',
          h('span', { class: 'badge b-' + (p.published ? 'open' : 'closed'), text: p.published ? 'published' : 'hidden' }),
          h('div', { class: 'actions' },
            h('a', { class: 'btn btn-light btn-sm', href: '/p/' + p.slug, target: '_blank', rel: 'noopener', text: 'View' }),
            h('button', { class: 'btn btn-light btn-sm', onclick: function () { pageForm(p); }, text: 'Edit' }),
            h('button', { class: 'btn btn-danger btn-sm', onclick: function () {
              if (!confirm('Delete page "' + p.title + '"?')) return;
              call('page_delete', { body: { id: p.id } }).then(function () { toast('Page deleted'); go('pages'); }).catch(function (e) { toast(e.message, true); });
            }, text: 'Delete' }))
        ];
      });
      setView(pageHead('Pages', 'Make extra pages like Services, FAQ or Terms. They get their own address.', [
        h('button', { class: 'btn btn-primary', onclick: function () { pageForm(null); }, text: '+ New Page' })]),
        table(['Page', 'In menu', 'Published', 'Actions'], rows, 'No pages yet.'));
    });
  };
  function pageForm(p) {
    p = p || { title: '', slug: '', body: '', show_in_menu: false, published: true, sort_order: 0 };
    var title = h('input', { value: p.title, required: true, maxlength: '100', placeholder: 'e.g. Our Services' });
    var slug = h('input', { value: p.slug, maxlength: '60', placeholder: 'our-services (auto if empty)' });
    var body = h('textarea', { value: p.body, rows: '12', maxlength: '20000' });
    var menu = h('input', { type: 'checkbox', checked: p.show_in_menu });
    var pub = h('input', { type: 'checkbox', checked: p.published });
    var sort = h('input', { type: 'number', value: String(p.sort_order), min: '-1000', max: '1000' });
    var form = h('form', { class: 'card form-card', onsubmit: function (e) {
      e.preventDefault();
      var btn = form.querySelector('button[type=submit]'); btn.disabled = true;
      call('page_save', { body: { id: p.id, title: title.value, slug: slug.value, body: body.value, show_in_menu: menu.checked, published: pub.checked, sort_order: sort.value } })
        .then(function () { toast('Page saved'); go('pages'); })
        .catch(function (err) { toast(err.message, true); btn.disabled = false; });
    } },
      h('div', { class: 'form-grid' },
        h('label', null, 'Page Title *', title),
        h('label', null, 'Page Address', slug, h('small', { text: 'Opens at savihire.in/p/your-address' }))),
      h('label', null, 'Page Content', body),
      h('div', { class: 'help' }, 'How to write: a blank line starts a new paragraph. Start a line with ', h('code', { text: '## ' }), ' for a heading and with ', h('code', { text: '- ' }), ' for bullet points.'),
      h('div', { class: 'form-grid' },
        h('div', null,
          h('label', { class: 'check-row' }, menu, 'Show in top menu'),
          h('label', { class: 'check-row' }, pub, 'Published (visible to everyone)')),
        h('label', null, 'Menu order', sort, h('small', { text: 'Smaller number comes first.' }))),
      h('div', { class: 'form-actions' },
        h('button', { class: 'btn btn-primary', type: 'submit', text: 'Save Page' }),
        h('button', { class: 'btn btn-light', type: 'button', onclick: function () { go('pages'); }, text: 'Cancel' })));
    setView(pageHead(p.id ? 'Edit Page' : 'New Page'), form);
  }

  /* ----- settings ----- */
  var SETTING_FIELDS = [
    ['site_name', 'Website / Company Name', 'input', ''],
    ['tagline', 'Tagline (shown in footer)', 'input', ''],
    ['contact_email', 'Contact Email', 'input', 'Shown on Contact page and footer. Candidates and companies write here.'],
    ['hero_title', 'Home Page Main Heading', 'input', ''],
    ['hero_subtitle', 'Home Page Sub-heading', 'textarea', ''],
    ['about_title', 'About Page Title', 'input', ''],
    ['about_body', 'About Page Text', 'textarea', 'Blank line = new paragraph. "## " = heading. "- " = bullet point.'],
    ['fraud_notice', 'Fraud Warning Text', 'textarea', 'Shown on Home and Contact pages.'],
    ['footer_note', 'Footer Note', 'textarea', '']
  ];
  VIEWS.settings = function () {
    return call('settings').then(function (d) {
      var f = {};
      var form = h('form', { class: 'card form-card', onsubmit: function (e) {
        e.preventDefault();
        var values = {};
        Object.keys(f).forEach(function (k) { values[k] = f[k].value; });
        var btn = form.querySelector('button[type=submit]'); btn.disabled = true;
        call('settings_save', { body: { values: values } })
          .then(function () { toast('Settings saved. Website updates within a minute.'); btn.disabled = false; })
          .catch(function (err) { toast(err.message, true); btn.disabled = false; });
      } });
      SETTING_FIELDS.forEach(function (x) {
        var el = x[2] === 'textarea' ? h('textarea', { value: d.settings[x[0]] || '', rows: x[0] === 'about_body' ? '10' : '3' }) : h('input', { value: d.settings[x[0]] || '' });
        f[x[0]] = el;
        form.append(h('label', null, x[1], el, x[3] ? h('small', { text: x[3] }) : null));
      });
      form.append(h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-primary', type: 'submit', text: 'Save Settings' })));
      setView(pageHead('Site Settings', 'Change website text, email and About page from here'), form);
    });
  };

  /* ----- account ----- */
  VIEWS.account = function () {
    var cur = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    var nw = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '10' });
    var nw2 = h('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '10' });
    var form = h('form', { class: 'card form-card', onsubmit: function (e) {
      e.preventDefault();
      if (nw.value !== nw2.value) { toast('New passwords do not match', true); return; }
      call('change_password', { body: { current: cur.value, next: nw.value } })
        .then(function () { toast('Password changed'); form.reset(); })
        .catch(function (err) { toast(err.message, true); });
    } },
      h('div', { class: 'help', text: 'Use at least 10 characters. After you change it here, the old password in Vercel settings no longer works for login.' }),
      h('label', null, 'Current Password', cur),
      h('label', null, 'New Password', nw),
      h('label', null, 'Confirm New Password', nw2),
      h('div', { class: 'form-actions' }, h('button', { class: 'btn btn-primary', type: 'submit', text: 'Change Password' }),
        h('button', { class: 'btn btn-light', type: 'button', onclick: logout, text: 'Logout' })));
    setView(pageHead('Account'), form);
    return Promise.resolve();
  };

  /* ---------- login / app shell ---------- */
  function showLogin() {
    $('#app').classList.add('hidden');
    $('#login').classList.remove('hidden');
  }
  function showApp(email) {
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#who').textContent = email || '';
    var nav = $('#side-nav');
    if (!nav.children.length) {
      TABS.forEach(function (t) {
        nav.append(h('button', { 'data-tab': t[0], onclick: function () { if (t[0] === 'candidates') cf = { q: '', status: '', job: '' }; go(t[0]); } },
          h('span', { text: t[2] }), h('span', { text: t[1] })));
      });
    }
    go((location.hash || '#dashboard').slice(1));
  }
  function logout() {
    fetch('/api/auth?action=logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(function () { showLogin(); });
  }

  $('#logout').addEventListener('click', logout);
  $('#menu-toggle').addEventListener('click', function () { $('#sidebar').classList.toggle('open'); });
  $('#top-newjob').addEventListener('click', function () { setActive('jobs'); jobForm(null); });
  $('#top-search').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { cf = { q: this.value.trim(), status: '', job: '' }; go('candidates'); }
  });

  $('#loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('#l-btn'), err = $('#l-err');
    err.textContent = '';
    btn.disabled = true;
    fetch('/api/auth?action=login', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: $('#l-email').value, password: $('#l-pass').value })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(r.status === 503 ? 'Setup is not finished yet. Please check the setup guide.' : (d.error || 'Login failed.'));
        $('#l-pass').value = '';
        showApp($('#l-email').value);
      });
    }).catch(function (x) { err.textContent = x.message; }).then(function () { btn.disabled = false; });
  });

  function boot() {
    fetch('/api/auth?action=me', { credentials: 'same-origin' }).then(function (r) {
      return r.json().then(function (d) { return d; });
    }).then(function (d) {
      if (!d.configured) {
        var n = $('#setup-note');
        n.classList.remove('hidden');
        n.textContent = '';
        n.append('Setup needed: add these in Vercel (Settings, Environment Variables): ',
          h('code', { text: 'ADMIN_EMAIL' }), ', ', h('code', { text: 'ADMIN_PASSWORD' }), ' and ',
          h('code', { text: 'SESSION_SECRET' }), ' (16+ random characters), then redeploy.');
      }
      if (d.loggedIn) showApp(d.email); else showLogin();
    }).catch(function () {
      var n = $('#setup-note');
      n.classList.remove('hidden');
      n.textContent = 'Could not reach the server. If you just deployed, wait a minute and refresh. If it still fails, the api folder was not deployed.';
      showLogin();
    });
  }
  boot();
})();
