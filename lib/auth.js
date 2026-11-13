'use strict';
const crypto = require('node:crypto');
const { db, getSetting, setSetting } = require('./db');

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

const isSetup = () => !!getSetting('password');
const setPassword = (pw) => setSetting('password', hashPassword(pw));
const checkPassword = (pw) => verifyPassword(pw, getSetting('password'));

function createSession() {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_DAYS * 864e5;
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db.prepare('INSERT INTO sessions(token_hash,expires) VALUES(?,?)').run(sha(token), expires);
  return { token, maxAge: SESSION_DAYS * 86400 };
}
function validSession(token) {
  if (!token) return false;
  const r = db.prepare('SELECT expires FROM sessions WHERE token_hash=?').get(sha(token));
  return !!r && r.expires > Date.now();
}
const destroySession = (token) => token && db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token));
const destroyAllSessions = () => db.prepare('DELETE FROM sessions').run();

// einfache Bremse gegen Passwort-Raten (pro IP)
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
  isSetup, setPassword, checkPassword, createSession, validSession,
  destroySession, destroyAllSessions, rateLimited, noteFail, clearFails,
};
