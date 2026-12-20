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
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'light' ? '#f7f4ee' : '#161513');
    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', t);
    const bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (bar) bar.setAttribute('content', t === 'light' ? 'default' : 'black-translucent');
  } catch { /* ignore */ }
})();
