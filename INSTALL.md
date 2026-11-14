# LoveTracker installieren (`/opt/lovetracker`)

Private PWA auf dem eigenen Server. Node ≥ 22.13, keine `npm install`-Abhängigkeiten, Prozessverwaltung mit PM2, Daten nur lokal in SQLite.

## Voraussetzungen

- Linux-Server mit Shell-Zugang (root oder sudo)
- Node.js **≥ 22.13** (`node -v`)
- Optional: PM2, Reverse-Proxy mit HTTPS (Nginx/Caddy) für PWA und Passkeys

## 1. Node prüfen / installieren

```bash
node -v   # muss >= 22.13 sein
```

Falls zu alt (Beispiel mit NodeSource / nvm weglassen und eure übliche Methode nutzen):

```bash
# Beispiel: Node 22 LTS über nodesource, oder:
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
```

## 2. App nach `/opt/lovetracker` legen

```bash
sudo mkdir -p /opt/lovetracker
sudo chown "$USER":"$USER" /opt/lovetracker

# Variante A: aus diesem Repo
git clone <dein-repo-url> /opt/lovetracker
cd /opt/lovetracker

# Variante B: Dateien per scp/rsync hochladen, dann:
# cd /opt/lovetracker
```

Es braucht **kein** `npm install`. Nur:

```bash
cd /opt/lovetracker
npm start   # Kurztest: sollte "LoveTracker läuft auf …" zeigen, dann Ctrl+C
```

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

```bash
sudo npm install -g pm2    # einmalig auf dem Server
cd /opt/lovetracker
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup                # angezeigte Zeile ausführen, damit Autostart nach Reboot greift
pm2 status
```

App lauscht dann auf Port **3007** (siehe `ecosystem.config.cjs`).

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

```bash
# SQLite-Datei sichern (App kurz stoppen oder bei WAL beide Dateien mitnehmen)
cp /opt/lovetracker/data/ourlog.db ~/backup/ourlog-$(date +%F).db
# optional:
cp /opt/lovetracker/data/ourlog.db-wal ~/backup/ 2>/dev/null || true
cp /opt/lovetracker/data/ourlog.db-shm ~/backup/ 2>/dev/null || true
```

Oder in der App: **Mehr → Export → JSON/CSV**.

## 8. Update der App

```bash
cd /opt/lovetracker
git pull          # oder neue Dateien rsyncen
pm2 restart lovetracker
```

`DATA_DIR` bleibt unverändert – bestehende Einträge bleiben erhalten.

## Kurz-Checkliste

- [ ] Node ≥ 22.13  
- [ ] Dateien unter `/opt/lovetracker`  
- [ ] `DATA_DIR=/opt/lovetracker/data`  
- [ ] `pm2 start ecosystem.config.cjs` + `pm2 save`  
- [ ] HTTPS-Proxy auf Port 3007  
- [ ] Passwort gesetzt, optional Passkey  
- [ ] CSV importiert (falls vorhanden)  
- [ ] Backup-Pfad notiert  
