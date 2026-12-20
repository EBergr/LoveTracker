#!/usr/bin/env bash
# Wiederherstellung aus lokalem oder R2-Backup (verschlüsseltes .tar.gz.gpg)
#
#   ./scripts/backup-restore.sh
#   ./scripts/backup-restore.sh backups/lovetracker_....tar.gz.gpg
#   ./scripts/backup-restore.sh --from-r2 lovetracker_....tar.gz.gpg
#   ./scripts/backup-restore.sh --yes backups/lovetracker_....tar.gz.gpg
#
# Stoppt PM2, ersetzt data/ourlog.db, startet PM2 wieder.
# Eine zuvor vorhandene Datenbank bleibt als ourlog.db.pre-restore liegen.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

CONF="${ROOT}/backup.conf"
BACKUP_DIR="${BACKUP_DIR:-${ROOT}/backups}"
GPG_PASSPHRASE_FILE="${BACKUP_DIR}/.gpg-passphrase"
RCLONE_REMOTE="r2-lovetracker"
RCLONE_PATH="lovetracker-backups"
BACKUP_PREFIX="lovetracker"
PM2_APP_NAME="lovetracker"
DATA_DIR="${DATA_DIR:-${ROOT}/data}"
FROM_R2=0
ASSUME_YES=0
ARCHIVE_ARG=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-r2) FROM_R2=1; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    --) shift; break ;;
    -*)
      echo "Unbekannte Option: $1" >&2
      exit 2
      ;;
    *)
      ARCHIVE_ARG="$1"
      shift
      ;;
  esac
done

if [[ -f "$CONF" ]]; then
  # shellcheck disable=SC1090
  source "$CONF"
fi

[[ -f "$GPG_PASSPHRASE_FILE" ]] || { echo "GPG-Passphrase-Datei fehlt: $GPG_PASSPHRASE_FILE"; exit 1; }
command -v gpg >/dev/null || { echo "gpg fehlt"; exit 1; }
command -v tar >/dev/null || { echo "tar fehlt"; exit 1; }
command -v sqlite3 >/dev/null || { echo "sqlite3 fehlt"; exit 1; }

mkdir -p "$BACKUP_DIR" "$DATA_DIR"
TMP="$(mktemp -d "${BACKUP_DIR}/.restore.XXXXXX")"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

resolve_archive() {
  if [[ -n "$ARCHIVE_ARG" ]]; then
    if [[ -f "$ARCHIVE_ARG" ]]; then
      echo "$ARCHIVE_ARG"
      return
    fi
    if [[ -f "${BACKUP_DIR}/${ARCHIVE_ARG}" ]]; then
      echo "${BACKUP_DIR}/${ARCHIVE_ARG}"
      return
    fi
    if [[ "$FROM_R2" -eq 1 ]]; then
      command -v rclone >/dev/null || { echo "rclone fehlt"; exit 1; }
      rclone copy "${RCLONE_REMOTE}:${RCLONE_PATH}/${ARCHIVE_ARG}" "$TMP/" --s3-no-check-bucket
      echo "${TMP}/${ARCHIVE_ARG}"
      return
    fi
    echo "Backup nicht gefunden: $ARCHIVE_ARG" >&2
    exit 1
  fi
  local latest
  latest="$(ls -1t "$BACKUP_DIR"/"${BACKUP_PREFIX}"_*.tar.gz.gpg 2>/dev/null | head -1 || true)"
  [[ -n "$latest" ]] || { echo "Kein Backup gefunden unter $BACKUP_DIR"; exit 1; }
  echo "$latest"
}

ARCHIVE="$(resolve_archive)"
echo "Wiederherstellung aus: $ARCHIVE"
echo "WARNUNG: Überschreibt ${DATA_DIR}/ourlog.db"
if [[ "$ASSUME_YES" -ne 1 ]]; then
  read -r -p "Fortfahren? (ja/nein): " confirm
  [[ "$confirm" == "ja" ]] || { echo "Abgebrochen."; exit 0; }
fi

PLAIN="${TMP}/restore.tar.gz"
gpg --batch --yes --pinentry-mode loopback \
  --passphrase-file "$GPG_PASSPHRASE_FILE" \
  -d -o "$PLAIN" "$ARCHIVE"

if tar -tzf "$PLAIN" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
  echo "Ungültiges Backup-Archiv"
  exit 1
fi

EXTRACT="${TMP}/extract"
mkdir -p "$EXTRACT"
tar -xzf "$PLAIN" -C "$EXTRACT"

DB_SRC="$(find "$EXTRACT" -type f -name ourlog.db | head -1 || true)"
[[ -n "$DB_SRC" ]] || { echo "Backup enthält keine ourlog.db"; exit 1; }

INTEGRITY="$(sqlite3 "$DB_SRC" 'PRAGMA integrity_check;')"
[[ "$INTEGRITY" == "ok" ]] || { echo "Datenbank im Backup ist beschädigt"; exit 1; }
sqlite3 "$DB_SRC" "SELECT 1 FROM entries LIMIT 1;" >/dev/null

RESTART_PM2=0
if command -v pm2 >/dev/null 2>&1 && pm2 describe "$PM2_APP_NAME" >/dev/null 2>&1; then
  echo "Stoppe $PM2_APP_NAME (pm2)..."
  pm2 stop "$PM2_APP_NAME"
  RESTART_PM2=1
fi

if [[ -f "${DATA_DIR}/ourlog.db" ]]; then
  cp -a "${DATA_DIR}/ourlog.db" "${DATA_DIR}/ourlog.db.pre-restore"
  echo "Bisherige Datenbank gesichert: ${DATA_DIR}/ourlog.db.pre-restore"
fi
rm -f "${DATA_DIR}/ourlog.db" "${DATA_DIR}/ourlog.db-wal" "${DATA_DIR}/ourlog.db-shm" "${DATA_DIR}/.restore-ready.db"
cp "$DB_SRC" "${DATA_DIR}/ourlog.db"
chmod 600 "${DATA_DIR}/ourlog.db"
sqlite3 "${DATA_DIR}/ourlog.db" "DELETE FROM sessions;" 2>/dev/null || true
echo "ourlog.db wiederhergestellt"

if [[ "$RESTART_PM2" -eq 1 ]]; then
  pm2 start "$PM2_APP_NAME"
  echo "$PM2_APP_NAME neu gestartet"
else
  echo "App war nicht unter PM2 aktiv. LoveTracker jetzt starten."
fi

echo "Wiederherstellung abgeschlossen. Anmeldung mit den Konten aus dem Backup."
