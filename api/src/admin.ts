import { Hono } from 'hono';
import type { Env } from './env';
import { now } from './util';
import { safeEqual } from './security';

// ---------------------------------------------------------------------------
// A small moderator area for one person. The page is served at /admin and the
// data comes from /admin/*. Every data call needs the admin token in the
// Authorization header: "Bearer <token>". Without ADMIN_TOKEN set on the
// server, the data calls answer 404, so they cannot be found by accident.
// ---------------------------------------------------------------------------

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Rebound admin</title>
<style>
  :root { --wine:#5A1F2B; --gold:#B98A3E; --cream:#F4EDE1; --line:#e2d8c6; --muted:#7a6a63; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,Segoe UI,sans-serif; background:var(--cream); color:#2a1b1f; }
  header { background:var(--wine); color:var(--cream); padding:18px 22px; display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
  header h1 { font-size:18px; margin:0; letter-spacing:.3px; }
  header span { color:var(--gold); font-weight:700; }
  main { max-width:1080px; margin:0 auto; padding:22px; }
  .card { background:#fffdf8; border:1px solid var(--line); border-radius:12px; padding:16px 18px; margin-bottom:18px; }
  .row { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
  input { padding:10px 12px; border:1px solid var(--line); border-radius:8px; font-size:14px; min-width:260px; }
  button { padding:9px 14px; border-radius:8px; border:1px solid var(--wine); background:var(--wine); color:#fff; font-weight:600; cursor:pointer; font-size:13px; }
  button.ghost { background:transparent; color:var(--wine); }
  button.warn { border-color:#a33; background:#a33; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; }
  .stat { background:#fffdf8; border:1px solid var(--line); border-radius:12px; padding:14px; }
  .stat b { display:block; font-size:24px; color:var(--wine); }
  .stat small { color:var(--muted); font-size:12px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:8px 6px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { color:var(--muted); font-weight:600; font-size:12px; text-transform:uppercase; letter-spacing:.4px; }
  .pill { display:inline-block; padding:2px 8px; border-radius:999px; background:#f0e6d6; color:#6b4a2f; font-size:11px; font-weight:700; }
  .pill.red { background:#f7dede; color:#8c2020; }
  .muted { color:var(--muted); }
  #login { display:none; }
  #msg { margin-left:8px; font-size:13px; color:var(--muted); }
  h2 { font-size:14px; text-transform:uppercase; letter-spacing:.5px; color:var(--muted); margin:0 0 12px; }
  a.button { display:inline-block; padding:5px 10px; border:1px solid var(--wine); border-radius:7px; color:var(--wine); text-decoration:none; font-size:12px; font-weight:600; }
</style>
</head>
<body>
<header>
  <h1>Rebound <span>admin</span></h1>
  <div style="flex:1"></div>
  <button class="ghost" id="refresh" style="color:var(--cream);border-color:var(--gold)">Refresh</button>
  <button class="ghost" id="signout" style="color:var(--cream);border-color:var(--gold)">Forget token</button>
</header>
<main>
  <div class="card" id="login">
    <h2>Admin token</h2>
    <p class="muted" style="margin-top:0">Paste the token you set with <code>wrangler secret put ADMIN_TOKEN</code>.</p>
    <div class="row">
      <input id="token" type="password" placeholder="admin token" autocomplete="off">
      <button id="save">Open</button>
      <span id="msg"></span>
    </div>
  </div>

  <div id="dash" style="display:none">
    <div class="grid" id="stats"></div>
    <div class="card" style="margin-top:18px">
      <h2>Email</h2>
      <div id="email" class="muted">Loading…</div>
    </div>
    <div class="card">
      <h2>Reports</h2>
      <div id="reports" class="muted">Loading…</div>
    </div>
    <div class="card">
      <h2>Course bank files</h2>
      <div id="files" class="muted">Loading…</div>
    </div>
    <div class="card">
      <h2>Newest students</h2>
      <div id="users" class="muted">Loading…</div>
    </div>
  </div>
</main>
<script>
(function () {
  var KEY = 'rebound_admin_token';
  var token = sessionStorage.getItem(KEY) || '';
  var $ = function (id) { return document.getElementById(id); };

  function auth() { return { Authorization: 'Bearer ' + token }; }

  function fmtDate(sec) {
    if (!sec) return '';
    return new Date(sec * 1000).toLocaleString();
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  async function api(path, opts) {
    var res = await fetch(path, Object.assign({ headers: auth() }, opts || {}));
    if (res.status === 401) throw new Error('bad_token');
    if (res.status === 404) throw new Error('off');
    if (!res.ok) throw new Error('error_' + res.status);
    return res.json();
  }

  function showLogin(text) {
    $('login').style.display = 'block';
    $('dash').style.display = 'none';
    $('msg').textContent = text || '';
  }

  async function load() {
    if (!token) { showLogin(''); return; }
    try {
      var s = await api('/admin/stats');
      var r = await api('/admin/reports');
      var u = await api('/admin/users');
      var m = await api('/admin/email');
      var f = await api('/admin/files');
      renderStats(s);
      renderReports(r.reports);
      renderFiles(f.files);
      renderUsers(u.users);
      renderEmail(m);
      $('login').style.display = 'none';
      $('dash').style.display = 'block';
    } catch (e) {
      if (e.message === 'bad_token') showLogin('That token is not right.');
      else if (e.message === 'off') showLogin('Admin is off. Set ADMIN_TOKEN on the server first.');
      else showLogin('Could not load data. Try again.');
    }
  }

  function renderStats(s) {
    var items = [
      ['Students', s.users, s.usersWeek + ' new this week'],
      ['Active listings', s.listingsActive, s.listingsSold + ' sold all time'],
      ['Open deals', s.dealsOpen, s.dealsDone + ' handoffs done'],
      ['Reports', s.reports, s.reportsWeek + ' this week'],
      ['Photos', s.photos, (s.photoMb || 0).toFixed(1) + ' MB of 1 GB'],
      ['Bank files', s.docs, (s.docMb || 0).toFixed(1) + ' MB of 600 MB'],
      ['Paused accounts', s.suspended, 'blocked by you']
    ];
    $('stats').innerHTML = items.map(function (i) {
      return '<div class="stat"><b>' + esc(i[1]) + '</b>' + esc(i[0]) +
        '<br><small>' + esc(i[2]) + '</small></div>';
    }).join('');
  }

  function renderReports(rows) {
    if (!rows.length) { $('reports').innerHTML = '<p class="muted">No reports yet.</p>'; return; }
    var html = '<table><tr><th>When</th><th>Reason</th><th>Target</th><th>Who reported</th><th>Note</th><th></th></tr>';
    rows.forEach(function (r) {
      var target = r.target_type === 'user'
        ? 'Student: ' + esc(r.target_name || 'no name') + ' <span class="muted">' + esc(r.target_email || '') + '</span>'
        : 'Listing: ' + esc(r.listing_title || r.target_id) + ' <span class="pill">' + esc(r.listing_status || 'gone') + '</span>';
      var action = '';
      if (r.target_type === 'user' && r.target_id) {
        action = r.target_suspended_at
          ? '<button class="ghost" data-unsuspend="' + esc(r.target_id) + '">Lift pause</button>'
          : '<button class="warn" data-suspend="' + esc(r.target_id) + '">Pause</button>';
      }
      html += '<tr><td class="muted">' + esc(fmtDate(r.created_at)) + '</td><td><b>' + esc(r.reason) +
        '</b></td><td>' + target + '</td><td>' + esc(r.reporter_name || '') +
        '<br><span class="muted">' + esc(r.reporter_email || '') + '</span></td><td>' + esc(r.note || '') +
        '</td><td>' + action + '</td></tr>';
    });
    $('reports').innerHTML = html + '</table>';
  }

  function renderEmail(m) {
    if (m.provider === 'none') {
      $('email').innerHTML = '<p class="muted">No email key on the server. Logins cannot send codes.</p>';
      return;
    }
    var head = '<p>From: <b>' + esc(m.from) + '</b><br>Account check: ' +
      (m.account && m.account.ok ? '<span class="pill">ok</span> ' + esc(m.account.email || '') : '<span class="pill red">failed</span>') +
      '<br>Senders: ' + (m.senders && m.senders.length
        ? m.senders.map(function (x) { return esc(x.email) + (x.active ? ' <span class="pill">active</span>' : ' <span class="pill red">not active</span>'); }).join(', ')
        : '<span class="pill red">none</span>') + '</p>';
    if (!m.events || !m.events.length) {
      $('email').innerHTML = head + '<p class="muted">No send events returned. Check the Brevo dashboard.</p>';
      return;
    }
    var html = '<table><tr><th>When</th><th>To</th><th>Event</th><th>Reason</th></tr>';
    m.events.forEach(function (e) {
      html += '<tr><td class="muted">' + esc(fmtDate(e.ts)) + '</td><td>' + esc(e.email) +
        '</td><td><b>' + esc(e.event) + '</b></td><td>' + esc(e.reason || '') + '</td></tr>';
    });
    $('email').innerHTML = head + html + '</table>';
  }

  function renderFiles(rows) {
    if (!rows.length) { $('files').innerHTML = '<p class="muted">No files yet.</p>'; return; }
    var html = '<table><tr><th>When</th><th>Course</th><th>File</th><th>Who</th><th>Size</th><th>Reports</th><th></th></tr>';
    rows.forEach(function (f) {
      html += '<tr><td class="muted">' + esc(fmtDate(f.created_at)) + '</td><td><b>' + esc(f.code) +
        '</b><br><span class="muted">' + esc(f.course_name) + '</span></td><td>' + esc(f.title) +
        ' <span class="pill">' + esc(f.kind) + '</span>' + (f.hidden_at ? ' <span class="pill red">hidden</span>' : '') +
        '<br><a class="button" href="' + esc(f.url) + '" target="_blank" rel="noreferrer">Open</a></td><td>' +
        esc(f.uploader_name || '—') + '<br><span class="muted">' + esc(f.uploader_email || '') + '</span></td><td class="muted">' +
        esc((f.bytes / (1024 * 1024)).toFixed(1)) + ' MB</td><td>' + esc(f.reports) +
        '</td><td><button class="warn" data-remove-file="' + esc(f.id) + '">Remove</button></td></tr>';
    });
    $('files').innerHTML = html + '</table>';
  }

  function renderUsers(rows) {
    var html = '<table><tr><th>Joined</th><th>Name</th><th>Email</th><th>Branch</th><th>Listings</th><th>State</th><th></th></tr>';
    rows.forEach(function (u) {
      html += '<tr><td class="muted">' + esc(fmtDate(u.created_at)) + '</td><td>' + esc(u.name || '—') +
        '</td><td>' + esc(u.email) + '</td><td>' + esc(u.branch || '—') + '</td><td>' + esc(u.listings) +
        '</td><td>' + (u.suspended_at ? '<span class="pill red">paused</span>' : '<span class="muted">ok</span>') +
        '</td><td>' + (u.suspended_at
          ? '<button class="ghost" data-unsuspend="' + esc(u.id) + '">Lift pause</button>'
          : '<button class="ghost" data-suspend="' + esc(u.id) + '">Pause</button>') + '</td></tr>';
    });
    $('users').innerHTML = html + '</table>';
  }

  document.addEventListener('click', async function (e) {
    var el = e.target;
    if (el.dataset && el.dataset.removeFile) {
      if (!confirm('Remove this file for everyone? This cannot be undone.')) return;
      await api('/admin/files/' + el.dataset.removeFile + '/remove', { method: 'POST' });
      load();
    } else if (el.dataset && el.dataset.suspend) {
      if (!confirm('Pause this account? They cannot use the app until you lift it.')) return;
      await api('/admin/users/' + el.dataset.suspend + '/suspend', { method: 'POST' });
      load();
    } else if (el.dataset && el.dataset.unsuspend) {
      await api('/admin/users/' + el.dataset.unsuspend + '/unsuspend', { method: 'POST' });
      load();
    }
  });

  $('save').onclick = function () {
    token = $('token').value.trim();
    sessionStorage.setItem(KEY, token);
    load();
  };
  $('token').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('save').click(); });
  $('refresh').onclick = load;
  $('signout').onclick = function () { token = ''; sessionStorage.removeItem(KEY); showLogin('Token cleared.'); };

  load();
})();
</script>
</body>
</html>`;

export const adminRoutes = new Hono<{ Bindings: Env }>();

// The page itself holds no data. It asks for the token and then calls the data
// routes below.
adminRoutes.get('/', (c) => c.html(PAGE));

adminRoutes.use('*', async (c, next) => {
  const secret = c.env.ADMIN_TOKEN;
  if (!secret || secret.length < 32) return c.json({ error: 'not_found' }, 404);
  const header = c.req.header('Authorization') || '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!safeEqual(given, secret)) return c.json({ error: 'unauthorized' }, 401);
  await next();
});

// Headline numbers for the dashboard.
adminRoutes.get('/stats', async (c) => {
  const week = now() - 7 * 24 * 3600;
  const row = await c.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM users WHERE created_at > ?) AS usersWeek,
       (SELECT COUNT(*) FROM users WHERE suspended_at IS NOT NULL) AS suspended,
       (SELECT COUNT(*) FROM listings WHERE status = 'active') AS listingsActive,
       (SELECT COUNT(*) FROM listings WHERE status = 'completed') AS listingsSold,
       (SELECT COUNT(*) FROM exchanges WHERE status IN ('requested','accepted')) AS dealsOpen,
       (SELECT COUNT(*) FROM exchanges WHERE status = 'completed') AS dealsDone,
       (SELECT COUNT(*) FROM reports) AS reports,
       (SELECT COUNT(*) FROM reports WHERE created_at > ?) AS reportsWeek,
       (SELECT COUNT(*) FROM photo_keys) AS photos,
       (SELECT COALESCE(SUM(bytes), 0) FROM photo_keys) AS photoBytes,
       (SELECT COUNT(*) FROM bank_files) AS docs,
       (SELECT COALESCE(SUM(bytes), 0) FROM bank_files) AS docBytes`
  )
    .bind(week, week)
    .first<Record<string, number>>();
  return c.json({
    users: row?.users ?? 0,
    usersWeek: row?.usersWeek ?? 0,
    suspended: row?.suspended ?? 0,
    listingsActive: row?.listingsActive ?? 0,
    listingsSold: row?.listingsSold ?? 0,
    dealsOpen: row?.dealsOpen ?? 0,
    dealsDone: row?.dealsDone ?? 0,
    reports: row?.reports ?? 0,
    reportsWeek: row?.reportsWeek ?? 0,
    photos: row?.photos ?? 0,
    photoMb: (row?.photoBytes ?? 0) / (1024 * 1024),
    docs: row?.docs ?? 0,
    docMb: (row?.docBytes ?? 0) / (1024 * 1024),
  });
});

// Every course-bank file, most reported first. A file with three reports is
// already hidden from students, and this is where it stays hidden.
adminRoutes.get('/files', async (c) => {
  const origin = new URL(c.req.url).origin;
  const rows = await c.env.DB.prepare(
    `SELECT f.id, f.title, f.kind, f.reports, f.hidden_at, f.bytes, f.created_at, f.key,
            b.code, b.name AS course_name,
            u.name AS uploader_name, u.email AS uploader_email
     FROM bank_files f
     JOIN course_banks b ON b.id = f.bank_id
     JOIN users u ON u.id = f.user_id
     ORDER BY f.hidden_at IS NOT NULL DESC, f.reports DESC, f.created_at DESC LIMIT 100`
  ).all<Record<string, string | number | null>>();
  return c.json({
    files: rows.results.map((r) => ({
      ...r,
      url: `${origin}/docs/${String(r.key).replace(/^docs\//, '')}`,
    })),
  });
});

// Remove a file from a bank. The row and the stored bytes both go.
adminRoutes.post('/files/:id/remove', async (c) => {
  const id = c.req.param('id');
  const row = await c.env.DB.prepare('SELECT id, key FROM bank_files WHERE id = ?')
    .bind(id)
    .first<{ id: string; key: string }>();
  if (!row) return c.json({ error: 'not_found' }, 404);
  await c.env.DB.prepare('DELETE FROM bank_file_reports WHERE file_id = ?').bind(row.id).run();
  await c.env.DB.prepare('DELETE FROM bank_files WHERE id = ?').bind(row.id).run();
  await c.env.PHOTOS.delete(row.key);
  return c.json({ ok: true });
});

// Newest reports first. Each row shows what was reported, so a moderator does
// not have to look it up.
adminRoutes.get('/reports', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT r.id, r.reason, r.note, r.created_at, r.target_type, r.target_id,
            reporter.name AS reporter_name, reporter.email AS reporter_email,
            l.title AS listing_title, l.status AS listing_status,
            target.name AS target_name, target.email AS target_email,
            target.suspended_at AS target_suspended_at
     FROM reports r
     JOIN users reporter ON reporter.id = r.reporter_id
     LEFT JOIN listings l ON r.target_type = 'listing' AND l.id = r.target_id
     LEFT JOIN users target ON r.target_type = 'user' AND target.id = r.target_id
     ORDER BY r.created_at DESC LIMIT 200`
  ).all();
  return c.json({ reports: rows.results, now: now() });
});

// Newest students, with a listing count.
adminRoutes.get('/users', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.branch, u.semester, u.created_at, u.suspended_at,
            (SELECT COUNT(*) FROM listings l WHERE l.owner_id = u.id AND l.status != 'deleted') AS listings
     FROM users u ORDER BY u.created_at DESC LIMIT 100`
  ).all();
  return c.json({ users: rows.results });
});

// Email health: does the account work, is the sender active, and what happened
// to the last messages. This is how you find a code that never arrived.
async function brevo(env: Env, path: string) {
  try {
    const res = await fetch('https://api.brevo.com/v3' + path, {
      headers: { 'api-key': env.BREVO_API_KEY || '', Accept: 'application/json' },
    });
    const body: any = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

adminRoutes.get('/email', async (c) => {
  const env = c.env;
  const from = env.EMAIL_FROM || '';
  if (!env.BREVO_API_KEY) return c.json({ provider: 'none', from });
  const [account, senders, events] = await Promise.all([
    brevo(env, '/account'),
    brevo(env, '/senders'),
    brevo(env, '/smtp/statistics/events?limit=20&sort=desc'),
  ]);
  return c.json({
    provider: 'brevo',
    from,
    account: {
      ok: account.ok,
      status: account.status,
      email: account.body?.email || null,
      plan: account.body?.plan || null,
      message: account.ok ? null : account.body?.message || 'check failed',
    },
    senders: Array.isArray(senders.body?.senders)
      ? senders.body.senders.map((s: any) => ({ email: s.email, active: !!s.active }))
      : [],
    events: Array.isArray(events.body?.events)
      ? events.body.events.map((e: any) => ({
          ts: e.ts,
          email: e.email,
          event: e.event,
          reason: e.reason || null,
        }))
      : [],
    eventsStatus: events.status,
  });
});

// Pause an account. Every open session stops at once.
adminRoutes.post('/users/:id/suspend', async (c) => {
  const res = await c.env.DB.prepare(
    'UPDATE users SET suspended_at = ?, token_version = token_version + 1 WHERE id = ?'
  )
    .bind(now(), c.req.param('id'))
    .run();
  if (!res.meta.changes) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true });
});

adminRoutes.post('/users/:id/unsuspend', async (c) => {
  const res = await c.env.DB.prepare('UPDATE users SET suspended_at = NULL WHERE id = ?')
    .bind(c.req.param('id'))
    .run();
  if (!res.meta.changes) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true });
});
