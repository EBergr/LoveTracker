# LoveTracker

Private, self-hosted log for two people, installable as a PWA. No external services and no `npm install`. Light and dark mode. The interface can switch between English and German.

LoveTracker is for adults. The screenshots below are real captures of the running app, filled with sample data. They are not anyone’s private log.

German documentation: [README.de.md](README.de.md).

## Screenshots

| Calendar | Year | List |
| --- | --- | --- |
| ![Calendar](docs/screenshots/02-calendar.png) | ![Year overview](docs/screenshots/03-year.png) | ![Entry list](docs/screenshots/04-list.png) |

| Entry | Stats | Year stats |
| --- | --- | --- |
| ![Edit entry](docs/screenshots/05-entry.png) | ![Stats overview](docs/screenshots/06-stats.png) | ![Year stats](docs/screenshots/07-stats-year.png) |

| Rules | Positions | Violations |
| --- | --- | --- |
| ![Rules](docs/screenshots/08-rules.png) | ![Positions](docs/screenshots/09-positions.png) | ![Violations](docs/screenshots/10-violations.png) |

| Sign in | Language |
| --- | --- |
| ![Sign in](docs/screenshots/01-login.png) | ![Language setting](docs/screenshots/11-settings.png) |

## What it does

- Calendar and a searchable list with tag filters
- **D/S**: rules, positions with images, and violations, each with a timestamp and revisions. Rules stay collapsed in the list until opened
- Trash for deleted calendar and D/S items. Only a **Dom** can restore or permanently delete
- Separate users, each with a password. Sign-in is by name. Roles: **Dom** and **Sub**
- Each calendar entry can record who came
- Stats for violations: count for the year, redeemed, and still open
- Per entry: rating (1–5), climax (came / played only), tags, and a note
- Stats overview, year view with previous-year comparison, and a comparison across all years
- Passkey sign-in (fingerprint, face, or device PIN) in addition to the password
- CSV import with an editable mapping (value → tag / note / ignore)
- CSV and JSON export
- Full backup: encrypted archive, restore from the app, optional daily upload to Cloudflare R2
- Data stays in a local SQLite file

## Requirements

Node.js **>= 22.13** (uses built-in `node:sqlite`, so there is nothing to install with npm). PM2 is optional.

On a server whose system Node is older, install Node 22 **alongside** it under `/opt/node22` (see [INSTALL.md](INSTALL.md)). Other apps can stay on Node 20.

## Install from Git

Step-by-step server install: **[INSTALL.md](INSTALL.md)**.  
Backup, R2, and moving servers: **[docs/BACKUP-R2.md](docs/BACKUP-R2.md)** and **[docs/SERVER-UMZUG.md](docs/SERVER-UMZUG.md)** (German).

Quick start on a machine that already has Node 22:

```bash
git clone https://github.com/EBergr/LoveTracker.git
cd LoveTracker
npm start
```

The app listens on port 3007. Open `http://localhost:3007`. On first launch, choose a name and password. That first account is Dom. Dom adds the second person under *More → Users*.

With PM2, after cloning to `/opt/lovetracker`:

```bash
git clone https://github.com/EBergr/LoveTracker.git /opt/lovetracker
cd /opt/lovetracker
pm2 start ecosystem.config.cjs   # port 3007, data in /opt/lovetracker/data
pm2 save
```

Update later:

```bash
cd /opt/lovetracker
git pull origin main
pm2 restart lovetracker
```

If the app was previously set up with one shared password, the next start shows *Claim account*: enter a name and the old password. That account becomes Dom, and existing passkeys stay attached to it.

**Dom** can delete. Deleted items stay in the trash until Dom restores them or permanently deletes them one by one. Dom opens the trash by pressing and holding the plus button. **Sub** can create and edit calendar entries, rules, positions, and violations, but cannot delete and cannot see the trash.

On a violation, a date under *Redeemed on* sets the status to redeemed. Redeemed also works without a date.

Language: use **DE / EN** on the sign-in screen, or *More → Language*. The choice stays on that device. If the browser language is not German, a new visit starts in English.

Environment variables (see `ecosystem.config.cjs`):

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3007` | Port |
| `HOST` | `0.0.0.0` | Bind address (`127.0.0.1` behind a proxy) |
| `DATA_DIR` | `./data` | SQLite database directory |
| `ORIGIN` | automatic | Public URL, e.g. `https://log.example.com` (for passkeys, if the proxy does not pass the host through) |
| `RP_ID` | hostname of `ORIGIN` | Passkey domain, usually unnecessary |

## HTTPS / PWA

Install-as-app and the service worker need **HTTPS**, except on `localhost`.
Put a reverse proxy or tunnel (Nginx, Caddy, Cloudflare Tunnel) in front of port 3007.
The server marks the cookie `Secure` when `X-Forwarded-Proto: https` arrives.

## Passkeys

Add one under *More → Passkeys* (HTTPS only, after signing in with the password). The sign-in screen then offers “Sign in with passkey”. The password remains as a fallback.
A passkey is bound to the domain. If the domain changes, set the passkey up again.
If the proxy does not pass `Host` / `X-Forwarded-Host` correctly, set `ORIGIN` in `ecosystem.config.cjs`.

## Import

*More → Import → Choose file.* The file is a CSV with `date,event,text` (date `DD.MM.YY`).
On first start the app creates default tags. If setup is done in English and no entries exist yet, place and mood tags are stored in English (Home, Travel, Hotel, Weekend, Spontaneous, Romantic, Adventurous). Default mapping for the pill-log format:

| Value in the file | Becomes |
| --- | --- |
| Event `Intim` | Tag Sex |
| Text `2\|🪢\|BDSM` and similar | Tag with emoji and name |
| Event `Eigene Notiz` | Note |
| anything else (e.g. `Vergessener Tag`) | ignored |

Raw rows stay in the database. Under *More → Import → Mapping* the mapping can be changed and applied again. Only imported entries are rebuilt. Manually created entries stay. Later edits to imported entries are lost when the mapping is applied again.

## Privacy

- Passwords are hashed with scrypt. Sessions last 30 days. Sign-in is rate-limited.
- The service worker caches only the app shell, never entries.
- `data/`, `*.csv`, and `myPillLog.txt` are gitignored. **Never commit real data.**
- Backup: *More → Backup* downloads an encrypted archive, or use `./backup.sh`. CSV and JSON exports are extracts and cannot be restored. R2 setup: [docs/BACKUP-R2.md](docs/BACKUP-R2.md).

## License

MIT
