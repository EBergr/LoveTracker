'use strict';
require('./lib/restore-boot');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { db, tx, localizeDefaultTags } = require('./lib/db');
const backup = require('./lib/backup');
const auth = require('./lib/auth');
const importer = require('./lib/importer');
const store = require('./lib/store');
const { csvEscape } = require('./lib/csv');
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
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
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

function readRaw(req, limit = backup.MAX_ARCHIVE) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Datei zu groß')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function headerPassphrase(req) {
  const raw = req.headers['x-backup-passphrase'];
  if (!raw) return '';
  try { return decodeURIComponent(String(raw)); }
  catch { throw new HttpError(400, 'Passphrase ungültig'); }
}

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

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function requireDom(user) {
  if (!user || user.role !== 'dom') throw new HttpError(403, 'Keine Berechtigung');
}

function cleanName(name) {
  const n = String(name ?? '').trim().slice(0, 40);
  if (n.length < 1) throw new HttpError(400, 'Name fehlt');
  return n;
}
function cleanPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'Passwort: mindestens 8 Zeichen');
  return pw;
}
function cleanRole(role) {
  if (role !== 'dom' && role !== 'sub') throw new HttpError(400, 'Recht muss Dom oder Sub sein');
  return role;
}

function allData() {
  const tags = db.prepare('SELECT id,name,emoji,sort FROM tags ORDER BY sort,id').all();
  const links = db.prepare('SELECT entry_id,tag_id FROM entry_tags').all();
  const byEntry = new Map();
  for (const l of links) (byEntry.get(l.entry_id) || byEntry.set(l.entry_id, []).get(l.entry_id)).push(l.tag_id);
  const cameRows = db.prepare('SELECT entry_id, user_id FROM entry_climaxes').all();
  const cameBy = new Map();
  for (const c of cameRows) (cameBy.get(c.entry_id) || cameBy.set(c.entry_id, []).get(c.entry_id)).push(c.user_id);
  const entries = db.prepare('SELECT id,date,note,rating,climax,source,created_at,updated_at FROM entries WHERE deleted_at IS NULL ORDER BY date DESC,id DESC').all()
    .map((e) => ({ ...e, tags: byEntry.get(e.id) || [], came: cameBy.get(e.id) || [] }));
  return { tags, entries };
}

function validateEntry(b) {
  if (!ISO.test(String(b.date)) || isNaN(Date.parse(b.date))) throw new HttpError(400, 'Ungültiges Datum');
  const note = String(b.note ?? '').slice(0, 5000);
  const tagIds = [...new Set((Array.isArray(b.tags) ? b.tags : []).map(Number).filter(Number.isInteger))];
  const known = new Set(db.prepare('SELECT id FROM tags').all().map((t) => t.id));
  let rating = b.rating == null || b.rating === '' ? null : Number(b.rating);
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) throw new HttpError(400, 'Bewertung muss 1–5 sein');
  const knownUsers = new Set(db.prepare('SELECT id FROM users').all().map((u) => u.id));
  const came = [...new Set((Array.isArray(b.came) ? b.came : []).map(Number).filter((id) => knownUsers.has(id)))];
  let climax = String(b.climax ?? '');
  if (came.length) climax = 'came';
  if (!['', 'came', 'played'].includes(climax)) throw new HttpError(400, 'Ungültiger Höhepunkt-Wert');
  if (climax === 'played') came.length = 0;
  return { date: b.date, note, rating, climax, tagIds: tagIds.filter((t) => known.has(t)), came };
}

function saveEntry(id, b, userId) {
  const { date, note, rating, climax, tagIds, came } = validateEntry(b);
  return tx(() => {
    const t = new Date().toISOString();
    if (id == null) {
      id = Number(db.prepare("INSERT INTO entries(date,note,rating,climax,source,created_by,updated_at,updated_by) VALUES(?,?,?,?,'manual',?,?,?)")
        .run(date, note, rating, climax, userId, t, userId).lastInsertRowid);
    } else {
      const cur = db.prepare('SELECT * FROM entries WHERE id=? AND deleted_at IS NULL').get(id);
      if (!cur) throw new HttpError(404, 'Eintrag nicht gefunden');
      store.addRevision('entry', id, userId, store.entrySnap(cur));
      db.prepare('UPDATE entries SET date=?,note=?,rating=?,climax=?,updated_at=?,updated_by=? WHERE id=?')
        .run(date, note, rating, climax, t, userId, id);
      db.prepare('DELETE FROM entry_tags WHERE entry_id=?').run(id);
      db.prepare('DELETE FROM entry_climaxes WHERE entry_id=?').run(id);
    }
    const ins = db.prepare('INSERT INTO entry_tags(entry_id,tag_id) VALUES(?,?)');
    for (const tag of tagIds) ins.run(id, tag);
    const insCame = db.prepare('INSERT INTO entry_climaxes(entry_id,user_id) VALUES(?,?)');
    for (const uid of came) insCame.run(id, uid);
    return { id };
  });
}

function validateTag(b) {
  const name = String(b.name ?? '').trim().slice(0, 60);
  if (!name) throw new HttpError(400, 'Name fehlt');
  return { name, emoji: String(b.emoji ?? '').trim().slice(0, 16), sort: Number.isFinite(+b.sort) ? +b.sort : 100 };
}

function validateRule(b) {
  const title = String(b.title ?? '').trim().slice(0, 120);
  if (!title) throw new HttpError(400, 'Titel fehlt');
  return { title, body: String(b.body ?? '').trim().slice(0, 8000) };
}
function validatePosition(b) {
  const title = String(b.title ?? '').trim().slice(0, 120);
  if (!title) throw new HttpError(400, 'Name fehlt');
  return { title, body: String(b.body ?? '').trim().slice(0, 8000) };
}
function validateViolation(b) {
  if (!ISO.test(String(b.date)) || isNaN(Date.parse(b.date))) throw new HttpError(400, 'Ungültiges Datum');
  const reason = String(b.reason ?? '').trim().slice(0, 2000);
  if (!reason) throw new HttpError(400, 'Grund fehlt');
  const punishment = String(b.punishment ?? '').trim().slice(0, 2000);
  let redeemed = b.redeemed_on == null || b.redeemed_on === '' ? null : String(b.redeemed_on);
  if (redeemed && (!ISO.test(redeemed) || isNaN(Date.parse(redeemed)))) throw new HttpError(400, 'Ungültiges Einlösedatum');
  let status = b.status === 'redeemed' ? 'redeemed' : 'open';
  if (redeemed) status = 'redeemed';
  if (status === 'open') redeemed = null;
  return { date: b.date, reason, punishment, status, redeemed_on: redeemed };
}

const challenges = new Map();
function newChallenge(purpose) {
  const nowMs = Date.now();
  for (const [k, v] of challenges) if (v.exp < nowMs) challenges.delete(k);
  const cid = require('node:crypto').randomBytes(16).toString('hex');
  const challenge = require('node:crypto').randomBytes(32);
  challenges.set(cid, { challenge, purpose, exp: nowMs + 5 * 60_000 });
  return { cid, challenge };
}
function takeChallenge(cid, purpose) {
  const c = challenges.get(cid);
  challenges.delete(cid);
  if (!c || c.purpose !== purpose || c.exp < Date.now()) throw new HttpError(400, 'Challenge abgelaufen – bitte erneut versuchen');
  return c.challenge;
}
function rpInfo(req) {
  const proto = isHttps(req) ? 'https' : 'http';
  const origin = process.env.ORIGIN || `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  return { origin, rpId: process.env.RP_ID || new URL(origin).hostname };
}

function domCount() {
  return db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='dom'").get().n;
}

async function api(req, res, url) {
  const m = req.method;
  const p = url.pathname;
  const token = cookies(req).sid;
  const user = auth.sessionUser(token);
  const authed = !!user;
  const ip = clientIp(req);

  if (p === '/api/state' && m === 'GET') {
    return json(res, {
      setup: auth.isSetup(),
      migrate: auth.needsMigration(),
      authed,
      user: user ? { id: user.id, name: user.name, role: user.role } : null,
      users: auth.isSetup() ? auth.listLoginUsers() : [],
      passkeys: !!db.prepare('SELECT 1 FROM passkeys LIMIT 1').get(),
      version: APP_VERSION,
    });
  }

  const imageGet = /^\/api\/images\/(\d+)$/.exec(p);
  if (imageGet && m === 'GET') {
    if (!authed) throw new HttpError(401, 'Nicht angemeldet');
    const img = store.imageBlob(+imageGet[1]);
    if (!img) throw new HttpError(404, 'Bild nicht gefunden');
    return send(res, 200, Buffer.from(img.data), { 'Content-Type': img.mime, 'Cache-Control': 'private, max-age=3600' });
  }

  const backupUpload = p === '/api/backup/restore' && m === 'POST';
  if (backupUpload && !String(req.headers['content-type'] || '').startsWith('application/octet-stream')) {
    throw new HttpError(415, 'Backup-Datei erwartet');
  }
  if (m !== 'GET' && !backupUpload && !String(req.headers['content-type'] || '').startsWith('application/json') && m !== 'DELETE') {
    throw new HttpError(415, 'JSON erwartet');
  }

  if (p === '/api/backup/restore' && m === 'POST' && !auth.isSetup()) {
    if (auth.rateLimited(ip)) throw new HttpError(429, 'Zu viele Versuche – bitte eine Minute warten');
    if (String(req.headers['x-backup-confirm'] || '') !== 'ja') throw new HttpError(400, 'Bestätigung fehlt');
    try {
      backup.prepareRestore(await readRaw(req), headerPassphrase(req));
    } catch (e) {
      auth.noteFail(ip);
      throw e instanceof HttpError ? e : new HttpError(e.status || 400, e.message);
    }
    auth.clearFails(ip);
    restartAfterRestore = true;
    return json(res, { ok: true, restart: true });
  }

  if (p === '/api/setup' && m === 'POST') {
    if (auth.isSetup()) throw new HttpError(403, 'Bereits eingerichtet');
    if (auth.needsMigration()) throw new HttpError(403, 'Bitte die Seite neu laden. Danach das bisherige Passwort verwenden und einen Namen wählen.');
    const b = await readBody(req);
    const created = auth.createUser({ name: cleanName(b.name), password: cleanPassword(b.password), role: 'dom' });
    localizeDefaultTags(b.lang === 'en' ? 'en' : 'de');
    const s = auth.createSession(created.id);
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.maxAge) });
  }

  if (p === '/api/migrate' && m === 'POST') {
    if (!auth.needsMigration()) throw new HttpError(403, 'Keine Übernahme nötig');
    if (auth.rateLimited(ip)) throw new HttpError(429, 'Zu viele Versuche – bitte eine Minute warten');
    const b = await readBody(req);
    if (!auth.checkLegacyPassword(String(b.password ?? ''))) {
      auth.noteFail(ip);
      throw new HttpError(401, 'Falsches Passwort');
    }
    auth.clearFails(ip);
    const created = auth.createUser({ name: cleanName(b.name), password: cleanPassword(b.password), role: 'dom' });
    db.prepare('UPDATE passkeys SET user_id=? WHERE user_id IS NULL').run(created.id);
    const s = auth.createSession(created.id);
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.maxAge) });
  }

  if (p === '/api/login' && m === 'POST') {
    if (auth.rateLimited(ip)) throw new HttpError(429, 'Zu viele Versuche – bitte eine Minute warten');
    const b = await readBody(req);
    const id = Number(b.userId);
    if (!auth.checkUserPassword(id, String(b.password ?? ''))) {
      auth.noteFail(ip);
      throw new HttpError(401, 'Falsches Passwort');
    }
    auth.clearFails(ip);
    const s = auth.createSession(id);
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.maxAge) });
  }

  if (p === '/api/passkey/login-options' && m === 'POST') {
    const ids = db.prepare('SELECT id FROM passkeys WHERE user_id IS NOT NULL').all().map((r) => r.id);
    if (!ids.length) throw new HttpError(404, 'Kein Passkey eingerichtet');
    const { cid, challenge } = newChallenge('login');
    return json(res, { cid, options: { challenge: webauthn.b64u(challenge), rpId: rpInfo(req).rpId, allowCredentials: ids } });
  }
  if (p === '/api/passkey/login' && m === 'POST') {
    if (auth.rateLimited(ip)) throw new HttpError(429, 'Zu viele Versuche – bitte eine Minute warten');
    const { cid, credential } = await readBody(req);
    let userId;
    try {
      const challenge = takeChallenge(String(cid), 'login');
      const row = db.prepare('SELECT * FROM passkeys WHERE id=?').get(String(credential?.id));
      if (!row || !row.user_id) throw new HttpError(401, 'Unbekannter Passkey');
      const { origin, rpId } = rpInfo(req);
      const r = webauthn.verifyAssertion(credential, { challenge, origin, rpId, publicKey: row.public_key });
      if (row.sign_count > 0 && r.signCount > 0 && r.signCount <= row.sign_count) throw new HttpError(401, 'Passkey-Zähler ungültig');
      db.prepare('UPDATE passkeys SET sign_count=? WHERE id=?').run(Math.max(r.signCount, row.sign_count), row.id);
      userId = row.user_id;
    } catch (e) {
      auth.noteFail(ip);
      throw e instanceof HttpError ? e : new HttpError(401, e.message);
    }
    auth.clearFails(ip);
    const s2 = auth.createSession(userId);
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s2.token, s2.maxAge) });
  }

  if (!authed) throw new HttpError(401, 'Nicht angemeldet');

  if (p === '/api/passkeys' && m === 'GET') {
    return json(res, db.prepare('SELECT id,name,created_at FROM passkeys WHERE user_id=? ORDER BY created_at').all(user.id));
  }
  if (p === '/api/passkey/register-options' && m === 'POST') {
    const { cid, challenge } = newChallenge('register');
    const { rpId } = rpInfo(req);
    return json(res, {
      cid,
      options: {
        challenge: webauthn.b64u(challenge), rp: { id: rpId, name: 'LoveTracker' },
        user: { id: user.handle, name: user.name, displayName: user.name },
        excludeCredentials: db.prepare('SELECT id FROM passkeys WHERE user_id=?').all(user.id).map((r) => r.id),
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
    db.prepare('INSERT OR REPLACE INTO passkeys(id,public_key,alg,sign_count,name,user_id) VALUES(?,?,?,?,?,?)')
      .run(r.id, r.publicKey, r.alg, r.signCount, String(name || 'Passkey').trim().slice(0, 60) || 'Passkey', user.id);
    return json(res, { ok: true }, 201);
  }
  const mt0 = /^\/api\/passkeys\/([\w-]+)$/.exec(p);
  if (mt0 && m === 'DELETE') {
    db.prepare('DELETE FROM passkeys WHERE id=? AND user_id=?').run(mt0[1], user.id);
    return json(res, { ok: true });
  }

  if (p === '/api/logout' && m === 'POST') {
    auth.destroySession(token);
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  if (p === '/api/password' && m === 'POST') {
    const { old, password } = await readBody(req);
    if (!auth.checkUserPassword(user.id, String(old ?? ''))) throw new HttpError(403, 'Altes Passwort stimmt nicht');
    auth.setUserPassword(user.id, cleanPassword(password));
    auth.destroyUserSessions(user.id);
    const s = auth.createSession(user.id);
    return json(res, { ok: true }, 200, { 'Set-Cookie': sessionCookie(req, s.token, s.maxAge) });
  }

  if (p === '/api/users' && m === 'GET') {
    requireDom(user);
    return json(res, db.prepare('SELECT id, name, role, created_at FROM users ORDER BY name COLLATE NOCASE').all());
  }
  if (p === '/api/users' && m === 'POST') {
    requireDom(user);
    const b = await readBody(req);
    try {
      const created = auth.createUser({ name: cleanName(b.name), password: cleanPassword(b.password), role: cleanRole(b.role) });
      return json(res, created, 201);
    } catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new HttpError(400, 'Name ist schon vergeben');
      throw e;
    }
  }
  let mt = /^\/api\/users\/(\d+)$/.exec(p);
  if (mt && m === 'PUT') {
    requireDom(user);
    const id = +mt[1];
    const target = auth.getUser(id);
    if (!target) throw new HttpError(404, 'Nutzer nicht gefunden');
    const b = await readBody(req);
    const name = cleanName(b.name ?? target.name);
    const role = b.role == null ? target.role : cleanRole(b.role);
    if (target.role === 'dom' && role !== 'dom' && domCount() < 2) throw new HttpError(400, 'Mindestens ein Dom muss bleiben');
    try { db.prepare('UPDATE users SET name=?, role=? WHERE id=?').run(name, role, id); }
    catch (e) {
      if (String(e.message).includes('UNIQUE')) throw new HttpError(400, 'Name ist schon vergeben');
      throw e;
    }
    if (b.password) {
      auth.setUserPassword(id, cleanPassword(b.password));
      auth.destroyUserSessions(id);
    }
    return json(res, auth.getUser(id));
  }

  if (p === '/api/data' && m === 'GET') return json(res, allData());

  if (p === '/api/entries' && m === 'POST') return json(res, saveEntry(null, await readBody(req), user.id), 201);
  mt = /^\/api\/entries\/(\d+)$/.exec(p);
  if (mt && m === 'PUT') return json(res, saveEntry(+mt[1], await readBody(req), user.id));
  if (mt && m === 'DELETE') {
    requireDom(user);
    if (!store.softDelete('entry', +mt[1], user.id)) throw new HttpError(404, 'Eintrag nicht gefunden');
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
    requireDom(user);
    db.prepare('DELETE FROM tags WHERE id=?').run(+mt[1]);
    return json(res, { ok: true });
  }

  if (p === '/api/ds' && m === 'GET') {
    return json(res, { rules: store.listRules(), positions: store.listPositions(), violations: store.listViolations() });
  }
  if (p === '/api/revisions' && m === 'GET') {
    const entity = url.searchParams.get('entity');
    const id = Number(url.searchParams.get('id'));
    if (!['rule', 'position', 'violation', 'entry'].includes(entity) || !Number.isInteger(id)) throw new HttpError(400, 'Ungültige Revision');
    return json(res, store.revisionsOf(entity, id));
  }

  if (p === '/api/rules' && m === 'POST') return json(res, store.saveRule(null, validateRule(await readBody(req)), user.id), 201);
  mt = /^\/api\/rules\/(\d+)$/.exec(p);
  if (mt && m === 'PUT') {
    const r = store.saveRule(+mt[1], validateRule(await readBody(req)), user.id);
    if (!r) throw new HttpError(404, 'Regel nicht gefunden');
    return json(res, r);
  }
  if (mt && m === 'DELETE') {
    requireDom(user);
    if (!store.softDelete('rule', +mt[1], user.id)) throw new HttpError(404, 'Regel nicht gefunden');
    return json(res, { ok: true });
  }

  if (p === '/api/positions' && m === 'POST') return json(res, store.savePosition(null, validatePosition(await readBody(req)), user.id), 201);
  mt = /^\/api\/positions\/(\d+)$/.exec(p);
  if (mt && m === 'PUT') {
    const r = store.savePosition(+mt[1], validatePosition(await readBody(req)), user.id);
    if (!r) throw new HttpError(404, 'Position nicht gefunden');
    return json(res, r);
  }
  if (mt && m === 'DELETE') {
    requireDom(user);
    if (!store.softDelete('position', +mt[1], user.id)) throw new HttpError(404, 'Position nicht gefunden');
    return json(res, { ok: true });
  }
  mt = /^\/api\/positions\/(\d+)\/images$/.exec(p);
  if (mt && m === 'POST') {
    const b = await readBody(req, 12 * 1024 * 1024);
    const mime = String(b.mime || '');
    if (!IMAGE_MIME.has(mime)) throw new HttpError(400, 'Nur JPEG, PNG, WebP oder GIF');
    let buf;
    try { buf = Buffer.from(String(b.data || ''), 'base64'); } catch { throw new HttpError(400, 'Bild ungültig'); }
    if (!buf.length || buf.length > 8 * 1024 * 1024) throw new HttpError(400, 'Bild fehlt oder ist größer als 8 MB');
    const r = store.addImage(+mt[1], mime, buf, user.id);
    if (!r) throw new HttpError(404, 'Position nicht gefunden');
    return json(res, r, 201);
  }
  mt = /^\/api\/images\/(\d+)$/.exec(p);
  if (mt && m === 'DELETE') {
    if (!store.removeImage(+mt[1], user.id)) throw new HttpError(404, 'Bild nicht gefunden');
    return json(res, { ok: true });
  }

  if (p === '/api/violations' && m === 'POST') return json(res, store.saveViolation(null, validateViolation(await readBody(req)), user.id), 201);
  mt = /^\/api\/violations\/(\d+)$/.exec(p);
  if (mt && m === 'PUT') {
    const r = store.saveViolation(+mt[1], validateViolation(await readBody(req)), user.id);
    if (!r) throw new HttpError(404, 'Verfehlung nicht gefunden');
    return json(res, r);
  }
  if (mt && m === 'DELETE') {
    requireDom(user);
    if (!store.softDelete('violation', +mt[1], user.id)) throw new HttpError(404, 'Verfehlung nicht gefunden');
    return json(res, { ok: true });
  }

  if (p === '/api/trash' && m === 'GET') {
    requireDom(user);
    return json(res, store.trashList());
  }
  if (p === '/api/trash/restore' && m === 'POST') {
    requireDom(user);
    const b = await readBody(req);
    if (!store.restore(String(b.entity), Number(b.id))) throw new HttpError(404, 'Eintrag nicht im Papierkorb');
    return json(res, { ok: true });
  }
  if (p === '/api/trash' && m === 'DELETE') {
    requireDom(user);
    const b = await readBody(req);
    if (!store.purge(String(b.entity), Number(b.id))) throw new HttpError(404, 'Eintrag nicht im Papierkorb');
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

  if (p === '/api/backup/status' && m === 'GET') {
    requireDom(user);
    return json(res, backup.status());
  }
  if (p === '/api/backup/download' && m === 'POST') {
    requireDom(user);
    const b = await readBody(req);
    let packed;
    try { packed = backup.createEncryptedBackup(b.passphrase); }
    catch (e) { throw e instanceof HttpError ? e : new HttpError(e.status || 400, e.message); }
    return send(res, 200, packed.body, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${packed.filename}"`,
      'Cache-Control': 'no-store',
    });
  }
  if (p === '/api/backup/restore' && m === 'POST') {
    requireDom(user);
    if (String(req.headers['x-backup-confirm'] || '') !== 'ja') throw new HttpError(400, 'Bestätigung fehlt');
    try { backup.prepareRestore(await readRaw(req), headerPassphrase(req)); }
    catch (e) { throw e instanceof HttpError ? e : new HttpError(e.status || 400, e.message); }
    restartAfterRestore = true;
    return json(res, { ok: true, restart: true });
  }

  if (p === '/api/export.json' && m === 'GET') {
    return send(res, 200, JSON.stringify({ ...allData(), ds: store.dsExport() }, null, 2), {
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
  let body = fs.readFileSync(file);
  if (rel === '/index.html') {
    const light = cookies(req)['lt-theme'] === 'light';
    body = Buffer.from(body.toString('utf8')
      .replace('href="/style.css"', `href="/style.css?v=${APP_VERSION}"`)
      .replace('src="/theme.js"', `src="/theme.js?v=${APP_VERSION}"`)
      .replace('src="/i18n.js"', `src="/i18n.js?v=${APP_VERSION}"`)
      .replace('src="/app.js"', `src="/app.js?v=${APP_VERSION}"`)
      .replace('content="#161513"', light ? 'content="#f7f4ee"' : 'content="#161513"')
      .replace('name="color-scheme" content="dark"', light ? 'name="color-scheme" content="light"' : 'name="color-scheme" content="dark"')
      .replace('content="black-translucent"', light ? 'content="default"' : 'content="black-translucent"'));
  }
  send(res, 200, body, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
}

let restartAfterRestore = false;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      await api(req, res, url);
      if (restartAfterRestore) {
        restartAfterRestore = false;
        setTimeout(() => {
          server.close(() => process.exit(0));
          setTimeout(() => process.exit(0), 2000);
        }, 250);
      }
      return;
    }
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
