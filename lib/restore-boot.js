'use strict';
// Muss vor lib/db.js geladen werden: ein vorbereitetes Restore ersetzt die Datenbank,
// bevor der Server sie öffnet.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const pending = path.join(dir, '.restore-ready.db');
const live = path.join(dir, 'ourlog.db');

function rm(file) {
  try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
}

if (fs.existsSync(pending)) {
  fs.mkdirSync(dir, { recursive: true });
  const check = new DatabaseSync(pending, { readOnly: true });
  let ok = false;
  try {
    const row = check.prepare('PRAGMA integrity_check').get();
    ok = row && Object.values(row)[0] === 'ok';
  } finally {
    check.close();
  }
  if (!ok) {
    const failed = pending + '.failed';
    fs.renameSync(pending, failed);
    console.error('Restore abgebrochen: Integritätsprüfung fehlgeschlagen. Datei:', failed);
    process.exit(1);
  }

  if (fs.existsSync(live)) {
    fs.copyFileSync(live, live + '.pre-restore');
    if (fs.existsSync(live + '-wal')) fs.copyFileSync(live + '-wal', live + '.pre-restore-wal');
  }
  rm(live + '-wal');
  rm(live + '-shm');
  fs.renameSync(pending, live);

  const db = new DatabaseSync(live);
  try {
    db.exec('DELETE FROM sessions');
  } catch {
    // Frische oder sehr alte Datenbank ohne sessions-Tabelle: Login legt sie beim Start an.
  } finally {
    db.close();
  }
  console.log('Backup eingespielt:', live);
}
