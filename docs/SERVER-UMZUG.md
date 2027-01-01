# LoveTracker auf einen neuen Server umziehen

Zwei Wege führen zum gleichen Ziel: die verschlüsselten R2-Backups oder ein Archiv, das zuvor in der Weboberfläche geladen wurde.

Vorher auf dem alten Server ein frisches Backup erzeugen und die GPG-Passphrase bereitlegen.

```bash
cd /opt/lovetracker
./backup.sh
```

Wenn R2 noch nicht eingerichtet ist, reicht für den Umzug auch **Mehr → Backup → Backup laden**. Die Datei und die Passphrase getrennt aufbewahren.

## 1. Neuen Server vorbereiten

Node 22 parallel installieren, System-Node anderer Apps unverändert lassen. Details: [INSTALL.md](../INSTALL.md).

```bash
# Beispiel x64, Version bei Bedarf anpassen
NODE_VER=22.14.0
cd /tmp
curl -fsSLO "https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-linux-x64.tar.xz"
sudo mkdir -p /opt/node22
sudo tar -xJf "node-v${NODE_VER}-linux-x64.tar.xz" -C /opt/node22 --strip-components=1
/opt/node22/bin/node -v

sudo apt install -y sqlite3 gnupg tar
curl https://rclone.org/install.sh | sudo bash
```

PM2 darf mit dem System-Node installiert sein.

## 2. App installieren

```bash
sudo mkdir -p /opt/lovetracker
sudo chown "$USER":"$USER" /opt/lovetracker
git clone https://github.com/EBergr/LoveTracker.git /opt/lovetracker
cd /opt/lovetracker
mkdir -p data backups
```

`ecosystem.config.cjs` prüfen: Interpreter `/opt/node22/bin/node`, `DATA_DIR=/opt/lovetracker/data`, hinter dem Proxy `HOST=127.0.0.1`. Wenn der Proxy den Host nicht durchreicht, `ORIGIN` auf die öffentliche URL setzen.

Noch **kein** Passwort in der Oberfläche festlegen, wenn gleich ein Backup eingespielt wird.

## 3. Backup einspielen

### Variante A — aus Cloudflare R2

rclone wie in [BACKUP-R2.md](./BACKUP-R2.md) einrichten. Die Passphrase vom alten Server nach `backups/.gpg-passphrase` schreiben.

```bash
cd /opt/lovetracker
cp backup.conf.example backup.conf
chmod 600 backup.conf
rclone ls r2-lovetracker:lovetracker-backups/
./scripts/backup-restore.sh --from-r2 lovetracker_YYYYMMDD_HHMMSS.tar.gz.gpg
pm2 start ecosystem.config.cjs
pm2 save
```

### Variante B — Archiv aus dem Web

Die heruntergeladene Datei auf den Server oder auf das Gerät legen, mit dem die Seite geöffnet wird.

1. App starten: `pm2 start ecosystem.config.cjs`
2. Seite öffnen. Es erscheint die Einrichtung, weil noch kein Nutzer existiert.
3. **Backup einspielen**, Datei wählen, Passphrase eingeben
4. Warten, bis die Seite wieder den Login zeigt
5. Mit dem bisherigen Namen und Passwort anmelden

Alternativ die Datei nach `/opt/lovetracker/backups/` kopieren und `./scripts/backup-restore.sh --yes backups/<datei>` ausführen. Dafür muss die Passphrase in `backups/.gpg-passphrase` liegen.

### Variante C — rohe Datenbank vom alten Server

Nur wenn die App gestoppt ist oder WAL-Dateien mitkopiert wurden:

```bash
pm2 stop lovetracker   # auf dem alten Server
scp alter-server:/opt/lovetracker/data/ourlog.db /opt/lovetracker/data/ourlog.db
```

Dieser Weg ist unverschlüsselt. Für den Umzug sind Variante A oder B vorzuziehen.

## 4. Prüfen

```bash
pm2 status
pm2 logs lovetracker --lines 30
curl -s http://127.0.0.1:3007/api/state
```

`setup` muss `true` sein. Im Browser anmelden, Kalender, D/S und ein Positionsbild prüfen.

HTTPS, Proxy oder Tunnel auf Port 3007 zeigen. Danach auf dem neuen Server Backup, Passphrase, rclone und Cron erneut einrichten, siehe [BACKUP-R2.md](./BACKUP-R2.md).

Alten Server erst abschalten, wenn Login und Stichproben stimmen.

## 5. Domain

Bleibt die Domain gleich, DNS oder Tunnel auf den neuen Server umstellen. Passkeys funktionieren weiter.

Ändert sich die Domain, mit Passwort anmelden und Passkeys neu einrichten. `ORIGIN` anpassen, falls nötig.
