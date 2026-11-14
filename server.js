'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { db, tx } = require('./lib/db');
const auth = require('./lib/auth');
const importer = require('./lib/importer');
const { csvEscape } = require('./lib/csv');
const crypto = require('node:crypto');
const webauthn = require('./lib/webauthn');

const APP_VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).version || '0'; }
  catch { return '0'; }
})();

const PORT = +process.env.PORT || 3007;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
};

const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY, ...headers });
  res.end(body);
}
const json = (res, data, status = 200, headers = {}) =>
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });

function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Datei zu groß')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'Ungültiges JSON')); }
    });
    req.on('error', reject);
  });
}

const cookies = (req) =>
  Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, v.join('=')]));

const isHttps = (req) => req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
const sessionCookie = (req, token, maxAge) =>
  `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
const clientIp = (req) => req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;

// ---------- Datenzugriff ----------
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function allData() {
  const tags = db.prepare('SELECT id,name,emoji,sort FROM tags ORDER BY sort,id').all();
  const links = db.prepare('SELECT entry_id,tag_id FROM entry_tags').all();
  const byEntry = new Map();
  for (const l of links) (byEntry.get(l.entry_id) || byEntry.set(l.entry_id, []).get(l.entry_id)).push(l.tag_id);
  const entries = db.prepare('SELECT id,date,note,rating,climax,source FROM entries ORDER BY date DESC,id DESC').all()
    .map((e) => ({ ...e, tags: byEntry.get(e.id) || [] }));
  return { tags, entries };
}

function validateEntry(b) {
  if (!ISO.test(String(b.date)) || isNaN(Date.parse(b.date))) throw new HttpError(400, 'Ungültiges Datum');
  const note = String(b.note ?? '').slice(0, 5000);
  const tagIds = [...new Set((Array.isArray(b.tags) ? b.tags : []).map(Number).filter(Number.isInteger))];
  const known = new Set(db.prepare('SELECT id FROM tags').all().map((t) => t.id));
  let rating = b.rating == null || b.rating === '' ? null : Number(b.rating);
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw new HttpError(400, 'Bewertung muss 1–5 sein');
  const climax = String(b.climax ?? '');
  if (!['', 'came', 'played'].includes(climax)) throw new HttpError(400, 'Ungültiger Höhepunkt-Wert');
  return { date: b.date, note, rating, climax, tagIds: tagIds.filter((t) => known.has(t)) };
}

function saveEntry(id, b) {
  const { date, note, rating, climax, tagIds } = validateEntry(b);
  return tx(() => {
    if (id == null) {
      id = Number(db.prepare("INSERT INTO entries(date,note,rating,climax,source) VALUES(?,?,?,?,'manual')").run(date, note, rating, climax).lastInsertRowid);
    } else {
      const r = db.prepare('UPDATE entries SET date=?,note=?,rating=?,climax=? WHERE id=?').run(date, note, rating, climax, id);
      if (!r.changes) throw new HttpError(404, 'Eintrag nicht gefunden');
      db.prepare('DELETE FROM entry_tags WHERE entry_id=?').run(id);
    }
    const ins = db.prepare('INSERT INTO entry_tags(entry_id,tag_id) VALUES(?,?)');
    for (const t of tagIds) ins.run(id, t);
    return { id };
  });
}

function validateTag(b) {
  const name = String(b.name ?? '').trim().slice(0, 60);
  if (!name) throw new HttpError(400, 'Name fehlt');
  return { name, emoji: String(b.emoji ?? '').trim().slice(0, 16), sort: Number.isFinite(+b.sort) ? +b.sort : 100 };
}

// ---------- Passkeys ----------
const challenges = new Map(); // cid -> { challenge, purpose, exp }
function newChallenge(purpose) {
  const now = Date.now();
  for (const [k, v] of challenges) if (v.exp < now) challenges.delete(k);
  const cid = crypto.randomBytes(16).toString('hex');
  const challenge = crypto.randomBytes(32);
  challenges.set(cid, { challenge, purpose, exp: now + 5 * 60_000 });
  return { cid, challenge };
}
function takeChallenge(cid, purpose) {
  const c = challenges.get(cid);
  challenges.delete(cid); // einmalig verwendbar
  if (!c || c.purpose !== purpose || c.exp < Date.now()) throw new HttpError(400, 'Challenge abgelaufen – bitte erneut versuchen');
  return c.challenge;
}
function rpInfo(req) {
  const proto = isHttps(req) ? 'https' : 'http';
  const origin = process.env.ORIGIN || `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  return { origin, rpId: process.env.RP_ID || new URL(origin).hostname };
}
function userHandle() {
  let h = require('./lib/db').getSetting('user_handle');
  if (!h) { h = crypto.randomBytes(16).toString('base64url'); require('./lib/db').setSetting('user_handle', h); }
  return h;
}

// ---------- Routen ----------
async function api(req, res, url) {
  const m = req.method;
  const p = url.pathname;
  const token = cookies(req).sid;
  const authed = auth.validSession(token);
  const ip = clientIp(req);

  if (p === '/api/state' && m === 'GET') {
    return json(res, {
      setup: auth.isSetup(), authed, passkeys: !!db.prepare('SELECT 1 FROM passkeys LIMIT 1').get(),
      version: APP_VERSION,
    });
  }

  if (m !== 'GET' && !String(req.headers['content-type'] || '').startsWith('application/json') && !(m === 'DELETE')) {
    throw new HttpError(415, 'JSON erwartet');
  }

  if (p === '/api/setup' && m === 'POST') {
    if (auth.isSetup()) throw new HttpError(403, 'Bereits eingerichtet');
    const { password } = await readBody(req);
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'Passwort: mindestens 8 Zeichen');
    auth.setPassword(password);
    const s = auth.createSession();
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.maxAge) });
  }

  if (p === '/api/login' && m === 'POST') {
    if (auth.rateLimited(ip)) throw new HttpError(429, 'Zu viele Versuche – bitte eine Minute warten');
    const { password } = await readBody(req);
    if (typeof password !== 'string' || !auth.checkPassword(password)) {
      auth.noteFail(ip);
      throw new HttpError(401, 'Falsches Passwort');
    }
    auth.clearFails(ip);
    const s = auth.createSession();
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.maxAge) });
  }

  if (p === '/api/passkey/login-options' && m === 'POST') {
    const ids = db.prepare('SELECT id FROM passkeys').all().map((r) => r.id);
    if (!ids.length) throw new HttpError(404, 'Kein Passkey eingerichtet');
    const { cid, challenge } = newChallenge('login');
    return json(res, { cid, options: { challenge: webauthn.b64u(challenge), rpId: rpInfo(req).rpId, allowCredentials: ids } });
  }
  if (p === '/api/passkey/login' && m === 'POST') {
    if (auth.rateLimited(ip)) throw new HttpError(429, 'Zu viele Versuche – bitte eine Minute warten');
    const { cid, credential } = await readBody(req);
    try {
      const challenge = takeChallenge(String(cid), 'login');
      const row = db.prepare('SELECT * FROM passkeys WHERE id=?').get(String(credential?.id));
      if (!row) throw new HttpError(401, 'Unbekannter Passkey');
      const { origin, rpId } = rpInfo(req);
      const r = webauthn.verifyAssertion(credential, { challenge, origin, rpId, publicKey: row.public_key });
      if (row.sign_count > 0 && r.signCount > 0 && r.signCount <= row.sign_count) throw new HttpError(401, 'Passkey-Zähler ungültig');
      db.prepare('UPDATE passkeys SET sign_count=? WHERE id=?').run(Math.max(r.signCount, row.sign_count), row.id);
    } catch (e) {
      auth.noteFail(ip);
      throw e instanceof HttpError ? e : new HttpError(401, e.message);
    }
    auth.clearFails(ip);
    const s2 = auth.createSession();
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s2.token, s2.maxAge) });
  }

  if (!authed) throw new HttpError(401, 'Nicht angemeldet');

  if (p === '/api/passkeys' && m === 'GET') {
    return json(res, db.prepare('SELECT id,name,created_at FROM passkeys ORDER BY created_at').all());
  }
  if (p === '/api/passkey/register-options' && m === 'POST') {
    const { cid, challenge } = newChallenge('register');
    const { rpId } = rpInfo(req);
    return json(res, {
      cid,
      options: {
        challenge: webauthn.b64u(challenge), rp: { id: rpId, name: 'LoveTracker' },
        user: { id: userHandle(), name: 'lovetracker', displayName: 'LoveTracker' },
        excludeCredentials: db.prepare('SELECT id FROM passkeys').all().map((r) => r.id),
      },
    });
  }
  if (p === '/api/passkey/register' && m === 'POST') {
    const { cid, name, response } = await readBody(req);
    const challenge = takeChallenge(String(cid), 'register');
    const { origin, rpId } = rpInfo(req);
    let r;
    try { r = webauthn.verifyRegistration(response || {}, { challenge, origin, rpId }); }
    catch (e) { throw new HttpError(400, e.message); }
    db.prepare('INSERT OR REPLACE INTO passkeys(id,public_key,alg,sign_count,name) VALUES(?,?,?,?,?)')
      .run(r.id, r.publicKey, r.alg, r.signCount, String(name || 'Passkey').trim().slice(0, 60) || 'Passkey');
    return json(res, { ok: true }, 201);
  }
  const mt0 = /^\/api\/passkeys\/([\w-]+)$/.exec(p);
  if (mt0 && m === 'DELETE') {
    db.prepare('DELETE FROM passkeys WHERE id=?').run(mt0[1]);
    return json(res, { ok: true });
  }

  if (p === '/api/logout' && m === 'POST') {
    auth.destroySession(token);
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  if (p === '/api/password' && m === 'POST') {
    const { old, password } = await readBody(req);
    if (!auth.checkPassword(String(old ?? ''))) throw new HttpError(403, 'Altes Passwort stimmt nicht');
    if (typeof password !== 'string' || password.length < 8) throw new HttpError(400, 'Neues Passwort: mindestens 8 Zeichen');
    auth.setPassword(password);
    auth.destroyAllSessions();
    const s = auth.createSession();
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.maxAge) });
  }

  if (p === '/api/data' && m === 'GET') return json(res, allData());

  if (p === '/api/entries' && m === 'POST') return json(res, saveEntry(null, await readBody(req)), 201);
  let mt = /^\/api\/entries\/(\d+)$/.exec(p);
  if (mt && m === 'PUT') return json(res, saveEntry(+mt[1], await readBody(req)));
  if (mt && m === 'DELETE') {
    db.prepare('DELETE FROM entries WHERE id=?').run(+mt[1]);
    return json(res, { ok: true });
  }

  if (p === '/api/tags' && m === 'POST') {
    const t = validateTag(await readBody(req));
    const id = Number(db.prepare('INSERT INTO tags(name,emoji,sort) VALUES(?,?,?)').run(t.name, t.emoji, t.sort).lastInsertRowid);
    return json(res, { id }, 201);
  }
  mt = /^\/api\/tags\/(\d+)$/.exec(p);
  if (mt && m === 'PUT') {
    const t = validateTag(await readBody(req));
    db.prepare('UPDATE tags SET name=?,emoji=?,sort=? WHERE id=?').run(t.name, t.emoji, t.sort, +mt[1]);
    return json(res, { ok: true });
  }
  if (mt && m === 'DELETE') {
    db.prepare('DELETE FROM tags WHERE id=?').run(+mt[1]);
    return json(res, { ok: true });
  }

  if (p === '/api/import/preview' && m === 'POST') {
    const { csv } = await readBody(req);
    return json(res, importer.preview(csv));
  }
  if (p === '/api/import/apply' && m === 'POST') {
    const { csv, mapping } = await readBody(req);
    try { return json(res, importer.apply({ csv, mapping })); }
    catch (e) { throw new HttpError(400, e.message); }
  }

  if (p === '/api/export.json' && m === 'GET') {
    return send(res, 200, JSON.stringify(allData(), null, 2), {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="lovetracker-export.json"', 'Cache-Control': 'no-store',
    });
  }
  if (p === '/api/export.csv' && m === 'GET') {
    const { tags, entries } = allData();
    const name = new Map(tags.map((t) => [t.id, t.name]));
    const lines = ['date,tags,rating,climax,note'];
    for (const e of [...entries].reverse()) lines.push([e.date, e.tags.map((t) => name.get(t)).join(';'), e.rating ?? '', e.climax, e.note].map(csvEscape).join(','));
    return send(res, 200, '\uFEFF' + lines.join('\r\n'), {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="lovetracker-export.csv"', 'Cache-Control': 'no-store',
    });
  }

  throw new HttpError(404, 'Nicht gefunden');
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(PUBLIC, path.normalize(rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  const ext = path.extname(file);
  send(res, 200, fs.readFileSync(file), {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' || rel === '/sw.js' ? 'no-cache' : 'public, max-age=3600',
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Methode nicht erlaubt');
    return serveStatic(req, res, url);
  } catch (e) {
    if (e instanceof HttpError) return json(res, { error: e.message }, e.status);
    console.error(e);
    return json(res, { error: 'Serverfehler' }, 500);
  }
});

server.listen(PORT, HOST, () => console.log(`LoveTracker v${APP_VERSION} läuft auf http://${HOST}:${PORT}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
