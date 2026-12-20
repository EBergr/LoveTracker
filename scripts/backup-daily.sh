#!/usr/bin/env bash
# Tägliches Backup: LoveTracker → lokales GPG-Archiv (7 Rotation) → Cloudflare R2
# Nur bei inhaltlicher Änderung (ohne Sessions). Keine Mail: die App hat kein SMTP.
#
# Manuell (auch ohne Änderung):  ./scripts/backup-daily.sh --force
# Diagnose (kein Backup):        ./scripts/backup-daily.sh --diagnose
# Ohne R2, nur lokal:            BACKUP_SKIP_R2=1 ./scripts/backup-daily.sh --force
# Cron-Beispiel: 30 3 * * * /opt/lovetracker/scripts/backup-daily.sh >> /opt/lovetracker/backups/backup-cron.log 2>&1

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

CONF="${ROOT}/backup.conf"
BACKUP_DIR="${BACKUP_DIR:-${ROOT}/backups}"
STATE_FILE="${BACKUP_DIR}/.backup-state"
LOCK_FILE="${BACKUP_DIR}/.backup.lock"
LOG_FILE="${BACKUP_DIR}/backup.log"
TMP_DIR=""

FORCE=0
DIAGNOSE=0
case "${1:-}" in
  --force) FORCE=1 ;;
  --diagnose) DIAGNOSE=1 ;;
  "") ;;
  *)
    echo "Usage: $0 [--force|--diagnose]" >&2
    exit 2
    ;;
esac

RCLONE_REMOTE="r2-lovetracker"
RCLONE_PATH="lovetracker-backups"
LOCAL_RETENTION=7
GPG_PASSPHRASE_FILE="${BACKUP_DIR}/.gpg-passphrase"
BACKUP_PREFIX="lovetracker"
DATA_DIR="${DATA_DIR:-${ROOT}/data}"
BACKUP_SKIP_R2="${BACKUP_SKIP_R2:-0}"

cleanup() {
  if [[ -n "${TMP_DIR}" && -d "${TMP_DIR}" ]]; then
    rm -rf "$TMP_DIR"
  fi
  rm -f "$LOCK_FILE"
}
trap cleanup EXIT

log() {
  local line="[$(date '+%Y-%m-%d %H:%M:%S')] $*"
  echo "$line"
  mkdir -p "$BACKUP_DIR"
  echo "$line" >> "$LOG_FILE"
}

die() {
  log "FEHLER: $*"
  exit 1
}

load_conf() {
  if [[ -f "$CONF" ]]; then
    # shellcheck disable=SC1090
    source "$CONF"
  else
    log "Hinweis: backup.conf fehlt — Standardwerte"
  fi
  BACKUP_DIR="${BACKUP_DIR:-${ROOT}/backups}"
  STATE_FILE="${BACKUP_DIR}/.backup-state"
  LOCK_FILE="${BACKUP_DIR}/.backup.lock"
  LOG_FILE="${BACKUP_DIR}/backup.log"
  GPG_PASSPHRASE_FILE="${GPG_PASSPHRASE_FILE:-${BACKUP_DIR}/.gpg-passphrase}"
  DATA_DIR="${DATA_DIR:-${ROOT}/data}"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "Benötigtes Programm fehlt: $1"
}

acquire_lock() {
  mkdir -p "$BACKUP_DIR"
  if [[ -f "$LOCK_FILE" ]]; then
    local pid
    pid="$(cat "$LOCK_FILE" 2>/dev/null || true)"
    if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
      die "Backup läuft bereits (PID $pid)"
    fi
    rm -f "$LOCK_FILE"
  fi
  echo $$ > "$LOCK_FILE"
}

hash_stdin() {
  (sha256sum 2>/dev/null || shasum -a 256) | awk '{print $1}'
}

db_file() {
  echo "${DATA_DIR}/ourlog.db"
}

compute_fingerprint() {
  local db
  db="$(db_file)"
  if [[ ! -f "$db" ]]; then
    echo "missing"
    return 0
  fi
  {
    local tbl
    while IFS= read -r tbl; do
      [[ -z "$tbl" ]] && continue
      printf 'TABLE:%s\n' "$tbl"
      sqlite3 -csv -header "$db" "SELECT * FROM \"${tbl}\" ORDER BY rowid;" 2>/dev/null || true
    done < <(sqlite3 "$db" "SELECT name FROM sqlite_master WHERE type='table' AND name != 'sessions' ORDER BY name;")
  } | hash_stdin
}

read_last_fingerprint() {
  if [[ -f "$STATE_FILE" ]]; then
    grep '^fingerprint=' "$STATE_FILE" 2>/dev/null | head -1 | cut -d= -f2- || true
  fi
}

write_state() {
  cat > "$STATE_FILE" <<EOF
fingerprint=${1}
last_success=$(date -Iseconds)
last_archive=${2}
EOF
}

rotate_local() {
  local keep="$1"
  mapfile -t archives < <(ls -1t "$BACKUP_DIR"/"${BACKUP_PREFIX}"_*.tar.gz.gpg 2>/dev/null || true)
  local count=${#archives[@]}
  if (( count <= keep )); then
    return 0
  fi
  local i
  for (( i=keep; i<count; i++ )); do
    log "Lösche altes lokales Backup: ${archives[$i]}"
    rm -f "${archives[$i]}"
  done
}

human_size() {
  local bytes="$1"
  if command -v numfmt >/dev/null 2>&1; then
    numfmt --to=iec-i --suffix=B "$bytes" 2>/dev/null || echo "${bytes} B"
  else
    echo "${bytes} B"
  fi
}

run_diagnose() {
  local current last db
  current="$(compute_fingerprint)"
  last="$(read_last_fingerprint)"
  db="$(db_file)"
  echo "=== Backup-Diagnose ==="
  echo "Zeit: $(date -Iseconds)"
  echo "Datenbank: $db"
  echo "State: $STATE_FILE"
  if [[ -f "$STATE_FILE" ]]; then cat "$STATE_FILE"; else echo "(noch kein erfolgreiches Backup)"; fi
  echo
  echo "Aktueller Fingerprint: $current"
  echo "Letzter Fingerprint:   ${last:-"(leer)"}"
  if [[ -z "$last" ]]; then
    echo "Vergleich: kein letzter Fingerprint → nächster Lauf würde BACKUP machen"
  elif [[ "$current" == "$last" ]]; then
    echo "Vergleich: GLEICH → nächster Lauf würde SKIPPEN"
  else
    echo "Vergleich: UNTERSCHIEDLICH → nächster Lauf würde BACKUP machen"
  fi
  echo
  echo "Hinweis: Login ändert nur sessions und löst kein Backup aus."
  if [[ -f "$db" ]]; then
    echo "--- Tabellen ---"
    local tbl rows
    while IFS= read -r tbl; do
      [[ -z "$tbl" || "$tbl" == "sessions" ]] && continue
      rows="$(sqlite3 "$db" "SELECT COUNT(*) FROM \"${tbl}\";" 2>/dev/null || echo '?')"
      echo "  ${tbl}: ${rows}"
    done < <(sqlite3 "$db" "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;")
  fi
}

load_conf

if [[ "$DIAGNOSE" -eq 1 ]]; then
  require_cmd sqlite3
  run_diagnose
  exit 0
fi

require_cmd sqlite3
require_cmd tar
require_cmd gpg
if [[ "$BACKUP_SKIP_R2" != "1" ]]; then
  require_cmd rclone
fi

acquire_lock

CURRENT_FP="$(compute_fingerprint)"
LAST_FP="$(read_last_fingerprint)"

if [[ "$FORCE" -eq 0 && -n "$LAST_FP" && "$CURRENT_FP" == "$LAST_FP" ]]; then
  log "SKIP — keine Änderung seit letztem erfolgreichen Backup"
  exit 0
fi

if [[ "$FORCE" -eq 1 ]]; then
  log "START — erzwungen (--force)"
else
  log "START — Änderung erkannt"
fi

[[ -f "$GPG_PASSPHRASE_FILE" ]] || die "GPG-Passphrase-Datei fehlt: $GPG_PASSPHRASE_FILE"
[[ -r "$GPG_PASSPHRASE_FILE" ]] || die "GPG-Passphrase-Datei nicht lesbar: $GPG_PASSPHRASE_FILE"
[[ -f "$(db_file)" ]] || die "Datenbank fehlt: $(db_file)"

TMP_DIR="$(mktemp -d "${BACKUP_DIR}/.staging.XXXXXX")"
STAMP="$(date +%Y%m%d_%H%M%S)"
STAGING="${TMP_DIR}/${BACKUP_PREFIX}_${STAMP}"
ARCHIVE_NAME="${BACKUP_PREFIX}_${STAMP}.tar.gz"
GPG_NAME="${ARCHIVE_NAME}.gpg"
PLAIN_ARCHIVE="${TMP_DIR}/${ARCHIVE_NAME}"
ENCRYPTED_ARCHIVE="${BACKUP_DIR}/${GPG_NAME}"

mkdir -p "$STAGING/data" "$STAGING/meta"
sqlite3 "$(db_file)" ".backup '${STAGING}/data/ourlog.db'"

cat > "$STAGING/meta/backup-info.txt" <<EOF
erstellt=$(date -Iseconds)
hostname=$(hostname)
fingerprint=${CURRENT_FP}
quelle=${ROOT}
app=${BACKUP_PREFIX}
EOF

tar -czf "$PLAIN_ARCHIVE" -C "$TMP_DIR" "${BACKUP_PREFIX}_${STAMP}"

gpg --batch --yes --pinentry-mode loopback \
  --passphrase-file "$GPG_PASSPHRASE_FILE" \
  --symmetric --cipher-algo AES256 \
  -o "$ENCRYPTED_ARCHIVE" "$PLAIN_ARCHIVE"

rm -f "$PLAIN_ARCHIVE"

ARCHIVE_BYTES="$(stat -c '%s' "$ENCRYPTED_ARCHIVE" 2>/dev/null || stat -f '%z' "$ENCRYPTED_ARCHIVE")"
log "Lokales Archiv: $GPG_NAME ($(human_size "$ARCHIVE_BYTES"))"

rotate_local "$LOCAL_RETENTION"

if [[ "$BACKUP_SKIP_R2" == "1" ]]; then
  log "R2-Upload übersprungen (BACKUP_SKIP_R2=1)"
else
  REMOTE="${RCLONE_REMOTE}:${RCLONE_PATH}/"
  log "Upload nach ${REMOTE}"
  if ! rclone copy "$ENCRYPTED_ARCHIVE" "$REMOTE" --s3-no-check-bucket 2>>"$LOG_FILE"; then
    die "rclone-Upload fehlgeschlagen (Remote: ${RCLONE_REMOTE}, Pfad: ${RCLONE_PATH})"
  fi
fi

write_state "$CURRENT_FP" "$GPG_NAME"
log "FERTIG — $GPG_NAME"
exit 0
