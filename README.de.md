# LoveTracker

Privates, selbst gehostetes Logbuch für zwei als PWA. Ein Passwort, ein Account, keine externen Abhängigkeiten. Hell- und Dunkelmodus. Oberfläche auf Deutsch oder Englisch.

English README: [README.md](README.md).

- Kalender, Liste mit Suche/Tag-Filter
- **D/S**: Regeln, Positionen mit Bildern und Verfehlungen, jeweils mit Zeitstempel und aufklappbaren Revisionen. Regeln sind in der Liste eingeklappt und lassen sich einzeln öffnen
- Papierkorb für gelöschte Kalender- und D/S-Einträge. Wiederherstellen oder endgültig löschen nur mit dem Recht Dom
- Nutzer mit eigenem Passwort. Anmeldung nur mit dem Namen. Rechte **Dom** und **Sub**
- Pro Kalendereintrag lässt sich ankreuzen, wer gekommen ist
- Statistik zu Verfehlungen: Anzahl im Jahr, davon eingelöst und offen
- Pro Eintrag: Bewertung (1–5), Höhepunkt (Gekommen / Nur gespielt), Tags (mit „+“ direkt neu anlegbar) und Notiz
- Statistik: Übersicht, **Jahresansicht** mit Vorjahresvergleich (Tage, Ø/Monat, Abstände, Pausen, Monate, Tags) und **Jahresvergleich** über alle Jahre
- **Passkey-Login** (Fingerabdruck/Gesicht/PIN) zusätzlich zum Passwort
- CSV-Import mit **anpassbarer Zuordnung** (Wert → Tag / Notiz / ignorieren), jederzeit neu anwendbar
- Export als CSV/JSON
- Vollbackup: verschlüsseltes Archiv laden und wieder einspielen, täglich nach Cloudflare R2
- Installierbar als App (PWA), Daten liegen nur in einer lokalen SQLite-Datei
- Sprache unter *Mehr → Sprache* oder auf dem Login-Bildschirm: Deutsch / Englisch

## Voraussetzungen

Node.js **>= 22.13** (nutzt das eingebaute `node:sqlite`, daher kein `npm install` nötig) und optional PM2.  
Auf Servern mit älterem System-Node: Node 22 **parallel** unter `/opt/node22` installieren (siehe `INSTALL.md`) – andere Apps bleiben auf Node 20.

## Start

Schritt-für-Schritt-Installation unter `/opt/lovetracker`: siehe **[INSTALL.de.md](INSTALL.de.md)**.  
Backup, R2 und Serverumzug: **[docs/BACKUP-R2.md](docs/BACKUP-R2.md)** und **[docs/SERVER-UMZUG.md](docs/SERVER-UMZUG.md)**.

Kurz:

```bash
git clone https://github.com/EBergr/LoveTracker.git /opt/lovetracker && cd /opt/lovetracker
pm2 start ecosystem.config.cjs   # Port 3007, Daten in /opt/lovetracker/data
pm2 save
```

Ohne PM2: `npm start`. Beim ersten Aufruf über HTTPS (oder `http://localhost:3007`) werden Name und Passwort festgelegt. Dieses erste Konto ist Dom. Weitere Nutzer legt Dom unter *Mehr → Nutzer* an.

War die App schon mit einem gemeinsamen Passwort eingerichtet, erscheint beim nächsten Start *Konto übernehmen*: Name und das bisherige Passwort. Das Konto wird Dom, bestehende Passkeys bleiben daran gebunden.

**Dom** darf löschen. Gelöschte Einträge liegen im Papierkorb, bis Dom sie wiederherstellt oder einzeln endgültig löscht. Den Papierkorb öffnet Dom, indem das Plus länger gedrückt wird. **Sub** darf Kalendereinträge, Regeln, Positionen und Verfehlungen anlegen und bearbeiten, aber nicht löschen und den Papierkorb nicht sehen.

Bei einer Verfehlung setzt ein Datum unter *Eingelöst am* den Status automatisch auf eingelöst. Eingelöst geht auch ohne Datum.

Konfiguration über Umgebungsvariablen (siehe `ecosystem.config.cjs`):

| Variable   | Standard   | Bedeutung                                  |
|------------|------------|--------------------------------------------|
| `PORT`     | `3007`     | Port                                       |
| `HOST`     | `0.0.0.0`  | Bind-Adresse (`127.0.0.1` hinter Proxy)    |
| `DATA_DIR` | `./data`   | Ablage der SQLite-Datenbank                |
| `ORIGIN`   | automatisch | Öffentliche URL, z. B. `https://log.example.com` (für Passkeys, falls der Proxy den Host nicht durchreicht) |
| `RP_ID`    | Hostname von `ORIGIN` | Passkey-Domain, normalerweise nicht nötig |

## HTTPS / PWA

Installieren als App und Service Worker funktionieren nur über **HTTPS** (außer `localhost`).
Am einfachsten über einen Reverse Proxy oder Tunnel (Nginx, Caddy, Cloudflare Tunnel) vor Port 3007.
Der Server setzt das Cookie automatisch als `Secure`, wenn `X-Forwarded-Proto: https` ankommt.

## Passkeys

Unter *Mehr → Passkeys → hinzufügen* einrichten (nur über HTTPS, vorher mit Passwort angemeldet). Danach erscheint
auf dem Login-Bildschirm „Mit Passkey anmelden“. Das Passwort bleibt als Rückfall bestehen.
Ein Passkey ist an die Domain gebunden: Wenn du die Domain wechselst, musst du ihn neu einrichten.
Läuft der Server hinter einem Proxy, der `Host`/`X-Forwarded-Host` nicht korrekt weitergibt, setze `ORIGIN` in `ecosystem.config.cjs`.

## Import

*Mehr → Import → Datei wählen.* Erwartet wird eine CSV mit `date,event,text` (Datum `TT.MM.JJ`).
Beim ersten Start werden Standard-Tags angelegt (Sex, BDSM, Doggy, BJ, Anal, Fisting sowie Zuhause, Reise, Hotel, Wochenende, Spontan, Romantisch, Abenteuerlich). Standardzuordnung für das Pill-Log-Format:

| Wert in der Datei                      | wird zu                |
|----------------------------------------|------------------------|
| Event `Intim`                          | Tag ❤️ Sex             |
| Text `2\|🪢\|BDSM` usw.                | Tag mit Emoji und Name |
| Event `Eigene Notiz`                   | Notiz                  |
| alles andere (z. B. `Vergessener Tag`) | ignoriert              |

Die Rohdaten bleiben in der Datenbank. Unter *Mehr → Import → Zuordnung anpassen* kann die Zuordnung
später geändert und neu angewendet werden. Dabei werden nur importierte Einträge neu erzeugt;
manuell angelegte Einträge bleiben unberührt (spätere Änderungen an importierten Einträgen gehen beim Neu-Anwenden verloren).

## Datenschutz

- Passwort wird mit scrypt gehasht, Sitzungen laufen 30 Tage, Login hat eine Bremse gegen Raten.
- Der Service Worker cached nur die App-Hülle, nie Daten.
- `data/`, `*.csv` und `myPillLog.txt` stehen in `.gitignore` – **niemals Daten ins Repo committen**.
- Backup: unter *Mehr → Backup* ein verschlüsseltes Archiv laden oder `./backup.sh` nutzen. Der JSON-Export ist nur ein Auszug und lässt sich nicht zurückspielen. Einrichtung von R2: [docs/BACKUP-R2.md](docs/BACKUP-R2.md).

## Lizenz

MIT
