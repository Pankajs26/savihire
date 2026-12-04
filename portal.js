/* Savi Hire Consultancy - candidate portal: login, register, dashboard */
(function () {
  'use strict';
  var SH = window.SH;
  if (!SH) return;
  var h = SH.h, $ = SH.$, toast = SH.toast;
  var page = document.body.getAttribute('data-page') || '';

  var QUAL = ['10th / 12th', 'Diploma / ITI', 'Graduate', 'Post Graduate', 'Other'];
  var EXPS = ['Fresher', 'Less than 1 year', '1 - 3 years', '3 - 5 years', '5+ years'];
  var NOTICE = ['', 'Immediately', '15 days', '1 month', '2 months', '3 months'];

  function nextUrl() {
    var n = new URLSearchParams(location.search).get('next') || '';
    return /^\/(?![\/\\])/.test(n) ? n : '/dashboard';
  }
  function busy(btn, on, text) { btn.disabled = on; if (text) btn.textContent = text; }
  function say(el, text, good) { el.className = 'msg ' + (good ? 'ok' : 'err'); el.textContent = text; }
  function clear(el) { el.className = 'msg'; el.textContent = ''; }
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function fileKB(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }

  /* ---------------- login ---------------- */
  function initLogin() {
    if (SH.getMe()) { location.replace(nextUrl()); return; }
    var f = $('#loginForm'), msg = $('#msg');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      clear(msg);
      var id = $('#l-id').value.trim(), pw = $('#l-pass').value;
      if (!id || !pw) { say(msg, 'Enter your email or mobile number and password.'); return; }
      var btn = f.querySelector('button[type=submit]');
      busy(btn, true, 'Logging in...');
      SH.post('/api/candidate?a=login', { identifier: id, password: pw })
        .then(function () { location.href = nextUrl(); })
        .catch(function (err) { say(msg, err.message); busy(btn, false, 'Login'); });
    });
  }

  /* ---------------- register ---------------- */
  function initRegister() {
    if (SH.getMe()) { location.replace('/dashboard'); return; }
    var f = $('#regForm'), msg = $('#msg');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      clear(msg);
      if (!f.checkValidity()) { f.reportValidity(); return; }
      if ($('#r-pass').value !== $('#r-pass2').value) { say(msg, 'The two passwords do not match.'); return; }
      var btn = f.querySelector('button[type=submit]');
      busy(btn, true, 'Creating account...');
      SH.post('/api/candidate?a=register', {
        name: $('#r-name').value, email: $('#r-email').value, phone: $('#r-phone').value, city: $('#r-city').value,
        qualification: $('#r-qual').value, experience: $('#r-exp').value, password: $('#r-pass').value,
        consent: $('#r-consent').checked, website: $('#r-web').value
      }).then(function () {
        location.href = '/dashboard?tab=profile&welcome=1';
      }).catch(function (err) {
        say(msg, err.message === 'Failed to fetch' ? 'Network problem. Please try again.' : err.message);
        busy(btn, false, 'Create My Account');
      });
    });
  }

  /* ---------------- dashboard ---------------- */
  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(new Error('Could not read this file.')); };
      r.readAsDataURL(file);
    });
  }
  function shrinkImage(dataUrl, max) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        var ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { reject(new Error('This image could not be read. Please choose a JPG or PNG photo.')); };
      img.src = dataUrl;
    });
  }
  function sel(options, value, id) {
    var list = options.slice();
    if (value && list.indexOf(value) < 0) list.push(value);
    var e = h('select', { id: id });
    list.forEach(function (o) { e.append(h('option', { value: o, text: o === '' ? 'Select' : o })); });
    e.value = value || '';
    return e;
  }
  function field(label, el, hint) { return h('div', null, h('label', { for: el.id, text: label }), el, hint ? h('p', { class: 'hint', text: hint }) : null); }

  function initDashboard() {
    var me = SH.getMe();
    if (!me) { location.replace('/login?next=' + encodeURIComponent('/dashboard')); return; }
    var root = $('#portal');
    var qs = new URLSearchParams(location.search);
    var TABS = [['jobs', 'Jobs for you'], ['applications', 'My applications'], ['profile', 'My profile'], ['account', 'Account']];
    var tab = qs.get('tab');
    if (!TABS.some(function (t) { return t[0] === tab; })) tab = 'jobs';
    var welcome = qs.get('welcome') === '1';
    var photoV = Date.now();

    var side = h('aside', { class: 'card-box p-side' });
    var tabsBar = h('div', { class: 'p-tabs' });
    var body = h('div');
    root.textContent = '';
    root.append(h('div', { class: 'p-grid' }, side, h('div', { class: 'p-main' }, tabsBar, body)));

    function setMe(d) { me = d; SH.setMe(d); drawSide(); }

    function avatar() {
      return me.has_photo
        ? h('img', { class: 'avatar', alt: 'Your photo', src: '/api/candidate?a=file&kind=photo&v=' + photoV })
        : h('div', { class: 'avatar', 'aria-hidden': 'true', text: initials(me.profile.name) });
    }

    function drawSide() {
      var p = me.profile;
      $('#hello').textContent = 'Hello, ' + p.name.split(' ')[0];
      side.textContent = '';
      side.append.apply(side, [
        avatar(),
        h('h2', { text: p.name }),
        p.headline ? h('div', { class: 'sub', text: p.headline }) : null,
        h('div', { class: 'sub', text: p.city || '' }),
        h('div', { class: 'meter', role: 'progressbar', 'aria-valuenow': String(me.completeness), 'aria-valuemin': '0', 'aria-valuemax': '100' },
          h('span', { style: 'width:' + me.completeness + '%' })),
        h('div', { class: 'meter-label' }, h('span', { text: 'Profile strength' }), h('span', { text: me.completeness + '%' })),
        me.missing.length ? h('ul', { class: 'todo' }, me.missing.slice(0, 4).map(function (m) { return h('li', { text: m }); })) : h('p', { class: 'sub', style: 'margin:14px 0', text: 'Your profile is complete. Great!' }),
        me.completeness < 100 ? h('button', { class: 'btn btn-outline btn-sm', type: 'button', onclick: function () { go('profile'); }, text: 'Complete profile' }) : null
      ].filter(Boolean));
    }

    function go(t) {
      tab = t;
      history.replaceState(null, '', '/dashboard?tab=' + t);
      tabsBar.textContent = '';
      TABS.forEach(function (x) {
        tabsBar.append(h('button', { class: 'p-tab' + (x[0] === t ? ' active' : ''), type: 'button', onclick: function () { go(x[0]); }, text: x[1] }));
      });
      body.textContent = '';
      body.append(h('div', { class: 'empty', text: 'Loading...' }));
      var fn = { jobs: viewJobs, applications: viewApplications, profile: viewProfile, account: viewAccount }[t];
      Promise.resolve().then(fn).catch(function (e) {
        if (e && e.status === 401) { location.href = '/login?next=' + encodeURIComponent('/dashboard'); return; }
        body.textContent = '';
        body.append(h('div', { class: 'empty' }, h('b', { text: 'Something went wrong' }), (e && e.message) || 'Please refresh the page.'));
      });
    }

    function tagsOf(j) {
      return [j.category, j.location, j.job_type, j.experience, j.salary].filter(Boolean).map(function (t, i) {
        return h('span', { class: 'tag' + (i === 4 ? ' green' : ''), text: t });
      });
    }

    /* ----- jobs ----- */
    function viewJobs() {
      return SH.api('/api/candidate?a=jobs').then(function (d) {
        var all = d.jobs;
        var list = h('div', { class: 'job-list' });
        var q = h('input', { type: 'search', placeholder: 'Search jobs by title, skill or city', 'aria-label': 'Search jobs' });
        function draw() {
          var t = q.value.trim().toLowerCase();
          var res = all.filter(function (j) { return !t || (j.title + ' ' + j.category + ' ' + j.location + ' ' + (j.excerpt || '')).toLowerCase().indexOf(t) >= 0; });
          list.textContent = '';
          if (!res.length) {
            list.append(h('div', { class: 'empty' }, h('b', { text: all.length ? 'No jobs match your search' : 'No openings right now' }), 'New jobs are added regularly. Check back soon.'));
            return;
          }
          res.forEach(function (j) { list.append(jobRow(j)); });
        }
        function jobRow(j) {
          var action;
          if (j.applied) {
            action = h('span', { class: 'btn btn-sm btn-done', text: 'Applied ✓' });
          } else {
            action = h('button', { class: 'btn btn-sm btn-primary', type: 'button', text: 'Easy Apply' });
            action.addEventListener('click', function () {
              action.disabled = true;
              action.textContent = 'Applying...';
              SH.post('/api/candidate?a=apply', { job_id: j.id }).then(function () {
                j.applied = true;
                if (me.applied_ids.indexOf(j.id) < 0) me.applied_ids.push(j.id);
                toast('Applied successfully. We will contact you by email if your profile matches.');
                draw();
              }).catch(function (e) {
                action.disabled = false;
                action.textContent = 'Easy Apply';
                toast(e.message, true);
                if (e.needs === 'resume') setTimeout(function () { go('profile'); }, 1500);
              });
            });
          }
          return h('article', { class: 'job-card' },
            h('div', null,
              h('h3', null, h('a', { href: '/job?id=' + j.id, text: j.title })),
              h('div', { class: 'co', text: j.company_label }),
              h('div', { class: 'tags' }, tagsOf(j)),
              j.excerpt ? h('p', { class: 'ex', text: j.excerpt + (j.excerpt.length >= 220 ? '…' : '') }) : null),
            h('div', { class: 'job-actions' }, action, h('a', { class: 'btn btn-outline btn-sm', href: '/job?id=' + j.id, text: 'View Details' })));
        }
        q.addEventListener('input', draw);
        body.textContent = '';
        if (welcome) {
          body.append(h('div', { class: 'alert', style: 'margin-bottom:18px' }, h('div', { style: 'font-size:1.5rem', text: '🎉' }),
            h('p', null, h('strong', { text: 'Welcome! ' }), 'Complete your profile and upload your resume. Then apply to any job with one click.')));
        }
        if (!me.resume) {
          body.append(h('div', { class: 'alert', style: 'margin-bottom:18px' }, h('div', { style: 'font-size:1.5rem', text: '📄' }),
            h('div', null, h('p', null, h('strong', { text: 'Upload your resume to use Easy Apply. ' }), 'It takes less than a minute.'),
              h('button', { class: 'btn btn-primary btn-sm', style: 'margin-top:10px', type: 'button', onclick: function () { go('profile'); }, text: 'Upload resume' }))));
        }
        body.append(h('div', { class: 'filters', style: 'grid-template-columns:1fr;margin:0 0 18px' }, q), list);
        draw();
      });
    }

    /* ----- applications ----- */
    var STATUS = { applied: 'Applied', shortlisted: 'Shortlisted', interview: 'Interview', placed: 'Selected', rejected: 'Not selected' };
    function viewApplications() {
      return SH.api('/api/candidate?a=applications').then(function (d) {
        body.textContent = '';
        if (!d.applications.length) {
          body.append(h('div', { class: 'empty' }, h('b', { text: 'You have not applied yet' }), 'Open "Jobs for you" and press Easy Apply on any job.',
            h('div', { style: 'margin-top:16px' }, h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { go('jobs'); }, text: 'Browse jobs' }))));
          return;
        }
        var list = h('div', { class: 'job-list' });
        d.applications.forEach(function (a) {
          list.append(h('article', { class: 'job-card' },
            h('div', null,
              h('h3', null, h('a', { href: '/job?id=' + a.job_id, text: a.title })),
              h('div', { class: 'co', text: a.company_label + (a.location ? ' · ' + a.location : '') }),
              h('div', { class: 'tags' }, h('span', { class: 'tag', text: 'Applied on ' + new Date(a.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) }),
                a.job_status === 'closed' ? h('span', { class: 'tag', text: 'Job closed' }) : null)),
            h('div', { class: 'job-actions' }, h('span', { class: 'status s-' + a.status, text: STATUS[a.status] || a.status }))));
        });
        body.append(list);
      });
    }

    /* ----- profile ----- */
    function viewProfile() {
      var p = me.profile;
      body.textContent = '';

      var photoMsg = h('div', { class: 'msg' });
      var photoInput = h('input', { type: 'file', accept: 'image/jpeg,image/png', class: 'hidden-input', 'aria-label': 'Choose photo' });
      photoInput.addEventListener('change', function () {
        var f = photoInput.files[0];
        if (!f) return;
        clear(photoMsg);
        if (!/^image\/(jpeg|png)$/.test(f.type)) { say(photoMsg, 'Please choose a JPG or PNG photo.'); return; }
        if (f.size > 8 * 1024 * 1024) { say(photoMsg, 'This photo is too big. Please choose one under 8 MB.'); return; }
        say(photoMsg, 'Uploading photo...', true);
        readFile(f).then(function (u) { return shrinkImage(u, 500); }).then(function (jpg) {
          return SH.post('/api/candidate?a=upload', { kind: 'photo', name: 'photo.jpg', data: jpg });
        }).then(function (d) { photoV = Date.now(); setMe(d); viewProfile(); toast('Photo saved'); })
          .catch(function (e) { say(photoMsg, e.message); });
      });

      var resumeMsg = h('div', { class: 'msg' });
      var resumeInput = h('input', { type: 'file', accept: '.pdf,.doc,.docx,application/pdf', class: 'hidden-input', 'aria-label': 'Choose resume' });
      resumeInput.addEventListener('change', function () {
        var f = resumeInput.files[0];
        if (!f) return;
        clear(resumeMsg);
        if (!/\.(pdf|doc|docx)$/i.test(f.name)) { say(resumeMsg, 'Resume must be a PDF, DOC or DOCX file.'); return; }
        if (f.size > 2 * 1024 * 1024) { say(resumeMsg, 'Resume is too big. Maximum size is 2 MB.'); return; }
        say(resumeMsg, 'Uploading resume...', true);
        readFile(f).then(function (u) { return SH.post('/api/candidate?a=upload', { kind: 'resume', name: f.name, data: u }); })
          .then(function (d) { setMe(d); viewProfile(); toast('Resume saved'); })
          .catch(function (e) { say(resumeMsg, e.message); });
      });

      function removeFile(kind) {
        if (!confirm('Remove your ' + (kind === 'photo' ? 'photo' : 'resume') + '?')) return;
        SH.post('/api/candidate?a=remove_file', { kind: kind }).then(function (d) { setMe(d); viewProfile(); }).catch(function (e) { toast(e.message, true); });
      }

      var photoCard = h('div', { class: 'card-box', style: 'margin-bottom:18px' },
        h('h3', { text: 'Profile photo' }),
        h('div', { class: 'file-row' }, avatar(),
          h('div', null,
            h('button', { class: 'btn btn-outline btn-sm', type: 'button', onclick: function () { photoInput.click(); }, text: me.has_photo ? 'Change photo' : 'Upload photo' }),
            me.has_photo ? h('button', { class: 'btn btn-sm link-danger', type: 'button', onclick: function () { removeFile('photo'); }, text: 'Remove' }) : null,
            h('p', { class: 'hint', text: 'A clear, professional photo. JPG or PNG.' }))),
        photoInput, photoMsg);

      var resumeCard = h('div', { class: 'card-box', style: 'margin-bottom:18px' },
        h('h3', { text: 'Resume' }),
        me.resume ? h('div', { class: 'file-row' },
          h('div', { class: 'doc-icon', text: '📄' }),
          h('div', null, h('b', { text: me.resume.name }), h('div', { class: 'hint', text: fileKB(me.resume.size) }),
            h('a', { href: '/api/candidate?a=file&kind=resume', text: 'Download' }))) : h('p', { class: 'hint', text: 'No resume uploaded yet. Employers see your resume when you apply.' }),
        h('div', { style: 'margin-top:12px' },
          h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: function () { resumeInput.click(); }, text: me.resume ? 'Replace resume' : 'Upload resume' }),
          me.resume ? h('button', { class: 'btn btn-sm link-danger', type: 'button', onclick: function () { removeFile('resume'); }, text: 'Remove' }) : null),
        h('p', { class: 'hint', text: 'PDF, DOC or DOCX, maximum 2 MB.' }),
        resumeInput, resumeMsg);

      var el = {
        name: h('input', { id: 'p-name', value: p.name, maxlength: '80', required: true }),
        headline: h('input', { id: 'p-headline', value: p.headline, maxlength: '120', placeholder: 'e.g. IT Sales Executive with 2 years experience' }),
        about: h('textarea', { id: 'p-about', maxlength: '1000', rows: '4', placeholder: 'Tell employers about yourself in a few lines' }),
        phone: h('input', { id: 'p-phone', value: p.phone, maxlength: '20', type: 'tel', placeholder: '10 digit mobile number' }),
        city: h('input', { id: 'p-city', value: p.city, maxlength: '80', required: true }),
        ploc: h('input', { id: 'p-ploc', value: p.preferred_location, maxlength: '80', placeholder: 'e.g. Delhi NCR' }),
        qual: sel(QUAL, p.qualification, 'p-qual'),
        exp: sel(EXPS, p.experience, 'p-exp'),
        role: h('input', { id: 'p-role', value: p.preferred_role, maxlength: '80', placeholder: 'e.g. Sales, IT Support' }),
        skills: h('input', { id: 'p-skills', value: p.skills, maxlength: '400', placeholder: 'e.g. MS Excel, Communication, Hardware' }),
        cur: h('input', { id: 'p-cur', value: p.current_salary, maxlength: '60', placeholder: 'e.g. 20,000 per month' }),
        exs: h('input', { id: 'p-exs', value: p.expected_salary, maxlength: '60', placeholder: 'e.g. 30,000 per month' }),
        notice: sel(NOTICE, p.notice_period, 'p-notice')
      };
      el.about.value = p.about || '';
      var msg = h('div', { class: 'msg', role: 'alert' });
      var form = h('form', { class: 'card-box', novalidate: true },
        h('h3', { text: 'Profile details' }),
        h('div', { class: 'row' }, field('Full name *', el.name), field('Mobile number', el.phone, 'You can login with this number.')),
        field('Profile headline', el.headline),
        field('About me', el.about),
        h('div', { class: 'row' }, field('Current city *', el.city), field('Preferred job location', el.ploc)),
        h('div', { class: 'row' }, field('Qualification', el.qual), field('Experience', el.exp)),
        h('div', { class: 'row' }, field('Preferred role', el.role), field('Notice period', el.notice)),
        field('Key skills', el.skills, 'Separate skills with commas.'),
        h('div', { class: 'row' }, field('Current salary', el.cur), field('Expected salary', el.exs)),
        h('p', { class: 'hint', text: 'Email: ' + p.email + ' (cannot be changed)' }),
        h('button', { class: 'btn btn-primary', type: 'submit', text: 'Save Profile' }), msg);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        clear(msg);
        if (!form.checkValidity()) { form.reportValidity(); return; }
        var btn = form.querySelector('button[type=submit]');
        busy(btn, true, 'Saving...');
        SH.post('/api/candidate?a=profile_save', {
          name: el.name.value, phone: el.phone.value, city: el.city.value, preferred_location: el.ploc.value,
          qualification: el.qual.value, experience: el.exp.value, preferred_role: el.role.value, skills: el.skills.value,
          headline: el.headline.value, about: el.about.value, current_salary: el.cur.value,
          expected_salary: el.exs.value, notice_period: el.notice.value
        }).then(function (d) { setMe(d); say(msg, 'Profile saved.', true); toast('Profile saved'); })
          .catch(function (err) { say(msg, err.message); })
          .then(function () { busy(btn, false, 'Save Profile'); });
      });

      body.append.apply(body, [welcome ? h('div', { class: 'alert', style: 'margin-bottom:18px' }, h('div', { style: 'font-size:1.5rem', text: '🎉' }),
        h('p', null, h('strong', { text: 'Welcome! ' }), 'Add your photo, skills and resume. A complete profile gets noticed faster.')) : null,
        photoCard, resumeCard, form].filter(Boolean));
    }

    /* ----- account ----- */
    function viewAccount() {
      body.textContent = '';
      var cur = h('input', { id: 'a-cur', type: 'password', autocomplete: 'current-password', required: true, maxlength: '200' });
      var nw = h('input', { id: 'a-new', type: 'password', autocomplete: 'new-password', required: true, minlength: '8', maxlength: '100' });
      var nw2 = h('input', { id: 'a-new2', type: 'password', autocomplete: 'new-password', required: true, minlength: '8', maxlength: '100' });
      var msg = h('div', { class: 'msg', role: 'alert' });
      var form = h('form', { class: 'card-box', novalidate: true },
        h('h3', { text: 'Change password' }),
        field('Current password', cur), field('New password', nw, 'At least 8 characters.'), field('Confirm new password', nw2),
        h('button', { class: 'btn btn-primary', type: 'submit', text: 'Change Password' }), msg);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        clear(msg);
        if (!form.checkValidity()) { form.reportValidity(); return; }
        if (nw.value !== nw2.value) { say(msg, 'The two new passwords do not match.'); return; }
        var btn = form.querySelector('button[type=submit]');
        busy(btn, true, 'Saving...');
        SH.post('/api/candidate?a=change_password', { current: cur.value, next: nw.value })
          .then(function () { form.reset(); say(msg, 'Password changed. Other devices were logged out.', true); })
          .catch(function (err) { say(msg, err.message); })
          .then(function () { busy(btn, false, 'Change Password'); });
      });
      body.append(
        h('div', { class: 'card-box', style: 'margin-bottom:18px' }, h('h3', { text: 'Your account' }),
          h('p', { class: 'hint', text: 'Email: ' + me.profile.email }),
          h('p', { class: 'hint', text: 'Member since ' + new Date(me.profile.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }) }),
          h('button', { class: 'btn btn-outline btn-sm', type: 'button', style: 'margin-top:8px', onclick: SH.logout, text: 'Logout' })),
        form);
    }

    drawSide();
    go(tab);
  }

  SH.ready.then(function () {
    if (page === 'login') initLogin();
    else if (page === 'register') initRegister();
    else if (page === 'dashboard') initDashboard();
  });
})();
