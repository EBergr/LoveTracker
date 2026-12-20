#!/bin/bash
# Kurz-Aufruf: vollständiges Backup (erzwingt Lauf, auch ohne Änderung).
# Details: docs/BACKUP-R2.md
DIR="$(dirname "$0")"
exec "$DIR/scripts/backup-daily.sh" --force
