'use strict';
const crypto = require('node:crypto');
const { db, getSetting } = require('./db');

const SESSION_DAYS = 30;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return salt.toString('hex') + ':' + hash.toString('hex');
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [s, h] = stored.split(':');
  const hash = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  const ref = Buffer.from(h, 'hex');
  return ref.length === hash.length && crypto.timingSafeEqual(ref, hash);
}

const userCount = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
const isSetup = () => userCount() > 0;
const needsMigration = () => !isSetup() && !!getSetting('password');
const listLoginUsers = () => db.prepare('SELECT id, name FROM users ORDER BY name COLLATE NOCASE').all();
const getUser = (id) => db.prepare('SELECT id, name, role, handle, created_at FROM users WHERE id=?').get(id);
const getUserAuth = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);

function createUser({ name, password, role }) {
  const handle = crypto.randomBytes(16).toString('base64url');
  const id = Number(db.prepare('INSERT INTO users(name,password,role,handle) VALUES(?,?,?,?)')
    .run(name, hashPassword(password), role, handle).lastInsertRowid);
  return getUser(id);
}

function setUserPassword(id, pw) {
  db.prepare('UPDATE users SET password=? WHERE id=?').run(hashPassword(pw), id);
}

function checkUserPassword(id, pw) {
  const row = getUserAuth(id);
  return !!row && verifyPassword(pw, row.password);
}

function checkLegacyPassword(pw) {
  return verifyPassword(pw, getSetting('password'));
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db.prepare('INSERT INTO sessions(token_hash,expires,user_id) VALUES(?,?,?)').run(sha(token), expires, userId);
  return { token, maxAge: SESSION_DAYS * 86400 };
}
function sessionUser(token) {
  if (!token) return null;
  const r = db.prepare('SELECT user_id, expires FROM sessions WHERE token_hash=?').get(sha(token));
  if (!r || r.expires <= Date.now() || !r.user_id) return null;
  return getUser(r.user_id) || null;
}
const destroySession = (token) => token && db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));
const destroyUserSessions = (userId) => db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
const destroyAllSessions = () => db.prepare('DELETE FROM sessions').run();

const fails = new Map();
function rateLimited(ip) {
  const f = fails.get(ip);
  return !!f && f.count >= 5 && Date.now() - f.last < 60_000;
}
function noteFail(ip) {
  const f = fails.get(ip);
  if (f && Date.now() - f.last < 60_000) { f.count++; f.last = Date.now(); }
  else fails.set(ip, { count: 1, last: Date.now() });
}
const clearFails = (ip) => fails.delete(ip);

module.exports = {
  isSetup, needsMigration, listLoginUsers, getUser, createUser, setUserPassword,
  checkUserPassword, checkLegacyPassword, createSession, sessionUser,
  destroySession, destroyUserSessions, destroyAllSessions, rateLimited, noteFail, clearFails,
  hashPassword,
};
