'use strict';
/* Frühes Theme (nur Darstellung in localStorage) – eigene Datei wegen strikter CSP */
(function () {
  try {
    let t = localStorage.getItem('lt-theme');
    if (t !== 'light' && t !== 'dark') {
      t = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.style.colorScheme = t;
    document.cookie = 'lt-theme=' + t + '; path=/; max-age=31536000; samesite=lax';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#f7f4ee' : '#161513');
    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', t);
    const bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    const served = bar ? bar.getAttribute('content') : '';
    const want = t === 'light' ? 'default' : 'black-translucent';
    if (bar) bar.setAttribute('content', want);
    // iOS übernimmt den Statusleisten-Stil nur beim Laden der Seite.
    if (served && served !== want && sessionStorage.getItem('lt-bar-reload') !== t) {
      sessionStorage.setItem('lt-bar-reload', t);
      location.reload();
    }
  } catch { /* ignore */ }
})();
