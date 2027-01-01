# Install LoveTracker (`/opt/lovetracker`)

Private PWA on your own server. Node ≥ 22.13, no `npm install` dependencies, optional PM2, data only in local SQLite.

German version: [INSTALL.de.md](INSTALL.de.md).

## Requirements

- Linux server with shell access (root or sudo)
- LoveTracker needs Node **≥ 22.13** (`node:sqlite`)
- Other apps can keep system Node 18 or 20. Install Node 22 **alongside** it under `/opt/node22`
- Optional: PM2, and a reverse proxy with HTTPS (Nginx/Caddy) for the PWA and passkeys

## 1. Install Node 22 beside the system Node

Do not use `apt install nodejs` or NodeSource for the whole system if other apps need Node 20.

```bash
# Check architecture (usually x64)
uname -m

# Node 22 LTS in its own directory (example 22.14.0 — use a newer 22.x if you want)
NODE_VER=22.14.0
cd /tmp
curl -fsSLO "https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-linux-x64.tar.xz"
sudo mkdir -p /opt/node22
sudo tar -xJf "node-v${NODE_VER}-linux-x64.tar.xz" -C /opt/node22 --strip-components=1

# check — system node stays as it was
/opt/node22/bin/node -v    # e.g. v22.14.0
node -v                    # e.g. v20.x (unchanged)
```

On ARM (`aarch64`):

```bash
curl -fsSLO "https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-linux-arm64.tar.xz"
sudo tar -xJf "node-v${NODE_VER}-linux-arm64.tar.xz" -C /opt/node22 --strip-components=1
```

`ecosystem.config.cjs` uses `/opt/node22/bin/node` by default.

## 2. Clone the app to `/opt/lovetracker`

```bash
sudo mkdir -p /opt/lovetracker
sudo chown "$USER":"$USER" /opt/lovetracker

git clone https://github.com/EBergr/LoveTracker.git /opt/lovetracker
cd /opt/lovetracker
```

There is **no** `npm install`. Quick test with the side-by-side Node:

```bash
cd /opt/lovetracker
/opt/node22/bin/node --disable-warning=ExperimentalWarning server.js
# should print that LoveTracker is running → Ctrl+C
```

Do not run `npm start` with system Node 20. That fails on `node:sqlite`.

Local try-out, if Node 22 is already the `node` on your PATH:

```bash
git clone https://github.com/EBergr/LoveTracker.git
cd LoveTracker
npm start
```

Then open `http://localhost:3007`.

## 3. Data directory

The default is `./data` next to the project (`DATA_DIR`). For production, set it explicitly:

```bash
sudo mkdir -p /opt/lovetracker/data
sudo chown "$USER":"$USER" /opt/lovetracker/data
```

In `ecosystem.config.cjs`:

```js
env: {
  PORT: 3007,
  HOST: '127.0.0.1',          // bind locally behind a proxy
  DATA_DIR: '/opt/lovetracker/data',
  // ORIGIN: 'https://log.example.com',  // if the proxy does not pass Host correctly (passkeys)
}
```

`data/`, `*.db`, and CSV files are gitignored. **Never commit them.**

## 4. Start with PM2

PM2 may be installed with the existing system Node (20). LoveTracker still starts with `/opt/node22/bin/node`.

```bash
# once, if PM2 is not installed yet (system npm is fine)
npm install -g pm2

cd /opt/lovetracker
pm2 delete lovetracker 2>/dev/null || true
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup                # run the printed command so it starts after reboot
pm2 status
pm2 show lovetracker | grep -E 'interpreter|exec cwd|status'
```

The app then listens on port **3007**. `interpreter` should be `/opt/node22/bin/node`.

Useful commands:

```bash
pm2 logs lovetracker
pm2 restart lovetracker
pm2 stop lovetracker
```

## 5. HTTPS proxy (recommended)

PWA install and passkeys need HTTPS, except on `localhost`. Nginx example:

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

Then:

1. Open `https://log.example.com`
2. On first visit, choose a name and password (at least 8 characters). That account is Dom
3. Optionally add a passkey under **More → Passkeys**
4. Switch language with **DE / EN** on the sign-in screen or under **More → Language**

If passkeys fail, set `ORIGIN` in `ecosystem.config.cjs` to the public URL and run `pm2 restart lovetracker`.

## 6. CSV import

No data is shipped with the app. Import after sign-in:

1. **More → Import → Choose file**
2. CSV with columns `date,event,text` (date `DD.MM.YY` or `DD.MM.YYYY`)
3. Check the mapping (tag / note / ignore), then **Import**

Typical default mapping:

| Value | Becomes |
| --- | --- |
| Event `Intim` | Tag Sex |
| Text `2\|🪢\|BDSM` | Tag with emoji + name |
| Event `Eigene Notiz` | Note |
| e.g. `Vergessener Tag` | ignored |

Raw rows stay in the database. Under **Mapping** you can apply the mapping again later. Manually created entries stay untouched.

## 7. Backup

Full guide: [docs/BACKUP-R2.md](docs/BACKUP-R2.md). Moving to a new server: [docs/SERVER-UMZUG.md](docs/SERVER-UMZUG.md). Those two guides are in German.

Short version on the server:

```bash
sudo apt install -y sqlite3 gnupg tar
cd /opt/lovetracker
cp backup.conf.example backup.conf && chmod 600 backup.conf
mkdir -p backups
openssl rand -base64 32 > backups/.gpg-passphrase && chmod 600 backups/.gpg-passphrase
chmod +x backup.sh scripts/backup-daily.sh scripts/backup-restore.sh
./backup.sh
```

In the app, a Dom can download the same archive under **More → Backup** and restore it later. CSV and JSON exports are not full backups.

Restore from R2:

```bash
./scripts/backup-restore.sh --from-r2 lovetracker_YYYYMMDD_HHMMSS.tar.gz.gpg
```

## 8. Update the app

```bash
cd /opt/lovetracker
git checkout main
git pull origin main
pm2 restart lovetracker
```

`DATA_DIR` stays the same, so existing entries remain. Reload the app afterwards so the previous interface is not still served from cache.

If only a shared password was set before, **Claim account** appears. Use the old password and choose a name. That account becomes Dom.

## Checklist

- [ ] Node 22 under `/opt/node22` (`/opt/node22/bin/node -v` ≥ 22.13)
- [ ] System `node -v` unchanged (other apps)
- [ ] Files under `/opt/lovetracker`
- [ ] `DATA_DIR=/opt/lovetracker/data`
- [ ] PM2 shows interpreter `/opt/node22/bin/node`
- [ ] HTTPS proxy to port 3007
- [ ] First Dom account created, passkey optional
- [ ] CSV imported, if you have one
- [ ] Backup path noted
- [ ] GPG passphrase in a password manager
- [ ] R2 bucket and cron, if you want an offsite backup
