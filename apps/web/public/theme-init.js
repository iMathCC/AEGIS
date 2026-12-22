/* global localStorage, window, document */
/* Aplica o tema antes da primeira pintura (evita flash). Arquivo externo por causa da CSP
   (script-src 'self'). Mantenha a lógica alinhada com src/lib/theme.ts. */
(function () {
  try {
    var pref = localStorage.getItem('personal-os:theme');
    var dark =
      pref === 'dark' ||
      (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    if (dark) root.classList.add('dark');
    root.style.colorScheme = dark ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#14161a' : '#f1f3f0');
  } catch {
    /* sem armazenamento: permanece no tema claro */
  }
})();
