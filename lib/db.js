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

function cols(table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}
function addCol(table, name, decl) {
  if (!cols(table).includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`);
}

// Migration: Bewertung + Höhepunkt
addCol('entries', 'rating', 'INTEGER');
addCol('entries', 'climax', "TEXT NOT NULL DEFAULT ''");
addCol('entries', 'updated_at', 'TEXT');
addCol('entries', 'created_by', 'INTEGER');
addCol('entries', 'updated_by', 'INTEGER');
addCol('entries', 'deleted_at', 'TEXT');
addCol('entries', 'deleted_by', 'INTEGER');

db.exec(`
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  alg INTEGER NOT NULL,
  sign_count INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('dom', 'sub')),
  handle TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  updated_by INTEGER,
  deleted_at TEXT,
  deleted_by INTEGER
);
CREATE TABLE IF NOT EXISTS positions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  updated_by INTEGER,
  deleted_at TEXT,
  deleted_by INTEGER
);
CREATE TABLE IF NOT EXISTS position_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  position_id INTEGER NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS violations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  reason TEXT NOT NULL,
  punishment TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  redeemed_on TEXT,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  updated_at TEXT NOT NULL,
  updated_by INTEGER,
  deleted_at TEXT,
  deleted_by INTEGER
);
CREATE TABLE IF NOT EXISTS revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  changed_by INTEGER
);
CREATE INDEX IF NOT EXISTS idx_revisions_entity ON revisions(entity, entity_id, id);
`);

addCol('sessions', 'user_id', 'INTEGER');
addCol('passkeys', 'user_id', 'INTEGER');

db.exec(`
CREATE TABLE IF NOT EXISTS entry_climaxes (
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, user_id)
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

const DEFAULT_TAGS_DE = [
  ['Sex', '❤️', 1], ['BDSM', '🪢', 2], ['Doggy', '🐶', 3], ['BJ', '🌬️', 4], ['Anal', '🚪', 6], ['Fisting', '👊', 7],
  ['Zuhause', '🏠', 20], ['Reise', '✈️', 21], ['Hotel', '🏨', 22], ['Wochenende', '🌴', 23],
  ['Spontan', '⚡', 24], ['Romantisch', '🌹', 25], ['Abenteuerlich', '🧭', 26],
];
const DEFAULT_TAGS_EN = {
  Zuhause: 'Home', Reise: 'Travel', Hotel: 'Hotel', Wochenende: 'Weekend',
  Spontan: 'Spontaneous', Romantisch: 'Romantic', Abenteuerlich: 'Adventurous',
};

function localizeDefaultTags(lang) {
  if (lang !== 'en') return;
  if (db.prepare('SELECT 1 FROM entries LIMIT 1').get()) return;
  const tags = db.prepare('SELECT id, name FROM tags').all();
  if (tags.length !== DEFAULT_TAGS_DE.length) return;
  const names = new Set(tags.map((t) => t.name));
  if (!DEFAULT_TAGS_DE.every(([name]) => names.has(name))) return;
  const upd = db.prepare('UPDATE tags SET name=? WHERE id=?');
  for (const tag of tags) {
    const next = DEFAULT_TAGS_EN[tag.name];
    if (next) upd.run(next, tag.id);
  }
}

module.exports = { db, tx, getSetting, setSetting, localizeDefaultTags };
