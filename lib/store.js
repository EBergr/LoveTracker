'use strict';
const { db, tx } = require('./db');

const now = () => new Date().toISOString();
const userName = (id) => (id == null ? null : db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || null);

function revisionCount(entity, id) {
  return db.prepare('SELECT COUNT(*) AS n FROM revisions WHERE entity=? AND entity_id=?').get(entity, id).n;
}

function addRevision(entity, id, userId, snapshot) {
  db.prepare('INSERT INTO revisions(entity,entity_id,snapshot,changed_at,changed_by) VALUES(?,?,?,?,?)')
    .run(entity, id, JSON.stringify(snapshot), now(), userId);
}

function revisionsOf(entity, id) {
  return db.prepare('SELECT id, snapshot, changed_at, changed_by FROM revisions WHERE entity=? AND entity_id=? ORDER BY id DESC')
    .all(entity, id)
    .map((r) => ({
      id: r.id,
      changed_at: r.changed_at,
      changed_by: userName(r.changed_by),
      snapshot: JSON.parse(r.snapshot),
    }));
}

function stamp(row) {
  return {
    ...row,
    created_by_name: userName(row.created_by),
    updated_by_name: userName(row.updated_by),
    deleted_by_name: userName(row.deleted_by),
    revisions: revisionCount(row._entity, row.id),
  };
}

function imagesOf(positionId, includeDeleted = false) {
  const sql = includeDeleted
    ? 'SELECT id, mime, sort, created_at, deleted_at FROM position_images WHERE position_id=? ORDER BY sort, id'
    : 'SELECT id, mime, sort, created_at FROM position_images WHERE position_id=? AND deleted_at IS NULL ORDER BY sort, id';
  return db.prepare(sql).all(positionId);
}

function ruleSnap(row) {
  return { title: row.title, body: row.body };
}
function positionSnap(row) {
  return { title: row.title, body: row.body, images: imagesOf(row.id).map((i) => i.id) };
}
function violationSnap(row) {
  return {
    date: row.date, reason: row.reason, punishment: row.punishment,
    status: row.status, redeemed_on: row.redeemed_on,
  };
}
function entrySnap(row) {
  const tags = db.prepare('SELECT tag_id FROM entry_tags WHERE entry_id=?').all(row.id).map((t) => t.tag_id);
  const came = db.prepare('SELECT user_id FROM entry_climaxes WHERE entry_id=?').all(row.id).map((t) => t.user_id);
  return { date: row.date, note: row.note, rating: row.rating, climax: row.climax, tags, came };
}

function listRules() {
  return db.prepare('SELECT * FROM rules WHERE deleted_at IS NULL ORDER BY id').all()
    .map((r) => stamp({ ...r, _entity: 'rule' }));
}
function listPositions() {
  return db.prepare('SELECT * FROM positions WHERE deleted_at IS NULL ORDER BY id').all().map((r) => {
    const images = imagesOf(r.id);
    return stamp({ ...r, _entity: 'position', images, image_count: images.length });
  });
}
function listViolations() {
  return db.prepare('SELECT * FROM violations WHERE deleted_at IS NULL ORDER BY date DESC, id DESC').all()
    .map((r) => stamp({ ...r, _entity: 'violation' }));
}

function saveRule(id, data, userId) {
  return tx(() => {
    const t = now();
    if (id == null) {
      id = Number(db.prepare('INSERT INTO rules(title,body,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?)')
        .run(data.title, data.body, t, userId, t, userId).lastInsertRowid);
    } else {
      const cur = db.prepare('SELECT * FROM rules WHERE id=? AND deleted_at IS NULL').get(id);
      if (!cur) return null;
      addRevision('rule', id, userId, ruleSnap(cur));
      db.prepare('UPDATE rules SET title=?, body=?, updated_at=?, updated_by=? WHERE id=?')
        .run(data.title, data.body, t, userId, id);
    }
    return { id };
  });
}

function savePosition(id, data, userId) {
  return tx(() => {
    const t = now();
    if (id == null) {
      id = Number(db.prepare('INSERT INTO positions(title,body,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,?)')
        .run(data.title, data.body, t, userId, t, userId).lastInsertRowid);
    } else {
      const cur = db.prepare('SELECT * FROM positions WHERE id=? AND deleted_at IS NULL').get(id);
      if (!cur) return null;
      addRevision('position', id, userId, positionSnap(cur));
      db.prepare('UPDATE positions SET title=?, body=?, updated_at=?, updated_by=? WHERE id=?')
        .run(data.title, data.body, t, userId, id);
    }
    return { id };
  });
}

function addImage(positionId, mime, buf, userId) {
  return tx(() => {
    const pos = db.prepare('SELECT * FROM positions WHERE id=? AND deleted_at IS NULL').get(positionId);
    if (!pos) return null;
    addRevision('position', positionId, userId, positionSnap(pos));
    const sort = (db.prepare('SELECT COALESCE(MAX(sort),0) AS s FROM position_images WHERE position_id=?').get(positionId).s || 0) + 1;
    const id = Number(db.prepare('INSERT INTO position_images(position_id,mime,data,sort,created_at) VALUES(?,?,?,?,?)')
      .run(positionId, mime, buf, sort, now()).lastInsertRowid);
    const t = now();
    db.prepare('UPDATE positions SET updated_at=?, updated_by=? WHERE id=?').run(t, userId, positionId);
    return { id };
  });
}

function removeImage(imageId, userId) {
  return tx(() => {
    const img = db.prepare('SELECT * FROM position_images WHERE id=? AND deleted_at IS NULL').get(imageId);
    if (!img) return null;
    const pos = db.prepare('SELECT * FROM positions WHERE id=? AND deleted_at IS NULL').get(img.position_id);
    if (!pos) return null;
    addRevision('position', pos.id, userId, positionSnap(pos));
    db.prepare('UPDATE position_images SET deleted_at=? WHERE id=?').run(now(), imageId);
    db.prepare('UPDATE positions SET updated_at=?, updated_by=? WHERE id=?').run(now(), userId, pos.id);
    return { ok: true };
  });
}

function saveViolation(id, data, userId) {
  return tx(() => {
    const t = now();
    if (id == null) {
      id = Number(db.prepare(`INSERT INTO violations(date,reason,punishment,status,redeemed_on,created_at,created_by,updated_at,updated_by)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(data.date, data.reason, data.punishment, data.status, data.redeemed_on, t, userId, t, userId).lastInsertRowid);
    } else {
      const cur = db.prepare('SELECT * FROM violations WHERE id=? AND deleted_at IS NULL').get(id);
      if (!cur) return null;
      addRevision('violation', id, userId, violationSnap(cur));
      db.prepare('UPDATE violations SET date=?, reason=?, punishment=?, status=?, redeemed_on=?, updated_at=?, updated_by=? WHERE id=?')
        .run(data.date, data.reason, data.punishment, data.status, data.redeemed_on, t, userId, id);
    }
    return { id };
  });
}

function softDelete(entity, id, userId) {
  const table = { rule: 'rules', position: 'positions', violation: 'violations', entry: 'entries' }[entity];
  if (!table) return false;
  const row = db.prepare(`SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL`).get(id);
  if (!row) return false;
  if (entity === 'entry') addRevision('entry', id, userId, entrySnap(row));
  db.prepare(`UPDATE ${table} SET deleted_at=?, deleted_by=? WHERE id=?`).run(now(), userId, id);
  return true;
}

function trashList() {
  const pack = (entity, rows, label) => rows.map((r) => ({
    entity, id: r.id, label: label(r), deleted_at: r.deleted_at, deleted_by: userName(r.deleted_by),
    extra: entity === 'position' ? `${imagesOf(r.id).length} Bilder` : '',
  }));
  return [
    ...pack('entry', db.prepare('SELECT * FROM entries WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all(), (r) => `Kalender · ${r.date}`),
    ...pack('rule', db.prepare('SELECT * FROM rules WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all(), (r) => `Regel · ${r.title}`),
    ...pack('position', db.prepare('SELECT * FROM positions WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all(), (r) => `Position · ${r.title}`),
    ...pack('violation', db.prepare('SELECT * FROM violations WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC').all(), (r) => `Verfehlung · ${r.date}`),
  ].sort((a, b) => String(b.deleted_at).localeCompare(String(a.deleted_at)));
}

function restore(entity, id) {
  const table = { rule: 'rules', position: 'positions', violation: 'violations', entry: 'entries' }[entity];
  if (!table) return false;
  const r = db.prepare(`UPDATE ${table} SET deleted_at=NULL, deleted_by=NULL WHERE id=? AND deleted_at IS NOT NULL`).run(id);
  return r.changes > 0;
}

function purge(entity, id) {
  return tx(() => {
    const table = { rule: 'rules', position: 'positions', violation: 'violations', entry: 'entries' }[entity];
    if (!table) return false;
    const row = db.prepare(`SELECT id FROM ${table} WHERE id=? AND deleted_at IS NOT NULL`).get(id);
    if (!row) return false;
    db.prepare('DELETE FROM revisions WHERE entity=? AND entity_id=?').run(entity, id);
    if (entity === 'position') db.prepare('DELETE FROM position_images WHERE position_id=?').run(id);
    if (entity === 'entry') {
      db.prepare('DELETE FROM entry_tags WHERE entry_id=?').run(id);
      db.prepare('DELETE FROM entry_climaxes WHERE entry_id=?').run(id);
    }
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    return true;
  });
}

function imageBlob(id) {
  return db.prepare('SELECT id, mime, data FROM position_images WHERE id=?').get(id);
}

function dsExport() {
  const images = db.prepare('SELECT id, position_id, mime, sort, created_at, deleted_at, data FROM position_images').all()
    .map((i) => ({ ...i, data: Buffer.from(i.data).toString('base64') }));
  return {
    rules: db.prepare('SELECT * FROM rules').all(),
    positions: db.prepare('SELECT * FROM positions').all(),
    images,
    violations: db.prepare('SELECT * FROM violations').all(),
    revisions: db.prepare('SELECT * FROM revisions').all(),
  };
}

module.exports = {
  listRules, listPositions, listViolations, saveRule, savePosition, saveViolation,
  addImage, removeImage, softDelete, trashList, restore, purge, revisionsOf, imageBlob,
  entrySnap, addRevision, dsExport, imagesOf,
};
