# LoveTracker installieren (`/opt/lovetracker`)

Private PWA auf dem eigenen Server. Node ≥ 22.13, keine `npm install`-Abhängigkeiten, Prozessverwaltung mit PM2, Daten nur lokal in SQLite.

## Voraussetzungen

- Linux-Server mit Shell-Zugang (root oder sudo)
- LoveTracker braucht Node **≥ 22.13** (`node:sqlite`)
- Das **System-Node** anderer Apps kann bei 18/20 bleiben – Node 22 wird **parallel** unter `/opt/node22` installiert
- Optional: PM2, Reverse-Proxy mit HTTPS (Nginx/Caddy) für PWA und Passkeys

## 1. Node 22 parallel installieren (System-Node unberührt)

Nicht `apt install nodejs` / Nodesource für das ganze System nutzen, wenn andere Apps Node 20 brauchen.

```bash
# Architektur prüfen (meist x64)
uname -m

# Node 22 LTS als eigenes Verzeichnis (Beispiel 22.14.0 – bei Bedarf neuere 22.x nehmen)
NODE_VER=22.14.0
cd /tmp
curl -fsSLO "https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-linux-x64.tar.xz"
sudo mkdir -p /opt/node22
sudo tar -xJf "node-v${NODE_VER}-linux-x64.tar.xz" -C /opt/node22 --strip-components=1

# prüfen – System-node bleibt wie bisher
/opt/node22/bin/node -v    # z. B. v22.14.0
node -v                    # z. B. v20.x (unverändert)
```

Auf ARM (`aarch64`):

```bash
curl -fsSLO "https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-linux-arm64.tar.xz"
sudo tar -xJf "node-v${NODE_VER}-linux-arm64.tar.xz" -C /opt/node22 --strip-components=1
```

`ecosystem.config.cjs` nutzt standardmäßig den Interpreter `/opt/node22/bin/node`.

## 2. App nach `/opt/lovetracker` legen

```bash
sudo mkdir -p /opt/lovetracker
sudo chown "$USER":"$USER" /opt/lovetracker

# Variante A: aus diesem Repo
git clone https://github.com/EBergr/LoveTracker.git /opt/lovetracker
cd /opt/lovetracker

# Variante B: Dateien per scp/rsync hochladen, dann:
# cd /opt/lovetracker
```

Es braucht **kein** `npm install`. Kurztest mit dem parallelen Node:

```bash
cd /opt/lovetracker
/opt/node22/bin/node --disable-warning=ExperimentalWarning server.js
# sollte "LoveTracker läuft auf …" zeigen → Ctrl+C
```

Nicht `npm start` mit System-Node 20 aufrufen – das scheitert an `node:sqlite`.

## 3. Datenverzeichnis

Standard ist `./data` relativ zum Projekt (`DATA_DIR`). Für die Produktion fest setzen:

```bash
sudo mkdir -p /opt/lovetracker/data
sudo chown "$USER":"$USER" /opt/lovetracker/data
```

In `ecosystem.config.cjs` eintragen:

```js
env: {
  PORT: 3007,
  HOST: '127.0.0.1',          // hinter Proxy nur lokal binden
  DATA_DIR: '/opt/lovetracker/data',
  // ORIGIN: 'https://log.example.com',  // falls Proxy Host nicht korrekt durchreicht (Passkeys)
}
```

`data/`, `*.db` und CSV-Dateien stehen in `.gitignore` – **nie** ins Repo committen.

## 4. Mit PM2 starten

PM2 darf mit dem vorhandenen System-Node (20) installiert sein. LoveTracker startet trotzdem mit `/opt/node22/bin/node`.

```bash
# PM2 einmalig, falls noch nicht da (mit System-npm ok)
npm install -g pm2

cd /opt/lovetracker
pm2 delete lovetracker 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup                # angezeigte Zeile ausführen, damit Autostart nach Reboot greift
pm2 status
pm2 show lovetracker | grep -E 'interpreter|exec cwd|status'
```

App lauscht dann auf Port **3007**. Unter `interpreter` sollte `/opt/node22/bin/node` stehen.

Nützliche Befehle:

```bash
pm2 logs lovetracker
pm2 restart lovetracker
pm2 stop lovetracker
```

## 5. HTTPS-Proxy (empfohlen)

PWA-Installation und Passkeys brauchen HTTPS (außer `localhost`). Beispiel Nginx:

```nginx
server {
  listen 443 ssl http2;
  server_name log.example.com;

  # ssl_certificate …;
  # ssl_certificate_key …;

  location / {
    proxy_pass http://127.0.0.1:3007;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```

Danach:

1. `https://log.example.com` öffnen  
2. Beim ersten Aufruf **Passwort festlegen** (min. 8 Zeichen)  
3. Optional unter **Mehr → Passkeys** einen Passkey anlegen  

Wenn Passkeys scheitern, `ORIGIN` in `ecosystem.config.cjs` auf die öffentliche URL setzen und `pm2 restart lovetracker`.

## 6. CSV-Import (Pill-Log o. ä.)

Daten werden **nicht** mitgeliefert. Import erst nach Login:

1. **Mehr → Import → Datei wählen**
2. CSV mit Spalten `date,event,text` (Datum `TT.MM.JJ` oder `TT.MM.JJJJ`)
3. Zuordnung prüfen (Tag / Notiz / ignorieren), dann **Importieren**

Typische Standardzuordnung:

| Wert | wird zu |
|------|---------|
| Event `Intim` | Tag Sex |
| Text `2\|🪢\|BDSM` | Tag mit Emoji + Name |
| Event `Eigene Notiz` | Notiz |
| z. B. `Vergessener Tag` | ignorieren |

Rohdaten bleiben in der DB; unter **Zuordnung** jederzeit neu anwenden. Manuell angelegte Einträge bleiben unberührt.

## 7. Backup

Vollständige Anleitung: [docs/BACKUP-R2.md](docs/BACKUP-R2.md). Umzug auf einen neuen Server: [docs/SERVER-UMZUG.md](docs/SERVER-UMZUG.md).

Kurz auf dem Server:

```bash
sudo apt install -y sqlite3 gnupg tar
cd /opt/lovetracker
cp backup.conf.example backup.conf && chmod 600 backup.conf
mkdir -p backups
openssl rand -base64 32 > backups/.gpg-passphrase && chmod 600 backups/.gpg-passphrase
chmod +x backup.sh scripts/backup-daily.sh scripts/backup-restore.sh
./backup.sh
```

In der App kann ein Dom unter **Mehr → Backup** dasselbe Archiv laden und später wieder einspielen. CSV und JSON unter Export sind keine vollständigen Backups.

Wiederherstellen aus R2:

```bash
./scripts/backup-restore.sh --from-r2 lovetracker_YYYYMMDD_HHMMSS.tar.gz.gpg
```

## 8. Update der App

```bash
cd /opt/lovetracker
git checkout main
git pull origin main
pm2 restart lovetracker
```

`DATA_DIR` bleibt unverändert – bestehende Einträge bleiben erhalten. Danach die App neu laden, damit nicht noch die vorherige Oberfläche aus dem Cache erscheint.

War bisher nur ein gemeinsames Passwort gesetzt, erscheint **Konto übernehmen**. Dort das bisherige Passwort verwenden und einen Namen wählen. Dieses Konto wird Dom.

## Kurz-Checkliste

- [ ] Node 22 unter `/opt/node22` (`/opt/node22/bin/node -v` ≥ 22.13)  
- [ ] System-`node -v` unverändert (andere Apps)  
- [ ] Dateien unter `/opt/lovetracker`  
- [ ] `DATA_DIR=/opt/lovetracker/data`  
- [ ] PM2 zeigt Interpreter `/opt/node22/bin/node`  
- [ ] HTTPS-Proxy auf Port 3007  
- [ ] Erstes Dom-Konto angelegt, optional Passkey  
- [ ] CSV importiert (falls vorhanden)  
- [ ] Backup-Pfad notiert  
- [ ] GPG-Passphrase im Passwort-Manager  
- [ ] R2-Bucket und Cron, falls Offsite-Backup gewünscht  
