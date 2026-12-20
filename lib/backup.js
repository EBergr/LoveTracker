'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { db } = require('./db');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(ROOT, 'backups');
const PREFIX = 'lovetracker';
const MAX_ARCHIVE = 80 * 1024 * 1024;

function passphrasePath() {
  return process.env.GPG_PASSPHRASE_FILE || path.join(BACKUP_DIR, '.gpg-passphrase');
}

function hasPassphraseFile() {
  try { return fs.statSync(passphrasePath()).isFile(); } catch { return false; }
}

function readPassphraseFile() {
  const file = passphrasePath();
  if (!hasPassphraseFile()) return '';
  return fs.readFileSync(file, 'utf8').replace(/\n$/, '');
}

function which(cmd) {
  const r = spawnSync('sh', ['-c', `command -v ${cmd}`], { encoding: 'utf8' });
  return r.status === 0;
}

function toolsReady() {
  return { gpg: which('gpg'), tar: which('tar') };
}

function stampNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.error) {
    const err = new Error(r.error.code === 'ENOENT' ? `${cmd} ist nicht installiert` : r.error.message);
    err.status = 500;
    throw err;
  }
  if (r.status !== 0) {
    const detail = (r.stderr || r.stdout || '').trim().split('\n').slice(-3).join(' ');
    const err = new Error(detail || `${cmd} fehlgeschlagen`);
    err.status = 400;
    throw err;
  }
  return r;
}

function writePassphraseTemp(dir, passphrase) {
  const file = path.join(dir, 'pass');
  fs.writeFileSync(file, passphrase, { mode: 0o600 });
  return file;
}

function resolvePassphrase(given) {
  const typed = typeof given === 'string' ? given : '';
  if (typed) {
    if (typed.length < 8) {
      const err = new Error('Backup-Passphrase: mindestens 8 Zeichen');
      err.status = 400;
      throw err;
    }
    return typed;
  }
  const stored = readPassphraseFile();
  if (!stored) {
    const err = new Error('Backup-Passphrase fehlt');
    err.status = 400;
    throw err;
  }
  return stored;
}

function snapshotDb(dest) {
  db.exec('PRAGMA wal_checkpoint(PASSIVE)');
  if (fs.existsSync(dest)) fs.unlinkSync(dest);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
}

function assertLoveTrackerDb(file) {
  const probe = new DatabaseSync(file, { readOnly: true });
  try {
    const integrity = probe.prepare('PRAGMA integrity_check').get();
    if (!integrity || Object.values(integrity)[0] !== 'ok') throw new Error('Datenbank ist beschädigt');
    const tables = new Set(probe.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const name of ['settings', 'entries', 'tags']) {
      if (!tables.has(name)) throw new Error('Datei ist kein LoveTracker-Backup');
    }
  } finally {
    probe.close();
  }
}

function findDb(extractDir) {
  const hits = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (name === 'ourlog.db') hits.push(full);
    }
  };
  walk(extractDir);
  if (hits.length !== 1) throw new Error('Backup enthält keine eindeutige ourlog.db');
  return hits[0];
}

function safeTarList(archive) {
  const listed = run('tar', ['-tzf', archive]).stdout.split('\n').filter(Boolean);
  for (const entry of listed) {
    const norm = entry.replace(/\\/g, '/');
    if (norm.startsWith('/') || norm.split('/').includes('..')) {
      throw new Error('Ungültiges Backup-Archiv');
    }
  }
}

function createEncryptedBackup(passphrase) {
  const tools = toolsReady();
  if (!tools.gpg || !tools.tar) {
    const err = new Error('Für Backups werden gpg und tar auf dem Server benötigt');
    err.status = 500;
    throw err;
  }
  const secret = resolvePassphrase(passphrase);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-bak-'));
  try {
    const stamp = stampNow();
    const folder = `${PREFIX}_${stamp}`;
    const staging = path.join(tmp, folder);
    fs.mkdirSync(path.join(staging, 'data'), { recursive: true });
    fs.mkdirSync(path.join(staging, 'meta'), { recursive: true });
    snapshotDb(path.join(staging, 'data', 'ourlog.db'));
    fs.writeFileSync(path.join(staging, 'meta', 'backup-info.txt'), [
      `erstellt=${new Date().toISOString()}`,
      `hostname=${os.hostname()}`,
      `quelle=${ROOT}`,
      'app=lovetracker',
      '',
    ].join('\n'));
    const plain = path.join(tmp, `${folder}.tar.gz`);
    const encrypted = path.join(tmp, `${folder}.tar.gz.gpg`);
    run('tar', ['-czf', plain, '-C', tmp, folder]);
    const passFile = writePassphraseTemp(tmp, secret);
    run('gpg', [
      '--batch', '--yes', '--pinentry-mode', 'loopback',
      '--passphrase-file', passFile,
      '--symmetric', '--cipher-algo', 'AES256',
      '-o', encrypted, plain,
    ]);
    const body = fs.readFileSync(encrypted);
    return { filename: `${folder}.tar.gz.gpg`, body };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function prepareRestore(archive, passphrase) {
  if (!Buffer.isBuffer(archive) || archive.length < 32) {
    const err = new Error('Backup-Datei fehlt oder ist zu klein');
    err.status = 400;
    throw err;
  }
  if (archive.length > MAX_ARCHIVE) {
    const err = new Error('Backup-Datei zu groß');
    err.status = 413;
    throw err;
  }
  const tools = toolsReady();
  if (!tools.gpg || !tools.tar) {
    const err = new Error('Für die Wiederherstellung werden gpg und tar auf dem Server benötigt');
    err.status = 500;
    throw err;
  }
  const secret = resolvePassphrase(passphrase);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-restore-'));
  try {
    const enc = path.join(tmp, 'upload.tar.gz.gpg');
    const plain = path.join(tmp, 'upload.tar.gz');
    const extract = path.join(tmp, 'extract');
    fs.writeFileSync(enc, archive);
    const passFile = writePassphraseTemp(tmp, secret);
    try {
      run('gpg', [
        '--batch', '--yes', '--pinentry-mode', 'loopback',
        '--passphrase-file', passFile,
        '-d', '-o', plain, enc,
      ]);
    } catch {
      const err = new Error('Backup konnte nicht entschlüsselt werden. Passphrase prüfen.');
      err.status = 400;
      throw err;
    }
    safeTarList(plain);
    fs.mkdirSync(extract);
    run('tar', ['-xzf', plain, '-C', extract]);
    const found = findDb(extract);
    assertLoveTrackerDb(found);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const pending = path.join(DATA_DIR, '.restore-ready.db');
    fs.copyFileSync(found, pending);
    fs.chmodSync(pending, 0o600);
    return { ok: true };
  } catch (e) {
    if (!e.status) e.status = 400;
    throw e;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function status() {
  const tools = toolsReady();
  return {
    passphraseConfigured: hasPassphraseFile(),
    gpg: tools.gpg,
    tar: tools.tar,
    maxBytes: MAX_ARCHIVE,
  };
}

module.exports = {
  DATA_DIR, BACKUP_DIR, MAX_ARCHIVE,
  hasPassphraseFile, createEncryptedBackup, prepareRestore, status,
};
