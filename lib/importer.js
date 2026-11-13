'use strict';
const { db, tx } = require('./db');
const { parseCSV } = require('./csv');

const pad = (n) => String(n).padStart(2, '0');

function toISO(d) {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(String(d).trim());
  if (!m) return null;
  let y = +m[3];
  if (y < 100) y += 2000;
  return `${y}-${pad(m[2])}-${pad(m[1])}`;
}

// Zuordnungs-Schlüssel: bei benannten Events zählt nur das Event, bei leerem Event der Text
const keyOf = (r) => (r.event !== '' ? { event: r.event, text: '' } : { event: '', text: r.text });

function defaultMapping(event, text) {
  if (event === '') {
    const m = /^(\d+)\|(.*?)\|(.+)$/.exec(text);
    if (m) return { action: 'tag', tag_name: m[3].trim(), tag_emoji: m[2].trim(), sort: +m[1] };
    return { action: text ? 'note' : 'ignore', tag_name: '', tag_emoji: '', sort: 100 };
  }
  if (event === 'Intim') return { action: 'tag', tag_name: 'Sex', tag_emoji: '❤️', sort: 1 };
  if (event === 'Eigene Notiz') return { action: 'note', tag_name: '', tag_emoji: '', sort: 100 };
  return { action: 'ignore', tag_name: '', tag_emoji: '', sort: 100 };
}

function parseRows(csv) {
  const out = [];
  let skipped = 0;
  for (const r of parseCSV(csv)) {
    const date = toISO(r.date || '');
    if (!date) { skipped++; continue; }
    out.push({ date, event: (r.event || '').trim(), text: r.text || '' });
  }
  return { rows: out, skipped };
}

const savedMapping = () => db.prepare('SELECT * FROM import_mapping').all();
const rawRows = () => db.prepare('SELECT date,event,text FROM import_raw ORDER BY id').all();

function describe(rows) {
  const saved = new Map(savedMapping().map((m) => [m.event + '\u0000' + m.text, m]));
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    const id = k.event + '\u0000' + k.text;
    const g = groups.get(id) || { ...k, count: 0, example: '' };
    g.count++;
    if (!g.example && r.text) g.example = r.text;
    groups.set(id, g);
  }
  return [...groups.entries()]
    .map(([id, g]) => ({ ...g, mapping: saved.get(id) || defaultMapping(g.event, g.text) }))
    .sort((a, b) => b.count - a.count);
}

function preview(csv) {
  let rows, skipped = 0;
  if (csv) ({ rows, skipped } = parseRows(csv));
  else rows = rawRows();
  const dates = rows.map((r) => r.date).sort();
  return { total: rows.length, skipped, from: dates[0] || null, to: dates.at(-1) || null, groups: describe(rows) };
}

function rebuild() {
  const map = new Map(savedMapping().map((m) => [m.event + '\u0000' + m.text, m]));
  const rows = rawRows().reverse(); // Datei ist neueste-zuerst -> chronologisch
  db.prepare("DELETE FROM entries WHERE source='import'").run();

  const tagId = new Map();
  const getTag = (name, emoji, sort) => {
    const key = name.toLowerCase();
    if (tagId.has(key)) return tagId.get(key);
    let t = db.prepare('SELECT id FROM tags WHERE lower(name)=?').get(key);
    if (!t) {
      const r = db.prepare('INSERT INTO tags(name,emoji,sort) VALUES(?,?,?)').run(name, emoji, sort);
      t = { id: Number(r.lastInsertRowid) };
    }
    tagId.set(key, t.id);
    return t.id;
  };

  const byDate = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    const m = map.get(k.event + '\u0000' + k.text) || defaultMapping(k.event, k.text);
    if (m.action === 'ignore') continue;
    const d = byDate.get(r.date) || { tags: new Set(), notes: [] };
    if (m.action === 'tag' && m.tag_name) d.tags.add(getTag(m.tag_name, m.tag_emoji, m.sort ?? 100));
    else if (m.action === 'note' && r.text.trim()) d.notes.push(r.text.trim());
    else continue;
    byDate.set(r.date, d);
  }
  const insE = db.prepare("INSERT INTO entries(date,note,source) VALUES(?,?,'import')");
  const insT = db.prepare('INSERT OR IGNORE INTO entry_tags(entry_id,tag_id) VALUES(?,?)');
  for (const [date, d] of [...byDate.entries()].sort()) {
    const r = insE.run(date, d.notes.join('\n'));
    for (const t of d.tags) insT.run(Number(r.lastInsertRowid), t);
  }
  return { entries: byDate.size, tags: tagId.size };
}

function apply({ csv, mapping }) {
  return tx(() => {
    if (csv) {
      const { rows } = parseRows(csv);
      if (!rows.length) throw new Error('Keine gültigen Zeilen in der Datei gefunden');
      db.prepare('DELETE FROM import_raw').run();
      const ins = db.prepare('INSERT INTO import_raw(date,event,text) VALUES(?,?,?)');
      for (const r of rows) ins.run(r.date, r.event, r.text);
    } else if (!rawRows().length) {
      throw new Error('Keine importierten Rohdaten vorhanden');
    }
    db.prepare('DELETE FROM import_mapping').run();
    const insM = db.prepare('INSERT OR REPLACE INTO import_mapping(event,text,action,tag_name,tag_emoji,sort) VALUES(?,?,?,?,?,?)');
    for (const m of mapping || []) {
      if (!['tag', 'note', 'ignore'].includes(m.action)) throw new Error('Ungültige Aktion');
      insM.run(String(m.event ?? ''), String(m.text ?? ''), m.action,
        String(m.tag_name || '').slice(0, 60), String(m.tag_emoji || '').slice(0, 16),
        Number.isFinite(+m.sort) ? +m.sort : 100);
    }
    return rebuild();
  });
}

module.exports = { preview, apply, toISO };
