# Reddit post

Copy the text below. Attach the images from `docs/screenshots/` in this order. The screenshots are real captures of LoveTracker with sample data (Alex and Sam). They do not contain private entries or real names.

Suggested communities: self-hosted, SideProject, and adult communities that allow app showcases. Mark the post NSFW where the community requires it. LoveTracker is for adults.

Replace the repository link if the public URL changes.

---

**Title:** LoveTracker — a private, self-hosted log for two, now in English and German

**Body:**

I built LoveTracker because I wanted a log that stays on our own server. No cloud account, no analytics, no shared database with anyone else. It installs as a phone app (PWA) and keeps everything in one SQLite file.

It is for two adults. Each person has a name and a password. One account is Dom and can delete; the other is Sub and can add and edit. There is also a D/S section for rules, positions with images, and violations.

What it covers:

- Calendar and a list you can search and filter by tag
- Rating, who came, tags, and a note on each entry
- Stats: overview, a year view against the previous year, and a comparison across years
- Rules that stay collapsed until you open them, with earlier versions kept
- Passkey sign-in, plus the password as a fallback
- CSV import, CSV/JSON export, and an encrypted full backup
- English and German. Switch on the sign-in screen or under More → Language

The screenshots are the real app with sample data, not our own entries.

Source and install notes: https://github.com/EBergr/LoveTracker

You need Node 22.13 or newer. There is no `npm install`.

```bash
git clone https://github.com/EBergr/LoveTracker.git
cd LoveTracker
npm start
```

Then open http://localhost:3007 and create the first account. For a server, the README has the PM2 and HTTPS steps.

Happy to hear what is missing.

**Images to attach, in order:**

1. `docs/screenshots/02-calendar.png` — calendar
2. `docs/screenshots/04-list.png` — list
3. `docs/screenshots/05-entry.png` — entry
4. `docs/screenshots/06-stats.png` — stats
5. `docs/screenshots/08-rules.png` — rules
6. `docs/screenshots/09-positions.png` — positions
7. `docs/screenshots/10-violations.png` — violations
8. `docs/screenshots/11-settings.png` — English / German

---

# Reddit-Beitrag (Deutsch)

**Titel:** LoveTracker — privates, selbst gehostetes Logbuch für zwei, jetzt auf Deutsch und Englisch

**Text:**

LoveTracker ist ein Logbuch, das auf dem eigenen Server bleibt. Kein Cloud-Konto, keine Analyse, keine fremde Datenbank. Es lässt sich als App auf dem Handy installieren und speichert alles in einer SQLite-Datei.

Es ist für zwei Erwachsene. Jede Person hat einen Namen und ein Passwort. Ein Konto ist Dom und darf löschen, das andere ist Sub und darf anlegen und bearbeiten. Dazu gibt es einen D/S-Bereich mit Regeln, Positionen mit Bildern und Verfehlungen.

- Kalender und Liste mit Suche und Tag-Filter
- Bewertung, wer gekommen ist, Tags und Notiz
- Statistik: Übersicht, Jahr mit Vorjahresvergleich, Vergleich über alle Jahre
- Regeln bleiben eingeklappt, bis man sie öffnet; ältere Fassungen bleiben erhalten
- Passkey zusätzlich zum Passwort
- CSV-Import, Export und verschlüsseltes Vollbackup
- Deutsch und Englisch, umschaltbar auf dem Login und unter Mehr → Sprache

Die Screenshots zeigen die echte App mit Beispieldaten, nicht unsere eigenen Einträge.

Quellcode und Installation: https://github.com/EBergr/LoveTracker

Voraussetzung ist Node 22.13 oder neuer. `npm install` ist nicht nötig.

```bash
git clone https://github.com/EBergr/LoveTracker.git
cd LoveTracker
npm start
```

Danach http://localhost:3007 öffnen und das erste Konto anlegen. Für einen Server stehen PM2 und HTTPS in der README.
