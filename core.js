// Tiny web server with JSON storage and logins. Uses only Node.js built-ins.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { exec } = require('child_process');

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const hash = (pw, salt = crypto.randomBytes(12).toString('hex')) => salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
const verify = (pw, saved) => hash(pw, saved.split(':')[0]) === saved;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

// checks a text field and trims it
const text = (v, label, max = 120) => { const s = String(v ?? '').trim(); if (!s) fail(400, label + ' is required'); return s.slice(0, max); };
const num = (v, label, min, max) => { const n = Number(v); if (!Number.isFinite(n) || n < min || n > max) fail(400, 'Invalid ' + label); return n; };

function createApp({ dir, port = 3000, routes = {}, seed = () => ({}), users = [] }) {
  const file = path.join(dir, 'data.json'), pub = path.join(dir, 'public'), sessions = new Map();
  let db;
  if (fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, 'utf8'));
  else {
    db = { users: users.map((u, i) => ({ id: i + 1, name: u.name, email: u.email, role: u.role, pass: hash(u.password) })), seq: 100, ...seed() };
  }
  const save = () => fs.writeFileSync(file, JSON.stringify(db));
  save();
  const nextId = () => ++db.seq;
  const clean = u => u && { id: u.id, name: u.name, email: u.email, role: u.role };

  const auth = {
    'POST /api/register': ({ body, login }) => {
      const email = text(body.email, 'Email').toLowerCase();
      if (!email.includes('@')) fail(400, 'Enter a valid email');
      if (String(body.password || '').length < 6) fail(400, 'Password needs 6 or more characters');
      if (db.users.some(u => u.email === email)) fail(409, 'Email already registered');
      const user = { id: nextId(), name: text(body.name, 'Name', 50), email, role: 'user', pass: hash(String(body.password)) };
      db.users.push(user); login(user); return clean(user);
    },
    'POST /api/login': ({ body, login }) => {
      const user = db.users.find(u => u.email === String(body.email || '').trim().toLowerCase());
      if (!user || !verify(String(body.password || ''), user.pass)) fail(401, 'Wrong email or password');
      login(user); return clean(user);
    },
    'POST /api/logout': ({ logout }) => { logout(); return {}; },
    'GET /api/me': ({ user }) => ({ user: clean(user) }),
  };
  const table = Object.entries({ ...auth, ...routes }).map(([key, fn]) => {
    const [method, url] = key.split(' ');
    return { method, fn, re: new RegExp('^' + url.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$') };
  });

  const server = http.createServer(async (req, res) => {
    const send = (status, data, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const host = (req.headers.host || '').split(':')[0];
      if (!['127.0.0.1', 'localhost'].includes(host)) fail(403, 'Forbidden');
      if (url.pathname.startsWith('/api/')) {
        const route = table.find(r => r.method === req.method && r.re.test(url.pathname));
        if (!route) fail(404, 'Not found');
        let body = {};
        if (req.method === 'POST') {
          if (!(req.headers['content-type'] || '').includes('application/json')) fail(415, 'JSON only');
          const chunks = []; let size = 0;
          for await (const c of req) { size += c.length; if (size > 3e6) fail(413, 'Too large'); chunks.push(c); }
          try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}') || {}; } catch { fail(400, 'Bad data'); }
        }
        const name = 'sid' + server.address().port;
        const sid = (req.headers.cookie || '').match(new RegExp(name + '=(\\w+)'))?.[1];
        const user = db.users.find(u => u.id === sessions.get(sid));
        const ctx = {
          db, body, user, nextId, save, params: url.pathname.match(route.re).groups || {}, query: Object.fromEntries(url.searchParams),
          need: role => { if (!user) fail(401, 'Please sign in first'); if (role && user.role !== role) fail(403, 'Not allowed'); return user; },
          login: u => { const t = crypto.randomBytes(24).toString('hex'); sessions.set(t, u.id); res.setHeader('Set-Cookie', `${name}=${t}; HttpOnly; SameSite=Strict; Path=/`); },
          logout: () => sessions.delete(sid),
        };
        const out = await route.fn(ctx);
        if (req.method === 'POST') save();
        return send(200, out ?? {});
      }
      const target = path.join(pub, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
      if (!target.startsWith(pub + path.sep) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) fail(404, 'Not found');
      send(200, fs.readFileSync(target), TYPES[path.extname(target)] || 'application/octet-stream');
    } catch (e) {
      if (!e.status) console.error(e);
      send(e.status || 500, { error: e.status ? e.message : 'Server error' });
    }
  });

  let tries = 0;
  server.on('error', e => { if (e.code === 'EADDRINUSE' && tries++ < 30) server.listen(++port, '127.0.0.1'); else throw e; });
  server.on('listening', () => {
    const url = 'http://127.0.0.1:' + server.address().port;
    console.log('\n  Running at ' + url + '\n  Keep this window open. Close it to stop.\n');
    if (!process.argv.includes('--no-browser'))
      exec(process.platform === 'win32' ? `start "" ${url}` : process.platform === 'darwin' ? `open ${url}` : `xdg-open ${url}`, () => {});
  });
  server.listen(port, '127.0.0.1');
  return server;
}
module.exports = { createApp, fail, text, num };
