'use strict';

/** Bei jedem Release hier und in package.json hochzählen – sichtbar unter Mehr / Login */
const APP_VERSION = '1.5.7';

const $app = document.getElementById('app');
const S = {
  loaded: false, setup: true, migrate: false, authed: false,
  user: null, users: [],
  tags: [], entries: [],
  rules: [], positions: [], violations: [],
  tab: 'cal', month: firstOfMonth(new Date()), selected: iso(new Date()),
  filterTag: '', search: '', dsSearch: '', statTab: 'overview', year: '', passkeys: false,
  theme: 'dark', calZoom: 'month', // 'month' | 'year'
  calScope: 'day', // 'day' | 'month'
  dsTab: 'regeln', violFilter: 'open', violSearch: '', violYear: '', violMonth: '', trash: false,
  ruleOpen: new Set(),
  passkeyReady: null,
  version: APP_VERSION,
};

/** Ab welchem Jahr die Übersicht „längste Pause“ zählen soll (ältere Lücken ignorieren). */
const PAUSE_FROM_KEY = 'lt-pause-from';
const PAUSE_FROM_DEFAULT = '2025';
function pauseFromYear() {
  const v = localStorage.getItem(PAUSE_FROM_KEY);
  if (v === 'all') return null;
  if (v && /^\d{4}$/.test(v)) return v;
  return PAUSE_FROM_DEFAULT;
}
function setPauseFromYear(y) {
  localStorage.setItem(PAUSE_FROM_KEY, y == null ? 'all' : String(y));
}

// ---------- Helfer ----------
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}

/* Lucide-ähnliche Line-Icons (inline SVG, keine Abhängigkeit) */
const ICO = {
  calendar: ['M8 2v4', 'M16 2v4', 'M3 10h18', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z'],
  list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  chart: ['M3 3v18h18', 'M7 16v-5', 'M12 16V8', 'M17 16v-9'],
  settings: [
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  ],
  plus: ['M5 12h14', 'M12 5v14'],
  key: ['m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l3.1-3.1a1 1 0 0 0 0-1.4L19 2', 'M11 13a5 5 0 1 1-5-5', 'm11 8 4-4'],
  save: ['M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z', 'M17 21v-8H7v8', 'M7 3v5h8'],
  trash: ['M3 6h18', 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6', 'M10 11v6', 'M14 11v6'],
  heart: ['M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z'],
  droplet: ['M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5s-3 3.5-3 5.5a7 7 0 0 0 7 7z'],
  circles: ['M8.5 14.5A2.5 2.5 0 1 0 8.5 9.5a2.5 2.5 0 0 0 0 5z', 'M15.5 9.5A2.5 2.5 0 1 0 15.5 4.5a2.5 2.5 0 0 0 0 5z', 'M15.5 19.5A2.5 2.5 0 1 0 15.5 14.5a2.5 2.5 0 0 0 0 5z'],
  chevronL: ['m15 18-6-6 6-6'],
  chevronR: ['m9 18 6-6-6-6'],
  swap: ['m17 2 4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'm7 22-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm17 8-5-5-5 5', 'M12 3v12'],
  logout: ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'],
  sun: ['M12 3v1', 'M12 20v1', 'M4.2 4.2l.7.7', 'M19.1 19.1l.7.7', 'M3 12h1', 'M20 12h1', 'M4.2 19.8l.7-.7', 'M19.1 4.9l.7-.7', 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  moon: ['M21 14.3A8.5 8.5 0 1 1 9.7 3a7 7 0 0 0 11.3 11.3z'],
};
function triskelion(size = 20) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ico');
  const arm = 'M12.2 11.2c.1-2.6 1.5-4.8 3.8-5.6 2-.7 3.8.6 3.4 2.5-.3 1.5-1.8 2.3-3.3 1.8-1-.3-1.6-1.2-1.5-2.2';
  for (const rot of [0, 120, 240]) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', arm);
    path.setAttribute('transform', `rotate(${rot} 12 12)`);
    svg.append(path);
  }
  return svg;
}
function icon(name, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('ico');
  const parts = ICO[name];
  if (!parts) return svg;
  if (name === 'heart') {
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('stroke', 'none');
  }
  for (const d of parts) {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
function pad(n) { return String(n).padStart(2, '0'); }
function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parse(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function firstOfMonth(d) { return new Date(d.getFullYear(), d.getMonth(), 1); }
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const DOW = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const DOW_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const fmtDate = (s) => { const d = parse(s); return `${DOW_LONG[d.getDay()].slice(0, 2)}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
const fmtStamp = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return String(iso);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const isDom = () => S.user?.role === 'dom';
const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const tagById = (id) => S.tags.find((t) => t.id === id);
const tagLabel = (t) => (t.emoji ? t.emoji + ' ' : '') + t.name;

async function api(method, url, body) {
  const r = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch { /* leer */ }
  if (r.status === 401 && !/\/api\/(login|setup)/.test(url)) { S.authed = false; render(); throw new Error('Nicht angemeldet'); }
  if (!r.ok) throw new Error(data?.error || `Fehler ${r.status}`);
  return data;
}
async function reload() {
  const d = await api('GET', '/api/data');
  S.tags = d.tags; S.entries = d.entries;
  const ds = await api('GET', '/api/ds');
  S.rules = ds.rules; S.positions = ds.positions; S.violations = ds.violations;
}
async function refreshState() {
  const st = await api('GET', '/api/state');
  S.setup = st.setup; S.migrate = !!st.migrate; S.authed = st.authed;
  S.user = st.user; S.users = st.users || []; S.passkeys = !!st.passkeys;
  if (st.version) S.version = st.version;
}
const toast = (msg) => alert(msg);

// ---------- Start ----------
const THEME_KEY = 'lt-theme'; // nur Darstellung, keine sensiblen Daten
function systemTheme() {
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}
function currentTheme() {
  const stored = localStorage.getItem(THEME_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return systemTheme();
}
function applyTheme(mode, persist) {
  const theme = mode === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f7f4ee' : '#161513');
  const scheme = document.querySelector('meta[name="color-scheme"]');
  if (scheme) scheme.setAttribute('content', theme);
  const bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (bar) bar.setAttribute('content', theme === 'light' ? 'default' : 'black-translucent');
  document.cookie = 'lt-theme=' + theme + '; path=/; max-age=31536000; samesite=lax';
  if (persist) localStorage.setItem(THEME_KEY, theme);
  S.theme = theme;
}
function themeToggle() {
  const theme = currentTheme();
  return h('div', { class: 'theme-toggle', role: 'group', 'aria-label': 'Darstellung' },
    h('button', {
      type: 'button', class: theme === 'light' ? 'on' : '', title: 'Hell', 'aria-label': 'Helles Design',
      onclick: () => { applyTheme('light', true); location.reload(); },
    }, icon('sun', 16)),
    h('button', {
      type: 'button', class: theme === 'dark' ? 'on' : '', title: 'Dunkel', 'aria-label': 'Dunkles Design',
      onclick: () => { applyTheme('dark', true); location.reload(); },
    }, icon('moon', 16)));
}

let touchStartX = 0;
let touchStartY = 0;
document.addEventListener('touchstart', (e) => {
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  const touch = e.touches[0];
  if (!touch) return;
  const dx = touch.clientX - touchStartX;
  const dy = touch.clientY - touchStartY;
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6 && !e.target.closest?.('.scroll')) {
    e.preventDefault();
    return;
  }
  const scroller = e.target.closest?.('.scroll, .dlg-body, .cal-entries, #app');
  if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 1) {
    if (Math.abs(dy) > 2) e.preventDefault();
    return;
  }
  const atTop = scroller.scrollTop <= 0;
  const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
  if ((dy > 0 && atTop) || (dy < 0 && atBottom)) e.preventDefault();
}, { passive: false });

async function boot() {
  applyTheme(currentTheme(), false);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(`/sw.js?v=${APP_VERSION}`).catch(() => {});
  try {
    await refreshState();
    if (S.authed) await reload();
  } catch { /* offline */ }
  S.loaded = true;
  render();
}

function render() {
  $app.replaceChildren();
  $app.classList.toggle('cal-lock', !!(S.loaded && S.setup && S.authed && !S.trash && S.tab === 'cal' && S.calZoom === 'month'));
  if (!S.loaded) return;
  if (!S.setup || !S.authed) return $app.append(authView());
  if (S.trash) {
    $app.append(trashView(), navBar());
    return;
  }
  const kids = [
    S.tab === 'cal' ? calView() : S.tab === 'list' ? listView() : S.tab === 'ds' ? dsView() : S.tab === 'stats' ? statsView() : settingsView(),
  ];
  if (S.tab === 'cal' || S.tab === 'list' || S.tab === 'ds') kids.push(fabButton());
  kids.push(navBar());
  $app.append(...kids);
}

function navBar() {
  const items = [['cal', 'calendar', 'Kalender'], ['list', 'list', 'Liste'], ['ds', 'ds', 'D/S'], ['stats', 'chart', 'Statistik'], ['set', 'settings', 'Mehr']];
  return h('nav', null, ...items.map(([k, i, l]) =>
    h('button', { class: S.tab === k && !S.trash ? 'on' : '', onclick: () => { S.tab = k; S.trash = false; render(); } },
      i === 'ds' ? triskelion(20) : icon(i, 20), l)));
}

function fabButton() {
  const wrap = h('div', { class: 'fab-stack' });
  const trashBtn = h('button', { class: 'fab trashbin', 'aria-label': 'Papierkorb', hidden: true, onclick: () => { S.trash = true; render(); } }, icon('trash', 18));
  const plus = h('button', { class: 'fab', 'aria-label': S.tab === 'ds' ? 'Neu' : 'Neuer Eintrag' }, icon('plus', 22));
  let timer = null;
  let held = false;
  const start = () => {
    held = false;
    if (!isDom()) return;
    timer = setTimeout(() => { held = true; trashBtn.hidden = false; }, 480);
  };
  const stop = () => { clearTimeout(timer); timer = null; };
  plus.addEventListener('pointerdown', start);
  plus.addEventListener('pointerup', stop);
  plus.addEventListener('pointerleave', stop);
  plus.addEventListener('pointercancel', stop);
  plus.addEventListener('click', (e) => {
    if (held) { e.preventDefault(); held = false; return; }
    trashBtn.hidden = true;
    if (S.tab === 'ds') openDsCreate();
    else openEditor(null, S.selected);
  });
  if (isDom()) wrap.append(trashBtn);
  wrap.append(plus);
  return wrap;
}

// ---------- Login / Einrichtung ----------
const b64 = {
  enc: (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); },
};
const passkeySupported = () => !!(window.PublicKeyCredential && navigator.credentials);

async function passkeyLogin() {
  const { cid, options } = await api('POST', '/api/passkey/login-options', {});
  const cred = await navigator.credentials.get({ publicKey: {
    challenge: b64.dec(options.challenge), rpId: options.rpId, timeout: 60000, userVerification: 'preferred',
    allowCredentials: options.allowCredentials.map((id) => ({ type: 'public-key', id: b64.dec(id) })),
  } });
  await api('POST', '/api/passkey/login', { cid, credential: {
    id: cred.id, clientDataJSON: b64.enc(cred.response.clientDataJSON),
    authenticatorData: b64.enc(cred.response.authenticatorData), signature: b64.enc(cred.response.signature),
  } });
}

function passkeyError(e) {
  if (e?.name === 'NotAllowedError') return 'Passkey wurde nicht bestätigt. Bitte erneut tippen und Face ID, Fingerabdruck oder Gerätecode bestätigen.';
  if (e?.name === 'InvalidStateError') return 'Dieser Passkey ist auf dem Gerät schon vorhanden.';
  return e?.message || 'Passkey fehlgeschlagen';
}
async function preparePasskey() {
  if (!passkeySupported()) return null;
  try {
    S.passkeyReady = await api('POST', '/api/passkey/register-options', {});
    return S.passkeyReady;
  } catch (e) {
    S.passkeyReady = null;
    throw e;
  }
}
async function passkeyRegister(name) {
  const ready = S.passkeyReady;
  S.passkeyReady = null;
  if (!ready) throw new Error('Passkey wird vorbereitet. Bitte gleich noch einmal tippen.');
  const { cid, options } = ready;
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: b64.dec(options.challenge), rp: options.rp,
    user: { id: b64.dec(options.user.id), name: options.user.name, displayName: options.user.displayName },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
    attestation: 'none', timeout: 60000,
    excludeCredentials: options.excludeCredentials.map((id) => ({ type: 'public-key', id: b64.dec(id) })),
  } });
  await api('POST', '/api/passkey/register', { cid, name, response: {
    clientDataJSON: b64.enc(cred.response.clientDataJSON), attestationObject: b64.enc(cred.response.attestationObject),
  } });
}

function authView() {
  const fresh = !S.setup && !S.migrate;
  const migrate = !!S.migrate;
  const name = h('input', { placeholder: 'Name', autocomplete: 'username', maxlength: '40' });
  let picked = S.users[0]?.id || null;
  const pw = h('input', { type: 'password', autocomplete: fresh || migrate ? 'new-password' : 'current-password', placeholder: migrate ? 'Bisheriges Passwort' : 'Passwort' });
  const pw2 = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Passwort wiederholen' });
  const err = h('div', { class: 'err' });
  const done = async () => { await refreshState(); await reload(); render(); };
  const go = async () => {
    err.textContent = '';
    try {
      if (fresh || migrate) {
        if (pw.value !== pw2.value) throw new Error('Passwörter stimmen nicht überein');
        await api('POST', migrate ? '/api/migrate' : '/api/setup', { name: name.value, password: pw.value });
      } else {
        if (!picked) throw new Error('Bitte einen Namen wählen');
        await api('POST', '/api/login', { userId: picked, password: pw.value });
      }
      await done();
    } catch (e) { err.textContent = e.message; }
  };
  const viaPasskey = async () => {
    err.textContent = '';
    try { await passkeyLogin(); await done(); }
    catch (e) { err.textContent = passkeyError(e); }
  };
  const pickers = !fresh && !migrate && h('div', { class: 'stack' },
    h('p', { class: 'muted' }, 'Wer meldet sich an?'),
    ...S.users.map((u) => h('button', {
      type: 'button', class: 'opt pick' + (u.id === picked ? ' on' : ''),
      onclick: (ev) => {
        picked = u.id;
        pw.placeholder = `Passwort von ${u.name}`;
        ev.currentTarget.parentElement.querySelectorAll('.opt').forEach((b) => b.classList.remove('on'));
        ev.currentTarget.classList.add('on');
      },
    }, u.name)));
  if (S.users[0]) pw.placeholder = `Passwort von ${S.users[0].name}`;
  pw.addEventListener('keydown', (e) => e.key === 'Enter' && ((fresh || migrate) ? pw2.focus() : go()));
  pw2.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  return h('div', { class: 'center stack' },
    h('div', { class: 'theme-bar' }, themeToggle()),
    h('h1', null, fresh ? 'LoveTracker einrichten' : migrate ? 'Konto übernehmen' : 'LoveTracker'),
    h('div', { class: 'version' }, `Version ${S.version || APP_VERSION}`),
    fresh && h('p', { class: 'muted' }, 'Erster Start: Name und Passwort festlegen (mindestens 8 Zeichen). Dieses Konto erhält das Recht Dom.'),
    migrate && h('p', { class: 'muted' }, 'Das bisherige gemeinsame Passwort wird diesem Konto zugeordnet. Bitte einen Namen wählen.'),
    !fresh && !migrate && S.passkeys && passkeySupported() && h('div', { class: 'stack' },
      h('button', { class: 'btn', onclick: viaPasskey }, icon('key', 16), 'Mit Passkey anmelden'),
      h('p', { class: 'muted' }, 'oder mit Namen und Passwort')),
    pickers,
    (fresh || migrate) && name,
    pw, (fresh || migrate) && pw2, err,
    h('button', { class: S.passkeys && !fresh && !migrate ? 'btn sec' : 'btn', onclick: go }, fresh || migrate ? 'Speichern' : 'Anmelden'),
    !S.setup && restoreSetupCard());
}

async function waitUntilBack() {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    try {
      await refreshState();
      return;
    } catch { /* Server startet neu */ }
  }
  throw new Error('Server antwortet nicht. Bitte LoveTracker neu starten und die Seite neu laden.');
}

async function uploadBackup(file, passphrase) {
  const r = await fetch('/api/backup/restore', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Backup-Passphrase': encodeURIComponent(passphrase || ''),
      'X-Backup-Confirm': 'ja',
    },
    body: file,
  });
  let data = null;
  try { data = await r.json(); } catch { /* leer */ }
  if (!r.ok) throw new Error(data?.error || `Fehler ${r.status}`);
  return data;
}

function restoreSetupCard() {
  const pass = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Backup-Passphrase' });
  const err = h('div', { class: 'err' });
  const pick = () => {
    const inp = h('input', { type: 'file', accept: '.gpg,.tar.gz.gpg,application/octet-stream' });
    inp.addEventListener('change', async () => {
      const file = inp.files[0];
      if (!file) return;
      err.textContent = '';
      if (!confirm('Backup einspielen? Die leere Installation wird durch den Inhalt des Backups ersetzt.')) return;
      try {
        await uploadBackup(file, pass.value);
        await waitUntilBack();
        render();
      } catch (e) { err.textContent = e.message; }
    });
    inp.click();
  };
  return h('div', { class: 'card stack restore-card' },
    h('b', null, 'Backup einspielen'),
    h('p', { class: 'muted' }, 'Für einen neuen Server: verschlüsseltes Backup wählen und die Passphrase eingeben. Danach mit den bisherigen Namen und Passwörtern anmelden.'),
    pass, err,
    h('button', { class: 'btn sec', type: 'button', onclick: pick }, icon('upload', 16), 'Backup-Datei wählen'));
}

function backupCard() {
  const pass = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Passphrase, falls nicht auf dem Server hinterlegt' });
  const status = h('p', { class: 'muted' }, 'Status wird geladen…');
  const err = h('div', { class: 'err' });
  api('GET', '/api/backup/status').then((st) => {
    const bits = [];
    bits.push(st.passphraseConfigured ? 'Server-Passphrase ist hinterlegt.' : 'Keine Server-Passphrase hinterlegt – beim Laden eine Passphrase eingeben.');
    if (!st.gpg || !st.tar) bits.push('Auf dem Server fehlen gpg oder tar.');
    status.textContent = bits.join(' ');
  }).catch((e) => { status.textContent = e.message; });

  const download = async () => {
    err.textContent = '';
    try {
      const r = await fetch('/api/backup/download', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase: pass.value }),
      });
      if (!r.ok) {
        let data = null;
        try { data = await r.json(); } catch { /* leer */ }
        throw new Error(data?.error || `Fehler ${r.status}`);
      }
      const blob = await r.blob();
      const name = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || 'lovetracker-backup.tar.gz.gpg';
      const a = h('a', { href: URL.createObjectURL(blob), download: name });
      document.body.append(a);
      a.click();
      a.remove();
    } catch (e) { err.textContent = e.message; }
  };

  const restore = () => {
    const inp = h('input', { type: 'file', accept: '.gpg,.tar.gz.gpg,application/octet-stream' });
    inp.addEventListener('change', async () => {
      const file = inp.files[0];
      if (!file) return;
      err.textContent = '';
      if (!confirm('Backup einspielen? Alle aktuellen Daten werden durch das Backup ersetzt.')) return;
      try {
        await uploadBackup(file, pass.value);
        S.authed = false;
        S.user = null;
        await waitUntilBack();
        render();
      } catch (e) { err.textContent = e.message; }
    });
    inp.click();
  };

  return h('div', { class: 'card stack' },
    h('p', { class: 'muted' }, 'Vollständiges, verschlüsseltes Backup inklusive Nutzer, D/S, Bildern, Papierkorb und Importzuordnung. CSV und JSON sind nur Auszüge.'),
    status, pass, err,
    h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', onclick: download }, icon('download', 16), 'Backup laden'),
      h('button', { class: 'btn sec', type: 'button', onclick: restore }, icon('upload', 16), 'Backup einspielen')));
}

// ---------- Kalender ----------
function entriesOn(date) { return S.entries.filter((e) => e.date === date); }

function calView() {
  return S.calZoom === 'year' ? yearCalView() : monthCalView();
}

function yearCalView() {
  const y = S.month.getFullYear();
  const today = iso(new Date());
  const perDay = new Map();
  for (const e of S.entries) perDay.set(e.date, (perDay.get(e.date) || 0) + 1);
  const months = MONTHS.map((name, m) => {
    const lead = (new Date(y, m, 1).getDay() + 6) % 7;
    const count = new Date(y, m + 1, 0).getDate();
    const prefix = `${y}-${pad(m + 1)}-`;
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push(h('div', { class: 'md empty' }));
    for (let d = 1; d <= count; d++) {
      const ds = `${prefix}${pad(d)}`;
      const n = perDay.get(ds) || 0;
      cells.push(h('div', {
        class: `md${n ? ' has' : ''}${ds === today ? ' today' : ''}`,
      }));
    }
    const monthCount = new Set([...perDay.keys()].filter((d) => d.startsWith(prefix))).size;
    return h('button', {
      type: 'button', class: 'mini-month',
      onclick: () => {
        S.month = new Date(y, m, 1);
        S.calZoom = 'month';
        const first = [...perDay.keys()].filter((d) => d.startsWith(prefix)).sort()[0];
        S.selected = first || `${prefix}01`;
        render();
      },
    },
      h('div', { class: 'mini-h' }, h('b', null, name.slice(0, 3)), monthCount ? h('span', { class: 'muted' }, String(monthCount)) : null),
      h('div', { class: 'mgrid' }, cells));
  });

  return h('div', null,
    h('div', { class: 'cal-head' },
      h('button', { onclick: () => { S.month = new Date(y - 1, 0, 1); render(); }, 'aria-label': 'Voriges Jahr' }, icon('chevronL', 18)),
      h('button', {
        type: 'button', class: 'cal-title',
        onclick: () => { S.calZoom = 'month'; render(); },
        title: 'Zur Monatsansicht',
      }, h('b', null, String(y)), h('div', { class: 'cal-hint' },
        h('div', { class: 'cal-count' }, `${S.entries.filter((e) => e.date.startsWith(`${y}-`)).length} Einträge`),
        h('div', null, 'Zur Monatsansicht'))),
      h('button', { onclick: () => { S.month = new Date(y + 1, 0, 1); render(); }, 'aria-label': 'Nächstes Jahr' }, icon('chevronR', 18))),
    h('div', { class: 'year-grid' }, months));
}

function monthCalView() {
  const y = S.month.getFullYear(), m = S.month.getMonth();
  const lead = (new Date(y, m, 1).getDay() + 6) % 7;
  const count = new Date(y, m + 1, 0).getDate();
  const perDay = new Map();
  for (const e of S.entries) perDay.set(e.date, (perDay.get(e.date) || 0) + 1);
  const today = iso(new Date());
  const monthPrefix = `${y}-${pad(m + 1)}-`;
  const monthEntries = S.entries.filter((e) => e.date.startsWith(monthPrefix)).length;

  const cells = DOW.map((d) => h('div', { class: 'dow' }, d));
  for (let i = 0; i < lead; i++) cells.push(h('div', { class: 'day empty' }));
  for (let d = 1; d <= count; d++) {
    const ds = `${monthPrefix}${pad(d)}`;
    const n = perDay.get(ds) || 0;
    const mark = n ? h('span', { class: 'dot' }, icon('heart', 10), n > 1 ? h('span', { class: 'n' }, `×${n}`) : null) : h('span', { class: 'dot' });
    cells.push(h('button', {
      class: `day${n ? ' has' : ''}${ds === today ? ' today' : ''}${ds === S.selected ? ' sel' : ''}`,
      onclick: () => { S.selected = ds; S.calScope = 'day'; render(); },
    }, h('span', null, d), mark));
  }
  const nav = (delta) => () => { S.month = new Date(y, m + delta, 1); render(); };
  const sel = entriesOn(S.selected);
  const monthList = S.calScope === 'month';
  const shown = monthList
    ? S.entries.filter((e) => e.date.startsWith(monthPrefix))
    : sel;

  return h('div', { class: 'cal-month' },
    h('div', { class: 'cal-head' },
      h('button', { onclick: nav(-1), 'aria-label': 'Voriger Monat' }, icon('chevronL', 18)),
      h('button', {
        type: 'button', class: 'cal-title',
        onclick: () => { S.calZoom = 'year'; render(); },
        title: 'Jahresübersicht',
        'aria-label': 'Jahresübersicht öffnen',
      }, h('b', null, `${MONTHS[m]} ${y}`), h('div', { class: 'cal-hint' },
        h('div', { class: 'cal-count' }, `${monthEntries} ${monthEntries === 1 ? 'Eintrag' : 'Einträge'}`),
        h('div', null, 'Zur Jahresübersicht'))),
      h('button', { onclick: nav(1), 'aria-label': 'Nächster Monat' }, icon('chevronR', 18))),
    h('div', { class: 'grid' }, cells),
    h('div', { class: 'cal-daybar' },
      h('h2', { class: 'plain' }, monthList ? `${MONTHS[m]} ${y}` : fmtDate(S.selected)),
      h('button', {
        type: 'button',
        class: 'cal-swap' + (monthList ? ' on' : ''),
        title: monthList ? 'Einträge des Tages' : 'Alle Einträge des Monats',
        'aria-label': monthList ? 'Einträge des Tages' : 'Alle Einträge des Monats',
        'aria-pressed': monthList ? 'true' : 'false',
        onclick: () => { S.calScope = monthList ? 'day' : 'month'; render(); },
      }, icon('swap', 18))),
    h('div', { class: 'cal-entries' }, shown.length
      ? shown.map((e) => entryCard(e, monthList))
      : h('p', { class: 'muted' }, monthList ? 'Kein Eintrag in diesem Monat' : 'Kein Eintrag an diesem Tag')));
}

function entryMeta(e) {
  const parts = [];
  if (e.rating) parts.push(h('span', null, '★'.repeat(e.rating)));
  if (e.came?.length) parts.push(h('span', null, e.came.map((id) => S.users.find((u) => u.id === id)?.name).filter(Boolean).join(', ') || 'Gekommen'));
  else if (e.climax === 'came') parts.push(icon('droplet', 14));
  if (e.climax === 'played') parts.push(icon('circles', 14));
  return parts.length ? h('span', { class: 'meta' }, ...parts) : null;
}

function entryCard(e, showDate) {
  return h('button', { class: 'entry', onclick: () => openEditor(e) },
    showDate === true && h('div', { class: 'd' }, fmtDate(e.date)),
    h('div', { class: 'chips' }, e.tags.map(tagById).filter(Boolean).map((t) => h('span', { class: 'chip sm' }, tagLabel(t))), entryMeta(e)),
    e.note && h('div', { class: 'n' }, e.note));
}

// ---------- Liste ----------
function listView() {
  const q = S.search.trim().toLowerCase();
  const list = S.entries.filter((e) =>
    (!S.filterTag || e.tags.includes(+S.filterTag)) && (!q || e.note.toLowerCase().includes(q)));
  const out = [];
  let cur = '';
  for (const e of list.slice(0, 400)) {
    const key = e.date.slice(0, 7);
    if (key !== cur) { cur = key; out.push(h('div', { class: 'month-h' }, `${MONTHS[+key.slice(5) - 1]} ${key.slice(0, 4)}`)); } // sentence case via CSS
    out.push(entryCard(e, true));
  }
  const search = h('input', { type: 'search', placeholder: 'Suche', value: S.search });
  search.addEventListener('change', () => { S.search = search.value; render(); });
  const sel = h('select', { onchange: (ev) => { S.filterTag = ev.target.value; render(); } },
    h('option', { value: '' }, 'Alle Tags'),
    S.tags.map((t) => h('option', { value: t.id, selected: String(t.id) === String(S.filterTag) }, tagLabel(t))));
  return h('div', null, h('h1', null, 'Einträge'), h('div', { class: 'row filters' }, search, sel),
    out.length ? out : h('p', { class: 'muted' }, 'Nichts gefunden'),
    list.length > 400 && h('p', { class: 'muted' }, `… ${list.length - 400} ältere Einträge – Filter nutzen`));
}

// ---------- Editor ----------
function openEditor(entry, date) {
  const dlg = h('dialog', { class: 'sheet' });
  const dateIn = h('input', { type: 'date', value: entry ? entry.date : date || iso(new Date()) });
  // iOS-Datums-Popover: Feld in den sichtbaren Bereich holen
  dateIn.addEventListener('focus', () => {
    setTimeout(() => dateIn.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  });
  const note = h('textarea', { placeholder: 'Notiz (optional)', value: entry ? entry.note : '', rows: '3' });
  const chosen = new Set(entry ? entry.tags : []);
  let rating = entry?.rating || null;
  let climax = entry?.climax || '';
  const came = new Set(entry?.came || []);

  const rateBox = h('div', { class: 'rate' });
  const drawRate = () => rateBox.replaceChildren(...[1, 2, 3, 4, 5].map((n) =>
    h('button', { type: 'button', class: 'opt' + (rating === n ? ' on' : ''), onclick: () => { rating = rating === n ? null : n; drawRate(); } }, n)));
  drawRate();

  const climaxBox = h('div', { class: 'chips' });
  const drawClimax = () => climaxBox.replaceChildren(
    ...S.users.map((u) => h('button', { type: 'button', class: 'chip' + (came.has(u.id) ? ' on' : ''), onclick: () => {
      came.has(u.id) ? came.delete(u.id) : came.add(u.id);
      climax = came.size ? 'came' : (climax === 'came' ? '' : climax);
      drawClimax();
    } }, u.name)),
    h('button', { type: 'button', class: 'opt' + (climax === 'played' ? ' on' : ''), onclick: () => {
      climax = climax === 'played' ? '' : 'played';
      if (climax === 'played') came.clear();
      drawClimax();
    } }, icon('circles', 16), 'Nur gespielt'));
  drawClimax();

  const chips = h('div', { class: 'chips' });
  const drawChips = () => chips.replaceChildren(
    ...S.tags.map((t) => h('button', { type: 'button', class: 'chip' + (chosen.has(t.id) ? ' on' : ''), onclick: () => { chosen.has(t.id) ? chosen.delete(t.id) : chosen.add(t.id); drawChips(); } }, tagLabel(t))),
    h('button', { type: 'button', class: 'chip plus', 'aria-label': 'Neuer Tag', onclick: addTag }, '+'));
  async function addTag() {
    const name = prompt('Name des neuen Tags:');
    if (!name || !name.trim()) return;
    const emoji = prompt('Emoji (optional):') || '';
    try {
      const r = await api('POST', '/api/tags', { name, emoji, sort: 100 });
      await reload(); chosen.add(r.id); drawChips();
    } catch (e) { toast(e.message); }
  }
  drawChips();

  const err = h('div', { class: 'err' });
  const save = async () => {
    try {
      const body = { date: dateIn.value, note: note.value, tags: [...chosen], rating, climax, came: [...came] };
      if (entry) await api('PUT', `/api/entries/${entry.id}`, body); else await api('POST', '/api/entries', body);
      S.selected = dateIn.value; S.month = firstOfMonth(parse(dateIn.value)); S.calZoom = 'month';
      await reload(); dlg.close(); render();
    } catch (e) { err.textContent = e.message; }
  };
  const del = async () => {
    if (!confirm('Eintrag in den Papierkorb legen?')) return;
    await api('DELETE', `/api/entries/${entry.id}`); await reload(); dlg.close(); render();
  };
  const title = h('h1', { tabindex: '-1' }, entry ? 'Eintrag bearbeiten' : 'Neuer Eintrag');
  const body = h('div', { class: 'dlg-body' },
    title,
    h('label', null, 'Datum'), dateIn,
    h('label', null, 'Bewertung'), rateBox,
    h('label', null, 'Gekommen'), climaxBox,
    h('label', null, 'Tags'), chips,
    h('label', null, 'Notiz'), note, err);
  const actions = h('div', { class: 'dialog-actions' },
    entry && isDom() && h('button', { class: 'btn danger', onclick: del }, 'Löschen'),
    h('button', { class: 'btn sec', onclick: () => dlg.close() }, 'Abbrechen'),
    h('button', { class: 'btn', onclick: save }, 'Speichern'));
  dlg.append(body, actions);
  dlg.addEventListener('close', () => { document.body.classList.remove('sheet-open'); dlg.remove(); });
  document.body.append(dlg);
  document.body.classList.add('sheet-open');
  dlg.showModal();
  // showModal fokussiert sonst das Datumsfeld und öffnet auf dem iPhone direkt den Datumswähler.
  title.focus({ preventScroll: true });
}

// ---------- Statistik ----------
const avgOf = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
const fmt1 = (n) => (n == null ? '–' : n.toFixed(1).replace('.', ','));
const uniqDates = (entries) => [...new Set(entries.map((e) => e.date))].sort();
function gapsOf(dates) { const g = []; for (let i = 1; i < dates.length; i++) g.push(daysBetween(dates[i - 1], dates[i])); return g; }
const statStat = (v, l, sub) => h('div', { class: 'stat' }, h('b', null, v), h('span', { class: 'muted' }, l), sub && h('div', { class: 'delta' }, sub));
function barRows(rows, extra) {
  const max = Math.max(1, ...rows.map((r) => r[1]), ...(extra || []));
  return h('div', { class: 'bars' }, rows.map(([l, v, side]) => h('div', { class: 'b' },
    h('div', { class: 'l' }, l),
    h('div', { class: 't' }, (() => { const i = h('i'); i.style.width = `${(v / max) * 100}%`; return i; })()),
    h('div', { class: 'v' }, v), side != null && h('div', { class: 'side' }, side))));
}
function deltaText(cur, prev) {
  if (prev == null) return '';
  const d = cur - prev;
  return `${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${d > 0 ? '+' : ''}${d} ggü. Vorjahr (${prev})`;
}

function statsView() {
  const dates = uniqDates(S.entries);
  const seg = h('div', { class: 'seg' }, ...[['overview', 'Übersicht'], ['year', 'Jahr'], ['compare', 'Vergleich'], ['ds', 'D/S']].map(([k, l]) =>
    h('button', { class: S.statTab === k ? 'on' : '', onclick: () => { S.statTab = k; render(); } }, l)));
  if (S.statTab === 'ds') return h('div', null, h('h1', null, 'Statistik'), seg, dsStats());
  if (!dates.length) return h('div', null, h('h1', null, 'Statistik'), seg, h('p', { class: 'muted' }, 'Noch keine Einträge'));
  return h('div', null, h('h1', null, 'Statistik'), seg,
    S.statTab === 'year' ? yearStats(dates) : S.statTab === 'compare' ? compareStats() : overviewStats(dates));
}

function dsStats() {
  const years = [...new Set(S.violations.map((v) => v.date.slice(0, 4)))].sort().reverse();
  if (!S.violYear || (S.violYear !== 'all' && !years.includes(S.violYear))) S.violYear = years[0] || 'all';
  const inYear = S.violations.filter((v) => S.violYear === 'all' || v.date.startsWith(S.violYear));
  const open = inYear.filter((v) => v.status !== 'redeemed').length;
  const done = inYear.filter((v) => v.status === 'redeemed').length;
  const months = MONTHS.map((name, i) => {
    const prefix = `${S.violYear === 'all' ? '' : S.violYear + '-'}${S.violYear === 'all' ? '' : pad(i + 1)}`;
    const n = S.violYear === 'all' ? 0 : inYear.filter((v) => v.date.startsWith(`${S.violYear}-${pad(i + 1)}`)).length;
    return [name.slice(0, 3), n];
  });
  return h('div', null,
    h('div', { class: 'chips ychips' },
      h('button', { class: 'chip' + (S.violYear === 'all' ? ' on' : ''), onclick: () => { S.violYear = 'all'; render(); } }, 'Alle'),
      years.map((y) => h('button', { class: 'chip' + (S.violYear === y ? ' on' : ''), onclick: () => { S.violYear = y; render(); } }, y))),
    h('div', { class: 'stats' },
      statStat(inYear.length, S.violYear === 'all' ? 'Verfehlungen gesamt' : `Verfehlungen ${S.violYear}`),
      statStat(done, 'davon eingelöst'),
      statStat(open, 'davon offen'),
      statStat(inYear.length ? `${Math.round((done / inYear.length) * 100)} %` : '–', 'eingelöst')),
    S.violYear !== 'all' && h('h2', null, `Monate ${S.violYear}`),
    S.violYear !== 'all' && barRows(months),
    !inYear.length && h('p', { class: 'muted' }, 'Keine Verfehlungen in diesem Zeitraum'),
    h('h2', null, 'Gekommen'),
    cameStats());
}

function cameCount(userId, year) {
  return S.entries.filter((e) => e.date >= '2027-01-01' && (!year || e.date.startsWith(year)) && (e.came || []).includes(userId)).length;
}

function cameStats() {
  const year = S.violYear && S.violYear !== 'all' ? S.violYear : String(new Date().getFullYear());
  if (year < '2027') {
    return h('p', { class: 'muted' }, 'Wer gekommen ist, wird erst ab 2027 gezählt. Für frühere Einträge fehlt diese Angabe.');
  }
  const rows = S.users.map((u) => [u.name, cameCount(u.id, year)]);
  return h('div', null,
    h('p', { class: 'muted' }, `Einträge ${year}, bei denen die Person als gekommen markiert ist.`),
    barRows(rows.length ? rows : [['–', 0]]));
}

function overviewStats(dates) {
  const today = iso(new Date());
  const within = (n) => dates.filter((d) => d <= today && daysBetween(d, today) <= n).length;
  const last = dates.at(-1);
  const fromY = pauseFromYear();
  const pauseDates = fromY ? dates.filter((d) => d >= `${fromY}-01-01`) : dates;
  const gaps = gapsOf(pauseDates);
  const yearAgo = dates.filter((d) => daysBetween(d, today) <= 365);
  const avg = gapsOf(yearAgo).length ? fmt1(avgOf(gapsOf(yearAgo))) : '–';
  const ratings = S.entries.filter((e) => e.rating).map((e) => e.rating);
  const cl = S.entries.filter((e) => e.climax);
  const months = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const p = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    months.push([`${MONTHS[d.getMonth()].slice(0, 3)} ${String(d.getFullYear()).slice(2)}`, dates.filter((x) => x.startsWith(p)).length]);
  }
  const wd = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dates) wd[(parse(d).getDay() + 6) % 7]++;
  const perTag = S.tags.map((t) => [tagLabel(t), S.entries.filter((e) => e.tags.includes(t.id)).length]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
  const pauseLabel = fromY ? `längste Pause (seit ${fromY})` : 'längste Pause (Tage)';
  return h('div', null,
    h('div', { class: 'stats' },
      statStat(dates.length, 'Tage gesamt'), statStat(within(30), 'letzte 30 Tage'),
      statStat(within(90), 'letzte 90 Tage'), statStat(within(365), 'letzte 12 Monate'),
      statStat(Math.max(0, daysBetween(last, today)), 'Tage seit dem letzten Mal'), statStat(avg, 'Ø Abstand (Tage, 12 Mon.)'),
      statStat(gaps.length ? Math.max(...gaps) : 0, pauseLabel), statStat(dates[0].slice(0, 4), 'Erster Eintrag'),
      ratings.length && statStat(`${fmt1(avgOf(ratings))} ★`, `Ø Bewertung (${ratings.length}×)`),
      cl.length && statStat(`${Math.round((cl.filter((e) => e.climax === 'came').length / cl.length) * 100)} %`, `„Gekommen“ (${cl.length}× erfasst)`),
      S.users.map((u) => statStat(cameCount(u.id), `${u.name} gekommen`, 'seit 2027'))),
    h('h2', null, 'Letzte 12 Monate'), barRows(months),
    h('h2', null, 'Wochentage'), barRows(DOW.map((d, i) => [d, wd[i]])),
    h('h2', null, 'Tags (gesamt)'), barRows(perTag));
}

function yearStats() {
  const years = [...new Set(S.entries.map((e) => e.date.slice(0, 4)))].sort().reverse();
  if (!years.includes(S.year)) S.year = years[0];
  const y = S.year, py = String(+y - 1);
  const inYear = (yr) => S.entries.filter((e) => e.date.startsWith(yr + '-'));
  const cur = inYear(y), prev = inYear(py);
  const dCur = uniqDates(cur), dPrev = uniqDates(prev);
  const nowY = String(new Date().getFullYear());
  const monthsElapsed = y === nowY ? new Date().getMonth() + 1 : 12;
  const gaps = gapsOf(dCur);
  const ratings = cur.filter((e) => e.rating).map((e) => e.rating);
  const pRatings = prev.filter((e) => e.rating).map((e) => e.rating);
  const cl = cur.filter((e) => e.climax);
  const perMonth = Array.from({ length: 12 }, (_, i) => dCur.filter((d) => +d.slice(5, 7) === i + 1).length);
  const perMonthPrev = Array.from({ length: 12 }, (_, i) => dPrev.filter((d) => +d.slice(5, 7) === i + 1).length);
  const best = Math.max(...perMonth);
  const hasPrev = dPrev.length > 0;

  const yearChips = h('div', { class: 'chips ychips' }, years.map((yr) =>
    h('button', { class: 'chip' + (yr === y ? ' on' : ''), onclick: () => { S.year = yr; render(); } }, yr)));
  const tagRows = S.tags.map((t) => [tagLabel(t), cur.filter((e) => e.tags.includes(t.id)).length, hasPrev ? `Vj ${prev.filter((e) => e.tags.includes(t.id)).length}` : null])
    .filter((r) => r[1] || (r[2] && r[2] !== 'Vj 0')).sort((a, b) => b[1] - a[1]);

  return h('div', null, yearChips,
    h('div', { class: 'stats' },
      statStat(dCur.length, `Tage ${y}`, hasPrev ? deltaText(dCur.length, dPrev.length) : ''),
      statStat(fmt1(dCur.length / monthsElapsed), 'Ø pro Monat', hasPrev ? `Vorjahr ${fmt1(dPrev.length / 12)}` : ''),
      statStat(gaps.length ? fmt1(avgOf(gaps)) : '–', 'Ø Abstand (Tage)', gapsOf(dPrev).length ? `Vorjahr ${fmt1(avgOf(gapsOf(dPrev)))}` : ''),
      statStat(gaps.length ? Math.max(...gaps) : '–', 'längste Pause (Tage)', gapsOf(dPrev).length ? `Vorjahr ${Math.max(...gapsOf(dPrev))}` : ''),
      statStat(best ? MONTHS[perMonth.indexOf(best)] : '–', 'stärkster Monat', best ? `${best} Tage` : ''),
      statStat(cur.length, 'Einträge', cur.length !== dCur.length ? `an ${dCur.length} Tagen` : ''),
      ratings.length && statStat(`${fmt1(avgOf(ratings))} ★`, `Ø Bewertung (${ratings.length}×)`, pRatings.length ? `Vorjahr ${fmt1(avgOf(pRatings))}` : ''),
      cl.length && statStat(`${Math.round((cl.filter((e) => e.climax === 'came').length / cl.length) * 100)} %`, '„Gekommen“', `${cl.length}× erfasst`)),
    h('h2', null, `Monate ${y}` + (hasPrev ? ` (rechts: ${py})` : '')),
    barRows(MONTHS.map((m, i) => [m.slice(0, 3), perMonth[i], hasPrev ? perMonthPrev[i] : null]), perMonth),
    h('h2', null, `Tags ${y}`), barRows(tagRows));
}

function compareStats() {
  const years = [...new Set(S.entries.map((e) => e.date.slice(0, 4)))].sort().reverse();
  const nowY = String(new Date().getFullYear());
  const usedTags = S.tags.filter((t) => S.entries.some((e) => e.tags.includes(t.id)));
  const total = uniqDates(S.entries).length;
  const rows = years.map((yr) => {
    const es = S.entries.filter((e) => e.date.startsWith(yr + '-'));
    const ds = uniqDates(es);
    const months = yr === nowY ? new Date().getMonth() + 1 : 12;
    const r = es.filter((e) => e.rating).map((e) => e.rating);
    return h('tr', null,
      h('td', null, h('b', null, yr)), h('td', null, ds.length), h('td', null, fmt1(ds.length / months)),
      h('td', null, r.length ? fmt1(avgOf(r)) : '–'),
      usedTags.map((t) => h('td', { class: 'muted' }, es.filter((e) => e.tags.includes(t.id)).length || '·')));
  });
  const head = h('tr', null, h('th', null, 'Jahr'), h('th', null, 'Tage'), h('th', null, 'Ø/Mon'), h('th', null, '★'),
    usedTags.map((t) => h('th', { title: t.name }, t.emoji || t.name.slice(0, 3))));
  const maxDays = Math.max(...years.map((yr) => uniqDates(S.entries.filter((e) => e.date.startsWith(yr + '-'))).length));
  return h('div', null,
    h('p', { class: 'muted' }, `${total} Tage seit ${uniqDates(S.entries)[0].slice(0, 4)}. Spalten rechts: Anzahl je Tag-Art.`),
    barRows(years.slice().reverse().map((yr) => [yr, uniqDates(S.entries.filter((e) => e.date.startsWith(yr + '-'))).length]), [maxDays]),
    h('h2', null, 'Jahresvergleich'),
    h('div', { class: 'scroll' }, h('table', { class: 'cmp' }, head, rows)));
}

// ---------- Einstellungen ----------
function settingsView() {
  const tagRows = S.tags.map((t) => {
    const emoji = h('input', { value: t.emoji, 'aria-label': 'Emoji', maxlength: '8' });
    const name = h('input', { value: t.name, 'aria-label': 'Name' });
    const sort = h('input', { type: 'number', value: t.sort, 'aria-label': 'Reihenfolge', inputmode: 'numeric' });
    const used = S.entries.filter((e) => e.tags.includes(t.id)).length;
    return h('div', { class: 'tag-row' },
      emoji, name, sort,
      h('div', { class: 'actions' },
        h('button', { class: 'btn icon', title: 'Speichern', 'aria-label': 'Tag speichern', onclick: async () => { try { await api('PUT', `/api/tags/${t.id}`, { name: name.value, emoji: emoji.value, sort: sort.value }); await reload(); render(); } catch (e) { toast(e.message); } } }, icon('save', 16)),
        isDom() && h('button', { class: 'btn icon danger', title: 'Löschen', 'aria-label': 'Tag löschen', onclick: async () => { if (confirm(`Tag „${t.name}“ löschen? Er wird von ${used} Einträgen entfernt.`)) { await api('DELETE', `/api/tags/${t.id}`); await reload(); render(); } } }, icon('trash', 16))));
  });
  const nEmoji = h('input', { placeholder: 'Emoji', 'aria-label': 'Emoji', maxlength: '8' });
  const nName = h('input', { placeholder: 'Neuer Tag', 'aria-label': 'Name' });

  const years = [...new Set(S.entries.map((e) => e.date.slice(0, 4)))].sort();
  const pauseY = pauseFromYear();
  const pauseOpts = [['all', 'gesamte Historie'], ...years.map((y) => [y, `ab ${y}`])];
  if (PAUSE_FROM_DEFAULT && !years.includes(PAUSE_FROM_DEFAULT)) {
    pauseOpts.splice(1, 0, [PAUSE_FROM_DEFAULT, `ab ${PAUSE_FROM_DEFAULT}`]);
  }
  const pauseSel = h('select', {
    'aria-label': 'Längste Pause ab Jahr',
    onchange: () => {
      setPauseFromYear(pauseSel.value === 'all' ? null : pauseSel.value);
      render();
    },
  }, pauseOpts.map(([v, l]) => h('option', {
    value: v,
    selected: (v === 'all' && !pauseY) || v === pauseY,
  }, l)));

  return h('div', null, h('h1', null, 'Mehr'),
    h('p', { class: 'who' }, S.user ? `Angemeldet als ${S.user.name}` : ''),
    h('h2', null, 'Nutzer'),
    usersCard(),
    h('h2', null, 'Darstellung'),
    h('div', { class: 'card row' },
      h('div', null, h('b', null, 'Hell / Dunkel'), h('div', { class: 'muted' }, 'Nur auf diesem Gerät gespeichert')),
      h('div', { class: 'fit' }, themeToggle())),
    h('div', { class: 'card row' },
      h('div', null, h('b', null, 'Längste Pause ab'), h('div', { class: 'muted' }, 'Ältere Lücken in der Übersicht ignorieren')),
      h('div', { class: 'fit' }, pauseSel)),
    h('h2', null, 'Tags verwalten'),
    h('div', { class: 'card' },
      h('div', { class: 'tag-list' }, tagRows,
        h('div', { class: 'tag-row' },
          nEmoji, nName, h('span'),
          h('div', { class: 'actions' },
            h('button', { class: 'btn icon', title: 'Hinzufügen', 'aria-label': 'Tag hinzufügen', onclick: async () => { if (!nName.value.trim()) return; await api('POST', '/api/tags', { name: nName.value, emoji: nEmoji.value, sort: 100 }); await reload(); render(); } }, icon('plus', 16)))))),
    h('h2', null, 'Import'),
    h('div', { class: 'card stack' },
      h('p', { class: 'muted' }, 'CSV mit date, event, text. Rohdaten bleiben gespeichert – die Zuordnung lässt sich später neu anwenden.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: pickFile }, icon('upload', 16), 'Datei wählen'),
        h('button', { class: 'btn sec', onclick: () => openImport(null) }, 'Zuordnung'))),
    h('h2', null, 'Export'),
    h('div', { class: 'card row' },
      h('a', { class: 'btn sec', href: '/api/export.csv' }, icon('download', 16), 'CSV'),
      h('a', { class: 'btn sec', href: '/api/export.json' }, icon('download', 16), 'JSON')),
    isDom() && h('h2', null, 'Backup'),
    isDom() && backupCard(),
    h('h2', null, 'Sitzung'),
    h('button', { class: 'btn sec block', onclick: async () => { await api('POST', '/api/logout', {}); S.authed = false; S.user = null; S.entries = []; S.rules = []; S.positions = []; S.violations = []; await refreshState(); render(); } }, icon('logout', 16), 'Abmelden'),
    h('p', { class: 'version foot' }, `LoveTracker ${S.version || APP_VERSION}`));
}

function passkeyCard() {
  const list = h('div');
  const msg = h('div', { class: 'err' });
  const name = h('input', { placeholder: 'Name, z. B. iPhone', maxlength: '60', value: 'iPhone' });
  const load = async () => {
    try {
      const items = await api('GET', '/api/passkeys');
      S.passkeys = items.length > 0;
      list.replaceChildren(...(items.length ? items.map((k) => h('div', { class: 'row pk' },
        h('div', null, h('b', null, k.name), h('div', { class: 'muted' }, k.created_at.slice(0, 10))),
        h('button', { class: 'btn small danger fit', onclick: async () => { if (confirm(`Passkey „${k.name}“ entfernen?`)) { await api('DELETE', `/api/passkeys/${k.id}`); load(); } } }, 'Entfernen'))) : [h('p', { class: 'muted' }, 'Noch kein Passkey für dieses Konto')]));
    } catch { /* ignorieren */ }
  };
  load();
  preparePasskey().catch(() => {});
  const add = async () => {
    msg.textContent = '';
    if (!passkeySupported()) { msg.textContent = 'Passkeys werden hier nicht unterstützt (HTTPS nötig)'; return; }
    try { await passkeyRegister(name.value.trim() || 'Passkey'); await load(); preparePasskey().catch(() => {}); }
    catch (e) { msg.textContent = passkeyError(e); preparePasskey().catch(() => {}); }
  };
  return h('div', { class: 'card stack' },
    h('p', { class: 'muted' }, `Passkey für ${S.user?.name || 'dieses Konto'}. Anmeldung per Face ID, Fingerabdruck oder Gerätecode. Nur über HTTPS, in der installierten App oder in Safari.`),
    list, h('label', null, 'Name des Passkeys'), name, msg,
    h('button', { class: 'btn', onclick: add }, icon('key', 16), 'Passkey hinzufügen'));
}

function passwordCard() {
  const old = h('input', { type: 'password', placeholder: 'Altes Passwort', autocomplete: 'current-password' });
  const nw = h('input', { type: 'password', placeholder: 'Neues Passwort (min. 8 Zeichen)', autocomplete: 'new-password' });
  const msg = h('div', { class: 'err' });
  return h('div', { class: 'card stack' }, old, nw, msg,
    h('button', { class: 'btn', onclick: async () => {
      try { await api('POST', '/api/password', { old: old.value, password: nw.value }); old.value = nw.value = ''; msg.textContent = ''; toast('Passwort geändert.'); }
      catch (e) { msg.textContent = e.message; }
    } }, 'Ändern'));
}

// ---------- Import ----------
function pickFile() {
  const inp = h('input', { type: 'file', accept: '.csv,.txt,text/csv,text/plain' });
  inp.addEventListener('change', async () => {
    const f = inp.files[0];
    if (f) openImport(await f.text());
  });
  inp.click();
}

async function openImport(csv) {
  let pv;
  try { pv = await api('POST', '/api/import/preview', csv ? { csv } : {}); } catch (e) { return toast(e.message); }
  if (!pv.total) return toast('Es sind noch keine Importdaten vorhanden. Bitte zuerst eine Datei wählen.');

  const dlg = h('dialog', { class: 'sheet' });
  const rows = pv.groups.map((g) => {
    const m = g.mapping;
    const act = h('select', null,
      h('option', { value: 'tag', selected: m.action === 'tag' }, 'Tag'),
      h('option', { value: 'note', selected: m.action === 'note' }, 'Notiz'),
      h('option', { value: 'ignore', selected: m.action === 'ignore' }, 'ignorieren'));
    const emoji = h('input', { value: m.tag_emoji, placeholder: '😀' });
    const name = h('input', { value: m.tag_name, placeholder: 'Tag-Name' });
    const sync = () => { emoji.disabled = name.disabled = act.value !== 'tag'; };
    act.addEventListener('change', sync); sync();
    const label = g.event === '' ? g.text : g.event;
    return { g, act, emoji, name, tr: h('tr', null,
      h('td', null, h('b', null, label || '(leer)'), h('div', { class: 'muted' }, `${g.count}×`)), h('td', null, act), h('td', null, emoji), h('td', null, name)) };
  });
  const err = h('div', { class: 'err' });
  const apply = async () => {
    if (!confirm('Importierte Einträge werden neu erzeugt (manuell angelegte bleiben erhalten). Fortfahren?')) return;
    try {
      const mapping = rows.map((r) => ({ event: r.g.event, text: r.g.text, action: r.act.value, tag_name: r.name.value.trim(), tag_emoji: r.emoji.value.trim(), sort: r.g.mapping.sort ?? 100 }));
      const res = await api('POST', '/api/import/apply', { csv, mapping });
      await reload(); dlg.close(); render(); toast(`Fertig: ${res.entries} Einträge, ${res.tags} Tags.`);
    } catch (e) { err.textContent = e.message; }
  };
  dlg.append(
    h('div', { class: 'dlg-body' },
      h('h1', null, 'Import-Zuordnung'),
      h('p', { class: 'muted' }, `${pv.total} Zeilen${pv.from ? `, ${pv.from} bis ${pv.to}` : ''}${pv.skipped ? `, ${pv.skipped} ohne gültiges Datum übersprungen` : ''}. Einträge werden pro Datum zusammengefasst.`),
      h('div', { class: 'scroll' },
        h('table', null, h('tr', null, h('th', null, 'Wert'), h('th', null, 'wird zu'), h('th', null, 'Emoji'), h('th', null, 'Tag')), rows.map((r) => r.tr))),
      err),
    h('div', { class: 'dialog-actions' },
      h('button', { class: 'btn sec', onclick: () => dlg.close() }, 'Abbrechen'),
      h('button', { class: 'btn', onclick: apply }, 'Importieren')));
  dlg.addEventListener('close', () => { document.body.classList.remove('sheet-open'); dlg.remove(); });
  document.body.append(dlg);
  document.body.classList.add('sheet-open');
  dlg.showModal();
}

function changeLine(item) {
  const who = item.updated_by_name || item.created_by_name || '';
  const when = fmtStamp(item.updated_at || item.created_at);
  const rev = item.revisions > 0 ? ` · ${item.revisions} ${item.revisions === 1 ? 'Revision' : 'Revisionen'}` : '';
  const verb = item.revisions > 0 ? 'Geändert' : 'Angelegt';
  return `${verb} ${when}${who ? ' · ' + who : ''}${rev}`;
}

function revisionBlock(entity, id) {
  const box = h('details', { class: 'rev' }, h('summary', null, 'Revisionen anzeigen'));
  box.addEventListener('toggle', async () => {
    if (!box.open || box.dataset.loaded) return;
    box.dataset.loaded = '1';
    try {
      const rows = await api('GET', `/api/revisions?entity=${entity}&id=${id}`);
      const sum = box.querySelector('summary');
      sum.textContent = `Revisionen anzeigen · ${rows.length}`;
      for (const r of rows) {
        const snap = r.snapshot || {};
        const text = snap.body || snap.reason || snap.note || snap.title || '';
        box.append(h('div', { class: 'old' },
          h('b', null, `${fmtStamp(r.changed_at)}${r.changed_by ? ' · ' + r.changed_by : ''}`),
          h('div', null, text)));
      }
    } catch (e) { box.append(h('div', { class: 'err' }, e.message)); }
  });
  return box;
}

function dsView() {
  if (S.dsTab === 'positionen') return positionsView();
  if (S.dsTab === 'verfehlungen') return violationsView();
  return rulesView();
}

function dsHead(tab) {
  return [
    h('h1', null, 'D/S'),
    h('p', { class: 'who' }, S.user ? `Angemeldet als ${S.user.name}` : ''),
    h('div', { class: 'seg' },
      ...[['regeln', 'Regeln'], ['positionen', 'Positionen'], ['verfehlungen', 'Verfehlungen']].map(([k, l]) =>
        h('button', { class: S.dsTab === k ? 'on' : '', onclick: () => { S.dsTab = k; render(); } }, l))),
  ];
}

function ruleItem(rule, forceOpen) {
  const open = forceOpen || S.ruleOpen.has(rule.id);
  const box = h('details', { class: 'entry rule', open: open || null },
    h('summary', null,
      h('span', { class: 'd' }, rule.title),
      icon('chevronR', 16)),
    rule.body && h('div', { class: 'n' }, rule.body),
    h('div', { class: 'stamp' }, changeLine(rule)),
    h('div', { class: 'rule-actions' },
      h('button', { class: 'btn sec small', type: 'button', onclick: () => openRule(rule) }, 'Details')));
  let primed = false;
  box.addEventListener('toggle', () => {
    if (!primed || forceOpen) return;
    if (box.open) S.ruleOpen.add(rule.id);
    else S.ruleOpen.delete(rule.id);
  });
  queueMicrotask(() => { primed = true; });
  return box;
}

function rulesView() {
  const q = S.dsSearch.trim().toLowerCase();
  const list = S.rules.filter((r) => !q || `${r.title} ${r.body}`.toLowerCase().includes(q));
  const search = h('input', { type: 'search', placeholder: 'Regeln suchen', value: S.dsSearch });
  search.addEventListener('change', () => { S.dsSearch = search.value; render(); });
  return h('div', null, ...dsHead('regeln'), search,
    h('div', { class: 'gap' }),
    list.length ? list.map((r) => ruleItem(r, !!q)) : h('p', { class: 'muted' }, 'Noch keine Regeln'));
}

function openRule(rule) {
  const body = h('div', null,
    h('button', { class: 'btn sec small', onclick: () => render() }, 'Zurück'),
    h('p', { class: 'muted crumb' }, 'D/S · Regeln'),
    h('h1', null, rule.title),
    h('div', { class: 'card' },
      h('div', null, rule.body || 'Kein Text'),
      h('div', { class: 'stamp' }, `Zuletzt ${changeLine(rule).replace(/^(Geändert|Angelegt) /, 'geändert ')}`),
      revisionBlock('rule', rule.id)),
    h('div', { class: 'row' },
      h('button', { class: 'btn sec', onclick: () => openRuleEditor(rule) }, 'Bearbeiten'),
      isDom() && h('button', { class: 'btn danger fit', onclick: () => trashItem('rule', rule.id, 'Regel in den Papierkorb legen?') }, 'Löschen')));
  $app.replaceChildren(body, navBar());
}

function openRuleEditor(rule) {
  const dlg = h('dialog', { class: 'sheet' });
  const title = h('input', { value: rule?.title || '', placeholder: 'Titel' });
  const text = h('textarea', { rows: '5', placeholder: 'Regel' }, rule?.body || '');
  const err = h('div', { class: 'err' });
  const save = async () => {
    try {
      const payload = { title: title.value, body: text.value };
      if (rule) await api('PUT', `/api/rules/${rule.id}`, payload);
      else await api('POST', '/api/rules', payload);
      await reload(); dlg.close(); S.tab = 'ds'; S.dsTab = 'regeln'; render();
    } catch (e) { err.textContent = e.message; }
  };
  dlg.append(
    h('div', { class: 'dlg-body' },
      h('h1', null, rule ? 'Regel bearbeiten' : 'Neue Regel'),
      h('label', null, 'Titel'), title,
      h('label', null, 'Regel'), text,
      h('p', { class: 'muted' }, 'Beim Speichern bleibt die bisherige Fassung als Revision erhalten.'),
      err),
    h('div', { class: 'dialog-actions' },
      rule && isDom() && h('button', { class: 'btn danger', onclick: async () => { dlg.close(); await trashItem('rule', rule.id, 'Regel in den Papierkorb legen?'); } }, 'Löschen'),
      h('button', { class: 'btn sec', onclick: () => dlg.close() }, 'Abbrechen'),
      h('button', { class: 'btn', onclick: save }, 'Speichern')));
  dlg.addEventListener('close', () => { document.body.classList.remove('sheet-open'); dlg.remove(); });
  document.body.append(dlg);
  document.body.classList.add('sheet-open');
  dlg.showModal();
}

function positionsView() {
  return h('div', null, ...dsHead('positionen'),
    S.positions.length ? h('div', { class: 'pos-grid' }, S.positions.map((p) => h('button', { class: 'pos', onclick: () => openPosition(p) },
      h('div', { class: 'ph' }, p.images[0] ? h('img', { alt: '', src: `/api/images/${p.images[0].id}` }) : 'Noch kein Bild'),
      h('div', { class: 'cap' }, h('b', null, p.title), h('span', { class: 'muted' }, `${p.image_count} ${p.image_count === 1 ? 'Bild' : 'Bilder'}`)))))
      : h('p', { class: 'muted' }, 'Noch keine Positionen'));
}

function openPosition(pos) {
  let current = pos.images[0]?.id || null;
  const hero = h('div', { class: 'hero' });
  const thumbs = h('div', { class: 'thumbs' });
  const draw = () => {
    hero.replaceChildren(current
      ? h('img', { alt: pos.title, src: `/api/images/${current}`, onclick: () => openLightbox(pos, current) })
      : h('div', { class: 'ph' }, 'Noch kein Bild'));
    thumbs.replaceChildren(...pos.images.map((img) => h('button', {
      class: 'thumb' + (img.id === current ? ' on' : ''), type: 'button',
      onclick: () => { current = img.id; draw(); },
    }, h('img', { alt: '', src: `/api/images/${img.id}` }))));
  };
  draw();
  const body = h('div', null,
    h('button', { class: 'btn sec small', onclick: () => render() }, 'Zurück'),
    h('p', { class: 'muted crumb' }, 'D/S · Positionen'),
    h('h1', null, pos.title),
    hero, thumbs,
    h('div', { class: 'card gap-top' },
      h('div', null, pos.body || 'Keine Beschreibung'),
      h('div', { class: 'stamp' }, changeLine(pos)),
      revisionBlock('position', pos.id)),
    h('div', { class: 'row' },
      h('button', { class: 'btn sec', onclick: () => openPositionEditor(pos) }, 'Bearbeiten'),
      isDom() && h('button', { class: 'btn danger fit', onclick: () => trashItem('position', pos.id, 'Position in den Papierkorb legen?') }, 'Löschen')));
  $app.replaceChildren(body, navBar());
}

function openLightbox(pos, id) {
  const idx = Math.max(0, pos.images.findIndex((i) => i.id === id));
  const box = h('div', { class: 'lightbox', onclick: () => box.remove() },
    h('div', { class: 'frame' }, h('img', { alt: pos.title, src: `/api/images/${pos.images[idx].id}` })),
    h('p', null, `${pos.title} · Bild ${idx + 1} von ${pos.images.length}`));
  document.body.append(box);
}

function fileToImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result);
      const data = raw.slice(raw.indexOf(',') + 1);
      resolve({ mime: file.type || 'image/jpeg', data });
    };
    reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
    reader.readAsDataURL(file);
  });
}

function openPositionEditor(pos) {
  const dlg = h('dialog', { class: 'sheet' });
  const title = h('input', { value: pos?.title || '', placeholder: 'Name' });
  const text = h('textarea', { rows: '3', placeholder: 'Beschreibung' }, pos?.body || '');
  const thumbs = h('div', { class: 'thumbs' });
  const err = h('div', { class: 'err' });
  const pending = [];
  const draw = () => {
    thumbs.replaceChildren(
      ...(pos?.images || []).map((img) => h('div', { class: 'thumb' }, h('img', { alt: '', src: `/api/images/${img.id}` }))),
      ...pending.map((img, i) => h('div', { class: 'thumb' }, h('img', { alt: '', src: `data:${img.mime};base64,${img.data}` }))));
  };
  draw();
  const pick = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', multiple: true, hidden: true });
  pick.addEventListener('change', async () => {
    for (const file of pick.files) pending.push(await fileToImage(file));
    draw();
  });
  const save = async () => {
    try {
      const payload = { title: title.value, body: text.value };
      const saved = pos ? await api('PUT', `/api/positions/${pos.id}`, payload) : await api('POST', '/api/positions', payload);
      const id = pos ? pos.id : saved.id;
      for (const img of pending) await api('POST', `/api/positions/${id}/images`, img);
      await reload(); dlg.close(); S.tab = 'ds'; S.dsTab = 'positionen'; render();
    } catch (e) { err.textContent = e.message; }
  };
  dlg.append(
    h('div', { class: 'dlg-body' },
      h('h1', null, pos ? 'Position bearbeiten' : 'Neue Position'),
      h('label', null, 'Name'), title,
      h('label', null, 'Beschreibung'), text,
      h('label', null, 'Bilder'), thumbs,
      h('button', { type: 'button', class: 'upload', onclick: () => pick.click() }, 'Bild aufnehmen oder aus der Galerie wählen'),
      pick,
      pos && pos.images.length ? h('div', { class: 'stack gap-top-sm' }, pos.images.map((img) =>
        h('button', { class: 'btn sec small', onclick: async () => {
          try { await api('DELETE', `/api/images/${img.id}`); await reload(); pos = S.positions.find((p) => p.id === pos.id); draw(); }
          catch (e) { err.textContent = e.message; }
        } }, 'Bild entfernen'))) : null,
      err),
    h('div', { class: 'dialog-actions' },
      pos && isDom() && h('button', { class: 'btn danger', onclick: async () => { dlg.close(); await trashItem('position', pos.id, 'Position in den Papierkorb legen?'); } }, 'Löschen'),
      h('button', { class: 'btn sec', onclick: () => dlg.close() }, 'Abbrechen'),
      h('button', { class: 'btn', onclick: save }, 'Speichern')));
  dlg.addEventListener('close', () => { document.body.classList.remove('sheet-open'); dlg.remove(); });
  document.body.append(dlg);
  document.body.classList.add('sheet-open');
  dlg.showModal();
}

function violationsView() {
  const q = S.violSearch.trim().toLowerCase();
  const matched = S.violations.filter((v) =>
    (!S.violYear || S.violYear === 'all' || v.date.startsWith(S.violYear)) &&
    (!S.violMonth || v.date.slice(5, 7) === S.violMonth) &&
    (!q || `${v.reason} ${v.punishment} ${v.date}`.toLowerCase().includes(q)));
  const open = matched.filter((v) => v.status !== 'redeemed');
  const done = matched.filter((v) => v.status === 'redeemed');
  const list = S.violFilter === 'done' ? done : S.violFilter === 'all' ? matched : open;
  const years = [...new Set(S.violations.map((v) => v.date.slice(0, 4)))].sort().reverse();
  const search = h('input', { type: 'search', placeholder: 'Grund oder Strafe suchen', value: S.violSearch });
  search.addEventListener('change', () => { S.violSearch = search.value; render(); });
  const yearSel = h('select', { onchange: (ev) => { S.violYear = ev.target.value; render(); } },
    h('option', { value: 'all', selected: !S.violYear || S.violYear === 'all' }, 'Alle Jahre'),
    years.map((y) => h('option', { value: y, selected: S.violYear === y }, y)));
  const monthSel = h('select', { onchange: (ev) => { S.violMonth = ev.target.value; render(); } },
    h('option', { value: '', selected: !S.violMonth }, 'Alle Monate'),
    MONTHS.map((m, i) => h('option', { value: pad(i + 1), selected: S.violMonth === pad(i + 1) }, m)));
  return h('div', null, ...dsHead('verfehlungen'),
    search,
    h('div', { class: 'row filters gap-top-sm gap-bottom' }, yearSel, monthSel),
    h('div', { class: 'chips gap-bottom' },
      h('button', { class: 'chip' + (S.violFilter === 'open' ? ' on' : ''), onclick: () => { S.violFilter = 'open'; render(); } }, `Offen · ${open.length}`),
      h('button', { class: 'chip' + (S.violFilter === 'done' ? ' on' : ''), onclick: () => { S.violFilter = 'done'; render(); } }, 'Eingelöst'),
      h('button', { class: 'chip' + (S.violFilter === 'all' ? ' on' : ''), onclick: () => { S.violFilter = 'all'; render(); } }, 'Alle')),
    list.length ? list.map((v) => h('button', { class: 'entry', onclick: () => openViolationEditor(v) },
      h('div', { class: 'row baseline' },
        h('div', { class: 'd tight' }, v.date.split('-').reverse().join('.')),
        h('span', { class: 'badge fit ' + (v.status === 'redeemed' ? 'done' : 'open') }, v.status === 'redeemed' ? 'eingelöst' : 'offen')),
      h('div', { class: 'n' }, v.reason),
      h('div', { class: 'stamp' }, v.punishment
        ? `Strafe: ${v.punishment} · ${v.status === 'redeemed' ? (v.redeemed_on ? 'eingelöst ' + v.redeemed_on.split('-').reverse().join('.') : 'eingelöst, ohne Datum') : 'noch nicht eingelöst'}`
        : (v.status === 'redeemed' ? (v.redeemed_on ? `Eingelöst ${v.redeemed_on.split('-').reverse().join('.')}` : 'Eingelöst, ohne Datum') : 'Keine Strafe eingetragen')),
      h('div', { class: 'stamp' }, changeLine(v)))) : h('p', { class: 'muted' }, 'Keine Verfehlungen'));
}

function openViolationEditor(item) {
  const dlg = h('dialog', { class: 'sheet' });
  const date = h('input', { type: 'date', value: item?.date || iso(new Date()) });
  const reason = h('textarea', { rows: '3', placeholder: 'Grund' }, item?.reason || '');
  const punishment = h('input', { value: item?.punishment || '', placeholder: 'optional' });
  const redeemed = h('input', { type: 'date', value: item?.redeemed_on || '' });
  let status = item?.status === 'redeemed' ? 'redeemed' : 'open';
  const statusBox = h('div', { class: 'two' });
  const drawStatus = () => statusBox.replaceChildren(
    h('button', { type: 'button', class: 'opt' + (status === 'open' ? ' on' : ''), onclick: () => { status = 'open'; redeemed.value = ''; drawStatus(); } }, 'Offen'),
    h('button', { type: 'button', class: 'opt' + (status === 'redeemed' ? ' on' : ''), onclick: () => { status = 'redeemed'; drawStatus(); } }, 'Eingelöst'));
  drawStatus();
  redeemed.addEventListener('input', () => { if (redeemed.value) { status = 'redeemed'; drawStatus(); } });
  redeemed.addEventListener('change', () => { if (redeemed.value) { status = 'redeemed'; drawStatus(); } });
  const err = h('div', { class: 'err' });
  const save = async () => {
    try {
      const payload = { date: date.value, reason: reason.value, punishment: punishment.value, status, redeemed_on: redeemed.value || null };
      if (item) await api('PUT', `/api/violations/${item.id}`, payload);
      else await api('POST', '/api/violations', payload);
      await reload(); dlg.close(); render();
    } catch (e) { err.textContent = e.message; }
  };
  dlg.append(
    h('div', { class: 'dlg-body' },
      h('h1', null, item ? 'Verfehlung bearbeiten' : 'Neue Verfehlung'),
      h('label', null, 'Datum'), date,
      h('label', null, 'Grund'), reason,
      h('label', null, 'Strafe (optional)'), punishment,
      h('label', null, 'Status'), statusBox,
      h('label', null, 'Eingelöst am (optional)'), redeemed,
      h('p', { class: 'muted' }, 'Ein Datum setzt den Status auf eingelöst. Eingelöst geht auch ohne Datum.'),
      item && revisionBlock('violation', item.id),
      err),
    h('div', { class: 'dialog-actions' },
      item && isDom() && h('button', { class: 'btn danger', onclick: async () => { dlg.close(); await trashItem('violation', item.id, 'Verfehlung in den Papierkorb legen?'); } }, 'Löschen'),
      h('button', { class: 'btn sec', onclick: () => dlg.close() }, 'Abbrechen'),
      h('button', { class: 'btn', onclick: save }, 'Speichern')));
  dlg.addEventListener('close', () => { document.body.classList.remove('sheet-open'); dlg.remove(); });
  document.body.append(dlg);
  document.body.classList.add('sheet-open');
  dlg.showModal();
}

function openDsCreate() {
  if (S.dsTab === 'positionen') openPositionEditor(null);
  else if (S.dsTab === 'verfehlungen') openViolationEditor(null);
  else openRuleEditor(null);
}

async function trashItem(kind, id, question) {
  if (!confirm(question)) return;
  const path = kind === 'entry' ? `/api/entries/${id}` : `/api/${kind === 'rule' ? 'rules' : kind === 'position' ? 'positions' : 'violations'}/${id}`;
  await api('DELETE', path);
  await reload();
  S.trash = false;
  render();
}

function trashView() {
  const wrap = h('div', null, h('p', { class: 'muted crumb' }, 'D/S'), h('h1', null, 'Papierkorb'),
    h('p', { class: 'muted' }, 'Gelöschte Einträge bleiben hier, bis sie wiederhergestellt oder einzeln endgültig gelöscht werden.'));
  const list = h('div');
  wrap.append(list, h('button', { class: 'btn sec block', onclick: () => { S.trash = false; render(); } }, 'Zurück'));
  api('GET', '/api/trash').then((items) => {
    list.replaceChildren(...(items.length ? items.map((it) => h('div', { class: 'card' },
      h('b', null, it.label),
      h('div', { class: 'muted' }, `Gelöscht ${fmtStamp(it.deleted_at)}${it.deleted_by ? ' von ' + it.deleted_by : ''}${it.extra ? ' · ' + it.extra : ''}`),
      h('div', { class: 'trash-actions' },
        h('button', { class: 'btn small', onclick: async () => { await api('POST', '/api/trash/restore', { entity: it.entity, id: it.id }); await reload(); render(); } }, 'Wiederherstellen'),
        h('button', { class: 'btn small danger', onclick: async () => {
          if (!confirm('Eintrag endgültig löschen?')) return;
          await api('DELETE', '/api/trash', { entity: it.entity, id: it.id });
          render();
        } }, 'Endgültig löschen')))) : [h('p', { class: 'muted' }, 'Papierkorb ist leer')]));
  }).catch((e) => { list.replaceChildren(h('p', { class: 'err' }, e.message)); });
  return wrap;
}

function accountFold() {
  return h('details', { class: 'account' },
    h('summary', null, 'Passkey und Passwort'),
    h('div', { class: 'account-body' },
      h('h2', null, 'Passkeys'), passkeyCard(),
      h('h2', null, 'Passwort ändern'), passwordCard()));
}

function userCard(u, edit) {
  const own = !!(S.user && u.id === S.user.id);
  return h('div', { class: 'card user-card' + (own ? ' own' : '') },
    h('div', { class: 'user-head' },
      h('div', null, h('b', null, u.name), h('div', { class: 'role' }, u.role === 'dom' ? 'Dom' : 'Sub'),
        own ? h('div', { class: 'muted' }, 'Du') : null),
      edit),
    own ? accountFold() : null);
}

function usersCard() {
  const box = h('div', { class: 'stack' });
  if (!isDom()) {
    if (S.user) box.append(userCard(S.user, null));
    return box;
  }
  const load = async () => {
    try {
      const users = await api('GET', '/api/users');
      box.replaceChildren(
        ...users.map((u) => userCard(u, h('button', { class: 'btn small fit', onclick: () => openUserEditor(u, load) }, 'Bearbeiten'))),
        h('button', { class: 'btn block', onclick: () => openUserEditor(null, load) }, 'Nutzer hinzufügen'),
        h('div', { class: 'card' },
          h('div', null, h('b', null, 'Dom'), h('div', { class: 'muted' }, 'Bearbeiten, löschen, Papierkorb und Nutzerverwaltung.')),
          h('div', { class: 'gap-top-sm' }, h('b', null, 'Sub'), h('div', { class: 'muted' }, 'Kalendereinträge, Regeln, Positionen und Verfehlungen anlegen und bearbeiten.'))));
    } catch (e) { box.replaceChildren(h('p', { class: 'err' }, e.message)); }
  };
  load();
  return box;
}

function openUserEditor(user, done) {
  const dlg = h('dialog', { class: 'sheet' });
  const name = h('input', { value: user?.name || '', placeholder: 'Name' });
  let role = user?.role || 'sub';
  const roles = h('div', { class: 'two' });
  const draw = () => roles.replaceChildren(
    h('button', { type: 'button', class: 'opt' + (role === 'dom' ? ' on' : ''), onclick: () => { role = 'dom'; draw(); } }, 'Dom'),
    h('button', { type: 'button', class: 'opt' + (role === 'sub' ? ' on' : ''), onclick: () => { role = 'sub'; draw(); } }, 'Sub'));
  draw();
  const pw = h('input', { type: 'password', placeholder: user ? 'Neues Passwort, leer lassen' : 'mindestens 8 Zeichen', autocomplete: 'new-password' });
  const err = h('div', { class: 'err' });
  const save = async () => {
    try {
      if (user) await api('PUT', `/api/users/${user.id}`, { name: name.value, role, password: pw.value || undefined });
      else await api('POST', '/api/users', { name: name.value, role, password: pw.value });
      dlg.close();
      await refreshState();
      done();
    } catch (e) { err.textContent = e.message; }
  };
  dlg.append(
    h('div', { class: 'dlg-body' },
      h('h1', null, user ? 'Nutzer bearbeiten' : 'Nutzer hinzufügen'),
      h('label', null, 'Name'), name,
      h('label', null, 'Recht'), roles,
      h('label', null, 'Passwort'), pw, err),
    h('div', { class: 'dialog-actions' },
      h('button', { class: 'btn sec', onclick: () => dlg.close() }, 'Abbrechen'),
      h('button', { class: 'btn', onclick: save }, user ? 'Speichern' : 'Anlegen')));
  dlg.addEventListener('close', () => { document.body.classList.remove('sheet-open'); dlg.remove(); });
  document.body.append(dlg);
  document.body.classList.add('sheet-open');
  dlg.showModal();
}

boot();
