'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'ourlog.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 100
);
CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(date);
CREATE TABLE IF NOT EXISTS entry_tags (
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, tag_id)
);
CREATE TABLE IF NOT EXISTS import_raw (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  event TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS import_mapping (
  event TEXT NOT NULL,
  text TEXT NOT NULL,
  action TEXT NOT NULL,
  tag_name TEXT NOT NULL DEFAULT '',
  tag_emoji TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 100,
  PRIMARY KEY (event, text)
);
`);

// Migration: Bewertung + Höhepunkt
const entryCols = db.prepare('PRAGMA table_info(entries)').all().map((c) => c.name);
if (!entryCols.includes('rating')) db.exec('ALTER TABLE entries ADD COLUMN rating INTEGER');
if (!entryCols.includes('climax')) db.exec("ALTER TABLE entries ADD COLUMN climax TEXT NOT NULL DEFAULT ''");

db.exec(`
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  alg INTEGER NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? null;
const setSetting = (k, v) =>
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v);

// Standard-Tags (einmalig beim ersten Start)
if (!getSetting('tags_seeded')) {
  if (!db.prepare('SELECT 1 FROM tags LIMIT 1').get()) {
    const ins = db.prepare('INSERT INTO tags(name,emoji,sort) VALUES(?,?,?)');
    for (const [n, e, o] of [
      ['Sex', '❤️', 1], ['BDSM', '🪢', 2], ['Doggy', '🐶', 3], ['BJ', '🌬️', 4], ['Anal', '🚪', 6], ['Fisting', '👊', 7],
      ['Zuhause', '🏠', 20], ['Reise', '✈️', 21], ['Hotel', '🏨', 22], ['Wochenende', '🌴', 23],
      ['Spontan', '⚡', 24], ['Romantisch', '🌹', 25], ['Abenteuerlich', '🧭', 26],
    ]) ins.run(n, e, o);
  }
  setSetting('tags_seeded', '1');
}

module.exports = { db, tx, getSetting, setSetting };
