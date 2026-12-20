# Backup — Cloudflare R2, Verschlüsselung und Wiederherstellung

LoveTracker speichert alle fachlichen Daten in **einer** SQLite-Datei: `data/ourlog.db`. Darin liegen Kalendereinträge, Tags, Nutzer, Passkeys, D/S-Inhalte, Positionsbilder, Papierkorb, Revisionen und die Importzuordnung.

Bisher gab es nur eine manuelle Kopie dieser Datei und den CSV/JSON-Export. Der Export ist **kein** vollständiges Backup: Er lässt sich nicht wieder einspielen und enthält weder Passwörter noch Passkeys. Positionsbilder stecken in der Datenbank, nicht als eigene Dateien.

Das neue Backup folgt dem gleichen Betriebsmodell wie Falldoku und BP-Tool:

- konsistente SQLite-Kopie, die App darf dabei laufen
- GPG-Archiv `lovetracker_YYYYMMDD_HHMMSS.tar.gz.gpg`
- lokal die letzten 7 Archive
- Upload nach Cloudflare R2
- täglicher Cron nur bei inhaltlicher Änderung
- Wiederherstellung per Skript oder in der Weboberfläche

Die App selbst hat kein SMTP. Backup-Läufe schreiben deshalb nur ins Log, sie verschicken keine Mail.

## Was heute gesichert werden kann

| Weg | Vollständig? | Wieder einspielbar? |
|-----|--------------|---------------------|
| `data/ourlog.db` kopieren (App stoppen oder WAL mitnehmen) | ja | ja, Datei zurücklegen |
| CSV / JSON unter Mehr → Export | nein | nein |
| `./backup.sh` bzw. Cron nach R2 | ja, verschlüsselt | ja |
| Mehr → Backup → Backup laden | ja, verschlüsselt | ja, Web oder Skript |

Ein vorhandenes Cloudflare-R2-Konto kann genutzt werden. LoveTracker braucht einen **eigenen Bucket**, zum Beispiel `lovetracker-backups` mit Jurisdiction EU. Die Buckets `falldoku-backups` und `bp-tool` bleiben den anderen Apps vorbehalten. Dieselbe Account-ID und bei Bedarf ein eigenes API-Token mit Zugriff nur auf den LoveTracker-Bucket reichen.

Ohne die GPG-Passphrase ist ein Archiv nicht lesbar. Die Passphrase gehört in den Passwort-Manager, nicht ins Repository.

## Dateien

| Datei | Zweck |
|-------|--------|
| `backup.sh` | Erzwingt ein Backup |
| `backup.conf.example` | Vorlage für `backup.conf` |
| `scripts/backup-daily.sh` | Cron-Lauf, `--force`, `--diagnose` |
| `scripts/backup-restore.sh` | Restore lokal oder aus R2 |
| `docs/BACKUP-R2.md` | diese Anleitung |
| `docs/SERVER-UMZUG.md` | Neuinstallation und Umzug |

Nur auf dem Server, nicht in Git:

| Pfad | Zweck |
|------|--------|
| `backup.conf` | lokale Einstellungen |
| `backups/.gpg-passphrase` | Passphrase |
| `backups/*.tar.gz.gpg` | lokale Archive |
| `backups/.backup-state` | Fingerprint des letzten Laufs |
| `backups/backup.log` | Protokoll |

## Einrichtung auf dem Server

```bash
sudo apt install -y sqlite3 gnupg tar
curl https://rclone.org/install.sh | sudo bash

cd /opt/lovetracker
cp backup.conf.example backup.conf
chmod 600 backup.conf
mkdir -p backups
openssl rand -base64 32 > backups/.gpg-passphrase
chmod 600 backups/.gpg-passphrase
chmod +x backup.sh scripts/backup-daily.sh scripts/backup-restore.sh
```

Beim **Umzug** die Passphrase vom alten Server eintragen, nicht neu erzeugen.

rclone-Remote, EU-Endpoint und `no_check_bucket = true` wie bei den anderen Apps:

```ini
[r2-lovetracker]
type = s3
provider = Cloudflare
access_key_id = <ACCESS_KEY>
secret_access_key = <SECRET_KEY>
endpoint = https://<ACCOUNT_ID>.eu.r2.cloudflarestorage.com
acl = private
no_check_bucket = true
```

Test und erstes Backup:

```bash
rclone ls r2-lovetracker:lovetracker-backups/
cd /opt/lovetracker
./scripts/backup-daily.sh --force
```

Im Bucket eine Lifecycle-Regel setzen: Objekte nach 90 Tagen löschen.

Cron, Serverzeit:

```cron
30 3 * * * /opt/lovetracker/scripts/backup-daily.sh >> /opt/lovetracker/backups/backup-cron.log 2>&1
```

03:30 liegt nach Falldoku (02:30) und BP-Tool (03:00).

Login ändert nur die Tabelle `sessions` und löst kein Backup aus. Neue Einträge, Nutzer, D/S-Daten, Bilder und Passwortänderungen lösen beim nächsten Cron ein Backup aus.

```bash
./scripts/backup-daily.sh --diagnose
tail -30 /opt/lovetracker/backups/backup.log
```

`BACKUP_SKIP_R2=1` schreibt nur das lokale Archiv. Für den Produktivbetrieb rclone und R2 verwenden.

## Wiederherstellung per Skript

```bash
cd /opt/lovetracker
rclone ls r2-lovetracker:lovetracker-backups/

# neuestes lokales Archiv
./scripts/backup-restore.sh

# bestimmtes lokales Archiv
./scripts/backup-restore.sh backups/lovetracker_20261220_033015.tar.gz.gpg

# aus R2
./scripts/backup-restore.sh --from-r2 lovetracker_20261220_033015.tar.gz.gpg
```

Das Skript fragt `ja`, stoppt PM2 falls aktiv, legt die bisherige Datenbank als `data/ourlog.db.pre-restore` ab, spielt `ourlog.db` ein, löscht alte Sitzungen und startet PM2 wieder. Danach gilt das Passwort aus dem Backup.

## Web: Backup laden und später einspielen

Ja. Ein Dom kann unter **Mehr → Backup** ein verschlüsseltes Archiv herunterladen.

- Ist `backups/.gpg-passphrase` auf dem Server vorhanden, kann das Passphrase-Feld leer bleiben.
- Sonst eine Passphrase mit mindestens 8 Zeichen eingeben und dieselbe Passphrase für das spätere Einspielen aufbewahren.

Auf einem neuen, noch leeren System erscheint auf dem Einrichtungsbildschirm **Backup einspielen**. Datei und Passphrase wählen. Der Server startet neu. Danach mit den Namen und Passwörtern aus dem Backup anmelden.

Ist die App schon eingerichtet, kann ein Dom dasselbe unter **Mehr → Backup → Backup einspielen** tun. Das ersetzt den aktuellen Datenbestand.

Sub-Konten sehen den Backup-Bereich nicht.

Voraussetzungen auf dem Server: `gpg` und `tar`. PM2 startet den Prozess nach dem Einspielen neu. Ohne PM2 beendet sich der Prozess; LoveTracker danach erneut starten.

Passkeys bleiben an die Domain gebunden. Bleibt die Domain gleich, funktionieren sie nach dem Restore weiter. Bei neuer Domain mit Passwort anmelden und Passkeys neu anlegen.

## Was im Archiv steckt

| Enthalten | Nicht enthalten |
|-----------|-----------------|
| `data/ourlog.db` | Programmcode, er kommt aus Git |
| Metadatei `meta/backup-info.txt` | `backup.conf`, Passphrase, rclone-Zugang |
| Nutzer, Passwort-Hashes, Passkeys | `ecosystem.config.cjs` |
| Kalender, D/S, Bilder, Papierkorb, Import | |

`ecosystem.config.cjs` auf dem neuen Server neu setzen: Port, `HOST`, `DATA_DIR`, bei Bedarf `ORIGIN`.
